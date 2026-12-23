/**
 * 스토어 상품 조회가 실패할 때 (10-29 Android 「상품 정보를 불러오지 못했어요. (query-product)」)
 * - 한 번 실패하면 스토어 연결을 새로 맺고 다시 묻는다
 * - 그래도 실패하면 Google Play 응답 코드를 안내 문구에 붙이고, 원인을 lastStoreProblem 으로 남긴다
 * - 일회성 상품과 구독을 따로 물어서, 한쪽이 실패해도 다른 쪽은 판다
 * - 1년권(2026-11-07): iOS 자동 갱신 없는 구독·Android 선불 요금제라 구독(subs)으로 묻고 산다. 평생권은 더 묻지 않는다
 * - 없는 상품(2026-12-23): Google Play 는 없는 상품도 빈 값과 상태로 돌려준다 — 팔지 않고, 결제 오류에는 코드를 담는다
 * - 결제는 한 번에 하나(2026-12-23): 앞서 연 결제가 끝나기 전에는 새로 열지 않고, 화면이 닫혔으면 결제창을 띄우지 않는다
 * - 7일 이용권(2026-12-23): 아이폰은 자동 갱신 없는 구독(subs), 안드로이드는 소모성(in-app). 지급은 둘 다 지갑으로
 */
import { yearPassEnd } from '@/lib/billing/plans';

const mockIap = {
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(),
  purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
  purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
  isUserCancelledError: jest.fn(() => false),
  getUserFriendlyErrorMessage: jest.fn(() => ''),
  requestPurchase: jest.fn(() => new Promise(() => {})),
  getAvailablePurchases: jest.fn(async () => []),
  finishTransaction: jest.fn(async () => {}),
};
jest.mock('expo-iap', () => mockIap);

type Iap = typeof import('@/lib/billing/iap');
let iap: Iap;

const product = (id: string) => ({ id, displayPrice: `₩${id.length}`, platform: 'ios', type: 'in-app' });
const playError = (responseCode: number) => Object.assign(new Error('Failed to query products'), { code: 'query-product', responseCode });

beforeEach(() => {
  jest.clearAllMocks();
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- 테스트마다 스토어 연결 상태를 새로 시작한다
  iap = require('@/lib/billing/iap');
});

