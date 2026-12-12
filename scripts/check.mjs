// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { buildSite, REPO_ROOT } from './build.mjs';

function collectFiles(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, ext));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

function checkJsSyntax(repoRoot) {
  const files = [
    ...collectFiles(path.join(repoRoot, 'site'), '.mjs'),
    ...collectFiles(path.join(repoRoot, 'scripts'), '.mjs'),
    ...collectFiles(path.join(repoRoot, 'tests'), '.mjs'),
  ];
  for (const file of files) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  }
  return files.length;
}

function checkNoCommittedHtmlOutsideDist(repoRoot) {
  const forbiddenDirs = ['meetings', 'news', 'courses', 'mascot'];
  const strayHtml = [];
  if (fs.existsSync(path.join(repoRoot, 'index.html'))) {
    strayHtml.push('index.html');
  }
  for (const dir of forbiddenDirs) {
    const abs = path.join(repoRoot, dir);
    for (const file of collectFiles(abs, '.html')) {
      strayHtml.push(path.relative(repoRoot, file));
    }
  }
  if (strayHtml.length) {
    throw new Error(
      `Found raw HTML files in source tree (author Markdown or site/templates/*.njk instead): ${strayHtml.join(', ')}`,
    );
  }
}

function checkInternalLinksAndAssets(outDir, renderedPages) {
  const missing = [];
  for (const relPage of renderedPages) {
    const pagePath = path.join(outDir, relPage);
    const pageDir = path.dirname(pagePath);
    const html = fs.readFileSync(pagePath, 'utf8');
    const $ = cheerio.load(html);

    const refs = [];
    $('a[href], link[href]').each((_, el) => {
      const val = $(el).attr('href');
      if (val) refs.push(val);
    });
    $('img[src], script[src]').each((_, el) => {
      const val = $(el).attr('src');
      if (val) refs.push(val);
    });

    for (const rawRef of refs) {
      if (
        rawRef.startsWith('#') ||
        rawRef.startsWith('http://') ||
        rawRef.startsWith('https://') ||
        rawRef.startsWith('mailto:') ||
        rawRef.startsWith('data:')
      ) {
        continue;
      }
      const cleanRef = rawRef.split('#')[0].split('?')[0];
      if (!cleanRef) continue;
      let target = path.resolve(pageDir, cleanRef);
      if (cleanRef.endsWith('/')) {
        target = path.join(target, 'index.html');
      }
      if (!fs.existsSync(target)) {
        missing.push(`${relPage} -> ${rawRef} (resolved: ${path.relative(outDir, target)})`);
      }
    }
  }
  if (missing.length) {
    throw new Error(`Broken internal references in built site:\n  - ${missing.join('\n  - ')}`);
  }
}

export function checkSite({ repoRoot = REPO_ROOT } = {}) {
  checkNoCommittedHtmlOutsideDist(repoRoot);
  const jsCount = checkJsSyntax(repoRoot);
  const result = buildSite({ repoRoot });
  checkInternalLinksAndAssets(result.outDir, result.renderedPages);

  const requiredUris = [
    'index.html',
    'meetings/index.html',
    'meetings/mfcp/index.html',
    'meetings/zephyr/index.html',
    'meetings/linux/index.html',
    'courses/index.html',
    'news/index.html',
    'mascot/index.html',
    'styles/tokens.css',
    'styles/main.css',
    'styles/news.css',
    'scripts/main.mjs',
    'scripts/i18n.mjs',
    'scripts/hero-field.mjs',
    'scripts/mascot-buddy.mjs',
    '.nojekyll',
  ];
  for (const rel of requiredUris) {
    if (!fs.existsSync(path.join(result.outDir, rel))) {
      throw new Error(`Required built file missing: dist/${rel}`);
    }
  }

  return { ...result, jsCount };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const summary = checkSite();
  console.log(
    `Check OK: ${summary.jsCount} JS modules, ${summary.pageCount} pages (${summary.newsCount} news, ${summary.digestCount} Zephyr digests), all internal links & assets valid.`,
  );
}
