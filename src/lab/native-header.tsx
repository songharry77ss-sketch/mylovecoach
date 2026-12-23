/**
 * 화면 머리말 흉내 — 앱의 머리말은 시스템이 그리는데, 웹은 expo-router 가 높이·단추·제목 자리가 다른 것을 그린다.
 * 진짜 앱 화면(iOS 27 시뮬레이터·안드로이드 15 에뮬레이터)에서 잰 자리에 맞춰 그린다. 실험실 빌드가 대신 끼운다 (tools/ui-lab/native-look.js).
 */
import { useNavigation } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

import { GlassView } from './glass';
import { isIosCard } from './scenarios';
import { device } from './start';

/** 화면이 Stack.Screen 의 options 로 주는 것 가운데 이 앱이 쓰는 것 */
interface HeaderProps {
  back?: object;
  title: string;
  headerTitle?: () => ReactNode;
  headerRight?: () => ReactNode;
  headerStyle?: StyleProp<ViewStyle>;
  headerTitleStyle?: StyleProp<TextStyle>;
}

const ios = device === 'ios';

export function Header({ back, title, headerTitle, headerRight, headerStyle, headerTitleStyle }: HeaderProps) {
  const theme = useTheme();
  const { top } = useSafeAreaInsets();
  const navigation = useNavigation();
  // 아이폰의 카드 화면은 끌어내려 닫는다 — 시스템이 뒤로 가기를 그리지 않고, 머리말이 조금 더 아래에서 시작한다
  const card = ios && isIosCard(window.location.pathname);
  const backButton = back && !card ? (
    <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => navigation.goBack()} style={ios ? styles.iosBack : styles.androidBack}>
      {ios ? <GlassView style={[StyleSheet.absoluteFill, styles.glass]} /> : null}
      <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={theme.text} strokeWidth={ios ? 2.9 : 2} strokeLinecap={ios ? 'round' : 'butt'} strokeLinejoin={ios ? 'round' : 'miter'} style={{ position: 'relative' }}>
        <path d={ios ? 'M15.4 4 7.4 12l8 8' : 'M20 12H5.5M12 4.7 4.7 12l7.3 7.3'} />
      </svg>
    </Pressable>
  ) : null;
  const heading = headerTitle ? (
    headerTitle()
  ) : (
    <Text numberOfLines={1} style={[{ color: theme.text }, headerTitleStyle]}>
      {title}
    </Text>
  );
  return (
    <View style={[{ paddingTop: top + (card ? 17 : 0), backgroundColor: theme.background }, headerStyle]}>
      {ios ? (
        <View style={styles.iosRow}>
          <View style={styles.iosSide}>{backButton}</View>
          <View style={styles.iosTitle}>{heading}</View>
          <View style={[styles.iosSide, styles.end]}>
            {headerRight ? (
              <View style={styles.iosRight}>
                <GlassView style={[StyleSheet.absoluteFill, styles.glass]} />
                {headerRight()}
              </View>
            ) : null}
          </View>
        </View>
      ) : (
        <View style={styles.androidRow}>
          {backButton}
          <View style={[styles.androidTitle, headerTitle ? null : styles.androidText]}>{heading}</View>
          {headerRight?.()}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  glass: { borderRadius: 22 },
  // 단추와 제목은 위 44 에, 그 아래 10 은 비어 있다. 제목은 화면 가운데, 오른쪽 단추에 닿으면 왼쪽으로 밀린다
  iosRow: { height: 54, paddingBottom: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  iosSide: { flexGrow: 1, flexBasis: 0, minWidth: 'max-content' as never, flexDirection: 'row' },
  end: { justifyContent: 'flex-end' },
  iosTitle: { flexShrink: 1, paddingHorizontal: 8 },
  iosBack: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iosRight: { height: 44, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center' },
  androidRow: { height: 56, paddingRight: 16, flexDirection: 'row', alignItems: 'center' },
  androidBack: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  androidTitle: { flex: 1 },
  // 시스템이 쓰는 글자 제목은 72 에서, 앱이 그린 제목(대화방)은 단추 바로 뒤에서 시작한다
  androidText: { paddingLeft: 16 },
});
