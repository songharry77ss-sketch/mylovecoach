// 화면 실험실(docs/UI_LAB.md) — 저장소·언어를 읽는 다른 모듈보다 먼저. 앱과 보통 웹 빌드에서는 빈 파일이다
import '@/lab/boot';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useGoodwillNotice } from '@/components/billing/use-goodwill-notice';
import { AiConsentHost } from '@/components/coach/ai-consent-sheet';
import { CelebrationProvider } from '@/components/fx/celebration';
import { IntroSplash } from '@/components/fx/intro-splash';
import { AppUpdateHost } from '@/components/ui/app-update-sheet';
import { ProfileQuickHost } from '@/components/profile/profile-quick-sheet';
import { SystemBarsReady } from '@/components/ui/system-bars';
import { ToastProvider } from '@/components/ui/toast';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { flushAnalytics, initAnalytics, launchAcquisition, pauseAnalytics, resumeAnalytics, trackScreen, updateIdentity } from '@/lib/analytics';
import { checkInstallAttribution } from '@/lib/install-attribution';
import { endBilling, initBilling } from '@/lib/billing/iap';
import { refreshTeam } from '@/lib/billing/team';
import { linkMember } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { haptic, setHapticsEnabled } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { isDemoMode } from '@/lib/demo';
import { cleanupOrphanImages, clearImageCaches } from '@/lib/images';
import { skipIntroForPath } from '@/lib/intro-paths';
import { processPendingDeletion } from '@/lib/server-deletion';
import { isFullDeletion, useAppStore, type AppState as StoreState } from '@/store/app-store';

SplashScreen.preventAutoHideAsync().catch(() => {});
// 같은 로고의 인트로로 이어지므로 네이티브 페이드와 로고 움직임이 겹치지 않게 한다.
SplashScreen.setOptions({ duration: 0, fade: false });

const INTRO_SAFETY_MS = 7000;
const hideNativeSplash = () => {
  SplashScreen.hideAsync().catch(() => {});
};

/** 저장된 진동 설정을 읽은 뒤에만 두근 효과를 낸다. 웹은 누르기 전 진동이 제한되므로 건너뛴다. */
const introBeat = () => {
  if (Platform.OS === 'web') return;
  const s = useAppStore.getState();
  if (useAppStore.persist.hasHydrated() && s.hapticsOn) haptic.heartbeat();
};

/**
 * 이용 기록에 실을 이용자 상태 (lib/analytics 의 Identity). ready 는 저장소를 실제로 다 읽었는지 —
 * 그 전(2.5초 안전장치로 먼저 시작)에는 기기 ID 가 임시 값이라 보내지 않는다 (임시 ID 로 쌓인 기록은 삭제 요청으로 지울 수 없다)
 */
const analyticsIdentity = (s: StoreState, ready: boolean) => ({
  deviceId: s.deviceId,
  ready,
  user: s.user,
  // 회원(가입한 사람)만 앱에서 정한 별명을 회원 정보로 보낸다 — 운영자가 별명으로 찾을 수 있게 (처리방침 회원 항목, 2026-11-28). 비회원은 보내지 않는다
  memberName: s.member ? s.user?.name?.trim().slice(0, 60) || null : null,
  premiumPlan: s.premium?.plan ?? null,
  crushCount: Object.keys(s.crushes).length,
  acquisition: s.acquisition,
  contentConsent: s.contentConsent === true,
  deletionPending: isFullDeletion(s.pendingDeletion),
  contentDeletionPending: s.pendingDeletion != null,
  // A/B 「처음 5분 무제한」 — 실험 전부터 쓰던 기기(na)는 붙이지 않는다
  experiment: s.introArm === 'na' ? null : `free5:${s.introArm}`,
});

// 데모 웹 빌드가 임의의 경로(예: 호스팅 페이지 하위 경로)에서 열려도 라우터가 '/'에서 시작하도록 합니다.
if (Platform.OS === 'web' && process.env.EXPO_PUBLIC_DEMO_MODE === '1' && typeof window !== 'undefined') {
  try {
    window.history.replaceState(null, '', '/');
  } catch {
    // sandboxed iframe 등에서는 무시
  }
}

