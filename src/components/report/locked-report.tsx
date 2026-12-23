import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { VeiledText } from '@/components/coach/veil';
import { Chapter, Evidence, Quote, ReportHead } from '@/components/report/deep-parts';
import { AppText } from '@/components/ui/app-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DeepPreview } from '@/lib/deep-preview';
import { L } from '@/lib/i18n';

const HIDDEN = L('가린 글이에요. 열면 볼 수 있어요', 'Hidden. Open the report to read it');

/**
 * 잠긴 결과서 — 결론과 첫 근거는 그대로 보이고, 나머지는 실제 제목·개수와 흐린 글로 무엇이 들었는지 보인다.
 * 가린 글의 내용은 여기까지 오지 않는다 (lib/deep-preview)
 */
export function LockedReport({ preview: p, eyebrow }: { preview: DeepPreview; eyebrow: string }) {
  const more = p.evidence - 1;
  const rest = [
    p.changes ? L(`처음과 지금, 달라진 것 ${p.changes}가지`, `${p.changes} things that changed since the start`) : null,
    p.moments ? L(`다가온 순간과 물러난 순간 ${p.moments}개`, `${p.moments} moments they leaned in or pulled back`) : null,
    p.donts ? L(`하지 말 것 ${p.donts}가지와 대신 할 것`, `${p.donts} things not to do, and what to do instead`) : null,
    p.plan ? L(`앞으로 2주 계획 ${p.plan}단계`, `A ${p.plan}-step plan for the next 2 weeks`) : null,
    L('답이 없을 때 언제 멈출지', 'When to stop if they go quiet'),
  ].filter((x): x is string => x != null);
  return (
    <View>
      <ReportHead eyebrow={eyebrow} headline={p.headline} confidence={p.confidence} confidenceNote={p.confidenceNote} score={p.scored ? 'veiled' : null} clues={p.evidence} />

      <Chapter title={L(`그렇게 본 근거 ${p.evidence}개`, `${p.evidence} clues behind this`)}>
        {p.lead ? <Evidence evidence={p.lead} /> : null}
        {p.next ? (
          <View style={styles.veiled}>
            <Quote who={p.next.who}>
              <VeiledText peek={p.next.quote} label={HIDDEN} />
            </Quote>
            <VeiledText peek={p.next.meaning} label={HIDDEN} />
          </View>
        ) : null}
        {more > 0 ? (
          <AppText variant="smallStrong" color="textSecondary">
            {L(`근거가 ${more}개 더 있어요`, `${more} more ${more === 1 ? 'clue' : 'clues'}`)}
          </AppText>
        ) : null}
      </Chapter>

      <Chapter title={L('지금 그 사람 마음', 'What they’re feeling right now')} locked>
        <VeiledText peek={p.feelings} label={HIDDEN} />
      </Chapter>

      {p.missed.hidden.length ? (
        <Chapter title={L('놓치기 쉬운 것 하나', 'One thing that’s easy to miss')} locked>
          <VeiledText peek={p.missed} label={HIDDEN} />
        </Chapter>
      ) : null}

      {p.messages.length ? (
        <Chapter title={L(`지금 보낼 말 ${p.messages.length}개`, `${p.messages.length} texts to send`)} note={L('내 말투 그대로, 언제 보낼지까지', 'In your own style, with when to send each one')} locked>
          <View style={styles.messages}>
            {p.messages.map((peek, i) => (
              <Quote key={i} who="me">
                <VeiledText peek={peek} label={HIDDEN} />
              </Quote>
            ))}
          </View>
        </Chapter>
      ) : null}

      <Chapter title={L('이것도 들어 있어요', 'Also inside')} locked>
        <Contents items={rest} />
      </Chapter>
    </View>
  );
}

/** 들어 있는 것 — 한 줄씩 */
export function Contents({ items }: { items: string[] }) {
  const theme = useTheme();
  return (
    <View style={styles.contents}>
      {items.map((item) => (
        <View key={item} style={styles.row}>
          <Ionicons name="checkmark" size={18} color={theme.textSecondary} style={styles.check} />
          <AppText variant="body" style={styles.flex}>
            {item}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  veiled: { gap: Spacing.md, marginTop: Spacing.lg },
  messages: { gap: Spacing.lg },
  contents: { gap: Spacing.md },
  row: { flexDirection: 'row', gap: Spacing.sm + 2 },
  check: { marginTop: 3 },
});
