import { useEffect, useState } from 'react';

import { usePlanProducts } from '@/hooks/use-plan-products';
import { priceText, productOf } from '@/lib/billing/catalog';
import { useQuota } from '@/lib/billing/gate';
import type { PlanProduct } from '@/lib/billing/iap';
import { saleOffer, saleWindow, type SaleOffer } from '@/lib/billing/sale';
import { authAvailable } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';

/**
 * 지금 이 사람에게 열 수 있는 하루 이용권 특가. 없으면 null.
 * 무료를 다 써서 막힌 회원에게만 — 비회원에게는 가입(무료)을 먼저 권하고, 특가 10분을 가입 화면 뒤에서 흘려보내지 않는다.
 * 특가 시계는 값을 실제로 그린 결제 시트·결제 화면이 시작한다 (components/billing/use-checkout). 여기서는 시작하지 않고, 마감되는 순간 한 번 다시 그려 정가로 돌린다
 */
export function useSaleOffer(products: PlanProduct[] | null): SaleOffer<PlanProduct> | null {
  const quota = useQuota();
  const member = useAppStore((s) => s.member != null);
  const startedAt = useAppStore((s) => s.saleOfferStartedAt);
  const { phase, endsAt } = saleWindow(startedAt, Date.now());
  const [, redraw] = useState(0);
  useEffect(() => {
    if (endsAt == null) return;
    const timer = setTimeout(() => redraw((n) => n + 1), endsAt - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [endsAt]);
  if ((authAvailable && !member) || quota.remaining > 0) return null;
  return phase === 'cooldown' ? null : saleOffer(products);
}

export interface DayOffer {
  /** 지금 낼 값 (특가면 특가) — 「2,900원」처럼 화면에 그대로 적는 글 */
  price: string;
  /** 정가 */
  regular: string;
  onSale: boolean;
}

/** 지금 이 사람에게 보여 줄 하루 이용권 값. 스토어에서 확인되지 않았으면 null (없는 상품·모르는 값은 적지 않는다) */
export function useDayOffer(): DayOffer | null {
  const products = usePlanProducts();
  const offer = useSaleOffer(products);
  const day = productOf(products, 'day');
  if (!day) return null;
  return { price: priceText((offer?.sale ?? day).displayPrice), regular: priceText(day.displayPrice), onSale: offer != null };
}
