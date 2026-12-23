import {
  COACH_SYSTEM_PROMPT,
  CoachAnalysisReadSchema,
  CoachAnalysisSchema,
  CoachRequestSchema,
  buildMessageContent,
  buildUserText,
  coachOutputJsonSchema,
  crushToRequest,
  looksLikeChat,
  buildTaskBlock,
  koreanNow,
  normalizeAnalysis,
  scoreFromSignals,
  weakAnswer,
  type CoachAnalysisRead,
} from '@/lib/coach-schema';
import type { Crush } from '@/lib/types';

const baseRequest = {
  crush: { name: '민지', gender: 'female' as const, age: 26, mbti: 'ENFP', relationship: 'talking' as const, style: ['리액션 부자'], notes: '헬스장에서 만남' },
  user: { name: '지훈', gender: 'male' as const, age: 28, mbti: 'ISTJ', style: ['낯가림'] },
  tone: 'flirty' as const,
  text: '주말에 만나자고 하고 싶어',
  history: [{ userNote: '첫 메시지 뭐라고 보낼까?', coachSummary: '가볍게 공통 관심사로 시작해보세요.', chosenReply: '오늘 헬스장 갔어?' }],
};

describe('CoachRequestSchema', () => {
  it('accepts a valid request and defaults history', () => {
    const parsed = CoachRequestSchema.parse({ ...baseRequest, history: undefined });
    expect(parsed.history).toEqual([]);
    expect(parsed.tone).toBe('flirty');
  });

  it('rejects unknown tone', () => {
    expect(() => CoachRequestSchema.parse({ ...baseRequest, tone: 'angry' })).toThrow();
  });

  it('rejects unsupported image media type', () => {
    expect(() => CoachRequestSchema.parse({ ...baseRequest, image: { base64: 'abc', mediaType: 'image/bmp' } })).toThrow();
  });
});

describe('prompt building', () => {
  it('includes profile, history and task blocks', () => {
    const req = CoachRequestSchema.parse(baseRequest);
    const text = buildUserText(req);
    expect(text).toContain('[상대방 프로필]');
    expect(text).toContain('민지');
    expect(text).toContain('ENFP');
    expect(text).toContain('썸 타는 중');
    expect(text).toContain('[사용자(나) 프로필]');
    expect(text).toContain('[최근 코칭 맥락');
    expect(text).toContain('오늘 헬스장 갔어?');
    expect(text).toContain('설레게');
    expect(text).toContain('주말에 만나자고 하고 싶어');
  });

  it('orders content as context text → image → task text', () => {
    const req = CoachRequestSchema.parse({ ...baseRequest, image: { base64: 'QUJD', mediaType: 'image/jpeg' } });
    const content = buildMessageContent(req);
    expect(content.map((c) => c.type)).toEqual(['text', 'image', 'text']);
  });

  it('asks for opener when there is no image and no text', () => {
    const req = CoachRequestSchema.parse({ ...baseRequest, text: undefined });
    expect(buildUserText(req)).toContain('첫 메시지');
  });
});

describe('output schema', () => {
  it('produces a strict JSON schema for structured outputs', () => {
    const schema = coachOutputJsonSchema() as { additionalProperties?: boolean; required?: string[]; properties: Record<string, unknown> };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(
      expect.arrayContaining(['callName', 'speechLevel', 'summary', 'temperature', 'interestScore', 'heatDelta', 'insights', 'replies', 'nextStep', 'warnings']),
    );
  });

  it('normalizes score range and list sizes (예전 서버 응답 형태도 받는다)', () => {
    const raw = CoachAnalysisReadSchema.parse({
      summary: '좋아요',
      temperature: 'warm',
      interestScore: 143.7,
      insights: ['a', ' ', 'b', 'c', 'd', 'e', 'f'],
      replies: [
        { tone: 'natural', text: '안녕', why: '가벼움' },
        { tone: 'flirty', text: '  ', why: '빈 값' },
        { tone: 'witty', text: 'ㅋㅋ', why: '유머' },
        { tone: 'cool', text: '굿', why: '쿨' },
        { tone: 'sincere', text: '진심', why: '진심' },
      ],
      nextStep: '약속 잡기',
      warnings: [],
    });
    const n = normalizeAnalysis(raw);
    expect(n.interestScore).toBe(100);
    // 11/12 회의 13번: 포인트는 최대 2개만 보여 준다
    expect(n.insights).toHaveLength(2);
    expect(n.replies).toHaveLength(3);
    expect(n.replies.map((r) => r.text)).toEqual(['안녕', 'ㅋㅋ', '굿']);
  });

  it('clears score when temperature is unknown', () => {
    const n = normalizeAnalysis({ summary: '', temperature: 'unknown', interestScore: 50, insights: [], replies: [], nextStep: '', warnings: [] });
    expect(n.interestScore).toBeNull();
  });
});

