/**
 * 속마음 결과서 — 그 사람과의 대화를 한 번에 읽고 「지금 나를 어떻게 보는지 · 그렇게 본 근거 · 다음에 할 일」을 정리한 한 건짜리 결과물.
 * 앱과 서버가 같이 쓰므로 zod 만 쓰는 순수 TS 로 둔다 (요청·지시문은 ai-tasks).
 *
 * 먼저 다 만들어 두고 앞부분(headline·confidence·첫 근거)만 보여 준 뒤, 결제하면 그 자리에서 나머지를 연다 —
 * 「결제했는데 못 봤다」가 이런 상품 낮은 평점의 절반이라(시장 조사) 만들기와 결제를 떼어 놓았다.
 */
import { z } from 'zod';

import { scoreFromSignals } from './coach-schema';

const line = (what: string) => z.string().describe(what);

export const DeepEvidenceSchema = z.object({
  kind: z.enum(['good', 'bad']).describe('마음이 있다고 볼 근거면 good, 걱정되는 근거면 bad'),
  who: z.enum(['them', 'me', 'event']).describe('quote 를 말한 사람. 상대 them / 사용자 me. 말이 아니라 있었던 일(답이 없음·시각·간격)이면 event'),
  quote: line('대화에 실제로 나온 말을 글자 그대로 (40자 안쪽). event 면 있었던 일을 날짜·시간과 함께 짧게. 지어내지 말 것'),
  meaning: line('어떤 상황에서 나온 말이고, 이 사람 마음에 대해 무엇을 알려 주는지. 60~110자'),
  weight: z.number().describe('1 = 흔한 예의일 수 있음, 2 = 뚜렷함, 3 = 아주 뚜렷함(직접 표현·날짜까지 정한 약속·분명한 거절)'),
});
export type DeepEvidence = z.infer<typeof DeepEvidenceSchema>;

export const DeepReportSchema = z.object({
  // 맨 앞의 세 칸은 결론보다 먼저 쓰게 한다 — 사실을 다 꺼내 놓은 뒤에 결론을 정하도록 (코칭의 lastTurn 과 같은 까닭)
  last: z
    .object({
      who: z.enum(['me', 'them', 'none']).describe('가장 마지막 말을 한 사람. 사용자 me / 상대 them / 자료에 없으면 none'),
      quote: line('그 말 그대로 (40자 안쪽). 없으면 빈 글'),
      ago: line('[지금]까지 지난 시간. 15자 안쪽 (예: 37시간째 답이 없어요 / 사흘 전이에요). 알 수 없으면 빈 글'),
    })
    .describe('자료 전체에서 가장 마지막 말'),
  changes: z
    .array(z.object({ what: line('무엇이 (예: 답장 간격 / 먼저 말 거는 쪽 / 약속 이야기). 10자 안쪽'), before: line('처음엔 어땠는지. 숫자나 실제 말로 25자 안쪽'), now: line('지금은 어떤지. 숫자나 실제 말로 25자 안쪽') }))
    .describe('처음과 지금을 견줘 달라진 것 2~3개. 좋아진 것도 나빠진 것도. 하루치 대화뿐이면 빈 배열'),
  evidence: z.array(DeepEvidenceSchema).describe('근거 4~6개. 결론을 가장 잘 보여 주는 상대의 말부터. 결론과 반대쪽 근거도 하나는 꼭'),
  refusal: z.boolean().describe('상대가 거절·부담·연락 중단을 분명히 말했으면 true'),
  headline: line('한마디 결론. 30~45자 (예: 호감은 분명한데 먼저 다가오기를 망설이는 쪽이에요)'),
  confidence: z.enum(['low', 'mid', 'high']).describe('자료가 얼마나 충분한지. 하루치 대화·캡처 한 장·전해 들은 이야기뿐이면 low'),
  confidenceNote: line('무엇을 며칠치 보고 썼는지, 무엇이 더 있으면 분명해지는지. 50~80자'),
  feelings: line('지금 이 사람이 나를 어떻게 보고 있는지. 첫 문장이 결론, 이어서 근거들을 하나로 꿰는 설명과 이 사람이 멈칫하는 까닭. 230~330자'),
  missed: line('사용자가 놓치고 있을 것 하나 — 자료에는 있는데 스스로는 알아채기 어려운 사실과, 그래서 무엇이 달라지는지. 2~3문장, 90~150자'),
  innerVoice: line('이 사람이 속으로 할 법한 혼잣말 1~2문장. 1인칭, 이 사람 말투, 따옴표 없이. 30~60자'),
  warmsUp: z.array(z.string()).describe('이 사람이 한 걸음 다가왔던 순간 2~3개. 무슨 말·일에 어떻게 반응했는지 한 문장씩, 55자 안쪽. 없으면 빈 배열'),
  coolsDown: z.array(z.string()).describe('이 사람이 한 걸음 물러났던 순간 1~2개. 무엇 앞에서 물러났는지 한 문장씩, 55자 안쪽'),
  stageNow: line('지금 두 사람 사이 한 문장'),
  stageNext: line('다음 단계로 가려면 무엇이 필요한지 한 문장'),
  messages: z
    .array(
      z.object({
        when: line('언제·어떤 때 보낼지. 때나 조건 하나만, 20자 안쪽 (예: 내일(목) 점심쯤 / 좋다고 하면 바로)'),
        text: line('그대로 보낼 수 있는 메시지. 사용자의 말투·호칭·문장 길이 그대로'),
        why: line('왜 통하는지 한 구절. 25자 안쪽'),
      }),
    )
    .describe('지금부터 차례로 보낼 말 3개. refusal 이 true 면 받아들이는 말 1개'),
  donts: z.array(z.object({ dont: line('하지 말 것 한 구절'), instead: line('대신 할 것 한 구절') })).describe('이 사람에게 특히 하지 말 것 2개'),
  plan: z.array(z.object({ when: line('날짜 (예: 12/24~26)'), action: line('할 일과 무엇을 보고 다음으로 갈지 한 문장') })).describe('오늘부터 2주 계획 3~4단계'),
  ifSilent: line('답이 없거나 짧아지면 어떻게 하고 언제 멈출지 1~2문장'),
});
export type DeepReportOutput = z.infer<typeof DeepReportSchema>;

