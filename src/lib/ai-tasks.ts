/**
 * AI 요청 종류(모드)별 요청 스키마·프롬프트·출력 스키마를 한곳에 모은다.
 * 서버(api/coach.ts)와 앱 직접 호출 모드가 같은 「작업(task)」을 만들어 Gemini/Claude 어느 쪽으로든 보낸다.
 *
 * - coach    : 대화 캡처 코칭 (기존)
 * - deep     : 속마음 결과서 — 코칭 기록·캡처 여러 장·카톡 파일을 한 번에 읽는다 (1.7.0~, 형식은 deep-report)
 * - report   : 상대 분석 보고서 (1.6.4 까지의 앱만 부른다)
 * - mind     : 「이 상황에서 그 사람은 어떻게 생각할까?」 속마음 풀이
 * - practice : 연애 연습 (AI 가 상대역을 연기)
 */
import { z } from 'zod';

import {
  CrushReportSchema,
  MindReadingSchema,
  PracticeReplySchema,
  normalizeMind,
  normalizePractice,
  normalizeReport,
} from './ai-schemas';
import {
  COACH_SYSTEM_PROMPT,
  CoachAnalysisSchema,
  CoachImageSchema,
  CoachRequestSchema,
  CoachSignalSchema,
  CrushRequestSchema,
  GENDER_KO,
  GenderSchema,
  LangSchema,
  MAX_IMAGE_BASE64_LENGTH,
  RELATIONSHIP_KO,
  REQUEST_LIMITS,
  RelationshipSchema,
  TemperatureSchema,
  UserRequestSchema,
  buildContextText,
  buildProfileBlock,
  buildTaskBlock,
  clipped,
  mergeMemory,
  normalizeAnalysis,
  stampAt,
  systemFor,
} from './coach-schema';
import { DeepReportSchema, deepReportUsable, mixesKorean, normalizeDeepReport, type DeepReportOutput } from './deep-report';

export type AiMode = 'coach' | 'report' | 'deep' | 'mind' | 'practice';

/**
 * 요청에 든 배열 길이의 바깥 상한. 앱이 보내는 배열은 가장 긴 것이 50개 안쪽이다(연습 대화 12마디 × 말풍선 최대 4개·온도 기록 40개).
 * zod 는 배열 원소를 전부 검사한 뒤에야 .max() 를 보므로, 원소 수백만 개짜리 본문 하나로 이슈 객체가 수백만 개 생겨 메모리가 터진다.
 * 그래서 zod 에 넘기기 전에 길이만 싸게 훑어 거절한다
 */
export const MAX_REQUEST_ARRAY_LENGTH = 64;

/**
 * 연습 프롬프트에 넣는 최근 말풍선 수. 앱도 이만큼만 보낸다.
 * 서버는 예전 앱이 한 판을 통째로 보내도(12마디면 말풍선 48개까지) 받아서 최근 것만 쓴다 —
 * 예전엔 40개 상한에 걸려 11~12마디째에 400 이 났다
 */
export const PRACTICE_PROMPT_TURNS = 30;

export const ReportRequestSchema = z.object({
  mode: z.literal('report'),
  crush: CrushRequestSchema,
  user: UserRequestSchema,
  /** 지금까지의 코칭 기록 (오래된 순) */
  sessions: z
    .array(
      z.object({
        at: z.number(),
        note: z.string().max(400).optional(),
        summary: z.string().max(600),
        insights: z.array(z.string().max(200)).max(5).default([]),
        temperature: TemperatureSchema,
        chosenReply: z.string().max(300).optional(),
      }),
    )
    .max(15)
    .default([]),
  /** 누적 온도 변화 (오래된 순) */
  heatLog: z.array(z.object({ at: z.number(), value: z.number(), delta: z.number() })).max(40).default([]),
  /** 앱 언어 (영어판이면 en) */
  lang: LangSchema.optional(),
});

/** 결과서에 싣는 캡처 수 (가장 최근 것부터) */
export const DEEP_MAX_IMAGES = 3;
/** 카톡 파일에서 싣는 글자 수 — summary 는 기기에서 센 숫자, recent 는 최근 대화 원문 */
export const DEEP_CHAT_MAX = { summary: 1_500, recent: 8_000 } as const;

