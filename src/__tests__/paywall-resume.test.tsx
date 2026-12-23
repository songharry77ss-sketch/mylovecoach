/**
 * 결제 루프 — 무료 횟수가 없어 막힌 동작을 결제·가입 뒤 한 번 이어서 실행한다.
 * 1) useResumeAfterPaywall: 횟수가 0 → 생기는 순간 한 번만, 30분이 지났거나 잊으면 실행하지 않음
 * 2) 연애 연습 화면: 막혀서 결제 화면으로 간 뒤 횟수권이 들어오면, 입력해 둔 말을 다시 누르지 않아도 보낸다
 */
import { act } from 'react';
import { Text, TextInput } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import PracticeSessionScreen from '@/app/practice/[id]';
import { CLOSE_GRACE_MS, hasPendingResume, paywallClosed, paywallOpened, resetResumeSlot, RESUME_WINDOW_MS, useResumeAfterPaywall } from '@/hooks/use-resume-after-paywall';
import { dayKey, EMPTY_WALLET } from '@/lib/billing/quota';
import type { PracticePersona } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

jest.setTimeout(30_000);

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
// 스토어 빌드처럼 중계 서버가 있는 상태 — 무료 횟수 제한이 걸린다
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: 'app-token', supportEmail: '', privacyUrl: 'https://coach.test/privacy.html', termsUrl: '' },
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
// 보내기 구슬(입력창)이 움직임 줄이기 설정을 읽는다 — 테스트 흉내에는 없어 「줄이지 않음」으로
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => false }));
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { createElement, Fragment } = jest.requireActual('react');
  return {
    Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => createElement(Fragment, null, options?.headerRight?.() ?? null) },
    useLocalSearchParams: () => ({ id: 'pr_resume' }),
    useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  };
});
jest.mock('@/components/ui/button', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return {
    Button: ({ title, onPress, disabled, loading }: { title: string; onPress?: () => void; disabled?: boolean; loading?: boolean }) =>
      createElement(RNText, { accessibilityRole: 'button', accessibilityState: { disabled: Boolean(disabled || loading) }, onPress: disabled || loading ? undefined : onPress }, title),
  };
});
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), trackScreen: jest.fn(), flushAnalytics: jest.fn() }));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

const PERSONA: PracticePersona = {
  id: 'blind',
  name: '민지',
  emoji: '🙂',
  gender: 'female',
  age: 28,
  mbti: 'ENFP',
  job: '마케터',
  style: [],
  relationship: 'blind_date',
  scenario: '소개팅 다음 날',
  opener: '어제 잘 들어갔어요?',
  speech: 'polite',
  difficulty: 2,
  hint: '질문으로 이어 가기',
  color: '#FFD6E0',
};

type FakeResponse = { ok: boolean; status: number; json: () => Promise<unknown> };
const fetchMock = jest.fn(
  async (_url: string, _init?: { body?: string }): Promise<FakeResponse> => ({
    ok: true,
    status: 200,
    json: async () => ({ result: { replies: ['좋아요 ㅎㅎ'], heatDelta: 3, mood: '😊', feedback: '좋은 질문', better: '', ended: false } }),
  }),
);

/** 무료 체험·오늘 충전을 다 쓴 상태 */
const exhausted = () => ({ total: 99, day: dayKey(Date.now()), dayCount: 99 });

beforeAll(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
  global.fetch = fetchMock as unknown as typeof fetch;
  for (let i = 0; i < 50 && !useAppStore.persist.hasHydrated(); i += 1) await act(flush);
});
afterEach(() => jest.clearAllTimers());
afterAll(() => jest.useRealTimers());