describe('스토어 상품 조회 실패', () => {
  it('처음 조회가 끊김(-1)으로 실패하면 연결을 새로 맺고 다시 물어 상품을 보여 준다', async () => {
    mockIap.fetchProducts
      .mockRejectedValueOnce(playError(-1))
      .mockResolvedValueOnce([product('mylovecoach.pass.day'), product('mylovecoach.credits.10')])
      .mockResolvedValueOnce([]);

    const list = await iap.loadPlanProducts();

    expect(mockIap.endConnection).toHaveBeenCalledTimes(1);
    expect(mockIap.initConnection).toHaveBeenCalledTimes(2);
    expect(list.find((p) => p.plan === 'day')?.available).toBe(true);
    expect(list.find((p) => p.plan === 'credits')?.available).toBe(true);
    // 구매 이벤트 리스너는 한 번만 붙는다 (다시 연결해도 중복 충전이 생기지 않게)
    expect(mockIap.purchaseUpdatedListener).toHaveBeenCalledTimes(1);
  });

  it('일회성 상품과 구독을 따로 묻는다 — 구독 조회가 실패해도 하루 이용권·횟수권은 판다', async () => {
    mockIap.fetchProducts.mockImplementation(async ({ type }: { type: string }) => {
      if (type === 'subs') throw playError(-2);
      return [product('mylovecoach.pass.day'), product('mylovecoach.credits.10')];
    });

    const list = await iap.loadPlanProducts();

    expect(mockIap.fetchProducts).toHaveBeenCalledWith(expect.objectContaining({ type: 'in-app' }));
    // 2026-11-28 주간 구독 판매 중단 — 구독 조회는 자동 갱신 없는 7일 이용권(아이폰)과 1년권만
    expect(mockIap.fetchProducts).toHaveBeenCalledWith({ skus: ['mylovecoach.pass.7days', 'mylovecoach.pass.year'], type: 'subs' });
    expect(list.find((p) => p.plan === 'day')?.available).toBe(true);
    expect(list.find((p) => p.plan === 'weekly')).toBeUndefined();
    // 「스토어에 없다」가 아니라 아직 모르는 것 — 화면이 뒤에서 다시 묻는다 (hooks/use-plan-products)
    expect(list.filter((p) => p.available === undefined).map((p) => p.plan)).toEqual(['pass7', 'year']);
    expect(list.find((p) => p.plan === 'report')?.available).toBe(false);
  });

  it('다시 물어도 실패하면 기본 목록을 주고, 원인(오류 코드·Google Play 응답 코드)을 남긴다', async () => {
    mockIap.fetchProducts.mockRejectedValue(playError(3));

    const list = await iap.loadPlanProducts();

    expect(list.every((p) => p.available === undefined)).toBe(true);
    expect(iap.lastStoreProblem()).toEqual({ code: 'query-product', responseCode: 3 });
  });

  it('결제 직전 조회가 「결제 사용 불가(3)」로 실패하면 스토어 앱 확인을 안내하고 응답 코드를 붙인다', async () => {
    mockIap.fetchProducts.mockRejectedValue(playError(3));

    const outcome = await iap.purchasePlan({ plan: 'credits', productId: 'mylovecoach.credits.10', displayPrice: '₩4,900' });

    expect(outcome.status).toBe('error');
    if (outcome.status !== 'error') return;
    expect(outcome.message).toContain('스토어 앱을 열어 로그인·업데이트');
    expect(outcome.message).toContain('(query-product · 3)');
    // 스토어 전체의 문제라 이 상품만 빼지 않는다
    expect(outcome).toMatchObject({ code: 'query-product', responseCode: 3, unavailable: false });
    expect(mockIap.requestPurchase).not.toHaveBeenCalled();
  });

  it('결제 직전 조회가 「기능 미지원(-2)」이면 기다리지 않고 스토어 앱 업데이트를 안내한다 (2026-11-20 04시)', async () => {
    mockIap.fetchProducts.mockRejectedValue(playError(-2));

    const outcome = await iap.purchasePlan({ plan: 'credits', productId: 'mylovecoach.credits.10', displayPrice: '₩4,900' });

    expect(outcome.status).toBe('error');
    if (outcome.status !== 'error') return;
    expect(outcome.message).toContain('스토어 앱이 오래돼서');
    expect(outcome.message).toContain('(query-product · -2)');
    expect(mockIap.fetchProducts).toHaveBeenCalledTimes(2);
    expect(mockIap.requestPurchase).not.toHaveBeenCalled();
  });

  it('결제 직전 조회가 한 번 실패해도 다시 연결해 찾으면 결제 시트를 띄운다', async () => {
    mockIap.fetchProducts.mockRejectedValueOnce(playError(-1)).mockResolvedValueOnce([product('mylovecoach.credits.10')]);

    void iap.purchasePlan({ plan: 'credits', productId: 'mylovecoach.credits.10', displayPrice: '₩4,900' });
    await new Promise((r) => setTimeout(r, 0));

    expect(mockIap.endConnection).toHaveBeenCalledTimes(1);
    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      type: 'in-app',
      request: { apple: { sku: 'mylovecoach.credits.10' }, google: { skus: ['mylovecoach.credits.10'] } },
    });
    expect(iap.lastStoreProblem()).toEqual({ code: 'query-product', responseCode: -1 });
  });

  describe('결제 직전 조회가 잠깐의 오류(-1·2·12)로 거듭 실패할 때 (2026-11-20 1년권 「query-product · 12」)', () => {
    afterEach(() => jest.useRealTimers());

    it('다시 연결해도 12 면 조금 기다렸다 한 번 더 묻고, 그때 찾으면 결제 시트를 띄운다', async () => {
      jest.useFakeTimers();
      mockIap.fetchProducts
        .mockRejectedValueOnce(playError(12))
        .mockRejectedValueOnce(playError(12))
        .mockResolvedValueOnce([product('mylovecoach.credits.10')]);

      void iap.purchasePlan({ plan: 'credits', productId: 'mylovecoach.credits.10', displayPrice: '₩4,900' });
      await jest.advanceTimersByTimeAsync(0);
      expect(mockIap.requestPurchase).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(iap.PURCHASE_RETRY_DELAY_MS);

      expect(mockIap.fetchProducts).toHaveBeenCalledTimes(3);
      expect(mockIap.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ type: 'in-app' }));
    });

    it('끝까지 12 면 스토어 앱 열기·네트워크 바꾸기를 안내하고 응답 코드를 붙인다', async () => {
      jest.useFakeTimers();
      mockIap.fetchProducts.mockRejectedValue(playError(12));

      const pending = iap.purchasePlan({ plan: 'year', productId: 'mylovecoach.pass.year', displayPrice: '₩29,800' });
      await jest.advanceTimersByTimeAsync(iap.PURCHASE_RETRY_DELAY_MS);
      const outcome = await pending;

      expect(outcome.status).toBe('error');
      if (outcome.status !== 'error') return;
      expect(outcome.message).toContain('스토어 앱을 한 번 열었다가 돌아오거나');
      expect(outcome.message).toContain('(query-product · 12)');
      expect(mockIap.fetchProducts).toHaveBeenCalledTimes(4);
      expect(mockIap.requestPurchase).not.toHaveBeenCalled();
    });

    it('결제 사용 불가(3)처럼 기다려도 안 풀리는 오류는 기다리지 않고 바로 알린다', async () => {
      jest.useFakeTimers();
      mockIap.fetchProducts.mockRejectedValue(playError(3));

      const outcome = await iap.purchasePlan({ plan: 'credits', productId: 'mylovecoach.credits.10', displayPrice: '₩4,900' });

      expect(outcome.status).toBe('error');
      expect(mockIap.fetchProducts).toHaveBeenCalledTimes(2);
    });
  });
});

