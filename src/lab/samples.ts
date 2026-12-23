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

/** 민수와의 속마음 결과서 */
export const DEEP: DeepReport = readDeep({
  last: { who: 'them', quote: '응 다음에 꼭 보자!', ago: '오늘 낮이에요' },
  changes: [
    { what: '답장 간격', before: '첫 주엔 반나절에 한 번', now: '요즘은 20분 안팎' },
    { what: '약속 이야기', before: '「언제 한번 봐」', now: '「다음에 꼭 보자」' },
  ],
  evidence: [
    { kind: 'good', who: 'them', quote: '밥은 먹었어?', meaning: '용건 없이 먼저 안부를 물었어요. 대화를 이어 갈 구실을 찾는 말에 가까워요.', weight: 2 },
    { kind: 'good', who: 'them', quote: '다음에 꼭 보자!', meaning: '미루면서도 「꼭」을 붙였어요. 만나기 싫은 사람에게는 잘 붙이지 않는 말이에요.', weight: 2 },
    { kind: 'bad', who: 'them', quote: '아 맞다 다음에 보자 ㅎㅎ', meaning: '날짜를 물었는데 날짜로 답하지 않았어요. 같은 일이 두 번이면 망설이는 까닭이 있어요.', weight: 2 },
    { kind: 'bad', who: 'event', quote: '약속 이야기 뒤 3시간 동안 답이 없음', meaning: '평소보다 훨씬 길어요. 약속 앞에서 멈칫하는 모습이에요.', weight: 1 },
  ],
  refusal: false,
  headline: '호감은 분명한데 먼저 다가오기를 망설이는 쪽이에요',
  confidence: 'mid',
  confidenceNote: '열흘 동안의 대화를 봤어요. 날짜를 넣어 물었을 때의 대답이 하나 더 있으면 분명해져요.',
  feelings: '민수님은 나에게 호감이 있어 보여요. 용건이 없는데도 먼저 안부를 묻고, 대화가 끊길 때쯤 자기 이야기를 하나씩 더 꺼내요.\n그런데 약속 앞에서는 한 발 멈춰요. 싫어서라기보다 바쁜 일이 끝나지 않았거나, 먼저 날짜를 말했다가 어색해질까 조심하는 모습에 가까워요.',
  missed: '약속을 미룬 날은 두 번 다 평일 저녁이었어요. 주말 낮을 물어본 적은 아직 없어요. 거절로 읽기 전에 때를 바꿔 볼 만해요.',
  innerVoice: '보고 싶긴 한데 이번 주는 진짜 정신없네. 먼저 날 잡아 주면 갈 텐데',
  warmsUp: ['파스타집 이야기를 꺼내자 10분 만에 자기가 먹고 싶은 것을 말했어요', '내가 바빴던 날 다음 날 먼저 「어제는 잘 끝났어?」라고 물었어요'],
  coolsDown: ['「많이 바쁘구나…」처럼 서운함이 비치면 답이 짧아졌어요'],
  stageNow: '서로 만나고 싶은 마음은 확인했지만 날짜만 없는 사이예요.',
  stageNext: '짧더라도 둘이 한 번 만나는 것이 필요해요.',
  messages: [
    { when: '오늘 저녁 8시쯤', text: '오빠 그럼 토요일 점심은 어때? 파스타집 낮엔 줄 없대', why: '새로운 때를 먼저 내놔요' },
    { when: '좋다고 하면 바로', text: '좋아 그럼 1시에 거기서 봐 ㅎㅎ', why: '시간까지 있어야 약속이 돼요' },
    { when: '토요일이 안 된다고 하면', text: '그럼 오빠 되는 날 하나만 골라 줘 맞춰 볼게', why: '고르기 쉽게 만들어요' },
  ],
  donts: [
    { dont: '「많이 바쁘구나…」로 서운함 비치기', instead: '되는 날을 하나 내놓기' },
    { dont: '답이 없을 때 한 번 더 보내기', instead: '다음 날 낮에 새 이야기로' },
  ],
  plan: [
    { when: '오늘', action: '첫 번째 말을 보내고, 날짜로 답하는지 봐요.' },
    { when: '토요일까지', action: '시간과 만날 곳까지 정해요.' },
    { when: '다음 주', action: '만난 날 이야기로 두 번째 약속을 하나 제안해요.' },
  ],
  ifSilent: '이틀 동안 답이 없으면 약속 이야기는 접고 새 이야기를 한 번만 건네요. 그래도 조용하면 먼저 연락하기를 멈춰요.',
});

export const DEEP_EN: DeepReport = readDeep({
  last: { who: 'them', quote: 'yeah next time for sure!', ago: 'earlier today' },
  changes: [{ what: 'Reply time', before: 'Twice a day at first', now: 'Around 20 minutes now' }],
  evidence: [
    { kind: 'good', who: 'them', quote: 'did you eat yet?', meaning: 'He checked in with no reason to. That usually means he wanted an excuse to talk.', weight: 2 },
    { kind: 'good', who: 'them', quote: 'yeah next time for sure!', meaning: 'He pushed it back, but added "for sure." People rarely add that for someone they want to avoid.', weight: 2 },
    { kind: 'bad', who: 'them', quote: 'oh right, next time haha', meaning: 'You asked when, and he answered without a day. Twice now.', weight: 2 },
  ],
  refusal: false,
  headline: 'He’s into you, but he’s holding back from making the first move',
  confidence: 'mid',
  confidenceNote: 'Based on ten days of texts. One clear answer to a specific day would tell us more.',
  feelings: 'Alex seems to like you. He checks in for no reason and keeps the chat going when it could end.\nBut he slows down whenever a plan comes up. It looks more like nerves or a packed week than a lack of interest.',
  missed: 'Both times he dodged, you asked about a weeknight. You haven’t tried a weekend yet.',
  innerVoice: 'I do want to go, this week is just crazy. If she picked a day I’d be there',
  warmsUp: ['When you brought up pasta, he told you what he’d order within 10 minutes'],
  coolsDown: ['When you hinted you were hurt, his replies got shorter'],
  stageNow: 'You both want to hang out, you just don’t have a date yet.',
  stageNext: 'One quick meetup, even just an hour.',
  messages: [
    { when: 'Around 8 tonight', text: 'how about Saturday lunch then? no line at that pasta place', why: 'Offers a new time first' },
    { when: 'If he says yes', text: 'perfect, 1pm there?', why: 'A plan needs a time' },
    { when: 'If Saturday’s out', text: 'ok pick any day that works and I’ll make it work', why: 'Makes it easy to choose' },
  ],
  donts: [{ dont: 'Saying "busy week huh…"', instead: 'Offer one day that works' }],
  plan: [
    { when: 'Today', action: 'Send the first text and see if he answers with a day.' },
    { when: 'By Saturday', action: 'Lock in the time and place.' },
  ],
  ifSilent: 'If he’s quiet for two days, drop the plan and bring up something new once. Still nothing? Stop texting first.',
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
