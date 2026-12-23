/**
 * 결제 루프
 * - A/B 「처음 5분 무제한」(2026-11-17): 실험군은 첫 코칭이 끝난 순간부터 5분 동안 횟수를 깎지 않는다(첫 코칭은 1회 깎임). 대조군·실험 전 기기는 그대로
 * - 결제로 보내는 길은 하나(lib/billing/paywall-route) — 막힌 순간은 결제 시트(/unlock), 구경은 결제 화면(/paywall)
 * - 채팅 입력창 안내 줄은 체험 남은 시간을 스스로 줄여 보여 준다
 */
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { Composer } from '@/components/coach/composer';
import { track } from '@/lib/analytics';
import { currentQuota, isUnlimited } from '@/lib/billing/gate';
import { openAsked, paywallTarget } from '@/lib/billing/paywall-route';
import { INTRO_FREE_MS } from '@/lib/billing/plans';
import { EMPTY_USAGE, EMPTY_WALLET, quotaLabel, quotaStatus } from '@/lib/billing/quota';
import type { ChatMessage, CoachAnalysis } from '@/lib/types';
import { introUntil, useAppStore } from '@/store/app-store';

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
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useIsFocused: () => true,
}));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  const entering: Record<string, () => unknown> = {};
  for (const name of ['delay', 'duration', 'springify', 'damping']) entering[name] = () => entering;
  const same = (t: number) => t;
  const last = (...values: unknown[]) => values[values.length - 1];
  const target = (value: unknown) => value;
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, ScrollView: RN.ScrollView, createAnimatedComponent: target },
    FadeIn: entering,
    FadeOut: entering,
    FadeInDown: entering,
    FadeInUp: entering,
    SlideInDown: entering,
    ZoomIn: entering,
    Easing: { out: () => same, in: () => same, inOut: () => same, back: () => same, cubic: same, quad: same, ease: same, linear: same, sin: same },
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useAnimatedStyle: (style: () => object) => style(),
    useAnimatedReaction: () => {},
    useReducedMotion: () => false,
    withDelay: last,
    withSequence: last,
    withSpring: target,
    withTiming: target,
    withRepeat: target,
    interpolate: target,
    interpolateColor: () => 'transparent',
    runOnJS: target,
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: Object.assign(() => null, { glyphMap: {} }) }));
jest.mock('expo-linear-gradient', () => {
  const { View } = jest.requireActual('react-native');
  return { LinearGradient: View };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ authAvailable: false }));