describe('useResumeAfterPaywall', () => {
  let resume: ReturnType<typeof useResumeAfterPaywall> | null = null;
  function Probe() {
    resume = useResumeAfterPaywall('test');
    return null;
  }

  beforeEach(() => {
    resetResumeSlot();
    useAppStore.setState({ usage: exhausted(), wallet: EMPTY_WALLET, premium: null, team: null });
  });

  it('결제 화면이 닫힌 뒤에는 잠깐만 이어 준다 — 결제 없이 닫고 한참 뒤(자정 충전 등) 횟수가 생기면 보내지 않음', async () => {
    let tree: ReactTestRenderer | null = null;
    await act(async () => {
      tree = create(<Probe />);
    });
    const late = jest.fn();
    act(() => resume?.remember(late));
    const now = Date.now();
    paywallClosed(now);
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + CLOSE_GRACE_MS + 1000);
    await act(async () => useAppStore.setState({ usage: { total: 99, day: '', dayCount: 0 } }));
    spy.mockRestore();
    expect(late).not.toHaveBeenCalled();

    // 닫힌 직후(가입 보너스가 조금 늦게 들어옴)에는 이어 준다
    await act(async () => useAppStore.setState({ usage: exhausted(), wallet: EMPTY_WALLET }));
    const soon = jest.fn();
    act(() => resume?.remember(soon));
    paywallClosed(Date.now());
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, bonus: 3 } }));
    expect(soon).toHaveBeenCalledTimes(1);
    act(() => (tree as unknown as ReactTestRenderer).unmount());
  });

  it('시트가 「다른 이용권」에서 결제 화면으로 바뀌어도 이어 간다 — 어느 쪽이 먼저 닫히고 열리든. 나중에 다시 연 결제 화면은 옛 요청을 되살리지 않는다', async () => {
    const T0 = Date.now();
    let now = T0;
    const spy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    let tree: ReactTestRenderer | null = null;
    await act(async () => {
      tree = create(<Probe />);
    });
    const buyLater = async (run: jest.Mock) => {
      now += 60_000;
      await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } }));
      const calls = run.mock.calls.length;
      await act(async () => useAppStore.setState({ usage: exhausted(), wallet: EMPTY_WALLET }));
      resetResumeSlot();
      return calls;
    };

    // 시트가 먼저 닫히고 0.3초 뒤 결제 화면이 열린다
    const closedFirst = jest.fn();
    act(() => resume?.remember(closedFirst));
    paywallOpened();
    paywallClosed();
    now += 300;
    expect(hasPendingResume()).toBe(true);
    paywallOpened();
    expect(await buyLater(closedFirst)).toBe(1);

    // 결제 화면이 먼저 열리고 시트가 닫힌다
    const openedFirst = jest.fn();
    act(() => resume?.remember(openedFirst));
    paywallOpened();
    paywallOpened();
    paywallClosed();
    expect(await buyLater(openedFirst)).toBe(1);

    // 결제 없이 닫고, 한참 뒤 마이에서 결제 화면을 다시 열어 샀다
    const old = jest.fn();
    act(() => resume?.remember(old));
    paywallOpened();
    paywallClosed();
    now += 5000;
    expect(hasPendingResume()).toBe(false);
    paywallOpened();
    expect(await buyLater(old)).toBe(0);
    spy.mockRestore();
    act(() => (tree as unknown as ReactTestRenderer).unmount());
  });

  it('여러 화면이 막혀도 마지막에 막힌 것 하나만, 사라진 화면의 것은 실행하지 않는다', async () => {
    let first: ReturnType<typeof useResumeAfterPaywall> | null = null;
    let second: ReturnType<typeof useResumeAfterPaywall> | null = null;
    function A() {
      first = useResumeAfterPaywall('a');
      return null;
    }
    function B() {
      second = useResumeAfterPaywall('b');
      return null;
    }
    let tree: ReactTestRenderer | null = null;
    await act(async () => {
      tree = create(
        <>
          <A />
          <B />
        </>,
      );
    });
    const runA = jest.fn();
    const runB = jest.fn();
    act(() => first?.remember(runA));
    act(() => second?.remember(runB));
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } }));
    expect(runA).not.toHaveBeenCalled();
    expect(runB).toHaveBeenCalledTimes(1);
    act(() => (tree as unknown as ReactTestRenderer).unmount());

    // 기억한 화면이 사라지면 버린다
    let only: ReturnType<typeof useResumeAfterPaywall> | null = null;
    function C() {
      only = useResumeAfterPaywall('c');
      return null;
    }
    function Other() {
      useResumeAfterPaywall('other');
      return null;
    }
    await act(async () => useAppStore.setState({ wallet: EMPTY_WALLET }));
    let c: ReactTestRenderer | null = null;
    let other: ReactTestRenderer | null = null;
    await act(async () => {
      c = create(<C />);
      other = create(<Other />);
    });
    const gone = jest.fn();
    act(() => only?.remember(gone));
    act(() => (c as unknown as ReactTestRenderer).unmount());
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } }));
    expect(gone).not.toHaveBeenCalled();
    act(() => (other as unknown as ReactTestRenderer).unmount());
  });

  it('횟수가 생기는 순간 기억한 동작을 한 번만 실행한다', async () => {
    let tree: ReactTestRenderer | null = null;
    await act(async () => {
      tree = create(<Probe />);
    });
    const run = jest.fn();
    act(() => resume?.remember(run));
    expect(run).not.toHaveBeenCalled();
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } }));
    expect(run).toHaveBeenCalledTimes(1);
    // 횟수가 또 바뀌어도 다시 실행하지 않는다
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 9 } }));
    expect(run).toHaveBeenCalledTimes(1);
    act(() => (tree as unknown as ReactTestRenderer).unmount());
  });

  it('잊었거나 30분이 지났으면 실행하지 않는다', async () => {
    let tree: ReactTestRenderer | null = null;
    await act(async () => {
      tree = create(<Probe />);
    });
    const forgotten = jest.fn();
    act(() => resume?.remember(forgotten));
    act(() => resume?.forget());
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } }));
    expect(forgotten).not.toHaveBeenCalled();

    await act(async () => useAppStore.setState({ wallet: EMPTY_WALLET }));
    const stale = jest.fn();
    act(() => resume?.remember(stale));
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + RESUME_WINDOW_MS + 1000);
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } }));
    spy.mockRestore();
    expect(stale).not.toHaveBeenCalled();
    act(() => (tree as unknown as ReactTestRenderer).unmount());
  });
});

