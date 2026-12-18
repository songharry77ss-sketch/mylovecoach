/**
 * 연결이 끊겨 서버 요청이 실패하면 앱이 알아서 다시 보낸다 (2026-12-18).
 * 12-04~18 「네트워크 연결을 확인해주세요」 10건이 모두 답을 기다리는 사이 끊겼다가 사용자가 직접 다시 눌러 성공했다.
 */
import { AppState } from 'react-native';

import { setAiConsentPrompter } from '@/lib/ai-consent';
import { CoachError, NETWORK_RETRIES, requestAi } from '@/lib/coach-client';
import { useAppStore } from '@/store/app-store';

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
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
const tracked: { name: string; props?: Record<string, unknown> }[] = [];
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (name: string, props?: Record<string, unknown>) => tracked.push({ name, props }),
}));

const mindInput = { situation: '남자가 "뭐해?"라고만 보내고 2시간째 답이 없어요.', perspective: 'male' as const, user: { gender: 'female' as const, age: 26 } };
const mindResult = {
  mode: 'mind',
  result: {
    headline: '관심은 있지만 바빠요',
    innerVoice: '답 길게 하고 싶은데 지금은 정신없네',
    possibilities: [
      { label: '진짜 바빴음', percent: 70, reason: '먼저 연락했어요' },
      { label: '고민 중', percent: 30, reason: '답이 짧아요' },
    ],
    advice: '가볍게 답해 보세요',
    sampleReply: '나 지금 쉬는 중! 너는?',
  },
};
const ok = () => ({ ok: true, status: 200, json: async () => mindResult }) as unknown as Response;

let fetchMock: jest.Mock;
let appState: string;
let listeners: ((s: string) => void)[];

beforeEach(() => {
  jest.useFakeTimers();
  tracked.length = 0;
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  setAiConsentPrompter(async () => true);
  useAppStore.setState({ aiConsent: true, aiConsentProvider: 'relay2' } as never);
  appState = 'active';
  listeners = [];
  Object.defineProperty(AppState, 'currentState', { get: () => appState, configurable: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (s: string) => void) => {
    listeners.push(fn);
    return { remove: () => (listeners = listeners.filter((l) => l !== fn)) };
  }) as never);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** 앱이 fetch 를 n 번 부를 때까지 약속만 돌린다 (타이머는 그대로) */
async function untilCalled(n: number) {
  for (let i = 0; i < 100 && fetchMock.mock.calls.length < n; i++) await Promise.resolve();
}

/** 기다리는 타이머·약속을 끝까지 돌린다 */
async function settle() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
    jest.advanceTimersByTime(3000);
  }
}

describe('연결 끊김 자동 다시 보내기', () => {
  it('한 번 끊겨도 알아서 다시 보내 답을 받는다', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(ok());
    const p = requestAi('mind', mindInput);
    await settle();
    await expect(p).resolves.toMatchObject({ headline: '관심은 있지만 바빠요' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 다시 보낼 때도 같은 내용
    expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body);
    expect(tracked.find((t) => t.name === 'ai_net_retry')?.props).toMatchObject({ feature: 'mind', attempt: 1, away: false });
  });

  it('다른 앱에 가 있으면 돌아올 때까지 기다렸다가 다시 보낸다', async () => {
    appState = 'background';
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(ok());
    const p = requestAi('mind', mindInput);
    await settle();
    // 아직 뒤에 있으니 다시 보내지 않았다
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(tracked.find((t) => t.name === 'ai_net_retry')?.props).toMatchObject({ away: true });
    appState = 'active';
    listeners.forEach((l) => l('active'));
    await settle();
    await expect(p).resolves.toMatchObject({ headline: '관심은 있지만 바빠요' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it(`${NETWORK_RETRIES}번 다시 보내도 끊기면 그때 네트워크 오류를 알린다`, async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const p = requestAi('mind', mindInput);
    const done = expect(p).rejects.toMatchObject({ code: 'network' });
    await settle();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(1 + NETWORK_RETRIES);
  });

  it('앱을 떠나지 않고 90초를 다 기다렸으면(서버가 너무 느림) 다시 보내지 않는다', async () => {
    fetchMock.mockImplementationOnce((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))));
    const p = requestAi('mind', mindInput);
    const done = expect(p).rejects.toMatchObject({ code: 'network' });
    await untilCalled(1);
    jest.advanceTimersByTime(90_000);
    await settle();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('기다리는 동안 앱을 떠났다 오면 시간이 다 된 것처럼 보여도 다시 보낸다 (아이폰은 뒤에서 타이머가 멈췄다 한꺼번에 울림)', async () => {
    fetchMock
      .mockImplementationOnce((_url: string, init: { signal: AbortSignal }) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))))
      .mockResolvedValueOnce(ok());
    const p = requestAi('mind', mindInput);
    await untilCalled(1);
    appState = 'background';
    listeners.forEach((l) => l('background'));
    appState = 'active';
    listeners.forEach((l) => l('active'));
    jest.advanceTimersByTime(90_000);
    await settle();
    await expect(p).resolves.toMatchObject({ headline: '관심은 있지만 바빠요' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('사용자가 취소하면 다시 보내지 않는다', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    });
    const p = requestAi('mind', mindInput, { signal: controller.signal });
    const done = expect(p).rejects.toBeInstanceOf(CoachError);
    await settle();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('서버가 답한 오류(5xx)는 다시 보내지 않는다 — 서버 쪽 재시도·예비 AI 가 이미 맡는다', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ error: 'AI 서버와 통신하지 못했어요.' }) } as unknown as Response);
    const p = requestAi('mind', mindInput);
    const done = expect(p).rejects.toMatchObject({ code: 'server' });
    await settle();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
