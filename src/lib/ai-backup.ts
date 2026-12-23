/**
 * 중계 서버(api/coach.ts)가 답을 맡기는 AI 회사와 순서 (2026-11-26 사용자 결정: Claude → GPT → Gemini).
 * 앱이 x-ai-consent 헤더에 동의한 회사를 「동의한 순서대로」 알려 준다 (src/lib/ai-consent.ts):
 * - 새 동의 anthropic,openai,google (2026-11-26~): Anthropic(Claude Haiku 5.5) → OpenAI(GPT-6 Luna) → Google(Gemini).
 *   이 순서는 환경변수 AI_PROVIDER_ORDER 로 바꿀 수 있다.
 * - 예전 동의 google,anthropic,openai (11-20 판): 동의한 대로 Gemini 먼저, 막힐 때만 Claude → GPT.
 * - Google 에만 동의한 예전 앱(헤더 google·없음)은 Gemini 로만.
 * 앞이 답하지 못하면 다음으로 넘긴다.
 * 서버 전용: 키는 환경변수에서만 받는다.
 *
 * 돌려주는 모양은 callGeminiTask 와 맞춘다 — 성공이면 JSON 글(text), 실패면 code·message.
 * 원문 오류(영어)는 로그에 상태 코드만 남기고 화면에는 우리 문구를 쓴다.
 */
import Anthropic from '@anthropic-ai/sdk';

import { jsonSchemaOf, type AiTask } from './ai-tasks';

export type BackupProvider = 'anthropic' | 'openai' | 'bizrouter';

export interface BackupUsage {
  input?: number;
  output?: number;
  cached?: number;
  total?: number;
}

export type BackupResult =
  | { ok: true; provider: BackupProvider; model: string; text: string; finishReason?: string; usage?: BackupUsage }
  | { ok: false; provider: BackupProvider; model: string; code: 'auth' | 'rate_limit' | 'refused' | 'server' | 'parse'; status?: number; message: string };

/** 기본 모델 (2026-11-26 사용자 결정 — 코칭 1회 약 1원대) — 환경변수 ANTHROPIC_MODEL · OPENAI_MODEL 로 바꿀 수 있다 */
export const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-5-5';
export const OPENAI_DEFAULT_MODEL = 'gpt-6-luna';
/**
 * 비즈라우터(BizRouter, 국내 AI 중계) — 2026-11-27 사용자 결정: Gemini 선불 크레딧이 또 바닥나 코칭이 멈춰 연결.
 * OpenAI 방식 주소로 Google·Anthropic·OpenAI 모델을 부른다. 기본은 지금 Gemini 와 같은 모델이라
 * 이미 받은 Google 동의 범위 안에서 쓴다 (모델 앞 회사 이름으로 동의를 확인 — bizrouterCompany).
 * 키 하나로 여러 모델을 차례로 부른다 (BIZROUTER_MODELS, 쉼표). 기본은 가장 싼 축(2026-11-27 비즈라우터 가격표, 100만 토큰당 입력/출력):
 * Claude Haiku 5.5(143원/715원) → GPT-6 Luna(143원/715원) → Gemini 3.5 Flash(2,144원/12,861원).
 * 회사마다 그 회사에 동의한 앱만, 앱이 동의한 순서대로 쓴다 (aiOrder).
 * 모델 뒤 `@low` 같은 꼬리는 reasoning_effort(생각 줄이기)로 보낸다. 2026-12-19 측정(ai-speed 50462456522, 예시 3개×3번):
 * Claude Haiku 5.5 중앙 18.9초(9번 중 1번 빈 답) → @low 6.8초(9/9 성공). 직접 Anthropic 연결도 effort 기본이 low 다.
 */
export const BIZROUTER_DEFAULT_MODEL = 'google/gemini-3.5-flash';
/**
 * 가벼운 일(연애 연습 한 마디·10분마다 도는 서비스 감시)에 쓰는 싼 모델들 — 1회 3원 안팎.
 */
