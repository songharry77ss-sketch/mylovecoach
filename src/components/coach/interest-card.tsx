import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { CountUp } from '@/components/coach/count-up';
import { VeiledScore } from '@/components/coach/veil';
import { isUnnamedCrush } from '@/components/crush/crush-name';
import { useCelebrate } from '@/components/fx/celebration';
import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { PreviewLock } from '@/lib/billing/preview';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { TEMPERATURES } from '@/lib/labels';
import type { ChatMessage, CoachAnalysis, CoachSignal } from '@/lib/types';

/** 이름이 이보다 길면 제목에서 뺀다 — 갤럭시(폭 360)에서도 숫자 옆 두 줄 안에 들어가게 */
const NAME_FITS = 6;
/** 흐린 숫자의 폭 — 큰 숫자(「60%」)가 차지하는 만큼이라, 열려도 옆 글의 줄바꿈이 그대로다 */
const SCORE_WIDTH = 50;

const titleOf = (name?: string) => {
  const known = name?.trim() && !isUnnamedCrush(name) && Array.from(name.trim()).length <= NAME_FITS ? name.trim() : null;
  return known ? L(`${known}님이 관심 있을 가능성`, `Chance ${known} is into you`) : L('관심 있을 가능성', 'Chance they’re into you');
};

const countSignals = (signals: readonly CoachSignal[] | undefined) => {
  const good = (signals ?? []).filter((s) => s.kind === 'good').length;
  return { good, bad: (signals?.length ?? 0) - good };
};
const flags = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** 「관심 신호 3 · 걱정 신호 1」 — 신호가 없으면 null */
export function signalLabel(signals: readonly CoachSignal[] | undefined): string | null {
  const { good, bad } = countSignals(signals);
  return [good ? L(`관심 신호 ${good}`, flags(good, 'green flag')) : '', bad ? L(`걱정 신호 ${bad}`, flags(bad, 'red flag')) : ''].filter(Boolean).join(' · ') || null;
}

/** 잠긴 답에서 — 셀 수 있는 것만 말한다: 「관심 신호 3개 · 걱정 신호 1개를 찾았어요」. 신호가 없으면 읽어낸 포인트 수, 그것도 없으면 null */
export function foundInChat({ signals, insights }: Pick<CoachAnalysis, 'signals' | 'insights'>): string | null {
  const { good, bad } = countSignals(signals);
  if (good && bad) return L(`관심 신호 ${good}개 · 걱정 신호 ${bad}개를 찾았어요`, `Found ${flags(good, 'green flag')} · ${flags(bad, 'red flag')}`);
  if (good) return L(`관심 신호 ${good}개를 찾았어요`, `Found ${flags(good, 'green flag')}`);
  if (bad) return L(`걱정 신호 ${bad}개를 찾았어요`, `Found ${flags(bad, 'red flag')}`);
  return insights.length ? L(`포인트 ${insights.length}개를 읽어냈어요`, `Noticed ${flags(insights.length, 'thing')}`) : null;
}

/** 「호감 온도 17° · 지난번보다 +9°」 — 처음은 0°에서 시작하므로 견줄 지난번이 없다 */
export function heatLine({ before, after, delta }: NonNullable<ChatMessage['heat']>): string {
  if (before === 0) return L(`호감 온도 ${after}°에서 시작해요`, `Interest level starts at ${after}°`);
  if (delta === 0) return L(`호감 온도 ${after}° · 지난번과 같아요`, `Interest level ${after}° · Same as last time`);
  return L(`호감 온도 ${after}° · 지난번보다 ${delta > 0 ? '+' : '−'}${Math.abs(delta)}°`, `Interest level ${after}° · ${delta > 0 ? 'Up' : 'Down'} ${Math.abs(delta)}° from last time`);
}

const scoreOf = (a: Pick<CoachAnalysis, 'interestScore' | 'temperature'>) => (a.temperature === 'unknown' ? null : a.interestScore);

/**
 * 관심도 줄에 그릴 것이 있는지 — 판단할 근거가 없는 답(지식을 묻는 질문 등)에는 숫자를 만들지 않는다.
 * 잠긴 답에 숫자가 없으면 이 자리에 읽어낸 포인트 수를 말한다 (조언형은 바로 아래 카드가 이미 말하므로 두지 않는다)
 */
