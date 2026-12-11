#!/usr/bin/env node
/**
 * Sync Zephyr Architecture Working Group meeting minutes from the official
 * Google Docs archive into MissionHub Website static HTML pages.
 *
 * Zero third-party dependencies (Node.js >= 20). Supports any OpenAI-compatible
 * chat completions API (defaulting to DeepSeek) as well as offline rendering
 * via --from-json and repository-wide integrity checks via --verify.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ARCH_WG_DOCS_ID = '1lv-8B5QE2m4FjBcvfqAXFIgQfW5oz6306zJ7GIZIWCk';
export const ARCH_WG_DOCS_EDIT_URL = `https://docs.google.com/document/d/${ARCH_WG_DOCS_ID}/edit`;
export const ARCH_WG_DOCS_EXPORT_URL = `https://docs.google.com/document/d/${ARCH_WG_DOCS_ID}/export?format=txt`;

const DEFAULT_LLM_API_BASE = 'https://api.deepseek.com/v1';
const DEFAULT_LLM_MODEL = 'deepseek-chat';
const MIN_SUBSTANTIVE_CHARS = 80;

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

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeHttpUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Safely render inline text containing backtick code spans (`code`),
 * markdown links ([text](https://...)), and bare @handles into HTML.
 */
export function renderInlineText(text) {
  const input = String(text ?? '').trim();
  if (!input) return '';

  const tokens = [];
  const placeholder = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000TOK${idx}\u0000`;
  };

  // 1. Extract backtick inline code first so links/@handles inside code stay raw.
  let out = input.replace(/`([^`]+)`/g, (_, code) =>
    placeholder(`<code>${escapeHtml(code)}</code>`),
  );

  // 2. Extract markdown links [label](url); only allow http(s) URLs.
  out = out.replace(/\[([^\]]+)\]\(([^\s)]+)\)/g, (_, label, url) => {
    const safeUrl = sanitizeHttpUrl(url);
    if (!safeUrl) return escapeHtml(label);
    return placeholder(
      `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
    );
  });

  // 3. Escape remaining plain text.
  out = escapeHtml(out);

  // 4. Wrap standalone GitHub-style @handles in <code>@handle</code>.
  out = out.replace(
    /(^|[\s（(「《、，。；：:！？!?\/])(@[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))(?=$|[\s）)」》、，。；：:！？.,!?\/])/g,
    (_, prefix, handle) => `${prefix}<code>${handle}</code>`,
  );

  // 5. Restore placeholders.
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
  const weekday = utcNoon.getUTCDay(); // 0=Sun, 2=Tue, 4=Thu

  // Zephyr Arch WG tracks Pacific Time (8:00 AM PT for Tuesday, 5:00 AM PT for Thursday).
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
      kickerZh: 'Zephyr Architecture WG · 周二场整理',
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
      kickerZh: 'Zephyr Architecture WG · 周四场整理',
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
    kickerZh: 'Zephyr Architecture WG · 会议整理',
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

/**
 * Parse the exported plain-text Google Doc into structured meeting entries
 * sorted newest-first (preserving source order).
 */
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
      session: getSessionMeta(current.isoDate),
    });
  }

  return meetings;
}

/**
 * Extract GitHub PR/Issue references from a meeting's notes.
 */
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

export async function fetchGitHubContext(meeting, githubToken = '') {
  const refs = extractGitHubRefs(meeting.rawBlock);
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

function buildLlmPrompts(meeting, ghContext) {
  const systemPrompt = [
    '你是 MissionHub 开源社区的技术编辑，负责将 Zephyr Project 上游 Architecture Working Group（Arch WG）的英文原始会议纪要整理为高质量、客观准确、工程化的中文会议整理，同时提供英文列表页标题与中英文检索关键词。',
    '',
    '严格要求：',
    '1. 只输出一个合法的 JSON 对象，不要包含 Markdown 代码块围栏或任何额外解释文本。',
    '2. 忠实于原始会议纪要与 GitHub PR/Issue 元数据，绝不编造未提及的投票结果、人名、PR 编号或结论。',
    '3. 不要在 JSON 字段值中写入原始 HTML 标签（如 <strong>、<a>、<ul>）；如需行内代码请使用反引号 `code`，如需外链请使用 Markdown 语法 [文字](https://...)，人物统一保留 @handle 形式。',
    '4. 中文表述采用专业嵌入式/RTOS 工程术语（如设备树、驱动维护者、技术升级仲裁、表决/投票、法定人数、弃权、返回码、抽象层等），风格与 MissionHub Zephyr 会议纪要保持一致。',
    '5. 如果会议包含投票结果，必须清晰列出法定人数（Quorum）、赞成/反对/弃权票数、每位投票成员的表决态度及最终是否通过。',
  ].join('\n');

  const ghBlock = ghContext.length
    ? ghContext
        .map(
          (item) =>
            `- ${item.repo} ${item.kind} #${item.number} (${item.state}, ${item.author}): ${item.title} — ${item.url}`,
        )
        .join('\n')
    : '（无额外 GitHub 元数据，请直接依据原始纪要中的链接与编号整理）';

  const userPrompt = `请整理以下 Zephyr Architecture Working Group 会议纪要并输出 JSON：

## 会议基本信息
- 日期：${meeting.date}（${meeting.session.dateZh}，${meeting.session.weekdayZh}，${meeting.session.sessionLabelZh}）
- 会议时间：${meeting.session.timeSlotZh}
- 官方议程：${meeting.agendaUrl || '无'}
- 会议录屏：${meeting.recordingUrl || '无'}

## 关联 GitHub PR / Issue 元数据
${ghBlock}

## 官方英文原始纪要
${meeting.bodyText}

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
    // Strip markdown code fence if wrapped.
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

export async function generateDigestWithLlm(meeting, ghContext, llmConfig) {
  const { apiBase, apiKey, model } = llmConfig;
  if (!apiKey) {
    throw new Error('Missing LLM API key (set LLM_API_KEY, DEEPSEEK_API_KEY, or OPENAI_API_KEY)');
  }

  const endpoint = `${apiBase.replace(/\/+$/, '')}/chat/completions`;
  const { systemPrompt, userPrompt } = buildLlmPrompts(meeting, ghContext);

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
        // Retry without response_format if the provider rejects json_object mode.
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

export async function extractAssetVersions(repoRoot, zephyrIndexHtml) {
  const tokensMatch = /styles\/tokens\.css\?v=([A-Za-z0-9._-]+)/.exec(zephyrIndexHtml);
  const mainCssMatch = /styles\/main\.css\?v=([A-Za-z0-9._-]+)/.exec(zephyrIndexHtml);
  const mainJsMatch = /scripts\/main\.mjs\?v=([A-Za-z0-9._-]+)/.exec(zephyrIndexHtml);

  let newsCssVer = '20261208';
  try {
    const zephyrDir = path.join(repoRoot, 'meetings', 'zephyr');
    const entries = await fs.readdir(zephyrDir, { withFileTypes: true });
    const dateDirs = entries
      .filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name))
      .map((e) => e.name)
      .sort()
      .reverse();
    if (dateDirs.length) {
      const latestHtml = await fs.readFile(path.join(zephyrDir, dateDirs[0], 'index.html'), 'utf8');
      const m = /styles\/news\.css\?v=([A-Za-z0-9._-]+)/.exec(latestHtml);
      if (m) newsCssVer = m[1];
    }
  } catch {
    // Keep default version.
  }

  return {
    tokensCss: tokensMatch ? tokensMatch[1] : '20261204c',
    mainCss: mainCssMatch ? mainCssMatch[1] : '20261210c',
    newsCss: newsCssVer,
    mainJs: mainJsMatch ? mainJsMatch[1] : '20261210c',
  };
}

function renderTopicHtml(topic) {
  const lines = [];
  lines.push(`            <h2>${renderInlineText(topic.heading)}</h2>`);

  const chips = Array.isArray(topic.chips)
    ? topic.chips.filter((c) => c && c.label && sanitizeHttpUrl(c.url))
    : [];
  if (chips.length) {
    lines.push('            <div class="digest-pr-row">');
    for (const chip of chips) {
      const label = chip.label.endsWith('↗')
        ? chip.label
        : chip.label.endsWith('）')
          ? `${chip.label}↗`
          : `${chip.label} ↗`;
      lines.push(
        `              <a class="digest-pr-chip" href="${escapeHtml(sanitizeHttpUrl(chip.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`,
      );
    }
    lines.push('            </div>');
  }

  if (topic.intro && String(topic.intro).trim()) {
    lines.push('');
    lines.push(`            <p>${renderInlineText(topic.intro)}</p>`);
  }

  const subsections = Array.isArray(topic.subsections) ? topic.subsections : [];
  for (const sub of subsections) {
    if (!sub || typeof sub !== 'object') continue;
    if (sub.heading && String(sub.heading).trim()) {
      lines.push('');
      lines.push(`            <h3>${renderInlineText(sub.heading)}</h3>`);
    }

    const paragraphs = Array.isArray(sub.paragraphs) ? sub.paragraphs : [];
    for (const p of paragraphs) {
      if (p && String(p).trim()) {
        lines.push('');
        lines.push(`            <p>${renderInlineText(p)}</p>`);
      }
    }

    const bullets = Array.isArray(sub.bullets) ? sub.bullets : [];
    if (bullets.length) {
      const listTag = sub.ordered ? 'ol' : 'ul';
      lines.push('');
      lines.push(`            <${listTag}>`);
      for (const item of bullets) {
        if (!item) continue;
        const lead = typeof item === 'string' ? '' : String(item.lead ?? '').trim();
        const body = typeof item === 'string' ? item : String(item.body ?? '').trim();
        const subitems =
          typeof item === 'object' && Array.isArray(item.subitems)
            ? item.subitems.filter((s) => s && String(s).trim())
            : [];

        const headHtml = lead
          ? `<strong>${renderInlineText(lead)}</strong>${body ? `：${renderInlineText(body)}` : ''}`
          : renderInlineText(body);

        if (subitems.length) {
          lines.push(`              <li>${headHtml}`);
          lines.push('                <ul>');
          for (const s of subitems) {
            lines.push(`                  <li>${renderInlineText(s)}</li>`);
          }
          lines.push('                </ul>');
          lines.push('              </li>');
        } else if (headHtml) {
          lines.push(`              <li>${headHtml}</li>`);
        }
      }
      lines.push(`            </${listTag}>`);
    }
  }

  return lines.join('\n');
}

