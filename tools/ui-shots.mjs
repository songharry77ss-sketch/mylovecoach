#!/usr/bin/env node
/**
 * 화면 사진 찍기 — 화면 실험실 웹 빌드를 띄워 장면(src/lab/scenarios.ts)마다 아이폰·안드로이드 크기로 찍고, 한눈에 보는 모아보기를 만든다.
 * GitHub 서버에서 .github/workflows/ui-shots.yml 이 부른다. 쓰는 법은 docs/UI_LAB.md.
 *
 *   node tools/ui-shots.mjs --web dist-lab --out ui-shots [--scenes paywall-*,home] [--devices ios,android] [--fonts <폴더>]
 *
 * - 결과: <out>/<기기>/<장면>.png · 한 화면을 넘으면 맨 아래까지 내린 <장면>.end.png · 모아보기 <out>/sheet-<기기>-N.png · report.json
 * - 콘솔 오류·화면 오류·밖으로 나가려는 요청이 있거나 할 일(steps)을 못 마친 장면은 실패로 적고, 하나라도 있으면 1 로 끝난다(사진은 모두 남긴다).
 * - playwright-core 는 저장소 의존성이 아니다 — PLAYWRIGHT_CORE=<폴더> 로 준다. 브라우저는 설치된 Chrome.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCALE = 3;
/** 기기마다 화면 크기와 위아래 시스템 영역. 안드로이드는 아래가 가장 좁은 버튼 3개(48) 기준 */
const DEVICES = {
  ios: { label: '아이폰', width: 390, height: 844, top: 47, bottom: 34 },
  android: { label: '안드로이드', width: 360, height: 800, top: 28, bottom: 48 },
};
/** 아이폰에서 카드로 올라오는 화면은 위에서 이만큼 내려와 시작한다 */
const IOS_CARD_TOP = 57;
/** 웹에 기능이 없어서 나는 줄 — 화면과는 상관없다 */
const HARMLESS = [/BackHandler is not supported on web/];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.otf': 'font/otf' };

const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const web = path.resolve(option('web', 'dist-lab'));
const out = path.resolve(option('out', 'ui-shots'));
const fonts = option('fonts');
const devices = option('devices', 'ios,android').split(',').map((d) => d.trim()).filter(Boolean);
const wanted = option('scenes', 'all').split(',').map((s) => s.trim()).filter(Boolean);

