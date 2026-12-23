import { AppleAuthenticationButton } from 'expo-apple-authentication';
import { act } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { Linking, Platform, StyleSheet } from 'react-native';

import { SignupButtons, SignupCard, SignupStrip } from '@/components/auth/signup-card';
import { appleSignInAvailable, AuthCancelled, signInWithGoogle, signInWithKakao, type LinkResult } from '@/lib/auth';
import { APP_CONFIG } from '@/lib/config';

jest.mock('@/lib/auth', () => ({
  AuthCancelled: class extends Error {},
  appleSignInAvailable: jest.fn(async () => false),
  signInWithApple: jest.fn(),
  signInWithGoogle: jest.fn(),
  signInWithKakao: jest.fn(),
}));
jest.mock('expo-apple-authentication', () => ({ AppleAuthenticationButton: () => null, AppleAuthenticationButtonType: { CONTINUE: 1 }, AppleAuthenticationButtonStyle: { WHITE: 0, BLACK: 2 } }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn() } }));
jest.mock('expo-font', () => ({ useFonts: () => [true, null], isLoaded: () => true, loadAsync: jest.fn() }));

jest.setTimeout(30_000);
const google = signInWithGoogle as jest.Mock;
const linked: LinkResult = { bonus: true, member: { userId: 'google-user', provider: 'google', nickname: '테스트 회원', joinedAt: 1 } };
const onDone = jest.fn();
let tree: ReactTestRenderer;

beforeEach(async () => {
  jest.clearAllMocks();
  google.mockResolvedValue(linked);
  await act(async () => {
    tree = create(<SignupCard onDone={onDone} />);
  });
});

afterEach(async () => {
  await act(async () => tree.unmount());
});

it('Google 버튼이 Google 로그인 결과를 가입 완료 처리로 전달한다', async () => {
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'Google로 계속하기' }).props.onPress());
  expect(google).toHaveBeenCalledTimes(1);
  expect(onDone).toHaveBeenCalledWith(linked);
});

it('Google 로그인을 기다리는 동안 다른 로그인 버튼도 막는다', async () => {
  let complete!: (value: LinkResult) => void;
  google.mockImplementationOnce(() => new Promise<LinkResult>((resolve) => { complete = resolve; }));
  let signingIn!: Promise<void>;
  await act(async () => {
    signingIn = tree.root.findByProps({ accessibilityLabel: 'Google로 계속하기' }).props.onPress();
  });
  expect(tree.root.findByProps({ accessibilityLabel: 'Google로 계속하기' }).props.disabled).toBe(true);
  expect(tree.root.findByProps({ accessibilityLabel: '카카오로 시작하기' }).props.disabled).toBe(true);
  await act(async () => {
    complete(linked);
    await signingIn;
  });
  expect(tree.root.findByProps({ accessibilityLabel: 'Google로 계속하기' }).props.disabled).toBe(false);
});

it('Google 로그인을 취소하면 오류나 가입 완료를 표시하지 않는다', async () => {
  google.mockRejectedValueOnce(new AuthCancelled('cancelled'));
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'Google로 계속하기' }).props.onPress());
  expect(onDone).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ accessibilityLiveRegion: 'polite' })).toHaveLength(0);
});

it('가입 전에 약관과 개인정보 처리방침을 열어도 로그인은 시작하지 않는다', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await act(async () => tree.root.findByProps({ accessibilityLabel: '이용약관 보기' }).props.onPress());
  await act(async () => tree.root.findByProps({ accessibilityLabel: '개인정보 처리방침 보기' }).props.onPress());
  expect(open.mock.calls.map(([url]) => url)).toEqual([APP_CONFIG.termsUrl, APP_CONFIG.privacyUrl]);
  expect(google).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
  open.mockRestore();
});

it('웹 약관은 키보드와 새 탭 메뉴로 열 수 있는 실제 링크다', async () => {
  const previous = Platform.OS;
  try {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    await act(async () => tree.update(<SignupCard onDone={onDone} />));
    for (const [label, url] of [['이용약관 보기', APP_CONFIG.termsUrl], ['개인정보 처리방침 보기', APP_CONFIG.privacyUrl]]) {
      const props = tree.root.findByProps({ accessibilityLabel: label }).props;
      expect(props.href).toBe(url);
      expect(props.hrefAttrs).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
      expect(props.onPress).toBeUndefined();
    }
    expect(google).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: previous });
  }
});

describe('결제 시트·결제 화면의 가입 버튼 (1.7.0)', () => {
  const show = async (element: React.ReactElement, apple: boolean) => {
    (appleSignInAvailable as jest.Mock).mockResolvedValue(apple);
    await act(async () => tree.unmount());
    await act(async () => {
      tree = create(element);
    });
  };
  const height = (label: string) => StyleSheet.flatten(tree.root.findAll((n) => n.props.accessibilityLabel === label && n.props.style && typeof n.props.style !== 'function')[0]?.props.style)?.height;

  it('한국어판 시트 — 아이폰은 Apple·카카오, 안드로이드는 Google·카카오가 같은 크기', async () => {
    await show(<SignupButtons onDone={onDone} />, true);
    expect(StyleSheet.flatten(tree.root.findByType(AppleAuthenticationButton).props.style).height).toBe(54);
    expect(height('카카오로 시작하기')).toBe(54);
    // 남는 Google 은 글자로 — 그래도 누를 수 있다
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Google로 계속하기' })).toHaveLength(0);
    const text = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.findAll((c) => c.props.children === 'Google로 계속하기').length > 0);
    await act(async () => text[text.length - 1].props.onPress());
    expect(google).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(linked);

    await show(<SignupButtons onDone={onDone} />, false);
    expect(tree.root.findAllByType(AppleAuthenticationButton)).toHaveLength(0);
    expect(height('Google로 계속하기')).toBe(54);
    expect(height('카카오로 시작하기')).toBe(54);
  });

  it('화면을 닫은 뒤에 가입이 끝나도 결과를 넘긴다 (시트가 답을 열어야 한다)', async () => {
    let complete!: (value: LinkResult) => void;
    (signInWithKakao as jest.Mock).mockImplementationOnce(() => new Promise<LinkResult>((resolve) => { complete = resolve; }));
    await show(<SignupStrip onDone={onDone} />, false);
    await act(async () => void tree.root.findAll((n) => n.props.accessibilityLabel === '카카오로 시작하기' && typeof n.props.onPress === 'function')[0].props.onPress());
    await act(async () => tree.unmount());
    await act(async () => complete(linked));
    expect(onDone).toHaveBeenCalledWith(linked);
  });
});
