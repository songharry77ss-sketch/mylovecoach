/**
 * 막힌 순간의 결제 시트 (/unlock, 1.7.0 결제 회복)
 * - 비회원: 가입하면 그 답이 무료로 열린다. 「가입 없이」를 누르면 같은 시트가 결제로 — 특가는 시작하지도, 보이지도 않는다
 * - 회원: 막혀서 값을 본 순간에만 특가 10분이 시작된다. 비회원으로 연 시트에서는 가입해 회원이 돼도 시작하지 않는다
 * - 스토어에 없는 상품은 보이지 않고, AI 가 멈춘 동안에는 팔지 않는다
 * - 결제·가입·늦은 승인으로 열 수 있게 되면 그 답(결과서)을 열고 저절로 닫힌다. 그 사이 열린 다른 화면은 닫지 않는다
 * - 결제가 진행 중이면 닫히지 않고, 승인을 기다리는 동안에는 닫았다 다시 열어도 또 팔지 않는다
 */
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import Unlock from '@/app/unlock';
import { cancelHint, HOLD_MS } from '@/components/billing/use-checkout';
import { resetResumeSlot, useResumeAfterPaywall } from '@/hooks/use-resume-after-paywall';
import { track } from '@/lib/analytics';
import { purchasePlan } from '@/lib/billing/iap';
import { PENDING_MS } from '@/lib/billing/pending';
import { dayKey, EMPTY_WALLET } from '@/lib/billing/quota';
import { SALE_WINDOW_MS } from '@/lib/billing/sale';
import { normalizeDeepReport } from '@/lib/deep-report';
import type { CoachAnalysis, Crush } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: 'https://site.test/privacy', termsUrl: 'https://site.test/terms' },
}));
const mockRouter = { canGoBack: () => true, back: jest.fn(), replace: jest.fn(), push: jest.fn() };
let mockParams: Record<string, string> = {};
let mockFocused = true;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => mockFocused,
}));
/** 뒤로 가기·쓸어내리기를 막고 있는지 */
let mockHeld = false;
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (hold: boolean) => {
    mockHeld = hold;
  },
}));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  const entering: Record<string, () => unknown> = {};
  for (const name of ['delay', 'duration', 'springify', 'damping']) entering[name] = () => entering;
  const target = (value: unknown) => value;
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, createAnimatedComponent: target },
    FadeIn: entering,
    FadeInDown: entering,
    SlideInDown: entering,
    ZoomIn: entering,
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useAnimatedStyle: (style: () => object) => style(),
    withSpring: target,
    withTiming: target,
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: Object.assign(() => null, { glyphMap: {} }) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
let mockAuth = true;
jest.mock('@/lib/supabase', () => ({
  get authAvailable() {
    return mockAuth;
  },
}));
jest.mock('@/components/fx/celebration', () => ({ useCelebrate: () => jest.fn(), CelebrationProvider: ({ children }: { children: unknown }) => children }));
const mockToast = jest.fn();
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: mockToast }) }));
jest.mock('@/lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
// 흐린 글은 그림이라 보이는 앞부분만 그린다
jest.mock('@/components/coach/veil', () => {
  const { Text } = jest.requireActual('react-native');
  return { VeiledText: ({ peek }: { peek: { show: string } }) => <Text>{peek.show}</Text>, VeiledScore: () => null };
});
/** 가입 버튼 — 시험이 가입을 끝낼 수 있게 onDone 을 붙잡아 둔다 */
let mockSignedUp: ((result: { bonus: boolean }) => void) | null = null;
jest.mock('@/components/auth/signup-card', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    SignupButtons: ({ onDone }: { onDone: (result: { bonus: boolean }) => void }) => {
      mockSignedUp = onDone;
      return <Text>가입 버튼</Text>;
    },
  };
});
jest.mock('@/lib/billing/iap', () => ({ billingSupported: true, purchasePlan: jest.fn(), restoreFromStore: jest.fn(), lastStoreProblem: () => null }));
let mockProducts: unknown[] | null = null;
jest.mock('@/hooks/use-plan-products', () => ({ usePlanProducts: () => mockProducts }));

