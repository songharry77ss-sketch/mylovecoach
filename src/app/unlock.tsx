/**
 * 막힌 순간의 결제 시트 — 방금 물은 그 답을 잠가서 보여 주고, 값과 버튼을 바로 옆에 둔다 (2026-12-23, 1.7.0).
 * 들어오는 길은 lib/billing/paywall-route 의 paywallTarget 하나다.
 *
 * - 비회원: 가입하면 그 답이 무료로 열린다 (가입이 주 버튼). 「가입 없이 바로 쓰려면」을 누르면 같은 시트가 결제로 바뀐다 — 정가, 특가는 없다
 * - 회원: 값 줄과 결제 버튼. 특가 10분은 값이 그려지는 순간 시작한다 (components/billing/use-checkout)
 * - 속마음 결과서(reason report): 결과서가 첫 줄. 가입으로는 결과서가 열리지 않으므로 비회원에게도 바로 값을 보인다
 * - AI 답이 멈춘 동안에는 팔지 않는다 (lib/billing/outage)
 *
 * 결제·가입·늦은 결제 승인 — 어느 길로든 열 수 있게 되면 그 답을 열고 「열었어요」를 잠깐 보인 뒤 저절로 닫힌다.
 */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, SlideInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SignupButtons } from '@/components/auth/signup-card';