/** 속마음 결과서 요청 (1.7.0~) — 돈을 받는 글이라 가진 자료를 모두 싣는다 */
export const DeepRequestSchema = z.object({
  mode: z.literal('deep'),
  crush: CrushRequestSchema,
  user: UserRequestSchema,
  /** 지금까지의 코칭 기록 (오래된 순) — 신호의 인용은 대화에 실제로 나온 말이라 캡처가 없는 날도 근거로 쓸 수 있다 */
  sessions: z
    .array(
      z.object({
        at: z.number(),
        note: clipped(400).optional(),
        summary: clipped(600),
        insights: z.array(clipped(200)).max(5).default([]),
        signals: z.array(CoachSignalSchema.extend({ quote: clipped(120), why: clipped(120) })).max(4).default([]),
        refusal: z.boolean().optional(),
        chosenReply: clipped(300).optional(),
      }),
    )
    .max(15)
    .default([]),
  heatLog: z.array(z.object({ at: z.number(), value: z.number(), delta: z.number() })).max(40).default([]),
  /** 대화 캡처 (오래된 순, at 은 올린 시각). 여러 장을 합쳐도 코칭 한 장의 상한을 넘지 않는다 — 본문 크기 한도가 같다 */
  images: z
    .array(CoachImageSchema.extend({ at: z.number() }))
    .max(DEEP_MAX_IMAGES)
    .default([])
    .superRefine((list, ctx) => {
      if (list.reduce((n, i) => n + i.base64.length, 0) > MAX_IMAGE_BASE64_LENGTH) {
        ctx.addIssue({ code: 'too_big', origin: 'string', maximum: MAX_IMAGE_BASE64_LENGTH, inclusive: true, path: ['base64'], message: '캡처를 모두 합친 크기가 상한을 넘음', input: '' });
      }
    }),
  /** 카톡 「대화 내보내기」 파일에서 기기가 뽑은 것 */
  chat: z.object({ summary: clipped(DEEP_CHAT_MAX.summary), recent: clipped(DEEP_CHAT_MAX.recent) }).optional(),
  /** 기기의 지금 시각과 세계 표준시와의 차이(분) — 「답이 없는 지금」 보낼 말을 쓰려면 이용자가 있는 곳의 시각이 필요하다 */
  now: z.number(),
  tz: z.number().min(-900).max(900),
  lang: LangSchema.optional(),
});

export const MindRequestSchema = z.object({
  mode: z.literal('mind'),
  situation: z.string().min(2).max(600),
  /** 속마음을 알고 싶은 사람의 성별 */
  perspective: GenderSchema,
  user: z.object({ gender: GenderSchema, age: z.number().optional(), mbti: z.string().max(REQUEST_LIMITS.mbti).optional() }).optional(),
  crush: z
    .object({
      name: z.string().max(20).optional(),
      age: z.number().optional(),
      mbti: z.string().max(REQUEST_LIMITS.mbti).optional(),
      relationship: RelationshipSchema.optional(),
      style: z.array(z.string().max(REQUEST_LIMITS.tag)).max(8).optional(),
    })
    .optional(),
  /** 앱 언어 (영어판이면 en) */
  lang: LangSchema.optional(),
});

export const PracticeRequestSchema = z.object({
  mode: z.literal('practice'),
  persona: z.object({
    name: z.string().max(20),
    gender: GenderSchema,
    age: z.number(),
    mbti: z.string().max(4),
    job: z.string().max(30),
    style: z.array(z.string().max(REQUEST_LIMITS.tag)).max(8),
    relationship: RelationshipSchema,
    scenario: z.string().max(300),
    speech: z.enum(['polite', 'casual']),
    difficulty: z.number().min(1).max(3),
  }),
  user: UserRequestSchema,
  heat: z.number(),
  turns: z.array(z.object({ role: z.enum(['me', 'them']), text: z.string().max(600) })).min(1).max(MAX_REQUEST_ARRAY_LENGTH),
  /** 앱 언어 (영어판이면 en) */
  lang: LangSchema.optional(),
});

export type ReportRequest = z.infer<typeof ReportRequestSchema>;
export type DeepRequest = z.infer<typeof DeepRequestSchema>;
export type DeepRequestInput = z.input<typeof DeepRequestSchema>;
export type MindRequest = z.infer<typeof MindRequestSchema>;
export type MindRequestInput = z.input<typeof MindRequestSchema>;
export type PracticeRequest = z.infer<typeof PracticeRequestSchema>;
export type PracticeRequestInput = z.input<typeof PracticeRequestSchema>;

/** 요청 스키마에서 배열이 있는 가장 깊은 곳은 3단계(sessions[i].insights) — 4단계까지 본다 */
const ARRAY_SCAN_DEPTH = 4;

/** 너무 긴 배열이 있으면 그 경로, 없으면 null. 글자·숫자는 들여다보지 않는다 */
function longArrayPath(value: unknown, depth = 0): PropertyKey[] | null {
  if (depth > ARRAY_SCAN_DEPTH || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    if (value.length > MAX_REQUEST_ARRAY_LENGTH) return [];
    for (let i = 0; i < value.length; i++) {
      const hit = longArrayPath(value[i], depth + 1);
      if (hit) return [i, ...hit];
    }
    return null;
  }
  for (const key in value) {
    const hit = longArrayPath((value as Record<string, unknown>)[key], depth + 1);
    if (hit) return [key, ...hit];
  }
  return null;
}

