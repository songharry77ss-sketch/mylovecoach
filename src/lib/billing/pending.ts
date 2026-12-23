/**
 * 스토어가 승인을 기다리는 결제 (편의점 결제·보호자 승인 등) — 화면 밖에 적어 두어, 닫았다 다시 열거나 앱을 껐다 켜도 같은 것을 또 사지 않게 한다.
 * 특가와 정가는 상품 번호가 달라 스토어가 두 번째 결제를 막아 주지 않는다.
 * 그 이용권이 들어오면 저장소가 지운다 (app-store grantConsumable·setPremium). 승인되지 않고 끝난 것은 스토어가 알려 주지 않아 하루 뒤 잊는다.
 */
import type { SellingPlan } from '@/lib/billing/plans';

export interface PendingPurchase {
  plan: SellingPlan;
  /** 결제한 값과 그때의 취소선 정가 — 기다리는 사이 특가가 끝나도 낸 값 그대로 보인다 */
  price: string;
  regular: string | null;
  at: number;
}

export const PENDING_MS = 24 * 60 * 60 * 1000;

/** 아직 기다리는 결제. 오래됐으면 null */
export const pendingOf = (pending: PendingPurchase | null | undefined, now: number): PendingPurchase | null =>
  pending && now >= pending.at && now - pending.at < PENDING_MS ? pending : null;
