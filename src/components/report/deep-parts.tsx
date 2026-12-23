/** 결과서를 이루는 조각들 — 열린 결과서와 잠긴 결과서가 같은 모양을 써서, 결제하는 순간 그 자리에서 글만 채워진다 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { VeiledScore } from '@/components/coach/veil';
import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DeepEvidence, DeepReport } from '@/lib/deep-report';
import { L } from '@/lib/i18n';

/** 한 장(章) — 가는 선 위에 제목, 그 아래 글. locked 면 제목 옆에 자물쇠 */
export function Chapter({ title, note, locked, children }: { title: string; note?: string; locked?: boolean; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.chapter, { borderTopColor: theme.separator }]}>
      <View style={styles.titles}>
        <View style={styles.titleRow}>
          <AppText accessibilityRole="header" style={styles.title}>
            {title}
          </AppText>
          {locked ? <Ionicons name="lock-closed" size={15} color={theme.textTertiary} accessibilityLabel={L('잠겨 있어요', 'Locked')} /> : null}
        </View>
        {note ? (
          <AppText variant="small" color="textSecondary">
            {note}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** 읽는 글 — 본문보다 줄 사이가 넓다. 줄바꿈마다 문단을 나눈다 */
export function Prose({ text, strong }: { text: string; strong?: boolean }) {
  return (
    <View style={styles.paragraphs}>
      {text
        .split(/\n+/)
        .filter((p) => p.trim())
        .map((p, i) => (
          <AppText key={i} style={[styles.prose, strong ? styles.strong : null]}>
            {p.trim()}
          </AppText>
        ))}
    </View>
  );
}

/** 대화에서 옮긴 말 — 상대는 왼쪽 회색, 나는 오른쪽 보랏빛 말풍선. 말이 아니라 있었던 일이면 말풍선이 아니라 메모 */
export function Quote({ who, children }: { who: DeepEvidence['who']; children: ReactNode }) {
  const theme = useTheme();
  if (who === 'event') {
    return (
      <View style={[styles.event, { borderColor: theme.border }]}>
        <Ionicons name="time-outline" size={16} color={theme.textSecondary} style={styles.eventIcon} />
        <View style={styles.shrink}>{children}</View>
      </View>
    );
  }
  return <View style={[styles.bubble, who === 'me' ? styles.mine : styles.theirs, { backgroundColor: who === 'me' ? theme.bubbleUser : theme.surface }]}>{children}</View>;
}

const STRENGTH = L(['흔한 예의일 수 있음', '뚜렷함', '아주 뚜렷함'], ['Could be politeness', 'Clear', 'Very clear']);

/** 근거 하나 — 실제로 나온 말, 어느 쪽으로 얼마나 기우는지, 왜 그렇게 읽었는지. refusal(상대가 거절한 결과서)이면 다정한 말에도 하트를 붙이지 않는다 */
export function Evidence({ evidence: e, refusal }: { evidence: DeepEvidence; refusal?: boolean }) {
  const theme = useTheme();
  const good = e.kind === 'good' && !refusal;
  const polite = e.kind === 'good' && refusal;
  return (
    <View style={styles.evidence}>
      <Quote who={e.who}>
        <AppText style={styles.quote}>{e.quote}</AppText>
      </Quote>
      <View style={styles.meaning}>
        <View style={styles.tag}>
          <Ionicons name={good ? 'heart' : polite ? 'chatbubble-outline' : 'heart-dislike-outline'} size={14} color={good ? theme.heart : theme.textTertiary} />
          <AppText variant="caption" color="textSecondary" weight="600">
            {polite ? L('예의로 한 말', 'Just being polite') : `${good ? L('관심', 'Good sign') : L('걱정', 'Red flag')} · ${STRENGTH[e.weight - 1]}`}
          </AppText>
        </View>
        <Prose text={e.meaning} />
      </View>
    </View>
  );
}

const CONFIDENCE: Record<DeepReport['confidence'], { level: number; label: string }> = {
  low: { level: 1, label: L('확신 낮음', 'Low confidence') },
  mid: { level: 2, label: L('확신 보통', 'Medium confidence') },
  high: { level: 3, label: L('확신 높음', 'High confidence') },
};

/**
 * 결과서 첫머리 — 누구의 언제 결과서인지, 한마디 결론, 관심도, 무엇을 보고 썼는지.
 * score 가 'veiled' 면 숫자가 나왔지만 가려 둔 것, null 이면 그리지 않는다 (셀 근거가 없거나 상대가 거절했다)
 */
export function ReportHead({ eyebrow, headline, confidence, confidenceNote, score, clues }: { eyebrow: string; headline: string; confidence: DeepReport['confidence']; confidenceNote: string; score: number | 'veiled' | null; clues: number }) {
  const theme = useTheme();
  const { level, label } = CONFIDENCE[confidence];
  const veiled = score === 'veiled';
  return (
    <View style={styles.head}>
      <View style={styles.headTexts}>
        <AppText variant="smallStrong" color="textSecondary">
          {eyebrow}
        </AppText>
        <AppText accessibilityRole="header" style={styles.headline}>
          {headline}
        </AppText>
      </View>
      {score != null ? (
        <View
          accessible
          accessibilityLabel={veiled ? L('관심 있을 가능성, 열면 볼 수 있어요', 'Chance they’re into you, open the report to see it') : L(`관심 있을 가능성 ${score}%, 근거 ${clues}개로 셌어요`, `Chance they’re into you: ${score}%, counted from ${clues} clues`)}
          style={styles.score}>
          <View style={styles.scoreRow}>
            <View style={[styles.heart, { backgroundColor: theme.heartSoft }]}>
              <Ionicons name="heart" size={20} color={theme.heart} />
            </View>
            <View style={styles.flex}>
              <AppText variant="bodyStrong">{L('관심 있을 가능성', 'Chance they’re into you')}</AppText>
              <AppText variant="small" color="textSecondary">
                {L(`찾아낸 근거 ${clues}개로 셌어요`, `Counted from ${clues} clues`)}
              </AppText>
            </View>
            {veiled ? (
              <VeiledScore />
            ) : (
              <Text style={[styles.number, { color: theme.heart }]}>
                {score}
                <Text style={styles.unit}>%</Text>
              </Text>
            )}
          </View>
          <View style={[styles.track, { backgroundColor: theme.surface }]}>{veiled ? null : <View style={[styles.fill, { backgroundColor: theme.heart, width: `${score}%` }]} />}</View>
        </View>
      ) : null}
      <View style={styles.confidence}>
        <View style={styles.tag}>
          <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[1, 2, 3].map((n) => (
              <View key={n} style={[styles.dot, { backgroundColor: n <= level ? theme.text : theme.border }]} />
            ))}
          </View>
          <AppText variant="smallStrong">{label}</AppText>
        </View>
        <AppText variant="small" color="textSecondary">
          {confidenceNote}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  chapter: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.xxl, marginTop: Spacing.xxl + Spacing.xs, gap: Spacing.lg + 2 },
  titles: { gap: Spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4, flexShrink: 1 },
  paragraphs: { gap: Spacing.md },
  prose: { fontSize: 16, lineHeight: 26, letterSpacing: -0.1 },
  strong: { fontSize: 18, lineHeight: 29, fontWeight: '600', letterSpacing: -0.3 },
  bubble: { maxWidth: '90%', borderRadius: 20, paddingHorizontal: 15, paddingVertical: 10 },
  theirs: { alignSelf: 'flex-start', borderTopLeftRadius: 6 },
  mine: { alignSelf: 'flex-end', borderTopRightRadius: 6 },
  quote: { fontSize: 16, lineHeight: 24, fontWeight: '500', letterSpacing: -0.2 },
  event: { alignSelf: 'stretch', flexDirection: 'row', gap: Spacing.sm, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 10 },
  eventIcon: { marginTop: 4 },
  evidence: { gap: Spacing.md },
  meaning: { gap: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  head: { gap: Spacing.xl },
  headTexts: { gap: Spacing.sm },
  headline: { fontSize: 26, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
  score: { gap: Spacing.md },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  heart: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  // 화면의 큰 숫자는 이것 하나
  number: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -1 },
  unit: { fontSize: 19, letterSpacing: 0 },
  track: { height: 5, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
  confidence: { gap: Spacing.xs },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
