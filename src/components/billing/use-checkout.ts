import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useRemaining } from '@/components/brand/brand';
import type { Asked } from '@/components/billing/locked-answer';
import { useSaleOffer } from '@/hooks/use-day-offer';
import { usePlanProducts } from '@/hooks/use-plan-products';
import { paywallClosed, paywallOpened } from '@/hooks/use-resume-after-paywall';
import { track } from '@/lib/analytics';
import { fullyLoaded, priceText, productOf } from '@/lib/billing/catalog';
import { billingSupported, lastStoreProblem, purchasePlan, type PlanProduct } from '@/lib/billing/iap';
import { aiStopped } from '@/lib/billing/outage';
import type { PaywallReason } from '@/lib/billing/paywall-route';
import { pendingOf } from '@/lib/billing/pending';
import type { SellingPlan } from '@/lib/billing/plans';
import { restorePurchases } from '@/lib/billing/restore';
import { isSaleActive, SALE_WINDOW_MS, saleWindow, shouldStartSale } from '@/lib/billing/sale';
import { storeFixHint } from '@/lib/billing/store-hint';
import { L } from '@/lib/i18n';
import { authAvailable } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';

/** 스토어에 닿지 못했거나 빠진 이용권이 있을 때 저절로 다시 묻는 횟수 (그다음은 「다시 불러오기」 버튼) */
const AUTO_RELOADS = 2;
/** 결제가 진행 중이면 이만큼은 화면을 닫지 못하게 한다 — 스토어가 끝내 답하지 않아도 갇히지 않게 그 뒤에는 풀어 준다 */
export const HOLD_MS = 20 * 1000;

/**
 * 결제창을 닫고 돌아왔을 때 버튼 위에 한 번 — 등록한 카드가 없어 그만두는 사람에게 다른 길을 알린다.
 * 그 기기의 스토어 이야기만 한다 (아이폰 화면에 다른 스토어 이름을 적으면 심사에서 거절된다 — 2.3.10)
 */
export const cancelHint = (os: string): string =>
  os === 'ios'
    ? L('카드가 없어도 휴대폰 요금·카카오페이로 낼 수 있어요\n(설정 › Apple 계정 › 결제 및 배송)', "You haven't been charged.")
    : L('카드가 없어도 결제 창에서 휴대폰 요금이나 카카오페이로 낼 수 있어요', 'No card? You can also pay with your\nGoogle Play balance.');

const WAITING = L(
  { opens: '결제 승인을 기다리고 있어요.\n승인되면 저절로 열려요.', starts: '결제 승인을 기다리고 있어요.\n승인되면 저절로 시작돼요.' },
  { opens: "Waiting for your payment to be approved. It'll open automatically.", starts: "Waiting for your payment to be approved. It'll start automatically." },
);

/** 지금 살 수 있는 이용권 한 줄 */
export interface PlanOffer {
  plan: SellingPlan;
  /** 지금 낼 값 — 「2,900원」처럼 그대로 적는 글 (특가면 특가) */
  price: string;
  /** 특가일 때 취소선으로 보일 정가. 특가가 아니면 null */
  regular: string | null;
  product: PlanProduct;
}

interface CheckoutOptions {
  surface: 'unlock' | 'paywall';
  reason: PaywallReason;
  /** 무엇을 하려다 막혔는지 (components/billing/locked-answer) — 어떤 순간에 팔리는지 재려고 남긴다 */
  asked: Asked;
  /** 이 화면이 파는 이용권 — 위에서부터. 처음에는 첫 줄을 고른다 */
  plans: readonly SellingPlan[];
  /** 접어 두는 이용권 — plans 가 하나도 없거나 모두 열리지 않으면 이것을 대신 판다 */
  more?: readonly SellingPlan[];
  /** 지금 값을 그리는지 — 이미 이용 중이면 false. false 인 동안에는 특가도 시작하지 않는다 */
  selling: boolean;
}

/**
 * 결제 시트(/unlock)와 결제 화면(/paywall)이 같이 쓰는 결제 한 벌 — 상품 확인과 다시 묻기, 특가 10분, 결제·취소·오류 안내, 이용 기록.
 * 화면은 무엇을 어떤 순서로 보일지만 정한다.
 */
