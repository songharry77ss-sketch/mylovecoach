import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useFonts } from 'expo-font';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { appleSignInAvailable, AuthCancelled, signInWithApple, signInWithGoogle, signInWithKakao, type LinkResult } from '@/lib/auth';
import { SIGNUP_BONUS } from '@/lib/billing/plans';
import { APP_CONFIG } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import { L, isKo } from '@/lib/i18n';

const KAKAO_YELLOW = '#FEE500';
const GOOGLE_FONT = { GoogleSansMedium: require('../../../assets/auth/GoogleSans-Medium.ttf') };
type SignInProvider = 'kakao' | 'google' | 'apple';
/** 가입·로그인을 마쳤을 때 (웹 OAuth는 /auth/callback 에서 마무리하므로 불리지 않는다) */
type OnDone = (result: LinkResult) => void;

/** 가입 버튼들이 같이 쓰는 것 — 이 기기에서 쓸 수 있는 방법과 진행·오류. 화면이 닫힌 뒤에 끝나도 onDone 은 불린다 */
function useSignIn(onDone: OnDone) {
  // 아이폰은 답이 올 때까지 null — 버튼이 Google 로 잠깐 보였다 Apple 로 바뀌지 않게
  const [apple, setApple] = useState<boolean | null>(Platform.OS === 'ios' ? null : false);
  const [busy, setBusy] = useState<SignInProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    appleSignInAvailable().then(setApple);
  }, []);

  const run = async (provider: SignInProvider) => {
    if (busy) return;
    haptic.tap();
    setBusy(provider);
    setError(null);
    try {
      const signIn = { apple: signInWithApple, google: signInWithGoogle, kakao: signInWithKakao }[provider];
      const result = await signIn();
      if (result) onDone(result);
    } catch (e) {
      if (!(e instanceof AuthCancelled)) setError(e instanceof Error ? e.message : L('가입을 마치지 못했어요. 잠시 후 다시 시도해주세요.', "Couldn't finish signing up. Try again in a moment."));
    } finally {
      setBusy(null);
    }
  };

  const openPolicy = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      setError(L('안내 페이지를 열지 못했어요. 잠시 후 다시 시도해주세요.', "Couldn't open the page. Try again in a moment."));
    }
  };
  // 웹은 실제 링크로 열어 키보드와 새 탭 메뉴를 지원한다.
  const policyProps = (url: string) => Platform.OS === 'web'
    ? { href: url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
    : { onPress: () => openPolicy(url) };

  return { apple, busy, error, run, policyProps };
}
type SignIn = ReturnType<typeof useSignIn>;

/** Apple 공식 버튼 — 모양과 글은 시스템이 그린다 */
function AppleButton({ signIn: { busy, run }, height, radius }: { signIn: SignIn; height: number; radius: number }) {
  const scheme = useColorScheme();
  return (
    <View pointerEvents={busy ? 'none' : 'auto'} style={{ opacity: busy && busy !== 'apple' ? 0.5 : 1 }}>
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={scheme === 'dark' ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={radius}
        style={[styles.button, { height }]}
        onPress={() => run('apple')}
      />
    </View>
  );
}

/** Google 공식 버튼 — 흰 배경·표준 다색 로고·전용 글꼴 */
function GoogleButton({ signIn: { busy, run }, height, radius, fontSize = 14 }: { signIn: SignIn; height: number; radius: number; fontSize?: number }) {
  const [fontLoaded] = useFonts(GOOGLE_FONT);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={L('Google로 계속하기', 'Continue with Google')}
      disabled={busy != null}
      onPress={() => run('google')}
      style={({ pressed }) => [styles.button, styles.google, { height, borderRadius: radius, opacity: pressed || (busy && busy !== 'google') ? 0.6 : 1 }]}>
      <GoogleLogo />
      <AppText color={GOOGLE_INK} style={[styles.googleText, { fontSize, lineHeight: fontSize + 6 }, fontLoaded ? { fontFamily: 'GoogleSansMedium' } : null]}>
        {L('Google로 계속하기', 'Continue with Google')}
      </AppText>
      {busy === 'google' ? <ActivityIndicator color={GOOGLE_INK} style={styles.googleBusy} /> : null}
    </Pressable>
  );
}

const GOOGLE_INK = '#1F1F1F';
const KAKAO_INK = '#191919';
const GoogleLogo = () => <Image source={require('../../../assets/auth/google-g.png')} style={styles.googleLogo} resizeMode="contain" accessibilityIgnoresInvertColors />;

