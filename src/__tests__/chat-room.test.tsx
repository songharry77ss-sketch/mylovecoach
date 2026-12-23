/**
 * 대화방 한 바퀴 (1.7.0) — 비회원 첫 답 → 잠긴 답 → 가입으로 열기 → 이용권, 그리고 거절당한 대화·못 읽은 캡처·처음 보는 상대.
 * 목록 끝 카드와 안내 줄, 결과서 카드가 늘 하나씩만, 맞는 때에 보이는지 본다.
 */
import { act } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import CrushChat from '@/app/crush/[id]';
import { track } from '@/lib/analytics';
import { paywallTarget } from '@/lib/billing/paywall-route';
import { dayKey, EMPTY_WALLET } from '@/lib/billing/quota';
import type { ChatMessage, CoachAnalysis, Crush } from '@/lib/types';
import { useAppStore, type AppState } from '@/store/app-store';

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
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: 'app-token', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => false }));
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { createElement, Fragment } = jest.requireActual('react');
  return {
    Stack: { Screen: () => createElement(Fragment, null) },
    useLocalSearchParams: () => ({ id: 'c1' }),
    useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), setParams: jest.fn(), dismissTo: jest.fn() }),
  };
});
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), trackScreen: jest.fn(), flushAnalytics: jest.fn(), contentLoggingEnabled: () => false, currentSessionId: () => 's', BASIC_LOG_VERSION: 3 }));
// 가입을 쓸 수 있는 빌드
jest.mock('@/lib/supabase', () => ({ authAvailable: true, supabase: null, authStorageKey: '' }));
jest.mock('@/hooks/use-day-offer', () => ({ useDayOffer: () => ({ price: '3,900원', regular: '3,900원', onSale: false }) }));
jest.mock('@/hooks/use-plan-products', () => ({ usePlanProducts: () => null, onSalePrice: () => null }));
jest.mock('@/components/auth/signup-card', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return { SignupCard: ({ title }: { title: string }) => createElement(RNText, null, title) };
});
jest.mock('@/components/report/deep-card', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return { DeepCard: () => createElement(RNText, null, '결과서 카드') };
});
const mockPick = jest.fn();
jest.mock('@/lib/images', () => ({ pickImage: () => mockPick(), encodeForModel: async () => ({ base64: 'QUJD', mediaType: 'image/jpeg' }), clearImageCaches: jest.fn(), deleteImageQuietly: jest.fn(), ImageReadError: class extends Error {} }));

const now = Date.now();
const ANSWER: CoachAnalysis = {
  readable: true,
  refusal: false,
  signals: [{ kind: 'good', quote: '밥은 먹었어?', why: '먼저 안부를 물었어요', weight: 2 }],
  summary: '관심은 있어요. 날짜를 정해 봐요.',
  temperature: 'warm',
  interestScore: 60,
  insights: ['먼저 물었어요.'],
  replies: [
    { tone: 'natural', text: '오빠 그럼 이번 주 금요일은 어때?', why: '', successRate: 74 },
    { tone: 'witty', text: '다음에가 금요일이지? 맞지?', why: '', successRate: 69 },
    { tone: 'cool', text: '나 금요일은 비는데 보자', why: '', successRate: 61 },
  ],
  nextStep: '금요일이 안 되면 다른 날을 물어요.',
  warnings: [],
};
const crush: Crush = { id: 'c1', name: '민수', gender: 'male', relationship: 'talking', style: [], notes: '', createdAt: 0, updatedAt: 0 };
const mine = (patch: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'u1', crushId: 'c1', role: 'user', createdAt: now - 60_000, text: '주말에 만나자고 할까?', ...patch });
const coach = (patch: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'a1', crushId: 'c1', role: 'coach', createdAt: now - 30_000, analysis: ANSWER, ...patch });
const MEMBER = { userId: 'u', provider: 'google', nickname: null, joinedAt: now - 60 * 60 * 1000 };

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
let screen: ReactTestRenderer | null = null;
const shown = () => screen!.root.findAllByType(Text).map((n) => textOf(n)).join('\n');
/** 화면 읽기 이름이 이것이거나, 글자가 이것으로 끝나는(안내 줄의 오른쪽 글자) 버튼 */
const button = (label: string) => screen!.root.findAll((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || textOf(n).endsWith(label)))[0];
const press = (label: string) =>
  act(async () => {
    button(label).props.onPress();
    await flush();
  });

