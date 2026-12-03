// 한국어 스토어 원본 화면 6장 — 아이폰 6.7" (430×932 @3x = 1290×2796), 상태 표시줄 9:41 + 홈 막대
// 1) 수연 채팅방에서 실제 데모 흐름(글 보내기 → 답장 3가지)을 돌려 기기 상태를 남기고  2) 그 상태로 화면마다 새로 열어 찍는다
// 실행(저장소 루트): $env:TWEMOJI='<twemoji.woff2>'; node docs/store-assets/mylovecoach-1.6/_capture/capture-ko.mjs [화면 이름...]
// 데모 서버: EXPO_PUBLIC_DEMO_MODE=1 npx expo start --web --port 8131 (BASE 로 바꿀 수 있음)
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, openApp, go, statusBar, homeBar, text, seedState } from './lib.mjs';
import { user, crushes, messages, ASK } from './data-ko.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', 'raw');
const STATE = path.join(here, 'final-state-ko.json');
const only = process.argv.slice(2).length ? process.argv.slice(2) : ['home', 'replies', 'mind', 'memory', 'report', 'explore'];
mkdirSync(outDir, { recursive: true });
const DEVICE = { width: 430, height: 932, scale: 3, top: 59, bottom: 34 };

/** 글(text)이 있는 요소를 스크롤 상자 안에서 화면 y 위치(top)로 옮긴다 */
async function scrollTextTo(page, label, top) {
  return page.evaluate(
    ({ label, top }) => {
      const visible = (e) => e.getClientRects().length > 0;
      const el = [...document.querySelectorAll('div,span')].find((e) => visible(e) && e.childElementCount === 0 && e.textContent.trim() === label);
      if (!el) return 'no-el';
      let box = el.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      if (!box) return 'no-box';
      const r = el.getBoundingClientRect();
      box.scrollTop += r.top - top;
      return box.scrollTop;
    },
    { label, top },
  );
}

/** final-state 를 지금 시각 기준으로 옮긴다 (「방금」「3분 전」이 그대로 나오게) */
function finalState() {
  // 데모 응답의 「(데모 샘플)」 머리말·「데모용 샘플이에요」 주의 문구는 스토어 화면에서 뺀다 (실제 앱 응답에는 없는 표시)
  const st = JSON.parse(readFileSync(STATE, 'utf8').replaceAll('(데모 샘플) ', ''));
  for (const list of Object.values(st.state.messages ?? {})) for (const m of list) if (Array.isArray(m.analysis?.warnings)) m.analysis.warnings = m.analysis.warnings.filter((w) => !w.includes('데모'));
  const ref = st.state.crushes.suyeon.lastMessageAt ?? st.state.crushes.suyeon.updatedAt;
  const shift = Date.now() - 2 * 60000 - ref;
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'number' && v > 1.7e12 && v < 2.2e12) o[k] = v + shift;
      else if (v && typeof v === 'object') walk(v);
    }
  };
  walk(st.state.crushes);
  walk(st.state.messages);
  st.state.signupNudgeDismissedAt = Date.now();
  st.state.reviewAsks = [Date.now()];
  return st;
}

const browser = await launch();
try {
  if (!existsSync(STATE) || process.env.FRESH) {
    const now = Date.now();
    const { ctx, page, errors } = await openApp(browser, DEVICE, seedState({ now, user: user(now), crushes: crushes(now), messages: messages(now) }));
    await page.waitForTimeout(2000);
    await go(page, '/crush/suyeon');
    await page.waitForTimeout(2000);
    const ta = page.locator('textarea:visible').first();
    await ta.click();
    await page.keyboard.type(ASK, { delay: 5 });
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: '코치에게 보내기' }).click();
    await page.waitForTimeout(6500);
    writeFileSync(STATE, await page.evaluate(() => localStorage.getItem('mylovecoach.store.v1')));
    console.log('flow done, errors', errors.length, errors.slice(0, 3));
    await ctx.close();
  }

  const screens = {
    async home(page) {
      await page.waitForTimeout(1800);
    },
    async replies(page) {
      await go(page, '/crush/suyeon');
      await page.waitForTimeout(2400);
      console.log('scroll', await scrollTextTo(page, '이렇게 답장해 봐요', 196));
      await page.waitForTimeout(900);
    },
    async mind(page) {
      await go(page, '/crush/suyeon');
      await page.waitForTimeout(2400);
      console.log('scroll', await scrollTextTo(page, '관심 있을 가능성', 250));
      await page.waitForTimeout(900);
    },
    async memory(page) {
      await go(page, '/crush/suyeon');
      await page.waitForTimeout(2400);
      await page.getByRole('button', { name: /코치가 기억하는 이야기/ }).first().click();
      await page.waitForTimeout(1600);
    },
    async report(page) {
      await go(page, '/crush/suyeon/report');
      await page.waitForTimeout(2000);
      const make = page.getByText('분석 보고서 만들기', { exact: true });
      if (await make.count()) {
        await make.first().click();
        await page.waitForTimeout(4500);
      }
      await page.evaluate(() => document.querySelectorAll('*').forEach((e) => e.scrollTop && (e.scrollTop = 0)));
      await page.waitForTimeout(600);
    },
    async explore(page) {
      await page.getByRole('tab', { name: /탐색/ }).first().click().catch(async () => page.getByText('탐색', { exact: true }).first().click());
      await page.waitForTimeout(2200);
    },
  };

  for (const [name, run] of Object.entries(screens)) {
    if (!only.includes(name)) continue;
    const { ctx, page, errors } = await openApp(browser, DEVICE, finalState());
    try {
      await page.waitForTimeout(1500);
      await run(page);
      await statusBar(page);
      await homeBar(page);
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(outDir, `${name}.png`) });
      const t = await text(page);
      console.log(`== ${name}: 센딧=${/센딧|sendit/i.test(t)} errors=${errors.length}`);
      if (errors.length) console.log(errors.slice(0, 5));
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
