// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import yaml from 'js-yaml';
import { buildSite } from '../scripts/build.mjs';
import { checkSite } from '../scripts/check.mjs';
import { renderDigestMarkdown } from '../scripts/lib/zephyr-digests.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('checkSite validates source tree, builds dist, and preserves all MissionHub URIs', () => {
  const result = checkSite({ repoRoot: REPO_ROOT });
  assert.ok(result.newsCount >= 24, `Expected >= 24 news articles, got ${result.newsCount}`);
  assert.ok(result.digestCount >= 7, `Expected >= 7 Zephyr digests, got ${result.digestCount}`);

  const distDir = result.outDir;
  const expectedPages = [
    'index.html',
    'meetings/index.html',
    'meetings/mfcp/index.html',
    'meetings/zephyr/index.html',
    'meetings/zephyr/2026-12-10/index.html',
    'meetings/linux/index.html',
    'courses/index.html',
    'news/index.html',
    'news/2026-12-08-hust-whu-open-source-lecture/index.html',
    'mascot/index.html',
  ];
  for (const rel of expectedPages) {
    assert.ok(fs.existsSync(path.join(distDir, rel)), `Missing built page: dist/${rel}`);
  }

  const mascot$ = cheerio.load(fs.readFileSync(path.join(distDir, 'mascot/index.html'), 'utf8'));
  assert.equal(mascot$('.sticker-anim-card').length, 3);
  assert.equal(mascot$('.sticker-static-grid .sticker-card').length, 8);

  const courses$ = cheerio.load(fs.readFileSync(path.join(distDir, 'courses/index.html'), 'utf8'));
  assert.equal(courses$('.course-card').length, 19);
  assert.equal(courses$('#courses-search').length, 1);
  assert.equal(courses$('.course-tag-chip').length, 0);
  assert.equal(courses$('#replays .guide-card').length, 6);
});

test('Zephyr meetings index renders ZH and EN panels in matching reverse-chronological order', () => {
  const { outDir } = buildSite({ repoRoot: REPO_ROOT });
  const html = fs.readFileSync(path.join(outDir, 'meetings', 'zephyr', 'index.html'), 'utf8');
  const $ = cheerio.load(html);

  const zhDates = $('#digest-panel-zh .digest-rows time')
    .map((_, el) => $(el).attr('datetime'))
    .get();
  const enDates = $('#digest-panel-en .digest-rows time')
    .map((_, el) => $(el).attr('datetime'))
    .get();

  assert.ok(zhDates.length >= 7);
  assert.deepEqual(zhDates, enDates);
  const sorted = [...zhDates].sort((a, b) => b.localeCompare(a));
  assert.deepEqual(zhDates, sorted);
  assert.ok(zhDates[0] >= '2026-12-10', `Expected newest digest >= 2026-12-10, got ${zhDates[0]}`);
});

test('renderDigestMarkdown converts PR link lists under h2 into digest-pr-chip rows and sanitizes unsafe HTML', () => {
  const md = [
    '## 议题一：测试芯片',
    '',
    '- [PR #12345（示例）](https://github.com/zephyrproject-rtos/zephyr/pull/12345)',
    '- [会议回贴记录](https://github.com/zephyrproject-rtos/zephyr/pull/12345#issuecomment-1)',
    '',
    '由 `@carlescufi` 介绍 `clock_control`。<script>alert(1)</script>',
    '',
    '- 普通条目：[外部链接](https://example.com)',
  ].join('\n');

  const html = renderDigestMarkdown(md);
  const $ = cheerio.load(html);
  assert.equal($('.digest-pr-row .digest-pr-chip').length, 2);
  assert.equal($('script').length, 0);
  assert.match(html, /<code>@carlescufi<\/code>/);
  assert.match(html, /<ul>\s*<li>普通条目/);
});

test('GitHub Actions workflow YAML files parse without syntax errors', () => {
  const wfDir = path.join(REPO_ROOT, '.github', 'workflows');
  const files = fs.readdirSync(wfDir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
  assert.ok(files.includes('pages.yml'));
  assert.ok(files.includes('ci.yml'));
  assert.ok(files.includes('sync-zephyr-arch-wg.yml'));
  for (const file of files) {
    const parsed = yaml.load(fs.readFileSync(path.join(wfDir, file), 'utf8'));
    assert.ok(parsed && typeof parsed === 'object', `Workflow ${file} did not parse to an object`);
  }
});
