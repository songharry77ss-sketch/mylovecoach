// 앱스토어 새 버전 준비(app.json 버전): 버전 만들기 → 새 소식(모든 언어) → 빌드 연결. 심사 제출은 asc-submit.mjs --submit.
// 이름·설명·키워드·스크린샷은 건드리지 않는다(새 버전은 이전 버전 값을 그대로 이어받는다) — 그것까지 바꾸는 것은 asc-listing.mjs·asc-global.mjs.
// 실행: node tools/asc-version.mjs --build 143 [--apply] [--wait 40] [--replace-host 옛주소=새주소]
// --replace-host : 등록 정보 안의 https://옛주소 를 https://새주소 로만 바꾼다(설명·개인정보·지원·마케팅 주소·심사 메모).
//   2026-12-21 mylovecoach.vercel.app 이 402 로 막혀, 심사관이 열어 볼 링크를 lovecoach.craving.win 으로 옮길 때 썼다
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAscClient, secretsRoot } from './lib/asc-api.mjs';
import { findEditableVersion, findTargetBuild, linkAndVerifyBuild, readWhatsNew } from './lib/asc-release-guard.mjs';
import { ascWhatsNew } from './lib/store-listings.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argOf = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const APPLY = args.includes('--apply');
const BUILD = argOf('--build');
const [OLD_HOST, NEW_HOST] = (argOf('--replace-host') ?? '').split('=');
if (OLD_HOST && !/^[a-z0-9.-]+$/.test(NEW_HOST ?? '')) throw new Error('--replace-host 옛주소=새주소 모양이어야 합니다');
const WAIT_MIN = Number(argOf('--wait') ?? 0);
const VERSION = JSON.parse(readFileSync(join(repo, 'app.json'), 'utf8')).expo.version;
if (!/^\d+$/.test(BUILD ?? '')) throw new Error('--build <번호> 가 필요합니다');

const { api, getAll, findApp } = createAscClient(secretsRoot(args));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const koNew = readWhatsNew(readFileSync(join(repo, 'docs', 'STORE_LISTING.md'), 'utf8').replace(/\r\n/g, '\n'), VERSION);
const otherNew = ascWhatsNew();

const app = await findApp();
if (!app) throw new Error('앱을 찾지 못했습니다');
const versions = await getAll(`/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=20`);
let version = findEditableVersion(versions, VERSION);
const prev = versions.find((v) => ['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION'].includes(v.attributes.appStoreState));
console.log(`판매 중 버전: ${prev?.attributes.versionString ?? '없음'} · 출시 방식 ${prev?.attributes.releaseType ?? '?'}`);

if (!version) {
  console.log(`버전 ${VERSION} 없음 → ${APPLY ? '만든다' : '(미리보기) 만들 예정'}`);
  if (!APPLY) process.exit(0);
  version = (
    await api('POST', '/v1/appStoreVersions', {
      data: {
        type: 'appStoreVersions',
        attributes: { platform: 'IOS', versionString: VERSION, ...(prev?.attributes.releaseType ? { releaseType: prev.attributes.releaseType } : {}) },
        relationships: { app: { data: { type: 'apps', id: app.id } } },
      },
    })
  ).data;
  console.log(`✓ 버전 ${VERSION} 만듦 (${version.attributes.appStoreState})`);
} else console.log(`버전 ${VERSION} 있음 (${version.attributes.appStoreState})`);

// 새 소식
const locs = await getAll(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`);
let changed = 0;
const missing = [];
for (const loc of locs) {
  const locale = loc.attributes.locale;
  const text = locale.startsWith('ko') ? koNew : otherNew.get(locale);
  if (!text) {
    missing.push(locale);
    continue;
  }
  if (loc.attributes.whatsNew === text) continue;
  changed++;
  if (APPLY) await api('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, { data: { type: 'appStoreVersionLocalizations', id: loc.id, attributes: { whatsNew: text } } });
}
console.log(`새 소식: 언어 ${locs.length}개 중 ${changed}개 ${APPLY ? '바꿈' : '바꿀 예정'}${missing.length ? ` · 문구 없는 언어 ${missing.join(', ')}` : ''}`);

// 막힌 옛 주소를 새 주소로 — 글은 그대로 두고 주소만
async function swapHost(label, items, type, fields) {
  let n = 0;
  for (const item of items) {
    const next = {};
    for (const f of fields) {
      const now = item.attributes[f];
      if (typeof now === 'string' && now.includes(`https://${OLD_HOST}`)) next[f] = now.replaceAll(`https://${OLD_HOST}`, `https://${NEW_HOST}`);
    }
    if (!Object.keys(next).length) continue;
    n++;
    if (APPLY) await api('PATCH', `/v1/${type}/${item.id}`, { data: { type, id: item.id, attributes: next } });
  }
  console.log(`${label}: ${items.length}개 중 ${n}개 주소 ${APPLY ? '바꿈' : '바꿀 예정'}`);
}
if (OLD_HOST) {
  await swapHost('버전 등록 정보(설명·지원·마케팅 주소)', locs, 'appStoreVersionLocalizations', ['description', 'supportUrl', 'marketingUrl', 'promotionalText']);
  const infos = await getAll(`/v1/apps/${app.id}/appInfos?limit=10`);
  const info = infos.find((i) => !['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_INFO'].includes(i.attributes.appStoreState ?? i.attributes.state));
  if (info) await swapHost('개인정보 주소', await getAll(`/v1/appInfos/${info.id}/appInfoLocalizations?limit=50`), 'appInfoLocalizations', ['privacyPolicyUrl', 'privacyChoicesUrl']);
  else console.log('⚠ 고칠 수 있는 앱 정보가 없어 개인정보 주소는 그대로');
  const review = (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`))?.data;
  if (review) await swapHost('심사 메모', [review], 'appStoreReviewDetails', ['notes']);
}

// 빌드
const deadline = Date.now() + WAIT_MIN * 60_000;
let found;
for (;;) {
  found = await findTargetBuild({ getAll, appId: app.id, versionString: VERSION, buildNumber: BUILD });
  if (found.build || Date.now() > deadline) break;
  console.log(`빌드 ${BUILD}: ${found.target?.attributes.processingState ?? '아직 안 올라옴'} — 1분 뒤 다시 봄`);
  await sleep(60_000);
}
if (!found.build) {
  console.log(`빌드 ${BUILD} 가 아직 처리 완료(VALID)가 아닙니다 — 나중에 다시 실행`);
  process.exit(0);
}
if (APPLY) {
  await linkAndVerifyBuild({ api, versionId: version.id, versionString: VERSION, build: found.build });
  console.log(`✓ 빌드 ${BUILD} 연결·확인`);
} else console.log(`(미리보기) 빌드 ${BUILD} 연결 예정`);