export function renderDigestPage(digest, meeting, assetVersions) {
  const { date, session, agendaUrl, agendaLabel, recordingUrl } = meeting;
  const pageTitle = `${date} Zephyr Arch WG 会议整理｜MissionHub 开源社区`;
  const h1Title = `${date} 会议整理：${digest.title_zh}`;

  const metaRows = [
    `              <div>
                <dt>会议时间</dt>
                <dd><time datetime="${escapeHtml(date)}">${escapeHtml(session.dateZh)}（${escapeHtml(session.weekdayZh)}）</time> · ${escapeHtml(session.timeSlotZh)}</dd>
              </div>`,
  ];

  if (agendaUrl) {
    metaRows.push(`              <div>
                <dt>官方议程</dt>
                <dd><a class="text-link" href="${escapeHtml(agendaUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(agendaLabel || 'Groups.io')} ↗</a></dd>
              </div>`);
  }

  if (recordingUrl) {
    metaRows.push(`              <div>
                <dt>会议录屏</dt>
                <dd><a class="text-link" href="${escapeHtml(recordingUrl)}" target="_blank" rel="noopener noreferrer">Zoom Recording ↗</a></dd>
              </div>`);
  }

  metaRows.push(`              <div>
                <dt>官方英文纪要</dt>
                <dd><a class="text-link" href="${escapeHtml(ARCH_WG_DOCS_EDIT_URL)}" target="_blank" rel="noopener noreferrer">Google Docs ↗</a></dd>
              </div>`);

  const tldrHtml = digest.tldr
    .map((item) => {
      const lead = typeof item === 'string' ? '' : String(item.lead ?? '').trim();
      const body = typeof item === 'string' ? item : String(item.body ?? '').trim();
      const inner = lead
        ? `<strong>${renderInlineText(lead)}</strong>${body ? `：${renderInlineText(body)}` : ''}`
        : renderInlineText(body);
      return `              <li>${inner}</li>`;
    })
    .join('\n');

  const topicsHtml = digest.topics.map(renderTopicHtml).join('\n\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#F6F6F4">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(digest.description_zh)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(digest.description_zh)}">
  <meta property="og:type" content="article">
  <meta property="og:image" content="../../../assets/missionhub-logo-web.png">
  <link rel="icon" href="../../../assets/favicon.png" type="image/png">
  <link rel="stylesheet" href="../../../styles/tokens.css?v=${escapeHtml(assetVersions.tokensCss)}">
  <link rel="stylesheet" href="../../../styles/main.css?v=${escapeHtml(assetVersions.mainCss)}">
  <link rel="stylesheet" href="../../../styles/news.css?v=${escapeHtml(assetVersions.newsCss)}">
</head>
<body id="top" data-page="meetings-zephyr-digest">
  <a class="skip-link" href="#main" data-i18n="skip">跳转到正文</a>

  <header class="site-header">
    <div class="shell header-inner">
      <a class="brand" href="../../../" aria-label="MissionHub 开源社区首页" data-i18n-aria-label="nav.homeAria">
        <img class="brand-logo" src="../../../assets/missionhub-logo-web.png" width="44" height="44" alt="MissionHub Logo">
        <span class="brand-name">Mission<span>Hub</span></span>
      </a>

      <nav class="main-nav" id="main-nav" aria-label="主导航" data-i18n-aria-label="nav.aria">
        <a href="../../../" data-i18n="nav.home">首页</a>
        <a href="../../" aria-current="page" data-i18n="nav.meetings">会议</a>
        <a href="../../../courses/" data-i18n="nav.courses">课程</a>
        <a href="../../../news/" data-i18n="nav.news">新闻</a>
        <a href="../../../mascot/" data-i18n="nav.mascot">吉祥物</a>
        <a href="../../../#join" data-i18n="nav.join">加入社群</a>
      </nav>

      <div class="header-actions">
        <a class="icon-btn" href="https://github.com/missionhub-oss" target="_blank" rel="noopener noreferrer" aria-label="MissionHub GitHub">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.35 9.35 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.59.69.49A10.27 10.27 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z"/>
          </svg>
        </a>
        <button type="button" class="lang-toggle" id="lang-toggle" aria-label="Switch to English">EN</button>
        <a class="header-cta" href="https://missionhub-oss.github.io/mfcp/" target="_blank" rel="noopener noreferrer">
          <span data-i18n="nav.mfcp">开源人才培养</span>
          <span class="header-cta-arrow" aria-hidden="true">↗</span>
        </a>
        <button type="button" class="menu-toggle" id="menu-toggle" aria-expanded="false" aria-controls="main-nav" aria-label="打开导航菜单">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path class="i-open" d="M4 7h16M4 12h16M4 17h16"/>
            <path class="i-close" d="M6 6l12 12M18 6L6 18" hidden/>
          </svg>
        </button>
      </div>
    </div>
  </header>

  <main id="main">
    <div class="meetings-subnav-wrap">
      <nav class="shell meetings-subnav" aria-label="会议分区导航" data-i18n-aria-label="meetings.subnavAria">
        <a href="../../"><span class="subnav-dot" aria-hidden="true"></span><span data-i18n="meetings.tabAll">全部会议</span></a>
        <a href="../../mfcp/"><span class="subnav-dot" aria-hidden="true"></span><span data-i18n="meetings.tabMfcp">MFCP 会议</span></a>
        <a href="../" aria-current="page"><span class="subnav-dot" aria-hidden="true"></span><span data-i18n="meetings.tabZephyr">Zephyr 会议</span></a>
        <a href="../../linux/"><span class="subnav-dot" aria-hidden="true"></span><span data-i18n="meetings.tabLinux">Linux 会议</span></a>
      </nav>
    </div>

    <section class="news-main">
      <div class="shell">
        <article class="news-post">
          <nav class="news-breadcrumb" aria-label="当前位置" data-i18n-aria-label="news.breadcrumb">
            <a href="../../" data-i18n="nav.meetings">会议</a>
            <span aria-hidden="true">/</span>
            <a href="../" data-i18n="meetings.tabZephyr">Zephyr 会议</a>
            <span aria-hidden="true">/</span>
            <span>${escapeHtml(date)}</span>
          </nav>

          <header class="news-post-heading">
            <p class="news-kicker">${escapeHtml(session.kickerZh)}</p>
            <h1 lang="zh-CN">${escapeHtml(h1Title)}</h1>
            <dl class="news-post-meta">
${metaRows.join('\n')}
            </dl>
          </header>

          <section class="digest-summary-box" aria-labelledby="digest-tldr">
            <h2 id="digest-tldr">本期核心结论速览</h2>
            <ul>
${tldrHtml}
            </ul>
          </section>

          <div class="news-body digest-body" lang="zh-CN">
${topicsHtml}
          </div>

          <footer class="news-post-footer">
            <a class="news-read-link" href="../">← <span data-i18n="zephyr.digestBack">返回 Zephyr 会议页</span></a>
          </footer>
        </article>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="shell">
      <div class="footer-top">
        <div>
          <a class="footer-brand" href="../../../" aria-label="MissionHub 开源社区首页" data-i18n-aria-label="nav.homeAria">
            <img src="../../../assets/missionhub-logo-web.png" width="52" height="52" alt="MissionHub">
            <span class="footer-brand-name">MissionHub</span>
          </a>
          <p class="footer-tagline" data-i18n="footer.tagline">聚焦 Linux、Yocto 与 Zephyr，共建关键任务开源底座。</p>
        </div>
        <div class="footer-cols">
          <div class="footer-col">
            <h4 data-i18n="footer.col1">社区</h4>
            <ul>
              <li><a href="https://github.com/missionhub-oss" target="_blank" rel="noopener noreferrer" data-i18n="footer.org">GitHub 组织</a></li>
              <li><a href="../../" data-i18n="footer.meetings">社区会议</a></li>
              <li><a href="../../../courses/" data-i18n="footer.courses">社区课程</a></li>
              <li><a href="../../../news/" data-i18n="footer.news">社区新闻</a></li>
              <li><a href="../../../mascot/" data-i18n="footer.mascot">官方吉祥物</a></li>
              <li><a href="https://github.com/missionhub-oss/website" target="_blank" rel="noopener noreferrer" data-i18n="footer.website">官网源码</a></li>
            </ul>
          </div>
          <div class="footer-col">
            <h4 data-i18n="footer.col2">方向</h4>
            <ul>
              <li><a href="https://www.kernel.org/" target="_blank" rel="noopener noreferrer">Linux</a></li>
              <li><a href="https://www.yoctoproject.org/" target="_blank" rel="noopener noreferrer">Yocto Project</a></li>
              <li><a href="https://zephyrproject.org/" target="_blank" rel="noopener noreferrer">Zephyr</a></li>
            </ul>
          </div>
          <div class="footer-col">
            <h4 data-i18n="footer.col3">联系</h4>
            <ul>
              <li><a href="https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=d5cqd95c-407b-4c87-8bb0-fd7293fa0193" target="_blank" rel="noopener noreferrer" data-i18n="footer.feishu">飞书总群</a></li>
              <li><a href="https://qm.qq.com/cgi-bin/qm/qr?k=DpS5erdc25CDHmeMSxemwEwOamfLgsrz&jump_from=webapi&authKey=arTIey5FWXOjObYDrJ8FkuXv52/ayr9y1vBY9cgYJDSACAUcsMVzrU2rVgBEz0X8" target="_blank" rel="noopener noreferrer" data-i18n="footer.qqCentral">QQ 华中群</a></li>
              <li><a href="https://qm.qq.com/cgi-bin/qm/qr?k=p383JbGseaJN-qWQGw4dKzHKdX5qCqI0&jump_from=webapi&authKey=NeNfolNH6fvygzs5mfVKJO/a0HYEXeFpgHVaaf8QXzhfIfEnRNvSEk+EeZdsCcvk" target="_blank" rel="noopener noreferrer" data-i18n="footer.qqSouth">QQ 华南群</a></li>
              <li><a href="https://qm.qq.com/cgi-bin/qm/qr?k=mg_2JkSrmyY6ln25R0dKMd-_ajJeOsoQ&jump_from=webapi&authKey=wqyDrb7cP/vRTHkRsJuTyilaxbNNqZU6O71IJaFs8H4dpgr6nJj9vsHyTNV6hGmW" target="_blank" rel="noopener noreferrer" data-i18n="footer.qqNorth">QQ 华北群</a></li>
            </ul>
          </div>
        </div>
      </div>
      <div class="footer-bottom">
        <span data-i18n="footer.copy">© 2026 MissionHub 开源社区 · Process Mission</span>
        <a href="https://github.com/missionhub-oss" target="_blank" rel="noopener noreferrer">github.com/missionhub-oss ↗</a>
      </div>
    </div>
  </footer>

  <script type="module" src="../../../scripts/main.mjs?v=${escapeHtml(assetVersions.mainJs)}"></script>
</body>
</html>
`;
}

function renderZhRow(digest, meeting) {
  const links = [
    `                  <a href="./${escapeHtml(meeting.date)}/" data-i18n="zephyr.digestReadShort">纪要 →</a>`,
  ];
  if (meeting.agendaUrl) {
    links.push(
      `                  <a href="${escapeHtml(meeting.agendaUrl)}" target="_blank" rel="noopener noreferrer" data-i18n="zephyr.digestAgendaShort">议程 ↗</a>`,
    );
  }
  if (meeting.recordingUrl) {
    links.push(
      `                  <a href="${escapeHtml(meeting.recordingUrl)}" target="_blank" rel="noopener noreferrer" data-i18n="zephyr.digestRecording">录屏 ↗</a>`,
    );
  }

  const search = digest.search_zh.toLowerCase().includes(meeting.date)
    ? digest.search_zh
    : `${meeting.date} ${digest.search_zh}`;

  return `              <li data-search="${escapeHtml(search)}">
                <time datetime="${escapeHtml(meeting.date)}">${escapeHtml(meeting.date)}</time>
                <a class="digest-row-title" href="./${escapeHtml(meeting.date)}/">${escapeHtml(digest.title_zh)}</a>
                <div class="digest-row-links">
${links.join('\n')}
                </div>
              </li>`;
}

function renderEnRow(digest, meeting) {
  const links = [];
  if (meeting.agendaUrl) {
    links.push(
      `                  <a href="${escapeHtml(meeting.agendaUrl)}" target="_blank" rel="noopener noreferrer">Agenda ↗</a>`,
    );
  }
  if (meeting.recordingUrl) {
    links.push(
      `                  <a href="${escapeHtml(meeting.recordingUrl)}" target="_blank" rel="noopener noreferrer">Recording ↗</a>`,
    );
  }
  links.push(
    `                  <a href="${escapeHtml(ARCH_WG_DOCS_EDIT_URL)}" target="_blank" rel="noopener noreferrer">Docs ↗</a>`,
  );

  const search = digest.search_en.toLowerCase().includes(meeting.date)
    ? digest.search_en
    : `${meeting.date} ${digest.search_en}`;

  return `              <li data-search="${escapeHtml(search)}">
                <time datetime="${escapeHtml(meeting.date)}">${escapeHtml(meeting.date)}</time>
                <a class="digest-row-title" href="${escapeHtml(ARCH_WG_DOCS_EDIT_URL)}" target="_blank" rel="noopener noreferrer">${escapeHtml(digest.title_en)}</a>
                <div class="digest-row-links">
${links.join('\n')}
                </div>
              </li>`;
}

function upsertDigestPanel(indexHtml, panelId, date, newItemHtml) {
  const panelRe = new RegExp(
    `(<div id="${panelId}"[\\s\\S]*?<ul class="digest-rows">\\n)([\\s\\S]*?)(\\n            <\\/ul>)`,
  );
  const match = panelRe.exec(indexHtml);
  if (!match) {
    throw new Error(`Could not locate #${panelId} .digest-rows in meetings/zephyr/index.html`);
  }

  const existingBody = match[2];
  const liRe = / {14}<li\b[\s\S]*?<\/li>/g;
  const rows = [];
  for (const m of existingBody.matchAll(liRe)) {
    const html = m[0];
    const dtMatch = /<time datetime="(\d{4}-\d{2}-\d{2})">/.exec(html);
    const rowDate = dtMatch ? dtMatch[1] : '';
    if (rowDate !== date) {
      rows.push({ date: rowDate, html });
    }
  }
  rows.push({ date, html: newItemHtml });
  rows.sort((a, b) => b.date.localeCompare(a.date));

  const updatedBody = rows.map((r) => r.html).join('\n');
  return indexHtml.replace(panelRe, `$1${updatedBody}$3`);
}

