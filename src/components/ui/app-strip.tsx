import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { mobileWebStore, STORE_URL } from '@/lib/app-download';
import { SIGNUP_BONUS } from '@/lib/billing/plans';
import { L } from '@/lib/i18n';
import { useAppStore } from '@/store/app-store';

/**
 * 휴대폰 웹의 「앱 받기」 띠 (1.7.0) — 첫 화면과 탭의 맨 아래. 앱과 컴퓨터에서는 그리지 않는다.
 * 무료 3회는 가입 보너스라 「앱에서 가입하면」이라고 적고, 이미 가입한 사람에게는 보이지 않는다.
 * 버튼은 검정 — 파랑은 화면의 주요 버튼 하나에만.
 */
export function AppStrip({ from }: { from: 'start' | 'tabs' }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const member = useAppStore((s) => s.member != null);
  const [store] = useState(mobileWebStore);
  if (!store || member) return null;
  return (
    <View style={[styles.strip, { backgroundColor: theme.background, borderTopColor: theme.border, paddingBottom: insets.bottom + Spacing.sm }]}>
      <AppText variant="smallStrong" style={styles.text}>
        {L(`앱에서 가입하면 코칭 ${SIGNUP_BONUS}회 무료`, `Sign up in the app for ${SIGNUP_BONUS} free sessions`)}
      </AppText>
      <Pressable
        accessibilityRole="link"
        onPress={() => {
          track('app_download_click', { store, reason: from });
          Linking.openURL(STORE_URL[store]).catch(() => {});
        }}
        hitSlop={6}
        style={({ pressed }) => [styles.button, { backgroundColor: theme.text, opacity: pressed ? 0.7 : 1 }]}>
        <AppText variant="smallStrong" color={theme.background}>
          {L('앱 받기', 'Get the app')}
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  text: { flexShrink: 1, flexGrow: 1, maxWidth: 420 },
  button: { height: 36, paddingHorizontal: Spacing.lg, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
});
