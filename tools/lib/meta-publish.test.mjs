import assert from 'node:assert/strict';
import { test } from 'node:test';

import { igInsights, igPost } from './meta-publish.mjs';

// 가짜 메타 서버 — 실제 인스타에는 아무것도 보내지 않는다. 처리 완료를 기다리는 시간은 바로 지나가게 한다
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => realSetTimeout(fn, 0, ...rest);

/** answer(경로, 보낸 값) → 응답 JSON (error 가 있으면 400). 그대로 두면 모두 성공. 받은 요청 목록을 돌려준다 */
function fakeMeta(answer = () => undefined) {
  const sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const params = Object.fromEntries(init.body ?? searchParams);
    sent.push({ path: pathname, params });
    const json = answer(pathname, params) ?? { id: 'x1', status_code: 'FINISHED', permalink: 'https://www.instagram.com/reel/TEST/' };
    return { ok: !json.error, status: json.error ? 400 : 200, json: async () => json };
  };
  return { sent, containers: () => sent.filter((s) => s.path.endsWith('/media')).map((s) => s.params) };
}

const reel = { userId: '1', token: 'EAAtest', kind: 'reel', media: ['https://x/reel.mp4'], caption: '너라면?', poll: ['한다', '안 한다'], collaborators: ['team.a'], aiGenerated: true };

test('릴스에 투표·공동 게시·AI 표시를 같이 보낸다', async () => {
  const meta = fakeMeta();
  assert.deepEqual(await igPost(reel), { id: 'x1', url: 'https://www.instagram.com/reel/TEST/', missed: [] });
  const [c] = meta.containers();
  assert.deepEqual([c.poll_attachment, c.collaborators, c.is_ai_generated], ['{"option_a":"한다","option_b":"안 한다"}', '["team.a"]', 'true']);
});

test('거절된 것만 빼고 올리고, 빠진 것을 알려 준다', async () => {
  const meta = fakeMeta((path, p) => (path.endsWith('/media') && p.collaborators ? { error: { message: 'Invalid parameter collaborators' } } : undefined));
  const { missed } = await igPost(reel);
  assert.match(missed.join(), /^공동 게시 \(.*collaborators\)$/);
  const last = meta.containers().at(-1);
  assert.ok(last.poll_attachment && last.is_ai_generated && !last.collaborators);
});

test('투표만 못 붙으면 글은 올라가고 missed 에 남는다 · 인스타 로그인 토큰이면 투표를 보내지 않는다', async () => {
  fakeMeta((path) => (path.endsWith('/media_publish') ? { id: 'x1', caption_add_on_attachment_status: 'POLL_CREATION_FAILURE' } : undefined));
  assert.deepEqual((await igPost(reel)).missed, ['투표 (POLL_CREATION_FAILURE)']);
  const meta = fakeMeta();
  assert.equal((await igPost({ ...reel, token: 'IGtest' })).missed.length, 1);
  assert.equal(meta.containers()[0].poll_attachment, undefined);
});

test('덧붙인 것과 상관없는 거절이면 실패로 끝난다', async () => {
  fakeMeta((path) => (path.endsWith('/media') ? { error: { message: 'Error validating access token' } } : undefined));
  await assert.rejects(igPost(reel), /access token/);
});

test('성과 — 안 되는 지표가 섞여 있어도 나머지 숫자는 받는다', async () => {
  const known = ['impressions', 'views', 'reach', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time'];
  const numbers = (p) => ({ data: p.metric.split(',').map((name) => ({ name, values: [{ value: 7 }] })) });
  // 이 API 판이 모르는 이름이면 되는 지표를 모두 늘어놓는다
  fakeMeta((_, p) => (p.metric.split(',').every((m) => known.includes(m)) ? numbers(p) : { error: { message: `(#100) metric[6] must be one of the following values: ${known.join(', ')}` } }));
  assert.deepEqual(Object.keys(await igInsights('9', 'EAAtest', 'VIDEO')), known.slice(1));
  // 이 게시물 종류에서 안 되는 지표면 그 이름만 나온다
  fakeMeta((_, p) => (p.metric.includes('reels_skip_rate') ? { error: { message: '(#100) The Media Insights API does not support the reels_skip_rate metric for this media product type.' } } : numbers(p)));
  assert.deepEqual(Object.keys(await igInsights('9', 'EAAtest', 'VIDEO')), known.slice(1));
});