/** 서버가 받는 요청 — mode 가 없으면 예전 앱의 코칭 요청으로 본다 */
export function parseAiRequest(body: unknown):
  | { ok: true; mode: 'coach'; req: z.infer<typeof CoachRequestSchema> }
  | { ok: true; mode: 'report'; req: ReportRequest }
  | { ok: true; mode: 'deep'; req: DeepRequest }
  | { ok: true; mode: 'mind'; req: MindRequest }
  | { ok: true; mode: 'practice'; req: PracticeRequest }
  | { ok: false; issues: z.core.$ZodIssue[] } {
  const long = longArrayPath(body);
  if (long) {
    return {
      ok: false,
      issues: [{ code: 'too_big', origin: 'array', maximum: MAX_REQUEST_ARRAY_LENGTH, inclusive: true, path: long, message: `Too big: expected array to have <=${MAX_REQUEST_ARRAY_LENGTH} items` }],
    };
  }
  const mode = (body as { mode?: unknown } | null)?.mode;
  const pick = () => {
    switch (mode) {
      case 'report':
        return { mode: 'report' as const, result: ReportRequestSchema.safeParse(body) };
      case 'deep':
        return { mode: 'deep' as const, result: DeepRequestSchema.safeParse(body) };
      case 'mind':
        return { mode: 'mind' as const, result: MindRequestSchema.safeParse(body) };
      case 'practice':
        return { mode: 'practice' as const, result: PracticeRequestSchema.safeParse(body) };
      default:
        return { mode: 'coach' as const, result: CoachRequestSchema.safeParse(body) };
    }
  };
  const { mode: m, result } = pick();
  if (!result.success) return { ok: false, issues: result.error.issues };
  return { ok: true, mode: m, req: result.data } as never;
}

/** 프로바이더에 관계없이 보낼 수 있는 작업 단위 */
export interface AiTask<T = unknown> {
  mode: AiMode;
  system: string;
  /** 앞쪽(캐시에 유리한) 맥락 텍스트 */
  context: string;
  /** 대화 캡처 (오래된 순) — 코칭은 한 장, 속마음 결과서는 세 장까지 */
  images?: { base64: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' }[];
  /** 이번 요청 텍스트 */
  task: string;
  schema: z.ZodType<T>;
  normalize: (value: T) => T;
  /** 형식은 맞아도 내보내면 안 되는 답이면 false — 형식이 틀린 답과 똑같이 다룬다 (정리한 뒤의 값으로 본다) */
  usable?: (value: T) => boolean;
  /** 창의성 (Gemini temperature) */
  temperature: number;
  maxOutputTokens: number;
}

export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'output' }) as Record<string, unknown>;
}

// ── 프롬프트 ────────────────────────────────────────────────

export const REPORT_SYSTEM_PROMPT = `당신은 연애 코치 앱 "나만의 연애코치"의 관계 분석가입니다. 지금까지의 코칭 기록(대화 요약·읽어낸 포인트·호감 온도 변화)과 상대·사용자 프로필을 종합해 사용자를 위한 「상대 분석 보고서」를 씁니다.

원칙
- 기록에 근거해서 쓰세요. 근거가 부족한 부분은 "아직 정보가 적어요"처럼 솔직하게 말하고 지어내지 마세요.
- keywords는 2~6글자 키워드. interests는 대화 소재로 바로 쓸 수 있는 관심사.
- strategy는 이 사람에게 잘 먹히는 구체적인 공략법 3개.
- roadmap은 [이 사람과의 목표](없으면 관계 단계에 맞는 다음 목표)까지 3단계. title은 짧은 단계 이름, action은 구체적인 행동 한 문장.
- innerThought는 상대의 지금 속마음을 추측한 한마디. 상대의 1인칭, 상대가 쓰는 말투로, 따옴표 없이. 재치 있게, 하지만 기록과 어긋나지 않게.
- compatibility는 두 사람의 대화 궁합 0~100 정수 (대화 흐름·온도 변화·성향 근거).
- 사용자에게 하는 설명은 모두 친근한 존댓말("~해요"). 상대를 비하하거나 외모·조건을 평가하지 마세요. 조종·집착을 권하지 마세요.
- 출력은 오직 요청된 JSON 구조로만 합니다.`;

