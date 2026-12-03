// 영어판 스토어 원본 화면용 기기 상태 — 데모 상대 Emma (내가 토요일 데이트를 신청했더니 "haha maybe 👀") · en-1.5 와 같은 데이터
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const md = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function crushes(now) {
  const emma = {
    id: 'emma',
    name: 'Emma',
    gender: 'female',
    age: 25,
    mbti: 'ENFP',
    relationship: 'talking',
    style: [],
    notes: '',
    createdAt: now - 9 * DAY,
    updatedAt: now - 3 * MIN,
    lastMessageAt: now - 3 * MIN,
    lastTemperature: 'warm',
    lastInterestScore: 61,
    heat: 29,
    heatLog: [
      { at: now - 8 * DAY, value: 9, delta: 9 },
      { at: now - 5 * DAY, value: 21, delta: 12 },
      { at: now - 2 * DAY, value: 29, delta: 8 },
    ],
    memory: {
      facts: [
        'Emma loves taco spots and live music',
        `First hangout: an art exhibit downtown (${md(now - 8 * DAY)})`,
        'Emma said "we should get tacos sometime"',
        `I asked "free Saturday afternoon?" (${md(now - 1 * DAY)})`,
      ],
      at: now - 1 * DAY,
    },
  };
  const jordan = {
    id: 'jordan',
    name: 'Jordan',
    gender: 'female',
    relationship: 'blind_date',
    style: [],
    notes: '',
    createdAt: now - 6 * DAY,
    updatedAt: now - 2 * HOUR,
    lastMessageAt: now - 2 * HOUR,
    lastTemperature: 'warm',
    lastInterestScore: 70,
    heat: 38,
    heatLog: [
      { at: now - 6 * DAY, value: 31, delta: 31 },
      { at: now - 2 * HOUR, value: 38, delta: 7 },
    ],
  };
  const mia = {
    id: 'mia',
    name: 'Mia',
    gender: 'female',
    relationship: 'talking',
    style: [],
    notes: '',
    createdAt: now - 1 * HOUR,
    updatedAt: now - 1 * HOUR,
  };
  return { emma, jordan, mia };
}

export function messages(now) {
  return {
    jordan: [
      { id: 'j1', crushId: 'jordan', role: 'user', createdAt: now - 2 * HOUR - MIN, text: 'Day after our blind date — is it ok if I text first?', tone: 'natural' },
    ],
  };
}

/** 채팅방에서 코치에게 보낼 글 */
export const ASK = 'I asked her out for Saturday and she replied "haha maybe 👀". What do I say back?';