describe('스토어에 없는 상품 — Google Play 는 빈 값과 상태로 돌려준다 (2026-12-23)', () => {
  /** openiap-google 의 unavailableInAppProduct·unavailableSubscriptionProduct 와 같은 모양 */
  const missing = (id: string, type: string, status = 'not-found') => ({
    id, platform: 'android', type, title: '', description: '', displayPrice: '', price: null, currency: '', productStatusAndroid: status, ...(type === 'subs' ? { subscriptionOffers: [] } : {}),
  });
  const onSale = (id: string, price: number) => ({ id, platform: 'android', type: 'in-app', displayPrice: `₩${price}`, price, currency: 'KRW', productStatusAndroid: 'ok' });
  /** 하루 이용권만 있는 Play */
  const playStore = async ({ skus, type }: { skus: string[]; type: string }) => skus.map((id) => (id === 'mylovecoach.pass.day' ? onSale(id, 3900) : missing(id, type)));

  it('없는 상품은 팔지 않는다 — 확인된 상품의 값은 스토어가 준 것만', async () => {
    mockIap.fetchProducts.mockImplementation(playStore);

    const list = await iap.loadPlanProducts();

    expect(list.filter((p) => p.available).map((p) => [p.plan, p.displayPrice])).toEqual([['day', '₩3900']]);
    expect(list.some((p) => p.sale)).toBe(false);
    expect(iap.lastStoreProblem()).toBeNull();
  });

  it('상태가 ok 라도 값이 비었거나, 상태를 모르면(unknown) 팔지 않는다', async () => {
    mockIap.fetchProducts.mockImplementation(async ({ skus, type }: { skus: string[]; type: string }) =>
      skus.map((id) => (id === 'mylovecoach.pass.day' ? { ...onSale(id, 3900), displayPrice: '' } : missing(id, type, 'unknown'))),
    );

    const list = await iap.loadPlanProducts();

    expect(list.some((p) => p.available)).toBe(false);
    // 답은 받았는데 살 수 있는 상품이 하나도 없다
    expect(iap.lastStoreProblem()).toEqual({ code: 'no-products' });
  });

  it('결제 직전 조회에서 없는 상품으로 오면 결제창을 열지 않고 「이 상품만」의 문제로 알린다', async () => {
    mockIap.fetchProducts.mockImplementation(playStore);

    const outcome = await iap.purchasePlan({ plan: 'credits', productId: 'mylovecoach.credits.10', displayPrice: '₩4,900' });

    expect(outcome).toMatchObject({ status: 'error', code: 'not-found', unavailable: true });
    expect(mockIap.requestPurchase).not.toHaveBeenCalled();
  });
});

