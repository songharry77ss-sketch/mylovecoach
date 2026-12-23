/** 휴대폰 웹의 「앱 받기」 띠 — 어디에 보이고 어디로 보내는지. 앱·컴퓨터·이미 가입한 사람에게는 보이지 않는다 */
import { act } from 'react';
import { Linking, Platform, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { AppStrip } from '@/components/ui/app-strip';
import { track } from '@/lib/analytics';
import { APP_STORE_URL, PLAY_STORE_URL } from '@/lib/app-download';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';

const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
let restore = () => {};
let tree: ReactTestRenderer | null = null;

/** 이 브라우저로 웹을 보는 것처럼 (userAgent 가 없으면 앱) */
function show(userAgent?: string): ReactTestRenderer {
  const os = jest.replaceProperty(Platform, 'OS', userAgent ? 'web' : 'ios');
  restore = () => os.restore();
  if (userAgent) Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { userAgent, maxTouchPoints: 5 } });
  act(() => {
    tree = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 664 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <AppStrip from="start" />
      </SafeAreaProvider>,
    );
  });
  return tree as unknown as ReactTestRenderer;
}
const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const texts = (t: ReactTestRenderer) => t.root.findAllByType(Text).map(textOf);

beforeEach(() => {
  jest.clearAllMocks();
  useAppStore.setState({ member: null });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  restore();
  if (navigatorBefore) Object.defineProperty(globalThis, 'navigator', navigatorBefore);
  else delete (globalThis as { navigator?: unknown }).navigator;
});

it.each([
  ['아이폰', IPHONE, 'ios', APP_STORE_URL],
  ['안드로이드', ANDROID, 'android', PLAY_STORE_URL],
])('%s 웹이면 그 기기의 스토어를 연다', (_name, userAgent, store, url) => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const t = show(userAgent);
  // 3회는 가입 보너스 — 가입하면이라고 적는다
  expect(texts(t)).toEqual(['앱에서 가입하면 코칭 3회 무료', '앱 받기']);
  const link = t.root.findAll((n) => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function')[0];
  act(() => link.props.onPress());
  expect(open).toHaveBeenCalledWith(url);
  expect(track).toHaveBeenCalledWith('app_download_click', { store, reason: 'start' });
  open.mockRestore();
});

it('컴퓨터 웹과 앱에서는 보이지 않는다', () => {
  expect(texts(show(WINDOWS))).toEqual([]);
  act(() => tree?.unmount());
  restore();
  expect(texts(show())).toEqual([]);
});

it('이미 가입한 사람에게는 가입하면 준다는 말을 하지 않는다', () => {
  useAppStore.setState({ member: { userId: 'u_1', provider: 'kakao', nickname: null, joinedAt: 1 } });
  expect(texts(show(IPHONE))).toEqual([]);
});
