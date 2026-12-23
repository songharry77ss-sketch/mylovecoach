/**
 * 결제 화면 (/paywall) — 이용권을 모두 보는 곳 (1.7.0 결제 회복).
 * - 누구에게나 이용권 줄과 결제 버튼을 보인다 (비회원 가입 벽을 걷었다). 앞에는 하루·7일 두 줄, 나머지는 「다른 이용권」
 * - 스토어에서 확인된 상품만 판다. 하나도 확인하지 못하면 「다시 불러오기」
 * - 특가는 무료를 다 써서 막힌 회원이 값을 본 순간에만 10분. 비회원으로 연 화면에서는 가입해도 시작하지 않는다
 * - AI 답이 멈춘 동안에는 팔지 않는다
 */
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import Paywall from '@/app/paywall';
import { track } from '@/lib/analytics';
import { purchasePlan, restoreFromStore } from '@/lib/billing/iap';
import { dayKey, EMPTY_USAGE, EMPTY_WALLET } from '@/lib/billing/quota';
import { SALE_COOLDOWN_MS, SALE_WINDOW_MS } from '@/lib/billing/sale';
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
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));
jest.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => {} }));
// Reanimated(네이티브 worklets)는 테스트 환경에서 띄울 수 없어서 바로 끝나는 흉내로 바꾼다
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  const entering: Record<string, () => unknown> = {};
  for (const name of ['delay', 'duration', 'springify', 'damping']) entering[name] = () => entering;
  const target = (value: unknown) => value;
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, ScrollView: RN.ScrollView, createAnimatedComponent: target },
    FadeIn: entering,
    FadeInDown: entering,
    ZoomIn: entering,
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useAnimatedStyle: (style: () => object) => style(),
    withSpring: target,
    withTiming: target,
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: Object.assign(() => null, { glyphMap: {} }) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ authAvailable: true }));
jest.mock('@/components/fx/celebration', () => ({ useCelebrate: () => jest.fn(), CelebrationProvider: ({ children }: { children: unknown }) => children }));
const mockToast = jest.fn();
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: mockToast }) }));
jest.mock('@/lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
let mockSignedUp: ((result: { bonus: boolean }) => void) | null = null;
jest.mock('@/components/auth/signup-card', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    SignupCard: () => <Text>가입 카드</Text>,
    SignupStrip: ({ onDone }: { onDone: (result: { bonus: boolean }) => void }) => {
      mockSignedUp = onDone;
      return <Text>가입 한 줄</Text>;
    },
  };
});
let mockProblem: { code: string; responseCode?: number } | null = null;
jest.mock('@/lib/billing/iap', () => ({ billingSupported: true, purchasePlan: jest.fn(), restoreFromStore: jest.fn(), lastStoreProblem: () => mockProblem }));
let mockProducts: unknown[] | null = null;
const mockAttempts: number[] = [];
jest.mock('@/hooks/use-plan-products', () => ({
  usePlanProducts: (attempt = 0) => {
    mockAttempts.push(attempt);
    return mockProducts;
  },
}));

const product = (plan: string, productId: string, price: number, extra = {}) => ({ plan, productId, displayPrice: `₩${price.toLocaleString('en-US')}`, price, currency: 'KRW', available: true, ...extra });
const DAY = product('day', 'mylovecoach.pass.day', 3900);
const DEAL = product('day', 'mylovecoach.pass.day.sale', 2900, { sale: true });
const REPORT = product('report', 'mylovecoach.report.1', 6900);
const WEEK = product('pass7', 'mylovecoach.pass.7days', 9900);
const YEAR = product('year', 'mylovecoach.pass.year', 29800);
const CREDITS = product('credits', 'mylovecoach.credits.10', 4900);
const STORE = [DAY, REPORT, WEEK, YEAR, CREDITS, DEAL];
/** 스토어에 닿지 못했을 때의 기본 목록 — 확인 표시가 없다 */
const UNCONFIRMED = STORE.map(({ available: _available, ...p }) => p);

