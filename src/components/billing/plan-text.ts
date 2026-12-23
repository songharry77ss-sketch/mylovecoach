/** 이용권 줄과 결제 버튼의 글 — 결제 시트(/unlock)와 결제 화면(/paywall)이 같은 말을 쓴다. 값은 늘 스토어가 준 것(priceText)을 받는다 */
import { Platform } from 'react-native';

import { wonEach } from '@/lib/billing/catalog';
import type { PlanProduct } from '@/lib/billing/iap';
import { CREDITS_PER_PACK, PASS7_MS, subscriptionStoreName, yearPassEnd, type SellingPlan } from '@/lib/billing/plans';
import { formatDate, formatDay, formatPassEnd, passEndIfBoughtNow } from '@/lib/billing/quota';
import { SALE_COOLDOWN_MS, SALE_WINDOW_MS } from '@/lib/billing/sale';
import { L, LANG } from '@/lib/i18n';

export const PLAN_NAMES: Record<SellingPlan, string> = L(
  { day: '하루 무제한', pass7: '7일 무제한 + 결과서 1건', report: '속마음 결과서', year: '1년 무제한', credits: `횟수권 ${CREDITS_PER_PACK}회` },
  { day: '24 hours unlimited', pass7: '7 days unlimited + 1 deep report', report: 'Deep report', year: '1 year unlimited', credits: `${CREDITS_PER_PACK}-credit pack` },
);

/**
 * 이름 아래 한 줄 — 지금 사면 실제로 언제까지인지(이용 중이면 이어 붙인 때), 무엇이 들어 있는지.
 * keepAsking: 방금 글로 물은 것이 막힌 사람 — 하루 이용권을 산 뒤 가장 많이 하는 일이 이어서 묻는 것이라 그것을 말한다
 */
export function planCaption(plan: SellingPlan, now: number, passUntil: number, { keepAsking = false } = {}): string {
  switch (plan) {
    case 'day': {
      const end = formatPassEnd(passEndIfBoughtNow(passUntil, now), now);
      if (keepAsking) return L(`${end}까지\n몇 번이든 이어서 물어보기`, `Keep asking until ${end}`);
      // 「속마음」이라고만 적으면 들어 있지 않은 속마음 결과서로 읽힌다
      return L(`${end}까지 · 답장·속마음 풀이·연습`, `Until ${end}`);
    }
    case 'pass7': {
      const end = formatDay(passEndIfBoughtNow(passUntil, now, PASS7_MS));
      return L(`${end}까지`, `Until ${end}`);
    }
    case 'report':
      // 결과서는 서버에 올리지 않아 다른 기기로 옮기거나 되찾지 못한다
      return L('이 기기에서 계속 볼 수 있어요\n오늘 하루 무제한 포함', 'Yours to keep on this device\nPlus 24h unlimited');
    case 'year': {
      const end = formatDate(yearPassEnd(now));
      return L(`${end}까지`, `Until ${end}`);
    }
    case 'credits':
      return L('필요할 때만 한 번씩 · 기간 제한 없음', 'Use only when you need it · Never expires');
  }
}

interface ReportsKnown {
  /** 이 스토어에서 속마음 결과서를 팔거나 이미 가진 사람인지 — 아니면 결과서 이야기를 꺼내지 않는다 (본 적도 살 수도 없는 상품 이름이다) */
  reports: boolean;
}

/** 결제 화면에서 그 아래 한 줄 더 — 하루·한 번에 얼마꼴인지(원화 스토어 값으로만 계산한다), 1년권은 결과서도 무제한이라는 것 */
export function planNote(plan: SellingPlan, product: PlanProduct, { reports }: ReportsKnown): string | null {
  const won = plan === 'year' ? wonEach(product, 365) : plan === 'pass7' ? wonEach(product, 7) : plan === 'credits' ? wonEach(product, CREDITS_PER_PACK) : null;
  const each = !won ? null : plan === 'credits' ? L(`1회 약 ${won}원`, `About ₩${won} per session`) : L(`하루 약 ${won}원`, `About ₩${won}/day`);
  return [plan === 'year' && reports ? L('결과서도 무제한', 'Unlimited deep reports') : null, each].filter(Boolean).join(' · ') || null;
}

/** 「2,900원으로」 · 「$0.99로」 */
const withPrice = (price: string) => `${price}${price.endsWith('원') ? '으로' : '로'}`;

/** 결제 시트의 버튼 — 잠긴 것이 있으면 연다, 없으면 이어 한다 */
export const unlockTitle = (price: string, opens: boolean): string =>
  opens ? L(`${withPrice(price)} 지금 열기`, `Unlock now for ${price}`) : L(`${withPrice(price)} 바로 이어 하기`, `Keep going for ${price}`);

/** 결제 화면의 버튼 — 무엇을 얼마에 사는지 */
export function buyTitle(plan: SellingPlan, price: string): string {
  switch (plan) {
    case 'day':
      return L(`${withPrice(price)} 하루 무제한 시작하기`, `Get 24 hours for ${price}`);
    case 'pass7':
      return L(`${withPrice(price)} 7일 무제한 시작하기`, `Get 7 days for ${price}`);
    case 'report':
      return L(`${withPrice(price)} 결과서 받기`, `Get the report for ${price}`);
    case 'year':
      return L(`${withPrice(price)} 1년 무제한 시작하기`, `Get 1 year for ${price}`);
    case 'credits':
      return L(`${withPrice(price)} ${CREDITS_PER_PACK}회 충전하기`, `Get ${CREDITS_PER_PACK} credits for ${price}`);
  }
}