describe('결제 오류의 코드 (2026-12-23)', () => {
  /** 결제창까지 연 뒤 스토어가 보낸 오류 */
  async function failWith(error: { code: string; responseCode?: number }) {
    mockIap.fetchProducts.mockResolvedValue([product('mylovecoach.pass.day')]);
    const pending = iap.purchasePlan({ plan: 'day', productId: 'mylovecoach.pass.day', displayPrice: '₩3,900' });
    await new Promise((r) => setTimeout(r, 0));
    const [listener] = mockIap.purchaseErrorListener.mock.calls[0] as unknown as [(e: unknown) => void];
    listener(error);
    return pending;
  }

  it.each([
    ['상품이 스토어에 없음', { code: 'query-product', responseCode: 0 }, true],
    ['상품을 팔지 않음', { code: 'item-unavailable', responseCode: 4 }, true],
    ['네트워크', { code: 'network-error', responseCode: 12 }, false],
    ['스토어 앱이 오래됨', { code: 'query-product', responseCode: -2 }, false],
    ['카드 거절 등', { code: 'purchase-error' }, false],
  ])('%s → 코드와 응답 코드를 담고, 이 상품만의 문제인지 가른다', async (_name, error, unavailable) => {
    expect(await failWith(error)).toMatchObject({ status: 'error', ...error, unavailable });
  });

  it('앞서 낸 결제가 남아 있으면(already-owned) 그 결제를 마무리한다', async () => {
    const onConsumable = jest.fn();
    await iap.initBilling({ onPremium: jest.fn(), onConsumable });
    mockIap.getAvailablePurchases.mockResolvedValueOnce([{ productId: 'mylovecoach.pass.day', purchaseState: 'purchased', id: 'tx-left' }] as never);

    expect(await failWith({ code: 'already-owned', responseCode: 7 })).toMatchObject({ status: 'error', code: 'already-owned', unavailable: false });
    await new Promise((r) => setTimeout(r, 0));

    expect(onConsumable).toHaveBeenCalledWith('day', 'tx-left', undefined);
    expect(mockIap.finishTransaction).toHaveBeenCalledWith(expect.objectContaining({ isConsumable: true }));
  });
});

describe('결제는 한 번에 하나 (2026-12-23)', () => {
  const day = { plan: 'day' as const, productId: 'mylovecoach.pass.day', displayPrice: '₩3,900' };
  const deal = { ...day, productId: 'mylovecoach.pass.day.sale', displayPrice: '₩2,900' };
  beforeEach(() => mockIap.fetchProducts.mockImplementation(async ({ skus }: { skus: string[] }) => skus.map(product)));
  afterEach(() => jest.restoreAllMocks());

  it('앞서 연 결제가 끝나지 않았으면 새 결제창을 열지 않는다 — 스토어가 끝내 답하지 않으면 5분 뒤 풀린다', async () => {
    const first = iap.purchasePlan(deal);
    await new Promise((r) => setTimeout(r, 0));
    expect(await iap.purchasePlan(day)).toMatchObject({ status: 'error', code: 'in-progress', unavailable: false });
    expect(mockIap.requestPurchase).toHaveBeenCalledTimes(1);

    const later = Date.now() + iap.IN_FLIGHT_MS + 1000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    void iap.purchasePlan(day);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockIap.requestPurchase).toHaveBeenCalledTimes(2);
    expect(await first).toEqual({ status: 'cancelled' });
  });

  it('상품을 확인하는 사이 화면이 닫혔으면 결제창을 띄우지 않는다', async () => {
    expect(await iap.purchasePlan(day, () => false)).toEqual({ status: 'cancelled' });
    expect(mockIap.requestPurchase).not.toHaveBeenCalled();
  });
});

