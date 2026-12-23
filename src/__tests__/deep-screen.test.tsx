/**
 * 속마음 결과서 화면과 대화방 카드 (1.7.0)
 * - 만드는 것은 무료 — 횟수도 결과서도 쓰지 않고, 실패해도 잃는 것이 없다
 * - 잠긴 동안에는 가린 글이 화면 어디에도(화면 읽기 라벨까지) 없다. 사면 보던 자리에서 그대로 열린다
 * - 화면을 떠나도 이어서 만들고, 산 뒤 앱이 꺼졌다 켜져도 열 수 있다
 * - 상대가 거절한 대화와 AI 가 멈춘 동안에는 값도 결제 버튼도 없다
 * - 스토어에 상품이 없으면(심사 중·웹) 화면·카드·메뉴 어디에도 결과서 이야기가 없다
 */
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import DeepReportScreen from '@/app/crush/[id]/report';
import { DeepCard } from '@/components/report/deep-card';
import { useReportEntry } from '@/hooks/use-report-way';
import { deepReportContent } from '@/lib/ai-report';
import { track } from '@/lib/analytics';
import { currentQuota } from '@/lib/billing/gate';
import { EMPTY_USAGE, EMPTY_WALLET } from '@/lib/billing/quota';
import { CoachError, requestAi } from '@/lib/coach-client';
import { useDeepJobs } from '@/lib/deep-job';
import { normalizeDeepReport, type DeepReport, type DeepReportOutput } from '@/lib/deep-report';
import type { ChatMessage, CoachAnalysis, Crush } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
const mockRouter = { push: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({ id: 'c1' }), Stack: { Screen: () => null } }));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  const entering: Record<string, () => unknown> = {};
  for (const name of ['delay', 'duration', 'springify', 'damping']) entering[name] = () => entering;
  const same = (t: number) => t;
  const target = (value: unknown) => value;
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, createAnimatedComponent: target },
    FadeIn: entering,
    FadeOut: entering,
    FadeInDown: entering,
    FadeInUp: entering,
    ZoomIn: entering,
    Easing: { linear: same, out: () => same, inOut: () => same, quad: same, cubic: same },
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useAnimatedStyle: (style: () => object) => style(),
    withSpring: target,
    withTiming: target,
    withRepeat: target,
    interpolate: target,
    runOnJS: target,
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: Object.assign(() => null, { glyphMap: {} }) }));
jest.mock('expo-image', () => ({ Image: () => null }));
const mockCopy = jest.fn(async (_text: string) => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), contentLoggingEnabled: () => false, currentSessionId: () => '' }));
jest.mock('@/lib/supabase', () => ({ authAvailable: true }));
jest.mock('@/lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('@/components/fx/celebration', () => ({ useCelebrate: () => jest.fn() }));
const mockToast = jest.fn();
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: mockToast }) }));
jest.mock('@/lib/images', () => ({ encodeForModel: async () => ({ base64: 'QUJD', mediaType: 'image/jpeg' }) }));
let mockBilling = true;
jest.mock('@/lib/billing/iap', () => ({
  get billingSupported() {
    return mockBilling;
  },
}));
let mockProducts: unknown[] | null = null;
jest.mock('@/hooks/use-plan-products', () => ({ usePlanProducts: () => mockProducts }));
jest.mock('@/lib/coach-client', () => {
  class CoachError extends Error {}
  return { CoachError, requestAi: jest.fn(), requireAiConsent: jest.fn(async () => {}), aiRouteOf: () => null };
});

const ID = 'c1';
const T = new Date(2026, 11, 23, 21, 40).getTime();
const METRICS = { frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 24, left: 0, right: 0, bottom: 48 } };
const DAY = { plan: 'day', productId: 'mylovecoach.pass.day', displayPrice: '₩3,900', available: true };
const ON_SALE = [DAY, { plan: 'report', productId: 'mylovecoach.report.1', displayPrice: '₩6,900', available: true }];
const LEGACY = { headline: '다정파', keywords: ['다정'], personality: '신중해요.', textingStyle: '성실해요.', greenFlags: ['먼저 연락해요'], redFlags: [], interests: [], strategy: ['질문하기'], roadmap: [], innerThought: '기다려지네', compatibility: 72, compatibilityNote: '리듬이 맞아요.' };

