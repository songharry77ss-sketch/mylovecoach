import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { GradientButton } from '@/components/brand/brand';
import { isUnnamedCrush } from '@/components/crush/crush-name';
import { AppText } from '@/components/ui/app-text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { L } from '@/lib/i18n';

const STARTERS = L(
  ['첫 메시지 뭐라고 보낼까?', '주말에 만나자고 하고 싶어', '답장이 늦어졌는데 어떻게 하지?'],
  ['What should my first text be?', 'I want to ask them out this weekend', 'I replied late. What now?'],
);

/** 아직 아무것도 보내지 않은 대화방 — 캡처 버튼 하나와, 글로 바로 물어보는 칩 */
export function ChatEmpty({ name, secret, sending, onCapture, onAsk }: { name: string; secret: boolean; sending: boolean; onCapture: () => void; onAsk: (text: string) => void }) {
  const theme = useTheme();
  const unnamed = isUnnamedCrush(name);
  return (
    <View style={styles.empty}>
      <Animated.View entering={FadeInDown.duration(380)} style={styles.head}>
        {secret ? (
          <View style={[styles.hero, { backgroundColor: theme.text }]}>
            <Ionicons name="eye-off" size={34} color={theme.background} />
          </View>
        ) : null}
        <AppText variant="title1" align="center">
          {secret ? L('아무도 모르게 물어보세요', 'Ask without a trace') : L(`${unnamed ? '그 사람' : `${name}님`}과의 대화를\n캡처해서 올려보세요`, `Upload a screenshot of\nyour chat with ${unnamed ? 'them' : name}`)}
        </AppText>
        <AppText variant="small" color="textSecondary" align="center">
          {secret
            ? L('캡처를 올리거나 상황을 적어 주세요. 이 방의 대화는 저장되지 않고 나가는 순간 사라져요.', 'Upload a screenshot or describe what’s going on. Nothing here is saved—it’s gone the moment you leave.')
            : L('대화 분위기와 호칭·말투를 읽고, 딱 맞는 답장 3가지와 호감 온도를 알려드려요.', 'I’ll read the vibe and how you two talk, then give you 3 perfect replies and their interest level.')}
        </AppText>
      </Animated.View>
      <Animated.View entering={FadeInDown.delay(70).duration(380)} style={styles.cta}>
        <GradientButton title={L('대화 캡처 올리기', 'Upload a screenshot')} icon={<Ionicons name="images-outline" size={19} color={Brand.onBrand} />} onPress={onCapture} disabled={sending} />
      </Animated.View>
      {!secret ? (
        <Animated.View entering={FadeInDown.delay(140).duration(380)} style={styles.perks}>
          <Perk icon="thermometer-outline" text={L('호감 온도는 0°에서 시작해 대화마다 오르내려요', 'Interest level starts at 0° and moves with every chat')} />
          <Perk icon="sparkles-outline" text={L('대화가 쌓이면 코치가 이야기를 기억해서 이어서 답해요', 'The more you chat, the more your coach remembers')} />
        </Animated.View>
      ) : null}
      <Animated.View entering={FadeInDown.delay(210).duration(380)} style={styles.starters}>
        <AppText variant="caption" color="textTertiary" align="center">
          {L('캡처 없이 바로 물어보기', 'Or just ask')}
        </AppText>
        <View style={styles.row}>
          {STARTERS.map((s) => (
            // 입력창 위 질문 칩과 같은 결 — 흰 알약에 가는 테두리
            <PressableScale key={s} feedback="tap" onPress={() => onAsk(s)} style={[styles.starter, { backgroundColor: theme.background, borderColor: theme.border }]}>
              <AppText variant="small" weight="600">
                {s}
              </AppText>
            </PressableScale>
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

/** 작은 안내 한 줄 */
function Perk({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.perk}>
      <Ionicons name={icon} size={15} color={theme.textTertiary} />
      <AppText variant="caption" color="textSecondary" style={styles.shrink}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  empty: { flex: 1, justifyContent: 'center', gap: Spacing.lg, paddingVertical: Spacing.sm },
  head: { alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.sm },
  hero: { width: 84, height: 84, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  cta: { paddingHorizontal: Spacing.sm },
  perks: { gap: Spacing.sm, paddingHorizontal: Spacing.md },
  perk: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  starters: { gap: Spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.sm },
  starter: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: Spacing.md + 2, minHeight: 44, borderRadius: Radius.pill, borderWidth: StyleSheet.hairlineWidth * 2 },
});