const MIN = 60_000;
const T = new Date(2026, 11, 23, 15, 42, 0).getTime();
let now = T;
let renderer: ReactTestRenderer | undefined;
const buy = purchasePlan as jest.Mock;
const tracked = track as jest.Mock;
const events = (name: string) => tracked.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const screen = () => textOf(renderer!.root);
/** 이용권 줄 이름 — 위에서부터 (한 줄이 여러 겹으로 잡혀 이름으로 추린다) */
const rows = () => [...new Set(renderer!.root.findAll((n) => n.props.accessibilityRole === 'radio').map((n) => String(n.props.accessibilityLabel).split(',')[0]))];
const row = (name: string) => renderer!.root.findAll((n) => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function' && textOf(n).includes(name))[0];
/** 글자가 들어간 것 중 가장 안쪽의 누를 수 있는 것 */
const button = (label: string) => {
  const found = renderer!.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(label));
  return found[found.length - 1] as ReactTestInstance | undefined;
};
const press = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`「${label}」 버튼이 없어요 — ${screen()}`);
  await act(async () => target.props.onPress());
};
const open = async (params: Record<string, string> = {}) => {
  mockParams = { reason: 'my', ...params };
  await act(async () => {
    renderer = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <Paywall />
      </SafeAreaProvider>,
    );
  });
};
const close = () => {
  act(() => renderer?.unmount());
  renderer = undefined;
};

