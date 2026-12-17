// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import { COPY, META } from './i18n.mjs?v=20261217a';
import { initHeroField } from './hero-field.mjs?v=20261217a';
import { initMascotPet } from './mascot-buddy.mjs?v=20261217a';

const root = document.documentElement;
root.classList.add('js');

const pageKey = document.body.dataset.page && META[document.body.dataset.page] ? document.body.dataset.page : 'home';
const preservePageMeta = document.body.dataset.page === 'news-detail' || document.body.dataset.page === 'meetings-zephyr-digest';
const initialTitle = document.title;
const initialDescription = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';

/* ---------- Language Switcher ---------- */
const langButton = document.getElementById('lang-toggle');
const menuButton = document.getElementById('menu-toggle');
const mainNav = document.getElementById('main-nav');
let currentLang = 'zh';
let resizeHeroField = () => {};

function syncMenuLabel() {
  if (!menuButton || !mainNav) return;
  const open = mainNav.classList.contains('is-open');
  menuButton.setAttribute('aria-label', META[pageKey][currentLang][open ? 'menuClose' : 'menuOpen']);
}

function applyLanguage(next) {
  currentLang = next === 'en' ? 'en' : 'zh';
  root.lang = currentLang === 'en' ? 'en' : 'zh-CN';

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const entry = COPY[el.dataset.i18n];
    if (entry?.[currentLang] !== undefined) {
      el.textContent = entry[currentLang];
    }
  });

  for (const attr of ['aria-label', 'alt', 'placeholder']) {
    document.querySelectorAll(`[data-i18n-${attr}]`).forEach(el => {
      const key = el.getAttribute(`data-i18n-${attr}`);
      const entry = COPY[key];
      if (entry?.[currentLang] !== undefined) {
        el.setAttribute(attr, entry[currentLang]);
      }
    });
  }

  if (preservePageMeta) {
    document.title = initialTitle;
    if (initialDescription) {
      document.querySelector('meta[name="description"]')?.setAttribute('content', initialDescription);
    }
  } else {
    document.title = META[pageKey][currentLang].title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', META[pageKey][currentLang].description);
  }

  if (langButton) {
    langButton.textContent = META[pageKey][currentLang].langLabel;
    langButton.setAttribute('aria-label', META[pageKey][currentLang].langAria);
  }

  syncMenuLabel();
  syncMeetingTime();
  syncWeeklyCalendar();
  syncDigestBoard();
  mascotPet?.setAriaLabel(COPY['pet.aria'][currentLang]);
  try {
    localStorage.setItem('missionhub.lang', currentLang);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
  requestAnimationFrame(() => resizeHeroField());
}

langButton?.addEventListener('click', () => {
  applyLanguage(currentLang === 'en' ? 'zh' : 'en');
});

/* ---------- Mobile Navigation Drawer ---------- */
function setMenuOpen(open) {
  if (!mainNav || !menuButton) return;
  mainNav.classList.toggle('is-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  const openIcon = menuButton.querySelector('.i-open');
  const closeIcon = menuButton.querySelector('.i-close');
  if (openIcon && closeIcon) {
    openIcon.hidden = open;
    closeIcon.hidden = !open;
  }
  syncMenuLabel();
}

menuButton?.addEventListener('click', () => {
  setMenuOpen(!mainNav.classList.contains('is-open'));
});

mainNav?.addEventListener('click', event => {
  if (event.target.closest('a')) setMenuOpen(false);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mainNav?.classList.contains('is-open')) {
    setMenuOpen(false);
    menuButton?.focus();
  }
});

window.matchMedia('(min-width: 961px)').addEventListener('change', event => {
  if (event.matches) setMenuOpen(false);
});

/* ---------- Sticky Header State & Scroll Spy ---------- */
const header = document.querySelector('.site-header');
function onScroll() {
  header?.classList.toggle('is-scrolled', window.scrollY > 10);
}
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

