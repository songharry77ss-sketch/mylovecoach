// PC 에서 실행: node tools/report-pass-products.mjs [--ios] [--android] [--only report|pass7] [--shot-report <png>] [--shot-pass7 <png>] [--apply] [--finish] [--secrets <폴더>] [--repo <저장소>]
// 2026-12-23 결제 회복(1.7.0): 새 소모성 상품 두 개를 App Store 와 Google Play 에 만든다.
//   mylovecoach.report.1    속마음 결과서 — 결과서 1건 + 하루 이용권   한국 6,900원 · 미국 3.99달러 · 일본 600엔
//   mylovecoach.pass.7days  7일 이용권   — 7일 무제한 + 결과서 1건     한국 9,900원 · 미국 5.99달러 · 일본 900엔
// 판매 지역은 지금 팔리는 하루 이용권과 똑같이(+ 새 나라 자동). 한국·일본 말고는 달러 값에서 스토어가 환산한다.
//
//   기본은 확인만 한다(dry-run) — 번호가 비어 있는지, 가격대·판매 지역·환산 값을 읽기만 한다.
//   --apply  : 실제로 만든다. 상품 번호는 한 번 만들면 지워도 다시 못 쓴다 → 확인만 먼저 돌려 ✗ 가 없는지 본다.
//   --ios / --android : 한쪽 스토어만 (없으면 둘 다) · --only : 한 상품만
//   --shot-report / --shot-pass7 : App Store 심사용 화면(그 상품이 보이는 결제 화면, 1290×2796 PNG). 없으면 건너뛰고 남은 일로 알린다.
//              상품을 먼저 만들고 나중에 이 옵션으로 다시 돌리면 그림만 올린다.
//   --finish : 만들다 끊긴 상품의 빈 칸만 이어서 채운다 (애플 「메타데이터 누락」·플레이 「초안」일 때만, 이미 든 값은 그대로)
//   --repo   : 저장소 위치. 이 파일이 저장소 tools/ 안에 있으면 필요 없다
//
// 안전장치
//   · 상품 번호는 아래 두 개뿐이다. 다른 상품은 읽기만 한다 (하루 이용권을 본보기로 읽는다).
//   · 이미 있는 상품은 상태만 보여 준다. 판매 중이거나 심사에 나간 상품은 어떤 옵션으로도 고치지 않는다.
//   · 확인에서 하나라도 어긋나면 아무것도 만들지 않고, 만들다가 막히면 그 자리에서 멈춘다.
// ※ Play 는 만들면 바로 팔 수 있는 상태가 된다. 앱은 이 번호를 아는 1.7.0 부터 보여 준다 — 새 앱이 나가기 전에 만들어 둔다.
// ※ App Store 는 값과 이름만 들어가면 TestFlight 에서 살 수 있고, 심사용 화면까지 있어야 심사에 낼 수 있다(READY_TO_SUBMIT).
//   심사는 이 도구가 내지 않는다. 1.7.0 버전과 같은 묶음에 넣는다 — 상품 페이지의 「심사에 추가」, 또는 API 4.4.1 부터 되는
//   reviewSubmissionItems 의 inAppPurchaseVersion (소모성은 하루 이용권이 이미 승인돼 있어 API 로 넣을 수 있다).
//   상품은 맨 마지막에 넣고, 넣은 뒤에는 빼지 않는다 — 뺀 상품은 READY_FOR_REVIEW 에 갇혀 다시 못 낸다는 신고가 이어진다(2026-10).
import { Buffer } from 'node:buffer';
import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const die = (message) => {
  console.error(message);
  process.exit(1);
};
// 옵션을 잘못 적으면(--andriod 등) 두 스토어에 다 만들 수 있으니 모르는 옵션은 받지 않는다
const opt = {};
for (let args = process.argv.slice(2), i = 0; i < args.length; i++) {
  if (['--ios', '--android', '--apply', '--finish'].includes(args[i])) opt[args[i]] = true;
  else if (['--only', '--shot-report', '--shot-pass7', '--secrets', '--repo'].includes(args[i]) && args[i + 1] && !args[i + 1].startsWith('--')) opt[args[i]] = args[++i];
  else die(`모르는 옵션이거나 값이 빠졌다: ${args[i]}`);
}
const apply = opt['--apply'] === true;
// 출력을 「| head」 처럼 중간에 끊어도 만들던 상품은 끝까지 만든다 (끊긴 출력 때문에 죽으면 반쯤 만든 상품이 남는다)
process.stdout.on('error', () => {});
// 확인만 할 때는 쓰는 요청이 실수로도 나가지 않게 막는다 (구글 로그인과, 계산만 하는 환산 요청은 빼고)
if (!apply) {
  const send = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    const reads = (init?.method ?? 'GET') === 'GET' || /^https:\/\/oauth2\.googleapis\.com\/token$|\/pricing:convertRegionPrices$/.test(String(url));
    return reads ? send(url, init) : Promise.reject(new Error(`확인만 하는 실행이라 보내지 않았다: ${init.method} ${url}`));
  };
}