const product = (plan: string, productId: string, price: number, extra = {}) => ({ plan, productId, displayPrice: `₩${price.toLocaleString('en-US')}`, price, currency: 'KRW', available: true, ...extra });
const DAY = product('day', 'mylovecoach.pass.day', 3900);
const DEAL = product('day', 'mylovecoach.pass.day.sale', 2900, { sale: true });
const WEEK = product('pass7', 'mylovecoach.pass.7days', 9900);
const REPORT = product('report', 'mylovecoach.report.1', 6900);
const STORE = [DAY, REPORT, WEEK, DEAL];

const HOUR = 3_600_000;
const T = new Date(2026, 11, 23, 21, 41, 0).getTime();
const ANALYSIS: CoachAnalysis = {
  summary: '관심이 식었다기보다 답을 고르는 중일 수 있어요. 가벼운 새 화제를 던져요.',
  temperature: 'neutral',
  interestScore: 58,
  insights: ['낮까지는 답이 빨랐어요.', '약속 얘기에서 멈췄어요.'],
  replies: [
    { tone: 'natural', text: '아 맞다 오빠 그 드라마 마지막 화 봤어 나 방금 봤는데 소름', why: '', successRate: 71 },
    { tone: 'witty', text: '살아 있으면 점 하나만 찍어 줘', why: '', successRate: 66 },
    { tone: 'cool', text: '나 이제 운동 가, 이따 봐', why: '', successRate: 59 },
  ],
  nextStep: '오늘 안에 답이 없으면 내일 낮에 한 번만 더 말을 걸어요.',
  warnings: [],
};
const DEEP = normalizeDeepReport({
  last: { who: 'me', quote: '이번 주 금요일 어때?', ago: '' },
  changes: [],
  evidence: [
    { kind: 'good', who: 'them', quote: '밥은 먹었어?', meaning: '먼저 안부를 물었어요.', weight: 2 },
    { kind: 'bad', who: 'them', quote: '다음에 보자', meaning: '약속을 미뤘어요.', weight: 1 },
  ],
  refusal: false,
  headline: '호감은 분명한데 먼저 다가오기를 망설이는 쪽이에요',
  confidence: 'mid',
  confidenceNote: '캡처 두 장을 봤어요.',
  feelings: '좋게 보고 있어요.',
  missed: '',
  innerVoice: '',
  warmsUp: [],
  coolsDown: [],
  stageNow: '',
  stageNext: '',
  messages: [{ when: '오늘 저녁', text: '이번 주 금요일 어때?', why: '' }],
  donts: [],
  plan: [],
  ifSilent: '',
} as never);
const MINSU: Crush = { id: 'c1', name: '민수', gender: 'male', relationship: 'talking', style: [], notes: '', createdAt: 1, updatedAt: 1, deep: { data: DEEP, at: T - 5000, basedOn: 2, opened: false } };