import { formatClock, GradientButton } from '@/components/brand/brand';
import { askedOf, LockedAnswerCard, lockedAnswerOf, lockedReportOf, type Asked, type LockedAnswer } from '@/components/billing/locked-answer';
import { PLAN_NAMES, planCaption, planTerms, unlockTitle } from '@/components/billing/plan-text';
import { PlanRow } from '@/components/billing/plan-row';
import { useCheckout } from '@/components/billing/use-checkout';
import { useCloseSelf } from '@/components/billing/use-close-self';
import { isUnnamedCrush } from '@/components/crush/crush-name';
import { CelebrationProvider, useCelebrate } from '@/components/fx/celebration';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { Brand, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { hasPendingResume } from '@/hooks/use-resume-after-paywall';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import type { LinkResult } from '@/lib/auth';
import { currentQuota, isUnlimited, useQuota, useReportsOpenable } from '@/lib/billing/gate';
import { openAsked, type PaywallContext, type PaywallReason } from '@/lib/billing/paywall-route';
import { SIGNUP_BONUS } from '@/lib/billing/plans';
import { formatPassEnd } from '@/lib/billing/quota';
import { APP_CONFIG } from '@/lib/config';
import { relativeTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { authAvailable } from '@/lib/supabase';
import type { Crush } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

/** 「열었어요」를 보이고 저절로 닫히기까지 */
const DONE_MS = 1200;
/** 이보다 오래된 답이면 「방금」이라고 하지 않는다 */
const FRESH_MS = 10 * 60 * 1000;

export default function Unlock() {
  // 아이폰은 이 시트가 앱 화면 위의 창이라 루트의 축하 효과가 뒤에 가려진다 — 시트 안에 하나 더 둔다
  return (
    <CelebrationProvider>
      <UnlockSheet />
    </CelebrationProvider>
  );
}

function UnlockSheet() {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const toast = useToast();
  const celebrate = useCelebrate();
  const params = useLocalSearchParams<{ reason?: string } & PaywallContext>();
  const reason = (params.reason ?? 'quota') as PaywallReason;
  const { crushId, messageId } = params;
  const report = reason === 'report';

  const crush = useAppStore((s) => (crushId ? s.crushes[crushId] : undefined));
  const messages = useAppStore((s) => (crushId ? s.messages[crushId] : undefined));
  // 열고 나면 잠금 표시가 사라지므로 처음 모습을 붙들어 둔다
  const [answer] = useState(() => (report ? (crush?.deep && !crush.deep.opened ? lockedReportOf(crush.deep.data) : null) : lockedAnswerOf(messages, messageId)));
  const [asked] = useState<Asked>(() => (report ? 'none' : askedOf(messages, messageId)));
  // 막혀서 기다리는 요청이 있으면 결제·가입하는 순간 뒤에서 저절로 이어진다 (use-resume-after-paywall)
  const [resumes] = useState(() => hasPendingResume());
  /** 비회원이 「가입 없이 바로 쓰려면」을 골랐다 */
  const [skipped, setSkipped] = useState(params.buy === '1');
  const [done, setDone] = useState<{ title: string; body: string } | null>(null);
  const guest = useAppStore((s) => authAvailable && s.member == null);
  // 가입으로는 결과서가 열리지 않으므로 결과서는 비회원에게도 바로 값을 보인다
  const signup = guest && !report && !skipped;

  const quota = useQuota();
  const reports = useReportsOpenable();
  /** 결제·가입·늦은 승인, 또는 이 시트를 여는 사이 자정이 지나 무료가 채워진 것까지 — 이제 열 수 있다 */
  const openable = report ? reports > 0 : quota.remaining > 0;

  // 가입을 권하는 동안에는 하루 이용권 한 줄만 보인다
  const checkout = useCheckout({ surface: 'unlock', reason, asked, plans: signup ? ['day'] : report ? ['report', 'pass7'] : ['day', 'pass7'], selling: !openable });
  const { chosen, stopped } = checkout;
  // 이미 만들어 둔 답을 여는 가입은 AI 가 멈춰 있어도 된다. 그 밖에는 팔지도 권하지도 않는다
  const paused = stopped && !(signup && answer);

  // 결제가 진행 중일 때 닫으면 결제창이 뒤늦게 뜨거나, 다시 열어 두 번 사게 된다
  const held = checkout.holding && !done;
  const { focused, front, close } = useCloseSelf(held);
  // 대화방에서 글을 쓰다 막혔으면 키보드가 시트를 가린다
  useEffect(() => Keyboard.dismiss(), []);

  // ── 열기 ──────────────────────────────────
  const finish = () => {
    const opened = openAsked(reason, { crushId, messageId });
    const now = currentQuota();
    const bought = report || isUnlimited(now);
    checkout.settle(bought ? 'bought' : 'signup');
    // 이용권이 충전되는 순간의 진동은 앱 전체의 결제 이벤트(app/_layout.tsx)가 이미 냈다
    if (!bought) haptic.celebrate();
    celebrate({ kind: 'confetti', count: 32, haptic: false });
    setDone(doneText({ report, opened, answer, bought, resumes, until: now.until, left: now.remaining }));
  };
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  useEffect(() => {
    if (openable) finishRef.current();
  }, [openable]);
  useEffect(() => {
    if (!done || !focused) return;
    const timer = setTimeout(close, DONE_MS);
    return () => clearTimeout(timer);
  }, [done, focused, close]);

  const signedUp = (result: LinkResult) => {
    if (front.current) {
      // 횟수가 생겼으면 위에서 답을 연다. 다른 기기에서 보너스를 이미 받은 회원이라 남은 무료가 없으면 알리고 결제로 바뀐다
      if (currentQuota().remaining <= 0) checkout.setNotice({ kind: 'info', text: L('로그인했어요. 오늘 무료는 이미 다 썼어요.', "You're signed in. Today's free session is already used.") });
      return;
    }
    // 가입하는 동안 시트를 닫았다 — 그 사이 열린 화면은 그대로 두고, 열려던 답만 연다
    openAsked(reason, { crushId, messageId });
    toast.show(result.bonus ? L(`가입 완료! 무료 코칭 ${SIGNUP_BONUS}회를 받았어요`, `You're in! ${SIGNUP_BONUS} free sessions added`) : L('로그인했어요.', 'Signed in.'), 'success');
  };

  const others = () => {
    if (held) return;
    track('paywall_more', { reason });
    checkout.settle('moved');
    router.replace({ pathname: '/paywall', params: { reason, more: '1', ...(crushId ? { crushId } : {}), ...(messageId ? { messageId } : {}) } });
  };
  const skip = () => {
    haptic.select();
    track('paywall_guest_buy', { reason });
    setSkipped(true);
  };

  const at = report ? crush?.deep?.at : messages?.find((m) => m.id === messageId)?.createdAt;
  const head = headline({ reason, crush, answer, asked, fresh: at != null && isFresh(at), guest, signup, paused, resumes });
  const eyebrow = answer && at && !paused ? eyebrowText(nameOf(crush), at) : null;
  const passUntil = useAppStore((s) => s.wallet.passUntil);
  const now = Date.now();
  const single = checkout.offers.length === 1;

  return (
    <View style={styles.root}>
      <Animated.View entering={FadeIn.duration(180)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityRole="button" accessibilityLabel={L('닫기', 'Close')} onPress={close} style={[StyleSheet.absoluteFill, styles.dim]} />
      </Animated.View>
      <Animated.View
        entering={SlideInDown.duration(260)}
        accessibilityViewIsModal
        onAccessibilityEscape={close}
        style={[styles.sheet, { backgroundColor: dark ? theme.card : theme.background, maxHeight: height - insets.top - Spacing.xl, paddingBottom: insets.bottom + Spacing.sm }]}>
        <View style={[styles.grabber, { backgroundColor: theme.border }]} />

        {done ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${done.title}. ${done.body}`} onPress={close} style={styles.done}>
            <Animated.View entering={ZoomIn.duration(220)} style={[styles.doneIcon, { backgroundColor: theme.primary }]}>
              <Ionicons name="checkmark" size={32} color={Brand.onBrand} />
            </Animated.View>
            <AppText accessibilityLiveRegion="polite" align="center" style={styles.title}>
              {done.title}
            </AppText>
            {done.body ? (
              <AppText align="center" color="textSecondary" style={styles.lead}>
                {done.body}
              </AppText>
            ) : null}
          </Pressable>
        ) : (
          <>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.body} bounces={false} showsVerticalScrollIndicator={false}>
              <View>
                {eyebrow ? (
                  <View style={styles.eyebrow}>
                    <View style={[styles.dot, { backgroundColor: theme.heart }]} />
                    <AppText color="textSecondary" weight="600" numberOfLines={1} style={styles.eyebrowText}>
                      {eyebrow}
                    </AppText>
                  </View>
                ) : null}
                <Title text={head.title} beside={!eyebrow} />
                {signup || !guest || report || paused ? (
                  head.lead ? (
                    <AppText color="textSecondary" style={styles.lead}>
                      {head.lead}
                    </AppText>
                  ) : null
                ) : (
                  // 가입 없이 사는 쪽으로 왔어도 무료로 여는 길을 남긴다
                  <Pressable accessibilityRole="button" onPress={() => setSkipped(false)} hitSlop={12} style={styles.back}>
                    <AppText color="primary" weight="600" style={styles.lead}>
                      {answer ? L('가입하면 무료로 열려요 ›', 'Or sign up to open it for free ›') : L('가입하면 무료로 이어져요 ›', 'Or sign up to keep going for free ›')}
                    </AppText>
                  </Pressable>
                )}
              </View>
              {answer && !paused ? <LockedAnswerCard answer={answer} /> : null}
              {!signup && !paused ? (
                checkout.loading ? (
                  <View style={[styles.holder, { backgroundColor: theme.surface }]}>
                    <ActivityIndicator color={theme.textTertiary} />
                  </View>
                ) : checkout.offers.length ? (
                  <View style={styles.rows} accessibilityRole={single ? undefined : 'radiogroup'}>
                    {checkout.offers.map((offer) => (
                      <PlanRow
                        key={offer.plan}
                        offer={offer}
                        title={PLAN_NAMES[offer.plan]}
                        caption={planCaption(offer.plan, now, passUntil, { keepAsking: asked === 'text' })}
                        selected={offer.plan === chosen?.plan}
                        onPress={
                          single
                            ? undefined
                            : () => {
                                haptic.select();
                                checkout.pick(offer.plan);
                              }
                        }
                      />
                    ))}
                  </View>
                ) : checkout.notice ? null : (
                  <AppText variant="small" color="textSecondary">
                    {checkout.fixHint ?? L('스토어에서 이용권을 아직 받지 못했어요.', "Couldn't load passes from the store yet.")}
                  </AppText>
                )
              ) : null}
            </ScrollView>

            <View style={styles.actions}>
              {checkout.notice ? (
                <Animated.View entering={FadeInDown.duration(200)} accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: theme.surface }]}>
                  <AppText variant="small" color={checkout.notice.kind === 'error' ? 'danger' : 'textSecondary'} align="center">
                    {checkout.notice.text}
                  </AppText>
                </Animated.View>
              ) : null}
              {paused ? (
                // 결과서는 이미 써 둔 글이라 다시 보낼 것이 없다
                <GradientButton title={report ? L('닫기', 'Close') : L('다시 보내 보기', 'Try sending again')} onPress={close} />
              ) : signup ? (
                <>
                  <SignupButtons onDone={signedUp} />
                  {chosen && !stopped ? (
                    <>
                      <View style={styles.or}>
                        <View style={[styles.line, { backgroundColor: theme.separator }]} />
                        <AppText variant="caption" color="textTertiary">
                          {L('가입 없이 바로 쓰려면', 'Or skip sign-up')}
                        </AppText>
                        <View style={[styles.line, { backgroundColor: theme.separator }]} />
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${PLAN_NAMES[chosen.plan]}, ${GUEST_CAPTION}, ${chosen.price}`}
                        onPress={skip}
                        style={({ pressed }) => [styles.guestRow, { borderColor: theme.border, opacity: pressed ? 0.7 : 1 }]}>
                        <View style={styles.flex}>
                          <AppText variant="smallStrong">{PLAN_NAMES[chosen.plan]}</AppText>
                          <AppText variant="caption" color="textSecondary">
                            {GUEST_CAPTION}
                          </AppText>
                        </View>
                        <AppText style={styles.guestPrice}>{chosen.price}</AppText>
                        <Ionicons name="chevron-forward" size={16} color={theme.textTertiary} />
                      </Pressable>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  {checkout.waiting ? (
                    <Button variant="secondary" title={L('알겠어요', 'Got it')} onPress={close} />
                  ) : chosen ? (
                    <GradientButton title={unlockTitle(chosen.price, answer != null || report || reason === 'mind')} onPress={() => void checkout.buy()} loading={checkout.busy === 'purchase'} disabled={checkout.busy != null} />
                  ) : checkout.loading ? (
                    <GradientButton title={L('값을 불러오는 중', 'Loading prices')} disabled />
                  ) : checkout.unreachable ? (
                    <GradientButton title={L('다시 불러오기', 'Try again')} onPress={checkout.reload} />
                  ) : (
                    <GradientButton title={L('다른 이용권 보기', 'See other passes')} onPress={others} />
                  )}
                  {chosen ? (
                    <AppText variant="caption" color="textSecondary" align="center">
                      {checkout.saleLeft != null ? (
                        <Text style={[styles.clock, { color: theme.heart }]}>{L(`특가 ${formatClock(checkout.saleLeft)} 남음`, `Deal ends in ${formatClock(checkout.saleLeft)}`)}</Text>
                      ) : null}
                      {checkout.saleLeft != null ? ' · ' : null}
                      {planTerms(chosen.plan, { onSale: checkout.saleLeft != null })}
                    </AppText>
                  ) : null}
                  <View style={styles.links}>
                    {checkout.waiting ? <SheetLink title={L('다른 방법으로 결제', 'Pay another way')} onPress={checkout.stopWaiting} /> : <SheetLink title={L('다른 이용권', 'Other passes')} onPress={others} />}
                    <SheetLink title={L('약관', 'Terms')} link onPress={() => void Linking.openURL(APP_CONFIG.termsUrl).catch(() => {})} />
                    <SheetLink title={L('개인정보', 'Privacy')} link onPress={() => void Linking.openURL(APP_CONFIG.privacyUrl).catch(() => {})} />
                  </View>
                </>
              )}
            </View>

            <Pressable accessibilityRole="button" accessibilityLabel={L('닫기', 'Close')} disabled={held} onPress={close} hitSlop={10} style={[styles.close, { backgroundColor: theme.surface, opacity: held ? 0.4 : 1 }]}>
              <Ionicons name="close" size={18} color={theme.textSecondary} />
            </Pressable>
          </>
        )}
      </Animated.View>
    </View>
  );
}