/** 버튼 아래 한 줄 — 한 번만 결제되고 저절로 끝난다는 것. 특가 중에는 앞에 남은 시간이 붙어 짧게, 이용 중에 더 사면 끝나는 날이 「내일」이 아니다 */
export function planTerms(plan: SellingPlan, { onSale = false, extending = false } = {}): string {
  const once = L('한 번만 결제 · 자동 결제 없음', 'One-time payment · No auto-renewal');
  if (onSale) return once;
  const ends: Record<SellingPlan, string> = L(
    { day: extending ? '저절로 끝나요' : '내일 저절로 끝나요', pass7: '저절로 끝나요', report: '결과서는 이 기기에 남아요', year: '저절로 끝나요', credits: '기간 제한 없음' },
    { day: 'Ends in 24 hours', pass7: 'Ends in 7 days', report: 'Kept on this device', year: 'Ends in 1 year', credits: 'Never expires' },
  );
  return `${once} · ${ends[plan]}`;
}

/** 결제 화면 맨 아래 자세한 안내 (결제 횟수·끝나는 때·기기 이동) */
export function finePrint(plan: SellingPlan, price: string, { onSale, reports }: ReportsKnown & { onSale: boolean }): string {
  const store = subscriptionStoreName(Platform.OS, LANG);
  /** 스토어 계정에 남는 것 — 두 스토어의 1년권과 아이폰의 7일 이용권 */
  const kept = L(`같은 ${store} 계정이면 기기를 바꿔도 「구매 복원」으로 다시 쓸 수 있어요.`, `On the same ${store} account, you can use it on a new device with “Restore purchases.”`);
  const here = L(
    '자동으로 다시 결제되지 않고, 결제한 이 기기에서 쓸 수 있어요 (다른 기기로 옮기거나 복원되지 않아요).',
    "It doesn't renew automatically and only works on this device (it can't be moved or restored to another device).",
  );
  const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ');
  switch (plan) {
    case 'day':
      return onSale
        ? L(
            `하루 이용권 특가는 ${price} 1회 결제로 결제한 때부터 24시간 동안 무제한이에요 (하루 이용권과 똑같아요). 특가는 무료를 다 쓴 회원에게 ${SALE_COOLDOWN_MS / 86_400_000}일에 한 번, ${SALE_WINDOW_MS / 60_000}분 동안 열리고 마감 뒤에는 정가로 돌아가요. ${here}`,
            `The 24-hour pass deal is a one-time payment of ${price} for 24 hours of unlimited use (same as the 24-hour pass). It opens once every ${SALE_COOLDOWN_MS / 86_400_000} days for ${SALE_WINDOW_MS / 60_000} minutes when you run out of free sessions, then goes back to the regular price. ${here}`,
          )
        : join(
            L(
              `하루 이용권은 ${price} 1회 결제로 결제한 때부터 24시간 동안 무제한이에요. 이미 이용 중이면 24시간이 이어서 늘어나요.`,
              `The 24-hour pass is a one-time payment of ${price} for 24 hours of unlimited use from purchase. If you already have a pass, 24 hours are added on.`,
            ),
            reports && L('속마음 결과서는 들어 있지 않아요.', "Deep reports aren't included."),
            here,
          );
    case 'pass7': {
      // 아이폰에서는 자동 갱신 없는 구독이라 스토어 계정에 남는다 (lib/billing/iap storeType)
      const rest = Platform.OS === 'ios' ? L(`자동으로 다시 결제되지 않아요. ${kept}`, `It never renews automatically. ${kept}`) : here;
      return L(
        `7일 이용권은 ${price} 1회 결제로 결제한 때부터 7일 동안 무제한이고, 속마음 결과서 1건이 들어 있어요. 이미 이용 중이면 7일이 이어서 늘어나요. ${rest}`,
        `The 7-day pass is a one-time payment of ${price} for 7 days of unlimited use from purchase, plus 1 deep report. If you already have a pass, 7 days are added on. ${rest}`,
      );
    }
    case 'report':
      return L(
        `속마음 결과서는 ${price} 1회 결제로 결과서 1건과 결제한 때부터 24시간 무제한을 드려요. 결과서는 AI가 대화를 보고 추측한 참고용이에요. ${here}`,
        `The deep report is a one-time payment of ${price} for 1 deep report and 24 hours of unlimited use from purchase. Reports are AI guesses for reference only. ${here}`,
      );
    case 'year':
      return join(
        L(
          `1년권은 ${price} 1회 결제로 결제한 날부터 1년 동안 코칭·속마음·연습이 모두 무제한이에요.`,
          `The 1-year pass is a one-time payment of ${price} for unlimited coaching, mind reads and practice for 1 year from the purchase date.`,
        ),
        reports && L('속마음 결과서도 무제한이에요.', 'Deep reports are unlimited too.'),
        L(
          '자동으로 갱신되거나 다시 결제되지 않아요. 1년이 지나면 무료 이용으로 돌아가고, 계속 쓰려면 그때 다시 결제하면 돼요.',
          'It never renews or charges you again. After a year you go back to the free plan — just buy again if you want to keep going.',
        ),
        kept,
      );
    case 'credits':
      return L(
        `횟수권은 ${price} 1회 결제로 코칭 ${CREDITS_PER_PACK}회가 충전되고 기간 제한이 없어요. 무료 횟수를 먼저 쓰고 그다음 횟수권이 차감돼요. ${here}`,
        `The credit pack is a one-time payment of ${price} for ${CREDITS_PER_PACK} coaching sessions that never expire. Free sessions are used first, then credits. ${here}`,
      );
  }
}
