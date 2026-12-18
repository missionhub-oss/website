// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { loadZephyrDigests } from './lib/zephyr-digests.mjs';

export const ARCH_WG_DOCS_ID = '1lv-8B5QE2m4FjBcvfqAXFIgQfW5oz6306zJ7GIZIWCk';
export const ARCH_WG_DOCS_EDIT_URL = `https://docs.google.com/document/d/${ARCH_WG_DOCS_ID}/edit`;
export const ARCH_WG_DOCS_EXPORT_URL = `https://docs.google.com/document/d/${ARCH_WG_DOCS_ID}/export?format=txt`;

const DEFAULT_LLM_API_BASE = 'https://api.deepseek.com/v1';
const DEFAULT_LLM_MODEL = 'deepseek-chat';
const MIN_SUBSTANTIVE_CHARS = 80;
const MAX_TRANSCRIPT_CHARS = 65000;
const ZOOM_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MONTHS = new Map([
  ['january', 1],
  ['february', 2],
  ['march', 3],
  ['april', 4],
  ['may', 5],
  ['june', 6],
  ['july', 7],
  ['august', 8],
  ['september', 9],
  ['october', 10],
  ['november', 11],
  ['december', 12],
]);

const DATE_HEADER_RE =
  /^\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\s*:?\s*$/i;

function sanitizeHttpUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Normalize inline text into safe Markdown: strip unsafe link schemes,
 * keep existing backtick spans intact, and wrap bare @handles in backticks.
 */
export function normalizeInlineMarkdown(text) {
  const input = String(text ?? '').trim();
  if (!input) return '';

  const tokens = [];
  const placeholder = (value) => {
    const idx = tokens.length;
    tokens.push(value);
    return `\u0000TOK${idx}\u0000`;
  };

  let out = input.replace(/`([^`]+)`/g, (match) => placeholder(match));

  out = out.replace(/\[([^\]]+)\]\(([^\s)]+)\)/g, (_, label, url) => {
    const safeUrl = sanitizeHttpUrl(url);
    if (!safeUrl) return label;
    return placeholder(`[${label}](${safeUrl})`);
  });

  out = out.replace(
    /(^|[\s（(「《、，。；：:！？!?\/])(@[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))(?=$|[\s（()）」》、，。；：:！？.,!?\/])/g,
    (_, prefix, handle) => `${prefix}\`${handle}\``,
  );

  return out.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] ?? '');
}

/**
 * Parse a YYYY-MM-DD string and compute weekday + Pacific DST aware schedule
 * string matching Zephyr Arch WG Tuesday / Thursday meeting times.
 */
export function getSessionMeta(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcNoon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = utcNoon.getUTCDay();

  const tzPart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    timeZoneName: 'short',
  })
    .formatToParts(utcNoon)
    .find((p) => p.type === 'timeZoneName')?.value;
  const isSummer = tzPart === 'PDT';

  const dateZh = `${year} 年 ${month} 月 ${day} 日`;

  if (weekday === 2) {
    return {
      isoDate,
      weekday,
      weekdayZh: '周二',
      sessionLabelZh: '周二场',
      sessionLabelEn: 'Tuesday Session',
      dateZh,
      timeSlotZh: isSummer
        ? 'UTC 15:00–16:00（北京时间 23:00–24:00）'
        : 'UTC 16:00–17:00（北京时间次日 00:00–01:00）',
    };
  }

  if (weekday === 4) {
    return {
      isoDate,
      weekday,
      weekdayZh: '周四',
      sessionLabelZh: '周四场',
      sessionLabelEn: 'Thursday Session',
      dateZh,
      timeSlotZh: isSummer
        ? 'UTC 12:00–13:00（北京时间 20:00–21:00）'
        : 'UTC 13:00–14:00（北京时间 21:00–22:00）',
    };
  }

  const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const wd = weekdayNames[weekday] ?? '';
  return {
    isoDate,
    weekday,
    weekdayZh: wd,
    sessionLabelZh: `${wd}特别场`,
    sessionLabelEn: 'Special Session',
    dateZh,
    timeSlotZh: isSummer ? 'UTC（夏令时）' : 'UTC（冬令时）',
  };
}

export function formatAgendaLabel(agendaUrl) {
  if (!agendaUrl) return '';
  const msgMatch = /lists\.zephyrproject\.org\/g\/devel\/message\/(\d+)/i.exec(agendaUrl);
  if (msgMatch) return `Groups.io #${msgMatch[1]}`;
  const topicMatch = /lists\.zephyrproject\.org\/g\/devel\/topic\/\d+#msg(\d+)/i.exec(agendaUrl);
  if (topicMatch) return `Groups.io #${topicMatch[1]}`;
  return 'Groups.io Agenda';
}

