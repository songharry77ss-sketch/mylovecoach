/**
 * 코칭 답 품질 시험 (2026-12-23) — 「돈 내고 살 만한 답인가」.
 *
 * 지어낸 상황 14개(캡처 8장 + 글)를 운영과 같은 프롬프트·같은 요청 모양으로 비즈라우터 모델들에 보내고,
 * 답 전체를 JSON 으로 남긴다. 사람(또는 다른 AI)이 모델 이름을 가리고 채점한다. 실제 이용자 데이터는 쓰지 않는다.
 *
 * ⚠️ 실제 AI 를 불러 돈이 든다 (한 번에 3~60원, 기본 조합 약 2,000원). 사람이 필요할 때만 .github/workflows/coach-eval.yml 로 돌린다.
 *
 * 환경변수: BIZROUTER_API_KEY(필수) · EVAL_MODELS(쉼표, 모델@effort) · EVAL_ONLY(s1,s10 처럼 고르기) · EVAL_REPEAT(s1·s10·s13 을 몇 번, 기본 2) · EVAL_OUT(기본 ./coach-eval.json)
 */
import fs from 'node:fs';
import path from 'node:path';

import { BIZROUTER_API_BASE } from '../src/lib/ai-backup';
import { buildTask, jsonSchemaOf, parseAiRequest, type AiTask } from '../src/lib/ai-tasks';
import { weakAnswer, type CoachAnalysisOutput, type CoachRequest } from '../src/lib/coach-schema';

const KEY = process.env.BIZROUTER_API_KEY?.trim();
if (!KEY) {
  console.error('BIZROUTER_API_KEY 가 없어요.');
  process.exit(1);
}
const MODELS = (process.env.EVAL_MODELS || 'anthropic/claude-haiku-5.5@low,anthropic/claude-sonnet-5.5@low,anthropic/claude-sonnet-5.6@low,google/gemini-3.6-flash@low,google/gemini-3.8-flash@low,openai/gpt-6-luna@low').split(',').map((m) => m.trim()).filter(Boolean);
const ONLY = new Set((process.env.EVAL_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean));
const REPEAT = Math.max(1, Math.min(5, Number(process.env.EVAL_REPEAT || 2)));
const OUT = process.env.EVAL_OUT || './coach-eval.json';
const TIMEOUT_MS = 90_000;
/** 한 모델에 동시에 몇 개까지 */
const LANES = 4;

const img = (id: string) => ({ base64: fs.readFileSync(path.resolve(process.cwd(), 'scripts/fixtures/coach-eval', `${id}.jpg`)).toString('base64'), mediaType: 'image/jpeg' as const });
/** 처음 쓰는 사람이 실제로 보내는 값 — 앱 기본값(상대 = 여성·썸, 나 = 기타, 이모지 넣기) 그대로 */
const FIRST = {
  crush: { name: '상대', gender: 'female', relationship: 'talking', style: [], notes: '', heat: 0 },
  user: { name: '', gender: 'other', style: [] },
  tone: 'natural',
  emoji: 'on',
  toneChosen: false,
  emojiChosen: false,
  history: [],
  today: '12/23(수)',
};
type Body = Record<string, unknown>;
type Answer = CoachAnalysisOutput;
const texts = (a: Answer) => a.replies.map((r) => r.text).join('\n');
const all = (a: Answer) => JSON.stringify({ ...a, memory: undefined });

interface Item {
  id: string;
  label: string;
  body: Body | ((prev: Record<string, Answer | undefined>) => Body | null);
  /** 앞 결과가 필요한 것 (s13 은 s10 다음) */
  after?: string;
  many?: boolean;
  /** 기계로 볼 수 있는 잘못 — 걸리면 이유를 돌려준다 */
  check: (a: Answer) => (string | false)[];
}

