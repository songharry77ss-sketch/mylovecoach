/** 대화방이 고르는 것 — 입력창 위 안내 줄, 목록 끝 카드, 첫 결과의 순간, 질문 칩, 그리고 잠긴 답에서 보여 줄 앞부분 */
import { chatNotice, isFirstResult, tailCard, WELCOME_MS, type ChatNoticeInput, type TailInput } from '@/lib/chat-guide';
import type { QuotaStatus } from '@/lib/billing/quota';
import { questionChips } from '@/lib/mind-cards';
import { hideAll, hidesAnything, peekReply, peekSummary } from '@/lib/veil';

const NOW = new Date(2026, 11, 23, 20, 0, 0).getTime();
const HOUR = 60 * 60 * 1000;

describe('입력창 위 안내 줄', () => {
  const OUT: QuotaStatus = { kind: 'exhausted', remaining: 0, free: 0, credits: 0 };
  const notice = (quota: QuotaStatus, patch: Partial<ChatNoticeInput> = {}) =>
    chatNotice({ quota: { ...quota, enforced: true }, now: NOW, locked: null, refusal: false, guest: false, answered: true, price: '3,900원', stopped: false, renewMs: HOUR, quiet: false, ...patch });

  it('잠긴 답이 있으면 그것부터 — 남은 횟수가 있어도', () => {
    expect(notice(OUT, { locked: 'reply' })).toMatchObject({ text: '추천 답장이 잠겨 있어요', actionLabel: '열기', action: 'open' });
    expect(notice({ kind: 'bonus', remaining: 3, bonus: 3 }, { locked: 'advice' })).toMatchObject({ text: '답이 잠겨 있어요', action: 'open' });
  });

  it('무료를 다 쓴 회원에게는 값까지, 모르면 값 없이. 비회원에게는 가입(무료)을', () => {
    expect(notice(OUT)).toMatchObject({ text: '오늘 무료를 다 썼어요', actionLabel: '하루 무제한 3,900원', action: 'plans' });
    expect(notice(OUT, { price: null })?.actionLabel).toBe('하루 무제한');
    expect(notice(OUT, { guest: true })).toMatchObject({ text: '무료 맛보기를 다 썼어요', actionLabel: '가입하면 3회 더', action: 'plans' });
  });

  it('상대가 거절했거나 AI 가 멈춘 때에는 팔지 않는다', () => {
    expect(notice(OUT, { refusal: true })).toBeNull();
    expect(notice(OUT, { stopped: true })).toBeNull();
    expect(notice({ kind: 'daily', remaining: 2, free: 2 }, { refusal: true })).toEqual({ text: '무료 2회 남았어요' });
  });

  it('남은 횟수 — 써 보기 전에는 결제로 가는 길을 두지 않는다', () => {
    expect(notice({ kind: 'daily', remaining: 4, free: 1, credits: 0, bonus: 3 })).toMatchObject({ text: '무료 4회 남았어요', actionLabel: '무제한 이용' });
    expect(notice({ kind: 'trial', remaining: 1, free: 1, credits: 0 }, { answered: false })).toEqual({ text: '무료 1회 남았어요' });
    expect(notice({ kind: 'credits', remaining: 7, free: 0, credits: 7 })?.text).toBe('횟수권 7회 남았어요');
    expect(notice({ kind: 'daily', remaining: 8, free: 1, credits: 7 })?.text).toBe('무료 1회 · 횟수권 7회 남았어요');
  });

  it('이용권은 끝나기 한 시간 전부터만, 무제한이면 말이 없다', () => {
    expect(notice({ kind: 'pass', remaining: Infinity, until: NOW + 3 * HOUR })).toBeNull();
    expect(notice({ kind: 'pass', remaining: Infinity, until: NOW + 38 * 60_000 })).toMatchObject({ text: '무제한이 오후 8:38에 끝나요', action: 'renew' });
    expect(notice({ kind: 'premium', remaining: Infinity })).toBeNull();
    expect(chatNotice({ quota: { ...OUT, enforced: false }, now: NOW, locked: null, refusal: false, guest: true, answered: true, price: null, stopped: false, renewMs: HOUR, quiet: false })).toBeNull();
  });

  it('첫 결과가 막 도착했을 때는 아무 말도 하지 않는다', () => {
    expect(notice(OUT, { guest: true, quiet: true })).toBeNull();
    expect(notice({ kind: 'daily', remaining: 3, free: 3 }, { quiet: true })).toBeNull();
  });

  it('갤럭시 폭(360)에서 한 줄에 들어간다', () => {
    // 안내 줄 안쪽 312 에서 글 사이 8 을 뺀 폭. 12pt 글자로 한글 약 11.2, 그 밖 약 6.4
    const width = (s: string) => Array.from(s).reduce((sum, c) => sum + (/[가-힣]/.test(c) ? 11.2 : 6.4), 0);
    const all = [
      notice(OUT),
      notice(OUT, { guest: true }),
      notice(OUT, { locked: 'reply' }),
      notice({ kind: 'daily', remaining: 14, free: 4, credits: 10 }),
      notice({ kind: 'pass', remaining: Infinity, until: NOW + 38 * 60_000 }),
    ];
    for (const n of all) expect(width(`${n!.text}${n!.actionLabel} ›`)).toBeLessThan(304);
  });
});

