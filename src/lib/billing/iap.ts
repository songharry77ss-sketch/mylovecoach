/**
 * 인앱결제 (iOS StoreKit 2 / Android Play Billing) — expo-iap 래퍼.
 * 웹은 iap.web.ts 가 대신 쓰이고, 네이티브 모듈이 없는 환경(Expo Go 등)에서는 billingSupported=false 로 조용히 비활성화됩니다.
 */
import { Platform } from 'react-native';

import { entitlementFrom } from '@/lib/billing/entitlement';
import { fallbackPrice } from '@/lib/billing/fallback-price';
import {
  ANDROID_PACKAGE,
  ANDROID_WEEKLY_BASE_PLAN,
  ANDROID_YEAR_BASE_PLAN,
  DAY_SALE_PRODUCT_ID,
  PASS7_MS,
  PRODUCT_IDS,
  SELLING_PLANS,
  isConsumablePlan,
  isSubscriptionPlan,
  planOfProduct,
  type ConsumablePlanKey,
  type PlanKey,
} from '@/lib/billing/plans';
import type { PremiumState } from '@/lib/billing/quota';
import { storeFixHint } from '@/lib/billing/store-hint';
import { L } from '@/lib/i18n';

type IapModule = typeof import('expo-iap');
let IAP: IapModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  IAP = require('expo-iap') as IapModule;
} catch {
  IAP = null;
}

export const billingSupported = IAP != null && (Platform.OS === 'ios' || Platform.OS === 'android');

export interface PlanProduct {
  plan: PlanKey;
  productId: string;
  displayPrice: string;
  /** Android 구독 결제에 필요한 오퍼 토큰 */
  offerToken?: string | null;
  /** 스토어에서 이 상품을 찾았는지 (스토어에 아직 없는 상품은 화면에서 숨긴다). 스토어의 답을 받지 못했으면 비워 둔다 */
  available?: boolean;
  /** 스토어가 준 숫자 가격과 통화 (타임 세일 할인율 계산용 — lib/billing/sale.ts) */
  price?: number | null;
  currency?: string | null;
  /** 하루 이용권 특가 상품(plan 은 'day')인지 — 이용권 고르기 목록에는 넣지 않고 타임 세일에만 쓴다 */
  sale?: boolean;
}

export type PurchaseOutcome =
  | { status: 'purchased'; premium: PremiumState }
  | { status: 'granted'; plan: ConsumablePlanKey }
  | { status: 'pending' }
  | { status: 'cancelled' }
  | PurchaseFailure;

/** 결제 실패. unavailable 이면 이 상품만 스토어에서 열리지 않는 것 — 화면이 그 줄을 빼고 다른 상품을 권한다 */
export type PurchaseFailure = { status: 'error'; message: string; unavailable: boolean } & StoreProblem;

interface Handlers {
  onPremium: (premium: PremiumState) => void;
  /** 하루 이용권·횟수권 결제 1건 — 거래 ID 로 중복 충전을 막는다. boughtAt 은 산 시각부터 세어야 하는 것(아이폰 7일 이용권)만 */
  onConsumable: (plan: ConsumablePlanKey, transactionId: string, boughtAt?: number) => void;
}

let connected = false;
let handlers: Handlers | null = null;
let inflight: ((outcome: PurchaseOutcome) => void) | null = null;
/** 결제창을 연 시각 (inflight 가 있을 때만 뜻이 있다) */
let openedAt = 0;
let subscriptions: { remove: () => void }[] = [];

const settle = (outcome: PurchaseOutcome) => {
  inflight?.(outcome);
  inflight = null;
};

/** 스토어가 알려 준 오류 원인 (결제 화면이 이용 기록에 남겨 원인을 찾을 수 있게) */
export interface StoreProblem {
  code: string;
  /** Google Play 결제 응답 코드 (BillingResponseCode) — iOS 에는 없다 */
  responseCode?: number;
}

const problemOf = (error: unknown): StoreProblem => {
  const e = error as { code?: unknown; responseCode?: unknown } | null;
  return {
    code: typeof e?.code === 'string' && e.code ? e.code : 'unknown',
    ...(typeof e?.responseCode === 'number' ? { responseCode: e.responseCode } : {}),
  };
};

