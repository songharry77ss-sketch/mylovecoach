import { act } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import { useCoach } from '@/hooks/use-coach';
import { useAiAction } from '@/hooks/use-ai-action';
import { useMindReading } from '@/hooks/use-mind-reading';
import { ensureAiConsent, setAiConsentPrompter, withdrawAiConsent, type AiProvider, type AiRoute } from '@/lib/ai-consent';
import { beginAiRequest } from '@/lib/ai-request-lifetime';
import { currentQuota } from '@/lib/billing/gate';
import { EMPTY_USAGE, EMPTY_WALLET } from '@/lib/billing/quota';
import { CoachError, requestCoaching } from '@/lib/coach-client';
import * as coachClient from '@/lib/coach-client';
import { IMAGE_TOO_LARGE_MESSAGE, MAX_IMAGE_BASE64_LENGTH } from '@/lib/coach-schema';
import { encodeForModel, IMAGE_UNREADABLE_MESSAGE, modelResizeWidth } from '@/lib/images';
import type { CoachAnalysis, Gender, MindReading } from '@/lib/types';
import { mindCacheKey, useAppStore } from '@/store/app-store';

// 테스트 환경에는 기기 저장소 네이티브 모듈이 없어 메모리로 대신한다
jest.mock('@react-native-async-storage/async-storage', () => {
  const mem = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => mem.get(k) ?? null,
      setItem: async (k: string, v: string) => void mem.set(k, v),
      removeItem: async (k: string) => void mem.delete(k),
    },
  };
});
// 스토어 빌드처럼 중계 서버 주소가 있는 상태 (무료 횟수도 센다)
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
// 저장된 캡처는 있다고 본다 (없을 때·변환 실패 때는 images.test.ts)
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class { exists = true; size = 1000; async base64() { return ''; } }, Paths: {} }));
jest.mock('expo-image-picker', () => ({}));
/**
 * 이미지 조작 흉내 — 파일 이름의 w숫자가 원본 폭. resize 를 부르면 그 폭으로 바뀐다.
 * 저장한 base64 에는 저장한 폭을 적는다 (huge 가 든 파일은 상한보다 큰 캡처)
 */
jest.mock('expo-image-manipulator', () => {
  const makeRef = (uri: string, width: number) => ({
    width,
    height: width * 2,
    release: jest.fn(),
    saveAsync: jest.fn(async () => ({
      uri,
      width,
      height: width * 2,
      base64: uri.includes('huge') ? 'A'.repeat(jest.requireActual('@/lib/coach-schema').MAX_IMAGE_BASE64_LENGTH + 4) : `QjY0${width}`,
    })),
  });
  return {
    __esModule: true,
    SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
    ImageManipulator: {
      manipulate: jest.fn((uri: string) => {
        let width = Number(/w(\d+)/.exec(uri)?.[1] ?? 0);
        const context: { resize: jest.Mock; renderAsync: jest.Mock } = {
          resize: jest.fn((size: { width: number }) => {
            width = size.width;
            return context;
          }),
          renderAsync: jest.fn(async () => makeRef(uri, width)),
        };
        return context;
      }),
    },
  };
});

const MIND: MindReading = {
  headline: '바빴을 가능성이 커요',
  innerVoice: '답장해야 하는데',
  possibilities: [
    { label: '진짜 바빴음', percent: 60, reason: '' },
    { label: '고민 중', percent: 40, reason: '' },
  ],
  advice: '',
  sampleReply: '',
};
const ANALYSIS: CoachAnalysis = { summary: 's', temperature: 'warm', interestScore: 60, insights: [], replies: [], nextStep: '', warnings: [] };
let mindReplies = 0;
/** 중계 서버 흉내 — 속마음은 부를 때마다 조금 다른 결과 */
const fetchMock = jest.fn(async (_url: string, init?: { body?: string; signal?: AbortSignal }) => {
  const body = JSON.parse(init?.body ?? '{}') as { mode?: string };
  mindReplies += 1;
  const json =
    body.mode === 'mind'
      ? { mode: 'mind', result: { ...MIND, headline: `${MIND.headline} #${mindReplies}` } }
      : { analysis: ANALYSIS };
  return { ok: true, status: 200, json: async () => json } as unknown as Response;
});
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const ask = jest.fn<Promise<boolean>, [AiRoute]>();
const SITUATION = '남자가 "뭐해?"라고만 보내고 2시간째 답이 없어요.';

