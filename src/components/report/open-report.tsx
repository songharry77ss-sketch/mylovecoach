import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chapter, Evidence, Prose, Quote, ReportHead } from '@/components/report/deep-parts';
import { AppText } from '@/components/ui/app-text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import type { DeepReport } from '@/lib/deep-report';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';

/** 열린 결과서 — 처음부터 끝까지 읽는 글. 순서: 결론 → 근거 → 달라진 것 → 마음 → 놓치기 쉬운 것 → 보낼 말 → 계획 */
export function OpenReport({ report: r, eyebrow }: { report: DeepReport; eyebrow: string }) {
  return (
    <View>
      {/* 거절이라고 읽었으면 숫자를 붙이지 않는다 — 10% 라도 남은 가능성처럼 읽힌다 */}
      <ReportHead eyebrow={eyebrow} headline={r.headline} confidence={r.confidence} confidenceNote={r.confidenceNote} score={r.refusal ? null : r.score} clues={r.evidence.length} />

      <Chapter title={L(`그렇게 본 근거 ${r.evidence.length}개`, `${r.evidence.length} clues behind this`)}>
        <View style={styles.evidence}>
          {r.evidence.map((e) => (
            <Evidence key={e.quote} evidence={e} />
          ))}
        </View>
      </Chapter>

      {r.changes.length ? (
        <Chapter title={L('처음과 지금, 달라진 것', 'What’s changed since the start')}>
          <Changes changes={r.changes} />
        </Chapter>
      ) : null}

      <Chapter title={L('지금 그 사람 마음', 'What they’re feeling right now')}>
        <Prose text={r.feelings} />
        {r.innerVoice ? (
          <View style={styles.voice}>
            <AppText variant="smallStrong" color="textSecondary">
              {L('속으로는 이럴지도 몰라요', 'In their head, maybe')}
            </AppText>
            <Quote who="them">
              <AppText style={styles.thought}>{r.innerVoice}</AppText>
            </Quote>
          </View>
        ) : null}
      </Chapter>

      {r.missed ? (
        <Chapter title={L('놓치기 쉬운 것', 'What’s easy to miss')}>
          <Prose text={r.missed} strong />
        </Chapter>
      ) : null}

      {r.warmsUp.length || r.coolsDown.length ? (
        <Chapter title={r.warmsUp.length ? L('다가온 순간, 물러난 순간', 'When they leaned in, when they pulled back') : L('물러난 순간', 'When they pulled back')}>
          <Moments icon="arrow-up" lines={r.warmsUp} label={L('다가온 순간', 'Leaned in')} />
          <Moments icon="arrow-down" lines={r.coolsDown} label={L('물러난 순간', 'Pulled back')} />
        </Chapter>
      ) : null}

      {r.messages.length ? (
        <Chapter
          title={r.refusal ? L('마지막으로 보낼 말', 'One last text') : L(`지금 보낼 말 ${r.messages.length}개`, `${r.messages.length} texts to send`)}
          note={r.refusal ? undefined : L('순서대로, 적힌 때에 보내요', 'Send them in order, at the time noted')}>
          <View style={styles.messages}>
            {r.messages.map((m, i) => (
              <Message key={i} message={m} index={i} numbered={r.messages.length > 1} />
            ))}
          </View>
        </Chapter>
      ) : null}

      {r.donts.length ? (
        <Chapter title={L('하지 말 것', 'What not to do')}>
          <View style={styles.donts}>
            {r.donts.map((d, i) => (
              <View key={i} style={styles.dont}>
                <Line icon="close" text={d.dont} color="textSecondary" />
                {d.instead ? <Line icon="arrow-forward" text={d.instead} strong /> : null}
              </View>
            ))}
          </View>
        </Chapter>
      ) : null}

      {r.plan.length ? (
        <Chapter title={L('앞으로 2주', 'Your next 2 weeks')}>
          <Prose text={`${r.stageNow}\n${r.stageNext}`} />
          <Plan steps={r.plan} />
        </Chapter>
      ) : null}

      {r.ifSilent ? (
        <Chapter title={L('답이 없다면', 'If they go quiet')}>
          <Prose text={r.ifSilent} />
        </Chapter>
      ) : null}
    </View>
  );
}