describe('연애 연습 화면 — 결제 뒤 이어 보내기', () => {
  it('막혀서 결제 화면으로 간 뒤 횟수권이 들어오면 입력해 둔 말을 보낸다', async () => {
    fetchMock.mockClear();
    mockPush.mockClear();
    useAppStore.setState({
      user: { name: '지훈', gender: 'male', style: [], defaultTone: 'natural', createdAt: 0 },
      aiConsent: true,
      aiConsentProvider: 'relay2',
      aiConsentAt: 1,
      usage: exhausted(),
      wallet: EMPTY_WALLET,
      premium: null,
      team: null,
      practice: { pr_resume: { id: 'pr_resume', persona: PERSONA, turns: [{ id: 't0', role: 'them', text: PERSONA.opener, at: 0 }], heat: 20, mood: '🙂', startedAt: 0, updatedAt: 0, charged: false } },
    });
    let tree: ReactTestRenderer | null = null;
    await act(async () => {
      tree = create(
        <SafeAreaProvider initialMetrics={METRICS}>
          <PracticeSessionScreen />
        </SafeAreaProvider>,
      );
      await flush();
    });
    const screen = tree as unknown as ReactTestRenderer;
    // 0회일 때는 「1회를 써요」가 아니라 다 썼다고 먼저 알린다 (예전엔 0회에도 「코칭 1회가 차감돼요」였다)
    const notes = screen.root.findAllByType(Text).map((t) => [t.props.children].flat().join(''));
    expect(notes).toContain('무료 횟수를 다 썼어요 · 이용권이 있으면 바로 시작돼요');
    expect(notes.some((n) => n.includes('1회를 써요') || n.includes('차감'))).toBe(false);
    act(() => screen.root.findByType(TextInput).props.onChangeText('네 잘 들어갔어요!'));
    const send = screen.root.findAll((n) => n.props.accessibilityLabel === '보내기' && typeof n.props.onPress === 'function');
    await act(async () => {
      send[send.length - 1].props.onPress();
      await flush();
    });
    // 횟수가 없어 보내지 않고 결제 화면으로
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/unlock', params: { reason: 'practice' } }); // 막힌 순간의 결제 시트 (lib/billing/paywall-route)
    expect(fetchMock).not.toHaveBeenCalled();

    // 결제 화면에서 횟수권을 샀다 — 다시 누르지 않아도 보낸다
    await act(async () => {
      useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } });
      await flush();
    });
    for (let i = 0; i < 50 && fetchMock.mock.calls.length === 0; i += 1) await act(flush);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body ?? '{}') as { turns: { role: string; text: string }[] };
    expect(body.turns[body.turns.length - 1]).toEqual({ role: 'me', text: '네 잘 들어갔어요!' });
    act(() => screen.unmount());
  });
});