const GUEST_CAPTION = L('가입 없이 · 자동 결제 없음', 'No sign-up · No auto-renewal');

function SheetLink({ title, link, onPress }: { title: string; link?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole={link ? 'link' : 'button'} onPress={onPress} style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}>
      <AppText variant="smallStrong" color="textSecondary">
        {title}
      </AppText>
    </Pressable>
  );
}

/** 큰 제목 — 별표(**) 사이만 마음 색. 문장을 쪼개지 않아 다른 언어 번역도 제 어순대로 들어간다 */
function Title({ text, beside }: { text: string; beside: boolean }) {
  const theme = useTheme();
  return (
    <AppText accessibilityRole="header" accessibilityLabel={text.replace(/\*\*/g, '').replace(/\n/g, ' ')} style={[styles.title, beside ? styles.besideClose : null]}>
      {text.split('**').map((part, i) => (i % 2 ? <Text key={i} style={{ color: theme.heart }}>{part}</Text> : part))}
    </AppText>
  );
}

// ── 글 ────────────────────────────────────────

/** 제목 두 줄 안에 들어가는 이름 길이 */
const NAME_MAX = 10;

/** 화면에 부를 이름 — 모르거나 비밀 상담이면 null. 길면 띄어 쓴 데서 자르고(「Maximilian from work」 → 「Maximilian」), 띄어 쓴 데가 없으면 줄인다 */
function nameOf(crush: Crush | undefined): string | null {
  if (!crush || crush.secret || isUnnamedCrush(crush.name)) return null;
  const chars = Array.from(crush.name.trim());
  if (!chars.length) return null;
  if (chars.length <= NAME_MAX) return chars.join('');
  const space = chars.lastIndexOf(' ', NAME_MAX);
  return space > 1 ? chars.slice(0, space).join('') : `${chars.slice(0, NAME_MAX - 1).join('')}…`;
}

