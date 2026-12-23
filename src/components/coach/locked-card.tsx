import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GradientButton } from '@/components/brand/brand';
import { ReplyHead, useCardFill } from '@/components/coach/reply-cards';
import { VeiledText } from '@/components/coach/veil';
import { AppText } from '@/components/ui/app-text';
import { Brand, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import type { PreviewLock } from '@/lib/billing/preview';
import { L } from '@/lib/i18n';
import type { CoachAnalysis } from '@/lib/types';
import { hideAll, peekReply, peekSummary } from '@/lib/veil';

/** 어디를 눌러 열려고 했는지 (이용 기록 lock_tap) */
export type UnlockFrom = 'card' | 'bar' | 'reply' | 'price';

/** 잠긴 답 하나 — 무엇을 가리는지와 여는 길 */
export interface AnswerLock {
  /** 코치 메시지 id */
  id: string;
  hide: PreviewLock;
  /** 여는 길 — free: 남은 횟수 1회로 · signup: 가입하면(비회원) · pass: 이용권이면 */
  way: 'free' | 'signup' | 'pass';
  /** 비회원인지 (이용 기록) */
  guest: boolean;
  /** 지금 쓸 수 있는 횟수와, 그게 산 횟수권뿐인지 */
  left: number;
  credits: boolean;
  /** 하루 이용권 값(지금 언어 표기). 스토어에서 확인하지 못했으면 null — 그때는 값을 적지 않는다 */
  price: string | null;
  /** AI 답이 멈춰 이용권을 팔지 않는 중 — 이용권 이야기 대신 그렇다고 적는다 */
  stopped?: boolean;
  onOpen: (from: UnlockFrom) => void;
}

/** 이번 실행에서 잠긴 모습을 이미 본 답 — 목록이 다시 그려져도 한 번만 센다 */
const seen = new Set<string>();

/**
 * 잠긴 답 카드 (1.7.0, 시안 1) — 가장 좋은 답장을 앞 두 어절만 보여 주고, 바로 아래에 여는 버튼과 값을 둔다.
 * 답장이 없는 조언형 답이면 다음에 할 일과 포인트가 이 자리에 온다.
 */
export function LockedCard({ analysis, lock }: { analysis: CoachAnalysis; lock: AnswerLock }) {
  const theme = useTheme();
  const fill = useCardFill();
  const { id, hide, guest, onOpen } = lock;
  const first = hide.replies[0];
  const reply = first == null ? undefined : analysis.replies[first];
  const count = hide.replies.length;

  useEffect(() => {
    if (seen.has(id)) return;
    seen.add(id);
    track('lock_seen', { kind: reply ? 'reply' : 'advice', guest, n: count });
  }, [id, reply, guest, count]);

  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: fill }]}>
        {reply ? (
          <Pressable accessible={false} testID="locked-reply" onPress={() => onOpen('reply')} style={styles.block}>
            <ReplyHead tone={reply.tone} best={first === 0} />
            <ReplyPeek text={reply.text} />
          </Pressable>
        ) : (
          <Pressable accessible={false} testID="locked-advice" onPress={() => onOpen('reply')} style={styles.block}>
            <AppText style={styles.title}>{adviceTitle(analysis)}</AppText>
            <VeiledText peek={hideAll(analysis.nextStep || analysis.insights.join(' '))} label={L('열면 볼 수 있어요', 'Unlock to read')} />
          </Pressable>
        )}
        <Opener lock={lock} hasReply={Boolean(reply)} />
      </View>
      {count > 1 ? (
        <View style={styles.more}>
          <Ionicons name="lock-closed" size={12} color={theme.textTertiary} />
          <AppText variant="caption" color="textSecondary" weight="600">
            {L(`답장 ${count - 1}개가 더 있어요`, `${count - 1} more ${count === 2 ? 'reply' : 'replies'} inside`)}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/** 추천 답장의 앞 두 어절과 흐린 나머지 */
export function ReplyPeek({ text }: { text: string }) {
  const peek = peekReply(text);
  return <VeiledText strong peek={peek} label={peek.show ? L(`${peek.show}… 나머지는 열면 볼 수 있어요`, `${peek.show}… Unlock to read the rest`) : L('열면 볼 수 있어요', 'Unlock to read')} />;
}

/** 요약의 첫 문장과 흐린 나머지 */
export function SummaryPeek({ text }: { text: string }) {
  const peek = peekSummary(text);
  return <VeiledText peek={peek} label={peek.hidden.length ? L(`${peek.show} 나머지는 열면 볼 수 있어요`, `${peek.show} Unlock to read the rest`) : peek.show} />;
}

/** 조언형 답 — 무엇이 나왔는지 사실대로만 말한다 */
export function adviceTitle({ nextStep, insights }: Pick<CoachAnalysis, 'nextStep' | 'insights'>): string {
  const n = insights.length;
  const tips = `${n} ${n === 1 ? 'thing' : 'things'} I noticed`;
  if (nextStep.trim() && n) return L(`다음에 할 일과 포인트 ${n}개가 나왔어요`, `Your next step and ${tips}`);
  if (n) return L(`읽어낸 포인트 ${n}개가 나왔어요`, tips);
  return nextStep.trim() ? L('다음에 할 일이 나왔어요', 'Your next step is ready') : L('이 답에는 이야기가 더 있어요', 'There’s more to this answer');
}

/** 여는 버튼과 그 아래 한두 줄 — 값과 조건을 누르기 전에 밝힌다 */
function Opener({ lock, hasReply }: { lock: AnswerLock; hasReply: boolean }) {
  const { way, left, credits, price, stopped, onOpen } = lock;
  const title =
    way === 'signup'
      ? L('무료로 열기', 'Unlock for free')
      : way === 'free'
        ? credits
          ? L('횟수권 1회로 열기', 'Unlock with 1 credit')
          : L('무료 1회로 열기', 'Unlock with 1 free use')
        : hasReply
          ? L('추천 답장 열기', 'Unlock the best reply')
          : L('전체 답 열기', 'Unlock the full answer');
  const note =
    way === 'signup'
      ? L('가입하면 바로 열려요', 'Opens right after you sign up')
      : way === 'free'
        ? L(`지금 ${left}회 남았어요`, `${left} left right now`)
        : stopped
          ? L('지금 답장이 잠시 멈춰 있어요', 'Replies are paused right now')
          : price
            ? L(`하루 무제한 ${price} · 자동 결제 없음`, `24 hours unlimited ${price} · No auto-renewal`)
            : L('하루 무제한 · 자동 결제 없음', '24 hours unlimited · No auto-renewal');
  return (
    <View style={styles.opener}>
      <GradientButton title={title} size="md" icon={<Ionicons name={way === 'pass' ? 'lock-closed' : 'lock-open'} size={15} color={Brand.onBrand} />} onPress={() => onOpen('card')} />
      <AppText variant="caption" color="textSecondary" align="center">
        {note}
      </AppText>
      {way === 'signup' && price ? (
        <Pressable accessibilityRole="button" onPress={() => onOpen('price')} hitSlop={{ top: 4, bottom: 10, left: 20, right: 20 }} style={({ pressed }) => [styles.price, { opacity: pressed ? 0.6 : 1 }]}>
          <AppText variant="caption" color="text" weight="600" align="center">
            {L(`가입 없이 하루 무제한 ${price} ›`, `24 hours unlimited, no sign-up ${price} ›`)}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.sm },
  card: { borderRadius: 18, paddingHorizontal: Spacing.md + 2, paddingTop: Spacing.md, paddingBottom: Spacing.md, gap: Spacing.md },
  block: { gap: Spacing.sm },
  title: { fontSize: 15, lineHeight: 21, fontWeight: '600', letterSpacing: -0.2 },
  opener: { gap: Spacing.sm },
  // 버튼 아래 글자 줄도 손가락으로 누를 수 있는 높이로 (위아래 hitSlop 과 합쳐 44 이상)
  price: { minHeight: 32, justifyContent: 'center', marginTop: -Spacing.xs, marginBottom: -Spacing.xs },
  more: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: Spacing.sm },
});
