// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nunjucks from 'nunjucks';
import {
  ASSET_VERSION,
  BILIBILI_SPACE_URL,
  COURSE_CATEGORIES,
  COURSES,
  COURSE_REPLAYS,
  LINKS,
  MASCOT_ANIM_STICKERS,
  MASCOT_STATIC_STICKERS,
  MFCP_REPLAYS,
  PARTNERS,
  SITE_URL,
} from '../site/data/site.mjs';
import { COPY } from '../site/scripts/i18n.mjs';
import { loadNewsArticles } from './lib/news.mjs';
import { loadZephyrDigests } from './lib/zephyr-digests.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');

function writeOutput(outDir, relFile, content) {
  const fullPath = path.join(outDir, relFile);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
}

function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function buildSite({ repoRoot = REPO_ROOT, outDir = path.join(repoRoot, 'dist') } = {}) {
  const templatesDir = path.join(repoRoot, 'site', 'templates');
  const env = nunjucks.configure(templatesDir, {
    autoescape: true,
    noCache: true,
    trimBlocks: true,
    lstripBlocks: true,
  });

  const { articles, featured, rest } = loadNewsArticles(repoRoot, { detailRootPrefix: '../../' });
  const digests = loadZephyrDigests(repoRoot);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // Disable Jekyll processing on GitHub Pages.
  writeOutput(outDir, '.nojekyll', '');

  // Preserve original runtime asset URIs: /website/assets/*, /website/styles/*, /website/scripts/*
  copyDirRecursive(path.join(repoRoot, 'assets'), path.join(outDir, 'assets'));
  copyDirRecursive(path.join(repoRoot, 'site', 'styles'), path.join(outDir, 'styles'));
  copyDirRecursive(path.join(repoRoot, 'site', 'scripts'), path.join(outDir, 'scripts'));

  const shared = {
    assetVersion: ASSET_VERSION,
    links: LINKS,
  };

  const renderedPages = [];
  function renderPage(template, relPath, context) {
    const html = env.render(template, { ...shared, ...context });
    writeOutput(outDir, relPath, html);
    renderedPages.push(relPath);
  }

  // 1. Home page: /website/
  renderPage('home.njk', 'index.html', {
    root: './',
    navActive: 'home',
    dataPage: 'home',
    pageTitle: 'MissionHub 开源社区｜聚焦 Linux、Yocto 与 Zephyr 关键任务开源底座',
    pageDescription:
      'MissionHub 开源社区汇聚开源力量，聚焦 Linux、Yocto Project 与 Zephyr 三大上游开源方向，共建关键任务领域与 Physical AI 混合关键性操作系统开源底座。',
    pageUrl: SITE_URL,
    ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
    partners: PARTNERS,
  });

  // 2. Courses page: /website/courses/
  const courseSections = COURSE_CATEGORIES.map(category => {
    const catTitleEntry = COPY[category.titleKey];
    const catDescEntry = COPY[category.descKey];
    const items = COURSES.filter(course => course.category === category.id).map(course => {
      const titleEntry = COPY[course.titleKey];
      const metaEntry = COPY[course.metaKey];
      const badgeEntry = course.badgeKey ? COPY[course.badgeKey] : null;
      const searchParts = [
        course.title,
        titleEntry?.zh,
        titleEntry?.en,
        course.meta,
        metaEntry?.zh,
        metaEntry?.en,
        course.badge,
        badgeEntry?.zh,
        badgeEntry?.en,
        category.title,
        catTitleEntry?.zh,
        catTitleEntry?.en,
        catDescEntry?.zh,
        catDescEntry?.en,
        ...(course.tags || []),
      ];
      return {
        ...course,
        searchText: searchParts.filter(Boolean).join(' ').toLowerCase(),
      };
    });
    return {
      ...category,
      items,
    };
  }).filter(section => section.items.length > 0);
  const replayTopics = [...new Set(COURSE_REPLAYS.map(item => item.topic).filter(Boolean))];

  renderPage('courses.njk', 'courses/index.html', {
    root: '../',
    navActive: 'courses',
    dataPage: 'courses',
    pageTitle: '社区课程｜MissionHub 开源社区',
    pageDescription:
      'MissionHub 开源社区精选课程：Zephyr RTOS、Yocto Project、ELISA 功能安全、QEMU、开源软件通识与 Agent 实践系列。',
    pageUrl: `${SITE_URL}courses/`,
    ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
    bilibiliSpaceUrl: BILIBILI_SPACE_URL,
    courses: COURSES,
    courseSections,
    courseReplays: COURSE_REPLAYS,
    replayTopics,
  });

  // 3. Mascot page: /website/mascot/
  renderPage('mascot.njk', 'mascot/index.html', {
    root: '../',
    navActive: 'mascot',
    dataPage: 'mascot',
    pageTitle: '官方吉祥物｜MissionHub 开源社区',
    pageDescription:
      'MissionHub 开源社区官方吉祥物「MissionHub 酱」与开发者表情包合集，支持在文档、周会与技术社群中自由下载使用。',
    pageUrl: `${SITE_URL}mascot/`,
    ogImage: `${SITE_URL}assets/mascot/08-bug-away.png`,
    mascotAnimStickers: MASCOT_ANIM_STICKERS,
    mascotStaticStickers: MASCOT_STATIC_STICKERS,
  });

  // 4. Meetings hub & track pages
  renderPage('meetings-index.njk', 'meetings/index.html', {
    root: '../',
    navActive: 'meetings',
    subnavActive: 'all',
    dataPage: 'meetings',
    pageTitle: '社区会议｜MissionHub 开源社区',
    pageDescription:
      'MissionHub 开源社区会议中心：汇聚 Zephyr、Linux 与 MFCP 三大方向的上游例会、社区周会与实践分享回放。',
    pageUrl: `${SITE_URL}meetings/`,
    ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
  });

  renderPage('meetings-mfcp.njk', 'meetings/mfcp/index.html', {
    root: '../../',
    navActive: 'meetings',
    subnavActive: 'mfcp',
    dataPage: 'meetings-mfcp',
    pageTitle: 'MFCP 会议｜MissionHub 开源社区',
    pageDescription:
      'MFCP 会议中心：每周四晚 MFCP Meetup 开源实践分享会（含回放、博客与幻灯片归档），以及每周五下午 MFCP 进展答疑周会。',
    pageUrl: `${SITE_URL}meetings/mfcp/`,
    ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
    mfcpReplays: MFCP_REPLAYS,
  });

  renderPage('meetings-zephyr.njk', 'meetings/zephyr/index.html', {
    root: '../../',
    navActive: 'meetings',
    subnavActive: 'zephyr',
    dataPage: 'meetings-zephyr',
    pageTitle: 'Zephyr 会议｜MissionHub 开源社区',
    pageDescription:
      'Zephyr Architecture Working Group 每周两期官方上游例会链接、日历订阅与中英文会议纪要整理。',
    pageUrl: `${SITE_URL}meetings/zephyr/`,
    ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
    digests,
  });

  renderPage('meetings-linux.njk', 'meetings/linux/index.html', {
    root: '../../',
    navActive: 'meetings',
    subnavActive: 'linux',
    dataPage: 'meetings-linux',
    pageTitle: 'Linux 会议｜MissionHub 开源社区',
    pageDescription:
      'MissionHub Linux 上游技术交流、邮件列表补丁评审入口与往期 Linux 开源贡献流程分享。',
    pageUrl: `${SITE_URL}meetings/linux/`,
    ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
  });

  // 5. Zephyr Arch WG digest detail pages: /website/meetings/zephyr/YYYY-MM-DD/
  for (const digest of digests) {
    renderPage('meetings-zephyr-digest.njk', `meetings/zephyr/${digest.date}/index.html`, {
      root: '../../../',
      navActive: 'meetings',
      subnavActive: 'zephyr',
      dataPage: 'meetings-zephyr-digest',
      useNewsStyles: true,
      ogType: 'article',
      publishedAt: digest.date,
      pageTitle: `${digest.date} Zephyr Arch WG 会议整理｜MissionHub 开源社区`,
      pageDescription: digest.descriptionZh,
      pageUrl: `${SITE_URL}meetings/zephyr/${digest.date}/`,
      ogImage: `${SITE_URL}assets/missionhub-logo-web.png`,
      digest,
    });
  }

  // 6. News index & article pages: /website/news/ and /website/news/<slug>/
  renderPage('news-index.njk', 'news/index.html', {
    root: '../',
    navActive: 'news',
    dataPage: 'news',
    useNewsStyles: true,
    pageTitle: '社区新闻｜MissionHub 开源社区',
    pageDescription:
      'MissionHub 开源社区新闻动态：记录社区线下活动、高校开源讲座与 MFCP 生态伙伴加入历程。',
    pageUrl: `${SITE_URL}news/`,
    ogImage: featured ? `${SITE_URL}${featured.cover.rel}` : `${SITE_URL}assets/missionhub-logo-web.png`,
    featured,
    rest,
  });

  for (const article of articles) {
    renderPage('news-detail.njk', `news/${article.slug}/index.html`, {
      root: '../../',
      navActive: 'news',
      dataPage: 'news-detail',
      useNewsStyles: true,
      ogType: 'article',
      publishedAt: article.published_at,
      pageTitle: `${article.title}｜MissionHub 开源社区`,
      pageDescription: article.summary,
      pageUrl: `${SITE_URL}news/${article.slug}/`,
      ogImage: `${SITE_URL}${article.cover.rel}`,
      article,
    });
  }

  return {
    outDir,
    pageCount: renderedPages.length,
    newsCount: articles.length,
    digestCount: digests.length,
    renderedPages,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = buildSite();
  console.log(
    `Built ${result.pageCount} pages (${result.newsCount} news articles, ${result.digestCount} Zephyr digests) into ${path.relative(REPO_ROOT, result.outDir)}/`,
  );
}