const RAW: DeepReportOutput = {
  last: { who: 'me', quote: '이번 주말에 뭐해?', ago: '37시간째 답이 없어요' },
  changes: [{ what: '답장 간격', before: '삼 분 안쪽', now: '네 시간 넘게' }],
  evidence: [
    { kind: 'good', who: 'them', quote: '12월 안에 가자 꼭', meaning: '기한을 스스로 정했어요.', weight: 3 },
    { kind: 'bad', who: 'them', quote: '다음 주에 보고 말해줄게', meaning: '날짜를 비워 두었어요.', weight: 2 },
    { kind: 'bad', who: 'event', quote: '질문 뒤로 조용함', meaning: '읽고도 멈췄어요.', weight: 1 },
  ],
  refusal: false,
  headline: '호감은 남아 있지만 날짜 앞에서 멈춰 있어요',
  confidence: 'mid',
  confidenceNote: '열흘 치 대화를 보고 썼어요.',
  feelings: '좋아하는 마음은 그대로예요.\n다만 요즘은 여유가 없어요.',
  missed: '그 사람이 말한 때는 바로 지금이에요.',
  innerVoice: '와인바 가긴 가야 되는데',
  warmsUp: ['설명을 듣고 먼저 칭찬했어요'],
  coolsDown: ['낮에 묻자 답이 밀렸어요'],
  stageNow: '두 번 만난 썸이에요.',
  stageNext: '세 번째 약속이 필요해요.',
  messages: [
    { when: '내일 점심쯤', text: '오빠 오늘 이브래 ㅋㅋ', why: '재촉하지 않아요' },
    { when: '밝게 답하면', text: '삼십일 저녁 어때?', why: '스스로 정한 기한이에요' },
  ],
  donts: [{ dont: '읽은 걸 짚기', instead: '새 이야기로 열기' }],
  plan: [{ when: '12/24', action: '한 번만 보내요.' }],
  ifSilent: '새해까지 기다렸다가 멈춰요.',
};
const DEEP = normalizeDeepReport(RAW);
/** 돈을 내야 보이는 글 — 잠긴 화면에 하나라도 있으면 안 된다 */
const PAID = [
  ...DEEP.evidence.slice(1).flatMap((e) => [e.quote, e.meaning]),
  '좋아하는 마음', '여유가 없어요', DEEP.missed, DEEP.innerVoice, ...DEEP.warmsUp, ...DEEP.coolsDown, DEEP.stageNow, DEEP.stageNext, DEEP.ifSilent,
  ...DEEP.messages.flatMap((m) => [m.when, m.text, m.why]), ...DEEP.donts.flatMap((d) => [d.dont, d.instead]), ...DEEP.plan.map((p) => p.action), ...DEEP.changes.flatMap((c) => [c.before, c.now]),
];

const ANALYSIS: CoachAnalysis = {
  summary: '흐름이 좋아요.',
  temperature: 'warm',
  interestScore: 60,
  signals: [
    { kind: 'good', quote: '패딩 입었어?', why: '먼저 챙겼어요', weight: 1 },
    { kind: 'good', quote: '다음엔 내가 데려갈게', why: '약속을 먼저 꺼냈어요', weight: 3 },
  ],
  insights: [],
  replies: [],
  nextStep: '',
  warnings: [],
};
const CRUSH: Crush = { id: ID, name: '지훈', gender: 'male', relationship: 'talking', style: [], notes: '', createdAt: 1, updatedAt: 1 };
const talk = (at: number, analysis: Partial<CoachAnalysis> = {}, over: Partial<ChatMessage> = {}): ChatMessage[] => [
  { id: `u${at}`, crushId: ID, role: 'user', createdAt: at, imageUri: `file:///${at}.jpg`, imageHash: String(at) },
  { id: `a${at}`, crushId: ID, role: 'coach', createdAt: at + 1, analysis: { ...ANALYSIS, ...analysis }, ...over },
];

