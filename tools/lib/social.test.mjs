import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { FEED_PER_DAY, FEED_TIMES, MIN_GAP_HOURS, POST_TIMES, STALE_DAYS, assertAccount, dueEntries, igApiFor, kst, mediaUrl, nextKstDay, normalizeText, pickAudio, pollAttachment, problems, queueProblems, recentAudioIds, reschedule } from './social.mjs';

const carousel = (n, ext = 'jpg') => Array.from({ length: n }, (_, i) => `marketing/social/d3/${String(i + 1).padStart(2, '0')}.${ext}`);
const base = { id: 'd3-ig', at: '2026-11-04 21:00', channel: 'instagram', kind: 'carousel', media: carousel(10), caption: '캡션 #KKTI', approved: true };

test('한국 시간 → UTC', () => {
  assert.equal(kst('2026-11-04 21:00').toISOString(), '2026-11-04T12:00:00.000Z');
  assert.equal(kst('2026-11-05T08:30').toISOString(), '2026-11-04T23:30:00.000Z');
  assert.throws(() => kst('11/4 9pm'), /시간 형식/);
});

test('그림·영상 주소는 커밋에 고정된 GitHub 원본 주소 (한글·공백은 인코딩)', () => {
  assert.equal(mediaUrl('marketing/social/d3/01.jpg', 'abc1234'), 'https://raw.githubusercontent.com/songharry77ss-sketch/mylovecoach/abc1234/marketing/social/d3/01.jpg');
  assert.equal(mediaUrl('/a/릴스 1.mp4', 'abc1234'), 'https://raw.githubusercontent.com/songharry77ss-sketch/mylovecoach/abc1234/a/%EB%A6%B4%EC%8A%A4%201.mp4');
  assert.throws(() => mediaUrl('a.jpg', 'main'), /커밋 해시/);
  assert.throws(() => mediaUrl('../x.jpg', 'abc1234'), /잘못된 경로/);
});

test('항목 검사 — 채널별 제한', () => {
  assert.deepEqual(problems(base), []);
  assert.match(problems({ ...base, media: carousel(11) }).join(), /2~10장/);
  assert.match(problems({ ...base, media: carousel(3, 'png') }).join(), /\.jpg 만/);
  assert.match(problems({ ...base, caption: '가'.repeat(2201) }).join(), /너무 길어요/);
  assert.match(problems({ ...base, caption: Array.from({ length: 6 }, (_, i) => `#t${i}`).join(' ') }).join(), /해시태그는 5개까지/);
  assert.deepEqual(problems({ ...base, caption: Array.from({ length: 5 }, (_, i) => `#t${i}`).join(' ') }), []);
  assert.match(problems({ ...base, kind: 'reel', media: ['a.jpg'] }).join(), /mp4/);
  assert.deepEqual(problems({ ...base, kind: 'reel', media: ['marketing/social/d4/reel.mp4'] }), []);
  assert.deepEqual(problems({ ...base, kind: 'story', media: ['marketing/social/d4/story-1.jpg'], caption: '' }), []);
  assert.deepEqual(problems({ ...base, kind: 'story', media: ['marketing/social/d4/story-2.mp4'], caption: '' }), []);
  assert.match(problems({ ...base, kind: 'story', media: ['a.png'] }).join(), /스토리/);
  assert.match(problems({ ...base, kind: 'story', media: ['a.jpg', 'b.jpg'] }).join(), /스토리/);
  assert.match(problems({ ...base, channel: 'threads', kind: 'story', media: ['a.jpg'] }).join(), /kind/);
  assert.deepEqual(problems({ ...base, channel: 'threads', kind: 'text', media: [], caption: '질문 글' }), []);
  assert.match(problems({ ...base, channel: 'threads', kind: 'text', media: [], caption: 'a '.repeat(260) }).join(), /500자/);
  assert.match(problems({ ...base, channel: 'threads', kind: 'reel' }).join(), /kind/);
  assert.match(problems({ ...base, id: 'Bad Id' }).join(), /id/);
});

test('큐 검사 — id 중복도 잡는다', () => {
  assert.deepEqual(queueProblems({ entries: [base] }), []);
  assert.match(queueProblems({ entries: [base, base] }).join(), /겹쳐요/);
  assert.match(queueProblems({}).join(), /entries/);
});

