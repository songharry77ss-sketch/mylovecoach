import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { CountUp } from '@/components/coach/count-up';
import { isUnnamedCrush } from '@/components/crush/crush-name';
import { AppText } from '@/components/ui/app-text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { L } from '@/lib/i18n';
import { toneLabel } from '@/lib/labels';
import type { CoachReply } from '@/lib/types';

/**
 * 답장 카드의 첫 줄 — 말투 · 추천 · 「AI 예상 성공 71%」. 열린 답장과 잠긴 답장이 같이 쓴다.
 * 「성공 확률」은 보장처럼 들려 1.7.0 부터 AI 가 어림한 숫자라고 적는다.
 */
export function ReplyHead({ reply, index, reveal }: { reply: Pick<CoachReply, 'tone' | 'successRate'>; index: number; reveal?: boolean }) {
  const theme = useTheme();
  const best = index === 0;
  const color = best ? theme.heart : theme.text;
  return (
    <View style={styles.head}>
      <View style={styles.tone}>
        <AppText variant="smallStrong" numberOfLines={1} style={styles.shrink}>
          {toneLabel(reply.tone).label}
        </AppText>
        {best ? (
          <View style={[styles.best, { backgroundColor: theme.heartSoft }]}>
            <AppText variant="caption" color="heart" weight="600">
              {L('추천', 'Top pick')}
            </AppText>
          </View>
        ) : null}
      </View>
      {reply.successRate != null ? (
        <View style={styles.rate}>
          <AppText color="textSecondary" style={styles.rateLabel}>
            {L('AI 예상 성공', 'AI estimate')}
          </AppText>
          <CountUp value={reply.successRate} animate={reveal} delay={360 + index * 100} style={[styles.rateNumber, { color }]} suffixStyle={[styles.rateNumber, { color }]} suffix="%" />
        </View>
      ) : null}
    </View>
  );
}

/** 회색 결과 말풍선 안의 흰 카드 색 (다크는 한 단계 밝은 면) */
export function useCardFill(): string {
  const theme = useTheme();
  return useColorScheme() === 'dark' ? theme.surfaceElevated : theme.card;
}

interface ReplyCardProps {
  reply: CoachReply;
  index: number;
  /** 상대 이름 (예상 반응 앞) */
  partnerName?: string;
  /** 방금 복사한 답장 */
  copied: boolean;
  /** 예전에 골라(복사해) 둔 답장 — 테두리로 표시 */
  chosen: boolean;
  /** 잠긴 답에서 무료로 열어 둔 답장 — 예상 반응 대신 그렇다고 적는다 */
  free?: boolean;
  /** 처음 도착한 결과면 성공 숫자가 세어 올라간다 */
  reveal?: boolean;
  /** 복사 (누른 위치를 같이 넘겨 거기서 축하를 터뜨린다) */
  onCopy: (at?: { x: number; y: number }) => void;
  onShare: () => void;
}

/** 답장 하나 — 회색 결과 말풍선 안의 흰 카드. 말투·추천·AI 예상 → 답장 문장(주인공) → 예상 반응 한 줄 + 검정 「복사」 알약 */
export function ReplyCard({ reply, index, partnerName, copied, chosen, free, reveal, onCopy, onShare }: ReplyCardProps) {
  const theme = useTheme();
  const fill = useCardFill();
  const named = partnerName?.trim() && !isUnnamedCrush(partnerName) ? partnerName.trim() : null;
  const copy = (e?: GestureResponderEvent) => onCopy(e ? { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } : undefined);
  // 답장 글을 읽을 때 몇 번째·말투·AI 예상을 같이 읽어 준다 (복사는 바로 아래 「복사」 버튼으로)
  const tone = toneLabel(reply.tone).label;
  const rate = reply.successRate;
  const label = L(
    `답장 ${index + 1}, ${tone}${rate != null ? `, AI 예상 성공 ${rate}%` : ''}: ${reply.text}`,
    `Reply ${index + 1}, ${tone}${rate != null ? `, AI estimate ${rate}%` : ''}: ${reply.text}`,
  );
  return (
    // 카드 어디를 눌러도 복사 — 화면 읽기에서는 카드를 한 덩어리로 묶지 않는다(accessible={false}).
    // 묶으면 iOS VoiceOver 가 안쪽 「공유」·「복사」 버튼을 따로 고르지 못한다. 글·숫자·버튼이 하나씩 읽힌다
    <Pressable accessible={false} testID={`reply-card-${index}`} onPress={copy} style={[styles.card, { backgroundColor: fill, borderColor: copied || chosen ? theme.primary : 'transparent' }]}>
      <ReplyHead reply={reply} index={index} reveal={reveal} />
      <AppText accessibilityLabel={label} variant="body" weight="500">
        {reply.text}
      </AppText>
      <View style={styles.foot}>
        {free ? (
          <AppText variant="caption" color="textSecondary" style={styles.note}>
            {L('무료로 볼 수 있는 답장이에요', 'This one’s free')}
          </AppText>
        ) : (
          <AppText variant="caption" color="textSecondary" numberOfLines={2} style={styles.note}>
            {reply.expectedReaction ? (
              <>
                <AppText variant="caption" color="textSecondary" weight="600">
                  {named ? L(`${named}님 예상 반응 `, `${named}’s likely reaction: `) : L('상대 예상 반응 ', 'Likely reaction: ')}
                </AppText>
                {reply.expectedReaction}
              </>
            ) : null}
          </AppText>
        )}
        <PressableScale accessibilityLabel={L(`답장 ${index + 1} 공유하기`, `Share reply ${index + 1}`)} feedback="tap" onPress={onShare} hitSlop={6} style={styles.round}>
          <Ionicons name="share-outline" size={18} color={theme.textSecondary} />
        </PressableScale>
        {/* 카드마다 색이 찬 버튼은 「복사」 하나 — 검정 알약, 복사하면 브랜드 파랑 */}
        <PressableScale
          accessibilityLabel={copied ? L(`답장 ${index + 1} 복사했어요`, `Reply ${index + 1} copied`) : L(`답장 ${index + 1} 복사하기`, `Copy reply ${index + 1}`)}
          feedback={false}
          hitSlop={6}
          onPress={copy}
          style={[styles.copyPill, { backgroundColor: copied ? theme.primary : theme.text }]}>
          {copied ? (
            <Animated.View entering={ZoomIn.duration(180)}>
              <Ionicons name="checkmark" size={15} color={Brand.onBrand} />
            </Animated.View>
          ) : null}
          <AppText variant="smallStrong" color={copied ? Brand.onBrand : theme.background}>
            {copied ? L('복사했어요', 'Copied') : L('복사', 'Copy')}
          </AppText>
        </PressableScale>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  card: { borderRadius: 18, borderWidth: 1.5, paddingHorizontal: Spacing.md + 0.5, paddingTop: Spacing.md - 1.5, paddingBottom: Spacing.sm + 1, gap: Spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, minHeight: 22 },
  tone: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  best: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.pill },
  rate: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  rateLabel: { fontSize: 13, lineHeight: 18 },
  rateNumber: { fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: -0.3 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  note: { flex: 1, marginRight: Spacing.xs },
  round: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  copyPill: { height: 36, minWidth: 60, paddingHorizontal: 14, borderRadius: Radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
});
