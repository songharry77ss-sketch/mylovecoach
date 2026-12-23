/**
 * 아이폰 유리(expo-glass-effect) 흉내 — 탭 바·입력창·머리말 단추의, 뒤가 흐리게 비치는 면 (iOS 26 이상).
 * 밝기·테두리·흐림은 iOS 27 시뮬레이터 화면에서 재어 맞췄다. 실험실 빌드가 대신 끼운다 (tools/ui-lab/native-look.js).
 */
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { useColorScheme } from '@/hooks/use-color-scheme';

const LIGHT = { backgroundColor: 'rgba(252,252,253,0.86)', backdropFilter: 'blur(16px)', boxShadow: 'inset 0 0 0 0.34px rgba(0,0,0,0.2)' } as ViewStyle;
const DARK = { backgroundColor: 'rgba(28,29,33,0.8)', backdropFilter: 'blur(16px)', boxShadow: 'inset 0 0 0 0.34px rgba(255,255,255,0.3)' } as ViewStyle;

export const isLiquidGlassAvailable = () => true;

export function GlassView({ style }: { style?: StyleProp<ViewStyle> }) {
  const dark = useColorScheme() === 'dark';
  return <View pointerEvents="none" style={[style, dark ? DARK : LIGHT]} />;
}
