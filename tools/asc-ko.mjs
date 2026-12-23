// PC 에서 실행: node tools/asc-ko.mjs [--apply] [--secrets <폴더>]
// 아직 심사에 내지 않은 앱스토어 버전(app.json 버전)의 한국어 설명·새 소식과 심사 메모만 바꾼다.
// 글은 docs/STORE_LISTING.md 의 「전체 설명」「이번 버전의 새로운 기능 (버전)」「심사 메모」. 이름·부제·키워드·홍보 문구·그림·상품은 건드리지 않는다.
// 다른 언어는 asc-global.mjs --listing, 그림은 store-shots.mjs, 빌드 연결은 asc-version.mjs. (asc-listing.mjs 는 이름까지 되돌려 쓰지 않는다)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAscClient, secretsRoot } from './lib/asc-api.mjs';
import { findEditableVersion, readWhatsNew } from './lib/asc-release-guard.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const VERSION = JSON.parse(readFileSync(join(repo, 'app.json'), 'utf8')).expo.version;
const doc = readFileSync(join(repo, 'docs', 'STORE_LISTING.md'), 'utf8').replace(/\r\n/g, '\n');
const section = (title) => {
  const at = doc.indexOf(`\n## ${title}`);
  if (at < 0) throw new Error(`STORE_LISTING.md 에 「${title}」 칸이 없습니다`);
  const body = doc.slice(doc.indexOf('\n', at + 1) + 1);
  const end = body.search(/^## /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
};
const description = section('전체 설명');
const notes = section('심사 메모').replace(/^- /gm, '• ');
const whatsNew = readWhatsNew(doc, VERSION);
for (const [name, text] of Object.entries({ 설명: description, 메모: notes, '새 소식': whatsNew })) if (!text || text.length > 4000) throw new Error(`${name} ${text?.length}자 — 1~4000자여야 합니다`);

const { api, getAll, findApp } = createAscClient(secretsRoot(args));
const app = await findApp();
const version = findEditableVersion(await getAll(`/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=20`), VERSION);
if (!version) throw new Error(`편집할 수 있는 ${VERSION} 버전이 없습니다 — asc-version.mjs 나 asc-global.mjs --listing --apply 로 먼저 만듭니다`);
const ko = (await getAll(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`)).find((l) => l.attributes.locale === 'ko');
const review = (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`))?.data;
if (!ko || !review) throw new Error('한국어 글이나 심사 정보가 없습니다');

const put = async (type, item, want) => {
  const attributes = Object.fromEntries(Object.entries(want).filter(([k, v]) => (item.attributes[k] ?? '').trim() !== v.trim()));
  for (const k of Object.keys(want)) console.log(`${k in attributes ? (APPLY ? '바꿈' : '바꿀 것') : '같음'} — ${k} ${item.attributes[k]?.length ?? 0}자 → ${want[k].length}자`);
  if (APPLY && Object.keys(attributes).length) await api('PATCH', `/v1/${type}/${item.id}`, { data: { type, id: item.id, attributes } });
};
await put('appStoreVersionLocalizations', ko, { description, whatsNew });
await put('appStoreReviewDetails', review, { notes });
console.log(APPLY ? `✓ ${VERSION} 한국어 글과 심사 메모를 넣었습니다` : '확인만 했습니다 — 넣으려면 --apply');
