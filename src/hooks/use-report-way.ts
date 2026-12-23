import { usePlanProducts } from '@/hooks/use-plan-products';
import { priceText, productOf } from '@/lib/billing/catalog';
import { useReportsOpenable } from '@/lib/billing/gate';
import { billingSupported } from '@/lib/billing/iap';
import { aiStopped } from '@/lib/billing/outage';
import { useAppStore } from '@/store/app-store';

/** 지금 이 사람이 속마음 결과서 전체를 볼 수 있는 길 */
export type ReportWay =
  /** 1년권·구독·팀원 — 그냥 열린다 */
  | { kind: 'free' }
  /** 가진 결과서가 있다 */
  | { kind: 'owned'; left: number }
  /** 스토어에서 확인된 값 — 「6,900원」처럼 화면에 그대로 적는 글 */
  | { kind: 'buy'; price: string }
  /** 살 수 있는 상품이지만 AI 답이 멈춰 있어 지금은 팔지 않는다 (lib/billing/outage) — 값을 보이지 않는다 */
  | { kind: 'paused' }
  /** 스토어에 묻는 중 */
  | { kind: 'loading' }
  /** 살 수 없는 곳 — 웹이거나, 스토어에 결과서 상품이 없다. again: 스토어에 닿지 못한 것이라 다시 물어볼 만하다 */
  | { kind: 'none'; again: boolean };

/** attempt 를 올리면 스토어에 다시 묻는다 */
export function useReportWay(attempt = 0): ReportWay {
  const products = usePlanProducts(attempt);
  const openable = useReportsOpenable();
  const stopped = useAppStore((s) => aiStopped(s.aiTrouble, Date.now()));
  if (openable === Infinity) return { kind: 'free' };
  if (openable > 0) return { kind: 'owned', left: openable };
  if (!billingSupported) return { kind: 'none', again: false };
  if (products == null) return { kind: 'loading' };
  const report = productOf(products, 'report');
  if (!report) return { kind: 'none', again: !productOf(products, 'day') };
  return stopped ? { kind: 'paused' } : { kind: 'buy', price: priceText(report.displayPrice) };
}

/** 전체를 볼 길이 있는지 — 없으면 결과서 이야기를 꺼내지 않는다 (누른 사람이 막다른 길을 만나지 않게) */
export const reportReachable = (way: ReportWay): boolean => way.kind !== 'loading' && way.kind !== 'none';

/** 이 상대의 결과서 화면으로 가는 메뉴를 보여도 되는지 — 전체를 볼 길이 있거나, 이미 만들어 둔 것(예전 보고서까지)이 있을 때만 */
export function useReportEntry(crushId: string): boolean {
  const way = useReportWay();
  const kept = useAppStore((s) => {
    const crush = s.crushes[crushId];
    return Boolean(crush?.deep || crush?.deepPast?.length || crush?.report);
  });
  return kept || reportReachable(way);
}
