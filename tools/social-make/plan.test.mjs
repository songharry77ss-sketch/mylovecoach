import assert from 'node:assert/strict';
import { test } from 'node:test';

import { kst } from '../lib/social.mjs';
import { WEEK, daysFromTo, firstFreeDay, freeSlots, howMany, nextDay, pickByPattern, pickForDays, pickNext, pollOf } from './plan.mjs';

const it = (id, format) => ({ id, format });

test('다음 날 — 달·해 넘김', () => {
  assert.equal(nextDay('2026-11-30'), '2026-12-01');
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
});

test('포맷이 번갈아 나오게 고른다 (창고 순서 유지, 이미 큐에 있는 건 뺌)', () => {
  const bank = [it('a', 'reel'), it('b', 'reel'), it('c', 'quiz'), it('d', 'reel'), it('e', 'list')];
  assert.deepEqual(pickNext(bank, new Set(), 5).map((x) => x.id), ['a', 'c', 'b', 'e', 'd']);
  assert.deepEqual(pickNext(bank, new Set(['a']), 2, 'quiz').map((x) => x.id), ['b', 'c']);
  // 같은 포맷만 남으면 그대로
  assert.deepEqual(pickNext([it('x', 'reel'), it('y', 'reel')], new Set(), 2, 'reel').map((x) => x.id), ['x', 'y']);
  assert.deepEqual(pickNext(bank, new Set(bank.map((x) => x.id)), 3), []);
});

test('한 주 구성대로 — 포맷이 바닥나면 다른 포맷으로 채움', () => {
  assert.equal(WEEK.filter((f) => f.endsWith('-reel')).length, 4);
  const bank = [it('r1', 'chat-reel'), it('r2', 'chat-reel'), it('p1', 'pick-carousel'), it('k1', 'kkti-pair'), it('k2', 'kkti-pair'), it('l1', 'list-carousel')];
  const pattern = ['chat-reel', 'pick-carousel', 'chat-reel', 'kkti-pair', 'chat-reel', 'list-carousel', 'pick-carousel'];
  // 세 번째 릴스 칸은 릴스가 없어서 바로 앞(kkti)과 다른 첫 항목, 마지막 pick 칸도 바닥 → 남은 kkti
  assert.deepEqual(pickByPattern(bank, new Set(), 7, pattern).map((x) => x.id), ['r1', 'p1', 'r2', 'k1', 'l1', 'k2']);
  assert.deepEqual(pickByPattern(bank, new Set(['r1', 'r2']), 2, pattern).map((x) => x.id), ['p1', 'k1']);
});

test('몇 개 더 넣을지 — 오늘부터 ahead 일 뒤까지만, 몇 번 돌려도 겹치지 않게', () => {
  assert.equal(daysFromTo('2026-11-14', '2026-11-14'), 1);
  assert.equal(daysFromTo('2026-11-14', '2026-11-21'), 8);
  assert.equal(daysFromTo('2026-11-22', '2026-11-21'), 0);
  const fri = kst('2026-11-13 21:30');
  assert.equal(howMany('2026-11-14', fri, 8, 14), 8); // 금요일 밤 처음: 11-14 ~ 11-21
  const sat = kst('2026-11-14 13:00');
  assert.equal(howMany('2026-11-22', sat, 8, 14), 1); // 다음 날 토요일 정기 실행: 11-22 하나만
  assert.equal(howMany('2026-11-22', kst('2026-11-21 13:00'), 8, 14), 8); // 일주일 뒤 토요일
  assert.equal(howMany('2026-11-30', sat, 8, 14), 0); // 이미 충분
  assert.equal(howMany('2026-11-14', kst('2026-12-20 13:00'), 8, 14), 14); // 오래 멈췄으면 최대치까지만
});

test('넣기 시작할 날 — 큐 마지막 피드 다음 날, 지났으면 내일 (스토리는 안 셈)', () => {
  const now = kst('2026-11-13 20:00');
  assert.equal(firstFreeDay([], now), '2026-11-14');
  assert.equal(firstFreeDay([{ at: '2026-11-12 21:00', kind: 'carousel' }], now), '2026-11-14');
  assert.equal(firstFreeDay([{ at: '2026-11-18 21:00', kind: 'reel' }, { at: '2026-11-20 21:00', kind: 'story' }], now), '2026-11-19');
});

test('빈 게시 칸 — 하루 둘(12:30·21:00), 이미 21:00 이 찬 날은 점심만, 스토리는 안 셈', () => {
  const times = ['12:30', '21:00'];
  const entries = [
    { id: 'a', at: '2026-11-18 21:00', kind: 'reel', channel: 'instagram' },
    { id: 'a-story', at: '2026-11-18 21:01', kind: 'story', channel: 'instagram' },
    { id: 'b', at: '2026-11-19 12:30', kind: 'carousel', channel: 'instagram' },
    { id: 'c', at: '2026-11-19 21:00', kind: 'reel', channel: 'instagram' },
  ];
  assert.deepEqual(freeSlots(entries, { from: '2026-11-18', to: '2026-11-20', times }), [
    { day: '2026-11-18', time: '12:30' },
    { day: '2026-11-20', time: '12:30' },
    { day: '2026-11-20', time: '21:00' },
  ]);
  assert.equal(freeSlots(entries, { from: '2026-11-18', to: '2026-11-30', times, max: 4 }).length, 4);
  // 하루 하나 시절 시각(20:00)이 있는 날은 하나만 더
  assert.deepEqual(freeSlots([{ id: 'x', at: '2026-11-21 20:00', kind: 'reel' }], { from: '2026-11-21', to: '2026-11-21', times }), [{ day: '2026-11-21', time: '12:30' }]);
});

test('곧 끝나는 시즌 글은 포맷 순서보다 먼저, 먼저 끝나는 것부터', () => {
  const bank = [it('c1', 'chat-reel'), it('c2', 'chat-reel'), { ...it('ny', 'pick-reel'), from: '2026-12-31', until: '2027-01-02' }, { ...it('eve', 'pick-reel'), until: '2026-12-31' }, { ...it('spring', 'pick-reel'), until: '2027-03-01' }];
  const days = ['2026-12-27', '2026-12-28', '2026-12-31', '2026-12-31'];
  assert.deepEqual(pickForDays(bank, new Set(), days, ['chat-reel']).map((p) => p.item.id), ['c1', 'eve', 'ny', 'c2']);
});

test('캡션 투표 보기 — 고르기 릴스는 보기 그대로, 다른 포맷은 poll 이 있을 때만, 한도를 넘으면 없이', () => {
  const options = ['응 너도 잘 지내', '갑자기 왜? '];
  assert.deepEqual(pollOf({ format: 'pick-reel', options }), ['응 너도 잘 지내', '갑자기 왜?']);
  assert.deepEqual(pollOf({ format: 'chat-reel', poll: ['한다', '안 한다'] }), ['한다', '안 한다']);
  assert.equal(pollOf({ format: 'pick-carousel', options: [{ text: '가' }, { text: '나' }] }), null);
  assert.equal(pollOf({ format: 'pick-reel', options: ['가'.repeat(26), '나'] }), null);
});