export const BIZROUTER_LIGHT_MODELS: readonly string[] = ['anthropic/claude-haiku-5.5@low', 'openai/gpt-6-luna', BIZROUTER_DEFAULT_MODEL];
/**
 * 코칭·속마음·상대 분석 보고서는 Claude Sonnet 5.6 이 먼저 (2026-12-23 결제 회복). 앞 모델이 막히면 싼 모델들로 이어진다.
 * 이름을 가리고 견준 결과(coach-eval 51226478064, 지어낸 상황 14개): Haiku@low 는 거절 뒤 또 제안·앞 캡처를 잊음·내 말과 상대 말을 뒤바꿈,
 * Sonnet 5.6@low 는 걸린 잘못 0건이고 캡처 답도 17.6초 → 10.9초로 빨랐다. 값은 1회 약 4원 → 60원(100만 토큰당 입력 2달러·출력 10달러).
 * 하루 코칭 13건이라 한 달 약 2만 4천 원 — 답이 별로라 아무도 안 사는 것보다 싸다
 */
export const BIZROUTER_DEFAULT_MODELS: readonly string[] = ['anthropic/claude-sonnet-5.6@low', ...BIZROUTER_LIGHT_MODELS];

/** 'anthropic/claude-haiku-5.5@low' → { model: 'anthropic/claude-haiku-5.5', effort: 'low' } */
export function splitBizRouterModel(spec: string): { model: string; effort?: string } {
  const at = spec.indexOf('@');
  if (at < 0) return { model: spec };
  const effort = spec.slice(at + 1).trim();
  return { model: spec.slice(0, at).trim(), ...(effort ? { effort } : {}) };
}
export const BIZROUTER_API_BASE = 'https://api.bizrouter.ai/v1';

/**
 * 안전 분류기가 거절하면 Anthropic 서버가 다른 모델로 다시 돌리는 기능(fallbacks)을 받는 모델.
 * Claude Haiku 5.5 에는 이 기능이 없다 — 보내면 400 이라 이 모델들에만 붙인다
 */
const SERVER_FALLBACK_MODELS = /^claude-(fable-5-[12]|mythos-5-[12]|opus-5|opus-5-5|sonnet-5-5)$/;

const fail = (provider: BackupProvider, model: string, status: number | undefined, code: Exclude<BackupResult, { ok: true }>['code']): BackupResult => ({
  ok: false,
  provider,
  model,
  code,
  status,
  message:
    code === 'rate_limit'
      ? '요청이 너무 많아요. 잠시 후 다시 시도해주세요.'
      : code === 'refused'
        ? '이 대화는 코칭해드리기 어려워요. 다른 내용으로 시도해주세요.'
        : code === 'parse'
          ? '응답을 이해하지 못했어요. 다시 시도해주세요.'
          : 'AI 서버와 통신하지 못했어요. 잠시 후 다시 시도해주세요.',
});

/** 401·403 키 문제, 429 한도, 그 밖(402 크레딧 소진·5xx 등)은 서버 문제 — 셋 다 다음 회사로 넘긴다 */
const codeOfStatus = (status: number): Exclude<BackupResult, { ok: true }>['code'] =>
  status === 401 || status === 403 ? 'auth' : status === 429 ? 'rate_limit' : 'server';

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Anthropic Messages API — 공식 SDK 로 부른다. 다시 시도는 하지 않는다(실패하면 다음 회사로 넘기는 게 더 빠르다) */
export async function callAnthropicTask(task: AiTask, apiKey: string, options: { model?: string; effort?: string; signal?: AbortSignal } = {}): Promise<BackupResult> {
  const model = options.model || ANTHROPIC_DEFAULT_MODEL;
  const client = new Anthropic({ apiKey, maxRetries: 0 });
  const content: Anthropic.ContentBlockParam[] = [{ type: 'text', text: task.context }];
  for (const image of task.images ?? []) content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } });
  content.push({ type: 'text', text: task.task });
  const effort = (options.effort || 'low') as 'low' | 'medium' | 'high';
  const params = {
    model,
    max_tokens: 16000,
    // 지시문은 요청마다 같아 캐시해 둔다 (Haiku 5.5 는 512토큰부터 캐시됨)
    system: [{ type: 'text' as const, text: task.system, cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content }],
    output_config: { effort, format: { type: 'json_schema' as const, schema: jsonSchemaOf(task.schema) } },
  };
  let body: Anthropic.Message;
  try {
    body = SERVER_FALLBACK_MODELS.test(model)
      ? ((await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming, { signal: options.signal })) as unknown as Anthropic.Message)
      : await client.messages.create(params as Anthropic.MessageCreateParamsNonStreaming, { signal: options.signal });
  } catch (e) {
    // 앱이 끊었으면 그대로 끊는다 (중계 서버가 처리)
    if (options.signal?.aborted) throw e;
    if (e instanceof Anthropic.APIError && typeof e.status === 'number') return fail('anthropic', model, e.status, codeOfStatus(e.status));
    return fail('anthropic', model, undefined, 'server');
  }
  if (body.stop_reason === 'refusal') return fail('anthropic', model, 200, 'refused');
  // 생각(thinking) 블록이 먼저 올 수 있어 종류로 고른다
  const text = body.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').pop()?.text;
  if (!text) return fail('anthropic', model, 200, 'parse');
  const u = body.usage;
  return {
    ok: true,
    provider: 'anthropic',
    model,
    text,
    // Gemini 와 같은 이름으로 — 잘린 코칭 JSON 살리기(api/coach.ts)가 이 값을 본다
    finishReason: body.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : (body.stop_reason ?? undefined),
    usage: { input: u.input_tokens, output: u.output_tokens, cached: u.cache_read_input_tokens ?? undefined, total: u.input_tokens + u.output_tokens },
  };
}

