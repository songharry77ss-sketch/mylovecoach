// Google Play 등록 정보 안의 옛 주소만 새 주소로 바꾼다 — 글·그래픽은 그대로. 저장(commit)은 --apply 때만.
// 실행: node tools/play-swap-host.mjs --replace-host 옛주소=새주소 [--apply] [--secrets <폴더>]
// 2026-12-21 mylovecoach.vercel.app 이 402 로 막혀, 등록 정보의 약관·개인정보 링크를 lovecoach.craving.win 으로 옮길 때 썼다.
// 주의: 다른 작업(android.yml 업로드)이 Play edit 을 쓰는 동안에는 돌리지 않는다. Play Console 「앱 콘텐츠」의 개인정보처리방침 주소는 API 가 없다.
import { Buffer } from 'node:buffer';
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { secretsRoot } from './lib/asc-api.mjs';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const [OLD, NEW] = (args[args.indexOf('--replace-host') + 1] ?? '').split('=');
if (!args.includes('--replace-host') || !OLD || !/^[a-z0-9.-]+$/.test(NEW ?? '')) throw new Error('--replace-host 옛주소=새주소 가 필요합니다');
const BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/app.mylovecoach.android';

const key = JSON.parse(readFileSync(join(secretsRoot(args), 'play-service-account.json'), 'utf8'));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 1800 })}`;
const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')}`;
const auth = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) }).then((r) => r.json());
if (!auth.access_token) throw new Error(`Google 로그인 실패: ${auth.error ?? '?'}`);

async function call(method, url, body) {
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${auth.access_token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url.split('/applications/')[1]} → ${res.status}: ${json.error?.message ?? ''}`);
  return json;
}

const edit = await call('POST', `${BASE}/edits`, {});
const E = `${BASE}/edits/${edit.id}`;
let committed = false;
try {
  const swap = (t) => (typeof t === 'string' ? t.replaceAll(`https://${OLD}`, `https://${NEW}`) : t);
  const { listings = [] } = await call('GET', `${E}/listings`);
  const targets = listings.filter((l) => l.fullDescription?.includes(`https://${OLD}`) || l.shortDescription?.includes(`https://${OLD}`));
  for (const l of targets) await call('PATCH', `${E}/listings/${l.language}`, { fullDescription: swap(l.fullDescription), shortDescription: swap(l.shortDescription) });
  const details = await call('GET', `${E}/details`);
  const site = swap(details.contactWebsite);
  if (site !== details.contactWebsite) await call('PATCH', `${E}/details`, { contactWebsite: site });
  console.log(`등록 정보 ${listings.length}개 언어 중 ${targets.length}개 · 웹사이트 ${details.contactWebsite ?? '없음'} → ${site ?? '없음'}`);
  const { tracks = [] } = await call('GET', `${E}/tracks`);
  for (const t of tracks) if (t.track === 'production') for (const r of t.releases ?? []) console.log(`프로덕션 ${r.name} (${(r.versionCodes ?? []).join(',')}) ${r.status}`);
  await call('POST', `${E}:validate`);
  console.log('Play 검사 통과');
  if (APPLY && (targets.length || site !== details.contactWebsite)) {
    await call('POST', `${E}:commit`);
    committed = true;
    console.log('✓ 저장함');
  } else console.log(APPLY ? '바꿀 것 없음' : '(미리보기) 저장하지 않음');
} finally {
  if (!committed) await call('DELETE', E).catch(() => {});
}
