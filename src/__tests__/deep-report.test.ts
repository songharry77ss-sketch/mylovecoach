/** 속마음 결과서 — 숫자는 근거로 계산하고, 잠긴 채 저장했다가 결과서 1건을 쓰면 열린다. 한 번 연 결과서는 사라지지 않는다 */
import { EMPTY_WALLET } from '@/lib/billing/quota';
import { deepReportUsable, mixesKorean, normalizeDeepReport, type DeepReportOutput } from '@/lib/deep-report';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

const raw = (over: Partial<DeepReportOutput> = {}): DeepReportOutput => ({
  last: { who: 'them', quote: '「요즘 좀 바빠」', ago: '사흘 전이에요' },
  changes: [
    { what: '답장 간격', before: '3분 안에', now: '4시간 넘게' },
    { what: ' ', before: '', now: '' },
  ],
  evidence: [
    { kind: 'good', who: 'them', quote: '"주말에 뭐 해?"', meaning: '먼저 일정을 물었어요.', weight: 2 },
    { kind: 'bad', who: 'them', quote: '요즘 좀 바빠', meaning: '약속을 미뤘어요.', weight: 9 },
    { kind: 'good', who: 'them', quote: '  ', meaning: '빈 근거', weight: 1 },
    { kind: 'bad', who: 'them', quote: '요즘 좀 바빠', meaning: '같은 말을 또 적었어요.', weight: 2 },
  ],
  refusal: false,
  headline: ' 호감은 있는데 먼저 다가오기를 망설이는 쪽이에요 ',
  confidence: 'mid',
  confidenceNote: '캡처 2장으로 봤어요.',
  feelings: '편하게 보고 있어요.',
  missed: '지금 답할 차례예요.',
  innerVoice: '먼저 말하기는 좀 그런데',
  warmsUp: ['가벼운 농담에 웃었어요', ''],
  coolsDown: ['연달아 묻자 답이 짧아졌어요'],
  stageNow: '서로 떠보는 때예요.',
  stageNext: '둘만의 약속이 필요해요.',
  messages: [
    { when: '오늘 저녁', text: '「토요일에 그 카페 갈래?」', why: '부담 없는 약속' },
    { when: '좋다고 하면', text: '그럼 "두 시" 어때?', why: '' },
  ],
  donts: [{ dont: '왜 답이 없냐고 묻기', instead: '하루 두고 새 이야기 꺼내기' }],
  plan: [{ when: '12/24', action: '약속 하나 잡기' }],
  ifSilent: '이틀 기다렸다가 한 번만 더 보내요.',
  ...over,
});

