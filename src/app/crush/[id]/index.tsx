import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { SignupCard } from '@/components/auth/signup-card';
import { GradientButton } from '@/components/brand/brand';
import { useAiReport } from '@/components/coach/ai-report-sheet';
import { AnalysisCard } from '@/components/coach/analysis-card';
import { CoachLabel } from '@/components/coach/coach-avatar';
import { COMPOSER_FADE, Composer } from '@/components/coach/composer';
import { MemoryCard, MemorySheet } from '@/components/coach/memory-sheet';
import { useCelebrate } from '@/components/fx/celebration';
import { COACH_PHRASES, PendingBubble } from '@/components/coach/pending-bubble';
import { UserBubble } from '@/components/coach/user-bubble';
import { crushDisplayName, isUnnamedCrush } from '@/components/crush/crush-name';
import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { GlassSurface, liquidGlass } from '@/components/ui/glass-surface';
import { IconButton } from '@/components/ui/icon-button';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useScrolledPast } from '@/components/ui/system-bars';
import { useToast } from '@/components/ui/toast';
import { APP_NAME } from '@/constants/brand';
import { Brand, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useCoach, type SendInput } from '@/hooks/use-coach';
import { useKeyboardVisible } from '@/hooks/use-keyboard';
import { onSalePrice, usePlanProducts } from '@/hooks/use-plan-products';
import { useResumeAfterPaywall } from '@/hooks/use-resume-after-paywall';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { rememberAuthReturn } from '@/lib/auth-return';
import { currentQuota, isUnlimited, useQuota } from '@/lib/billing/gate';
import { paywallTarget, RENEW_NOTICE_MS } from '@/lib/billing/paywall-route';
import { previewAvailable, previewLock } from '@/lib/billing/preview';
import { SIGNUP_BONUS } from '@/lib/billing/plans';
import { quotaLabel } from '@/lib/billing/quota';
import { dateLabel, errorText, isSameDay } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { isEn, L } from '@/lib/i18n';
import { clearImageCaches, deleteImageQuietly, pickImage, type PickedImage } from '@/lib/images';
import { relationshipLabel } from '@/lib/labels';
import { drawChatQuestions } from '@/lib/mind-cards';
import { shouldShowSignupNudge } from '@/lib/signup-nudge';
import { authAvailable } from '@/lib/supabase';
import type { ChatMessage, EmojiPref, Tone } from '@/lib/types';
import { isVariationRequest, turnRequestOf, useAppStore, variationTargetOf } from '@/store/app-store';

