// 드라마 릴스(drama-reel) 검사·카톡방·기본 소리 시험 — node --test tools/social-make/drama-reel.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { bankProblems } from './bank.mjs';
import { captionSize, chatCues, chatStateAt, dramaCues, labelOf } from './formats/drama-reel.mjs';

const sample = () => JSON.parse(readFileSync(new URL('./samples/wedding-series.json', import.meta.url), 'utf8')).items[0];
const problems = (change) => {
  const it = sample();
  change(it);
  return bankProblems([it]).join('\n');
};
const appAt = (it) => it.scenes.findIndex((s) => s.app);

test('예시 대본은 검사를 통과한다', () => assert.deepEqual(bankProblems([sample()]), []));

test('정직 표시 — AI 장면·지어낸 이야기를 캡션에서 빼거나 실화라고 쓰면 막는다', () => {
  assert.match(problems((it) => (it.caption = '이야기는 지어냈어요')), /AI로 만든/);
  assert.match(problems((it) => (it.caption = '사람 장면은 AI로 만든 연출')), /지어낸 이야기/);
  assert.match(problems((it) => (it.caption += ' 실화임')), /실화/);
  assert.match(problems((it) => { it.scenes[0].caption = '이거 실화'; }), /실화/);
});

test('화면 위 안내 글 — 사람은 AI, 카톡방은 연출, 앱은 실제 화면이라고 밝힌다', () => {
  assert.match(labelOf({ still: 'a.jpg' }), /AI로 만든 장면 · 지어낸 이야기/);
  assert.match(labelOf({ chat: {} }), /지어낸 이야기 · 연출한 대화/);
  assert.match(labelOf({ app: true }), /실제 앱 화면/);
});

test('앱 장면은 딱 하나, 첫 장면은 얼굴, 추천 답장은 앱 뒤에서만', () => {
  assert.match(problems((it) => it.scenes.splice(appAt(it), 1)), /앱 장면/);
  assert.match(problems((it) => it.scenes.unshift(it.scenes.splice(appAt(it), 1)[0])), /첫 장면/);
  assert.match(problems((it) => it.scenes.unshift(it.scenes.splice(1, 1)[0])), /첫 장면/);
  assert.match(problems((it) => { it.scenes[0].reply = true; }), /앱 장면 뒤에서만/);
  assert.match(problems((it) => { it.scenes[1].chat.events[0].text = '@reply'; }), /앱 장면 뒤에서만/);
});

test('카톡방 — 순서가 뒤집히거나 장면보다 늦은 말, 한 칸에 두 가지를 막는다', () => {
  assert.match(problems((it) => { it.scenes[1].chat.events[1].at = 0.1; }), /앞의 것보다 늦어야/);
  assert.match(problems((it) => { it.scenes[1].chat.events[2].at = 60; }), /0\.4초 전까지/);
  assert.match(problems((it) => { it.scenes[1].chat.events[0].typing = true; }), /하나만/);
});

test('카톡방 상태 — 치는 중 → 보냄(1) → 읽음 → 입력 중 → 답 → 삭제된 메시지', () => {
  const c = { name: '시우', before: [{ from: 'them', text: '먼저 온 말' }], events: [{ at: 1, from: 'me', text: '@reply', type: 0.8 }, { at: 1.5, read: true }, { at: 2, typing: true }, { at: 3, from: 'them', text: '형 합격' }, { at: 4, deleted: true }, { at: 5, call: '신랑' }] };
  const at = (t) => chatStateAt(c, t, '그래 내일 보자');
  assert.equal(at(0).input, '');
  assert.ok('그래 내일 보자'.startsWith(at(0.6).input) && at(0.6).input.length > 0);
  assert.deepEqual([at(1.2).messages.at(-1).text, at(1.2).messages.at(-1).unread, at(1.2).input], ['그래 내일 보자', true, '']);
  assert.equal(at(1.6).messages.at(-1).unread, undefined);
  assert.ok(at(2.5).dots > 0);
  assert.deepEqual([at(3.5).dots, at(3.5).messages.at(-1).text], [0, '형 합격']);
  // 지우는 건 이 장면에서 온 말만 — 앞서 온 말은 그대로
  assert.deepEqual(at(4.5).messages.map((m) => m.text), ['먼저 온 말', '그래 내일 보자', '삭제된 메시지입니다.']);
  assert.equal(at(5.9).call.name, '신랑');
  assert.deepEqual(chatCues(c).map((x) => x.sfx), ['typing', 'pop', 'ding', 'sting', 'call']);
});

test('기본 소리 — 장면 소리를 영상 시각으로 옮기고, 반전에 둥', () => {
  const scenes = [{ sounds: [{ at: 1.5, sfx: 'buzz' }] }, { punch: true }, { app: true }, { sfx: 'heart' }];
  const clips = [{ seconds: 3 }, { seconds: 2, cues: [{ at: 0.35, sfx: 'ding' }] }, { seconds: 8 }, { seconds: 3 }];
  assert.deepEqual(dramaCues(scenes, clips), [{ at: 1.5, sfx: 'buzz' }, { at: 3, sfx: 'sting' }, { at: 3.35, sfx: 'ding' }, { at: 13, sfx: 'heart' }]);
});

test('자막은 긴 줄에 맞춰 72~96px, 노란 글씨 표시(*)는 크기에 넣지 않는다', () => {
  assert.equal(captionSize('짧게'), 96);
  assert.equal(captionSize('*짧게*'), 96);
  assert.equal(captionSize('아주아주아주아주 긴 자막을 한 줄로 써 버린 경우'), 72);
});