describe('하루 이용권 특가 (타임 세일 상품)', () => {
  it('스토어가 특가 상품을 돌려주면 숫자 가격과 함께 목록 끝에 붙인다', async () => {
    mockIap.fetchProducts.mockImplementation(async ({ type }: { type: string }) =>
      type === 'subs'
        ? []
        : [
            { id: 'mylovecoach.pass.day', displayPrice: '₩2,700', price: 2700, currency: 'KRW', platform: 'android', type: 'in-app' },
            { id: 'mylovecoach.pass.day.sale', displayPrice: '₩1,900', price: 1900, currency: 'KRW', platform: 'android', type: 'in-app' },
          ],
    );

    const list = await iap.loadPlanProducts();

    expect(mockIap.fetchProducts).toHaveBeenCalledWith(expect.objectContaining({ type: 'in-app', skus: expect.arrayContaining(['mylovecoach.pass.day', 'mylovecoach.pass.day.sale']) }));
    expect(list.find((p) => p.sale)).toEqual({ plan: 'day', productId: 'mylovecoach.pass.day.sale', displayPrice: '₩1,900', available: true, sale: true, price: 1900, currency: 'KRW' });
    expect(list.find((p) => p.plan === 'day' && !p.sale)).toMatchObject({ productId: 'mylovecoach.pass.day', price: 2700, available: true });
  });

  it('스토어에 특가 상품이 없으면 목록에 넣지 않는다 (확인 전에는 보여 줄 가격이 없다)', async () => {
    mockIap.fetchProducts.mockImplementation(async ({ type }: { type: string }) => (type === 'subs' ? [] : [product('mylovecoach.pass.day')]));

    const list = await iap.loadPlanProducts();

    expect(list.some((p) => p.sale)).toBe(false);
    expect(list.find((p) => p.plan === 'day')?.available).toBe(true);
  });

  it('특가 결제가 오면 하루 이용권과 똑같이 충전하고 소비 처리한다', async () => {
    const onConsumable = jest.fn();
    await iap.initBilling({ onPremium: jest.fn(), onConsumable });
    const [listener] = mockIap.purchaseUpdatedListener.mock.calls[0] as unknown as [(purchase: unknown) => Promise<void>];
    const purchase = { productId: 'mylovecoach.pass.day.sale', purchaseState: 'purchased', id: 'tx-sale-1' };

    await listener(purchase);

    expect(onConsumable).toHaveBeenCalledWith('day', 'tx-sale-1', undefined);
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: true });
  });
});

