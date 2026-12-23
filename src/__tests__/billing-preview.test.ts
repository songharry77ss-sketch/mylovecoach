/**
 * 잠금 미리보기 규칙 (lib/billing/preview) — 무료를 다 쓴 뒤 하루 세 번, 추천 답장과 관심도를 가리고, 한 번 열면 다시 가리지 않는다.
 * 답장 하나를 열어 두는 것은 그날의 첫 번째뿐이다.
 */
import { nextPreview, PREVIEWS_PER_DAY, previewAvailable, previewLock } from '@/lib/billing/preview';
import { dayKey, EMPTY_WALLET } from '@/lib/billing/quota';
import type { CoachReply } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
jest.mock('@/lib/billing/iap', () => ({ billingSupported: true }));
jest.mock('@/lib/supabase', () => ({ authAvailable: false }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

const now = Date.now();
const exhausted = { usage: { total: 99, day: dayKey(now), dayCount: 99 }, wallet: EMPTY_WALLET, premium: null, team: null };

describe('previewAvailable', () => {
  it('무료를 다 썼고 오늘 미리보기가 남았으면 쓸 수 있다', () => {
    useAppStore.setState({ ...exhausted, previewDay: null, previewCount: 0 });
    expect(previewAvailable(now)).toBe(true);
  });
  it('하루 세 번까지 — 다음 날에는 다시', () => {
    useAppStore.setState({ ...exhausted, previewDay: null, previewCount: 0 });
    for (let i = 0; i < PREVIEWS_PER_DAY; i += 1) {
      expect(previewAvailable(now)).toBe(true);
      useAppStore.getState().markPreviewUsed(dayKey(now));
    }
    expect(previewAvailable(now)).toBe(false);
    // 어제 다 썼으면 오늘은 다시 쓸 수 있고, 1부터 다시 센다
    useAppStore.setState({ previewDay: dayKey(now - 24 * 60 * 60 * 1000), previewCount: PREVIEWS_PER_DAY });
    expect(previewAvailable(now)).toBe(true);
    useAppStore.getState().markPreviewUsed(dayKey(now));
    expect(useAppStore.getState().previewCount).toBe(1);
  });
  it('그날의 첫 미리보기만 답장 하나를 열어 둔다 — 다음 날에는 다시 첫 번째', () => {
    useAppStore.setState({ ...exhausted, previewDay: null, previewCount: 0 });
    expect(nextPreview(now)).toBe(true);
    useAppStore.getState().markPreviewUsed(dayKey(now));
    expect(nextPreview(now)).toBe('all');
    useAppStore.getState().markPreviewUsed(dayKey(now));
    expect(nextPreview(now)).toBe('all');
    expect(nextPreview(now + 24 * 60 * 60 * 1000)).toBe(true);
  });
  it('무료가 남아 있거나 이용권이 있으면 미리보기가 필요 없다', () => {
    useAppStore.setState({ ...exhausted, previewDay: null, previewCount: 0, usage: { total: 0, day: dayKey(now), dayCount: 0 } });
    expect(previewAvailable(now)).toBe(false);
    useAppStore.setState({ ...exhausted, wallet: { ...EMPTY_WALLET, passUntil: now + 3600_000 } });
    expect(previewAvailable(now)).toBe(false);
  });
});

describe('previewLock', () => {
  const reply = (text: string): CoachReply => ({ tone: 'natural', text, why: '' });
  const three = [reply('가'), reply('나'), reply('다')];

  it('추천 답장과 관심도를 가리고, 맨 아래 답장 하나는 열어 둔다', () => {
    expect(previewLock({ replies: three }, true)).toEqual({ replies: [0, 1], score: true, advice: false });
  });
  it('두 번째부터는 답장을 모두 가린다', () => {
    expect(previewLock({ replies: three }, 'all')).toEqual({ replies: [0, 1, 2], score: true, advice: false });
    expect(previewLock({ replies: [reply('가')] }, 'all')).toEqual({ replies: [0], score: true, advice: false });
  });
  it('가릴 답장이 없는 조언형 답은 다음 단계·포인트를 가린다', () => {
    for (const preview of [true, 'all'] as const) expect(previewLock({ replies: [] }, preview)).toEqual({ replies: [], score: true, advice: true });
    expect(previewLock({ replies: [reply('가')] }, true)).toEqual({ replies: [], score: true, advice: true });
  });
  it('미리보기가 아니거나, 상대가 거절했거나, 캡처를 못 읽었으면 가리지 않는다', () => {
    expect(previewLock({ replies: three }, false)).toBeNull();
    expect(previewLock({ replies: three }, undefined)).toBeNull();
    for (const preview of [true, 'all'] as const) {
      expect(previewLock({ replies: three, refusal: true }, preview)).toBeNull();
      expect(previewLock({ replies: three, readable: false }, preview)).toBeNull();
    }
  });
});

describe('가린 답 열기', () => {
  const room = () => {
    const s = useAppStore.getState();
    const crush = s.addCrush({ name: '민수', gender: 'male', relationship: 'talking', style: [], notes: '' });
    const a = s.addMessage({ crushId: crush.id, role: 'coach', preview: true });
    const b = s.addMessage({ crushId: crush.id, role: 'coach', preview: 'all' });
    return { id: crush.id, a: a.id, b: b.id };
  };
  const previews = (id: string) => useAppStore.getState().messages[id].map((m) => m.preview);

  it('횟수가 없으면 열리지 않는다', () => {
    useAppStore.setState(exhausted);
    const { id, a } = room();
    expect(useAppStore.getState().openPreview(id, a, now)).toBe(false);
    expect(previews(id)).toEqual([true, 'all']);
  });
  it('횟수가 남았으면 1회를 쓰고 그 답만 연다 — 다시 0회가 돼도 가려지지 않는다', () => {
    useAppStore.setState({ ...exhausted, wallet: { ...EMPTY_WALLET, bonus: 1 } });
    const { id, a } = room();
    expect(useAppStore.getState().openPreview(id, a, now)).toBe(true);
    expect(previews(id)).toEqual([false, 'all']);
    expect(useAppStore.getState().wallet.bonus).toBe(0);
  });
  it('이용권이 생기면 그 방의 가린 답을 모두 연다', () => {
    useAppStore.setState(exhausted);
    const { id } = room();
    useAppStore.getState().openPreviews(id);
    expect(previews(id)).toEqual([false, false]);
  });
});
