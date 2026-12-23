/**
 * 비즈라우터 모델별 코칭 속도·답 품질 비교 (2026-12-18 사장님 「바로 재보고 빠른 걸로 바꿔줘」).
 *
 * 운영과 같은 프롬프트(buildTask)·같은 요청 본문(src/lib/ai-backup.ts 의 callBizRouterTask 와 같은 모양)으로
 * 지어낸 예시만 보낸다 (실제 이용자 데이터 없음). 모델마다 예시를 차례로, 모델끼리는 동시에 부른다.
 *
 * ⚠️ 실제 비즈라우터를 불러 돈이 든다 (1번에 약 1~20원, 기본 조합 약 60번 → 1,000원 안쪽).
 *    워크플로 .github/workflows/ai-speed.yml 이 저장소 비밀 BIZROUTER_API_KEY 로 돌린다. 키는 출력하지 않는다.
 *
 * 환경변수
 *   BIZROUTER_API_KEY  필수
 *   BENCH_MODELS       쉼표로 구분한 모델. 뒤에 @low 처럼 붙이면 reasoning_effort 를 같이 보낸다 (생각 줄이기 시험)
 *   BENCH_REPEAT       예시마다 몇 번 (기본 2)
 *   BENCH_OUT          보고서 파일 (기본 ./ai-speed.md)
 */
import fs from 'node:fs';
import path from 'node:path';

import { buildTask, jsonSchemaOf, parseAiRequest, type AiTask } from '../src/lib/ai-tasks';
import { BIZROUTER_API_BASE } from '../src/lib/ai-backup';
import { weakAnswer, type CoachRequest } from '../src/lib/coach-schema';

const KEY = process.env.BIZROUTER_API_KEY?.trim();
if (!KEY) {
  console.error('BIZROUTER_API_KEY 가 없어요.');
  process.exit(1);
}
const DEFAULT_MODELS = [
  'anthropic/claude-haiku-5.5',
  'openai/gpt-6-luna',
  'openai/gpt-6-luna@low',
  'google/gemini-3.5-flash',
  'google/gemini-3.5-flash@low',
  'google/gemini-3.6-flash@low',
  'google/gemini-3.1-flash-lite',
];
const MODELS = (process.env.BENCH_MODELS || DEFAULT_MODELS.join(',')).split(',').map((m) => m.trim()).filter(Boolean);
const REPEAT = Math.max(1, Math.min(5, Number(process.env.BENCH_REPEAT || 2)));
const OUT = process.env.BENCH_OUT || './ai-speed.md';
const TIMEOUT_MS = 90_000;

// ── 지어낸 예시 (scripts/ab-models.ts 와 같은 인물) ─────────────────
const ME = { name: '하늘', gender: 'female' as const, age: 26, mbti: 'ENFP', style: ['리액션 좋음', '이모티콘 애용'], vibes: ['다정한', '센스 있는'], goal: '썸 끝내고 확실하게' };
const TODAY = '12/18(목)';
const fixture = path.resolve(process.cwd(), 'scripts', 'fixtures', 'fake-capture-kakao.jpg');

interface Case {
  id: string;
  label: string;
  body: Record<string, unknown>;
  /** 답장에 들어가야 할 호칭, 캡처 내용(단어 중 하나) */
  expect?: { callName?: string; mentions?: string[] };
}

