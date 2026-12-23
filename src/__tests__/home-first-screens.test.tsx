/**
 * 첫 화면·홈
 * - 결과 예시 카드: 실제 답에서 나올 수 있는 숫자만, 누가 봐도 맞게 호칭 없이
 * - 「답이 왔어요?」 카드: 코칭받고 다시 온 사람에게 그 대화부터 (1.7.0)
 * - 사용법 안내 첫 장의 「이런 기능도 있어요」 연애 연습 소개 — 아직 못 본 이용자에게만 (3번)
 * - 홈의 남은 무료 표시: A/B 「처음 5분 무제한」 체험 중이면 1초마다 줄어드는 남은 시간, 끝나면 원래 남은 횟수로
 */
import { act } from 'react';
import { AppState, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import HomeScreen, { introClock } from '@/app/(tabs)/index';
import Welcome from '@/app/welcome';
import { DEMO } from '@/components/fx/demo-reel';
import { track } from '@/lib/analytics';
import { INTRO_FREE_MS } from '@/lib/billing/plans';
import { scoreFromSignals } from '@/lib/coach-schema';
import { pickImage } from '@/lib/images';
import type { ChatMessage } from '@/lib/types';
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
// 코치 서버가 있는 빌드처럼 — 무료 횟수 제한이 걸린다
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://api.example', apiSameOrigin: false, apiToken: '', supportEmail: 'contact@craving.win', privacyUrl: 'https://site.example/privacy.html', termsUrl: 'https://site.example/terms.html' },
}));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
/** 홈이 지금 보이는 화면인지 (다른 화면이 위에 있으면 false) */
let mockFocused = true;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}), useFocusEffect: () => {}, useIsFocused: () => mockFocused }));
// Reanimated 는 바로 끝나는 흉내로 (consent-screens.test.tsx 와 같은 방식)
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
    default: { View: RN.View, Text: RN.Text, createAnimatedComponent: target },
    FadeIn: entering,
    FadeOut: entering,
    FadeInDown: entering,
    FadeInUp: entering,
    ZoomIn: entering,
    SlideInRight: entering,
    SlideOutLeft: entering,
    Easing: { out: () => same, in: () => same, inOut: () => same, cubic: same, quad: same, sin: same, ease: same, linear: same },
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
jest.mock('@/components/ui/button', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return {
    Button: ({ title, onPress, disabled }: { title: string; onPress?: () => void; disabled?: boolean }) =>
      createElement(RNText, { accessibilityRole: 'button', accessibilityState: { disabled: Boolean(disabled) }, onPress: disabled ? undefined : onPress }, title),
  };
});
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('@/lib/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }), setHapticsEnabled: () => {} }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/images', () => ({ pickImage: jest.fn(async () => null), cleanupOrphanImages: jest.fn(), clearImageCaches: jest.fn(), deleteImageQuietly: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ authAvailable: true }));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
let tree: ReactTestRenderer | null = null;
function mount(element: React.ReactElement): ReactTestRenderer {
  act(() => {
    tree = create(<SafeAreaProvider initialMetrics={METRICS}>{element}</SafeAreaProvider>);
  });
  return tree as unknown as ReactTestRenderer;
}
const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const texts = (t: ReactTestRenderer) => t.root.findAllByType(Text).map(textOf).join('\n');
const labels = (t: ReactTestRenderer) => t.root.findAll((n) => typeof n.props.accessibilityLabel === 'string').map((n) => n.props.accessibilityLabel as string);

beforeAll(async () => {
  for (let i = 0; i < 50 && !useAppStore.persist.hasHydrated(); i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
    });
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFocused = true;
  useAppStore.getState().resetAll();
  useAppStore.setState({ hydrated: true, pendingDeletion: null, user: null, crushes: {}, onboardingSeen: false, guideSeen: null, termsAgreedAt: null, privacyNoticeSeen: 99, practiceEnabled: false, practiceDotSeen: false, introArm: 'off', introStartedAt: null, hidePreviews: false, returnClosedFor: null });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  jest.useRealTimers();
});

const byLabel = (t: ReactTestRenderer, label: string) => t.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
function pressable(t: ReactTestRenderer, label: string): ReactTestInstance {
  const found = t.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(label));
  if (!found.length) throw new Error(`「${label}」 버튼이 없어요`);
  return found[found.length - 1];
}