export function useCheckout({ surface, reason, asked, plans, more = [], selling }: CheckoutOptions) {
  const setPremium = useAppStore((s) => s.setPremium);
  const startSaleOffer = useAppStore((s) => s.startSaleOffer);
  const saleStartedAt = useAppStore((s) => s.saleOfferStartedAt);
  const guest = useAppStore((s) => authAvailable && s.member == null);
  // AI 답이 멈춰 있으면 팔지 않는다 (lib/billing/outage)
  const stopped = useAppStore((s) => aiStopped(s.aiTrouble, Date.now()));
  const shown = selling && !stopped;

  const [attempt, setAttempt] = useState(0);
  /** 결제창이 열리지 않은 상품 — 그 줄을 빼고 다음 것을 권한다 */
  const [failed, setFailed] = useState<readonly string[]>([]);
  const [picked, setPicked] = useState<SellingPlan | null>(null);
  const [busy, setBusy] = useState<'purchase' | 'restore' | null>(null);
  const [holding, setHolding] = useState(false);
  // 스토어가 결제 승인을 기다리는 중이면 다시 누르게 하지 않는다 — 닫았다 다시 열어도 (lib/billing/pending)
  const pending = useAppStore((s) => s.pendingPurchase);
  const alive = pendingOf(pending, Date.now());
  const waiting = alive && plans.includes(alive.plan) ? alive : null;
  const granted = useAppStore((s) => s.wallet.granted);
  /** 이 화면을 보는 동안 기다린 이용권과, 그때까지 충전된 것들 */
  const [awaited, setAwaited] = useState(() => (waiting ? { plan: waiting.plan, granted } : null));
  // 아이폰에서는 이 화면이 앱 위의 창이라 토스트가 뒤에 가려진다 — 결과는 버튼 바로 위에 적는다
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const hinted = useRef(false);
  /** 결제 없이 닫았을 때 남길 것 (결제 흐름 분석) */
  const visit = useRef({ openedAt: Date.now(), plan: '', picked: false, result: 'none', done: false, sale: false, seen: false });

  // ── 상품 ──────────────────────────────────
  const loaded = usePlanProducts(attempt);
  const products = useMemo(() => loaded?.filter((p) => !failed.includes(p.productId)) ?? null, [loaded, failed]);
  /** 스토어에서 상품을 하나도 확인하지 못했다 */
  const unreachable = billingSupported && loaded != null && !loaded.some((p) => p.available === true);
  /** 확인된 것이 모두 열리지 않았다 */
  const allFailed = billingSupported && loaded != null && !unreachable && !products?.some((p) => p.available === true && !p.sale);
  /** 하나도 없거나, 하루 이용권이 빠졌거나, 한쪽 조회가 답을 받지 못했다 — 확인된 것은 팔면서 뒤에서 다시 묻는다 */
  const ask = billingSupported && loaded != null && !fullyLoaded(loaded);
  /** 스토어 앱이 오래됐거나 결제를 쓸 수 없는 기기면 할 일 — 다시 물어도 풀리지 않으니 바로 알린다 (lib/billing/store-hint) */
  const fixHint = unreachable ? storeFixHint(lastStoreProblem()) : null;
  const retrying = attempt < AUTO_RELOADS && !fixHint;
  // 스토어 연결 끊김·네트워크 오류는 잠깐 뒤 대부분 풀린다 — 두 번까지 저절로 다시 묻는다
  useEffect(() => {
    if (!ask || attempt >= AUTO_RELOADS) return;
    const timer = setTimeout(
      () => {
        track('store_retry', { reason, attempt: attempt + 1 });
        setAttempt((n) => n + 1);
      },
      1500 * (attempt + 1),
    );
    return () => clearTimeout(timer);
  }, [ask, attempt, reason]);
  useEffect(() => {
    if (!unreachable) return;
    const problem = lastStoreProblem();
    track('store_unavailable', { reason, code: problem?.code ?? 'none', ...(problem?.responseCode != null ? { rc: problem.responseCode } : {}) });
  }, [unreachable, reason]);

  // ── 특가 10분 (lib/billing/sale) ──────────────
  // 비회원으로 연 화면에서는 가입해 회원이 돼도 열지 않는다 — 무료를 막 받은 사람에게서 7일에 한 번뿐인 특가를 흘려보내지 않게
  const [cameAsGuest] = useState(guest);
  const open = useSaleOffer(products);
  const deal = cameAsGuest ? null : open;
  const time = saleWindow(saleStartedAt, Date.now());
  // 1초마다 다시 그려 남은 시간을 줄인다 — 끝나면 deal 이 사라져 정가로 돌아간다
  useRemaining(shown && deal && !waiting ? time.endsAt : null);

  const offersOf = (list: readonly SellingPlan[]) =>
    list.flatMap((plan): PlanOffer[] => {
      const product = productOf(products, plan);
      if (!product) return [];
      // 승인을 기다리는 줄은 그때 낸 값 그대로 — 그 사이 특가가 끝나도 바뀌지 않게
      if (plan === waiting?.plan) return [{ plan, product, price: waiting.price, regular: waiting.regular }];
      const special = plan === 'day' ? deal : null;
      return [{ plan, product: special?.sale ?? product, price: priceText((special?.sale ?? product).displayPrice), regular: special ? priceText(product.displayPrice) : null }];
    });
  const front = offersOf(plans);
  const rest = offersOf(more);
  const offers = front.length ? front : rest;
  const chosen = offers.find((o) => o.plan === (waiting?.plan ?? picked)) ?? offers[0] ?? null;

  // 특가 값이 화면에 그려진 순간에만 시작하고, 봤다고 적는다. 승인을 기다리는 줄은 파는 것이 아니다
  const priced = shown && !waiting;
  const dealShown = priced && offers.some((o) => o.regular != null);
  useEffect(() => {
    if (!dealShown) return;
    const now = Date.now();
    if (shouldStartSale(useAppStore.getState().saleOfferStartedAt, now)) {
      startSaleOffer(now);
      track('sale_offer_start', { reason, surface });
    }
    if (visit.current.sale) return;
    visit.current.sale = true;
    track('sale_offer_view', { reason, surface, left: Math.round(saleWindow(useAppStore.getState().saleOfferStartedAt, now).remainingMs / 1000) });
  }, [dealShown, reason, surface, startSaleOffer]);
  const seen = priced ? offers.map((o) => o.plan).join('+') : '';
  useEffect(() => {
    if (!seen || visit.current.seen) return;
    visit.current.seen = true;
    track('offer_seen', { surface, reason, guest, plans: seen, sale: dealShown, ask: asked });
  }, [seen, surface, reason, guest, dealShown, asked]);
  const held = selling && stopped;
  useEffect(() => {
    if (held) track('sell_stopped', { reason });
  }, [held, reason]);

  // ── 열고 닫기 ───────────────────────────────
  useEffect(() => {
    visit.current.plan = chosen?.plan ?? '';
  });
  useEffect(() => {
    const v = visit.current;
    track('paywall_open', { reason, surface });
    paywallOpened();
    return () => {
      // 결제 없이 닫았으면 막혔던 요청을 나중에 저절로 보내지 않게 알린다
      paywallClosed();
      if (v.done) return;
      track('paywall_close', { reason, surface, plan: v.plan, sec: Math.round((Date.now() - v.openedAt) / 100) / 10, picked: v.picked, result: v.result, ...(v.sale ? { sale: true } : {}) });
    };
  }, [reason, surface]);

  /** 화면이 할 일을 마쳤을 때 부른다 — 샀거나(bought) 결제 화면으로 바뀌면(moved) 「결제 없이 닫음」으로 세지 않는다 */
  const settle = (result: 'bought' | 'moved' | 'signup') => {
    visit.current.result = result;
    visit.current.done = result !== 'signup';
  };

  const pick = (plan: SellingPlan) => {
    // 결제창이 떠 있거나 승인을 기다리는 동안에는 바꾸지 않는다 — 산 것과 다른 줄이 골라져 보이지 않게
    if (running.current || waiting) return;
    if (plan !== chosen?.plan) track('paywall_plan', { plan, reason });
    visit.current.picked = true;
    setPicked(plan);
  };

  const reload = () => {
    track('store_retry', { reason, attempt: attempt + 1, manual: true });
    setFailed([]);
    setNotice(null);
    setAttempt((n) => n + 1);
  };

  /** 고른 이용권을 산다. 샀으면 그 이용권, 아니면 null (까닭은 notice 에). 마무리(열기·축하·settle)는 화면이 한다 */
  const buy = async (): Promise<SellingPlan | null> => {
    if (running.current || waiting || !chosen) return null;
    const { plan, product, price, regular } = chosen;
    // 특가가 보이던 채로 눌렀는데 그 사이 마감이 지났으면 결제창을 열지 않는다 — 알리고 정가로 바꾼다
    if (regular != null && !isSaleActive(useAppStore.getState().saleOfferStartedAt, Date.now())) {
      track('sale_offer_missed', { reason, surface });
      setNotice({ kind: 'info', text: L('특가가 방금 끝났어요. 지금은 정가로 살 수 있어요.', 'The deal just ended. You can still get it at the regular price.') });
      return null;
    }
    running.current = true;
    setBusy('purchase');
    setNotice(null);
    const props = { plan, reason, surface, ...(regular != null ? { sale: true } : {}) };
    track('purchase_start', props);
    const startedAt = Date.now();
    // 결제가 끝날 때까지는 화면을 닫아도 결제 화면이 떠 있는 것으로 친다 — 결제가 늦게 끝나도 막혔던 요청이 이어지게
    paywallOpened();
    setHolding(true);
    const release = setTimeout(() => setHolding(false), HOLD_MS);
    const outcome = await purchasePlan(product, () => mounted.current);
    clearTimeout(release);
    paywallClosed();
    running.current = false;
    setHolding(false);
    setBusy(null);
    visit.current.result = outcome.status;
    track(`purchase_${outcome.status}`, {
      ...props,
      ...(outcome.status === 'cancelled' ? { sec: Math.round((Date.now() - startedAt) / 1000) } : {}),
      ...(outcome.status === 'error' ? { code: outcome.code, ...(outcome.responseCode != null ? { rc: outcome.responseCode } : {}), message: outcome.message } : {}),
    });
    switch (outcome.status) {
      case 'purchased':
        setPremium(outcome.premium);
        return plan;
      case 'granted':
        // 충전은 앱 전체의 결제 이벤트(app/_layout.tsx)가 이미 했다
        return plan;
      case 'pending':
        useAppStore.getState().setPendingPurchase({ plan, price, regular, at: Date.now() });
        setAwaited({ plan, granted: useAppStore.getState().wallet.granted });
        return null;
      case 'cancelled':
        if (!hinted.current) setNotice({ kind: 'info', text: cancelHint(Platform.OS) });
        hinted.current = true;
        return null;
      case 'error':
        if (outcome.unavailable) setFailed((ids) => [...ids, product.productId]);
        setNotice({
          kind: 'error',
          text: !outcome.unavailable
            ? outcome.message
            : regular != null || products?.some((p) => p.available === true && !p.sale && p.productId !== product.productId)
              ? L('이 상품은 지금 스토어에서 열리지 않아요.\n다른 이용권은 살 수 있어요', "This one isn't opening in the store right now. You can still get the others.")
              : L('이 상품은 지금 스토어에서 열리지 않아요.\n잠시 뒤 다시 시도해 주세요', "This one isn't opening in the store right now. Try again in a moment."),
        });
        return null;
    }
  };

  /** 승인을 기다리지 않고 다른 방법으로 산다 */
  const stopWaiting = () => {
    useAppStore.getState().setPendingPurchase(null);
    setAwaited(null);
  };

  /** 구매 복원 — 1년권처럼 스토어에 남는 것만. 되살렸으면 true */
  const restore = async (): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy('restore');
    setNotice(null);
    track('restore_start');
    const { result, text } = await restorePurchases();
    running.current = false;
    setBusy(null);
    track('restore_result', { result });
    if (result === 'restored') return true;
    setNotice({ kind: result === 'error' ? 'error' : 'info', text });
    return false;
  };

  return {
    stopped,
    /** 스토어의 답을 기다리는 중 — 닿지 못해 저절로 다시 묻는 동안에도 「불러오는 중」으로 둔다 */
    loading: billingSupported && (loaded == null || (unreachable && retrying)),
    /** 살 수 있는 상품이 하나도 없다(저절로 다시 물어도 닿지 못했거나 모두 열리지 않음) — 「다시 불러오기」를 권한다 */
    unreachable: (unreachable && !retrying) || allFailed,
    fixHint,
    offers,
    /** 접어 둔 이용권 가운데 살 수 있는 것. 앞줄 대신 이미 보이고 있으면 비어 있다 */
    folded: front.length ? rest : [],
    chosen,
    /** 직접 고른 이용권 — 아직 고르지 않았으면 null */
    picked,
    pick,
    /** 고른 줄의 특가 남은 시간(ms). 특가가 아니면 null */
    saleLeft: chosen?.regular == null || waiting ? null : time.phase === 'active' ? time.remainingMs : SALE_WINDOW_MS,
    busy,
    /** 결제가 진행 중이라 화면을 닫지 못하게 할지 (use-close-self) */
    holding,
    waiting: waiting != null,
    stopWaiting,
    /** 기다리던 결제가 이 화면을 보는 동안 승인돼 이용권이 들어왔으면 그 이용권 */
    approved: awaited && !pending && awaited.granted !== granted ? awaited.plan : null,
    notice: waiting ? { kind: 'info' as const, text: surface === 'unlock' ? WAITING.opens : WAITING.starts } : notice,
    setNotice,
    buy,
    restore,
    reload,
    settle,
  };
}