const CASES: Case[] = [
  {
    id: 'text',
    label: '글만 (호칭 오빠·반말·이모지 빼기)',
    expect: { callName: '오빠' },
    body: {
      crush: { name: '준호', gender: 'male', age: 29, mbti: 'ENTP', relationship: 'talking', style: ['장난기 많음', '답장 빠름'], notes: '동호회에서 만남. 2주째 매일 연락', callName: '오빠', callNameFixed: true, speech: 'casual', speechFixed: true, heat: 35 },
      user: ME,
      tone: 'natural',
      emoji: 'off',
      today: TODAY,
      text: '오빠가 "이번 주 너무 바빠ㅠ" 라고 보냈어. 서운한데 티 안 내고 답하고 싶어',
      history: [],
    },
  },
  {
    id: 'paste',
    label: '붙여 넣은 대화 (소개팅·존댓말)',
    body: {
      crush: { name: '도윤', gender: 'male', age: 31, mbti: 'ISTJ', relationship: 'blind_date', style: ['진지함', '답장 느림'], notes: '지인 소개. 두 번 만남', heat: 22 },
      user: ME,
      tone: 'flirty',
      emoji: 'on',
      today: TODAY,
      text: '도윤: 어제 즐거웠어요\n나: 저도요! 영화 진짜 재밌었어요 ㅎㅎ\n도윤: 네 다음에 또 봬요',
      history: [{ userNote: '영화 보기로 했어!', coachSummary: '약속이 잡혔으니 당일엔 편하게 즐기고, 다음 날 짧게 인사만 해도 충분해요.' }],
    },
  },
];
if (fs.existsSync(fixture)) {
  CASES.push({
    id: 'image',
    label: '캡처 (서연 씨·존댓말·성수동 빵집 팝업)',
    expect: { callName: '서연', mentions: ['빵', '팝업', '토요일', '성수', '소금빵'] },
    body: {
      crush: { name: '서연', gender: 'female', relationship: 'crush', style: [], notes: '', heat: 12 },
      user: { ...ME, gender: 'male', name: '민재' },
      tone: 'natural',
      emoji: 'auto',
      today: TODAY,
      image: { base64: fs.readFileSync(fixture).toString('base64'), mediaType: 'image/jpeg' },
      history: [],
    },
  });
}

// ── 부르기 (callBizRouterTask 와 같은 본문 + 선택한 생각 수준) ─────────
interface Run {
  model: string;
  caseId: string;
  ms: number;
  ok: boolean;
  why?: string;
  outTokens?: number;
  inTokens?: number;
  replies?: string[];
  summary?: string;
  checks?: string[];
}

