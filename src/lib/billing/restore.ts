/** 구매 복원 버튼(결제 화면·설정)이 같이 쓰는 것 */
import { restorePremium } from '@/lib/billing/iap';
import { useAppStore } from '@/store/app-store';

/**
 * 스토어에 남은 구매를 되살린다 — 1년권·구독은 프리미엄으로, 아이폰의 7일 이용권은 남은 기간만큼 지갑에 들어온다.
 * none: 되살릴 것이 없음 · error: 스토어에 닿지 못함
 */
export async function restorePurchases(): Promise<'restored' | 'none' | 'error'> {
  const before = useAppStore.getState().wallet;
  const premium = await restorePremium();
  if (premium) useAppStore.getState().setPremium(premium);
  if (premium || useAppStore.getState().wallet !== before) return 'restored';
  return premium === null ? 'none' : 'error';
}