/** 처음과 지금을 나란히 — 숫자와 실제 말이라 표처럼 한눈에 */
function Changes({ changes }: { changes: DeepReport['changes'] }) {
  const theme = useTheme();
  return (
    <View style={[styles.table, { backgroundColor: theme.surface }]}>
      {changes.map((c, i) => (
        <View key={i} style={[styles.change, i ? { borderTopWidth: 1, borderTopColor: theme.border } : null]}>
          <AppText variant="smallStrong" color="textSecondary">
            {c.what}
          </AppText>
          <View style={styles.sides}>
            <AppText color="textSecondary" style={[styles.side, styles.cell]}>
              {c.before}
            </AppText>
            <Ionicons name="arrow-forward" size={15} color={theme.textTertiary} style={styles.arrow} accessibilityLabel={L('지금은', 'now')} />
            <AppText weight="600" style={[styles.side, styles.cell]}>
              {c.now}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

function Moments({ icon, label, lines }: { icon: 'arrow-up' | 'arrow-down'; label: string; lines: string[] }) {
  const theme = useTheme();
  if (!lines.length) return null;
  return (
    <View style={styles.moments}>
      {lines.map((text, i) => (
        <View key={i} style={styles.line}>
          <View accessibilityLabel={label} accessible style={[styles.mark, { backgroundColor: theme.surface }]}>
            <Ionicons name={icon} size={14} color={icon === 'arrow-up' ? theme.text : theme.textTertiary} />
          </View>
          <AppText style={[styles.cell, styles.flex]}>{text}</AppText>
        </View>
      ))}
    </View>
  );
}

function Line({ icon, text, color, strong }: { icon: 'close' | 'arrow-forward'; text: string; color?: 'textSecondary'; strong?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.line}>
      <Ionicons name={icon} size={17} color={strong ? theme.text : theme.textTertiary} style={styles.lineIcon} />
      <AppText color={color} weight={strong ? '600' : undefined} style={[styles.cell, styles.flex]}>
        {text}
      </AppText>
    </View>
  );
}

/** 보낼 말 하나 — 언제, 내 말풍선 그대로, 왜 통하는지, 복사 */
function Message({ message: m, index, numbered }: { message: DeepReport['messages'][number]; index: number; numbered: boolean }) {
  const theme = useTheme();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(m.text);
    haptic.success();
    setCopied(true);
    track('deep_copy', { i: index });
    toast.show(L('복사했어요. 그대로 붙여 넣으면 돼요', 'Copied! Just paste it in your chat.'), 'success');
  };
  return (
    <View style={styles.message}>
      <View style={styles.when}>
        {numbered ? (
          <View style={[styles.num, { backgroundColor: theme.surface }]}>
            <AppText variant="caption" weight="700">
              {index + 1}
            </AppText>
          </View>
        ) : null}
        <AppText variant="smallStrong" style={styles.flex}>
          {m.when}
        </AppText>
      </View>
      <Quote who="me">
        <AppText style={styles.text}>{m.text}</AppText>
      </Quote>
      <View style={styles.foot}>
        <AppText variant="small" color="textSecondary" style={styles.flex}>
          {m.why}
        </AppText>
        <PressableScale
          accessibilityLabel={copied ? L(`보낼 말 ${index + 1} 복사했어요`, `Text ${index + 1} copied`) : L(`보낼 말 ${index + 1} 복사하기`, `Copy text ${index + 1}`)}
          feedback={false}
          hitSlop={5}
          onPress={copy}
          style={[styles.copy, { backgroundColor: copied ? theme.primary : theme.text }]}>
          <AppText variant="smallStrong" color={copied ? Brand.onBrand : theme.background}>
            {copied ? L('복사했어요', 'Copied') : L('복사', 'Copy')}
          </AppText>
        </PressableScale>
      </View>
    </View>
  );
}

/** 2주 계획 — 날짜를 따라 내려가는 줄 */
function Plan({ steps }: { steps: DeepReport['plan'] }) {
  const theme = useTheme();
  return (
    <View>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <View key={i} style={styles.step}>
            <View style={styles.rail}>
              <View style={[styles.node, { backgroundColor: i ? theme.border : theme.text }]} />
              {last ? null : <View style={[styles.stem, { backgroundColor: theme.border }]} />}
            </View>
            <View style={[styles.stepTexts, last ? null : styles.stepGap]}>
              <AppText variant="smallStrong">{s.when}</AppText>
              <AppText style={styles.cell}>{s.action}</AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  evidence: { gap: Spacing.xxl },
  voice: { gap: Spacing.sm, marginTop: Spacing.xs },
  thought: { fontSize: 17, lineHeight: 26, letterSpacing: -0.2 },
  table: { borderRadius: Radius.lg, paddingHorizontal: Spacing.lg },
  change: { gap: 6, paddingVertical: Spacing.md + 2 },
  sides: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  side: { flex: 1 },
  arrow: { marginTop: 5 },
  cell: { fontSize: 15, lineHeight: 23, letterSpacing: -0.1 },
  moments: { gap: Spacing.md },
  line: { flexDirection: 'row', gap: Spacing.sm + 2, alignItems: 'flex-start' },
  lineIcon: { marginTop: 3 },
  mark: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  messages: { gap: Spacing.xxl },
  message: { gap: Spacing.sm + 2 },
  when: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  num: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 17, lineHeight: 26, fontWeight: '500', letterSpacing: -0.2 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  copy: { height: 36, minWidth: 64, paddingHorizontal: 14, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  donts: { gap: Spacing.xl },
  dont: { gap: Spacing.sm },
  step: { flexDirection: 'row', gap: Spacing.md },
  rail: { width: 10, alignItems: 'center', paddingTop: 5 },
  node: { width: 10, height: 10, borderRadius: 5 },
  stem: { width: 2, flex: 1, marginTop: 4 },
  stepTexts: { flex: 1, gap: 3 },
  stepGap: { paddingBottom: Spacing.xl },
});