const repo = resolve(opt['--repo'] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const lib = (file) => import(pathToFileURL(join(repo, 'tools', 'lib', file)).href);
if (!existsSync(join(repo, 'tools', 'lib', 'asc-api.mjs'))) die(`저장소를 찾지 못했다: ${repo} — --repo 로 위치를 준다`);
const { createAscClient, secretsRoot } = await lib('asc-api.mjs');
const { len, pngSize } = await lib('store-listing-en.mjs');
const root = secretsRoot(process.argv.slice(2));

const PACKAGE = 'app.mylovecoach.android';
/** 판매 지역을 따라 할 본보기 — 읽기만 한다 */
const DAY_PASS = 'mylovecoach.pass.day';

// 심사 메모의 화면 이름은 1.7.0 앱과 같아야 한다 — 앱에서 버튼 이름을 바꾸면 여기도 고친 뒤 만든다
const PRODUCTS = [
  {
    key: 'report',
    productId: 'mylovecoach.report.1',
    price: { KR: 6900, US: 3.99, JP: 600 },
    ko: { name: '속마음 결과서', description: '속마음 결과서 1건 + 하루 이용권 (자동 결제 없음)' },
    en: { name: 'Deep Report', description: '1 deep report + 24 hours unlimited' },
    note: [
      '[English] Consumable: 1 Deep Report plus unlimited coaching for 24 hours from the purchase. One-time payment, no auto-renewal.',
      'Where to buy: get one coaching result in a chat room (the first one is free, no account needed), open the Deep Report card under the result, make the report (the first part is free), then tap the button that shows the full report. The purchase sheet opens. It is also in the Me tab > "See passes" > "See other passes".',
      'The report is an AI estimate based on the conversation the user uploaded. It is for reference only, and the app says so. Terms of Use and Privacy Policy links are on the purchase screen.',
      '',
      '[한국어] 속마음 결과서 1건과, 결제한 때부터 24시간 코칭 무제한을 함께 드리는 소모성 상품입니다. 한 번만 결제하며 자동 결제가 없습니다.',
      '살 수 있는 곳: 대화방에서 코칭을 한 번 받고(첫 1회 무료, 가입 필요 없음) 결과 아래의 속마음 결과서 카드를 열어 결과서를 만든 뒤(앞부분 무료) 전체 보기 버튼을 누르면 구매 화면이 열립니다. 마이 탭 → 「이용권 보기」 → 「다른 이용권 보기」에도 있습니다.',
      '결과서는 사용자가 올린 대화를 바탕으로 한 AI 추측이며 참고용이라고 앱에 표시합니다. 구매 화면에 이용약관과 개인정보 처리방침 링크가 있습니다.',
    ].join('\n'),
  },
  {
    key: 'pass7',
    productId: 'mylovecoach.pass.7days',
    price: { KR: 9900, US: 5.99, JP: 900 },
    ko: { name: '7일 이용권', description: '7일 무제한 + 속마음 결과서 1건 (자동 결제 없음)' },
    en: { name: '7-Day Pass', description: '7 days unlimited + 1 deep report' },
    note: [
      '[English] Consumable: unlimited coaching for 7 days from the purchase, plus 1 Deep Report. One-time payment, no auto-renewal. If another pass is still active, the 7 days are added after it.',
      'Where to buy: the Me tab > "See passes", or the purchase sheet that opens when the free coaching is used up.',
      'Coaching answers and the report are AI estimates for reference only, and the app says so. Terms of Use and Privacy Policy links are on the purchase screen.',
      '',
      '[한국어] 결제한 때부터 7일 동안 코칭 무제한과 속마음 결과서 1건을 함께 드리는 소모성 상품입니다. 한 번만 결제하며 자동 결제가 없습니다. 다른 이용권을 쓰는 중에 사면 남은 시간 뒤에 7일이 이어집니다.',
      '살 수 있는 곳: 마이 탭 → 「이용권 보기」, 또는 무료 코칭을 다 쓰면 열리는 구매 화면.',
      '코칭 답변과 결과서는 AI 추측이며 참고용이라고 앱에 표시합니다. 구매 화면에 이용약관과 개인정보 처리방침 링크가 있습니다.',
    ].join('\n'),
  },
].filter((p) => !opt['--only'] || p.key === opt['--only']);
if (!PRODUCTS.length) die('--only 는 report 나 pass7 이다');

/** 값을 확인해 보여 줄 나라 — [이름, 애플 코드, 플레이 코드] */
const NATIONS = [['한국', 'KOR', 'KR'], ['미국', 'USA', 'US'], ['일본', 'JPN', 'JP'], ['독일', 'DEU', 'DE'], ['인도', 'IND', 'IN'], ['영국', 'GBR', 'GB'], ['브라질', 'BRA', 'BR'], ['베트남', 'VNM', 'VN'], ['남아공', 'ZAF', 'ZA']];
const FIXED = NATIONS.slice(0, 3);

const problems = [];
const todo = [];
const bad = (message) => {
  problems.push(message);
  console.log(`  ✗ ${message}`);
};
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 다시 해 볼 만한 잠깐의 오류인지 — 끊김·429·5xx */
const passing = (e) => (e.status ? e.status === 429 || e.status >= 500 : /fetch failed|terminated|timeout|socket|ECONN/i.test(e.message));
async function retry(fn) {
  for (let i = 1; ; i++)
    try {
      return await fn();
    } catch (e) {
      if (!passing(e) || i === 5) throw e;
      await sleep(3000 * i);
    }
}

/**
 * 빈 칸 하나를 채운다. 응답을 잃었어도 들어갔는지부터 다시 보고 보내, 같은 것을 두 번 만들지 않는다.
 * look: 지금 든 값(없으면 null) · same: 원하는 값인지 · send: 보내기 · fresh: 이번 실행에서 만든 상품이라 기본값을 덮어도 되는지
 */
async function fill(label, { look, same = () => true, send, fresh }) {
  const now = await look();
  if (now != null && same(now)) return console.log(`  = ${label}: 이미 있음`);
  if (now != null && !fresh) return bad(`${label}: 다른 값이 들어 있어 건드리지 않았다`);
  for (let i = 1; ; i++)
    try {
      await send();
      break;
    } catch (e) {
      const after = await look();
      if (after != null && same(after)) break;
      if (!passing(e) || i === 4) throw new Error(`${label} — ${e.message}`);
      await sleep(3000 * i);
    }
  for (let i = 0; i < 10; i++) {
    const after = await look();
    if (after != null && same(after)) return console.log(`  ✓ ${label}`);
    await sleep(3000);
  }
  throw new Error(`${label} — 보냈는데 들어간 것이 확인되지 않는다`);
}

// ───────────── 스토어에 묻기 전에 볼 것 ─────────────
function checkLocal() {
  // 번호가 앱 코드와 다르면 앱이 상품을 못 찾는다. 원화 값은 구글 결제 알림에 금액이 없어 서버가 이 값으로 매출을 적는다
  const src = readFileSync(join(repo, 'src', 'lib', 'billing', 'plans.ts'), 'utf8');
  for (const p of PRODUCTS) {
    const plan = (src.match(new RegExp(`(\\w+):\\s*'${p.productId.replaceAll('.', '\\.')}'`)) ?? [])[1];
    const won = plan && (src.match(new RegExp(`\\b${plan}:\\s*'₩([\\d,]+)'`)) ?? [])[1]?.replaceAll(',', '');
    const wrong = !plan ? `${p.productId} 가 없다` : Number(won) !== p.price.KR ? `${p.ko.name} 값이 ${won ?? '?'}원이다` : '';
    // 확인만 할 때는 새 앱 코드가 없는 사본에서도 돌릴 수 있게 알리기만 한다
    if (wrong && apply) bad(`앱 코드(${repo} 의 plans.ts)에 ${wrong} — 1.7.0 코드가 있는 사본에서 돌린다`);
    else console.log(wrong ? `  ⚠ 앱 코드(${repo} 의 plans.ts)에 ${wrong} — --apply 는 1.7.0 코드가 있는 사본에서만 된다` : `  ✓ ${p.ko.name}: 앱 코드의 번호·원화 값과 같음`);
    // 애플 한도가 더 짧다 (플레이는 이름 55자·설명 200자)
    for (const t of [p.ko, p.en]) if (len(t.name) > 30 || len(t.description) > 45) bad(`글이 길다(이름 30자·설명 45자까지): ${t.name} / ${t.description}`);
    if (len(p.note) > 4000) bad(`${p.ko.name} 심사 메모가 4,000자를 넘는다`);
  }
}

/** 애플에 올릴 심사용 화면. 상품을 만든 뒤에 거절되지 않게 크기와 투명 정보를 먼저 본다 */
function shotOf(p) {
  const file = opt[`--shot-${p.key}`];
  if (!file) return null;
  if (!existsSync(file)) return void bad(`심사용 화면 파일이 없다: ${file}`);
  const buf = readFileSync(file);
  const size = pngSize(buf);
  if (!size || !['1290x2796', '1320x2868', '1260x2736'].includes(`${size.width}x${size.height}`)) return void bad(`심사용 화면은 1290×2796 PNG 여야 한다: ${file} (${size ? `${size.width}×${size.height}` : 'PNG 아님'})`);
  if ([4, 6].includes(buf[25])) return void bad(`심사용 화면에 투명 정보가 들어 있다 — RGB PNG 로 바꾼다: ${file}`);
  return buf;
}

// ───────────── App Store ─────────────
/** 읽어서 확인하고, --apply 때 할 일을 돌려준다 */
async function appStore() {
  const { api, uploadAsset, findApp } = createAscClient(root);
  const rel = (type, id) => ({ data: { type, id } });
  const get = (path) => retry(() => api('GET', path));
  const maybe = (path) => get(path).then((r) => (r.data ? r : null), (e) => (e.status === 404 ? null : Promise.reject(e)));
  async function pages(path) {
    const out = { data: [], included: [] };
    for (let next = path; next; ) {
      const page = await get(next);
      out.data.push(...(page.data ?? []));
      out.included.push(...(page.included ?? []));
      next = page.links?.next;
    }
    return out;
  }
  const territoryOf = (x) => x.relationships?.territory?.data?.id;

  const app = await retry(findApp);
  if (!app) throw new Error('앱을 찾지 못했다');
  const findIap = async (productId) => (await pages(`/v1/apps/${app.id}/inAppPurchasesV2?limit=200`)).data.find((i) => i.attributes.productId === productId) ?? null;

  /** 판매 지역 { ids, auto(새 나라 자동) } — 설정이 없으면 null */
  async function areaOf(id) {
    const a = await maybe(`/v2/inAppPurchases/${id}/inAppPurchaseAvailability`);
    return a && { ids: (await pages(`/v1/inAppPurchaseAvailabilities/${a.data.id}/availableTerritories?limit=200`)).data.map((t) => t.id), auto: a.data.attributes.availableInNewTerritories === true };
  }
  /** 오늘 적용되는 값 { base(기준 지역), manual(직접 넣은 값), auto(애플 환산) } — 나라 코드 → 숫자. 가격 일정이 없으면 null */
  async function pricesOf(id) {
    const today = new Date().toISOString().slice(0, 10);
    const plan = await maybe(`/v2/inAppPurchases/${id}/iapPriceSchedule?include=baseTerritory`);
    if (!plan) return null;
    const load = async (kind) => {
      const { data, included } = await pages(`/v1/inAppPurchasePriceSchedules/${plan.data.id}/${kind}?include=inAppPurchasePricePoint,territory&limit=200`);
      const point = new Map(included.filter((x) => x.type === 'inAppPurchasePricePoints').map((x) => [x.id, Number(x.attributes.customerPrice)]));
      const live = data.filter(({ attributes: a }) => !(a?.startDate > today) && !(a?.endDate <= today && a?.endDate));
      return new Map(live.map((x) => [territoryOf(x), point.get(x.relationships.inAppPurchasePricePoint.data.id)]));
    };
    return { base: plan.data.relationships?.baseTerritory?.data?.id, manual: await load('manualPrices'), auto: await load('automaticPrices') };
  }
  /** 이름·설명을 담는 상품 버전 — 심사는 이 버전 단위로 받는다 (App Store Connect API 4.4.1 부터) */
  const versionsOf = async (id) => (await pages(`/v2/inAppPurchases/${id}/versions?limit=50`)).data.sort((a, b) => b.attributes.version - a.attributes.version);
  const draftOf = async (id) => (await versionsOf(id)).find((v) => v.attributes.state === 'PREPARE_FOR_SUBMISSION') ?? null;
  const textsOf = async (versionId) => (await pages(`/v1/inAppPurchaseVersions/${versionId}/localizations?limit=50`)).data.map((l) => l.attributes);
  const reviewShot = async (id) => (await maybe(`/v2/inAppPurchases/${id}/appStoreReviewScreenshot`))?.data ?? null;
  const shotReady = (s) => ['COMPLETE', 'UPLOAD_COMPLETE'].includes(s.attributes.assetDeliveryState?.state);

  const day = await findIap(DAY_PASS);
  const area = day && (await areaOf(day.id));
  if (day?.attributes.state !== 'APPROVED' || !area) throw new Error('본보기로 쓸 하루 이용권이 판매 중이 아니다');
  console.log(`  · 본보기 하루 이용권: ${day.attributes.state} · 판매 지역 ${area.ids.length}곳 · 새 나라 자동 ${area.auto ? '켬' : '꺼짐'}`);
  if (!area.auto || FIXED.some(([, code]) => !area.ids.includes(code))) bad('하루 이용권의 판매 지역이 예상과 다르다 (새 나라 자동 켬, 한국·미국·일본 포함이어야 함)');

  const currency = new Map((await pages('/v1/territories?limit=200')).data.map((t) => [t.id, t.attributes.currency]));
  const show = (value) => NATIONS.map(([name, code]) => `${name} ${value(code) == null ? '없음' : `${currency.get(code)} ${value(code)}`}`).join(' · ');
  /** 그 상품에서 고를 수 있는 가격대 중 우리 값과 정확히 같은 것 — [나라 코드, 가격대 id] (없으면 id 가 undefined) */
  async function pointsFor(iapId, p) {
    const { data } = await pages(`/v2/inAppPurchases/${iapId}/pricePoints?filter[territory]=${FIXED.map(([, code]) => code).join(',')}&include=territory&limit=8000`);
    return FIXED.map(([, code, play]) => [code, data.find((x) => territoryOf(x) === code && Number(x.attributes.customerPrice) === p.price[play])?.id]);
  }

  /** 지금 모습을 보여 주고, 원하는 모습과 다른 곳을 돌려준다 */
  async function report(p, iap) {
    const [version] = await versionsOf(iap.id);
    const [texts, where, price, shot] = [version ? await textsOf(version.id) : [], await areaOf(iap.id), await pricesOf(iap.id), await reviewShot(iap.id)];
    const valueOf = (code) => price?.manual.get(code) ?? price?.auto.get(code);
    console.log(`  · 상태 ${iap.attributes.state} · 버전 ${version ? `${version.attributes.version}(${version.attributes.state})` : '없음'} · 이름 ${texts.map((t) => `${t.locale} 「${t.name}」`).join(' · ') || '없음'} · 심사용 화면 ${shot ? (shot.attributes.assetDeliveryState?.state ?? '있음') : '없음'}`);
    console.log(`  · 판매 지역 ${where?.ids.length ?? 0}곳 · 새 나라 자동 ${where?.auto ? '켬' : '꺼짐'} · 값이 있는 나라 ${price ? price.manual.size + price.auto.size : 0}곳 (기준 ${price?.base ?? '없음'})`);
    console.log(`  · 값: ${show(valueOf)}`);
    return [
      ...(where?.auto && sameSet(where.ids, area.ids) ? [] : ['판매 지역이 하루 이용권과 다르다']),
      ...FIXED.filter(([, code, play]) => valueOf(code) !== p.price[play]).map(([name]) => `${name} 값이 다르다`),
      ...(area.ids.every((t) => valueOf(t) != null) ? [] : ['값이 없는 나라가 있다 (애플 환산은 몇 분 걸리기도 한다 — 옵션 없이 다시 돌려 본다)']),
      ...([['ko', p.ko], ['en-US', p.en]].every(([locale, t]) => texts.some((x) => x.locale === locale && x.name === t.name && x.description === t.description)) ? [] : ['한국어·영어 이름이나 설명이 다르다']),
    ];
  }

  const jobs = [];
  for (const p of PRODUCTS) {
    const iap = await findIap(p.productId);
    const shot = shotOf(p);
    console.log(`\n  ▸ ${p.ko.name} ${p.productId} — ${iap ? '이미 있음' : '번호 비어 있음'}`);
    // 심사에 나갔거나 팔리는 상품은 어떤 옵션으로도 고치지 않는다
    const unfinished = iap?.attributes.state === 'MISSING_METADATA';
    if (iap) {
      for (const difference of await report(p, iap)) console.log(`  ⚠ ${difference}`);
      if (!unfinished) {
        console.log('  · 완성됐거나 심사에 나간 상품이라 건드리지 않는다');
        continue;
      }
    } else {
      const points = await pointsFor(day.id, p);
      for (const [i, [name, , play]] of FIXED.entries()) if (!points[i][1]) bad(`${p.ko.name}: ${name} ${p.price[play]} 가격대가 없다`);
      const usd = points.find(([code]) => code === 'USA')[1];
      if (usd) {
        const equal = new Map((await pages(`/v1/inAppPurchasePricePoints/${usd}/equalizations?include=territory&limit=200`)).data.map((x) => [territoryOf(x), Number(x.attributes.customerPrice)]));
        for (const [, code, play] of FIXED) equal.set(code, p.price[play]);
        console.log(`  · 값(한국·미국·일본은 고정, 나머지는 애플 환산): ${show((code) => equal.get(code))}`);
        const none = area.ids.filter((t) => !equal.has(t));
        if (none.length) bad(`${p.ko.name}: 환산 값이 없는 나라 ${none.join(', ')}`);
      }
    }
    console.log(`  · 심사용 화면: ${shot ? '준비됨' : `없음 (--shot-${p.key} <png>)`}`);
    if (!shot) todo.push(`App Store 「${p.ko.name}」 심사용 화면 올리기: --ios --only ${p.key} --shot-${p.key} <1290×2796 png> --apply (없으면 심사에 낼 수 없다)`);
    if (iap && !opt['--finish'] && !shot) {
      console.log('  · 만들다 만 상품이다 — 빈 칸을 채우려면 --finish, 그림만 올리려면 --shot 옵션');
      continue;
    }
    jobs.push({ label: `${p.ko.name} ${iap ? '이어 하기' : '만들기'}`, run: () => make(p, iap, shot) });
  }
  return jobs;

  async function make(p, before, shot) {
    const fresh = !before;
    if (fresh) {
      if (await findIap(p.productId)) throw new Error('확인하는 사이에 상품이 생겼다 — 다시 확인부터');
      await fill('상품 만들기', {
        look: () => findIap(p.productId),
        send: () =>
          api('POST', '/v2/inAppPurchases', {
            data: { type: 'inAppPurchases', attributes: { name: p.ko.name, productId: p.productId, inAppPurchaseType: 'CONSUMABLE', familySharable: false, reviewNote: p.note }, relationships: { app: rel('apps', app.id) } },
          }),
      });
      await sleep(5000); // 방금 만든 상품이 다른 조회에도 나타날 시간을 준다
    }
    const { id } = await findIap(p.productId);
    if (fresh || opt['--finish']) {
      await fill('상품 버전', { look: () => draftOf(id), send: () => api('POST', '/v1/inAppPurchaseVersions', { data: { type: 'inAppPurchaseVersions', relationships: { inAppPurchase: rel('inAppPurchases', id) } } }) });
      const version = await draftOf(id);
      for (const [locale, t] of [['ko', p.ko], ['en-US', p.en]]) {
        const attributes = { locale, name: t.name, description: t.description };
        await fill(`이름·설명 ${locale}`, {
          look: async () => (await textsOf(version.id)).find((x) => x.locale === locale),
          same: (x) => x.name === t.name && x.description === t.description,
          // 새 방식(버전에 붙이기)이 막히면 특가·1년권을 만들 때 쓴 예전 길로 넣는다 — 애플이 같은 초안 버전에 넣어 준다
          send: () =>
            api('POST', '/v2/inAppPurchaseLocalizations', { data: { type: 'inAppPurchaseLocalizations', attributes, relationships: { version: rel('inAppPurchaseVersions', version.id) } } }).catch((e) => {
              if (passing(e)) throw e;
              console.log(`  … ${e.message} — 예전 방식으로 넣는다`);
              return api('POST', '/v1/inAppPurchaseLocalizations', { data: { type: 'inAppPurchaseLocalizations', attributes, relationships: { inAppPurchaseV2: rel('inAppPurchases', id) } } });
            }),
        });
      }
      await fill(`판매 지역 ${area.ids.length}곳 + 새 나라 자동`, {
        fresh,
        look: () => areaOf(id),
        same: (x) => x.auto && sameSet(x.ids, area.ids),
        send: () =>
          api('POST', '/v1/inAppPurchaseAvailabilities', {
            data: { type: 'inAppPurchaseAvailabilities', attributes: { availableInNewTerritories: true }, relationships: { inAppPurchase: rel('inAppPurchases', id), availableTerritories: { data: area.ids.map((t) => ({ type: 'territories', id: t })) } } },
          }),
      });
      const points = await pointsFor(id, p);
      if (points.some(([, point]) => !point)) throw new Error('새 상품에서 가격대를 찾지 못했다');
      await fill('값 (미국 기준 · 한국·일본 고정)', {
        fresh,
        look: () => pricesOf(id),
        same: (x) => x.base === 'USA' && FIXED.every(([, code, play]) => x.manual.get(code) === p.price[play]),
        send: () =>
          api('POST', '/v1/inAppPurchasePriceSchedules', {
            data: {
              type: 'inAppPurchasePriceSchedules',
              relationships: { inAppPurchase: rel('inAppPurchases', id), baseTerritory: rel('territories', 'USA'), manualPrices: { data: points.map(([code]) => ({ type: 'inAppPurchasePrices', id: `\${${code}}` })) } },
            },
            included: points.map(([code, point]) => ({
              type: 'inAppPurchasePrices',
              id: `\${${code}}`,
              attributes: { startDate: null },
              relationships: { inAppPurchaseV2: rel('inAppPurchases', id), inAppPurchasePricePoint: rel('inAppPurchasePricePoints', point) },
            })),
          }),
      });
      // 나머지 나라 값은 애플이 뒤따라 환산한다. 2분 안에 안 채워지면 아래 확인이 알린다
      for (let i = 0; i < 20; i++) {
        const price = await pricesOf(id);
        if (area.ids.every((t) => price?.manual.has(t) || price?.auto.has(t))) break;
        await sleep(6000);
      }
    }
    if (shot)
      await fill('심사용 화면', {
        fresh: true,
        look: () => reviewShot(id),
        same: shotReady,
        send: async () => {
          // 올리다 끊긴 자리가 남아 있으면 치우고 새로 올린다
          const stuck = await reviewShot(id);
          if (stuck) await api('DELETE', `/v1/inAppPurchaseAppStoreReviewScreenshots/${stuck.id}`);
          const { data } = await api('POST', '/v1/inAppPurchaseAppStoreReviewScreenshots', { data: { type: 'inAppPurchaseAppStoreReviewScreenshots', attributes: { fileName: `${p.key}.png`, fileSize: shot.length }, relationships: { inAppPurchaseV2: rel('inAppPurchases', id) } } });
          await uploadAsset('inAppPurchaseAppStoreReviewScreenshots', data, shot);
        },
      });
    for (const difference of await report(p, await findIap(p.productId))) bad(`App Store ${p.ko.name}: ${difference}`);
    todo.push(`App Store 심사 묶음에 1.7.0 버전과 함께 넣기: 「${p.ko.name}」`);
  }
}

// ───────────── Google Play ─────────────
async function googlePlay() {
  const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
  const sa = JSON.parse(readFileSync(join(root, 'play-service-account.json'), 'utf8'));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 })}`;
  const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url')}`;
  const login = await retry(() => fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) }).then((r) => r.json()));
  if (!login.access_token) throw new Error(`서비스 계정 인증 실패: ${login.error_description ?? login.error}`);
  async function call(method, path, body) {
    const res = await fetch(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${login.access_token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`${method} ${path} → ${res.status}: ${json.error?.message ?? ''}`), { status: res.status });
    return json;
  }
  const one = (id) => retry(() => call('GET', `/oneTimeProducts/${id}`)).catch((e) => (e.status === 404 ? null : Promise.reject(e)));

  const amount = (m) => Math.round((Number(m.units ?? 0) + (m.nanos ?? 0) / 1e9) * 100) / 100;
  const money = (m) => (m ? `${m.currencyCode} ${amount(m)}` : '없음');
  const configsOf = (option) => (option?.regionalPricingAndAvailabilityConfigs ?? []).filter((c) => c.availability === 'AVAILABLE');
  const show = (option) => NATIONS.map(([name, , code]) => `${name} ${money(configsOf(option).find((c) => c.regionCode === code)?.price)}`).join(' · ');

  const model = (await one(DAY_PASS))?.purchaseOptions?.find((o) => o.state === 'ACTIVE');
  const regions = configsOf(model).map((c) => c.regionCode);
  if (!model) throw new Error('본보기로 쓸 하루 이용권이 판매 중이 아니다');
  console.log(`  · 본보기 하루 이용권: ${model.state} · 판매 지역 ${regions.length}곳 · 새 나라 자동 ${model.newRegionsConfig?.availability === 'AVAILABLE' ? '켬' : '꺼짐'}`);
  if (model.newRegionsConfig?.availability !== 'AVAILABLE' || FIXED.some(([, , code]) => !regions.includes(code))) bad('하루 이용권의 판매 지역이 예상과 다르다 (새 나라 자동 켬, 한국·미국·일본 포함이어야 함)');

  const optionOf = (product, p) => product?.purchaseOptions?.find((o) => o.purchaseOptionId === p.key);
  /** 지금 모습을 보여 주고, 원하는 모습과 다른 곳을 돌려준다 */
  function report(p, product) {
    const option = optionOf(product, p);
    const priceOf = (code) => configsOf(option).find((c) => c.regionCode === code)?.price;
    console.log(`  · 상태 ${option?.state ?? '구매 옵션 없음'} · 이름 ${(product.listings ?? []).map((l) => `${l.languageCode} 「${l.title}」`).join(' · ')}`);
    console.log(`  · 판매 지역 ${configsOf(option).length}곳 · 새 나라 자동 ${option?.newRegionsConfig?.availability === 'AVAILABLE' ? '켬' : '꺼짐'}`);
    console.log(`  · 값: ${show(option)}`);
    return [
      ...(option?.newRegionsConfig?.availability === 'AVAILABLE' && sameSet(configsOf(option).map((c) => c.regionCode), regions) ? [] : ['판매 지역이 하루 이용권과 다르다']),
      ...FIXED.filter(([, , code]) => !priceOf(code) || amount(priceOf(code)) !== p.price[code]).map(([name]) => `${name} 값이 다르다`),
      ...([['ko-KR', p.ko], ['en-US', p.en]].every(([lang, t]) => product.listings?.some((l) => l.languageCode === lang && l.title === t.name && l.description === t.description)) ? [] : ['한국어·영어 이름이나 설명이 다르다']),
    ];
  }

  const jobs = [];
  for (const p of PRODUCTS) {
    const product = await one(p.productId);
    console.log(`\n  ▸ ${p.ko.name} ${p.productId} — ${product ? '이미 있음' : '번호 비어 있음'}`);
    if (product) {
      for (const difference of report(p, product)) console.log(`  ⚠ ${difference}`);
      // 한 번이라도 판 상품(ACTIVE·INACTIVE)은 어떤 옵션으로도 고치지 않는다
      if (optionOf(product, p)?.state !== 'DRAFT') console.log('  · 이미 만든 상품이라 건드리지 않는다');
      else if (opt['--finish']) jobs.push({ label: `${p.ko.name} 판매 켜기`, run: () => activate(p) });
      else console.log('  · 만들다 만 초안이다 — 판매를 켜려면 --finish');
      continue;
    }
    // 달러 값을 나라마다 환산한다 (계산만 하는 요청 — 아무것도 바꾸지 않는다)
    const cents = Math.round(p.price.US * 100);
    const conv = await retry(() => call('POST', '/pricing:convertRegionPrices', { price: { currencyCode: 'USD', units: String(Math.floor(cents / 100)), nanos: (cents % 100) * 1e7 } }));
    const fixed = { KR: { currencyCode: 'KRW', units: String(p.price.KR) }, JP: { currencyCode: 'JPY', units: String(p.price.JP) } };
    const converted = (code) => conv.convertedRegionPrices?.[code]?.price;
    const option = {
      purchaseOptionId: p.key,
      buyOption: { legacyCompatible: true, multiQuantityEnabled: false },
      regionalPricingAndAvailabilityConfigs: regions.map((regionCode) => ({ regionCode, price: fixed[regionCode] ?? converted(regionCode), availability: 'AVAILABLE' })),
      newRegionsConfig: { usdPrice: conv.convertedOtherRegionsPrice?.usdPrice, eurPrice: conv.convertedOtherRegionsPrice?.eurPrice, availability: 'AVAILABLE' },
    };
    console.log(`  · 값(한국·일본은 고정, 나머지는 달러에서 환산): ${show(option)} · 지역 판 ${conv.regionVersion?.version}`);
    const none = regions.filter((code) => !converted(code));
    if (none.length || !option.newRegionsConfig.usdPrice || !conv.regionVersion?.version) bad(`${p.ko.name}: 환산 값이 빠졌다 ${none.join(', ')}`);
    else if (converted('KR').currencyCode !== 'KRW' || converted('JP').currencyCode !== 'JPY' || amount(converted('US')) !== p.price.US) bad(`${p.ko.name}: 환산한 통화나 달러 값이 예상과 다르다`);
    else {
      // 지금 팔리는 하루 이용권 값에 견줘 배율이 튀는 나라가 있는지 본다. 끝자리 맞춤 때문에 조금씩은 다르다
      const priceIn = (o, code) => amount(configsOf(o).find((c) => c.regionCode === code).price);
      const off = regions.filter((code) => !fixed[code]).map((code) => ({ code, times: priceIn(option, code) / priceIn(model, code) / (p.price.US / priceIn(model, 'US')) })).sort((a, b) => Math.abs(b.times - 1) - Math.abs(a.times - 1));
      if (Math.abs(off[0].times - 1) > 0.6) bad(`${p.ko.name}: ${off[0].code} 환산 값이 다른 나라와 너무 다르다`);
      else console.log(`  · 환산이 가장 많이 벗어난 나라: ${off.slice(0, 3).map((x) => `${x.code} ${x.times > 1 ? '+' : ''}${Math.round((x.times - 1) * 100)}%`).join(' · ')} (끝자리 맞춤)`);
    }
    const body = {
      packageName: PACKAGE,
      productId: p.productId,
      listings: [
        { languageCode: 'ko-KR', title: p.ko.name, description: p.ko.description },
        { languageCode: 'en-US', title: p.en.name, description: p.en.description },
      ],
      purchaseOptions: [option],
    };
    jobs.push({
      label: `${p.ko.name} 만들기`,
      run: async () => {
        // 새로 만드는 길이 「고치기 + 없으면 만들기」뿐이라, 이미 있는 상품을 덮지 않게 보내기 직전에 한 번 더 본다
        if (await one(p.productId)) throw new Error('확인하는 사이에 상품이 생겼다 — 다시 확인부터');
        await fill('상품 만들기', {
          look: () => one(p.productId),
          send: () => call('POST', '/oneTimeProducts:batchUpdate', { requests: [{ oneTimeProduct: body, updateMask: 'listings,purchaseOptions', allowMissing: true, regionsVersion: conv.regionVersion, latencyTolerance: 'PRODUCT_UPDATE_LATENCY_TOLERANCE_LATENCY_SENSITIVE' }] }),
        });
        await activate(p);
      },
    });
  }
  return jobs;

  /** 초안을 다시 읽어 원하는 모습과 같을 때만 판매를 켠다 */
  async function activate(p) {
    const wrong = report(p, await one(p.productId));
    if (wrong.length) throw new Error(`판매를 켜지 않았다 — ${wrong.join(' · ')}`);
    await fill('판매 켜기', {
      fresh: true,
      look: async () => optionOf(await one(p.productId), p)?.state,
      same: (state) => state === 'ACTIVE',
      send: () => call('POST', `/oneTimeProducts/${p.productId}/purchaseOptions:batchUpdateStates`, { requests: [{ activatePurchaseOptionRequest: { packageName: PACKAGE, productId: p.productId, purchaseOptionId: p.key } }] }),
    });
  }
}

