import { AppState } from 'react-native';

import { ensureAiConsent, relayConsentHeader, type AiRoute } from '@/lib/ai-consent';
import type { MindReading, PracticeReply } from '@/lib/ai-schemas';
import {
  buildCoachTask,
  buildTask,
  jsonSchemaOf,
  parseAiRequest,
  type AiTask,
  type DeepRequestInput,
  type MindRequestInput,
  type PracticeRequestInput,
} from '@/lib/ai-tasks';
import { BASIC_LOG_VERSION, contentLoggingEnabled, currentSessionId, track } from '@/lib/analytics';
import { requestUpdatePrompt } from '@/lib/app-update';
import {
  COACH_MODEL,
  CoachAnalysisReadSchema,
  CoachRequestSchema,
  IMAGE_TOO_LARGE_MESSAGE,
  isImageTooLarge,
  normalizeAnalysis,
  salvageTruncatedCoach,
  type CoachRequestInput,
} from '@/lib/coach-schema';
import { APP_CONFIG } from '@/lib/config';
import type { DeepReport } from '@/lib/deep-report';
import { demoAnalysis, demoDeepReport, demoMind, demoPractice, isDemoMode } from '@/lib/demo';
import { callGeminiTask } from '@/lib/gemini';
import { AI_LANG, isEn, L, T } from '@/lib/i18n';
import type { CoachAnalysis } from '@/lib/types';

export class CoachError extends Error {
  constructor(
    message: string,
    readonly code: 'not_configured' | 'network' | 'auth' | 'rate_limit' | 'refused' | 'server' | 'parse' | 'consent' | 'too_large',
  ) {
    super(message);
    this.name = 'CoachError';
  }
}

/**
 * 「코칭 내용 저장」(선택)에 동의한 경우에만 기기·세션 ID 와 동의 표시를 헤더로 보냅니다 (lib/analytics 의 contentLoggingEnabled —
 * 만 14세 미만·삭제 요청 중·데모는 빠짐). 서버는 이 헤더가 있을 때만 코칭 질문·답을 기록합니다 (api/coach 의 logCoach).
 */
function contentLogHeaders(deviceId?: string): Record<string, string> {
  if (!contentLoggingEnabled() || !deviceId) return {};
  return { 'x-device-id': deviceId, 'x-session-id': currentSessionId(), 'x-consent-version': String(BASIC_LOG_VERSION), 'x-content-consent': '1' };
}

export interface CoachClientOptions {
  /** 설정 화면에서 입력한 개인 API 키 (직접 호출 모드) */
  directApiKey?: string | null;
  /** 코칭 내용 저장에 쓰는 기기 ID (동의한 경우에만 헤더로 보낸다). 비밀 상담이면 넘기지 않는다 */
  deviceId?: string;
  signal?: AbortSignal;
}

const REQUEST_TIMEOUT_MS = 90_000;

function withTimeout(signal?: AbortSignal): AbortSignal {
  const controller = new AbortController();
  if (signal?.aborted) {
    controller.abort();
    return controller.signal;
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  signal?.addEventListener('abort', () => controller.abort());
  controller.signal.addEventListener('abort', () => clearTimeout(timer));
  return controller.signal;
}

/**
 * 연결이 끊겨 서버 요청이 실패하면 알아서 다시 보내는 횟수 (2026-12-18).
 * 12-04~18 「네트워크 연결을 확인해주세요」 10건이 모두 답을 기다리는 15초쯤 사이에 끊겼다가(카톡 등 다른 앱으로 넘어갔다 오거나
 * 화면이 꺼지면 휴대폰이 연결을 끊는다) 사용자가 직접 다시 눌러 바로 성공했다 — 그 「다시 누르기」를 앱이 대신 한다.
 */
export const NETWORK_RETRIES = 2;
/** 다시 보내기 전에 잠깐 쉬는 시간 (첫 번째·두 번째) */
export const NETWORK_RETRY_DELAYS_MS = [700, 2500] as const;
/** 앱이 뒤로 가 있으면 다시 앞으로 나올 때까지 이만큼까지 기다렸다가 보낸다 (그 뒤엔 그냥 보낸다) */
const FOREGROUND_WAIT_MS = 10 * 60_000;

/** 앱이 화면 앞에 나와 있을 때까지 기다린다 (이미 앞이면 바로). 취소되면 바로 끝낸다 */
function untilForeground(signal?: AbortSignal): Promise<void> {
  if (AppState.currentState === 'active' || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      sub.remove();
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') done();
    });
    const timer = setTimeout(done, FOREGROUND_WAIT_MS);
    signal?.addEventListener('abort', done);
  });
}