/** OpenAI Responses API — JSON 스키마 출력 (strict 는 끈다: 우리 스키마에 선택 칸이 있어서) */
export async function callOpenAITask(task: AiTask, apiKey: string, options: { model?: string; signal?: AbortSignal } = {}): Promise<BackupResult> {
  const model = options.model || OPENAI_DEFAULT_MODEL;
  const content: ({ type: 'input_text'; text: string } | { type: 'input_image'; image_url: string })[] = [{ type: 'input_text', text: task.context }];
  for (const image of task.images ?? []) content.push({ type: 'input_image', image_url: `data:${image.mediaType};base64,${image.base64}` });
  content.push({ type: 'input_text', text: task.task });
  const payload = {
    model,
    instructions: task.system,
    input: [{ role: 'user', content }],
    max_output_tokens: 16000,
    text: { format: { type: 'json_schema', name: `sendit_${task.mode}`, strict: false, schema: jsonSchemaOf(task.schema) } },
  };
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
  const body = (await readJson(res)) as {
    status?: string;
    incomplete_details?: { reason?: string } | null;
    output?: { type: string; content?: { type: string; text?: string; refusal?: string }[] }[];
    usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number; input_tokens_details?: { cached_tokens?: number } };
  } | null;
  if (!res.ok) return fail('openai', model, res.status, codeOfStatus(res.status));
  const parts = (body?.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === 'refusal')) return fail('openai', model, res.status, 'refused');
  const text = parts.filter((p) => p.type === 'output_text').map((p) => p.text ?? '').join('');
  if (!text) return fail('openai', model, res.status, 'parse');
  const u = body?.usage;
  return {
    ok: true,
    provider: 'openai',
    model,
    text,
    finishReason: body?.incomplete_details?.reason === 'max_output_tokens' ? 'MAX_TOKENS' : body?.status,
    usage: u ? { input: u.input_tokens, output: u.output_tokens, cached: u.input_tokens_details?.cached_tokens, total: u.total_tokens } : undefined,
  };
}

/**
 * 비즈라우터 관문이 잠깐 막힐 때(502·503·504·연결 끊김)는 잠깐 쉬고 한 번 더 부른다.
 * 2026-12-05 18:44 비즈라우터 503 한 번에 세 모델이 모두 막히고, 뒤의 직접 연결(Claude 키 401·Gemini 크레딧 402)도
 * 죽어 있어 사용자 코칭이 실패했다. 지금 실제로 답하는 곳이 비즈라우터뿐이라 관문의 짧은 끊김은 여기서 넘긴다.
 */
const BIZROUTER_RETRY_STATUS = new Set([502, 503, 504]);
export const BIZROUTER_RETRY_DELAY_MS = 1500;

/** 기다리다가 앱이 끊으면 바로 멈춘다 */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * 키별 사용 한도·크레딧에 걸린 비즈라우터 키는 잠시 건너뛴다 (2026-12-18).
 * 12-18 14:50 쯤 운영 키가 「API key credit limit exceeded」(403)에 걸려 코칭이 멈췄다 — 비즈라우터 한도는 키마다 따로라
 * 같은 계정의 다른 키는 멀쩡했다. 그래서 예비 키(BIZROUTER_BACKUP_API_KEY)를 두고, 막힌 키는 이 서버에서 10분 동안 먼저 부르지 않는다
 * (거절도 5초쯤 걸려 세 모델이 차례로 기다리면 15초를 버린다). 예비 키가 없으면 막힌 키라도 그대로 부른다 — 한도를 올리면 바로 되살아나게.
 */