describe('결과 예시 카드', () => {
  it('관심도는 실제 답에서 나올 수 있는 값이다 — 뚜렷한 관심 신호 둘', () => {
    const good = { kind: 'good', quote: DEMO.message, why: '먼저 주말을 물었어요', weight: 2 } as const;
    expect(scoreFromSignals([good, good])).toBe(DEMO.score);
  });

  it('성별을 묻기 전에 보이므로 호칭 없이 — 받은 말 → 코치 한마디 → 관심도 → 추천 답장 차례로 그린다', () => {
    const t = mount(<HomeScreen />);
    const shown = texts(t);
    const order = [DEMO.message, DEMO.summary, '관심 있을 가능성', '추천', DEMO.reply].map((s) => shown.indexOf(s));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    for (const w of ['누나', '언니', '선배', '오빠', '형']) expect(Object.values(DEMO).join(' ')).not.toContain(w);
    // 화면 읽기에는 한 문장으로
    expect(labels(t)).toContain(`결과 예시. 「${DEMO.message}」에 관심 있을 가능성 ${DEMO.score}%, 추천 답장 「${DEMO.reply}」`);
  });
});

describe('홈 — 「답이 왔어요?」 (코칭받고 다시 온 사람)', () => {
  const HOUR = 60 * 60 * 1000;
  /** 이만큼 전에 코칭받은 방 하나 */
  const coached = (name: string, ago: number) => {
    let id = '';
    act(() => {
      id = useAppStore.getState().addCrush({ name, gender: 'other', relationship: 'talking', style: [], notes: '' }).id;
      const message: ChatMessage = {
        id: `answer-${id}`,
        crushId: id,
        role: 'coach',
        createdAt: Date.now() - ago,
        analysis: { summary: '좋은 신호예요.', temperature: 'warm', interestScore: 60, insights: [], replies: [], nextStep: '', warnings: [] },
      };
      useAppStore.setState((s) => ({ messages: { ...s.messages, [id]: [message] } }));
    });
    return id;
  };

  it('이름과 언제 코칭받았는지를 보이고, 「왔어요」는 고른 캡처를 들고 그 방으로 바로 간다 (누구와의 대화인지 다시 묻지 않는다)', async () => {
    const minsu = coached('민수', 3 * HOUR);
    jest.mocked(pickImage).mockResolvedValueOnce({ uri: 'file:///reply.png', width: 1080, height: 2340 });
    const t = mount(<HomeScreen />);
    expect(texts(t)).toContain('민수님한테 답이 왔어요?');
    expect(texts(t)).toContain('3시간 전에 코칭받은 대화예요');
    expect(track).toHaveBeenCalledWith('home_return', { action: 'view' });
    await act(async () => {
      byLabel(t, '답이 왔어요, 캡처 올리기').props.onPress();
    });
    expect(texts(t)).not.toContain('누구와의 대화예요?');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/crush/[id]', params: { id: minsu, pendingImage: 'file:///reply.png', pendingWidth: '1080' } });
    expect(track).toHaveBeenCalledWith('home_return', { action: 'capture' });
  });

  it('「아직이에요」는 그 방 입력창에 물어볼 말을 채워 둔다 — 보내지는 않는다', () => {
    const minsu = coached('민수', 3 * HOUR);
    const t = mount(<HomeScreen />);
    act(() => pressable(t, '아직이에요').props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/crush/[id]', params: { id: minsu, compose: '1', draft: '답장을 보냈는데 아직 답이 없어. 기다릴까, 한마디 더 할까?' } });
    expect(track).toHaveBeenCalledWith('home_return', { action: 'waiting' });
  });

  it('닫으면 그 코칭에 대해서는 다시 묻지 않고, 새 코칭을 받으면 다시 묻는다', () => {
    coached('민수', 3 * HOUR);
    const t = mount(<HomeScreen />);
    act(() => byLabel(t, '이 질문 닫기').props.onPress());
    expect(texts(t)).not.toContain('답이 왔어요?');
    expect(track).toHaveBeenCalledWith('home_return', { action: 'close' });
    act(() => tree?.unmount());
    expect(texts(mount(<HomeScreen />))).not.toContain('답이 왔어요?');
    act(() => tree?.unmount());
    coached('지은', 2 * HOUR + 1000);
    expect(texts(mount(<HomeScreen />))).toContain('지은님한테 답이 왔어요?');
  });

  it('미리보기를 숨긴 사람과 이름을 모르는 상대에게는 이름 없이 묻는다', () => {
    coached('민수', 3 * HOUR);
    act(() => {
      useAppStore.setState({ hidePreviews: true });
    });
    expect(texts(mount(<HomeScreen />))).toContain('그 뒤로 답이 왔어요?');
    act(() => tree?.unmount());
    act(() => {
      useAppStore.setState({ hidePreviews: false, crushes: {}, messages: {} });
    });
    coached('상대', 3 * HOUR);
    expect(texts(mount(<HomeScreen />))).toContain('그 뒤로 답이 왔어요?');
  });

  it('방금 코칭받았으면 묻지 않는다', () => {
    coached('민수', HOUR);
    expect(texts(mount(<HomeScreen />))).not.toContain('답이 왔어요?');
  });

  it('본 횟수는 카드를 실제로 본 코칭마다 한 번 — 대화방에 있는 채로 앱에 돌아왔을 때는 세지 않는다', () => {
    const T0 = 1_900_000_000_000;
    jest.useFakeTimers({ now: T0, doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    let comeBack = () => {};
    const appState = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      comeBack = () => listener('active');
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    const views = () => jest.mocked(track).mock.calls.filter(([name, props]) => name === 'home_return' && props?.action === 'view').length;
    coached('민수', HOUR);
    // 코칭받은 대화방을 연 채 앱을 나갔다가 두 시간 뒤에 돌아왔다
    mockFocused = false;
    const t = mount(<HomeScreen />);
    act(() => {
      jest.setSystemTime(T0 + 2 * HOUR);
      comeBack();
    });
    expect(texts(t)).toContain('민수님한테 답이 왔어요?');
    expect(views()).toBe(0);
    // 홈으로 나오면 그때 한 번, 다른 화면에 다녀와도 그대로 한 번
    for (const focused of [true, false, true]) {
      mockFocused = focused;
      act(() => t.update(<SafeAreaProvider initialMetrics={METRICS}>{<HomeScreen />}</SafeAreaProvider>));
    }
    expect(views()).toBe(1);
    // 원래도 흉내라 되돌리면(mockRestore) 아무것도 돌려주지 않게 된다 — 다음 시험이 쓸 빈 구독을 남긴다
    appState.mockImplementation(() => ({ remove: () => {} }) as ReturnType<typeof AppState.addEventListener>);
  });
});

describe('사용법 안내 첫 장 — 「이런 기능도 있어요」 연애 연습', () => {
  it('아직 못 봤으면 첫 장에 연애 연습 소개가 있고, 탐색 탭에서 해 볼 수 있다고 알린다', () => {
    const t = mount(<Welcome />);
    expect(texts(t)).toContain('이런 기능도 있어요');
    expect(texts(t)).toContain('AI 상대와 카톡으로 미리 연습해요');
    expect(texts(t)).toContain('탐색 탭에서 해 볼 수 있어요');
  });

  it('연습을 켰거나 이미 봤으면 띄우지 않는다', () => {
    act(() => {
      useAppStore.getState().setPracticeEnabled(true);
    });
    expect(useAppStore.getState().practiceDotSeen).toBe(true);
    const t = mount(<Welcome />);
    expect(texts(t)).not.toContain('이런 기능도 있어요');
  });
});

describe('홈 — 「처음 5분 무제한」 체험 중 남은 시간', () => {
  it('분:초로 적는다 (분 앞에 0 을 붙이지 않고, 남은 초는 올림)', () => {
    expect(introClock(252_000).text).toBe('4:12');
    expect(introClock(252_000).spoken).toBe('4분 12초');
    expect(introClock(300_000).text).toBe('5:00');
    expect(introClock(400).text).toBe('0:01');
    expect(introClock(0).text).toBe('0:00');
  });

  it('체험 중이면 1초마다 줄어드는 남은 시간을 보여 주고, 끝나면 남은 무료 횟수로 돌아간다', () => {
    const T0 = 1_900_000_000_000;
    jest.useFakeTimers({ now: T0, doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    act(() => {
      useAppStore.setState({ introArm: 'on', introStartedAt: T0 - 48_000 });
    });
    const t = mount(<HomeScreen />);
    expect(labels(t)).toContain('무제한 체험 중, 4분 12초 남았어요');
    expect(texts(t)).toContain('4:12');

    act(() => {
      jest.advanceTimersByTime(2_000);
    });
    expect(texts(t)).toContain('4:10');

    // 다 지나면 원래 표시 (남은 무료 횟수)
    act(() => {
      jest.advanceTimersByTime(INTRO_FREE_MS);
    });
    expect(texts(t)).not.toContain('무제한 체험 중');
    expect(labels(t).some((l) => /무료 코칭 \d+회 남았어요/.test(l))).toBe(true);
  });

  it('체험이 없는 이용자는 처음부터 남은 무료 횟수', () => {
    const t = mount(<HomeScreen />);
    expect(texts(t)).not.toContain('무제한 체험 중');
    expect(labels(t).some((l) => /무료 코칭 \d+회 남았어요/.test(l))).toBe(true);
  });
});