describe('호칭 · 말투 · 이모지 · 누적 온도', () => {
  it('직접 정한 호칭·말투가 있으면 그것을, 없으면 캡처에서 읽은 값을 보낸다', () => {
    const base: Crush = { id: 'c1', name: '민지', gender: 'female', relationship: 'talking', style: [], notes: '', createdAt: 0, updatedAt: 0, heat: 23 };
    expect(crushToRequest({ ...base, detected: { callName: '언니', speech: 'polite', at: 1 } })).toEqual(
      expect.objectContaining({ callName: '언니', callNameFixed: false, speech: 'polite', speechFixed: false, heat: 23 }),
    );
    expect(crushToRequest({ ...base, callName: '민지야', speech: 'casual', detected: { callName: '언니', speech: 'polite', at: 1 } })).toEqual(
      expect.objectContaining({ callName: '민지야', callNameFixed: true, speech: 'casual', speechFixed: true }),
    );
    expect(crushToRequest({ ...base, speech: 'auto' })).not.toHaveProperty('speech');
  });

  it('프롬프트에 호칭·말투·이모지·지금 온도가 들어간다', () => {
    const req = CoachRequestSchema.parse({
      ...baseRequest,
      crush: { ...baseRequest.crush, callName: '언니', callNameFixed: false, speech: 'polite', speechFixed: true, heat: 41, goal: '첫 약속 잡기' },
      user: { ...baseRequest.user, vibes: ['여유로운'], goal: '올해 안에 연애 시작', about: '러닝 좋아함' },
      emoji: 'on',
    });
    const text = buildUserText(req);
    expect(text).toContain('[내가 부르는 호칭] 언니 (지난 대화에서 읽음)');
    expect(text).toContain('[말투] 존댓말 (직접 정함)');
    // 앱 기본값 「넣기」는 직접 고른 게 아니면 대화에서 쓰던 만큼만 (「빼기」·이번에 고른 「넣기」는 그대로)
    expect(text).toContain('[이모지: 자동 (대화에서 쓰던 만큼)]');
    expect(buildUserText({ ...req, emojiChosen: true })).toContain('[이모지: 넣기] (이번에 직접 고름)');
    expect(buildUserText({ ...req, emoji: 'off' })).toContain('[이모지: 빼기]');
    expect(text).toContain('[지금 누적 온도] 41°');
    expect(text).toContain('추구미(보이고 싶은 모습): 여유로운');
    expect(text).toContain('이 사람과의 목표: 첫 약속 잡기');
  });

  it('말투 근거가 없으면 관계 단계 기본 말투로 모든 답장을 통일하라고 적는다', () => {
    const casual = buildUserText(CoachRequestSchema.parse({ ...baseRequest, text: '주말에 보자고 할까' }));
    expect(casual).toContain('모든 답장을 반말로 통일');
    const polite = buildUserText(CoachRequestSchema.parse({ ...baseRequest, crush: { ...baseRequest.crush, relationship: 'blind_date' } }));
    expect(polite).toContain('모든 답장을 존댓말로 통일');
    const fixed = buildUserText(CoachRequestSchema.parse({ ...baseRequest, crush: { ...baseRequest.crush, speech: 'polite', speechFixed: true } }));
    expect(fixed).toContain('[이번 답장 말투] 모든 답장을 존댓말로');
  });

  it('새 항목을 정리한다 (온도 변화 ±20, 성공 확률 1~99, 호칭 따옴표 제거)', () => {
    const raw = CoachAnalysisSchema.parse({
      callName: ' "언니" ',
      speechLevel: 'polite',
      summary: '좋아요',
      temperature: 'hot',
      interestScore: 80,
      heatDelta: 37.4,
      insights: ['a'],
      replies: [{ tone: 'natural', text: '언니 저도요!', why: '공감', expectedReaction: 'ㅋㅋ 그쵸', successRate: 120 }],
      nextStep: '',
      warnings: [],
    });
    const n = normalizeAnalysis(raw);
    expect(n.callName).toBe('언니');
    expect(n.heatDelta).toBe(20);
    expect(n.replies[0].successRate).toBe(99);
  });
});

