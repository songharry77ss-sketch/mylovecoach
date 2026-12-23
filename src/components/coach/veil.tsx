import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { Peek } from '@/lib/veil';

// 그림을 만드는 tools/brand/veil.py 의 값과 같아야 한다 (pt)
const UNIT = 14.4;
const PAD = 8;
const LINE = 24;
const cell = (units: number) => UNIT * units + PAD * 2;
/** n 글자짜리 칸이 그림에서 시작하는 자리 — 앞에 1…n-1 글자 칸이 있다 */
const cellLeft = (units: number) => (UNIT * units * (units - 1)) / 2 + PAD * 2 * (units - 1);
const SHEET = { width: cellLeft(8), height: LINE + PAD * 2 };
const WORDS = { light: require('../../../assets/images/veil/words-light.png'), dark: require('../../../assets/images/veil/words-dark.png') };

/**
 * 앞부분만 보이고 나머지는 흐린 글 — 가린 글자는 그리지 않는다. 뜻 없는 낱말을 미리 흐려 둔 그림을 길이만 맞춰 늘어놓아,
 * 줄바꿈도 실제 글과 비슷하게 된다(열렸을 때 카드 높이가 거의 그대로).
 */
export function VeiledText({ peek, label, strong }: { peek: Peek; /** 화면 읽기에 들려줄 말 — 가린 글을 넣지 않는다 */ label: string; /** 답장처럼 조금 굵게 */ strong?: boolean }) {
  const scheme = useColorScheme();
  return (
    <View accessible accessibilityLabel={label} style={styles.line}>
      {peek.show ? (
        <AppText variant="body" weight={strong ? '500' : undefined} style={styles.show}>
          {peek.show}
        </AppText>
      ) : null}
      {peek.hidden.map((units, i) => (
        <View key={i} style={{ width: UNIT * units, height: LINE }}>
          <View style={[styles.bleed, { width: cell(units) }]}>
            <Image source={WORDS[scheme]} style={[styles.sheet, { left: -cellLeft(units) }]} contentFit="fill" />
          </View>
        </View>
      ))}
    </View>
  );
}

/** 흐린 관심도 숫자 — 실제 숫자와 상관없는 그림 */
export function VeiledScore() {
  return (
    <View style={styles.score}>
      <Image source={require('../../../assets/images/veil/score.png')} style={styles.scoreImage} contentFit="fill" />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 5 },
  show: { flexShrink: 1, maxWidth: '100%' },
  // 번진 자리까지 그리려고 글자 칸보다 사방 PAD 만큼 크게 잡는다
  bleed: { position: 'absolute', left: -PAD, top: -PAD, height: SHEET.height, overflow: 'hidden' },
  sheet: { position: 'absolute', top: 0, ...SHEET },
  score: { width: 60, height: 34 },
  scoreImage: { position: 'absolute', left: -PAD, top: -PAD, width: 60 + PAD * 2, height: 34 + PAD * 2 },
});