/** 웹 빌드와 찍은 사진을 함께 내주는 작은 서버 — 파일이 아닌 주소는 앱 화면(index.html) */
function serve() {
  const server = createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const [base, rel] = url.startsWith('/__shots/') ? [out, url.slice('/__shots/'.length)] : [web, url.slice(1)];
    let file = path.join(base, rel);
    if (!file.startsWith(base) || !existsSync(file) || statSync(file).isDirectory()) {
      if (path.extname(rel)) return res.writeHead(404).end();
      file = path.join(web, 'index.html');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    return res.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/**
 * 기기 글꼴 — 리눅스 Chrome 이 「시스템 글꼴」로 고를 것을 기기마다 따로 준다(fontconfig).
 * 아이폰은 Pretendard(Apple SD 산돌고딕과 폭·모양이 가장 가깝다), 안드로이드는 Roboto + Noto Sans KR. 이모지는 둘 다 Noto Color Emoji.
 */
function fontEnv(device) {
  if (!fonts) return {};
  const dir = path.resolve(fonts, device);
  const file = path.join(os.tmpdir(), `ui-shots-fonts-${device}.conf`);
  const families =
    device === 'ios'
      ? [['Pretendard', ['system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif']]]
      : [['Roboto', ['system-ui', '-apple-system']], ['Noto Sans KR', ['BlinkMacSystemFont', 'Segoe UI', 'Pretendard', 'Helvetica', 'Arial', 'sans-serif']]];
  const rules = families.flatMap(([family, asked]) =>
    asked.map((name) => `<match target="pattern"><test name="family" qual="any"><string>${name}</string></test><edit name="family" mode="assign" binding="same"><string>${family}</string></edit></match>`),
  );
  writeFileSync(file, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${dir}</dir><cachedir>${dir}/.cache</cachedir>${rules.join('')}</fontconfig>`);
  return { FONTCONFIG_FILE: file };
}

/**
 * 화면이 다 나올 때까지 — 움직임·글자 바뀜·스크롤이 0.4초 동안 없고 보이는 그림이 모두 떴을 때 (숫자가 세어 올라가기 전 쉬는 0.3초보다 길게).
 * 끝없이 도는 것(불러오는 중 표시)과 화면 밖의 그림(보일 때 불러온다)은 기다리지 않는다
 */
const settle = (page) =>
  page.evaluate(async () => {
    const end = performance.now() + 4000;
    let last = performance.now();
    const touch = () => (last = performance.now());
    // 용수철 움직임은 멈춘 뒤에도 0.7999↔0.8001 처럼 눈에 안 보이게 몇 초를 더 떤다 — 소수 둘째 자리까지 같으면 멈춘 것으로 본다
    const rough = (style) => style?.replace(/\d*\.\d+/g, (n) => Number(n).toFixed(2));
    const observer = new MutationObserver((list) => list.some((m) => m.attributeName !== 'style' || rough(m.oldValue) !== rough(m.target.getAttribute('style'))) && touch());
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
    document.addEventListener('scroll', touch, true);
    const moving = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity);
    const inView = ({ width, top, bottom }) => width > 0 && bottom > 0 && top < innerHeight;
    const loading = () => [...document.images].some((image) => !image.complete && inView(image.getBoundingClientRect()));
    while (performance.now() < end && (performance.now() - last < 400 || moving() || loading())) await new Promise((done) => setTimeout(done, 50));
    observer.disconnect();
    document.removeEventListener('scroll', touch, true);
    await document.fonts.ready;
  });

const visible = (locator) => locator.locator('visible=true');

/** 장면의 할 일 하나 — 사람처럼 화면에 보이는 이름으로 찾는다. 겹친 화면이 있으면 위에 있는 것(마지막) */
async function act(page, step) {
  if (step.wait) return page.waitForTimeout(step.wait);
  if (step.see) return visible(page.getByText(step.see)).first().waitFor({ timeout: 10_000 });
  if (step.type) {
    await visible(page.locator('textarea, input')).last().click({ timeout: 10_000 });
    return page.keyboard.insertText(step.type);
  }
  const named = ['radio', 'link', 'tab', 'checkbox', 'switch'].reduce((all, role) => all.or(page.getByRole(role, { name: step.tap })), page.getByRole('button', { name: step.tap }));
  return visible(named).last().click({ timeout: 10_000 });
}

/** 화면 가운데를 담은 스크롤 칸을 맨 아래까지 내린다. 한 화면에 다 보이면 false */
const scrollToEnd = (page) =>
  page.evaluate(async () => {
    let box = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    while (box && !(box.scrollHeight - box.clientHeight > 24 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!box || box.scrollTop + box.clientHeight > box.scrollHeight - 24) return false;
    // 목록은 보이는 만큼만 그려 두므로 몇 번 나눠 내려간다
    for (let i = 0; i < 4; i++) {
      box.scrollTop = box.scrollHeight;
      await new Promise((done) => setTimeout(done, 120));
    }
    return true;
  });

/** 이 글자가 화면 위쪽(머리말 아래)에 오게 내린다 */
const scrollToText = (page, text) =>
  visible(page.getByText(text)).last().evaluate((el) => {
    let box = el.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (box) box.scrollTop += el.getBoundingClientRect().top - innerHeight * 0.3;
  });

/** 기기의 시계·배터리와 아래 홈 막대(아이폰)·버튼 3개(안드로이드)를 그린다 — 앱이 실제로 쓸 수 있는 자리를 보여 준다. 아이폰 카드 화면은 카드 위 모양도 */
const drawSystemBars = (page, device, { card, dark }) =>
  page.evaluate(
    ({ name, d, card, dark, cardTop }) => {
      document.getElementById('ui-shots-bars')?.remove();
      const ink = dark ? '#fff' : '#111';
      const top = card || dark ? '#fff' : '#111';
      const clock = new Date().toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', hour12: name === 'ios' }).replace(/^\D+/, '');
      const icons = `<g fill="${top}"><rect y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" width="3" height="12" rx="1"/></g><rect x="26.5" y=".5" width="23" height="11" rx="3.4" fill="none" stroke="${top}" stroke-opacity=".4"/><rect x="28" y="2" width="17" height="8" rx="2" fill="${top}"/>`;
      const w = d.width;
      const parts = [];
      // 카드 뒤 어두운 바탕 · 뒤 화면의 윗변 · 카드의 둥근 모서리
      if (card) parts.push(`<path d="M0 0H${w}V${cardTop + 12}a12 12 0 0 0-12-12H12a12 12 0 0 0-12 12Z"/><path d="M16 ${cardTop}a10 10 0 0 1 10-10H${w - 26}a10 10 0 0 1 10 10Z" fill="${dark ? '#1b1b1f' : '#a7a7ac'}"/>`);
      const y = name === 'ios' ? 33 : 19;
      parts.push(`<text x="${name === 'ios' ? 32 : 18}" y="${y}" font-size="${name === 'ios' ? 16 : 13}" font-weight="600" fill="${top}">${clock}</text><g transform="translate(${w - (name === 'ios' ? 78 : 66)} ${y - 11})">${icons}</g>`);
      const base = d.height;
      if (name === 'ios') parts.push(`<rect x="${w / 2 - 67}" y="${base - 13}" width="134" height="5" rx="2.5" fill="${ink}"/>`);
      else parts.push(`<g fill="none" stroke="${ink}" stroke-opacity=".75" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M${w * 0.22 - 6} ${base - 31}v14m6-14v14m6-14v14"/><rect x="${w / 2 - 7}" y="${base - 31}" width="14" height="14" rx="4"/><path d="m${w * 0.78 + 4} ${base - 31}-7 7 7 7"/></g>`);
      document.body.insertAdjacentHTML('beforeend', `<svg id="ui-shots-bars" width="${w}" height="${base}" style="position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:system-ui">${parts.join('')}</svg>`);
    },
    { name: device, d: DEVICES[device], card, dark, cardTop: IOS_CARD_TOP },
  );

/** 장면 하나를 찍는다 */
async function shoot(browser, base, device, scene, iosCards) {
  const d = DEVICES[device];
  const errors = [];
  const files = [];
  const started = Date.now();
  const context = await browser.newContext({ viewport: { width: d.width, height: d.height }, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true, locale: scene.lang === 'en' ? 'en-US' : 'ko-KR', timezoneId: 'Asia/Seoul' });
  try {
    await context.route((url) => url.protocol.startsWith('http') && url.origin !== base, (route) => {
      errors.push(`밖으로 요청: ${route.request().url().slice(0, 120)}`);
      return route.abort();
    });
    // 머리말의 뒤로 가기 그림 — 웹 빌드에는 안드로이드 화살표만 들어 있다
    if (device === 'ios') await context.route(/\/back-icon\.\w+\.png/, (route) => route.fulfill({ path: path.join(ROOT, 'node_modules/expo-router/assets/react-navigation/elements/back-icon@4x.ios.png') }));
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`화면 오류: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !HARMLESS.some((re) => re.test(m.text())) && errors.push(`콘솔 오류: ${m.text().slice(0, 300)}`));
    const cdp = await context.newCDPSession(page);
    const insets = (top) => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom: d.bottom, left: 0, right: 0 } });
    await insets(d.top);

    // 장면을 채운 뒤 그 화면 주소로 한 번 다시 열린다 (src/lab/start.ts)
    await page.goto(`${base}/?${new URLSearchParams({ lab: scene.name, os: device })}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => globalThis.__UI_LAB__?.ready && document.getElementById('root')?.childElementCount > 0, null, { timeout: 20_000 });
    // 로고 인트로는 누르면 건너뛴다
    const intro = page.getByRole('button', { name: /누르면 바로 시작해요|Tap to start/ });
    if (await intro.count()) {
      await intro.click();
      await intro.waitFor({ state: 'detached', timeout: 10_000 });
    }
    await settle(page);
    const steps = scene.steps ?? [];
    for (const [i, step] of steps.entries()) {
      await act(page, step);
      // 저절로 사라지는 화면(quick)은 마지막 할 일 뒤에 기다리지 않는다
      if (!scene.quick || i < steps.length - 1) await settle(page);
    }
    // 아이폰의 카드 화면이면 위 여백을 카드 시작 자리로 바꾼다
    const at = new URL(page.url()).pathname;
    const card = device === 'ios' && iosCards.some((route) => new RegExp(`^/${route.replace(/\[\w+\]/g, '[^/]+')}$`).test(at));
    if (card) {
      await insets(IOS_CARD_TOP);
      await settle(page);
    }
    if (scene.scroll) {
      await scrollToText(page, scene.scroll);
      await settle(page);
    }
    const snap = async (suffix) => {
      await drawSystemBars(page, device, { card, dark: scene.scheme === 'dark' });
      const file = `${device}/${scene.name}${suffix}.png`;
      await page.screenshot({ path: path.join(out, file) });
      files.push(file);
    };
    await snap('');
    if (!scene.scroll && !scene.quick && (await scrollToEnd(page))) {
      await settle(page);
      await snap('.end');
    }
  } catch (e) {
    errors.push(`찍지 못함: ${String(e.message ?? e).split('\n')[0]}`);
    const file = `${device}/${scene.name}.failed.png`;
    await context.pages()[0]?.screenshot({ path: path.join(out, file) }).then(() => files.push(file), () => {});
  } finally {
    await context.close();
  }
  return { device, scene: scene.name, title: scene.title, seconds: Math.round((Date.now() - started) / 100) / 10, files, errors };
}

/** 모아보기 — 폭 2400px 안쪽, 한 장에 6칸 × 2줄 */
async function contactSheets(browser, base, device, results) {
  const shots = results.filter((r) => r.device === device).flatMap((r) => r.files.map((file) => ({ ...r, file })));
  const sheets = [];
  const page = await browser.newPage({ viewport: { width: 2400, height: 1200 } });
  for (let i = 0; i < shots.length; i += 12) {
    const cells = shots.slice(i, i + 12).map(
      (s) => `<figure class="${s.errors.length ? 'bad' : ''}"><figcaption><b>${s.title}${s.file.endsWith('.end.png') ? ' (맨 아래)' : ''}</b><span>${path.basename(s.file, '.png')}${s.errors.length ? ` · 오류 ${s.errors.length}` : ''}</span></figcaption><img src="${base}/__shots/${s.file}"></figure>`,
    );
    await page.setContent(`<style>body{margin:0;padding:16px;background:#d9dce3;font-family:system-ui;display:grid;grid-template-columns:repeat(6,1fr);gap:16px}figure{margin:0}figcaption{height:48px;line-height:22px;font-size:18px;overflow:hidden}figcaption *{display:block;white-space:nowrap}span{font-size:15px;color:#555}img{width:100%;display:block;border-radius:18px}.bad img{outline:6px solid #e5484d}.bad span{color:#e5484d}</style>${cells.join('')}`, { waitUntil: 'load' });
    const file = `sheet-${device}-${i / 12 + 1}.png`;
    await page.screenshot({ path: path.join(out, file), fullPage: true });
    sheets.push(file);
  }
  await page.close();
  return sheets;
}

async function main() {
  for (const d of devices) if (!DEVICES[d]) throw new Error(`모르는 기기: ${d} — ${Object.keys(DEVICES).join(', ')}`);
  if (!existsSync(path.join(web, 'index.html'))) throw new Error(`웹 빌드가 없어요: ${web}`);
  const { chromium } = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
  rmSync(out, { recursive: true, force: true });
  devices.forEach((d) => mkdirSync(path.join(out, d), { recursive: true }));
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browsers = Object.fromEntries(await Promise.all(devices.map(async (d) => [d, await chromium.launch({ channel: 'chrome', headless: true, env: { ...process.env, ...fontEnv(d) } })])));
  const started = Date.now();
  const results = [];
  let sheets = [];
  try {
    const probe = await browsers[devices[0]].newPage();
    await probe.goto(`${base}/?os=ios`, { waitUntil: 'load' });
    const lab = await probe.evaluate(() => globalThis.__UI_LAB__);
    await probe.close();
    if (!lab) throw new Error('화면 실험실 빌드가 아니에요 — EXPO_PUBLIC_UI_LAB=1 로 만들어 주세요');
    if (!lab.nativeLook) throw new Error('기기 모양 흉내가 빠진 빌드예요 — EXPO_OVERRIDE_METRO_CONFIG=tools/ui-lab/metro.config.js 로 만들어 주세요');

    const patterns = wanted.map((w) => new RegExp(`^${w === 'all' ? '.*' : w.replace(/[^\w*-]/g, '').replace(/\*/g, '.*')}$`));
    const none = wanted.filter((_, i) => !lab.scenes.some((s) => patterns[i].test(s.name)));
    if (none.length) throw new Error(`없는 장면: ${none.join(', ')} — 있는 장면: ${lab.scenes.map((s) => s.name).join(', ')}`);
    const scenes = lab.scenes.filter((s) => patterns.some((re) => re.test(s.name)));
    const jobs = scenes.flatMap((scene) => devices.filter((d) => !scene.platform || scene.platform === d).map((device) => ({ scene, device })));
    console.log(`장면 ${scenes.length}개 · 사진 ${jobs.length}벌을 찍어요`);
    const queue = [...jobs.entries()];
    await Promise.all(
      Array.from({ length: Math.min(4, os.cpus().length) }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          const [index, { scene, device }] = job;
          results[index] = await shoot(browsers[device], base, device, scene, lab.iosCards);
          const { errors, files, seconds } = results[index];
          console.log(`${errors.length ? '실패' : '찍음'} ${device} ${scene.name} (${files.length}장, ${seconds}초)${errors.map((e) => `\n    ${e}`).join('')}`);
        }
      }),
    );
    for (const d of devices) sheets.push(...(await contactSheets(browsers[d], base, d, results)));
  } finally {
    await Promise.all(Object.values(browsers).map((b) => b.close()));
    server.close();
  }
  const failed = results.filter((r) => r.errors.length);
  writeFileSync(path.join(out, 'report.json'), JSON.stringify({ sheets, results }, null, 1));
  const summary = [
    `### 화면 사진 ${results.reduce((n, r) => n + r.files.length, 0)}장 · 장면 ${new Set(results.map((r) => r.scene)).size}개 · 실패 ${failed.length}`,
    ...failed.map((r) => `- **${r.scene}** (${DEVICES[r.device].label}) — ${r.errors.join(' / ')}`),
    ...(process.env.GITHUB_RUN_ID ? ['', '```bash', `gh run download ${process.env.GITHUB_RUN_ID} -n ui-sheets -D ui-sheets   # 모아보기만`, `gh run download ${process.env.GITHUB_RUN_ID} -n ui-shots -D ui-shots     # 전부`, '```'] : []),
  ].join('\n');
  console.log(`\n${summary}\n(${Math.round((Date.now() - started) / 1000)}초)`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (failed.length) process.exitCode = 1;
}

await main();
