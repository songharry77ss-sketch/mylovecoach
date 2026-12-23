/**
 * 이용권 글과 상품 목록 (1.7.0)
 * - 값은 스토어가 준 것만, 원화는 「3,900원」 모양. 원화가 아니면 스토어가 준 글 그대로
 * - 모든 화면이 한 목록을 본다: 다 받을 때까지 다시 묻고, 그동안 확인된 상품은 그대로 보인다
 * - 대화방의 잠긴 카드에 적는 값(useDayOffer)은 특가가 끝나는 순간 정가로 돌아간다
 */
import { act } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import { buyTitle, planCaption, planNote, planTerms, unlockTitle } from '@/components/billing/plan-text';
import { useDayOffer, type DayOffer } from '@/hooks/use-day-offer';
import { usePlanProducts } from '@/hooks/use-plan-products';
import { priceText, productOf, wonEach } from '@/lib/billing/catalog';
import { loadPlanProducts, type PlanProduct } from '@/lib/billing/iap';
import { DAY_PASS_MS } from '@/lib/billing/plans';
import { dayKey, EMPTY_WALLET } from '@/lib/billing/quota';
import { SALE_WINDOW_MS } from '@/lib/billing/sale';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ authAvailable: true }));
jest.mock('@/lib/billing/iap', () => ({ loadPlanProducts: jest.fn() }));

const DAY: PlanProduct = { plan: 'day', productId: 'mylovecoach.pass.day', displayPrice: '₩3,900', available: true, price: 3900, currency: 'KRW' };
const DEAL: PlanProduct = { ...DAY, productId: 'mylovecoach.pass.day.sale', displayPrice: '₩2,900', price: 2900, sale: true };
const YEAR: PlanProduct = { plan: 'year', productId: 'mylovecoach.pass.year', displayPrice: '₩29,800', available: true, price: 29800, currency: 'KRW' };
const WEEK: PlanProduct = { plan: 'pass7', productId: 'mylovecoach.pass.7days', displayPrice: '₩9,900', available: true, price: 9900, currency: 'KRW' };
/** 스토어의 답을 받지 못한 것 */
const UNKNOWN_WEEK: PlanProduct = { plan: 'pass7', productId: 'mylovecoach.pass.7days', displayPrice: '₩9,900' };
const T = new Date(2026, 11, 23, 21, 41).getTime();

it('원화는 「3,900원」, 다른 통화는 스토어가 준 그대로', () => {
  expect(priceText('₩3,900')).toBe('3,900원');
  expect(priceText('3,900원')).toBe('3,900원');
  expect(priceText('$1.99')).toBe('$1.99');
  expect(priceText('IDR 49.000,00')).toBe('IDR 49.000,00');
  expect(unlockTitle('2,900원', true)).toBe('2,900원으로 지금 열기');
  expect(buyTitle('day', '$1.99')).toBe('$1.99로 하루 무제한 시작하기');
});

it('하루 이용권을 고를 때 특가 상품이나 확인되지 않은 상품을 집지 않는다', () => {
  expect(productOf([DEAL, DAY], 'day')).toBe(DAY);
  expect(productOf([DEAL], 'day')).toBeNull();
  expect(productOf([{ ...DAY, available: undefined }], 'day')).toBeNull();
  expect(productOf(null, 'day')).toBeNull();
});

it('얼마꼴인지는 원화 스토어 값으로만 계산한다', () => {
  expect(planNote('year', YEAR, { reports: true })).toBe('결과서도 무제한 · 하루 약 82원');
  expect(planNote('year', YEAR, { reports: false })).toBe('하루 약 82원');
  expect(planNote('year', { ...YEAR, displayPrice: '$19.99', price: 19.99, currency: 'USD' }, { reports: true })).toBe('결과서도 무제한');
  expect(planNote('day', DAY, { reports: true })).toBeNull();
  expect(wonEach({ displayPrice: 'IDR 49.000,00', price: 49000 }, 7)).toBeNull();
});

