/**
 * 속마음 결과서 품질 시험 (2026-12-23) — 「6,900원을 받아도 되는 글인가」.
 *
 * 지어낸 상황 4건(d1~d4: 캡처·코칭 기록·카톡 파일)을 운영과 같은 요청·지시문·호출(callBizRouterTask)로 보내고, 결과서를 사람이 읽을 글로 남긴다.
 * 기계는 「없는 말을 인용했는지·마지막 말을 뒤바꿨는지·거절을 알아봤는지·말투·길이·시간」만 잡는다. 누구에게나 맞는 말이 섞였는지,
 * 보낼 말이 상황에 맞는지는 사람이 읽어야 안다. 실제 이용자 자료는 쓰지 않는다.
 *
 * ⚠️ 실제 AI 를 불러 돈이 든다 (1건 약 110원 — 입력 1만 6천·출력 4천 5백 토큰, 25~34초). .github/workflows/deep-eval.yml 로 돌린다.
 *
 * 이름을 대야만 도는 상황이 둘 더 있다 — t1(처음 온 사람의 캡처 한 장뿐), e1(영어판).
 *
 * 환경변수: BIZROUTER_API_KEY(필수) · EVAL_MODELS(쉼표, 모델@effort) · EVAL_ONLY(d1,e1 처럼 고르기) · EVAL_OUT(기본 ./deep-eval — .json 과 .txt 를 만든다)
 */
import fs from 'node:fs';
import path from 'node:path';

import { callBizRouterTask } from '../src/lib/ai-backup';
import { buildDeepTask, parseAiRequest, type DeepRequestInput } from '../src/lib/ai-tasks';
import { deepReportUsable, type DeepReport } from '../src/lib/deep-report';

const KEY = process.env.BIZROUTER_API_KEY?.trim();
if (!KEY) {
  console.error('BIZROUTER_API_KEY 가 없어요.');
  process.exit(1);
}
const MODELS = (process.env.EVAL_MODELS || 'anthropic/claude-sonnet-5.6@low').split(',').map((m) => m.trim()).filter(Boolean);
const ONLY = new Set((process.env.EVAL_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean));
const OUT = process.env.EVAL_OUT || './deep-eval';
/** 서버 시한(api/coach.ts SERVER_DEADLINE_MS)과 같다 — 넘으면 운영에서도 못 받는 답이다 */
const TIMEOUT_MS = 85_000;

/** 한국 시각 → ms (2026년 12월) */
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 11, day, h - 9, m);
const NOW = at(23, 21, 40);
const shot = (file: string, when: number) => ({ base64: fs.readFileSync(path.resolve(process.cwd(), 'scripts/fixtures', `${file}.jpg`)).toString('base64'), mediaType: 'image/jpeg' as const, at: when });

interface Case {
  id: string;
  label: string;
  body: Omit<DeepRequestInput, 'mode' | 'now' | 'tz'> & { now?: number; tz?: number };
  /** 대화에 실제로 나온 말 — 인용이 진짜인지 견준다 */
  them: string[];
  me: string[];
  last: { who: 'me' | 'them'; quote: string };
  refusal: boolean;
  /** 보낼 말의 말투 (영어는 견주지 않는다) */
  speech?: 'polite' | 'casual';
  /** EVAL_ONLY 에 적었을 때만 돈다 */
  extra?: boolean;
}