let now = T;
let renderer: ReactTestRenderer | undefined;
const buy = purchasePlan as jest.Mock;
const tracked = track as jest.Mock;
const events = (name: string) => tracked.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const screen = () => textOf(renderer!.root);
const rows = () => renderer!.root.findAll((n) => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function');
/** 글자가 들어간 것 중 가장 안쪽의 누를 수 있는 것 */
const button = (label: string | RegExp) => {
  const found = renderer!.root.findAll((n) => typeof n.props.onPress === 'function' && (typeof label === 'string' ? textOf(n).includes(label) : label.test(textOf(n))));
  return found[found.length - 1] as ReactTestInstance | undefined;
};
const press = async (label: string | RegExp) => {
  const target = button(label);
  if (!target) throw new Error(`「${label}」 버튼이 없어요 — ${screen()}`);
  await act(async () => target.props.onPress());
};
const element = () => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
    <Unlock />
  </SafeAreaProvider>
);
const open = async (params: Record<string, string> = {}) => {
  mockParams = { reason: 'unlock', crushId: 'c1', messageId: 'm2', ...params };
  await act(async () => {
    renderer = create(element());
  });
};
const close = () => {
  act(() => renderer?.unmount());
  renderer = undefined;
};
/** 스토어 결제가 끝나 이용권이 충전되는 것 — 앱 전체의 결제 이벤트(app/_layout.tsx)가 하는 일 */
const grants = (plan: 'day' | 'report') => async () => {
  useAppStore.getState().grantConsumable(plan, `tx-${plan}`);
  return { status: 'granted', plan };
};
const member = { userId: 'u1', provider: 'apple', nickname: null, joinedAt: T };
const locked = () => useAppStore.getState().messages.c1[1].preview;

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'Date'] });
  now = T;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  tracked.mockClear();
  buy.mockReset();
  mockToast.mockClear();
  mockRouter.back.mockClear();
  mockRouter.replace.mockClear();
  mockAuth = true;
  mockFocused = true;
  mockSignedUp = null;
  mockProducts = STORE;
  resetResumeSlot();
  useAppStore.setState({
    pendingPurchase: null,
    member,
    premium: null,
    team: null,
    wallet: EMPTY_WALLET,
    usage: { total: 5, day: dayKey(T), dayCount: 1 },
    saleOfferStartedAt: null,
    aiTrouble: null,
    introArm: 'off',
    introStartedAt: null,
    crushes: { c1: MINSU },
    messages: {
      c1: [
        { id: 'm1', crushId: 'c1', role: 'user', createdAt: T - 9000, imageUri: 'file:///capture.jpg' },
        { id: 'm2', crushId: 'c1', role: 'coach', createdAt: T - 5000, analysis: ANALYSIS, preview: true },
      ],
    },
  });
});
afterEach(() => {
  close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('회원', () => {
  it('방금 그 답을 잠가 보여 주고 값·버튼을 바로 옆에 둔다 — 값이 그려진 순간 특가 10분이 시작된다', async () => {
    await open();
    const text = screen();
    expect(text).toContain('민수님 대화 · 방금 분석 끝');
    expect(text).toContain('민수님에게 보낼\n추천\u00a0답장이 나왔어요');
    expect(text).toContain('답장 1개 더');
    // 맞는지 확인된 적 없는 성공 숫자로 팔지 않는다
    expect(text).not.toContain('71%');
    // 가린 글은 화면 어디에도 없다
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('마지막 화');
    expect(rows().map((r) => r.props.accessibilityLabel)).toEqual(
      expect.arrayContaining(['하루 무제한, 특가 2,900원, 정가 3,900원, 내일 오후 9:41까지 · 답장·속마음 풀이·연습', '7일 무제한 + 결과서 1건, 9,900원, 12월 30일까지']),
    );
    expect(text).toContain('2,900원으로 지금 열기');
    expect(text).toContain('특가 10:00 남음 · 한 번만 결제 · 자동 결제 없음');
    expect(useAppStore.getState().saleOfferStartedAt).toBe(T);
    expect(events('sale_offer_start')).toEqual([{ reason: 'unlock', surface: 'unlock' }]);
    expect(events('sale_offer_view')).toEqual([{ reason: 'unlock', surface: 'unlock', left: 600 }]);
    expect(events('offer_seen')).toEqual([{ surface: 'unlock', reason: 'unlock', guest: false, plans: 'day+pass7', sale: true, ask: 'capture' }]);
  });

  it('글로 물은 것이 막혔으면 「추천 답장」이 아니라 이어서 계속 묻기를 말한다', async () => {
    const [ask, coach] = useAppStore.getState().messages.c1;
    const typed = { ...ask, imageUri: undefined, text: '한 번 더 보내도 돼?' };
    useAppStore.setState({ messages: { c1: [typed, coach] } });
    await open();
    expect(screen()).toContain('방금 물은 것,\n답이 나왔어요');
    expect(screen()).not.toContain('추천 답장이 나왔어요');
    expect(screen()).toContain('내일 오후 9:41까지\n몇 번이든 이어서 물어보기');
    expect(screen()).toContain('12월 30일까지');
    expect(events('offer_seen')).toEqual([expect.objectContaining({ ask: 'text' })]);
    close();
    // 한참 전에 물은 것이면 「방금」이라고 하지 않는다
    useAppStore.setState({ messages: { c1: [typed, { ...coach, createdAt: T - 2 * HOUR }] } });
    await open();
    expect(screen()).toContain('물어본 것,\n답이 나왔어요');
    expect(screen()).not.toContain('방금');
  });

  it('특가가 쉬는 중이면 정가 — 다시 시작하지 않는다', async () => {
    useAppStore.setState({ saleOfferStartedAt: T - SALE_WINDOW_MS - 1000 });
    await open();
    expect(screen()).not.toContain('2,900원');
    expect(screen()).toContain('3,900원으로 지금 열기');
    expect(screen()).toContain('한 번만 결제 · 자동 결제 없음 · 내일 저절로 끝나요');
    expect(events('sale_offer_start')).toEqual([]);
  });

  it('스토어에 없는 상품은 보이지 않는다 — 하나뿐이면 고르는 줄 대신 큰 값 하나', async () => {
    mockProducts = [DAY, { ...WEEK, available: false }, DEAL];
    await open();
    expect(screen()).not.toContain('7일 무제한');
    expect(rows()).toHaveLength(0);
    expect(screen()).toContain('2,900원으로 지금 열기');
    expect(events('offer_seen')[0]).toMatchObject({ plans: 'day' });
  });

  it('사면 그 답을 열고 잠깐 뒤 저절로 닫힌다 — 「결제 없이 닫음」으로 세지 않는다', async () => {
    buy.mockImplementation(grants('day'));
    await open();
    await press('지금 열기');
    expect(buy).toHaveBeenCalledWith(expect.objectContaining({ productId: 'mylovecoach.pass.day.sale' }), expect.any(Function));
    expect(locked()).toBe(false);
    expect(screen()).toContain('답장을 열었어요');
    expect(screen()).toContain('내일 오후 9:41까지 무제한이에요');
    expect(mockRouter.back).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1200));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    close();
    expect(events('purchase_start')).toEqual([{ plan: 'day', reason: 'unlock', surface: 'unlock', sale: true }]);
    expect(events('purchase_granted')).toHaveLength(1);
    expect(events('paywall_close')).toEqual([]);
  });

  it('취소하면 시트를 닫지 않고 다른 결제 수단을 한 번만 알린다', async () => {
    buy.mockImplementation(async () => {
      now += 4000;
      return { status: 'cancelled' };
    });
    await open();
    await press('지금 열기');
    expect(screen()).toContain(cancelHint('ios'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(events('purchase_cancelled')).toEqual([{ plan: 'day', reason: 'unlock', surface: 'unlock', sale: true, sec: 4 }]);
    await press('지금 열기');
    expect(screen()).not.toContain('카드가 없어도');
  });

  it('취소 안내는 그 기기의 스토어 이야기만 한다', () => {
    expect(cancelHint('ios')).toContain('Apple 계정');
    expect(cancelHint('android')).not.toContain('Apple');
    expect(cancelHint('android')).toContain('휴대폰 요금이나 카카오페이');
  });

  it('이 상품만 열리지 않으면 그 줄을 빼고 다음 것을 고른다', async () => {
    useAppStore.setState({ saleOfferStartedAt: T - SALE_WINDOW_MS - 1000 });
    buy.mockResolvedValue({ status: 'error', message: '스토어 오류', unavailable: true, code: 'query-product', responseCode: 0 });
    await open();
    await press('3,900원으로 지금 열기');
    expect(screen()).toContain('이 상품은 지금 스토어에서 열리지 않아요.\n다른 이용권은 살 수 있어요');
    expect(screen()).not.toContain('하루 무제한');
    expect(screen()).toContain('9,900원으로 지금 열기');
    expect(events('purchase_error')).toEqual([{ plan: 'day', reason: 'unlock', surface: 'unlock', code: 'query-product', rc: 0, message: '스토어 오류' }]);
  });

  it('네트워크처럼 스토어 전체의 오류면 줄을 빼지 않고 까닭을 적는다', async () => {
    buy.mockResolvedValue({ status: 'error', message: '스토어 앱에 잠시 연결되지 않아요.', unavailable: false, code: 'network-error', responseCode: 12 });
    await open();
    await press('지금 열기');
    expect(screen()).toContain('스토어 앱에 잠시 연결되지 않아요.');
    expect(screen()).toContain('하루 무제한');
    expect(screen()).toContain('2,900원으로 지금 열기');
  });

  it('승인을 기다리는 결제는 다시 누르게 하지 않고, 승인되면 그때 연다', async () => {
    buy.mockResolvedValue({ status: 'pending' });
    await open();
    await press('지금 열기');
    expect(screen()).toContain('결제 승인을 기다리고 있어요');
    expect(button('지금 열기')).toBeUndefined();
    expect(button('알겠어요')).toBeDefined();
    // 기다리는 동안 다른 줄로 바뀌지 않는다 — 산 것과 다른 것이 골라져 보이지 않게
    await act(async () => rows().find((r) => textOf(r).includes('7일'))!.props.onPress());
    expect(events('paywall_plan')).toEqual([]);
    await act(async () => void (await grants('day')()));
    expect(locked()).toBe(false);
    expect(screen()).toContain('답장을 열었어요');
  });

  it('승인을 기다리는 동안에는 닫았다 다시 열어도 또 팔지 않는다 — 특가가 끝나도 낸 값 그대로', async () => {
    buy.mockResolvedValue({ status: 'pending' });
    await open();
    await press('지금 열기');
    close();
    now = T + SALE_WINDOW_MS + 60_000;
    tracked.mockClear();
    await open();
    expect(screen()).toContain('결제 승인을 기다리고 있어요');
    expect(button('지금 열기')).toBeUndefined();
    expect(rows()[0].props.accessibilityLabel).toContain('특가 2,900원, 정가 3,900원');
    expect(screen()).not.toContain('남음');
    expect(events('offer_seen')).toEqual([]);
    // 결과서는 다른 상품이라 그대로 살 수 있다
    close();
    await open({ reason: 'report', messageId: '' });
    expect(screen()).toContain('6,900원으로 지금 열기');
    close();

    // 승인을 기다리지 않겠다고 하면 다시 살 수 있다
    await open();
    await press('다른 방법으로 결제');
    expect(screen()).toContain('3,900원으로 지금 열기');
    expect(screen()).not.toContain('결제 승인을 기다리고');
  });

  it('승인된 결제가 들어오거나 하루가 지나면 기다리던 표시를 지운다', async () => {
    const pending = { plan: 'day' as const, price: '3,900원', regular: null, at: T };
    useAppStore.setState({ pendingPurchase: pending });
    useAppStore.getState().grantConsumable('credits', 'tx-other');
    expect(useAppStore.getState().pendingPurchase).toBe(pending);
    useAppStore.getState().grantConsumable('day', 'tx-day');
    expect(useAppStore.getState().pendingPurchase).toBeNull();

    // 승인되지 않고 끝난 것은 스토어가 알려 주지 않는다
    now = T + PENDING_MS + 1000;
    useAppStore.setState({ pendingPurchase: pending, wallet: EMPTY_WALLET, usage: { total: 5, day: dayKey(now), dayCount: 1 } });
    await open();
    expect(button('지금 열기')).toBeDefined();
  });

  it('결제가 진행 중이면 막·X·뒤로 가기로 닫히지 않는다 — 스토어가 끝내 답하지 않으면 풀어 준다', async () => {
    buy.mockImplementation(() => new Promise(() => {}));
    await open();
    await press('지금 열기');
    const closers = () => renderer!.root.findAll((n) => n.props.accessibilityLabel === '닫기' && typeof n.props.onPress === 'function');
    expect(mockHeld).toBe(true);
    await act(async () => closers().forEach((n) => n.props.onPress()));
    await press(/^다른 이용권$/);
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await act(async () => void jest.advanceTimersByTime(HOLD_MS));
    expect(mockHeld).toBe(false);
    await act(async () => closers()[0].props.onPress());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    // 닫힌 뒤에는 결제창을 띄우지 않는다
    const wanted = buy.mock.calls[0][1] as () => boolean;
    expect(wanted()).toBe(true);
    close();
    expect(wanted()).toBe(false);
  });

  it('결제가 늦게 끝나 시트가 먼저 닫혔어도 막혔던 요청이 이어진다 — 15초를 결제가 끝난 때부터 센다', async () => {
    let pay: (outcome: unknown) => void = () => {};
    buy.mockImplementation(() => new Promise((resolve) => (pay = resolve)));
    const run = jest.fn();
    let resume: ReturnType<typeof useResumeAfterPaywall> | null = null;
    function Room() {
      resume = useResumeAfterPaywall('coach');
      return null;
    }
    let room!: ReactTestRenderer;
    await act(async () => void (room = create(<Room />)));
    act(() => resume?.remember(run));
    await open({ reason: 'quota', crushId: '', messageId: '' });
    await press('바로 이어 하기');
    close();
    now += 60_000;
    await act(async () => pay(await grants('day')()));
    expect(run).toHaveBeenCalledTimes(1);
    act(() => room.unmount());
  });

  it('특가가 보이던 채로 눌렀는데 그 사이 마감되면 결제창을 열지 않고 정가로 바꾼다', async () => {
    useAppStore.setState({ saleOfferStartedAt: T - SALE_WINDOW_MS + 1500 });
    await open();
    expect(screen()).toContain('특가 00:01 남음');
    now = T + 2000;
    await press('2,900원으로 지금 열기');
    expect(buy).not.toHaveBeenCalled();
    expect(screen()).toContain('특가가 방금 끝났어요');
    expect(screen()).toContain('3,900원으로 지금 열기');
  });

  it('「다른 이용권」은 결제 화면으로 바뀐다 — 열려던 답을 그대로 들고 간다', async () => {
    await open();
    await press(/^다른 이용권$/);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/paywall', params: { reason: 'unlock', more: '1', crushId: 'c1', messageId: 'm2' } });
    close();
    expect(events('paywall_close')).toEqual([]);
  });

  it('결제 없이 닫으면 머문 시간과 고른 상품을 남긴다', async () => {
    await open();
    await act(async () => rows().find((r) => textOf(r).includes('7일'))!.props.onPress());
    expect(events('paywall_plan')).toEqual([{ plan: 'pass7', reason: 'unlock' }]);
    expect(screen()).toContain('9,900원으로 지금 열기');
    now += 7000;
    close();
    expect(events('paywall_close')).toEqual([{ reason: 'unlock', surface: 'unlock', plan: 'pass7', sec: 7, picked: true, result: 'none', sale: true }]);
  });

  it('보여 줄 답이 없으면 카드 없이 무엇을 얻는지 한 줄', async () => {
    await open({ reason: 'quota', crushId: '', messageId: '' });
    expect(screen()).toContain('오늘 무료를 다 썼어요');
    expect(screen()).toContain('하루 무제한이면 지금 바로 이어서 물어볼 수 있어요.');
    expect(screen()).not.toContain('관심 있을 가능성');
    expect(screen()).toContain('2,900원으로 바로 이어 하기');
  });

  it('「다른 답장」으로 받은 답이면 새 답장이라고 한다', async () => {
    const [ask, coach] = useAppStore.getState().messages.c1;
    useAppStore.setState({ messages: { c1: [{ ...ask, imageUri: undefined, text: '🔄 다른 답장 더 보기', variationOf: 'm0' }, coach] } });
    await open({ reason: 'regenerate' });
    expect(screen()).toContain('새 답장 3개를\n더 골라 뒀어요');
    expect(events('offer_seen')).toEqual([expect.objectContaining({ ask: 'more' })]);
  });

  it('조언형 답은 다음에 할 일을 가려 보여 준다', async () => {
    const [ask, coach] = useAppStore.getState().messages.c1;
    useAppStore.setState({ messages: { c1: [ask, { ...coach, analysis: { ...ANALYSIS, replies: [] } }] } });
    await open();
    expect(screen()).toContain('민수님 이야기,\n답이 나왔어요');
    expect(screen()).toContain('다음에 할 일');
    expect(screen()).toContain('읽어낸 포인트 2개');
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('내일 낮에');
  });

  it('이미 이용권을 쓰는 중이면 팔지 않고 바로 연다', async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil: T + 5 * HOUR } });
    await open();
    expect(locked()).toBe(false);
    expect(screen()).toContain('답장을 열었어요');
    expect(events('sale_offer_start')).toEqual([]);
    expect(events('offer_seen')).toEqual([]);
  });

  it('이름이 길면 띄어 쓴 데서 자르거나 줄이고, 모르면 「그 사람」', async () => {
    useAppStore.setState({ crushes: { c1: { ...MINSU, name: '가나다라마바사아자차카타' } } });
    await open();
    expect(screen()).toContain('가나다라마바사아자…님에게 보낼 추천\u00a0답장이 나왔어요');
    close();
    useAppStore.setState({ crushes: { c1: { ...MINSU, name: '소개팅 서준 우리 동네' } } });
    await open();
    expect(screen()).toContain('소개팅 서준 우리님에게 보낼 추천\u00a0답장이 나왔어요');
    close();
    useAppStore.setState({ crushes: { c1: { ...MINSU, name: '상대' } } });
    await open();
    expect(screen()).toContain('그 사람에게 보낼\n추천 답장이 나왔어요');
  });
});

