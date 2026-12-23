/**
 * 비즈라우터(국내 AI 중계)를 붙인 AI 순서 — 동의한 회사의 모델만, 키가 있을 때만 (src/lib/ai-backup.ts)
 */
import { aiOrder, bizrouterCompany, callBizRouterTask, resetBizRouterKeyRest, splitBizRouterModel } from '../lib/ai-backup';
import type { AiTask } from '../lib/ai-tasks';
import { z } from 'zod';

const names = (order: { provider: string }[]) => order.map((o) => o.provider);

describe('aiOrder + 비즈라우터', () => {
  const env = { GEMINI_API_KEY: 'g', BIZROUTER_API_KEY: 'b' };

  const routes = (order: { provider: string; model?: string }[]) => order.map((o) => (o.model ? `${o.provider}:${o.model}` : o.provider));

  it('Google 에만 동의한 예전 앱은 비즈라우터도 Gemini 모델만', () => {
    expect(routes(aiOrder(['google'], env))).toEqual(['gemini', 'bizrouter:google/gemini-3.5-flash']);
  });

  it('새 동의(Claude 먼저)는 비즈라우터도 Sonnet 5.6 → Haiku 5.5(생각 줄이기) → Luna → Gemini, 맨 뒤 예비', () => {
    expect(routes(aiOrder(['anthropic', 'openai', 'google'], { ...env, ANTHROPIC_API_KEY: 'a' }))).toEqual([
      'anthropic',
      'gemini',
      'bizrouter:anthropic/claude-sonnet-5.6@low',
      'bizrouter:anthropic/claude-haiku-5.5@low',
      'bizrouter:openai/gpt-6-luna',
      'bizrouter:google/gemini-3.5-flash',
    ]);
  });

  it('가벼운 일(연애 연습·서비스 감시)은 싼 모델부터 — BIZROUTER_MODELS 를 바꿔도 따로 간다', () => {
    const light = routes(aiOrder(['anthropic', 'openai', 'google'], { BIZROUTER_API_KEY: 'b', BIZROUTER_MODELS: 'anthropic/claude-opus-5.6' }, true));
    expect(light).toEqual(['bizrouter:anthropic/claude-haiku-5.5@low', 'bizrouter:openai/gpt-6-luna', 'bizrouter:google/gemini-3.5-flash']);
    expect(routes(aiOrder(['anthropic', 'openai', 'google'], { BIZROUTER_API_KEY: 'b', BIZROUTER_LIGHT_MODELS: 'openai/gpt-5.4-nano' }, true))).toEqual(['bizrouter:openai/gpt-5.4-nano']);
  });

  it('AI_PROVIDER_ORDER 를 적으면 새 동의는 Claude 직접 → 비즈라우터, 예전 동의는 그대로 비즈라우터 먼저', () => {
    const both = { ...env, ANTHROPIC_API_KEY: 'a', BIZROUTER_FIRST: '1', AI_PROVIDER_ORDER: 'anthropic,bizrouter,openai,gemini' };
    expect(routes(aiOrder(['anthropic', 'openai', 'google'], both))).toEqual([
      'anthropic',
      'bizrouter:anthropic/claude-sonnet-5.6@low',
      'bizrouter:anthropic/claude-haiku-5.5@low',
      'bizrouter:openai/gpt-6-luna',
      'bizrouter:google/gemini-3.5-flash',
      'gemini',
    ]);
    expect(routes(aiOrder(['google', 'anthropic', 'openai'], both))[0]).toBe('bizrouter:google/gemini-3.5-flash');
    // 값을 안 적으면 지금처럼 비즈라우터가 맨 앞
    expect(routes(aiOrder(['anthropic', 'openai', 'google'], { ...both, AI_PROVIDER_ORDER: undefined }))[0]).toBe('bizrouter:anthropic/claude-sonnet-5.6@low');
  });

  it('예전 동의(google 먼저)는 비즈라우터도 Gemini 먼저, BIZROUTER_FIRST=1 이면 맨 앞', () => {
    expect(routes(aiOrder(['google', 'anthropic', 'openai'], { ...env, BIZROUTER_FIRST: '1' }))).toEqual([
      'bizrouter:google/gemini-3.5-flash',
      'bizrouter:anthropic/claude-sonnet-5.6@low',
      'bizrouter:anthropic/claude-haiku-5.5@low',
      'bizrouter:openai/gpt-6-luna',
      'gemini',
    ]);
  });

  it('BIZROUTER_MODELS 로 모델을 바꾼다', () => {
    expect(routes(aiOrder(['anthropic', 'openai', 'google'], { BIZROUTER_API_KEY: 'b', BIZROUTER_MODELS: 'openai/gpt-5.4-nano, google/gemini-3.5-flash-lite' }))).toEqual([
      'bizrouter:openai/gpt-5.4-nano',
      'bizrouter:google/gemini-3.5-flash-lite',
    ]);
  });

  it('키가 없으면 빠진다', () => {
    expect(names(aiOrder(['google'], { GEMINI_API_KEY: 'g' }))).toEqual(['gemini']);
  });

  it('비즈라우터 모델 회사에 동의하지 않았으면 쓰지 않는다', () => {
    expect(names(aiOrder(['google'], { ...env, BIZROUTER_MODELS: 'anthropic/claude-haiku-4.5' }))).toEqual(['gemini']);
    expect(names(aiOrder(['google'], { ...env, BIZROUTER_MODEL: 'upstage/solar-pro' }))).toEqual(['gemini']);
  });

  it('모델 이름 앞 회사', () => {
    expect(bizrouterCompany(undefined)).toBe('google');
    expect(bizrouterCompany('openai/gpt-5.5')).toBe('openai');
    expect(bizrouterCompany('upstage/solar-pro')).toBeNull();
  });
});