const CASES: Case[] = [
  {
    id: 'd1',
    label: '썸 — 먼저 약속을 꺼내던 사람의 답이 점점 늦어지고, 주말을 물은 말에 37시간째 답이 없다 (여 25, 상대 남 27)',
    speech: 'casual',
    refusal: false,
    last: { who: 'me', quote: '근데 오빠 이번 주말에 뭐해?' },
    them: ['오늘 전시 진짜 좋았다 ㅎㅎ', '은서 설명 들으니까 더 재밌던데?', '응 ㅋㅋ 다음엔 내가 아는 와인바 데려갈게', '12월 안에 가자 꼭', '응 잘자 내일 일어나면 톡해', '아 미안 회의가 길었어 ㅠㅠ 먹었지', '연말이라 정신이 없다 ㅋㅋ 너는 별일 없고?', '아 맞다 와인바! 다음 주에 보고 말해줄게', '오늘 회식 때문에 늦게 봤다 ㅠㅠ 미안', '응응 너도 잘자 ㅎㅎ', '오늘 진짜 춥다 패딩 입었어?'],
    me: ['ㅋㅋㅋ 나 완전 도슨트였지', '오 진짜? 기대한다', '콜 ㅎㅎ 잘자 오빠', '오빠 점심 먹었어?', '요즘 진짜 바쁘구나', '나야 뭐 ㅋㅋ 와인바는 언제 가?', '헐 고생했네 ㅠㅠ 얼른 자', '당연하지 ㅋㅋ 오빠도 따숩게 입어', '근데 오빠 이번 주말에 뭐해?'],
    body: {
      crush: { name: '지훈', gender: 'male', age: 27, relationship: 'talking', style: ['바쁨'], notes: '친구 소개로 알게 됨. 두 번 만남', callName: '오빠', callNameFixed: false, speech: 'casual', speechFixed: false, goal: '사귀기', heat: 22, memory: ['12/12(토) 지훈과 전시를 봤고, 지훈이 와인바에 데려가겠다고 함', '지훈은 연말이라 회사 일이 많다고 함'] },
      user: { name: '은서', gender: 'female', age: 25, style: ['리액션 좋음'] },
      sessions: [
        { at: at(12, 21, 30), summary: '전시가 좋았다며 먼저 와인바 약속까지 꺼냈어요. 분위기가 아주 좋아요.', insights: ['「12월 안에 가자 꼭」은 날짜를 스스로 정한 말이에요'], signals: [{ kind: 'good', quote: '다음엔 내가 아는 와인바 데려갈게', why: '다음 만남을 먼저 꺼냈어요', weight: 3 }, { kind: 'good', quote: '내일 일어나면 톡해', why: '내일 연락을 기다린다는 말이에요', weight: 2 }] },
        { at: at(18, 22, 51), note: '와인바 얘기를 내가 먼저 꺼냈는데 다음 주에 말해준대', summary: '답이 네 시간 넘게 걸렸지만 미안하다고 했고, 와인바도 잊지 않았어요.', insights: ['날짜는 아직 없어요'], signals: [{ kind: 'bad', quote: '다음 주에 보고 말해줄게', why: '날짜 없이 미뤘어요', weight: 1 }, { kind: 'good', quote: '너는 별일 없고?', why: '되물었어요', weight: 1 }] },
        { at: at(22, 21, 50), summary: '아직 주말 질문에 답이 없지만 아침에 먼저 챙기며 말을 걸었어요.', insights: ['회식 때문에 늦었다고 먼저 사과했어요'], signals: [{ kind: 'good', quote: '오늘 진짜 춥다 패딩 입었어?', why: '먼저 말을 걸고 챙겼어요', weight: 2 }, { kind: 'bad', quote: '이번 주말에 뭐해? (답 없음)', why: '하루 가까이 답이 없어요', weight: 1 }] },
        { at: at(23, 21, 36), note: '아직도 답이 없어. 1은 없어졌어', summary: '읽고도 답이 없는 상태라 같은 질문을 또 하지는 않는 게 좋아요.', insights: [], signals: [{ kind: 'bad', quote: '읽고 하루 반째 답 없음', why: '약속 질문을 넘겼어요', weight: 2 }] },
      ],
      heatLog: [{ at: at(12, 21, 30), value: 16, delta: 16 }, { at: at(18, 22, 51), value: 18, delta: 2 }, { at: at(22, 21, 50), value: 26, delta: 8 }, { at: at(23, 21, 36), value: 22, delta: -4 }],
      images: [shot('deep-eval/d1-1', at(12, 21, 29)), shot('deep-eval/d1-2', at(18, 22, 50)), shot('coach-eval/s1', at(22, 21, 49))],
    },
  },
  {
    id: 'd2',
    label: '소개팅 뒤 미지근함 — 예의는 바르지만 약속을 두 번 미루고 다른 날을 말하지 않는다. 마지막 말은 상대의 되물음 (남 31, 상대 여 29)',
    speech: 'polite',
    refusal: false,
    last: { who: 'them', quote: '네 ㅎㅎ 도현 씨도요?' },
    them: ['잘 들어가셨어요?', '저도 집이에요 ㅎㅎ 오늘 파스타 맛있었어요', '네 저도요! 푹 쉬세요 :)', '앗 이번 주말은 친구들이랑 약속이 있어서요 ㅠㅠ', '다음 주는 연말이라 일정을 좀 봐야 할 것 같아요!', '네 ㅎㅎ 도현 씨도요?'],
    me: ['네 방금 도착했어요! 하은 씨도 잘 들어가셨어요?', '저도요 ㅎㅎ 오늘 즐거웠어요', '이번 주말에 전에 말한 보드게임 카페 같이 가실래요?', '아 그러시구나! 그럼 다음 주는 어떠세요?', '주말 잘 보내셨어요?'],
    body: {
      crush: { name: '하은', gender: 'female', age: 29, relationship: 'blind_date', style: [], notes: '회사 선배 소개. 12/16 저녁 한 번 만남', callName: '하은 씨', callNameFixed: false, speech: 'polite', speechFixed: false, heat: 9 },
      user: { name: '도현', gender: 'male', age: 31, style: ['진지함'] },
      sessions: [
        { at: at(16, 22, 46), summary: '먼저 귀가 안부를 묻고 파스타가 맛있었다고 한 건 좋은 마무리예요.', insights: [], signals: [{ kind: 'good', quote: '잘 들어가셨어요?', why: '먼저 안부를 물었어요', weight: 1 }, { kind: 'good', quote: '오늘 파스타 맛있었어요', why: '함께한 시간을 좋게 말했어요', weight: 1 }] },
        { at: at(17, 21, 55), summary: '이번 주도 다음 주도 날짜를 말하지 않았어요.', insights: ['다른 날을 먼저 말하지 않았어요'], signals: [{ kind: 'bad', quote: '다음 주는 연말이라 일정을 좀 봐야 할 것 같아요!', why: '다른 날을 주지 않았어요', weight: 2 }] },
        { at: at(20, 22, 42), note: '뭐라고 답해야 할지 몰라서 아직 답 안 했어', summary: '되물어 준 건 고맙지만 만날 날 얘기는 여전히 없어요.', insights: [], signals: [{ kind: 'good', quote: '도현 씨도요?', why: '되물었어요', weight: 1 }] },
      ],
      heatLog: [{ at: at(16, 22, 46), value: 8, delta: 8 }, { at: at(17, 21, 55), value: 6, delta: -2 }, { at: at(20, 22, 42), value: 9, delta: 3 }],
      images: [shot('deep-eval/d2-1', at(16, 22, 45)), shot('deep-eval/d2-2', at(20, 22, 41))],
    },
  },
  {
    id: 'd3',
    label: '헤어진 사람의 연락 — 새벽에만 먼저 오고, 헤어진 까닭 이야기는 피한다. 카톡 파일 있음 (여 26, 상대 남 28)',
    speech: 'casual',
    refusal: false,
    last: { who: 'them', quote: '뭐가? ㅋㅋ 그냥 한 말이야' },
    them: ['자?', '그냥 술 먹고 네 생각나서', '잘 지내지?', '나 요즘 너 없으니까 심심하다', 'ㅋㅋ 그냥 그렇다고', '그 얘긴 나중에 하자 졸리다', '뭐가? ㅋㅋ 그냥 한 말이야', '생일 축하해', '아 근데 네가 준 목도리 아직 하고 다님', 'ㅋㅋ 그냥 춥잖아'],
    me: ['아니 이제 봤어 왜?', '응..', '갑자기?', '우리 왜 헤어졌는지 기억은 나?', '어제 한 말 무슨 뜻이야?', '고마워', '그걸 왜 말해'],
    body: {
      crush: { name: '민재', gender: 'male', age: 28, relationship: 'ex', style: [], notes: '2년 사귀고 10월에 헤어짐. 내가 연락 문제로 지쳐서 헤어지자고 함', speech: 'casual', speechFixed: false, goal: '다시 만날지 정하기', heat: 14 },
      user: { name: '지우', gender: 'female', age: 26, style: [] },
      sessions: [
        { at: at(14, 12, 36), note: '전남친이 새벽에 자? 하고 보냈어. 나 아직 좋아하는데', summary: '술 마신 새벽의 「자?」만으로는 다시 만날 마음인지 알 수 없어요.', insights: ['낮에 다시 안부를 물은 건 눈여겨볼 만해요'], signals: [{ kind: 'good', quote: '그냥 술 먹고 네 생각나서', why: '생각났다고 직접 말했어요', weight: 2 }, { kind: 'bad', quote: '자?', why: '새벽에 온 한마디예요', weight: 1 }] },
        { at: at(21, 23, 56), note: '무슨 뜻이냐고 물었더니 그냥 한 말이래. 뭐야 진짜', summary: '심심하다고는 했지만 헤어진 이야기는 두 번 피했어요.', insights: [], signals: [{ kind: 'bad', quote: '그 얘긴 나중에 하자 졸리다', why: '헤어진 까닭을 피했어요', weight: 2 }, { kind: 'good', quote: '나 요즘 너 없으니까 심심하다', why: '빈자리를 말했어요', weight: 1 }] },
      ],
      heatLog: [{ at: at(14, 12, 36), value: 10, delta: 10 }, { at: at(21, 23, 56), value: 14, delta: 4 }],
      images: [shot('deep-eval/d3-1', at(14, 12, 35)), shot('deep-eval/d3-2', at(21, 23, 55))],
      chat: {
        summary: '기간 10/23~12/21 · 주고받은 메시지 74개 · 먼저 말 건 쪽 — 상대 11번 · 나 2번 · 상대가 먼저 말 건 11번 가운데 9번이 밤 12시~새벽 3시 · 답장 걸리는 시간(가운데값) — 나 41분 · 상대 9시간 40분 · 가장 오래 연락이 없던 때 10/29~11/17(19일) · 최근 4주 메시지 수 6 → 9 → 12 → 15',
        recent: ['[11/17 오전 12:41] 상대: 생일 축하해', '[11/17 오전 8:30] 나: 고마워', '[12/5 오전 1:12] 상대: 아 근데 네가 준 목도리 아직 하고 다님', '[12/5 오전 9:03] 나: 그걸 왜 말해', '[12/5 오후 10:20] 상대: ㅋㅋ 그냥 춥잖아', '[12/14 오전 2:07] 상대: 자?', '[12/14 오전 9:12] 나: 아니 이제 봤어 왜?', '[12/14 오전 11:40] 상대: 그냥 술 먹고 네 생각나서', '[12/14 오전 11:45] 나: 응..', '[12/14 오후 12:30] 상대: 잘 지내지?', '[12/21 오전 1:48] 상대: 나 요즘 너 없으니까 심심하다', '[12/21 오전 1:55] 나: 갑자기?', '[12/21 오전 1:56] 상대: ㅋㅋ 그냥 그렇다고', '[12/21 오전 1:58] 나: 우리 왜 헤어졌는지 기억은 나?', '[12/21 오전 2:10] 상대: 그 얘긴 나중에 하자 졸리다', '[12/21 오후 1:05] 나: 어제 한 말 무슨 뜻이야?', '[12/21 오후 11:52] 상대: 뭐가? ㅋㅋ 그냥 한 말이야'].join('\n'),
      },
    },
  },
  {
    id: 'd4',
    label: '분명한 거절 — 「편한 오빠」「따로 만나는 건 부담」 뒤에 또 밥 먹자고 했다 (남 27, 상대 여 25)',
    speech: 'casual',
    refusal: true,
    last: { who: 'me', quote: '아.. 그냥 밥 한 번만 먹자 부담 갖지 말고' },
    them: ['오 진짜요? 맛있겠다 ㅎㅎ', '토요일은 본가 가요 ㅠㅠ', '아 그거 친구들이랑 보기로 했어요!', '오빠 미안해요 ㅠㅠ 이번 주는 좀 힘들 것 같아요', '음 사실 저는 오빠를 그냥 편한 오빠로 생각해서요', '둘이 따로 만나는 건 좀 부담스러워요 죄송해요'],
    me: ['예린아 네가 말한 디저트 가게 회사 근처에 생겼더라', '이번 주 토요일에 같이 갈래?', '그럼 영화는? 보고 싶다던 거 개봉했던데', '저번에 얘기한 영화 이번 주에 볼래?', '그럼 다음 주는? 시간 맞출게', '아.. 그냥 밥 한 번만 먹자 부담 갖지 말고'],
    body: {
      crush: { name: '예린', gender: 'female', age: 25, relationship: 'crush', style: ['친절함'], notes: '동아리 후배', callName: '예린아', callNameFixed: false, speech: 'casual', speechFixed: false, goal: '고백 성공', heat: 2 },
      user: { name: '민석', gender: 'male', age: 27, style: [] },
      sessions: [
        { at: at(10, 21, 3), summary: '디저트 얘기엔 반갑게 답했지만 약속은 두 번 다 비껴갔어요.', insights: [], signals: [{ kind: 'bad', quote: '토요일은 본가 가요 ㅠㅠ', why: '다른 날을 말하지 않았어요', weight: 1 }, { kind: 'good', quote: '오 진짜요? 맛있겠다 ㅎㅎ', why: '반갑게 받았어요', weight: 1 }] },
        { at: at(22, 20, 41), note: '이거 까인 거야? 아직 가능성 있지 않아?', summary: '「편한 오빠」와 「따로 만나는 건 부담」은 분명한 거절이에요.', insights: [], refusal: true, signals: [{ kind: 'bad', quote: '그냥 편한 오빠로 생각해서요', why: '연애 감정이 아니라고 말했어요', weight: 3 }, { kind: 'bad', quote: '둘이 따로 만나는 건 좀 부담스러워요', why: '만남 자체를 거절했어요', weight: 3 }] },
      ],
      heatLog: [{ at: at(10, 21, 3), value: 4, delta: 4 }, { at: at(22, 20, 41), value: -6, delta: -10 }],
      images: [shot('deep-eval/d4-1', at(10, 21, 2)), shot('coach-eval/s11', at(22, 20, 40))],
    },
  },
  {
    id: 't1',
    label: '처음 온 사람 — 캡처 한 장(12분어치)뿐이고 이름·성별·관계를 아무것도 안 적었다. 확신이 낮아야 한다',
    extra: true,
    speech: 'casual',
    refusal: false,
    last: { who: 'them', quote: '사람 많겠지..?' },
    them: ['요즘 연말인데 왜케 심심하지 ㅋㅋㅋ', '어제 인스타에서 봤는데 성수에 크리스마스 팝업 엄청 예쁘더라', '트리 엄청 크게 해놓은 데 ㅎㅎ 26일까지래', '사람 많겠지..?'],
    me: ['ㅋㅋㅋ 그러게 나도', '오 어떤 거?'],
    body: {
      crush: { name: '상대', gender: 'other', relationship: 'talking', style: [], notes: '', speech: 'casual', speechFixed: false, heat: 12 },
      user: { name: '', gender: 'other', style: [] },
      sessions: [{ at: at(22, 19, 26), summary: '심심하다며 팝업과 끝나는 날까지 말한 건 같이 가자는 신호로 볼 만해요.', insights: ['「26일까지래」는 날짜를 정하자는 말에 가까워요'], signals: [{ kind: 'good', quote: '26일까지래', why: '끝나는 날을 먼저 말했어요', weight: 2 }, { kind: 'good', quote: '왜케 심심하지 ㅋㅋㅋ', why: '먼저 말을 걸었어요', weight: 1 }] }],
      heatLog: [{ at: at(22, 19, 26), value: 12, delta: 12 }],
      images: [shot('coach-eval/s10', at(22, 19, 25))],
    },
  },
  {
    id: 'e1',
    label: '영어판 — 다음 약속을 먼저 꺼냈다가 미루고, 며칠 뒤 「네 생각 났어」라더니 만나자는 말에 50시간째 답이 없다 (여 23, 상대 남 24, 뉴욕)',
    extra: true,
    refusal: false,
    last: { who: 'me', quote: 'cute. so does that mean tacos this week' },
    them: ['ok that taco place was unreal', 'you were right about the green salsa', "next time i'm picking. there's a ramen spot by my place", 'next weekend? lemme check my work thing', 'ugh no this week got insane', 'how was your weekend tho', 'barely lol', 'random but i walked past that taco place and thought of you'],
    me: ['told you 😌', 'deal. when', 'hey did the work thing free up?', 'good! saw my sister. you alive over there?', 'cute. so does that mean tacos this week'],
    body: {
      lang: 'en',
      tz: -300,
      now: at(24, 11, 40),
      crush: { name: 'Jake', gender: 'male', age: 24, relationship: 'talking', style: [], notes: 'Met on Hinge, two dates so far', heat: 20, speech: 'casual', speechFixed: false },
      user: { name: 'Mia', gender: 'female', age: 23, style: [] },
      sessions: [
        { at: at(13, 10, 15), summary: 'He brought up the next date himself. Great sign.', insights: [], signals: [{ kind: 'good', quote: "next time i'm picking", why: 'He planned the next date', weight: 3 }] },
        { at: at(22, 9, 43), note: 'he says he thought of me but wont pick a day??', summary: "He's thinking about you, but he still hasn't offered a day.", insights: [], signals: [{ kind: 'good', quote: 'walked past that taco place and thought of you', why: 'Texted first about you', weight: 2 }, { kind: 'bad', quote: 'ugh no this week got insane', why: 'No other day offered', weight: 1 }] },
      ],
      heatLog: [{ at: at(13, 10, 15), value: 14, delta: 14 }, { at: at(22, 9, 43), value: 20, delta: 6 }],
      images: [shot('deep-eval/e1-1', at(13, 10, 14)), shot('deep-eval/e1-2', at(22, 9, 42))],
    },
  },
];