export function parseArchWgMinutes(rawText) {
  const normalized = String(rawText ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');

  const headers = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = DATE_HEADER_RE.exec(lines[i]);
    if (!m) continue;
    const month = MONTHS.get(m[1].toLowerCase());
    const day = Number(m[2]);
    const year = Number(m[3]);
    if (!month || day < 1 || day > 31) continue;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      continue;
    }
    const isoDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    headers.push({ lineIndex: i, isoDate, rawHeader: lines[i].trim() });
  }

  const meetings = [];
  const seenDates = new Set();

  for (let idx = 0; idx < headers.length; idx += 1) {
    const current = headers[idx];
    if (seenDates.has(current.isoDate)) continue;
    seenDates.add(current.isoDate);

    const nextLine = idx + 1 < headers.length ? headers[idx + 1].lineIndex : lines.length;
    const blockLines = lines.slice(current.lineIndex + 1, nextLine);

    let agendaUrl = '';
    let recordingUrl = '';
    const bodyLines = [];

    for (const line of blockLines) {
      const agendaMatch = /^\s*(?:[-*•]\s*)?Agenda\s*:\s*(.*)$/i.exec(line);
      if (agendaMatch && !agendaUrl) {
        const urlMatch = /(https?:\/\/[^\s)>]+)/i.exec(agendaMatch[1]);
        if (urlMatch) agendaUrl = sanitizeHttpUrl(urlMatch[1]);
        continue;
      }

      const recMatch = /^\s*(?:[-*•]\s*)?Recording\s*:\s*(.*)$/i.exec(line);
      if (recMatch && !recordingUrl) {
        const urlMatch = /(https?:\/\/[^\s)>]+)/i.exec(recMatch[1]);
        if (urlMatch) {
          recordingUrl = sanitizeHttpUrl(urlMatch[1]);
        } else {
          const bareToken = recMatch[1].trim();
          if (/^[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{8,}$/.test(bareToken)) {
            recordingUrl = `https://zoom.us/rec/share/${bareToken}`;
          }
        }
        continue;
      }

      bodyLines.push(line);
    }

    const bodyText = bodyLines.join('\n').trim();
    const compactBodyLen = bodyText.replace(/\s+/g, '').length;
    const hasSubstantiveNotes = compactBodyLen >= MIN_SUBSTANTIVE_CHARS;

    meetings.push({
      date: current.isoDate,
      rawHeader: current.rawHeader,
      agendaUrl,
      agendaLabel: formatAgendaLabel(agendaUrl),
      recordingUrl,
      bodyText,
      rawBlock: blockLines.join('\n').trim(),
      hasSubstantiveNotes,
      hasSyncableSource: hasSubstantiveNotes || Boolean(recordingUrl),
      session: getSessionMeta(current.isoDate),
    });
  }

  return meetings;
}

