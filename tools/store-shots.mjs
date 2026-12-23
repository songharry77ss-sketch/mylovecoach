#!/usr/bin/env node
/**
 * 스토어 소개 그림(휴대전화 스크린샷)만 바꾼다 — 이름·설명·키워드·상품·다른 언어는 읽지도 보내지도 않는다.
 *
 *   node tools/store-shots.mjs ios  --ko <폴더> --en <폴더> [--version 1.7.0] [--locales en-GB,ja,…] [--apply]
 *   node tools/store-shots.mjs play --ko <폴더> --en <폴더> [--locales en-GB,…] [--apply]
 *
 * - 폴더의 PNG 를 이름 순서대로 올린다. 한국어(ko · ko-KR)와 영어(en-US)만 바꾼다. --ko 나 --en 하나만 줘도 된다.
 * - --locales : 영어 그림을 쓸 다른 언어를 더 적을 때만 (적지 않으면 손대지 않는다)
 * - --apply 가 없으면 바뀔 것만 보여 준다. ios 는 읽기만 하고, play 는 임시 edit 을 열어 본 뒤 저장하지 않고 지운다.
 * - 이미 같은 그림이면 보내지 않는다. 열쇠 값은 출력하지 않는다.
 * - ios 는 아직 심사에 내지 않은 버전이 있어야 한다(없으면 멈춘다). 공개 중인 버전의 그림은 바꿀 수 없다.
 */
import { Buffer } from 'node:buffer';
import { createHash, createSign } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOOLS = process.env.LOVECOACH_TOOLS ?? dirname(fileURLToPath(import.meta.url));
const { createAscClient, secretsRoot } = await import(pathToFileURL(join(TOOLS, 'lib', 'asc-api.mjs')).href);