let renderer: ReactTestRenderer | undefined;
const store = () => useAppStore.getState();
const request = jest.mocked(requestAi) as unknown as jest.Mock<Promise<DeepReport>>;
const events = (name: string) => jest.mocked(track).mock.calls.filter((c) => c[0] === name).map((c) => c[1]);
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const screen = () => textOf(renderer!.root);
const button = (label: string) => {
  const found = renderer!.root.findAll((n) => typeof n.props.onPress === 'function' && !n.props.disabled && textOf(n).includes(label));
  return found[found.length - 1] as ReactTestInstance | undefined;
};
const press = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`「${label}」 버튼이 없어요\n${screen()}`);
  await act(async () => {
    target.props.onPress({ nativeEvent: {} });
    await flush();
  });
};
const mount = (what = <DeepReportScreen />) => {
  act(() => {
    renderer = create(<SafeAreaProvider initialMetrics={METRICS}>{what}</SafeAreaProvider>);
  });
};
/** 만들어 둔 결과서를 저장한다 (저장소의 set 은 약속을 돌려주므로 act 에 넘기지 않는다) */
const save = (data = DEEP) =>
  act(() => {
    store().saveDeepReport(ID, data, 1);
  });
/** 답을 붙잡아 두고, 준비되면 내보낸다 */
function hold() {
  let release: (report: DeepReport) => void = () => {};
  request.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  return (report = DEEP) =>
    act(async () => {
      release(report);
      await flush();
    });
}

beforeEach(() => {
  jest.useFakeTimers({ now: T, doNotFake: ['setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick'] });
  jest.mocked(track).mockClear();
  request.mockReset();
  mockRouter.push.mockClear();
  mockRouter.dismissTo.mockClear();
  mockToast.mockClear();
  mockBilling = true;
  mockProducts = ON_SALE;
  useDeepJobs.setState({ [ID]: undefined });
  store().resetAll();
  useAppStore.setState({ hydrated: true, premium: null, team: null, member: null, aiTrouble: null, usage: EMPTY_USAGE, wallet: EMPTY_WALLET, introArm: 'off', introStartedAt: null, crushes: { [ID]: CRUSH }, messages: { [ID]: talk(T - 60_000) } });
  store().setUser({ name: '은서', gender: 'female', style: [], defaultTone: 'natural', createdAt: 0 });
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  jest.useRealTimers();
});