export function extractGitHubRefs(text) {
  const refs = new Map();

  for (const m of text.matchAll(
    /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(pull|issues)\/(\d+)/gi,
  )) {
    const owner = m[1];
    const repo = m[2];
    const number = Number(m[4]);
    const key = `${owner}/${repo}#${number}`;
    if (!refs.has(key)) {
      refs.set(key, { owner, repo, number });
    }
  }

  for (const m of text.matchAll(/(?:^|[\s(\[/])#(\d{4,7})(?=$|[\s)\],.:;])/g)) {
    const number = Number(m[1]);
    const key = `zephyrproject-rtos/zephyr#${number}`;
    if (!refs.has(key)) {
      refs.set(key, { owner: 'zephyrproject-rtos', repo: 'zephyr', number });
    }
  }

  return [...refs.values()].slice(0, 12);
}

async function fetchText(url, headers = {}, timeoutMs = 25000) {
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'missionhub-website-arch-wg-sync', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
  return resp.text();
}

function mergeCookiesFromResponse(resp, cookieJar) {
  const setCookies =
    typeof resp.headers.getSetCookie === 'function' ? resp.headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const pair = raw.split(';', 1)[0];
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!value) cookieJar.delete(name);
    else cookieJar.set(name, value);
  }
}

function serializeCookies(cookieJar) {
  return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function timestampToSeconds(ts) {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})/.exec(String(ts || '').trim());
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * Parse a Zoom WebVTT transcript fallback into structured utterances.
 */
export function parseWebVtt(vttText) {
  const normalized = String(vttText ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const utterances = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const [startRaw, endRaw] = lines[timeIdx].split('-->').map((s) => s.trim());
    const textLines = lines.slice(timeIdx + 1).join(' ').trim();
    if (!textLines) continue;

    const speakerMatch = /^([^:]{1,80}):\s+([\s\S]+)$/.exec(textLines);
    utterances.push({
      ts: startRaw || '',
      end_ts: endRaw || '',
      username: speakerMatch ? speakerMatch[1].trim() : 'Speaker',
      text: speakerMatch ? speakerMatch[2].trim() : textLines,
    });
  }

  return utterances;
}

/**
 * Format Zoom transcript utterances and chat messages into a compact,
 * speaker-merged, timestamped Markdown block suitable for LLM consumption.
 */
export function formatZoomTranscript(recordingData, maxChars = MAX_TRANSCRIPT_CHARS) {
  const utterances = Array.isArray(recordingData?.utterances) ? recordingData.utterances : [];
  const chatMessages = Array.isArray(recordingData?.chatMessages) ? recordingData.chatMessages : [];

  const mergedTurns = [];
  for (const u of utterances) {
    const text = String(u?.text ?? '').trim();
    if (!text) continue;
    const speaker = String(u?.username ?? 'Unknown').trim() || 'Unknown';
    const ts = String(u?.ts ?? '').split('.')[0];
    const sec = timestampToSeconds(ts);

    const prev = mergedTurns[mergedTurns.length - 1];
    if (prev && prev.speaker === speaker && sec - prev.lastSec <= 45) {
      prev.parts.push(text);
      prev.lastSec = sec;
    } else {
      mergedTurns.push({ speaker, startTs: ts, lastSec: sec, parts: [text] });
    }
  }

  const headerLines = [];
  if (recordingData?.topic) headerLines.push(`- 录屏标题：${recordingData.topic}`);
  if (recordingData?.startTime) headerLines.push(`- 录制开始时间：${recordingData.startTime}`);
  if (recordingData?.durationSec) {
    const mins = Math.round(recordingData.durationSec / 60);
    headerLines.push(
      `- 录屏总时长：约 ${mins} 分钟（共 ${utterances.length} 条语音片段，${chatMessages.length} 条聊天记录）`,
    );
  }

  const chatSection = chatMessages.length
    ? [
        '### 会议室聊天记录（Zoom Chat）',
        ...chatMessages.map(
          (c) =>
            `- [${c.time || ''}] ${c.sender || 'Unknown'}: ${String(c.content || '').replace(/\s+/g, ' ').trim()}`,
        ),
        '',
      ].join('\n')
    : '';

  const transcriptLines = mergedTurns.map(
    (t) => `[${t.startTs}] ${t.speaker}: ${t.parts.join(' ')}`,
  );
  let transcriptBody = transcriptLines.join('\n');

  if (transcriptBody.length > maxChars) {
    const headLen = Math.floor(maxChars * 0.65);
    const tailLen = maxChars - headLen - 80;
    transcriptBody = `${transcriptBody.slice(0, headLen)}\n\n[... 中间部分过长已截断 ...]\n\n${transcriptBody.slice(-tailLen)}`;
  }

  const sections = [];
  if (headerLines.length) sections.push(headerLines.join('\n'));
  if (chatSection) sections.push(chatSection);
  if (transcriptBody) {
    sections.push(`### 完整语音转写（按发言人与时间戳归并）\n${transcriptBody}`);
  }

  return sections.join('\n\n').trim();
}

/**
 * Fetch public Zoom cloud recording transcript and in-meeting chat log
 * directly from a Zoom share URL (https://zoom.us/rec/share/...).
 */
export async function fetchZoomRecordingTranscript(recordingUrl) {
  const safeUrl = sanitizeHttpUrl(recordingUrl);
  if (!safeUrl || !/zoom\.us\/rec\//i.test(safeUrl)) {
    return null;
  }

  const cookieJar = new Map();
  const baseHeaders = {
    'User-Agent': ZOOM_USER_AGENT,
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const shareResp = await fetch(safeUrl, {
    headers: baseHeaders,
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
  });
  mergeCookiesFromResponse(shareResp, cookieJar);
  if (!shareResp.ok) {
    throw new Error(`Zoom share page HTTP ${shareResp.status}`);
  }
  const shareHtml = await shareResp.text();

  let fileId = '';
  let playReferer = safeUrl;
  const playPathMatch = /\/rec\/play\/([^?&#"' ]+)/.exec(shareResp.url);
  if (playPathMatch) {
    fileId = playPathMatch[1];
    playReferer = shareResp.url;
  } else {
    const meetingIdMatch = /meetingId\s*:\s*'([^']+)'/.exec(shareHtml);
    if (!meetingIdMatch) {
      throw new Error(
        'Zoom share page did not expose recording meetingId (may require login or passcode)',
      );
    }
    const meetingId = meetingIdMatch[1];

    const shareInfoUrl = `https://zoom.us/nws/recording/1.0/play/share-info/${encodeURIComponent(meetingId)}?canPlayFromShare=true`;
    const shareInfoResp = await fetch(shareInfoUrl, {
      headers: {
        ...baseHeaders,
        Accept: 'application/json',
        Referer: safeUrl,
        Cookie: serializeCookies(cookieJar),
      },
      signal: AbortSignal.timeout(25000),
    });
    mergeCookiesFromResponse(shareInfoResp, cookieJar);
    if (!shareInfoResp.ok) {
      throw new Error(`Zoom share-info HTTP ${shareInfoResp.status}`);
    }
    const shareInfo = await shareInfoResp.json();
    const redirectUrl = shareInfo?.result?.redirectUrl;
    if (!shareInfo?.status || !redirectUrl) {
      throw new Error(`Zoom share-info failed: ${shareInfo?.errorMessage || 'missing redirectUrl'}`);
    }
    fileId = redirectUrl.replace(/^\/rec\/play\//, '').split('?')[0];
    playReferer = `https://zoom.us${redirectUrl}`;
  }

  const playInfoUrl = `https://zoom.us/nws/recording/1.0/play/info/${encodeURIComponent(fileId)}?canPlayFromShare=true&from=share_recording_detail&continueMode=true&componentName=rec-play`;
  const playInfoResp = await fetch(playInfoUrl, {
    headers: {
      ...baseHeaders,
      Accept: 'application/json',
      Referer: playReferer,
      Cookie: serializeCookies(cookieJar),
    },
    signal: AbortSignal.timeout(30000),
  });
  mergeCookiesFromResponse(playInfoResp, cookieJar);
  if (!playInfoResp.ok) {
    throw new Error(`Zoom play/info HTTP ${playInfoResp.status}`);
  }
  const playInfo = await playInfoResp.json();
  if (!playInfo?.status || !playInfo?.result) {
    throw new Error(`Zoom play/info failed: ${playInfo?.errorMessage || 'empty result'}`);
  }

  const res = playInfo.result;
  let utterances = Array.isArray(res.transcriptList) ? res.transcriptList : [];

  if (!utterances.length && res.transcriptUrl) {
    const vttUrl = res.transcriptUrl.startsWith('http')
      ? res.transcriptUrl
      : `https://zoom.us${res.transcriptUrl}`;
    const vttResp = await fetch(vttUrl, {
      headers: {
        ...baseHeaders,
        Referer: playReferer,
        Cookie: serializeCookies(cookieJar),
      },
      signal: AbortSignal.timeout(25000),
    });
    if (vttResp.ok) {
      utterances = parseWebVtt(await vttResp.text());
    }
  }

  const chatMessages = (Array.isArray(res.xmppList) ? res.xmppList : [])
    .filter((c) => c && !c.deleted && String(c.content || '').trim())
    .map((c) => ({
      time: String(c.timeFromMeetingStart || '').trim(),
      sender: String(c.senderName || 'Unknown').trim(),
      content: String(c.content || '').trim(),
    }));

  const data = {
    topic: String(res.meet?.topic || '').trim(),
    startTime: String(res.meet?.meetingStartTimeStr || '').trim(),
    durationSec: Number(res.duration || 0),
    utteranceCount: utterances.length,
    chatCount: chatMessages.length,
    utterances,
    chatMessages,
    screenShareRanges: Array.isArray(res.vttRanges?.share) ? res.vttRanges.share : [],
  };

  return {
    ...data,
    formattedText: formatZoomTranscript(data),
  };
}

export async function fetchGitHubContext(meeting, githubToken = '', extraText = '') {
  const refs = extractGitHubRefs(`${meeting.rawBlock}\n${extraText}`);
  if (!refs.length) return [];

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'missionhub-website-arch-wg-sync',
  };
  if (githubToken) {
    headers.Authorization = `Bearer ${githubToken}`;
  }

  const results = [];
  for (const ref of refs) {
    try {
      const apiUrl = `https://api.github.com/repos/${ref.owner}/${ref.repo}/issues/${ref.number}`;
      const resp = await fetch(apiUrl, {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      results.push({
        repo: `${ref.owner}/${ref.repo}`,
        number: ref.number,
        kind: data.pull_request ? 'PR' : 'Issue',
        title: String(data.title || '').trim(),
        state: String(data.state || '').trim(),
        author: data.user?.login ? `@${data.user.login}` : '',
        url: data.html_url || `https://github.com/${ref.owner}/${ref.repo}/issues/${ref.number}`,
      });
    } catch {
      // Best-effort enrichment only.
    }
  }
  return results;
}

function buildLlmPrompts(meeting, ghContext, zoomData = null) {
  const hasZoom = Boolean(zoomData && zoomData.utteranceCount > 0 && zoomData.formattedText);

  const systemPrompt = [
    '你是 MissionHub 开源社区的技术编辑，负责将 Zephyr Project 上游 Architecture Working Group（Arch WG）的会议录音录屏转写、会议室聊天记录与官方英文纪要整理为高质量、深入详实、工程化的中文会议整理，同时提供英文列表页标题与中英文检索关键词。',
    '',
    '严格要求：',
    '1. 只输出一个合法的 JSON 对象，不要包含 Markdown 代码块围栏或任何额外解释文本。',
    '2. 优先依据 Zoom 录屏完整语音转写与会议室聊天记录（第一手实录）深入提炼技术演示内容、架构分层、争论焦点、投票过程与具体发言人观点，并结合官方英文纪要和 GitHub PR/Issue 元数据交叉校对专有名词、GitHub `@handle` 与 PR/Issue 编号。',
    '3. 自动纠正语音转写（ASR）中的常见专有名词谐音误差（例如 Atmel/Admiral、I2C/ISQC、SMBus/SMS、Abstain/Epstein、Linumiz/LenMS、PMBus/PMBAS 等），绝不编造未提及的票数、人名、PR 编号或结论。',
    '4. 不要在 JSON 字段值中写入原始 HTML 标签（如 <strong>、<a>、<ul>）；如需行内代码请使用反引号 `code`，如需外链请使用 Markdown 语法 [文字](https://...)，人物优先使用 GitHub `@handle`（无明确 handle 时写全名或全名加公司）。',
    '5. 中文表述采用专业嵌入式/RTOS 工程术语，对于关键技术演示、投票和核心交锋，必须保留关键录屏时间戳（如 `00:48:30`）方便读者回看。',
    '6. 如果会议包含投票结果，必须清晰列出法定人数（Quorum）、赞成/反对/弃权票数、每位投票成员的表决态度与理由（如提及）、以及最终是否通过与后续治理边界。',
    '7. 深度与详实度要求（核心）：当具备完整 Zoom 语音转写与聊天记录时，严禁只写几句笼统概括！每个主要议题都必须拆分为多个结构化小节（通常 3–4 个 `subsections`），完整覆盖：(a) **问题背景与现有痛点**（为什么提出、当前 Zephyr 实现的局限）；(b) **技术方案与设计细节**（涉及的 API、Kconfig/Devicetree、数据结构、内存/时序/ABI 权衡及备选方案对比）；(c) **现场讨论交锋与发言人观点**（逐条还原核心维护者与发言人的具体质疑、反驳、妥协意见以及聊天框补充的链接与细节，附时间戳）；(d) **结论、投票与后续行动项（Action Items）**（明确修改要求、负责人与下一步计划）。整体中文整理篇幅应充分详实（单场完整会议通常在 2500–5000 字以上），让未参会的上游贡献者仅凭整理即可掌握完整技术脉络。',
  ].join('\n');

  const ghBlock = ghContext.length
    ? ghContext
        .map(
          (item) =>
            `- ${item.repo} ${item.kind} #${item.number} (${item.state}, ${item.author}): ${item.title} — ${item.url}`,
        )
        .join('\n')
    : '（无额外 GitHub 元数据，请直接依据会议实录与纪要中的链接与编号整理）';

  const zoomBlock = hasZoom
    ? zoomData.formattedText
    : '（本场次未能获取 Zoom 录屏语音转写，请仅依据官方英文纪要与 GitHub 元数据整理）';

  const docsBlock = meeting.bodyText
    ? meeting.bodyText
    : '（本场次 Google Docs 暂无文字纪要，请完全基于 Zoom 录屏语音转写与聊天记录整理）';

  const userPrompt = `请整理以下 Zephyr Architecture Working Group 会议实录并输出 JSON：

## 会议基本信息
- 日期：${meeting.date}（${meeting.session.dateZh}，${meeting.session.weekdayZh}，${meeting.session.sessionLabelZh}）
- 会议时间：${meeting.session.timeSlotZh}
- 官方议程：${meeting.agendaUrl || '无'}
- 会议录屏：${meeting.recordingUrl || '无'}
- 主数据源：${hasZoom ? 'Zoom 录屏语音转写 + 会议室聊天记录（交叉参考 Google Docs 纪要与 GitHub PR）' : 'Google Docs 官方英文纪要 + GitHub PR'}

## 关联 GitHub PR / Issue 元数据
${ghBlock}

## Zoom 录屏语音转写与会议室聊天记录（第一手实录）
${zoomBlock}

## 官方英文文字纪要（参考校对）
${docsBlock}

## 要求输出的 JSON 结构
{
  "date": "${meeting.date}",
  "title_zh": "列表页与文章标题用的精炼中文主题（不含日期前缀，约 20–45 字，概括本期主要议题）",
  "title_en": "English digest row title for the EN tab (concise, include key PR/Issue numbers like (#112993) & (#123217))",
  "description_zh": "用于 HTML meta description 的一句话中文摘要（以 '${meeting.session.dateZh} Zephyr Architecture Working Group ${meeting.session.sessionLabelZh}中文整理：' 开头，控制在 120 字内）",
  "search_zh": "空格分隔的中文列表检索关键词（小写，以 ${meeting.date} 开头，包含 PR/Issue 数字编号、英文关键术语和中文关键词）",
  "search_en": "space-separated lowercase search keywords for EN tab starting with ${meeting.date} and key terms/PR numbers",
  "tldr": [
    {
      "lead": "议题核心标题（如：Microchip PIC32CX USB 驱动投票通过（#112993 与 #125995））",
      "body": "1–2 句凝练结论"
    }
  ],
  "topics": [
    {
      "heading": "议题一：...",
      "chips": [
        {
          "label": "PR #112993（简短说明）",
          "url": "https://github.com/zephyrproject-rtos/zephyr/pull/112993"
        }
      ],
      "intro": "可选开场概述段落（无则空字符串）",
      "subsections": [
        {
          "heading": "可选小节标题（如 '1. 投票前讨论与结果'，只有一组要点时可留空字符串）",
          "paragraphs": ["可选段落"],
          "ordered": false,
          "bullets": [
            {
              "lead": "可选要点加粗前缀（无则空字符串）",
              "body": "要点正文，可含 \`code\`、@handle 与 [链接](https://...)",
              "subitems": ["可选嵌套子条目"]
            }
          ]
        }
      ]
    }
  ]
}`;

  return { systemPrompt, userPrompt };
}

function extractJsonObject(text) {
  const trimmed = String(text ?? '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
    if (fenceMatch) {
      return JSON.parse(fenceMatch[1].trim());
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('LLM response did not contain a valid JSON object');
  }
}

export function validateDigestSchema(digest, expectedDate) {
  if (!digest || typeof digest !== 'object') {
    throw new Error('Digest payload must be an object');
  }
  const requiredStrings = ['title_zh', 'title_en', 'description_zh', 'search_zh', 'search_en'];
  for (const field of requiredStrings) {
    if (typeof digest[field] !== 'string' || !digest[field].trim()) {
      throw new Error(`Digest missing required non-empty string field: ${field}`);
    }
  }
  if (expectedDate && digest.date && digest.date !== expectedDate) {
    throw new Error(`Digest date mismatch: expected ${expectedDate}, got ${digest.date}`);
  }
  if (!Array.isArray(digest.tldr) || digest.tldr.length === 0) {
    throw new Error('Digest must contain at least one tldr item');
  }
  if (!Array.isArray(digest.topics) || digest.topics.length === 0) {
    throw new Error('Digest must contain at least one topic');
  }
  for (const topic of digest.topics) {
    if (!topic || typeof topic.heading !== 'string' || !topic.heading.trim()) {
      throw new Error('Each topic must have a non-empty heading');
    }
  }
  return {
    ...digest,
    date: expectedDate || digest.date,
  };
}

export async function generateDigestWithLlm(meeting, ghContext, llmConfig, zoomData = null) {
  const { apiBase, apiKey, model } = llmConfig;
  if (!apiKey) {
    throw new Error('Missing LLM API key (set LLM_API_KEY, DEEPSEEK_API_KEY, or OPENAI_API_KEY)');
  }

  const endpoint = `${apiBase.replace(/\/+$/, '')}/chat/completions`;
  const { systemPrompt, userPrompt } = buildLlmPrompts(meeting, ghContext, zoomData);

  const requestBody = {
    model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const payload = attempt === 1 ? requestBody : { ...requestBody, response_format: undefined };
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(120000),
      });

      if (!resp.ok) {
        const errBody = await resp.text();
        if (attempt === 1 && resp.status === 400 && /response_format/i.test(errBody)) {
          lastErr = new Error(`HTTP ${resp.status}: ${errBody.slice(0, 300)}`);
          continue;
        }
        throw new Error(`LLM API HTTP ${resp.status}: ${errBody.slice(0, 500)}`);
      }

      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('LLM API returned empty message content');
      }
      const parsed = extractJsonObject(content);
      return validateDigestSchema(parsed, meeting.date);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function renderTopicMarkdown(topic) {
  const blocks = [];
  blocks.push(`## ${normalizeInlineMarkdown(topic.heading)}`);

  const chips = Array.isArray(topic.chips)
    ? topic.chips.filter((c) => c && c.label && sanitizeHttpUrl(c.url))
    : [];
  if (chips.length) {
    const chipLines = chips.map((chip) => {
      const label = String(chip.label).replace(/\s*↗\s*$/, '').trim();
      return `- [${label}](${sanitizeHttpUrl(chip.url)})`;
    });
    blocks.push(chipLines.join('\n'));
  }

  if (topic.intro && String(topic.intro).trim()) {
    blocks.push(normalizeInlineMarkdown(topic.intro));
  }

  const subsections = Array.isArray(topic.subsections) ? topic.subsections : [];
  for (const sub of subsections) {
    if (!sub || typeof sub !== 'object') continue;
    if (sub.heading && String(sub.heading).trim()) {
      blocks.push(`### ${normalizeInlineMarkdown(sub.heading)}`);
    }

    const paragraphs = Array.isArray(sub.paragraphs) ? sub.paragraphs : [];
    for (const p of paragraphs) {
      if (p && String(p).trim()) {
        blocks.push(normalizeInlineMarkdown(p));
      }
    }

    const bullets = Array.isArray(sub.bullets) ? sub.bullets : [];
    if (bullets.length) {
      const lines = [];
      let index = 1;
      for (const item of bullets) {
        if (!item) continue;
        const lead = typeof item === 'string' ? '' : String(item.lead ?? '').trim();
        const body = typeof item === 'string' ? item : String(item.body ?? '').trim();
        const subitems =
          typeof item === 'object' && Array.isArray(item.subitems)
            ? item.subitems.filter((s) => s && String(s).trim())
            : [];

        const headMd = lead
          ? `**${normalizeInlineMarkdown(lead)}**${body ? `：${normalizeInlineMarkdown(body)}` : ''}`
          : normalizeInlineMarkdown(body);

        if (headMd) {
          const prefix = sub.ordered ? `${index}. ` : '- ';
          index += 1;
          lines.push(`${prefix}${headMd}`);
          for (const s of subitems) {
            lines.push(`  - ${normalizeInlineMarkdown(s)}`);
          }
        }
      }
      if (lines.length) {
        blocks.push(lines.join('\n'));
      }
    }
  }

  return blocks.join('\n\n');
}

export function renderDigestMarkdownFile(digest, meeting) {
  const { date, session, agendaUrl, agendaLabel, recordingUrl } = meeting;

  const searchZh = digest.search_zh.toLowerCase().includes(date)
    ? digest.search_zh.trim()
    : `${date} ${digest.search_zh.trim()}`;
  const searchEn = digest.search_en.toLowerCase().includes(date)
    ? digest.search_en.trim()
    : `${date} ${digest.search_en.trim()}`;

  const highlights = digest.tldr
    .map((item) => {
      if (typeof item === 'string') {
        return { label: '核心结论', text: normalizeInlineMarkdown(item) };
      }
      const label = String(item.lead ?? '').trim() || '核心结论';
      const text = normalizeInlineMarkdown(item.body ?? '');
      return { label, text };
    })
    .filter((item) => item.text);

  const frontMatter = {
    date,
    session_zh: session.sessionLabelZh,
    session_en: session.sessionLabelEn,
    time_zh: session.timeSlotZh,
    title_zh: digest.title_zh.trim(),
    title_en: digest.title_en.trim(),
    description_zh: digest.description_zh.trim(),
    agenda_label: agendaLabel || '',
    agenda_url: agendaUrl || '',
    recording_url: recordingUrl || '',
    docs_url: ARCH_WG_DOCS_EDIT_URL,
    search_zh: searchZh,
    search_en: searchEn,
    highlights,
  };

  const yamlText = yaml.dump(frontMatter, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
  }).trimEnd();

  const body = digest.topics.map(renderTopicMarkdown).join('\n\n');
  return `---\n${yamlText}\n---\n\n${body}\n`;
}

export function verifyDigests(repoRoot) {
  try {
    const digests = loadZephyrDigests(repoRoot);
    return {
      ok: true,
      errors: [],
      dates: digests.map((d) => d.date),
    };
  } catch (err) {
    return {
      ok: false,
      errors: [err.message],
      dates: [],
    };
  }
}

function parseArgs(argv) {
  const opts = {
    repoRoot: process.cwd(),
    dates: [],
    lookbackDays: 14,
    maxMeetings: 4,
    force: false,
    dryRun: false,
    verify: false,
    skipGithub: false,
    skipZoom: false,
    requireZoom: false,
    fromJson: '',
    minutesFile: '',
    summaryOutput: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--repo-root') opts.repoRoot = path.resolve(argv[++i]);
    else if (arg === '--dates') {
      opts.dates = String(argv[++i] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === '--lookback-days') opts.lookbackDays = Number(argv[++i]);
    else if (arg === '--max-meetings') opts.maxMeetings = Number(argv[++i]);
    else if (arg === '--force') opts.force = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--verify') opts.verify = true;
    else if (arg === '--skip-github') opts.skipGithub = true;
    else if (arg === '--skip-zoom') opts.skipZoom = true;
    else if (arg === '--require-zoom') opts.requireZoom = true;
    else if (arg === '--from-json') opts.fromJson = path.resolve(argv[++i]);
    else if (arg === '--minutes-file') opts.minutesFile = path.resolve(argv[++i]);
    else if (arg === '--summary-output') opts.summaryOutput = path.resolve(argv[++i]);
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/sync-zephyr-arch-wg.mjs [options]

Options:
  --repo-root <dir>        Repository root (default: cwd)
  --dates <d1,d2>          Explicit YYYY-MM-DD meeting dates to sync
  --lookback-days <n>      Only consider meetings within the last N days (default: 14; 0 = unlimited)
  --max-meetings <n>       Maximum meetings to generate per run (default: 4)
  --force                  Regenerate even if meetings/zephyr/YYYY-MM-DD.md already exists
  --dry-run                Show candidate meetings without writing files
  --from-json <path>       Render from a structured JSON digest (object or array) without calling LLM
  --minutes-file <path>    Read raw Google Docs plain text from a local file
  --skip-github            Skip GitHub PR/Issue metadata enrichment
  --skip-zoom              Skip fetching Zoom cloud recording transcripts and chat logs
  --require-zoom           Fail if a meeting's Zoom recording transcript cannot be fetched
  --verify                 Validate all meetings/zephyr/*.md Markdown digests
  --summary-output <path>  Write Markdown summary of synced meetings to <path>
`);
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function isWithinLookback(isoDate, lookbackDays, now = new Date()) {
  if (!lookbackDays || lookbackDays <= 0) return true;
  const target = new Date(`${isoDate}T00:00:00Z`);
  const diffDays = (now.getTime() - target.getTime()) / (24 * 60 * 60 * 1000);
  return diffDays >= -1 && diffDays <= lookbackDays;
}

async function runCli(argv) {
  const opts = parseArgs(argv);

  if (opts.verify) {
    const report = verifyDigests(opts.repoRoot);
    if (!report.ok) {
      console.error('Digest verification failed:');
      for (const e of report.errors) console.error(`  - ${e}`);
      process.exit(1);
    }
    console.log(`Digest verification passed (${report.dates.length} meetings: ${report.dates.join(', ')}).`);
    return;
  }

  const rawMinutes = opts.minutesFile
    ? await fs.readFile(opts.minutesFile, 'utf8')
    : await fetchText(ARCH_WG_DOCS_EXPORT_URL);
  const allMeetings = parseArchWgMinutes(rawMinutes);
  const byDate = new Map(allMeetings.map((m) => [m.date, m]));

  const existingDigests = loadZephyrDigests(opts.repoRoot);
  const existingDates = new Set(existingDigests.map((d) => d.date));

  let prebuiltByDate = null;
  if (opts.fromJson) {
    const rawJson = JSON.parse(await fs.readFile(opts.fromJson, 'utf8'));
    const items = Array.isArray(rawJson) ? rawJson : [rawJson];
    prebuiltByDate = new Map();
    for (const item of items) {
      const validated = validateDigestSchema(item);
      if (!validated.date) throw new Error('--from-json entry is missing "date"');
      prebuiltByDate.set(validated.date, validated);
    }
  }

  let candidates;
  if (opts.dates.length) {
    candidates = opts.dates.map((d) => {
      const m = byDate.get(d);
      if (!m) throw new Error(`Meeting date ${d} not found in Google Docs minutes`);
      return m;
    });
  } else if (prebuiltByDate) {
    candidates = [...prebuiltByDate.keys()].map((d) => {
      const m = byDate.get(d);
      if (!m) throw new Error(`Meeting date ${d} from JSON not found in Google Docs minutes`);
      return m;
    });
  } else {
    candidates = allMeetings
      .filter((m) => m.hasSyncableSource)
      .filter((m) => isWithinLookback(m.date, opts.lookbackDays))
      .filter((m) => opts.force || !existingDates.has(m.date))
      .slice(0, opts.maxMeetings);
  }

  if (!candidates.length) {
    console.log('No new Zephyr Arch WG meetings to sync.');
    if (opts.summaryOutput) {
      await fs.writeFile(opts.summaryOutput, 'No new Zephyr Arch WG meetings found to sync.\n', 'utf8');
    }
    return;
  }

  candidates.sort((a, b) => a.date.localeCompare(b.date));

  if (opts.dryRun) {
    console.log('Dry run — candidate meetings to sync:');
    for (const m of candidates) {
      console.log(
        `  - ${m.date} (${m.session.sessionLabelZh}) | agenda=${m.agendaUrl || 'N/A'} | recording=${m.recordingUrl ? 'yes' : 'no'} | chars=${m.bodyText.length}`,
      );
    }
    return;
  }

  const llmConfig = {
    apiBase: process.env.LLM_API_BASE || DEFAULT_LLM_API_BASE,
    apiKey:
      process.env.LLM_API_KEY ||
      process.env.DEEPSEEK_API_KEY ||
      process.env.OPENAI_API_KEY ||
      '',
    model: process.env.LLM_MODEL || DEFAULT_LLM_MODEL,
  };
  const githubToken = process.env.GITHUB_TOKEN || '';

  const synced = [];
  for (const meeting of candidates) {
    console.log(`Syncing ${meeting.date} (${meeting.session.sessionLabelZh})...`);
    let digest;
    let zoomData = null;

    if (prebuiltByDate?.has(meeting.date)) {
      digest = prebuiltByDate.get(meeting.date);
    } else {
      if (!opts.skipZoom && meeting.recordingUrl) {
        try {
          zoomData = await fetchZoomRecordingTranscript(meeting.recordingUrl);
          if (zoomData?.utteranceCount) {
            console.log(
              `  Fetched Zoom recording transcript: ${zoomData.utteranceCount} utterances, ${zoomData.chatCount} chat messages.`,
            );
          } else {
            console.warn(`  Zoom recording ${meeting.date} returned 0 transcript utterances.`);
          }
        } catch (err) {
          if (opts.requireZoom) throw err;
          console.warn(
            `  Warning: failed to fetch Zoom recording for ${meeting.date}: ${err.message}`,
          );
        }
      }

      if (!zoomData?.utteranceCount && !meeting.hasSubstantiveNotes) {
        console.warn(
          `  Skipping ${meeting.date}: neither Zoom transcript nor written minutes are available yet.`,
        );
        continue;
      }

      const extraChatText = (zoomData?.chatMessages || []).map((c) => c.content).join('\n');
      const ghContext = opts.skipGithub
        ? []
        : await fetchGitHubContext(meeting, githubToken, extraChatText);
      digest = await generateDigestWithLlm(meeting, ghContext, llmConfig, zoomData);
    }

    const mdContent = renderDigestMarkdownFile(digest, meeting);
    const outPath = path.join(opts.repoRoot, 'meetings', 'zephyr', `${meeting.date}.md`);
    await fs.writeFile(outPath, mdContent, 'utf8');
    synced.push({ meeting, digest, zoomData });
  }

  if (!synced.length) {
    console.log('No meetings had ready transcripts or minutes to publish.');
    if (opts.summaryOutput) {
      await fs.writeFile(
        opts.summaryOutput,
        'No Zephyr Arch WG meetings had ready Zoom transcripts or minutes to publish.\n',
        'utf8',
      );
    }
    return;
  }

  const verifyReport = verifyDigests(opts.repoRoot);
  if (!verifyReport.ok) {
    throw new Error(`Post-sync verification failed:\n- ${verifyReport.errors.join('\n- ')}`);
  }

  const summaryLines = [
    '### Synced Zephyr Architecture WG Meetings',
    '',
    ...synced.flatMap(({ meeting, digest, zoomData }) => {
      const links = [
        meeting.agendaUrl ? `[Agenda](${meeting.agendaUrl})` : null,
        meeting.recordingUrl ? `[Zoom Recording](${meeting.recordingUrl})` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      const sourceNote = zoomData?.utteranceCount
        ? `（数据源：Zoom 录屏语音转写 ${zoomData.utteranceCount} 条 + 聊天 ${zoomData.chatCount} 条）`
        : '';
      const tldrBullets = (digest.tldr || []).map((item) => {
        const lead = typeof item === 'string' ? '' : String(item.lead ?? '').trim();
        const body = typeof item === 'string' ? item : String(item.body ?? '').trim();
        return lead ? `  - **${lead}**：${body}` : `  - ${body}`;
      });
      return [
        `- **${meeting.date}（${meeting.session.sessionLabelZh}）**：${digest.title_zh}${links ? `（${links}）` : ''}${sourceNote}`,
        ...tldrBullets,
      ];
    }),
    '',
  ];
  const summaryText = summaryLines.join('\n');
  console.log(summaryText);

  if (opts.summaryOutput) {
    await fs.writeFile(opts.summaryOutput, summaryText, 'utf8');
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
