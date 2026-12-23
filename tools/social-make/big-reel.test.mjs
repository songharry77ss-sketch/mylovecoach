// 「크고 꽉 찬 화면」 틀의 규칙 — node --test tools/social-make/big-reel.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { bankProblems, withAiNote } from './bank.mjs';
import { FACES, avatarFile, faceFile, faceProblems, heroMood, heroSex, partnerFace, pickFace } from './faces.mjs';
import { planApp } from './formats/app-reel.mjs';
import { BUBBLE, CHAT, MIN_TEXT, SAFE, bigText, captionLines, fitChat, measure, noteText, planChat, planEnd, planPick, sentences, wordsOf } from './formats/big-screen.mjs';
import { introOf, planChatReel } from './formats/chat-reel.mjs';
import { planPickReel } from './formats/pick-reel.mjs';
import { Frame, withShadow } from './stage.mjs';

const items = JSON.parse(readFileSync(new URL('./samples/big-reels.json', import.meta.url), 'utf8')).items;
const chats = items.filter((it) => it.format === 'chat-reel');
const picks = items.filter((it) => it.format === 'pick-reel');

test('예시 글은 검사를 통과한다', () => assert.deepEqual(bankProblems(items), []));

test('화면은 2.5초 넘게 멈춰 있지 않는다 (말풍선·자막이 그 안에 바뀐다)', () => {
  for (const it of chats) {
    const p = planChatReel(it);
    for (const s of p.chat.steps) {
      if (s.kind !== 'msg') continue;
      const moments = [s.at, s.at + s.wait, ...(s.noteAt ? [s.noteAt] : []), s.at + s.wait + s.hold];
      moments.slice(1).forEach((t, i) => assert.ok(t - moments[i] <= 2.5, `${it.id} ${t - moments[i]}초`));
    }
    for (const b of p.end.beats) assert.ok(b.seconds <= 2.5, `${it.id} 끝 자막 ${b.seconds}초`);
    assert.ok(p.seconds >= 8 && p.seconds <= 24, `${it.id} ${p.seconds}초`);
  }
});

test('고르기 — 보기가 하나씩 지나간 뒤 넷이 다 보이는 화면이 3초 넘게', () => {
  for (const it of picks) {
    const p = planPickReel(it);
    assert.ok(p.pick.last >= 3);
    assert.equal(p.pick.steps.length, it.options.length);
    assert.ok(p.pick.steps.every((s) => s.seconds >= 0.6 && s.seconds <= 1));
    assert.ok(p.seconds < 11, `${it.id} ${p.seconds}초`);
  }
  assert.equal(planPick(['가', '나']).listAt, planPick(['가', '나']).steps.reduce((a, s) => a + s.seconds, 0));
});

test('말풍선 — 짧은 대화는 크게, 길어도 60px 아래로 안 줄고, 글은 인스타 단추 자리에 안 걸린다', async () => {
  const room = CHAT.bottom - CHAT.top - 56;
  for (const it of chats) {
    await measure(it.messages.flatMap((m) => wordsOf(m.text ?? '')), 600);
    let prev = Infinity;
    for (let n = 1; n <= it.messages.length; n++) {
      const l = fitChat(it.messages.slice(0, n), room, { names: { them: it.name } });
      assert.ok(l.z >= BUBBLE.min && l.z <= BUBBLE.max && l.z <= prev);
      assert.ok(l.small >= MIN_TEXT);
      prev = l.z;
      for (const b of l.items) if (!b.day) assert.ok(b.x + b.w - l.z * 0.5 <= SAFE.buttonsLeft + 6 && b.x > 0, `${it.id} ${b.lines.join('/')} ${b.x + b.w}`);
    }
  }
  assert.ok(fitChat([{ from: 'them', text: '뭐해?' }], room, {}).z >= 110);
});

test('큰 자막 — 위 220·아래 400·오른쪽 아래 120px 밖으로 안 나가고 36px 보다 크다', async () => {
  for (const it of [...chats, ...picks]) {
    const hook = introOf(it).hook.split('\n');
    const caps = [await bigText(hook, { size: [88, 104], bottom: 1466 })];
    for (const m of it.messages ?? []) if (m.note) caps.push(await bigText(await captionLines(noteText(m.note), { maxEm: 9.2, max: 2 }), { size: [84, 122], y: 1180 }));
    for (const c of caps) {
      assert.ok(c.size >= 72, `${it.id} ${c.lines.join('/')} ${c.size}px`);
      assert.ok(c.box.y >= SAFE.top && c.box.y + c.box.h <= SAFE.bottom, `${it.id} ${c.lines.join('/')}`);
      assert.ok(c.box.x >= 0 && c.box.x + c.box.w <= SAFE.buttonsLeft + 4, `${it.id} ${c.lines.join('/')} ${c.box.x}+${c.box.w}`);
    }
  }
});

test('날짜 줄이 둘 이상이면 장을 나눈다 · 이미 오간 말은 시간을 안 쓴다', () => {
  const m = [{ day: '연애 1개월 차' }, { from: 'me', text: '춥다' }, { day: '연애 2년 차' }, { from: 'me', text: '춥다' }, { from: 'them', text: '내복 입어' }];
  const p = planChat(m);
  assert.deepEqual(p.steps.map((s) => s.kind), ['card', 'msg', 'card', 'msg', 'msg']);
  assert.equal(p.steps.at(-1).from, 3);
  assert.deepEqual(planChat(m.slice(0, 2)).steps.map((s) => s.kind), ['msg']);
  assert.deepEqual(planChat(m.slice(3), { skip: 1 }).steps.map((s) => s.i), [1]);
});

