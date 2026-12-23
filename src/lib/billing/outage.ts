/**
 * AI 답이 멈췄을 때의 결제 규칙 — 못 쓰는 동안에는 팔지 않고, 이용권을 쓰던 사람에게는 멈춘 시간을 돌려준다.
 *
 * 2026-12-18 22:14 이용권을 가장 많이 산 분이 AI 장애 중에 정가를 내고 24시간 동안 답을 하나도 받지 못했고,
 * 12-20 에 다시 산 이용권은 47분 뒤 옛 서버가 닫히면서 또 못 썼다. 앱이 아는 사실(마지막 요청이 서버 오류였고 그 뒤 성공이 없음)만으로 판단한다 —
 * 스토어 버전을 읽는 /api/version 은 AI 와 상관없이 멈출 수 있어 쓰지 않는다.
 */
import type { WalletState } from '@/lib/billing/quota';

/** 마지막 실패 뒤 이 시간 동안은 이용권을 팔지 않는다 (그 사이 한 번이라도 성공하면 바로 풀린다) */
export const STOP_SELLING_MS = 30 * 60 * 1000;
/** 이보다 짧게 멈춘 것은 돌려주지 않는다 (잠깐의 오류) */
const MIN_BACK_MS = 10 * 60 * 1000;
/** 한 번에 돌려주는 최대 시간 */
const MAX_BACK_MS = 24 * 60 * 60 * 1000;

/** 마지막 성공 뒤로 AI 요청이 서버 오류로 실패하기 시작한 때와 마지막으로 실패한 때 */
export interface AiTrouble {
  since: number;
  last: number;
}

export const noteFailure = (trouble: AiTrouble | null, now: number): AiTrouble => ({ since: trouble && trouble.since <= now ? trouble.since : now, last: now });

/** 지금 AI 답이 멈춰 있어 이용권을 팔면 안 되는지 */
export const aiStopped = (trouble: AiTrouble | null | undefined, now: number): boolean => trouble != null && now >= trouble.last && now - trouble.last < STOP_SELLING_MS;

/** 이용권과 겹친 멈춘 시간 — 답이 돌아온 순간(now)에 이만큼 이용권을 늘린다. 돌려줄 것이 없으면 0 */
export function lostPassMs(wallet: WalletState, trouble: AiTrouble | null | undefined, now: number): number {
  if (!trouble || !wallet.passUntil) return 0;
  const lost = Math.min(now, wallet.passUntil) - Math.max(trouble.since, wallet.passFrom ?? trouble.since);
  return lost < MIN_BACK_MS ? 0 : Math.min(lost, MAX_BACK_MS);
}

/** 12-18 14:50~12-19 16:57 AI 장애와 12-20 18:21 옛 서버 닫힘 — 이 사이에 이용권이 끝난 사람은 제대로 쓰지 못했다 (한국 시간) */
const DEC_OUTAGE = { from: Date.UTC(2026, 11, 18, 5, 50), to: Date.UTC(2026, 11, 22, 15, 0) };
const DEC_GIFT_KEY = 'goodwill:202612';
const DEC_GIFT_MS = 48 * 60 * 60 * 1000;

/** 스토어에서 실제로 산 기록이 있는지 — 가입 보너스·쿠폰·보상 표시는 뺀다 */
const bought = (granted: readonly string[]) => granted.some((key) => !/^(signup|coupon|goodwill):/.test(key));

/** 12월 장애와 이용권이 겹친 구매자에게 한 번만 — 이틀 무제한과 속마음 결과서 1건. 대상이 아니거나 이미 줬으면 null */
export function decemberGoodwill(wallet: WalletState, now: number): WalletState | null {
  if (wallet.granted.includes(DEC_GIFT_KEY) || !bought(wallet.granted)) return null;
  if (wallet.passUntil <= DEC_OUTAGE.from || wallet.passUntil > DEC_OUTAGE.to) return null;
  return { ...wallet, passUntil: now + DEC_GIFT_MS, passFrom: now, reports: Math.max(0, wallet.reports ?? 0) + 1, granted: [...wallet.granted, DEC_GIFT_KEY].slice(-50) };
}
