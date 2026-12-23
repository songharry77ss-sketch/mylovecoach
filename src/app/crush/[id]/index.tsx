import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { useAiReport } from '@/components/coach/ai-report-sheet';
import { AnalysisCard } from '@/components/coach/analysis-card';
import { ChatEmpty } from '@/components/coach/chat-empty';
import { ChatTitle, HeaderCapsule, ScrollEdge } from '@/components/coach/chat-header';
import { ErrorBubble, UnreadableBubble } from '@/components/coach/chat-notes';
import { SignupNudge, WelcomeCard, WhoCard } from '@/components/coach/chat-tail';
import { CoachLabel } from '@/components/coach/coach-avatar';
import { COMPOSER_FADE, Composer } from '@/components/coach/composer';
import type { UnlockFrom } from '@/components/coach/locked-card';
import { MemoryCard, MemorySheet } from '@/components/coach/memory-sheet';
import { coachPhrases, PendingBubble } from '@/components/coach/pending-bubble';
import { UserBubble } from '@/components/coach/user-bubble';
import { isUnnamedCrush } from '@/components/crush/crush-name';
import { useCelebrate } from '@/components/fx/celebration';
import { DeepCard } from '@/components/report/deep-card';
import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { IconButton } from '@/components/ui/icon-button';
import { useScrolledPast } from '@/components/ui/system-bars';
import { useToast } from '@/components/ui/toast';
import { APP_NAME } from '@/constants/brand';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useCoach, type SendInput } from '@/hooks/use-coach';
import { useDayOffer } from '@/hooks/use-day-offer';
import { useKeyboardVisible } from '@/hooks/use-keyboard';
import { useReportEntry } from '@/hooks/use-report-way';
import { useResumeAfterPaywall } from '@/hooks/use-resume-after-paywall';
import { useSecretWipe } from '@/hooks/use-secret-wipe';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { rememberAuthReturn } from '@/lib/auth-return';
import { currentQuota, isUnlimited, useQuota } from '@/lib/billing/gate';
import { aiStopped } from '@/lib/billing/outage';
import { paywallTarget, RENEW_NOTICE_MS, type PaywallReason } from '@/lib/billing/paywall-route';
import { previewAvailable, previewLock, type PreviewLock } from '@/lib/billing/preview';
import { chatNotice, FIRST_QUIET_MS, isFirstResult, tailCard, WELCOME_MS } from '@/lib/chat-guide';
import { dateLabel, errorText, isSameDay } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { pickImage, type PickedImage } from '@/lib/images';
import { FIRST_FOLLOW_UPS, questionChips } from '@/lib/mind-cards';
import { authAvailable } from '@/lib/supabase';
import type { ChatMessage, EmojiPref, Relationship, Tone } from '@/lib/types';
import { hidesAnything } from '@/lib/veil';
import { isVariationRequest, turnRequestOf, useAppStore, variationTargetOf } from '@/store/app-store';

