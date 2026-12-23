/**
 * 웹에는 인앱결제가 없습니다. 프리미엄은 앱(iOS/Android)에서만 구매할 수 있어요.
 * 화면 실험실 빌드(EXPO_PUBLIC_UI_LAB=1, docs/UI_LAB.md)에서만 가짜 스토어를 끼워 앱과 같은 결제 화면을 봅니다 — 보통 빌드에서는 그 갈래가 번들에서 빠집니다.
 */
import { fallbackPrice } from '@/lib/billing/fallback-price';
import { PRODUCT_IDS, SELLING_PLANS, type ConsumablePlanKey, type PlanKey } from '@/lib/billing/plans';
import type { PremiumState } from '@/lib/billing/quota';
import { L } from '@/lib/i18n';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lab = process.env.EXPO_PUBLIC_UI_LAB === '1' ? (require('@/lab/store') as typeof import('@/lab/store')) : null;

export const billingSupported = lab != null;

export interface PlanProduct {
  plan: PlanKey;
  productId: string;
  displayPrice: string;
  offerToken?: string | null;
  available?: boolean;
  price?: number | null;
  currency?: string | null;
  sale?: boolean;
}

export type PurchaseOutcome =
  | { status: 'purchased'; premium: PremiumState }
  | { status: 'granted'; plan: ConsumablePlanKey }
  | { status: 'pending' }
  | { status: 'cancelled' }
  | ({ status: 'error'; message: string; unavailable: boolean } & StoreProblem);

export async function initBilling(handlers: {
  onPremium: (premium: PremiumState) => void;
  onConsumable: (plan: ConsumablePlanKey, transactionId: string) => void;
}): Promise<PremiumState | null | undefined> {
  lab?.connect(handlers);
  return undefined;
}
export interface StoreProblem {
  code: string;
  responseCode?: number;
}
export const lastStoreProblem = (): StoreProblem | null => lab?.problem() ?? null;
export function endBilling() {}
export async function loadPlanProducts(): Promise<PlanProduct[]> {
  if (lab) return lab.loadPlanProducts();
  return SELLING_PLANS.map((plan) => ({ plan, productId: PRODUCT_IDS[plan], displayPrice: fallbackPrice(plan) }));
}
<<<<<<< b52f708e5cb7fc8bdf16bdd9b5d5c9f70da58dc8
export async function purchasePlan(_product: PlanProduct): Promise<PurchaseOutcome> {
  return { status: 'error', code: 'web', unavailable: false, message: L('프리미엄은 앱에서 구매할 수 있어요.', 'You can buy Premium in the app.') };
=======
export async function purchasePlan(product: PlanProduct): Promise<PurchaseOutcome> {
  if (lab) return lab.purchasePlan(product);
  return { status: 'error', message: L('프리미엄은 앱에서 구매할 수 있어요.', 'You can buy Premium in the app.') };
>>>>>>> 0d0b38b4bd47c4fdc5504e4562f24ce5831fae42
}
export async function queryEntitlement(): Promise<PremiumState | null | undefined> {
  return undefined;
}
export async function restorePremium(): Promise<PremiumState | null | undefined> {
  return undefined;
}
export async function openSubscriptionManagement(): Promise<void> {}
