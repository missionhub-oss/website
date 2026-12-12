// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import escapeHtml from 'escape-html';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DOCS_URL = 'https://docs.google.com/document/d/1lv-8B5QE2m4FjBcvfqAXFIgQfW5oz6306zJ7GIZIWCk/edit';

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function coerceDateString(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return typeof value === 'string' ? value.trim() : value;
}

const optionalUrl = z.preprocess(
  (v) => (v === null || v === undefined || String(v).trim() === '' ? '' : String(v).trim()),
  z.union([z.literal(''), z.string().url()]),
);

const highlightSchema = z.object({
  label: z.string().trim().min(1),
  text: z.string().trim().min(1),
});

const digestFrontMatterSchema = z.object({
  date: z.preprocess(coerceDateString, z.string().regex(DATE_RE, 'Expected YYYY-MM-DD')),
  session_zh: z.string().trim().min(1),
  session_en: z.string().trim().min(1).optional(),
  time_zh: z.string().trim().min(1),
  title_zh: z.string().trim().min(1),
  title_en: z.string().trim().min(1),
  description_zh: z.string().trim().min(1),
  agenda_label: z.string().trim().optional().default(''),
  agenda_url: optionalUrl.optional().default(''),
  recording_url: optionalUrl.optional().default(''),
  docs_url: optionalUrl.optional().default(DEFAULT_DOCS_URL),
  search_zh: z.string().trim().optional().default(''),
  search_en: z.string().trim().optional().default(''),
  highlights: z.array(highlightSchema).optional().default([]),
});

export function formatDigestDateZh(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const weekday = WEEKDAY_ZH[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${year} 年 ${month} 月 ${day} 日（${weekday}）`;
}

function createLinkRenderer() {
  const renderer = new marked.Renderer();
  renderer.link = function ({ href, title, tokens }) {
    const label = this.parser.parseInline(tokens);
    const safeHref = escapeHtml(href || '');
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    const isExternal = /^https?:\/\//i.test(href || '');
    const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${safeHref}"${titleAttr}${externalAttrs}>${label}</a>`;
  };
  return renderer;
}

const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
    'blockquote', 'pre', 'code', 'strong', 'em', 'del',
    'a', 'div', 'span', 'hr',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel', 'class'],
    div: ['class'],
    th: ['align'],
    td: ['align'],
  },
  allowedClasses: {
    div: ['digest-pr-row'],
    a: ['digest-pr-chip'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
};

function isPrChipListToken(token) {
  if (!token || token.type !== 'list' || token.ordered || !token.items.length) return false;
  return token.items.every((item) => {
    const contentTokens = item.tokens.filter((t) => t.type !== 'space');
    if (contentTokens.length !== 1) return false;
    const only = contentTokens[0];
    const inlineTokens = only.type === 'text' || only.type === 'paragraph' ? only.tokens : null;
    if (!inlineTokens || inlineTokens.length !== 1) return false;
    const link = inlineTokens[0];
    return link.type === 'link' && /^https?:\/\//i.test(link.href || '');
  });
}

function extractChipLinks(listToken) {
  return listToken.items.map((item) => {
    const contentToken = item.tokens.find((t) => t.type !== 'space');
    const linkToken = contentToken.tokens[0];
    const label = (linkToken.text || '').replace(/\s*↗\s*$/, '').trim();
    return {
      label,
      url: linkToken.href,
    };
  });
}

function renderInlineMarkdown(text) {
  const renderer = createLinkRenderer();
  const raw = marked.parseInline(text, { renderer, gfm: true });
  return sanitizeHtml(raw, SANITIZE_OPTIONS);
}

export function renderDigestMarkdown(markdown) {
  const tokens = marked.lexer(markdown, { gfm: true });
  const transformed = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const prev = transformed.at(-1);
    if (prev && prev.type === 'heading' && prev.depth === 2 && isPrChipListToken(token)) {
      const chips = extractChipLinks(token)
        .map(
          (chip) =>
            `  <a class="digest-pr-chip" href="${escapeHtml(chip.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(chip.label)} ↗</a>`,
        )
        .join('\n');
      transformed.push({
        type: 'html',
        raw: `<div class="digest-pr-row">\n${chips}\n</div>\n`,
        text: `<div class="digest-pr-row">\n${chips}\n</div>\n`,
      });
    } else {
      transformed.push(token);
    }
  }
  transformed.links = tokens.links;

  const renderer = createLinkRenderer();
  const rawHtml = marked.parser(transformed, { renderer });
  return sanitizeHtml(rawHtml, SANITIZE_OPTIONS);
}

export function loadZephyrDigests(repoRoot) {
  const dir = path.join(repoRoot, 'meetings', 'zephyr');
  if (!fs.existsSync(dir)) {
    throw new Error(`Zephyr digests directory not found: ${dir}`);
  }

  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.md') && file.toLowerCase() !== 'readme.md')
    .sort()
    .reverse();

  const seenDates = new Set();
  const digests = files.map((file) => {
    const expectedDate = file.replace(/\.md$/i, '');
    if (!DATE_RE.test(expectedDate)) {
      throw new Error(`Invalid Zephyr digest filename "meetings/zephyr/${file}": expected YYYY-MM-DD.md`);
    }

    const filePath = path.join(dir, file);
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = matter(raw);
    const result = digestFrontMatterSchema.safeParse(parsed.data);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new Error(`Invalid front matter in meetings/zephyr/${file}: ${issues}`);
    }

    const meta = result.data;
    if (meta.date !== expectedDate) {
      throw new Error(`Date mismatch in meetings/zephyr/${file}: front matter has "${meta.date}", filename has "${expectedDate}"`);
    }
    if (seenDates.has(meta.date)) {
      throw new Error(`Duplicate Zephyr digest date "${meta.date}"`);
    }
    seenDates.add(meta.date);

    const body = parsed.content.trim();
    if (!body) {
      throw new Error(`Zephyr digest meetings/zephyr/${file} has empty Markdown body`);
    }

    const docsUrl = meta.docs_url || DEFAULT_DOCS_URL;
    const searchZh = meta.search_zh || `${meta.date} ${meta.title_zh}`.toLowerCase();
    const searchEn = meta.search_en || `${meta.date} ${meta.title_en}`.toLowerCase();

    return {
      date: meta.date,
      file: `meetings/zephyr/${file}`,
      dateZh: formatDigestDateZh(meta.date),
      sessionZh: meta.session_zh,
      sessionEn: meta.session_en || meta.session_zh,
      timeZh: meta.time_zh,
      titleZh: meta.title_zh,
      titleEn: meta.title_en,
      descriptionZh: meta.description_zh,
      agendaLabel: meta.agenda_label,
      agendaUrl: meta.agenda_url,
      recordingUrl: meta.recording_url,
      docsUrl,
      searchZh,
      searchEn,
      highlights: meta.highlights.map((item) => ({
        label: item.label,
        text: item.text,
        textHtml: renderInlineMarkdown(item.text),
      })),
      bodyHtml: renderDigestMarkdown(body),
    };
  });

  digests.sort((a, b) => b.date.localeCompare(a.date));
  return digests;
}