/** 띄운 훅들 — 테스트가 끝나면 내린다 (저장소가 바뀔 때 지난 테스트의 훅이 다시 그려지지 않게) */
const mounted: ReactTestRenderer[] = [];

/** 훅을 화면 없이 띄워 최신 값을 읽는다 */
function mountHook<T>(hook: () => T): () => T {
  const ref: { current: T | null } = { current: null };
  function Probe() {
    ref.current = hook();
    return null;
  }
  act(() => {
    mounted.push(create(<Probe />));
  });
  return () => ref.current as T;
}

beforeAll(() => {
  // 요청마다 거는 90초 시간 제한 타이머가 테스트 뒤에 남지 않도록 가짜 타이머로 (프로미스·setImmediate 는 진짜 그대로)
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  fetchMock.mockClear();
  mindReplies = 0;
  ask.mockReset();
  ask.mockResolvedValue(true);
  setAiConsentPrompter(ask);
  useAppStore.getState().resetAll();
  // 무료 횟수는 「모든 데이터 삭제」로 지워지지 않아서 테스트마다 처음 상태로 + 넉넉한 횟수권
  // 「처음 5분 무제한」 A/B 는 처음 설치 때 무작위라, 고정하지 않으면 가끔 무제한(Infinity)으로 판정돼 횟수 검사가 흔들린다
  useAppStore.setState({ hydrated: true, usage: EMPTY_USAGE, wallet: { ...EMPTY_WALLET, credits: 10 }, introArm: 'off', introStartedAt: null });
  useAppStore.getState().setUser({ name: '하늘', gender: 'female', age: 26, mbti: 'ENFP', style: [], defaultTone: 'natural', createdAt: 0 });
});
afterEach(() => {
  act(() => {
    for (const tree of mounted.splice(0)) tree.unmount();
  });
  jest.clearAllTimers();
});