describe('normalizeDeepReport', () => {
  it('빈 근거·겹친 근거를 빼고, 관심도는 근거의 세기로 계산한다', () => {
    const r = normalizeDeepReport(raw());
    expect(r.headline).toBe('호감은 있는데 먼저 다가오기를 망설이는 쪽이에요');
    expect(r.evidence.map((e) => e.quote)).toEqual(['주말에 뭐 해?', '요즘 좀 바빠']);
    expect(r.evidence[1].weight).toBe(3);
    // 호감 2 - 걱정 3 = -1 → 50 보다 조금 낮다
    expect(r.score).toBe(45);
    expect(r.warmsUp).toEqual(['가벼운 농담에 웃었어요']);
    expect(r.changes).toHaveLength(1);
  });
  it('같은 말을 길이만 달리 옮긴 근거는 하나로 센다 — 거절의 말이 「관심」으로 한 번 더 나오지 않게', () => {
    const said = (quote: string, over: object = {}) => ({ kind: 'bad' as const, who: 'them' as const, quote, meaning: '뜻', weight: 2, ...over });
    const quotes = (...evidence: ReturnType<typeof said>[]) => normalizeDeepReport(raw({ evidence })).evidence.map((e) => [e.quote, e.kind, e.weight]);
    // 품질 시험 d4 가 실제로 낸 두 근거
    expect(quotes(said('둘이 따로 만나는 건 좀 부담스러워요', { weight: 3 }), said('둘이 따로 만나는 건 좀 부담스러워요 죄송해요', { kind: 'good', weight: 1 }))).toEqual([['둘이 따로 만나는 건 좀 부담스러워요', 'bad', 3]]);
    // 더 뚜렷한 쪽이 뒤에 나오면 그것을 앞자리에
    expect(quotes(said('요즘 좀 바빠'), said('딴 말'), said('요즘 좀 바빠 ㅠㅠ 미안', { weight: 3 }))).toEqual([['요즘 좀 바빠 ㅠㅠ 미안', 'bad', 3], ['딴 말', 'bad', 2]]);
    // 짧은 대답이 다른 말 속에 들어 있는 것, 서로 다른 사람이 한 말은 따로 센다
    expect(quotes(said('네'), said('네 저도요! 푹 쉬세요'))).toHaveLength(2);
    expect(quotes(said('이번 주말에 뭐해?', { who: 'me' }), said('이번 주말에 뭐해? 하고 되물음', { who: 'event' }))).toHaveLength(2);
  });
  it('말풍선으로 그릴 글은 전체를 감싼 따옴표만 뗀다', () => {
    const r = normalizeDeepReport(raw());
    expect(r.last.quote).toBe('요즘 좀 바빠');
    expect(r.messages.map((m) => m.text)).toEqual(['토요일에 그 카페 갈래?', '그럼 "두 시" 어때?']);
  });
  it('근거가 하나도 없으면 숫자를 지어내지 않는다', () => {
    expect(normalizeDeepReport(raw({ evidence: [] })).score).toBeNull();
  });
  it('자료가 적으면(확신 낮음) 숫자를 가운데로 당긴다 — 캡처 한 장에 좋은 말만 있어도 높게 나오지 않게', () => {
    const good = [2, 2, 2].map((weight, i) => ({ kind: 'good' as const, who: 'them' as const, quote: `말 ${i}`, meaning: '뜻', weight }));
    expect(normalizeDeepReport(raw({ evidence: good })).score).toBe(77);
    expect(normalizeDeepReport(raw({ evidence: good, confidence: 'low' })).score).toBe(66);
  });
  it('첫 근거(공짜로 보이는 자리)는 상대가 한 말 — 「답이 없음」 같은 일로 시작하면 자리를 바꾼다', () => {
    const r = normalizeDeepReport(
      raw({
        evidence: [
          { kind: 'bad', who: 'event', quote: '37시간째 답 없음', meaning: '읽고 답이 없어요.', weight: 2 },
          { kind: 'good', who: 'them', quote: '12월 안에 가자 꼭', meaning: '기한을 스스로 정했어요.', weight: 3 },
        ],
      }),
    );
    expect(r.evidence.map((e) => e.who)).toEqual(['them', 'event']);
  });
  it('거절이면 보낼 말은 하나, 마음을 움직이는 법은 없고, 숫자는 10 이하', () => {
    const r = normalizeDeepReport(raw({ refusal: true }));
    expect(r.messages).toHaveLength(1);
    expect(r.warmsUp).toEqual([]);
    expect(r.score).toBeLessThanOrEqual(10);
  });
  it('결론·근거·보낼 말이 빠진 결과서는 돈을 받을 수 없다', () => {
    const usable = (over: Partial<DeepReportOutput>) => deepReportUsable(normalizeDeepReport(raw(over)));
    expect(usable({})).toBe(true);
    expect(usable({ headline: ' ' })).toBe(false);
    expect(usable({ evidence: raw().evidence.slice(0, 1) })).toBe(false);
    expect(usable({ messages: [] })).toBe(false);
    // 거절에는 보낼 말이 없어도 된다
    expect(usable({ refusal: true, messages: [] })).toBe(true);
  });
});

describe('세계판에 섞인 한국어', () => {
  const EN: DeepReportOutput = {
    ...raw(),
    last: { who: 'me', quote: 'tacos this week?', ago: 'No reply for 50 hours' },
    changes: [{ what: 'Reply time', before: 'minutes', now: '2 days' }],
    evidence: [
      { kind: 'good', who: 'them', quote: "next time i'm picking", meaning: 'He planned the next date.', weight: 3 },
      { kind: 'bad', who: 'them', quote: 'ugh no this week got insane', meaning: 'No other day offered.', weight: 2 },
    ],
    headline: 'He likes you, but he stalls on dates',
    confidenceNote: 'I read two days of chats.',
    feelings: "He's into you.",
    missed: 'He texts first on weekends.',
    innerVoice: 'i should text her back',
    warmsUp: ['He brought up ramen.'],
    coolsDown: ['He skipped the day.'],
    stageNow: 'Two dates in.',
    stageNext: 'You need a third date.',
    messages: [{ when: 'Thursday noon', text: 'ramen on sat?', why: 'One clear day' }],
    donts: [{ dont: 'Ask why he is slow', instead: 'Bring up ramen' }],
    plan: [{ when: '12/24', action: 'Text once.' }],
    ifSilent: 'Stop after Sunday.',
  };
  it('영어로 나눈 대화면 한 칸만 한국어여도 잡는다', () => {
    expect(mixesKorean(EN, '{"name":"Jake"}')).toBe(false);
    expect(mixesKorean({ ...EN, plan: [{ when: '12/24', action: '한 번만 보내요.' }] }, '')).toBe(true);
    expect(mixesKorean({ ...EN, messages: [{ ...EN.messages[0], when: '내일 점심쯤' }] }, '')).toBe(true);
    expect(mixesKorean({ ...EN, feelings: "He's 호감 into you." }, '')).toBe(true);
  });
  it('한국어로 나눈 대화를 영어로 설명한 글은 이름과 인용이 섞여도 그대로 두고, 통째로 한국어인 칸만 잡는다', () => {
    const korean = { ...EN, last: { ...EN.last, quote: '이번 주말에 뭐해?' }, headline: '지훈 likes you, but he stalls on dates', feelings: 'He wrote “다음엔 내가 아는 와인바 데려갈게” without being asked.', coolsDown: ["He said '다음 주에 보고 말해줄게' and left it there."] };
    expect(mixesKorean(korean, '')).toBe(false);
    expect(mixesKorean({ ...korean, ifSilent: '일요일까지 기다렸다가 멈춰요.' }, '')).toBe(true);
    // 대화 인용은 영어여도 이름이나 메모가 한글이면 같은 기준으로 본다
    expect(mixesKorean({ ...EN, headline: '지훈 likes you, but he stalls on dates' }, '{"name":"지훈"}')).toBe(false);
  });
});