/** 잠깐 쉰다. 취소되면 바로 끝낸다 */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

export type DirectProvider = 'anthropic' | 'gemini';

/** 키 형식으로 프로바이더를 판별합니다. sk-ant-… → Anthropic(Claude), AIza… / AQ.… → Google Gemini */
export function detectProvider(apiKey: string): DirectProvider | null {
  const k = apiKey.trim();
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return 'gemini';
  return null;
}

export function isCoachConfigured(directApiKey?: string | null): boolean {
  return isDemoMode || APP_CONFIG.apiSameOrigin || Boolean(APP_CONFIG.apiUrl) || Boolean(directApiKey?.trim());
}

const viaServer = () => Boolean(APP_CONFIG.apiUrl || APP_CONFIG.apiSameOrigin);

/**
 * 서버를 거치는 요청은 Anthropic(Claude) 먼저, 답하지 못하면 OpenAI(GPT), 그다음 Google(Gemini)로 간다 (2026-11-26).
 * 동의 시트·개인정보 처리방침 2번도 세 회사를 안내한다. 받는 곳을 바꾸려면 이 값·서버·동의 시트 문구·처리방침을 같이 고칠 것
 * (서버는 x-ai-consent 헤더에 없는 회사로는 보내지 않는다)
 */
const RELAY_ROUTE: AiRoute = { provider: 'relay2', via: 'relay' };

/** 개인 키로 직접 보낼 회사 — runDirect 와 같은 판별 (Gemini 키가 아니면 Anthropic 으로 보낸다) */
const directRoute = (apiKey: string): AiRoute => ({ provider: detectProvider(apiKey) === 'gemini' ? 'google' : 'anthropic', via: 'direct' });

/** 지금 설정에서 AI 요청이 가는 곳. 데모이거나 서버·개인 키가 모두 없으면 null (아무 데도 보내지 않음) */
export function aiRouteOf(directApiKey?: string | null): AiRoute | null {
  if (isDemoMode) return null;
  if (viaServer()) return RELAY_ROUTE;
  const key = directApiKey?.trim();
  return key ? directRoute(key) : null;
}

export type AiFeature = 'coach' | keyof ModeIO;

/** AI 분석에 동의하지 않았을 때 화면에 그대로 보이는 안내 */
const CONSENT_NEEDED: Record<AiFeature, string> = L(
  {
    coach: 'AI 분석에 동의해야 답장을 만들 수 있어요.',
    deep: 'AI 분석에 동의해야 결과서를 만들 수 있어요.',
    mind: 'AI 분석에 동의해야 속마음을 풀어 드릴 수 있어요.',
    practice: 'AI 분석에 동의해야 연습 상대가 답장할 수 있어요.',
  },
  {
    coach: 'Please allow AI analysis to get reply ideas.',
    deep: 'Please allow AI analysis to create your report.',
    mind: 'Please allow AI analysis to read their mind.',
    practice: 'Please allow AI analysis so your practice partner can reply.',
  },
);

/** 영어판에서 보여 줄 오류 문구 — 서버·AI 회사가 준 한국어 문구는 영어판에 그대로 보이지 않게 이걸로 바꾼다 */
const EN_ERROR: Record<CoachError['code'], string> = {
  not_configured: 'The AI coach is not connected yet.',
  network: 'Please check your internet connection.',
  auth: "We couldn't verify the app. Please update it or try again later.",
  rate_limit: 'Too many requests right now. Please try again in a moment.',
  refused: "We can't coach this conversation. Please try something else.",
  server: 'Our AI coach had a hiccup. Please try again.',
  parse: "We couldn't read the AI's answer. Please try again.",
  consent: 'Please allow AI analysis to continue.',
  too_large: 'That screenshot is too large. Try splitting it into smaller ones.',
};