test('해설에서 앞의 표시를 떼고, 판정 설명은 문장마다 자막 한 장', () => {
  assert.equal(noteText('✅ 선물을 고민하는 중'), '선물을 고민하는 중');
  assert.equal(noteText('⚠️ 들킬까 봐 얼버무림'), '들킬까 봐 얼버무림');
  assert.deepEqual(sentences('준비한다는 뜻이야. 약속을 먼저 물어봐'), ['준비한다는 뜻이야', '약속을 먼저 물어봐']);
  assert.deepEqual(planEnd({ title: '가\n나', body: '다.', reply: '라' }).beats.map((b) => b.kind), ['title', 'body', 'reply']);
});

test('얼굴 — 파일이 다 있고, 주인공 성별·기분에 맞춰 고르며, 상대는 다른 사람', () => {
  for (const f of FACES) assert.ok(existsSync(faceFile(f.id)), `${f.id}.mp4 가 없어요`);
  assert.equal(heroSex({ hook: '썸녀가 갑자기\n선물 취향 물어봄' }), 'm');
  assert.equal(heroSex({ hook: '날짜부터 묻는 썸남' }), 'f');
  assert.equal(heroSex({ cast: { me: 'I 여친', them: 'E 남친' } }), 'f');
  assert.equal(heroSex({ format: 'app-reel', gender: 'female' }), 'm');
  assert.equal(heroMood({ hook: '단톡방인 줄 알고\n보낸 새해 목표' }), 'shock');
  assert.equal(heroMood({ hook: '전 애인의 네 글자', topics: ['재회·전 애인'] }), 'shaken');
  assert.equal(heroMood({ hook: '3일 읽씹하고\n이제 와서 이러면' }), 'annoyed');
  for (const it of [{ id: 'x1', hook: '썸남이 먼저\n크리스마스 물어봄' }, { id: 'x2', hook: '썸녀 답장이\n식었다' }]) {
    const f = pickFace(it, { avoid: [] });
    assert.equal(f.sex, heroSex(it));
    const p = partnerFace(it, f);
    assert.notEqual(p, f.who);
    assert.ok(existsSync(avatarFile(p)));
    assert.equal(pickFace(it, { avoid: [] }).id, f.id);
    // 그 기분의 얼굴이 한 사람뿐이면 표정이 맞는 쪽을 고른다 — 사람이 겹쳐도 웃는 얼굴로 「읽씹」을 말하지 않게
    const others = FACES.filter((x) => x.sex === f.sex && x.who !== f.who && x.moods.includes(heroMood(it)));
    if (others.length) assert.notEqual(pickFace(it, { avoid: [f.who] }).who, f.who);
  }
  assert.equal(faceProblems({ face: 'nobody' }).length, 1);
  assert.equal(faceProblems({ face: { id: 'junho-cafe', hook: '한 줄\n두 줄\n세 줄' } }).length, 1);
});

test('앱 장면 — 답장 카드 셋을 하나씩, 화면 밖 카드는 건너뛴다', () => {
  const marks = { typing: 5, sent: 9, scroll: 13, replies: 14, pick: 16, end: 18 };
  const card = (n, y) => ({ n, x: 28, y, w: 334, h: 130 });
  const p = planApp({ marks, rects: { replies: [card(1, 150), card(2, 290), card(3, 760)] } }, 0);
  assert.deepEqual(p.steps.map((s) => s.k), ['typing', 'wait', 'scroll', 'card1', 'card2', 'pick']);
  assert.ok(p.steps.every((s) => s.seconds <= 2.5));
});

test('AI 표시 한 줄은 해시태그 앞에, 이미 있으면 그대로', () => {
  assert.equal(withAiNote('글\n\n#썸 #연애'), '글\n\n(첫 장면은 AI로 만들었고 대화는 연출이에요)\n\n#썸 #연애');
  assert.equal(withAiNote('사람 장면은 AI로 만든 연출\n\n#썸'), '사람 장면은 AI로 만든 연출\n\n#썸');
});

test('합성기 — 겹치기·흐리기·그늘·카메라', () => {
  const f = new Frame(8, 8, 0xff000000);
  const white = { w: 2, h: 2, px: new Uint32Array(4).fill(0xffffffff) };
  f.draw(white, 3, 3);
  assert.equal(f.px[3 * 8 + 3], 0xffffffff);
  assert.equal(f.px[0], 0xff000000);
  f.draw(white, 0, 0, { alpha: 0.5 });
  assert.equal(f.px[0] & 255, 127);
  f.draw(white, 6, 6, { clip: { x: 0, y: 0, w: 7, h: 7 } });
  assert.equal(f.px[7 * 8 + 7], 0xff000000);
  const g = new Frame(8, 8, 0xff808080).shade(1, 2, 6);
  assert.ok((g.px[0] & 255) === 128 && (g.px[63] & 255) === 0);
  const c = new Frame(8, 8).camera(new Frame(8, 8, 0xff224466), 1.1);
  assert.ok(c.px.every((p) => p === 0xff224466));
  const s = withShadow({ w: 40, h: 40, px: new Uint32Array(1600).map((_, i) => (i === 820 ? 0xffffffff : 0)) }, [{ r: 2, k: 8 }]);
  assert.equal(s.px[820], 0xffffffff);
  assert.ok(s.px[821] >>> 24 > 0 && (s.px[821] & 0xffffff) === 0);
});