const ids = (list) => list.map((e) => e.id);
const posts = (...list) => ({ posts: list.map(([id, at]) => ({ id, channel: 'instagram', at: kst(at).toISOString() })) });
/** at 에 실행이 돌아 나온 것을 다 올렸다고 치고 posted 에 적는다 → 올린 id 들 */
const runAt = (q, posted, at) => {
  const out = ids(dueEntries(q, kst(at), posted));
  posted.posts.push(...posts(...out.map((id) => [id, at])).posts);
  return out;
};
/** 그날 여덟 칸을 다 채운 글 (d4-1 … d4-8) */
const fullDay = (d) => POST_TIMES.map((time, i) => ({ ...base, id: `d${d}-${i + 1}`, at: `2026-11-0${d} ${time}` }));

test('올릴 항목 — 허락 · 이미 올림 · 예정 시각부터 · 한 실행에 하나 · 1시간 15분 간격 · 예정 시각 순서', () => {
  const q = {
    entries: [
      base, // 11-04 21:00
      { ...base, id: 'not-approved', approved: false },
      { ...base, id: 'later', at: '2026-11-05 21:00' },
      { ...base, id: 'earlier', at: '2026-11-04 20:00' },
    ],
  };
  assert.equal(MIN_GAP_HOURS, 1.25);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 19:59'))), []);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 20:00'))), ['earlier']);
  // 둘 다 때가 됐어도 한 실행엔 먼저 예정된 것 하나만
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:30'))), ['earlier']);
  // 직전 피드에서 1시간 15분 안이면 쉰다
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:24'), posts(['earlier', '2026-11-04 20:10']))), []);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:25'), posts(['earlier', '2026-11-04 20:10']))), ['d3-ig']);
  // id 집합만 주면 하루 개수·간격은 세지 않는다 (예전 호출 방식)
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:30'), new Set(['earlier']))), ['d3-ig']);
  // 예정일에서 STALE_DAYS 넘게 지난 것은 버린다
  assert.deepEqual(ids(dueEntries({ entries: [base] }, new Date(kst(base.at).getTime() + STALE_DAYS * 86_400_000 + 60_000))), []);
});