const member = { userId: 'u1', provider: 'apple', nickname: null, joinedAt: 1 };
/** 오늘 무료까지 다 쓴 회원 */
const EXHAUSTED = { total: 5, day: dayKey(T), dayCount: 1 };

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'Date'] });
  now = T;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  tracked.mockClear();
  buy.mockReset();
  (restoreFromStore as jest.Mock).mockReset();
  mockToast.mockClear();
  mockRouter.back.mockClear();
  mockRouter.replace.mockClear();
  mockAttempts.length = 0;
  mockProblem = null;
  mockProducts = STORE;
  mockSignedUp = null;
  useAppStore.setState({ member, pendingPurchase: null, premium: null, team: null, wallet: EMPTY_WALLET, usage: { total: 1, day: '', dayCount: 0 }, saleOfferStartedAt: null, aiTrouble: null, introArm: 'off', introStartedAt: null, crushes: {}, messages: {} });
});
afterEach(() => {
  close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('이용권 줄', () => {
  it('앞에는 하루·7일 두 줄, 나머지는 「다른 이용권 보기」 뒤에 — 주간 구독·평생권은 없다', async () => {
    await open();
    expect(screen()).toContain('오늘 밤 그 대화,\n끝날 때까지 옆에 있을게요');
    expect(rows()).toEqual(['하루 무제한', '7일 무제한 + 결과서 1건']);
    expect(screen()).toContain('내일 오후 3:42까지 · 답장·속마음 풀이·연습');
    expect(screen()).toContain('하루 약 1,414원');
    expect(textOf(button('다른 이용권 보기')!)).toBe('다른 이용권 보기속마음 결과서 · 횟수권 10회 · 1년 무제한');
    expect(button('3,900원으로 하루 무제한 시작하기')).toBeDefined();
    expect(screen()).toContain('한 번만 결제 · 자동 결제 없음 · 내일 저절로 끝나요');

    await press('다른 이용권 보기');
    expect(rows()).toEqual(['하루 무제한', '7일 무제한 + 결과서 1건', '속마음 결과서', '횟수권 10회', '1년 무제한']);
    expect(screen()).not.toMatch(/주간|평생/);
    expect(events('paywall_more')).toEqual([{ reason: 'my' }]);
  });

  it('하루 이용권의 혜택에 속마음 결과서를 넣지 않는다', async () => {
    await open();
    expect(screen()).toContain('이 대화가 끝날 때까지 몇 번이든 물어보기');
    expect(screen()).toContain('캡처마다 관심도와 그렇게 본 근거');
    expect(screen()).toContain('속마음 카드·연애 연습도 횟수 걱정 없이');
    expect(screen()).toContain('속마음 결과서는 들어 있지 않아요');
  });

  it('스토어에 없는 상품은 줄도 이름도 없다', async () => {
    mockProducts = [DAY, { ...WEEK, available: false }, { ...REPORT, available: false }, { ...CREDITS, available: false }, YEAR];
    await open();
    expect(rows()).toEqual(['하루 무제한']);
    expect(textOf(button('다른 이용권 보기')!)).toBe('다른 이용권 보기1년 무제한');
    expect(screen()).not.toContain('횟수권');
  });

  it('결과서를 팔지 않는 스토어(아이폰 첫 출시)에서는 어느 줄을 골라도 결과서 이야기가 없다 — 가진 결과서가 있으면 한다', async () => {
    mockProducts = [DAY, YEAR];
    await open();
    expect(screen()).toContain('24시간이 이어서 늘어나요');
    expect(screen()).not.toContain('결과서');
    await press('다른 이용권 보기');
    await act(async () => row('1년 무제한').props.onPress());
    expect(screen()).toContain('하루 약 82원');
    expect(screen()).toContain('코칭·속마음·연습이 모두 무제한이에요');
    expect(screen()).not.toContain('결과서');
    await act(async () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } }));
    expect(screen()).toContain('결과서도 무제한');
  });

  it('하루 이용권만 스토어에서 열리지 않으면 접혀 있던 1년권을 바로 판다 — 「다시 불러오기」를 누르면 돌아온다', async () => {
    buy.mockResolvedValue({ status: 'error', message: '스토어 오류', unavailable: true, code: 'item-unavailable' });
    mockProducts = [DAY, YEAR];
    await open();
    await press('3,900원으로 하루 무제한 시작하기');
    expect(rows()).toEqual(['1년 무제한']);
    expect(screen()).toContain('다른 이용권은 살 수 있어요');
    await press('29,800원으로 1년 무제한 시작하기');
    // 모두 열리지 않으면 막다른 길이 되지 않게 다시 불러온다
    expect(rows()).toEqual([]);
    expect(screen()).toContain('잠시 뒤 다시 시도해 주세요');
    await press('이용권 다시 불러오기');
    expect(rows()).toEqual(['하루 무제한']);
    expect(button('3,900원으로 하루 무제한 시작하기')).toBeDefined();
  });

  it('하루·7일이 모두 없으면 남은 이용권을 바로 보여 준다', async () => {
    mockProducts = [{ ...DAY, available: false }, { ...WEEK, available: false }, YEAR];
    await open();
    expect(rows()).toEqual(['1년 무제한']);
    expect(button('29,800원으로 1년 무제한 시작하기')).toBeDefined();
  });

  it('결제 시트에서 「다른 이용권」을 눌러 왔으면(more) 모두 펼쳐 두고, 얻는 것은 되풀이하지 않는다', async () => {
    useAppStore.setState({ usage: EXHAUSTED, saleOfferStartedAt: T - SALE_WINDOW_MS - MIN });
    await open({ reason: 'unlock', more: '1' });
    expect(rows()).toHaveLength(5);
    expect(screen()).toContain('필요한 만큼만 골라요');
    expect(events('offer_seen')).toEqual([expect.objectContaining({ ask: 'none' })]);
    expect(screen()).not.toContain('몇 번이든 물어보기');
  });

  it('글로 물은 것이 막혀 시트에서 넘어왔으면 여기서도 같은 말을 하고, 무엇이 막혔는지 남긴다', async () => {
    useAppStore.setState({
      usage: EXHAUSTED,
      saleOfferStartedAt: T - SALE_WINDOW_MS - MIN,
      messages: { c1: [{ id: 'm1', crushId: 'c1', role: 'user', createdAt: T - 2000, text: '뭐라고 하지?' }, { id: 'm2', crushId: 'c1', role: 'coach', createdAt: T - 1000, preview: true }] },
    });
    await open({ reason: 'unlock', more: '1', crushId: 'c1', messageId: 'm2' });
    expect(screen()).toContain('내일 오후 3:42까지\n몇 번이든 이어서 물어보기');
    expect(events('offer_seen')).toEqual([expect.objectContaining({ ask: 'text' })]);
  });

  it('곧 끝나는 이용권(renew)이면 7일 이용권이 먼저 — 끝나는 시각과 하루권과 견준 값', async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil: T + 40 * MIN } });
    await open({ reason: 'renew' });
    expect(rows()[0]).toBe('7일 무제한 + 결과서 1건');
    expect(screen()).toContain('무제한이 오늘 오후 4:22에 끝나요');
    expect(screen()).toContain('하루 이용권 3번 값보다 싸고');
    expect(button('9,900원으로 7일 무제한 시작하기')).toBeDefined();
    // 이어 붙으므로 「내일 끝난다」고 하지 않는다
    await act(async () => row('하루 무제한').props.onPress());
    expect(screen()).toContain('내일 오후 4:22까지');
    expect(screen()).not.toContain('내일 저절로 끝나요');
  });

  it('1년권: 한 번 결제·1년·자동 갱신 없음·구매 복원을 알리고, 아이폰에 Google Play 를 적지 않는다', async () => {
    buy.mockResolvedValue({ status: 'cancelled' });
    await open();
    await press('다른 이용권 보기');
    await act(async () => row('1년 무제한').props.onPress());
    expect(screen()).toContain('2027년 12월 23일까지');
    expect(screen()).toContain('결과서도 무제한 · 하루 약 82원');
    expect(screen()).toContain('1년권은 29,800원 1회 결제로 결제한 날부터 1년 동안');
    expect(screen()).toContain('속마음 결과서도 무제한이에요.');
    expect(screen()).toContain('자동으로 갱신되거나 다시 결제되지 않아요');
    expect(screen()).toContain('같은 App Store 계정이면 기기를 바꿔도 「구매 복원」으로 다시 쓸 수 있어요');
    expect(screen()).not.toMatch(/Google ?Play/);
    await press('29,800원으로 1년 무제한 시작하기');
    expect(buy).toHaveBeenCalledWith(expect.objectContaining({ productId: 'mylovecoach.pass.year' }), expect.any(Function));
  });

  it('아이폰의 7일 이용권은 스토어 계정에 남는다고 안내한다', async () => {
    await open();
    await act(async () => row('7일 무제한').props.onPress());
    expect(screen()).toContain('같은 App Store 계정이면 기기를 바꿔도 「구매 복원」으로 다시 쓸 수 있어요');
    expect(screen()).not.toContain('복원되지 않아요');
  });
});

