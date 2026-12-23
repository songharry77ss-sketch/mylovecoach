/**
 * 화면 실험실에 채우는 예시 — 상대 이름·대화·결과는 모두 지어낸 것이다. 실제 이용자 자료를 넣지 않는다.
 * 길이는 운영 프롬프트가 정한 길이(요약 80자·답장 한 문장·설명 25자)에 맞춰, 실제 답이 왔을 때와 같은 줄 수가 나오게 한다.
 */
import { CoachAnalysisReadSchema, normalizeAnalysis, type CoachAnalysisRead } from '@/lib/coach-schema';
import { DeepReportSchema, normalizeDeepReport, type DeepReport, type DeepReportOutput } from '@/lib/deep-report';
import type { CoachAnalysis, Crush, CrushReport, MindReading } from '@/lib/types';

const now = Date.now();
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** 서버 응답을 앱이 읽을 때와 같은 검사·정리를 거친다 — 형식이 어긋난 예시는 여기서 바로 실패한다 */
const read = (raw: CoachAnalysisRead): CoachAnalysis => normalizeAnalysis(CoachAnalysisReadSchema.parse(raw));

/** 지어낸 대화 캡처 — 글자로 그린 그림(SVG)이라 그림 파일을 두지 않는다. 한 줄은 [내 말인지, 글, 시각] */
function capture(name: string, lines: readonly (readonly [mine: boolean, text: string, at: string])[]): string {
  const rows = lines.map(([mine, text, at], i) => {
    const y = 96 + i * 52;
    const width = Math.round(Array.from(text).reduce((sum, c) => sum + (/[가-힣]/.test(c) ? 14.5 : 8), 28));
    const x = mine ? 378 - width : 58;
    return [
      mine ? '' : `<rect x="12" y="${y}" width="36" height="36" rx="14" fill="#8FB3CF"/>`,
      `<rect x="${x}" y="${y}" width="${width}" height="38" rx="13" fill="${mine ? '#FEE500' : '#FFFFFF'}"/>`,
      `<text x="${x + 13}" y="${y + 25}" font-size="15.5" fill="#191919">${text}</text>`,
      `<text x="${mine ? x - 6 : x + width + 6}" y="${y + 35}" font-size="10" fill="#5B6B78" text-anchor="${mine ? 'end' : 'start'}">${at}</text>`,
    ].join('');
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="557" font-family="sans-serif"><rect width="390" height="557" fill="#BACEE0"/><text x="20" y="62" font-size="17" font-weight="600" fill="#191919">${name}</text>${rows.join('')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** 한 사람과의 대화 한 벌 — 캡처를 올려 받은 첫 답과, 글로 다시 물어 받은 두 번째 답 */
export interface Talk {
  crush: Crush;
  image: string;
  /** 나흘 전 캡처 — 결과서는 여러 날의 대화를 함께 읽는다 */
  before: string;
  first: CoachAnalysis;
  question: string;
  second: CoachAnalysis;
}

const minsu: Crush = {
  id: 'minsu',
  name: '민수',
  callName: '오빠',
  gender: 'male',
  mbti: 'ISTP',
  relationship: 'talking',
  style: [],
  notes: '',
  createdAt: now - 2 * DAY,
  updatedAt: now - MIN,
  lastMessageAt: now - MIN,
  lastTemperature: 'warm',
  heat: 17,
  heatLog: [
    { at: now - DAY, value: 8, delta: 8 },
    { at: now - MIN, value: 17, delta: 9 },
  ],
  memory: { facts: ['민수가 먼저 「밥은 먹었어?」라고 물어봄 (12/23)', '약속 얘기에 「다음에 보자」라고 두 번 답함 (12/23)'], at: now - MIN },
};

export const TALK: Talk = {
  crush: minsu,
  image: capture('민수오빠', [
    [false, '밥은 먹었어?', '오후 2:12'],
    [true, '응 먹었지 ㅎㅎ 오빠는?', '오후 2:15'],
    [false, '이제 먹으려고 ㅋㅋ 오늘 바빴어', '오후 2:21'],
    [true, '저번에 말한 파스타집 언제 가?', '오후 2:23'],
    [false, '아 맞다 다음에 보자 ㅎㅎ', '오후 2:40'],
    [true, '오빠 많이 바쁘구나…', '오후 2:41'],
    [false, '응 다음에 꼭 보자!', '오후 3:02'],
  ]),
  before: capture('민수오빠', [
    [false, '오늘 눈 온대 따뜻하게 입고 나가', '오전 9:10'],
    [true, '헐 진짜? 고마워 ㅎㅎ', '오전 9:12'],
    [false, '저번에 말한 파스타집 찾아봤어', '오후 8:31'],
    [true, '오 거기 봉골레 맛있대!', '오후 8:33'],
    [false, '그럼 같이 가면 되겠다 ㅋㅋ', '오후 8:34'],
    [true, '좋아 나 봉골레 먹을래', '오후 8:35'],
    [false, '난 크림 ㅎㅎ 벌써 배고프네', '오후 8:36'],
  ]),
  first: read({
    lastTurn: { who: 'them', quote: '응 다음에 꼭 보자!', waiting: '' },
    readable: true,
    signals: [
      { kind: 'good', quote: '밥은 먹었어?', why: '먼저 안부를 물었어요', weight: 2 },
      { kind: 'good', quote: '다음에 꼭 보자!', why: '만날 마음은 있다는 표시예요', weight: 2 },
      { kind: 'bad', quote: '아 맞다 다음에 보자 ㅎㅎ', why: '약속을 두 번 미뤘어요', weight: 2 },
    ],
    refusal: false,
    callName: '오빠',
    speechLevel: 'casual',
    summary: '관심은 있는데 약속은 미루는 중이에요. 날짜를 콕 집어 가볍게 던져 봐요.',
    temperature: 'warm',
    interestScore: 60,
    heatDelta: 9,
    insights: ['먼저 「밥은 먹었어?」라고 물었어요.', '약속 얘기에는 「다음에」라고 두 번 미뤘어요.'],
    replies: [
      { tone: 'natural', text: '오빠 그럼 이번 주 금요일은 어때? 저번에 말한 파스타집 예약할까 🍝', why: '미루던 약속에 날짜를 정해 줘요.', expectedReaction: '오 금요일 좋아 몇 시?', successRate: 74 },
      { tone: 'witty', text: '다음에가 금요일이라는 뜻이지? ㅋㅋ', why: '부담 없이 답을 끌어내요.', expectedReaction: 'ㅋㅋㅋ 들켰네', successRate: 69 },
      { tone: 'cool', text: '나 금요일 저녁은 비는데, 오빠 시간 되면 보자', why: '매달리지 않고 여지를 줘요.', expectedReaction: '금요일? 될 것 같아', successRate: 61 },
    ],
    nextStep: '금요일이 안 된다고 하면 다른 날을 먼저 말하는지 봐요.',
    warnings: ['오늘은 한 번만 보내고 기다려요.'],
  }),
  question: '3시간째 읽씹 중인데 한 번 더 보내도 돼?',
  second: read({
    lastTurn: { who: 'me', quote: '오빠 그럼 이번 주 금요일은 어때?', waiting: '3시간째 답이 없음' },
    readable: true,
    signals: [
      { kind: 'good', quote: '밥은 먹었어?', why: '낮까지는 먼저 말을 걸었어요', weight: 2 },
      { kind: 'bad', quote: '3시간째 읽씹', why: '약속 얘기에서 멈췄어요', weight: 1 },
    ],
    refusal: false,
    callName: '오빠',
    speechLevel: 'casual',
    summary: '3시간은 관심이 식었다기보다 답을 고르는 시간일 수 있어요. 재촉 대신 가벼운 새 화제를 던져요.',
    temperature: 'neutral',
    interestScore: 55,
    heatDelta: -2,
    insights: ['읽은 뒤 멈춘 곳이 약속 얘기예요.', '낮까지는 답이 10분 안에 왔어요.'],
    replies: [
      { tone: 'natural', text: '아 맞다 오빠 그 드라마 마지막 화 봤어? 나 방금 봤는데 소름 😳', why: '읽씹을 모른 척해요.', expectedReaction: '헐 나 아직 안 봄 스포 금지', successRate: 71 },
      { tone: 'witty', text: '바쁜 척하는 거 귀엽네 ㅋㅋ 살아 있으면 점 하나만 찍어 줘', why: '웃으면서 답을 불러요.', expectedReaction: '. ㅋㅋㅋㅋ 미안', successRate: 66 },
      { tone: 'cool', text: '오빠 바쁜가 보다. 나 이제 운동 가, 이따 봐', why: '여유 있어 보여요.', expectedReaction: '미안 회의였어 운동 잘해', successRate: 59 },
    ],
    nextStep: '오늘 안에 답이 없으면 내일 낮에 한 번만 더 말을 걸어요.',
    warnings: [],
  }),
};

export const TALK_EN: Talk = {
  crush: { ...minsu, id: 'alex', name: 'Alex', callName: undefined, memory: { facts: ['Alex asked "did you eat yet?" first (12/23)', 'Said "next time" twice about the pasta place (12/23)'], at: now - MIN } },
  image: capture('Alex', [
    [false, 'did you eat yet?', '2:12 PM'],
    [true, 'yep haha you?', '2:15 PM'],
    [false, 'about to lol today was crazy', '2:21 PM'],
    [true, 'when are we doing pasta?', '2:23 PM'],
    [false, 'oh right, next time haha', '2:40 PM'],
    [true, 'busy week huh…', '2:41 PM'],
    [false, 'yeah next time for sure!', '3:02 PM'],
  ]),
  before: capture('Alex', [
    [false, 'its gonna snow, bundle up', '9:10 AM'],
    [true, 'wait really? ty', '9:12 AM'],
    [false, 'looked up that pasta place', '8:31 PM'],
    [true, 'I heard the vongole is so good', '8:33 PM'],
    [false, 'then we should go together lol', '8:34 PM'],
    [true, 'yes im getting the vongole', '8:35 PM'],
    [false, 'cream for me. now im hungry', '8:36 PM'],
  ]),
  first: read({
    readable: true,
    signals: [
      { kind: 'good', quote: 'did you eat yet?', why: 'He checked in on you first', weight: 2 },
      { kind: 'good', quote: 'next time for sure!', why: 'He does want to meet', weight: 2 },
      { kind: 'bad', quote: 'oh right, next time haha', why: 'He put the plan off twice', weight: 2 },
    ],
    refusal: false,
    callName: null,
    speechLevel: 'casual',
    summary: 'He likes you, but he keeps pushing the plan back. Drop one specific day and keep it light.',
    temperature: 'warm',
    interestScore: 60,
    heatDelta: 9,
    insights: ['He asked "did you eat yet?" first.', 'He said "next time" twice about the plan.'],
    replies: [
      { tone: 'natural', text: "How about this Friday then? I'll book that pasta place you mentioned 🍝", why: 'Puts a date on the plan he keeps delaying.', expectedReaction: 'ooh friday works. what time?', successRate: 74 },
      { tone: 'witty', text: '"next time" means Friday, right? lol', why: 'Gets an easy reply, no pressure.', expectedReaction: 'lol you caught me', successRate: 69 },
      { tone: 'cool', text: "I'm free Friday night. Come hang if you're around", why: 'Leaves the door open without chasing.', expectedReaction: 'friday? should be good', successRate: 61 },
    ],
    nextStep: "If Friday doesn't work, see if he offers another day.",
    warnings: ['Send just one text today, then wait.'],
  }),
  question: 'He left me on read for 3 hours. Should I text again?',
  second: read({
    readable: true,
    signals: [
      { kind: 'good', quote: 'did you eat yet?', why: 'He was starting chats until noon', weight: 2 },
      { kind: 'bad', quote: 'left on read for 3 hours', why: 'He stopped right at the plan', weight: 1 },
    ],
    refusal: false,
    callName: null,
    speechLevel: 'casual',
    summary: "Three hours usually means he's picking his words, not losing interest. Skip the nudge and bring up something new.",
    temperature: 'neutral',
    interestScore: 55,
    heatDelta: -2,
    insights: ['He went quiet right at the plan.', 'Until noon he replied within 10 minutes.'],
    replies: [
      { tone: 'natural', text: 'oh wait did you watch the last episode? I just did 😳', why: 'Acts like the silence is no big deal.', expectedReaction: 'omg not yet no spoilers', successRate: 71 },
      { tone: 'witty', text: "playing hard to get huh lol. send one dot if you're alive", why: 'Makes replying feel fun.', expectedReaction: '. lol sorry', successRate: 66 },
      { tone: 'cool', text: 'you seem busy. heading to the gym, talk later', why: 'Shows you have your own thing going.', expectedReaction: 'sorry was in a meeting! have fun', successRate: 59 },
    ],
    nextStep: "If there's no reply tonight, text once more tomorrow.",
    warnings: [],
  }),
};

/** 답장 없이 조언만 온 답 — 글로 물은 질문에서 나온다 */
export const ADVICE: CoachAnalysis = read({
  readable: true,
  signals: [],
  refusal: false,
  callName: null,
  speechLevel: 'unknown',
  summary: '고백은 분위기보다 순서예요. 둘만 세 번 넘게 만났고 다음 약속 얘기가 오가면 말해도 좋을 때예요.',
  temperature: 'unknown',
  interestScore: null,
  heatDelta: 0,
  insights: ['만난 횟수보다 다음 약속을 누가 꺼내는지가 중요해요.', '사람 많은 곳보다 걸으면서 말하는 게 편해요.'],
  replies: [],
  nextStep: '이번 주에 만나면 헤어지기 10분 전에 짧게 말해 봐요.',
  warnings: [],
});

/** 상대가 거절한 대화 */
export const REFUSED: CoachAnalysis = read({
  readable: true,
  signals: [
    { kind: 'bad', quote: '그냥 편한 오빠로 생각해서', why: '연애 상대로는 선을 그었어요', weight: 3 },
    { kind: 'bad', quote: '따로 만나는 건 부담스러워', why: '둘이 만나는 것도 거절했어요', weight: 3 },
  ],
  refusal: true,
  callName: '오빠',
  speechLevel: 'casual',
  summary: '「따로 만나는 건 부담스러워」는 분명한 거절이에요. 지금은 한 번 더 설득하기보다 받아들이는 게 서로에게 좋아요.',
  temperature: 'cold',
  interestScore: 8,
  heatDelta: -12,
  insights: ['거절하면서도 말투는 부드러웠어요.'],
  replies: [{ tone: 'sincere', text: '말해 줘서 고마워. 부담 줬다면 미안해, 앞으로는 편하게 지내자', why: '받아들이고 마무리해요.', expectedReaction: '응 고마워', successRate: 50 }],
  nextStep: '답을 기다리지 말고 며칠은 연락을 쉬어요.',
  warnings: [],
});

/** 대화방 목록처럼 대화를 읽을 수 없는 캡처 */
export const UNREADABLE: CoachAnalysis = { ...ADVICE, readable: false, summary: '1:1 대화창이 보이게 다시 캡처해 주세요.', insights: [], nextStep: '' };

/** 홈 「최근 상담」에 함께 보이는 두 사람 */
export const OTHERS: Crush[] = [
  { ...minsu, id: 'jieun', name: '지은', callName: '지은 씨', gender: 'female', mbti: 'ENFP', relationship: 'blind_date', heat: 42, heatLog: [{ at: now - 3 * HOUR, value: 42, delta: 12 }], lastMessageAt: now - 3 * HOUR, memory: undefined },
  { ...minsu, id: 'hyunwoo', name: '현우', callName: undefined, mbti: undefined, relationship: 'crush', heat: -4, heatLog: [{ at: now - 2 * DAY, value: -4, delta: -4 }], lastMessageAt: now - 2 * DAY, memory: undefined },
];

export const REPORT: CrushReport = {
  headline: '천천히 데워지는 신중한 다정파',
  keywords: ['신중함', '리액션', '맛집러', '배려심'],
  personality: '처음엔 조심스럽지만 마음을 열면 리액션이 커지는 편이에요. 대화를 이어 가려는 노력이 꾸준히 보여요.',
  textingStyle: '답장은 30분~1시간 텀이지만 길고 성실하게 와요. 「ㅋㅋ」와 이모지를 적당히 섞어요.',
  greenFlags: ['먼저 안부를 물었어요.', '끊길 뻔한 대화를 질문으로 이어 줬어요.', '내가 한 얘기를 기억하고 있었어요.'],
  redFlags: ['약속 얘기에는 답이 흐려지는 편이에요.'],
  interests: ['파스타', '드라마', '전시회', '강아지'],
  strategy: ['날짜와 장소를 정해서 가볍게 제안해요.', '좋아하는 맛집 얘기로 대화를 시작해요.', '답장 텀은 상대와 비슷하게 맞춰요.'],
  roadmap: [
    { title: '편한 대화', action: '관심사 질문으로 하루 한 번 대화를 이어 가요.' },
    { title: '첫 약속', action: '이번 주 안에 파스타집 약속을 제안해요.' },
    { title: '마음 확인', action: '두 번째 만남 뒤 솔직하게 표현해요.' },
  ],
  innerThought: '얘기하면 은근 재밌는데… 먼저 만나자고 해 주면 좋겠다',
  compatibility: 76,
  compatibilityNote: '대화 리듬과 관심사가 잘 맞고, 온도가 꾸준히 오르고 있어요.',
};

const readDeep = (raw: DeepReportOutput): DeepReport => normalizeDeepReport(DeepReportSchema.parse(raw));

/** 민수와의 속마음 결과서 — 캡처 두 장(before · image)에 실제로 나온 말만 인용한다. 길이는 품질 시험에서 나온 결과서(한국어 2,000자·영어 3,000자)와 비슷하게 */
export const DEEP: DeepReport = readDeep({
  last: { who: 'them', quote: '응 다음에 꼭 보자!', ago: '오늘 오후 3시 2분이에요' },
  changes: [
    { what: '답장 간격', before: '12/19엔 1~2분', now: '오늘은 6~21분' },
    { what: '파스타 약속', before: '「그럼 같이 가면 되겠다」', now: '「다음에 꼭 보자!」' },
  ],
  evidence: [
    { kind: 'good', who: 'them', quote: '저번에 말한 파스타집 찾아봤어', meaning: '스치듯 한 이야기를 며칠 뒤에 직접 찾아보고 왔어요. 예의로만 답하는 사이에서는 잘 하지 않는 일이에요. 지우님과 갈 곳을 고르고 있었다는 뜻에 가까워요.', weight: 3 },
    { kind: 'good', who: 'them', quote: '그럼 같이 가면 되겠다 ㅋㅋ', meaning: '맛있다는 말을 듣고 바로 「같이」를 꺼냈어요. 이때는 둘이 가는 걸 당연하게 떠올리고 있었어요.', weight: 2 },
    { kind: 'good', who: 'them', quote: '밥은 먹었어?', meaning: '일이 바빴던 날 먼저 건넨 안부예요. 부탁도 용건도 없으니, 말을 걸고 싶어서 고른 말로 보여요.', weight: 2 },
    { kind: 'bad', who: 'them', quote: '아 맞다 다음에 보자 ㅎㅎ', meaning: '언제 가냐고 묻자 17분 뒤에 나온 답이에요. 「아 맞다」를 보면 오늘 머릿속 앞자리에 있던 약속은 아니었고, 날짜도 빠져 있어요.', weight: 2 },
    { kind: 'bad', who: 'event', quote: '파스타 이야기를 세 번 했지만 날짜는 한 번도 안 나옴', meaning: '12/19에도, 오늘 두 번도 「언제」에서 말이 흐려졌어요. 마음보다 일정이 정해지지 않은 쪽일 수 있어요.', weight: 2 },
  ],
  refusal: false,
  headline: '같이 가고 싶은 마음은 있는데, 날짜 앞에서 자꾸 물러나요',
  confidence: 'mid',
  confidenceNote: '12/19와 오늘 나눈 대화를 봤어요. 날짜를 넣어 물었을 때의 대답이 한 번 있으면 훨씬 분명해져요.',
  feelings: '민수님은 지우님에게 호감이 있어 보여요. 먼저 안부를 묻고, 스치듯 한 파스타집 이야기를 찾아보고 왔어요. 할 말이 없어도 말을 걸고 싶은 사람에게 하는 행동이에요.\n그런데 「언제」라는 말이 나오면 한 발 물러나요. 싫어서라기보다, 바쁜 연말에 날을 못 박았다가 못 지킬까 망설이는 모습에 가까워요. 다만 같은 대답이 한 번 더 나오면 만남의 순위가 뒤로 밀렸다고 보는 편이 맞아요.',
  missed: '「꼭」은 지우님이 「많이 바쁘구나…」라고 서운한 티를 낸 바로 뒤에 붙었어요. 앞서 보낸 「다음에 보자」에는 없던 말이에요. 서운함을 알아채고 붙잡은 것이라, 지금이 날짜를 내놓기 가장 좋은 때예요.',
  innerVoice: '파스타 먹으러 가긴 가야 되는데… 이번 주가 어떻게 되더라',
  warmsUp: ['봉골레가 맛있다고 하자 1분 만에 「같이 가면 되겠다」고 했어요.', '서운한 티를 내자 「꼭」을 붙여 다시 약속했어요.'],
  coolsDown: ['「언제 가?」라고 묻자 답이 17분으로 늦어지고 날짜가 빠졌어요.'],
  stageNow: '가고 싶은 곳까지 정했지만 날짜만 없는 썸이에요.',
  stageNext: '다음 단계로 가려면 날짜를 하나 정해 둘이 만나야 해요.',
  messages: [
    { when: '오늘 밤 9시쯤', text: '오빠 그럼 이번 주 토요일 어때? 파스타집 내가 예약할게 🍝', why: '날짜와 할 일을 대신 정해 줘요' },
    { when: '좋다고 하면 바로', text: '좋아 그럼 1시에 거기서 봐 ㅎㅎ 나 봉골레 먹을 거야', why: '시간까지 있어야 약속이 돼요' },
    { when: '토요일이 어렵다고 하면', text: '그럼 오빠 되는 날 하나만 찍어 줘 ㅋㅋ 그날 비워 둘게', why: '다음 날짜를 민수님이 고르게 해요' },
  ],
  donts: [
    { dont: '「많이 바쁘구나…」처럼 서운한 티를 한 번 더 내기', instead: '되는 날을 하나 넣어 가볍게 묻기' },
    { dont: '답이 오기 전에 연달아 보내기', instead: '한 번 보내고 내일 저녁까지 기다리기' },
  ],
  plan: [
    { when: '오늘', action: '첫 번째 말을 보내고, 날짜로 답하는지 봐요.' },
    { when: '12/24~25', action: '연휴라 답이 늦을 수 있어요. 더 보내지 말고 기다려요.' },
    { when: '12/26(토)', action: '약속이 잡혔으면 만나요. 다음에 하고 싶은 것을 먼저 꺼내는지 들어 봐요.' },
    { when: '1월 첫 주', action: '날짜가 한 번도 안 나왔으면 먼저 잡는 건 멈추고, 민수님이 꺼내는지 봐요.' },
  ],
  ifSilent: '내일 저녁까지 답이 없으면 파스타 이야기는 접어요. 새해 인사만 한 번 건네고, 그래도 날짜 이야기가 없으면 먼저 연락하기를 멈춰요.',
});

export const DEEP_EN: DeepReport = readDeep({
  last: { who: 'them', quote: 'yeah next time for sure!', ago: '3:02 PM today' },
  changes: [
    { what: 'Reply time', before: '1–2 minutes on Dec 19', now: '6 to 21 minutes today' },
    { what: 'The pasta plan', before: '"then we should go together"', now: '"next time for sure!"' },
  ],
  evidence: [
    { kind: 'good', who: 'them', quote: 'looked up that pasta place', meaning: 'You mentioned it once, in passing, and days later he had gone and looked it up. Nobody does that just to be polite. He was picking a place to go with you.', weight: 3 },
    { kind: 'good', who: 'them', quote: 'then we should go together lol', meaning: 'You said the vongole was good, and "together" came back within a minute. Going with you was the obvious plan for him.', weight: 2 },
    { kind: 'good', who: 'them', quote: 'did you eat yet?', meaning: 'He sent this on a crazy day, with no favor to ask and no news to share. It reads like an excuse to talk to you.', weight: 2 },
    { kind: 'bad', who: 'them', quote: 'oh right, next time haha', meaning: 'It took him 17 minutes to answer "when." "Oh right" says the plan wasn’t top of mind, and there’s no day in there.', weight: 2 },
    { kind: 'bad', who: 'event', quote: 'Pasta came up three times, a date never did', meaning: 'On Dec 19 and again today, things got vague at "when." That could be his schedule more than his feelings.', weight: 2 },
  ],
  refusal: false,
  headline: 'He wants to go with you, but steps back every time a date comes up',
  confidence: 'mid',
  confidenceNote: 'Based on your chats from Dec 19 and today. His answer to one specific day would clear up a lot.',
  feelings: 'Alex seems to really like you. He checks in first, and he looked up a place you only mentioned once. That’s what people do when they want a reason to talk to you.\nBut he takes a step back whenever you ask "when." It looks less like a no and more like he’s scared to promise a day he might have to cancel. If the next answer is vague too, it’s fair to read it as you slipping down his list.',
  missed: 'The "for sure" only showed up after you said "busy week huh…". It wasn’t there in his first "next time." He noticed you were let down and tried to hold on, so right now is the best time to offer a day.',
  innerVoice: 'we really do need to get that pasta… what does my week even look like',
  warmsUp: ['When you said the vongole was good, he came back with "we should go together" in a minute.', 'When you sounded let down, he promised again, this time with "for sure."'],
  coolsDown: ['When you asked "when," it took him 17 minutes and there was no day in the answer.'],
  stageNow: 'You’ve picked the place together, just not the day.',
  stageNext: 'You need one set day, just the two of you.',
  messages: [
    { when: 'Around 9 tonight', text: 'ok then how’s this saturday? i’ll book the pasta place 🍝', why: 'Takes the planning off his plate' },
    { when: 'If he says yes', text: 'perfect, 1pm there. dibs on the vongole', why: 'It’s not a plan until there’s a time' },
    { when: 'If Saturday doesn’t work', text: 'then you pick the day lol i’ll keep it free', why: 'Puts the next date in his hands' },
  ],
  donts: [
    { dont: 'Another "busy week huh…" to show you’re hurt', instead: 'Ask again with one specific day, keep it light' },
    { dont: 'Double texting before he answers', instead: 'Send it once and wait until tomorrow night' },
  ],
  plan: [
    { when: 'Today', action: 'Send the first text and see if he answers with a day.' },
    { when: 'Dec 24–25', action: 'Replies may be slow over the holidays. Wait, and don’t send more.' },
    { when: 'Sat, Dec 26', action: 'If it’s on, go. Listen for whether he brings up something for next time.' },
    { when: 'First week of January', action: 'Still no date? Stop setting it up yourself and see if he does.' },
  ],
  ifSilent: 'If there’s nothing by tomorrow night, let the pasta plan go. Send one happy new year text, and if he still doesn’t bring up a day, stop reaching out first.',
});

/** 상대가 거절했다는 결과서 — 잠그지 않고, 관심도 숫자 없이 보낼 말 하나만 남는다 */
export const DEEP_REFUSED: DeepReport = readDeep({
  last: { who: 'me', quote: '한 번만 더 생각해 주면 안 돼?', ago: '어젯밤이에요' },
  changes: [],
  evidence: [
    { kind: 'bad', who: 'them', quote: '너한테 이성적인 마음은 없어 미안', meaning: '돌려 말하지 않고 마음이 없다고 했어요. 바쁘다거나 지금은 아니라는 말이 아니라서, 기다리면 바뀐다고 볼 말이 없어요.', weight: 3 },
    { kind: 'good', who: 'them', quote: '말해 줘서 고마워', meaning: '용기 내서 한 말을 가볍게 넘기지 않았어요. 마음이 있어서라기보다 상처 주지 않으려는 배려예요.', weight: 1 },
    { kind: 'bad', who: 'them', quote: '그냥 지금처럼 편하게 지내자', meaning: '연인은 아니라는 선을 한 번 더 그은 말이에요. 사이를 끊자는 뜻은 아니에요.', weight: 3 },
  ],
  refusal: true,
  headline: '마음은 없다고 분명히 말했어요. 여기서 멈추는 게 맞아요',
  confidence: 'high',
  confidenceNote: '민수님이 직접 한 말이라 다르게 볼 여지가 적어요.',
  feelings: '민수님은 지우님을 좋은 사람으로 보지만, 연인으로 만날 마음은 없어요. 미안하다는 말까지 붙인 걸 보면 상처 주지 않으려고 말을 골랐어요.\n지우님이 부족해서 나온 대답은 아니에요. 용기 내서 물었고, 민수님도 솔직하게 답했어요.',
  missed: '지금 마지막에 남은 말은 지우님의 부탁이에요. 그 부탁을 직접 거두어 주면 민수님도 지우님도 편해져요.',
  innerVoice: '',
  warmsUp: [],
  coolsDown: ['한 번 더 생각해 달라고 하자 답이 멈췄어요.'],
  stageNow: '고백에 답을 들은 뒤예요.',
  stageNext: '서로 편해질 시간이 필요해요.',
  messages: [{ when: '오늘이나 내일, 한 번만', text: '오빠 어제 한 말은 신경 쓰지 마. 솔직하게 말해 줘서 고마워. 답 안 해도 괜찮아', why: '부담을 거두고 끝내요' }],
  donts: [
    { dont: '이유를 묻거나 다시 설득하기', instead: '한 번 인사하고 연락을 쉬기' },
    { dont: '밤에 충동적으로 연락하기', instead: '하고 싶은 말을 적어 두고 다음 날 읽어 보기' },
  ],
  plan: [
    { when: '이번 주', action: '인사 한 번 뒤로는 먼저 연락하지 않아요.' },
    { when: '다음 주', action: '친한 사람을 만나 이야기해요. 혼자 대화를 다시 읽지 않아요.' },
  ],
  ifSilent: '답을 기다리지 않아도 돼요. 이 말로 끝내도 괜찮은 대화예요.',
});

export const MIND: MindReading = {
  headline: '관심은 있는데 타이밍을 놓친 쪽일 가능성이 커요',
  innerVoice: '아 답장해야 하는데… 뭐라고 보내야 덜 어색하지',
  possibilities: [
    { label: '진짜 바빴음', percent: 45, reason: '바쁠 때는 짧게라도 답하는 걸 미루는 편이에요.' },
    { label: '답장 고민 중', percent: 35, reason: '좋은 답을 하고 싶어서 오히려 늦어지는 경우가 많아요.' },
    { label: '관심이 식는 중', percent: 20, reason: '이런 일이 반복되면 이 가능성이 커져요.' },
  ],
  advice: '오늘은 재촉하지 말고, 내일 가벼운 새 화제로 먼저 말을 걸어 보세요.',
  sampleReply: '오늘 엄청 바빴나 봐 ㅎㅎ 저녁은 먹었어?',
};
export const MIND_EN: MindReading = {
  headline: 'Probably interested, just missed the moment',
  innerVoice: 'ugh I need to reply… what do I even say so it’s not weird',
  possibilities: [
    { label: 'Genuinely busy', percent: 45, reason: 'When things get busy, even a quick text gets put off.' },
    { label: 'Overthinking the reply', percent: 35, reason: 'Wanting to send the perfect reply often makes it take longer.' },
    { label: 'Losing interest', percent: 20, reason: 'If this keeps happening, this one gets more likely.' },
  ],
  advice: 'Don’t chase today. Tomorrow, open with something light and new.',
  sampleReply: 'sounds like today was crazy haha. did you get to eat?',
};