it('이름 아래 한 줄은 지금 사면 실제로 언제까지인지 — 이용 중이면 이어 붙인 때', () => {
  expect(planCaption('day', T, 0)).toBe('내일 오후 9:41까지 · 답장·속마음 풀이·연습');
  expect(planCaption('day', T, T + DAY_PASS_MS)).toBe('모레 오후 9:41까지 · 답장·속마음 풀이·연습');
  expect(planCaption('day', T, 0, { keepAsking: true })).toBe('내일 오후 9:41까지\n몇 번이든 이어서 물어보기');
  expect(planCaption('pass7', T, 0)).toBe('12월 30일까지');
  expect(planTerms('day')).toBe('한 번만 결제 · 자동 결제 없음 · 내일 저절로 끝나요');
  expect(planTerms('day', { extending: true })).toBe('한 번만 결제 · 자동 결제 없음 · 저절로 끝나요');
  expect(planTerms('day', { onSale: true })).toBe('한 번만 결제 · 자동 결제 없음');
});

it('다 받을 때까지 다시 묻고, 받으면 떠 있는 모든 화면이 함께 바뀐다', async () => {
  const load = loadPlanProducts as jest.Mock;
  const answers: ((list: PlanProduct[]) => void)[] = [];
  load.mockImplementation(() => new Promise<PlanProduct[]>((resolve) => answers.push(resolve)));
  const seen: Record<string, PlanProduct[] | null> = {};
  function Probe({ name, attempt }: { name: string; attempt?: number }) {
    seen[name] = usePlanProducts(attempt);
    return null;
  }
  let chat!: ReactTestRenderer;
  let sheet!: ReactTestRenderer;

  await act(async () => void (chat = create(<Probe name="chat" />)));
  expect(seen.chat).toBeNull();
  const partial = [{ ...DAY, available: false }, YEAR, UNKNOWN_WEEK];
  await act(async () => answers[0](partial));
  expect(seen.chat).toEqual(partial);

  // 결제 시트가 열리며 다시 묻는다 — 묻는 동안에도 확인된 1년권은 보인다
  await act(async () => void (sheet = create(<Probe name="sheet" />)));
  expect(load).toHaveBeenCalledTimes(2);
  expect(seen.sheet).toEqual(partial);
  await act(async () => answers[1]([DAY, YEAR, UNKNOWN_WEEK, DEAL]));
  expect(productOf(seen.chat, 'day')).toBe(DAY);

  // 하루 이용권은 확인됐어도 7일 이용권의 답을 받지 못했으면 또 묻는다 — 이번에는 다른 쪽이 끊겨도 앞서 확인한 것은 그대로
  await act(async () => sheet.update(<Probe name="sheet" attempt={1} />));
  expect(load).toHaveBeenCalledTimes(3);
  await act(async () => answers[2]([{ ...DAY, available: undefined }, { ...YEAR, available: undefined }, WEEK]));
  expect(seen.chat).toEqual([DAY, YEAR, WEEK, DEAL]);
  expect(seen.sheet).toBe(seen.chat);

  // 다 받았으면 더 묻지 않는다
  await act(async () => sheet.update(<Probe name="sheet" attempt={2} />));
  expect(load).toHaveBeenCalledTimes(3);
  act(() => {
    chat.unmount();
    sheet.unmount();
  });
});

it('대화방에 적는 하루 값은 특가가 끝나는 순간 정가로 돌아간다 — 저장소가 바뀌지 않아도', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'Date'] });
  let now = T;
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  // 상품은 앞의 시험에서 받은 목록이 그대로 남아 있다 (앱이 켜져 있는 동안 한 번만 묻는다)
  useAppStore.setState({ member: { userId: 'u1', provider: 'apple', nickname: null, joinedAt: 1 }, wallet: EMPTY_WALLET, usage: { total: 5, day: dayKey(T), dayCount: 1 }, introArm: 'off', saleOfferStartedAt: T - SALE_WINDOW_MS + 60_000 });
  let offer: DayOffer | null = null;
  function Room() {
    offer = useDayOffer();
    return null;
  }
  let room!: ReactTestRenderer;
  await act(async () => void (room = create(<Room />)));
  expect(offer).toEqual({ price: '2,900원', regular: '3,900원', onSale: true });
  now = T + 61_000;
  await act(async () => void jest.advanceTimersByTime(61_000));
  expect(offer).toEqual({ price: '3,900원', regular: '3,900원', onSale: false });
  act(() => room.unmount());
  clock.mockRestore();
  jest.useRealTimers();
});
