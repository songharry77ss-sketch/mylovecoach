/**
 * 코칭을 보낼 때의 셈 (useCoach, 1.7.0) — 못 읽은 캡처는 0회, 미리보기는 하루 세 번, 한 번 연 답은 다시 잠그지 않는다.
 * 기다리는 사이에 이용권·가입 보너스가 생겼으면 잠그지 않고, AI 가 멈췄다 돌아오면 이용권을 늘렸다고 알린다.
 */
import { act } from 'react';
import { create } from 'react-test-renderer';

import { ToastContext } from '@/components/ui/toast-context';
import { useCoach, type SendInput, type SendResult } from '@/hooks/use-coach';
import { track } from '@/lib/analytics';
import { dayKey, EMPTY_WALLET } from '@/lib/billing/quota';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => {
  const mem = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => mem.get(k) ?? null,
      setItem: async (k: string, v: string) => void mem.set(k, v),
      removeItem: async (k: string) => void mem.delete(k),
    },
  };
});
jest.mock('@/lib/config', () => ({
  APP_CONFIG: { apiUrl: 'https://coach.test', apiSameOrigin: false, apiToken: '', supportEmail: '', privacyUrl: '', termsUrl: '' },
}));
jest.mock('@/lib/billing/iap', () => ({ billingSupported: true }));
jest.mock('@/lib/images', () => ({ encodeForModel: jest.fn(async () => ({ base64: 'QUJD', mediaType: 'image/jpeg' })) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), contentLoggingEnabled: () => false, currentSessionId: () => 's', BASIC_LOG_VERSION: 3 }));

const HOUR = 60 * 60 * 1000;
const ANSWER = {
  readable: true,
  refusal: false,
  summary: '좋은 분위기예요',
  temperature: 'warm',
  interestScore: 60,
  heatDelta: 4,
  insights: [],
  replies: [{ tone: 'natural', text: '나도 좋아!', why: '' }],
  nextStep: '',
  warnings: [],
};
let answer: Record<string, unknown> = ANSWER;
/** 응답을 잠시 붙잡아 두는 문 (기다리는 사이에 가입·결제하는 경우) */
let gate: Promise<void> | null = null;
const fetchMock = jest.fn(async () => {
  if (gate) await gate;
  return { ok: true, status: 200, json: async () => ({ analysis: answer }) } as unknown as Response;
});
const toast = jest.fn();
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const tracked = (name: string) => (track as jest.Mock).mock.calls.filter(([n]) => n === name);

let coach: ReturnType<typeof useCoach>;
function Probe() {
  coach = useCoach();
  return null;
}
async function send(crushId: string, text: string, more: Partial<SendInput> = {}): Promise<SendResult> {
  let result: SendResult = 'skipped';
  await act(async () => {
    result = await coach.send({ crushId, image: null, text, tone: 'natural', ...more });
  });
  return result;
}
const CAPTURE = { uri: 'file:///shot.png', width: 1080, height: 2400 };
const last = (id: string) => useAppStore.getState().messages[id].slice(-1)[0];
let id = '';

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate'] });
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllTimers();
  jest.clearAllMocks();
  answer = ANSWER;
  gate = null;
  useAppStore.getState().resetAll();
  useAppStore.setState({
    hydrated: true,
    user: { name: '', gender: 'other', style: [], defaultTone: 'natural', createdAt: 0 },
    aiConsent: true,
    aiConsentProvider: 'relay2',
    aiConsentAt: 1,
    // 무료 1회 남음 (체험은 끝났고 오늘 충전된 1회)
    usage: { total: 3, day: '', dayCount: 0 },
    wallet: EMPTY_WALLET,
    premium: null,
    team: null,
    member: null,
    previewDay: null,
    previewCount: 0,
    aiTrouble: null,
  });
  id = useAppStore.getState().addCrush({ name: '민수', gender: 'male', relationship: 'talking', style: [], notes: '' }).id;
  act(() => {
    create(
      <ToastContext.Provider value={{ show: toast }}>
        <Probe />
      </ToastContext.Provider>,
    );
  });
});

const spendAll = () => useAppStore.setState({ usage: { total: 99, day: dayKey(Date.now()), dayCount: 99 } });