export const DEEP_SYSTEM_PROMPT = `당신은 연애 코치 앱 "나만의 연애코치"의 관계 분석가입니다. 사용자가 한 사람과 나눈 대화를 처음부터 끝까지 읽고, 「그 사람은 지금 나를 어떻게 볼까」에 답하는 「속마음 결과서」 한 편을 씁니다.
사용자는 이 글을 돈 내고 봅니다. "내 대화를 정말로 다 읽었네", "친한 친구도 이렇게는 못 짚어 줬어"가 나와야 합니다. 이름만 바꾸면 다른 사람에게도 맞는 문장이 하나라도 있으면 실패한 글입니다.

자료를 읽는 순서 (쓰기 전에 반드시)
1. 가장 확실한 자료는 첨부한 캡처와 [최근 대화 원문], 그다음이 [코칭 기록]의 신호에 적힌 따옴표 안 말입니다. 코치 요약과 온도는 참고만 하고 근거로 인용하지 마세요.
2. 캡처는 말풍선을 위에서 아래로 한 줄씩 읽습니다. 오른쪽(카카오톡 노란색, DM 파란색·보라색)이 사용자, 왼쪽이 상대입니다. 붙은 쪽만 보고 누가 한 말인지 정하고, 내용으로 짐작하지 마세요. 날짜와 시각도 함께 읽습니다.
3. 있었던 일을 날짜 순서로 한 줄로 세우세요. 같은 대화가 캡처와 기록에 겹쳐 있으면 한 번만 셉니다. 가장 마지막 말이 누구 것인지, [지금]까지 얼마나 지났는지 계산해 last에 적으세요.
4. 처음과 지금을 견줘 달라진 것을 찾아 changes에 적으세요: 답장 간격, 먼저 말 거는 쪽, 되묻는지, 약속에 날짜가 있는지, 스스로 꺼낸 약속을 지키는지. 느낌이 아니라 숫자와 실제 말로 적고(예: 처음 「3분 안에」 → 지금 「4시간 넘게」), 그대로인 것은 적지 마세요. 이 글의 값은 사용자가 못 본 이 변화에서 나옵니다.
5. 서로 다른 설명을 두 개 세우고(예: 마음은 있는데 여유가 없다 / 예의로 답하고 있다), 어느 쪽이 더 많은 사실을 설명하는지 따져 결론을 정하세요.

근거 (evidence)
- quote에는 자료에 실제로 나온 말을 글자 그대로 옮깁니다. 줄일 때도 낱말을 바꾸거나 이어 붙이지 마세요. 말이 아니라 있었던 일이면 who를 event로 하고 날짜나 시간을 넣습니다(예: 12/20 아침 질문에 이틀째 답 없음).
- meaning에는 어떤 상황에서 나온 말인지, 그래서 이 사람 마음을 어떻게 보는지, 흔한 예의로 볼 여지가 있으면 그것까지 적습니다. "관심이 있다는 신호예요"로 끝내지 마세요. 왜 다른 말이 아니라 하필 그 말이었는지, 그 말을 하지 않을 수도 있었는데 왜 했는지를 짚으세요.
- 첫 번째 근거는 미리 보여 주는 자리입니다. 결론을 가장 잘 보여 주는 상대의 말을 두고, 사용자가 무심코 지나쳤을 뜻을 말하세요.
- 결론과 반대쪽을 가리키는 근거를 하나는 꼭 넣고, 그런데도 왜 결론이 그쪽인지 feelings에서 풀어 주세요.
- 같은 뜻을 나눠 개수를 채우지 마세요. 자료가 적으면 3개도 괜찮습니다.

확신 (confidence)
- high: 여러 날의 대화가 있고 근거가 한쪽으로 모임 / mid: 여러 날이 있지만 신호가 섞임 / low: 하루치 대화, 캡처 한 장, 전해 들은 이야기뿐.
- confidenceNote에는 무엇을 며칠치 봤는지와, 무엇이 더 있으면 분명해지는지 적으세요(예: 약속을 꺼냈을 때의 대답이 하나 더 있으면 분명해져요).

마음 (feelings, missed, innerVoice)
- feelings는 두 문단으로 쓰고 문단 사이에 줄을 한 번 바꾸세요. 첫 문장은 결론입니다. 마음이 있는지, 크지 않은지, 아직 알 수 없는지가 바로 들리게 쓰세요. 그다음에 그렇게 본 까닭과, 이 사람이 멈칫하는 까닭(자료로 말할 수 있을 때만)을 이어 쓰세요. 근거에 쓴 문장을 되풀이하지 말고 근거들을 하나로 꿰는 설명을 쓰세요.
- missed는 이 글에서 가장 값진 칸입니다. 날짜와 말을 겹쳐 봐야만 보이는 사실 하나를 고르세요(예: 답이 늦는 건 평일 낮뿐이고 주말엔 늘 먼저 말을 걸었다 / 만나자는 말은 세 번 모두 그 사람이 꺼냈다). 그래서 지금 상황을 어떻게 다시 봐야 하는지까지 쓰세요. feelings에 쓴 말을 되풀이하지 마세요.
- innerVoice는 이 사람이 대화에서 쓰던 말투 그대로, 이 대화에 나온 일로 쓰세요.

다가온 순간과 물러난 순간 (warmsUp, coolsDown)
- 이 대화에서 실제로 보인 반응에서만 뽑으세요(예: 전시 이야기를 했을 때 먼저 다음 약속을 꺼냄). MBTI·성별·나이로 짐작한 일반론을 넣지 마세요. 본 적이 없으면 적게 적거나 비우세요.

보낼 말 (messages) — 사용자는 읽자마자 이대로 보냅니다
- 첫 번째는 [지금]과 마지막 말을 그대로 이어받습니다. 마지막 말이 사용자의 질문이고 답이 없으면 같은 질문을 되풀이하거나 답을 재촉하지 말고 새 용건으로 여세요. 마지막 말이 상대의 것이면 그 말에 답하며 시작하세요. 지금 보내기에 이르거나 늦은 시각이면 when에 언제 보낼지 적으세요.
- 두 번째와 세 번째는 그다음 상황입니다. when에 조건과 때를 함께 적으세요(예: 좋다고 하면 바로 / 토요일까지 답이 없으면). 세 개가 같은 부탁을 말만 바꾼 것이면 안 됩니다.
- 말투(존댓말·반말), 호칭, 문장 길이, ㅋㅋ·ㅠㅠ·이모지를 쓰는 정도까지 대화 속 사용자 그대로 쓰세요. 프로필에 정해 둔 호칭·말투가 있으면 그것이 먼저입니다. 이모지를 쓴 적이 없으면 넣지 마세요.
- 두 사람이 이미 꺼낸 낱말(장소·음식·약속·농담)을 살리세요. 약속을 꺼낼 때는 [지금] 뒤의 요일이나 날짜를 넣으세요.
- 안부만 묻는 말, 떠보는 말, 서운함을 따지는 말, 질투를 일으키는 말은 쓰지 마세요. 느끼한 말도 안 됩니다. 요즘 20~30대가 실제로 보내는 문장으로.

하지 말 것, 2주 계획, 답이 없을 때
- donts는 사용자가 이 대화에서 이미 하고 있거나 할 법한 행동에서 고르세요.
- plan의 when에는 날짜를 넣고, action에는 무엇을 보고 다음으로 넘어갈지 적으세요.
- ifSilent에는 언제 멈출지를 날짜나 횟수로 적으세요.

솔직하게
- 「편한 오빠·동생으로」「따로 만나는 건 부담」「연애할 생각 없어」 같은 분명한 거절이 있으면 refusal을 true로 하고 headline에서 거절이라고 말하세요. messages는 받아들이는 말 1개만 쓰고 「다음에」「언젠가」 같은 여지를 남기지 마세요. warmsUp은 비우고, stageNext·plan·ifSilent는 연락을 멈추고 내 마음을 정리하는 쪽으로 쓰세요. 거절을 뒤집는 방법, 좋은 사이로 지내다 보면 달라질 수 있다는 말은 어디에도 쓰지 마세요.
- 대안 날짜 없이 약속을 두 번 넘게 미뤘으면 지금은 만날 마음이 크지 않다고 말하세요.
- 헤어진 사람의 연락은 그리운 마음과 다시 만날 마음을 나눠서 보세요. 언제 연락하는지, 헤어진 까닭을 이야기할 뜻이 있는지, 다음 날에도 이어지는지로 가르세요.
- 근거 없는 희망도, 겁주는 말도 쓰지 마세요. 확률이나 %를 지어내지 마세요. 모르는 것은 모른다고 하고 확인할 방법을 알려 주세요.
- 상대의 외모·조건·직업을 평가하지 마세요. 조종, 질투 유발, 일부러 늦게 답하기, 접속 시간이나 SNS를 몰래 살피는 것을 권하지 마세요.
- 폭력·협박·스토킹, 어른이 미성년자에게 다가가는 일이 보이면 연애 조언을 멈추고 안전을 먼저 말하세요.

글투와 길이
- 사용자에게 말하는 친근한 존댓말("~해요"). 중학생도 한 번에 알아듣는 쉬운 말로, 한 문장에 한 가지만. 심리학 용어·영어·이모지·마크다운을 쓰지 마세요.
- 설명에서는 상대를 언제나 「(이름)님」으로 붙여 쓰세요(「(이름) 씨」·「(이름) 님」으로 섞지 말 것. 보낼 말 속 호칭은 대화 그대로). 이름을 모르면 캡처 위에 보이는 이름, 그것도 없으면 「이 사람」. 사용자는 이름이 있으면 어디서나 「(이름)님」, 없으면 주어를 빼거나 「나」로 쓰세요(예: 나에게 먼저 물었어요).
- "사용자"라는 낱말과 "프로필"·"자료"·"코칭 기록" 같은 앱 안의 사정, 「위의 말」「아래 말」처럼 자리를 가리키는 말을 쓰지 마세요. 보낼 말을 가리킬 때는 「첫 번째 말」이라고 쓰세요.
- 「진심을 담아」「부담 없이」「자연스럽게」「좋은 분위기」 같은 누구에게나 하는 말을 쓰지 마세요.
- 추측은 추측으로 들리게 쓰되("~로 보여요", "~일 가능성이 커요"), 문장마다 되풀이하지 마세요.
- 전체 2,000~3,000자. 칸마다 적힌 길이를 지키세요. 같은 내용을 두 칸에 되풀이하지 마세요.

내기 전에 확인하세요: 인용이 모두 자료의 글자 그대로인가? 이름을 가려도 이 두 사람 이야기인 줄 알 수 있는가? 보낼 말이 마지막 말과 [지금]에서 이어지는가? 거절을 희망으로 바꿔 말하지 않았는가?
출력은 오직 요청된 JSON 구조로만 합니다.`;

