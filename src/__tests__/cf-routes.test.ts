/**
 * Cloudflare Worker 가 vercel.json 의 주소 규칙을 Vercel 과 같게 읽는지 (cloudflare/routes.ts, 2026-12-15 이전)
 */
import vercelConfig from '../../vercel.json';
import { buildRoutes, compileSource, type VercelHeaderRule, type VercelRewrite } from '../../cloudflare/routes';
import { bodyOf, queryOf } from '../../cloudflare/vercel-adapter';

const routes = buildRoutes(vercelConfig as { rewrites?: VercelRewrite[]; headers?: VercelHeaderRule[] });
const human = new Headers({ 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
const kakao = new Headers({ 'user-agent': 'facebookexternalhit/1.1;kakaotalk-scrap/1.0' });

const go = (path: string, headers = human) => {
  const t = routes.rewrite(path, headers);
  return t ? `${t.path}${t.query.size ? `?${t.query.toString()}` : ''}` : null;
};

describe('vercel.json rewrites 를 Worker 가 같은 결과로', () => {
  it('모든 규칙을 읽을 수 있다', () => {
    for (const rule of (vercelConfig as { rewrites: VercelRewrite[] }).rewrites) expect(() => compileSource(rule.source)).not.toThrow();
  });

  it('KKTI 공유 주소', () => {
    expect(go('/k')).toBe('/api/kkti-card?route=share');
    expect(go('/k/ENFP-ISTJ')).toBe('/api/kkti-card?route=share&c=ENFP-ISTJ');
    expect(go('/go/abc')).toBe('/api/kkti-card?route=go&c=abc');
    expect(go('/api/kkti-stat')).toBe('/api/kkti-card?route=stat');
    expect(go('/api/go-stats')).toBe('/api/kkti-card?route=go-stats');
  });

  it('미리보기 수집기만 KKTI 카드로, 사람은 앱 화면으로', () => {
    expect(go('/kkti', kakao)).toBe('/api/kkti-card?route=share&via=app');
    expect(go('/kkti/result', kakao)).toBe('/api/kkti-card?route=share&via=app');
    expect(go('/kkti')).toBe('/kkti.html');
    expect(go('/kkti/result')).toBe('/kkti-result.html');
    expect(go('/kkti/type/enfp')).toBe('/kkti/type/enfp/index.html');
  });

  it('언어·안내 페이지와 그 밖의 주소', () => {
    expect(go('/en/privacy')).toBe('/en/privacy.html');
    expect(go('/ja')).toBe('/ja/index.html');
    expect(go('/zh-Hant/')).toBe('/zh-Hant/index.html');
    expect(go('/de/guide/first-date')).toBe('/de/guide/first-date/index.html');
    expect(go('/guide')).toBe('/guide/index.html');
    expect(go('/crush/123')).toBe('/index.html');
    expect(go('/')).toBe('/index.html');
    // api 아래의 없는 주소는 앱 화면으로 넘기지 않는다
    expect(go('/api/nothing')).toBeNull();
    // 지원하지 않는 언어 코드는 앱 화면
    expect(go('/xx')).toBe('/index.html');
  });

  it('캐시 머리말', () => {
    expect(routes.headersFor('/_expo/static/js/web/entry.js')).toEqual([{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
    expect(routes.headersFor('/index.html')).toEqual([]);
  });
});

describe('Vercel 요청 모양 흉내', () => {
  it('같은 이름의 질의는 배열', () => {
    expect(queryOf(new URLSearchParams('a=1&b=2&a=3'))).toEqual({ a: ['1', '3'], b: '2' });
  });

  it('JSON·폼·글 본문을 Vercel 처럼 푼다', async () => {
    const post = (body: string, type: string) => new Request('https://x/api/track', { method: 'POST', body, headers: { 'content-type': type } });
    await expect(bodyOf(post('{"n":1}', 'application/json; charset=utf-8'))).resolves.toEqual({ n: 1 });
    await expect(bodyOf(post('a=1&b=2', 'application/x-www-form-urlencoded'))).resolves.toEqual({ a: '1', b: '2' });
    await expect(bodyOf(post('hi', 'text/plain'))).resolves.toBe('hi');
    await expect(bodyOf(new Request('https://x/api/version'))).resolves.toBeUndefined();
  });
});

describe('Worker 의 서버 함수 목록', () => {
  it('api/ 의 서버 함수(밑줄 없는 .ts)를 빠짐없이 Worker 가 안다', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readdirSync, readFileSync } = require('node:fs') as typeof import('node:fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('node:path') as typeof import('node:path');
    const root = path.join(__dirname, '..', '..');
    const functions = readdirSync(path.join(root, 'api'))
      .filter((f) => f.endsWith('.ts') && !f.startsWith('_') && !f.endsWith('.d.ts'))
      .map((f) => f.replace(/\.ts$/, ''))
      .sort();
    const worker = readFileSync(path.join(root, 'cloudflare', 'worker.ts'), 'utf8');
    const known = [...worker.matchAll(/^\s+'?([a-z-]+)'?: \(\) => import\('\.\.\/api\/([a-z-]+)'\)/gm)].map((m) => {
      expect(m[1]).toBe(m[2]);
      return m[1];
    });
    expect(known.sort()).toEqual(functions);
  });
});
