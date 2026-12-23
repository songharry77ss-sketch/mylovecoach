// 새 검색 페이지를 IndexNow(빙·얀덱스·네이버 등)에 바로 알린다 — node tools/indexnow.mjs [--all] [--only=<경로 앞부분, 앞 / 없이>] [--apply]
//  - 기본: 영어 소개(GLOBAL_PATHS)만. --all 이면 배포된 sitemap.xml 의 모든 주소(한국어 쪽 + /en/). --only=guide/ 처럼 경로 앞부분으로 거를 수 있다(윈도 Git Bash 가 /로 시작하는 값을 경로로 바꾸므로 앞 / 없이).
//  - 공용 창구(api.indexnow.org)와 함께 네이버 서치어드바이저 창구에도 직접 보낸다(한국어 페이지는 네이버가 중요).
//  - --apply 없으면 보낼 주소 수만 보여 준다. 웹 배포(cloudflare.yml)가 끝난 뒤에 돌린다 — 키 파일이 사이트에 올라가 있어야 받아 준다.
//  - 키(site/bec00b49ce38e9a3c9c1a02fc572c615.txt)는 비밀이 아니다: IndexNow 는 사이트 주인임을 이 공개 파일로 확인한다. 구글은 IndexNow 를 쓰지 않아 서치 콘솔 사이트맵으로.
import { GLOBAL_PATHS, SITE } from './seo-global.mjs';

const KEY = 'bec00b49ce38e9a3c9c1a02fc572c615';
const all = process.argv.includes('--all');
const apply = process.argv.includes('--apply');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length).replace(/^\/+/, '');
const ENDPOINTS = ['https://api.indexnow.org/indexnow', 'https://searchadvisor.naver.com/indexnow'];
const host = new URL(SITE).host;

let urls = GLOBAL_PATHS.map((p) => `${SITE}${p}`);
if (all) {
  const xml = await (await fetch(`${SITE}/sitemap.xml`)).text();
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}
if (only) urls = urls.filter((u) => new URL(u).pathname.slice(1).startsWith(only));
const keyOk = (await fetch(`${SITE}/${KEY}.txt`).then((r) => (r.ok ? r.text() : ''))).trim() === KEY;
console.log(`주소 ${urls.length}개 · 키 파일 ${keyOk ? '있음' : '없음(먼저 배포)'}`);
if (apply && !keyOk) process.exitCode = 1;
for (let i = 0; apply && keyOk && i < urls.length; i += 10000) {
  for (const endpoint of ENDPOINTS) {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls.slice(i, i + 10000) }),
    });
    console.log(`${new URL(endpoint).host} ${r.status} ${r.status === 200 || r.status === 202 ? '받음' : (await r.text()).slice(0, 200)}`);
  }
}
