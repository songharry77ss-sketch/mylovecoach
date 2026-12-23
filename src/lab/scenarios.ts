/**
 * 화면 실험실의 장면 목록 — 장면을 더하려면 아래 SCENARIOS 에 한 칸만 적으면 된다 (docs/UI_LAB.md).
 * 실험실 빌드에서 주소에 `?lab=<name>` 을 주면 저장소를 그 장면 상태로 채우고 그 화면으로 간다. 촬영은 tools/ui-shots.mjs.
 * 상대 이름·대화는 모두 지어낸 것(samples.ts)만 쓴다. 실제 이용자 자료를 넣지 않는다.
 */
import { PRODUCT_IDS, type PlanKey } from '@/lib/billing/plans';
import { dayKey } from '@/lib/billing/quota';
import type { ChatMessage, Crush } from '@/lib/types';
import type { AppState } from '@/store/app-store';

import { ADVICE, DAY, DEEP, DEEP_EN, DEEP_REFUSED, HOUR, MIN, MIND, MIND_EN, OTHERS, REFUSED, REPORT, TALK, TALK_EN, UNREADABLE, type Talk } from './samples';

/** 가짜 스토어가 돌려줄 것 (store.ts) */
export interface LabStore {
  /**
   * 상품 목록. sale(기본): 정가 + 특가 상품 — 지금 두 스토어와 같은 값 · regular: 특가 상품 없이 정가만 ·
   * none: 스토어에 상품이 없음 · error: 스토어에 닿지 못함 · loading: 아직 답이 오지 않음
   */
  products?: 'sale' | 'regular' | 'none' | 'error' | 'loading';
  /** 이 이용권들만 스토어에 있다 (아이폰 1.7.0 이 처음 나갈 때는 7일 이용권이 아직 없다) */
  only?: PlanKey[];
  /** 값이 긴 통화로 */
  currency?: 'idr';
  /** error 일 때 안드로이드 결제 응답 코드 — 12 네트워크(기본) · -2 스토어 앱이 오래됨 · 3 결제 사용 불가 */
  responseCode?: number;
  /** 결제 버튼을 눌렀을 때 (기본 success). waiting: 결제창이 떠 있는 동안 · missing: 이 상품만 스토어에서 열리지 않음 */
  purchase?: 'success' | 'cancelled' | 'error' | 'missing' | 'pending' | 'waiting';
}

/**
 * 찍기 전에 사람처럼 하는 일. tap: 이 이름의 버튼·줄 누르기(화면 낭독기가 읽는 이름의 일부면 된다) ·
 * type: 입력창에 적기 · see: 이 글자가 보일 때까지 기다리기 · wait: 이만큼(ms) 기다리기
 */
export type LabStep = { tap: string } | { type: string } | { see: string } | { wait: number };

export interface LabScenario {
  /** 주소와 파일 이름 — 영어 소문자·숫자·줄표 */
  name: string;
  /** 모아보기에 적히는 이름 */
  title: string;
  /** 열 화면의 앱 경로 */
  route: string;
  /** 저장소에 채울 값 — 적지 않은 칸은 BASE(가입하지 않고 처음 시작을 마친 기기) 그대로 */
  state?: Partial<AppState>;
  store?: LabStore;
  /** 코치 서버의 답 — answer(기본): samples 의 결과 · waiting: 계속 분석 중 · error: 실패 */
  coach?: 'answer' | 'waiting' | 'error';
  /** 이 기기 모양으로만 찍는다 (없으면 아이폰·안드로이드 둘 다) */
  platform?: 'ios' | 'android';
  lang?: 'en';
  scheme?: 'dark';
  steps?: LabStep[];
  /** 저절로 사라지는 화면 — 할 일마다 움직임이 멈추기를 기다리지 않고 바로 이어서 찍는다 */
  quick?: boolean;
  /** 찍기 전에 이 글자가 화면 위쪽에 오게 내린다. 긴 화면의 맨 아래는 적지 않아도 한 장 더 찍는다 */
  scroll?: string;
}

/** 아이폰에서 카드로 올라오는 화면 (app/_layout.tsx 의 presentation: 'modal') */
export const IOS_CARDS = ['crush/new', 'crush/[id]/edit', 'practice/custom', 'quick', 'paywall', 'signup'];
/** 이 주소가 카드 화면인가 — 촬영 도구가 카드 위 모양을 그린다 */
export const isIosCard = (path: string) => IOS_CARDS.some((route) => new RegExp(`^/${route.replace(/\[\w+\]/g, '[^/]+')}$`).test(path));

const now = Date.now();
const today = dayKey(now);

/** 가입하지 않고 처음 시작을 마친 기기 — 무료 맛보기 1회가 남아 있고, 시트가 끼어들 일(새 안내)은 모두 지나갔다 */
export const BASE: Partial<AppState> = {
  user: { name: '', gender: 'other', style: [], defaultTone: 'natural', emoji: 'on', createdAt: now - DAY },
  usage: { total: 0, day: '', dayCount: 0 },
  wallet: { passUntil: 0, credits: 0, granted: [] },
  deviceId: 'ui-lab',
  termsAgreedAt: now - DAY,
  contentConsent: false,
  contentConsentAt: now - DAY,
  privacyNoticeSeen: 999,
  aiConsent: true,
  aiConsentProvider: 'relay2',
  aiConsentAt: now - DAY,
  attributionCheckedAt: now - DAY,
  onboardingSeen: true,
  guideSeen: 'sendit-1.1',
  profileAskedAt: now - DAY,
  introArm: 'off',
  legacyDeletionChecked: true,
  hapticsOn: false,
};

// ── 상태 조각 — 장면마다 { ...조각, ...조각 } 으로 겹쳐 쓴다 ─────────