async function enter(state: Partial<AppState>, messages: ChatMessage[], who: Partial<Crush> = {}) {
  useAppStore.setState({
    user: { name: '', gender: 'other', style: [], defaultTone: 'natural', createdAt: 0 },
    aiConsent: true,
    aiConsentProvider: 'relay2',
    aiConsentAt: 1,
    usage: { total: 99, day: dayKey(now), dayCount: 99 },
    wallet: EMPTY_WALLET,
    premium: null,
    team: null,
    member: null,
    previewDay: null,
    previewCount: 0,
    aiTrouble: null,
    signupNudgeDismissedAt: null,
    crushes: { c1: { ...crush, ...who } },
    messages: { c1: messages },
    ...state,
  });
  await act(async () => {
    screen = create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <CrushChat />
      </SafeAreaProvider>,
    );
    await flush();
  });
}

beforeAll(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ analysis: ANSWER }), headers: { get: () => null } })) as unknown as typeof fetch;
  for (let i = 0; i < 50 && !useAppStore.persist.hasHydrated(); i += 1) await act(flush);
});
beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  act(() => screen?.unmount());
  screen = null;
  jest.clearAllTimers();
});
afterAll(() => jest.useRealTimers());

it('비회원 첫 답 — 모두 열려 있고, 결과서 카드와 가입 권유가 이어진다', async () => {
  await enter({}, [mine(), coach()]);
  expect(shown()).toContain('다음에가 금요일이지? 맞지?');
  expect(shown()).toContain('결과서 카드');
  expect(shown()).toContain('답장 어땠어요? 가입하면 3회 더 무료');
  expect(shown()).toContain('무료 맛보기를 다 썼어요');
  await press('가입하면 3회 더 ›');
  expect(mockPush).toHaveBeenCalledWith(paywallTarget('banner'));
});

it('비회원 잠긴 답 — 같은 제안을 두 번 하지 않고, 카드와 안내 줄이 그 답을 여는 곳으로 보낸다', async () => {
  await enter({}, [mine(), coach({ preview: true })]);
  expect(shown()).not.toContain('다음에가 금요일이지');
  expect(shown()).not.toContain('결과서 카드');
  expect(shown()).not.toContain('답장 어땠어요');
  expect(shown()).toContain('추천 답장이 잠겨 있어요');
  await press('무료로 열기');
  expect(track).toHaveBeenCalledWith('lock_tap', { from: 'card', guest: true });
  expect(mockPush).toHaveBeenLastCalledWith(paywallTarget('unlock', { crushId: 'c1', messageId: 'a1' }));
  // 값을 눌렀으면 가입을 다시 권하지 않고 바로 결제로
  await press('가입 없이 하루 무제한 3,900원 ›');
  expect(mockPush).toHaveBeenLastCalledWith(paywallTarget('unlock', { crushId: 'c1', messageId: 'a1', buy: '1' }));
  await press('열기 ›');
  expect(track).toHaveBeenCalledWith('lock_tap', { from: 'bar', guest: true });
  expect(mockPush).toHaveBeenCalledTimes(3);
});

it('막 가입했으면 무료 1회로 열고, 「무료 3회가 생겼어요」로 이어 준다', async () => {
  await enter({ member: { ...MEMBER, joinedAt: now }, wallet: { ...EMPTY_WALLET, bonus: 3 }, usage: { total: 1, day: dayKey(now), dayCount: 0 } }, [mine(), coach({ preview: true })]);
  await press('무료 1회로 열기');
  expect(mockPush).not.toHaveBeenCalled();
  expect(useAppStore.getState().messages.c1[1].preview).toBe(false);
  expect(shown()).toContain('다음에가 금요일이지? 맞지?');
  expect(shown()).toContain('결과서 카드');
  expect(shown()).toContain('무료 3회가 생겼어요');
  expect(button('다른 답장 보기')).toBeTruthy();
  expect(button('다른 대화 올리기')).toBeTruthy();
});

