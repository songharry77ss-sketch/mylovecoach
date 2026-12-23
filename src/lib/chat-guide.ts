/**
 * 대화방이 그때그때 고르는 것 (1.7.0) — 입력창 위 안내 줄 하나와 목록 끝 카드 하나.
 * 화면(app/crush/[id])은 여기서 고른 것을 그리기만 한다.
 */
import { SIGNUP_BONUS } from '@/lib/billing/plans';
import type { QuotaStatus } from '@/lib/billing/quota';
import { timeOfDay } from '@/lib/format';
import { L } from '@/lib/i18n';
import { shouldShowSignupNudge, type SignupNudgeInput } from '@/lib/signup-nudge';

export interface ChatNotice {
  text: string;
  /** 오른쪽 글자 버튼 */
  actionLabel?: string;
  /** 누르면 — open: 잠긴 답 열기 · plans: 이용권 보기 · renew: 곧 끝나는 이용권 이어 쓰기 */
  action?: 'open' | 'plans' | 'renew';
  /** 옅은 파란 바탕으로 눈에 띄게 */
  emphasized?: boolean;
  /** 글 뒤에 남은 시간을 1초마다 줄여 붙인다 */
  countdownUntil?: number;
}

/**
 * 이용자의 첫 결과인지 — 이 방의 답도, 지금까지 쓴 횟수도 하나뿐이다.
 * 바로 뒤에는 「이제 끝」으로 읽히는 것(무료를 다 썼다는 줄·가입 카드)을 잠시 숨기고(quiet) 이어 물을 말만 둔다.
 */
export const isFirstResult = (analyzed: number, used: number): boolean => analyzed === 1 && used <= 1;
/** 그 「잠시」 — 답장을 복사했거나 결과를 끝까지 내렸으면 더 일찍 끝난다 */
export const FIRST_QUIET_MS = 20 * 1000;

export interface ChatNoticeInput {
  quota: QuotaStatus & { enforced: boolean };
  now: number;
  /** 가장 최근 답이 잠긴 미리보기면 가린 것 — 답장인지, 조언형 답인지 */
  locked: 'reply' | 'advice' | null;
  /** 가장 최근 답에서 상대가 거절했는지 — 팔지 않는다 */
  refusal: boolean;
  /** 가입할 수 있는데 아직 안 한 사람 */
  guest: boolean;
  /** 이 방에서 답을 받아 봤는지 — 써 보기 전에는 결제 화면으로 가는 길을 두지 않는다 */
  answered: boolean;
  /** 하루 이용권 값(지금 언어 표기). 모르거나 지금 팔지 않으면 null */
  price: string | null;
  /** AI 답이 멈춰 이용권을 팔지 않는 중 */
  stopped: boolean;
  /** 이용권이 끝나기 이만큼 전부터 알린다 (lib/billing/paywall-route 의 RENEW_NOTICE_MS) */
  renewMs: number;
  /** 첫 결과가 막 도착했는지 (FIRST_QUIET_MS) */
  quiet: boolean;
}

/** 입력창 위 안내 줄 — 갤럭시(폭 360)와 영어판에서도 한 줄에 들어가는 글만 쓴다 */
export function chatNotice({ quota, now, locked, refusal, guest, answered, price, stopped, renewMs, quiet }: ChatNoticeInput): ChatNotice | null {
  if (!quota.enforced || quiet) return null;
  if (locked) {
    return {
      text: locked === 'reply' ? L('추천 답장이 잠겨 있어요', 'Your best reply is locked') : L('답이 잠겨 있어요', 'This answer is locked'),
      actionLabel: L('열기', 'Unlock'),
      action: 'open',
      emphasized: true,
    };
  }
  if (quota.kind === 'intro') return { text: L('처음 5분은 무제한이에요', 'Unlimited for your first 5 min'), countdownUntil: quota.until };
  if (quota.kind === 'pass') {
    if (!quota.until || quota.until - now > renewMs) return null;
    return { text: L(`무제한이 ${timeOfDay(quota.until)}에 끝나요`, `Unlimited ends at ${timeOfDay(quota.until)}`), actionLabel: L('이어서 쓰기', 'Keep it going'), action: 'renew' };
  }
  if (quota.remaining === Infinity) return null;

  const noSale = refusal || stopped;
  if (quota.remaining <= 0) {
    if (noSale) return null;
    if (guest) return { text: L('무료 맛보기를 다 썼어요', 'Free trial used up'), actionLabel: L(`가입하면 ${SIGNUP_BONUS}회 더`, `Sign up for ${SIGNUP_BONUS} more`), action: 'plans', emphasized: true };
    return {
      text: L('오늘 무료를 다 썼어요', 'Out of free sessions today'),
      actionLabel: price ? L(`하루 무제한 ${price}`, `24h unlimited ${price}`) : L('하루 무제한', '24h unlimited'),
      action: 'plans',
      emphasized: true,
    };
  }
  const credits = quota.credits ?? 0;
  const free = quota.remaining - credits;
  const text = !credits
    ? L(`무료 ${free}회 남았어요`, `${free} free left`)
    : free
      ? L(`무료 ${free}회 · 횟수권 ${credits}회 남았어요`, `${free} free · ${credits} ${credits === 1 ? 'credit' : 'credits'} left`)
      : L(`횟수권 ${credits}회 남았어요`, `${credits} ${credits === 1 ? 'credit' : 'credits'} left`);
  return { text, ...(answered && !noSale ? { actionLabel: L('무제한 이용', 'Go unlimited'), action: 'plans' as const } : {}) };
}

/** 가입한 뒤 이만큼은 「무료가 생겼어요」 카드를 보여 준다 — 받은 무료를 한 번도 안 쓰고 떠나는 사람이 많았다 */
export const WELCOME_MS = 5 * 60 * 1000;

/** signup: 비회원에게 가입 권유 · welcome: 막 가입한 사람에게 생긴 무료 · who: 누구와의 대화인지 묻기 */
export type TailCard = 'signup' | 'welcome' | 'who' | null;

export interface TailInput extends SignupNudgeInput {
  /** 가장 최근 답이 잠겨 있는지 — 잠긴 카드가 이미 여는 길(가입·무료 1회·이용권)을 말하므로 그 아래에 또 권하지 않는다 */
  locked: boolean;
  /** 가장 최근 답에서 상대가 거절했는지 */
  refusal: boolean;
  joinedAt: number | null;
  /** 남은 가입 보너스 */
  bonus: number;
  /** 가장 최근 답을 받은 시각 */
  lastAnswerAt: number | null;
  /** 상대를 아직 모르는지 (이름·MBTI·관계를 알려 준 적 없음) */
  stranger: boolean;
  /** 첫 결과가 막 도착했는지 (FIRST_QUIET_MS) */
  quiet: boolean;
}

/** 목록 끝에 둘 카드 — 늘 하나만 */
export function tailCard(i: TailInput): TailCard {
  if (i.secret || i.sending || i.locked || i.quiet || i.analyzed < 1) return null;
  if (!i.refusal && shouldShowSignupNudge(i)) return 'signup';
  const justJoined = i.isMember && i.joinedAt != null && i.now - i.joinedAt < WELCOME_MS && i.bonus > 0;
  // 가입한 뒤 이미 한 번 받아 봤으면 다시 말하지 않는다
  if (justJoined && (i.lastAnswerAt ?? 0) <= (i.joinedAt ?? 0)) return 'welcome';
  return i.stranger && !i.refusal ? 'who' : null;
}