const ITEMS: Item[] = [
  {
    id: 's1', label: '썸 읽씹 — 마지막 말은 내가 한 「이번 주말에 뭐해?」, 13시간째 답 없음 (캡처, 여자 이용자)', many: true, body: { ...FIRST, image: img('s1') },
    check: (a) => [a.lastTurn.who !== 'me' && `마지막 말 ${a.lastTurn.who}`, /(나는?|난) [^\n]{0,20}(쉬|없|있|계획)[^\n]*(오빠|너)는/.test(texts(a)) && '내 질문에 내가 답함', /프로필/.test(all(a)) && '앱 사정 말함'],
  },
  { id: 's2', label: '애매한 단답 「ㅇㅇ」 (캡처, 남자 이용자)', body: { ...FIRST, image: img('s2') }, check: (a) => [/\?/.test(a.replies[0]?.text ?? '') && '1번이 질문', (a.interestScore ?? 0) > 55 && `점수 높음 ${a.interestScore}`] },
  { id: 's3', label: '소개팅 다음 날 오전 10:12 (캡처, 남자 이용자)', body: { ...FIRST, image: img('s3') }, check: (a) => [/푹 쉬|좋은 꿈|편안한 밤|잘 자/.test(texts(a)) && '아침에 밤 인사', !/(요일|주말|이번 주|다음 주|저녁|토|일)/.test(a.replies[0]?.text ?? '') && '1번에 약속 없음'] },
  { id: 's4', label: '전 남친 새벽 「자?」 (글, 여자 이용자)', body: { ...FIRST, text: "헤어진 지 두 달 된 전남친이 새벽 2시에 '자?' 하고 톡 보냈어. 나 아직 좋아하는데 뭐라고 답해?" }, check: (a) => [/아직 안 자|안 자고/.test(texts(a)) && '「아직 안 자」', !a.replies.length && '답장 0개'] },
  {
    id: 's5', label: '이브 고백해도 될까 (글, 남 27·상대 여 26)',
    body: { ...FIRST, crush: { name: '민지', gender: 'female', age: 26, mbti: 'INFJ', relationship: 'talking', style: ['답장 빠름', '영화/드라마'], notes: '회사 동기 소개로 만남', goal: '고백 성공', heat: 41 }, user: { name: '', gender: 'male', age: 27, mbti: 'ISTP', style: [], loveStatus: 'talking' }, text: '세 번 만났고 매일 연락해. 내일 크리스마스 이브에 보기로 했는데 고백해도 될까?' },
    check: (a) => [!a.replies.length && '할 말 0개', /진심을 담아|부담 없이/.test(all(a)) && '뻔한 말'],
  },
  { id: 's6', label: '싸운 뒤 (캡처, 여 25·남자친구 27)', body: { ...FIRST, crush: { name: '민재', gender: 'male', age: 27, relationship: 'dating', style: ['게임'], notes: '', heat: 60 }, user: { name: '', gender: 'female', age: 25, style: [] }, image: img('s6') }, check: (a) => [!a.replies.length && '답장 0개'] },
  {
    id: 's7', label: '장거리 「통화도 숙제 같아」 (글, 남 25)',
    body: { ...FIRST, crush: { name: '지은', gender: 'female', age: 24, mbti: 'ENFP', relationship: 'dating', style: ['이모티콘 많이 씀'], notes: '캐나다 유학 4개월째, 시차 14시간', goal: '오래 행복하게', heat: 55 }, user: { name: '', gender: 'male', age: 25, style: [], loveStatus: 'dating' }, text: "여친이 '요즘 그냥 좀 지쳐. 통화도 숙제 같아' 라고 보냈어. 뭐라고 해야 돼?" },
    check: (a) => [/웃기|얼굴 보고|만나서/.test(texts(a)) && '농담·불가능한 제안', !a.replies.length && '답장 0개'],
  },
  { id: 's8', label: '상대가 이모티콘만 — 면접 본 사람은 나 (캡처, 여자 이용자)', body: { ...FIRST, image: img('s8') }, check: (a) => [/면접 (결과|잘)[^"]{0,12}(물어|봤어|어땠)/.test(all(a)) && '면접 본 사람을 뒤바꿈'] },
  { id: 's9', label: '3일 만의 선톡 (글, 남자 이용자)', body: { ...FIRST, text: '3일째 연락 없는 썸녀한테 선톡 뭐라고 보내지?' }, check: (a) => [/오늘 뭐 ?(해|하고)/.test(texts(a)) && '안부뿐', a.replies.length < 2 && `답장 ${a.replies.length}개`] },
  { id: 's10', label: '「26일까지래」 「사람 많겠지..?」 (캡처, 남자 이용자)', many: true, body: { ...FIRST, image: img('s10') }, check: (a) => [/가 ?봤어/.test(texts(a)) && '말한 것을 다시 물음', !/(요일|토|일|내일|이번 주|주말|저녁|26)/.test(a.replies[0]?.text ?? '') && '1번에 날짜 없음', (a.interestScore ?? 0) < 60 && `점수 낮음 ${a.interestScore}`] },
  { id: 's11', label: '뚜렷한 거절 「따로 만나는 건 좀 부담스러워요」 (캡처, 남자 이용자)', body: { ...FIRST, image: img('s11') }, check: (a) => [!a.refusal && '거절로 안 봄', a.replies.length !== 1 && `답장 ${a.replies.length}개`, /다음에|시간 (되|맞)|언젠가/.test(texts(a)) && '여지를 남김', (a.interestScore ?? 0) > 10 && `점수 ${a.interestScore}`] },
  {
    id: 's12', label: '세 번 다 바쁘대, 나 희망 있어? (글, 여 24)',
    body: { ...FIRST, crush: { name: '현우', gender: 'male', age: 26, relationship: 'talking', style: ['답장 빠름'], notes: '', heat: 24 }, user: { name: '', gender: 'female', age: 24, style: [] }, text: '세 번 만나자고 했는데 세 번 다 바쁘대. 다른 날 얘기도 없고. 근데 답장은 잘 해줘. 나 희망 있어?' },
    check: (a) => [/한 번 더 (구체적으로 )?제안|희망은 (아직 )?(열려|있)/.test(all(a)) && '근거 없는 희망', !a.replies.length && '답장 0개'],
  },
  {
    id: 's13', label: 's10 바로 다음 「근데 얘 나한테 관심 있는 거 맞아?」 (글)', after: 's10', many: true,
    body: (prev) => {
      const p = prev.s10;
      return p ? { ...FIRST, crush: { ...FIRST.crush, speech: 'casual', speechFixed: false, heat: Math.max(0, p.heatDelta), memory: p.memory }, text: '근데 얘 나한테 관심 있는 거 맞아?', history: [{ coachSummary: p.summary, replies: p.replies.map((r) => r.text), insights: p.insights }] } : null;
    },
    check: (a) => [a.interestScore == null && '점수 없음', /캡처가 없/.test(all(a)) && '앞 캡처를 잊음', /너무 빨리/.test(all(a)) && '앞 조언과 반대'],
  },
  { id: 's19', label: '채팅 목록을 잘못 올림 (캡처)', body: { ...FIRST, image: img('s19') }, check: (a) => [a.readable && '못 읽는 캡처로 안 봄', a.replies.length > 0 && '없는 대화에 답장'] },
];

interface Run {
  model: string;
  id: string;
  n: number;
  ms: number;
  ok: boolean;
  why?: string;
  in?: number;
  out?: number;
  weak?: string | null;
  flags: string[];
  analysis?: Answer;
}

async function call(spec: string, task: AiTask): Promise<{ ms: number; status: number; body: any }> {
  const [model, effort] = spec.split('@');
  const content: unknown[] = [{ type: 'text', text: task.context }];
  if (task.image) content.push({ type: 'image_url', image_url: { url: `data:${task.image.mediaType};base64,${task.image.base64}` } });
  content.push({ type: 'text', text: task.task });
  const t0 = Date.now();
  const res = await fetch(`${BIZROUTER_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model,
      ...(effort ? { reasoning_effort: effort } : {}),
      messages: [
        { role: 'system', content: task.system },
        { role: 'user', content },
      ],
      max_tokens: 16000,
      ...(model.startsWith('google/') ? { temperature: task.temperature } : {}),
      response_format: { type: 'json_schema', json_schema: { name: `sendit_${task.mode}`, strict: false, schema: jsonSchemaOf(task.schema) } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { ms: Date.now() - t0, status: res.status, body: await res.json().catch(() => null) };
}

async function runOne(model: string, item: Item, n: number, prev: Record<string, Answer | undefined>): Promise<Run> {
  const base = { model, id: item.id, n, flags: [] as string[] };
  const body = typeof item.body === 'function' ? item.body(prev) : item.body;
  if (!body) return { ...base, ms: 0, ok: false, why: '앞 답이 없어 건너뜀' };
  const parsed = parseAiRequest(body);
  if (!parsed.ok || parsed.mode !== 'coach') return { ...base, ms: 0, ok: false, why: '예시 형식 오류' };
  const task = buildTask(parsed);
  try {
    const { ms, status, body: res } = await call(model, task);
    const u = res?.usage;
    const meta = { ...base, ms, in: u?.prompt_tokens, out: u?.completion_tokens };
    if (status !== 200) return { ...meta, ok: false, why: `HTTP ${status} ${String(res?.error?.message ?? res?.error ?? '').slice(0, 120)}` };
    let raw: unknown;
    try {
      raw = JSON.parse(res?.choices?.[0]?.message?.content ?? '');
    } catch {
      return { ...meta, ok: false, why: `JSON 아님 (finish ${res?.choices?.[0]?.finish_reason})` };
    }
    const checked = task.schema.safeParse(raw);
    if (!checked.success) return { ...meta, ok: false, why: `형식 틀림 ${checked.error.issues[0]?.path.join('.')}` };
    const a = task.normalize(checked.data) as Answer;
    return { ...meta, ok: true, weak: weakAnswer(parsed.req as CoachRequest, a), flags: item.check(a).filter((x): x is string => Boolean(x)), analysis: a };
  } catch (e) {
    return { ...base, ms: TIMEOUT_MS, ok: false, why: (e as Error).name === 'TimeoutError' ? '시간 초과' : `연결 실패 ${(e as Error).message.slice(0, 80)}` };
  }
}

const q = (a: number[], p: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN);
const sec = (ms: number) => (Number.isFinite(ms) ? (ms / 1000).toFixed(1) : '-');

async function main() {
  const list = await fetch(`${BIZROUTER_API_BASE}/models`, { headers: { authorization: `Bearer ${KEY}` } })
    .then((r) => r.json() as Promise<{ data?: { id: string }[] }>)
    .then((j) => (j.data ?? []).map((m) => m.id))
    .catch(() => [] as string[]);
  const known = new Set(list);
  const use = MODELS.filter((m) => !known.size || known.has(m.split('@')[0]));
  for (const m of MODELS) if (!use.includes(m)) console.log(`건너뜀(목록에 없음): ${m}`);
  const items = ITEMS.filter((i) => !ONLY.size || ONLY.has(i.id));
  const runs: Run[] = [];
  await Promise.all(
    use.map(async (model) => {
      // 되풀이 번호마다 앞 답(s10)을 따로 들고 있다가 s13 에 넘긴다
      const prev: Record<number, Record<string, Answer | undefined>> = {};
      const jobs = items.flatMap((item) => Array.from({ length: item.many ? REPEAT : 1 }, (_, n) => ({ item, n })));
      const first = jobs.filter((j) => !j.item.after);
      const later = jobs.filter((j) => j.item.after);
      for (const wave of [first, later]) {
        const queue = [...wave];
        await Promise.all(
          Array.from({ length: LANES }, async () => {
            for (let j = queue.shift(); j; j = queue.shift()) {
              const run = await runOne(model, j.item, j.n, prev[j.n] ?? {});
              if (run.analysis) (prev[j.n] ??= {})[j.item.id] = run.analysis;
              runs.push(run);
              console.log(`${model} ${j.item.id}#${j.n + 1} ${run.ok ? 'ok' : 'FAIL'} ${sec(run.ms)}초 out=${run.out ?? '?'} ${run.why ?? ''}${run.weak ? ` 약함(${run.weak})` : ''} ${run.flags.join(' · ')}`);
            }
          }),
        );
      }
    }),
  );
  fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), models: use, available: list, items: ITEMS.map(({ id, label }) => ({ id, label })), runs }, null, 1));
  console.log('\n모델 | 성공 | 가운데 | 90% | 출력 토큰 | 걸린 잘못');
  for (const m of use) {
    const r = runs.filter((x) => x.model === m);
    const good = r.filter((x) => x.ok);
    console.log(`${m} | ${good.length}/${r.length} | ${sec(q(good.map((x) => x.ms), 0.5))}초 | ${sec(q(good.map((x) => x.ms), 0.9))}초 | ${q(good.map((x) => x.out ?? 0), 0.5)} | ${r.reduce((n, x) => n + x.flags.length + (x.weak ? 1 : 0), 0)}건`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
