import { Ionicons } from '@expo/vector-icons';
import { useContext, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/ui/app-text';
import { SystemBarsReady } from '@/components/ui/system-bars';
import { Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { L } from '@/lib/i18n';
import { TEMPERATURES, toneLabel } from '@/lib/labels';

/**
 * 예시 한 벌. 성별을 묻기 전에 보이는 화면이라 호칭 없이, 이름은 남녀 모두 쓰는 것으로 — 누가 봐도 자기 이야기로 읽히게.
 * score 는 실제 답에서 나올 수 있는 값만 쓴다: 뚜렷한 관심 신호 둘이면 69% (lib/coach-schema 의 scoreFromSignals — 시험이 지킨다).
 */
export const DEMO = {
  name: L('지우', 'Jordan'),
  message: L('주말에 뭐 해? ㅎㅎ', 'Plans this weekend? 😄'),
  summary: L('먼저 물었고 웃음도 붙였어요. 좋은 신호예요.', 'They asked first, with a smile. Good sign.'),
  score: 69,
  reply: L('토요일에 그 카페 같이 갈래? ☕️', 'Wanna grab coffee Saturday? ☕️'),
};

/** 그림이라 글자를 크게 켠 휴대폰에서도 조금만 키운다 — 아래의 시작 버튼이 화면 밖으로 밀리지 않게 */
const MAX_SCALE = 1.15;
/** 나오는 차례 (ms) — 받은 말 → 코치 한마디 → 관심도 → 추천 답장. 한 번만 움직이고 그대로 멈춘다 */
const T = { summary: 250, score: 450, reply: 800 };

/**
 * 결과 예시 카드 — 첫 화면과 빈 홈에서 「캡처를 올리면 이게 나온다」를 보여 준다 (1.7.0).
 * 실제 답 카드(components/coach 의 요약 → 관심도 줄 → 추천 답장)와 같은 색·모양·차례로 그린다. 답 카드가 바뀌면 여기도 맞춘다.
 */
export function DemoReel() {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  // 로고 인트로가 덮고 있는 동안에는 받은 말만 두고 기다린다 — 한 번뿐인 움직임이 인트로 뒤에서 지나가지 않게
  const ready = useContext(SystemBarsReady);
  const inner = { backgroundColor: dark ? theme.surfaceElevated : theme.card };
  return (
    <View
      accessible
      accessibilityLabel={L(
        `결과 예시. 「${DEMO.message}」에 관심 있을 가능성 ${DEMO.score}%, 추천 답장 「${DEMO.reply}」`,
        `Example result. For “${DEMO.message}”: ${DEMO.score}% chance they’re into you, top reply “${DEMO.reply}”`,
      )}
      style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.theirs}>
        <View style={[styles.avatar, { backgroundColor: theme.primarySoft }]}>
          <AppText variant="smallStrong" weight="700" color="primary" allowFontScaling={false}>
            {DEMO.name.slice(0, 1)}
          </AppText>
        </View>
        <View style={[styles.bubble, inner]}>
          <AppText maxFontSizeMultiplier={MAX_SCALE} style={styles.message}>
            {DEMO.message}
          </AppText>
        </View>
        <AppText variant="caption" color="textTertiary" maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} style={styles.sample}>
          {L('예시', 'Example')}
        </AppText>
      </View>

      <View key={ready ? 'play' : 'wait'} style={[styles.answer, ready ? null : styles.waiting]}>
        <Animated.View entering={FadeIn.delay(T.summary).duration(260)}>
          <AppText maxFontSizeMultiplier={MAX_SCALE} style={styles.summary}>
            {DEMO.summary}
          </AppText>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(T.score).duration(300)} style={[styles.inner, inner]}>
          <Interest play={ready} />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(T.reply).duration(300)} style={[styles.inner, styles.reply, inner]}>
          <View style={styles.tone}>
            <AppText variant="caption" weight="600" maxFontSizeMultiplier={MAX_SCALE}>
              {toneLabel('natural').label}
            </AppText>
            <View style={[styles.best, { backgroundColor: theme.heartSoft }]}>
              <AppText variant="caption" color="heart" weight="600" maxFontSizeMultiplier={MAX_SCALE}>
                {L('추천', 'Top pick')}
              </AppText>
            </View>
          </View>
          <AppText variant="body" weight="500" maxFontSizeMultiplier={MAX_SCALE}>
            {DEMO.reply}
          </AppText>
        </Animated.View>
      </View>
    </View>
  );
}

/** 관심도 줄 — 숫자가 세어 올라가는 동안 막대가 같이 차오른다 */
function Interest({ play }: { play: boolean }) {
  const theme = useTheme();
  const p = useSharedValue(0);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (play) p.value = withDelay(T.score + 100, withTiming(DEMO.score, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [play, p]);
  useAnimatedReaction(
    () => Math.round(p.value),
    (now, before) => {
      if (now !== before) runOnJS(setShown)(now);
    },
  );
  const fill = useAnimatedStyle(() => ({ width: `${p.value}%` }));
  return (
    <>
      <View style={styles.row}>
        <View style={[styles.heart, { backgroundColor: theme.heartSoft }]}>
          <Ionicons name="heart" size={17} color={theme.heart} allowFontScaling={false} />
        </View>
        <View style={styles.flex}>
          <AppText variant="smallStrong" maxFontSizeMultiplier={MAX_SCALE}>
            {L('관심 있을 가능성', 'Chance they’re into you')}
          </AppText>
          <AppText variant="caption" color="textSecondary" maxFontSizeMultiplier={MAX_SCALE}>
            {L('이번 대화 분위기', 'Chat vibe')} · {TEMPERATURES.warm.label}
          </AppText>
        </View>
        <AppText color="heart" maxFontSizeMultiplier={MAX_SCALE} style={styles.number}>
          {shown}
          <AppText color="heart" maxFontSizeMultiplier={MAX_SCALE} style={styles.unit}>
            %
          </AppText>
        </AppText>
      </View>
      <View style={[styles.track, { backgroundColor: theme.surface }]}>
        <Animated.View style={[styles.fill, { backgroundColor: theme.heart }, fill]} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 22, padding: Spacing.md, gap: Spacing.sm + 2, alignSelf: 'stretch' },
  theirs: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  bubble: { flexShrink: 1, borderRadius: 16, borderTopLeftRadius: 6, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm - 1 },
  message: { fontSize: 15, lineHeight: 21 },
  sample: { marginLeft: 'auto', alignSelf: 'flex-start', flexShrink: 0, paddingHorizontal: 2 },
  answer: { gap: Spacing.sm },
  // 자리는 그대로 차지한다 — 결과가 나올 때 아래 버튼이 밀리지 않게
  waiting: { opacity: 0 },
  summary: { fontSize: 15, lineHeight: 22, paddingHorizontal: 2 },
  inner: { borderRadius: 18, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2, gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2 },
  heart: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.7 },
  unit: { fontSize: 15, fontWeight: '700' },
  track: { height: 4, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
  reply: { gap: Spacing.xs },
  tone: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  best: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.pill },
});