const [store, ...args] = process.argv.slice(2);
const argOf = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const apply = args.includes('--apply');
const extra = (argOf('--locales') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const PLAY_PACKAGE = 'app.mylovecoach.android';
/** 아직 심사에 내지 않아 그림을 바꿀 수 있는 상태 */
const EDITABLE = new Set(['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']);
const RULE = {
  ios: { ko: 'ko', max: 10, ok: (w, h) => [[1290, 2796], [1320, 2868], [1260, 2736]].some(([a, b]) => a === w && b === h), say: '1290×2796 · 1320×2868 · 1260×2736' },
  play: { ko: 'ko-KR', max: 8, ok: (w, h) => Math.min(w, h) >= 1080 && Math.max(w, h) <= 3840 && Math.max(w, h) <= 2 * Math.min(w, h), say: '짧은 변 1080 이상, 긴 변은 짧은 변의 2배까지' },
}[store];

function load(dir) {
  const files = readdirSync(resolve(dir)).filter((f) => /\.png$/i.test(f)).sort();
  if (files.length < 2 || files.length > RULE.max) throw new Error(`${dir}: 그림은 2~${RULE.max}장 (${files.length}장)`);
  return files.map((name) => {
    const buf = readFileSync(join(resolve(dir), name));
    const [w, h, color] = [buf.readUInt32BE(16), buf.readUInt32BE(20), buf[25]];
    if (!RULE.ok(w, h)) throw new Error(`${name}: ${w}×${h} — ${RULE.say} 여야 한다`);
    if (color !== 2) throw new Error(`${name}: 투명이 없는 24비트 PNG 여야 한다`);
    return { name, buf, md5: createHash('md5').update(buf).digest('hex'), sha256: createHash('sha256').update(buf).digest('hex') };
  });
}

/** 바꿀 언어와 그림 — [[언어, 그림들]] */
function targets() {
  const [ko, en] = [argOf('--ko'), argOf('--en')];
  if (!ko && !en) throw new Error('--ko <폴더> 나 --en <폴더> 가 있어야 한다');
  if (extra.length && !en) throw new Error('--locales 는 --en 과 함께 쓴다');
  if (extra.some((l) => l.startsWith('ko'))) throw new Error('--locales 는 영어 그림을 쓸 언어만 — 한국어는 --ko 로');
  const english = en ? load(en) : null;
  return [...(ko ? [[RULE.ko, load(ko)]] : []), ...(en ? ['en-US', ...extra].map((l) => [l, english]) : [])];
}

async function ios(list) {
  const { api, getAll, uploadAsset, findApp } = createAscClient(secretsRoot(args));
  const app = await findApp();
  const versions = await getAll(`/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=20`);
  const state = (v) => v.attributes.appStoreState ?? v.attributes.appVersionState;
  const want = argOf('--version');
  const version = versions.find((v) => EDITABLE.has(state(v)) && (!want || v.attributes.versionString === want));
  if (!version) throw new Error(`그림을 바꿀 수 있는 버전${want ? ` ${want}` : ''} 이 없다 (지금 ${versions.slice(0, 3).map((v) => `${v.attributes.versionString} ${state(v)}`).join(', ')}) — 새 버전을 만든 뒤, 심사에 내기 전에 실행한다`);
  console.log(`· 앱스토어 ${version.attributes.versionString} (${state(version)})`);
  const locs = await getAll(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=200`);
  console.log(`· 손대지 않는 언어: ${locs.map((l) => l.attributes.locale).filter((l) => !list.some(([x]) => x === l)).join(', ') || '없음'}`);
  for (const [locale, shots] of list) {
    const loc = locs.find((l) => l.attributes.locale === locale);
    if (!loc) throw new Error(`${locale}: 이 버전에 이 언어가 없다`);
    let set = (await getAll(`/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets?limit=50`)).find((s) => s.attributes.screenshotDisplayType === 'APP_IPHONE_67');
    const now = set ? await getAll(`/v1/appScreenshotSets/${set.id}/appScreenshots?limit=50`) : [];
    if (now.length === shots.length && now.every((s, i) => s.attributes.sourceFileChecksum === shots[i].md5 && s.attributes.assetDeliveryState?.state !== 'FAILED')) {
      console.log(`= ${locale}: 이미 같은 ${now.length}장`);
      continue;
    }
    console.log(`${apply ? '→' : '·'} ${locale}: 지금 ${now.length}장(${now.map((s) => s.attributes.fileName).join(', ')}) → ${shots.length}장(${shots.map((s) => s.name).join(', ')})${apply ? '' : ' 예정'}`);
    if (!apply) continue;
    if (!set) set = (await api('POST', '/v1/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: 'APP_IPHONE_67' }, relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: loc.id } } } } })).data;
    for (const s of now) await api('DELETE', `/v1/appScreenshots/${s.id}`);
    const ids = [];
    for (const s of shots) {
      const made = (await api('POST', '/v1/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName: s.name, fileSize: s.buf.length }, relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } } } })).data;
      await uploadAsset('appScreenshots', made, s.buf);
      ids.push(made.id);
    }
    await api('PATCH', `/v1/appScreenshotSets/${set.id}/relationships/appScreenshots`, { data: ids.map((id) => ({ type: 'appScreenshots', id })) });
    console.log(`✓ ${locale}: ${ids.length}장 올림 — 처리에 몇 분 걸린다. 같은 명령을 --apply 없이 다시 돌려 「이미 같은」이 나오면 끝`);
  }
}

async function play(list) {
  const sa = JSON.parse(readFileSync(join(secretsRoot(args), 'play-service-account.json'), 'utf8'));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const at = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: at, exp: at + 3000 })}`;
  const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url')}`;
  const token = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) }).then((r) => r.json());
  if (!token.access_token) throw new Error(`서비스 계정 인증 실패: ${token.error}`);
  const call = async (method, path, body, upload = false) => {
    const res = await fetch(`https://androidpublisher.googleapis.com/${upload ? 'upload/' : ''}androidpublisher/v3/applications/${PLAY_PACKAGE}${path}`, { method, headers: { Authorization: `Bearer ${token.access_token}`, ...(body ? { 'content-type': upload ? 'image/png' : 'application/json' } : {}) }, body: upload ? body : body && JSON.stringify(body) });
    const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${path.replace(/edits\/[^/:]+/, 'edits/…')} → ${res.status}: ${json.error?.message ?? ''}`);
    return json;
  };
  const edit = `/edits/${(await call('POST', '/edits', {})).id}`;
  let saved = false;
  try {
    const { listings = [] } = await call('GET', `${edit}/listings`);
    console.log(`· 손대지 않는 언어: ${listings.map((l) => l.language).filter((l) => !list.some(([x]) => x === l)).join(', ') || '없음'}`);
    let changed = false;
    for (const [locale, shots] of list) {
      if (!listings.some((l) => l.language === locale)) throw new Error(`${locale}: 이 언어의 등록정보가 없다`);
      const { images: now = [] } = await call('GET', `${edit}/listings/${locale}/phoneScreenshots`);
      if (now.length === shots.length && now.every((s, i) => s.sha256?.toLowerCase() === shots[i].sha256)) {
        console.log(`= ${locale}: 이미 같은 ${now.length}장`);
        continue;
      }
      console.log(`${apply ? '→' : '·'} ${locale}: 지금 ${now.length}장 → ${shots.length}장(${shots.map((s) => s.name).join(', ')})${apply ? '' : ' 예정'}`);
      if (!apply) continue;
      await call('DELETE', `${edit}/listings/${locale}/phoneScreenshots`);
      for (const s of shots) await call('POST', `${edit}/listings/${locale}/phoneScreenshots?uploadType=media`, s.buf, true);
      changed = true;
    }
    if (changed) {
      await call('POST', `${edit}:validate`);
      await call('POST', `${edit}:commit`);
      saved = true;
      console.log('✓ 저장 — Google 검토 뒤 공개된다');
    }
  } finally {
    if (!saved) await call('DELETE', edit).catch(() => {});
  }
}

try {
  if (!RULE) throw new Error('ios 나 play 를 적는다 — 쓰는 법은 이 파일 맨 위');
  await { ios, play }[store](targets());
  if (!apply) console.log('· 보기만 했다 — 실제로 바꾸려면 끝에 --apply');
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exitCode = 1;
}
