/** 속마음 결과서 요청 — 무엇을 모아 어떤 글로 AI 에 보내는지 */
import { DEEP_CHAT_MAX, buildTask, parseAiRequest, type DeepRequestInput } from '@/lib/ai-tasks';
import { MAX_IMAGE_BASE64_LENGTH, isImageTooLarge } from '@/lib/coach-schema';
import { deepBody, deepMaterials, deepProfileKey, deepRefresh, deepUnpriced, hasMaterials } from '@/lib/deep-request';
import { encodeForModel } from '@/lib/images';
import type { ChatMessage, CoachAnalysis, Crush, UserProfile } from '@/lib/types';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('@/lib/images', () => ({ encodeForModel: jest.fn() }));
const encode = jest.mocked(encodeForModel);

const at = (day: number, h: number, m = 0) => Date.UTC(2026, 11, day, h - 9, m);
const analysis = (over: Partial<CoachAnalysis> = {}): CoachAnalysis => ({
  summary: '좋은 흐름이에요.',
  temperature: 'warm',
  interestScore: 60,
  signals: [{ kind: 'good', quote: '다음엔 내가 데려갈게', why: '먼저 약속을 꺼냈어요', weight: 3 }],
  insights: ['기한을 스스로 정했어요'],
  replies: [{ tone: 'natural', text: '콜 ㅋㅋ', why: '' }],
  nextStep: '',
  warnings: [],
  ...over,
});
let seq = 0;
const mine = (createdAt: number, over: Partial<ChatMessage> = {}): ChatMessage => ({ id: `u${++seq}`, crushId: 'c', role: 'user', createdAt, ...over });
const coach = (createdAt: number, over: Partial<ChatMessage> = {}): ChatMessage => ({ id: `a${++seq}`, crushId: 'c', role: 'coach', createdAt, analysis: analysis(), ...over });
const crush: Crush = { id: 'c', name: '지훈', gender: 'male', relationship: 'talking', style: [], notes: '', createdAt: 0, updatedAt: 0, callName: '오빠', heat: 20, heatLog: [{ at: at(12, 21), value: 20, delta: 20 }] };
const user: UserProfile = { name: '은서', gender: 'female', age: 25, style: [], defaultTone: 'natural', createdAt: 0 };

const body = (over: Partial<DeepRequestInput> = {}): DeepRequestInput => ({
  mode: 'deep',
  crush: { name: '지훈', gender: 'male', relationship: 'talking', style: [], notes: '', memory: ['12/12(토) 전시를 봄'] },
  user: { name: '은서', gender: 'female', style: [] },
  sessions: [{ at: at(12, 21, 30), note: '와인바 가재', summary: '좋은 흐름이에요.', insights: [], signals: [{ kind: 'good', quote: '12월 안에 가자 꼭', why: '기한을 정했어요', weight: 3 }], chosenReply: '콜 ㅎㅎ' }],
  images: [
    { base64: 'Zmlyc3Q=', mediaType: 'image/jpeg', at: at(12, 21, 29) },
    { base64: 'bGFzdA==', mediaType: 'image/jpeg', at: at(22, 21, 49) },
  ],
  now: at(23, 21, 40),
  tz: 540,
  ...over,
});
const task = (over: Partial<DeepRequestInput> = {}) => {
  const parsed = parseAiRequest(body(over));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return buildTask(parsed);
};

