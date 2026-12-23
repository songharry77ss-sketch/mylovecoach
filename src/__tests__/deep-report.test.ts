/** 속마음 결과서 — 숫자는 근거로 계산하고, 잠긴 채 저장했다가 결과서 1건을 쓰면 열린다 */
import { EMPTY_WALLET } from '@/lib/billing/quota';
import { normalizeDeepReport, type DeepReportOutput } from '@/lib/deep-report';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

const raw = (over: Partial<DeepReportOutput> = {}): DeepReportOutput => ({
  headline: ' 호감은 있는데 먼저 다가오기를 망설이는 쪽이에요 ',
  confidence: 'mid',
  confidenceNote: '캡처 2장으로 봤어요.',
  evidence: [
    { kind: 'good', quote: '주말에 뭐 해?', meaning: '먼저 일정을 물었어요.', weight: 2 },
    { kind: 'bad', quote: '요즘 좀 바빠', meaning: '약속을 미뤘어요.', weight: 9 },
    { kind: 'good', quote: '  ', meaning: '빈 근거', weight: 1 },
  ],
  feelings: '편하게 보고 있어요.',
  innerVoice: '먼저 말하기는 좀 그런데',
  warmsUp: ['가벼운 농담', ''],
  coolsDown: ['연달아 묻기'],
  stageNow: '서로 떠보는 때예요.',
  stageNext: '둘만의 약속이 필요해요.',
  messages: [{ when: '오늘 저녁', text: '토요일에 그 카페 갈래?', why: '부담 없는 약속' }],
  donts: [{ dont: '왜 답이 없냐고 묻기', instead: '하루 두고 새 이야기 꺼내기' }],
  plan: [{ when: '1~3일째', action: '약속 하나 잡기' }],
  ifSilent: '이틀 기다렸다가 한 번만 더 보내요.',
  ...over,
});

describe('normalizeDeepReport', () => {
  it('빈 근거를 빼고, 관심도는 근거의 세기로 계산한다', () => {
    const r = normalizeDeepReport(raw());
    expect(r.headline).toBe('호감은 있는데 먼저 다가오기를 망설이는 쪽이에요');
    expect(r.evidence).toHaveLength(2);
    expect(r.evidence[1].weight).toBe(3);
    // 호감 2 - 걱정 3 = -1 → 50 보다 조금 낮다
    expect(r.score).toBe(45);
    expect(r.warmsUp).toEqual(['가벼운 농담']);
  });
  it('근거가 하나도 없으면 숫자를 지어내지 않는다', () => {
    expect(normalizeDeepReport(raw({ evidence: [] })).score).toBeNull();
  });
});

describe('결과서 열기', () => {
  const make = () => {
    const s = useAppStore.getState();
    const crush = s.addCrush({ name: '민수', gender: 'male', relationship: 'talking', style: [], notes: '' });
    s.saveDeepReport(crush.id, normalizeDeepReport(raw()), 1);
    return crush.id;
  };
  it('가진 결과서가 없으면 잠긴 채로 둔다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: EMPTY_WALLET });
    const id = make();
    expect(useAppStore.getState().openDeepReport(id)).toBe(false);
    expect(useAppStore.getState().crushes[id].deep?.opened).toBe(false);
  });
  it('결과서 1건을 쓰고 연다 — 이미 연 것은 다시 쓰지 않는다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: { ...EMPTY_WALLET, reports: 2 } });
    const id = make();
    expect(useAppStore.getState().openDeepReport(id)).toBe(true);
    expect(useAppStore.getState().openDeepReport(id)).toBe(true);
    expect(useAppStore.getState().wallet.reports).toBe(1);
    expect(useAppStore.getState().crushes[id].deep?.opened).toBe(true);
  });
  it('팀원·1년권은 그냥 연다', () => {
    useAppStore.setState({ premium: null, team: { label: '팀', verifiedAt: Date.now() }, wallet: EMPTY_WALLET });
    const id = make();
    expect(useAppStore.getState().openDeepReport(id)).toBe(true);
    expect(useAppStore.getState().wallet.reports).toBeUndefined();
  });
});
