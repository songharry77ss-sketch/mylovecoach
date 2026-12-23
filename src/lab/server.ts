/**
 * 가짜 서버 — 실험실에서는 어떤 요청도 밖으로 나가지 않는다.
 * 코치(/api/coach)는 samples 의 결과를, 나머지 우리 API(이용 기록·팀원 확인 등)는 빈 답을 돌려준다. 그 밖의 주소는 막는다.
 */
import { DEEP, DEEP_EN, MIND, TALK, TALK_EN } from './samples';
import type { LabScenario } from './scenarios';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function coachReply(mode: LabScenario['coach'], body: { mode?: string; lang?: string }): Promise<Response> {
  if (mode === 'waiting') return new Promise(() => {});
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (mode === 'error') return json({ error: 'AI 코치가 잠시 응답하지 않아요. 잠시 후 다시 시도해주세요.' }, 503);
  if (body.mode === 'deep') return json({ result: body.lang ? DEEP_EN : DEEP });
  if (body.mode === 'mind') return json({ result: MIND });
  return json({ analysis: (body.lang ? TALK_EN : TALK).second });
}

export function installServer(coach: LabScenario['coach']) {
  const real = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href);
    if (url.origin === window.location.origin && url.pathname === '/api/coach') return coachReply(coach, JSON.parse(String(init?.body ?? '{}')));
    if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) return json({});
    if (url.origin === window.location.origin || url.protocol === 'data:' || url.protocol === 'blob:') return real(input, init);
    throw new TypeError(`실험실에서는 밖으로 요청하지 않아요: ${url.origin}`);
  };
}