describe('결과서 요청 글', () => {
  it('기억·코칭 기록(신호의 인용)·캡처 여러 장·지금 시각을 함께 싣는다', () => {
    const t = task();
    expect(t.context).toContain('12/12(토) 전시를 봄');
    expect(t.context).toContain('"12월 안에 가자 꼭" — 기한을 정했어요');
    expect(t.context).toContain('사용자가 적은 말: 와인바 가재');
    expect(t.context).toContain('[첨부한 캡처 2장 — 오래된 순, 사용자가 올린 시각]\n1번째 12/12(토) 오후 9:29 / 2번째 12/22(화) 오후 9:49');
    expect(t.task).toContain('[지금] 12/23(수) 오후 9:40');
    expect(t.images?.map((i) => i.base64)).toEqual(['Zmlyc3Q=', 'bGFzdA==']);
  });
  it('이용자가 있는 곳의 시각으로 적는다', () => {
    expect(task({ tz: -300 }).task).toContain('[지금] 12/23(수) 오전 7:40');
  });
  it('카톡 파일이 있으면 센 숫자와 최근 대화를, 없으면 아무 말도 적지 않는다', () => {
    expect(task({ chat: { summary: '먼저 연락 — 나 62%', recent: '나: 뭐해?\n상대: 일' } }).context).toContain('먼저 연락 — 나 62%');
    expect(task().context).not.toContain('카톡 대화 파일');
  });
  it('세계판이면 설명은 그 언어로, 인용은 원래 말로 쓰라고 덧붙인다', () => {
    const { system } = task({ lang: 'en' });
    expect(system).toContain('LANGUAGE OVERRIDE');
    expect(system).toContain('evidence[].quote and last.quote stay in the language they were written in');
    expect(task().system).not.toContain('LANGUAGE OVERRIDE');
  });
  it('여러 장을 합쳐 코칭 한 장의 상한을 넘으면 「캡처가 너무 크다」로 거절한다', () => {
    const half = 'A'.repeat(MAX_IMAGE_BASE64_LENGTH / 2);
    const big = parseAiRequest(body({ images: [1, 2, 3].map((n) => ({ base64: half, mediaType: 'image/jpeg' as const, at: n })) }));
    expect(big.ok).toBe(false);
    if (!big.ok) expect(isImageTooLarge(big.issues)).toBe(true);
    const four = parseAiRequest(body({ images: [1, 2, 3, 4].map((n) => ({ base64: 'QUJD', mediaType: 'image/jpeg' as const, at: n })) }));
    expect(four.ok).toBe(false);
    if (!four.ok) expect(isImageTooLarge(four.issues)).toBe(false);
  });
});