describe('비회원', () => {
  beforeEach(() => useAppStore.setState({ member: null, usage: { total: 1, day: dayKey(T), dayCount: 0 } }));

  it('가입이 주 버튼이고 값은 한 줄 — 특가는 시작하지도 보이지도 않는다', async () => {
    await open();
    const text = screen();
    expect(text).toContain('이 답장, 무료로 열 수 있어요');
    expect(text).toContain('가입하면 바로 열리고, 3번 더 물어볼 수 있어요');
    expect(text).toContain('가입 버튼');
    expect(text).toContain('3,900원');
    expect(text).not.toContain('2,900원');
    expect(button('지금 열기')).toBeUndefined();
    expect(events('offer_seen')).toEqual([{ surface: 'unlock', reason: 'unlock', guest: true, plans: 'day', sale: false, ask: 'capture' }]);
    // 「가입 없이」 — 같은 시트가 결제로 바뀐다. 정가 그대로
    await press('가입 없이 · 자동 결제 없음');
    expect(screen()).toContain('3,900원으로 지금 열기');
    expect(screen()).not.toContain('2,900원');
    expect(useAppStore.getState().saleOfferStartedAt).toBeNull();
    expect(events('sale_offer_start')).toEqual([]);
    expect(events('sale_offer_view')).toEqual([]);
    // 무료로 여는 길로 돌아갈 수 있다
    await press('가입하면 무료로 열려요');
    expect(screen()).toContain('가입 버튼');
  });

  it('값을 눌러 왔으면(buy) 바로 결제로 연다', async () => {
    await open({ buy: '1' });
    expect(screen()).toContain('3,900원으로 지금 열기');
    expect(screen()).not.toContain('가입 버튼');
  });

  /** 서버가 가입을 마쳤다 — lib/auth 의 linkMember 가 하는 일 */
  const joined = (bonus: boolean) => {
    useAppStore.getState().setMember(member);
    if (bonus) useAppStore.getState().grantSignupBonus('u1');
    mockSignedUp?.({ bonus });
  };

  it('가입하면 그 답을 열고 남은 무료를 알려 준다', async () => {
    await open();
    await act(async () => joined(true));
    expect(locked()).toBe(false);
    expect(screen()).toContain('답장을 열었어요');
    expect(screen()).toContain('무료 3회가 더 남았어요');
    act(() => jest.advanceTimersByTime(1200));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    close();
    expect(events('paywall_close')).toEqual([expect.objectContaining({ result: 'signup' })]);
  });

  it('가입이 늦게 끝났을 때 — 시트를 이미 닫았으면 그 사이 열린 화면을 닫지 않고 답만 연다', async () => {
    await open();
    close();
    await act(async () => joined(true));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(locked()).toBe(false);
    expect(mockToast).toHaveBeenCalledWith('가입 완료! 무료 코칭 3회를 받았어요', 'success');
  });

  it('가입하는 사이 다른 화면이 위에 열렸으면 그 화면을 닫지 않는다', async () => {
    await open();
    mockFocused = false;
    await act(async () => renderer!.update(element()));
    await act(async () => joined(true));
    act(() => jest.advanceTimersByTime(5000));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(locked()).toBe(false);
  });

  it('다른 기기에서 보너스를 이미 받은 회원이라 남은 무료가 없으면 알리고 결제로 바뀐다 — 가입하는 순간 특가를 시작하지 않는다', async () => {
    useAppStore.setState({ usage: { total: 5, day: dayKey(T), dayCount: 1 } });
    await open();
    await act(async () => joined(false));
    expect(locked()).toBe(true);
    expect(screen()).toContain('로그인했어요. 오늘 무료는 이미 다 썼어요.');
    expect(screen()).toContain('3,900원으로 지금 열기');
    expect(useAppStore.getState().saleOfferStartedAt).toBeNull();
    expect(events('sale_offer_start')).toEqual([]);
  });
});