export default function CrushChat() {
  // compose=1 — 홈의 「상황만 적기」로 들어오면 입력창을 바로 열어 둔다
  const { id, pendingImage, pendingWidth, pendingText, compose } = useLocalSearchParams<{ id: string; pendingImage?: string; pendingWidth?: string; pendingText?: string; compose?: string }>();
  const theme = useTheme();
  const router = useRouter();
  const toast = useToast();
  const crush = useAppStore((s) => (id ? s.crushes[id] : undefined));
  const messages = useAppStore((s) => (id ? s.messages[id] : undefined)) ?? EMPTY;
  const user = useAppStore((s) => s.user);
  const selectReply = useAppStore((s) => s.selectReply);
  const removeMessage = useAppStore((s) => s.removeMessage);
  const openPreview = useAppStore((s) => s.openPreview);
  const openPreviews = useAppStore((s) => s.openPreviews);
  const freeUsed = useAppStore((s) => s.usage.total);
  const isMember = useAppStore((s) => s.member != null);
  const upsellDismissed = useAppStore((s) => s.upsellDismissed);
  const signupNudgeDismissedAt = useAppStore((s) => s.signupNudgeDismissedAt);
  const dismissSignupNudge = useAppStore((s) => s.dismissSignupNudge);
  const celebrate = useCelebrate();
  const dismissUpsell = useAppStore((s) => s.dismissUpsell);
  const { send, sending } = useCoach();
  const quota = useQuota();
  const hasDayPass = onSalePrice(usePlanProducts(), 'day') != null;
  // 무료 횟수가 없어 막힌 요청 — 결제·가입으로 횟수가 생기면 한 번 이어서 보낸다
  const resume = useResumeAfterPaywall('coach');
  // 막힌 「다시 시도」를 이어 갈 때 그때의 화면이 아니라 최신 함수를 부르려고 둔다
  const latest = useRef<{ retry?: (failed: ChatMessage) => void }>({});
  const [composerFill, setComposerFill] = useState<{ text: string; key: number } | null>(null);

  const [tone, setTone] = useState<Tone>(user?.defaultTone ?? 'natural');
  const [emoji, setEmoji] = useState<EmojiPref>(user?.emoji ?? 'auto');
  const [toneChosen, setToneChosen] = useState(false);
  const [emojiChosen, setEmojiChosen] = useState(false);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [questionSeed, setQuestionSeed] = useState(0);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const rootRef = useRef<View>(null);
  const autoSent = useRef(false);
  const keyboardVisible = useKeyboardVisible();
  // 목록을 올리면 머리말(과 기억 띠) 아래에 가는 선이 생긴다 — 메시지가 그 밑으로 들어가는 느낌
  const { scrolled, onScroll } = useScrolledPast(4);
  const secret = Boolean(crush?.secret);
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

  // 비밀 상담: 이 화면을 떠나면 대화·캡처를 모두 지운다 (저장소에도 처음부터 저장되지 않는다)
  // 개발 모드처럼 화면이 잠깐 해제됐다 다시 붙는 경우를 위해 조금 기다렸다가 지운다
  useEffect(() => {
    if (!secret || !id) return;
    const pending = secretWipes.get(id);
    if (pending) clearTimeout(pending);
    return () => {
      secretWipes.set(
        id,
        setTimeout(() => {
          secretWipes.delete(id);
          const s = useAppStore.getState();
          (s.messages[id] ?? []).forEach((m) => deleteImageQuietly(m.imageUri));
          // 사진 선택기·전송용 축소본이 캐시 폴더에 남긴 사본도 지운다
          clearImageCaches();
          s.removeCrush(id);
        }, 400),
      );
    };
  }, [secret, id]);

  // 무작위 「속마음 질문」 — 🎲 를 누르면 다시 섞는다
  const questions = useMemo(() => {
    if (!crush) return [];
    // 이름을 모르면 「○○님」 자리를 「그 사람」으로 바꾼다 (「그 사람님」이 되지 않게)
    const unnamed = crush.secret || isUnnamedCrush(crush.name);
    // 영어판은 이름이 없으면 빈칸 — 질문 쪽(mind-cards)이 이용자 목소리로 「my crush」를 넣는다
    const list = drawChatQuestions(3, unnamed ? L('§', '') : crush.name, mulberry(questionSeed + crush.id.length));
    return isEn
      ? list.map((q) => q.charAt(0).toUpperCase() + q.slice(1))
      : unnamed
        ? list.map((q) => q.replace(/§님/g, '그 사람').replace(/§/g, '그 사람'))
        : list;
  }, [crush, questionSeed]);

  // 기본값으로 만들어진 상대라면, 첫 결과 뒤에 정보를 채우도록 부드럽게 안내한다
  const analyzed = messages.filter((m) => m.analysis).length;
  const needsCrushInfo = !secret && isUnnamedCrush(crush?.name) && !crush?.mbti && analyzed > 0;

  // 코칭 결과를 받아 본 무료 이용자에게 보여 주는 안내 카드 (닫으면 다시 안 뜸).
  // 예전에는 2회 이상 써야 떠서, 맛보기가 1회인 비회원은 한 번도 보지 못했다
  const showUpsell = quota.enforced && !isUnlimited(quota) && freeUsed >= 1 && !upsellDismissed && !sending && analyzed > 0;
  // 두 번 이상 분석했으면 상대 분석 보고서를 권한다
  const showReport = !secret && analyzed >= 2 && !sending;
  // 비회원이 첫 답장을 받아 봤으면 그 자리에서 바로 가입을 권한다 (카카오·Google·Apple 한 번 누르기 + 무료 코칭 보너스) — 다른 카드보다 먼저
  const showSignupNudge = shouldShowSignupNudge({
    authAvailable,
    isMember,
    secret: Boolean(secret),
    analyzed,
    sending,
    dismissedAt: signupNudgeDismissedAt,
    platform: Platform.OS,
    now: Date.now(),
  });
  useEffect(() => {
    if (showSignupNudge) track('signup_nudge', { action: 'view' });
  }, [showSignupNudge]);

  // 무료를 다 써서 막혔으면 타임어택 특가 팝업, 아니면 결제 화면 (lib/billing/paywall-route — 결제 루프)
  const openPaywall = useCallback((reason: 'quota' | 'regenerate' | 'banner' | 'upsell' | 'renew' | 'unlock') => router.push(paywallTarget(reason)), [router]);
  // 안내 줄이 바뀌는 순간(체험이 끝날 때·하루 이용권이 끝나기 1시간 전·끝날 때)에 한 번 다시 그린다 — 매초 다시 그리지 않게
  const [, redraw] = useState(0);
  const markIntro = quota.kind === 'intro' ? (quota.until ?? 0) : 0;
  const markPass = quota.kind === 'pass' ? (quota.until ?? 0) : 0;
  useEffect(() => {
    const now = Date.now();
    const marks = [markIntro, markPass - RENEW_NOTICE_MS, markPass].filter((t) => t > now);
    if (!marks.length) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(...marks) - now + 50);
    return () => clearTimeout(t);
  }, [markIntro, markPass]);
  const fillComposer = useCallback((text: string) => setComposerFill((f) => ({ text, key: (f?.key ?? 0) + 1 })), []);

  // 무제한이 되면(이용권을 샀거나 쓰는 중) 이 방에 가려 둔 답을 모두 연다 — 이용권이 끝난 뒤에도 다시 가려지지 않는다
  const unlimited = quota.enforced && isUnlimited(quota);
  useEffect(() => {
    if (unlimited && id) openPreviews(id);
  }, [unlimited, id, openPreviews]);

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
      send(input).then((result) => {
        if (result !== 'blocked') return;
        if (fromComposer) {
          setImage(input.image);
          fillComposer(input.text);
        }
        openPaywall('quota');
      });
    },
    [send, fillComposer, openPaywall],
  );

  // 채팅방에 막 들어온 순간(빠른 코칭 모달에서 바뀌는 중)에는 결제 화면을 조금 뒤에 띄운다 — 화면 전환 중 모달이 무시되지 않게
  const paywallTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (paywallTimer.current) clearTimeout(paywallTimer.current);
    },
    [],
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
      if (delayMs > 0) {
        if (paywallTimer.current) clearTimeout(paywallTimer.current);
        paywallTimer.current = setTimeout(() => {
          paywallTimer.current = null;
          openPaywall(reason);
        }, delayMs);
      } else openPaywall(reason);
    },
    [fillComposer, resume, resumeSend, openPaywall],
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
    send(input).then((result) => result === 'blocked' && blockedSend(input, 'quota', true, true, AUTO_PAYWALL_DELAY_MS));
  }, [crush, pendingImage, pendingWidth, pendingText, send, tone, emoji, router, blockedSend]);

  // 결과가 도착했을 때·채팅방에 다시 들어왔을 때는 맨 아래가 아니라 **마지막 결과의 첫머리**에서 멈춘다.
  // 예전에는 늘 맨 아래로 내려 결과 카드 끝(다음 단계·다른 답장)만 보이고, 정작 답장 3가지는 화면 위쪽 밖에 있었다(1.4 개편 점검 1번).
  // 기다리는 중·글을 쓰는 중(키보드)에는 지금처럼 맨 아래로.
  const lastMsg = messages[messages.length - 1];
  const lastIsResult = Boolean(lastMsg && lastMsg.role === 'coach' && !lastMsg.pending && lastMsg.analysis);
  useEffect(() => {
    const t = setTimeout(() => {
      if (lastIsResult && !keyboardVisible) listRef.current?.scrollToIndex({ index: messages.length - 1, viewPosition: 0, viewOffset: Spacing.sm, animated: true });
      else listRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(t);
  }, [messages.length, showUpsell, keyboardVisible, lastIsResult]);

  // 결과가 도착하는 순간 「톡톡」 진동
  const lastPending = messages[messages.length - 1]?.pending;
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !lastPending) haptic.arrive();
    wasPending.current = Boolean(lastPending);
  }, [lastPending]);

  if (!crush) {
    return (
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ title: '' }} />
        <EmptyState emoji="🫥" title={L('채팅방을 찾을 수 없어요', 'Chat not found')} actionTitle={L('홈으로', 'Go home')} onAction={() => router.dismissTo?.('/(tabs)')} />
      </View>
    );
  }

  const chooseImage = async () => {
    try {
      const picked = await pickImage('screenshot');
      if (picked) {
        haptic.select();
        setImage(picked);
      }
    } catch (e) {
      toast.show(errorText(e, '사진을 불러오지 못했어요.', 'Couldn’t load the photo.'), 'error');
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
    // 확인과 보내기 사이에 횟수가 사라졌으면(다른 화면에서 씀) 입력창에 되돌려 둔다
    send(input).then((result) => result === 'blocked' && blockedSend(input, reason, fromComposer, true));
    return true;
  };

  const submit = (text: string) => {
    if (!guardedSend({ crushId: crush.id, image, text, tone, emoji, toneChosen, emojiChosen }, 'quota', true)) return false;
    setImage(null);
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

  const regenerate = (coachMessage: ChatMessage) => {
    // 이 카드를 만든 요청(같은 턴의 사용자 메시지) — 예전에는 캡처가 나올 때까지 계속 거슬러 올라가,
    // 글만 주고받은 채팅방에서는 맨 처음 질문을 기준으로 삼았다
    const prev = turnRequestOf(messages, coachMessage.id);
    guardedSend(
      {
        crushId: crush.id,
        image: prev?.imageUri ? { uri: prev.imageUri, width: 0, height: 0 } : null,
        text: prev?.text && !prev.text.startsWith('🔄') ? prev.text : '',
        tone,
        emoji,
        toneChosen,
        emojiChosen,
        variationOf: coachMessage.id,
      },
      'regenerate',
    );
  };

  latest.current.retry = retry;

  // 웹 비회원은 답장 첫 버전만 보여 주고 나머지는 가린다 — 가입(카카오·Google 1초)하면 바로 보이고 무료 3회도 더 받는다.
  // 앱(iOS·Android)에서는 가리지 않는다 (가입을 강요하지 않는 스토어 정책). 비밀 상담·무제한 이용자도 가리지 않는다
  const lockExtraReplies = Platform.OS === 'web' && authAvailable && !isMember && !secret && !isUnlimited(quota);
  const unlockReplies = (index: number) => {
    haptic.select();
    track('reply_unlock_tap', { index });
    // 웹 가입은 페이지를 떠났다 돌아오므로, 돌아올 채팅방을 적어 둔다
    rememberAuthReturn(`/crush/${crush.id}`);
    router.push({ pathname: '/signup', params: { from: 'replies' } });
  };

  // 잠금 미리보기의 가린 답장 — 횟수가 있으면 바로 열고, 없으면 결제 화면으로 (비회원은 가입으로도 열린다)
  const unlockPreview = (item: ChatMessage, index: number) => {
    haptic.select();
    track('preview_unlock_tap', { index });
    if (openPreview(crush.id, item.id)) return;
    router.push(paywallTarget('unlock', { crushId: crush.id, messageId: item.id }));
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

  // 입력창 위 안내: 무료 이용자에게만 남은 횟수를 담백하게 보여 준다
  // 결제 루프 안내 줄: 「처음 5분 무제한」 남은 시간 → 하루 이용권이 곧 끝나면 1년권 → 무료 이용자는 남은 횟수
  const passEndsSoon = quota.kind === 'pass' && quota.until != null && quota.until - Date.now() <= RENEW_NOTICE_MS;
  const notice =
    quota.enforced && quota.kind === 'intro' && quota.until
      ? { text: L('⏱ 처음 5분은 무제한이에요', '⏱ Unlimited for your first 5 min'), countdownUntil: quota.until }
      : quota.enforced && passEndsSoon && quota.until
        ? {
            text: L(`⏳ 무제한이 ${passEndClock(quota.until)}에 끝나요`, `⏳ Unlimited ends at ${passEndClock(quota.until)}`),
            actionLabel: L('1년권 보기', 'See 1-year pass'),
            onAction: () => openPaywall('renew'),
          }
        : quota.enforced && !isUnlimited(quota)
      ? {
          text: `${quota.kind === 'exhausted' ? '⏳' : '🎁'} ${quotaLabel(quota)}`,
          // 아직 결과를 한 번도 받지 않은 채팅방에서는 결제 링크를 걸지 않는다 (써 보기 전에 결제 화면부터 열고 닫는 일이 많았다)
          ...(quota.kind === 'exhausted' || analyzed > 0
            ? { actionLabel: quota.kind === 'exhausted' ? L('지금 이어서 하기', 'Keep going') : L('무제한 이용', 'Go unlimited'), onAction: () => openPaywall(quota.kind === 'exhausted' ? 'quota' : 'banner') }
            : {}),
          emphasized: quota.kind === 'exhausted',
        }
      : null;

  const rel = relationshipLabel(crush.relationship);
  const heat = crush.heat ?? 0;
  const lastAnalysisId = [...messages].reverse().find((m) => m.analysis)?.id;
  const unnamedCrush = isUnnamedCrush(crush.name);
  /** 영어판 화면에 쓸 상대 이름 (이름 없으면 null) */
  const nameEn = unnamedCrush ? null : crush.name;
  // 기억이 있으면 「분석 중」 문구에 「기억하는 이야기를 떠올리는 중」을 넣는다
  const phrases = memoryCount ? [COACH_PHRASES[0], L(`코치가 기억하는 이야기를 떠올리는 중…`, 'Recalling what I remember…'), ...COACH_PHRASES.slice(2)] : COACH_PHRASES;

  /** 빈 채팅방의 큰 버튼 — 캡처를 고르면 바로 분석을 보낸다 (입력창의 사진 버튼은 첨부만) */
  const captureAndSend = async () => {
    try {
      const picked = await pickImage('screenshot');
      if (!picked) return;
      haptic.select();
      resume.forget();
      guardedSend({ crushId: crush.id, image: picked, text: '', tone, emoji, toneChosen, emojiChosen }, 'quota', true);
    } catch (e) {
      toast.show(errorText(e, '사진을 불러오지 못했어요.', 'Couldn’t load the photo.'), 'error');
    }
  };

  const renderItem = ({ item, index }: { item: ChatMessage; index: number }) => {
    const prev = messages[index - 1];
    const lock = item.analysis ? previewLock(item.analysis, item.preview) : null;
    const showDate = !prev || !isSameDay(prev.createdAt, item.createdAt);
    return (
      <View style={styles.item}>
        {showDate ? (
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
            {item.pending ? (
              <PendingBubble phrases={phrases} />
            ) : item.error ? (
              <View style={[styles.error, { backgroundColor: theme.bubbleCoach, borderColor: theme.border }]}>
                <View style={styles.errorHead}>
                  <Ionicons name="alert-circle" size={18} color={theme.danger} style={styles.errorIcon} />
                  <AppText variant="small" color="danger" style={styles.flexShrink}>
                    {item.error}
                  </AppText>
                </View>
                {/* 캡처를 읽지 못했으면 같은 파일로 다시 해도 안 되니 캡처를 다시 고르게 한다 */}
                {item.text === 'image' ? (
                  <View style={styles.errorActions}>
                    <Button title={L('캡처 다시 올리기', 'Re-upload screenshot')} size="sm" variant="soft" fullWidth={false} onPress={chooseImage} icon={<Ionicons name="image" size={16} color={theme.primary} />} />
                  </View>
                ) : null}
                {/* 캡처가 너무 크면 같은 캡처로 다시 해도 또 막히니 안내만 남긴다 */}
                {item.text !== 'too_large' && item.text !== 'image' ? (
                  <View style={styles.errorActions}>
                    <Button title={L('다시 시도', 'Try again')} size="sm" variant="soft" fullWidth={false} onPress={() => retry(item)} icon={<Ionicons name="refresh" size={15} color={theme.primary} />} />
                    {item.text === 'not_configured' || item.text === 'auth' ? (
                      <Button title={L('AI 연결 설정', 'AI settings')} size="sm" variant="secondary" fullWidth={false} onPress={() => router.push('/settings/api-key')} />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : item.analysis ? (
              <AnalysisCard
                analysis={item.analysis}
                heat={item.heat}
                // 가장 최근 결과만 처음 볼 때 숫자가 세어 올라가는 연출을 보여 준다
                revealKey={item.id === lastAnalysisId && Date.now() - item.createdAt < 5 * 60 * 1000 ? item.id : undefined}
                latest={item.id === lastAnalysisId}
                partnerName={secret ? undefined : crush.name}
                selectedReplyIndex={item.selectedReplyIndex}
                onSelectReply={(i) => selectReply(crush.id, item.id, i)}
                onRegenerate={item.analysis.replies.length ? () => regenerate(item) : undefined}
                regenerating={sending}
                // 비밀 상담이면 신고하면 이 답변은 저장된다고 시트가 먼저 알린다
                onReport={report.available ? (content) => report.open({ mode: 'coach', content, secret }) : undefined}
                locked={lockExtraReplies ? WEB_GUEST_LOCKED : lock?.replies}
                onUnlock={lockExtraReplies ? (i) => unlockReplies(i) : lock ? (i) => unlockPreview(item, i) : undefined}
                lockMode={lockExtraReplies || (authAvailable && !isMember) ? 'signup' : 'pass'}
              />
            ) : null}
          </Animated.View>
        )}
      </View>
    );
  };

  return (
    <View ref={rootRef} onLayout={measureHeader} style={[styles.root, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          headerTitle: () =>
            secret ? (
              <View style={styles.headerTitle}>
                <View style={[styles.secretIcon, { backgroundColor: theme.text }]}>
                  <Ionicons name="eye-off" size={16} color={theme.background} />
                </View>
                <View>
                  <AppText variant="bodyStrong">{L('비밀 상담', 'Private chat')}</AppText>
                  <AppText variant="caption" color="textTertiary">
                    {L('나가면 기록이 사라져요', 'Erased when you leave')}
                  </AppText>
                </View>
              </View>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={L(`${crush.name} 정보 수정`, `Edit ${crushDisplayName(crush.name)}’s info`)} onPress={() => router.push({ pathname: '/crush/[id]/edit', params: { id: crush.id } })} style={styles.headerTitle}>
                <Avatar name={crushDisplayName(crush.name)} uri={crush.photoUri} size={34} seed={crush.id} />
                <View style={styles.flexShrink}>
                  <AppText variant="bodyStrong" numberOfLines={1}>
                    {crushDisplayName(crush.name)}
                  </AppText>
                  <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                    {rel.label}
                    {crush.mbti ? ` · ${crush.mbti}` : ''}
                    {L(' · 호감 ', ' · Interest ')}
                    <AppText variant="caption" color="primary" weight="700">
                      {heat}°
                    </AppText>
                  </AppText>
                </View>
              </Pressable>
            ),
          // 오른쪽 버튼은 탭 바처럼 작은 유리 캡슐 하나에 묶는다
          headerRight: () =>
            secret ? (
              <HeaderCapsule>
                <IconButton name="trash-outline" size={20} accessibilityLabel={L('흔적 지우고 나가기', 'Erase & leave')} onPress={wipeNow} />
              </HeaderCapsule>
            ) : (
              <HeaderCapsule>
                <IconButton name="analytics-outline" size={20} accessibilityLabel={L('상대 분석 보고서', 'Crush report')} onPress={() => router.push({ pathname: '/crush/[id]/report', params: { id: crush.id } })} />
                <IconButton name="ellipsis-horizontal" size={20} accessibilityLabel={L('상대 정보', 'Their info')} onPress={() => router.push({ pathname: '/crush/[id]/edit', params: { id: crush.id } })} />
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
      ) : memoryCount ? (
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
          onScroll={onScroll}
          scrollEventThrottle={32}
          // 아직 그리지 않은 줄로 가려 하면 — 대략 그 자리로 먼저 간 뒤 다시 맞춘다
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
            setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0, viewOffset: Spacing.sm, animated: true }), 120);
          }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Animated.View entering={FadeInDown.duration(380)} style={styles.emptyHead}>
                {secret ? (
                  <View style={[styles.secretHero, { backgroundColor: theme.text }]}>
                    <Ionicons name="eye-off" size={34} color={theme.background} />
                  </View>
                ) : null}
                <AppText variant="title1" align="center">
                  {secret
                    ? L('아무도 모르게 물어보세요', 'Ask without a trace')
                    : L(`${unnamedCrush ? '그 사람' : `${crush.name}님`}과의 대화를\n캡처해서 올려보세요`, `Upload a screenshot of\nyour chat with ${nameEn ?? 'them'}`)}
                </AppText>
                <AppText variant="small" color="textSecondary" align="center">
                  {secret
                    ? L('캡처를 올리거나 상황을 적어 주세요. 이 방의 대화는 저장되지 않고 나가는 순간 사라져요.', 'Upload a screenshot or describe what’s going on. Nothing here is saved—it’s gone the moment you leave.')
                    : L('대화 분위기와 호칭·말투를 읽고, 딱 맞는 답장 3가지와 호감 온도를 알려드려요.', 'I’ll read the vibe and how you two talk, then give you 3 perfect replies and their interest level.')}
                </AppText>
              </Animated.View>
              <Animated.View entering={FadeInDown.delay(70).duration(380)} style={styles.emptyCta}>
                <GradientButton title={L('대화 캡처 올리기', 'Upload a screenshot')} icon={<Ionicons name="images-outline" size={19} color={Brand.onBrand} />} onPress={captureAndSend} disabled={sending} />
              </Animated.View>
              {!secret ? (
                <Animated.View entering={FadeInDown.delay(140).duration(380)} style={styles.perks}>
                  <Perk icon="thermometer-outline" text={L('호감 온도는 0°에서 시작해 대화마다 오르내려요', 'Interest level starts at 0° and moves with every chat')} />
                  <Perk icon="sparkles-outline" text={L(`대화가 쌓이면 코치가 이야기를 기억해서 이어서 답해요`, 'The more you chat, the more your coach remembers')} />
                </Animated.View>
              ) : null}
              <Animated.View entering={FadeInDown.delay(210).duration(380)} style={styles.starters}>
                <AppText variant="caption" color="textTertiary" align="center">
                  {L('캡처 없이 바로 물어보기', 'Or just ask')}
                </AppText>
                <View style={styles.starterRow}>
                  {STARTERS.map((s) => (
                    // 입력창 위 질문 칩과 같은 결 — 흰 알약에 가는 테두리
                    <PressableScale
                      key={s}
                      feedback="tap"
                      onPress={() => guardedSend({ crushId: crush.id, image: null, text: s, tone, emoji })}
                      style={[styles.starter, { backgroundColor: theme.background, borderColor: theme.border }]}>
                      <AppText variant="small" weight="600">
                        {s}
                      </AppText>
                    </PressableScale>
                  ))}
                </View>
              </Animated.View>
            </View>
          }
          ListFooterComponent={
            showSignupNudge ? (
              <Animated.View entering={FadeInDown.delay(400)} style={styles.nudge}>
                <SignupCard
                  title={L(`답장 어땠어요? 가입하면 ${SIGNUP_BONUS}회 더 무료`, `Like the replies? Sign up for ${SIGNUP_BONUS} more free`)}
                  subtitle={L('쓰던 계정으로 한 번만 누르면 끝나요. 매일 무료 코칭 1회도 충전돼요.', 'One tap with an account you already have. Plus 1 free coaching every day.')}
                  onDone={(result) => {
                    track('signup_nudge', { action: 'done', bonus: result.bonus });
                    haptic.celebrate();
                    celebrate({ kind: 'sparkles', count: 22, haptic: false });
                    toast.show(result.bonus ? L(`가입 완료! 무료 코칭 ${SIGNUP_BONUS}회를 받았어요 🎁`, `You’re in! ${SIGNUP_BONUS} free sessions added 🎁`) : L('로그인했어요.', 'Signed in.'), 'success');
                  }}
                />
                <Button
                  title={L('나중에 할게요', 'Maybe later')}
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    track('signup_nudge', { action: 'dismiss' });
                    dismissSignupNudge(Date.now());
                  }}
                />
              </Animated.View>
            ) : needsCrushInfo ? (
              <Animated.View entering={FadeInDown.delay(400)} style={[styles.promo, { backgroundColor: theme.surface }]}>
                <View style={styles.promoRow}>
                  <View style={styles.promoTexts}>
                    <AppText variant="bodyStrong">{L('상대 정보를 알려주면 더 정확해져요', 'Tell me about them for better replies')}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {L(
                        '이름, MBTI, 어떤 사이인지, 부르는 호칭만 알려주면 그 사람에게 맞춘 말투로 답장을 만들어드려요.',
                        'Just add their name, MBTI, what you two are, and what you call them—I’ll tailor replies to them.',
                      )}
                    </AppText>
                  </View>
                </View>
                <Button title={L('상대 정보 입력', 'Add their info')} size="md" variant="brand" onPress={() => router.push({ pathname: '/crush/[id]/edit', params: { id: crush.id } })} />
              </Animated.View>
            ) : showUpsell ? (
              <Animated.View entering={FadeInDown.delay(400)} style={[styles.promo, { backgroundColor: theme.surface }]}>
                <View style={styles.promoRow}>
                  <View style={styles.promoTexts}>
                    <AppText variant="bodyStrong">{L('답장이 도움이 됐나요?', 'Were the replies helpful?')}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {hasDayPass
                        ? L('하루 이용권이면 오늘 하루 무제한, 마음에 드는 답장이 나올 때까지 받아볼 수 있어요.', 'With a 24-hour pass, get unlimited replies all day until you find the one.')
                        : L('이용권이면 횟수 제한 없이, 마음에 드는 답장이 나올 때까지 받아볼 수 있어요.', 'With a pass, get unlimited replies until you find the one.')}
                    </AppText>
                  </View>
                </View>
                <View style={styles.promoActions}>
                  <Button title={L('괜찮아요', 'No thanks')} size="md" variant="ghost" onPress={dismissUpsell} style={styles.flex} />
                  <Button title={L('이용권 보기', 'See passes')} size="md" variant="brand" onPress={() => openPaywall('upsell')} style={styles.flex2} />
                </View>
              </Animated.View>
            ) : showReport ? (
              <Animated.View entering={FadeInDown.delay(500)}>
                <PressableScale
                  accessibilityLabel={L(`${crush.name}님 분석 보고서 보기`, nameEn ? `See ${nameEn}’s crush report` : 'See crush report')}
                  onPress={() => router.push({ pathname: '/crush/[id]/report', params: { id: crush.id } })}
                  style={[styles.promo, styles.promoRow, { backgroundColor: theme.surface }]}>
                  <View style={styles.promoTexts}>
                    <AppText variant="bodyStrong">{L(`${crush.name}님 분석 보고서`, nameEn ? `${nameEn}’s crush report` : 'Crush report')}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {L('성향 · 호감 신호 · 공략법 · 궁합까지 한눈에', 'Personality · interest signals · game plan · compatibility')}
                    </AppText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.textTertiary} />
                </PressableScale>
              </Animated.View>
            ) : null
          }
        />
        <ScrollEdge visible={scrolled} />

        <Composer
          tone={tone}
          onToneChange={(value) => { setTone(value); setToneChosen(true); }}
          emoji={emoji}
          onEmojiChange={(value) => { setEmoji(value); setEmojiChosen(true); }}
          image={image}
          onPickImage={() => {
            // 막힌 뒤 캡처를 바꾸거나 지우면 예전 요청은 이어 보내지 않는다
            resume.forget();
            chooseImage();
          }}
          onClearImage={() => {
            resume.forget();
            setImage(null);
          }}
          onSend={submit}
          sending={sending}
          notice={notice}
          questions={messages.length ? questions : undefined}
          onQuestion={(q) => guardedSend({ crushId: crush.id, image: null, text: q, tone, emoji })}
          onShuffleQuestions={() => setQuestionSeed((v) => v + 1)}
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

/**
 * 머리말 오른쪽 버튼 묶음 — 탭 바와 같은 유리 캡슐 (그림자 없이 가는 테두리만).
 * iOS 26 은 시스템이 머리말 버튼에 유리 캡슐을 직접 씌우므로 겹치지 않게 버튼만 둔다.
 */
function HeaderCapsule({ children }: { children: ReactNode }) {
  if (liquidGlass()) return <View style={styles.capsule}>{children}</View>;
  return (
    <GlassSurface radius={20} floating={false} style={styles.capsule}>
      {children}
    </GlassSurface>
  );
}

/** 목록을 올렸을 때 머리말(과 기억 띠) 아래에 생기는 가는 선 + 아주 옅은 그림자 */
function ScrollEdge({ visible }: { visible: boolean }) {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const shown = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: 180 });
  }, [visible, shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <Animated.View pointerEvents="none" style={[styles.edge, style]}>
      <View style={[styles.edgeLine, { backgroundColor: theme.border }]} />
      {!dark ? <LinearGradient colors={[`${theme.text}0F`, `${theme.text}00`]} style={styles.edgeShade} /> : null}
    </Animated.View>
  );
}

/** 빈 채팅방의 작은 안내 한 줄 */
function Perk({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.perk}>
      <Ionicons name={icon} size={15} color={theme.textTertiary} />
      <AppText variant="caption" color="textSecondary" style={styles.flexShrink}>
        {text}
      </AppText>
    </View>
  );
}