export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const scheme = useColorScheme();
  const hydrated = useAppStore((s) => s.hydrated);
  const colors = Colors[scheme];

  const setHydrated = useAppStore((s) => s.setHydrated);
  const hapticsOn = useAppStore((s) => s.hapticsOn);
  const pathname = usePathname();
  const [introDone, setIntroDone] = useState(() => isDemoMode || skipIntroForPath(pathname));

  // 마이 탭의 「진동 효과」 설정을 진동 모듈에 반영
  useEffect(() => {
    setHapticsEnabled(hapticsOn);
  }, [hapticsOn]);

  useEffect(() => {
    if (hydrated) return;
    // 저장소 접근이 막힌 환경(사생활 보호 모드 등)에서도 앱이 멈추지 않도록 안전장치
    const t = setTimeout(() => setHydrated(), 2500);
    return () => clearTimeout(t);
  }, [hydrated, setHydrated]);

  // 첫 경로가 늦게 정해져도 빠른 코칭·로그인 콜백은 저장소 준비 후 곧바로 보인다.
  useEffect(() => {
    if (!introDone && hydrated && skipIntroForPath(pathname)) setIntroDone(true);
  }, [introDone, hydrated, pathname]);

  useEffect(() => {
    if (!hydrated) return;
    // 인트로 첫 그림이 준비되면 onShown 에서 내린다. 준비 알림이 누락돼도 화면은 열린다.
    const t = setTimeout(hideNativeSplash, introDone ? 0 : 1500);
    return () => clearTimeout(t);
  }, [hydrated, introDone]);

  useEffect(() => {
    if (introDone) return;
    const t = setTimeout(() => {
      hideNativeSplash();
      setIntroDone(true);
    }, INTRO_SAFETY_MS);
    return () => clearTimeout(t);
  }, [introDone]);

  // 저장소를 다 읽은 뒤, 어떤 채팅방에도 연결되지 않은 캡처 파일을 지운다 (비밀 상담 흔적 포함)
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      // 저장소를 실제로 다 읽은 뒤에만 지운다 — 2.5초 안전장치로 먼저 열린 경우 대화 목록이 비어 있어 모든 캡처를 지울 수 있다
      if (!useAppStore.persist.hasHydrated()) return;
      const s = useAppStore.getState();
      const keep = new Set<string>();
      Object.values(s.messages).forEach((list) => list.forEach((m) => m.imageUri && keep.add(m.imageUri)));
      Object.values(s.crushes).forEach((c) => c.photoUri && keep.add(c.photoUri));
      cleanupOrphanImages(keep);
      clearImageCaches();
    }, 3000);
    return () => clearTimeout(t);
  }, [hydrated]);

  // 서비스 이용 기록 (만 14세 이상 기본 수집 — 저장소를 다 읽은 뒤부터 전송)
  useEffect(() => {
    if (!hydrated) return;
    // 처음 실행이면 어디서 들어왔는지 기기에 적어 둔다 (이용 기록과 함께 전송)
    if (!useAppStore.getState().acquisition) useAppStore.getState().setAcquisition(launchAcquisition());
    // 어느 광고·링크로 설치했는지 처음 한 번 확인해 덧붙인다 (안드로이드 Play 설치 경로·아이폰 애플 광고 귀속)
    checkInstallAttribution().catch(() => {});
    // 저장소를 실제로 다 읽기 전(2.5초 안전장치로 먼저 시작)에는 기기 ID 가 임시 값이라 보내지 않는다 —
    // 임시 ID 로 쌓인 기록은 삭제 요청으로 지울 수 없기 때문. 다 읽으면 아래 onFinishHydration 이 이어서 켠다
    const loaded = () => useAppStore.persist.hasHydrated();
    initAnalytics(analyticsIdentity(useAppStore.getState(), loaded()));
    // 서버에 남은 기록 삭제 요청이 있으면(지난번에 못 보냈거나 방금 생김) 보낸다
    processPendingDeletion().catch(() => {});
    const unsubscribe = useAppStore.subscribe((next, prev) => {
      updateIdentity(analyticsIdentity(next, loaded()));
      // 나이를 만 14세 미만으로 바꾸면 서버에 남은 기록도 모두 지운다 (법정대리인 동의를 받지 않으므로).
      // 저장소를 읽어 들이는 순간(빈 상태 → 저장된 프로필)은 바꾼 것이 아니므로 건너뛴다
      const under = (u: typeof next.user) => u?.age != null && u.age < 14;
      if (loaded() && under(next.user) && !under(prev.user)) next.requestServerDeletion();
      if (next.pendingDeletion && next.pendingDeletion !== prev.pendingDeletion) processPendingDeletion().catch(() => {});
    });
    // 저장소를 늦게 다 읽었으면 그때 실제 기기 ID·동의로 이어서 켠다
    const unsubLoaded = useAppStore.persist.onFinishHydration((st) => {
      updateIdentity(analyticsIdentity(st, true));
      processPendingDeletion().catch(() => {});
    });
    // 떠날 때 남은 기록과 세션 끝을 보낸다. 30분 안에 돌아오면 같은 세션을 이어 쓰고, 떠나 있던 시간은 세지 않는다
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        resumeAnalytics();
        processPendingDeletion().catch(() => {});
      } else pauseAnalytics(state);
    });
    return () => {
      flushAnalytics(true);
      unsubscribe();
      unsubLoaded();
      sub.remove();
    };
  }, [hydrated]);

  // 화면 전환마다 체류 시간 기록
  useEffect(() => {
    if (hydrated && pathname) trackScreen(pathname);
  }, [hydrated, pathname]);

  // 스토어 연결 → 구매 상태 확인. 스토어에 닿지 못하면(undefined) 저장된 상태를 그대로 둔다
  useEffect(() => {
    if (!hydrated) return;
    let alive = true;
    initBilling({
      onPremium: (premium) => useAppStore.getState().setPremium(premium),
      onConsumable: (plan, transactionId, boughtAt) => {
        if (useAppStore.getState().grantConsumable(plan, transactionId, boughtAt)) haptic.celebrate();
      },
    })
      .then((result) => {
        if (alive && result !== undefined) useAppStore.getState().setPremium(result);
      })
      .catch(() => {});
    return () => {
      alive = false;
      endBilling();
    };
  }, [hydrated]);

  // 관리자가 무제한을 허용한 팀원 기기인지 — 켤 때와 앱으로 돌아올 때 확인
  useEffect(() => {
    if (!hydrated) return;
    refreshTeam().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshTeam().catch(() => {});
    });
    return () => sub.remove();
  }, [hydrated]);

  // 로그인은 돼 있는데 회원 연결을 못 마친 경우(웹에서 돌아오다 끊김 등) 조용히 다시 잇는다.
  // 반대로 로그인 세션이 끝났으면(만료·다른 곳에서 로그아웃) 기기의 회원 표시도 지운다 — 네트워크 오류일 때는 그대로 둔다
  useEffect(() => {
    if (!hydrated || !supabase) return;
    const client = supabase;
    client.auth
      .getSession()
      .then(({ data, error }) => {
        const { member, setMember } = useAppStore.getState();
        if (data.session && !member) return linkMember();
        if (!data.session && !error && member) setMember(null);
      })
      .catch(() => {});
    const { data: listener } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') useAppStore.getState().setMember(null);
    });
    return () => listener.subscription.unsubscribe();
  }, [hydrated]);

  useGoodwillNotice(hydrated && introDone);

  const navTheme = {
    ...(scheme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(scheme === 'dark' ? DarkTheme : DefaultTheme).colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
    },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider value={navTheme}>
          <ToastProvider>
            {/* 기본 상태 표시줄 색 — 화면보다 먼저 그려야 짙은 화면이 각자 띄우는 흰 글자(FocusStatusBar)가 그 위에 쌓여 이긴다 */}
            <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
            {/* 인트로 아래 화면은 계속 준비하되 화면 낭독기가 가려진 버튼을 읽지 않게 한다. */}
            <View style={styles.fill} importantForAccessibility={introDone ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!introDone}>
            <CelebrationProvider>
            <SystemBarsReady.Provider value={introDone}>
            <Stack
              screenOptions={{
                headerShadowVisible: false,
                headerTitleStyle: { fontWeight: '700', fontSize: 17 },
                headerBackButtonDisplayMode: 'minimal',
                headerTintColor: colors.text,
                contentStyle: { backgroundColor: colors.background },
                // 1.2: 안드로이드도 아이폰처럼 오른쪽에서 밀려 들어오고, 아래에서 올라오는 화면(모달)은 아래에서 올라오게
                ...(Platform.OS === 'android' ? { animation: 'ios_from_right' as const } : null),
              }}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="about-me" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="start" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="crush/new" options={{ title: L('새 채팅방', 'New chat'), presentation: 'modal', ...ANDROID_MODAL }} />
              <Stack.Screen name="crush/[id]/index" options={{ title: '' }} />
              <Stack.Screen name="crush/[id]/edit" options={{ title: L('상대 정보 수정', 'Edit their info'), presentation: 'modal', ...ANDROID_MODAL }} />
              <Stack.Screen name="crush/[id]/report" options={{ title: L('상대 분석 보고서', 'Crush report') }} />
              <Stack.Screen name="practice/[id]" options={{ title: '' }} />
              <Stack.Screen name="practice/custom" options={{ title: L('연습 상대 만들기', 'Create a practice match'), presentation: 'modal', ...ANDROID_MODAL }} />
              <Stack.Screen name="mind" options={{ title: L('속마음 풀이', 'Read their mind') }} />
              <Stack.Screen name="tips/[topic]" options={{ title: '' }} />
              <Stack.Screen name="quick" options={{ title: L('빠른 코칭', 'Quick coaching'), presentation: 'modal', ...ANDROID_MODAL }} />
              <Stack.Screen name="kkti/index" options={{ headerShown: false }} />
              <Stack.Screen name="kkti/result" options={{ headerShown: false }} />
              <Stack.Screen name="settings/profile" options={{ title: L('내 프로필', 'My profile') }} />
              <Stack.Screen name="settings/api-key" options={{ title: L('AI 코치 연결', 'Connect AI coach') }} />
              <Stack.Screen name="settings/privacy" options={{ title: L('개인정보 설정', 'Privacy settings') }} />
              {/* 마이 → 큰 주제 4개 (11/12 회의 4번). 큰 제목·뒤로 가기·유리 머리말은 화면이 직접 그린다 (components/ui/sub-screen) */}
              <Stack.Screen name="settings/account" options={{ title: L('이용권·계정', 'Plan & account'), headerShown: false }} />
              <Stack.Screen name="settings/app" options={{ title: L('앱 설정', 'App settings'), headerShown: false }} />
              <Stack.Screen name="settings/data" options={{ title: L('개인정보', 'Privacy'), headerShown: false }} />
              <Stack.Screen name="settings/help" options={{ title: L('도움말·정보', 'Help & info'), headerShown: false }} />
              <Stack.Screen name="coupon" options={{ title: L('쿠폰 코드', 'Coupon code'), headerShown: false }} />
              <Stack.Screen name="paywall" options={{ headerShown: false, presentation: 'modal', ...ANDROID_MODAL }} />
              {/* 막힌 순간 보던 화면 위로 올라오는 결제 시트 (lib/billing/paywall-route) */}
              <Stack.Screen name="unlock" options={{ headerShown: false, presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }} />
              <Stack.Screen name="signup" options={{ headerShown: false, presentation: 'modal', ...ANDROID_MODAL }} />
              <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
              <Stack.Screen name="+not-found" options={{ title: L('페이지를 찾을 수 없어요', 'Page not found') }} />
            </Stack>
            </SystemBarsReady.Provider>
            </CelebrationProvider>
            </View>
            {/* AI 로 대화를 보내기 전 동의 시트 — 어느 화면(모달 포함)에서 AI 를 부르든 여기서 하나만 뜬다 */}
            <AiConsentHost />
            {/* 스토어에 새 버전이 나와 있으면 업데이트를 권한다 — 인트로가 끝난 뒤에만 */}
            <AppUpdateHost enabled={introDone} />
            {/* 가입 직후 「나를 알려 주세요」(나이대·성별·연애 상태·고민, 모두 선택) — 회원에게 한 번만, 새 버전 안내 뒤에 */}
            <ProfileQuickHost enabled={introDone} />
          </ToastProvider>
          {introDone ? null : <IntroSplash ready={hydrated} onShown={hideNativeSplash} onBeat={introBeat} onDone={() => setIntroDone(true)} />}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** 안드로이드 모달 — 아래에서 올라온다 (아이폰은 시스템 카드 모달) */
const ANDROID_MODAL = Platform.OS === 'android' ? ({ animation: 'slide_from_bottom' } as const) : null;

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
