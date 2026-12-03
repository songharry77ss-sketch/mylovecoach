// 한국어 스토어 원본 화면용 기기 상태 — 사용자 민준, 상대 수연(썸, 성수 카페 얘기를 기억) · 하은(소개팅 다음 날)
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };

export const user = (now) => ({
  name: '민준',
  gender: 'male',
  age: 27,
  style: ['다정한'],
  defaultTone: 'natural',
  about: '회사원, 주말엔 러닝하고 카페 다니는 걸 좋아해요',
  goal: '자연스럽게 데이트 약속 잡기',
  emoji: 'on',
  createdAt: now - 20 * DAY,
});

export function crushes(now) {
  const suyeon = {
    id: 'suyeon',
    name: '수연',
    gender: 'female',
    age: 26,
    mbti: 'ISFJ',
    relationship: 'talking',
    style: [],
    notes: '',
    createdAt: now - 12 * DAY,
    updatedAt: now - 3 * MIN,
    lastMessageAt: now - 3 * MIN,
    lastTemperature: 'warm',
    lastInterestScore: 61,
    heat: 26,
    heatLog: [
      { at: now - 11 * DAY, value: 8, delta: 8 },
      { at: now - 7 * DAY, value: 17, delta: 9 },
      { at: now - 3 * DAY, value: 26, delta: 9 },
    ],
    memory: {
      facts: [
        `첫 만남은 친구 생일 모임 (${md(now - 12 * DAY)})`,
        '수연은 주말마다 필라테스를 다님',
        '수연이 「다음에 성수 카페 같이 가자」고 말함',
        '수연은 단 디저트보다 커피를 더 좋아함',
        `내가 「토요일 오후에 시간 돼?」라고 물어봄 (${md(now - 1 * DAY)})`,
      ],
      at: now - 1 * DAY,
    },
  };
  const haeun = {
    id: 'haeun',
    name: '하은',
    gender: 'female',
    relationship: 'blind_date',
    style: [],
    notes: '',
    createdAt: now - 6 * DAY,
    updatedAt: now - 1 * DAY,
    lastMessageAt: now - 1 * DAY,
    lastTemperature: 'warm',
    lastInterestScore: 70,
    heat: 38,
    heatLog: [
      { at: now - 6 * DAY, value: 31, delta: 31 },
      { at: now - 1 * DAY, value: 38, delta: 7 },
    ],
  };
  const jimin = {
    id: 'jimin',
    name: '지민',
    gender: 'female',
    relationship: 'talking',
    style: [],
    notes: '',
    createdAt: now - 3 * DAY,
    updatedAt: now - 3 * DAY,
    lastMessageAt: now - 3 * DAY,
    lastTemperature: 'neutral',
    lastInterestScore: 52,
    heat: 21,
    heatLog: [{ at: now - 3 * DAY, value: 21, delta: 21 }],
  };
  return { suyeon, haeun, jimin };
}

export function messages(now) {
  return {
    haeun: [{ id: 'h1', crushId: 'haeun', role: 'user', createdAt: now - 1 * DAY - MIN, text: '소개팅 다음 날, 먼저 연락해도 될까요?', tone: 'natural' }],
    jimin: [{ id: 'm1', crushId: 'jimin', role: 'user', createdAt: now - 3 * DAY - MIN, text: '읽고 하루째 답이 없는데 한 번 더 보내도 될까요?', tone: 'natural' }],
  };
}

/** 채팅방에서 코치에게 보낼 글 */
export const ASK = '수연이 「이번 주말에 뭐 해?」라고 먼저 물어봤어. 뭐라고 답하지?';