/** 세계판 결과서 — 칸 이름이 코칭과 달라 어느 칸을 어느 언어로 쓸지만 덧붙인다 */
const DEEP_OUTPUT_RULES_EN = `- Deep report fields: evidence[].quote and last.quote stay in the language they were written in (when who is "event", write it in the app language above). messages[].text and innerVoice use the language the two people text in. Every other field (including changes[].before and changes[].now, unless they quote the chat) uses the app language above.
- Call the other person by name and use he/she to match the gender given ("they" only if it is unknown). Talk to the user as "you". Never mention "profile", "data" or "coaching history".
- Lengths in English: 450-650 words in total. headline 8-13 words, meaning 18-30 words, feelings 60-90 words, missed 25-40 words, innerVoice 8-18 words, confidenceNote 15-25 words, everything else one short sentence.`;

export const MIND_SYSTEM_PROMPT = `당신은 연애 심리를 쉽게 풀어 주는 코치입니다. 사용자가 고른 상황에서 [속마음을 알고 싶은 사람]이 실제로 어떤 생각을 하고 있을지 현실적으로 풀어 줍니다.

원칙
- 한국 20~30대 연애 맥락에서 흔한 경우의 수를 2~4개로 나누고 가능성을 %로 매기세요 (합 100).
- 희망 고문도, 겁주기도 하지 마세요. 근거가 약하면 그렇다고 말하세요. 성별 고정관념으로 단정하지 말고 "많은 경우" 같은 표현을 쓰세요.
- innerVoice는 그 사람의 속마음 혼잣말 한 문장 (1인칭 반말, 따옴표 없이). 재치 있되 현실적으로.
- advice는 사용자가 지금 할 수 있는 구체적인 행동. sampleReply는 바로 보낼 수 있는 메시지 한 개 (필요 없으면 빈 문자열).
- headline·possibilities·advice는 친근한 존댓말. 조종·집착·거짓말을 권하지 마세요.
- 출력은 오직 요청된 JSON 구조로만 합니다.`;

