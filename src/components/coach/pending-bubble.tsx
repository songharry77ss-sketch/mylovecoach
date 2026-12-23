import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';

/** 코칭을 기다리는 동안 보여 줄 하는 일 — 실제로 읽는 순서대로 */
export function coachPhrases({ capture, memory }: { capture: boolean; memory: boolean }): string[] {
  return [
    capture ? L('대화를 위에서부터 읽는 중…', 'Reading your chat from the top…') : L('상황을 읽는 중…', 'Reading your situation…'),
    ...(capture ? [L('호칭이랑 말투를 확인하는 중…', 'Picking up how you two talk…')] : []),
    ...(memory ? [L('기억해 둔 이야기를 떠올리는 중…', 'Recalling what I remember…')] : []),
    L('관심 신호와 걱정 신호를 찾는 중…', 'Looking for green and red flags…'),
    L('보낼 말을 고르는 중…', 'Choosing what to send…'),
    L('거의 다 됐어요', 'Almost there'),
  ];
}

const THUMB = { width: 44, height: 58 };

/**
 * 답을 기다리는 말풍선 — 지금 읽고 있는 캡처의 작은 그림, 하는 일 한 줄, 가는 막대 하나.
 * 1.7.0: 통통 튀는 점과 빛 스침을 걷고, 내가 올린 그 캡처를 읽고 있다는 것이 보이게 했다.
 */
export function PendingBubble({ phrases, imageUri }: { phrases: string[]; imageUri?: string }) {
  const theme = useTheme();
  // 보통 걸리는 시간 — 캡처는 글보다 두 배쯤 걸린다. 문구와 막대도 여기에 맞춰 간다
  const seconds = imageUri ? 15 : 7;
  const [i, setI] = useState(0);
  const progress = useSharedValue(0);

  useEffect(() => {
    // 끝까지 차지 않고 90% 근처에서 기다린다
    progress.value = withTiming(0.9, { duration: seconds * 1000, easing: Easing.out(Easing.quad) });
    const t = setInterval(() => {
      setI((v) => {
        const next = Math.min(v + 1, phrases.length - 1);
        if (next !== v) haptic.tick();
        return next;
      });
    }, (seconds * 1000) / phrases.length);
    return () => clearInterval(t);
  }, [phrases.length, seconds, progress]);

  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <View accessibilityRole="progressbar" accessibilityLabel={phrases[i]} style={[styles.bubble, { backgroundColor: theme.bubbleCoach }]}>
      <View style={styles.row}>
        {imageUri ? <Reading uri={imageUri} /> : null}
        <View style={styles.texts}>
          <Animated.View key={i} entering={FadeIn.duration(260)}>
            <AppText variant="bodyStrong">{phrases[i]}</AppText>
          </Animated.View>
          <AppText variant="caption" color="textSecondary">
            {L(`보통 ${seconds}초 안팎 걸려요`, `Usually takes about ${seconds} seconds`)}
          </AppText>
        </View>
      </View>
      <View style={[styles.track, { backgroundColor: theme.border }]}>
        <Animated.View style={[styles.fill, { backgroundColor: theme.primary }, bar]} />
      </View>
    </View>
  );
}

/** 올린 캡처의 작은 그림 — 위에서 아래로 천천히 훑는 줄 하나 */
function Reading({ uri }: { uri: string }) {
  const theme = useTheme();
  const y = useSharedValue(0);
  useEffect(() => {
    // 움직임 줄이기 설정이면 reanimated 가 되풀이를 멈춘 채로 둔다
    y.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [y]);
  const line = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * (THUMB.height - 2) }] }));
  return (
    <View style={[styles.thumb, { borderColor: theme.border }]}>
      <Image source={{ uri }} style={styles.image} contentFit="cover" contentPosition="top" accessible={false} />
      <Animated.View style={[styles.scan, { backgroundColor: theme.primary }, line]} />
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { borderRadius: 22, borderTopLeftRadius: 6, padding: Spacing.md + 2, gap: Spacing.md, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  texts: { flex: 1, gap: 2 },
  thumb: { ...THUMB, borderRadius: Radius.sm, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  scan: { position: 'absolute', left: 0, right: 0, top: 0, height: 2, opacity: 0.7 },
  track: { height: 4, borderRadius: Radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
});
