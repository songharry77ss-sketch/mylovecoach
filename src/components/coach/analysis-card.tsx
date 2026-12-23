import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { InterestCard, LockedInterest, showsInterest } from '@/components/coach/interest-card';
import { LockedCard, SummaryPeek, type AnswerLock } from '@/components/coach/locked-card';
import { ReplyCard, useCardFill } from '@/components/coach/reply-cards';
import { useCelebrate } from '@/components/fx/celebration';
import { AppText } from '@/components/ui/app-text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { coachReportContent } from '@/lib/ai-report';
import { track } from '@/lib/analytics';
import { isUnlimited, useQuota } from '@/lib/billing/gate';
import { haptic } from '@/lib/haptics';
import { isKo, L } from '@/lib/i18n';
import { toneLabel } from '@/lib/labels';
import { shareText } from '@/lib/share-text';
import { noteWinAndMaybeAskReview } from '@/lib/store-review';
import { authAvailable } from '@/lib/supabase';
import type { ChatMessage, CoachAnalysis, Tone } from '@/lib/types';
import { peekSummary } from '@/lib/veil';
import { useAppStore } from '@/store/app-store';

interface AnalysisCardProps {
  analysis: CoachAnalysis;
  /** 이 분석으로 바뀐 누적 온도 */
  heat?: ChatMessage['heat'];
  /** 처음 도착했을 때 한 번만 숫자 세기·축하를 보여 주기 위한 키 */
  revealKey?: string;
  /** 상대 이름 (관심도 제목·예상 반응 표시용) */
  partnerName?: string;
  selectedReplyIndex?: number;
  onSelectReply: (index: number) => void;
  onRegenerate?: (tone?: Tone) => void;
  regenerating?: boolean;
  /**
   * 이 답변 신고 (신고할 내용을 넘긴다). 없으면 신고 버튼을 숨긴다.
   * 시트는 화면이 하나만 둔다 — 카드마다 두면 목록이 카드를 내렸다 다시 그릴 때 열린 시트·적던 메모가 사라질 수 있다
   */
  onReport?: (content: string) => void;
  /** 잠긴 답이면 무엇을 가리고 어떻게 여는지. 없으면 모두 보인다 */
  lock?: AnswerLock | null;
}

// 존댓말·반말은 한국어판에만 (영어에는 없는 구분)
const SPEECH_KO = { polite: '존댓말 유지', casual: '반말 유지', mixed: '말투 섞임', unknown: null } as const;
/** 한 번 숫자 세기·축하를 보여 준 결과는 목록이 다시 그려져도 다시 하지 않는다 */
const revealedCards = new Set<string>();
/** 신고 내용 상한 (서버와 같은 4,000자) */
const REPORT_MAX = 4000;
/** 친구에게 보내는 글 끝의 앱 링크 — 받은 기기에 맞는 스토어로 간다 (api/_go.ts) */
const ASK_URL = 'https://lovecoach.craving.win/go/ask';

/**
 * 코칭 결과 카드 — 회색 말풍선 하나에 흰 카드들(1.4 「깔끔하게」).
 * 1.7.0: 코치 한마디 → 관심도 줄(가장 궁금한 것이 예전에는 화면 밖에 있었다) → 답장 → 다음 단계 → 접은 설명.
 * 잠긴 답(lock)은 같은 자리에 앞부분만 보이고, 열리면 그 자리에서 진짜 글로 바뀐다.
 */
export function AnalysisCard(props: AnalysisCardProps) {
  const locked = props.lock != null;
  // 잠긴 채 보던 답이 열리면 막 도착한 것처럼 다시 그린다 — 숫자가 세어 올라가고 답장이 차례로 나온다
  const wasLocked = useRef(false);
  if (locked) wasLocked.current = true;
  return <Answer key={locked ? 'locked' : 'open'} {...props} opened={!locked && wasLocked.current} />;
}