describe('누가 보느냐', () => {
  it('무료를 한 번도 안 쓴 사람에게는 「먼저 무료로 받아 보기」가 주 버튼 — 줄을 고르면 결제 버튼으로', async () => {
    useAppStore.setState({ usage: EMPTY_USAGE });
    await open();
    expect(rows()).toHaveLength(2);
    expect(button('시작하기')).toBeUndefined();
    await press('먼저 무료로 받아 보기');
    expect(mockRouter.replace).toHaveBeenCalledWith('/start');
    await act(async () => row('하루 무제한').props.onPress());
    expect(button('3,900원으로 하루 무제한 시작하기')).toBeDefined();
  });

  it('비회원에게도 이용권 줄과 결제 버튼을 보인다 — 위에는 가입 한 줄, 특가는 없다', async () => {
    useAppStore.setState({ member: null, usage: { total: 1, day: dayKey(T), dayCount: 0 } });
    await open({ reason: 'quota' });
    expect(screen()).toContain('가입 한 줄');
    expect(button('3,900원으로 하루 무제한 시작하기')).toBeDefined();
    expect(screen()).not.toContain('2,900원');
    expect(events('sale_offer_start')).toEqual([]);
    expect(events('offer_seen')).toEqual([{ surface: 'paywall', reason: 'quota', guest: true, plans: 'day+pass7', sale: false, ask: 'none' }]);
  });

  it('이미 이용권을 쓰는 비회원에게는 「무료 3회 먼저」를 권하지 않는다', async () => {
    useAppStore.setState({ member: null, usage: { total: 1, day: dayKey(T), dayCount: 0 }, wallet: { ...EMPTY_WALLET, passUntil: T + 5 * 60 * MIN } });
    await open();
    expect(screen()).not.toContain('가입 한 줄');
    expect(screen()).toContain('지금: 하루 이용권 · 오후 8:42까지 무제한');
    // 더 사면 지금 이용권 뒤로 이어 붙는다
    expect(screen()).toContain('내일 오후 8:42까지');
  });

  it('비회원이 여기서 가입하면 열려던 답을 열고 닫는다 — 그 순간 특가를 시작하지 않는다', async () => {
    const ask = { id: 'm1', crushId: 'c1', role: 'user' as const, createdAt: T - 2000, text: '뭐라고 하지?' };
    const answer = { id: 'm2', crushId: 'c1', role: 'coach' as const, createdAt: T - 1000, preview: true, analysis: { summary: '', temperature: 'neutral' as const, interestScore: null, insights: [], replies: [], nextStep: '기다려요', warnings: [] } };
    useAppStore.setState({ member: null, usage: EXHAUSTED, messages: { c1: [ask, answer] } });
    await open({ reason: 'unlock', more: '1', crushId: 'c1', messageId: 'm2' });
    await act(async () => {
      useAppStore.getState().setMember(member);
      useAppStore.getState().grantSignupBonus('u1');
      mockSignedUp?.({ bonus: true });
    });
    expect(useAppStore.getState().messages.c1[1].preview).toBe(false);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith('가입 완료! 무료 코칭 3회를 받았어요', 'success');
    expect(useAppStore.getState().saleOfferStartedAt).toBeNull();
    close();
    expect(events('paywall_close')).toEqual([expect.objectContaining({ result: 'signup' })]);
  });

  it('1년권·평생권 이용 중이면 상품 대신 무엇을 언제까지 쓰는지', async () => {
    useAppStore.setState({ premium: { plan: 'year', productId: 'mylovecoach.pass.year', expiresAt: new Date(2027, 5, 1, 12).getTime(), verifiedAt: T } });
    await open();
    expect(screen()).toContain('1년권으로 모든 기능을 무제한으로 쓰고 있어요. 2027년 6월 1일까지 쓸 수 있어요.');
    expect(rows()).toHaveLength(0);
    expect(events('offer_seen')).toEqual([]);
    close();
    useAppStore.setState({ premium: { plan: 'lifetime', productId: 'mylovecoach.premium.lifetime', expiresAt: null, verifiedAt: 1 } });
    await open();
    expect(screen()).toContain('평생권으로 모든 기능을 무제한으로 쓰고 있어요.');
  });
});