// ───────────── 실행 ─────────────
console.log(`${apply ? '실제로 만든다 (--apply)' : '확인만 한다 (dry-run — 아무것도 바꾸지 않음)'} · ${PRODUCTS.map((p) => p.ko.name).join(', ')}\n\n[앱 코드·글]`);
checkLocal();
const stores = [['App Store', '--ios', appStore], ['Google Play', '--android', googlePlay]].filter(([, flag]) => opt[flag] || (!opt['--ios'] && !opt['--android']));
const jobs = [];
for (const [name, , check] of stores) {
  console.log(`\n[${name}]`);
  await check().then((list) => jobs.push(...list.map((job) => ({ ...job, label: `${name} ${job.label}` }))), (e) => bad(`${name} — ${e.message}`));
}

if (!apply) console.log(`\n확인만 했다. ${problems.length ? `어긋난 것 ${problems.length}개를 먼저 푼다.` : `--apply 를 붙이면 할 일: ${jobs.map((j) => j.label).join(' · ') || '없음'}`}`);
else if (problems.length) console.log('\n✗ 확인에서 어긋난 것이 있어 아무것도 만들지 않았다.');
else
  for (const job of jobs) {
    console.log(`\n[${job.label}]`);
    await job.run().catch((e) => bad(`${job.label}: ${e.message}`));
    if (problems.length) {
      console.log('여기서 멈췄다. 옵션 없이 다시 돌려 어디까지 됐는지 보고, 빈 칸은 --apply --finish 로 이어서 채운다.');
      break;
    }
  }
if (todo.length) console.log(`\n남은 일\n${todo.map((t) => `· ${t}`).join('\n')}`);
if (problems.length) process.exitCode = 1;