describe('목록 끝 카드 (하나만)', () => {
  const base: TailInput = {
    authAvailable: true,
    isMember: false,
    secret: false,
    analyzed: 1,
    sending: false,
    dismissedAt: null,
    platform: 'ios',
    now: NOW,
    locked: false,
    refusal: false,
    joinedAt: null,
    bonus: 0,
    lastAnswerAt: NOW - 60_000,
    stranger: true,
    quiet: false,
  };
  const joined: TailInput = { ...base, isMember: true, joinedAt: NOW - 10_000, bonus: 3 };

  it('비회원은 가입 권유', () => {
    expect(tailCard(base)).toBe('signup');
  });

  it('최근 답이 잠겨 있으면 아무것도 두지 않는다 — 그 카드가 이미 여는 길을 말한다', () => {
    for (const input of [base, joined, { ...base, isMember: true, joinedAt: NOW - HOUR }]) expect(tailCard({ ...input, locked: true })).toBeNull();
  });

  it('막 가입했으면 5분 동안 생긴 무료 — 한 번 받아 봤으면 그만 말한다', () => {
    expect(tailCard(joined)).toBe('welcome');
    expect(tailCard({ ...joined, now: NOW + WELCOME_MS })).toBe('who');
    expect(tailCard({ ...joined, lastAnswerAt: NOW - 5_000 })).toBe('who');
    // 보너스를 받지 않은 로그인(이미 가입했던 사람)에는 뜨지 않는다
    expect(tailCard({ ...joined, bonus: 0 })).toBe('who');
  });

  it('그다음은 누구와의 대화인지 — 이미 알면 아무것도 두지 않는다', () => {
    const member = { ...base, isMember: true, joinedAt: NOW - HOUR };
    expect(tailCard(member)).toBe('who');
    expect(tailCard({ ...member, stranger: false })).toBeNull();
    expect(tailCard({ ...base, dismissedAt: NOW - 1000 })).toBe('who');
  });

  it('답을 받기 전·받는 중·비밀 상담·거절당한 대화, 첫 결과가 막 도착했을 때는 두지 않는다', () => {
    for (const patch of [{ analyzed: 0 }, { sending: true }, { secret: true }, { refusal: true }, { quiet: true }]) expect(tailCard({ ...base, ...patch })).toBeNull();
  });
});

it('첫 결과 — 이 방의 답도 지금까지 쓴 횟수도 하나뿐일 때', () => {
  expect(isFirstResult(1, 1)).toBe(true);
  expect(isFirstResult(1, 7)).toBe(false);
  expect(isFirstResult(2, 1)).toBe(false);
  expect(isFirstResult(0, 0)).toBe(false);
});

