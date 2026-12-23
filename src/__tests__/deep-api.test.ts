/**
 * 속마음 결과서의 서버 쪽 (POST /api/coach, mode deep) — 캡처 여러 장을 그대로 보내고, 팔 수 없는 답은 돌려주지 않는다.
 * 서버는 앱보다 먼저 배포되므로 예전 앱(1.6.4 이하)이 보내는 모양이 그대로 되는지도 여기서 본다
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';

import handler from '../../api/coach';
import { normalizeDeepReport, type DeepReportOutput } from '@/lib/deep-report';
import { aiOrder, resetBizRouterKeyRest, withoutLight } from '@/lib/ai-backup';
import { IMAGE_TOO_LARGE_MESSAGE, MAX_IMAGE_BASE64_LENGTH } from '@/lib/coach-schema';

jest.mock('../../api/_supabase', () => ({ analyticsEnabled: () => false, insert: jest.fn(), rpc: jest.fn(async () => null) }));

const CONSENT = 'anthropic,openai,google';
const CRUSH = { name: '지훈', gender: 'male', relationship: 'talking', style: [], notes: '' };
const USER = { name: '은서', gender: 'female', style: [] };
const REPORT: DeepReportOutput = {
  last: { who: 'me', quote: '이번 주말에 뭐해?', ago: '37시간째 답이 없어요' },
  changes: [],
  evidence: [
    { kind: 'good', who: 'them', quote: '12월 안에 가자 꼭', meaning: '기한을 스스로 정했어요.', weight: 3 },
    { kind: 'bad', who: 'them', quote: '다음 주에 보고 말해줄게', meaning: '날짜가 없어요.', weight: 2 },
  ],
  refusal: false,
  headline: '호감은 남아 있지만 날짜 앞에서 멈춰 있어요',
  confidence: 'mid',
  confidenceNote: '열흘 치 대화를 봤어요.',
  feelings: '호감이 있어 보여요.',
  missed: '「다음 주」는 바로 이번 주예요.',
  innerVoice: '와인바 가야 되는데',
  warmsUp: [],
  coolsDown: [],
  stageNow: '썸이에요.',
  stageNext: '날짜가 필요해요.',
  messages: [
    { when: '내일 점심', text: '오빠 오늘 이브래 ㅋㅋ', why: '' },
    { when: '답이 오면', text: '30일 저녁 어때?', why: '' },
  ],
  donts: [],
  plan: [],
  ifSilent: '',
};
const deep = (over: object = {}) => ({
  mode: 'deep',
  crush: CRUSH,
  user: USER,
  images: ['Zmlyc3Q=', 'bGFzdA=='].map((base64, i) => ({ base64, mediaType: 'image/jpeg', at: i })),
  now: Date.UTC(2026, 11, 23, 12, 40),
  tz: 540,
  ...over,
});

const ENV = { ...process.env };
let fetchSpy: jest.SpyInstance;
let ip = 0;
/** 비즈라우터가 이 답들을 차례로 돌려준다 */
const answers = (...list: unknown[]) => {
  for (const a of list) {
    const status = typeof a === 'number' ? a : 200;
    const content = typeof a === 'string' ? a : JSON.stringify(a);
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(status === 200 ? { choices: [{ finish_reason: 'stop', message: { content } }] } : { error: { message: 'x' } }), { status }) as never);
  }
};
const sent = () => fetchSpy.mock.calls.map((c) => JSON.parse(String(c[1].body)));

async function post(body: unknown, headers: Record<string, string> = {}) {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    writableEnded: false,
    setHeader() {},
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(value: unknown) {
      this.body = value;
      this.writableEnded = true;
      return this;
    },
  };
  await handler({ method: 'POST', headers: { 'x-forwarded-for': `10.7.0.${ip++}`, 'x-ai-consent': CONSENT, ...headers }, body, socket: {} } as unknown as VercelRequest, res as unknown as VercelResponse);
  return res;
}