const isFresh = (at: number) => Date.now() - at < FRESH_MS;

function eyebrowText(name: string | null, at: number): string {
  const when = isFresh(at) ? L('방금 분석 끝', 'Just analyzed') : L(`${relativeTime(at)} 분석`, `Analyzed ${relativeTime(at)}`);
  return `${name ? L(`${name}님 대화`, `Your chat with ${name}`) : L('그 사람과의 대화', 'Your chat')} · ${when}`;
}

interface HeadlineInput {
  reason: PaywallReason;
  crush: Crush | undefined;
  answer: LockedAnswer | null;
  asked: Asked;
  /** 방금 받은 답인지 */
  fresh: boolean;
  guest: boolean;
  signup: boolean;
  paused: boolean;
  resumes: boolean;
}

/** 제목과 그 아래 한 줄 */
function headline({ reason, crush, answer, asked, fresh, guest, signup, paused, resumes }: HeadlineInput): { title: string; lead?: string } {
  if (paused) return { title: L('지금 답장이 잠시 멈춰 있어요', 'Replies are paused right now'), lead: L('고쳐질 때까지 이용권은 팔지 않을게요.', "We won't sell passes until it's fixed.") };
  if (signup) {
    if (!answer)
      return {
        title: L('가입하면 **무료로** 이어져요', 'Sign up to keep going **for free**'),
        lead: resumes
          ? L(`무료 ${SIGNUP_BONUS}회를 바로 드려요. 방금 질문부터 이어서 답할게요.`, `Get ${SIGNUP_BONUS} more free sessions now. We'll start with what you just asked.`)
          : L(`무료 ${SIGNUP_BONUS}회를 바로 드리고, 매일 1회씩 채워져요.`, `Get ${SIGNUP_BONUS} free sessions now, plus 1 more every day.`),
      };
    return {
      title: answer.kind === 'advice' ? L('이 답, **무료로** 열 수 있어요', 'Unlock this answer **for free**') : L('이 답장, **무료로** 열 수 있어요', 'Unlock this reply **for free**'),
      lead: L(`가입하면 바로 열리고, ${SIGNUP_BONUS}번 더 물어볼 수 있어요`, `Sign up to open it now and get ${SIGNUP_BONUS} more free`),
    };
  }
  const name = nameOf(crush);
  // 이름이 길면 줄을 강제로 바꾸지 않는다 — 두 줄에 들어가게. 색을 준 말은 줄 끝에서 쪼개지지 않게 붙여 둔다(줄바꿈 없는 띄어쓰기)
  const br = name && Array.from(name).length > 8 ? ' ' : '\n';
  // 글로 물은 사람이 사는 것은 「추천 답장」 하나가 아니라 이어서 계속 묻기다 — 방금 물은 것의 답이라고 말한다
  if (answer && asked === 'text') return { title: L(`${fresh ? '방금 물은' : '물어본'} 것,\n답이 나왔어요`, 'Your answer is ready') };
  if (answer?.kind === 'reply') {
    if (asked === 'more') return { title: L(`**새 답장 ${answer.replies}개**를\n더 골라 뒀어요`, `**${answer.replies} fresh replies**\nare ready`) };
    return { title: name ? L(`${name}님에게 보낼${br}**추천\u00a0답장**이 나왔어요`, `Your **best reply**\nto ${name} is ready`) : L('그 사람에게 보낼\n**추천 답장**이 나왔어요', 'Your **best reply** is ready') };
  }
  if (answer?.kind === 'advice') return { title: name ? L(`${name}님 이야기,${br}답이 나왔어요`, 'Your answer is ready') : L('물어본 이야기,\n답이 나왔어요', 'Your answer is ready') };
  if (answer?.kind === 'report')
    return { title: name ? L(`${name}님 **속마음\u00a0결과서**가${br}완성됐어요`, `Your **deep report**\non ${name} is ready`) : L('**속마음 결과서**가\n완성됐어요', 'Your **deep report** is ready') };
  // 보여 줄 답이 없다 — 미리보기도 다 썼거나 연습·속마음처럼 아직 만들지 않은 것. 무엇을 얻는지 한 줄
  switch (reason) {
    case 'report':
      return { title: L('**속마음 결과서**로\n한 번에 읽어 볼까요?', 'Want the full picture?\nGet a **deep report**'), lead: L('근거와 보낼 말, 2주 계획까지 한 건으로 정리해 드려요.', 'Clues, texts to send and a 2-week plan, all in one.') };
    case 'mind':
      return { title: name ? L(`${name}님 속마음,${br}지금 열어 볼까요?`, `Want to read\n${name}'s mind now?`) : L('그 사람 속마음,\n지금 열어 볼까요?', 'Want to read\ntheir mind now?'), lead: L('하루 무제한이면 궁금한 만큼 물어볼 수 있어요.', 'Go unlimited for 24 hours and ask as much as you want.') };
    case 'practice':
      return { title: L('연습, 이어서 해 볼까요?', 'Keep practicing?'), lead: L('하루 무제한이면 횟수 걱정 없이 연습할 수 있어요.', 'Go unlimited for 24 hours and practice as much as you want.') };
    case 'regenerate':
      return { title: L('다른 답장도 더 볼까요?', 'Want to see more replies?'), lead: L('하루 무제한이면 마음에 들 때까지 새로 받을 수 있어요.', 'Go unlimited for 24 hours and keep going till one feels right.') };
    default:
      return {
        title: guest ? L('무료 맛보기를 다 썼어요', "You've used your free session") : L('오늘 무료를 다 썼어요', "You're out of free sessions today"),
        lead: resumes ? L('하루 무제한이면 방금 질문부터 바로 이어져요.', "Go unlimited for 24 hours and we'll start with what you just asked.") : L('하루 무제한이면 지금 바로 이어서 물어볼 수 있어요.', 'Go unlimited for 24 hours and keep asking right now.'),
      };
  }
}