describe('질문 칩', () => {
  it('방금 답에 이어 물을 한마디가 맨 앞에 온다', () => {
    expect(questionChips({ name: '민수', temperature: 'warm', seed: 1 })[0]).toBe('만나자고 하려면 뭐라고 할까?');
    expect(questionChips({ name: '민수', temperature: 'neutral', seed: 1 })[0]).toBe('마음을 확인할 한마디는?');
    expect(questionChips({ name: '민수', temperature: 'cold', seed: 1 })[0]).toBe('지금은 뭘 하지 말아야 해?');
    expect(questionChips({ name: '민수', temperature: 'unknown', seed: 1 })).toHaveLength(3);
  });
  it('이름을 모르면 「그 사람」, 거절당한 대화에는 무작위 질문을 섞지 않는다', () => {
    const list = questionChips({ name: null, temperature: undefined, seed: 4 });
    expect(list.every((q) => q.startsWith('그 사람') && !q.includes('님'))).toBe(true);
    expect(questionChips({ name: '민수', temperature: 'cold', refusal: true, seed: 1 })).toEqual(['지금은 뭘 하지 말아야 해?']);
  });
});

describe('잠긴 답에서 보여 줄 앞부분', () => {
  it('답장 — 앞 두 어절, 아주 짧으면 하나 더, 절반 넘게는 보이지 않는다', () => {
    expect(peekReply('오빠 그럼 이번 주 금요일은 어때?').show).toBe('오빠 그럼');
    expect(peekReply('아 맞다 오빠 그 드라마 마지막 화 봤어?').show).toBe('아 맞다 오빠');
    expect(peekReply('좋아 언제?').show).toBe('좋아');
    expect(peekReply('좋아!')).toEqual({ show: '', hidden: [3] });
    expect(peekReply('').hidden).toEqual([]);
  });
  it('띄어 쓰지 않는 말도 통째로 보이지 않는다', () => {
    const jp = 'そういえば昨日のドラマの最終回もう見た？';
    const { show, hidden } = peekReply(jp);
    expect(jp.startsWith(show)).toBe(true);
    expect(show.length).toBeLessThan(jp.length / 2);
    expect(hidden.length).toBeGreaterThan(1);
  });
  it('가린 것은 낱말 길이(1~7)로만 남는다', () => {
    const { hidden } = peekReply('나 지금 아주아주아주기다란낱말 하나 보낸다 ok');
    expect(hidden).toEqual([7, 2, 3, 1]);
    expect(hideAll('가 나다').hidden).toEqual([1, 2]);
  });
  it('요약 — 첫 문장까지. 소수점이나 따옴표 안에서는 끊지 않는다', () => {
    expect(peekSummary('관심은 있는데 약속은 미루는 중이에요. 날짜를 콕 집어 던져 봐요.')).toEqual({ show: '관심은 있는데 약속은 미루는 중이에요.', hidden: [3, 1, 2, 2, 3] });
    expect(peekSummary('"다음에 보자."로 끝났지만 2.5배 빨리 답했어요. 좋아요.').show).toBe('"다음에 보자."로 끝났지만 2.5배 빨리 답했어요.');
    expect(peekSummary('한 문장뿐이에요.').hidden).toEqual([]);
    expect(peekSummary('脈はあります。急がなくて大丈夫。').show).toBe('脈はあります。');
  });
  it('가릴 것이 하나도 없으면 잠긴 모양으로 그리지 않는다', () => {
    const lock = { replies: [], score: true, advice: true };
    const bare = { summary: '한 문장뿐이에요.', interestScore: null, insights: [], nextStep: '' };
    expect(hidesAnything(bare, lock)).toBe(false);
    expect(hidesAnything({ ...bare, nextStep: '저녁에 보내요' }, lock)).toBe(true);
    expect(hidesAnything({ ...bare, interestScore: 60 }, lock)).toBe(true);
    expect(hidesAnything(bare, { replies: [0], score: true, advice: false })).toBe(true);
  });
});