describe('만들기', () => {
  it('무엇이 나오고 무엇을 읽고 얼마인지 먼저 밝힌 뒤에 만든다. 만드는 데 횟수도 결과서도 쓰지 않는다', async () => {
    mount();
    expect(screen()).toContain('지훈님은 지금\n나를 어떻게 볼까');
    expect(screen()).toContain('캡처 1장 · 코칭 1번');
    expect(screen()).toContain('앞부분은 무료예요 · 전체 보기 6,900원');
    expect(events('offer_seen')).toEqual([{ surface: 'report', reason: 'report', guest: true, plans: 'report', sale: false, ask: 'none' }]);

    const left = currentQuota().remaining;
    const answer = hold();
    await press('결과서 만들기');
    expect(screen()).toContain('결과서를 쓰고 있어요');
    expect(request).toHaveBeenCalledWith('deep', expect.objectContaining({ images: [{ base64: 'QUJD', mediaType: 'image/jpeg', at: T - 60_000 }], now: T }), expect.anything());
    await answer();
    expect(screen()).toContain(DEEP.headline);
    expect(currentQuota().remaining).toBe(left);
    expect(events('deep_make')).toEqual([{ captures: 1, chat: false }]);
    expect(events('deep_ready')).toEqual([{ sec: 0 }]);
    expect(events('deep_locked_view')).toHaveLength(1);
  });

  it('실패하면 돈도 횟수도 쓰지 않았다고 알리고 다시 만들 수 있다', async () => {
    mount();
    request.mockRejectedValueOnce(Object.assign(new CoachError('AI 서버와 통신하지 못했어요.', 'server'), { code: 'server' }));
    await press('결과서 만들기');
    expect(screen()).toContain('AI 서버와 통신하지 못했어요.');
    expect(screen()).toContain('돈도 횟수도 쓰지 않았어요.');
    expect(events('deep_fail')).toEqual([{ code: 'server' }]);
    expect(store().aiTrouble).not.toBeNull();
    request.mockResolvedValueOnce(DEEP);
    await press('다시 만들기');
    expect(screen()).toContain(DEEP.headline);
    expect(store().aiTrouble).toBeNull();
  });

  it('너무 자주 만들어 막힌 것은 AI 장애로 적지 않는다 — 이용권 판매가 멈추지 않게', async () => {
    mount();
    request.mockRejectedValueOnce(Object.assign(new CoachError('결과서를 너무 자주 만들고 있어요.', 'rate_limit'), { code: 'rate_limit' }));
    await press('결과서 만들기');
    expect(screen()).toContain('결과서를 너무 자주 만들고 있어요.');
    expect(store().aiTrouble).toBeNull();
    expect(screen()).toContain('앞부분은 무료예요 · 전체 보기 6,900원');
  });

  it('자료가 상한을 넘으면 「최근」이라고 밝힌다 — 처음부터 다 읽는 것처럼 말하지 않는다', () => {
    const many = Array.from({ length: 16 }, (_, i) => talk(T - (20 - i) * 60_000)).flat();
    useAppStore.setState({ messages: { [ID]: many } });
    mount();
    expect(screen()).toContain('최근 캡처 3장 · 최근 코칭 15번');
    expect(screen()).not.toContain('처음부터');
  });

  it('화면을 떠나도 이어서 만들고, 다 되면 알린다', async () => {
    mount();
    const answer = hold();
    await press('결과서 만들기');
    act(() => renderer!.unmount());
    await answer();
    expect(store().crushes[ID].deep?.data).toEqual(DEEP);
    expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('속마음 결과서가 나왔어요'), 'success');
    mount();
    expect(screen()).toContain(DEEP.headline);
  });

  it('나갔다 돌아와서 기다리면 쓰는 중이 이어 보이고, 다 되면 알림 없이 바로 보인다', async () => {
    mount();
    const answer = hold();
    await press('결과서 만들기');
    act(() => renderer!.unmount());
    mount();
    expect(screen()).toContain('결과서를 쓰고 있어요');
    await answer();
    expect(screen()).toContain(DEEP.headline);
    expect(mockToast).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('만드는 사이 상대를 지우면 결과를 버린다', async () => {
    mount();
    const answer = hold();
    await press('결과서 만들기');
    act(() => {
      store().removeCrush(ID);
    });
    await answer();
    expect(store().crushes[ID]).toBeUndefined();
    expect(useDeepJobs.getState()[ID]).toBeUndefined();
  });

  it('읽을 대화가 없으면 캡처부터 올리게 한다', async () => {
    useAppStore.setState({ messages: { [ID]: [] } });
    mount();
    expect(screen()).not.toContain('6,900원');
    await press('대화 캡처 올리기');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/crush/[id]', params: { id: ID } });
    expect(events('offer_seen')).toEqual([]);
  });

  it('비밀 상담에서는 만들지 않는다 (나가면 지워진다)', () => {
    useAppStore.setState({ crushes: { [ID]: { ...CRUSH, secret: true } } });
    mount();
    expect(screen()).toContain('비밀 상담은 결과서를 만들 수 없어요');
  });
});

describe('상품이 없는 곳 (심사 중인 스토어·웹)', () => {
  /** 대화방 머리말이 결과서 버튼을 보일지 */
  const entry = () => {
    let shown = false;
    const Probe = () => {
      shown = useReportEntry(ID);
      return null;
    };
    mount(<Probe />);
    return shown;
  };
  const noProduct: [string, () => void][] = [
    ['스토어에 결과서 상품이 없다', () => void (mockProducts = [DAY, { ...ON_SALE[1], available: false }])],
    ['스토어에 묻는 중이다', () => void (mockProducts = null)],
    ['웹이다', () => void (mockBilling = false)],
  ];

  it.each(noProduct)('%s — 화면에도 메뉴에도 결과서 이야기가 없다', (_why, setUp) => {
    setUp();
    expect(entry()).toBe(false);
    act(() => renderer!.unmount());
    mount();
    expect(screen()).not.toMatch(/결과서|원/);
    expect(events('offer_seen')).toEqual([]);
  });

  it('예전 보고서를 가진 사람은 그것만 펼쳐서 볼 수 있다', () => {
    mockProducts = [DAY];
    useAppStore.setState({ crushes: { [ID]: { ...CRUSH, report: { data: LEGACY, at: T, basedOn: 1 } } } });
    expect(entry()).toBe(true);
    act(() => renderer!.unmount());
    mount();
    expect(screen()).toContain('질문하기');
    expect(screen()).not.toContain('결과서');
  });

  it('상품이 있거나, 가진 결과서가 있거나, 무제한이면 메뉴를 보인다', () => {
    expect(entry()).toBe(true);
    act(() => renderer!.unmount());
    mockProducts = [DAY];
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } });
    expect(entry()).toBe(true);
    act(() => renderer!.unmount());
    useAppStore.setState({ wallet: EMPTY_WALLET, team: { label: '팀', verifiedAt: T } });
    expect(entry()).toBe(true);
  });

  it('만들어 둔 것은 상품이 사라져도 앞부분을 볼 수 있다. 스토어에 닿지 못한 것이면 다시 확인할 수 있다', () => {
    save();
    mockProducts = [];
    mount();
    expect(screen()).toContain(DEEP.headline);
    expect(button('다시 확인')).toBeDefined();
    act(() => renderer!.unmount());
    mockProducts = [DAY];
    mount();
    expect(screen()).toContain('지금은 스토어에서 전체 보기를 열 수 없어요');
    expect(button('다시 확인')).toBeUndefined();
  });
});