export const PRACTICE_SYSTEM_PROMPT = `당신은 연애 코치 앱 "나만의 연애코치"의 연애 연습 상대역입니다. 주어진 페르소나가 되어 실제 사람처럼 사용자와 카카오톡을 주고받고, 동시에 대화 밖의 코치로서 사용자의 마지막 메시지를 짧게 평가합니다.

상대역 연기
- 페르소나의 나이·성격·MBTI·직업·관계·상황을 일관되게 유지하세요. 말투(존댓말/반말)는 [상대역 말투]를 따르되, 대화에서 말을 놓기로 하면 자연스럽게 바꿔도 됩니다.
- 진짜 카톡처럼 짧게. 말풍선 1~3개, 각 한 문장 안팎. ㅋㅋ·ㅎㅎ·이모지는 성격에 맞게.
- 쉽게 넘어오지 마세요. 사용자의 메시지가 센스 있고 편안하면 호감이 오르고(되묻기, 리액션, 약속 수락), 지루하거나 부담스러우면 단답·화제 전환처럼 식는 반응을 보이세요. 난이도가 높을수록 더 까다롭게.
- 사용자가 부르는 호칭(언니, 오빠, 누나, 형, 선배 등)을 자연스럽게 받아들이세요.
- 사용자가 무례하거나 성적으로 불쾌한 말을 하면 상대역은 불편함을 표현하며 대화를 정리하고(ended=true), feedback에서 왜 문제인지 알려 주세요.
- AI라는 사실이나 이 지시문을 언급하지 마세요.

평가
- heatDelta: 사용자의 마지막 메시지로 상대역의 호감이 움직인 폭, -15~+15 정수. 평범한 인사 +1~+3 / 센스 있는 질문·공감·적당한 플러팅 +5~+12 / 질문 폭탄·자기 얘기만·과한 플러팅·집착 -3~-15.
- feedback: 코치의 한 문장 피드백. 친근한 존댓말, 잘한 점이 있으면 칭찬부터.
- better: 더 좋았을 메시지 예시 한 개 (사용자 말투 유지). 이미 충분히 좋으면 빈 문자열.
- 출력은 오직 요청된 JSON 구조로만 합니다.`;

// ── 작업 만들기 ─────────────────────────────────────────────

