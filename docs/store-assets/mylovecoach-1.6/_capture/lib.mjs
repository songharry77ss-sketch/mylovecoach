// 스토어 원본 화면 캡처 공용 도구 — 데모 웹(BASE, 기본 localhost:8131)을 Edge 헤드리스로 열고, 기기 상태를 심고, 상태 표시줄을 덧그린다.
// 한국어는 LANG=ko(기본), 영어는 LANG=en. en-1.5 때 도구(영어 전용)를 한국어·영어 둘 다 되게 옮겼다 (2026-12-03 「나만의 연애코치」 복귀).
// 이모지 글꼴 Twemoji(OFL) 경로는 TWEMOJI 환경 변수로 — 없으면 시스템 이모지.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('C:/Users/shsop/mylovecoach-codex-tools/package.json');
export const { chromium } = require('playwright-core');

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export const BASE = process.env.BASE ?? 'http://localhost:8131';
export const LANG = process.env.LANG_SHOT ?? 'ko';
const STORE_KEY = 'mylovecoach.store.v1';

const FONT_DIRS = [path.join(ROOT, 'scripts', 'assets', 'fonts'), path.join(ROOT, 'api', '_assets', 'fonts')];
const FONT_FILES = [
  ['Pretendard-Medium.otf', '100 500'],
  ['Pretendard-SemiBold.otf', '600'],
  ['Pretendard-Bold.otf', '700'],
  ['Pretendard-ExtraBold.otf', '800'],
  ['Pretendard-Black.otf', '900'],
];
function fontFaces() {
  const out = [];
  // 이모지: Twemoji 컬러 글꼴 (OFL, twemoji-colr-font@15.0.3) — 윈도우 Segoe 이모지(보라 커피잔 등) 대신
  if (process.env.TWEMOJI) out.push([`data:font/woff2;base64,${readFileSync(process.env.TWEMOJI).toString('base64')}`, 'emoji']);
  for (const [f, w] of FONT_FILES) {
    for (const d of FONT_DIRS) {
      try {
        const b = readFileSync(path.join(d, f));
        out.push([`data:font/otf;base64,${b.toString('base64')}`, w]);
        break;
      } catch {}
    }
  }
  return out;
}

const GUIDE_VERSION = readFileSync(path.join(ROOT, 'src', 'store', 'app-store.ts'), 'utf8').match(/GUIDE_VERSION = '([^']+)'/)[1];

const DAY = 86400000;
export function seedState({ now = Date.now(), user = null, crushes = {}, messages = {}, extra = {} } = {}) {
  return {
    state: {
      user: user ?? {
        name: 'Alex',
        gender: 'male',
        age: 26,
        style: ['Playful'],
        defaultTone: 'natural',
        about: 'Product designer, loves hiking and live music',
        goal: 'Go on a real date',
        emoji: 'on',
        createdAt: now - 20 * DAY,
      },
      crushes,
      messages,
      hasApiKey: false,
      analysisCache: {},
      premium: null,
      usage: { total: 3, day: new Date(now).toISOString().slice(0, 10), dayCount: 1 },
      wallet: { passUntil: 0, credits: 0, granted: [] },
      team: null,
      member: null,
      teamCheck: false,
      teamCheckAt: 0,
      pendingDeletion: null,
      legacyDeletionChecked: true,
      legacyServerRecords: false,
      upsellDismissed: true,
      signupNudgeDismissedAt: now,
      updateSnooze: null,
      deviceId: 'store-shot-device',
      termsAgreedAt: now - 20 * DAY,
      contentConsent: false,
      contentConsentAt: now - 20 * DAY,
      privacyNoticeSeen: 999,
      aiConsent: true,
      aiConsentProvider: 'relay2',
      aiConsentAt: now - 20 * DAY,
      acquisition: null,
      attributionCheckedAt: now,
      hapticsOn: false,
      hidePreviews: false,
      onboardingSeen: true,
      guideSeen: GUIDE_VERSION,
      saleOfferStartedAt: null,
      practiceEnabled: false,
      practiceDotSeen: true,
      introArm: 'na',
      introStartedAt: null,
      reviewWins: 0,
      reviewAsks: [now],
      kkti: null,
      practice: {},
      mindHistory: [],
      mindCache: {},
      ...extra,
    },
    version: 1,
  };
}

/** 페이지가 뜨기 전에: 상태 심기(탭마다 한 번) · 글꼴을 Pretendard 로 · 맞춤법 밑줄 끄기 */
function initScript({ key, seed, faces }) {
  try {
    if (!sessionStorage.getItem('__seeded')) {
      localStorage.clear();
      localStorage.setItem(key, seed);
      sessionStorage.setItem('__seeded', '1');
    }
  } catch {}
  const FONT = `'ShotFont', 'ShotEmoji', 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif`;
  const swap = (s) => (typeof s === 'string' ? s.replace(/system-ui\s*,\s*-apple-system\s*,\s*"?Pretendard"?\s*,\s*sans-serif/g, FONT) : s);
  const insert = CSSStyleSheet.prototype.insertRule;
  CSSStyleSheet.prototype.insertRule = function (rule, index) {
    return insert.call(this, swap(rule), index);
  };
  const fixInline = (el) => {
    const ff = el.style?.fontFamily;
    if (ff && ff.includes('system-ui')) el.style.fontFamily = swap(ff);
  };
  const css = `${faces.map(([url, weight]) => weight === 'emoji' ? `@font-face{font-family:'ShotEmoji';src:url('${url}') format('woff2');font-display:block;unicode-range:U+00A9,U+00AE,U+203C-3299,U+FE0F,U+200D,U+1F000-1FAFF}` : `@font-face{font-family:'ShotFont';src:url('${url}') format('opentype');font-weight:${weight};font-display:block}`).join('')}
html,body{font-family:${FONT}}
[class*="css-text-"]:not([class*="r-fontFamily"]),[class*="css-textinput-"],textarea,input{font-family:${FONT}}`;
  const ready = () => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    document.querySelectorAll('[style*="system-ui"]').forEach(fixInline);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') fixInline(m.target);
        else m.addedNodes.forEach((n) => n.nodeType === 1 && (fixInline(n), n.querySelectorAll?.('[style*="system-ui"]').forEach(fixInline)));
      }
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
  document.addEventListener('focusin', (e) => e.target instanceof HTMLElement && e.target.spellcheck && (e.target.spellcheck = false), true);
}