describe('짧은 답 (11/12 회의 13번 「사용자는 한 번 말하는데 답장이 너무 김」)', () => {
  it('프롬프트가 길이를 가장 먼저 못 박는다 — 요약 1~2문장, 포인트 최대 2개, 답장 보통 한 문장', () => {
    expect(COACH_SYSTEM_PROMPT).toContain('길이 (반드시 지킬 것');
    expect(COACH_SYSTEM_PROMPT).toContain('summary는 결론부터 1~2문장(80자 안쪽)');
    expect(COACH_SYSTEM_PROMPT).toContain('insights는 최대 2개');
    expect(COACH_SYSTEM_PROMPT).toContain('보통 한 문장, 길어도 두 문장');
  });

  it('모델이 길게 써도 포인트는 2개, 주의할 점은 1개만 보여 준다', () => {
    const n = normalizeAnalysis({
      summary: '요약',
      temperature: 'warm',
      interestScore: 70,
      insights: ['하나', '둘', '셋', '넷'],
      replies: [],
      nextStep: '',
      warnings: ['주의1', '주의2', '주의3'],
    });
    expect(n.insights).toEqual(['하나', '둘']);
    expect(n.warnings).toEqual(['주의1']);
  });
});

describe('붙여 넣은 대화 알아보기·다시 부를 답 고르기 (2026-12-13)', () => {
  it('대화 줄이 두 줄 이상이면 붙여 넣은 대화로 본다', () => {
    expect(looksLikeChat("Me: are you free?\nEmma: haha maybe 👀")).toBe(true);
    expect(looksLikeChat('나 : 뭐해\n지은: 그냥 있어')).toBe(true);
    expect(looksLikeChat('[지은] [오후 3:12] 뭐해?\n[나] [오후 3:15] 집이야')).toBe(true);
    expect(looksLikeChat('그 사람한테 고백하면 받아 줄까?')).toBe(false);
    expect(looksLikeChat('상황: 어제 싸웠어\n어떻게 풀까?')).toBe(false);
    expect(looksLikeChat('https://a.com/1\nhttps://a.com/2')).toBe(false);
    expect(looksLikeChat(undefined)).toBe(false);
  });

  it('붙여 넣은 대화에는 캡처처럼 답장 3개를 달라고 적고, 질문에는 적지 않는다', () => {
    const chat = buildUserText(CoachRequestSchema.parse({ ...baseRequest, text: '나: 뭐해\n민지: 그냥 있어 ㅋㅋ' }));
    expect(chat).toContain('붙여 넣은 대화를 캡처처럼 읽고');
    expect(buildUserText(CoachRequestSchema.parse(baseRequest))).not.toContain('붙여 넣은 대화를 캡처처럼 읽고');
  });

  it('캡처는 대화를 읽었는데 답장이 없을 때만 다시 부른다', () => {
    const req = CoachRequestSchema.parse({ ...baseRequest, text: undefined, image: { base64: 'abc', mediaType: 'image/png' } });
    const empty = { summary: '분위기가 좋아요', replies: [], warnings: [] as string[] };
    expect(weakAnswer(req, { ...empty, temperature: 'warm' })).toBe('no_replies');
    expect(weakAnswer(req, { ...empty, temperature: 'unknown' })).toBeNull();
    // 요약까지 빈 답은 어떤 요청이든 다시 부른다
    expect(weakAnswer(req, { ...empty, summary: ' ', temperature: 'unknown' })).toBe('blank');
    // 상대가 식었어도 보낼 말(또는 멈추는 말)은 하나 있어야 한다. 대화를 못 읽은 캡처는 그대로 둔다
    expect(weakAnswer(req, { ...empty, temperature: 'cold' })).toBe('no_replies');
    expect(weakAnswer(req, { ...empty, temperature: 'cold', readable: false })).toBeNull();
    expect(weakAnswer(req, { ...empty, warnings: ['미성년자로 보여요'], temperature: 'neutral' })).toBeNull();
  });
});