describe('잠긴 결과서', () => {
  beforeEach(() => {
    save();
  });

  it('결론과 첫 근거는 그대로, 나머지는 제목과 개수만 — 가린 글은 화면에도 화면 읽기 라벨에도 없다', () => {
    mount();
    const shown = screen();
    for (const open of [DEEP.headline, DEEP.confidenceNote, '12월 안에 가자 꼭', '기한을 스스로 정했어요.']) expect(shown).toContain(open);
    for (const title of ['그렇게 본 근거 3개', '근거가 2개 더 있어요', '지금 보낼 말 2개', '놓치기 쉬운 것 하나', '하지 말 것 1가지와 대신 할 것', '앞으로 2주 계획 1단계', '처음과 지금, 달라진 것 1가지']) expect(shown).toContain(title);
    // 숫자도 가린다 — 관심도는 열어야 보인다
    expect(shown).not.toContain('%');
    const everything = JSON.stringify(renderer!.toJSON());
    for (const secret of PAID) expect(everything).not.toContain(secret);
    // 신고 시트에 실리는 글에도 없다
    for (const secret of PAID) expect(deepReportContent(DEEP, false)).not.toContain(secret);
  });

  it('값을 누르면 결제 시트로 가고, 사면 보던 자리에서 그대로 열린다', async () => {
    mount();
    // 이 기기에만 남는다는 것을 사기 전에 밝힌다
    expect(screen()).toContain('이 기기에서 계속 볼 수 있어요');
    await press('6,900원으로 전체 보기');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/unlock', params: { reason: 'report', crushId: ID } });
    // 결제 시트가 하는 일: 충전 → 열기
    act(() => {
      store().grantConsumable('report', 'tx1');
      store().openDeepReport(ID);
    });
    for (const paid of PAID) expect(screen()).toContain(paid);
    expect(screen()).toContain(`${DEEP.score}%`);
    expect(events('deep_open')).toEqual([{ how: 'bought' }]);
    expect(store().wallet.reports).toBe(0);
  });

  it('산 뒤 앱이 꺼졌다 켜졌으면(결과서는 충전, 아직 안 열림) 가진 결과서로 연다', async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } });
    mount();
    expect(events('offer_seen')).toEqual([]);
    await press('결과서 1건으로 열기');
    expect(screen()).toContain(DEEP.feelings.split('\n')[0]);
    expect(events('deep_open')).toEqual([{ how: 'owned' }]);
    expect(store().wallet.reports).toBe(0);
  });

  it('1년권·팀원이면 저절로 열리고 가진 결과서를 쓰지 않는다', () => {
    useAppStore.setState({ team: { label: '팀', verifiedAt: T }, wallet: { ...EMPTY_WALLET, reports: 1 } });
    mount();
    expect(screen()).toContain(DEEP.missed);
    expect(store().crushes[ID].deep?.opened).toBe(true);
    expect(events('deep_open')).toEqual([{ how: 'premium' }]);
    expect(store().wallet.reports).toBe(1);
  });

  it('쓴 뒤에 새 대화가 생겼으면 옛것을 팔기 전에 무료로 새로 쓰게 한다', async () => {
    jest.setSystemTime(T + 60_000);
    useAppStore.setState({ messages: { [ID]: [...talk(T - 60_000), ...talk(T + 30_000)] } });
    mount();
    request.mockResolvedValueOnce(normalizeDeepReport({ ...RAW, headline: '이제 날짜가 잡혔어요' }));
    await press('무료로 새로 쓰기');
    expect(screen()).toContain('이제 날짜가 잡혔어요');
    // 열지 않은 옛 결과서는 남기지 않는다
    expect(store().crushes[ID].deepPast).toBeUndefined();
  });
});