/** 화면에 보일 오류 문구 — 영어판인데 문구가 비었거나 한글이면 영어 기본 문구로 */
function errorText(message: string | undefined, code: CoachError['code']): string {
  if (isEn && (!message || /[\uAC00-\uD7A3]/.test(message))) return T(EN_ERROR[code]);
  return message ?? T(EN_ERROR[code]);
}

/** 세계판이면 요청에 앱 언어(lang)를 붙인다 (서버가 설명은 그 언어, 답장은 대화 언어로 만든다). 한국어판은 예전과 똑같은 요청 */
const withLang = <V extends object>(input: V): V => (AI_LANG !== 'ko' ? { ...input, lang: AI_LANG } : input);

/** 실제로 보내기 바로 앞의 관문. 동의를 받지 못하면 아무것도 보내지 않고 끝낸다 (횟수도 차감되지 않음) */
async function requireConsent(feature: AiFeature, route: AiRoute): Promise<void> {
  if (!(await ensureAiConsent(route))) throw new CoachError(CONSENT_NEEDED[feature], 'consent');
}

/**
 * 화면이 「분석 중」을 띄우기 전에 먼저 동의를 받는다 — 동의 시트가 떠 있는 동안 분석이 시작된 것처럼 보이지 않게.
 * 보낼 곳이 없으면(데모·연결 안 됨) 묻지 않는다. 동의하지 않으면 CoachError('consent').
 * 보내기 바로 앞의 관문(requireConsent)은 마지막 안전장치로 그대로 남는다
 */
export async function requireAiConsent(feature: AiFeature, directApiKey?: string | null): Promise<void> {
  const route = aiRouteOf(directApiKey);
  if (route) await requireConsent(feature, route);
}

/**
 * 코치 분석 요청. 프록시 서버가 설정돼 있으면 서버를, 아니면 개인 키로 AI 를 직접 호출합니다.
 */
export async function requestCoaching(input: CoachRequestInput, options: CoachClientOptions = {}): Promise<CoachAnalysis> {
  // 서버와 같은 길이 상한으로 먼저 검사한다 — 캡처가 너무 크면 보내지 않고 서버(413)와 같은 안내를 보여 준다
  const parsed = CoachRequestSchema.safeParse(withLang(input));
  if (!parsed.success) {
    if (isImageTooLarge(parsed.error.issues)) throw new CoachError(L(IMAGE_TOO_LARGE_MESSAGE, T(EN_ERROR.too_large)), 'too_large');
    throw new CoachError(L('요청 형식이 올바르지 않아요.', 'Something was wrong with the request.'), 'parse');
  }
  const req = parsed.data;
  if (isDemoMode) return demoAnalysis(req);
  if (viaServer()) {
    const body = await postToServer('coach', req, { ...contentLogHeaders(options.deviceId) }, options.signal);
    return parseCoach((body as { analysis?: unknown })?.analysis);
  }
  const text = await runDirect('coach', buildCoachTask(req) as AiTask, options);
  // 개인 키 직접 호출도 출력 상한에 걸려 기억 칸에서 잘렸으면 기억만 비우고 살린다 (서버와 같은 처리)
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = salvageTruncatedCoach(text);
    if (json === undefined) throw new CoachError(L('응답을 이해하지 못했어요. 다시 시도해주세요.', T(EN_ERROR.parse)), 'parse');
  }
  return parseCoach(json);
}

interface ModeIO {
  deep: { input: Omit<DeepRequestInput, 'mode'>; output: DeepReport };
  mind: { input: Omit<MindRequestInput, 'mode'>; output: MindReading };
  practice: { input: Omit<PracticeRequestInput, 'mode'>; output: PracticeReply };
}