describe('코칭 답 품질 (2026-12-23 결제 회복)', () => {
  const FIRST = { name: '상대', gender: 'female' as const, relationship: 'talking' as const, style: [], notes: '' };
  const ask = (over: object) => CoachRequestSchema.parse({ crush: FIRST, user: { name: '', gender: 'other', style: [] }, tone: 'natural', emoji: 'on', today: '12/23(수)', history: [], ...over });
  const answer = (over: object): CoachAnalysisRead => ({ callName: null, speechLevel: 'casual', summary: '좋아요', temperature: 'warm', interestScore: 62, heatDelta: 4, insights: [], replies: [], nextStep: '', warnings: [], ...over });
  const good = (weight: number) => ({ kind: 'good' as const, quote: '26일까지래', why: '같이 가자는 뜻이에요', weight });
  const bad = (weight: number) => ({ kind: 'bad' as const, quote: 'ㅇㅇ', why: '짧은 답이에요', weight });
  const reply = (text: string, successRate: number) => ({ tone: 'natural' as const, text, why: '', expectedReaction: '', successRate });

  it('앱 기본값 그대로인 상대는 「여성·썸」이라고 알리지 않는다 — 고른 값이 있으면 그대로 알린다', () => {
    const first = buildUserText(ask({}));
    expect(first).toContain('성별·나이·관계: 아직 모름');
    expect(first).not.toContain('- 성별: 여성');
    expect(first).not.toContain('썸 타는 중');
    expect(first).not.toContain('[관계 단계 참고]');
    const known = buildUserText(ask({ crush: { ...FIRST, name: '지훈', gender: 'male' } }));
    expect(known).toContain('- 성별: 남성');
    expect(known).toContain('- 관계 단계: 썸 타는 중');
    expect(known).toContain('[관계 단계 참고]');
    // 이름만 비워 두고 나이·성향을 적었으면 고른 값으로 본다
    expect(buildUserText(ask({ crush: { ...FIRST, age: 26 } }))).toContain('- 성별: 여성');
  });

  it('한국어판에는 지금 시각을 한국 시각으로 넣고, 세계판에는 넣지 않는다', () => {
    const at = Date.UTC(2026, 11, 23, 1, 12);
    expect(koreanNow(at)).toBe('12/23(수) 오전 10:12');
    expect(koreanNow(Date.UTC(2026, 11, 23, 15, 5))).toBe('12/24(목) 오전 12:05');
    expect(koreanNow(Date.UTC(2026, 11, 23, 3, 0))).toBe('12/23(수) 오후 12:00');
    expect(buildTaskBlock(ask({}), at)).toContain('- [지금] 12/23(수) 오전 10:12');
    expect(buildTaskBlock(ask({ lang: 'en' }), at)).not.toContain('[지금]');
  });

  it('점수와 온도는 모델이 적은 숫자가 아니라 신호로 계산한다', () => {
    expect(scoreFromSignals([])).toBeNull();
    expect(scoreFromSignals([good(3), good(3)])).toBe(77);
    expect(scoreFromSignals([good(1), bad(1)])).toBe(50);
    expect(scoreFromSignals([bad(3), bad(2)])).toBe(27);
    expect(scoreFromSignals([good(3), good(2)], true)).toBe(10);
    // 이상한 세기는 1~3 으로
    expect(scoreFromSignals([good(99)])).toBe(65);
    const hot = normalizeAnalysis(answer({ signals: [good(3), good(3)] }));
    expect([hot.interestScore, hot.temperature]).toEqual([77, 'hot']);
    const cool = normalizeAnalysis(answer({ signals: [bad(2), bad(1)], temperature: 'unknown', interestScore: null }));
    expect([cool.interestScore, cool.temperature]).toEqual([35, 'cold']);
    // 신호가 없으면(예전 서버·근거 없음) 예전처럼
    expect(normalizeAnalysis(answer({})).interestScore).toBe(62);
    expect(normalizeAnalysis(answer({ temperature: 'unknown' })).interestScore).toBeNull();
  });

  it('추천 1번의 가능성이 가장 높고, 거절에는 답장 하나만 숫자 없이 남긴다', () => {
    const replies = [reply('같이 갈래?', 55), reply('어땠어?', 75), reply('ㅋㅋ', 60)];
    expect(normalizeAnalysis(answer({ replies })).replies.map((r) => r.successRate)).toEqual([75, 75, 60]);
    const no = normalizeAnalysis(answer({ replies, refusal: true, heatDelta: 5, signals: [good(1), bad(3)] }));
    expect(no.replies).toHaveLength(1);
    expect(no.replies[0].successRate).toBeUndefined();
    expect(no.interestScore).toBeLessThanOrEqual(10);
    expect(no.heatDelta).toBe(-10);
  });

  it('보낼 말을 물은 글에 답장이 없거나, 앞에서 읽은 대화를 잊은 답은 한 번 다시 부른다', () => {
    const none = { summary: '고민할 만한 시기예요', replies: [], warnings: [] as string[], temperature: 'warm' as const };
    expect(weakAnswer(ask({ text: '내일 이브에 보기로 했는데 고백해도 될까?' }), none)).toBe('no_replies');
    expect(weakAnswer(ask({ text: '3일째 연락 없는 썸녀한테 선톡 뭐라고 보내지?' }), none)).toBe('no_replies');
    expect(weakAnswer(ask({ text: 'INFJ는 어떤 사람을 좋아해?' }), none)).toBeNull();
    const history = [{ coachSummary: '같이 가자는 신호예요', replies: ['이번 주에 갈래?'], insights: ['26일까지래'] }];
    const lost = { ...none, temperature: 'unknown' as const };
    expect(weakAnswer(ask({ text: '근데 얘 나한테 관심 있는 거 맞아?', history }), lost)).toBe('lost_context');
    expect(weakAnswer(ask({ text: '근데 얘 나한테 관심 있는 거 맞아?' }), lost)).toBeNull();
    expect(weakAnswer(ask({ text: '근데 얘 나한테 관심 있는 거 맞아?', history }), { ...none, temperature: 'warm' })).toBeNull();
  });
});