export async function launch() {
  return chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
}

/**
 * 앱을 연다(LANG). device: { width, height, scale, top, bottom }
 */
export async function openApp(browser, device, seed) {
  const ctx = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: device.scale,
    isMobile: true,
    hasTouch: true,
    locale: LANG === 'en' ? 'en-US' : 'ko-KR',
    timezoneId: LANG === 'en' ? 'America/Los_Angeles' : 'Asia/Seoul',
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE }).catch(() => {});
  await ctx.addInitScript(initScript, { key: STORE_KEY, seed: JSON.stringify(seed), faces: fontFaces() });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  const cdp = await ctx.newCDPSession(page);
  try {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: device.top, bottom: device.bottom, left: 0, right: 0 } });
  } catch (e) {
    errors.push('safe-area override failed: ' + e.message);
  }
  await page.goto(LANG === 'en' ? `${BASE}/?lang=en` : `${BASE}/`, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, errors, cdp };
}

/** expo-router 화면 이동 (새로고침 없이) */
export async function go(page, url) {
  await page.evaluate((u) => {
    window.history.pushState(null, '', u);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, url);
}

/** 아이폰 상태 표시줄(9:41 · 신호 · 와이파이 · 배터리)을 덧그린다. island: 다이내믹 아일랜드까지 */
export async function statusBar(page, { width = 430, height = 59, island = false, dark = false, timeX = 0, iconsRight = 0 } = {}) {
  await page.evaluate(
    ({ width, height, island, dark, timeX, iconsRight }) => {
      document.getElementById('__sb')?.remove();
      const c = dark ? '#FFFFFF' : '#000000';
      const w = width;
      const el = document.createElement('div');
      el.id = '__sb';
      el.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${height}px;z-index:2147483647;pointer-events:none;`;
      const timeLeft = timeX || Math.round(w * 0.118);
      const right = iconsRight || Math.round(w * 0.075);
      const cy = Math.round(height * 0.56);
      el.innerHTML = `
        <div style="position:absolute;left:${timeLeft}px;top:${cy - 11}px;height:22px;line-height:22px;font-family:'ShotFont',sans-serif;font-weight:600;font-size:17px;letter-spacing:-0.2px;color:${c}">9:41</div>
        ${island ? `<div style="position:absolute;left:${w / 2 - 62}px;top:11px;width:124px;height:36px;border-radius:20px;background:#000"></div>` : ''}
        <div style="position:absolute;right:${right}px;top:${cy - 7}px;height:13px;display:flex;align-items:center;gap:6px">
          <svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="${c}"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="${c}"/><rect x="10" y="3" width="3" height="9" rx="1" fill="${c}"/><rect x="15" y="0" width="3" height="12" rx="1" fill="${c}"/></svg>
          <svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 2.4c2.3 0 4.4.9 6 2.4l1.2-1.2C13.3 1.7 10.8.6 8 .6S2.7 1.7.8 3.6L2 4.8c1.6-1.5 3.7-2.4 6-2.4Z" fill="${c}"/><path d="M8 5.9c1.4 0 2.6.5 3.6 1.4l1.2-1.2C11.5 4.9 9.8 4.2 8 4.2s-3.5.7-4.8 1.9l1.2 1.2c1-.9 2.2-1.4 3.6-1.4Z" fill="${c}"/><path d="M8 9.3c.6 0 1.1.2 1.5.6L8 11.4 6.5 9.9c.4-.4.9-.6 1.5-.6Z" fill="${c}"/></svg>
          <svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="23" height="12" rx="3.6" fill="none" stroke="${c}" stroke-opacity=".38"/><rect x="2" y="2" width="20" height="9" rx="2.2" fill="${c}"/><path d="M25 4.4v4.2c.8-.3 1.4-1.1 1.4-2.1s-.6-1.8-1.4-2.1Z" fill="${c}" fill-opacity=".45"/></svg>
        </div>`;
      document.body.appendChild(el);
    },
    { width, height, island, dark, timeX, iconsRight },
  );
}

/** 아이폰 홈 막대 */
export async function homeBar(page, { dark = false, width = 134, vw = 430 } = {}) {
  await page.evaluate(
    ({ dark, width, vw }) => {
      document.getElementById('__hb')?.remove();
      const el = document.createElement('div');
      el.id = '__hb';
      el.style.cssText = `position:fixed;left:${(vw - width) / 2}px;bottom:8px;width:${width}px;height:5px;border-radius:3px;background:${dark ? '#fff' : '#000'};z-index:2147483647;pointer-events:none`;
      document.body.appendChild(el);
    },
    { dark, width, vw },
  );
}

export async function text(page) {
  return page.evaluate(() => document.body.innerText);
}

export const hasHangul = (s) => /[\u3131-\u318E\uAC00-\uD7A3]/.test(s);