test('하루 여덟 편 — 칸마다 예정 순서대로 하나씩, 이틀 이어도 밀리지 않는다', () => {
  assert.deepEqual([FEED_PER_DAY, POST_TIMES.length], [8, 8]);
  const q = { entries: [...fullDay(5), ...fullDay(4)].reverse() }; // 큐에 적힌 순서와 상관없이
  const posted = { posts: [] };
  for (const d of [4, 5]) {
    assert.deepEqual(runAt(q, posted, `2026-11-0${d} 07:30`), []); // 첫 칸 전
    for (const [i, time] of POST_TIMES.entries()) {
      const [h, m] = time.split(':').map(Number);
      // 칸이 열리고 12분 뒤에 올라가도(감시 사슬 10분 + 올리는 시간) 다음 칸은 정각부터 올릴 수 있다
      const minutes = h * 60 + m + (i % 2 ? 0 : 12);
      const at = `2026-11-0${d} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      assert.deepEqual(runAt(q, posted, at), [`d${d}-${i + 1}`], at);
      assert.deepEqual(ids(dueEntries(q, new Date(kst(at).getTime() + 30 * 60_000), posted)), []); // 30분 뒤 다시 깨워도 다음 글을 당기지 않는다
    }
  }
  assert.equal(posted.posts.length, 16);
});

test('아홉 번째는 그날 안 올라가고 다음 날로', () => {
  const ninth = { ...base, id: 'ninth', at: '2026-11-04 20:30' };
  const eight = posts(...['08:00', '09:30', '11:00', '12:30', '14:00', '15:30', '17:00', '18:30'].map((time, i) => [`x${i}`, `2026-11-04 ${time}`]));
  assert.deepEqual(ids(dueEntries({ entries: [ninth] }, kst('2026-11-04 21:30'), { posts: eight.posts.slice(1) })), ['ninth']);
  assert.deepEqual(ids(dueEntries({ entries: [ninth] }, kst('2026-11-04 21:30'), eight)), []);
  assert.deepEqual(ids(dueEntries({ entries: [ninth] }, kst('2026-11-05 08:00'), eight)), ['ninth']);
  // 다음 날도 여덟 칸이 꽉 찼으면 제날짜 글이 먼저 — 밀린 글은 빈 칸이 생길 때까지 기다린다
  const q = { entries: [ninth, ...fullDay(5)] };
  assert.deepEqual(POST_TIMES.flatMap((time) => runAt(q, eight, `2026-11-05 ${time}`)), ids(fullDay(5)));
});

test('한 칸이 늦거나 빠져도 — 그 칸 안에서 다시 깨우면 같은 날 다 올라간다', () => {
  // 20:00 글이 러너 대기로 20:43 에 올라간 날: 21:30 은 간격이 모자라 쉬고, 30분 뒤 다시 깨울 때 올라간다
  const q = { entries: fullDay(4).slice(5) };
  const posted = { posts: [] };
  assert.deepEqual(['20:43', '21:32', '22:04', '23:03', '23:35'].map((time) => runAt(q, posted, `2026-11-04 ${time}`)), [['d4-6'], [], ['d4-7'], [], ['d4-8']]);
});

test('서비스 감시(uptime.yml)가 깨우는 칸 = 게시 칸', () => {
  const yml = readFileSync(new URL('../../.github/workflows/uptime.yml', import.meta.url), 'utf8');
  const slots = /for s in ([\d ]+); do/.exec(yml)?.[1].split(' ').map(Number);
  assert.deepEqual(slots, POST_TIMES.map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))));
});

test('자동 생산 글(12:30·21:00)은 점심 칸과 21:30 칸에 — 사이 칸으로 당겨 나가지 않는다', () => {
  assert.deepEqual(FEED_TIMES, ['12:30', '21:00']);
  const q = { entries: FEED_TIMES.map((time) => ({ ...base, id: time, at: `2026-11-04 ${time}` })) };
  const posted = { posts: [] };
  assert.deepEqual(POST_TIMES.map((time) => runAt(q, posted, `2026-11-04 ${time}`)), [[], [], ['12:30'], [], [], [], ['21:00'], []]);
});

test('예약 실행이 아무 때나 돌아도 — 새벽엔 안 올리고, 놓친 글은 그 뒤 실행이 올린다', () => {
  const q = { entries: [base] };
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 18:55'))), []); // 21:00 항목은 아직
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 23:59'))), ['d3-ig']);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-05 00:17'))), []); // 자정 넘음 (2026-11-11 실제로 17분 늦어 놓친 시각)
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-05 06:59'))), []);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-05 07:00'))), ['d3-ig']); // 다음 날 이어서
});

test('항목의 early 만큼만 일찍 — 저녁에 나가야 하는 시리즈', () => {
  const series = { ...base, id: 'series', early: 3 };
  const q = { entries: [series] };
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 17:59'))), []);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 18:00'))), ['series']);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 20:41'))), ['series']);
  assert.deepEqual(problems(series), []);
  const half = { ...base, early: 0.5 };
  assert.deepEqual(['20:29', '20:30'].map((time) => ids(dueEntries({ entries: [half] }, kst(`2026-11-04 ${time}`)))), [[], ['d3-ig']]);
  assert.deepEqual(problems(half), []);
  assert.ok(problems({ ...series, early: 12 }).some((p) => p.includes('early')));
  assert.ok(problems({ ...series, early: '3' }).some((p) => p.includes('early')));
});

test('스토리는 하루 개수에 세지 않는다', () => {
  const story = { ...base, id: 'd3-story', kind: 'story', media: ['marketing/social/d3/story.jpg'] };
  const q = { entries: [base, story] };
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:00'))), ['d3-ig', 'd3-story']);
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 22:00'), posts(['d3-ig', '2026-11-04 21:00']))), ['d3-story']);
  const q2 = { entries: [{ ...base, id: 'other' }, story] };
  assert.deepEqual(ids(dueEntries(q2, kst('2026-11-04 22:00'), posts(['d3-story', '2026-11-04 21:00']))), ['other']);
});

test('after 가 있으면 그 항목이 올라간 뒤에만', () => {
  const story = { ...base, id: 'd3-story', kind: 'story', at: '2026-11-04 21:01', media: ['marketing/social/d3/story.jpg'], after: 'd3-ig' };
  const q = { entries: [base, story] };
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:30'))), ['d3-ig', 'd3-story']); // 같은 실행에서 릴스 다음
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:00'))), ['d3-ig', 'd3-story']); // 정각에 돌아도 1분 뒤 스토리까지
  assert.deepEqual(ids(dueEntries({ entries: [{ ...base, early: 1 }, story] }, kst('2026-11-04 20:00'))), ['d3-ig', 'd3-story']); // 일찍 여는 릴스면 스토리도 같이
  assert.deepEqual(ids(dueEntries({ entries: [base, { ...story, at: '2026-11-05 16:30' }] }, kst('2026-11-04 21:30'))), ['d3-ig']); // 다음 날로 잡은 스토리는 제 시각에
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-04 21:30'), posts(['other-feed', '2026-11-04 20:20']))), []); // 간격 때문에 릴스가 밀리면 스토리도
  assert.deepEqual(ids(dueEntries({ entries: [story] }, kst('2026-11-04 21:30'))), []); // 릴스가 큐에 없거나 허락 전
  assert.deepEqual(ids(dueEntries(q, kst('2026-11-05 13:00'), posts(['d3-ig', '2026-11-04 23:00']))), ['d3-story']);
  assert.deepEqual(queueProblems({ entries: [story] }), ['d3-story: after 의 d3-ig 가 큐에 없어요']);
  assert.deepEqual(problems({ ...story, after: 'd3-story' }), ['d3-story: after 는 먼저 올라가야 할 다른 항목의 id']);
  assert.deepEqual(queueProblems(q), []);
});

test('같은 글 판단은 공백 차이를 무시', () => {
  assert.equal(normalizeText('a  \nb\n\n\n\nc\r\n'), 'a\nb\n\nc');
});

test('다른 계정 토큰이면 멈춘다', () => {
  assert.doesNotThrow(() => assertAccount('instagram', 'My.LoveCoach', 'my.lovecoach'));
  assert.throws(() => assertAccount('instagram', 'wolha.en', 'my.lovecoach'), /wolha\.en/);
  assert.doesNotThrow(() => assertAccount('instagram', 'anything', ''));
});

const reel = { ...base, id: 'd4-ig-reel', kind: 'reel', media: ['marketing/social/d4/reel.mp4'] };

test('릴스 음원 항목 검사', () => {
  assert.deepEqual(problems({ ...reel, audio: { trending: true, videoVolume: 1, minSeconds: 10 } }), []);
  assert.deepEqual(problems({ ...reel, audio: { id: '587784541076604' } }), []);
  assert.deepEqual(problems({ ...reel, audio: { search: ['체포하겠어 ILLIT', 'IVE'], trending: true, required: false } }), []);
  assert.match(problems({ ...reel, audio: {} }).join(), /id · search · trending/);
  assert.match(problems({ ...reel, audio: { id: 'abc' } }).join(), /audio\.id/);
  assert.match(problems({ ...reel, audio: { trending: true, videoVolume: 0 } }).join(), /videoVolume/);
  assert.match(problems({ ...reel, audio: { trending: true, audioVolume: 101 } }).join(), /audioVolume/);
  assert.match(problems({ ...reel, audio: { search: '' } }).join(), /audio\.search/);
  assert.match(problems({ ...base, audio: { trending: true } }).join(), /릴스에만/);
  assert.match(problems({ ...reel, audio: 'trending' }).join(), /객체/);
});

test('토큰 종류 — IG 로 시작하면 인스타 로그인, 아니면 페이스북 로그인, IG_API 가 있으면 그것', () => {
  assert.equal(igApiFor('IGAAxyz'), 'instagram');
  assert.equal(igApiFor('EAAGxyz'), 'facebook');
  assert.equal(igApiFor('IGAAxyz', 'facebook'), 'facebook');
  assert.equal(igApiFor('EAAGxyz', ''), 'facebook');
  assert.throws(() => igApiFor('EAAG', 'tiktok'), /IG_API/);
});

const songs = [
  { id: '1', title: '체포하겠어 (Preview)', artist: 'ILLIT', durationMs: 25_000 },
  { id: '2', title: 'Love Is All', artist: '검정치마', durationMs: 200_000 },
  { id: '3', title: 'Short Clip', artist: 'X', durationMs: 8_000 },
];

test('음원 고르기 — 검색어 낱말이 제목·가수에 다 있는 첫 곡, 최근에 쓴 곡·짧은 곡은 뺀다', () => {
  assert.equal(pickAudio(songs, { query: '체포하겠어 illit' })?.id, '1');
  assert.equal(pickAudio(songs, { query: '검정치마' })?.id, '2');
  assert.equal(pickAudio(songs, { query: '없는 곡' }), null);
  assert.equal(pickAudio(songs)?.id, '1');
  assert.equal(pickAudio(songs, { avoid: new Set(['1']) })?.id, '2');
  assert.equal(pickAudio(songs, { avoid: new Set(['1', '2']), minSeconds: 10 }), null);
  assert.equal(pickAudio([], {}), null);
});

test('최근에 쓴 음원 id', () => {
  const posted = { posts: [{ id: 'a', audio: { id: '1' } }, { id: 'b' }, { id: 'c', audio: { id: '2' } }, { id: 'd', audio: { id: '3' } }] };
  assert.deepEqual([...recentAudioIds(posted, 2)], ['2', '3']);
  assert.deepEqual([...recentAudioIds({}, 5)], []);
});

test('밀린 일정 다시 잡기 — 지난 글만 가장 가까운 빈 칸으로, 앞날 일정은 그대로', () => {
  assert.equal(nextKstDay('2026-11-30'), '2026-12-01');
  const e = (id, at, more = {}) => ({ id, at, kind: 'reel', channel: 'instagram', ...more });
  const atOf = (queue) => Object.fromEntries(queue.entries.map((x) => [x.id, x.at]));
  const queue = { entries: [e('old', '2026-11-10 21:00'), e('a', '2026-11-14 21:00'), e('a-story', '2026-11-14 21:01', { kind: 'story', after: 'a' }), e('s', '2026-11-14 15:00', { kind: 'story' }), e('b', '2026-11-15 21:00', { kind: 'carousel' }), e('c', '2026-11-16 21:00'), e('six', '2026-11-17 18:00'), e('night', '2026-11-17 21:00')] };
  // 11-17 14시(KST): 15:30 칸부터. 18:00 칸과, 21:00 글이 나갈 21:30 칸은 이미 찬 칸이라 건너뛴다
  const moved = reschedule(queue, kst('2026-11-17 14:00'), { posts: [{ id: 'old' }] });
  const at = atOf(queue);
  assert.equal(at.old, '2026-11-10 21:00'); // 이미 올림
  assert.equal(at.s, '2026-11-14 15:00'); // 딸린 피드가 없는 스토리는 그대로
  assert.deepEqual([at.a, at['a-story'], at.b, at.c, at.six, at.night], ['2026-11-17 15:30', '2026-11-17 15:31', '2026-11-17 20:00', '2026-11-17 23:00', '2026-11-17 18:00', '2026-11-17 21:00']);
  assert.equal(moved.length, 3);
  // 밤 11시면 내일부터, 내일이 꽉 찼으면 그다음 날
  const late = { entries: [e('x', '2026-11-14 21:00')] };
  reschedule(late, kst('2026-11-17 23:00'));
  assert.equal(late.entries[0].at, '2026-11-18 08:00');
  const full = { entries: [e('x', '2026-11-03 21:00'), ...fullDay(4)] };
  reschedule(full, kst('2026-11-03 23:10'));
  assert.equal(full.entries[0].at, '2026-11-05 08:00');
  // 연말 일정에서 허락을 눌러도 크리스마스 글은 제날짜, 때가 지난 시즌 글은 자리를 쓰지 않는다
  const xmas = { entries: [e('eve', '2026-12-23 12:30', { until: '2026-12-23' }), e('drama', '2026-12-23 21:00'), e('next', '2026-12-24 21:00'), e('noon', '2026-12-25 12:30'), e('night', '2026-12-25 21:00')] };
  assert.deepEqual(reschedule(xmas, kst('2026-12-23 23:10')), [{ id: 'drama', from: '2026-12-23 21:00', to: '2026-12-24 08:00' }]);
  assert.deepEqual(atOf(xmas), { eve: '2026-12-23 12:30', drama: '2026-12-24 08:00', next: '2026-12-24 21:00', noon: '2026-12-25 12:30', night: '2026-12-25 21:00' });
});

test('시즌 글 — 날짜 창 밖이면 안 올리고, 끝나는 날이 코앞이면 밀린 글보다 먼저', () => {
  const late = { ...base, id: 'late', at: '2026-12-22 21:00' };
  const xmas = { ...base, id: 'xmas', at: '2026-12-24 12:30', until: '2026-12-24' };
  const newYear = { ...base, id: 'new-year', at: '2026-12-24 12:30', from: '2026-12-31', until: '2027-01-02' };
  const q = { entries: [late, xmas, newYear] };
  assert.deepEqual(ids(dueEntries(q, kst('2026-12-24 12:35'))), ['xmas']); // 때가 있는 글 먼저
  assert.deepEqual(ids(dueEntries(q, kst('2026-12-24 21:05'), posts(['xmas', '2026-12-24 12:35']))), ['late']);
  assert.deepEqual(ids(dueEntries({ entries: [xmas] }, kst('2026-12-25 12:35'))), []); // 때 지난 크리스마스 글은 안 나간다
  assert.deepEqual(ids(dueEntries({ entries: [newYear] }, kst('2026-12-30 21:05'))), []); // 아직 이른 새해 글
  assert.deepEqual(ids(dueEntries({ entries: [newYear] }, kst('2026-12-31 12:35'))), []); // 예정일에서 7일 넘은 글은 여전히 버린다
  assert.match(problems({ ...base, until: '12/24' }).join(), /YYYY-MM-DD/);
});

test('시즌 릴스가 앞지르면 딸린 스토리도 같이', () => {
  const late = { ...base, id: 'late', at: '2026-12-22 21:00' };
  const xmas = { ...base, id: 'xmas', at: '2026-12-24 12:30', until: '2026-12-24' };
  const story = { ...base, id: 'xmas-story', at: '2026-12-24 12:31', kind: 'story', media: ['marketing/social/x/reel.mp4'], after: 'xmas' };
  assert.deepEqual(ids(dueEntries({ entries: [late, story, xmas] }, kst('2026-12-24 12:35'))), ['xmas', 'xmas-story']);
});

test('밀린 글은 오늘 글이 없는 칸에만 — 한 번 밀려도 뒤 글이 줄줄이 밀리지 않게', () => {
  const late = { ...base, id: 'late', at: '2026-12-24 21:00' };
  const noon = { ...base, id: 'noon', at: '2026-12-25 12:30' };
  const night = { ...base, id: 'night', at: '2026-12-25 21:00', early: 1 };
  const q = { entries: [late, noon, night] };
  assert.deepEqual(ids(dueEntries(q, kst('2026-12-25 12:35'))), ['noon']);
  // 빈 칸이 있으면 밀린 글 차례 — 다만 다음 글까지 1시간 15분이 안 남으면 쉰다
  const noonDone = posts(['noon', '2026-12-25 12:35']);
  assert.deepEqual(ids(dueEntries(q, kst('2026-12-25 15:35'), noonDone)), ['late']);
  assert.deepEqual(ids(dueEntries(q, kst('2026-12-25 19:50'), noonDone)), []);
  assert.deepEqual(ids(dueEntries(q, kst('2026-12-25 20:05'), noonDone)), ['night']);
  // 허락 전인 밤 글은 자리를 잡아 두지 않는다
  assert.deepEqual(ids(dueEntries({ entries: [late, { ...night, approved: false }] }, kst('2026-12-25 19:50'))), ['late']);
});

test('캡션 투표 · 공동 게시 검사', () => {
  const four = ['너도!! 그럼 첫 만남은 언제?', '새해 복 많이 받아 ㅎㅎ', '0시 땡 하자마자 보낸 거야?', '(아침에) 이제 봤어 너도!'];
  assert.deepEqual(problems({ ...reel, poll: four }), []);
  assert.deepEqual(JSON.parse(pollAttachment(['한다', '안 한다'])), { option_a: '한다', option_b: '안 한다' });
  assert.match(problems({ ...reel, poll: ['하나'] }).join(), /2~4개/);
  assert.match(problems({ ...reel, poll: ['가'.repeat(26), '나'] }).join(), /25자/);
  assert.match(problems({ ...base, channel: 'threads', kind: 'text', media: [], poll: ['가', '나'] }).join(), /피드·릴스에만/);
  assert.deepEqual(problems({ ...reel, collaborators: ['a.b_1', 'team2'] }), []);
  assert.match(problems({ ...reel, collaborators: ['a', 'b', 'c', 'd'] }).join(), /1~3개/);
  assert.match(problems({ ...base, kind: 'story', media: ['a.jpg'], collaborators: ['a'] }).join(), /피드·릴스에만/);
  assert.match(problems({ ...reel, ai: 'true' }).join(), /true\/false/);
});