/** 결과서·속마음·연습 요청. 결과는 모드별 스키마로 검증해 돌려준다 */
export async function requestAi<M extends keyof ModeIO>(mode: M, input: ModeIO[M]['input'], options: CoachClientOptions = {}): Promise<ModeIO[M]['output']> {
  const parsed = parseAiRequest(withLang({ ...input, mode }));
  // 상대 분석 보고서(report)는 예전 앱을 위해 서버에만 남아 있다
  if (!parsed.ok || parsed.mode === 'coach' || parsed.mode === 'report') throw new CoachError(L('요청 형식이 올바르지 않아요.', 'Something was wrong with the request.'), 'parse');
  if (isDemoMode) {
    if (parsed.mode === 'deep') return (await demoDeepReport(parsed.req)) as ModeIO[M]['output'];
    if (parsed.mode === 'mind') return (await demoMind(parsed.req)) as ModeIO[M]['output'];
    return (await demoPractice(parsed.req)) as ModeIO[M]['output'];
  }
  const task = buildTask(parsed);
  const raw = viaServer() ? ((await postToServer(mode, parsed.req, {}, options.signal)) as { result?: unknown })?.result : parseJson(await runDirect(mode, task, options));
  const checked = task.schema.safeParse(raw);
  const result = checked.success ? task.normalize(checked.data) : null;
  if (result === null || task.usable?.(result) === false) throw new CoachError(L('응답 형식이 올바르지 않아요. 다시 시도해주세요.', T(EN_ERROR.parse)), 'parse');
  return result as ModeIO[M]['output'];
}

async function postToServer(feature: AiFeature, body: unknown, extraHeaders: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  await requireConsent(feature, RELAY_ROUTE);
  const payload = JSON.stringify(body);
  let res: Response | undefined;
  for (let attempt = 0; !res; attempt++) {
    const timeout = withTimeout(signal);
    // 이번 요청 중에 앱을 떠났는지 — 아이폰은 뒤에 있는 동안 타이머도 멈췄다가 돌아오는 순간 한꺼번에 울려 「90초 초과」처럼 보인다
    let away = AppState.currentState !== 'active';
    const watch = AppState.addEventListener('change', (next) => {
      if (next !== 'active') away = true;
    });
    try {
      res = await fetch(`${APP_CONFIG.apiUrl}/api/coach`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(APP_CONFIG.apiToken ? { 'x-app-token': APP_CONFIG.apiToken } : {}),
          // 사용자가 보내도 된다고 동의한 AI 회사들 — 서버는 여기 없는 회사로는 보내지 않는다
          'x-ai-consent': relayConsentHeader,
          // 앱 언어 — 서버가 본문을 읽기 전에 끝나는 오류(인증·호출 제한)도 이 언어로 안내하게
          ...(AI_LANG !== 'ko' ? { 'x-app-lang': AI_LANG } : {}),
          ...extraHeaders,
        },
        body: payload,
        signal: timeout,
      });
    } catch {
      // 사용자가 취소했거나, 앱을 떠나지 않은 채 90초를 다 기다렸거나(서버가 너무 느림), 이미 여러 번 다시 보냈으면 그대로 알린다
      if (signal?.aborted || (timeout.aborted && !away) || attempt >= NETWORK_RETRIES) {
        throw new CoachError(L('네트워크 연결을 확인해주세요.', T(EN_ERROR.network)), 'network');
      }
      // 연결이 잠깐 끊긴 것 — 앱이 다시 앞에 나오면(다른 앱에 갔다 왔으면 돌아온 뒤) 같은 요청을 알아서 다시 보낸다.
      // 「분석 중」은 그대로 떠 있고, 횟수는 성공했을 때만 차감되므로 두 번 깎이지 않는다
      track('ai_net_retry', { feature, attempt: attempt + 1, away });
      await untilForeground(signal);
      await pause(NETWORK_RETRY_DELAYS_MS[attempt] ?? 2500, signal);
      if (signal?.aborted) throw new CoachError(L('네트워크 연결을 확인해주세요.', T(EN_ERROR.network)), 'network');
    } finally {
      watch.remove();
    }
  }
  const json = await safeJson(res);
  if (!res.ok) {
    // 서버가 「앱을 업데이트해 주세요」로 거절함 — 새 버전 안내를 바로 띄운다 (오류 문구는 서버가 준 것을 그대로 보여 준다)
    if (res.status === 426) requestUpdatePrompt();
    const code = res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rate_limit' : res.status === 422 ? 'refused' : res.status === 413 ? 'too_large' : 'server';
    if (res.status === 426 && isEn) throw new CoachError(T('Please update My Love Coach to the latest version to keep going.'), code);
    throw new CoachError(errorText((json as { error?: string })?.error ?? (isEn ? undefined : `서버 오류 (${res.status})`), code), code);
  }
  return json;
}