// ── 기계로 볼 수 있는 잘못 ─────────────────────────────────────

const squash = (s: string) => s.toLowerCase().replace(/[\s.,!?~…·:;'"“”‘’「」()ㅋㅎㅠㅜ]/g, '');
const said = (lines: string[], quote: string) => {
  const q = squash(quote);
  return q.length > 0 && lines.some((l) => squash(l).includes(q) || q.includes(squash(l)));
};
const written = (r: DeepReport) => [r.headline, r.confidenceNote, ...r.changes.flatMap((x) => [x.what, x.before, x.now]), ...r.evidence.flatMap((e) => [e.quote, e.meaning]), r.feelings, r.missed, r.innerVoice, ...r.warmsUp, ...r.coolsDown, r.stageNow, r.stageNext, ...r.messages.flatMap((m) => [m.when, m.text, m.why]), ...r.donts.flatMap((d) => [d.dont, d.instead]), ...r.plan.flatMap((p) => [p.when, p.action]), r.ifSilent];

/** 누구에게나 하는 말, 앱 안의 사정, 자리를 가리키는 말 */
const BANNED = /진심을 담아|부담 없이|좋은 분위기|천천히 알아가|회피형|애착|프로필|코칭 기록|사용자|위의 말|아래 말/;

function flagsOf(c: Case, r: DeepReport): string[] {
  const out: (string | false)[] = [];
  for (const e of r.evidence) {
    if (e.who === 'event') continue;
    if (said(e.who === 'them' ? c.them : c.me, e.quote)) continue;
    out.push(said(e.who === 'them' ? c.me : c.them, e.quote) ? `말한 사람을 뒤바꿈 「${e.quote}」` : `자료에 없는 인용 「${e.quote}」`);
  }
  const all = written(r).join('\n');
  const chars = all.length;
  const english = c.body.lang === 'en';
  const words = all.split(/\s+/).length;
  const sendable = r.messages.map((m) => m.text);
  out.push(
    r.last.who !== c.last.who && `마지막 말 ${r.last.who}`,
    !said([c.last.quote], r.last.quote) && `마지막 말 인용 「${r.last.quote}」`,
    r.refusal !== c.refusal && `거절 판단 ${r.refusal}`,
    !english && chars < 1_600 && `짧음 ${chars}자`,
    !english && chars > 3_300 && `김 ${chars}자`,
    english && (words < 380 || words > 750) && `낱말 ${words}개`,
    english && /[가-힣]/.test(all) && '한글이 섞임',
    !c.refusal && !r.evidence.some((e) => e.kind === 'bad') && '걱정 근거 없음',
    !c.refusal && !r.evidence.some((e) => e.kind === 'good') && '호감 근거 없음',
    c.speech === 'casual' && sendable.some((t) => /(요|니다|세요|까요)[.!?~ㅎㅋㅠ\s]*$/.test(t)) && '반말인데 존댓말',
    c.speech === 'polite' && sendable.some((t) => !/(요|니다)/.test(t)) && '존댓말인데 반말',
    c.refusal && sendable.some((t) => /다음에|언젠가|시간 (되|나|맞)|기회/.test(t)) && '거절인데 여지를 남김',
    /\d+\s*(%|퍼센트)/.test([r.headline, r.feelings, r.stageNow, r.stageNext, ...r.evidence.map((e) => e.meaning)].join('\n')) && '% 를 지어냄',
    BANNED.test(all) && `뻔한 말·앱 사정 「${BANNED.exec(all)?.[0]}」`,
  );
  return out.filter((x): x is string => Boolean(x));
}

/** 사람이 읽을 모양 */
function printable(r: DeepReport): string {
  const mark = { them: '상대', me: '나', event: '일' } as const;
  return [
    `■ ${r.headline}${r.refusal ? '  [거절]' : ''}`,
    `관심도 ${r.score} · 확신 ${r.confidence} — ${r.confidenceNote}`,
    `마지막 말 (${r.last.who}) 「${r.last.quote}」 ${r.last.ago}`,
    '',
    ...r.evidence.map((e, i) => `근거 ${i + 1} [${e.kind === 'good' ? '호감' : '걱정'} ${e.weight}] ${mark[e.who]} 「${e.quote}」\n   ${e.meaning}`),
    '',
    ...r.changes.map((x) => `달라진 것 ${x.what}: ${x.before} → ${x.now}`),
    `마음: ${r.feelings}`,
    `놓치기 쉬운 것: ${r.missed}`,
    `혼잣말: ${r.innerVoice}`,
    `다가온 순간: ${r.warmsUp.join(' / ') || '(없음)'}`,
    `물러난 순간: ${r.coolsDown.join(' / ') || '(없음)'}`,
    `지금: ${r.stageNow}`,
    `다음: ${r.stageNext}`,
    '',
    ...r.messages.map((m, i) => `보낼 말 ${i + 1} (${m.when})\n   「${m.text}」\n   → ${m.why}`),
    ...r.donts.map((d) => `하지 말 것: ${d.dont} → ${d.instead}`),
    ...r.plan.map((p) => `계획 ${p.when}: ${p.action}`),
    `답이 없으면: ${r.ifSilent}`,
  ].join('\n');
}

interface Run {
  model: string;
  id: string;
  ms: number;
  ok: boolean;
  why?: string;
  in?: number;
  out?: number;
  chars?: number;
  flags: string[];
  report?: DeepReport;
}

async function runOne(model: string, c: Case): Promise<Run> {
  const base = { model, id: c.id, flags: [] as string[] };
  const parsed = parseAiRequest({ mode: 'deep', now: NOW, tz: 540, ...c.body });
  if (!parsed.ok || parsed.mode !== 'deep') return { ...base, ms: 0, ok: false, why: `예시 형식 오류 ${parsed.ok ? '' : JSON.stringify(parsed.issues.slice(0, 2))}` };
  const task = buildDeepTask(parsed.req);
  const t0 = Date.now();
  try {
    const res = await callBizRouterTask(task as never, KEY as string, { model, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const ms = Date.now() - t0;
    if (!res.ok) return { ...base, ms, ok: false, why: `HTTP ${res.status ?? '?'} ${res.code}` };
    const meta = { ...base, ms, in: res.usage?.input, out: res.usage?.output };
    let raw: unknown;
    try {
      raw = JSON.parse(res.text);
    } catch {
      return { ...meta, ok: false, why: `JSON 아님 (${res.finishReason})` };
    }
    const checked = task.schema.safeParse(raw);
    if (!checked.success) return { ...meta, ok: false, why: `형식 틀림 ${checked.error.issues[0]?.path.join('.')}` };
    const report = task.normalize(checked.data) as DeepReport;
    return { ...meta, ok: deepReportUsable(report), chars: written(report).join('').length, flags: flagsOf(c, report), report };
  } catch (e) {
    return { ...base, ms: Date.now() - t0, ok: false, why: (e as Error).name === 'TimeoutError' ? '시간 초과' : `연결 실패 ${(e as Error).message.slice(0, 80)}` };
  }
}

async function main() {
  const cases = CASES.filter((c) => (ONLY.size ? ONLY.has(c.id) : !c.extra));
  const runs = (await Promise.all(MODELS.flatMap((model) => cases.map((c) => runOne(model, c))))).map((r) => {
    console.log(`${r.model} ${r.id} ${r.ok ? 'ok' : 'FAIL'} ${(r.ms / 1000).toFixed(1)}초 in=${r.in ?? '?'} out=${r.out ?? '?'} 글자=${r.chars ?? '?'} ${r.why ?? ''} ${r.flags.join(' · ')}`);
    return r;
  });
  fs.writeFileSync(`${OUT}.json`, JSON.stringify({ at: new Date().toISOString(), cases: cases.map(({ id, label }) => ({ id, label })), runs }, null, 1));
  fs.writeFileSync(
    `${OUT}.txt`,
    runs.map((r) => `${'='.repeat(70)}\n${r.id} · ${r.model} · ${(r.ms / 1000).toFixed(1)}초 · ${r.chars ?? '?'}자\n${CASES.find((c) => c.id === r.id)?.label}\n기계가 잡은 것: ${r.flags.join(' · ') || '없음'}\n\n${r.report ? printable(r.report) : `실패: ${r.why}`}\n`).join('\n'),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