function Answer({ analysis, heat, revealKey, partnerName, selectedReplyIndex, onSelectReply, onRegenerate, regenerating, onReport, lock, opened }: AnalysisCardProps & { opened: boolean }) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const innerFill = useCardFill();
  const toast = useToast();
  const celebrate = useCelebrate();
  const quota = useQuota();
  // 「다른 답장 더 보기」가 1회를 쓰는지 — 무제한이거나 이미 다 썼으면(미리보기로 받는다) 적지 않는다
  const regenCosts = quota.enforced && !isUnlimited(quota) && quota.remaining > 0;
  const [copied, setCopied] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  // 처음 그릴 때 한 번만 정한다 (목록이 다시 그려도 숫자를 다시 세지 않게)
  const [reveal] = useState(() => opened || Boolean(revealKey && !revealedCards.has(revealKey)));

  useEffect(() => {
    if (reveal && revealKey) revealedCards.add(revealKey);
  }, [reveal, revealKey]);

  const replies = analysis.replies;
  const isHidden = (i: number) => Boolean(lock?.hide.replies.includes(i));
  /** 무료를 다 쓴 뒤의 미리보기 — 요약 뒷부분·관심도·다음 단계도 가린다 (웹 비회원 가림은 답장만) */
  const preview = lock?.hide.score === true;
  const speech = isKo && analysis.speechLevel ? SPEECH_KO[analysis.speechLevel] : null;
  // 알아챈 호칭·말투 (「언니면 언니」 그대로 썼다는 근거)
  const detected = [analysis.callName ? L(`호칭 「${analysis.callName}」 그대로`, `Using “${analysis.callName}” like you do`) : null, speech].filter(Boolean).join(' · ');
  const why = replies.flatMap((r, i) => (r.why?.trim() && !isHidden(i) ? [`${toneLabel(r.tone).label} · ${r.why.trim()}`] : []));
  // 11/12 회의 13번 「답이 너무 김」 — 주의할 점·포인트·이유는 접어 둔다
  const hasDetails = !preview && (analysis.insights.length > 0 || why.length > 0 || analysis.warnings.length > 0);

  const onCopied = (index: number, at?: { x: number; y: number }) => {
    haptic.success();
    setCopied(index);
    onSelectReply(index);
    track('reply_copy', { i: index + 1, rank: index === 0 ? 'top' : 'other', guest: authAvailable && useAppStore.getState().member == null, free: preview });
    celebrate({ kind: 'sparkles', x: at?.x, y: at?.y, count: 14, haptic: false });
    toast.show(L('복사했어요. 답이 오면 여기에 또 올려 주세요', 'Copied! Drop their reply here when it comes.'), 'success');
    // 가장 만족한 순간 — 여러 번 쌓이면 가끔 스토어 별점을 부탁한다. 답이 잠겨 아쉬운 순간에는 묻지 않는다
    if (!preview) noteWinAndMaybeAskReview('reply_copy');
  };
  const copy = async (index: number, at?: { x: number; y: number }) => {
    const target = replies[index];
    if (!target || isHidden(index)) return;
    await Clipboard.setStringAsync(target.text);
    onCopied(index, at);
  };

  // 복사 대신 카톡 등으로 바로 보내고 싶을 때
  const shareReply = async (index: number) => {
    const reply = replies[index];
    if (!reply || isHidden(index)) return;
    const how = await shareText(reply.text);
    if (how === 'copied') return onCopied(index);
    if (!how) return;
    onSelectReply(index);
    track('reply_share', { i: index + 1 });
    if (!preview) noteWinAndMaybeAskReview('reply_share');
  };

  /** 친구한테 골라 달라고 — 답장 글만 보낸다. 상대 이름과 받은 대화는 넣지 않는다 */
  const askFriend = async () => {
    const how = await shareText([L('이거 뭐라고 보낼까 ㅋㅋ 골라 줘', 'What should I send lol help me pick'), ...replies.map((r, i) => `${i + 1}) ${r.text}`), ASK_URL].join('\n'));
    if (!how) return;
    track('reply_ask', { n: replies.length });
    if (how === 'copied') toast.show(L('복사했어요. 친구한테 붙여 넣어 주세요', 'Copied! Paste it to a friend.'), 'success');
  };

  // 불쾌하거나 부적절한 답변 신고 — 카드에 보이는 AI 글만 보낸다 (구글 플레이 생성형 AI 정책). 잠긴 답은 보이는 답장만
  const reportAnswer = () => {
    const shown = replies.map((r, i) => ({ r, i })).filter(({ i }) => !isHidden(i));
    const visible: CoachAnalysis = preview ? { ...analysis, summary: peekSummary(analysis.summary).show, insights: [], warnings: [], nextStep: '', replies: shown.map((x) => x.r) } : analysis;
    const first = shown.find((x) => x.i === selectedReplyIndex) ?? shown[0];
    const others = shown
      .filter((x) => x !== first)
      .map(({ r, i }) => L(`답장 ${i + 1}: ${r.text}${r.expectedReaction ? ` (예상 반응: ${r.expectedReaction})` : ''}`, `Reply ${i + 1}: ${r.text}${r.expectedReaction ? ` (Likely reaction: ${r.expectedReaction})` : ''}`));
    onReport?.([coachReportContent(visible, first ? visible.replies.indexOf(first.r) : -1), ...others].join('\n').slice(0, REPORT_MAX));
  };

  let step = 0;
  const enter = () => (reveal ? FadeInDown.delay(80 + step++ * 70).duration(320) : undefined);

  return (
    <View style={[styles.card, { backgroundColor: dark ? theme.surface : theme.bubbleCoach }]}>
      <Animated.View entering={enter()} style={styles.summary}>
        {preview ? <SummaryPeek text={analysis.summary} /> : <AppText variant="body">{analysis.summary}</AppText>}
      </Animated.View>

      {showsInterest(analysis, heat, lock && preview ? lock.hide : null) ? (
        <Animated.View entering={enter()}>
          {preview ? (
            <LockedInterest analysis={analysis} partnerName={partnerName} />
          ) : (
            <InterestCard analysis={analysis} heat={heat} partnerName={partnerName} reveal={reveal} />
          )}
        </Animated.View>
      ) : null}

      {lock?.hide.advice ? (
        <Animated.View entering={enter()}>
          <LockedCard analysis={analysis} lock={lock} />
        </Animated.View>
      ) : null}
      {replies.map((reply, i) =>
        lock && isHidden(i) ? (
          // 잠긴 답장은 가장 좋은 하나만 카드로 그리고, 나머지는 그 아래 한 줄로 수만 말한다
          i === lock.hide.replies[0] ? (
            <Animated.View key={i} entering={enter()}>
              <LockedCard analysis={analysis} lock={lock} />
            </Animated.View>
          ) : null
        ) : (
          <Animated.View key={i} entering={enter()}>
            <ReplyCard
              reply={reply}
              index={i}
              partnerName={partnerName}
              copied={copied === i}
              chosen={copied == null && selectedReplyIndex === i}
              free={preview}
              onCopy={(at) => copy(i, at)}
              onShare={() => shareReply(i)}
            />
          </Animated.View>
        ),
      )}

      {/* 셋 가운데 못 고르겠을 때 — 가린 답장이 있거나 마무리 인사 하나뿐인 답에는 두지 않는다 */}
      {!lock && !analysis.refusal && replies.length > 1 ? (
        <Animated.View entering={enter()} style={styles.askRow}>
          <Pressable accessibilityRole="button" onPress={askFriend} hitSlop={{ top: 6, bottom: 6, right: 12 }} style={({ pressed }) => [styles.ask, { opacity: pressed ? 0.6 : 1 }]}>
            <Ionicons name="people-outline" size={18} color={theme.textSecondary} />
            <AppText variant="smallStrong" color="textSecondary">
              {L('친구한테 골라 달라고 하기', 'Ask a friend to pick')}
            </AppText>
          </Pressable>
        </Animated.View>
      ) : null}

      {/* 다음 단계·설명 — 잠긴 답에서는 그리지 않는다 (열면 함께 보인다) */}
      {analysis.nextStep && !preview ? (
        <Animated.View entering={enter()} style={styles.nextRow}>
          <Ionicons name="arrow-forward-circle-outline" size={18} color={theme.textSecondary} style={styles.nextIcon} />
          <AppText variant="small" style={styles.flexShrink}>
            <AppText variant="smallStrong">{L('다음 단계 ', 'Next step ')}</AppText>
            {analysis.nextStep}
          </AppText>
        </Animated.View>
      ) : null}

      {hasDetails ? (
        <View style={styles.block}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => {
              haptic.select();
              setOpen((v) => !v);
            }}
            hitSlop={10}
            style={styles.moreRow}>
            <AppText variant="smallStrong" color="textSecondary">
              {open
                ? L('설명 접기', 'Hide details')
                : analysis.warnings.length
                  ? L('왜 이렇게 답할까? · 주의할 점', 'Why these replies? · Watch out')
                  : L('왜 이렇게 답할까? · 읽어낸 포인트', 'Why these replies? · What I noticed')}
            </AppText>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={theme.textTertiary} />
          </Pressable>
          {open ? (
            <Animated.View entering={FadeInDown.duration(220)} style={styles.details}>
              {analysis.warnings.length ? <Detail title={L('주의할 점', 'Watch out')} lines={analysis.warnings} /> : null}
              {analysis.insights.length ? <Detail title={L('읽어낸 포인트', 'What I noticed')} lines={analysis.insights} /> : null}
              {why.length ? <Detail title={L('답장을 고른 이유', 'Why these replies')} lines={why} /> : null}
              {detected ? <Detail title={L('맞춘 말투', 'Your texting style')} lines={[detected]} /> : null}
            </Animated.View>
          ) : null}
        </View>
      ) : null}

      {/* 다른 답장 · 신고. 잠긴 답에서는 아직 못 본 답장이 있으니 새로 만들자고 하지 않는다 */}
      {(onRegenerate && !preview) || onReport ? (
        <View style={styles.footer}>
          {onRegenerate && !preview ? (
            <PressableScale
              accessibilityLabel={L('다른 답장 더 보기', 'More replies')}
              accessibilityHint={regenCosts ? L('무료 코칭 1회를 써요', 'Uses 1 free coaching') : undefined}
              accessibilityState={{ disabled: regenerating }}
              feedback="tap"
              onPress={() => onRegenerate()}
              disabled={regenerating}
              style={[styles.again, { backgroundColor: innerFill, opacity: regenerating ? 0.6 : 1 }]}>
              <Ionicons name="refresh" size={15} color={theme.text} />
              <AppText variant="smallStrong">{regenerating ? L('새로 만드는 중…', 'Making new ones…') : L('다른 답장 더 보기', 'More replies')}</AppText>
              {/* 무료 1회를 쓰는 버튼은 누르기 전에 알린다 (「모르는 새 닳았다」 방지) */}
              {regenCosts && !regenerating ? (
                <AppText variant="caption" color="textTertiary">
                  {L('· 1회', '· 1 use')}
                </AppText>
              ) : null}
            </PressableScale>
          ) : (
            <View />
          )}
          {onReport ? (
            <Pressable accessibilityRole="button" accessibilityLabel={L('이 답변 신고하기', 'Report this AI answer')} onPress={reportAnswer} hitSlop={10} style={styles.report}>
              <Ionicons name="flag-outline" size={14} color={theme.textTertiary} />
              <AppText variant="caption" color="textTertiary">
                {L('신고', 'Report')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Detail({ title, lines }: { title: string; lines: string[] }) {
  return (
    <View style={styles.detail}>
      <AppText variant="caption" color="textTertiary" weight="700">
        {title}
      </AppText>
      {lines.map((line, i) => (
        <AppText key={i} variant="small" color="textSecondary">
          · {line}
        </AppText>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // 회색 결과 말풍선 — 테두리·그림자 없이 면 하나. 코치 쪽 첫 모서리만 작게
  card: { borderRadius: 22, borderTopLeftRadius: 6, padding: Spacing.md + 2, gap: Spacing.md, alignSelf: 'stretch' },
  summary: { paddingHorizontal: 2, paddingBottom: 2 },
  block: { gap: Spacing.sm },
  flexShrink: { flexShrink: 1 },
  askRow: { alignSelf: 'flex-start', marginVertical: -Spacing.xs },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 2 },
  nextRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', paddingHorizontal: 2, paddingTop: 2 },
  nextIcon: { marginTop: 1 },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 2 },
  details: { gap: Spacing.md, paddingHorizontal: 2 },
  detail: { gap: 3 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  again: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: Spacing.lg, height: 40, borderRadius: Radius.pill },
  report: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.xs },
});
