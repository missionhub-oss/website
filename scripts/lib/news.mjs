// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { imageSize } from 'image-size';
import { z } from 'zod';
import escapeHtml from 'escape-html';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function coerceDateString(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return typeof value === 'string' ? value.trim() : value;
}

const dateField = z.preprocess(
  coerceDateString,
  z.string().regex(DATE_RE, 'Expected YYYY-MM-DD date string'),
);

const newsFrontMatterSchema = z.object({
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  category: z.enum(['community', 'partner']),
  date: dateField,
  published_at: dateField.optional(),
  cover: z.string().trim().min(1),
  cover_alt: z.string().trim().optional(),
  featured: z.boolean().optional().default(false),
  partner: z.string().trim().min(1).optional(),
  joined_at: z.preprocess(
    (v) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.trim() : v),
    z.string().min(1).optional(),
  ),
  source_commit: z.string().trim().optional(),
}).refine((data) => data.category !== 'partner' || Boolean(data.partner), {
  message: 'Partner news posts must specify `partner` in front matter',
  path: ['partner'],
});

export function formatZhDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}

export function formatZhTimestamp(isoStr) {
  const match = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (!match) return isoStr;
  const [, year, month, day, time] = match;
  return `${Number(year)}年${Number(month)}月${Number(day)}日 ${time}`;
}

export function normalizeAssetRelPath(rawPath) {
  const cleaned = String(rawPath || '')
    .trim()
    .replace(/^(\.\.\/)+/, '')
    .replace(/^\.\//, '')
    .replace(/^\//, '');
  if (!cleaned.startsWith('assets/') || cleaned.includes('..')) {
    throw new Error(`Invalid asset path "${rawPath}": must point inside assets/`);
  }
  return cleaned;
}

export function readImageAsset(repoRoot, rawPath, alt) {
  const rel = normalizeAssetRelPath(rawPath);
  const abs = path.join(repoRoot, rel);
  if (!fs.existsSync(abs)) {
    throw new Error(`Referenced image asset does not exist: ${rel}`);
  }
  const buffer = fs.readFileSync(abs);
  const dim = imageSize(buffer);
  if (!dim.width || !dim.height) {
    throw new Error(`Unable to determine image dimensions for: ${rel}`);
  }
  return {
    rel,
    alt: alt || '',
    width: dim.width,
    height: dim.height,
  };
}

function renderNewsMarkdown(markdown, repoRoot, rootPrefix) {
  const renderer = new marked.Renderer();

  renderer.link = function ({ href, title, tokens }) {
    const label = this.parser.parseInline(tokens);
    const safeHref = escapeHtml(href || '');
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    const isExternal = /^https?:\/\//i.test(href || '');
    const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${safeHref}"${titleAttr}${externalAttrs}>${label}</a>`;
  };

  renderer.image = function ({ href, text }) {
    const asset = readImageAsset(repoRoot, href, text || '');
    const safeAlt = escapeHtml(asset.alt);
    const caption = asset.alt ? `<figcaption>${safeAlt}</figcaption>` : '';
    return `<figure><img src="${rootPrefix}${asset.rel}" alt="${safeAlt}" width="${asset.width}" height="${asset.height}" loading="lazy" decoding="async">${caption}</figure>`;
  };

  renderer.paragraph = function ({ tokens }) {
    if (tokens.length === 1 && tokens[0].type === 'image') {
      return renderer.image.call(this, tokens[0]);
    }
    return `<p>${this.parser.parseInline(tokens)}</p>\n`;
  };

  const rawHtml = marked.parse(markdown, { renderer, gfm: true, breaks: false });

  return sanitizeHtml(rawHtml, {
    allowedTags: [
      'p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
      'blockquote', 'pre', 'code', 'strong', 'em', 'del',
      'a', 'figure', 'figcaption', 'img', 'hr',
      'table', 'thead', 'tbody', 'tr', 'th', 'td',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
      th: ['align'],
      td: ['align'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
  });
}

export function loadNewsArticles(repoRoot, { detailRootPrefix = '../../' } = {}) {
  const newsDir = path.join(repoRoot, 'news');
  if (!fs.existsSync(newsDir)) {
    throw new Error(`News directory not found: ${newsDir}`);
  }

  const files = fs
    .readdirSync(newsDir)
    .filter((file) => file.endsWith('.md') && file.toLowerCase() !== 'readme.md')
    .sort();

  const seenSlugs = new Set();
  const articles = files.map((file) => {
    const slug = file.replace(/\.md$/i, '');
    if (!/^[a-z0-9-]+$/.test(slug)) {
      throw new Error(`Invalid news filename "${file}": slug must use lowercase ASCII letters, digits, and hyphens`);
    }
    if (seenSlugs.has(slug)) {
      throw new Error(`Duplicate news slug "${slug}"`);
    }
    seenSlugs.add(slug);

    const filePath = path.join(newsDir, file);
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = matter(raw);
    const result = newsFrontMatterSchema.safeParse(parsed.data);
    if (!result.success) {
      const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new Error(`Invalid front matter in news/${file}: ${issues}`);
    }

    const meta = result.data;
    const publishedAt = meta.published_at || meta.date;
    const cover = readImageAsset(repoRoot, meta.cover, meta.cover_alt || meta.title);
    const body = parsed.content.trim();
    if (!body) {
      throw new Error(`News post news/${file} has empty Markdown body`);
    }

    const html = renderNewsMarkdown(body, repoRoot, detailRootPrefix);
    const sortKey = meta.joined_at || `${meta.date}T00:00:00+08:00`;
    const isPartnerJoined = meta.category === 'partner' && Boolean(meta.joined_at);

    return {
      slug,
      file: `news/${file}`,
      title: meta.title,
      summary: meta.summary,
      category: meta.category,
      date: meta.date,
      published_at: publishedAt,
      dateDisplay: formatZhDate(meta.date),
      publishedDisplay: formatZhDate(publishedAt),
      dateLabelKey: isPartnerJoined ? 'news.joined' : 'news.eventDate',
      dateLabelZh: isPartnerJoined ? '加入时间（北京时间）' : '活动日期',
      dateAttr: isPartnerJoined ? meta.joined_at : meta.date,
      metaDateDisplay: isPartnerJoined ? formatZhTimestamp(meta.joined_at) : formatZhDate(meta.date),
      cover,
      featured: meta.featured,
      partner: meta.partner || null,
      joined_at: meta.joined_at || null,
      source_commit: meta.source_commit || null,
      sortKey,
      html,
    };
  });

  articles.sort((a, b) => {
    const timeDiff = Date.parse(b.sortKey) - Date.parse(a.sortKey);
    if (timeDiff !== 0) return timeDiff;
    return b.slug.localeCompare(a.slug);
  });

  const featured = articles.find((a) => a.featured) || articles[0] || null;
  const rest = featured ? articles.filter((a) => a.slug !== featured.slug) : [];

  return { articles, featured, rest };
}