/** 개인 키 직접 호출 — 결과 JSON 문자열을 돌려준다 */
async function runDirect(feature: AiFeature, task: AiTask, options: CoachClientOptions): Promise<string> {
  const key = options.directApiKey?.trim();
  if (!key) throw new CoachError(L('AI 코치 서버가 아직 연결되지 않았어요. 설정에서 API 키를 등록해주세요.', T(EN_ERROR.not_configured)), 'not_configured');
  await requireConsent(feature, directRoute(key));
  if (detectProvider(key) === 'gemini') {
    let result: Awaited<ReturnType<typeof callGeminiTask>>;
    try {
      result = await callGeminiTask(task, key, { signal: withTimeout(options.signal) });
    } catch {
      throw new CoachError(L('네트워크 연결을 확인해주세요.', T(EN_ERROR.network)), 'network');
    }
    if (!result.ok) throw new CoachError(errorText(result.message, result.code), result.code);
    return result.text;
  }
  return viaAnthropic(task, key, options);
}

async function viaAnthropic(task: AiTask, apiKey: string, options: CoachClientOptions): Promise<string> {
  const content: ({ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } })[] = [{ type: 'text', text: task.context }];
  for (const image of task.images ?? []) content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.base64 } });
  content.push({ type: 'text', text: task.task });
  const payload = {
    model: COACH_MODEL,
    max_tokens: 16000,
    // 안전 분류기가 거절하면 서버가 권장 대체 모델로 다시 돌린다
    fallbacks: 'default',
    system: [{ type: 'text', text: task.system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: jsonSchemaOf(task.schema) },
    },
  };
  let res: Response;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(payload),
      signal: withTimeout(options.signal),
    });
  } catch {
    throw new CoachError(L('네트워크 연결을 확인해주세요.', T(EN_ERROR.network)), 'network');
  }
  const body = (await safeJson(res)) as {
    error?: { message?: string };
    stop_reason?: string;
    content?: { type: string; text?: string }[];
  };
  if (!res.ok) {
    if (res.status === 401) throw new CoachError(L('API 키가 올바르지 않아요. 설정에서 다시 확인해주세요.', 'Your API key is invalid. Please check it in Settings.'), 'auth');
    if (res.status === 429) throw new CoachError(L('요청이 너무 많아요. 잠시 후 다시 시도해주세요.', T(EN_ERROR.rate_limit)), 'rate_limit');
    throw new CoachError(errorText(body?.error?.message ?? (isEn ? undefined : `API 오류 (${res.status})`), 'server'), 'server');
  }
  if (body.stop_reason === 'refusal') {
    throw new CoachError(L('이 대화는 코칭해드리기 어려워요. 다른 내용으로 시도해주세요.', T(EN_ERROR.refused)), 'refused');
  }
  const text = body.content?.filter((b) => b.type === 'text').pop()?.text;
  if (!text) throw new CoachError(L('응답을 이해하지 못했어요. 다시 시도해주세요.', T(EN_ERROR.parse)), 'parse');
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new CoachError(L('응답을 이해하지 못했어요. 다시 시도해주세요.', T(EN_ERROR.parse)), 'parse');
  }
}

function parseCoach(json: unknown): CoachAnalysis {
  const parsed = CoachAnalysisReadSchema.safeParse(json);
  if (!parsed.success) throw new CoachError(L('응답 형식이 올바르지 않아요. 다시 시도해주세요.', T(EN_ERROR.parse)), 'parse');
  return normalizeAnalysis(parsed.data);
}

async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}
