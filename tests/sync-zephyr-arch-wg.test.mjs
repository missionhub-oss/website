// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadZephyrDigests } from '../scripts/lib/zephyr-digests.mjs';
import {
  extractGitHubRefs,
  formatZoomTranscript,
  getSessionMeta,
  normalizeInlineMarkdown,
  parseArchWgMinutes,
  parseWebVtt,
  renderDigestMarkdownFile,
  verifyDigests,
} from '../scripts/sync-zephyr-arch-wg.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('parseArchWgMinutes handles ordinals, colons, BOM, CRLF, and empty-note stubs', () => {
  const sample = [
    '\uFEFFZephyr Architecture WG',
    'Meeting Minutes',
    '',
    'December 10th, 2026',
    '* Agenda: https://lists.zephyrproject.org/g/devel/message/10397',
    '* Recording: https://zoom.us/rec/share/abc123.def456',
    '* Add PMBus support (#123217)',
    '- @ssekar15 presents PMBus support over SMBus and I2C with telemetry sensors and multi-rail paging.',
    '- Review continues in the PR and may return to a future Architecture WG session.',
    '',
    'September 17th, 2026:',
    'Agenda: https://lists.zephyrproject.org/g/devel/message/10308',
    'Recording: https://zoom.us/rec/share/xyz789.uvw012',
    '',
    'August 25, 2026:',
    'Agenda: https://lists.zephyrproject.org/g/devel/topic/120891899#msg10278',
    'Recording: mcGjNRRzNB2CRg-2E3yRSEXQND45XFRARTEoX58Yzopd5fTZ9NHbZkCs3orQkInR.c5mOf-4PQRgn2_A-',
    '- RFC: PSE subsystem discussion with @henrikbrixandersen and @stolniceanuiustin covering IEEE standard naming.',
  ].join('\r\n');

  const parsed = parseArchWgMinutes(sample);
  assert.equal(parsed.length, 3);

  assert.equal(parsed[0].date, '2026-12-10');
  assert.equal(parsed[0].agendaLabel, 'Groups.io #10397');
  assert.equal(parsed[0].recordingUrl, 'https://zoom.us/rec/share/abc123.def456');
  assert.equal(parsed[0].hasSubstantiveNotes, true);
  assert.equal(parsed[0].session.weekdayZh, '周四');

  assert.equal(parsed[1].date, '2026-09-17');
  assert.equal(parsed[1].hasSubstantiveNotes, false);

  assert.equal(parsed[2].date, '2026-08-25');
  assert.equal(parsed[2].agendaLabel, 'Groups.io #10278');
  assert.equal(
    parsed[2].recordingUrl,
    'https://zoom.us/rec/share/mcGjNRRzNB2CRg-2E3yRSEXQND45XFRARTEoX58Yzopd5fTZ9NHbZkCs3orQkInR.c5mOf-4PQRgn2_A-',
  );
  assert.equal(parsed[2].hasSubstantiveNotes, true);
});

test('getSessionMeta calculates Tuesday and Thursday winter/summer slots accurately', () => {
  const tueWinter = getSessionMeta('2026-12-08');
  assert.equal(tueWinter.weekdayZh, '周二');
  assert.equal(tueWinter.timeSlotZh, 'UTC 16:00–17:00（北京时间次日 00:00–01:00）');

  const thuWinter = getSessionMeta('2026-12-10');
  assert.equal(thuWinter.weekdayZh, '周四');
  assert.equal(thuWinter.timeSlotZh, 'UTC 13:00–14:00（北京时间 21:00–22:00）');

  const tueSummer = getSessionMeta('2026-07-07');
  assert.equal(tueSummer.weekdayZh, '周二');
  assert.equal(tueSummer.timeSlotZh, 'UTC 15:00–16:00（北京时间 23:00–24:00）');

  const thuSummer = getSessionMeta('2026-07-09');
  assert.equal(thuSummer.weekdayZh, '周四');
  assert.equal(thuSummer.timeSlotZh, 'UTC 12:00–13:00（北京时间 20:00–21:00）');
});

test('normalizeInlineMarkdown wraps @handles in backticks and strips unsafe URL schemes', () => {
  const rendered = normalizeInlineMarkdown(
    '由 @carlescufi 介绍 `clock_control_on()`。@jfischer-no（维护者）补充，详见 [PR #123](https://github.com/zephyrproject-rtos/zephyr/pull/123) 及 [bad](javascript:alert(1))。',
  );
  assert.match(rendered, /`@carlescufi`/);
  assert.match(rendered, /。`@jfischer-no`（维护者）/);
  assert.match(rendered, /`clock_control_on\(\)`/);
  assert.match(rendered, /\[PR #123\]\(https:\/\/github\.com\/zephyrproject-rtos\/zephyr\/pull\/123\)/);
  assert.doesNotMatch(rendered, /javascript:/);
});

test('parseWebVtt parses speaker-attributed WebVTT captions', () => {
  const vtt = [
    'WEBVTT',
    '',
    '1',
    '00:09:00.050 --> 00:09:01.910',
    'Carles Cufi: Hi, everyone.',
    '',
    '2',
    '00:09:02.060 --> 00:09:05.000',
    'Henrik Brix Andersen: Ready for the vote.',
  ].join('\n');

  const parsed = parseWebVtt(vtt);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].username, 'Carles Cufi');
  assert.equal(parsed[0].text, 'Hi, everyone.');
  assert.equal(parsed[1].ts, '00:09:02.060');
});

