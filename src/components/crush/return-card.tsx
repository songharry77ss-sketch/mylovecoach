import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { isUnnamedCrush } from '@/components/crush/crush-name';
import { AppText } from '@/components/ui/app-text';
import { useInsetFill } from '@/components/ui/list-group';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { relativeTime } from '@/lib/format';
import { L } from '@/lib/i18n';
import type { ReturnVisit } from '@/lib/return-visit';

interface ReturnCardProps {
  visit: ReturnVisit;
  /** 이름을 적지 않는다 (마이의 「채팅 미리보기 숨기기」를 켠 사람) */
  hideName: boolean;
  /** 사진 고르는 창을 여는 중 */
  busy: boolean;
  onCapture: () => void;
  onWaiting: () => void;
  onClose: () => void;
}

/**
 * 「답이 왔어요?」 — 코칭받고 다시 온 사람에게 그 대화부터 이어 준다 (lib/return-visit 가 언제 물을지 정한다).
 * 홈에서 색이 찬 버튼은 「캡처 올리기」 하나라, 여기 버튼은 검정과 흰 면으로 둔다.
 */
export function ReturnCard({ visit, hideName, busy, onCapture, onWaiting, onClose }: ReturnCardProps) {
  const theme = useTheme();
  const fill = useInsetFill();
  const dark = useColorScheme() === 'dark';
  const { name } = visit.crush;
  const named = !hideName && !isUnnamedCrush(name);
  return (
    <View style={[styles.card, { backgroundColor: fill }]}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <AppText variant="title3" weight="700" accessibilityRole="header">
            {named ? L(`${name}님한테 답이 왔어요?`, `Did ${name} text back?`) : L('그 뒤로 답이 왔어요?', 'Did they text back?')}
          </AppText>
          <AppText variant="small" color="textSecondary">
            {L(`${relativeTime(visit.message.createdAt)}에 코칭받은 대화예요`, `You asked me about it ${relativeTime(visit.message.createdAt)}`)}
          </AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={L('이 질문 닫기', 'Dismiss')} onPress={onClose} hitSlop={14}>
          <Ionicons name="close" size={18} color={theme.textTertiary} />
        </Pressable>
      </View>
      <View style={styles.actions}>
        <PressableScale feedback={false} pressedScale={0.97} disabled={busy} onPress={onCapture} accessibilityLabel={L('답이 왔어요, 캡처 올리기', 'They texted back, upload a screenshot')} style={[styles.button, styles.wide, { backgroundColor: theme.text }]}>
          {busy ? (
            <ActivityIndicator size="small" color={theme.background} />
          ) : (
            <AppText variant="smallStrong" color={theme.background}>
              {L('왔어요 · 캡처 올리기', 'Yes · Upload it')}
            </AppText>
          )}
        </PressableScale>
        <PressableScale feedback="tap" pressedScale={0.97} onPress={onWaiting} style={[styles.button, { backgroundColor: dark ? theme.surfaceSelected : theme.card }]}>
          <AppText variant="smallStrong">{L('아직이에요', 'Not yet')}</AppText>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: { borderRadius: 24, padding: Spacing.lg + 2, gap: Spacing.md + 2 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md },
  // 글자를 크게 켜면 두 줄로 나뉜다
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  button: { flexGrow: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.md + 2 },
  wide: { flexGrow: 2 },
});