describe('callBizRouterTask', () => {
  const task = { mode: 'coach', system: 'sys', context: 'ctx', task: 'do', temperature: 0.8, schema: z.object({ a: z.string() }), normalize: (x: unknown) => x } as unknown as AiTask;
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('OpenAI 방식 주소로 JSON 스키마 출력을 요청하고 답 글을 돌려준다', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"a":"x"}' } }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const r = await callBizRouterTask(task, 'key');
    expect(r).toMatchObject({ ok: true, provider: 'bizrouter', model: 'google/gemini-3.5-flash', text: '{"a":"x"}', usage: { input: 3, output: 2, total: 5 } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
    expect(url).toBe('https://api.bizrouter.ai/v1/chat/completions');
    expect(init.headers.authorization).toBe('Bearer key');
    const sent = JSON.parse(init.body);
    expect(sent.response_format.type).toBe('json_schema');
    expect(sent.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(sent.temperature).toBe(0.8);
  });

  it('Claude·GPT 모델에는 temperature 를 보내지 않는다', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await callBizRouterTask(task, 'key', { model: 'anthropic/claude-haiku-5.5' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(JSON.parse(init.body).temperature).toBeUndefined();
    expect(JSON.parse(init.body).reasoning_effort).toBeUndefined();
  });

  it('모델 뒤 @low 는 떼어서 reasoning_effort 로 보내고, 결과 기록에는 꼬리까지 남긴다 (12-19 속도 개선)', async () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await callBizRouterTask(task, 'key', { model: 'anthropic/claude-haiku-5.5@low' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe('anthropic/claude-haiku-5.5');
    expect(sent.reasoning_effort).toBe('low');
    expect(result).toMatchObject({ ok: true, model: 'anthropic/claude-haiku-5.5@low' });
  });

  it('splitBizRouterModel 은 꼬리가 없거나 비면 effort 를 넣지 않는다', () => {
    expect(splitBizRouterModel('openai/gpt-6-luna')).toEqual({ model: 'openai/gpt-6-luna' });
    expect(splitBizRouterModel('openai/gpt-6-luna@')).toEqual({ model: 'openai/gpt-6-luna' });
    expect(splitBizRouterModel('anthropic/claude-haiku-5.5@low')).toEqual({ model: 'anthropic/claude-haiku-5.5', effort: 'low' });
    expect(bizrouterCompany('anthropic/claude-haiku-5.5@low')).toBe('anthropic');
  });

  it('크레딧 소진(402)은 서버 문제로 — 다음 회사로 넘긴다', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 402, json: async () => ({}) })) as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'key')).toMatchObject({ ok: false, code: 'server', status: 402 });
  });

  it('관문이 잠깐 막히면(503) 한 번 더 불러 답을 받는다 (12-05 비즈라우터 503 코칭 실패)', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"a":"x"}' } }] }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'key', { retryDelayMs: 0 })).toMatchObject({ ok: true, text: '{"a":"x"}' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('연결이 끊겨도 한 번 더, 두 번 다 막히면 서버 문제로 다음 모델에 넘긴다', async () => {
    const fetchMock = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
    global.fetch = fetchMock as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'key', { retryDelayMs: 0 })).toMatchObject({ ok: false, code: 'server', status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('키 문제(401)·크레딧(402)·한도(429)는 다시 부르지 않는다', async () => {
    for (const status of [401, 402, 429]) {
      const fetchMock = jest.fn(async () => ({ ok: false, status, json: async () => ({}) }));
      global.fetch = fetchMock as unknown as typeof fetch;
      await callBizRouterTask(task, 'key', { retryDelayMs: 0 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('다시 부르기 전 기다리는 동안 앱이 끊으면 바로 멈춘다', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;
    const controller = new AbortController();
    const pending = callBizRouterTask(task, 'key', { retryDelayMs: 60_000, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toBeDefined();
  });

  it('잘린 답(length)은 MAX_TOKENS 로 알린다', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: '{"a":' } }] }) })) as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'key')).toMatchObject({ ok: true, finishReason: 'MAX_TOKENS' });
  });
});

