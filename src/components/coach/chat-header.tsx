import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { crushDisplayName } from '@/components/crush/crush-name';
import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { GlassSurface, liquidGlass } from '@/components/ui/glass-surface';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { isKo, L } from '@/lib/i18n';
import { relationshipLabel } from '@/lib/labels';
import type { Crush } from '@/lib/types';

/** 대화방 머리말 — 누구와의 대화인지, 관계와 호감 온도. 누르면 상대 정보 */
export function ChatTitle({ crush, stranger, onPress }: { crush: Crush; /** 아직 아무것도 모르는 상대 — 앱이 넣어 둔 「썸」을 사실처럼 적지 않는다 */ stranger: boolean; onPress: () => void }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  // 뒤로 가기와 오른쪽 버튼 묶음 사이
  const room = { maxWidth: Math.min(230, width - 168) };
  if (crush.secret) {
    return (
      <View style={[styles.title, room]}>
        <View style={[styles.secret, { backgroundColor: theme.text }]}>
          <Ionicons name="eye-off" size={16} color={theme.background} />
        </View>
        <View>
          <AppText variant="bodyStrong">{L('비밀 상담', 'Private chat')}</AppText>
          <AppText variant="caption" color="textTertiary">
            {L('나가면 기록이 사라져요', 'Erased when you leave')}
          </AppText>
        </View>
      </View>
    );
  }
  const name = crushDisplayName(crush.name);
  // 관계 이름이 긴 말(영어 등)은 좁은 화면에서 MBTI 를 뺀다. 자리가 모자라면 관계부터 줄이고 온도는 늘 보인다
  const about = [stranger ? '' : relationshipLabel(crush.relationship).label, isKo || width >= 400 ? crush.mbti : ''].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={L(`${crush.name} 정보 수정`, `Edit ${name}’s info`)} onPress={onPress} style={[styles.title, room]}>
      <Avatar name={name} uri={crush.photoUri} size={34} seed={crush.id} />
      <View style={styles.shrink}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {name}
        </AppText>
        <View style={styles.about}>
          {about ? (
            <AppText variant="caption" color="textSecondary" numberOfLines={1} style={styles.shrink}>
              {about}
            </AppText>
          ) : null}
          <AppText variant="caption" color="textSecondary" numberOfLines={1}>
            {about ? L('· 호감 ', '· Interest ') : L('호감 ', 'Interest ')}
            <AppText variant="caption" color="heart" weight="700">
              {crush.heat ?? 0}°
            </AppText>
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

/**
 * 머리말 오른쪽 버튼 묶음 — 탭 바와 같은 유리 캡슐 (그림자 없이 가는 테두리만).
 * iOS 26 은 시스템이 머리말 버튼에 유리 캡슐을 직접 씌우므로 겹치지 않게 버튼만 둔다.
 */
export function HeaderCapsule({ children }: { children: ReactNode }) {
  if (liquidGlass()) return <View style={styles.capsule}>{children}</View>;
  return (
    <GlassSurface radius={20} floating={false} style={styles.capsule}>
      {children}
    </GlassSurface>
  );
}

/** 목록을 올렸을 때 머리말(과 기억 띠) 아래에 생기는 가는 선 + 아주 옅은 그림자 */
export function ScrollEdge({ visible }: { visible: boolean }) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const shown = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: 180 });
  }, [visible, shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <Animated.View pointerEvents="none" style={[styles.edge, style]}>
      <View style={[styles.line, { backgroundColor: theme.border }]} />
      {!dark ? <LinearGradient colors={[`${theme.text}0F`, `${theme.text}00`]} style={styles.shade} /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  title: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  about: { flexDirection: 'row', columnGap: 3 },
  secret: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  capsule: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2, marginRight: Platform.OS === 'web' ? Spacing.sm : 0 },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2 },
  line: { height: StyleSheet.hairlineWidth },
  shade: { height: 8 },
});
