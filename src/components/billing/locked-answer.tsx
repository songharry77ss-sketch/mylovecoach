import { StyleSheet, View } from 'react-native';

import { VeiledScore, VeiledText } from '@/components/coach/veil';
import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { previewLock } from '@/lib/billing/preview';
import { L } from '@/lib/i18n';
import { toneLabel } from '@/lib/labels';
import type { ChatMessage, DeepReport } from '@/lib/types';
import { hideAll, peekReply, type Peek } from '@/lib/veil';
import { isVariationRequest } from '@/store/app-store';

/** 그 답을 부른 요청 — text: 글로 물음 · capture: 대화 캡처 · more: 「다른 답장 더 보기」 · none: 넘겨받은 답이 없음(연습·속마음·결과서 등) */
export type Asked = 'text' | 'capture' | 'more' | 'none';

/** 코치 메시지 바로 앞의 사용자 메시지로 본다 */
export function askedOf(messages: readonly ChatMessage[] | undefined, messageId: string | undefined): Asked {
  if (!messages || !messageId) return 'none';
  for (let i = messages.findIndex((m) => m.id === messageId) - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') return isVariationRequest(m) ? 'more' : m.imageUri ? 'capture' : 'text';
  }
  return 'none';
}

/** 결제 시트가 보여 줄 「방금 그 답」 — 가린 글은 길이만 담는다 (lib/veil) */
export interface LockedAnswer {
  /** reply: 추천 답장 · advice: 가릴 답장이 없는 조언형 답 · report: 속마음 결과서 */
  kind: 'reply' | 'advice' | 'report';
  /** 말투 이름 · 「다음에 할 일」 · 「한마디 결론」 */
  label: string;
  peek: Peek;
  /** 관심도 숫자를 가려 두었는지 */
  score: boolean;
  /** 이 답에 더 들어 있는 것 (「답장 1개 더」). 없으면 null */
  more: string | null;
  /** 이 답에 든 답장 수 */
  replies: number;
}

/** 대화방의 잠긴 코치 메시지에서 뽑는다. 잠겨 있지 않으면(이미 열었거나 거절·못 읽은 캡처) null */
export function lockedAnswerOf(messages: readonly ChatMessage[] | undefined, messageId: string | undefined): LockedAnswer | null {
  const message = messageId ? messages?.find((m) => m.id === messageId) : undefined;
  const analysis = message?.analysis;
  const lock = analysis ? previewLock(analysis, message?.preview) : null;
  if (!analysis || !lock) return null;
  const score = analysis.interestScore != null;
  const replies = analysis.replies.length;
  if (lock.advice) {
    const points = analysis.insights.length;
    return {
      kind: 'advice',
      label: L('다음에 할 일', 'What to do next'),
      peek: hideAll(analysis.nextStep || analysis.insights.join(' ')),
      score,
      more: points ? L(`읽어낸 포인트 ${points}개`, `${points} ${points === 1 ? 'thing' : 'things'} I noticed`) : null,
      replies,
    };
  }
  const top = analysis.replies[0];
  const others = lock.replies.length - 1;
  return {
    kind: 'reply',
    label: toneLabel(top.tone).label,
    peek: peekReply(top.text),
    score,
    more: others > 0 ? L(`답장 ${others}개 더`, `${others} more ${others === 1 ? 'reply' : 'replies'}`) : null,
    replies,
  };
}

/** 앞부분만 열린 속마음 결과서 — 한마디 결론은 이미 보이는 부분이라 가리지 않는다 */
export function lockedReportOf(report: DeepReport): LockedAnswer {
  const clues = report.evidence.length;
  const texts = report.messages.length;
  return {
    kind: 'report',
    label: L('한마디 결론', 'In one line'),
    peek: { show: report.headline, hidden: [] },
    score: report.score != null,
    more: L(`근거 ${clues}개 · 보낼 말 ${texts}개`, `${clues} clues · ${texts} texts to send`),
    replies: 0,
  };
}

/**
 * 잠긴 답 카드 — 말투 · 추천 → 앞부분과 흐린 글 → 관심도와 더 들어 있는 것.
 * AI 가 어림한 성공 숫자는 적지 않는다: 맞는지 확인된 적 없는 숫자로 파는 셈이 된다
 */
export function LockedAnswerCard({ answer }: { answer: LockedAnswer }) {
  const theme = useTheme();
  const { kind, label, peek, score, more } = answer;
  const reply = kind === 'reply';
  const hidden = peek.hidden.length ? L(`${peek.show}… 나머지는 열면 볼 수 있어요`, `${peek.show}… Unlock to read the rest`) : peek.show;
  return (
    <View style={[styles.card, { borderColor: theme.border }]}>
      <View style={styles.head}>
        <AppText variant="smallStrong" color={reply ? 'text' : 'textSecondary'}>
          {label}
        </AppText>
        {reply ? (
          <View style={[styles.tag, { backgroundColor: theme.heartSoft }]}>
            <AppText variant="caption" color="heart" weight="600">
              {L('추천', 'Top pick')}
            </AppText>
          </View>
        ) : null}
      </View>
      <VeiledText peek={peek} label={hidden} strong={reply} />
      {score || more ? (
        <View style={[styles.foot, { borderTopColor: theme.separator }]}>
          {score ? (
            <View style={styles.score} accessible accessibilityLabel={L('관심 있을 가능성은 열면 볼 수 있어요', 'Unlock to see their interest level')}>
              <AppText color="textSecondary" style={styles.footText}>
                {L('관심 있을 가능성', 'Interest level')}
              </AppText>
              <View style={styles.veiledScore}>
                <View style={styles.shrunk}>
                  <VeiledScore />
                </View>
              </View>
            </View>
          ) : null}
          {more ? (
            <AppText color="textSecondary" style={styles.footText}>
              {more}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Radius.lg, paddingHorizontal: Spacing.md + 2, paddingVertical: Spacing.md, gap: Spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 22 },
  tag: { borderRadius: Radius.pill, paddingHorizontal: Spacing.sm, paddingVertical: 3 },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm + 1 },
  footText: { fontSize: 13, lineHeight: 18 },
  score: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  // 흐린 숫자 그림은 대화방의 큰 숫자(28pt) 크기다 — 여기서는 한 줄 글에 맞춰 줄인다
  veiledScore: { width: 32, height: 18, alignItems: 'center', justifyContent: 'center' },
  shrunk: { transform: [{ translateY: -1 }, { scale: 0.55 }] },
});