describe('비즈라우터 예비 키 (12-18 키별 사용 한도 초과로 코칭 정지)', () => {
  const task = { mode: 'coach', system: 's', context: 'c', task: 't', schema: z.object({ a: z.number() }), normalize: (v: unknown) => v, temperature: 0.7, maxOutputTokens: 100 } as unknown as AiTask;
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });
  const limit = { ok: false, status: 403, json: async () => ({ error: { message: 'API key credit limit exceeded' } }) };
  const ok = { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '{"a":1}' } }] }) };
  const keyOf = (call: unknown[]) => ((call[1] as { headers: Record<string, string> }).headers.authorization ?? '').replace('Bearer ', '');
  beforeEach(() => resetBizRouterKeyRest());

  it('운영 키가 한도에 걸리면 같은 요청을 예비 키로 보내 답을 받는다', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(limit).mockResolvedValueOnce(ok);
    global.fetch = fetchMock as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'main', { backupKey: 'spare' })).toMatchObject({ ok: true, text: '{"a":1}' });
    expect(fetchMock.mock.calls.map(keyOf)).toEqual(['main', 'spare']);
  });

  it('한도에 걸린 키는 10분 동안 예비 키부터 부른다 (거절도 5초씩 걸려서)', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(limit).mockResolvedValue(ok);
    global.fetch = fetchMock as unknown as typeof fetch;
    await callBizRouterTask(task, 'main', { backupKey: 'spare' });
    await callBizRouterTask(task, 'main', { backupKey: 'spare' });
    expect(fetchMock.mock.calls.map(keyOf)).toEqual(['main', 'spare', 'spare']);
  });

  it('예비 키가 없으면 지금처럼 403 을 키 문제로 돌려준다 (다음 모델·회사로)', async () => {
    global.fetch = jest.fn().mockResolvedValue(limit) as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'main')).toMatchObject({ ok: false, code: 'auth', status: 403 });
  });

  it('예비 키가 없으면 한도에 걸렸던 키라도 다시 부른다 — 한도를 올리면 바로 되살아나게', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(limit).mockResolvedValueOnce(ok);
    global.fetch = fetchMock as unknown as typeof fetch;
    await callBizRouterTask(task, 'main');
    expect(await callBizRouterTask(task, 'main')).toMatchObject({ ok: true });
  });

  it('관문 끊김(502·503)·거절·형식 오류는 예비 키로 넘기지 않는다', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    global.fetch = fetchMock as unknown as typeof fetch;
    expect(await callBizRouterTask(task, 'main', { backupKey: 'spare', retryDelayMs: 0 })).toMatchObject({ ok: false, status: 503 });
    expect(fetchMock.mock.calls.map(keyOf)).toEqual(['main', 'main']);
  });

  it('운영 키가 없고 예비 키만 있으면 예비 키로 순서에 든다', () => {
    expect(aiOrder(['anthropic', 'openai', 'google'], { BIZROUTER_BACKUP_API_KEY: 'spare' }).map((o) => o.key)).toEqual(['spare', 'spare', 'spare', 'spare']);
  });
});