export default function CrushChat() {
  // compose=1 — 홈의 「상황만 적기」로 들어오면 입력창을 바로 열어 둔다. draft — 입력창에 채워만 두고 보내지 않을 글 (홈 「답이 왔어요?」의 「아직이에요」)
  const { id, pendingImage, pendingWidth, pendingText, compose, draft } = useLocalSearchParams<{ id: string; pendingImage?: string; pendingWidth?: string; pendingText?: string; compose?: string; draft?: string }>();
  const theme = useTheme();
  const router = useRouter();
  const toast = useToast();
  const celebrate = useCelebrate();
  const crush = useAppStore((s) => (id ? s.crushes[id] : undefined));
  const messages = useAppStore((s) => (id ? s.messages[id] : undefined)) ?? EMPTY;
  const user = useAppStore((s) => s.user);
  const member = useAppStore((s) => s.member);
  const aiTrouble = useAppStore((s) => s.aiTrouble);
  const used = useAppStore((s) => s.usage.total);
  const signupNudgeDismissedAt = useAppStore((s) => s.signupNudgeDismissedAt);
  const selectReply = useAppStore((s) => s.selectReply);
  const removeMessage = useAppStore((s) => s.removeMessage);
  const updateCrush = useAppStore((s) => s.updateCrush);
  const openPreview = useAppStore((s) => s.openPreview);
  const openPreviews = useAppStore((s) => s.openPreviews);
  const dismissSignupNudge = useAppStore((s) => s.dismissSignupNudge);
  const { send, sending } = useCoach();
  const quota = useQuota();
  const dayOffer = useDayOffer();
  // 결과서를 살 수 없는 스토어에서는 그리로 가는 버튼도 두지 않는다
  const reportEntry = useReportEntry(id ?? '');
  // 무료 횟수가 없어 막힌 요청 — 결제·가입으로 횟수가 생기면 한 번 이어서 보낸다
  const resume = useResumeAfterPaywall('coach');
  // 막힌 「다시 시도」를 이어 갈 때 그때의 화면이 아니라 최신 함수를 부르려고 둔다
  const latest = useRef<{ retry?: (failed: ChatMessage) => void }>({});
  const [composerFill, setComposerFill] = useState<{ text: string; key: number } | null>(() => (draft ? { text: Array.from(draft).slice(0, DRAFT_MAX).join(''), key: 0 } : null));

  const [tone, setTone] = useState<Tone>(user?.defaultTone ?? 'natural');
  const [emoji, setEmoji] = useState<EmojiPref>(user?.emoji ?? 'auto');
  const [toneChosen, setToneChosen] = useState(false);
  const [emojiChosen, setEmojiChosen] = useState(false);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [questionSeed, setQuestionSeed] = useState(0);
  // 「누구랑 한 대화예요?」에서 방금 고른 관계 — 고른 뒤에도 카드가 남아 이름까지 이어 물을 수 있게
  const [whoPicked, setWhoPicked] = useState<Relationship | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const rootRef = useRef<View>(null);
  const autoSent = useRef(false);
  const keyboardVisible = useKeyboardVisible();
  const focused = useIsFocused();
  const { height } = useWindowDimensions();
  // 목록을 올리면 머리말(과 기억 띠) 아래에 가는 선이 생긴다 — 메시지가 그 밑으로 들어가는 느낌
  const { scrolled, onScroll } = useScrolledPast(4);
  const secret = Boolean(crush?.secret);
  useSecretWipe(id, secret);
  // 코치가 기억하는 이야기 — 처음 생기면 작게 알려 주고, 카드를 누르면 시트로 본다
  const memoryCount = secret ? 0 : (crush?.memory?.facts.length ?? 0);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const memoryBefore = useRef<number | null>(null);
  useEffect(() => {
    const before = memoryBefore.current;
    memoryBefore.current = memoryCount;
    if (before === 0 && memoryCount > 0) toast.show(L(`코치가 이 대화를 기억해 뒀어요. 다음 답장부터 이어서 써요`, 'Saved to memory. I’ll build on it in your next replies.'), 'success');
  }, [memoryCount, toast]);
  // AI 답변 신고 시트는 이 화면에 하나만 둔다 — 결과 카드마다 두면 목록이 위쪽 카드를 내렸다 다시 그릴 때 열린 시트가 사라질 수 있다
  const report = useAiReport();

  // 키보드가 얼마나 가리는지 계산하려면 대화 영역이 화면 위에서 얼마나 내려와 있는지(헤더+상태바)를 알아야 한다.
  // expo-router 57 에는 헤더 높이 훅이 없어서 직접 재어 쓴다.
  const [headerOffset, setHeaderOffset] = useState(0);
  const measureHeader = useCallback(() => {
    rootRef.current?.measureInWindow?.((_x, y) => {
      if (typeof y === 'number' && Number.isFinite(y)) setHeaderOffset(y);
    });
  }, []);

  // 첫 프레임에서는 위치가 0 으로 잡히기도 하고, 키보드가 다시 올라올 때 헤더 높이가 달라질 수도 있어
  // 마운트 직후와 키보드가 올라오는 시점에 한 번씩 더 잰다
  useEffect(() => {
    const t = setTimeout(measureHeader, 250);
    return () => clearTimeout(t);
  }, [measureHeader, keyboardVisible]);

  // ── 지금 이 방의 상태 ─────────────────────────────
  const now = Date.now();
  const guest = authAvailable && member == null;
  // AI 답이 멈춰 있는 동안에는 값을 적지 않는다 — 못 쓰는 이용권을 팔지 않게 (lib/billing/outage)
  const stopped = aiStopped(aiTrouble, now);
  const price = stopped ? null : (dayOffer?.price ?? null);
  // 웹 비회원은 답장 첫 버전만 보여 주고 나머지는 가린다 — 가입(카카오·Google 1초)하면 바로 보이고 무료 3회도 더 받는다.
  // 앱(iOS·Android)의 무료 답은 가리지 않는다 (가입을 강요하지 않는 스토어 정책). 비밀 상담·무제한 이용자도 가리지 않는다
  const webGuest = Platform.OS === 'web' && guest && !secret && !isUnlimited(quota);
  /** 이 답에서 가릴 것 — 가릴 것이 없으면 null */
  const hideOf = (m: ChatMessage): PreviewLock | null => {
    if (!m.analysis) return null;
    if (webGuest) return m.analysis.replies.length > 1 && !m.analysis.refusal ? { replies: m.analysis.replies.map((_, i) => i).slice(1), score: false, advice: false } : null;
    return previewHide(m);
  };
  // 읽지 못한 캡처는 답으로 치지 않는다
  const answers = messages.filter((m) => m.analysis && m.analysis.readable !== false);
  const lastAnswer = answers[answers.length - 1] as ChatMessage | undefined;
  const lastHide = lastAnswer ? hideOf(lastAnswer) : null;
  const refusal = lastAnswer?.analysis?.refusal === true;

  // 이용자의 첫 결과가 막 도착한 순간 — 「무료를 다 썼어요」·가입 카드로 「이제 끝」이라고 말하지 않고 이어 물을 말만 둔다.
  // 답장을 복사했거나, 결과를 끝까지 내렸거나, 20초가 지나면 그때 보인다. 다시 들어온 방의 옛 결과에는 해당하지 않는다
  const first = !refusal && isFirstResult(answers.length, used) && Boolean(lastAnswer?.analysis?.replies.length);
  const [awaited, setAwaited] = useState<string | null>(null);
  const [firstSeen, setFirstSeen] = useState(false);
  const quiet = first && !firstSeen && lastAnswer?.id === awaited;
  const dragged = useRef(false);
  useEffect(() => {
    if (!quiet) return;
    dragged.current = false;
    const t = setTimeout(() => setFirstSeen(true), FIRST_QUIET_MS);
    return () => clearTimeout(t);
  }, [quiet]);
  const onListScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    onScroll(e);
    // 도착할 때 저절로 움직인 스크롤은 세지 않는다
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    if (quiet && dragged.current && contentOffset.y + layoutMeasurement.height > contentSize.height - Spacing.xl) setFirstSeen(true);
  };
  /** 지금 보내면 막히는지 — 횟수도 오늘의 미리보기도 없다 */
  const blocked = quota.remaining <= 0 && !previewAvailable();
  const unnamed = isUnnamedCrush(crush?.name);
  // 앱이 처음 만든 상대 그대로 — 이름도 관계도 아직 모른다
  const stranger = !secret && unnamed && !crush?.mbti && crush?.relationship === 'talking' && !crush.relationshipSet;

  const tail = tailCard({
    authAvailable,
    isMember: member != null,
    secret,
    analyzed: answers.length,
    sending,
    dismissedAt: signupNudgeDismissedAt,
    platform: Platform.OS,
    now,
    locked: lastHide != null,
    refusal,
    joinedAt: member?.joinedAt ?? null,
    bonus: quota.bonus ?? 0,
    lastAnswerAt: lastAnswer?.createdAt ?? null,
    stranger: stranger || (unnamed && whoPicked != null),
    quiet,
  });
  const showSignupNudge = tail === 'signup';
  useEffect(() => {
    if (showSignupNudge) track('signup_nudge', { action: 'view' });
  }, [showSignupNudge]);

  // 결과에 이어 물을 한마디를 앞에 둔 질문 칩 — 섞기를 누르면 무작위 질문만 바뀐다
  const temperature = lastAnswer?.analysis?.temperature;
  const name = crush && !secret && !unnamed ? crush.name : null;
  const questions = useMemo(() => (first ? FIRST_FOLLOW_UPS : questionChips({ name, temperature, refusal, seed: questionSeed + (id?.length ?? 0) })), [first, name, temperature, refusal, questionSeed, id]);

  const openPaywall = useCallback((reason: PaywallReason) => router.push(paywallTarget(reason)), [router]);
  // 안내가 바뀌는 순간(체험·이용권이 끝나 갈 때와 끝날 때, 가입하고 5분 뒤)에 한 번 다시 그린다 — 매초 다시 그리지 않게
  const [, redraw] = useState(0);
  const markIntro = quota.kind === 'intro' ? (quota.until ?? 0) : 0;
  const markPass = quota.kind === 'pass' ? (quota.until ?? 0) : 0;
  const markWelcome = tail === 'welcome' ? (member?.joinedAt ?? 0) + WELCOME_MS : 0;
  useEffect(() => {
    const at = Date.now();
    const marks = [markIntro, markPass - RENEW_NOTICE_MS, markPass, markWelcome].filter((t) => t > at);
    if (!marks.length) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(...marks) - at + 50);
    return () => clearTimeout(t);
  }, [markIntro, markPass, markWelcome]);
  const fillComposer = useCallback((text: string) => setComposerFill((f) => ({ text, key: (f?.key ?? 0) + 1 })), []);

  // 무제한이 되면(이용권을 샀거나 쓰는 중) 이 방에 가려 둔 답을 모두 연다 — 이용권이 끝난 뒤에도 다시 가려지지 않는다
  const unlimited = quota.enforced && isUnlimited(quota);
  useEffect(() => {
    if (unlimited && id) openPreviews(id);
  }, [unlimited, id, openPreviews]);

  // ── 보내기 ──────────────────────────────────────
  // 결제 화면을 조금 뒤에 띄울 때 쓴다 — 하나만 기다린다
  const paywallTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const later = useCallback((ms: number, run: () => void) => {
    if (paywallTimer.current) clearTimeout(paywallTimer.current);
    paywallTimer.current = setTimeout(run, ms);
  }, []);
  useEffect(
    () => () => {
      if (paywallTimer.current) clearTimeout(paywallTimer.current);
    },
    [],
  );
  const here = useRef({ focused: true, typing: false });
  useEffect(() => {
    here.current = { focused, typing: keyboardVisible };
  }, [focused, keyboardVisible]);

  /** 보낸다. 잠긴 답이 왔으면 카드를 잠깐 보여 준 뒤 결제 시트를 한 번만 저절로 올린다 — 그 사이 화면을 떠났거나, 글을 쓰는 중이거나, 이미 열었으면 올리지 않는다 */
  const deliver = useCallback(
    async (input: SendInput) => {
      const result = await send(input);
      if (result !== 'preview') return result;
      const list = () => useAppStore.getState().messages[input.crushId] ?? EMPTY;
      const answer = list().at(-1);
      later(AUTO_SHEET_MS, () => {
        const locked = list().find((m) => m.id === answer?.id && previewHide(m));
        if (locked && here.current.focused && !here.current.typing && AppState.currentState !== 'background') router.push(sheetFor(list(), locked));
      });
      return result;
    },
    [send, later, router],
  );

  /**
   * 막혔던 요청을 결제 화면에 다녀온 뒤 이어 보낸다. 입력창에 살려 둔 글·캡처는 이때 비운다.
   * 그래도 막히면(횟수가 다시 없음) 입력창에 되돌려 두고 결제 화면을 다시 띄운다.
   */
  const resumeSend = useCallback(
    (input: SendInput, fromComposer: boolean) => {
      if (fromComposer) {
        setImage(null);
        fillComposer('');
      }
      deliver(input).then((result) => {
        if (result !== 'blocked') return;
        if (fromComposer) {
          setImage(input.image);
          fillComposer(input.text);
        }
        openPaywall('quota');
      });
    },
    [deliver, fillComposer, openPaywall],
  );

  /** 막힌 순간: 캡처·글을 입력창에 살려 두고, 결제·가입 뒤 이어서 보내도록 기억한 다음 결제 화면을 띄운다 */
  const blockedSend = useCallback(
    (input: SendInput, reason: 'quota' | 'regenerate', fromComposer: boolean, restore: boolean, delayMs = 0) => {
      haptic.warning();
      if (restore && fromComposer) {
        if (input.image) setImage(input.image);
        if (input.text) fillComposer(input.text);
      }
      resume.remember(() => resumeSend(input, fromComposer));
      // 채팅방에 막 들어온 순간(빠른 코칭 모달에서 바뀌는 중)에는 조금 뒤에 띄운다 — 화면 전환 중 모달이 무시되지 않게
      if (delayMs > 0) later(delayMs, () => openPaywall(reason));
      else openPaywall(reason);
    },
    [fillComposer, resume, resumeSend, openPaywall, later],
  );

  // 첫 화면·빠른 코칭에서 고른 캡처(또는 붙여 넣은 글)는 채팅방에 들어오자마자 자동으로 보낸다.
  // 무료 횟수가 없으면 보내지 않고 캡처·글을 입력창에 살려 둔 채 결제 화면을 띄운다 (예전에는 아무 안내 없이 캡처가 사라졌다)
  useEffect(() => {
    if (autoSent.current || !crush || (!pendingImage && !pendingText)) return;
    autoSent.current = true;
    const input: SendInput = { crushId: crush.id, image: pendingImage ? { uri: pendingImage, width: Number(pendingWidth) || 0, height: 0 } : null, text: pendingText ?? '', tone, emoji };
    router.setParams({ pendingImage: undefined, pendingWidth: undefined, pendingText: undefined });
    if (currentQuota().remaining <= 0 && !previewAvailable()) {
      blockedSend(input, 'quota', true, true, AUTO_PAYWALL_DELAY_MS);
      return;
    }
    deliver(input).then((result) => result === 'blocked' && blockedSend(input, 'quota', true, true, AUTO_PAYWALL_DELAY_MS));
  }, [crush, pendingImage, pendingWidth, pendingText, deliver, tone, emoji, router, blockedSend]);
  // 채워 둔 글은 한 번만 — 화면이 다시 만들어져도 지운 글이 되살아나지 않게
  useEffect(() => {
    if (draft) router.setParams({ draft: undefined });
  }, [draft, router]);

  // 결과가 도착했을 때·채팅방에 다시 들어왔을 때는 맨 아래가 아니라 **마지막 결과의 첫머리**에서 멈춘다 (답이 화면 위쪽 밖으로 밀려나지 않게).
  // 글로 짧게 물은 답이면 내 질문부터 보이게 — 무엇에 대한 답인지 한눈에. 기다리는 중·글을 쓰는 중(키보드)에는 맨 아래로.
  // 화면이 짧은 기기의 잠긴 답은 답부터 — 여는 버튼과 값이 입력창 뒤로 숨지 않게
  const last = messages[messages.length - 1];
  const lastIsResult = Boolean(last?.role === 'coach' && !last.pending && last.analysis);
  const asked = messages[messages.length - 2];
  const fromQuestion = lastIsResult && asked?.role === 'user' && !asked.imageUri && (asked.text?.length ?? 0) <= SHORT_QUESTION && !(lastHide && height < SHORT_SCREEN);
  useEffect(() => {
    const t = setTimeout(() => {
      if (lastIsResult && !keyboardVisible) listRef.current?.scrollToIndex({ index: messages.length - (fromQuestion ? 2 : 1), viewPosition: 0, viewOffset: Spacing.sm, animated: true });
      else listRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(t);
  }, [messages.length, keyboardVisible, lastIsResult, fromQuestion]);

  // 결과가 도착하는 순간 「톡톡」 진동
  const lastPending = last?.pending;
  const lastId = last?.id;
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !lastPending) haptic.arrive();
    wasPending.current = Boolean(lastPending);
    if (lastPending && lastId) setAwaited(lastId);
  }, [lastPending, lastId]);

  if (!crush) {
    return (
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ title: '' }} />
        <EmptyState emoji="🫥" title={L('채팅방을 찾을 수 없어요', 'Chat not found')} actionTitle={L('홈으로', 'Go home')} onAction={() => router.dismissTo?.('/(tabs)')} />
      </View>
    );
  }

  const editCrush = () => router.push({ pathname: '/crush/[id]/edit', params: { id: crush.id } });
  const choice = { tone, emoji, toneChosen, emojiChosen };

  /** 캡처를 고른다. 취소했거나 불러오지 못했으면 null */
  const chooseImage = async (): Promise<PickedImage | null> => {
    try {
      const picked = await pickImage('screenshot');
      if (picked) haptic.select();
      return picked;
    } catch (e) {
      toast.show(errorText(e, '사진을 불러오지 못했어요.', 'Couldn’t load the photo.'), 'error');
      return null;
    }
  };

  /**
   * 무료 횟수를 다 썼으면 보내지 않고 결제 화면을 띄운다 (입력한 내용은 그대로 남김).
   * 결제·가입으로 횟수가 생기면 그 요청을 한 번 이어서 보낸다. 횟수는 이 순간 값으로 본다 (이어 보낼 때 예전 화면 값으로 다시 막히지 않게)
   */
  const guardedSend = (input: SendInput, reason: 'quota' | 'regenerate' = 'quota', fromComposer = false): boolean => {
    // 무료를 다 썼어도 하루 세 번은 미리보기로 보낸다 (lib/billing/preview) — 답은 만들어 주고 가장 좋은 것을 잠근다
    if (currentQuota().remaining <= 0 && !previewAvailable()) {
      blockedSend(input, reason, fromComposer, false);
      return false;
    }
    resume.forget();
    setWhoPicked(null);
    // 확인과 보내기 사이에 횟수가 사라졌으면(다른 화면에서 씀) 입력창에 되돌려 둔다
    deliver(input).then((result) => result === 'blocked' && blockedSend(input, reason, fromComposer, true));
    return true;
  };

  const submit = (text: string) => {
    if (!guardedSend({ crushId: crush.id, image, text, ...choice }, 'quota', true)) return false;
    setImage(null);
  };

  const ask = (text: string) => guardedSend({ crushId: crush.id, image: null, text, tone, emoji });

  /** 캡처를 고르면 바로 분석을 보낸다 (입력창의 사진 버튼은 첨부만). 다시 올릴 때는 그때 적었던 글을 같이 싣는다. 막히면 입력창에 붙여 둔다 */
  const captureAndSend = async (text = '') => {
    const picked = await chooseImage();
    if (picked && !guardedSend({ crushId: crush.id, image: picked, text, ...choice }, 'quota', true)) setImage(picked);
  };

  const retry = (failed: ChatMessage) => {
    // 실패한 코치 메시지 직전의 사용자 메시지를 다시 보냄
    const idx = messages.findIndex((m) => m.id === failed.id);
    const prev = idx > 0 ? messages[idx - 1] : undefined;
    if (!prev || prev.role !== 'user') return;
    if (currentQuota().remaining <= 0 && !previewAvailable()) {
      haptic.warning();
      resume.remember(() => latest.current.retry?.(failed));
      return openPaywall('quota');
    }
    // 실패한 게 「다른 답장 더 보기」였으면 같은 카드의 다른 답장을 다시 요청한다 (빈 요청으로 첫 메시지 추천을 받지 않게)
    if (isVariationRequest(prev)) {
      const target = variationTargetOf(messages, prev);
      removeMessage(crush.id, failed.id);
      removeMessage(crush.id, prev.id);
      if (target) regenerate(target);
      return;
    }
    removeMessage(crush.id, failed.id);
    removeMessage(crush.id, prev.id);
    guardedSend({
      crushId: crush.id,
      image: prev.imageUri ? { uri: prev.imageUri, width: 0, height: 0 } : null,
      text: prev.text?.startsWith('🔄') ? '' : (prev.text ?? ''),
      tone: prev.tone ?? tone,
      emoji: prev.emoji ?? emoji,
      toneChosen: prev.toneChosen,
      emojiChosen: prev.emojiChosen,
    });
  };
  latest.current.retry = retry;

  const regenerate = (coachMessage: ChatMessage) => {
    // 이 카드를 만든 요청(같은 턴의 사용자 메시지) — 예전에는 캡처가 나올 때까지 계속 거슬러 올라가,
    // 글만 주고받은 채팅방에서는 맨 처음 질문을 기준으로 삼았다
    const prev = turnRequestOf(messages, coachMessage.id);
    guardedSend(
      {
        crushId: crush.id,
        image: prev?.imageUri ? { uri: prev.imageUri, width: 0, height: 0 } : null,
        text: prev?.text && !prev.text.startsWith('🔄') ? prev.text : '',
        ...choice,
        variationOf: coachMessage.id,
      },
      'regenerate',
    );
  };

  /** 잠긴 답을 연다 — 횟수가 있으면 바로, 없으면 가입·결제로. 웹 비회원은 가입하면 모두 보인다 */
  const openAnswer = (item: ChatMessage, from: UnlockFrom) => {
    track('lock_tap', { from, guest });
    if (webGuest) {
      // 웹 가입은 페이지를 떠났다 돌아오므로, 돌아올 채팅방을 적어 둔다
      rememberAuthReturn(`/crush/${crush.id}`);
      return router.push({ pathname: '/signup', params: { from: 'replies' } });
    }
    if (openPreview(crush.id, item.id)) return haptic.success();
    router.push(sheetFor(messages, item, from === 'price'));
  };

  const wipeNow = () => {
    const run = () => {
      haptic.heavy();
      router.back();
    };
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(L('비밀 상담 기록을 지금 지우고 나갈까요?', 'Erase this private chat and leave now?'))) run();
      return;
    }
    Alert.alert(L('흔적 지우기', 'Erase chat'), L('이 비밀 상담의 대화와 캡처를 지금 지우고 나갈까요?', 'Erase this private chat’s messages and screenshots and leave now?'), [
      { text: L('취소', 'Cancel'), style: 'cancel' },
      { text: L('지우고 나가기', 'Erase & leave'), style: 'destructive', onPress: run },
    ]);
  };

  const guide = chatNotice({
    quota,
    now,
    locked: lastHide?.score ? (lastHide.replies.length ? 'reply' : 'advice') : null,
    refusal,
    guest,
    answered: answers.length > 0,
    price,
    stopped,
    renewMs: RENEW_NOTICE_MS,
    quiet,
  });
  const onNotice = () => {
    if (guide?.action === 'open' && lastAnswer) openAnswer(lastAnswer, 'bar');
    else openPaywall(guide?.action === 'renew' ? 'renew' : 'banner');
  };

  /** 코치 쪽 말풍선 하나 — 기다리는 중 · 실패 · 못 읽은 캡처 · 결과 */
  const renderCoach = (item: ChatMessage, prev: ChatMessage | undefined) => {
    if (item.pending) return <PendingBubble phrases={coachPhrases({ capture: Boolean(prev?.imageUri), memory: memoryCount > 0 })} imageUri={prev?.imageUri} />;
    const wrote = prev?.role === 'user' && !isVariationRequest(prev) ? prev.text : '';
    if (item.error) return <ErrorBubble message={item.error} code={item.text} onRetry={() => retry(item)} onUpload={() => captureAndSend(wrote)} onSettings={() => router.push('/settings/api-key')} />;
    if (!item.analysis) return null;
    if (item.analysis.readable === false) return <UnreadableBubble counted={quota.enforced && !unlimited} onUpload={() => captureAndSend(wrote)} />;
    const hide = hideOf(item);
    return (
      <AnalysisCard
        analysis={item.analysis}
        heat={item.heat}
        // 가장 최근 결과만 처음 볼 때 숫자가 세어 올라가는 연출을 보여 준다
        revealKey={item.id === lastAnswer?.id && now - item.createdAt < 5 * 60 * 1000 ? item.id : undefined}
        partnerName={secret ? undefined : crush.name}
        selectedReplyIndex={item.selectedReplyIndex}
        onSelectReply={(i) => {
          selectReply(crush.id, item.id, i);
          setFirstSeen(true);
        }}
        // 거절당한 대화에서는 받을 횟수가 있을 때만 — 없으면 누르는 순간 결제로 가는 버튼이 된다
        onRegenerate={item.analysis.replies.length && !(item.analysis.refusal && blocked) ? () => regenerate(item) : undefined}
        regenerating={sending}
        // 비밀 상담이면 신고하면 이 답변은 저장된다고 시트가 먼저 알린다
        onReport={report.available ? (content) => report.open({ mode: 'coach', content, secret }) : undefined}
        lock={
          hide && {
            id: item.id,
            hide,
            way: webGuest ? 'signup' : quota.remaining > 0 ? 'free' : guest ? 'signup' : 'pass',
            guest,
            left: quota.remaining,
            credits: quota.kind === 'credits',
            price,
            onOpen: (from) => openAnswer(item, from),
          }
        }
      />
    );
  };

  const renderItem = ({ item, index }: { item: ChatMessage; index: number }) => {
    const prev = messages[index - 1] as ChatMessage | undefined;
    return (
      <View style={styles.item}>
        {!prev || !isSameDay(prev.createdAt, item.createdAt) ? (
          <View style={[styles.datePill, { backgroundColor: theme.surface }]}>
            <AppText variant="caption" color="textSecondary">
              {dateLabel(item.createdAt)}
            </AppText>
          </View>
        ) : null}
        {item.role === 'user' ? (
          <UserBubble message={item} onPressImage={setViewer} />
        ) : (
          <Animated.View entering={FadeInUp.springify().damping(16)} style={styles.coachCol}>
            <CoachLabel secret={secret} />
            {renderCoach(item, prev)}
          </Animated.View>
        )}
        {/* 속마음 결과서 — 가장 최근 답 바로 아래. 잠긴 답에는 두지 않는다 (한 화면에서 권하는 것은 하나) */}
        {item.id === lastAnswer?.id && !lastHide && !quiet ? <DeepCard crushId={crush.id} /> : null}
      </View>
    );
  };

  return (
    <View ref={rootRef} onLayout={measureHeader} style={[styles.root, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          headerTitle: () => <ChatTitle crush={crush} stranger={stranger} onPress={editCrush} />,
          // 오른쪽 버튼은 탭 바처럼 작은 유리 캡슐 하나에 묶는다
          headerRight: () =>
            secret ? (
              <HeaderCapsule>
                <IconButton name="trash-outline" size={20} accessibilityLabel={L('흔적 지우고 나가기', 'Erase & leave')} onPress={wipeNow} />
              </HeaderCapsule>
            ) : (
              <HeaderCapsule>
                {reportEntry ? <IconButton name="analytics-outline" size={20} accessibilityLabel={L('속마음 결과서', 'Deep report')} onPress={() => router.push({ pathname: '/crush/[id]/report', params: { id: crush.id } })} /> : null}
                <IconButton name="ellipsis-horizontal" size={20} accessibilityLabel={L('상대 정보', 'Their info')} onPress={editCrush} />
              </HeaderCapsule>
            ),
        }}
      />

      {secret ? (
        <View style={[styles.secretBanner, { backgroundColor: theme.surface }]}>
          <Ionicons name="eye-off-outline" size={14} color={theme.textSecondary} />
          <AppText variant="caption" color="textSecondary" style={styles.flexShrink}>
            {L(
              `비밀 상담은 기기에 저장되지 않고 ${APP_NAME}도 기억하지 않아요. 이 화면을 나가면 대화와 캡처가 모두 지워져요.`,
              'Private chats aren’t saved on your device, and your coach won’t remember them. Everything is erased when you leave.',
            )}
          </AppText>
        </View>
      ) : memoryCount >= MEMORY_BAND ? (
        <MemoryCard count={memoryCount} onPress={() => setMemoryOpen(true)} />
      ) : null}

      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={headerOffset}>
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onScroll={onListScroll}
          onScrollBeginDrag={() => {
            dragged.current = true;
          }}
          scrollEventThrottle={32}
          // 아직 그리지 않은 줄로 가려 하면 — 대략 그 자리로 먼저 간 뒤 다시 맞춘다
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
            setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0, viewOffset: Spacing.sm, animated: true }), 120);
          }}
          ListEmptyComponent={<ChatEmpty name={crush.name} secret={secret} sending={sending} onCapture={() => captureAndSend()} onAsk={ask} />}
          ListFooterComponent={
            tail === 'signup' ? (
              <SignupNudge
                onDone={(result) => {
                  track('signup_nudge', { action: 'done', bonus: result.bonus });
                  haptic.celebrate();
                  celebrate({ kind: 'sparkles', count: 22, haptic: false });
                  // 보너스를 받았으면 이 자리에 「무료 3회가 생겼어요」 카드가 뜬다
                  if (!result.bonus) toast.show(L('로그인했어요.', 'Signed in.'), 'success');
                }}
                onLater={() => {
                  track('signup_nudge', { action: 'dismiss' });
                  dismissSignupNudge(Date.now());
                }}
              />
            ) : tail === 'welcome' && lastAnswer ? (
              <WelcomeCard bonus={quota.bonus ?? 0} onMore={lastAnswer.analysis?.replies.length ? () => regenerate(lastAnswer) : undefined} onUpload={() => captureAndSend()} />
            ) : tail === 'who' ? (
              <WhoCard
                picked={whoPicked}
                onPick={(relationship) => {
                  setWhoPicked(relationship);
                  updateCrush(crush.id, { relationship, relationshipSet: true });
                }}
                onName={editCrush}
              />
            ) : null
          }
        />
        <ScrollEdge visible={scrolled} />

        <Composer
          tone={tone}
          onToneChange={(value) => {
            setTone(value);
            setToneChosen(true);
          }}
          emoji={emoji}
          onEmojiChange={(value) => {
            setEmoji(value);
            setEmojiChosen(true);
          }}
          image={image}
          onPickImage={async () => {
            // 막힌 뒤 캡처를 바꾸거나 지우면 예전 요청은 이어 보내지 않는다
            resume.forget();
            const picked = await chooseImage();
            if (picked) setImage(picked);
          }}
          onClearImage={() => {
            resume.forget();
            setImage(null);
          }}
          onSend={submit}
          sending={sending}
          notice={guide && { ...guide, onAction: guide.action ? onNotice : undefined }}
          questions={messages.length ? questions : undefined}
          onQuestion={ask}
          onShuffleQuestions={first ? undefined : () => setQuestionSeed((v) => v + 1)}
          fill={composerFill}
          onEdit={resume.forget}
          autoFocus={compose === '1'}
        />
      </KeyboardAvoidingView>

      <Modal visible={Boolean(viewer)} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
        <Pressable style={styles.viewer} onPress={() => setViewer(null)} accessibilityLabel={L('닫기', 'Close')}>
          {viewer ? <Image source={{ uri: viewer }} style={styles.viewerImage} contentFit="contain" /> : null}
          <View style={styles.viewerClose}>
            <Ionicons name="close" size={28} color="#fff" />
          </View>
        </Pressable>
      </Modal>
      {!secret ? <MemorySheet crushId={crush.id} partnerName={crush.name} visible={memoryOpen} onClose={() => setMemoryOpen(false)} /> : null}
      {report.sheet}
    </View>
  );
}