describe('자료 모으기', () => {
  beforeEach(() => encode.mockReset());

  it('읽어 낸 코칭만 기록으로, 그 캡처만 자료로 센다 — 못 읽은 캡처·실패·「다른 답장」은 빼고', () => {
    const messages = [
      mine(1, { imageUri: 'a.jpg', imageHash: 'h1' }),
      coach(2),
      mine(3, { imageUri: 'blur.jpg' }),
      coach(4, { analysis: analysis({ readable: false }) }),
      mine(5, { text: '뭐라고 보내지?' }),
      coach(6, { analysis: undefined, error: '실패' }),
      mine(7, { text: '🔄 다른 답장 더 보기', variationOf: 'x' }),
      coach(8, { selectedReplyIndex: 0 }),
    ];
    const m = deepMaterials(messages, undefined);
    expect(m.sessions).toHaveLength(1);
    expect(m.sessions[0]).toEqual(expect.objectContaining({ at: 2, chosenReply: '콜 ㅋㅋ' }));
    expect(m.captures.map((c) => c.imageUri)).toEqual(['a.jpg']);
    expect(hasMaterials(m)).toBe(true);
    expect(hasMaterials(deepMaterials([], undefined))).toBe(false);
  });
  it('캡처는 최근 세 장만, 같은 캡처로 또 물은 것은 한 장으로', () => {
    const shots = ['a', 'b', 'c', 'd', 'b'].flatMap((name, i) => [mine(i * 10, { imageUri: `${name}.jpg`, imageHash: name }), coach(i * 10 + 1)]);
    const m = deepMaterials(shots, undefined);
    expect(m.captures.map((c) => c.imageUri)).toEqual(['c.jpg', 'd.jpg', 'b.jpg']);
    // 네 장 가운데 세 장, 코칭은 다섯 번 모두
    expect(m.trimmed).toEqual({ sessions: false, captures: true });
    const many = Array.from({ length: 16 }, (_, i) => [mine(i * 10, { text: `질문 ${i}` }), coach(i * 10 + 1)]).flat();
    expect(deepMaterials(many, undefined)).toEqual(expect.objectContaining({ trimmed: { sessions: true, captures: false } }));
  });
  it('상대가 거절한 대화인지 — 거절 뒤에 글로만 이어 물은 답은 지우지 못하고, 새 대화를 읽어야 풀린다', () => {
    const no = [mine(1, { imageUri: 'a.jpg', imageHash: 'a' }), coach(2, { analysis: analysis({ refusal: true }) })];
    const refused = (...more: ChatMessage[]) => deepMaterials([...no, ...more], undefined).refused;
    expect(refused()).toBe(true);
    expect(refused(mine(3, { text: '그래도 방법 없을까?' }), coach(4))).toBe(true);
    expect(refused(mine(3, { text: '🔄 다른 답장 더 보기', variationOf: 'x' }), coach(4))).toBe(true);
    expect(refused(mine(3, { imageUri: 'b.jpg', imageHash: 'b' }), coach(4))).toBe(false);
    expect(refused(mine(3, { text: '예린: 오빠 어제 고마웠어요\n나: 나도 ㅎㅎ' }), coach(4))).toBe(false);
    expect(deepMaterials([], undefined).refused).toBe(false);
  });
  it('코치나 지금 결과서가 거절로 읽었으면 값을 받지 않는다', () => {
    const report = (refusal: boolean) => ({ data: { refusal } as never, at: 1, basedOn: 1, opened: false });
    expect(deepUnpriced({ refused: false }, undefined)).toBe(false);
    expect(deepUnpriced({ refused: false }, report(false))).toBe(false);
    expect(deepUnpriced({ refused: true }, report(false))).toBe(true);
    expect(deepUnpriced({ refused: false }, report(true))).toBe(true);
  });
  it('오래된 순으로 싣고, 사라진 캡처는 건너뛰고, 합친 크기가 넘치면 오래된 것을 뺀다', async () => {
    const messages = ['old', 'gone', 'big', 'new'].flatMap((name, i) => [mine(at(12 + i, 10), { imageUri: `${name}.jpg`, imageHash: name }), coach(at(12 + i, 10, 1))]);
    encode.mockImplementation(async (uri) => {
      if (uri === 'gone.jpg') throw new Error('없는 파일');
      return { base64: uri === 'big.jpg' ? 'A'.repeat(MAX_IMAGE_BASE64_LENGTH - 2) : 'QUJD', mediaType: 'image/jpeg' };
    });
    const sent = await deepBody({ crush, user, messages }, at(23, 21, 40));
    // 최근 셋(gone·big·new) 가운데 new 를 먼저 담고 나니 big 은 들어갈 자리가 없다
    expect(sent.images?.map((i) => i.at)).toEqual([at(15, 10)]);
    expect(sent.sessions).toHaveLength(4);
    expect(parseAiRequest({ ...sent, mode: 'deep' }).ok).toBe(true);
  });
  it('카톡 원문이 길면 가장 최근 쪽을 남긴다', async () => {
    const chat = { at: 1, from: '', to: '', total: 10, summary: '숫자', recent: `${'옛'.repeat(DEEP_CHAT_MAX.recent)}최근` };
    const sent = await deepBody({ crush: { ...crush, chat }, user, messages: [] });
    expect(sent.chat?.recent).toHaveLength(DEEP_CHAT_MAX.recent);
    expect(sent.chat?.recent.endsWith('최근')).toBe(true);
  });
});

describe('다시 만들 까닭', () => {
  const source = { crush, user, messages: [mine(100), coach(200)] };
  const deep = { data: {} as never, at: 1000, basedOn: 1, opened: true, key: deepProfileKey(source) };

  it('같은 자료면 없다 — 비슷한 글에 결과서만 쓰인다', () => {
    expect(deepRefresh(deep, source)).toBeNull();
  });
  it('새 대화를 읽었거나 카톡 파일을 새로 넣으면 다시 만들 수 있다. 「다른 답장」은 새 대화가 아니다', () => {
    expect(deepRefresh(deep, { ...source, messages: [...source.messages, mine(1100), coach(1200)] })).toBe('talk');
    expect(deepRefresh(deep, { ...source, crush: { ...crush, chat: { at: 1500, from: '', to: '', total: 1, summary: '', recent: '' } } })).toBe('talk');
    expect(deepRefresh(deep, { ...source, messages: [...source.messages, mine(1100, { variationOf: 'a' }), coach(1200)] })).toBeNull();
  });
  it('상대·내 정보를 고치면 다시 만들 수 있다. 대화마다 바뀌는 온도는 세지 않는다', () => {
    expect(deepRefresh(deep, { ...source, crush: { ...crush, relationship: 'dating' } })).toBe('profile');
    expect(deepRefresh(deep, { ...source, user: { ...user, mbti: 'ENFP' } })).toBe('profile');
    expect(deepRefresh(deep, { ...source, crush: { ...crush, heat: 55 } })).toBeNull();
  });
});