const navHashLinks = [...document.querySelectorAll('#main-nav a[href^="#"]')];
if ('IntersectionObserver' in window) {
  if (navHashLinks.length) {
    const spyObserver = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const hash = `#${entry.target.id}`;
          navHashLinks.forEach(link => {
            if (link.getAttribute('href') === hash) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
          });
        }
      },
      { rootMargin: '-40% 0px -50% 0px' },
    );
    document.querySelectorAll('main section[id]').forEach(section => spyObserver.observe(section));
  }

  const revealObserver = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        revealObserver.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -6% 0px' },
  );
  document.querySelectorAll('.reveal').forEach((el, idx) => {
    el.style.transitionDelay = `${(idx % 4) * 55}ms`;
    revealObserver.observe(el);
  });
} else {
  document.querySelectorAll('.reveal').forEach(el => el.classList.add('is-in'));
}

/* ---------- Kinetic 3D Pointer Tilt for MissionHub Hero Emblem Stage ---------- */
const stage = document.querySelector('.hub-stage');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
if (stage) {
  let stageVisible = true;
  let tiltFrame = null;
  let pointerX = 0;
  let pointerY = 0;

  function resetTilt() {
    if (tiltFrame !== null) cancelAnimationFrame(tiltFrame);
    tiltFrame = null;
    stage.style.removeProperty('--tilt-x');
    stage.style.removeProperty('--tilt-y');
  }

  function syncStageMotion() {
    const paused = document.hidden || !stageVisible || reducedMotion.matches;
    stage.classList.toggle('motion-paused', paused);
    if (paused) resetTilt();
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      stageVisible = entry.isIntersecting;
      syncStageMotion();
    }).observe(stage);
  }
  document.addEventListener('visibilitychange', syncStageMotion);
  reducedMotion.addEventListener('change', syncStageMotion);

  stage.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || reducedMotion.matches || !stageVisible) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (tiltFrame !== null) return;
    tiltFrame = requestAnimationFrame(() => {
      tiltFrame = null;
      const bounds = stage.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, ((pointerX - bounds.left) / bounds.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((pointerY - bounds.top) / bounds.height) * 2 - 1));
      stage.style.setProperty('--tilt-x', `${(-ny * 5).toFixed(2)}deg`);
      stage.style.setProperty('--tilt-y', `${(nx * 5).toFixed(2)}deg`);
    });
  });
  stage.addEventListener('pointerleave', resetTilt);
  stage.addEventListener('pointercancel', resetTilt);
  syncStageMotion();
}

/* ---------- Mascot Sticker Filter & Lightbox ---------- */
const filterButtons = [...document.querySelectorAll('[data-sticker-filter]')];
const stickerCards = [...document.querySelectorAll('[data-sticker-cat]')];

filterButtons.forEach(button => {
  button.addEventListener('click', () => {
    const category = button.dataset.stickerFilter;
    filterButtons.forEach(btn => {
      const active = btn === button;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    stickerCards.forEach(card => {
      card.hidden = category !== 'all' && card.dataset.stickerCat !== category;
    });
  });
});

const lightbox = document.getElementById('sticker-lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxTitle = document.getElementById('lightbox-title');
const lightboxCaption = document.getElementById('lightbox-caption');
const lightboxClose = document.getElementById('lightbox-close');

document.querySelectorAll('[data-sticker-trigger]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!lightbox || !lightboxImg) return;
    const img = btn.querySelector('img');
    const titleEl = btn.querySelector('span');
    const fileCode = btn.dataset.stickerFile || '';
    lightboxImg.src = img.currentSrc || img.src;
    lightboxImg.alt = img.alt;
    if (lightboxTitle) lightboxTitle.textContent = titleEl?.textContent || 'MissionHub-chan';
    if (lightboxCaption) lightboxCaption.textContent = `missionhub-oss/mascot · ${fileCode} · Apache-2.0`;
    lightbox.showModal();
  });
});

lightboxClose?.addEventListener('click', () => lightbox?.close());
lightbox?.addEventListener('click', event => {
  if (event.target === lightbox) lightbox.close();
});