jest.mock('@/components/fx/celebration', () => ({ useCelebrate: () => jest.fn() }));
jest.mock('@/lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
let mockBilling = true;
jest.mock('@/lib/billing/iap', () => ({
  get billingSupported() {
    return mockBilling;
  },
  lastStoreProblem: () => null,
}));
const MIN = 60 * 1000;
const T = new Date(2026, 10, 17, 21, 0, 0).getTime();
let now = T;
const tracked = track as jest.Mock;

beforeEach(() => {
  now = T;
  mockBilling = true;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  tracked.mockClear();
  useAppStore.setState({
    usage: EMPTY_USAGE,
    wallet: EMPTY_WALLET,
    premium: null,
    team: null,
    member: null,
    saleOfferStartedAt: null,
    introArm: 'off',
    introStartedAt: null,
    user: { name: '민준', gender: 'male', style: [], defaultTone: 'natural', emoji: 'on', createdAt: 1 },
  });
});
afterEach(() => jest.restoreAllMocks());

describe('A/B 「처음 5분 무제한」', () => {
  it('실험군: 첫 코칭은 1회 깎이고 그 순간부터 5분 동안은 깎지 않는다 → 5분 뒤 다시 깎인다', () => {
    useAppStore.setState({ introArm: 'on' });
    useAppStore.getState().consumeQuota();
    expect(useAppStore.getState().usage.total).toBe(1);
    expect(useAppStore.getState().introStartedAt).toBe(T);
    expect(tracked).toHaveBeenCalledWith('intro_start', { min: INTRO_FREE_MS / MIN });
    expect(currentQuota(T + 1000)).toMatchObject({ kind: 'intro', until: T + INTRO_FREE_MS });
    expect(isUnlimited(currentQuota(T + 1000))).toBe(true);

    now = T + 4 * MIN;
    useAppStore.getState().consumeQuota();
    useAppStore.getState().consumeQuota();
    expect(useAppStore.getState().usage.total).toBe(1);

    now = T + INTRO_FREE_MS;
    expect(currentQuota(now).kind).not.toBe('intro');
    useAppStore.getState().consumeQuota();
    expect(useAppStore.getState().usage.total).toBe(2);
    // 체험은 한 번뿐 — 다시 시작하지 않는다
    expect(useAppStore.getState().introStartedAt).toBe(T);
    expect(tracked.mock.calls.filter((c) => c[0] === 'intro_start')).toHaveLength(1);
  });

  it('대조군·실험 전 기기는 지금 규칙 그대로', () => {
    for (const arm of ['off', 'na'] as const) {
      useAppStore.setState({ introArm: arm, introStartedAt: null, usage: EMPTY_USAGE });
      useAppStore.getState().consumeQuota();
      useAppStore.getState().consumeQuota();
      expect(useAppStore.getState().usage.total).toBe(2);
      expect(useAppStore.getState().introStartedAt).toBeNull();
      expect(introUntil(useAppStore.getState())).toBe(0);
    }
  });

  it('체험 중 상태·문구', () => {
    const s = quotaStatus(null, EMPTY_USAGE, T, EMPTY_WALLET, null, undefined, T + 3 * MIN);
    expect(s).toEqual({ kind: 'intro', remaining: Infinity, until: T + 3 * MIN });
    expect(quotaLabel(s)).toContain('무제한 체험 중');
    // 하루 이용권이 있으면 그쪽이 먼저
    expect(quotaStatus(null, EMPTY_USAGE, T, { ...EMPTY_WALLET, passUntil: T + MIN }, null, undefined, T + 3 * MIN).kind).toBe('pass');
  });
});

describe('결제로 보내는 길 (paywall-route)', () => {
  const exhaust = () => useAppStore.setState({ usage: { total: 99, day: '2026-11-17', dayCount: 99 } });

  it('방금 하려던 일이 막혔으면 그 자리에서 올라오는 시트 — 무엇이 막혔는지 함께 넘긴다', () => {
    exhaust();
    for (const reason of ['quota', 'regenerate', 'report', 'practice', 'mind', 'unlock'] as const) expect(paywallTarget(reason).pathname).toBe('/unlock');
    expect(paywallTarget('unlock', { crushId: 'c1', messageId: 'm1' })).toEqual({ pathname: '/unlock', params: { reason: 'unlock', crushId: 'c1', messageId: 'm1' } });
  });

  it('안내 줄·홈 알약은 무료를 다 쓴 사람만 시트, 무료가 남았으면 결제 화면', () => {
    expect(paywallTarget('banner').pathname).toBe('/paywall');
    exhaust();
    expect(paywallTarget('banner').pathname).toBe('/unlock');
    expect(paywallTarget('upsell').pathname).toBe('/unlock');
  });

  it('구경(마이)과 곧 끝나는 이용권(renew)은 결제 화면', () => {
    exhaust();
    expect(paywallTarget('my').pathname).toBe('/paywall');
    expect(paywallTarget('renew').pathname).toBe('/paywall');
  });

  it('스토어 결제가 없는 웹에서는 늘 결제 화면 — 앱 받기가 거기에 있다', () => {
    mockBilling = false;
    exhaust();
    expect(paywallTarget('quota').pathname).toBe('/paywall');
  });
});

describe('결제·가입 뒤 방금 그 답을 연다 (openAsked)', () => {
  const analysis: CoachAnalysis = { summary: '', temperature: 'neutral', interestScore: null, insights: [], replies: [], nextStep: '기다려요', warnings: [] };
  const answer = (preview: boolean): ChatMessage => ({ id: 'm1', crushId: 'c1', role: 'coach', createdAt: T, analysis, preview });

  it('횟수가 생겼으면 1회를 쓰고 연다 — 횟수가 없으면 그대로 잠겨 있다', () => {
    useAppStore.setState({ usage: { total: 99, day: '2026-11-17', dayCount: 99 }, messages: { c1: [answer(true)] } });
    expect(openAsked('unlock', { crushId: 'c1', messageId: 'm1' })).toBe(false);
    useAppStore.setState({ wallet: { ...EMPTY_WALLET, credits: 10 } });
    expect(openAsked('unlock', { crushId: 'c1', messageId: 'm1' })).toBe(true);
    expect(useAppStore.getState().messages.c1[0].preview).toBe(false);
    expect(useAppStore.getState().wallet.credits).toBe(9);
    // 이미 열린 답을 다시 열어도 더 쓰지 않는다
    expect(openAsked('unlock', { crushId: 'c1', messageId: 'm1' })).toBe(true);
    expect(useAppStore.getState().wallet.credits).toBe(9);
  });

  it('넘겨받은 답이 없으면 아무것도 하지 않는다', () => {
    expect(openAsked('quota', {})).toBe(false);
    expect(openAsked('unlock', { crushId: 'c1', messageId: 'gone' })).toBe(false);
  });
});

describe('채팅 입력창 안내 줄 — 체험 남은 시간', () => {
  it('countdownUntil 이 있으면 「· 05:00 남았어요」를 붙인다', () => {
    let tree: ReactTestRenderer | undefined;
    act(() => {
      tree = create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <Composer
            tone="natural"
            onToneChange={() => {}}
            emoji="on"
            onEmojiChange={() => {}}
            image={null}
            onPickImage={() => {}}
            onClearImage={() => {}}
            onSend={() => {}}
            notice={{ text: '⏱ 처음 5분은 무제한이에요', countdownUntil: T + INTRO_FREE_MS }}
          />
        </SafeAreaProvider>,
      );
    });
    const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
    expect(textOf(tree!.root)).toContain('처음 5분은 무제한이에요 · 05:00 남았어요');
    act(() => tree!.unmount());
  });
});