/** 카카오로 가입한 회원 */
const MEMBER: Partial<AppState> = { member: { userId: 'ui-lab', provider: 'kakao', nickname: null, joinedAt: now - 3 * DAY } };
/** 무료를 다 썼다 (비회원은 맛보기, 회원은 오늘 1회) */
const USED: Partial<AppState> = { usage: { total: 2, day: today, dayCount: 1 } };
/** 무료도, 하루 세 번 미리보기도 다 썼다 — 이제 보내면 막힌다 */
const OUT: Partial<AppState> = { ...USED, previewDay: today, previewCount: 3 };
/** 특가 10분 가운데 9분 48초 남음 */
const SALE_ON: Partial<AppState> = { saleOfferStartedAt: now - 12_000 };
/** 특가가 어제 끝나 7일 쉬는 중 — 정가만 보인다 */
const SALE_REST: Partial<AppState> = { saleOfferStartedAt: now - DAY };
/** 이름을 적어 둔 이용자 */
const NAMED: Partial<AppState> = { user: { name: '지우', gender: 'female', age: 24, mbti: 'INFP', style: [], defaultTone: 'natural', emoji: 'on', createdAt: now - 3 * DAY } };
/** 하루 이용권이 38분 뒤에 끝난다 */
const PASS_ENDING: Partial<AppState> = { wallet: { passUntil: now + 38 * MIN, credits: 0, granted: [] } };
/** 서버 장애로 AI 답이 멈춰 있다 — 이용권을 팔지 않는다 */
const STOPPED: Partial<AppState> = { aiTrouble: { since: now - 20 * MIN, last: now - MIN } };

/** 채팅방 하나를 채운다 */
const room = (crush: Crush, list: Omit<ChatMessage, 'crushId'>[]): Partial<AppState> => ({
  crushes: { [crush.id]: crush },
  messages: { [crush.id]: list.map((m) => ({ ...m, crushId: crush.id })) },
});
/** 아직 아무것도 보내지 않은 방 */
const emptyRoom = ({ crush }: Talk) => room({ ...crush, heat: 0, heatLog: [], memory: undefined, lastMessageAt: undefined }, []);
/** 캡처 한 장을 올려 답을 받은 방 */
const answered = ({ crush, image, first }: Talk, at = now - 30_000) =>
  room(crush, [
    { id: 'u1', role: 'user', createdAt: at - 20_000, imageUri: image, tone: 'natural', emoji: 'on' },
    { id: 'c1', role: 'coach', createdAt: at, analysis: first, heat: { before: 8, after: 17, delta: 9 } },
  ]);
/** 캡처 없이 글로 물어 답을 받은 방 */
const asked = ({ crush, question, second }: Talk) =>
  room(crush, [
    { id: 'u1', role: 'user', createdAt: now - 50_000, text: question, tone: 'natural', emoji: 'on' },
    { id: 'c1', role: 'coach', createdAt: now - 30_000, analysis: second, heat: { before: 8, after: 15, delta: 7 } },
  ]);
/** 무료를 다 쓴 뒤 미리보기로 두 번째 답(c2)을 받은 방 — 요약 뒷부분·관심도·추천 답장이 가려진다. text 가 null 이면 글이 아니라 캡처로 물은 것 */
const locked = (talk: Talk, analysis = talk.second, text: string | null = talk.question, preview: ChatMessage['preview'] = true): Partial<AppState> => {
  const first = answered(talk, now - 4 * HOUR);
  const id = talk.crush.id;
  return {
    ...first,
    messages: {
      [id]: [
        ...(first.messages?.[id] ?? []),
        { id: 'u2', crushId: id, role: 'user', createdAt: now - 50_000, ...(text == null ? { imageUri: talk.image } : { text }) },
        { id: 'c2', crushId: id, role: 'coach', createdAt: now - 30_000, analysis, heat: { before: 17, after: 15, delta: -2 }, preview },
      ],
    },
  };
};
/** 이름도 관계도 모르는 상대 */
const stranger: Talk = { ...TALK, crush: { ...TALK.crush, name: '상대', callName: undefined, mbti: undefined, memory: undefined } };
/** 방금 가입해 무료 3회가 생긴 사람 */
const JUST_JOINED: Partial<AppState> = { member: { userId: 'ui-lab', provider: 'google', nickname: null, joinedAt: now }, usage: { total: 1, day: today, dayCount: 0 }, wallet: { passUntil: 0, credits: 0, bonus: 3, granted: [] } };
/** 세 사람과 상담 중 (홈·마이) */
const threeRooms: Partial<AppState> = { ...answered(TALK, now - 5 * MIN), crushes: Object.fromEntries([TALK.crush, ...OTHERS].map((c) => [c.id, c])) };

/** 나흘 전과 오늘 캡처를 한 장씩 올린 방 — 결과서가 읽을 자료 */
const twoTalks = (talk: Talk): Partial<AppState> => {
  const id = talk.crush.id;
  const today = answered(talk);
  const earlier = answered({ ...talk, image: talk.before }, now - 4 * DAY).messages?.[id] ?? [];
  return { ...today, messages: { [id]: [...earlier.map((m) => ({ ...m, id: `old-${m.id}` })), ...(today.messages?.[id] ?? [])] } };
};
/** 속마음 결과서를 만들어 둔 방 — 앞부분만 열려 있다. opened 면 전체가 열렸고, at 이 마지막 대화보다 앞이면 그 뒤로 새 대화가 생긴 것 */
const withReport = (talk: Talk, data: typeof DEEP, opened = false, at = now - 20_000): Partial<AppState> => ({
  ...twoTalks(talk),
  crushes: { [talk.crush.id]: { ...talk.crush, deep: { data, at, basedOn: 2, opened } } },
});
/** 마지막 대화에서 상대가 거절했다 — 결과서에 값을 붙이지 않는다 */
const refused = (talk: Talk): Talk => ({ ...talk, first: REFUSED });
/** 방금 잠긴 답(c2)에서 올라온 결제 시트 */
const SHEET = '/unlock?reason=unlock&crushId=minsu&messageId=c2';
const SHEET_EN = '/unlock?reason=unlock&crushId=alex&messageId=c2';
/** 회원 — 정가 (특가는 쉬는 중) */
const BLOCKED: Partial<AppState> = { ...MEMBER, ...OUT, ...SALE_REST, ...locked(TALK) };
/** 캡처를 올렸다가 막힌 회원 — 글로 물은 것과 제목·설명이 다르다 */
const BLOCKED_CAPTURE: Partial<AppState> = { ...BLOCKED, ...locked(TALK, TALK.second, null) };
/** 이름만 바꾼 방 */
const named = (name: string): Partial<AppState> => ({ crushes: { minsu: { ...TALK.crush, name } } });
/** 3시간 전에 코칭받고 다시 왔다 */
const cameBack = (talk: Talk): Partial<AppState> => answered({ ...talk, crush: { ...talk.crush, lastMessageAt: now - 3 * HOUR } }, now - 3 * HOUR);