/* ---------- Weekly Meeting Next Occurrence & .ics Download ---------- */
const meetingTimeEl = document.getElementById('meeting-next-time');
const meetupTimeEl = document.getElementById('meetup-next-time');
const meetingIcsBtn = document.getElementById('meeting-ics-btn');
const meetupIcsBtn = document.getElementById('meetup-ics-btn');
const archwgIcsBtn = document.getElementById('archwg-ics-btn');

function getNextWeeklySlot(baseYear, baseMonth0, baseDay, startHourUtc, endHourUtc) {
  const firstEndUtc = Date.UTC(baseYear, baseMonth0, baseDay, endHourUtc, 0, 0);
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const weeks = now <= firstEndUtc ? 0 : Math.ceil((now - firstEndUtc) / weekMs);
  const startUtc = Date.UTC(baseYear, baseMonth0, baseDay, startHourUtc, 0, 0) + weeks * weekMs;
  return new Date(startUtc + 8 * 60 * 60 * 1000); // shifted so UTC getters read GMT+8 date
}

function syncMeetingTime() {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (meetingTimeEl) {
    // Fridays 14:00 - 15:00 GMT+8 (06:00 - 07:00 UTC)
    const dt = getNextWeeklySlot(2026, 11, 4, 6, 7);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const d = dt.getUTCDate();
    meetingTimeEl.textContent = currentLang === 'en'
      ? `Fri, ${months[m]} ${d}, ${y} · 14:00 - 15:00 (GMT+8)`
      : `${y}年${m + 1}月${d}日（周五） 14:00 - 15:00 (GMT+8)`;
  }
  if (meetupTimeEl) {
    // Thursdays 20:00 - 21:00 GMT+8 (12:00 - 13:00 UTC)
    const dt = getNextWeeklySlot(2026, 11, 3, 12, 13);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const d = dt.getUTCDate();
    meetupTimeEl.textContent = currentLang === 'en'
      ? `Thu, ${months[m]} ${d}, ${y} · 20:00 - 21:00 (GMT+8)`
      : `${y}年${m + 1}月${d}日（周四） 20:00 - 21:00 (GMT+8)`;
  }
}

function syncWeeklyCalendar() {
  const board = document.getElementById('weekly-cal-board');
  if (!board) return;
  // Highlight current weekday (Mon=0 .. Sun=6) in GMT+8 without displaying calendar dates
  const nowCst = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const todayMon0 = (nowCst.getUTCDay() + 6) % 7;

  board.querySelectorAll('[data-cal-day]').forEach(col => {
    const idx = Number(col.dataset.calDay);
    const isToday = idx === todayMon0;
    col.classList.toggle('is-today', isToday);
    const todayEl = col.querySelector('[data-cal-today]');
    if (todayEl) {
      todayEl.hidden = !isToday;
      todayEl.textContent = currentLang === 'en' ? 'Today' : '今天';
    }
  });
}