export const BIZROUTER_KEY_REST_MS = 10 * 60_000;
const restingKeys = new Map<string, number>();
/** 키 문제로 거절하는 상태 — 이때만 예비 키로 다시 보낸다 */
const KEY_TROUBLE_STATUS = new Set([401, 402, 403]);
/** 한도·크레딧 때문에 거절됐는지 (권한 없는 모델 같은 다른 403 은 키를 쉬게 하지 않는다) */
const isCreditTrouble = (status: number, message: string) => status === 402 || /credit|limit|quota|balance|insufficient|잔액|한도|크레딧/i.test(message);

/** 테스트용 — 쉬게 한 키 기록을 지운다 */
export function resetBizRouterKeyRest(): void {
  restingKeys.clear();
}

/**
 * 비즈라우터 Chat Completions (OpenAI 방식) — JSON 스키마 출력. 관문 끊김(502·503·504·연결 실패)만 한 번 더 부른다.
 * 키가 한도·크레딧·인증 문제로 거절되면(401·402·403) 예비 키(options.backupKey)로 같은 요청을 한 번 더 보낸다
 */
export async function callBizRouterTask(
  task: AiTask,
  apiKey: string,
  options: { model?: string; signal?: AbortSignal; retryDelayMs?: number; backupKey?: string } = {},
): Promise<BackupResult> {
  const keys = [...new Set([apiKey, options.backupKey].filter((k): k is string => Boolean(k?.trim())))];
  const now = Date.now();
  const awake = keys.filter((k) => (restingKeys.get(k) ?? 0) <= now);
  // 모두 쉬는 중이면 그래도 차례로 부른다 (한도를 올렸으면 바로 되살아나게)
  const order = awake.length ? [...awake, ...keys.filter((k) => !awake.includes(k))] : keys;
  let last: BackupResult | null = null;
  for (const [i, key] of order.entries()) {
    const { result, upstreamMessage } = await callBizRouterOnce(task, key, options);
    if (result.ok) {
      restingKeys.delete(key);
      return result;
    }
    last = result;
    const status = result.status ?? 0;
    if (!KEY_TROUBLE_STATUS.has(status)) return result;
    if (isCreditTrouble(status, upstreamMessage)) restingKeys.set(key, Date.now() + BIZROUTER_KEY_REST_MS);
    if (i === order.length - 1) break;
  }
  return last ?? fail('bizrouter', options.model || BIZROUTER_DEFAULT_MODEL, undefined, 'server');
}