describe('AI 답이 멈춘 동안 — 팔지 않는다', () => {
  beforeEach(() => useAppStore.setState({ aiTrouble: { since: T - HOUR, last: T - 60_000 } }));

  it('회원에게는 값도 결제 버튼도 보이지 않는다', async () => {
    await open();
    expect(screen()).toContain('지금 답장이 잠시 멈춰 있어요');
    expect(screen()).toContain('고쳐질 때까지 이용권은 팔지 않을게요');
    expect(screen()).not.toContain('원으로');
    expect(rows()).toHaveLength(0);
    expect(events('sell_stopped')).toEqual([{ reason: 'unlock' }]);
    expect(events('sale_offer_start')).toEqual([]);
    expect(events('offer_seen')).toEqual([]);
    await press('다시 보내 보기');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('비회원은 이미 만들어 둔 답을 가입으로 열 수 있다 — 값 줄만 뺀다', async () => {
    useAppStore.setState({ member: null, usage: { total: 1, day: dayKey(T), dayCount: 0 } });
    await open();
    expect(screen()).toContain('가입 버튼');
    expect(screen()).not.toContain('3,900원');
  });
});

describe('속마음 결과서', () => {
  it('결과서가 첫 줄이고 하루 이용권 줄은 없다 — 사면 결과서가 열린다', async () => {
    buy.mockImplementation(grants('report'));
    await open({ reason: 'report', messageId: '' });
    expect(screen()).toContain('민수님 속마음\u00a0결과서가\n완성됐어요');
    expect(screen()).toContain(DEEP.headline);
    expect(screen()).toContain('이 기기에서 계속 볼 수 있어요\n오늘 하루 무제한 포함');
    expect(screen()).not.toContain('답장·속마음 풀이·연습');
    expect(events('offer_seen')[0]).toMatchObject({ plans: 'report+pass7', sale: false });
    // 하루 이용권 줄이 없으니 특가도 시작하지 않는다
    expect(events('sale_offer_start')).toEqual([]);
    await press('6,900원으로 지금 열기');
    expect(useAppStore.getState().crushes.c1.deep?.opened).toBe(true);
    expect(useAppStore.getState().wallet.reports).toBe(0);
    expect(screen()).toContain('결과서를 열었어요');
  });

  it('하루 이용권을 쓰는 중이어도 결과서는 따로 판다', async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil: T + 5 * HOUR } });
    await open({ reason: 'report', messageId: '' });
    expect(useAppStore.getState().crushes.c1.deep?.opened).toBe(false);
    expect(screen()).toContain('6,900원으로 지금 열기');
  });

  it('가입으로는 열리지 않으므로 비회원에게도 바로 값을 보인다', async () => {
    useAppStore.setState({ member: null, usage: { total: 0, day: '', dayCount: 0 } });
    await open({ reason: 'report', messageId: '' });
    expect(screen()).not.toContain('가입 버튼');
    expect(screen()).toContain('6,900원으로 지금 열기');
  });

  it('가진 결과서가 있으면 그것으로 바로 연다', async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } });
    await open({ reason: 'report', messageId: '' });
    expect(useAppStore.getState().crushes.c1.deep?.opened).toBe(true);
    expect(useAppStore.getState().wallet.reports).toBe(0);
  });
});

describe('스토어의 답', () => {
  it('기다리는 동안에는 값도 특가도 없다', async () => {
    mockProducts = null;
    await open();
    expect(screen()).toContain('값을 불러오는 중');
    expect(events('offer_seen')).toEqual([]);
    expect(useAppStore.getState().saleOfferStartedAt).toBeNull();
  });

  it('하나도 확인하지 못하면 두 번 저절로 다시 묻고, 그래도 안 되면 「다시 불러오기」', async () => {
    mockProducts = STORE.map(({ available: _available, ...p }) => p);
    await open();
    expect(screen()).toContain('값을 불러오는 중');
    await act(async () => void jest.advanceTimersByTime(1500));
    await act(async () => void jest.advanceTimersByTime(3000));
    expect(events('store_retry')).toEqual([{ reason: 'unlock', attempt: 1 }, { reason: 'unlock', attempt: 2 }]);
    expect(events('store_unavailable')).toEqual([{ reason: 'unlock', code: 'none' }]);
    expect(button('다시 불러오기')).toBeDefined();
    expect(screen()).not.toContain('원으로');
  });
});
