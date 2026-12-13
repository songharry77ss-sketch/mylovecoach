// 드라마 릴스(drama-reel) 검사·기본 소리 시험 — node --test tools/social-make/drama-reel.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { bankProblems } from './bank.mjs';
import { dramaCues } from './formats/drama-reel.mjs';

const sample = () => JSON.parse(readFileSync(new URL('./samples/wedding-series.json', import.meta.url), 'utf8')).items[0];
const problems = (change) => {
  const it = sample();
  change(it);
  return bankProblems([it]).join('\n');
};

test('예시 대본은 검사를 통과한다', () => assert.deepEqual(bankProblems([sample()]), []));

test('정직 표시 — AI 장면·지어낸 이야기를 캡션에서 빼거나 실화라고 쓰면 막는다', () => {
  assert.match(problems((it) => (it.caption = '이야기는 지어냈어요')), /AI로 만든/);
  assert.match(problems((it) => (it.caption = '사람 장면은 AI로 만든 연출')), /지어낸 이야기/);
  assert.match(problems((it) => (it.caption += ' 실화임')), /실화/);
});

test('앱 장면은 딱 하나, 첫 장면은 얼굴, 추천 답장은 앱 뒤에서만', () => {
  assert.match(problems((it) => it.scenes.splice(2, 1)), /앱 장면/);
  assert.match(problems((it) => it.scenes.unshift(it.scenes.splice(2, 1)[0])), /첫 장면/);
  assert.match(problems((it) => { delete it.scenes[0].notify; it.scenes[0].reply = true; }), /앱 장면 뒤에서만/);
});

test('기본 소리 — 알림에 띠링, 반전에 둥, 보낸 답장에 톡', () => {
  const scenes = [{ notify: {} }, { punch: true }, { app: true }, { reply: true }];
  const clips = [{ seconds: 3, pop: 0.3 }, { seconds: 2, pop: null }, { seconds: 8 }, { seconds: 3, pop: 0.35 }];
  assert.deepEqual(dramaCues(scenes, clips), [{ at: 0.3, sfx: 'ding' }, { at: 3, sfx: 'sting' }, { at: 13.35, sfx: 'pop' }]);
});

test('자막은 긴 줄에 맞춰 커지고(78~112px), 화면 밖으로 나가지 않는다', async () => {
  const { captionSize } = await import('./formats/drama-reel.mjs');
  assert.equal(captionSize('짧게'), 112);
  assert.ok(captionSize('결혼식 전날 밤\n전남친한테 온 카톡') >= 90);
  assert.equal(captionSize('아주아주아주아주 긴 자막을 한 줄로 써 버린 경우'), 78);
});
