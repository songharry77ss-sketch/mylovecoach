/**
 * 나만의 연애코치 — Cloudflare Workers 입구 (2026-12-15 Vercel → Cloudflare 이전, lovecoach.craving.win).
 *
 * Vercel 이 하던 세 가지를 여기서 한다.
 *  1. 정적 파일(dist, 웹 앱·약관·KKTI 페이지) — ASSETS 에서 꺼내 준다.
 *  2. api/*.ts 서버 함수 — 고치지 않고 어댑터(vercel-adapter.ts)로 돌린다. process.env 는 Worker 의 변수·비밀이 채운다(nodejs_compat).
 *  3. vercel.json 의 rewrites·headers·크론 — routes.ts 가 같은 파일을 읽어 그대로 따른다.
 * 크론은 CF_CRONS=on 일 때만 돈다 — Vercel 크론을 끄는 것과 같은 때에 켠다(둘이 같이 돌면 텔레그램 보고가 두 번 간다).
 */

import storeListing from '../docs/STORE_LISTING.md';
import vercelConfig from '../vercel.json';
import { setCfRuntime, type CfRuntime } from '../api/_runtime';
import { prepareResvg } from './resvg';
import { buildRoutes, type VercelHeaderRule, type VercelRewrite } from './routes';
import { prepareSatori } from './satori';
import { queryOf, runVercelHandler, type VercelLikeHandler } from './vercel-adapter';

type Fetcher = { fetch(input: Request | string, init?: RequestInit): Promise<Response> };

type Env = {
  ASSETS: Fetcher;
  CF_CRONS?: string;
  CRON_SECRET?: string;
  [key: string]: unknown;
};

type ExecutionContext = { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void };
type ScheduledController = { cron: string; scheduledTime: number };

/** api/ 의 서버 함수 (밑줄로 시작하는 파일은 함수가 아니다). 처음 불릴 때만 불러온다 — Worker 시작 시간을 아끼려고 */
const API: Record<string, () => Promise<{ default: unknown }>> = {
  admin: () => import('../api/admin'),
  coach: () => import('../api/coach'),
  'daily-report': () => import('../api/daily-report'),
  'kkti-card': () => import('../api/kkti-card'),
  member: () => import('../api/member'),
  report: () => import('../api/report'),
  'store-apple': () => import('../api/store-apple'),
  'store-google': () => import('../api/store-google'),
  team: () => import('../api/team'),
  track: () => import('../api/track'),
  version: () => import('../api/version'),
};

/** vercel.json 의 크론과 같은 일정 (wrangler.jsonc 의 triggers.crons 와 짝) */
const CRONS: Record<string, string> = { '5 0 * * *': '/api/daily-report' };

const routes = buildRoutes(vercelConfig as { rewrites?: VercelRewrite[]; headers?: VercelHeaderRule[] });

/** 카드 그림에 쓰는 글꼴·이모지는 Worker 번들이 아니라 ASSETS(dist/_cf/) 에 실려 있다 — 번들을 작게, 시작을 빠르게 */
function installRuntime(env: Env): void {
  let ready: Promise<void> | null = null;
  const runtime: CfRuntime = {
    fonts: [],
    emoji: {},
    storeListing: storeListing as string,
    prepareCard() {
      ready ??= (async () => {
        const asset = async (p: string) => {
          const res = await env.ASSETS.fetch(new Request(`https://assets.local${p}`));
          if (!res.ok) throw new Error(`카드 자료를 못 읽었어요: ${p} (${res.status})`);
          return res;
        };
        const [medium, bold, emoji] = await Promise.all([
          asset('/_cf/fonts/Pretendard-Medium.otf').then((r) => r.arrayBuffer()),
          asset('/_cf/fonts/Pretendard-Bold.otf').then((r) => r.arrayBuffer()),
          asset('/_cf/emoji.json').then((r) => r.json() as Promise<Record<string, string>>),
          prepareSatori(),
          prepareResvg(),
        ]);
        runtime.fonts = [
          { name: 'Pretendard', data: medium, weight: 500, style: 'normal' },
          { name: 'Pretendard', data: bold, weight: 700, style: 'normal' },
        ];
        runtime.emoji = emoji;
      })().catch((e) => {
        ready = null; // 다음 요청에서 다시 해 본다
        throw e;
      });
      return ready;
    },
  };
  setCfRuntime(runtime);
}

let installed = false;

async function runApi(name: string, request: Request, query: URLSearchParams): Promise<Response> {
  const load = API[name];
  if (!load) return Response.json({ error: 'Not Found' }, { status: 404 });
  const mod = await load();
  return runVercelHandler(mod.default as VercelLikeHandler, request, queryOf(query));
}

async function serveAsset(env: Env, request: Request, pathname: string): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  url.pathname = pathname;
  url.search = '';
  const res = await env.ASSETS.fetch(new Request(url.toString(), { method: request.method, headers: request.headers }));
  return res.status === 404 ? null : res;
}

function withHeaders(res: Response, pathname: string): Response {
  const extra = routes.headersFor(pathname);
  if (extra.length === 0) return res;
  const out = new Response(res.body, res);
  for (const { key, value } of extra) out.headers.set(key, value);
  return out;
}

/** 원래 주소의 질의에 rewrite 대상의 질의를 덮어 합친다 (같은 이름이면 대상 쪽) */
function mergeQuery(original: URLSearchParams, target: URLSearchParams): URLSearchParams {
  const merged = new URLSearchParams(original);
  for (const key of new Set(target.keys())) merged.delete(key);
  for (const [key, value] of target) merged.append(key, value);
  return merged;
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  // 1) 파일이 먼저 — api 함수, 그다음 정적 파일 (폴더 주소는 그 안의 index.html)
  const api = /^\/api\/([^/]+?)\/?$/.exec(pathname);
  if (api && API[api[1]]) return runApi(api[1], request, url.searchParams);
  if (!pathname.startsWith('/api/') && !pathname.startsWith('/_cf/')) {
    const direct = await serveAsset(env, request, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
    if (direct) return withHeaders(direct, pathname);
  }

  // 2) 없으면 vercel.json rewrites 를 위에서부터 하나
  const target = routes.rewrite(pathname, request.headers);
  if (target) {
    const query = mergeQuery(url.searchParams, target.query);
    const dest = /^\/api\/([^/]+?)\/?$/.exec(target.path);
    if (dest) return runApi(dest[1], request, query);
    const res = await serveAsset(env, request, target.path);
    if (res) return withHeaders(res, pathname);
  }
  return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!installed) {
      installRuntime(env);
      installed = true;
    }
    return handle(request, env);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (env.CF_CRONS !== 'on') {
      console.log(`[cron] ${controller.cron} 건너뜀 — CF_CRONS 가 꺼져 있어요 (Vercel 크론이 도는 동안)`);
      return;
    }
    const path = CRONS[controller.cron];
    if (!path) return;
    if (!installed) {
      installRuntime(env);
      installed = true;
    }
    const request = new Request(`https://lovecoach.craving.win${path}`, {
      headers: { authorization: `Bearer ${env.CRON_SECRET ?? ''}`, 'user-agent': 'cloudflare-cron' },
    });
    ctx.waitUntil(
      handle(request, env).then(async (res) => {
        console.log(`[cron] ${path} → ${res.status} ${(await res.text()).slice(0, 300)}`);
      }),
    );
  },
};