beforeEach(() => {
  process.env = { ...ENV, BIZROUTER_API_KEY: 'biz', BIZROUTER_FIRST: '1' };
  for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'COACH_APP_TOKEN', 'AI_PROVIDER_ORDER', 'BIZROUTER_MODELS']) delete process.env[key];
  resetBizRouterKeyRest();
  fetchSpy = jest.spyOn(global, 'fetch' as never) as unknown as jest.SpyInstance;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => {
  process.env = ENV;
});

describe('결과서 만들기', () => {
  it('캡처를 오래된 순으로 모두 보내고, 정리한 결과서를 돌려준다 (대화 글은 로그에 남기지 않는다)', async () => {
    answers(REPORT);
    const res = await post(deep());
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({ mode: 'deep', result: normalizeDeepReport(REPORT) }));
    const [request] = sent();
    expect(request.model).toBe('anthropic/claude-sonnet-5.6');
    const parts = request.messages[1].content as { type: string; image_url?: { url: string } }[];
    expect(parts.map((p) => p.type)).toEqual(['text', 'image_url', 'image_url', 'text']);
    expect(parts[1].image_url?.url).toBe('data:image/jpeg;base64,Zmlyc3Q=');
    const logged = (console.log as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(logged.some((l) => l.includes('"mode":"deep"') && l.includes('"image":true'))).toBe(true);
    expect(logged.join('')).not.toMatch(/지훈|은서|와인바|이브/);
  });

  it('보낼 말이 빠졌거나 형식이 틀린 답은 돌려주지 않고 다음 모델로 — 가벼운 모델은 건너뛴다', async () => {
    answers({ ...REPORT, messages: [] }, REPORT);
    const res = await post(deep());
    expect(res.statusCode).toBe(200);
    // Sonnet → Haiku·Luna 는 건너뛰고 Gemini
    expect(sent().map((r) => r.model)).toEqual(['anthropic/claude-sonnet-5.6', 'google/gemini-3.5-flash']);
  });

  it('세계판인데 한국어 설명이 섞인 답도 돌려주지 않고 다음 모델로', async () => {
    const en = JSON.parse(JSON.stringify(REPORT).replace(/"[^"]*[가-힣][^"]*"/g, '"text"')) as DeepReportOutput;
    en.evidence.forEach((e, i) => (e.quote = `line ${i}`));
    answers({ ...en, messages: [{ ...en.messages[0], when: '내일 점심쯤' }, en.messages[1]] }, en);
    const res = await post(deep({ lang: 'en', crush: { ...CRUSH, name: 'Jake' }, user: { ...USER, name: 'Mia' } }));
    expect(res.statusCode).toBe(200);
    expect(sent()).toHaveLength(2);
    expect(JSON.stringify(res.body)).not.toMatch(/[가-힣]/);
  });

  it('모두 못 쓸 답이면 502 — 앱이 「다시 만들기」를 보여 준다', async () => {
    answers('{"headline":', { ...REPORT, feelings: ' ' });
    expect((await post(deep())).statusCode).toBe(502);
  });

  it('거절이라고 읽은 결과서는 보낼 말이 없어도 돌려준다', async () => {
    answers({ ...REPORT, refusal: true, messages: [] });
    const res = await post(deep());
    expect(res.statusCode).toBe(200);
    expect((res.body as { result: { score: number } }).result.score).toBeLessThanOrEqual(10);
  });

  it('캡처를 합친 크기가 넘치면 AI 를 부르지 않고 413 안내', async () => {
    const half = 'A'.repeat(MAX_IMAGE_BASE64_LENGTH / 2 + 4);
    const res = await post(deep({ images: [1, 2].map((at) => ({ base64: half, mediaType: 'image/jpeg', at })) }));
    expect(res.statusCode).toBe(413);
    expect(res.body).toEqual({ error: IMAGE_TOO_LARGE_MESSAGE });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('한 곳에서 연달아 만들면 코칭보다 먼저 막는다 (만들기가 무료라서) — 코칭은 그대로 된다', async () => {
    const same = { 'x-forwarded-for': '10.9.9.9' };
    for (let i = 0; i < 10; i++) {
      answers(REPORT);
      expect((await post(deep(), same)).statusCode).toBe(200);
    }
    const blocked = await post(deep(), same);
    expect(blocked.statusCode).toBe(429);
    expect((blocked.body as { error: string }).error).toContain('결과서를 너무 자주');
    answers({ headline: '바빴을 가능성', innerVoice: '', possibilities: [{ label: '바쁨', percent: 100, reason: '' }], advice: '', sampleReply: '' });
    expect((await post({ mode: 'mind', situation: '읽고 답이 없어요', perspective: 'male' }, same)).statusCode).toBe(200);
  });
});

describe('가벼운 모델 빼기', () => {
  const models = (order: { provider: string; model?: string }[]) => order.map((o) => o.model ?? o.provider);

  it('비즈라우터의 Haiku·Luna 와, 기본값이 Haiku·Luna 인 직접 연결을 뺀다', () => {
    const env = { BIZROUTER_API_KEY: 'b', BIZROUTER_FIRST: '1', ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'o', GEMINI_API_KEY: 'g' };
    const order = aiOrder(CONSENT.split(','), env);
    expect(models(withoutLight(order, env))).toEqual(['anthropic/claude-sonnet-5.6@low', 'google/gemini-3.5-flash', 'gemini']);
    expect(models(withoutLight(order, { ...env, ANTHROPIC_MODEL: 'claude-sonnet-5-5' }))).toContain('anthropic');
  });
  it('남는 것이 없는 서버(개발용 키 하나)는 그대로 둔다', () => {
    const env = { ANTHROPIC_API_KEY: 'a' };
    expect(models(withoutLight(aiOrder(['anthropic'], env), env))).toEqual(['anthropic']);
  });
});

describe('예전 앱 (1.6.4 이하)이 보내는 요청은 그대로', () => {
  it('상대 분석 보고서 — 온도까지 실어 보내던 모양, 답도 예전 형식 그대로', async () => {
    const old = {
      headline: '천천히 데워지는 다정파',
      keywords: ['다정'],
      personality: '신중해요.',
      textingStyle: '성실해요.',
      greenFlags: ['먼저 연락해요'],
      redFlags: [],
      interests: ['영화'],
      strategy: ['질문으로 이어 가기'],
      roadmap: [{ title: '가까워지기', action: '주말 약속 잡기' }],
      innerThought: '기다려지네',
      compatibility: 72,
      compatibilityNote: '리듬이 맞아요.',
    };
    answers(old);
    const res = await post({
      mode: 'report',
      crush: { ...CRUSH, heat: 20, memory: ['12/12 전시'] },
      user: USER,
      sessions: [{ at: 1, note: '(대화 캡처)', summary: '좋은 흐름이에요.', insights: ['먼저 연락'], temperature: 'warm', chosenReply: '콜' }],
      heatLog: [{ at: 1, value: 20, delta: 20 }],
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({ mode: 'report', result: old }));
    expect(sent()[0].messages[1].content[0].text).toContain('[누적 호감 온도 변화 (0°에서 시작)]');
  });

  it('캡처 한 장짜리 코칭 — mode 없이 image 칸 하나로 보내던 모양', async () => {
    answers({ callName: null, speechLevel: 'casual', summary: '좋은 분위기예요', temperature: 'warm', interestScore: 60, heatDelta: 4, insights: [], replies: [{ tone: 'natural', text: '나도 좋아!', why: '', expectedReaction: 'ㅋㅋ', successRate: 70 }], nextStep: '', warnings: [] });
    const res = await post({ crush: CRUSH, user: USER, tone: 'natural', text: '뭐라고 답하지?', image: { base64: 'QUJD', mediaType: 'image/jpeg' }, history: [] });
    expect(res.statusCode).toBe(200);
    expect((res.body as { analysis: { replies: unknown[] } }).analysis.replies).toHaveLength(1);
    expect((sent()[0].messages[1].content as { type: string }[]).map((p) => p.type)).toEqual(['text', 'image_url', 'text']);
  });
});