describe('특가 10분', () => {
  beforeEach(() => useAppStore.setState({ usage: EXHAUSTED }));

  it('막힌 회원이 값을 본 순간 시작하고, 다시 열어도 처음부터 돌지 않는다', async () => {
    await open({ reason: 'quota' });
    expect(useAppStore.getState().saleOfferStartedAt).toBe(T);
    expect(screen()).toContain('특가 10:00 남음 · 한 번만 결제 · 자동 결제 없음');
    expect(button('2,900원으로 하루 무제한 시작하기')).toBeDefined();
    expect(screen()).toContain('7일에 한 번, 10분 동안 열리고');
    expect(events('sale_offer_view')).toEqual([{ reason: 'quota', surface: 'paywall', left: 600 }]);
    close();
    now = T + 4 * MIN;
    await open({ reason: 'quota' });
    expect(useAppStore.getState().saleOfferStartedAt).toBe(T);
    expect(screen()).toContain('특가 06:00 남음');
    expect(events('sale_offer_start')).toEqual([{ reason: 'quota', surface: 'paywall' }]);
  });

  it('무료가 남은 사람이 구경만 하면 시작하지 않는다', async () => {
    useAppStore.setState({ usage: { total: 1, day: '', dayCount: 0 } });
    await open();
    expect(useAppStore.getState().saleOfferStartedAt).toBeNull();
    expect(screen()).not.toContain('특가');
  });

  it('보고 있는 동안 10분이 지나면 정가로 돌아가고, 7일 동안 다시 열리지 않는다', async () => {
    useAppStore.setState({ saleOfferStartedAt: T - SALE_WINDOW_MS + 1500 });
    await open({ reason: 'quota' });
    expect(screen()).toContain('특가 00:01 남음');
    now = T + 2000;
    await act(async () => void jest.advanceTimersByTime(1100));
    expect(screen()).not.toContain('특가');
    expect(button('3,900원으로 하루 무제한 시작하기')).toBeDefined();
    close();
    now = T + SALE_COOLDOWN_MS - MIN;
    useAppStore.setState({ usage: { total: 5, day: dayKey(now), dayCount: 1 } });
    await open({ reason: 'quota' });
    expect(screen()).not.toContain('2,900원');
    close();
    now = T + SALE_COOLDOWN_MS + 2 * MIN;
    useAppStore.setState({ usage: { total: 5, day: dayKey(now), dayCount: 1 } });
    await open({ reason: 'quota' });
    expect(screen()).toContain('특가 10:00 남음');
  });

  it('특가 상품이 없거나 정가보다 싸지 않으면 열지 않는다 (거짓 할인 방지)', async () => {
    mockProducts = [DAY, WEEK, { ...DEAL, available: false }];
    await open({ reason: 'quota' });
    expect(screen()).not.toContain('특가');
    close();
    mockProducts = [DAY, WEEK, { ...DEAL, price: 3900, displayPrice: '₩3,900' }];
    await open({ reason: 'quota' });
    expect(screen()).not.toContain('특가');
    expect(useAppStore.getState().saleOfferStartedAt).toBeNull();
  });
});

