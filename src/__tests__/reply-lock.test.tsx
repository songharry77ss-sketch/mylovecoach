/**
 * 잠긴 답 카드 (1.7.0) — 무료를 다 쓴 뒤의 미리보기와 웹 비회원 가리기.
 * 보이는 것(요약 첫 문장·추천 답장의 앞 두 어절·무료 답장 하나)과 여는 버튼·값이 맞는지, 가린 글이 화면 코드(접근성 라벨 포함)에 새지 않는지 본다.
 * 그리고 웹 가입 뒤 돌아갈 채팅방(auth-return): 채팅방 주소만, 30분 안에만, 한 번만 꺼낸다.
 */
import { act } from 'react';
import { Text } from 'react-native';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { AnalysisCard } from '@/components/coach/analysis-card';
import type { AnswerLock } from '@/components/coach/locked-card';
import { track } from '@/lib/analytics';
import { rememberAuthReturn, takeAuthReturn } from '@/lib/auth-return';
import { previewLock } from '@/lib/billing/preview';
import { shareText } from '@/lib/share-text';
import { noteWinAndMaybeAskReview } from '@/lib/store-review';
import type { ChatMessage, CoachAnalysis } from '@/lib/types';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => false }));
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('@/components/fx/celebration', () => ({ useCelebrate: () => jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/share-text', () => ({ shareText: jest.fn(async () => 'shared') }));
jest.mock('@/lib/store-review', () => ({ noteWinAndMaybeAskReview: jest.fn(async () => false) }));

const analysis: CoachAnalysis = {
  readable: true,
  refusal: false,
  signals: [
    { kind: 'good', quote: '숨은신호하나', why: '숨은뜻하나', weight: 2 },
    { kind: 'good', quote: '숨은신호둘', why: '숨은뜻둘', weight: 2 },
    { kind: 'bad', quote: '숨은신호셋', why: '숨은뜻셋', weight: 1 },
  ],
  summary: '첫 문장은 보여요. 숨긴요약은 열어야 보여요.',
  temperature: 'warm',
  interestScore: 64,
  heatDelta: 4,
  insights: ['숨은포인트하나', '숨은포인트둘'],
  replies: [
    { tone: 'natural', text: '아 맞다 오빠 그 드라마 마지막 화 봤어? 나 방금 봤는데 소름', why: '숨은이유하나', expectedReaction: '숨은반응하나', successRate: 71 },
    { tone: 'witty', text: '숨긴둘째답장 통째로 가려요 정말로', why: '숨은이유둘', expectedReaction: '숨은반응둘', successRate: 66 },
    { tone: 'cool', text: '오빠 바쁜가 보다. 나 이제 운동 가, 이따 봐', why: '셋째 이유', expectedReaction: '미안 회의였어', successRate: 59 },
  ],
  nextStep: '숨은다음단계',
  warnings: ['숨은주의'],
};
/** 잠긴 미리보기에서 어디에도 나오면 안 되는 것 — 가린 글과 관심도 숫자 */
const SECRET = ['숨긴', '숨은', '드라마', '소름', '"64'];

const textOf = (node: ReactTestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
/** 화면의 글 — 잠긴 글의 보이는 앞부분은 낱말마다 따로 그려져 띄어 이어 붙인다 */
const allText = (t: ReactTestRenderer) => t.root.findAllByType(Text).map((n) => textOf(n)).join(' ');
const button = (t: ReactTestRenderer, label: string) => t.root.findAll((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || textOf(n).endsWith(label)))[0];
/** 화면에 실제로 그려진 것 전부 — 글자와 라벨 */
const drawn = (t: ReactTestRenderer) => JSON.stringify(t.toJSON());

const lockOf = (a: CoachAnalysis, patch: Partial<AnswerLock> = {}, preview: ChatMessage['preview'] = true): AnswerLock => ({
  id: 'm1',
  hide: previewLock(a, preview)!,
  way: 'pass',
  guest: false,
  left: 0,
  credits: false,
  price: '2,900원',
  onOpen: jest.fn(),
  ...patch,
});

let mounted: ReactTestRenderer | null = null;
async function show(a: CoachAnalysis, lock: AnswerLock | null, more: Partial<Parameters<typeof AnalysisCard>[0]> = {}): Promise<ReactTestRenderer> {
  await act(async () => {
    const card = <AnalysisCard analysis={a} partnerName="민수" heat={{ before: 8, after: 17, delta: 9 }} onSelectReply={jest.fn()} onRegenerate={jest.fn()} lock={lock} {...more} />;
    if (mounted) mounted.update(card);
    else mounted = create(card);
  });
  return mounted!;
}
function hideCard() {
  act(() => mounted?.unmount());
  mounted = null;
}

beforeEach(() => jest.clearAllMocks());
afterEach(hideCard);

describe('잠긴 미리보기', () => {
  it('요약 첫 문장·추천 답장의 앞 두 어절·무료 답장 하나만 보이고, 가린 글은 화면 어디에도 없다', async () => {
    const t = await show(analysis, lockOf(analysis));
    const shown = allText(t);
    expect(shown).toContain('첫 문장은 보여요.');
    expect(shown).toContain('민수님이 관심 있을 가능성');
    expect(shown).toContain('관심 신호 2개 · 걱정 신호 1개를 찾았어요');
    expect(shown).toContain('아 맞다 오빠');
    // AI 가 어림한 숫자로 팔지 않는다 — 열어 둔 답장에도 적지 않는다
    expect(shown).not.toMatch(/\d+%/);
    expect(shown).toContain('답장 1개가 더 있어요');
    expect(shown).toContain('오빠 바쁜가 보다. 나 이제 운동 가, 이따 봐');
    expect(shown).toContain('무료로 볼 수 있는 답장이에요');
    for (const word of SECRET) expect(drawn(t)).not.toContain(word);
    // 아직 못 본 답장이 있으니 새로 만들자고도, 친구에게 물어보라고도 하지 않는다
    expect(shown).not.toMatch(/다른 답장 더 보기|친구한테/);
  });

  it('그날의 두 번째부터는 답장을 모두 가린다', async () => {
    const t = await show(analysis, lockOf(analysis, {}, 'all'));
    expect(allText(t)).toContain('답장 2개가 더 있어요');
    for (const word of [...SECRET, '오빠 바쁜가', '무료로 볼 수 있는']) expect(drawn(t)).not.toContain(word);
    expect(button(t, '답장 3 복사하기')).toBeUndefined();
  });

  it('신호가 없는 답이면 셀 수 있는 다른 것을 말한다', async () => {
    const t = await show({ ...analysis, signals: [] }, lockOf(analysis));
    expect(allText(t)).toContain('포인트 2개를 읽어냈어요');
  });

  it('회원 — 「추천 답장 열기」와 값, 카드·글을 누르면 어디를 눌렀는지와 함께 연다', async () => {
    const lock = lockOf(analysis);
    const t = await show(analysis, lock);
    expect(allText(t)).toContain('하루 무제한 2,900원 · 자동 결제 없음');
    await act(async () => button(t, '추천 답장 열기').props.onPress());
    expect(lock.onOpen).toHaveBeenLastCalledWith('card');
    await act(async () => t.root.findAll((n) => n.props.testID === 'locked-reply' && typeof n.props.onPress === 'function')[0].props.onPress());
    expect(lock.onOpen).toHaveBeenLastCalledWith('reply');
  });

  it('값을 모르면 적지 않는다', async () => {
    const t = await show(analysis, lockOf(analysis, { price: null }));
    expect(allText(t)).toContain('하루 무제한 · 자동 결제 없음');
    expect(allText(t)).not.toMatch(/\d원/);
  });

  it('AI 답이 멈춘 동안에는 이용권 이야기를 하지 않는다', async () => {
    const t = await show(analysis, lockOf(analysis, { price: null, stopped: true }));
    expect(allText(t)).toContain('지금 답장이 잠시 멈춰 있어요');
    expect(allText(t)).not.toContain('무제한');
  });

  it('비회원 — 「무료로 열기」가 먼저, 가입 없이 사는 길은 그 아래 한 줄로', async () => {
    const lock = lockOf(analysis, { way: 'signup', guest: true, price: '3,900원' });
    const t = await show(analysis, lock);
    expect(button(t, '무료로 열기')).toBeTruthy();
    expect(allText(t)).toContain('가입하면 바로 열려요');
    const line = t.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n) === '가입 없이 하루 무제한 3,900원 ›')[0];
    await act(async () => line.props.onPress());
    expect(lock.onOpen).toHaveBeenLastCalledWith('price');
  });

  it('횟수가 남았으면 무엇 1회로 여는지 밝힌다', async () => {
    let t = await show(analysis, lockOf(analysis, { way: 'free', left: 3 }));
    expect(button(t, '무료 1회로 열기')).toBeTruthy();
    expect(allText(t)).toContain('지금 3회 남았어요');
    t = await show(analysis, lockOf(analysis, { way: 'free', left: 7, credits: true }));
    expect(button(t, '횟수권 1회로 열기')).toBeTruthy();
  });

  it('조언형 답 — 가릴 답장이 없으면 다음에 할 일과 포인트를 가린다', async () => {
    const advice: CoachAnalysis = { ...analysis, replies: [], interestScore: null, temperature: 'unknown', signals: [] };
    const t = await show(advice, lockOf(advice));
    expect(allText(t)).toContain('다음에 할 일과 포인트 2개가 나왔어요');
    expect(button(t, '전체 답 열기')).toBeTruthy();
    for (const word of ['숨긴', '숨은']) expect(drawn(t)).not.toContain(word);
  });

  it('본 것은 메시지마다 한 번만 센다', async () => {
    const lock = lockOf(analysis, { id: 'once', guest: true });
    await show(analysis, lock);
    hideCard();
    await show(analysis, lock);
    const seen = (track as jest.Mock).mock.calls.filter(([name]) => name === 'lock_seen');
    expect(seen).toEqual([['lock_seen', { kind: 'reply', guest: true, n: 2 }]]);
  });

  it('무료 답장은 그대로 복사할 수 있다 — 아쉬운 순간이라 별점은 부탁하지 않는다', async () => {
    const onSelectReply = jest.fn();
    const t = await show(analysis, lockOf(analysis), { onSelectReply });
    await act(async () => button(t, '답장 3 복사하기').props.onPress());
    expect(onSelectReply).toHaveBeenCalledWith(2);
    expect(track).toHaveBeenCalledWith('reply_copy', { i: 3, rank: 'other', guest: false, free: true });
    expect(noteWinAndMaybeAskReview).not.toHaveBeenCalled();
  });

  it('신고하면 보이는 글만 보낸다', async () => {
    const onReport = jest.fn();
    const t = await show(analysis, lockOf(analysis), { onReport });
    await act(async () => button(t, '이 답변 신고하기').props.onPress());
    const sent = onReport.mock.calls[0][0] as string;
    expect(sent).toContain('첫 문장은 보여요.');
    expect(sent).toContain('오빠 바쁜가 보다');
    for (const word of ['숨긴', '숨은', '드라마']) expect(sent).not.toContain(word);
  });

  it('열리면 그 자리에서 모두 보인다', async () => {
    await show(analysis, lockOf(analysis));
    const t = await show(analysis, null);
    const shown = allText(t);
    for (const word of ['숨긴요약은 열어야 보여요.', '그 드라마 마지막 화 봤어?', '숨긴둘째답장', '숨은다음단계', '다른 답장 더 보기']) expect(shown).toContain(word);
    expect(shown).not.toContain('추천 답장 열기');
  });
});

describe('열린 답', () => {
  it('관심도 줄 — 신호를 누르면 실제로 나온 말과 뜻이 펼쳐지고, 온도는 작은 한 줄', async () => {
    const t = await show(analysis, null);
    expect(allText(t)).toContain('호감 온도 17° · 지난번보다 +9°');
    expect(allText(t)).not.toContain('숨은신호하나');
    await act(async () => button(t, '관심 신호 2 · 걱정 신호 1, 근거 보기').props.onPress());
    const shown = allText(t);
    expect(shown).toContain('「숨은신호하나」');
    expect(shown).toContain('숨은뜻셋');
    expect(shown).toContain('이 신호들로 읽은 AI 추측이에요');
  });

  it('상대가 거절했으면 숫자를 붙이지 않고 그렇게 읽었다고 말한다', async () => {
    const t = await show({ ...analysis, refusal: true, temperature: 'cold', interestScore: 8, replies: analysis.replies.slice(0, 1) }, null);
    expect(allText(t)).toContain('거절의 뜻으로 읽었어요');
    expect(allText(t)).not.toMatch(/관심 있을 가능성|호감 온도|친구한테/);
  });

  it('친구한테 골라 달라고 — 답장 글과 링크만 보낸다', async () => {
    const t = await show(analysis, null);
    await act(async () => button(t, '친구한테 골라 달라고 하기').props.onPress());
    expect(shareText).toHaveBeenCalledWith(['이거 뭐라고 보낼까 ㅋㅋ 골라 줘', ...analysis.replies.map((r, i) => `${i + 1}) ${r.text}`), 'https://lovecoach.craving.win/go/ask'].join('\n'));
    expect(track).toHaveBeenCalledWith('reply_ask', { n: 3 });
  });

  it('답장을 공유하면 좋은 순간으로 센다. 공유 없이 닫으면 아무것도 적지 않는다', async () => {
    const onSelectReply = jest.fn();
    const t = await show(analysis, null, { onSelectReply });
    (shareText as jest.Mock).mockResolvedValueOnce(null);
    await act(async () => button(t, '답장 2 공유하기').props.onPress());
    expect(track).not.toHaveBeenCalled();
    await act(async () => button(t, '답장 2 공유하기').props.onPress());
    expect(track).toHaveBeenCalledWith('reply_share', { i: 2 });
    expect(onSelectReply).toHaveBeenCalledWith(1);
    expect(noteWinAndMaybeAskReview).toHaveBeenCalledWith('reply_share');
  });

  it('답장 셋 모두 복사할 수 있고, 추천 답장을 복사하면 그렇게 적는다', async () => {
    const t = await show(analysis, null);
    expect(allText(t)).toContain('AI 예상 71%');
    for (const i of [1, 2, 3]) expect(button(t, `답장 ${i} 복사하기`)).toBeTruthy();
    await act(async () => button(t, '답장 1 복사하기').props.onPress());
    expect(track).toHaveBeenCalledWith('reply_copy', { i: 1, rank: 'top', guest: false, free: false });
    expect(noteWinAndMaybeAskReview).toHaveBeenCalledWith('reply_copy');
  });

  it('신호가 없는 예전 결과와 10자 이름도 그대로 보인다', async () => {
    const old: CoachAnalysis = { ...analysis, signals: undefined, refusal: undefined, readable: undefined };
    const t = await show(old, null, { partnerName: '가나다라마바사아자차', heat: undefined });
    const shown = allText(t);
    expect(shown).toContain('관심 있을 가능성');
    expect(shown).not.toContain('가나다라마바사아자차님이');
    expect(shown).not.toContain('관심 신호');
    expect(shown).not.toContain('호감 온도');
  });
});

it('웹 비회원 — 첫 답장과 관심도는 보이고, 둘째부터 가려 가입으로 연다', async () => {
  const lock = lockOf(analysis, { hide: { replies: [1, 2], score: false, advice: false }, way: 'signup', guest: true, price: null });
  const t = await show(analysis, lock);
  const shown = allText(t);
  expect(shown).toContain('그 드라마 마지막 화 봤어?');
  expect(shown).toContain('숨은다음단계');
  expect(shown).toContain('답장 1개가 더 있어요');
  expect(drawn(t)).not.toContain('통째로 가려요');
  expect(drawn(t)).not.toContain('숨은반응둘');
  expect(button(t, '답장 2 복사하기')).toBeUndefined();
  await act(async () => button(t, '무료로 열기').props.onPress());
  expect(lock.onOpen).toHaveBeenCalledWith('card');
});

describe('웹 가입 뒤 돌아갈 채팅방', () => {
  const store = new Map<string, string>();
  beforeAll(() => {
    (globalThis as unknown as { window: unknown }).window = Object.assign(globalThis.window ?? {}, {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
  });
  beforeEach(() => store.clear());

  it('채팅방 주소를 한 번만 꺼낸다', () => {
    rememberAuthReturn('/crush/c_abc123');
    expect(takeAuthReturn()).toBe('/crush/c_abc123');
    expect(takeAuthReturn()).toBeNull();
  });

  it('채팅방이 아닌 주소·30분 지난 것은 버린다', () => {
    rememberAuthReturn('https://evil.example/');
    expect(takeAuthReturn()).toBeNull();
    rememberAuthReturn('/crush/../my');
    expect(takeAuthReturn()).toBeNull();
    const now = Date.now();
    rememberAuthReturn('/crush/c_old', now - 31 * 60 * 1000);
    expect(takeAuthReturn(now)).toBeNull();
  });
});
