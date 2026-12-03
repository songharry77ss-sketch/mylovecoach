/**
 * 가입 직후 「나를 알려 주세요」(1.6.2) — 나이대·성별·지금 연애 상태·가장 큰 고민. 모두 선택 입력, 회원에게 한 번만.
 * 띄우는 조건(회원·아직 안 물음·모르는 항목 있음·탭 첫 화면·새 버전 안내 뒤), 저장·건너뛰기, AI 요청에 싣는 값을 본다.
 */
import { act } from 'react';
import { Platform, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import { ProfileQuickHost } from '@/components/profile/profile-quick-sheet';
import { track } from '@/lib/analytics';
import { AGE_BAND_AGE, buildProfileBlock, userToRequest } from '@/lib/coach-schema';
import { AGE_BANDS, answersFrom, applyAnswers, CONCERNS, missingCount, shouldAskProfile } from '@/lib/profile-quick';
import type { UserProfile } from '@/lib/types';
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
jest.mock('@/lib/analytics', () => ({ ...jest.requireActual('@/lib/analytics'), track: jest.fn() }));
// 토스트의 움직임(Reanimated·worklets)은 바로 끝나는 흉내로
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  const same = (t: number) => t;
  const last = (...values: unknown[]) => values[values.length - 1];
  const target = (value: unknown) => value;
  const anim = { duration: () => anim, delay: () => anim, springify: () => anim };
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, createAnimatedComponent: target },
    Easing: { out: () => same, in: () => same, inOut: () => same, quad: same, sin: same, linear: same },
    FadeInDown: anim,
    FadeOutDown: anim,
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
// 버튼·칩은 글자 버튼으로 대신한다 (눌림 애니메이션·진동은 여기서 볼 것이 아니다)
jest.mock('@/components/ui/button', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return { Button: ({ title, onPress }: { title: string; onPress?: () => void }) => createElement(RNText, { accessibilityRole: 'button', onPress }, title) };
});
jest.mock('@/components/ui/chip', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return {
    Chip: ({ label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void }) =>
      createElement(RNText, { accessibilityRole: 'button', accessibilityState: { selected }, onPress }, label),
  };
});
jest.mock('@/components/brand/brand', () => {
  const { createElement } = jest.requireActual('react');
  const { Text: RNText } = jest.requireActual('react-native');
  return {
    GradientButton: ({ title, onPress, disabled }: { title: string; onPress?: () => void; disabled?: boolean }) =>
      createElement(RNText, { accessibilityRole: 'button', accessibilityState: { disabled }, onPress: disabled ? undefined : onPress }, title),
  };
});
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://api.example', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const NOW = 1_950_000_000_000;
const MEMBER = { userId: 'u1', provider: 'google', nickname: null, joinedAt: NOW };
const CRUSH = { name: '도윤', gender: 'male', relationship: 'talking', style: [], notes: '' } as const;
const buildUserBlock = (user: ReturnType<typeof userToRequest>) => buildProfileBlock({ crush: CRUSH as never, user });
const baseUser = (over: Partial<UserProfile> = {}): UserProfile => ({ name: '지은', gender: 'other', style: [], defaultTone: 'natural', createdAt: NOW, ...over });

function texts(tree: ReactTestRenderer): string[] {
  return tree.root.findAllByType(Text).map((t) => [t.props.children].flat().join(''));
}
function press(tree: ReactTestRenderer, label: string) {
  const target = tree.root.findAllByType(Text).find((t) => t.props.children === label && typeof t.props.onPress === 'function');
  if (!target) throw new Error(`${label} 버튼이 없어요`);
  act(() => target.props.onPress());
}
const mounted: ReactTestRenderer[] = [];
function mount(): ReactTestRenderer {
  let tree: ReactTestRenderer | null = null;
  act(() => {
    tree = create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <ProfileQuickHost enabled />
      </SafeAreaProvider>,
    );
  });
  // 탭 화면에 돌아오자마자 덮지 않게 잠깐 기다린 뒤 뜬다
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  mounted.push(tree as unknown as ReactTestRenderer);
  return tree as unknown as ReactTestRenderer;
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  Platform.OS = 'android';
  mockPath = '/';
  (track as jest.Mock).mockClear();
  useAppStore.setState({ hydrated: true, appUpdate: null, updateSnooze: null, member: MEMBER, profileAskedAt: null, user: baseUser() });
});
afterEach(() => {
  act(() => {
    mounted.splice(0).forEach((tree) => tree.unmount());
  });
  jest.useRealTimers();
});