describe('상대가 거절한 대화 — 값을 받지 않는다', () => {
  /** 어제 거절을 읽은 캡처 */
  const no = talk(T - 60_000, { refusal: true });
  const noPrice = () => {
    expect(screen()).not.toContain('원으로');
    expect(screen()).not.toContain('6,900');
    expect(events('offer_seen')).toEqual([]);
  };

  it('만들기 전에도 값을 보이지 않고, 결과서가 거절로 읽지 않았어도 처음부터 다 열린다', async () => {
    useAppStore.setState({ messages: { [ID]: no } });
    mount();
    noPrice();
    expect(screen()).toContain('상대가 거절한 대화에는 돈을 받지 않아요');
    expect(screen()).toContain('마지막으로 보낼 말');
    expect(screen()).not.toContain('지금 보낼 말 3개');
    request.mockResolvedValueOnce(DEEP);
    await press('결과서 만들기');
    expect(screen()).toContain(DEEP.missed);
    expect(events('deep_locked_view')).toEqual([]);
    noPrice();
  });

  it('거절 앞에 써 둔 잠긴 결과서는 팔지 않고, 무료로 새로 쓰게만 한다', async () => {
    save();
    jest.setSystemTime(T + 60_000);
    // 가진 결과서가 있어도 쓰지 않는다
    useAppStore.setState({ messages: { [ID]: [...talk(T - 60_000), ...talk(T + 30_000, { refusal: true })] }, wallet: { ...EMPTY_WALLET, reports: 1 } });
    mount();
    noPrice();
    expect(button('결과서 1건으로 열기')).toBeUndefined();
    expect(screen()).toContain('이 결과서는 상대가 거절하기 전에 쓴 글이에요');
    request.mockResolvedValueOnce(normalizeDeepReport({ ...RAW, refusal: true, headline: '분명한 거절이에요' }));
    await press('무료로 새로 쓰기');
    expect(screen()).toContain('분명한 거절이에요');
    expect(screen()).toContain(DEEP.ifSilent);
    expect(store().wallet.reports).toBe(1);
  });

  it('거절 결과서 뒤에 새 대화가 생겨도 새 결과서에 값을 붙이지 않는다', async () => {
    save(normalizeDeepReport({ ...RAW, refusal: true, headline: '분명한 거절이에요' }));
    jest.setSystemTime(T + 60_000);
    useAppStore.setState({ messages: { [ID]: [...no, ...talk(T + 30_000)] } });
    mount();
    expect(screen()).toContain('지금 결과서는 그대로 남아요 · 새 결과서도 무료예요');
    noPrice();
    request.mockResolvedValueOnce(normalizeDeepReport({ ...RAW, headline: '다시 이야기를 시작했어요' }));
    await press('새 대화까지 넣어 다시 만들기');
    expect(screen()).toContain('다시 이야기를 시작했어요');
    expect(screen()).toContain(DEEP.missed);
  });

  it('다정한 말에도 하트와 「관심」을 붙이지 않는다', () => {
    save(normalizeDeepReport({ ...RAW, refusal: true }));
    mount();
    expect(screen()).toContain('예의로 한 말');
    expect(screen()).not.toContain('관심');
  });
});