function SignInError({ error }: { error: string | null }) {
  return error ? (
    <AppText variant="small" color="danger" align="center" accessibilityLiveRegion="polite">
      {error}
    </AppText>
  ) : null;
}

/** 「가입하면 약관·처리방침에 동의해요」 — 두 낱말을 누르면 그 문서가 열린다 */
function ConsentLine({ signIn: { policyProps } }: { signIn: SignIn }) {
  const [before, terms, between, privacy, after] = L('가입하면 **약관**·**처리방침**에 동의해요', 'By signing up you agree to our **Terms** & **Privacy Policy**').split('**');
  return (
    <AppText variant="caption" color="textSecondary" align="center">
      {before}
      <Text accessibilityRole="link" accessibilityLabel={L('이용약관 보기', 'View Terms')} style={styles.policyLink} {...policyProps(APP_CONFIG.termsUrl)}>
        {terms}
      </Text>
      {between}
      <Text accessibilityRole="link" accessibilityLabel={L('개인정보 처리방침 보기', 'View Privacy Policy')} style={styles.policyLink} {...policyProps(APP_CONFIG.privacyUrl)}>
        {privacy}
      </Text>
      {after}
    </AppText>
  );
}

/** 카카오 공식 색 버튼. 카카오는 한국 서비스라 한국어판에서만 쓴다 */
function KakaoButton({ signIn: { busy, run }, height, radius }: { signIn: SignIn; height: number; radius: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="카카오로 시작하기"
      disabled={busy != null}
      onPress={() => run('kakao')}
      style={({ pressed }) => [styles.button, styles.kakao, { height, borderRadius: radius, opacity: pressed || (busy && busy !== 'kakao') ? 0.6 : 1 }]}>
      {busy === 'kakao' ? <ActivityIndicator color={KAKAO_INK} /> : <Ionicons name="chatbubble" size={18} color={KAKAO_INK} />}
      <AppText variant="bodyStrong" color={KAKAO_INK}>
        카카오로 시작하기
      </AppText>
    </Pressable>
  );
}

/**
 * 결제 시트의 가입 — 많이 쓰는 두 가지를 같은 크기로 (한국어 = 아이폰 Apple·카카오, 안드로이드 Google·카카오 / 영어 = 아이폰 Apple·Google, 안드로이드 Google).
 * 한국어 아이폰에 남는 Google 은 글자로 둔다.
 */
export function SignupButtons({ onDone }: { onDone: OnDone }) {
  const signIn = useSignIn(onDone);
  const { apple, busy, error, run } = signIn;
  const size = { signIn, height: 54, radius: 16 };
  return (
    <View style={styles.stack}>
      {apple == null ? <View style={styles.main} /> : apple ? <AppleButton {...size} /> : <GoogleButton {...size} fontSize={16} />}
      {isKo ? <KakaoButton {...size} /> : apple ? <GoogleButton {...size} fontSize={16} /> : null}
      {isKo && apple ? (
        <Pressable accessibilityRole="button" disabled={busy != null} onPress={() => run('google')} style={({ pressed }) => [styles.other, { opacity: pressed || (busy && busy !== 'google') ? 0.5 : 1 }]}>
          <AppText variant="smallStrong" color="textSecondary">
            Google로 계속하기
          </AppText>
          {busy === 'google' ? <ActivityIndicator size="small" /> : null}
        </Pressable>
      ) : null}
      <SignInError error={error} />
      <ConsentLine signIn={signIn} />
    </View>
  );
}

/** 결제 화면의 가입 한 줄 — 「가입하면 무료 3회를 먼저 드려요」와 둥근 로고 버튼. 이용권 줄을 밀어내지 않게 작게 */
export function SignupStrip({ onDone }: { onDone: OnDone }) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const signIn = useSignIn(onDone);
  const { apple, busy, error, run } = signIn;
  // Apple 로고 버튼은 바탕과 반대인 검정·흰색만 쓴다 (Apple 버튼 규정)
  const appleInk = dark ? '#000000' : '#FFFFFF';
  const round = (provider: SignInProvider, label: string, ink: string, look: ViewStyle, logo: ReactNode) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy != null}
      onPress={() => run(provider)}
      style={({ pressed }) => [styles.round, look, { opacity: pressed || (busy && busy !== provider) ? 0.5 : 1 }]}>
      {busy === provider ? <ActivityIndicator color={ink} /> : logo}
    </Pressable>
  );
  return (
    <View style={[styles.strip, { backgroundColor: theme.surface }]}>
      <View style={styles.stripRow}>
        <AppText variant="smallStrong" style={styles.flex}>
          {L(`가입하면 무료 ${SIGNUP_BONUS}회를 먼저\u00a0드려요`, `Sign up for ${SIGNUP_BONUS} free sessions first`)}
        </AppText>
        {apple ? round('apple', L('Apple로 계속하기', 'Continue with Apple'), appleInk, { backgroundColor: dark ? '#FFFFFF' : '#000000' }, <Ionicons name="logo-apple" size={21} color={appleInk} />) : null}
        {round('google', L('Google로 계속하기', 'Continue with Google'), GOOGLE_INK, styles.google, <GoogleLogo />)}
        {isKo ? round('kakao', '카카오로 시작하기', KAKAO_INK, { backgroundColor: KAKAO_YELLOW }, <Ionicons name="chatbubble" size={18} color={KAKAO_INK} />) : null}
      </View>
      <SignInError error={error} />
      <ConsentLine signIn={signIn} />
    </View>
  );
}