test('formatZoomTranscript merges consecutive turns and includes Zoom chat', () => {
  const formatted = formatZoomTranscript({
    topic: 'Zephyr: Architecture WG Thursday Meeting',
    startTime: 'Dec 10, 2026 12:51 PM',
    durationSec: 3600,
    utterances: [
      { ts: '00:09:00.050', username: 'Carles Cufi', text: 'Hi everyone.' },
      { ts: '00:09:05.000', username: 'Carles Cufi', text: 'Let us start the vote.' },
      { ts: '00:09:20.000', username: 'Henrik Brix Andersen', text: 'What is the timeline?' },
    ],
    chatMessages: [
      { time: '00:18:02', sender: 'Henrik Brix Andersen', content: 'Discord thread link' },
    ],
  });

  assert.match(formatted, /录屏标题：Zephyr: Architecture WG Thursday Meeting/);
  assert.match(formatted, /会议室聊天记录（Zoom Chat）/);
  assert.match(formatted, /\[00:09:00\] Carles Cufi: Hi everyone\. Let us start the vote\./);
  assert.match(formatted, /\[00:09:20\] Henrik Brix Andersen: What is the timeline\?/);
});

test('extractGitHubRefs deduplicates explicit and bare PR/issue numbers', () => {
  const refs = extractGitHubRefs(`
    https://github.com/zephyrproject-rtos/zephyr/pull/112993#issuecomment-7587981608
    Also discusses #112993, #125995 and https://github.com/zephyrproject-rtos/hal_renesas/pull/240
  `);
  assert.deepEqual(refs, [
    { owner: 'zephyrproject-rtos', repo: 'zephyr', number: 112993 },
    { owner: 'zephyrproject-rtos', repo: 'hal_renesas', number: 240 },
    { owner: 'zephyrproject-rtos', repo: 'zephyr', number: 125995 },
  ]);
});

test('renderDigestMarkdownFile produces valid Markdown loaded cleanly by loadZephyrDigests', () => {
  const sandboxRoot = path.join(REPO_ROOT, '.verify-site', 'test-sandbox');
  const zephyrDir = path.join(sandboxRoot, 'meetings', 'zephyr');
  fs.rmSync(sandboxRoot, { recursive: true, force: true });
  fs.mkdirSync(zephyrDir, { recursive: true });

  try {
    const meeting = {
      date: '2026-12-10',
      agendaUrl: 'https://lists.zephyrproject.org/g/devel/message/10397',
      agendaLabel: 'Groups.io #10397',
      recordingUrl: 'https://zoom.us/rec/share/test-recording',
      session: getSessionMeta('2026-12-10'),
    };
    const digest = {
      date: '2026-12-10',
      title_zh: '测试周四场标题',
      title_en: 'Test Thursday Session (#123217)',
      description_zh: '2026 年 12 月 10 日测试摘要。',
      search_zh: '2026-12-10 pmbus 123217 测试',
      search_en: '2026-12-10 pmbus 123217',
      tldr: [{ lead: '测试议题', body: '结论由 @carlescufi 总结。' }],
      topics: [
        {
          heading: '议题一：测试议题',
          chips: [{ label: 'PR #123217', url: 'https://github.com/zephyrproject-rtos/zephyr/pull/123217' }],
          intro: '开场说明。',
          subsections: [
            {
              heading: '1. 讨论要点',
              bullets: [{ lead: '架构方案', body: '基于 `SMBus` 与 `I2C` 实现。' }],
            },
          ],
        },
      ],
    };

    const md = renderDigestMarkdownFile(digest, meeting);
    const md2 = renderDigestMarkdownFile(digest, meeting);
    assert.equal(md, md2, 'Markdown generation must be deterministic');
    assert.doesNotMatch(md, /<div|<html|<!doctype/i, 'Generated digest must be pure Markdown without HTML');

    fs.writeFileSync(path.join(zephyrDir, '2026-12-10.md'), md, 'utf8');
    const loaded = loadZephyrDigests(sandboxRoot);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].date, '2026-12-10');
    assert.equal(loaded[0].sessionZh, '周四场');
    assert.match(loaded[0].highlights[0].textHtml, /<code>@carlescufi<\/code>/);
    assert.match(loaded[0].bodyHtml, /class="digest-pr-row"/);
    assert.match(loaded[0].bodyHtml, /<code>SMBus<\/code>/);
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
  }
});

test('repository existing Markdown digests pass verifyDigests', () => {
  const report = verifyDigests(REPO_ROOT);
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.ok(report.dates.includes('2026-12-10'));
});
