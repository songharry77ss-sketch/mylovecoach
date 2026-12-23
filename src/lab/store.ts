/**
 * 가짜 스토어 — 실험실 빌드에서만 lib/billing/iap.web.ts 가 끼운다. 실제 결제는 없다.
 * 값은 두 스토어에 올리는 것과 같다(횟수권은 안드로이드에만 있다). 스토어 값을 바꾸면 여기도 고친다.
 * 돌려주는 모양은 lib/billing/iap.ts 와 같다 — 스토어에 닿지 못하면 확인 표시(available) 없는 기본 목록과 이유가 남는다.
 */
import { fallbackPrice } from '@/lib/billing/fallback-price';
import type { initBilling, PlanProduct, PurchaseOutcome, StoreProblem } from '@/lib/billing/iap';
import { DAY_SALE_PRODUCT_ID, isConsumablePlan, PRODUCT_IDS, SELLING_PLANS, yearPassEnd, type PlanKey } from '@/lib/billing/plans';
import type { PremiumState } from '@/lib/billing/quota';
import { isKo, L } from '@/lib/i18n';

import { device, scenario } from './start';

const ios = device === 'ios';
const setup = scenario?.store ?? {};

/** 스토어에 올라 있는 값 — [한국 원화, 미국 달러] */
const PRICES: Partial<Record<PlanKey, [krw: number, usd: number]>> = {
  day: [3900, 1.99],
  report: [6900, 4.99],
  pass7: [9900, 6.99],
  year: [ios ? 29900 : 29800, 19.99],
  ...(ios ? {} : { credits: [4900, 2.49] }),
};
const SALE: [number, number] = [2900, 0.99];

const priced = ([krw, usd]: [number, number]) => {
  // 값이 가장 길게 나오는 통화 — 인도네시아 루피아 「IDR 49.000,00」
  if (setup.currency === 'idr') return { displayPrice: `IDR ${(krw * 10).toLocaleString('de-DE')},00`, price: krw * 10, currency: 'IDR' };
  return isKo ? { displayPrice: `₩${krw.toLocaleString('ko-KR')}`, price: krw, currency: 'KRW' } : { displayPrice: `$${usd.toFixed(2)}`, price: usd, currency: 'USD' };
};

let handlers: Parameters<typeof initBilling>[0] | null = null;
export function connect(next: Parameters<typeof initBilling>[0]) {
  handlers = next;
}

export const problem = (): StoreProblem | null => (setup.products === 'error' ? { code: 'query-product', responseCode: setup.responseCode ?? 12 } : null);

export async function loadPlanProducts(): Promise<PlanProduct[]> {
  if (setup.products === 'loading') return new Promise(() => {});
  const fallback = SELLING_PLANS.map((plan) => ({ plan, productId: PRODUCT_IDS[plan], displayPrice: fallbackPrice(plan) }));
  if (setup.products === 'error') return fallback;
  if (setup.products === 'none') return fallback.map((p) => ({ ...p, available: false }));
  const list: PlanProduct[] = fallback.map((p) => {
    const price = setup.only && !setup.only.includes(p.plan) ? undefined : PRICES[p.plan];
    return price ? { ...p, ...priced(price), available: true } : { ...p, available: false };
  });
  if (setup.products !== 'regular') list.push({ plan: 'day', productId: DAY_SALE_PRODUCT_ID, ...priced(SALE), available: true, sale: true });
  return list;
}

export async function purchasePlan(product: PlanProduct): Promise<PurchaseOutcome> {
  if (setup.purchase === 'waiting') return new Promise(() => {});
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (setup.purchase === 'cancelled' || setup.purchase === 'pending') return { status: setup.purchase };
  if (setup.purchase === 'error') {
    return { status: 'error', code: 'network-error', responseCode: 12, unavailable: false, message: L('결제를 완료하지 못했어요. 잠시 후 다시 시도해주세요. (network-error · 12)', "Couldn't complete the purchase. Try again in a moment. (network-error · 12)") };
  }
  if (setup.purchase === 'missing') return { status: 'error', code: 'not-found', unavailable: true, message: '' };
  const { plan } = product;
  if (isConsumablePlan(plan)) {
    handlers?.onConsumable(plan, `ui-lab-${Date.now()}`);
    return { status: 'granted', plan };
  }
  const now = Date.now();
  const premium: PremiumState = { plan, productId: product.productId, expiresAt: yearPassEnd(now), ...(ios ? {} : { expiresEstimated: true }), verifiedAt: now };
  handlers?.onPremium(premium);
  return { status: 'purchased', premium };
}