/** 에러 객체에서 스토어 오류 코드를 꺼낸다 (원인 파악용으로 안내 문구에 붙인다). Google Play 응답 코드도 함께: 「(query-product · 3)」 */
const codeOf = (error: unknown): string => {
  const { code, responseCode } = problemOf(error);
  const parts = [code === 'unknown' ? null : code, responseCode == null ? null : String(responseCode)].filter(Boolean);
  return parts.length ? ` (${parts.join(' · ')})` : '';
};

/**
 * 상품 조회 실패를 사람이 할 수 있는 조치로 바꾼다.
 * Google Play 응답 코드: -2 스토어 앱이 오래됨, -1 결제 서비스 끊김, 2 서비스 사용 불가, 3 결제 사용 불가(Play 스토어 로그인·업데이트·국가), 12 네트워크
 */
const storeHint = (error: unknown): string => {
  const problem = problemOf(error);
  const { responseCode } = problem;
  const fix = storeFixHint(problem);
  if (fix) return fix;
  if (responseCode != null && TRANSIENT_STORE_CODES.has(responseCode))
    return L(
      '스토어 앱에 잠시 연결되지 않아요. 스토어 앱을 한 번 열었다가 돌아오거나, 와이파이·데이터를 바꿔(VPN 은 끄고) 다시 시도해주세요.',
      "Can't reach the store right now. Open the store app and come back, or switch between Wi-Fi and data (turn off any VPN), then try again.",
    );
  return L('상품 정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요.', "Couldn't load purchase options. Try again in a moment.");
};

/**
 * 잠깐 뒤 다시 물으면 대부분 풀리는 Google Play 응답 코드 — -1 결제 서비스 끊김, 2 서비스 사용 불가, 12 네트워크.
 * (2026-11-20 01:59 안드로이드 1.3.3 기기가 1년권 결제 직전 조회에서 12 를 받아 막힘 — 결제 직전에는 조금 기다렸다 한 번 더 묻는다)
 */
const TRANSIENT_STORE_CODES = new Set([-1, 2, 12]);
/** 상품이 스토어에서 열리지 않는다는 오류 — not-found 는 앱이 붙인 이름(스토어가 이 상품을 주지 않음), 나머지는 expo-iap 의 ErrorCode */
const PRODUCT_CODES = new Set(['not-found', 'sku-not-found', 'sku-offer-mismatch', 'item-unavailable', 'query-product', 'developer-error']);
/** 같은 오류라도 응답 코드가 이것이면 스토어 전체의 문제 — 다른 상품을 골라도 똑같이 막힌다 (-3 시간 초과 · -2 스토어 앱이 오래됨 · 3 결제 사용 불가 · 잠깐의 오류) */
const STORE_WIDE_CODES = new Set([-3, -2, 3, ...TRANSIENT_STORE_CODES]);

const failure = (
  message: string,
  problem: StoreProblem,
  unavailable = PRODUCT_CODES.has(problem.code) && !STORE_WIDE_CODES.has(problem.responseCode ?? 0),
): PurchaseFailure => ({ status: 'error', message, unavailable, ...problem });

/** 스토어가 결제창의 결과를 알려 주지 않은 채 이만큼 지나면 끝난 것으로 보고 다시 살 수 있게 한다 */
export const IN_FLIGHT_MS = 5 * 60 * 1000;

/** 결제 직전 조회가 잠깐의 오류로 실패했을 때 다시 묻기 전 기다리는 시간 */
export const PURCHASE_RETRY_DELAY_MS = 2000;

let lastProblem: StoreProblem | null = null;
/** 마지막 상품 조회에서 실패한 이유 — 조회를 새로 시작할 때 지운다 (원인을 이용 기록에 남기는 용도) */
export const lastStoreProblem = (): StoreProblem | null => lastProblem;

/**
 * 스토어 연결을 보장한다. 앱 시작 때 연결이 실패했어도(네트워크·스토어 지연) 결제 직전에 다시 시도한다.
 * 연결되면 구매 이벤트 리스너를 한 번만 붙인다.
 */
