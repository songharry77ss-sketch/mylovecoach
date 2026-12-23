/** 구매 복원 버튼(결제 화면·설정)이 같이 쓰는 것 */
import { restoreFromStore } from '@/lib/billing/iap';
import { formatDay } from '@/lib/billing/quota';
import { L } from '@/lib/i18n';
import { useAppStore } from '@/store/app-store';

/** restored: 되살렸다 · using: 되살릴 7일 이용권이 이미 들어와 쓰고 있다 · none: 되살릴 것이 없다 · error: 스토어에 닿지 못했다 */
export interface RestoreOutcome {
  result: 'restored' | 'using' | 'none' | 'error';
  /** 그대로 보여 주는 글 */
  text: string;
}

/** 스토어에 남은 구매를 되살린다 — 1년권·구독은 프리미엄으로, 아이폰의 7일 이용권은 남은 기간만큼 지갑에 들어온다 */
export async function restorePurchases(): Promise<RestoreOutcome> {
  const before = useAppStore.getState().wallet;
  const found = await restoreFromStore();
  if (!found) return { result: 'error', text: L('스토어에 연결하지 못했어요. 잠시 후 다시 시도해주세요.', "Couldn't connect to the store. Try again in a moment.") };
  if (found.premium) useAppStore.getState().setPremium(found.premium);
  const { wallet } = useAppStore.getState();
  if (found.premium || wallet !== before) return { result: 'restored', text: L('구매 내역을 복원했어요.', 'Purchases restored.') };
  // 앱을 켤 때 이미 들어온 것 — 「복원할 것이 없다」고 하면 산 이용권이 사라진 줄 안다
  if (found.pass7 && wallet.passUntil > Date.now()) {
    const until = formatDay(wallet.passUntil);
    return { result: 'using', text: L(`7일 이용권을 쓰고 있어요 · ${until}까지`, `Your 7-day pass is active · Until ${until}`) };
  }
  return { result: 'none', text: L('복원할 구매 내역이 없어요.', 'No purchases to restore.') };
}
