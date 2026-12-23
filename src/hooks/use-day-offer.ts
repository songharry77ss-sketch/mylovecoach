import { usePlanProducts } from '@/hooks/use-plan-products';
import { useQuota } from '@/lib/billing/gate';
import { saleAudience, saleOffer, saleWindow } from '@/lib/billing/sale';
import { authAvailable } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';

export interface DayOffer {
  /** 지금 낼 값 (특가면 특가) */
  price: string;
  /** 정가 */
  regular: string;
  onSale: boolean;
}

/**
 * 지금 이 사람에게 보여 줄 하루 이용권 값. 스토어에서 확인되지 않았으면 null (없는 상품·모르는 값은 적지 않는다).
 * 특가는 무료를 다 써서 막힌 회원에게만 — 비회원에게는 가입(무료)을 먼저 권하고, 특가 10분을 가입 화면 뒤에서 흘려보내지 않는다.
 * 특가 시계는 결제 시트가 값을 실제로 그릴 때 시작한다 (여기서는 시작하지 않는다)
 */
export function useDayOffer(): DayOffer | null {
  const products = usePlanProducts();
  const quota = useQuota();
  const member = useAppStore((s) => s.member != null);
  const startedAt = useAppStore((s) => s.saleOfferStartedAt);
  const day = products?.find((p) => p.plan === 'day' && !p.sale && p.available === true);
  if (!day?.displayPrice) return null;
  const blockedMember = (member || !authAvailable) && quota.remaining <= 0 && saleAudience(quota.kind);
  const offer = blockedMember && saleWindow(startedAt, Date.now()).phase !== 'cooldown' ? saleOffer(products) : null;
  return { price: offer?.sale.displayPrice ?? day.displayPrice, regular: day.displayPrice, onSale: offer != null };
}