describe('결과서 열기', () => {
  const state = () => useAppStore.getState();
  const make = (over: Partial<DeepReportOutput> = {}) => {
    const crush = state().addCrush({ name: '민수', gender: 'male', relationship: 'talking', style: [], notes: '' });
    state().saveDeepReport(crush.id, normalizeDeepReport(raw(over)), 1);
    return crush.id;
  };
  const deepOf = (id: string) => state().crushes[id].deep;

  it('가진 결과서가 없으면 잠긴 채로 둔다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: EMPTY_WALLET });
    const id = make();
    expect(state().openDeepReport(id)).toBe(false);
    expect(deepOf(id)?.opened).toBe(false);
  });
  it('결과서 1건을 쓰고 연다 — 이미 연 것은 다시 쓰지 않는다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: { ...EMPTY_WALLET, reports: 2 } });
    const id = make();
    expect(state().openDeepReport(id)).toBe(true);
    expect(state().openDeepReport(id)).toBe(true);
    expect(state().wallet.reports).toBe(1);
    expect(deepOf(id)?.opened).toBe(true);
  });
  it('팀원·1년권은 그냥 연다', () => {
    useAppStore.setState({ premium: null, team: { label: '팀', verifiedAt: Date.now() }, wallet: EMPTY_WALLET });
    const id = make();
    expect(state().openDeepReport(id)).toBe(true);
    expect(state().wallet.reports).toBeUndefined();
  });
  it('상대가 거절했다는 결과서는 처음부터 열려 있다 — 멈추라는 말을 돈 뒤에 숨기지 않는다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: { ...EMPTY_WALLET, reports: 1 } });
    const id = make({ refusal: true });
    expect(deepOf(id)?.opened).toBe(true);
    expect(state().wallet.reports).toBe(1);
  });
  it('값을 받지 않는 대화면 결과서가 거절로 읽지 않았어도 열린 채로 저장한다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: EMPTY_WALLET });
    const id = make();
    state().saveDeepReport(id, normalizeDeepReport(raw()), 1, undefined, undefined, true);
    expect(deepOf(id)?.opened).toBe(true);
  });
  it('연 결과서는 새로 만들어도 지난 결과서로 남고, 열지 않은 것은 새것으로 바뀐다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: { ...EMPTY_WALLET, reports: 1 } });
    const id = make();
    state().openDeepReport(id);
    const paid = deepOf(id);
    state().saveDeepReport(id, normalizeDeepReport(raw({ headline: '두 번째' })), 2);
    expect(deepOf(id)).toEqual(expect.objectContaining({ opened: false, basedOn: 2 }));
    expect(state().crushes[id].deepPast).toEqual([paid]);
    // 열지 않은 두 번째를 또 새로 써도 돈 낸 첫 번째는 그대로
    state().saveDeepReport(id, normalizeDeepReport(raw({ headline: '세 번째' })), 3);
    expect(state().crushes[id].deepPast).toEqual([paid]);
  });
  it('앱을 껐다 켜도 산 결과서와 가진 결과서 수가 그대로다', () => {
    useAppStore.setState({ premium: null, team: null, wallet: { ...EMPTY_WALLET, reports: 2 } });
    const id = make();
    state().openDeepReport(id);
    state().saveDeepReport(id, normalizeDeepReport(raw({ headline: '두 번째' })), 2, 'key', 123);
    const { partialize, merge } = useAppStore.persist.getOptions();
    // 기기에는 글자로 저장된다 — 저장했다 읽은 값으로 다시 시작한다
    const saved = JSON.parse(JSON.stringify(partialize!(state())));
    const reopened = merge!(saved, useAppStore.getInitialState());
    expect(reopened.wallet.reports).toBe(1);
    expect(reopened.crushes[id].deep).toEqual(expect.objectContaining({ opened: false, key: 'key', at: 123 }));
    expect(reopened.crushes[id].deepPast?.[0]).toEqual(expect.objectContaining({ opened: true }));
    expect(reopened.crushes[id].deepPast?.[0].data.messages).toEqual(normalizeDeepReport(raw()).messages);
  });
});
