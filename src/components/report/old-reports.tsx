import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AiReportLink } from '@/components/coach/ai-report-sheet';
import { Prose } from '@/components/report/deep-parts';
import { AppText } from '@/components/ui/app-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDay } from '@/lib/billing/quota';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import type { Crush, CrushReport } from '@/lib/types';

/** 결과서 화면 맨 아래 — 열어 본 지난 결과서와 1.6.4 까지의 상대 분석 보고서. 접어 둔 줄로만 두고, 누르면 펼친다 (볼 것이 이것뿐이면 처음부터 펼친다) */
export function OldReports({ past, legacy, expanded = false, onOpen }: { past: NonNullable<Crush['deepPast']>; legacy: Crush['report']; expanded?: boolean; onOpen: (index: number) => void }) {
  const [open, setOpen] = useState(expanded);
  if (!past.length && !legacy) return null;
  return (
    <View style={styles.list}>
      {past.map((p, i) => (
        <Row key={p.at} title={L(`${formatDay(p.at)} 결과서`, `${formatDay(p.at)} report`)} note={p.data.headline} onPress={() => onOpen(i)} />
      ))}
      {legacy ? (
        <Row title={L('예전 보고서 보기', 'See your older report')} note={L(`${formatDay(legacy.at)}에 만든 상대 분석 보고서`, `Crush report from ${formatDay(legacy.at)}`)} open={open} onPress={() => setOpen((v) => !v)}>
          <LegacyReport report={legacy.data} />
        </Row>
      ) : null}
    </View>
  );
}

function Row({ title, note, open, onPress, children }: { title: string; note: string; /** 펼치는 줄이면 펼쳤는지. 다른 글로 넘어가는 줄이면 없음 */ open?: boolean; onPress: () => void; children?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.item, { borderTopColor: theme.separator }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={open == null ? undefined : { expanded: open }}
        onPress={() => {
          haptic.select();
          onPress();
        }}
        style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
        <View style={styles.flex}>
          <AppText variant="smallStrong">{title}</AppText>
          <AppText variant="small" color="textSecondary" numberOfLines={open ? undefined : 1}>
            {note}
          </AppText>
        </View>
        <Ionicons name={open == null ? 'chevron-forward' : open ? 'chevron-up' : 'chevron-down'} size={16} color={theme.textTertiary} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/** 예전 보고서 — 새로 만들지는 않으므로 글만 담백하게 */
function LegacyReport({ report: r }: { report: CrushReport }) {
  const parts: [string, string[]][] = [
    [L('한 줄 요약', 'In one line'), [r.headline, r.keywords.join(' · ')]],
    [L(`대화 궁합 ${r.compatibility}점`, `Compatibility ${r.compatibility}%`), [r.compatibilityNote]],
    [L('잘 먹히는 공략법', 'What works on them'), r.strategy],
    [L('호감 신호', 'Green flags'), r.greenFlags],
    [L('주의할 신호', 'Red flags'), r.redFlags],
    [L('성향 · 연락 스타일', 'Personality · texting style'), [r.personality, r.textingStyle, r.interests.join(' · ')]],
    [L('목표까지 로드맵', 'Roadmap to your goal'), r.roadmap.map((s) => `${s.title} — ${s.action}`)],
    [L('속마음 (추측)', 'What they’re thinking (a guess)'), [r.innerThought]],
  ];
  return (
    <View style={styles.legacy}>
      {parts.map(([title, lines]) =>
        lines.some((s) => s.trim()) ? (
          <View key={title} style={styles.part}>
            <AppText variant="smallStrong" color="textSecondary">
              {title}
            </AppText>
            <Prose text={lines.join('\n')} />
          </View>
        ) : null,
      )}
      <AiReportLink mode="report" report={r} label={L('이 보고서 신고', 'Report this AI report')} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  list: { marginTop: Spacing.xl },
  item: { borderTopWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md + 2, minHeight: 56 },
  pressed: { opacity: 0.6 },
  legacy: { gap: Spacing.xl, paddingTop: Spacing.sm, paddingBottom: Spacing.xl },
  part: { gap: Spacing.sm },
});
