/**
 * 결제로 보내는 길 하나 — 어느 화면이든 `router.push(paywallTarget(이유, { crushId, messageId }))` 만 쓴다.
 *
 *   막힌 순간(방금 하려던 일이 있다)          → /unlock  그 자리에서 올라오는 시트: 잠긴 답 + 값 + 버튼
 *   무료를 다 쓴 사람이 안내 줄·홈 알약을 누름 → /unlock
 *   구경(마이 「이용권 보기」)·곧 끝나요(renew) → /paywall  이용권을 모두 보는 화면
 *
 * 결제·가입으로 횟수가 생기면 막혔던 요청은 저절로 이어지고(hooks/use-resume-after-paywall), 누른 잠긴 답·결과서는 openAsked 가 연다.
 */
import { currentQuota, quotaEnforced } from '@/lib/billing/gate';
import { billingSupported } from '@/lib/billing/iap';
import { useAppStore } from '@/store/app-store';

/** renew: 이용권이 곧 끝나서 · unlock: 잠금 미리보기의 가린 답을 열려고 · report: 속마음 결과서 전체를 보려고 */
export type PaywallReason = 'quota' | 'regenerate' | 'my' | 'banner' | 'upsell' | 'report' | 'practice' | 'mind' | 'renew' | 'unlock';

/** 이용권이 이만큼 남으면 대화방 안내 줄에서 더 쓰기를 권한다 */
export const RENEW_NOTICE_MS = 60 * 60 * 1000;

/** 방금 하려던 일이 막힌 이유들 */
const BLOCKED: ReadonlySet<PaywallReason> = new Set(['quota', 'regenerate', 'report', 'practice', 'mind', 'unlock']);

/** 결제 화면이 「방금 그 답」을 보여 주고 열 수 있게 넘기는 것 — 어느 상대의 어느 코치 메시지인지 */
export type PaywallContext = {
  crushId?: string;
  messageId?: string;
  /** 비회원이 값을 눌러 왔다 — 가입을 먼저 권하지 않고 바로 결제로 연다 */
  buy?: '1';
};

/** 결제로 갈 때의 경로. 스토어 결제가 없는 곳(웹)은 시트에서 팔 것이 없어 늘 결제 화면 — 앱 받기가 거기에 있다 */
export function paywallTarget(reason: PaywallReason, context: PaywallContext = {}, now = Date.now()): { pathname: '/unlock' | '/paywall'; params: { reason: PaywallReason } & PaywallContext } {
  const blocked = BLOCKED.has(reason) || ((reason === 'banner' || reason === 'upsell') && currentQuota(now).remaining <= 0);
  return { pathname: quotaEnforced && billingSupported && blocked ? '/unlock' : '/paywall', params: { reason, ...context } };
}

/**
 * 결제·가입으로 열 수 있게 된 「방금 그것」을 연다 — 속마음 결과서(reason report) 또는 잠긴 답. 열려 있으면 true, 넘겨받은 것이 없으면 false.
 * 무제한이면 그냥, 횟수권·무료 횟수가 생긴 것이면 1회를 쓰고 연다 (store openPreview).
 * 이용권이 생기면 뒤에 있는 대화방이 먼저 열어 두기도 한다 (openPreviews)
 */
export function openAsked(reason: PaywallReason, { crushId, messageId }: PaywallContext): boolean {
  const s = useAppStore.getState();
  if (!crushId) return false;
  if (reason === 'report') return s.openDeepReport(crushId);
  const message = messageId ? s.messages[crushId]?.find((m) => m.id === messageId) : undefined;
  if (!message) return false;
  return message.preview ? s.openPreview(crushId, message.id) : true;
}