describe('못 읽은 캡처', () => {
  beforeEach(() => {
    answer = { ...ANSWER, readable: false, replies: [], temperature: 'unknown', interestScore: null, summary: '대화방 안을 다시 찍어 주세요', memory: ['잘못 읽은 기억'] };
  });

  it('횟수·온도·기억·재사용 사본을 건드리지 않고, 따로 적는다', async () => {
    await send(id, '', { image: CAPTURE });
    expect(last(id).analysis?.readable).toBe(false);
    expect(useAppStore.getState().usage.total).toBe(3);
    expect(useAppStore.getState().crushes[id].heatLog).toBeUndefined();
    expect(useAppStore.getState().crushes[id].memory).toBeUndefined();
    expect(useAppStore.getState().analysisCache).toEqual({});
    expect(tracked('capture_unreadable')).toHaveLength(1);
    expect(tracked('coach_success')).toHaveLength(0);
    // 같은 캡처라도 다시 올리면 새로 읽는다
    await send(id, '', { image: CAPTURE });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('무료를 다 쓴 뒤에도 미리보기로 세지 않고, 잠그지도 않는다', async () => {
    spendAll();
    expect(await send(id, '', { image: CAPTURE })).toBe('sent');
    expect(useAppStore.getState().previewCount).toBe(0);
    expect(last(id).preview).toBeUndefined();
  });

  it('캡처 없이 물은 답을 「못 읽었다」고 돌려줘도 보통 답으로 다룬다', async () => {
    await send(id, '주말에 만나자고 할까?');
    expect(last(id).analysis?.readable).toBe(true);
    expect(tracked('capture_unreadable')).toHaveLength(0);
  });
});

describe('잠금 미리보기', () => {
  it('하루 세 번까지 잠긴 답으로 받고(답장 하나를 열어 두는 것은 첫 번째뿐), 넷째는 보내지 않는다', async () => {
    spendAll();
    for (const [text, preview] of [['첫째 질문', true], ['둘째 질문', 'all'], ['셋째 질문', 'all']] as const) {
      expect(await send(id, text)).toBe('preview');
      expect(last(id).preview).toBe(preview);
    }
    expect(useAppStore.getState().usage.total).toBe(99);
    expect(useAppStore.getState().previewCount).toBe(3);
    expect(await send(id, '넷째 질문')).toBe('blocked');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('이미 열어 본 답은 같은 질문을 다시 보내도 잠그지 않는다 — 아직 안 연 답이면 잠긴 그대로, 미리보기는 더 쓰지 않는다', async () => {
    await send(id, '연락해도 될까');
    expect(last(id).preview).toBeUndefined();
    spendAll();
    expect(await send(id, '연락해도 될까')).toBe('sent');
    expect(last(id).preview).toBeUndefined();
    expect(useAppStore.getState().previewCount).toBe(0);

    // 잠긴 답을 다시 물으면 그때 보이던 만큼만 보인다 (첫 미리보기였으면 열어 둔 답장 하나도 그대로)
    answer = { ...ANSWER, summary: '다른 답이에요' };
    await send(id, '뭐라고 보낼까');
    expect(useAppStore.getState().previewCount).toBe(1);
    expect(await send(id, '뭐라고 보낼까')).toBe('preview');
    expect(last(id).preview).toBe(true);
    expect(useAppStore.getState().previewCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('기다리는 사이에 이용권을 샀거나 가입했으면 잠그지 않는다', async () => {
    const during = async (text: string, change: () => void) => {
      let open!: () => void;
      gate = new Promise((resolve) => (open = resolve));
      let pending!: Promise<SendResult>;
      await act(async () => {
        pending = coach.send({ crushId: id, image: null, text, tone: 'natural' });
        await flush();
      });
      await act(async () => {
        change();
        open();
        await pending;
      });
      return pending;
    };
    spendAll();
    expect(await during('이용권을 산 질문', () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil: Date.now() + HOUR } }))).toBe('sent');
    expect(last(id).preview).toBeUndefined();
    // 가입 보너스로 생긴 횟수는 보통 요청처럼 1회 쓴다
    useAppStore.setState({ wallet: EMPTY_WALLET });
    expect(await during('가입한 질문', () => useAppStore.setState({ wallet: { ...EMPTY_WALLET, bonus: 3 } }))).toBe('sent');
    expect(last(id).preview).toBeUndefined();
    expect(useAppStore.getState().wallet.bonus).toBe(2);
    expect(useAppStore.getState().previewCount).toBe(0);
  });
});

it('AI 가 멈췄던 시간이 이용권과 겹쳤으면, 답이 돌아온 순간 늘렸다고 알린다', async () => {
  const now = Date.now();
  const passUntil = now + 2 * HOUR;
  useAppStore.setState({ wallet: { ...EMPTY_WALLET, passUntil, passFrom: now - 5 * HOUR }, aiTrouble: { since: now - HOUR, last: now - 60_000 } });
  await send(id, '이제 될까');
  expect(toast).toHaveBeenCalledWith('멈춰 있던 만큼 이용권을 늘려 뒀어요', 'success');
  expect(useAppStore.getState().wallet.passUntil).toBeGreaterThanOrEqual(passUntil + HOUR);
  toast.mockClear();
  await send(id, '하나 더');
  expect(toast).not.toHaveBeenCalled();
});