/** 작은 시드 난수 (같은 시드면 같은 질문 — 화면이 다시 그려질 때마다 질문이 바뀌지 않게) */
function mulberry(seed: number) {
  let a = (seed * 2654435761 + Date.now() / 3.6e6) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EMPTY: ChatMessage[] = [];
/** 웹 비회원에게 가리는 답장 번호 — 첫 버전만 보여 준다 */
const WEB_GUEST_LOCKED = [1, 2];
/** 자동 보내기가 막혔을 때 결제 화면을 띄우기까지 기다리는 시간 (화면 전환이 끝나도록) */
const AUTO_PAYWALL_DELAY_MS = 450;
/** 비밀 상담 지우기 예약 (채팅방 id → 타이머) */
const secretWipes = new Map<string, ReturnType<typeof setTimeout>>();
const STARTERS = L(
  ['첫 메시지 뭐라고 보낼까?', '주말에 만나자고 하고 싶어', '답장이 늦어졌는데 어떻게 하지?'],
  ['What should my first text be?', 'I want to ask them out this weekend', 'I replied late. What now?'],
);

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  flex2: { flex: 2 },
  flexShrink: { flexShrink: 1 },
  // 아래 여백은 입력창 위 흐림(COMPOSER_FADE)보다 넉넉히 — 마지막 메시지가 흐림에 덮인 채로 멈추지 않게
  list: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.lg, paddingBottom: COMPOSER_FADE + Spacing.sm, gap: Spacing.xl, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', flexGrow: 1 },
  item: { gap: Spacing.md },
  datePill: { alignSelf: 'center', paddingHorizontal: Spacing.md, paddingVertical: 4, borderRadius: Radius.pill },
  coachCol: { gap: Spacing.sm },
  error: { borderRadius: Radius.xl, borderTopLeftRadius: 6, borderWidth: 1, padding: Spacing.lg, gap: Spacing.md },
  errorHead: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
  errorIcon: { marginTop: 1 },
  errorActions: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  empty: { flex: 1, justifyContent: 'center', gap: Spacing.lg, paddingVertical: Spacing.sm },
  emptyHead: { alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.sm },
  emptyCta: { paddingHorizontal: Spacing.sm },
  secretHero: { width: 84, height: 84, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  perks: { gap: Spacing.sm, paddingHorizontal: Spacing.md },
  perk: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  perkIcon: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  starters: { gap: Spacing.sm },
  starterRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.sm },
  starter: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: Spacing.md + 2, minHeight: 44, borderRadius: Radius.pill, borderWidth: StyleSheet.hairlineWidth * 2 },
  promo: { borderRadius: 24, padding: Spacing.lg, gap: Spacing.md },
  nudge: { gap: Spacing.xs },
  promoRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  promoIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  promoTexts: { gap: 2, flex: 1 },
  promoActions: { flexDirection: 'row', gap: Spacing.sm },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, maxWidth: 230 },
  capsule: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2, marginRight: Platform.OS === 'web' ? Spacing.sm : 0 },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2 },
  edgeLine: { height: StyleSheet.hairlineWidth },
  edgeShade: { height: 8 },
  secretIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  secretBanner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '85%' },
  viewerClose: { position: 'absolute', top: 56, right: 20 },
});

/** 하루 이용권이 끝나는 시각 — 「오후 3:42」 / 「3:42 PM」 */
function passEndClock(at: number): string {
  return new Date(at).toLocaleTimeString(L('ko-KR', 'en-US'), { hour: 'numeric', minute: '2-digit' });
}
