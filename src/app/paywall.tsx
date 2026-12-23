/**
 * 결제 화면 — 이용권을 모두 보는 곳. 구경 온 사람(마이 「이용권 보기」), 이용권이 곧 끝나는 사람(renew),
 * 결제 시트에서 「다른 이용권」을 누른 사람이 본다. 막힌 순간은 그 자리에서 올라오는 시트(app/unlock.tsx)가 맡는다 (lib/billing/paywall-route).
 *
 * - 누구에게나 이용권 줄과 결제 버튼을 보인다. 비회원에게는 그 위에 가입 한 줄(무료 3회)을 먼저 둔다
 * - 무료를 한 번도 안 쓴 사람은 「먼저 무료로 받아 보기」가 주 버튼이다. 줄을 고르면 결제 버튼으로 바뀐다
 * - 웹에는 결제가 없어 앱 받기를 권한다
 */
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SignupCard, SignupStrip } from '@/components/auth/signup-card';
import { askedOf, type Asked } from '@/components/billing/locked-answer';
import { buyTitle, finePrint, PLAN_NAMES, planCaption, planNote, planTerms } from '@/components/billing/plan-text';
import { PlanRow } from '@/components/billing/plan-row';
import { useCheckout } from '@/components/billing/use-checkout';
import { useCloseSelf } from '@/components/billing/use-close-self';
import { formatClock, GradientButton } from '@/components/brand/brand';
import { CelebrationProvider, useCelebrate } from '@/components/fx/celebration';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Screen, useScreenTopInset } from '@/components/ui/screen';
import { useToast } from '@/components/ui/toast';
import { RESEARCH_SHORT, RESEARCH_SHORT_EN } from '@/constants/brand';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { usePlanProducts } from '@/hooks/use-plan-products';
import { hasPendingResume } from '@/hooks/use-resume-after-paywall';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { STORE_LABEL, STORE_URL, downloadDevice, type DownloadStore } from '@/lib/app-download';
import type { LinkResult } from '@/lib/auth';
import { productOf } from '@/lib/billing/catalog';
import { couponSupported } from '@/lib/billing/coupon';
import { isUnlimited, useQuota } from '@/lib/billing/gate';
import { billingSupported, type PlanProduct } from '@/lib/billing/iap';
import { openAsked, type PaywallContext, type PaywallReason } from '@/lib/billing/paywall-route';
import { pendingOf } from '@/lib/billing/pending';
import { CREDITS_PER_PACK, SIGNUP_BONUS, type SellingPlan } from '@/lib/billing/plans';
import { formatPassEnd, PREMIUM_PLAN_NAMES, premiumUntilSentence, quotaLabel, reportsLeft } from '@/lib/billing/quota';
import { priceNumber } from '@/lib/billing/sale';
import { APP_CONFIG } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { authAvailable } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';

/** 이용권으로 얻는 것 — 하루·7일 이용권에 모두 들어 있는 것만 (속마음 결과서는 줄에 따로 적는다) */
const BENEFITS = L(
  ['이 대화가 끝날 때까지 몇 번이든 물어보기', '캡처마다 관심도와 그렇게 본 근거', '속마음 카드·연애 연습도 횟수 걱정 없이'],
  ['Keep asking until this chat is sorted', 'Interest level with the clues behind it', 'Mind reads and practice chats, no limits'],
);

/** 앞에 보이는 두 줄과 「다른 이용권」 뒤에 접어 두는 것 */
function plansFor(reason: PaywallReason): { main: SellingPlan[]; more: SellingPlan[] } {
  // 결과서를 보려던 사람에게는 결과서가 들어 있는 것만 — 하루 이용권·횟수권은 사도 결과서가 열리지 않는다
  if (reason === 'report') return { main: ['report', 'pass7'], more: ['year'] };
  // 이용권이 곧 끝나 더 쓰려는 사람에게는 긴 것부터
  return { main: reason === 'renew' ? ['pass7', 'day'] : ['day', 'pass7'], more: ['report', 'credits', 'year'] };
}