describe('사기·복원', () => {
  it('사면 무엇이 시작됐는지 보여 주고, 「결제 없이 닫음」으로 세지 않는다', async () => {
    buy.mockImplementation(async () => {
      useAppStore.getState().grantConsumable('pass7', 'tx-7');
      return { status: 'granted', plan: 'pass7' };
    });
    await open();
    await act(async () => row('7일 무제한').props.onPress());
    await press('9,900원으로 7일 무제한 시작하기');
    expect(screen()).toContain('7일 무제한 시작!');
    expect(screen()).toContain('12월 30일 오후 3:42까지 마음껏 물어봐요. 속마음 결과서 1건도 넣어 뒀어요.');
    expect(events('purchase_start')).toEqual([{ plan: 'pass7', reason: 'my', surface: 'paywall' }]);
    await press('바로 이어서 하기');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    close();
    expect(events('purchase_granted')).toHaveLength(1);
    expect(events('paywall_close')).toEqual([]);
  });

  it('결과서를 사면 — 보려던 결과서를 이미 열었는지, 지갑에 넣어 뒀는지 갈라 말한다', async () => {
    const sells = (plan: 'report' | 'pass7', tx: string) =>
      buy.mockImplementation(async () => {
        useAppStore.getState().grantConsumable(plan, tx);
        return { status: 'granted', plan };
      });
    // 만든 결과서 없이 구경하다 샀다
    sells('report', 'tx-1');
    await open({ more: '1' });
    await act(async () => row('속마음 결과서').props.onPress());
    await press('6,900원으로 결과서 받기');
    expect(screen()).toContain('속마음 결과서 1건을\n넣어 뒀어요');
    expect(useAppStore.getState().wallet.reports).toBe(1);
    close();

    // 잠긴 결과서를 보려다 결제 화면까지 왔다
    const locked = { id: 'c1', name: '민수', gender: 'male' as const, relationship: 'talking' as const, style: [], notes: '', createdAt: 1, updatedAt: 1, deep: { data: {} as never, at: T, basedOn: 1, opened: false } };
    useAppStore.setState({ wallet: EMPTY_WALLET, crushes: { c1: locked } });
    sells('report', 'tx-2');
    await open({ reason: 'report', more: '1', crushId: 'c1' });
    await press('6,900원으로 결과서 받기');
    expect(screen()).toContain('결과서를 열었어요');
    expect(useAppStore.getState().wallet.reports).toBe(0);
    close();

    useAppStore.setState({ wallet: EMPTY_WALLET, crushes: { c1: locked } });
    sells('pass7', 'tx-3');
    await open({ reason: 'report', more: '1', crushId: 'c1' });
    await act(async () => row('7일 무제한').props.onPress());
    await press('9,900원으로 7일 무제한 시작하기');
    expect(screen()).toContain('마음껏 물어봐요. 속마음 결과서도 열었어요.');
  });

  it('이용 중에 더 사도 승인을 기다리는 동안에는 끝났다고 하지 않고, 승인되면 마무리한다', async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil: T + 40 * MIN } });
    buy.mockResolvedValue({ status: 'pending' });
    await open({ reason: 'renew' });
    await press('9,900원으로 7일 무제한 시작하기');
    expect(screen()).toContain('결제 승인을 기다리고 있어요');
    expect(screen()).not.toContain('7일 무제한 시작!');
    expect(button('시작하기')).toBeUndefined();
    // 다시 열어도 또 팔지 않는다
    close();
    await open({ reason: 'renew' });
    expect(screen()).toContain('결제 승인을 기다리고 있어요');
    expect(button('시작하기')).toBeUndefined();
    await act(async () => void useAppStore.getState().grantConsumable('pass7', 'tx-late'));
    expect(screen()).toContain('7일 무제한 시작!');
  });

  it('결제를 취소하고 닫으면 고른 상품·머문 시간·마지막 결과를 남긴다', async () => {
    buy.mockResolvedValue({ status: 'cancelled' });
    await open();
    expect(events('paywall_open')).toEqual([{ reason: 'my', surface: 'paywall' }]);
    await press('3,900원으로 하루 무제한 시작하기');
    now += 9000;
    close();
    expect(events('paywall_close')).toEqual([{ reason: 'my', surface: 'paywall', plan: 'day', sec: 9, picked: false, result: 'cancelled' }]);
  });

  it('구매 복원 — 없으면 버튼 위에 알리고, 되살아나면 닫는다 (아이폰 7일 이용권은 지갑으로 들어온다)', async () => {
    (restoreFromStore as jest.Mock).mockResolvedValue({ premium: null, pass7: false });
    await open();
    await press('구매 복원');
    expect(screen()).toContain('복원할 구매 내역이 없어요.');
    expect(events('restore_result')).toEqual([{ result: 'none' }]);

    (restoreFromStore as jest.Mock).mockImplementation(async () => {
      useAppStore.getState().grantConsumable('pass7', 'tx-old', T - 24 * 60 * MIN);
      return { premium: null, pass7: true };
    });
    await press('구매 복원');
    expect(mockToast).toHaveBeenCalledWith('구매 내역을 복원했어요.', 'success');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);

    // 앱을 켤 때 이미 들어온 것이면 「복원할 내역이 없다」고 하지 않는다
    await press('구매 복원');
    expect(screen()).toContain('7일 이용권을 쓰고 있어요 · 12월 29일까지');
    expect(screen()).not.toContain('복원할 구매 내역이 없어요');
    expect(events('restore_result')).toEqual([{ result: 'none' }, { result: 'restored' }, { result: 'using' }]);

    (restoreFromStore as jest.Mock).mockResolvedValue(undefined);
    await press('구매 복원');
    expect(screen()).toContain('스토어에 연결하지 못했어요');
  });
});