async function callBizRouterOnce(
  task: AiTask,
  apiKey: string,
  options: { model?: string; signal?: AbortSignal; retryDelayMs?: number },
): Promise<{ result: BackupResult; upstreamMessage: string }> {
  // 기록·로그에는 꼬리까지 붙은 이름(model)을, 비즈라우터에는 꼬리를 뗀 이름(apiModel)과 reasoning_effort 를 보낸다
  const model = options.model || BIZROUTER_DEFAULT_MODEL;
  const { model: apiModel, effort } = splitBizRouterModel(model);
  const content: ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] = [{ type: 'text', text: task.context }];
  for (const image of task.images ?? []) content.push({ type: 'image_url', image_url: { url: `data:${image.mediaType};base64,${image.base64}` } });
  content.push({ type: 'text', text: task.task });
  const payload = {
    model: apiModel,
    ...(effort ? { reasoning_effort: effort } : {}),
    messages: [
      { role: 'system', content: task.system },
      { role: 'user', content },
    ],
    max_tokens: 16000,
    // 기능별 온도(코칭·보고서·속마음·연습)는 직접 Gemini 와 같게 — Claude·GPT 는 직접 연결 때처럼 모델 기본값 (추론 모델은 temperature 를 거절함)
    ...(apiModel.startsWith('google/') ? { temperature: task.temperature } : {}),
    response_format: { type: 'json_schema', json_schema: { name: `sendit_${task.mode}`, strict: false, schema: jsonSchemaOf(task.schema) } },
  };
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await wait(options.retryDelayMs ?? BIZROUTER_RETRY_DELAY_MS, options.signal);
    try {
      res = await fetch(`${BIZROUTER_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(payload),
        signal: options.signal,
      });
    } catch (e) {
      if (options.signal?.aborted) throw e;
      res = null;
      continue;
    }
    if (!BIZROUTER_RETRY_STATUS.has(res.status)) break;
  }
  if (!res) return { result: fail('bizrouter', model, undefined, 'server'), upstreamMessage: '' };
  const body = (await readJson(res)) as {
    choices?: { finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
    error?: { message?: string } | string;
  } | null;
  const upstreamMessage = typeof body?.error === 'string' ? body.error : (body?.error?.message ?? '');
  if (!res.ok) return { result: fail('bizrouter', model, res.status, codeOfStatus(res.status)), upstreamMessage };
  const choice = body?.choices?.[0];
  if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') return { result: fail('bizrouter', model, res.status, 'refused'), upstreamMessage };
  const text = choice?.message?.content ?? '';
  if (!text) return { result: fail('bizrouter', model, res.status, 'parse'), upstreamMessage };
  const u = body?.usage;
  return {
    result: {
      ok: true,
      provider: 'bizrouter',
      model,
      text,
      finishReason: choice?.finish_reason === 'length' ? 'MAX_TOKENS' : choice?.finish_reason,
      usage: u ? { input: u.prompt_tokens, output: u.completion_tokens, cached: u.prompt_tokens_details?.cached_tokens, total: u.total_tokens } : undefined,
    },
    upstreamMessage,
  };
}

/** 비즈라우터 모델 이름 앞 회사 → 동의 헤더의 회사 이름 (모르는 회사면 null — 동의를 받지 않았으니 쓰지 않는다) */
export function bizrouterCompany(model: string | undefined): string | null {
  const vendor = (model || BIZROUTER_DEFAULT_MODEL).split('/')[0]?.trim().toLowerCase();
  return vendor === 'google' || vendor === 'anthropic' || vendor === 'openai' ? vendor : null;
}

/** x-ai-consent 헤더 → 동의한 회사 목록, 동의한 순서 그대로 ('google' · 'google,anthropic,openai' · 'anthropic,openai,google') */
export function consentList(header: string | string[] | undefined): string[] {
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  return [...new Set(raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

/** x-ai-consent 헤더 → 동의한 회사 모음 */
export function consentedCompanies(header: string | string[] | undefined): Set<string> {
  return new Set(consentList(header));
}

/** Gemini 실패 뒤 예비로 넘어갈지 — 거절(내용 문제)·요청 형식 문제가 아니면 넘어간다 */
export const shouldFallBack = (code: string): boolean => code === 'rate_limit' || code === 'server' || code === 'auth';

/** 답을 맡기는 AI (Gemini 포함) */
export type AiProviderName = BackupProvider | 'gemini';
/** 새 동의(Claude 먼저)의 기본 순서 (2026-11-26 사용자 결정) — 환경변수 AI_PROVIDER_ORDER(쉼표, 예: openai,anthropic,gemini)로 바꾼다 */
export const DEFAULT_AI_ORDER: readonly AiProviderName[] = ['anthropic', 'openai', 'gemini', 'bizrouter'];
/** 예전 동의(google 먼저, 11-20 처리방침)의 순서 — 동의받은 그대로라 환경변수로 바꾸지 않는다 */
export const LEGACY_AI_ORDER: readonly AiProviderName[] = ['gemini', 'anthropic', 'openai', 'bizrouter'];
/** 동의 헤더에 쓰는 회사 이름 (비즈라우터는 부르는 모델의 회사 — bizrouterCompany) */
const COMPANY_OF: Record<Exclude<AiProviderName, 'bizrouter'>, string> = { anthropic: 'anthropic', openai: 'openai', gemini: 'google' };
const AI_NAMES: readonly AiProviderName[] = ['anthropic', 'openai', 'gemini', 'bizrouter'];

/**
 * 이번 요청을 맡길 AI 순서 — 사용자가 동의한 회사이고 키가 있는 것만.
 * 동의 목록 맨 앞이 google 이면(예전 동의) Gemini 먼저, 아니면(새 동의) Claude 먼저.
 * Google 에만 동의한 예전 앱이면 Gemini(와 Google 모델을 부르는 비즈라우터)만 남는다.
 * 비즈라우터는 맨 뒤 예비다. BIZROUTER_FIRST=1 이면 맨 앞으로 (직접 연결이 막혔을 때 헛걸음을 줄인다).
 * 단, 새 동의에 AI_PROVIDER_ORDER 를 적어 두면 그 순서가 먼저다 — 예전 동의만 BIZROUTER_FIRST 를 따른다
 * (2026-12-13: 구독에 딸린 Claude API 크레딧을 먼저 쓰고 비즈라우터는 예비로 — anthropic,bizrouter,openai,gemini).
 */
export function aiOrder(consent: readonly string[], env: Record<string, string | undefined> = process.env, light = false): { provider: AiProviderName; key: string; model?: string }[] {
  const consented = new Set(consent);
  const wanted = (env.AI_PROVIDER_ORDER ?? '')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is AiProviderName => (AI_NAMES as readonly string[]).includes(p));
  const claudeFirst = consent.length > 0 && consent[0] !== 'google';
  const custom = claudeFirst && wanted.length > 0;
  let order: AiProviderName[] = [...(!claudeFirst ? LEGACY_AI_ORDER : custom ? [...new Set(wanted)] : DEFAULT_AI_ORDER)];
  if (env.BIZROUTER_FIRST === '1' && !custom) order = ['bizrouter', ...order.filter((p) => p !== 'bizrouter')];
  const keyOf: Record<AiProviderName, string | undefined> = { anthropic: env.ANTHROPIC_API_KEY, openai: env.OPENAI_API_KEY, gemini: env.GEMINI_API_KEY, bizrouter: env.BIZROUTER_API_KEY || env.BIZROUTER_BACKUP_API_KEY };
  // 비즈라우터 모델들은 직접 연결과 같은 회사 순서로 줄 세운다 (새 동의: Claude → GPT → Gemini, 예전 동의: Gemini 먼저)
  const companyRank = order.filter((p): p is Exclude<AiProviderName, 'bizrouter'> => p !== 'bizrouter').map((p) => COMPANY_OF[p]);
  const rank = (company: string) => {
    const i = companyRank.indexOf(company);
    return i < 0 ? companyRank.length : i;
  };
  const routed = bizrouterModels(env, light)
    .map((model) => ({ model, company: bizrouterCompany(model) }))
    .filter((m): m is { model: string; company: string } => m.company !== null && consented.has(m.company))
    .sort((a, b) => rank(a.company) - rank(b.company));
  const out: { provider: AiProviderName; key: string; model?: string }[] = [];
  for (const p of order) {
    if (!keyOf[p]) continue;
    if (p === 'bizrouter') {
      for (const m of routed) out.push({ provider: 'bizrouter', key: keyOf[p] as string, model: m.model });
    } else if (consented.has(COMPANY_OF[p])) {
      out.push({ provider: p, key: keyOf[p] as string });
    }
  }
  return out;
}

/**
 * 가벼운 모델을 뺀 순서 — 돈을 받는 속마음 결과서에 쓴다. 앞 모델이 막혔다고 가벼운 모델이 대신 쓰면 거절 뒤에 또 제안하거나
 * 말한 사람을 뒤바꾼 글(coach-eval 51226478064)을 팔게 된다. 차라리 실패하고 「다시 만들기」를 보이는 편이 낫다. 남는 것이 없는 서버(개발용)는 그대로 둔다
 */
export function withoutLight<T extends { provider: AiProviderName; model?: string }>(order: T[], env: Record<string, string | undefined> = process.env): T[] {
  const direct: Partial<Record<AiProviderName, string>> = { anthropic: env.ANTHROPIC_MODEL || ANTHROPIC_DEFAULT_MODEL, openai: env.OPENAI_MODEL || OPENAI_DEFAULT_MODEL };
  const strong = order.filter((o) => !/haiku|luna|-(lite|nano|mini)\b/.test(o.model ?? direct[o.provider] ?? ''));
  return strong.length ? strong : order;
}

/**
 * 비즈라우터로 부를 모델 목록 — BIZROUTER_MODELS(쉼표) > BIZROUTER_MODEL(하나) > 기본(Sonnet 5.6 → Haiku 5.5 → Luna → Gemini 3.5 Flash).
 * light 면 가벼운 일이라 BIZROUTER_LIGHT_MODELS(환경변수) > 기본(Haiku 5.5 → Luna → Gemini 3.5 Flash)
 */
export function bizrouterModels(env: Record<string, string | undefined> = process.env, light = false): string[] {
  const raw = light ? env.BIZROUTER_LIGHT_MODELS || '' : env.BIZROUTER_MODELS || env.BIZROUTER_MODEL || '';
  const list = raw.split(',').map((m) => m.trim()).filter(Boolean);
  return [...new Set(list.length ? list : light ? BIZROUTER_LIGHT_MODELS : BIZROUTER_DEFAULT_MODELS)];
}
