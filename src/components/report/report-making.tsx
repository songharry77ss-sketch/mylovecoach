import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';

/** 단계가 바뀌는 때 (초) — 실제로는 25~35초 걸린다 (deep-eval 12건) */
const STEP_AT = [0, 6, 13, 20, 27];
const STEPS = L(
  ['대화를 처음부터 한 줄씩 읽어요', '누가 먼저, 얼마 만에 답했는지 봐요', '마음이 드러난 말을 골라요', '반대로 볼 여지도 따져 봐요', '지금 보낼 말을 내 말투로 써요'],
  ['Reading your chat line by line', 'Checking who texts first and how fast', 'Picking the lines that give it away', 'Arguing the other side too', 'Writing texts in your style'],
);
/** 끝까지 차지 않고 점점 느려진다 — 30초에 80%, 1분에 91% */
const progressAt = (sec: number) => 0.93 * (1 - Math.exp(-sec / 16));

/** 결과서를 쓰는 동안 — 하는 일이 하나씩 끝나 가는 차례와 가는 막대 */
export function ReportMaking({ startedAt }: { startedAt: number }) {
  const theme = useTheme();
  const [now, setNow] = useState(() => Date.now());
  const sec = Math.max(0, (now - startedAt) / 1000);
  const step = STEP_AT.filter((t) => sec >= t).length - 1;
  const progress = useSharedValue(progressAt(sec));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    progress.value = withTiming(progressAt(sec), { duration: 600, easing: Easing.linear });
  }, [progress, sec]);
  useEffect(() => {
    if (step > 0) haptic.tick();
  }, [step]);
  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <AppText accessibilityRole="header" style={styles.title}>
          {L('결과서를 쓰고 있어요', 'Writing your report')}
        </AppText>
        <AppText color="textSecondary" style={styles.lead}>
          {L('30초쯤 걸려요.\n다른 화면에 다녀와도 계속 써요.', 'About 30 seconds.\nYou can leave this screen, it keeps going.')}
        </AppText>
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel={STEPS[step]} accessibilityLiveRegion="polite" style={[styles.track, { backgroundColor: theme.surface }]}>
        <Animated.View style={[styles.fill, { backgroundColor: theme.primary }, bar]} />
      </View>
      <View style={styles.steps}>
        {STEPS.slice(0, step + 1).map((text, i) => {
          const doing = i === step;
          return (
            <Animated.View key={text} entering={FadeIn.duration(320)} style={styles.step}>
              <Ionicons name={doing ? 'ellipse-outline' : 'checkmark-circle'} size={20} color={doing ? theme.primary : theme.textTertiary} />
              <AppText variant={doing ? 'bodyStrong' : 'body'} color={doing ? 'text' : 'textSecondary'} style={styles.flex}>
                {text}
              </AppText>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: Spacing.xl },
  head: { gap: Spacing.sm },
  title: { fontSize: 26, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
  lead: { fontSize: 16, lineHeight: 25, letterSpacing: -0.1 },
  track: { height: 5, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
  steps: { gap: Spacing.lg, paddingTop: Spacing.sm },
  step: { flexDirection: 'row', gap: Spacing.md, alignItems: 'center' },
});
