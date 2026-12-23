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
const SCORE = { width: 60, height: 34 };
const WORDS = { light: require('../../../assets/images/veil/words-light.png'), dark: require('../../../assets/images/veil/words-dark.png') };

/**
 * 앞부분만 보이고 나머지는 흐린 글 — 가린 글자는 그리지 않는다. 뜻 없는 낱말을 미리 흐려 둔 그림을 길이만 맞춰 늘어놓아,
 * 줄바꿈도 실제 글과 비슷하게 된다(열렸을 때 카드 높이가 거의 그대로).
 * 보이는 글도 낱말로 나눠 놓는다 — 통째로 두면 두 줄이 넘는 문장 뒤에서 흐린 글이 늘 새 줄로 밀린다.
 */
export function VeiledText({ peek, label, strong }: { peek: Peek; /** 화면 읽기에 들려줄 말 — 가린 글을 넣지 않는다 */ label: string; /** 답장처럼 조금 굵게 */ strong?: boolean }) {
  const scheme = useColorScheme();
  const shown = peek.hidden.length ? peek.show.split(/\s+/) : [peek.show];
  return (
    <View accessible accessibilityLabel={label} style={styles.line}>
      {shown.filter(Boolean).map((word, i) => (
        <AppText key={`show${i}`} variant="body" weight={strong ? '500' : undefined} style={styles.show}>
          {word}
        </AppText>
      ))}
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

/** 흐린 관심도 숫자 — 실제 숫자와 상관없는 그림. width 는 숫자 자리의 폭 */
export function VeiledScore({ width = SCORE.width }: { width?: number }) {
  const scale = width / SCORE.width;
  const pad = PAD * scale;
  const height = SCORE.height * scale;
  return (
    <View style={{ width, height }}>
      <Image source={require('../../../assets/images/veil/score.png')} style={{ position: 'absolute', left: -pad, top: -pad, width: width + pad * 2, height: height + pad * 2 }} contentFit="fill" />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 4.5 },
  show: { flexShrink: 1, maxWidth: '100%' },
  // 번진 자리까지 그리려고 글자 칸보다 사방 PAD 만큼 크게 잡는다
  bleed: { position: 'absolute', left: -PAD, top: -PAD, height: SHEET.height, overflow: 'hidden' },
  sheet: { position: 'absolute', top: 0, ...SHEET },
});