describe('스토어에 닿지 못할 때', () => {
  it('두 번 저절로 다시 묻고, 그래도 안 되면 「이용권 다시 불러오기」 — 원인을 남긴다', async () => {
    mockProducts = UNCONFIRMED;
    mockProblem = { code: 'query-product', responseCode: 12 };
    await open();
    expect(screen()).toContain('값을 불러오는 중');
    await act(async () => void jest.advanceTimersByTime(1500));
    await act(async () => void jest.advanceTimersByTime(3000));
    expect(button('시작하기')).toBeUndefined();
    expect(events('store_unavailable')).toEqual([{ reason: 'my', code: 'query-product', rc: 12 }]);
    await press('이용권 다시 불러오기');
    expect(Math.max(...mockAttempts)).toBe(3);
    // 화면에는 확인되지 않은 값을 적지 않는다
    expect(screen()).not.toContain('3,900원');
  });

  it('스토어 앱이 오래돼(-2) 확인하지 못하면 할 일을 바로 알린다', async () => {
    mockProducts = UNCONFIRMED;
    mockProblem = { code: 'query-product', responseCode: -2 };
    await open();
    expect(screen()).toContain('스토어 앱이 오래돼서');
    expect(button('이용권 다시 불러오기')).toBeDefined();
    expect(screen()).not.toContain('Google Play');
  });

  it.each([
    ['하루 이용권이 빠졌으면', [{ ...DAY, available: false }, WEEK, YEAR], '9,900원으로 7일 무제한 시작하기'],
    ['구독 쪽 조회만 답을 받지 못했으면', [DAY, { ...WEEK, available: undefined }, { ...YEAR, available: undefined }], '3,900원으로 하루 무제한 시작하기'],
  ])('%s 확인된 것을 팔면서 뒤에서 다시 묻는다', async (_name, products, title) => {
    mockProducts = products;
    await open();
    expect(button(title)).toBeDefined();
    await act(async () => void jest.advanceTimersByTime(1500));
    expect(events('store_retry')).toEqual([{ reason: 'my', attempt: 1 }]);
    expect(events('store_unavailable')).toEqual([]);
  });
});

it('AI 답이 멈춘 동안에는 값도 결제 버튼도 없다', async () => {
  useAppStore.setState({ usage: EXHAUSTED, aiTrouble: { since: T - 60 * MIN, last: T - MIN } });
  await open();
  expect(screen()).toContain('지금 답장이 잠시 멈춰 있어요');
  expect(rows()).toHaveLength(0);
  expect(button('시작하기')).toBeUndefined();
  expect(events('sell_stopped')).toEqual([{ reason: 'my' }]);
  expect(events('sale_offer_start')).toEqual([]);
});