export default function Paywall() {
  // 아이폰은 이 화면이 앱 위의 창이라 루트의 축하 효과가 뒤에 가려진다 — 화면 안에 하나 더 둔다
  return (
    <CelebrationProvider>
      <PaywallScreen />
    </CelebrationProvider>
  );
}

function PaywallScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const celebrate = useCelebrate();
  const params = useLocalSearchParams<{ reason?: string; more?: string } & PaywallContext>();
  const reason = (params.reason ?? 'my') as PaywallReason;
  const target = { crushId: params.crushId, messageId: params.messageId };

  const premium = useAppStore((s) => s.premium);
  const passUntil = useAppStore((s) => s.wallet.passUntil);
  const ownsReport = useAppStore((s) => reportsLeft(s.wallet) > 0);
  const [asked] = useState<Asked>(() => (reason === 'report' || !target.crushId ? 'none' : askedOf(useAppStore.getState().messages[target.crushId], target.messageId)));
  const used = useAppStore((s) => s.usage.total > 0);
  const guest = useAppStore((s) => authAvailable && s.member == null);
  const quota = useQuota();
  const active = quota.kind === 'premium' && premium != null;
  // 막혀서 온 요청이 기다리고 있으면 결제·가입하는 순간 저절로 이어진다 (use-resume-after-paywall)
  const [resumes] = useState(() => hasPendingResume());
  const { main, more } = plansFor(reason);
  // 접힌 것 가운데 결제 승인을 기다리는 것이 있으면 펼쳐 둔다 — 못 보고 또 사지 않게
  const [expanded, setExpanded] = useState(() => {
    const pending = pendingOf(useAppStore.getState().pendingPurchase, Date.now());
    return params.more === '1' || (pending != null && more.includes(pending.plan));
  });
  const [done, setDone] = useState<{ plan: SellingPlan; opened: boolean } | null>(null);

  const products = usePlanProducts();
  const checkout = useCheckout({ surface: 'paywall', reason, asked, plans: expanded ? [...main, ...more] : main, more: expanded ? [] : more, selling: billingSupported && !active && !done });
  const { offers, folded, chosen, waiting, approved, saleLeft } = checkout;
  // 결제가 진행 중일 때 닫으면 결제창이 뒤늦게 뜨거나, 다시 열어 두 번 사게 된다
  const held = checkout.holding && !done;
  const { close } = useCloseSelf(held);
  // 웹에는 파는 것이 없으니 「팔지 않을게요」도 하지 않는다
  const stopped = billingSupported && checkout.stopped;
  // 무료를 한 번도 안 써 본 사람에게는 써 보기를 먼저 — 줄을 직접 고르면 결제 버튼으로 바뀐다
  const tryFirst = !used && quota.remaining > 0 && !isUnlimited(quota) && checkout.picked == null;

  const finish = (plan: SellingPlan) => {
    checkout.settle('bought');
    const owned = reportsLeft(useAppStore.getState().wallet);
    openAsked(reason, target);
    // 1년권 말고는 충전되는 순간 앱 전체의 결제 이벤트(app/_layout.tsx)가 진동을 냈다
    if (plan === 'year') haptic.celebrate();
    celebrate({ kind: 'confetti', count: 32, haptic: false });
    setDone({ plan, opened: reportsLeft(useAppStore.getState().wallet) < owned });
  };
  const buy = async () => {
    const plan = await checkout.buy();
    if (plan) finish(plan);
  };
  // 승인을 기다리던 결제가 화면을 보고 있는 동안 승인되면 그때 마무리한다
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  useEffect(() => {
    if (approved) finishRef.current(approved);
  }, [approved]);

  const signedUp = (result: LinkResult) => {
    checkout.settle('signup');
    openAsked(reason, target);
    haptic.celebrate();
    close();
    toast.show(result.bonus ? L(`가입 완료! 무료 코칭 ${SIGNUP_BONUS}회를 받았어요`, `You're in! ${SIGNUP_BONUS} free sessions added`) : L('로그인했어요.', 'Signed in.'), 'success');
  };

  const restore = async () => {
    if (!(await checkout.restore())) return;
    checkout.settle('bought');
    openAsked(reason, target);
    toast.show(L('구매 내역을 복원했어요.', 'Purchases restored.'), 'success');
    close();
  };

  if (done) return <PurchaseDone {...done} onClose={close} />;

  const now = Date.now();
  const extending = passUntil > now;
  const selling = billingSupported && !active && !stopped;
  // 결과서를 팔지 않는 스토어에서는 아직 본 적 없는 상품 이름을 꺼내지 않는다
  const reports = ownsReport || productOf(products, 'report') != null || productOf(products, 'pass7') != null;
  const head = active
    ? {
        title: L('프리미엄 이용 중이에요', "You're on Premium"),
        lead: [L(`${PREMIUM_PLAN_NAMES[premium.plan]}으로 모든 기능을 무제한으로 쓰고 있어요.`, `Your ${PREMIUM_PLAN_NAMES[premium.plan]} gives you unlimited access to everything.`), premiumUntilSentence(premium)].filter(Boolean).join(' '),
      }
    : headline({ reason, guest, stopped, exhausted: quota.remaining <= 0, passUntil, products });

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <Screen sheet safeTop safeBottom={false} contentStyle={styles.content}>
        <Pressable accessibilityRole="button" accessibilityLabel={L('닫기', 'Close')} disabled={held} onPress={close} hitSlop={8} style={[styles.close, { backgroundColor: theme.surface, opacity: held ? 0.4 : 1 }]}>
          <Ionicons name="close" size={20} color={theme.textSecondary} />
        </Pressable>

        <Animated.View entering={FadeInDown.duration(280)} style={styles.head}>
          <AppText accessibilityRole="header" style={styles.headline}>
            {head.title}
          </AppText>
          {head.lead ? <AppText color="textSecondary">{head.lead}</AppText> : null}
          {/* 곧 끝나서 온 사람에게는 제목이 이미 언제 끝나는지 말한다 */}
          {!active && reason !== 'renew' && (quota.kind === 'team' || quota.kind === 'pass' || (quota.credits ?? 0) > 0) ? (
            <AppText variant="caption" color="textSecondary" weight="600">
              {L('지금', 'Now')}: {quotaLabel(quota)}
            </AppText>
          ) : null}
          {resumes && selling ? (
            <View style={styles.resume}>
              <Ionicons name="checkmark-circle" size={16} color={theme.primary} />
              <AppText variant="small" color="primary" weight="600" style={styles.flex}>
                {L('이용권을 사면 방금 보낸 요청이 바로 이어져요', 'Get a pass and your last request picks right back up')}
              </AppText>
            </View>
          ) : null}
        </Animated.View>

        {!active && !stopped && !params.more ? (
          <View style={styles.benefits}>
            {BENEFITS.map((benefit) => (
              <View key={benefit} style={styles.benefit}>
                <Ionicons name="checkmark" size={17} color={theme.primary} />
                <AppText variant="small" style={styles.flex}>
                  {benefit}
                </AppText>
              </View>
            ))}
          </View>
        ) : null}

        {/* 이미 무제한으로 쓰는 비회원에게 「무료 3회 먼저」는 권하지 않는다 */}
        {guest && !isUnlimited(quota) && !stopped ? billingSupported ? <SignupStrip onDone={signedUp} /> : <SignupCard onDone={signedUp} /> : null}

        {selling && checkout.loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={theme.primary} />
          </View>
        ) : null}
        {selling && offers.length ? (
          <Animated.View entering={FadeInDown.delay(60).duration(280)} style={styles.plans} accessibilityRole="radiogroup">
            {offers.map((offer) => (
              <PlanRow
                key={offer.plan}
                offer={offer}
                title={PLAN_NAMES[offer.plan]}
                caption={planCaption(offer.plan, now, passUntil, { keepAsking: asked === 'text' })}
                note={planNote(offer.plan, offer.product, { reports })}
                selected={!tryFirst && offer.plan === chosen?.plan}
                onPress={() => {
                  haptic.select();
                  checkout.pick(offer.plan);
                }}
              />
            ))}
            {folded.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={L('다른 이용권 보기', 'See other passes')}
                onPress={() => {
                  haptic.select();
                  track('paywall_more', { reason });
                  setExpanded(true);
                }}
                style={styles.moreRow}>
                <View style={styles.flex}>
                  <AppText variant="smallStrong" color="textSecondary">
                    {L('다른 이용권 보기', 'See other passes')}
                  </AppText>
                  <AppText variant="caption" color="textTertiary">
                    {folded.map((offer) => PLAN_NAMES[offer.plan]).join(' · ')}
                  </AppText>
                </View>
                <Ionicons name="chevron-down" size={16} color={theme.textTertiary} />
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}

        {selling && chosen && !tryFirst ? (
          <AppText variant="caption" color="textSecondary" style={styles.fine}>
            {finePrint(chosen.plan, chosen.price, { onSale: chosen.regular != null, reports })}
            {chosen.plan === 'year' ? (
              <Text accessibilityRole="link" onPress={() => void Linking.openURL(`${APP_CONFIG.termsUrl}#year`).catch(() => {})} style={styles.underline}>
                {L(' 1년권 약관 전문 보기', ' Read the full 1-year pass terms')}
              </Text>
            ) : null}
          </AppText>
        ) : null}

        {!billingSupported && !active ? <AppDownload reason={reason} /> : null}

        <View style={styles.links}>
          {billingSupported && !active ? <FootLink title={checkout.busy === 'restore' ? L('복원 중…', 'Restoring…') : L('구매 복원', 'Restore purchases')} disabled={checkout.busy != null} onPress={() => void restore()} /> : null}
          {couponSupported && !active ? <FootLink title={L('쿠폰 코드', 'Coupon')} onPress={() => router.push('/coupon')} /> : null}
          <FootLink title={L('이용약관', 'Terms')} link onPress={() => void Linking.openURL(APP_CONFIG.termsUrl).catch(() => {})} />
          <FootLink title={L('개인정보 처리방침', 'Privacy')} link onPress={() => void Linking.openURL(APP_CONFIG.privacyUrl).catch(() => {})} />
        </View>
        <AppText variant="caption" color="textTertiary" align="center">
          {L(RESEARCH_SHORT, RESEARCH_SHORT_EN)}
        </AppText>
      </Screen>

      {active || billingSupported ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + Spacing.md, backgroundColor: theme.background, borderTopColor: theme.separator }]}>
          {checkout.notice ? (
            <View accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: theme.surface }]}>
              <AppText variant="small" color={checkout.notice.kind === 'error' ? 'danger' : 'textSecondary'} align="center">
                {checkout.notice.text}
              </AppText>
            </View>
          ) : null}
          {active ? (
            <GradientButton title={L('확인', 'Done')} onPress={close} />
          ) : stopped ? (
            <GradientButton title={L('닫기', 'Close')} onPress={close} />
          ) : waiting ? (
            <>
              <Button variant="secondary" title={L('알겠어요', 'Got it')} onPress={close} />
              <View style={styles.links}>
                <FootLink title={L('다른 방법으로 결제', 'Pay another way')} onPress={checkout.stopWaiting} />
              </View>
            </>
          ) : tryFirst ? (
            <>
              <GradientButton title={L('먼저 무료로 받아 보기', 'Try it free first')} onPress={() => router.replace('/start')} />
              <AppText variant="caption" color="textSecondary" align="center">
                {L('답장을 받아 보고 골라도 늦지 않아요', 'Get your first reply, then decide')}
              </AppText>
            </>
          ) : chosen ? (
            <>
              {/* 화면에서 색이 찬 버튼은 이것 하나 — 무엇을 얼마에 사는지 버튼이 말한다 */}
              <GradientButton title={buyTitle(chosen.plan, chosen.price)} onPress={() => void buy()} loading={checkout.busy === 'purchase'} disabled={checkout.busy != null} />
              <AppText variant="caption" color="textSecondary" align="center">
                {saleLeft != null ? <Text style={[styles.clock, { color: theme.heart }]}>{L(`특가 ${formatClock(saleLeft)} 남음`, `Deal ends in ${formatClock(saleLeft)}`)}</Text> : null}
                {saleLeft != null ? ' · ' : null}
                {planTerms(chosen.plan, { onSale: chosen.regular != null, extending })}
              </AppText>
            </>
          ) : checkout.loading ? (
            <GradientButton title={L('값을 불러오는 중', 'Loading prices')} disabled />
          ) : (
            // 확인되지 않은 상품의 결제창은 열지 않는다 — 다시 묻는 것이 주 버튼이 된다
            <>
              <GradientButton title={L('이용권 다시 불러오기', 'Load passes again')} onPress={checkout.reload} />
              <AppText variant="caption" color="textSecondary" align="center">
                {checkout.fixHint ?? L('스토어에서 이용권을 아직 받지 못했어요.', "Couldn't load passes from the store yet.")}
              </AppText>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** 들어온 까닭에 맞는 제목과 사실 한 줄 */
function headline({ reason, guest, stopped, exhausted, passUntil, products }: { reason: PaywallReason; guest: boolean; stopped: boolean; exhausted: boolean; passUntil: number; products: PlanProduct[] | null }): { title: string; lead?: string } {
  if (stopped) return { title: L('지금 답장이 잠시 멈춰 있어요', 'Replies are paused right now'), lead: L('고쳐질 때까지 이용권은 팔지 않을게요.', "We won't sell passes until it's fixed.") };
  const now = Date.now();
  if (reason === 'renew') {
    const cheaper = cheaperThanDays(products);
    return {
      title: passUntil > now ? L(`무제한이 ${formatPassEnd(passUntil, now)}에 끝나요`, `Your pass ends at ${formatPassEnd(passUntil, now)}`) : L('무제한이 끝났어요', 'Your pass has ended'),
      lead: cheaper ? L(`7일 이용권은 하루 이용권 ${cheaper}번 값보다 싸고, 속마음 결과서도 1건 들어 있어요.`, `The 7-day pass costs less than ${cheaper} 24-hour passes and comes with 1 deep report.`) : undefined,
    };
  }
  if (reason === 'my' || !exhausted) return { title: L('오늘 밤 그 대화,\n끝날 때까지 옆에 있을게요', "That chat tonight?\nI'm with you till the end") };
  // 결제 시트에서 「다른 이용권」을 누르고 온 사람, 웹에서 무료를 다 쓴 사람
  if (billingSupported) return { title: L('필요한 만큼만 골라요', 'Pick what you need'), lead: L('한 번만 결제돼요. 자동 결제는 없어요.', 'One-time payments. No auto-renewal.') };
  return guest
    ? { title: L('무료 맛보기를 다 썼어요', "You've used your free session"), lead: L(`가입하면 무료 코칭 ${SIGNUP_BONUS}회를 바로 더 드리고, 그 뒤로도 매일 1회씩 채워져요.`, `Sign up for ${SIGNUP_BONUS} more free sessions now, plus 1 every day after that.`) }
    : { title: L('오늘 무료를 다 썼어요', "You're out of free sessions today"), lead: L('무료 1회는 내일 다시 채워져요.', 'You get 1 more free session tomorrow.') };
}

/** 7일 이용권이 하루 이용권 몇 번 값보다 싼지 — 스토어가 준 두 값으로만 계산한다. 모르거나 싸지 않으면 null */
function cheaperThanDays(products: PlanProduct[] | null): number | null {
  const day = productOf(products, 'day');
  const week = productOf(products, 'pass7');
  const one = day ? priceNumber(day) : null;
  const all = week ? priceNumber(week) : null;
  if (!one || !all || day?.currency !== week?.currency) return null;
  const times = Math.ceil(all / one);
  return times < 7 && times * one > all ? times : null;
}

function FootLink({ title, link, disabled, onPress }: { title: string; link?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole={link ? 'link' : 'button'} disabled={disabled} onPress={onPress} style={styles.link}>
      <AppText variant="caption" color="textSecondary">
        {title}
      </AppText>
    </Pressable>
  );
}

/** 결제 완료 — 무엇이 시작됐는지. opened: 산 결과서 1건으로 보려던 결과서를 이미 열었는지 */
function PurchaseDone({ plan, opened, onClose }: { plan: SellingPlan; opened: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const top = useScreenTopInset(true);
  const passUntil = useAppStore((s) => s.wallet.passUntil);
  const [now] = useState(() => Date.now());
  const until = formatPassEnd(passUntil, now);
  const text: Record<SellingPlan, { title: string; body: string }> = L(
    {
      day: { title: '하루 무제한 시작!', body: `${until}까지 마음껏 물어봐요.` },
      pass7: { title: '7일 무제한 시작!', body: opened ? `${until}까지 마음껏 물어봐요. 속마음 결과서도 열었어요.` : `${until}까지 마음껏 물어봐요. 속마음 결과서 1건도 넣어 뒀어요.` },
      report: { title: opened ? '결과서를 열었어요' : '속마음 결과서 1건을\n넣어 뒀어요', body: '오늘 하루는 코칭도 무제한이에요.' },
      year: { title: '1년 무제한 시작!', body: '이제 횟수 걱정 없이 마음껏 물어봐요.' },
      credits: { title: `횟수권 ${CREDITS_PER_PACK}회 충전!`, body: '필요할 때 한 번씩 꺼내 써요.' },
    },
    {
      day: { title: 'Your 24 hours start now!', body: `Ask away until ${until}.` },
      pass7: { title: 'Your 7 days start now!', body: opened ? `Ask away until ${until}. Your deep report is open too.` : `Ask away until ${until}. We added 1 deep report too.` },
      report: { title: opened ? 'Your report is open' : '1 deep report added', body: 'Coaching is unlimited for 24 hours too.' },
      year: { title: 'Your year starts now!', body: 'No more limits. Ask away.' },
      credits: { title: `${CREDITS_PER_PACK} credits added!`, body: 'Use them whenever you need.' },
    },
  );
  return (
    <View style={[styles.flex, { backgroundColor: theme.background, paddingTop: top + Spacing.xxl, paddingBottom: insets.bottom + Spacing.lg }]}>
      <View style={styles.doneBody} accessibilityLiveRegion="polite">
        <Animated.View entering={ZoomIn.duration(260)} style={[styles.doneIcon, { backgroundColor: theme.primary }]}>
          <Ionicons name="checkmark" size={40} color={Brand.onBrand} />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(120).duration(280)} style={styles.doneTexts}>
          <AppText accessibilityRole="header" align="center" style={styles.doneTitle}>
            {text[plan].title}
          </AppText>
          <AppText color="textSecondary" align="center">
            {text[plan].body}
          </AppText>
        </Animated.View>
      </View>
      <View style={styles.doneFoot}>
        <GradientButton title={L('바로 이어서 하기', 'Keep going')} onPress={onClose} />
      </View>
    </View>
  );
}

/**
 * 웹에는 결제가 없으니 보고 있는 기기에 맞는 스토어로 앱 받기를 권한다.
 * 아이폰·아이패드는 App Store, 안드로이드는 Google Play 버튼 하나, 컴퓨터는 둘을 나란히.
 */
function AppDownload({ reason }: { reason: PaywallReason }) {
  const theme = useTheme();
  const toast = useToast();
  const [device] = useState(downloadDevice);
  const desktop = device === 'desktop';
  const stores: DownloadStore[] = desktop ? ['ios', 'android'] : [device];

  const open = (store: DownloadStore) => {
    track('app_download_click', { store, reason });
    Linking.openURL(STORE_URL[store]).catch(() => toast.show(L(`${STORE_LABEL[store]}를 열지 못했어요.`, `Couldn't open ${STORE_LABEL[store]}.`), 'error'));
  };

  return (
    <View style={styles.download}>
      <View style={[styles.webNotice, { backgroundColor: theme.surface }]}>
        <AppText variant="smallStrong" align="center">
          {L('이용권은 앱에서 결제할 수 있어요', 'Passes are available in the app')}
        </AppText>
        <AppText variant="caption" color="textSecondary" align="center">
          {L(
            `${desktop ? '휴대폰에 앱을 받아' : `${STORE_LABEL[device]}에서 앱을 받아`} 결제하면 횟수 제한 없이 바로 이어서 코칭받을 수 있어요.`,
            `${desktop ? 'Get the app on your phone' : `Get the app on ${STORE_LABEL[device]}`} and grab a pass to keep coaching with no limits.`,
          )}
        </AppText>
      </View>
      <View style={desktop ? styles.storeRow : null}>
        {stores.map((store) => (
          <Button
            key={store}
            variant="brand"
            title={desktop ? STORE_LABEL[store] : L(`${STORE_LABEL[store]}에서 앱 받기`, `Get it on ${STORE_LABEL[store]}`)}
            icon={<Ionicons name={store === 'ios' ? 'logo-apple' : 'logo-google-playstore'} size={18} color={Brand.onBrand} />}
            onPress={() => open(store)}
            style={desktop ? styles.flex : undefined}
          />
        ))}
      </View>
      {desktop ? (
        <AppText variant="caption" color="textSecondary" align="center">
          {L('휴대폰에서 이 페이지를 열면 기기에 맞는 스토어로 바로 안내해 드려요.', "Open this page on your phone and we'll take you to the right store.")}
        </AppText>
      ) : null}
      {Platform.OS === 'web' ? (
        <AppText variant="caption" color="textTertiary" align="center">
          {L(`웹에서도 ${authAvailable ? '가입하면 ' : ''}매일 무료 코칭이 충전돼요.`, `Free coaching refills daily on the web too${authAvailable ? ' when you sign up' : ''}.`)}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: Spacing.lg + 4, paddingBottom: Spacing.xl },
  close: { alignSelf: 'flex-end', width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: -Spacing.md },
  head: { gap: Spacing.sm },
  headline: { fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.6 },
  resume: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  benefits: { gap: Spacing.sm, paddingHorizontal: 2 },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  loading: { alignItems: 'center', paddingVertical: Spacing.xl },
  plans: { gap: Spacing.sm },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 56, paddingHorizontal: Spacing.md },
  fine: { lineHeight: 18 },
  underline: { textDecorationLine: 'underline' },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.sm },

  footer: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, gap: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  notice: { borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
  clock: { fontWeight: '600', fontVariant: ['tabular-nums'] },

  doneIcon: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  doneBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.lg, paddingHorizontal: Spacing.xl },
  doneTexts: { alignItems: 'center', gap: Spacing.sm },
  doneTitle: { fontSize: 26, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6 },
  doneFoot: { paddingHorizontal: Spacing.lg },

  download: { gap: Spacing.md },
  webNotice: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.xs },
  storeRow: { flexDirection: 'row', gap: Spacing.sm },
});
