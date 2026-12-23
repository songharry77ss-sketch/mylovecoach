import { useEffect, useSyncExternalStore } from 'react';

import { fullyLoaded, productOf } from '@/lib/billing/catalog';
import { loadPlanProducts, type PlanProduct } from '@/lib/billing/iap';
import type { PlanKey } from '@/lib/billing/plans';

/**
 * 스토어 상품 목록 (현지 표시 가격 + 지금 살 수 있는지). 모든 화면이 한 목록을 본다 —
 * 결제 시트가 다시 물어 하루 이용권을 찾으면, 뒤에 있는 대화방의 잠긴 카드에도 값이 함께 채워진다.
 * 다 받은 목록(fullyLoaded)만 앱이 켜져 있는 동안 그대로 쓴다. 덜 받은 것을 굳히면 앱을 껐다 켤 때까지 빠진 이용권을 살 수 없다.
 */
let products: PlanProduct[] | null = null;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: PlanProduct[] | null) {
  products = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const current = () => products;

/** 이번에 답을 받지 못한 상품은 앞서 확인한 것을 그대로 둔다 — 다시 묻다 끊겨도 보이던 줄이 사라지지 않게 */
function keepKnown(next: PlanProduct[]): PlanProduct[] {
  if (!products) return next;
  const known = products;
  const list = next.map((p) => (p.available == null ? (known.find((k) => k.productId === p.productId) ?? p) : p));
  // 특가 상품은 확인됐을 때만 목록에 있다 — 하루 이용권과 함께 묻는 것이라 그쪽 답이 없었으면 이것도 모르는 것이다
  const deal = known.find((k) => k.sale);
  return deal && next.some((p) => p.plan === 'day' && p.available == null) ? [...list, deal] : list;
}

/** 덜 받은 목록이면 스토어에 (다시) 묻는다. 확인된 상품은 묻는 동안에도 그대로 두고, 하나도 없으면 「불러오는 중」으로 */
function load() {
  if (fullyLoaded(products)) return;
  if (products && !products.some((p) => p.available === true)) publish(null);
  pending ??= loadPlanProducts()
    .then(
      (next) => publish(keepKnown(next)),
      () => publish(products ?? []),
    )
    .finally(() => {
      pending = null;
    });
}

/** 불러오는 중이면 null. attempt 를 올리면(다시 불러오기) 덜 받은 것을 스토어에 다시 묻는다 */
export function usePlanProducts(attempt = 0): PlanProduct[] | null {
  useEffect(load, [attempt]);
  return useSyncExternalStore(subscribe, current, current);
}

/**
 * 스토어에서 확인된 상품이면 그 표시 가격(정가), 아니면 null.
 * 웹·스토어 연결 실패처럼 확인하지 못한 경우에도 null — 없는 상품을 안내하지 않도록 문구는 일반 표현으로 돌린다.
 */
export const onSalePrice = (list: PlanProduct[] | null, plan: PlanKey): string | null => productOf(list, plan)?.displayPrice ?? null;