/** 대화방에서 이 글을 적어 보낸다 */
const ask = (text: string): LabStep[] => [{ type: text }, { tap: '코치에게 보내기' }];

const LIST: LabScenario[] = [
  // ── 처음 실행 ──────────────────────────────
  { name: 'start', title: '첫 화면', route: '/start', state: { user: null } },
  { name: 'start-how', title: '첫 화면 — 캡처하는 법 펼침', route: '/start', state: { user: null }, steps: [{ tap: '캡처하는 법' }] },
  { name: 'start-named', title: '첫 화면 — 이름을 알려 준 사람', route: '/start', state: NAMED },
  { name: 'start-write', title: '첫 화면 — 캡처 없이 적기', route: '/start', state: { user: null }, steps: [{ tap: '캡처 없이 적어서 물어보기' }] },
  { name: 'start-example', title: '첫 화면 — 상황 칩을 누름', route: '/start', state: { user: null }, steps: [{ tap: '먼저 연락해도 될까' }] },
  { name: 'start-cancel', title: '첫 화면 — 사진 고르기를 취소함', route: '/start', state: { user: null }, steps: [{ tap: '대화 캡처 올리기' }, { see: '지금 캡처가 없어도 돼요' }] },
  { name: 'start-guide', title: '첫 화면 — 검색 가이드에서 옴', route: `/start?q=${encodeURIComponent('읽씹 하루째인데 다시 선톡해도 될까? 뭐라고 보내지?')}`, state: { user: null } },
  { name: 'start-again', title: '첫 화면 — 쓰던 사람이 링크로 다시 엶', route: `/start?q=${encodeURIComponent('읽씹 하루째인데 다시 선톡해도 될까?')}`, state: { ...MEMBER, ...NAMED, ...threeRooms }, steps: [{ tap: '답장·조언 받기' }] },
  { name: 'start-consent', title: '첫 화면 — 약관 동의 창', route: '/start', state: { user: null, termsAgreedAt: null }, steps: [{ tap: '대화 캡처 올리기' }] },
  { name: 'ai-consent', title: 'AI 분석 동의', route: '/crush/minsu', state: { ...emptyRoom(TALK), aiConsent: null, aiConsentProvider: null, aiConsentAt: null }, steps: [...ask(TALK.question), { see: '대화 내용을 AI로' }] },
  { name: 'signup', title: '가입 화면', route: '/signup' },

  // ── 대화방 ────────────────────────────────
  { name: 'chat-empty', title: '대화방 — 빈 방', route: '/crush/minsu', state: emptyRoom(TALK) },
  { name: 'chat-waiting', title: '대화방 — 분석 중', route: '/crush/minsu', state: emptyRoom(TALK), coach: 'waiting', steps: ask(TALK.question) },
  { name: 'chat-error', title: '대화방 — 코칭 실패', route: '/crush/minsu', state: emptyRoom(TALK), coach: 'error', steps: [...ask(TALK.question), { see: '다시 시도' }] },
  { name: 'chat-capture', title: '대화방 — 올린 캡처', route: '/crush/minsu', state: { ...MEMBER, ...answered(TALK) }, scroll: '2026년 12월 23일' },
  { name: 'chat-first', title: '대화방 — 비회원 첫 답', route: '/crush/minsu', state: { ...answered(TALK), ...USED } },
  { name: 'chat-first-card', title: '대화방 — 비회원 첫 답 뒤 가입 카드', route: '/crush/minsu', state: { ...answered(TALK), ...USED }, scroll: '답장 어땠어요' },
  { name: 'chat-locked', title: '대화방 — 회원 잠금 미리보기', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...locked(TALK) } },
  { name: 'chat-locked-guest', title: '대화방 — 비회원 잠금 미리보기', route: '/crush/minsu', state: { ...OUT, ...locked(TALK) } },
  { name: 'chat-locked-free', title: '대화방 — 잠긴 답, 막 가입해 무료가 생김', route: '/crush/minsu', state: { ...locked(TALK), ...JUST_JOINED } },
  { name: 'chat-locked-all', title: '대화방 — 그날 두 번째 잠긴 답 (답장 모두 잠김)', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...SALE_REST, ...locked(TALK, TALK.second, TALK.question, 'all') } },
  { name: 'chat-first-live', title: '대화방 — 첫 결과가 막 도착한 순간', route: '/crush/minsu', state: emptyRoom(TALK), steps: [...ask(TALK.question), { see: '그 드라마 마지막 화 봤어' }] },
  { name: 'chat-auto-sheet', title: '대화방 — 잠긴 답에서 저절로 올라온 결제 시트', route: '/crush/minsu', state: { ...MEMBER, ...USED, ...SALE_REST, ...answered(TALK, now - 4 * HOUR) }, steps: [...ask(TALK.question), { see: '지금 열기' }] },
  { name: 'chat-draft', title: '대화방 — 홈에서 채워 준 글', route: `/crush/minsu?compose=1&draft=${encodeURIComponent('답장을 보냈는데 아직 답이 없어. 기다릴까, 한마디 더 할까?')}`, state: { ...MEMBER, ...answered(TALK, now - 4 * HOUR) }, steps: [{ wait: 800 }] },
  { name: 'chat-locked-advice', title: '대화방 — 회원 잠긴 조언형 답', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...SALE_REST, ...locked(TALK, ADVICE, '크리스마스에 고백해도 될까?') } },
  { name: 'chat-out', title: '대화방 — 회원 무료 소진 (열린 답)', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...SALE_REST, ...answered(TALK, now - 4 * HOUR) } },
  { name: 'chat-opened', title: '대화방 — 잠긴 답을 무료 1회로 연 뒤', route: '/crush/minsu', state: { ...locked(TALK), ...JUST_JOINED }, steps: [{ tap: '무료 1회로 열기' }, { wait: 1600 }] },
  { name: 'chat-bought', title: '대화방 — 특가로 사서 잠긴 답이 열린 뒤', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...SALE_ON, ...locked(TALK) }, steps: [{ tap: '추천 답장 열기' }, { see: '지금 열기' }, { tap: '지금 열기' }, { see: '그 드라마 마지막 화 봤어' }, { wait: 2500 }] },
  { name: 'chat-stopped', title: '대화방 — AI 답이 멈춘 동안의 잠긴 답', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...locked(TALK), ...STOPPED } },
  { name: 'chat-signals', title: '대화방 — 관심 신호를 펼침', route: '/crush/minsu', state: { ...MEMBER, ...answered(TALK) }, steps: [{ tap: '근거 보기' }] },
  { name: 'chat-welcome', title: '대화방 — 막 가입한 사람', route: '/crush/minsu', state: { ...answered(TALK), ...JUST_JOINED }, scroll: '무료 3회가 생겼어요' },
  { name: 'chat-stranger', title: '대화방 — 이름 없는 상대 첫 답', route: '/crush/minsu', state: { ...answered(stranger), ...USED } },
  { name: 'chat-who', title: '대화방 — 누구랑 한 대화예요?', route: '/crush/minsu', state: { ...MEMBER, ...answered(stranger) }, scroll: '누구랑 한 대화예요' },
  { name: 'chat-who-picked', title: '대화방 — 관계를 고른 뒤', route: '/crush/minsu', state: { ...MEMBER, ...answered(stranger) }, steps: [{ tap: '소개팅' }], scroll: '누구랑 한 대화예요' },
  { name: 'chat-refused', title: '대화방 — 상대가 거절한 대화', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...locked(TALK, REFUSED, '한 번만 더 만나자고 해 볼까?') } },
  { name: 'chat-unreadable', title: '대화방 — 못 읽은 캡처', route: '/crush/minsu', state: { ...MEMBER, ...room(TALK.crush, [{ id: 'u1', role: 'user', createdAt: now - 50_000, imageUri: TALK.image, tone: 'natural' }, { id: 'c1', role: 'coach', createdAt: now - 30_000, analysis: UNREADABLE }]) } },
  { name: 'chat-reading', title: '대화방 — 캡처 읽는 중', route: '/crush/minsu', state: { ...MEMBER, ...room(TALK.crush, [{ id: 'u1', role: 'user', createdAt: now - 50_000, imageUri: TALK.image, tone: 'natural' }, { id: 'c1', role: 'coach', createdAt: now - 30_000, error: '답이 오지 않았어요.' }]) }, coach: 'waiting', steps: [{ tap: '다시 시도' }, { wait: 3000 }] },
  { name: 'chat-old', title: '대화방 — 신호가 없는 예전 답', route: '/crush/minsu', state: { ...MEMBER, ...room(TALK.crush, [{ id: 'u1', role: 'user', createdAt: now - DAY, text: TALK.question }, { id: 'c1', role: 'coach', createdAt: now - DAY, analysis: { ...TALK.first, signals: undefined, readable: undefined, refusal: undefined, lastTurn: undefined } }]) } },
  { name: 'chat-long-name', title: '대화방 — 열 글자 이름', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...locked({ ...TALK, crush: { ...TALK.crush, name: '소개팅에서만난민수씨' } }) } },
  { name: 'chat-secret', title: '대화방 — 비밀 상담 잠긴 답', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...locked({ ...TALK, crush: { ...TALK.crush, name: '비밀 상담', secret: true, memory: undefined } }) } },
  { name: 'chat-pass-ending', title: '대화방 — 이용권 끝나기 38분 전', route: '/crush/minsu', state: { ...MEMBER, ...USED, ...PASS_ENDING, ...answered(TALK) } },

  // ── 결제 시트 (막힌 순간) ───────────────────────
  // 앞의 셋은 실제 흐름 그대로 — 대화방의 잠긴 카드에서 올라온다. 나머지는 시트를 바로 연다
  { name: 'unlock-member', title: '결제 시트 — 회원 특가', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...SALE_ON, ...locked(TALK) }, steps: [{ tap: '추천 답장 열기' }, { see: '지금 열기' }] },
  { name: 'unlock-guest', title: '결제 시트 — 비회원', route: '/crush/minsu', state: { ...OUT, ...locked(TALK) }, steps: [{ tap: '무료로 열기' }, { see: '무료로 열 수 있어요' }] },
  { name: 'unlock-blocked', title: '결제 시트 — 새 질문이 막힘', route: '/crush/minsu', state: { ...MEMBER, ...OUT, ...SALE_REST, ...answered(TALK, now - 4 * HOUR) }, steps: [...ask('오늘 밤에 전화해도 될까?'), { see: '바로 이어 하기' }] },
  { name: 'unlock-capture', title: '결제 시트 — 캡처가 막힘, 특가', route: SHEET, state: { ...BLOCKED_CAPTURE, ...SALE_ON } },
  { name: 'unlock-regular', title: '결제 시트 — 회원 정가', route: SHEET, state: BLOCKED },
  { name: 'unlock-week', title: '결제 시트 — 7일 이용권 고름', route: SHEET, state: BLOCKED, steps: [{ tap: '7일 무제한' }] },
  { name: 'unlock-one', title: '결제 시트 — 하루 이용권만 있음', route: SHEET, state: BLOCKED, store: { only: ['day', 'year'] } },
  { name: 'unlock-guest-buy', title: '결제 시트 — 비회원, 가입 없이', route: SHEET, state: { ...OUT, ...locked(TALK) }, steps: [{ tap: '하루 무제한' }] },
  { name: 'unlock-guest-blocked', title: '결제 시트 — 비회원, 보여 줄 답 없음', route: '/unlock?reason=quota', state: OUT },
  { name: 'unlock-report', title: '결제 시트 — 속마음 결과서', route: '/unlock?reason=report&crushId=minsu', state: { ...MEMBER, ...OUT, ...withReport(TALK, DEEP) } },
  { name: 'unlock-long-name', title: '결제 시트 — 긴 이름·긴 통화', route: SHEET, state: { ...BLOCKED_CAPTURE, ...named('소개팅에서만난서준') }, store: { currency: 'idr' } },
  { name: 'unlock-no-name', title: '결제 시트 — 이름 모름', route: SHEET, state: { ...BLOCKED_CAPTURE, ...named('상대') } },
  { name: 'unlock-stopped', title: '결제 시트 — AI 답이 멈춤', route: SHEET, state: { ...BLOCKED, ...STOPPED } },
  { name: 'unlock-loading', title: '결제 시트 — 상품 불러오는 중', route: SHEET, state: BLOCKED, store: { products: 'loading' } },
  { name: 'unlock-offline', title: '결제 시트 — 스토어에 닿지 못함', route: SHEET, state: BLOCKED, store: { products: 'error' }, steps: [{ wait: 5200 }] },
  { name: 'unlock-cancelled', title: '결제 시트 — 결제창을 닫고 돌아옴', route: SHEET, state: BLOCKED, store: { purchase: 'cancelled' }, steps: [{ tap: '지금 열기' }, { see: '카드가 없어도' }] },
  { name: 'unlock-failed', title: '결제 시트 — 이 상품만 열리지 않음', route: SHEET, state: BLOCKED, store: { purchase: 'missing' }, steps: [{ tap: '지금 열기' }, { see: '다른 이용권은 살 수 있어요' }] },
  { name: 'unlock-advice', title: '결제 시트 — 답장이 없는 답', route: SHEET, state: { ...BLOCKED, ...locked(TALK, ADVICE) } },
  { name: 'unlock-fresh', title: '결제 시트 — 「다른 답장」으로 받은 답', route: SHEET.replace('unlock&', 'regenerate&'), state: { ...BLOCKED, ...locked(TALK, TALK.second, '🔄 다른 답장 더 보기') } },
  { name: 'unlock-done', title: '결제 시트 — 열었어요 (1.2초 뒤 저절로 닫힘)', route: SHEET, state: BLOCKED, steps: [{ tap: '지금 열기' }, { see: '답장을 열었어요' }, { wait: 450 }], quick: true },
  { name: 'unlock-pending', title: '결제 시트 — 결제 승인 대기', route: SHEET, state: BLOCKED, store: { purchase: 'pending' }, steps: [{ tap: '지금 열기' }, { see: '승인을 기다리고' }] },
  { name: 'unlock-waiting', title: '결제 시트 — 승인을 기다리는 중에 다시 엶', route: SHEET, state: { ...BLOCKED, pendingPurchase: { plan: 'day', price: '2,900원', regular: '3,900원', at: now - 15 * MIN } } },
  { name: 'unlock-paying', title: '결제 시트 — 결제창이 떠 있는 동안', route: SHEET, state: BLOCKED, store: { purchase: 'waiting' }, steps: [{ tap: '지금 열기' }] },

  // ── 결제 화면 ──────────────────────────────
  { name: 'paywall-first', title: '결제 — 무료를 아직 안 쓴 사람', route: '/paywall?reason=my' },
  { name: 'paywall-guest', title: '결제 — 비회원, 다른 이용권 펼침', route: '/paywall?reason=quota&more=1', state: OUT },
  { name: 'paywall-member', title: '결제 — 회원 정가', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST } },
  { name: 'paywall-sale', title: '결제 — 회원 특가 진행 중', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_ON } },
  { name: 'paywall-year', title: '결제 — 회원, 1년권 고름', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, steps: [{ tap: '다른 이용권 보기' }, { tap: '1년 무제한' }] },
  { name: 'paywall-one', title: '결제 — 7일권·결과서가 아직 없는 스토어', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, store: { only: ['day', 'year'] }, platform: 'ios' },
  { name: 'paywall-day-failed', title: '결제 — 하루 이용권이 안 열려 1년권을 대신 폄', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, store: { only: ['day', 'year'], purchase: 'missing' }, steps: [{ tap: '하루 무제한 시작하기' }, { see: '다른 이용권은 살 수 있어요' }] },
  { name: 'paywall-waiting', title: '결제 — 승인을 기다리는 중에 다시 엶', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST, pendingPurchase: { plan: 'day', price: '3,900원', regular: null, at: now - 15 * MIN } } },
  { name: 'paywall-pass', title: '결제 — 비회원, 하루 이용권 쓰는 중', route: '/paywall?reason=my', state: { ...USED, wallet: { passUntil: now + 9 * HOUR, credits: 0, granted: [] } } },
  { name: 'paywall-renew', title: '결제 — 하루 이용권 곧 끝남', route: '/paywall?reason=renew', state: { ...MEMBER, ...USED, ...PASS_ENDING } },
  { name: 'paywall-active', title: '결제 — 1년권 이용 중', route: '/paywall?reason=my', state: { ...MEMBER, premium: { plan: 'year', productId: PRODUCT_IDS.year, expiresAt: now + 300 * DAY, verifiedAt: now } } },
  { name: 'paywall-stopped', title: '결제 — AI 답이 멈춤', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST, ...STOPPED } },
  { name: 'paywall-loading', title: '결제 — 상품 불러오는 중', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT }, store: { products: 'loading' } },
  // 저절로 두 번(1.5초·3초 뒤) 다시 묻는 동안은 모양이 바뀐다 — 그 뒤를 찍는다
  { name: 'paywall-offline', title: '결제 — 스토어에 닿지 못함', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, store: { products: 'error' }, steps: [{ wait: 5200 }] },
  { name: 'paywall-old-store', title: '결제 — 스토어 앱이 오래됨', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, store: { products: 'error', responseCode: -2 }, steps: [{ wait: 5200 }], platform: 'android' },
  { name: 'paywall-paying', title: '결제 — 결제창이 떠 있는 동안', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, store: { purchase: 'waiting' }, steps: [{ tap: '하루 무제한 시작하기' }] },
  { name: 'paywall-done', title: '결제 — 결제 완료', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, steps: [{ tap: '7일 무제한' }, { tap: '7일 무제한 시작하기' }, { see: '7일 무제한 시작!' }, { wait: 2500 }] },
  { name: 'paywall-report-done', title: '결제 — 결과서 1건을 사 둠', route: '/paywall?reason=my&more=1', state: { ...MEMBER, ...OUT, ...SALE_REST }, steps: [{ tap: '속마음 결과서' }, { tap: '결과서 받기' }, { see: '넣어 뒀어요' }, { wait: 2500 }] },
  { name: 'paywall-failed', title: '결제 — 결제 오류', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, store: { purchase: 'error' }, steps: [{ tap: '하루 무제한 시작하기' }, { see: '결제를 완료하지 못했어요' }] },
  { name: 'coupon', title: '쿠폰 코드', route: '/coupon', state: MEMBER, platform: 'android' },

  // ── 홈·탐색·마이 ───────────────────────────
  { name: 'home-new', title: '홈 — 처음 (비회원 무료 1회)', route: '/' },
  { name: 'home', title: '홈 — 세 사람과 상담 중', route: '/', state: { ...MEMBER, ...NAMED, ...threeRooms } },
  { name: 'home-return', title: '홈 — 코칭받고 3시간 뒤 다시 옴', route: '/', state: { ...MEMBER, ...NAMED, ...cameBack(TALK) } },
  { name: 'home-return-hidden', title: '홈 — 다시 옴, 미리보기 숨김·비회원 무료 소진', route: '/', state: { ...OUT, ...cameBack(TALK), hidePreviews: true } },
  { name: 'crush-new', title: '새 채팅방', route: '/crush/new' },
  { name: 'home-who', title: '홈 — 누구와의 대화예요?', route: '/', state: { ...MEMBER, ...NAMED, ...threeRooms }, steps: [{ tap: '캡처 없이 상황만 적기' }] },
  { name: 'home-update', title: '홈 — 새 버전 안내', route: '/', state: { ...MEMBER, ...NAMED, ...threeRooms, appUpdate: { latest: '1.7.0', required: false, notes: ['답장이 더 짧고 자연스러워졌어요', '대화방이 더 빨리 열려요'] } }, steps: [{ see: '새로워진' }] },
  { name: 'profile-quick', title: '가입 직후 — 나를 알려 주세요', route: '/', state: { ...MEMBER, ...threeRooms, profileAskedAt: null }, steps: [{ see: '나에게 꼭 맞는 코칭을' }] },
  { name: 'explore', title: '탐색', route: '/tips', state: { ...MEMBER, ...threeRooms } },
  { name: 'my-guest', title: '마이 — 비회원 무료 소진', route: '/my', state: { ...OUT, ...answered(TALK) } },
  { name: 'my-member', title: '마이 — 회원', route: '/my', state: { ...MEMBER, ...NAMED, ...threeRooms } },
  { name: 'my-pass', title: '마이 — 하루 이용권 이용 중', route: '/my', state: { ...MEMBER, ...NAMED, ...threeRooms, ...PASS_ENDING } },
  { name: 'my-report', title: '마이 — 산 결과서가 남음', route: '/my', state: { ...MEMBER, ...NAMED, ...threeRooms, ...USED, wallet: { passUntil: 0, credits: 0, reports: 1, granted: [] } } },
  { name: 'my-week', title: '마이 — 7일 이용권 이용 중, 결과서 1건', route: '/my', state: { ...MEMBER, ...NAMED, ...threeRooms, wallet: { passUntil: now + 6 * DAY, credits: 0, reports: 1, granted: [] } } },
  { name: 'account', title: '이용권·계정', route: '/settings/account', state: { ...MEMBER, ...NAMED } },

  // ── 속마음·보고서 ──────────────────────────
  { name: 'mind', title: '속마음 풀이', route: '/mind?history=0', state: { ...MEMBER, mindHistory: [{ situation: '읽고 3시간째 답이 없어요. 관심이 식은 걸까요?', perspective: 'male', reading: MIND, at: now - HOUR }] } },
  { name: 'mind-out', title: '속마음 풀이 — 무료 소진', route: `/mind?perspective=male&situation=${encodeURIComponent('읽고 3시간째 답이 없어요. 관심이 식은 걸까요?')}`, state: { ...MEMBER, ...OUT, ...SALE_REST }, steps: [{ tap: '닫기' }] },

  // ── 속마음 결과서 — 만들기 전 → 쓰는 중 → 잠김 → 열림 ───────
  { name: 'deep-card', title: '대화방 — 속마음 결과서 카드', route: '/crush/minsu', state: { ...MEMBER, ...NAMED, ...answered(TALK) }, scroll: '나를 어떻게 볼까' },
  { name: 'deep-card-made', title: '대화방 — 만들어 둔 결과서 카드', route: '/crush/minsu', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP) }, scroll: '나를 어떻게 볼까' },
  { name: 'deep-card-read', title: '대화방 — 이미 읽은 결과서', route: '/crush/minsu', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true) }, scroll: '속마음 결과서 ·' },
  { name: 'deep-intro', title: '결과서 — 만들기 전', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...twoTalks(TALK) } },
  { name: 'deep-empty', title: '결과서 — 읽을 대화가 없음', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...emptyRoom(TALK) } },
  { name: 'deep-making', title: '결과서 — 쓰는 중', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...twoTalks(TALK) }, coach: 'waiting', steps: [{ tap: '결과서 만들기' }, { wait: 14_500 }] },
  { name: 'deep-failed', title: '결과서 — 만들지 못함', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...twoTalks(TALK) }, coach: 'error', steps: [{ tap: '결과서 만들기' }, { see: '돈도 횟수도' }] },
  { name: 'deep-locked', title: '결과서 — 잠김', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP) } },
  { name: 'deep-locked-mind', title: '결과서 — 잠김, 마음부터', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP) }, scroll: '지금 그 사람 마음' },
  { name: 'deep-locked-owned', title: '결과서 — 가진 결과서로 열기', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP), wallet: { passUntil: 0, credits: 0, reports: 1, granted: [] } } },
  { name: 'deep-locked-new', title: '결과서 — 잠김, 새 대화가 생김', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, false, now - HOUR) } },
  { name: 'deep-locked-stopped', title: '결과서 — 잠김, AI 답이 멈춘 동안', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP), ...STOPPED } },
  { name: 'deep-locked-refused', title: '결과서 — 잠긴 뒤에 상대가 거절함', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(refused(TALK), DEEP, false, now - HOUR) } },
  { name: 'deep-intro-refused', title: '결과서 — 만들기 전, 상대가 거절한 대화', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...twoTalks(refused(TALK)) } },
  { name: 'deep-bought', title: '결과서 — 결제 시트에서 사고 돌아옴', route: '/crush/minsu/report', state: { ...MEMBER, ...OUT, ...NAMED, ...withReport(TALK, DEEP) }, steps: [{ tap: '전체 보기' }, { tap: '지금 열기' }, { see: '그럼 같이 가면 되겠다' }] },
  { name: 'deep-open', title: '결과서 — 열림', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true) } },
  { name: 'deep-open-change', title: '결과서 — 열림, 달라진 것', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true) }, scroll: '처음과 지금, 달라진 것' },
  { name: 'deep-open-mind', title: '결과서 — 열림, 마음', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true) }, scroll: '지금 그 사람 마음' },
  { name: 'deep-open-texts', title: '결과서 — 열림, 보낼 말', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true) }, scroll: '지금 보낼 말' },
  { name: 'deep-open-plan', title: '결과서 — 열림, 하지 말 것·2주', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true) }, scroll: '하지 말 것' },
  { name: 'deep-open-new', title: '결과서 — 열림, 새 대화가 생김', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP, true, now - HOUR) }, scroll: '이어서 물어보기' },
  { name: 'deep-refused', title: '결과서 — 거절', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...withReport(TALK, DEEP_REFUSED, true) } },
  { name: 'deep-legacy', title: '예전 보고서만 — 결과서가 없는 스토어', route: '/crush/minsu/report', state: { ...MEMBER, ...NAMED, ...answered(TALK), crushes: { minsu: { ...TALK.crush, report: { data: REPORT, at: now - HOUR, basedOn: 1 } } } }, store: { only: ['day', 'year'] } },

  // ── 영어 ──────────────────────────────────
  { name: 'en-start', title: '영어 첫 화면', route: '/start', state: { user: null }, lang: 'en' },
  { name: 'en-start-write', title: '영어 첫 화면 — 캡처 없이 적기', route: '/start', state: { user: null }, steps: [{ tap: 'Ask without a screenshot' }], lang: 'en' },
  { name: 'en-home', title: '영어 홈', route: '/', state: answered(TALK_EN, now - 5 * MIN), lang: 'en' },
  { name: 'en-home-return', title: '영어 홈 — 3시간 뒤 다시 옴', route: '/', state: cameBack(TALK_EN), lang: 'en' },
  { name: 'en-chat-locked', title: '영어 대화방 — 잠금 미리보기', route: '/crush/alex', state: { ...MEMBER, ...OUT, ...locked(TALK_EN) }, lang: 'en' },
  { name: 'en-chat-locked-guest', title: '영어 대화방 — 비회원 잠금 미리보기', route: '/crush/alex', state: { ...OUT, ...locked(TALK_EN) }, lang: 'en' },
  { name: 'en-chat-first', title: '영어 대화방 — 비회원 첫 답', route: '/crush/alex', state: { ...answered(TALK_EN), ...USED }, lang: 'en' },
  { name: 'en-chat-first-live', title: '영어 대화방 — 첫 결과가 막 도착한 순간', route: '/crush/alex', state: emptyRoom(TALK_EN), lang: 'en', steps: [{ type: TALK_EN.question }, { tap: 'Send to coach' }, { see: 'Ask a friend to pick' }] },
  { name: 'en-chat-out', title: '영어 대화방 — 회원 무료 소진', route: '/crush/alex', state: { ...MEMBER, ...OUT, ...SALE_REST, ...answered(TALK_EN, now - 4 * HOUR) }, lang: 'en' },
  { name: 'en-chat-who', title: '영어 대화방 — 누구랑 한 대화예요?', route: '/crush/minsu', state: { ...MEMBER, ...answered({ ...stranger, first: TALK_EN.first }) }, lang: 'en', scroll: 'Who’s this chat with' },
  { name: 'en-my-week', title: '영어 마이 — 7일 이용권 이용 중, 결과서 1건', route: '/my', state: { ...MEMBER, ...answered(TALK_EN), wallet: { passUntil: now + 6 * DAY, credits: 0, reports: 1, granted: [] } }, lang: 'en' },
  { name: 'en-unlock-member', title: '영어 결제 시트 — 회원 특가', route: SHEET_EN, state: { ...MEMBER, ...OUT, ...SALE_ON, ...locked(TALK_EN) }, lang: 'en' },
  { name: 'en-unlock-capture', title: '영어 결제 시트 — 캡처가 막힘', route: SHEET_EN, state: { ...MEMBER, ...OUT, ...SALE_REST, ...locked(TALK_EN, TALK_EN.second, null) }, lang: 'en' },
  { name: 'en-unlock-guest', title: '영어 결제 시트 — 비회원', route: SHEET_EN, state: { ...OUT, ...locked(TALK_EN) }, lang: 'en' },
  { name: 'en-unlock-long', title: '영어 결제 시트 — 긴 이름·긴 통화', route: SHEET_EN, state: { ...MEMBER, ...OUT, ...SALE_REST, ...locked(TALK_EN, TALK_EN.second, null), crushes: { alex: { ...TALK_EN.crush, name: 'Maximilian from work' } } }, store: { currency: 'idr' }, lang: 'en' },
  { name: 'en-unlock-report', title: '영어 결제 시트 — 속마음 결과서', route: '/unlock?reason=report&crushId=alex', state: { ...MEMBER, ...OUT, ...withReport(TALK_EN, DEEP_EN) }, lang: 'en' },
  { name: 'en-deep-card', title: '영어 대화방 — 속마음 결과서 카드', route: '/crush/alex', state: { ...MEMBER, ...answered(TALK_EN) }, lang: 'en', scroll: 'really see you' },
  { name: 'en-deep-intro', title: '영어 결과서 — 만들기 전', route: '/crush/alex/report', state: { ...MEMBER, ...twoTalks(TALK_EN) }, lang: 'en' },
  { name: 'en-deep-locked', title: '영어 결과서 — 잠김', route: '/crush/alex/report', state: { ...MEMBER, ...withReport(TALK_EN, DEEP_EN) }, lang: 'en' },
  { name: 'en-deep-locked-stopped', title: '영어 결과서 — 잠김, AI 답이 멈춘 동안', route: '/crush/alex/report', state: { ...MEMBER, ...withReport(TALK_EN, DEEP_EN), ...STOPPED }, lang: 'en' },
  { name: 'en-deep-locked-refused', title: '영어 결과서 — 잠긴 뒤에 상대가 거절함', route: '/crush/alex/report', state: { ...MEMBER, ...withReport(refused(TALK_EN), DEEP_EN, false, now - HOUR) }, lang: 'en' },
  { name: 'en-deep-intro-refused', title: '영어 결과서 — 만들기 전, 상대가 거절한 대화', route: '/crush/alex/report', state: { ...MEMBER, ...twoTalks(refused(TALK_EN)) }, lang: 'en' },
  { name: 'en-deep-open', title: '영어 결과서 — 열림', route: '/crush/alex/report', state: { ...MEMBER, ...withReport(TALK_EN, DEEP_EN, true) }, lang: 'en' },
  { name: 'en-deep-open-texts', title: '영어 결과서 — 열림, 보낼 말', route: '/crush/alex/report', state: { ...MEMBER, ...withReport(TALK_EN, DEEP_EN, true) }, lang: 'en', scroll: 'texts to send' },
  { name: 'en-unlock-cancelled', title: '영어 결제 시트 — 결제창을 닫고 돌아옴', route: SHEET_EN, state: { ...MEMBER, ...OUT, ...SALE_REST, ...locked(TALK_EN) }, store: { purchase: 'cancelled' }, steps: [{ tap: 'Unlock now' }, { wait: 900 }], lang: 'en' },
  { name: 'en-paywall-guest', title: '영어 결제 — 비회원, 다른 이용권 펼침', route: '/paywall?reason=quota&more=1', state: OUT, lang: 'en' },
  // ── 스토어 소개 그림 재료 — 무료·결제 안내가 없는 회원 화면 ───────
  { name: 'store-replies', title: '스토어 — 답장 세 장', route: '/crush/minsu', state: { ...MEMBER, ...answered(TALK) }, scroll: '이번 주 금요일은 어때' },
  { name: 'store-text', title: '스토어 — 글로 물은 답', route: '/crush/minsu', state: { ...MEMBER, ...asked(TALK) } },
  { name: 'en-store-replies', title: '영어 스토어 — 답장 세 장', route: '/crush/alex', state: { ...MEMBER, ...answered(TALK_EN) }, lang: 'en', scroll: 'How about this Friday then' },
  { name: 'en-store-signals', title: '영어 스토어 — 관심 신호를 펼침', route: '/crush/alex', state: { ...MEMBER, ...answered(TALK_EN) }, lang: 'en', steps: [{ tap: 'see why' }] },
  { name: 'en-store-explore', title: '영어 스토어 — 탐색', route: '/tips', state: { ...MEMBER, ...answered(TALK_EN) }, lang: 'en' },
  { name: 'en-store-mind', title: '영어 스토어 — 속마음 풀이', route: '/mind?history=0', state: { ...MEMBER, mindHistory: [{ situation: 'They read my text 3 hours ago and still no reply. Are they losing interest?', perspective: 'male', reading: MIND_EN, at: now - HOUR }] }, lang: 'en' },
  { name: 'en-store-text', title: '영어 스토어 — 글로 물은 답', route: '/crush/alex', state: { ...MEMBER, ...asked(TALK_EN) }, lang: 'en' },
  { name: 'en-paywall-member', title: '영어 결제 — 회원 정가', route: '/paywall?reason=my', state: { ...MEMBER, ...OUT, ...SALE_REST }, lang: 'en' },
];

/** 이미 있는 장면을 어두운 화면으로 한 번 더 */
const dark = (name: string): LabScenario => {
  const base = LIST.find((s) => s.name === name);
  if (!base) throw new Error(`없는 장면: ${name}`);
  return { ...base, name: `dark-${name}`, title: `다크 ${base.title}`, scheme: 'dark' };
};

export const SCENARIOS: LabScenario[] = [...LIST, ...['start', 'start-write', 'home', 'home-return', 'chat-first', 'chat-locked', 'chat-locked-guest', 'chat-reading', 'unlock-member', 'unlock-guest', 'unlock-report', 'paywall-member', 'deep-card', 'deep-locked', 'deep-open', 'paywall-guest', 'paywall-sale'].map(dark)];