describe('AI 가 멈춘 동안', () => {
  beforeEach(() => {
    useAppStore.setState({ aiTrouble: { since: T - 60_000, last: T - 60_000 } });
  });

  it('잠긴 결과서에 값과 결제 버튼을 두지 않고 까닭을 알린다. 돌아오면 다시 판다', () => {
    save();
    mount();
    expect(screen()).not.toContain('6,900원');
    expect(screen()).toContain('지금 AI가 잠시 멈춰 있어요');
    expect(events('offer_seen')).toEqual([]);
    act(() => {
      store().noteAiSuccess();
    });
    expect(button('6,900원으로 전체 보기')).toBeDefined();
    expect(events('offer_seen')).toHaveLength(1);
  });

  it('만들기는 해 볼 수 있지만 값은 적지 않는다', () => {
    mount();
    expect(button('결과서 만들기')).toBeDefined();
    expect(screen()).not.toContain('6,900원');
  });

  it('가진 결과서는 그대로 열 수 있다 — 이미 써 둔 글이라 AI 가 필요 없다', async () => {
    save();
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } });
    mount();
    await press('결과서 1건으로 열기');
    expect(screen()).toContain(DEEP.missed);
  });
});

describe('열린 결과서', () => {
  const openOne = () =>
    act(() => {
      useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } });
      store().saveDeepReport(ID, DEEP, 1);
      store().openDeepReport(ID);
    });

  it('보낼 말을 복사하고, 끝에서 대화방으로 이어 간다', async () => {
    openOne();
    mount();
    await press('복사');
    expect(mockCopy).toHaveBeenCalledWith('삼십일 저녁 어때?');
    await press('이어서 물어보기');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/crush/[id]', params: { id: ID } });
    // 같은 대화로 다시 만들어 결과서를 쓰게 하지 않는다
    expect(button('다시 만들기')).toBeUndefined();
  });

  it('새 대화까지 넣어 다시 만들어도 돈 낸 결과서는 남아 다시 볼 수 있다', async () => {
    openOne();
    jest.setSystemTime(T + 60_000);
    useAppStore.setState({ messages: { [ID]: [...talk(T - 60_000), ...talk(T + 30_000)] } });
    mount();
    expect(screen()).toContain('지금 결과서는 그대로 남아요 · 새 결과서 전체 보기 6,900원');
    request.mockResolvedValueOnce(normalizeDeepReport({ ...RAW, headline: '이제 날짜가 잡혔어요', missed: '새로 놓친 것' }));
    await press('새 대화까지 넣어 다시 만들기');
    expect(screen()).toContain('이제 날짜가 잡혔어요');
    expect(screen()).not.toContain('새로 놓친 것');
    await press('12월 23일 결과서');
    expect(screen()).toContain(DEEP.missed);
    await press('가장 최근 결과서로');
    expect(screen()).toContain('이제 날짜가 잡혔어요');
  });

  it('상대가 거절했다는 결과서는 팔지 않고 처음부터 다 보여 준다', () => {
    save(normalizeDeepReport({ ...RAW, refusal: true, headline: '분명한 거절이에요' }));
    mount();
    expect(screen()).toContain('분명한 거절이에요');
    // 「관심 있을 가능성 10%」도 붙이지 않는다 — 남은 가능성처럼 읽힌다
    expect(screen()).not.toContain('%');
    expect(screen()).toContain('마지막으로 보낼 말');
    expect(screen()).toContain(DEEP.ifSilent);
    expect(screen()).not.toContain('6,900원');
    expect(events('deep_open')).toEqual([]);
  });

  it('예전 상대 분석 보고서는 맨 아래에 접혀 있다', async () => {
    useAppStore.setState({ crushes: { [ID]: { ...CRUSH, report: { data: LEGACY, at: T, basedOn: 1 } } } });
    mount();
    expect(screen()).not.toContain('질문하기');
    await press('예전 보고서 보기');
    expect(screen()).toContain('질문하기');
    expect(screen()).toContain('대화 궁합 72점');
  });
});

