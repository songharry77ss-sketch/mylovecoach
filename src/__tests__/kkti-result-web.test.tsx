/**
 * KKTI 결과 화면의 앱 받기 버튼 — 휴대폰 웹으로 보면 그 기기의 스토어 하나만 보여 준다.
 * 앱 안에서는 나오지 않는다 (아이폰 앱에 Google Play 이름이 보이면 심사 2.3.10 으로 거절된다).
 */
import { act } from 'react';
import { Linking, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import KktiResultScreen from '@/app/kkti/result';
import { Button } from '@/components/ui/button';
import { track } from '@/lib/analytics';
import { APP_STORE_URL, PLAY_STORE_URL } from '@/lib/app-download';
import { KKTI_QUESTIONS, encodeAnswers } from '@/lib/kkti';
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
const mockParams: { a?: string } = {};
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));
// Reanimated(네이티브 worklets)는 테스트 환경에서 띄울 수 없어서 바로 끝나는 흉내로 바꾼다 (paywall-web-download.test.tsx 와 같은 방식)
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  const same = (t: number) => t;
  const last = (...values: unknown[]) => values[values.length - 1];
  const target = (value: unknown) => value;
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, createAnimatedComponent: target },
    FadeIn: { duration: () => ({}) },
    Easing: { out: () => same, in: () => same, inOut: () => same, cubic: same, quad: same, ease: same, linear: same },
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useAnimatedStyle: (style: () => object) => style(),
    withDelay: last,
    withSequence: last,
    withSpring: target,
    withTiming: target,
    withRepeat: target,
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: Object.assign(() => null, { glyphMap: {} }) }));
const mockCelebrate = jest.fn();
jest.mock('@/components/fx/celebration', () => ({ useCelebrate: () => mockCelebrate }));
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('@/lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }), setHapticsEnabled: () => {} }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/kkti-stat', () => ({ countKkti: jest.fn() }));

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
};

const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
let restoreOs: (() => void) | undefined;
let renderer: ReactTestRenderer | undefined;
let openURL: jest.SpyInstance;

/** 친구가 보낸 결과 링크를 연 화면을 띄우고 「앱 받기」 버튼만 고른다 */
function storeButtons(os: typeof Platform.OS, userAgent = '') {
  const replaced = jest.replaceProperty(Platform, 'OS', os);
  restoreOs = () => replaced.restore();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { userAgent, maxTouchPoints: 5 } });
  // 웹 화면은 주소창에서 카드 그림 주소를 읽는다 (테스트 환경에는 없다)
  Object.defineProperty(globalThis, 'location', { configurable: true, writable: true, value: { origin: 'https://lovecoach.craving.win' } });
  act(() => {
    renderer = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <KktiResultScreen />
      </SafeAreaProvider>,
    );
  });
  return renderer!.root.findAllByType(Button).filter((b) => /앱 받기/.test(b.props.title));
}

beforeEach(() => {
  jest.useFakeTimers();
  (track as jest.Mock).mockClear();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  useAppStore.setState({ hydrated: true, kkti: null });
  mockParams.a = encodeAnswers(KKTI_QUESTIONS.map(() => 0));
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  openURL.mockRestore();
  restoreOs?.();
  if (navigatorBefore) Object.defineProperty(globalThis, 'navigator', navigatorBefore);
  else delete (globalThis as { navigator?: unknown }).navigator;
  delete (globalThis as { location?: unknown }).location;
  jest.useRealTimers();
});

it.each([
  ['안드로이드', UA.android, 'Google Play에서 앱 받기', PLAY_STORE_URL, 'playstore'],
  ['아이폰', UA.iphone, 'App Store에서 앱 받기', APP_STORE_URL, 'appstore'],
])('%s 웹이면 그 기기의 스토어 버튼 하나 — 누르면 그 스토어를 연다', (_, userAgent, title, url, to) => {
  const buttons = storeButtons('web', userAgent);
  expect(buttons.map((b) => b.props.title)).toEqual([title]);
  act(() => buttons[0].props.onPress());
  expect(openURL).toHaveBeenCalledWith(url);
  expect(track).toHaveBeenCalledWith('kkti_cta', { to, role: 'guest' });
});

it('컴퓨터와 앱 안에서는 버튼이 없다', () => {
  expect(storeButtons('web', UA.windows)).toEqual([]);
  for (const os of ['ios', 'android'] as const) {
    act(() => renderer?.unmount());
    restoreOs?.();
    expect(storeButtons(os)).toEqual([]);
  }
});