interface CardProps {
  onDone: OnDone;
  title?: string;
  subtitle?: string;
  /** 카드 맨 위 제목·설명 — 화면에 같은 제목이 이미 있으면(가입 화면) 끈다 */
  heading?: boolean;
}

/** 카카오·Google·Apple로 가입하고 무료 코칭 보너스 받기 */
export function SignupCard({ onDone, title, subtitle, heading = true }: CardProps) {
  const theme = useTheme();
  const signIn = useSignIn(onDone);
  const { apple, error, policyProps } = signIn;

  return (
    <View style={[styles.card, heading ? { backgroundColor: theme.surface } : styles.bare]}>
      {heading ? (
        <View style={styles.texts}>
          <AppText variant="title3" align="center" weight="700">
            {title ?? L(`가입하고 무료 코칭 ${SIGNUP_BONUS}회 더 받기`, `Sign up for ${SIGNUP_BONUS} more free sessions`)}
          </AppText>
          <AppText variant="small" color="textSecondary" align="center">
            {subtitle ?? L('사용 중인 계정으로 간편하게 가입하세요. 매일 무료 코칭 1회도 충전돼요.', 'Sign up with an account you already use. You’ll also get 1 free session every day.')}
          </AppText>
        </View>
      ) : null}

      {apple ? <AppleButton signIn={signIn} height={52} radius={Radius.md} /> : null}
      <GoogleButton signIn={signIn} height={52} radius={Radius.md} />

      {isKo ? <KakaoButton signIn={signIn} height={52} radius={Radius.md} /> : null}

      <SignInError error={error} />
      <AppText variant="caption" color="textTertiary" align="center">
        {L(
          '가입하면 이용약관과 개인정보 처리방침에 동의하는 것으로 봐요. 마이 탭에서 언제든 탈퇴할 수 있어요.',
          'By signing up, you agree to our Terms and Privacy Policy. You can delete your account anytime in the Me tab.',
        )}
      </AppText>
      <View style={styles.policyLinks}>
        <Pressable accessibilityRole="link" accessibilityLabel={L('이용약관 보기', 'View Terms')} {...policyProps(APP_CONFIG.termsUrl)} hitSlop={8}>
          <AppText variant="caption" color="primary" style={styles.policyLink}>{L('이용약관', 'Terms')}</AppText>
        </Pressable>
        <Pressable accessibilityRole="link" accessibilityLabel={L('개인정보 처리방침 보기', 'View Privacy Policy')} {...policyProps(APP_CONFIG.privacyUrl)} hitSlop={8}>
          <AppText variant="caption" color="primary" style={styles.policyLink}>{L('개인정보 처리방침', 'Privacy Policy')}</AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
  // 가입 화면처럼 제목이 바깥에 있으면 카드 테두리 없이 버튼만
  bare: { padding: 0 },
  texts: { gap: Spacing.xs, marginBottom: Spacing.xs, alignItems: 'center' },
  button: { height: 52, width: '100%' },
  google: { backgroundColor: '#FFFFFF', borderColor: '#747775', borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Platform.OS === 'ios' ? 12 : 10 },
  googleLogo: { width: 20, height: 20 },
  googleText: { fontWeight: '500' },
  googleBusy: { position: 'absolute', right: 12 },
  policyLinks: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: Spacing.lg },
  policyLink: { textDecorationLine: 'underline' },
  kakao: { backgroundColor: KAKAO_YELLOW, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
  stack: { gap: Spacing.sm },
  main: { height: 54 },
  other: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginVertical: -Spacing.xs },
  strip: { borderRadius: Radius.lg, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: Spacing.sm },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
