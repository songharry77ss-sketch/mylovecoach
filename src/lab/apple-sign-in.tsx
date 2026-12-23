/**
 * 「Apple로 계속하기」 흉내 — 아이폰의 시스템 버튼은 웹에 없어 비어 보인다. 같은 자리·크기·색으로 그려 실제 화면 높이와 맞춘다.
 * 실험실 빌드가 expo-apple-authentication 대신 끼운다 (tools/ui-lab/native-look.js). 눌러도 로그인하지 않는다.
 */
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { L } from '@/lib/i18n';

export const isAvailableAsync = async () => true;
export const AppleAuthenticationButtonType = { CONTINUE: 'continue' };
export const AppleAuthenticationButtonStyle = { WHITE: 'white', BLACK: 'black' };

export function AppleAuthenticationButton({ buttonStyle, cornerRadius, style }: { buttonStyle: string; cornerRadius: number; style: StyleProp<ViewStyle> }) {
  const white = buttonStyle === AppleAuthenticationButtonStyle.WHITE;
  const ink = white ? '#000000' : '#FFFFFF';
  const label = L('Apple로 계속하기', 'Continue with Apple');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} style={[style, styles.button, { borderRadius: cornerRadius, backgroundColor: white ? '#FFFFFF' : '#000000' }]}>
      <Ionicons name="logo-apple" size={17} color={ink} style={styles.logo} />
      <Text style={[styles.label, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  logo: { marginTop: -2 },
  label: { fontSize: 20, fontWeight: '500' },
});
