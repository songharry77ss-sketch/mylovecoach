/** 스토어 상품 목록에서 고르고, 스토어가 준 값을 화면 글로 적는 함수들 — 결제 시트·결제 화면·잠긴 카드가 같이 쓴다 (앱 전용) */
import type { PlanProduct } from '@/lib/billing/iap';
import type { PlanKey } from '@/lib/billing/plans';
import { priceNumber } from '@/lib/billing/sale';
import { isKo } from '@/lib/i18n';

/** 스토어에서 확인된 이용권. 없으면 null — 화면에 그리지 않는다 (하루 이용권 특가 상품은 lib/billing/sale 이 본다) */
export const productOf = (products: readonly PlanProduct[] | null | undefined, plan: PlanKey): PlanProduct | null =>
  products?.find((p) => p.plan === plan && !p.sale && p.available === true) ?? null;

/** 더 물을 것이 없는 목록인지 — 하루 이용권이 확인됐고, 나머지도 스토어가 있다·없다 답했다 (available 이 빈 것은 답을 받지 못한 것) */
export const fullyLoaded = (products: readonly PlanProduct[] | null | undefined): boolean => productOf(products, 'day') != null && (products ?? []).every((p) => p.available != null);

/** 「₩3,900」 → 「3,900원」. 원화가 아니거나 영어판이면 스토어가 준 그대로 */
export function priceText(display: string): string {
  const won = isKo ? /^\s*₩\s?([\d,]+)\s*$/.exec(display) : null;
  return won ? `${won[1]}원` : display;
}

/** 원화 값을 count 로 나눈 숫자 「82」 — 원화가 아니면 null (다른 통화는 나눈 값을 적는 법이 나라마다 달라 적지 않는다) */
export function wonEach(product: Pick<PlanProduct, 'displayPrice' | 'price'>, count: number): string | null {
  const price = product.displayPrice.includes('₩') ? priceNumber(product) : null;
  return price ? Math.round(price / count).toLocaleString('ko-KR') : null;
}
