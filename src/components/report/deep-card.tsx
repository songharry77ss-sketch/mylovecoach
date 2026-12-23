import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { isUnnamedCrush } from '@/components/crush/crush-name';
import { AppText } from '@/components/ui/app-text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Radius, Spacing } from '@/constants/theme';
import { reportReachable, useReportWay, type ReportWay } from '@/hooks/use-report-way';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { previewLock } from '@/lib/billing/preview';
import { formatDay } from '@/lib/billing/quota';
import { useDeepJobs } from '@/lib/deep-job';
import { deepMaterials } from '@/lib/deep-request';
import { L } from '@/lib/i18n';
import type { ChatMessage, CoachSignal } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

const EMPTY: ChatMessage[] = [];
/** 이번 실행에서 카드를 본 대화방 — 목록이 카드를 내렸다 다시 그려도 한 번만 적는다 */
const seen = new Set<string>();

/**
 * 대화방의 「속마음 결과서」 카드 — 가장 최근 답 바로 아래에 놓인다. 방금 답에서 찾은 신호 하나를 그대로 보여 주고, 나머지가 무엇인지 말한다.
 * 보일지 말지는 스스로 정한다: 비밀 상담 · 거절 · 읽은 대화 없음 · 잠긴 답 · 살 수도 열 수도 없으면 null
 */
export function DeepCard({ crushId }: { crushId: string }) {
  const theme = useTheme();
  const router = useRouter();
  const crush = useAppStore((s) => s.crushes[crushId]);
  const messages = useAppStore((s) => s.messages[crushId]) ?? EMPTY;
  const job = useDeepJobs((s) => s[crushId]);
  const way = useReportWay();

  const { refused } = useMemo(() => deepMaterials(messages, undefined), [messages]);
  const latest = [...messages].reverse().find((m) => m.analysis && m.analysis.readable !== false);
  const analysis = latest?.analysis;
  const deep = crush?.deep;
  const making = job?.startedAt != null;
  const visible = Boolean(crush && !crush.secret && analysis && !refused && !previewLock(analysis, latest?.preview) && (deep || making || reportReachable(way)));
  useEffect(() => {
    if (!visible || seen.has(crushId)) return;
    seen.add(crushId);
    track('deep_card_view');
  }, [visible, crushId]);
  if (!visible || !crush || !analysis) return null;

  const open = () => router.push({ pathname: '/crush/[id]/report', params: { id: crushId } });
  const opened = deep != null && (deep.opened || way.kind === 'free');
  // 이미 읽은 결과서는 다시 권하지 않는다 — 언제든 다시 볼 수 있게 한 줄로만 둔다
  if (deep && opened && !making) {
    return (
      <Row
        title={L(`속마음 결과서 · ${formatDay(deep.at)}`, `Deep report · ${formatDay(deep.at)}`)}
        note={deep.data.headline}
        label={L(`${formatDay(deep.at)} 속마음 결과서 다시 보기. ${deep.data.headline}`, `Reread your ${formatDay(deep.at)} deep report. ${deep.data.headline}`)}
        onPress={open}
      />
    );
  }
  if (making) return <Row title={L('속마음 결과서를 쓰고 있어요', 'Writing your deep report')} note={L('다 되면 여기에서 볼 수 있어요', 'You’ll find it here when it’s done')} onPress={open} />;

  const name = isUnnamedCrush(crush.name) ? null : crush.name.trim();
  const clue = deep ? null : strongest(analysis.signals);
  return (
    <Animated.View entering={FadeInDown.delay(200).duration(320)} style={[styles.card, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <AppText accessibilityRole="header" style={styles.title}>
        {name ? L(`${name}님은 지금 나를 어떻게 볼까`, `How does ${name} really see you?`) : L('그 사람은 지금 나를 어떻게 볼까', 'How do they really see you?')}
      </AppText>
      {deep ? (
        <AppText variant="body">{deep.data.headline}</AppText>
      ) : clue ? (
        // 신호에는 누가 한 말인지가 없다 — 한쪽 말풍선으로 그리지 않고 인용으로만 둔다
        <View style={[styles.clue, { backgroundColor: theme.surface }]}>
          <Ionicons name={clue.kind === 'good' ? 'heart' : 'heart-dislike-outline'} size={16} color={clue.kind === 'good' ? theme.heart : theme.textTertiary} style={styles.icon} />
          <View style={styles.flex}>
            <AppText variant="bodyStrong">{L(`「${clue.quote.trim()}」`, `“${clue.quote.trim()}”`)}</AppText>
            {clue.why.trim() ? (
              <AppText variant="small" color="textSecondary">
                {clue.why.trim()}
              </AppText>
            ) : null}
          </View>
        </View>
      ) : null}
      <AppText variant="small" color="textSecondary">
        {deep
          ? L(`근거 ${deep.data.evidence.length - 1}개 더 · 보낼 말 ${deep.data.messages.length}개 · 하지 말 것 · 2주 계획`, `${deep.data.evidence.length - 1} more clues · ${deep.data.messages.length} texts to send · What to avoid · Your next 2 weeks`)
          : L('근거 · 지금 보낼 말 3개 · 하지 말 것 · 2주 계획', 'The clues · 3 texts to send · What to avoid · Your next 2 weeks')}
      </AppText>
      <View style={styles.foot}>
        <PressableScale accessibilityLabel={L('속마음 결과서 보기', 'See the deep report')} feedback="tap" onPress={open} style={[styles.button, { backgroundColor: theme.surface }]}>
          <AppText variant="bodyStrong">{L('속마음 결과서 보기', 'See the deep report')}</AppText>
        </PressableScale>
        <AppText variant="caption" color="textSecondary" align="center">
          {priceNote(way)}
        </AppText>
      </View>
    </Animated.View>
  );
}

/** 가장 뚜렷한 신호 하나 (같으면 먼저 나온 것) */
const strongest = (signals: CoachSignal[] | undefined): CoachSignal | null =>
  (signals ?? []).filter((s) => s.quote.trim()).reduce<CoachSignal | null>((best, s) => (!best || s.weight > best.weight ? s : best), null);

function priceNote(way: ReportWay): string {
  if (way.kind === 'buy') return L(`앞부분 무료 · 전체 ${way.price}`, `First part free · Full report ${way.price}`);
  if (way.kind === 'owned') return L(`가진 결과서 ${way.left}건`, `You have ${way.left} ${way.left === 1 ? 'report' : 'reports'}`);
  return L('앞부분 무료', 'First part free');
}

/** 한 줄 카드 — 만드는 중이거나 이미 읽은 결과서 */
function Row({ title, note, label, onPress }: { title: string; note: string; label?: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <PressableScale accessibilityLabel={label ?? `${title}. ${note}`} feedback="tap" onPress={onPress} style={[styles.row, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={styles.rowTexts}>
        <AppText variant="smallStrong">{title}</AppText>
        <AppText variant="small" color="textSecondary" numberOfLines={2}>
          {note}
        </AppText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: { alignSelf: 'stretch', borderWidth: 1, borderRadius: 24, padding: Spacing.lg + 2, gap: Spacing.md + 2 },
  title: { fontSize: 18, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3 },
  clue: { flexDirection: 'row', gap: Spacing.sm + 2, borderRadius: 18, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  icon: { marginTop: 4 },
  foot: { gap: Spacing.sm },
  button: { height: 48, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  row: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1, borderRadius: 20, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, minHeight: 60 },
  rowTexts: { flex: 1, gap: 2 },
});