it('이용권을 사면 이 방의 잠긴 답이 모두 열리고, 끝난 뒤에도 다시 잠기지 않는다', async () => {
  await enter({ member: MEMBER }, [mine(), coach({ preview: true }), mine({ id: 'u2' }), coach({ id: 'a2', preview: true })]);
  expect(button('추천 답장 열기')).toBeTruthy();
  await act(async () => {
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil: now + 60_000 } });
    await flush();
  });
  expect(useAppStore.getState().messages.c1.some((m) => m.preview)).toBe(false);
  await act(async () => {
    useAppStore.setState({ wallet: EMPTY_WALLET });
    await flush();
  });
  expect(shown()).toContain('다음에가 금요일이지? 맞지?');
  expect(shown()).toContain('오늘 무료를 다 썼어요');
  expect(shown()).toContain('하루 무제한 3,900원 ›');
});

it('「다른 답장 더 보기」로 받은 잠긴 답은 그 이유로 연다', async () => {
  await enter({ member: MEMBER }, [mine(), coach(), mine({ id: 'u2', text: '🔄 다른 답장 더 보기', variationOf: 'a1' }), coach({ id: 'a2', preview: true })]);
  await press('추천 답장 열기');
  expect(mockPush).toHaveBeenLastCalledWith(paywallTarget('regenerate', { crushId: 'c1', messageId: 'a2' }));
});

it('상대가 거절한 답은 잠그지도, 팔지도, 가입을 권하지도 않는다', async () => {
  const refused: CoachAnalysis = { ...ANSWER, refusal: true, temperature: 'cold', interestScore: 8, replies: [{ tone: 'sincere', text: '말해 줘서 고마워. 편하게 지내자', why: '' }] };
  await enter({ previewDay: dayKey(now), previewCount: 3 }, [mine(), coach({ analysis: refused, preview: true })]);
  expect(shown()).toContain('말해 줘서 고마워. 편하게 지내자');
  expect(shown()).not.toMatch(/열기|가입하면|무제한|이용권/);
  // 받을 횟수가 없으면 누르는 순간 결제로 가는 버튼도 두지 않는다
  expect(shown()).not.toContain('다른 답장 더 보기');
});

it('못 읽은 캡처 — 횟수를 쓰지 않았다고 말하고, 다시 올리면 적었던 글까지 같이 보낸다', async () => {
  await enter({ usage: { total: 0, day: '', dayCount: 0 } }, [mine({ imageUri: 'file:///list.png', text: '이 사람 관심 있어?' }), coach({ analysis: { ...ANSWER, readable: false, replies: [] } })]);
  expect(shown()).toContain('캡처에서 대화를 읽지 못했어요');
  expect(shown()).toContain('횟수는 쓰지 않았어요');
  expect(shown()).not.toContain('결과서 카드');
  mockPick.mockResolvedValue({ uri: 'file:///room.png', width: 1080, height: 2400 });
  await press('다시 올리기');
  await act(flush);
  expect(useAppStore.getState().messages.c1[2]).toMatchObject({ role: 'user', imageUri: 'file:///room.png', text: '이 사람 관심 있어?' });
});

it('처음 보는 상대 — 관계 하나만 고르면 저장하고, 그다음에 이름을 묻는다', async () => {
  await enter({ member: MEMBER }, [mine(), coach()], { name: '상대' });
  expect(shown()).toContain('누구랑 한 대화예요?');
  expect(button('이름도 알려주기')).toBeUndefined();
  await press('소개팅');
  expect(useAppStore.getState().crushes.c1).toMatchObject({ relationship: 'blind_date', relationshipSet: true });
  await press('이름도 알려주기');
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/crush/[id]/edit', params: { id: 'c1' } });
});