async function ensureConnected(): Promise<boolean> {
  if (!IAP || !billingSupported) return false;
  if (connected) return true;
  try {
    connected = Boolean(await IAP.initConnection());
  } catch {
    connected = false;
  }
  if (!connected || subscriptions.length) return connected;
  const iap = IAP;
  subscriptions = [
    iap.purchaseUpdatedListener(async (purchase) => {
      if (purchase.purchaseState === 'pending') return settle({ status: 'pending' });
      const plan = planOfProduct(purchase.productId);
      if (purchase.purchaseState !== 'purchased' || !plan) return;
      if (isConsumablePlan(plan)) {
        // 하루 이용권 특가(DAY_SALE_PRODUCT_ID)도 plan 'day' 라 똑같이 24시간 충전된다
        await deliver(purchase, plan);
        return settle({ status: 'granted', plan });
      }
      try {
        // 스토어에 「지급 완료」를 알린다. Android 는 3일 안에 하지 않으면 자동 환불된다
        await iap.finishTransaction({ purchase, isConsumable: false });
      } catch {
        // 다음 실행 때 queryEntitlement 에서 다시 시도
      }
      const premium = entitlementFrom([purchase], Date.now());
      if (!premium) return;
      handlers?.onPremium(premium);
      settle({ status: 'purchased', premium });
    }),
    iap.purchaseErrorListener((error) => {
      if (iap.isUserCancelledError(error)) return settle({ status: 'cancelled' });
      const problem = problemOf(error);
      if (problem.code === 'already-owned') {
        // 앞서 낸 결제가 아직 충전·소비되지 않은 것 (Google Play 7) — 지금 마무리하면 이용권이 들어오거나 다시 살 수 있게 된다
        queryEntitlement().catch(() => {});
        return settle(failure(L('앞서 결제한 이용권을 확인하고 있어요. 잠시 뒤 다시 눌러 주세요.', "We're checking a payment you already made. Try again in a moment."), problem));
      }
      settle(failure((iap.getUserFriendlyErrorMessage(error) || L('결제를 완료하지 못했어요. 잠시 후 다시 시도해주세요.', "Couldn't complete the purchase. Try again in a moment.")) + codeOf(error), problem));
    }),
  ];
  return connected;
}

/**
 * 스토어 연결을 끊고 새로 맺는다. Android 결제 서비스가 중간에 끊기거나(Play 스토어 자체 업데이트 등)
 * 앱 시작 때 덜 준비된 채로 연결되면, 다시 맺기 전까지 상품 조회가 계속 실패한다.
 * 구매 이벤트 리스너(subscriptions)는 JS 쪽 구독이라 그대로 두고, 네이티브 쪽은 initConnection 이 다시 붙인다.
 */
async function reconnect(): Promise<boolean> {
  if (!IAP) return false;
  await IAP.endConnection().catch(() => {});
  connected = false;
  return ensureConnected();
}

type FetchRequest = Parameters<IapModule['fetchProducts']>[0];

/** 상품 조회. 실패하면 스토어 연결을 새로 맺고 한 번 더 묻는다. 그래도 실패하면 오류를 그대로 던진다 */
async function fetchWithReconnect(request: FetchRequest) {
  const iap = IAP;
  if (!iap) throw new Error('billing unavailable');
  try {
    return (await iap.fetchProducts(request)) ?? [];
  } catch (first) {
    lastProblem = problemOf(first);
    if (!(await reconnect())) throw first;
    try {
      return (await iap.fetchProducts(request)) ?? [];
    } catch (second) {
      lastProblem = problemOf(second);
      throw second;
    }
  }
}

/** 같은 결제를 구분하는 키 (iOS 거래 ID / Android 구매 토큰) */
const transactionKey = (purchase: { id?: string | null; purchaseToken?: string | null; transactionDate?: number; productId: string }) =>
  purchase.id || purchase.purchaseToken || `${purchase.productId}:${purchase.transactionDate ?? ''}`;

/**
 * 스토어에 어떤 종류로 묻고 사는지. 7일 이용권은 아이폰에서만 1년권처럼 「자동 갱신 없는 구독」이라 subs 로 다룬다
 * (기간제 이용권을 소모성으로 내면 심사에서 거절될 수 있다). Google Play 에서는 소모성 상품이다
 */
const storeType = (plan: PlanKey): 'subs' | 'in-app' => (isSubscriptionPlan(plan) || (plan === 'pass7' && Platform.OS === 'ios') ? 'subs' : 'in-app');

type Purchase = Parameters<IapModule['finishTransaction']>[0]['purchase'];

/** 이용권 1건을 지갑에 넣고 스토어에 마무리를 알린다. 충전 먼저 — 순서가 바뀌면 앱이 그 사이 꺼졌을 때 충전 없이 결제만 끝난다 */
async function deliver(purchase: Purchase, plan: ConsumablePlanKey) {
  // 자동 갱신 없는 구독은 앱을 다시 깔아도 스토어가 옛 거래를 계속 돌려준다 — 산 시각을 넘겨 그때부터 센다 (lib/billing/quota grantConsumable)
  const timed = storeType(plan) === 'subs';
  handlers?.onConsumable(plan, transactionKey(purchase), timed ? purchase.transactionDate || undefined : undefined);
  await IAP?.finishTransaction({ purchase, isConsumable: !timed }).catch(() => {});
}