describe('7일 이용권 (iOS 자동 갱신 없는 구독 · Android 소모성)', () => {
  const PASS7 = 'mylovecoach.pass.7days';
  const askedFor = (type: string) => mockIap.fetchProducts.mock.calls.map(([req]) => req as { skus: string[]; type: string }).find((r) => r.type === type)?.skus;
  const onAndroid = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 방금 새로 불러온 iap 이 보는 것과 같은 Platform
    const { Platform } = require('react-native') as typeof import('react-native');
    jest.replaceProperty(Platform, 'OS', 'android');
  };
  afterEach(() => jest.restoreAllMocks());

  it('아이폰은 구독으로 묻고 산다 — 결제가 오면 산 시각과 함께 지갑에 넣고, 소비가 아니라 지급 완료로 마무리한다', async () => {
    mockIap.fetchProducts.mockImplementation(async ({ skus, type }: { skus: string[]; type: string }) =>
      skus.includes(PASS7) && type === 'subs' ? [{ id: PASS7, displayPrice: '₩9,900', price: 9900, currency: 'KRW', platform: 'ios', type: 'subs', typeIOS: 'non-renewing-subscription' }] : [],
    );
    const onConsumable = jest.fn();
    await iap.initBilling({ onPremium: jest.fn(), onConsumable });

    const list = await iap.loadPlanProducts();
    expect(askedFor('subs')).toContain(PASS7);
    expect(askedFor('in-app')).not.toContain(PASS7);
    expect(list.find((p) => p.plan === 'pass7')).toMatchObject({ displayPrice: '₩9,900', available: true });

    const pending = iap.purchasePlan({ plan: 'pass7', productId: PASS7, displayPrice: '₩9,900' });
    await new Promise((r) => setTimeout(r, 0));
    expect(mockIap.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ type: 'subs', request: expect.objectContaining({ apple: { sku: PASS7 } }) }));
    const [listener] = mockIap.purchaseUpdatedListener.mock.calls[0] as unknown as [(purchase: unknown) => Promise<void>];
    const purchase = { productId: PASS7, purchaseState: 'purchased', id: 'tx-7', store: 'apple', transactionDate: 1_700_000_000_000 };
    await listener(purchase);

    expect(await pending).toEqual({ status: 'granted', plan: 'pass7' });
    expect(onConsumable).toHaveBeenCalledWith('pass7', 'tx-7', 1_700_000_000_000);
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: false });
  });

  it('앱을 켤 때 스토어가 돌려준 옛 거래도 산 시각을 넘긴다 — 새 7일을 주지 않게', async () => {
    mockIap.getAvailablePurchases.mockResolvedValueOnce([{ productId: PASS7, purchaseState: 'purchased', id: 'tx-7', store: 'apple', transactionDate: 1_600_000_000_000 }] as never);
    const onConsumable = jest.fn();
    expect(await iap.initBilling({ onPremium: jest.fn(), onConsumable })).toBeNull();
    expect(onConsumable).toHaveBeenCalledWith('pass7', 'tx-7', 1_600_000_000_000);
  });

  it('구매 복원 — 스토어에 아직 끝나지 않은 7일 이용권이 있는지 알려 준다', async () => {
    const bought = (transactionDate: number) => ({ productId: PASS7, purchaseState: 'purchased', id: 'tx-7', store: 'apple', transactionDate });
    await iap.initBilling({ onPremium: jest.fn(), onConsumable: jest.fn() });
    mockIap.getAvailablePurchases.mockResolvedValueOnce([bought(Date.now() - 86_400_000)] as never);
    expect(await iap.restoreFromStore()).toEqual({ premium: null, pass7: true });
    mockIap.getAvailablePurchases.mockResolvedValueOnce([bought(Date.now() - 8 * 86_400_000)] as never);
    expect(await iap.restoreFromStore()).toEqual({ premium: null, pass7: false });
  });

  it('안드로이드는 하루 이용권과 같은 소모성 상품', async () => {
    onAndroid();
    mockIap.fetchProducts.mockResolvedValue([{ id: PASS7, displayPrice: '₩9,900', price: 9900, currency: 'KRW', platform: 'android', type: 'in-app', productStatusAndroid: 'ok' }]);
    const onConsumable = jest.fn();
    await iap.initBilling({ onPremium: jest.fn(), onConsumable });
    await iap.loadPlanProducts();
    expect(askedFor('in-app')).toContain(PASS7);
    expect(askedFor('subs')).toEqual(['mylovecoach.pass.year']);

    const [listener] = mockIap.purchaseUpdatedListener.mock.calls[0] as unknown as [(purchase: unknown) => Promise<void>];
    const purchase = { productId: PASS7, purchaseState: 'purchased', id: 'GPA.7', store: 'google', transactionDate: 1_700_000_000_000 };
    await listener(purchase);
    expect(onConsumable).toHaveBeenCalledWith('pass7', 'GPA.7', undefined);
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: true });
  });
});