meetingIcsBtn?.addEventListener('click', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MissionHub Open Source Community//Community Meetings//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:zephyr-upstream-meetup@missionhub-oss.github.io',
    'DTSTAMP:20261204T060000Z',
    'DTSTART;TZID=Asia/Shanghai:20261204T140000',
    'DTEND;TZID=Asia/Shanghai:20261204T150000',
    'RRULE:FREQ=WEEKLY;BYDAY=FR',
    'SUMMARY:MFCP 进展答疑周会',
    'DESCRIPTION:每周五 14:00 - 15:00 (GMT+8)\\n覆盖 MFCP 全方向任务进展同步、上游 PR 评审与导师答疑\\n组织者：刘超(泽文)\\n加入飞书日程：https://www.feishu.cn/calendar/share?token=b772aad8c9d56fc79c076a0f2da9300a\\n周会纪要：https://ocnqrcelbh67.feishu.cn/wiki/EXiNwN9jOidcNJk5TOycjX5unIh',
    'URL:https://www.feishu.cn/calendar/share?token=b772aad8c9d56fc79c076a0f2da9300a',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'mfcp-weekly-office-hours.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

meetupIcsBtn?.addEventListener('click', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MissionHub Open Source Community//MFCP Meetup//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:mfcp-meetup@missionhub-oss.github.io',
    'DTSTAMP:20261203T120000Z',
    'DTSTART;TZID=Asia/Shanghai:20261203T200000',
    'DTEND;TZID=Asia/Shanghai:20261203T210000',
    'RRULE:FREQ=WEEKLY;BYDAY=TH',
    'SUMMARY:MFCP Meetup · 开源实践分享会',
    'DESCRIPTION:每周四 20:00 - 21:00 (GMT+8)\\n真实开源项目实战复盘、底层架构剖析与上游贡献经验分享\\n分享会交流群：https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=527me045-a711-4288-adf2-c3d677f04e4f\\nB站回放合集：https://www.bilibili.com/video/BV145xN6bEje/',
    'URL:https://missionhub-oss.github.io/website/meetings/mfcp/#meetup',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'mfcp-meetup.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

archwgIcsBtn?.addEventListener('click', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MissionHub Open Source Community//Zephyr Architecture WG//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:zephyr-arch-wg-tue@lists.zephyrproject.org',
    'DTSTAMP:20261210T100000Z',
    'DTSTART:20261215T160000Z',
    'DTEND:20261215T170000Z',
    'RRULE:FREQ=WEEKLY;BYDAY=TU',
    'SUMMARY:Zephyr Architecture Working Group (Tuesday Call)',
    'DESCRIPTION:Zephyr Architecture WG weekly Tuesday call (UTC 15:00-16:00 DST / 16:00-17:00 Winter)\\nLFX Zoom: https://zoom-lfx.platform.linuxfoundation.org/meeting/94658931419?password=b060b3b0-84f2-496b-9f6a-8acd9eeab5d8\\nOfficial Calendar: https://lists.zephyrproject.org/g/devel/calendar',
    'URL:https://zoom-lfx.platform.linuxfoundation.org/meeting/94658931419?password=b060b3b0-84f2-496b-9f6a-8acd9eeab5d8',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:zephyr-arch-wg-thu@lists.zephyrproject.org',
    'DTSTAMP:20261210T100000Z',
    'DTSTART:20261217T130000Z',
    'DTEND:20261217T140000Z',
    'RRULE:FREQ=WEEKLY;BYDAY=TH',
    'SUMMARY:Zephyr Architecture Working Group (Thursday Call)',
    'DESCRIPTION:Zephyr Architecture WG weekly Thursday call (UTC 12:00-13:00 DST / 13:00-14:00 Winter)\\nLFX Zoom: https://zoom-lfx.platform.linuxfoundation.org/meeting/94694009417?password=884f2544-edf3-45f2-b151-a8e3066156ae\\nOfficial Calendar: https://lists.zephyrproject.org/g/devel/calendar',
    'URL:https://zoom-lfx.platform.linuxfoundation.org/meeting/94694009417?password=884f2544-edf3-45f2-b151-a8e3066156ae',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'zephyr-architecture-wg-meetings.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

/* ---------- Arch WG Minutes Tabs, Search & 5/Page Internal Pagination ---------- */
const digestTabs = [...document.querySelectorAll('[data-digest-tab]')];
const digestPanels = [...document.querySelectorAll('[data-digest-panel]')];
const digestSearch = document.getElementById('digest-search');
const digestEmpty = document.getElementById('digest-empty');
const digestPager = document.getElementById('digest-pager');
const digestCount = document.getElementById('digest-count');
const digestPageEl = document.getElementById('digest-page');
const digestPrev = document.getElementById('digest-prev');
const digestNext = document.getElementById('digest-next');

let digestActiveTab = 'zh';
let digestPage = 0;
const DIGEST_PAGE_SIZE = 5;

function syncDigestBoard() {
  if (!digestPanels.length) return;
  if (digestSearch) {
    digestSearch.placeholder = currentLang === 'en' ? 'Search date, topic or PR #...' : '搜索日期、议题或 PR 编号...';
  }
  const query = (digestSearch?.value || '').trim().toLowerCase();
  const activePanel = digestPanels.find(p => p.dataset.digestPanel === digestActiveTab) || digestPanels[0];
  digestPanels.forEach(p => { p.hidden = p !== activePanel; });

  const items = [...activePanel.querySelectorAll('.digest-rows > li')];
  const matched = items.filter(li => {
    if (!query) return true;
    const hay = `${li.dataset.search || ''} ${li.textContent || ''}`.toLowerCase();
    return hay.includes(query);
  });

  const totalPages = Math.max(1, Math.ceil(matched.length / DIGEST_PAGE_SIZE));
  if (digestPage >= totalPages) digestPage = totalPages - 1;
  if (digestPage < 0) digestPage = 0;

  const start = digestPage * DIGEST_PAGE_SIZE;
  const pageSet = new Set(matched.slice(start, start + DIGEST_PAGE_SIZE));
  items.forEach(li => { li.hidden = !pageSet.has(li); });

  if (digestEmpty) digestEmpty.hidden = matched.length > 0;
  if (digestPager) {
    digestPager.hidden = matched.length === 0;
    if (digestCount) {
      digestCount.textContent = currentLang === 'en' ? `${matched.length} entries` : `共 ${matched.length} 篇`;
    }
    if (digestPageEl) digestPageEl.textContent = `${digestPage + 1} / ${totalPages}`;
    if (digestPrev) digestPrev.disabled = digestPage === 0;
    if (digestNext) digestNext.disabled = digestPage + 1 >= totalPages;
  }
}

digestTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    digestActiveTab = tab.dataset.digestTab || 'zh';
    digestPage = 0;
    digestTabs.forEach(btn => {
      const active = btn === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    syncDigestBoard();
  });
});

digestSearch?.addEventListener('input', () => {
  digestPage = 0;
  syncDigestBoard();
});
digestPrev?.addEventListener('click', () => {
  digestPage -= 1;
  syncDigestBoard();
});
digestNext?.addEventListener('click', () => {
  digestPage += 1;
  syncDigestBoard();
});

/* ---------- Initialize ---------- */
const replayPages = document.getElementById('replay-pages');
if (replayPages) {
  const talks = [...document.querySelectorAll('#mfcp-replays > li')];
  const pageSize = 6;
  const pages = Math.ceil(talks.length / pageSize);
  const previous = document.getElementById('replay-prev');
  const next = document.getElementById('replay-next');
  const status = document.getElementById('replay-page');
  let page = 0;
  function showPage(index) {
    page = index;
    talks.forEach((talk, i) => { talk.hidden = Math.floor(i / pageSize) !== page; });
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    status.textContent = `${page + 1} / ${pages}`;
  }
  if (pages > 1) {
    previous.addEventListener('click', () => showPage(page - 1));
    next.addEventListener('click', () => showPage(page + 1));
    showPage(0);
    replayPages.hidden = false;
  }
}

// Courses page: keyword search, category filter, card tag quick-search, URL sync, and replay topic filter
const coursesFilterBar = document.getElementById('courses-filter-bar');
if (coursesFilterBar) {
  const catButtons = Array.from(coursesFilterBar.querySelectorAll('[data-course-cat]'));
  const searchInput = document.getElementById('courses-search');
  const searchClearBtn = document.getElementById('courses-search-clear');
  const resetBtn = document.getElementById('courses-filter-reset');
  const emptyResetBtn = document.getElementById('courses-empty-reset');
  const emptyBox = document.getElementById('courses-empty');
  const sections = Array.from(document.querySelectorAll('[data-course-section]'));
  const cards = Array.from(document.querySelectorAll('[data-course-card]'));

  const params = new URLSearchParams(window.location.search);
  let activeCat = params.get('category') || 'all';
  let searchQuery = (params.get('q') || '').trim();

  if (!catButtons.some(btn => btn.dataset.courseCat === activeCat)) activeCat = 'all';
  if (searchInput && searchQuery) searchInput.value = searchQuery;

  const applyCourseFilters = (syncUrl = false) => {
    catButtons.forEach(btn => {
      const selected = btn.dataset.courseCat === activeCat;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-pressed', String(selected));
    });

    const terms = searchQuery
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    let visibleTotal = 0;
    sections.forEach(section => {
      const sectionCards = Array.from(section.querySelectorAll('[data-course-card]'));
      let sectionVisible = 0;
      sectionCards.forEach(card => {
        const cardCat = card.dataset.category || '';
        const matchCat = activeCat === 'all' || cardCat === activeCat;
        const haystack = `${card.dataset.search || ''} ${card.textContent || ''}`.toLowerCase();
        const matchQuery = terms.length === 0 || terms.every(term => haystack.includes(term));
        const show = matchCat && matchQuery;
        card.hidden = !show;
        if (show) {
          sectionVisible += 1;
          visibleTotal += 1;
        }
      });
      section.hidden = sectionVisible === 0;
      const countEl = section.querySelector('[data-section-count]');
      if (countEl) countEl.textContent = String(sectionVisible);
    });

    if (searchClearBtn) searchClearBtn.hidden = searchQuery.length === 0;
    const isFiltered = activeCat !== 'all' || searchQuery.length > 0;
    if (resetBtn) resetBtn.hidden = !isFiltered;
    if (emptyBox) emptyBox.hidden = visibleTotal > 0;

    if (syncUrl && window.history?.replaceState) {
      const next = new URLSearchParams();
      if (activeCat !== 'all') next.set('category', activeCat);
      if (searchQuery) next.set('q', searchQuery);
      const query = next.toString();
      const target = query ? `${window.location.pathname}?${query}` : window.location.pathname;
      window.history.replaceState(null, '', target);
    }
  };

  catButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      activeCat = btn.dataset.courseCat || 'all';
      applyCourseFilters(true);
    });
  });

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value.trim();
    applyCourseFilters(true);
  });

  searchInput?.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (searchInput.value) {
        searchInput.value = '';
        searchQuery = '';
        applyCourseFilters(true);
      } else {
        searchInput.blur();
      }
    }
  });

  searchClearBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    searchQuery = '';
    applyCourseFilters(true);
  });

  document.addEventListener('keydown', event => {
    if (
      event.key === '/' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      searchInput &&
      document.activeElement !== searchInput &&
      !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')
    ) {
      event.preventDefault();
      searchInput.focus();
    }
  });

  cards.forEach(card => {
    card.querySelectorAll('[data-pick-tag]').forEach(tagBtn => {
      tagBtn.addEventListener('click', () => {
        const nextQuery = tagBtn.dataset.pickTag || '';
        searchQuery = searchQuery.toLowerCase() === nextQuery.toLowerCase() ? '' : nextQuery;
        if (searchInput) searchInput.value = searchQuery;
        applyCourseFilters(true);
      });
    });
  });

  const resetAll = () => {
    activeCat = 'all';
    searchQuery = '';
    if (searchInput) searchInput.value = '';
    applyCourseFilters(true);
  };
  resetBtn?.addEventListener('click', resetAll);
  emptyResetBtn?.addEventListener('click', resetAll);

  applyCourseFilters(false);
}

const replaysFilter = document.getElementById('replays-filter');
if (replaysFilter) {
  const topicButtons = Array.from(replaysFilter.querySelectorAll('[data-replay-topic]'));
  const replayCards = Array.from(document.querySelectorAll('[data-replay-card]'));
  topicButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const topic = btn.dataset.replayTopic || 'all';
      topicButtons.forEach(item => {
        const selected = item === btn;
        item.classList.toggle('is-active', selected);
        item.setAttribute('aria-pressed', String(selected));
      });
      replayCards.forEach(card => {
        card.hidden = topic !== 'all' && card.dataset.topic !== topic;
      });
    });
  });
}

const heroCanvas = document.getElementById('hero-field');
if (heroCanvas) {
  resizeHeroField = initHeroField(heroCanvas);
}
let savedLang = 'zh';
try {
  if (localStorage.getItem('missionhub.lang') === 'en') savedLang = 'en';
} catch {
  savedLang = 'zh';
}
const mascotPet = initMascotPet(document.getElementById('mascot-pet'));
applyLanguage(savedLang);