/** 앱 시작 시 한 번 호출. 스토어 연결 + 구매 이벤트 수신 + 현재 구매 상태 반환 */
export async function initBilling(h: Handlers): Promise<PremiumState | null | undefined> {
  if (!IAP || !billingSupported) return undefined;
  handlers = h;
  if (!(await ensureConnected())) return undefined;
  return queryEntitlement();
}

export function endBilling() {
  subscriptions.forEach((s) => s.remove());
  subscriptions = [];
  if (connected) IAP?.endConnection().catch(() => {});
  connected = false;
}

/** Android 구독 상품에서 고를 기본 요금제 — 주간 구독은 weekly, 1년권은 선불 요금제 year */
const androidBasePlan = (plan: PlanKey) => (plan === 'year' ? ANDROID_YEAR_BASE_PLAN : ANDROID_WEEKLY_BASE_PLAN);

type StoreItem = Awaited<ReturnType<typeof fetchWithReconnect>>[number];

/** Android 구독 상품에서 그 이용권의 기본 요금제 오퍼 (없으면 첫 오퍼). Android 구독이 아니면 null */
function androidOfferOf(item: StoreItem, plan: PlanKey) {
  if (item.platform !== 'android' || item.type !== 'subs') return null;
  const offers = item.subscriptionOffers ?? [];
  return offers.find((o) => o.basePlanIdAndroid === androidBasePlan(plan)) ?? offers[0] ?? null;
}

/** 스토어가 준 표시 값 — Android 구독은 고른 기본 요금제의 값. 모르면 빈칸 */
const storePrice = (item: StoreItem, plan: PlanKey): string => androidOfferOf(item, plan)?.displayPrice || item.displayPrice || '';

/**
 * 지금 살 수 있는 상품인지. Google Play(결제 라이브러리 8 부터)는 스토어에 없거나 이 나라에서 팔지 않는 상품도
 * 빈 값과 상태(productStatusAndroid: 'not-found' 등)로 돌려준다 — 「목록에 있으면 판다」로 읽어 2026-12 안드로이드에서
 * 없는 횟수권이 보였고, 누르면 오류로 끝났다. 아이폰은 파는 상품만 오고 상태가 없다.
 */
function sellable(item: StoreItem, plan: PlanKey): boolean {
  const status = 'productStatusAndroid' in item ? item.productStatusAndroid : null;
  return (status == null || status === 'ok') && storePrice(item, plan) !== '';
}

/**
 * 결제 직전 상품 조회. 연결을 새로 맺어도 잠깐의 오류(-1·2·12)로 실패하면 조금 기다렸다 한 번 더 묻는다
 * — 결제 화면을 연 동안 스토어 앱이 깨어나거나 네트워크가 돌아오는 경우가 많다.
 */
async function fetchForPurchase(request: FetchRequest) {
  try {
    return await fetchWithReconnect(request);
  } catch (error) {
    const { responseCode } = problemOf(error);
    if (responseCode == null || !TRANSIENT_STORE_CODES.has(responseCode)) throw error;
    await new Promise((resolve) => setTimeout(resolve, PURCHASE_RETRY_DELAY_MS));
    return await fetchWithReconnect(request);
  }
}

/**
 * 스토어에서 상품 정보(현지 통화 표시 가격)를 가져온다. 스토어에 닿지 못하면 확인 표시(available)가 없는 기본 목록을 준다.
 * 살 수 없는 상품은 available: false 로 남기고, 확인된 상품의 값은 스토어가 준 것만 쓴다 (코드에 적힌 값을 섞지 않는다).
 * 한쪽 조회만 실패했으면 그쪽 상품은 확인 표시를 비워 둔다 — 「스토어에 없다」가 아니라 아직 모르는 것이라 다시 묻는다 (hooks/use-plan-products).
 * 하루 이용권 특가 상품은 스토어가 돌려줬을 때만 목록 끝에 붙인다 (기본 가격이 없어 확인 전에는 보여 줄 수 없다).
 * 평생권은 2026-11-07 부터 팔지 않으므로 묻지 않는다 (이미 산 사람의 판정은 queryEntitlement 가 한다).
 */
