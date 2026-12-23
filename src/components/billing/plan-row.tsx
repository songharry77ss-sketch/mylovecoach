import { Pressable, StyleSheet, View } from 'react-native';

import type { PlanOffer } from '@/components/billing/use-checkout';
import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { L } from '@/lib/i18n';

interface PlanRowProps {
  offer: PlanOffer;
  title: string;
  caption: string;
  /** 설명 아래 한 줄 더 (얼마꼴인지 등) */
  note?: string | null;
  selected: boolean;
  /** 고를 것이 하나뿐이면 주지 않는다 — 누르는 줄 대신 큰 값으로 그린다 */
  onPress?: () => void;
}

/**
 * 이용권 한 줄 — 왼쪽에 이름과 언제까지, 오른쪽에 값. 고른 줄은 파란 테두리, 나머지는 회색 면이라 색이 찬 것은 결제 버튼 하나로 남는다.
 * 값은 스토어가 준 글 그대로다 — 「IDR 49.000,00」처럼 길면 글자를 줄이고 이름 쪽이 줄을 바꾼다. 값은 자르지 않는다.
 */
export function PlanRow({ offer, title, caption, note, selected, onPress }: PlanRowProps) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const long = offer.price.length > 8;
  const spoken = offer.regular ? L(`특가 ${offer.price}, 정가 ${offer.regular}`, `Deal ${offer.price}, regular ${offer.regular}`) : offer.price;
  const label = [title, spoken, caption, note].filter(Boolean).join(', ');
  const body = (
    <>
      <View style={styles.texts}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText color="textSecondary" style={styles.caption}>
          {caption}
        </AppText>
        {note ? (
          <AppText color="textSecondary" weight="600" style={styles.caption}>
            {note}
          </AppText>
        ) : null}
      </View>
      <View style={styles.amount}>
        {offer.regular ? (
          <AppText color="textTertiary" style={styles.regular}>
            {offer.regular}
          </AppText>
        ) : null}
        <AppText style={onPress ? (long ? styles.priceLong : styles.price) : long ? styles.bigLong : styles.big}>{offer.price}</AppText>
      </View>
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} style={[styles.line, styles.single]}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.line,
        styles.row,
        selected ? { borderColor: theme.primary } : { borderColor: 'transparent', backgroundColor: dark ? theme.surfaceElevated : theme.surface },
        pressed ? styles.pressed : null,
      ]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md },
  row: { borderWidth: 2, borderRadius: Radius.lg, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md - 1, minHeight: 64 },
  single: { paddingHorizontal: 2 },
  pressed: { opacity: 0.85 },
  texts: { flex: 1, gap: 1 },
  caption: { fontSize: 13, lineHeight: 18 },
  amount: { alignItems: 'flex-end', flexShrink: 0 },
  regular: { fontSize: 13, lineHeight: 16, textDecorationLine: 'line-through' },
  price: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3 },
  priceLong: { fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: -0.3 },
  // 시트에서 가장 큰 글자는 값
  big: { fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.7 },
  bigLong: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4 },
});
