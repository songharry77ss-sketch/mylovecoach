/**
 * 이용권 글과 상품 목록 (1.7.0)
 * - 값은 스토어가 준 것만, 원화는 「3,900원」 모양. 원화가 아니면 스토어가 준 글 그대로
 * - 모든 화면이 한 목록을 본다: 하루 이용권이 확인될 때까지 다시 묻고, 그동안 확인된 다른 상품은 그대로 보인다
 */
import { act } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import { buyTitle, planCaption, planNote, planTerms, unlockTitle } from '@/components/billing/plan-text';
import { usePlanProducts } from '@/hooks/use-plan-products';
import { priceText, productOf, wonEach } from '@/lib/billing/catalog';
import { loadPlanProducts, type PlanProduct } from '@/lib/billing/iap';
import { DAY_PASS_MS } from '@/lib/billing/plans';

jest.mock('@/lib/billing/iap', () => ({ loadPlanProducts: jest.fn() }));

const DAY: PlanProduct = { plan: 'day', productId: 'mylovecoach.pass.day', displayPrice: '₩3,900', available: true, price: 3900, currency: 'KRW' };
const DEAL: PlanProduct = { ...DAY, productId: 'mylovecoach.pass.day.sale', displayPrice: '₩2,900', price: 2900, sale: true };
const YEAR: PlanProduct = { plan: 'year', productId: 'mylovecoach.pass.year', displayPrice: '₩29,800', available: true, price: 29800, currency: 'KRW' };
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
  expect(planNote('year', YEAR)).toBe('결과서도 무제한 · 하루 약 82원');
  expect(planNote('year', { ...YEAR, displayPrice: '$19.99', price: 19.99, currency: 'USD' })).toBe('결과서도 무제한');
  expect(planNote('day', DAY)).toBeNull();
  expect(wonEach({ displayPrice: 'IDR 49.000,00', price: 49000 }, 7)).toBeNull();
});

it('이름 아래 한 줄은 지금 사면 실제로 언제까지인지 — 이용 중이면 이어 붙인 때', () => {
  expect(planCaption('day', T, 0)).toBe('내일 오후 9:41까지 · 답장·속마음·연습');
  expect(planCaption('day', T, T + DAY_PASS_MS)).toBe('모레 오후 9:41까지 · 답장·속마음·연습');
  expect(planCaption('pass7', T, 0)).toBe('12월 30일까지');
  expect(planTerms('day')).toBe('한 번만 결제 · 자동 결제 없음 · 내일 저절로 끝나요');
  expect(planTerms('day', { extending: true })).toBe('한 번만 결제 · 자동 결제 없음 · 저절로 끝나요');
  expect(planTerms('day', { onSale: true })).toBe('한 번만 결제 · 자동 결제 없음');
});

it('하루 이용권이 확인될 때까지 다시 묻고, 확인되면 떠 있는 모든 화면이 함께 바뀐다', async () => {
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
  const partial = [{ ...DAY, available: false }, YEAR];
  await act(async () => answers[0](partial));
  expect(seen.chat).toBe(partial);

  // 결제 시트가 열리며 다시 묻는다 — 묻는 동안에도 확인된 1년권은 보인다
  await act(async () => void (sheet = create(<Probe name="sheet" />)));
  expect(load).toHaveBeenCalledTimes(2);
  expect(seen.sheet).toBe(partial);
  await act(async () => answers[1]([DAY, YEAR]));
  expect(productOf(seen.chat, 'day')).toBe(DAY);
  expect(productOf(seen.sheet, 'day')).toBe(DAY);

  // 확인됐으면 더 묻지 않는다
  await act(async () => sheet.update(<Probe name="sheet" attempt={1} />));
  expect(load).toHaveBeenCalledTimes(2);
  act(() => {
    chat.unmount();
    sheet.unmount();
  });
});