export function showsInterest(analysis: Pick<CoachAnalysis, 'interestScore' | 'temperature' | 'insights' | 'refusal'>, heat: ChatMessage['heat'], lock: PreviewLock | null): boolean {
  if (lock) return scoreOf(analysis) != null || (!lock.advice && analysis.insights.length > 0);
  return Boolean(analysis.refusal) || analysis.temperature !== 'unknown' || Boolean(heat?.delta);
}

/**
 * 관심도 줄의 뼈대 — 하트 · 제목과 한 줄 · 오른쪽 숫자. 열린 답과 잠긴 답이 같은 자리를 써서,
 * 열리는 순간 흐린 숫자가 그 자리에서 진짜 숫자로 바뀐다.
 */
function ScoreRow({ title, note, icon, children }: { title: string; note?: string | null; /** 하트가 어울리지 않는 때(거절·포인트만 있는 답)의 회색 그림 */ icon?: keyof typeof Ionicons.glyphMap; children?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={[styles.icon, { backgroundColor: icon ? theme.surface : theme.heartSoft }]}>
        <Ionicons name={icon ?? 'heart'} size={20} color={icon ? theme.textSecondary : theme.heart} />
      </View>
      <View style={styles.texts}>
        <AppText style={styles.title}>{title}</AppText>
        {note ? (
          <AppText color="textSecondary" style={styles.note}>
            {note}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const useInner = () => {
  const theme = useTheme();
  return useColorScheme() === 'dark' ? theme.surfaceElevated : theme.card;
};

/**
 * 관심도 줄 (1.7.0) — 숫자 하나(28pt)와 가는 막대, 그리고 왜 그 숫자인지: 「관심 신호 3 · 걱정 신호 1」을 누르면 실제로 나온 말과 그 뜻이 펼쳐진다.
 * 누적 호감 온도는 큰 게이지 대신 작은 한 줄로 — 카드에 큰 숫자가 둘이면 무엇을 봐야 할지 모른다.
 */
export function InterestCard({ analysis, heat, partnerName, reveal }: { analysis: CoachAnalysis; heat?: ChatMessage['heat']; partnerName?: string; reveal: boolean }) {
  const theme = useTheme();
  const inner = useInner();
  const celebrate = useCelebrate();
  const anchor = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const { signals, refusal } = analysis;
  const score = scoreOf(analysis);
  const vibe = TEMPERATURES[analysis.temperature];
  const label = signalLabel(signals);

  // 근거는 없는데 온도만 움직였으면 그 한 줄만
  if (analysis.temperature === 'unknown' && !refusal) {
    return heat ? (
      <AppText variant="caption" color="textSecondary" style={styles.alone}>
        {heatLine(heat)}
      </AppText>
    ) : null;
  }

  // 숫자가 다 세어지면 그 자리에서 반짝 (좋은 신호일 때만 — 식은 결과에 축하는 어색하다)
  const sparkle = () => {
    if (score == null || score < 40) return;
    anchor.current?.measureInWindow?.((x, y, w) => {
      celebrate({ kind: 'sparkles', x: Number.isFinite(x) ? x + w - 40 : undefined, y: Number.isFinite(y) ? y + 28 : undefined, count: 12 });
    });
  };
  const heartInk = { color: theme.heart };

  return (
    <View ref={anchor} style={[styles.card, { backgroundColor: inner }]}>
      {refusal ? (
        // 거절이라고 읽었으면 숫자를 붙이지 않는다 — 10% 라도 남은 가능성처럼 읽힌다 (속마음 결과서와 같은 규칙)
        <ScoreRow title={L('거절의 뜻으로 읽었어요', 'I read this as a no')} icon="heart-dislike-outline" />
      ) : score != null ? (
        <>
          <ScoreRow title={titleOf(partnerName)} note={L(`이번 대화 분위기 · ${vibe.label}`, `Chat vibe · ${vibe.label}`)}>
            <CountUp value={score} animate={reveal} delay={250} duration={1000} ticks suffix="%" style={[styles.number, heartInk]} suffixStyle={[styles.unit, heartInk]} onDone={sparkle} />
          </ScoreRow>
          <InterestBar value={score} animate={reveal} />
        </>
      ) : (
        // 관심도 점수가 없는 예전 결과 — 예전처럼 이번 대화의 분위기는 보여 준다
        <ScoreRow title={L('이번 대화 호감 온도', 'Interest level in this chat')} note={vibe.description}>
          <AppText variant="bodyStrong" color="heart">
            {vibe.label}
          </AppText>
        </ScoreRow>
      )}

      {label ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={L(`${label}, 근거 보기`, `${label}, see why`)}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            haptic.select();
            setOpen((v) => !v);
          }}
          hitSlop={{ top: 6, bottom: 10, left: 6, right: 12 }}
          style={({ pressed }) => [styles.chip, { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 }]}>
          <AppText variant="caption" color="textSecondary" weight="600">
            {label}
          </AppText>
          <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={13} color={theme.textTertiary} />
        </Pressable>
      ) : null}
      {open && signals?.length ? (
        <Animated.View entering={FadeInDown.duration(200)} style={styles.evidence}>
          {signals.map((s, i) => (
            <Evidence key={i} signal={s} />
          ))}
          <AppText variant="caption" color="textTertiary">
            {L('이 신호들로 읽은 AI 추측이에요', 'An AI guess based on these signs')}
          </AppText>
        </Animated.View>
      ) : null}

      {heat && !refusal ? (
        <AppText variant="caption" color="textSecondary">
          {heatLine(heat)}
        </AppText>
      ) : null}
    </View>
  );
}

/** 잠긴 관심도 줄 — 찾아낸 신호의 수까지만 말하고 숫자는 흐린 그림으로 둔다 (실제 숫자는 넘기지 않는다) */
export function LockedInterest({ analysis, partnerName }: { analysis: Pick<CoachAnalysis, 'interestScore' | 'temperature' | 'signals' | 'insights'>; partnerName?: string }) {
  const inner = useInner();
  const found = foundInChat(analysis);
  return (
    <View style={[styles.card, { backgroundColor: inner }]}>
      {scoreOf(analysis) != null ? (
        <ScoreRow title={titleOf(partnerName)} note={found}>
          <VeiledScore width={SCORE_WIDTH} />
        </ScoreRow>
      ) : (
        <ScoreRow title={found ?? ''} icon="chatbubble-ellipses-outline" />
      )}
    </View>
  );
}

/** 근거 하나 — 실제로 나온 말과 그 뜻 */
function Evidence({ signal }: { signal: CoachSignal }) {
  const theme = useTheme();
  const good = signal.kind === 'good';
  return (
    <View style={styles.sign}>
      <Ionicons name={good ? 'heart' : 'heart-dislike-outline'} size={14} color={good ? theme.heart : theme.textTertiary} style={styles.signIcon} />
      <View style={styles.texts}>
        {signal.quote.trim() ? <AppText variant="smallStrong">{L(`「${signal.quote.trim()}」`, `“${signal.quote.trim()}”`)}</AppText> : null}
        {signal.why.trim() ? (
          <AppText variant="small" color="textSecondary">
            {signal.why.trim()}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

/** 가는 막대 — 처음 도착한 결과면 0 에서 차오른다 */
function InterestBar({ value, animate }: { value: number; animate: boolean }) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const p = useSharedValue(animate ? 0 : value / 100);
  useEffect(() => {
    if (animate) p.value = withDelay(250, withTiming(value / 100, { duration: 1100, easing: Easing.out(Easing.cubic) }));
    else p.value = value / 100;
  }, [animate, value, p]);
  const fill = useAnimatedStyle(() => ({ width: Math.max(8, p.value * width) }));
  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={[styles.track, { backgroundColor: theme.surface }]}>
      {width > 0 ? <Animated.View style={[styles.fill, { backgroundColor: theme.heart }, fill]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, paddingHorizontal: Spacing.md + 2, paddingVertical: Spacing.md, gap: Spacing.sm + 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: 1 },
  title: { fontSize: 15, lineHeight: 21, fontWeight: '600', letterSpacing: -0.2 },
  note: { fontSize: 13, lineHeight: 18 },
  // 카드의 큰 숫자는 이것 하나
  number: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.8 },
  unit: { fontSize: 17, fontWeight: '700' },
  track: { height: 5, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 3, height: 28, paddingLeft: 10, paddingRight: 7, borderRadius: Radius.pill },
  evidence: { gap: Spacing.md, paddingTop: 2 },
  sign: { flexDirection: 'row', gap: Spacing.sm },
  signIcon: { marginTop: 3 },
  alone: { paddingHorizontal: 2 },
});