/** 미리보기로 받은 답에서 가릴 것 — 거절·못 읽은 캡처이거나 이미 열었거나 가릴 것이 없으면 null */
function previewHide({ analysis, preview }: ChatMessage): PreviewLock | null {
  const hide = analysis ? previewLock(analysis, preview) : null;
  return analysis && hide && hidesAnything(analysis, hide) ? hide : null;
}

/** 잠긴 답을 여는 결제 시트 — 「다른 답장 더 보기」로 받은 답이면 시트도 그렇게 말한다 (「새 답장 3개를 더 골라 뒀어요」). buy: 가입을 권하지 않고 바로 값으로 */
function sheetFor(messages: ChatMessage[], item: ChatMessage, buy = false) {
  const prev = messages[messages.findIndex((m) => m.id === item.id) - 1];
  return paywallTarget(prev && isVariationRequest(prev) ? 'regenerate' : 'unlock', { crushId: item.crushId, messageId: item.id, ...(buy ? { buy: '1' as const } : {}) });
}

const EMPTY: ChatMessage[] = [];
/** 자동 보내기가 막혔을 때 결제 화면을 띄우기까지 기다리는 시간 (화면 전환이 끝나도록) */
const AUTO_PAYWALL_DELAY_MS = 450;
/** 잠긴 답이 도착한 뒤 결제 시트를 저절로 올리기까지 — 카드가 다 그려지고 1초쯤 볼 수 있게 */
const AUTO_SHEET_MS = 1300;
/** 밖에서 채워 주는 글의 최대 길이 */
const DRAFT_MAX = 200;
/** 이 글자 수까지의 질문은 답과 함께 한 화면에 둔다 */
const SHORT_QUESTION = 60;
/** 이보다 짧은 화면(360×800 갤럭시·아이폰 SE·미니)에서는 질문과 잠긴 카드가 한 화면에 다 들어가지 않는다 */
const SHORT_SCREEN = 830;
/** 기억이 이만큼 쌓이면 머리말 아래에 띠를 둔다 — 그 전에는 첫 답이 화면을 더 넓게 쓰게 하고, 기억은 상대 정보에서 본다 */
const MEMORY_BAND = 3;

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  // 아래 여백은 입력창 위 흐림(COMPOSER_FADE)보다 넉넉히 — 마지막 메시지가 흐림에 덮인 채로 멈추지 않게
  list: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: COMPOSER_FADE + Spacing.sm, gap: Spacing.xl, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', flexGrow: 1 },
  item: { gap: Spacing.md },
  datePill: { alignSelf: 'center', paddingHorizontal: Spacing.md, paddingVertical: 4, borderRadius: Radius.pill },
  coachCol: { gap: Spacing.sm },
  secretBanner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '85%' },
  viewerClose: { position: 'absolute', top: 56, right: 20 },
});