/** 화면이 쓰는 결과서 — 관심도 숫자는 모델이 짓지 않고 근거의 세기로 계산한다 (코칭과 같은 식, 자료가 적으면 가운데로 당긴다) */
export interface DeepReport extends DeepReportOutput {
  score: number | null;
}

const clean = (list: readonly string[], max: number) => list.map((s) => s.trim()).filter(Boolean).slice(0, max);
/** 인용·보낼 말은 화면이 말풍선으로 그리므로, 글 전체를 감싼 따옴표를 뗀다 (글 가운데 따옴표는 그대로) */
const unquote = (s: string) => s.trim().replace(/^[「『"“'‘]([^「」『』"“”'‘’]*)[」』"”'’]$/, '$1').trim();

/** 미리 보여 주는 첫 근거는 상대가 한 말이어야 한다 — 「답이 없음」 같은 일로 시작하면 상대의 말을 맨 앞으로 옮긴다 */
function quoteFirst(evidence: DeepEvidence[]): DeepEvidence[] {
  const at = evidence.findIndex((e) => e.who === 'them');
  return at > 0 && evidence[0].who === 'event' ? [evidence[at], ...evidence.slice(0, at), ...evidence.slice(at + 1)] : evidence;
}

/** 띄어쓰기·문장부호·ㅋㅋㅠㅠ 를 뺀 말 */
const bare = (s: string) => s.toLowerCase().replace(/[\s.,!?~…·:;'"“”‘’「」『』()ㅋㅎㅠㅜ-]/g, '');
/** 이보다 짧은 말(「네」「잘자」)은 다른 말 속에 들어 있어도 같은 말로 보지 않는다 */
const SAME_LINE_MIN = 5;

/** 같은 말을 옮긴 근거인지 — 한쪽을 더 길게 잘라 옮긴 것까지 (「…부담스러워요」 와 「…부담스러워요 죄송해요」) */
function sameLine(a: DeepEvidence, b: DeepEvidence): boolean {
  if (a.quote === b.quote) return true;
  if (a.who !== b.who) return false;
  const [short, long] = [bare(a.quote), bare(b.quote)].sort((x, y) => x.length - y.length);
  return (short !== '' && short === long) || (short.length >= SAME_LINE_MIN && long.includes(short));
}

/** 한 마디를 둘로 나눠 개수를 채우지 않게 — 겹치면 더 뚜렷한 근거 하나만 남긴다 (같으면 먼저 쓴 것) */
function distinct(evidence: DeepEvidence[]): DeepEvidence[] {
  const out: DeepEvidence[] = [];
  for (const e of evidence) {
    const at = out.findIndex((kept) => sameLine(kept, e));
    if (at < 0) out.push(e);
    else if (e.weight > out[at].weight) out[at] = e;
  }
  return out;
}

/** 캡처 한 장으로 좋은 말만 넷 모이면 77% 가 나온다 — 확신이 낮다고 적으면서 숫자만 높지 않게 */
const LOW_CONFIDENCE = 0.6;

export function normalizeDeepReport(r: DeepReportOutput): DeepReport {
  const evidence = quoteFirst(
    distinct(r.evidence.map((e) => ({ ...e, quote: unquote(e.quote), meaning: e.meaning.trim(), weight: Math.min(3, Math.max(1, Math.round(e.weight) || 1)) })).filter((e) => e.quote && e.meaning)).slice(0, 7),
  );
  const counted = scoreFromSignals(evidence.map((e) => ({ kind: e.kind, quote: e.quote, why: e.meaning, weight: e.weight })), r.refusal);
  return {
    ...r,
    last: { ...r.last, quote: unquote(r.last.quote), ago: r.last.ago.trim() },
    changes: r.changes.filter((c) => c.what.trim() && c.before.trim() && c.now.trim()).slice(0, 3),
    evidence,
    headline: r.headline.trim(),
    confidenceNote: r.confidenceNote.trim(),
    feelings: r.feelings.trim(),
    missed: r.missed.trim(),
    innerVoice: unquote(r.innerVoice),
    // 거절한 사람의 마음을 움직이는 법은 적지 않는다
    warmsUp: r.refusal ? [] : clean(r.warmsUp, 3),
    coolsDown: clean(r.coolsDown, 2),
    messages: r.messages.map((m) => ({ ...m, text: unquote(m.text) })).filter((m) => m.text).slice(0, r.refusal ? 1 : 3),
    donts: r.donts.filter((d) => d.dont.trim()).slice(0, 3),
    plan: r.plan.filter((p) => p.action.trim()).slice(0, 4),
    score: counted != null && r.confidence === 'low' && !r.refusal ? Math.round(50 + (counted - 50) * LOW_CONFIDENCE) : counted,
  };
}

/** 돈을 받아도 되는 결과서인지 — 형식은 맞는데 결론·근거·보낼 말이 빠졌으면 서버는 다음 AI 로 넘기고, 앱은 「다시 만들기」를 보여 준다 */
export const deepReportUsable = (r: DeepReportOutput): boolean =>
  Boolean(r.headline && r.feelings) && r.evidence.length >= (r.refusal ? 1 : 2) && (r.refusal || r.messages.length >= 2);

const HANGUL = /[가-힣]/;
/** 설명 속에 옮긴 한국어 말 — 「…」 “…” '…' */
const QUOTED_KOREAN = /["“”'‘’「『][^"“”'‘’「」『』]*[가-힣][^"“”'‘’「」『』]*["“”'‘’」』]/g;

/** 옮긴 말을 빼고도 절반 넘게 한글인 칸 — 한국어로 쓴 글이다 (이름 한둘이 섞인 것은 아니다) */
function writtenInKorean(field: string): boolean {
  const letters = field.replace(QUOTED_KOREAN, '').replace(/[\s\d.,!?~…·:;'"“”‘’「」『』()/%+–—-]/g, '');
  return (letters.match(/[가-힣]/g)?.length ?? 0) * 2 > letters.length;
}

/**
 * 세계판 결과서에 한국어 설명이 섞였는지 — 지시문과 칸 설명이 한국어라 「언제」「할 일」 같은 칸이 한국어로 나올 수 있다. 섞였으면 돈을 받을 수 없는 글이다.
 * known 은 요청에 실린 글(이름·메모·지난 코칭). 거기에도 대화에도 한글이 없으면 한 글자도 있으면 안 되고,
 * 한국어로 나눈 대화라면 이름과 인용이 섞이는 게 맞으므로 칸이 통째로 한국어일 때만 잡는다
 */
export function mixesKorean(r: DeepReportOutput, known: string): boolean {
  const spoken = [r.last.quote, ...r.evidence.filter((e) => e.who !== 'event').map((e) => e.quote)].join(' ');
  if (!HANGUL.test(spoken) && !HANGUL.test(known)) return HANGUL.test(JSON.stringify(r));
  const written = [r.last.ago, r.headline, r.confidenceNote, r.feelings, r.missed, ...r.warmsUp, ...r.coolsDown, r.stageNow, r.stageNext, r.ifSilent];
  return [
    ...written,
    ...r.changes.map((c) => c.what),
    ...r.evidence.map((e) => e.meaning),
    ...r.messages.flatMap((m) => [m.when, m.why]),
    ...r.donts.flatMap((d) => [d.dont, d.instead]),
    ...r.plan.flatMap((p) => [p.when, p.action]),
  ].some(writtenInKorean);
}