export function updateZephyrIndexHtml(indexHtml, digest, meeting) {
  let updated = upsertDigestPanel(indexHtml, 'digest-panel-zh', meeting.date, renderZhRow(digest, meeting));
  updated = upsertDigestPanel(updated, 'digest-panel-en', meeting.date, renderEnRow(digest, meeting));
  return updated;
}

export function extractPanelDates(indexHtml, panelId) {
  const panelRe = new RegExp(
    `<div id="${panelId}"[\\s\\S]*?<ul class="digest-rows">([\\s\\S]*?)<\\/ul>`,
  );
  const match = panelRe.exec(indexHtml);
  if (!match) return [];
  return [...match[1].matchAll(/<time datetime="(\d{4}-\d{2}-\d{2})">/g)].map((m) => m[1]);
}

export async function verifyDigests(repoRoot) {
  const errors = [];
  const zephyrDir = path.join(repoRoot, 'meetings', 'zephyr');
  const indexPath = path.join(zephyrDir, 'index.html');
  const indexHtml = await fs.readFile(indexPath, 'utf8');

  const zhDates = extractPanelDates(indexHtml, 'digest-panel-zh');
  const enDates = extractPanelDates(indexHtml, 'digest-panel-en');

  const checkOrderAndUniq = (label, dates) => {
    const seen = new Set();
    for (let i = 0; i < dates.length; i += 1) {
      if (seen.has(dates[i])) errors.push(`${label} contains duplicate date: ${dates[i]}`);
      seen.add(dates[i]);
      if (i > 0 && dates[i - 1] < dates[i]) {
        errors.push(`${label} is not sorted newest-first around ${dates[i - 1]} -> ${dates[i]}`);
      }
    }
  };
  checkOrderAndUniq('digest-panel-zh', zhDates);
  checkOrderAndUniq('digest-panel-en', enDates);

  if (JSON.stringify(zhDates) !== JSON.stringify(enDates)) {
    errors.push(`ZH and EN digest panel dates differ: zh=[${zhDates.join(',')}] vs en=[${enDates.join(',')}]`);
  }

  const dirEntries = await fs.readdir(zephyrDir, { withFileTypes: true });
  const diskDates = dirEntries
    .filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();

  for (const date of diskDates) {
    if (!zhDates.includes(date)) {
      errors.push(`meetings/zephyr/${date}/index.html is missing from #digest-panel-zh`);
    }
    const pagePath = path.join(zephyrDir, date, 'index.html');
    const html = await fs.readFile(pagePath, 'utf8');
    const requiredMarkers = [
      '<!doctype html>',
      '<title>',
      'name="description"',
      'id="digest-tldr"',
      'class="news-body digest-body"',
      'href="../"',
      `datetime="${date}"`,
    ];
    for (const marker of requiredMarkers) {
      if (!html.includes(marker)) {
        errors.push(`meetings/zephyr/${date}/index.html missing required marker: ${marker}`);
      }
    }
  }

  for (const date of zhDates) {
    if (!diskDates.includes(date)) {
      errors.push(`#digest-panel-zh references ./${date}/ but meetings/zephyr/${date}/index.html does not exist`);
    }
  }

  return { ok: errors.length === 0, errors, dates: diskDates };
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
    else if (arg === '--from-json') opts.fromJson = path.resolve(argv[++i]);
    else if (arg === '--minutes-file') opts.minutesFile = path.resolve(argv[++i]);
    else if (arg === '--summary-output') opts.summaryOutput = path.resolve(argv[++i]);
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node .github/scripts/sync-zephyr-arch-wg.mjs [options]

Options:
  --repo-root <dir>        Repository root (default: cwd)
  --dates <d1,d2>          Explicit YYYY-MM-DD meeting dates to sync
  --lookback-days <n>      Only consider meetings within the last N days (default: 14; 0 = unlimited)
  --max-meetings <n>       Maximum meetings to generate per run (default: 4)
  --force                  Regenerate even if meetings/zephyr/YYYY-MM-DD/ already exists
  --dry-run                Show candidate meetings without writing files
  --from-json <path>       Render from a structured JSON digest (object or array) without calling LLM
  --minutes-file <path>    Read raw Google Docs plain text from a local file
  --skip-github            Skip GitHub PR/Issue metadata enrichment
  --verify                 Validate all existing digests and meetings/zephyr/index.html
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
    const report = await verifyDigests(opts.repoRoot);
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

  const indexPath = path.join(opts.repoRoot, 'meetings', 'zephyr', 'index.html');
  let indexHtml = await fs.readFile(indexPath, 'utf8');
  const existingDates = new Set(extractPanelDates(indexHtml, 'digest-panel-zh'));
  const assetVersions = await extractAssetVersions(opts.repoRoot, indexHtml);

  // Offline / pre-generated structured JSON path.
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
      .filter((m) => m.hasSubstantiveNotes)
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

  // Process oldest-to-newest so index updates and logs stay chronological.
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
    if (prebuiltByDate?.has(meeting.date)) {
      digest = prebuiltByDate.get(meeting.date);
    } else {
      const ghContext = opts.skipGithub ? [] : await fetchGitHubContext(meeting, githubToken);
      digest = await generateDigestWithLlm(meeting, ghContext, llmConfig);
    }

    const outDir = path.join(opts.repoRoot, 'meetings', 'zephyr', meeting.date);
    await fs.mkdir(outDir, { recursive: true });
    const pageHtml = renderDigestPage(digest, meeting, assetVersions);
    await fs.writeFile(path.join(outDir, 'index.html'), pageHtml, 'utf8');

    indexHtml = updateZephyrIndexHtml(indexHtml, digest, meeting);
    synced.push({ meeting, digest });
  }

  await fs.writeFile(indexPath, indexHtml, 'utf8');

  const verifyReport = await verifyDigests(opts.repoRoot);
  if (!verifyReport.ok) {
    throw new Error(`Post-sync verification failed:\n- ${verifyReport.errors.join('\n- ')}`);
  }

  const summaryLines = [
    '### Synced Zephyr Architecture WG Meetings',
    '',
    ...synced.map(({ meeting, digest }) => {
      const links = [
        meeting.agendaUrl ? `[Agenda](${meeting.agendaUrl})` : null,
        meeting.recordingUrl ? `[Zoom Recording](${meeting.recordingUrl})` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      return `- **${meeting.date}（${meeting.session.sessionLabelZh}）**：${digest.title_zh}${links ? `（${links}）` : ''}`;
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