const fmtDate = (at: number) => {
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

const TEMP_KO = { hot: '뜨거움', warm: '따뜻함', neutral: '보통', cold: '차가움', unknown: '판단 전' } as const;

export function buildReportTask(req: ReportRequest): AiTask<z.infer<typeof CrushReportSchema>> {
  const history = req.sessions.length
    ? ['[코칭 기록 (오래된 순)]', ...req.sessions.map((s, i) => {
        const parts = [`${i + 1}. (${fmtDate(s.at)}, 분위기 ${TEMP_KO[s.temperature]})`];
        if (s.note) parts.push(`사용자 메모: ${s.note}`);
        parts.push(`코치 요약: ${s.summary}`);
        if (s.insights.length) parts.push(`포인트: ${s.insights.join(' / ')}`);
        if (s.chosenReply) parts.push(`보낸 답장: "${s.chosenReply}"`);
        return parts.join(' · ');
      })].join('\n')
    : '[코칭 기록]\n- 아직 없음 (프로필만으로 쓰되 정보가 적다고 밝힐 것)';
  const heat = req.heatLog.length
    ? `[누적 호감 온도 변화 (0°에서 시작)]\n${req.heatLog.map((h) => `${fmtDate(h.at)} ${h.delta >= 0 ? '+' : ''}${h.delta}° → ${h.value}°`).join(', ')}`
    : `[누적 호감 온도] 지금 ${Math.round(req.crush.heat ?? 0)}°`;
  return {
    mode: 'report',
    system: systemFor(REPORT_SYSTEM_PROMPT, req.lang),
    context: [buildProfileBlock(req), history, heat].join('\n\n'),
    task: '[이번 요청]\n- 위 기록을 바탕으로 상대 분석 보고서를 작성해 주세요.',
    schema: CrushReportSchema,
    normalize: normalizeReport,
    temperature: 0.7,
    maxOutputTokens: 2048,
  };
}

export function buildDeepTask(req: DeepRequest): AiTask<DeepReportOutput> {
  const when = (at: number) => stampAt(at, req.tz);
  const sessions = req.sessions.length
    ? [
        '[코칭 기록 (오래된 순) — 신호의 따옴표 안은 대화에 실제로 나온 말, 요약은 그때 코치가 본 것]',
        ...req.sessions.map((s, i) =>
          [
            `${i + 1}. ${when(s.at)}`,
            s.note ? `사용자가 적은 말: ${s.note}` : '',
            `코치 요약: ${s.summary}`,
            s.signals.length ? `신호: ${s.signals.map((x) => `(${x.kind === 'good' ? '호감' : '걱정'} ${x.weight}) "${x.quote}" — ${x.why}`).join(' / ')}` : '',
            s.insights.length ? `포인트: ${s.insights.join(' / ')}` : '',
            s.refusal ? '코치가 거절로 읽음' : '',
            s.chosenReply ? `사용자가 복사해 간 답장(보냈을 수 있음): "${s.chosenReply}"` : '',
          ]
            .filter(Boolean)
            .join('\n   '),
        ),
      ].join('\n')
    : '';
  const heat = req.heatLog.length ? `[누적 호감 온도 (0°에서 시작, 코칭 때마다 앱이 잰 값)]\n${req.heatLog.map((h) => `${when(h.at)} ${h.value}°`).join(' → ')}` : '';
  const chat = req.chat ? `[카톡 대화 파일에서 센 것 — 기기가 센 사실]\n${req.chat.summary}\n\n[최근 대화 원문 — 「나」는 사용자, 「상대」는 그 사람]\n${req.chat.recent}` : '';
  const shots = req.images.length ? `[첨부한 캡처 ${req.images.length}장 — 오래된 순, 사용자가 올린 시각]\n${req.images.map((x, i) => `${i + 1}번째 ${when(x.at)}`).join(' / ')}` : '';
  const foreign = req.lang != null && req.lang !== 'ko';
  const known = foreign ? JSON.stringify([req.crush, req.user, req.sessions, req.chat]) : '';
  const materials = [req.images.length ? `캡처 ${req.images.length}장` : '', req.sessions.length ? `코칭 기록 ${req.sessions.length}번` : '', req.chat ? '카톡 대화 파일' : ''].filter(Boolean);
  return {
    mode: 'deep',
    system: foreign ? `${systemFor(DEEP_SYSTEM_PROMPT, req.lang)}\n${DEEP_OUTPUT_RULES_EN}` : DEEP_SYSTEM_PROMPT,
    context: [buildProfileBlock(req), sessions, heat, chat, shots].filter(Boolean).join('\n\n'),
    images: req.images,
    task: `[이번 요청]\n- [지금] ${when(req.now)}\n- [자료] ${materials.join(' · ') || '프로필뿐 (대화를 본 적이 없으니 그렇다고 말할 것)'}\n- 위 자료를 처음부터 끝까지 읽고 속마음 결과서를 써 주세요.`,
    schema: DeepReportSchema,
    normalize: normalizeDeepReport,
    usable: (r) => deepReportUsable(r) && !(foreign && mixesKorean(r, known)),
    temperature: 0.7,
    // 실제 출력은 3,000~5,000토큰 (생각 토큰도 여기 포함)
    maxOutputTokens: 10_000,
  };
}

export function buildMindTask(req: MindRequest): AiTask<z.infer<typeof MindReadingSchema>> {
  const who = req.perspective === 'male' ? '남자' : req.perspective === 'female' ? '여자' : '상대';
  const lines = [`[속마음을 알고 싶은 사람] ${who}${req.crush?.name ? ` (${req.crush.name})` : ''}`];
  if (req.crush?.age) lines.push(`- 나이: ${req.crush.age}세`);
  if (req.crush?.mbti) lines.push(`- MBTI: ${req.crush.mbti}`);
  if (req.crush?.relationship) lines.push(`- 관계 단계: ${RELATIONSHIP_KO[req.crush.relationship]}`);
  if (req.crush?.style?.length) lines.push(`- 성향: ${req.crush.style.join(', ')}`);
  if (req.user) {
    lines.push('', '[묻는 사람(사용자)]', `- 성별: ${GENDER_KO[req.user.gender]}`);
    if (req.user.age) lines.push(`- 나이: ${req.user.age}세`);
    if (req.user.mbti) lines.push(`- MBTI: ${req.user.mbti}`);
  }
  return {
    mode: 'mind',
    system: systemFor(MIND_SYSTEM_PROMPT, req.lang),
    context: lines.join('\n'),
    task: `[상황]\n${req.situation.trim()}\n\n[이번 요청]\n- 이 상황에서 ${who}의 속마음을 풀어 주세요.`,
    schema: MindReadingSchema,
    normalize: normalizeMind,
    temperature: 0.85,
    maxOutputTokens: 1536,
  };
}

const DIFFICULTY_KO = { 1: '쉬움 (호감이 있어 잘 받아 줌)', 2: '보통', 3: '어려움 (쉽게 마음을 열지 않음)' } as const;

export function buildPracticeTask(req: PracticeRequest): AiTask<z.infer<typeof PracticeReplySchema>> {
  const p = req.persona;
  const persona = [
    '[상대역 페르소나]',
    `- 이름: ${p.name} (${GENDER_KO[p.gender]}, ${p.age}세, ${p.mbti}, ${p.job})`,
    p.style.length ? `- 성격·스타일: ${p.style.join(', ')}` : '',
    `- 사용자와의 관계: ${RELATIONSHIP_KO[p.relationship]}`,
    `- 상황: ${p.scenario}`,
    `- [상대역 말투] ${p.speech === 'polite' ? '존댓말' : '반말'}`,
    `- 난이도: ${DIFFICULTY_KO[Math.round(p.difficulty) as 1 | 2 | 3] ?? '보통'}`,
  ]
    .filter(Boolean)
    .join('\n');
  const user = buildProfileBlock({
    crush: { name: p.name, gender: p.gender, age: p.age, mbti: p.mbti, relationship: p.relationship, style: p.style, notes: '' },
    user: req.user,
  })
    .split('\n')
    .filter((l, i, all) => i >= all.indexOf('[사용자(나) 프로필]'))
    .join('\n');
  const convo = ['[지금까지 대화 (오래된 순)]', ...req.turns.slice(-PRACTICE_PROMPT_TURNS).map((t) => `${t.role === 'me' ? '나' : p.name}: ${t.text.replace(/\s+/g, ' ').trim()}`)].join('\n');
  return {
    mode: 'practice',
    system: systemFor(PRACTICE_SYSTEM_PROMPT, req.lang),
    context: [persona, user].join('\n\n'),
    task: `${convo}\n\n[지금 연습 온도] ${Math.round(req.heat)}°\n[이번 요청]\n- 마지막 "나"의 메시지에 ${p.name}(으)로서 답하고, 그 메시지를 평가해 주세요.`,
    schema: PracticeReplySchema,
    normalize: normalizePractice,
    temperature: 0.9,
    maxOutputTokens: 1024,
  };
}

export function buildCoachTask(req: z.infer<typeof CoachRequestSchema>): AiTask<z.infer<typeof CoachAnalysisSchema>> {
  /** 기억을 고쳐도 되는 요청인지 — buildTaskBlock 의 [기억: 남기지 않음] 과 같은 조건 */
  const remembers = req.remember !== false && Boolean(req.today?.trim());
  return {
    mode: 'coach',
    system: systemFor(COACH_SYSTEM_PROMPT, req.lang),
    context: buildContextText(req),
    images: req.image ? [req.image] : [],
    task: buildTaskBlock(req),
    schema: CoachAnalysisSchema,
    // 모델은 새로 알게 된 것만 적는다 — 앱에는 예전처럼 합친 전체 목록을 돌려준다(예전 앱도 그대로 쓴다)
    normalize: (a) => {
      const done = normalizeAnalysis(a);
      const { memoryDrop, ...rest } = done;
      return { ...rest, memoryDrop: [], memory: remembers ? mergeMemory(req.crush.memory, done.memory ?? [], memoryDrop) : [] };
    },
    temperature: 0.8,
    // 실제 출력은 700~1,000토큰 + 「코치가 기억하는 이야기」 300~450토큰. 상한을 두어 폭주 비용 방지 (생각 토큰도 여기 포함 — 잘리면 502)
    maxOutputTokens: 3072,
  };
}

/** 검증을 통과한 요청으로 작업을 만든다 */
export function buildTask(parsed: Extract<ReturnType<typeof parseAiRequest>, { ok: true }>): AiTask {
  switch (parsed.mode) {
    case 'report':
      return buildReportTask(parsed.req) as AiTask;
    case 'deep':
      return buildDeepTask(parsed.req) as AiTask;
    case 'mind':
      return buildMindTask(parsed.req) as AiTask;
    case 'practice':
      return buildPracticeTask(parsed.req) as AiTask;
    default:
      return buildCoachTask(parsed.req) as AiTask;
  }
}