/** 다 열고 나서 잠깐 보이는 글 */
function doneText({ report, opened, answer, bought, resumes, until, left }: { report: boolean; opened: boolean; answer: LockedAnswer | null; bought: boolean; resumes: boolean; until?: number; left: number }): { title: string; body: string } {
  const title = report
    ? opened
      ? L('결과서를 열었어요', 'Your report is open')
      : L('결과서 1건을 넣어 뒀어요', '1 deep report added')
    : opened
      ? answer?.kind === 'advice'
        ? L('답을 열었어요', 'Your answer is open')
        : L('답장을 열었어요', 'Your reply is open')
      : bought
        ? L('이제 마음껏 물어봐요', "You're all set")
        : L('이제 이어서 물어봐요', "You're good to go");
  // 막혔던 질문이 뒤에서 이어지고 있으면 그 1회는 남은 횟수에서 뺀다
  const free = left - (resumes ? 1 : 0);
  const body = [
    until ? L(`${formatPassEnd(until, Date.now())}까지 무제한이에요`, `Unlimited until ${formatPassEnd(until, Date.now())}`) : null,
    !bought && free > 0 ? L(`무료 ${free}회가 더 남았어요`, `${free} more free ${free === 1 ? 'session' : 'sessions'} left`) : null,
    resumes ? L('방금 질문부터 이어서 볼게요', "Starting with what you just asked") : null,
  ].filter(Boolean);
  return { title, body: body.join(' · ') };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, justifyContent: 'flex-end' },
  dim: { backgroundColor: 'rgba(10,10,14,0.45)' },
  sheet: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: Spacing.sm + 2, paddingHorizontal: 20 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: Spacing.md + 2 },
  close: { position: 'absolute', right: Spacing.lg, top: Spacing.xl - 4, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  // 값·버튼은 늘 보이고, 글자를 크게 쓰는 기기에서는 위쪽만 스크롤된다
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: Spacing.md + 2, paddingBottom: Spacing.md + 2 },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 44, marginBottom: 6 },
  eyebrowText: { fontSize: 13, lineHeight: 18, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.6 },
  /** 작은 줄이 없으면 제목이 닫기 버튼 옆에 온다 */
  besideClose: { paddingRight: 40 },
  lead: { fontSize: 15, lineHeight: 22, marginTop: Spacing.xs },
  back: { alignSelf: 'flex-start' },
  rows: { gap: Spacing.sm },
  holder: { height: 64, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
  actions: { gap: Spacing.sm },
  notice: { borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
  clock: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  links: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.xs },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md },
  pressed: { opacity: 0.6 },
  or: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2, marginTop: Spacing.xs },
  line: { flex: 1, height: 1 },
  guestRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, borderWidth: 1, borderRadius: 16, paddingHorizontal: Spacing.md + 2, paddingVertical: Spacing.sm + 2, minHeight: 56 },
  guestPrice: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3 },
  done: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.md, paddingBottom: Spacing.xl },
  doneIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.xs },
});