async function call(spec: string, task: AiTask): Promise<{ ms: number; status: number; body: any }> {
  const [model, effort] = spec.split('@');
  const content: unknown[] = [{ type: 'text', text: task.context }];
  for (const image of task.images ?? []) content.push({ type: 'image_url', image_url: { url: `data:${image.mediaType};base64,${image.base64}` } });
  content.push({ type: 'text', text: task.task });
  const payload = {
    model,
    messages: [
      { role: 'system', content: task.system },
      { role: 'user', content },
    ],
    max_tokens: 16000,
    ...(model.startsWith('google/') ? { temperature: task.temperature } : {}),
    ...(effort ? { reasoning_effort: effort } : {}),
    response_format: { type: 'json_schema', json_schema: { name: `sendit_${task.mode}`, strict: false, schema: jsonSchemaOf(task.schema) } },
  };
  const t0 = Date.now();
  const res = await fetch(`${BIZROUTER_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.json().catch(() => null);
  return { ms: Date.now() - t0, status: res.status, body };
}

async function runOne(spec: string, c: Case): Promise<Run> {
  const parsed = parseAiRequest(c.body);
  if (!parsed.ok) return { model: spec, caseId: c.id, ms: 0, ok: false, why: `예시 형식 오류 ${JSON.stringify(parsed.issues).slice(0, 120)}` };
  const task = buildTask(parsed);
  try {
    const { ms, status, body } = await call(spec, task);
    const u = body?.usage;
    const base = { model: spec, caseId: c.id, ms, inTokens: u?.prompt_tokens, outTokens: u?.completion_tokens };
    if (status !== 200) return { ...base, ok: false, why: `HTTP ${status} ${String(body?.error?.message ?? '').slice(0, 100)}` };
    const text = body?.choices?.[0]?.message?.content ?? '';
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ...base, ok: false, why: `JSON 아님 (finish ${body?.choices?.[0]?.finish_reason})` };
    }
    const checked = task.schema.safeParse(raw);
    if (!checked.success) return { ...base, ok: false, why: '형식 틀림' };
    const a = task.normalize(checked.data) as { summary: string; replies: { text: string }[]; warnings: string[]; temperature: string };
    const weak = parsed.mode === 'coach' ? weakAnswer(parsed.req as CoachRequest, a as never) : null;
    const replies = a.replies.map((r) => r.text);
    const checks: string[] = [];
    if (weak) checks.push(`약한 답(${weak})`);
    if (replies.length !== 3) checks.push(`답장 ${replies.length}개`);
    if (c.expect?.callName && !replies.some((r) => r.includes(c.expect!.callName!))) checks.push(`호칭 「${c.expect.callName}」 없음`);
    if (c.expect?.mentions && !c.expect.mentions.some((m) => JSON.stringify(a).includes(m))) checks.push('캡처 내용 못 읽음');
    return { ...base, ok: !weak, why: weak ? `약한 답 ${weak}` : undefined, replies, summary: a.summary, checks };
  } catch (e) {
    return { model: spec, caseId: c.id, ms: TIMEOUT_MS, ok: false, why: (e as Error).name === 'TimeoutError' ? '시간 초과' : `연결 실패 ${(e as Error).message.slice(0, 80)}` };
  }
}

const q = (a: number[], p: number) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const sec = (ms: number) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)}초` : '-');

async function main() {
  const lines: string[] = [`# 비즈라우터 모델별 코칭 속도·품질 (${new Date().toISOString()})`, '', `예시 ${CASES.map((c) => c.id).join('·')} × ${REPEAT}번`, ''];
  // 쓸 수 있는 모델 이름 (참고용)
  try {
    const res = await fetch(`${BIZROUTER_API_BASE}/models`, { headers: { authorization: `Bearer ${KEY}` } });
    const ids = ((await res.json()) as { data?: { id: string }[] })?.data?.map((m) => m.id) ?? [];
    const pick = ids.filter((id) => /^(google|anthropic|openai)\//.test(id) && /flash|haiku|luna|mini|nano|lite|sonnet/.test(id)).sort();
    lines.push(`쓸 수 있는 가벼운 모델: ${pick.join(', ') || '(목록 못 받음)'}`, '');
  } catch {
    lines.push('모델 목록 못 받음', '');
  }

  const all: Run[] = [];
  await Promise.all(
    MODELS.map(async (spec) => {
      for (let r = 0; r < REPEAT; r++) {
        for (const c of CASES) {
          const run = await runOne(spec, c);
          all.push(run);
          console.log(`${spec} ${c.id} #${r + 1}: ${run.ok ? 'ok' : 'FAIL'} ${sec(run.ms)} out=${run.outTokens ?? '?'} ${run.why ?? ''} ${run.checks?.join(' ') ?? ''}`);
        }
      }
    }),
  );

  lines.push('## 모델별 요약 (성공한 답의 시간)', '');
  const rows = MODELS.map((spec) => {
    const runs = all.filter((r) => r.model === spec);
    const okMs = runs.filter((r) => r.ok).map((r) => r.ms);
    const outs = runs.filter((r) => r.ok && r.outTokens).map((r) => r.outTokens as number);
    const flagged = runs.filter((r) => r.checks?.length).length;
    return { spec, n: runs.length, ok: okMs.length, med: q(okMs, 0.5), p90: q(okMs, 0.9), max: q(okMs, 1), out: q(outs, 0.5), flagged, fails: runs.filter((r) => !r.ok).map((r) => r.why) };
  }).sort((a, b) => (b.ok / b.n - a.ok / a.n) || a.med - b.med);
  for (const r of rows) {
    lines.push(`- **${r.spec}** — 성공 ${r.ok}/${r.n} · 중앙 ${sec(r.med)} · 90% ${sec(r.p90)} · 최장 ${sec(r.max)} · 출력 토큰 중앙 ${r.out || '-'} · 점검 걸림 ${r.flagged}건${r.fails.length ? ` · 실패: ${[...new Set(r.fails)].join(' / ')}` : ''}`);
  }
  lines.push('', '## 예시별 첫 답 (사람이 읽고 품질 판단)', '');
  for (const c of CASES) {
    lines.push(`### ${c.label}`, '');
    for (const spec of MODELS) {
      const r = all.find((x) => x.model === spec && x.caseId === c.id && x.summary);
      if (!r) {
        lines.push(`- **${spec}**: (성공한 답 없음)`);
        continue;
      }
      lines.push(`- **${spec}** (${sec(r.ms)}${r.checks?.length ? ` · ${r.checks.join(', ')}` : ''}): ${r.summary}`);
      for (const t of r.replies ?? []) lines.push(`  - ${t}`);
    }
    lines.push('');
  }
  fs.writeFileSync(OUT, lines.join('\n'));
  console.log(`\n${lines.join('\n')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