describe('나를 알려 주세요 — 띄우는 조건', () => {
  it('회원이고 아직 묻지 않았으면 탭 첫 화면에서 네 가지를 묻는다 (모두 선택)', () => {
    const tree = mount();
    expect(texts(tree)).toEqual(
      expect.arrayContaining(['나에게 꼭 맞는 코칭을 위해 알려 주세요', '성별', '나이', '지금 연애 상태', '요즘 가장 큰 고민', '20대 초반', '썸 타는 중', '답장이 늦어요', '다음에 할게요']),
    );
    expect(track).toHaveBeenCalledWith('profile_quick', { action: 'show', missing: 4 });
  });

  it('비회원·이미 물어본 회원·결제나 채팅 화면·네 가지를 다 아는 회원에게는 띄우지 않는다', () => {
    expect(shouldAskProfile({ member: null, user: baseUser(), profileAskedAt: null })).toBe(false);
    expect(shouldAskProfile({ member: MEMBER, user: baseUser(), profileAskedAt: NOW })).toBe(false);
    const known = baseUser({ gender: 'female', age: 26, loveStatus: 'talking', concern: 'some' });
    expect(missingCount(known)).toBe(0);
    expect(shouldAskProfile({ member: MEMBER, user: known, profileAskedAt: null })).toBe(false);

    mockPath = '/paywall';
    expect(texts(mount())).toEqual([]);
    mockPath = '/crush/abc';
    expect(texts(mount())).toEqual([]);
  });

  it('새 버전 안내가 뜰 차례면 양보하고, 미루면 그다음에 띄운다', () => {
    useAppStore.setState({ appUpdate: { latest: '9.9.9', required: false } as never });
    const tree = mount();
    expect(texts(tree)).toEqual([]);
    act(() => {
      useAppStore.setState({ updateSnooze: { version: '9.9.9', until: NOW + 60_000 } });
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(texts(tree)).toEqual(expect.arrayContaining(['나에게 꼭 맞는 코칭을 위해 알려 주세요']));
  });
});

describe('나를 알려 주세요 — 저장·건너뛰기', () => {
  it('고른 것만 프로필에 저장하고 다시 띄우지 않는다', () => {
    const tree = mount();
    // 아무것도 안 고르면 저장 버튼이 눌리지 않는다
    expect(tree.root.findAllByType(Text).find((t) => t.props.children === '하나라도 골라 주세요')?.props.onPress).toBeUndefined();
    press(tree, '여자');
    press(tree, '20대 후반');
    press(tree, '썸 타는 중');
    press(tree, '저장하고 계속하기');
    const s = useAppStore.getState();
    expect(s.user).toMatchObject({ name: '지은', gender: 'female', age: AGE_BAND_AGE.late20s, ageBand: 'late20s', loveStatus: 'talking' });
    expect(s.user?.concern).toBeUndefined();
    expect(s.profileAskedAt).toBe(NOW + 1000);
    expect(texts(tree)).toEqual([]);
    expect(track).toHaveBeenCalledWith('profile_quick', { action: 'save', picked: 3, gender: 'female', ageBand: 'late20s', loveStatus: 'talking', concern: null });
  });

  it('「다음에 할게요」로 닫으면 프로필은 그대로, 다시 띄우지 않는다', () => {
    const tree = mount();
    press(tree, '다음에 할게요');
    const s = useAppStore.getState();
    expect(s.user).toEqual(baseUser());
    expect(s.profileAskedAt).toBe(NOW + 1000);
    expect(texts(tree)).toEqual([]);
    expect(track).toHaveBeenCalledWith('profile_quick', { action: 'skip' });
  });

  it('이미 아는 값은 미리 골라 두고, 고른 칩을 다시 누르면 푼다', () => {
    useAppStore.setState({ user: baseUser({ gender: 'male', age: 24 }) });
    const tree = mount();
    const chip = (label: string) => tree.root.findAllByType(Text).find((t) => t.props.children === label);
    expect(chip('남자')?.props.accessibilityState).toEqual({ selected: true });
    expect(chip('20대 초반')?.props.accessibilityState).toEqual({ selected: true });
    press(tree, '남자');
    expect(chip('남자')?.props.accessibilityState).toEqual({ selected: false });
  });
});

describe('고른 값을 프로필·AI 요청에 합치기', () => {
  it('정확한 나이를 적어 둔 사람이 같은 나이대를 고르면 그 나이를 지킨다', () => {
    const user = baseUser({ age: 24 });
    expect(answersFrom(user).ageBand).toBe('early20s');
    expect(applyAnswers(user, { ageBand: 'early20s' })).toEqual({});
    expect(applyAnswers(user, { ageBand: 'late30s' })).toEqual({ ageBand: 'late30s', age: AGE_BAND_AGE.late30s });
  });

  it('나이대 칩은 나이 지식·일일 보고와 같은 칸에 들어가는 대표 나이를 쓴다', () => {
    expect(AGE_BANDS.map((b) => b.age)).toEqual([17, 22, 27, 32, 37, 43]);
    expect(CONCERNS.map((c) => c.key)).toEqual(['late-reply', 'some', 'first-text', 'talk-dies', 'ask-out', 'after-date', 'fight', 'ex']);
  });

  it('AI 에는 나이대·연애 상태·고민을 알리고, 나이를 직접 고쳤으면 나이대를 싣지 않는다', () => {
    const user = baseUser({ gender: 'female', age: AGE_BAND_AGE.early20s, ageBand: 'early20s', loveStatus: 'breakup', concern: 'ex' });
    const req = userToRequest(user);
    expect(req).toMatchObject({ ageBand: 'early20s', loveStatus: 'breakup', concern: 'ex' });
    const block = buildUserBlock(req);
    expect(block).toContain('- 나이대: 20대 초반');
    expect(block).not.toContain('- 나이: 22세');
    expect(block).toContain('- 지금 연애 상태: 이별 후');
    expect(block).toContain('- 요즘 가장 큰 고민: 전 애인에게 다시 연락하고 싶음');

    const edited = userToRequest({ ...user, age: 23 });
    expect(edited.ageBand).toBeUndefined();
    expect(buildUserBlock(edited)).toContain('- 나이: 23세');
  });
});