describe('속마음 풀이 재사용', () => {
  const open = (situation = SITUATION, perspective: Gender = 'male') => mountHook(() => useMindReading(situation, perspective));
  const askOnce = async (hook: ReturnType<typeof open>, force = false) => {
    let outcome: unknown;
    await act(async () => {
      outcome = await hook().ask(force);
    });
    return outcome;
  };

  it('같은 카드를 다시 열면 AI 를 부르지 않고 저장된 풀이를 보여 준다 (횟수 그대로)', async () => {
    const left = currentQuota().remaining;
    const first = open();
    expect(await askOnce(first)).toBe('fresh');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(currentQuota().remaining).toBe(left - 1);

    const again = open();
    expect(await askOnce(again)).toBe('reused');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(currentQuota().remaining).toBe(left - 1);
    expect(again().reused).toBe(true);
    expect(again().reading?.headline).toBe(`${MIND.headline} #1`);
    // 「최근에 본 속마음」에는 한 번만
    expect(useAppStore.getState().mindHistory).toHaveLength(1);
  });

  it('아무것도 보내지 않으니 AI 분석 동의를 철회했어도 저장된 풀이는 그대로 보인다', async () => {
    await askOnce(open());
    withdrawAiConsent();
    ask.mockClear();
    expect(await askOnce(open())).toBe('reused');
    expect(ask).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('대상 성별·상황·내 프로필(성별·나이·MBTI)이 다르면 새로 푼다', async () => {
    await askOnce(open());
    await askOnce(open(SITUATION, 'female'));
    await askOnce(open('여자가 답장을 다음 날 아침에야 보냈어요.'));
    act(() => {
      useAppStore.getState().updateUser({ mbti: 'INTJ' });
    });
    await askOnce(open());
    expect(fetchMock).toHaveBeenCalledTimes(4);
    // 프로필 이름처럼 AI 에 보내지 않는 값은 키에 들어가지 않는다
    act(() => {
      useAppStore.getState().updateUser({ name: '다른 별명' });
    });
    expect(await askOnce(open())).toBe('reused');
  });

  it('「다시 풀이」는 저장된 풀이를 건너뛰고 새로 부르고(1회 차감), 그 결과로 바꿔 둔다', async () => {
    const left = currentQuota().remaining;
    await askOnce(open());
    const hook = open();
    expect(await askOnce(hook)).toBe('reused');
    expect(currentQuota().remaining).toBe(left - 1);
    expect(await askOnce(hook, true)).toBe('fresh');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(currentQuota().remaining).toBe(left - 2);
    expect(hook().reused).toBe(false);
    expect(hook().reading?.headline).toBe(`${MIND.headline} #2`);
    // 다음에 열면 새 풀이가 나온다
    const later = open();
    await askOnce(later);
    expect(later().reading?.headline).toBe(`${MIND.headline} #2`);
    expect(useAppStore.getState().mindHistory).toHaveLength(1);
  });

  it('「다시 풀이」를 빠르게 두 번 누르면 앞 요청만 끊기고, 뒤 요청이 끝날 때까지 「풀이 중」이 이어진다', async () => {
    const hook = open();
    await askOnce(hook);
    // 이번엔 응답을 붙잡아 둔다 — 앞 요청은 끊길 때까지, 뒤 요청은 release() 할 때까지
    fetchMock.mockImplementationOnce((_url, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
    let release = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve({ ok: true, status: 200, json: async () => ({ mode: 'mind', result: { ...MIND, headline: '두 번째 풀이' } }) } as unknown as Response);
        }),
    );
    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    await act(async () => {
      first = hook().ask(true);
      // 앞 요청이 실제로 나간 뒤에 한 번 더 누른다
      while (fetchMock.mock.calls.length < 2) await flush();
      second = hook().ask(true);
      await first;
    });
    await expect(first).resolves.toBe('failed');
    // 앞 요청이 끝나며 busy 를 끄면 「다시 풀이」 버튼과 예전 풀이가 다시 떠서 또 누를 수 있게 된다
    expect(hook().busy).toBe(true);
    await act(async () => {
      while (fetchMock.mock.calls.length < 3) await flush();
      release();
      await second;
    });
    await expect(second).resolves.toBe('fresh');
    expect(hook().busy).toBe(false);
    expect(hook().reading?.headline).toBe('두 번째 풀이');
  });

  it('저장된 풀이는 30일이 지나면 쓰지 않고, 60개까지만 둔다', () => {
    const now = Date.now();
    const s = useAppStore.getState();
    const key = mindCacheKey({ situation: SITUATION, perspective: 'male', user: { gender: 'female', age: 26, mbti: 'ENFP' } });
    s.putCachedMind(key, MIND);
    expect(useAppStore.getState().getCachedMind(key)).toEqual(MIND);
    jest.setSystemTime(Date.now() + 31 * 24 * 60 * 60 * 1000);
    expect(useAppStore.getState().getCachedMind(key)).toBeNull();
    for (let i = 0; i < 70; i++) s.putCachedMind(`k${i}`, MIND);
    expect(Object.keys(useAppStore.getState().mindCache)).toHaveLength(60);
    // 기기에 저장되고, 「모든 데이터 삭제」면 지워진다
    const saved = useAppStore.persist.getOptions().partialize?.(useAppStore.getState()) as { mindCache?: object };
    expect(Object.keys(saved.mindCache ?? {})).toHaveLength(60);
    s.resetAll();
    expect(useAppStore.getState().mindCache).toEqual({});
    jest.setSystemTime(now);
  });
});

describe('캡처 인코딩은 작은 캡처를 키우지 않는다', () => {
  const manipulate = () => jest.requireMock('expo-image-manipulator').ImageManipulator.manipulate as jest.Mock;
  const lastContext = () => {
    const results = manipulate().mock.results;
    return results[results.length - 1].value as { resize: jest.Mock; renderAsync: jest.Mock };
  };

  it('800px 보다 넓을 때만 800px 로 줄인다', () => {
    expect(modelResizeWidth(1080)).toBe(800);
    expect(modelResizeWidth(801)).toBe(800);
    expect(modelResizeWidth(800)).toBeNull();
    expect(modelResizeWidth(720)).toBeNull();
    expect(modelResizeWidth(0)).toBeNull();
  });

  it('폭을 알면: 넓으면 줄이고, 좁으면 그대로 (JPEG 0.75)', async () => {
    await expect(encodeForModel('file:///w1080.jpg', 1080)).resolves.toEqual({ base64: 'QjY0800', mediaType: 'image/jpeg' });
    expect(lastContext().resize).toHaveBeenCalledWith({ width: 800 });
    await expect(encodeForModel('file:///w720.jpg', 720)).resolves.toEqual({ base64: 'QjY0720', mediaType: 'image/jpeg' });
    expect(lastContext().resize).not.toHaveBeenCalled();
    const saved = (await lastContext().renderAsync.mock.results[0].value) as { saveAsync: jest.Mock; release: jest.Mock };
    expect(saved.saveAsync).toHaveBeenCalledWith({ format: 'jpeg', compress: 0.75, base64: true });
    expect(saved.release).toHaveBeenCalled();
  });

  it('폭을 모르면(다시 시도·다른 답장) 읽어서 재고, 좁은 캡처는 키우지 않는다', async () => {
    await expect(encodeForModel('file:///w600.jpg', 0)).resolves.toEqual({ base64: 'QjY0600', mediaType: 'image/jpeg' });
    expect(lastContext().resize).not.toHaveBeenCalled();
    expect(lastContext().renderAsync).toHaveBeenCalledTimes(1);
    await expect(encodeForModel('file:///w1440.jpg')).resolves.toEqual({ base64: 'QjY0800', mediaType: 'image/jpeg' });
    expect(lastContext().resize).toHaveBeenCalledWith({ width: 800 });
    // 재려고 읽은 원본도 놓아 준다
    const measured = (await lastContext().renderAsync.mock.results[0].value) as { release: jest.Mock };
    expect(measured.release).toHaveBeenCalled();
  });

  it('폭을 잰 뒤 축소가 실패해도 읽어 둔 원본을 해제한다', async () => {
    const measured = { width: 1080, release: jest.fn() };
    const context = { resize: jest.fn(), renderAsync: jest.fn().mockResolvedValueOnce(measured).mockRejectedValueOnce(new Error('축소 실패')) };
    context.resize.mockReturnValue(context);
    manipulate().mockReturnValueOnce(context);
    // 변환이 실패하면 원본을 보내 보고, 그것도 안 되면 「다른 캡처로 다시 올려 주세요」 안내로 바꾼다
    await expect(encodeForModel('file:///w1080.jpg')).rejects.toThrow(IMAGE_UNREADABLE_MESSAGE);
    expect(measured.release).toHaveBeenCalledTimes(1);
  });
});

describe('캡처가 너무 크면', () => {
  it('앱은 보내지 않고 서버(413)와 같은 안내를 보여 준다', async () => {
    const huge = { base64: 'A'.repeat(MAX_IMAGE_BASE64_LENGTH + 4), mediaType: 'image/jpeg' as const };
    const error = await requestCoaching({ crush: { name: '민지', gender: 'female', relationship: 'talking', style: [], notes: '' }, user: { name: '', gender: 'male', style: [] }, tone: 'natural', image: huge }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CoachError);
    expect(error).toEqual(expect.objectContaining({ code: 'too_large', message: IMAGE_TOO_LARGE_MESSAGE }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('채팅: 캡처는 남고 안내만 보이며, 횟수는 그대로', async () => {
    const crushId = useAppStore.getState().quickStart();
    const before = useAppStore.getState().usage;
    const coach = mountHook(useCoach);
    await act(async () => {
      await coach().send({ crushId, image: { uri: 'file:///huge-w1080.jpg', width: 1080, height: 4000 }, text: '', tone: 'natural' });
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAppStore.getState().usage).toEqual(before);
    const [mine, reply] = useAppStore.getState().messages[crushId];
    expect(mine).toEqual(expect.objectContaining({ role: 'user', imageUri: 'file:///huge-w1080.jpg' }));
    expect(reply).toEqual(expect.objectContaining({ role: 'coach', pending: false, error: IMAGE_TOO_LARGE_MESSAGE, text: 'too_large' }));
  });

  it('형식이 틀린 요청도 날것의 검사 오류 대신 짧은 안내로', async () => {
    const error = await requestCoaching({ crush: { name: '민지', gender: 'female', relationship: 'talking', style: [], notes: '' }, user: { name: '', gender: 'male', style: [] }, tone: 'angry' as never }).catch((e: unknown) => e);
    expect(error).toEqual(expect.objectContaining({ code: 'parse', message: '요청 형식이 올바르지 않아요.' }));
  });
});

describe('늦은 응답과 삭제·철회', () => {
  it.each([
    ['google', 'anthropic', '공통'],
    ['anthropic', 'google', '공통'],
    ['google', 'anthropic', '코칭'],
    ['anthropic', 'google', '코칭'],
  ] as const)('%s에서 %s로 새로 동의한 %s 요청은 정상 진행한다', async (from, to, feature) => {
    useAppStore.getState().setAiConsent(from);
    const route: AiRoute = { provider: to, via: 'direct' };
    const routeSpy = jest.spyOn(coachClient, 'aiRouteOf').mockReturnValue(route);
    const consentSpy = jest.spyOn(coachClient, 'requireAiConsent').mockImplementation(async () => {
      if (!(await ensureAiConsent(route))) throw new CoachError('동의가 필요해요.', 'consent');
    });
    const coachSpy = jest.spyOn(coachClient, 'requestCoaching').mockResolvedValue(ANALYSIS);
    const left = currentQuota().remaining;
    try {
      if (feature === '코칭') {
        const crushId = useAppStore.getState().quickStart();
        const hook = mountHook(useCoach);
        await act(async () => {
          expect(await hook().send({ crushId, image: null, text: '답장 부탁해', tone: 'natural' })).toBe('sent');
        });
        expect(coachSpy).toHaveBeenCalledTimes(1);
      } else {
        const hook = mountHook(useAiAction);
        const call = jest.fn(async () => MIND);
        await act(async () => { expect(await hook().run('mind', call, { reason: 'mind' })).toBe(MIND); });
        expect(call).toHaveBeenCalledTimes(1);
      }
      expect(ask).toHaveBeenCalledWith(route);
      expect(useAppStore.getState().aiConsentProvider).toBe(to);
      expect(currentQuota().remaining).toBe(left - 1);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      routeSpy.mockRestore();
      consentSpy.mockRestore();
      coachSpy.mockRestore();
    }
  });

  it.each(['google', 'anthropic'] as AiProvider[])('%s 전송 동의를 확정한 뒤 회사가 달라지면 취소한다', (provider) => {
    useAppStore.getState().setAiConsent(provider);
    const request = beginAiRequest();
    request.confirmConsent(provider);
    useAppStore.getState().setAiConsent(provider === 'google' ? 'anthropic' : 'google');
    expect(request.controller.signal.aborted).toBe(true);
    expect(request.active()).toBe(false);
    request.finish();
  });

  it('상담방을 지우면 분석 재사용 사본을 비우고 다른 방 원본 대화는 보존한다', () => {
    const state = useAppStore.getState();
    const crushId = state.quickStart();
    const other = state.addCrush({ name: '다른 상대', gender: 'other', relationship: 'talking', style: [], notes: '' });
    const original = state.addMessage({ crushId: other.id, role: 'coach', analysis: ANALYSIS });
    const otherBefore = useAppStore.getState().crushes[other.id];
    state.putCachedAnalysis('삭제할 방의 해시', ANALYSIS);
    state.putCachedAnalysis('다른 방의 해시', ANALYSIS);
    state.removeCrush(crushId);
    const current = useAppStore.getState();
    expect(current.analysisCache).toEqual({});
    expect(current.crushes).not.toHaveProperty(crushId);
    expect(current.messages).not.toHaveProperty(crushId);
    expect(current.crushes[other.id]).toEqual(otherBefore);
    expect(current.messages[other.id]).toEqual([original]);
    const persisted = useAppStore.persist.getOptions().partialize!(current) as { analysisCache: unknown };
    expect(persisted.analysisCache).toEqual({});
  });

  function deferResponse(json: unknown) {
    let release!: () => void;
    let signal: AbortSignal | undefined;
    // 취소 신호를 무시하는 전송 흉내: 늦게 성공해도 앱이 결과를 버리는지 확인한다.
    fetchMock.mockImplementationOnce((_url, init) => {
      signal = init?.signal;
      return new Promise<Response>((resolve) => {
        release = () => resolve({ ok: true, status: 200, json: async () => json } as Response);
      });
    });
    return { release: () => release(), signal: () => signal };
  }

  it.each(['전체 삭제', '동의 철회', '화면 종료'])('%s 뒤 도착한 속마음은 캐시·기록·횟수에 반영하지 않는다', async (action) => {
    const delayed = deferResponse({ mode: 'mind', result: MIND });
    const hook = mountHook(() => useMindReading(SITUATION, 'male'));
    const left = currentQuota().remaining;
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = hook().ask(true);
      await flush();
    });
    expect(delayed.signal()?.aborted).toBe(false);
    act(() => {
      if (action === '전체 삭제') useAppStore.getState().resetAll();
      else if (action === '동의 철회') withdrawAiConsent();
      else mounted.pop()!.unmount();
    });
    expect(delayed.signal()?.aborted).toBe(true);
    await act(async () => { delayed.release(); await pending; });
    expect(useAppStore.getState().mindCache).toEqual({});
    expect(useAppStore.getState().mindHistory).toEqual([]);
    expect(currentQuota().remaining).toBe(left);
  });

  it('동의 시트를 기다리다 전체 삭제하면 늦은 동의로 분석을 보내거나 동의를 복원하지 않는다', async () => {
    let agree!: (answer: boolean) => void;
    ask.mockImplementationOnce(() => new Promise<boolean>((resolve) => { agree = resolve; }));
    const hook = mountHook(() => useMindReading(SITUATION, 'male'));
    let pending!: Promise<unknown>;
    await act(async () => { pending = hook().ask(true); await flush(); });
    act(() => { useAppStore.getState().resetAll(); });
    await act(async () => { agree(true); await pending; });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAppStore.getState().aiConsent).toBeNull();
    expect(useAppStore.getState().mindCache).toEqual({});
  });

  it.each(['전체 삭제', '동의 철회', '비밀 상담 종료'])('%s 뒤 도착한 코칭은 대화·캐시를 다시 남기지 않는다', async (action) => {
    const crushId = action === '비밀 상담 종료' ? useAppStore.getState().createSecretChat() : useAppStore.getState().quickStart();
    const delayed = deferResponse({ analysis: ANALYSIS });
    const hook = mountHook(useCoach);
    const left = currentQuota().remaining;
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = hook().send({ crushId, image: null, text: '답장을 알려줘', tone: 'natural' });
      await flush();
    });
    act(() => {
      if (action === '전체 삭제') useAppStore.getState().resetAll();
      else if (action === '동의 철회') withdrawAiConsent();
      else useAppStore.getState().removeCrush(crushId);
    });
    expect(delayed.signal()?.aborted).toBe(true);
    await act(async () => { delayed.release(); await pending; });
    expect(useAppStore.getState().analysisCache).toEqual({});
    expect((useAppStore.getState().messages[crushId] ?? []).some((m) => m.analysis)).toBe(false);
    expect(currentQuota().remaining).toBe(left);
  });

  it('비밀 상담 성공은 캐시나 기기 식별자를 남기지 않고, 직접 고른 기본 톤·이모지도 서버에 알린다', async () => {
    const crushId = useAppStore.getState().createSecretChat();
    const hook = mountHook(useCoach);
    await act(async () => {
      await hook().send({ crushId, image: null, text: '답장을 알려줘', tone: 'natural', emoji: 'on', toneChosen: true, emojiChosen: true });
    });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual(expect.objectContaining({ toneChosen: true, emojiChosen: true }));
    expect(init.headers).not.toHaveProperty('x-device-id');
    expect(useAppStore.getState().analysisCache).toEqual({});
    const persisted = useAppStore.persist.getOptions().partialize!(useAppStore.getState()) as { crushes: Record<string, unknown>; messages: Record<string, unknown> };
    expect(persisted.crushes).not.toHaveProperty(crushId);
    expect(persisted.messages).not.toHaveProperty(crushId);
  });
});
