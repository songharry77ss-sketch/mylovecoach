/** 목록 끝에 하나만 두는 카드들 — 무엇을 둘지는 lib/chat-guide 의 tailCard 가 고른다 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { SignupCard } from '@/components/auth/signup-card';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Brand, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { LinkResult } from '@/lib/auth';
import { SIGNUP_BONUS } from '@/lib/billing/plans';
import { L } from '@/lib/i18n';
import type { Relationship } from '@/lib/types';

/** 비회원이 첫 답을 받아 본 바로 뒤 — 그 자리에서 가입 */
export function SignupNudge({ onDone, onLater }: { onDone: (result: LinkResult) => void; onLater: () => void }) {
  return (
    <Animated.View entering={FadeInDown.delay(400)} style={styles.nudge}>
      <SignupCard
        title={L(`답장 어땠어요? 가입하면 ${SIGNUP_BONUS}회 더 무료`, `Like the replies? Sign up for ${SIGNUP_BONUS} more free`)}
        subtitle={L('쓰던 계정으로 한 번만 누르면 끝나요. 매일 무료 코칭 1회도 충전돼요.', 'One tap with an account you already have. Plus 1 free coaching every day.')}
        onDone={onDone}
      />
      <Button title={L('나중에 할게요', 'Maybe later')} size="sm" variant="ghost" onPress={onLater} />
    </Animated.View>
  );
}

function Panel({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <Animated.View entering={FadeInDown.delay(250)} style={[styles.panel, { backgroundColor: theme.surface }]}>
      {children}
    </Animated.View>
  );
}

/** 막 가입한 사람 — 생긴 무료로 지금 무엇을 할 수 있는지 바로 이어 준다 */
export function WelcomeCard({ bonus, onMore, onUpload }: { /** 남은 가입 보너스 — 잠긴 답 둘을 이어 열었으면 받은 것보다 적다 */ bonus: number; /** 방금 그 답의 다른 답장 (답장이 없는 답이면 없음) */ onMore?: () => void; onUpload: () => void }) {
  return (
    <Panel>
      <AppText variant="bodyStrong">
        {bonus < SIGNUP_BONUS ? L(`무료 ${bonus}회가 더 남았어요`, `${bonus} more free ${bonus === 1 ? 'session' : 'sessions'} left`) : L(`무료 ${bonus}회가 생겼어요`, `You’ve got ${bonus} free sessions`)}
      </AppText>
      <View style={styles.row}>
        {onMore ? <Pill icon="refresh" title={L('다른 답장 보기', 'More replies')} onPress={onMore} /> : null}
        <Pill icon="images-outline" title={L('다른 대화 올리기', 'Upload another chat')} strong onPress={onUpload} />
      </View>
    </Panel>
  );
}

function Pill({ icon, title, strong, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; strong?: boolean; onPress: () => void }) {
  const theme = useTheme();
  const fill = useColorScheme() === 'dark' ? theme.surfaceElevated : theme.card;
  const ink = strong ? Brand.onBrand : theme.text;
  return (
    <PressableScale accessibilityLabel={title} feedback="tap" onPress={onPress} style={[styles.pill, { backgroundColor: strong ? theme.primary : fill }]}>
      <Ionicons name={icon} size={16} color={ink} />
      <AppText variant="smallStrong" color={ink} numberOfLines={1} style={styles.shrink}>
        {title}
      </AppText>
    </PressableScale>
  );
}

/** 관계 이름은 이용자가 자기 얘기처럼 읽히는 말로 (설정 화면의 RELATIONSHIPS 와 값은 같다) */
const WHO: { key: Relationship; label: string }[] = [
  { key: 'talking', label: L('썸', 'Talking stage') },
  { key: 'blind_date', label: L('소개팅', 'Blind date') },
  { key: 'crush', label: L('짝사랑', 'Crush') },
  { key: 'dating', label: L('애인', 'Partner') },
  { key: 'ex', label: L('헤어진 사람', 'Ex') },
  { key: 'friend', label: L('친구', 'Friend') },
];

/** 아직 모르는 상대 — 관계 하나만 한 번에 고르게 한다. 고른 뒤에야 이름을 물어본다 */
export function WhoCard({ picked, onPick, onName }: { picked: Relationship | null; onPick: (relationship: Relationship) => void; onName: () => void }) {
  const theme = useTheme();
  return (
    <Panel>
      <View style={styles.texts}>
        <AppText variant="bodyStrong">{L('누구랑 한 대화예요?', 'Who’s this chat with?')}</AppText>
        <AppText variant="small" color="textSecondary">
          {picked ? L('좋아요, 다음 답부터 거기에 맞출게요', 'Got it. I’ll match it from the next reply') : L('하나만 골라 주면 다음 답이 더 잘 맞아요', 'Pick one and my next replies will fit better')}
        </AppText>
      </View>
      <View style={styles.chips}>
        {WHO.map(({ key, label }) => (
          <Chip key={key} label={label} selected={picked === key} onPress={() => onPick(key)} on="canvas" style={styles.chip} />
        ))}
      </View>
      {picked ? (
        <PressableScale accessibilityLabel={L('이름도 알려주기', 'Add their name too')} feedback="tap" onPress={onName} style={styles.link}>
          <AppText variant="smallStrong" color="primary">
            {L('이름도 알려줄래요', 'Add their name too')}
          </AppText>
          <Ionicons name="chevron-forward" size={15} color={theme.primary} />
        </PressableScale>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  nudge: { gap: Spacing.xs },
  panel: { borderRadius: 22, padding: Spacing.lg, gap: Spacing.md },
  texts: { gap: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  pill: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, paddingHorizontal: Spacing.md, borderRadius: 14 },
  shrink: { flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.lg },
  // 누르는 자리는 44 그대로 두고, 카드 여백과 겹쳐 아래가 비어 보이지 않게
  link: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', minHeight: 44, marginTop: -Spacing.xs, marginBottom: -Spacing.md },
});