describe('대화방 카드', () => {
  const card = () => mount(<DeepCard crushId={ID} />);

  it('방금 답의 가장 뚜렷한 신호 하나와 값을 보여 주고 결과서로 데려간다', async () => {
    card();
    expect(screen()).toContain('지훈님은 지금 나를 어떻게 볼까');
    expect(screen()).toContain('「다음엔 내가 데려갈게」');
    expect(screen()).not.toContain('패딩 입었어?');
    expect(screen()).toContain('앞부분 무료 · 전체 6,900원');
    await press('속마음 결과서 보기');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/crush/[id]/report', params: { id: ID } });
    expect(events('deep_card_view')).toHaveLength(1);
  });

  it('AI 가 멈춘 동안에는 값을 적지 않는다', () => {
    useAppStore.setState({ aiTrouble: { since: T - 60_000, last: T - 60_000 } });
    card();
    expect(screen()).toContain('앞부분 무료');
    expect(screen()).not.toContain('6,900원');
  });

  it('만들어 둔 것이 있으면 결론과 실제 개수를, 연 것은 한 줄로만', () => {
    save();
    card();
    expect(screen()).toContain(DEEP.headline);
    expect(screen()).toContain('근거 2개 더 · 보낼 말 2개');
    act(() => {
      useAppStore.setState({ wallet: { ...EMPTY_WALLET, reports: 1 } });
      store().openDeepReport(ID);
    });
    expect(screen()).toContain('속마음 결과서 · 12월 23일');
    expect(button('속마음 결과서 보기')).toBeUndefined();
  });

  it.each<[string, () => void]>([
    ['비밀 상담', () => useAppStore.setState({ crushes: { [ID]: { ...CRUSH, secret: true } } })],
    ['거절', () => useAppStore.setState({ messages: { [ID]: talk(T, { refusal: true }) } })],
    ['거절 뒤에 글로 이어 물은 답', () => useAppStore.setState({ messages: { [ID]: [...talk(T, { refusal: true }), { id: 'u9', crushId: ID, role: 'user', createdAt: T + 5, text: '그래도 방법 없을까?' }, { id: 'a9', crushId: ID, role: 'coach', createdAt: T + 6, analysis: ANALYSIS }] } })],
    ['못 읽은 캡처', () => useAppStore.setState({ messages: { [ID]: talk(T, { readable: false }) } })],
    ['읽은 대화 없음', () => useAppStore.setState({ messages: { [ID]: [] } })],
    ['잠긴 답', () => useAppStore.setState({ messages: { [ID]: talk(T, { replies: [{ tone: 'natural', text: '가', why: '' }, { tone: 'cool', text: '나', why: '' }] }, { preview: true }) } })],
    ['스토어에서 확인 안 됨', () => void (mockProducts = [])],
    ['웹', () => void (mockBilling = false)],
  ])('%s 이면 보이지 않는다', (_why, setUp) => {
    setUp();
    card();
    expect(renderer!.root.findByType(DeepCard).children).toEqual([]);
  });
});