export async function loadPlanProducts(): Promise<PlanProduct[]> {
  const order = SELLING_PLANS;
  const fallback: PlanProduct[] = order.map((plan) => ({ plan, productId: PRODUCT_IDS[plan], displayPrice: fallbackPrice(plan) }));
  if (!IAP) return fallback;
  lastProblem = null;
  if (!(await ensureConnected())) {
    lastProblem = { code: 'not-connected' };
    return fallback;
  }
  // 일회성 상품과 구독을 따로 묻는다 — 한쪽 조회가 실패해도(구독 미지원 기기 등) 다른 쪽 상품은 팔 수 있게.
  // (OpenIAP Apple 3.4.0 은 자동 갱신 없는 구독을 in-app 조회 결과에서 빼고 subs 조회 결과에만 넣는다)
  const oneTime = [...order.filter((plan) => storeType(plan) === 'in-app').map((plan) => PRODUCT_IDS[plan]), DAY_SALE_PRODUCT_ID];
  const subs = order.filter((plan) => storeType(plan) === 'subs').map((plan) => PRODUCT_IDS[plan]);
  const answers = {
    'in-app': await fetchWithReconnect({ skus: oneTime, type: 'in-app' }).catch(() => null),
    subs: await fetchWithReconnect({ skus: subs, type: 'subs' }).catch(() => null),
  };
  try {
    const found = (productId: string, plan: PlanKey) => answers[storeType(plan)]?.find((i) => i.id === productId && sellable(i, plan));
    const numeric = (item: { price?: number | null; currency?: string | null }) => ({
      price: typeof item.price === 'number' && Number.isFinite(item.price) ? item.price : null,
      currency: item.currency || null,
    });
    const list: PlanProduct[] = fallback.map((f) => {
      if (!answers[storeType(f.plan)]) return f;
      const item = found(f.productId, f.plan);
      if (!item) return { ...f, available: false };
      const offer = androidOfferOf(item, f.plan);
      return { ...f, displayPrice: storePrice(item, f.plan), offerToken: offer?.offerTokenAndroid, available: true, ...numeric(offer ?? item) };
    });
    // 스토어가 답은 했는데 살 수 있는 상품이 하나도 없다 (스토어 로그인·국가·상품 등록이 덜 퍼짐)
    if (list.every((p) => p.available === false)) lastProblem = { code: 'no-products' };
    const sale = found(DAY_SALE_PRODUCT_ID, 'day');
    if (sale) list.push({ plan: 'day', productId: DAY_SALE_PRODUCT_ID, displayPrice: sale.displayPrice, available: true, sale: true, ...numeric(sale) });
    return list;
  } catch {
    return fallback;
  }
}

/**
 * 결제 시트를 띄우고 결과를 기다린다 (결과는 스토어 이벤트로 도착).
 * 상품을 다시 확인하는 몇 초 사이 화면이 닫혔으면(wanted 가 false) 결제창을 띄우지 않는다 — 닫은 뒤에 갑자기 뜨지 않게.
 * 앞서 연 결제가 아직 끝나지 않았으면 새로 열지 않는다 — 화면을 닫았다 다시 열어 누르면 두 번 결제될 수 있다
 */
