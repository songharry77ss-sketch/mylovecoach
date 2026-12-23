/**
 * AI 가 멈췄을 때 — 이용권을 팔지 않고, 이용권과 겹친 멈춘 시간을 돌려준다 (lib/billing/outage).
 * 2026-12-18 이용권을 산 분이 장애 24시간 동안 답을 하나도 못 받은 일이 되풀이되지 않게.
 */
import { aiStopped, decemberGoodwill, lostPassMs, noteFailure, STOP_SELLING_MS } from '@/lib/billing/outage';
import { EMPTY_WALLET, type WalletState } from '@/lib/billing/quota';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 24, 3);

describe('aiStopped', () => {
  it('마지막 요청이 실패했고 30분이 안 지났으면 팔지 않는다', () => {
    const t = noteFailure(noteFailure(null, NOW - 5 * MIN), NOW);
    expect(t).toEqual({ since: NOW - 5 * MIN, last: NOW });
    expect(aiStopped(t, NOW + MIN)).toBe(true);
    expect(aiStopped(t, NOW + STOP_SELLING_MS)).toBe(false);
    expect(aiStopped(null, NOW)).toBe(false);
  });
});

describe('lostPassMs', () => {
  const pass = (from: number, until: number): WalletState => ({ ...EMPTY_WALLET, passFrom: from, passUntil: until });
  it('멈춘 뒤 돌아올 때까지 이용권과 겹친 시간만 센다', () => {
    // 이용권 중간에 3시간 멈춤
    expect(lostPassMs(pass(NOW - 10 * HOUR, NOW + 14 * HOUR), { since: NOW - 3 * HOUR, last: NOW - HOUR }, NOW)).toBe(3 * HOUR);
    // 멈춘 동안 샀으면 산 뒤부터
    expect(lostPassMs(pass(NOW - HOUR, NOW + 23 * HOUR), { since: NOW - 5 * HOUR, last: NOW - HOUR }, NOW)).toBe(HOUR);
    // 멈춘 사이 이용권이 끝났으면 끝난 때까지
    expect(lostPassMs(pass(NOW - 26 * HOUR, NOW - 2 * HOUR), { since: NOW - 6 * HOUR, last: NOW - 5 * HOUR }, NOW)).toBe(4 * HOUR);
  });
  it('잠깐의 오류·이용권이 없던 때는 0, 길어도 하루까지', () => {
    expect(lostPassMs(pass(NOW - HOUR, NOW + 23 * HOUR), { since: NOW - 3 * MIN, last: NOW - 3 * MIN }, NOW)).toBe(0);
    expect(lostPassMs(EMPTY_WALLET, { since: NOW - 5 * HOUR, last: NOW }, NOW)).toBe(0);
    expect(lostPassMs(pass(NOW - 100 * HOUR, NOW - 90 * HOUR), { since: NOW - 5 * HOUR, last: NOW }, NOW)).toBe(0);
    expect(lostPassMs(pass(NOW - 60 * HOUR, NOW + 10 * HOUR), { since: NOW - 50 * HOUR, last: NOW }, NOW)).toBe(24 * HOUR);
  });
  it('성공하면 그만큼 이용권이 늘고 멈춤 표시가 지워진다', () => {
    useAppStore.setState({ wallet: pass(NOW - 20 * HOUR, NOW + 4 * HOUR), aiTrouble: null });
    useAppStore.getState().noteAiFailure(NOW - 2 * HOUR);
    useAppStore.getState().noteAiFailure(NOW - HOUR);
    expect(useAppStore.getState().noteAiSuccess(NOW)).toBe(2 * HOUR);
    expect(useAppStore.getState().wallet.passUntil).toBe(NOW + 6 * HOUR);
    expect(useAppStore.getState().aiTrouble).toBeNull();
    expect(useAppStore.getState().noteAiSuccess(NOW)).toBe(0);
  });
});

describe('decemberGoodwill', () => {
  const kst = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h - 9, m);
  it('12월 장애와 이용권이 겹친 구매자에게 한 번만 이틀 무제한과 결과서 1건', () => {
    const wallet: WalletState = { ...EMPTY_WALLET, passUntil: kst(21, 17, 34), granted: ['signup:u1', '2000001'] };
    const gift = decemberGoodwill(wallet, NOW)!;
    expect(gift.passUntil).toBe(NOW + 48 * HOUR);
    expect(gift.reports).toBe(1);
    expect(decemberGoodwill(gift, NOW)).toBeNull();
  });
  it('산 적이 없거나 장애와 겹치지 않은 이용권은 대상이 아니다', () => {
    expect(decemberGoodwill({ ...EMPTY_WALLET, passUntil: kst(21, 17), granted: ['signup:u1', 'coupon:FINISH'] }, NOW)).toBeNull();
    expect(decemberGoodwill({ ...EMPTY_WALLET, passUntil: kst(12, 23), granted: ['2000001'] }, NOW)).toBeNull();
    expect(decemberGoodwill({ ...EMPTY_WALLET, passUntil: kst(24, 23), granted: ['2000001'] }, NOW)).toBeNull();
  });
});