describe('1년권 (iOS 자동 갱신 없는 구독 · Android 선불 요금제)', () => {
  it('평생권은 묻지 않고, 1년권은 주간 구독과 함께 구독(subs)으로 묻는다 — 아이폰 자동 갱신 없는 구독은 in-app 조회에 나오지 않는다', async () => {
    mockIap.fetchProducts.mockImplementation(async ({ type }: { type: string }) =>
      type === 'subs'
        ? [
            { id: 'mylovecoach.premium.weekly', displayPrice: '₩9,900', platform: 'ios', type: 'subs' },
            // OpenIAP Apple 3.4.0 은 자동 갱신 없는 구독을 ProductSubscriptionIOS(type subs, typeIOS non-renewing-subscription)로 준다
            { id: 'mylovecoach.pass.year', displayPrice: '₩29,900', price: 29900, currency: 'KRW', platform: 'ios', type: 'subs', typeIOS: 'non-renewing-subscription' },
          ]
        : [product('mylovecoach.pass.day')],
    );

    const list = await iap.loadPlanProducts();

    const asked = mockIap.fetchProducts.mock.calls.map(([req]) => req as { skus: string[]; type: string });
    expect(asked.find((r) => r.type === 'in-app')?.skus).not.toEqual(expect.arrayContaining(['mylovecoach.pass.year']));
    expect(asked.flatMap((r) => r.skus)).not.toContain('mylovecoach.premium.lifetime');
    expect(list.map((p) => p.plan)).toEqual(['day', 'report', 'pass7', 'year', 'credits']);
    // 아이폰은 스토어가 준 가격을 그대로 쓴다 (App Store 가격대가 29,800원이 아닐 수 있다)
    expect(list.find((p) => p.plan === 'year')).toMatchObject({ productId: 'mylovecoach.pass.year', displayPrice: '₩29,900', available: true });
  });

  it('Android 는 1년권 구독의 선불 기본 요금제(year) 오퍼 토큰을 고른다', async () => {
    const android = (id: string, offers: { basePlanIdAndroid: string; offerTokenAndroid: string; displayPrice: string }[]) => ({ id, displayPrice: '', platform: 'android', type: 'subs', subscriptionOffers: offers });
    mockIap.fetchProducts.mockImplementation(async ({ type }: { type: string }) =>
      type === 'subs'
        ? [
            android('mylovecoach.premium.weekly', [{ basePlanIdAndroid: 'weekly', offerTokenAndroid: 'tok-weekly', displayPrice: '₩9,900' }]),
            android('mylovecoach.pass.year', [{ basePlanIdAndroid: 'year', offerTokenAndroid: 'tok-year', displayPrice: '₩29,800' }]),
          ]
        : [],
    );

    const list = await iap.loadPlanProducts();

    expect(list.find((p) => p.plan === 'weekly')).toBeUndefined();
    expect(list.find((p) => p.plan === 'year')).toMatchObject({ offerToken: 'tok-year', displayPrice: '₩29,800', available: true });
  });

  it('1년권 결제는 구독(subs) 흐름 + 선불 요금제 오퍼 토큰으로 연다', async () => {
    mockIap.fetchProducts.mockResolvedValue([{ id: 'mylovecoach.pass.year', displayPrice: '₩29,800', platform: 'android', type: 'subs' }]);

    void iap.purchasePlan({ plan: 'year', productId: 'mylovecoach.pass.year', displayPrice: '₩29,800', offerToken: 'tok-year' });
    await new Promise((r) => setTimeout(r, 0));

    expect(mockIap.fetchProducts).toHaveBeenCalledWith({ skus: ['mylovecoach.pass.year'], type: 'subs' });
    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      type: 'subs',
      request: { apple: { sku: 'mylovecoach.pass.year' }, google: { skus: ['mylovecoach.pass.year'], subscriptionOffers: [{ sku: 'mylovecoach.pass.year', offerToken: 'tok-year' }] } },
    });
  });

  it('결제 화면이 기본 목록(오퍼 토큰 없음)이어도 결제 직전에 받은 1년권 선불 요금제 토큰으로 결제한다', async () => {
    mockIap.fetchProducts.mockResolvedValue([
      {
        id: 'mylovecoach.pass.year',
        displayPrice: '',
        platform: 'android',
        type: 'subs',
        subscriptionOffers: [
          { basePlanIdAndroid: 'other', offerTokenAndroid: 'tok-other', displayPrice: '₩1' },
          { basePlanIdAndroid: 'year', offerTokenAndroid: 'tok-year-fresh', displayPrice: '₩29,800' },
        ],
      },
    ]);

    void iap.purchasePlan({ plan: 'year', productId: 'mylovecoach.pass.year', displayPrice: '₩29,800' });
    await new Promise((r) => setTimeout(r, 0));

    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      type: 'subs',
      request: { apple: { sku: 'mylovecoach.pass.year' }, google: { skus: ['mylovecoach.pass.year'], subscriptionOffers: [{ sku: 'mylovecoach.pass.year', offerToken: 'tok-year-fresh' }] } },
    });
  });

  it('아이폰 1년권 결제가 오면 지급 완료(소비 아님)로 마무리하고, 결제 시각 + 1년까지 프리미엄', async () => {
    const onPremium = jest.fn();
    await iap.initBilling({ onPremium, onConsumable: jest.fn() });
    const [listener] = mockIap.purchaseUpdatedListener.mock.calls[0] as unknown as [(purchase: unknown) => Promise<void>];
    const paidAt = Date.now() - 1000;
    const purchase = { productId: 'mylovecoach.pass.year', purchaseState: 'purchased', id: 'tx-year-1', store: 'apple', transactionDate: paidAt };

    await listener(purchase);

    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: false });
    // 끝나는 시각 계산 자체(달력 1년·2월 29일)는 billing.test.ts 가 본다
    expect(onPremium).toHaveBeenCalledWith(expect.objectContaining({ plan: 'year', productId: 'mylovecoach.pass.year', expiresAt: yearPassEnd(paidAt) }));
  });
});