export async function purchasePlan(product: PlanProduct, wanted: () => boolean = () => true): Promise<PurchaseOutcome> {
  if (!IAP || !(await ensureConnected()))
    return failure(L('스토어에 연결하지 못했어요. 네트워크를 확인하고 다시 시도해주세요.', "Couldn't connect to the store. Check your connection and try again."), { code: 'not-connected' });
  const iap = IAP;
  // 스토어가 이 상품을 내려주지 않으면 결제 시트가 뜨지 않는다 — 조용히 실패하지 말고 이유를 알린다
  // 조회가 실패하면 연결을 새로 맺고 한 번 더 묻고, 잠깐의 오류면 조금 기다렸다 또 묻는다 (Android 결제 서비스 끊김·네트워크)
  lastProblem = null;
  let item: StoreItem | undefined;
  try {
    const found = await fetchForPurchase({ skus: [product.productId], type: storeType(product.plan) });
    item = found.find((i) => i.id === product.productId && sellable(i, product.plan));
    if (!item)
      return failure(
        L(`스토어에서 이 상품을 찾지 못했어요. 잠시 후 다시 시도해주세요. (${product.productId})`, `Couldn't find this item in the store. Try again in a moment. (${product.productId})`),
        { code: 'not-found' },
      );
  } catch (error) {
    // 조회 자체가 실패한 것은 상품이 아니라 스토어의 문제다
    return failure(`${storeHint(error)}${codeOf(error)}`, problemOf(error), false);
  }
  // Android 구독은 방금 받은 요금제 오퍼 토큰을 쓴다 — 결제 화면을 열 때 조회가 실패해 기본 목록(토큰 없음)을 보고 있었어도 맞는 요금제로 결제된다
  const offerToken = androidOfferOf(item, product.plan)?.offerTokenAndroid || product.offerToken;
  if (!wanted()) return { status: 'cancelled' };
  if (inflight && Date.now() - openedAt < IN_FLIGHT_MS)
    return failure(L('앞서 연 결제를 스토어가 아직 처리하고 있어요. 잠시 뒤 다시 눌러 주세요.', 'The store is still working on your last purchase. Try again in a moment.'), { code: 'in-progress' });
  settle({ status: 'cancelled' });
  return new Promise<PurchaseOutcome>((resolve) => {
    inflight = resolve;
    openedAt = Date.now();
    const sku = product.productId;
    // 구독(subs) 흐름이면 Android 는 고른 기본 요금제(weekly·year)의 오퍼 토큰을 같이 보낸다
    const request =
      storeType(product.plan) === 'subs'
        ? iap.requestPurchase({
            type: 'subs',
            request: { apple: { sku }, google: { skus: [sku], subscriptionOffers: offerToken ? [{ sku, offerToken }] : [] } },
          })
        : iap.requestPurchase({ type: 'in-app', request: { apple: { sku }, google: { skus: [sku] } } });
    request.catch((error: unknown) => {
      if (iap.isUserCancelledError(error as never)) return settle({ status: 'cancelled' });
      settle(failure(`${L('결제를 시작하지 못했어요. 잠시 후 다시 시도해주세요.', "Couldn't start the purchase. Try again in a moment.")}${codeOf(error)}`, problemOf(error)));
    });
  });
}

/** 스토어에 남아 있는 구매 — 프리미엄(1년권·구독)과, 아직 끝나지 않은 아이폰 7일 이용권이 있는지 */
export interface StoreHoldings {
  premium: PremiumState | null;
  pass7: boolean;
}

/** 스토어에 남은 구매를 읽어 마무리되지 않은 것을 마무리한다. 스토어에 닿지 못하면 undefined */
async function readHoldings(): Promise<StoreHoldings | undefined> {
  if (!IAP || !connected) return undefined;
  try {
    let pass7 = false;
    const purchases = (await IAP.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })) ?? [];
    for (const p of purchases) {
      const plan = planOfProduct(p.productId);
      if (p.purchaseState !== 'purchased' || !plan) continue;
      // 결제 직후 앱이 종료돼 충전·소비 처리가 안 된 이용권을 마무리한다 (거래 ID 로 중복 충전 방지)
      if (isConsumablePlan(plan)) {
        await deliver(p, plan);
        pass7 ||= storeType(plan) === 'subs' && (p.transactionDate || 0) + PASS7_MS > Date.now();
        continue;
      }
      // 결제 직후 앱이 종료돼 「지급 완료」 처리가 안 된 Android 구매를 마무리한다
      if ('isAcknowledgedAndroid' in p && p.isAcknowledgedAndroid === false) {
        await IAP.finishTransaction({ purchase: p, isConsumable: false }).catch(() => {});
      }
    }
    return { premium: entitlementFrom(purchases, Date.now()), pass7 };
  } catch {
    return undefined;
  }
}

/** 현재 구매 상태를 스토어에서 확인. 스토어에 닿지 못하면 undefined (저장된 상태 유지) */
export async function queryEntitlement(): Promise<PremiumState | null | undefined> {
  return (await readHoldings())?.premium;
}

/** 구매 복원 (기기 변경·재설치 후) */
export async function restoreFromStore(): Promise<StoreHoldings | undefined> {
  if (!IAP || !(await ensureConnected())) return undefined;
  try {
    await IAP.restorePurchases();
  } catch {
    // 조회로 이어서 확인
  }
  return readHoldings();
}

/** 스토어의 구독 관리(해지) 화면 열기 */
export async function openSubscriptionManagement(): Promise<void> {
  if (!IAP) return;
  await IAP.deepLinkToSubscriptions({ skuAndroid: PRODUCT_IDS.weekly, packageNameAndroid: ANDROID_PACKAGE });
}
