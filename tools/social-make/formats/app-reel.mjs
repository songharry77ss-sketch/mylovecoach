// 「실제 앱 사용 릴스」 — 카톡을 받은 얼굴(AI 인물) + 훅 → 받은 카톡이 화면 가득 → 실제 앱 화면을 화면 폭 가득(진짜 AI 답장 카드를 하나씩 다가가 보여 줌) → 고른 답장을 보내면(예상 반응) → 질문.
//   (2026-12-23 「크고 꽉 찬 화면」 — 예전의 폰 틀 속 작은 앱 화면·번호 단계·큰 로고 끝 카드는 이 포맷에서 뺐다. 아래 makeAppReel 은 ai-reel·drama-reel 이 앱 장면을 만들 때 쓴다)
// 레퍼런스: 해외 AI 연애 앱(RIZZ 등)이 「막힌 순간의 해결사」로 앱 화면을 그대로 보여 주는 영상.
// 정직: 앱 부분은 실제 앱(데모 웹 빌드) 화면과 운영 코치 서버의 실제 결과(coach-call.mjs)다. 받은 카톡·상대 반응은 지어낸 장면이라 「연출」·「예상 반응」을 붙인다.
//
// 항목 (bank.json):
// { id, format: 'app-reel', label?, hook: '"주말에 뭐해?"\n이렇게 답하면', hookEm?, name: '민준', avatar: '🐶', gender: 'male' | 'female',
//   relationship?: 'talking'(썸·기본) | 'crush' | 'blind_date' | 'friend' | 'dating' | 'ex', myGender?,
//   messages: [{ from: 'them' | 'me', text, time? }] (마지막은 상대 말), typed? (앱 입력창에 칠 글 — 없으면 messages 를 「이름: 말」 줄로),
//   pick? (고를 답장 0~2 — 없으면 성공 확률이 가장 높은 것), steps?·result? (ai-reel·drama-reel 만), end?: { ask }, caption, face? (chat-reel 과 같음),
//   analysis? (실제 결과를 고정해 둘 때 — 보통은 비워 두고 <폴더>/analysis.json 에 받아 둔다) }
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Resvg } from '@resvg/resvg-js';

import { analysisProblems, coachRequestOf, demoUser, realAnalysis, requestMismatch, typedText } from '../coach-call.mjs';
import { C, body, box, chat, col, emoji, ffmpegPath, headline, missingEmoji, row, signature, tag, text } from '../kit.mjs';
import { VIEW, recordApp } from '../record-app.mjs';
import { avatarUri, faceProblems, markUsed } from '../faces.mjs';
import { clamp, easeInOut as smooth, easeOut, mix, openClip, renderShots, saveFrame } from '../stage.mjs';
import { FPS, saveMp4 } from '../video.mjs';
import { bigText, chatShot, chatSounds, coverFrame, endShot, faceShot, labelSprite, planChat, planEnd } from './big-screen.mjs';
import { introOf } from './chat-reel.mjs';

const W = 1080;
const H = 1920;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ease = (x) => 1 - (1 - x) ** 3;
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export const RELATIONSHIPS = ['talking', 'crush', 'blind_date', 'friend', 'dating', 'ex'];
/** 훅·결과 카톡 장면의 대화 크기 (chat-reel 보다 조금 크게 — 말풍선이 적어서) */
const CHAT_SCALE = 1.12;
export const DEFAULT_STEPS = ['채팅방 만들고', '받은 카톡 넣고', 'AI가 답장 3개 추천', '골라서 복사'];

/** AI 글 속 이모지 중 그림이 없는 것은 뺀다 (네모로 깨지지 않게) */
export const safe = (s) => {
  let out = String(s ?? '');
  for (const e of missingEmoji(out)) out = out.split(e).join('');
  return out.replace(/\s{2,}/g, ' ').trim();
};

/** 고를 답장 — 항목이 정하지 않았으면 성공 확률이 가장 높은 것 */
export function pickIndex(it, analysis) {
  const replies = analysis.replies.slice(0, 3);
  if (Number.isInteger(it.pick) && it.pick >= 0 && it.pick < replies.length) return it.pick;
  return replies.reduce((best, r, i) => ((r.successRate ?? 0) > (replies[best].successRate ?? 0) ? i : best), 0);
}

// ───────────── 장면: 훅 ─────────────

export function popLast(chatTree, p) {
  if (p >= 1) return chatTree;
  const listNode = chatTree.props.children.at(-1);
  const last = listNode.props.children.at(-1);
  const k = ease(p);
  last.props.style = { ...last.props.style, opacity: Math.min(1, k * 1.6), transform: `translate(0px, ${((1 - k) * 40).toFixed(1)}px) scale(${(0.92 + 0.08 * k).toFixed(3)})` };
  return chatTree;
}

/** 말풍선 shown 개까지 (그 앞의 날짜 줄 포함) */
function upTo(messages, shown) {
  const out = [];
  let n = 0;
  for (const m of messages) {
    if (!m.day && n >= shown) break;
    out.push(m);
    if (!m.day) n += 1;
  }
  return out;
}

function hookScene(it, { shown, pop = 1, hint = 0, cover = false }) {
  const msgs = upTo(it.messages, shown);
  return col(
    { width: W, height: H, backgroundColor: C.canvas, fontFamily: 'Pretendard', padding: `${cover ? 330 : 250}px 50px 0`, overflow: 'hidden' },
    tag(it.label ?? '연애코치 실사용', { size: 32 }),
    headline(it.hook, { size: 92, em: it.hookEm ?? [], style: { marginTop: 24 } }),
    col({ marginTop: 50 }, popLast(chat({ name: it.name, avatar: it.avatar, messages: msgs, width: 980 / CHAT_SCALE, scale: CHAT_SCALE }), pop)),
    hint > 0
      ? row({ marginTop: 40, gap: 14, opacity: Math.min(1, ease(hint) * 1.4), transform: `translate(0px, ${((1 - ease(hint)) * 30).toFixed(1)}px)` }, text('연애코치한테 그대로 물어봤어', { fontSize: 46, fontWeight: 900, color: C.blue, letterSpacing: -1.5 }), emoji('👇', 52))
      : null,
  );
}

// ───────────── 장면: 폰 틀 안의 실제 앱 ─────────────

const SCREEN_W = 600;
const SCREEN_H = Math.round((SCREEN_W * VIEW.height) / VIEW.width);
const BEZEL = 16;
/** 카메라 — z: 확대, fy: 화면에서 볼 곳(위 0 ~ 아래 1), y: 그곳을 둘 영상 높이 */
const CAM = {
  full: { z: 1, fy: 0.5, y: 300 + BEZEL + SCREEN_H / 2 },
  composer: { z: 1.3, fy: 0.86, y: 1200 },
  replies: { z: 1.14, fy: 0.46, y: 1000 },
};
/** 녹화 구간 → 영상 길이(초, 넘으면 빨리 감기) · 카메라 · 자막 번호 */
const SEG = [
  { k: 'home', max: 0.4, cam: 'full', step: 0 },
  { k: 'form', max: 1.9, cam: 'full', step: 0 },
  { k: 'typing', max: 1.9, cam: 'composer', step: 1 },
  { k: 'sent', max: 1.5, cam: 'full', step: 2 },
  { k: 'result', max: 1.4, cam: 'full', step: 2 },
  { k: 'scroll', max: 1.0, cam: 'replies', step: 2, slow: true },
  { k: 'replies', max: 1.4, cam: 'replies', step: 2 },
  { k: 'pick', max: 1.5, cam: 'replies', step: 3 },
];

/** 녹화 시각 ↔ 영상 시각. budget(초)을 넘으면 모든 구간을 같은 비율로 줄인다 */
export function timeline(marks, budget = 11) {
  const raw = SEG.map((s, i) => ({ ...s, a: marks[s.k], b: i + 1 < SEG.length ? marks[SEG[i + 1].k] : marks.end }));
  for (const p of raw) if (!(p.b > p.a)) p.b = p.a + 0.01;
  const want = raw.map((p) => Math.min(p.b - p.a, p.max));
  const sum = want.reduce((a, b) => a + b, 0);
  const k = sum > budget ? budget / sum : 1;
  let at = 0;
  const pieces = raw.map((p, i) => {
    const out = { ...p, o0: at, o1: at + want[i] * k };
    at = out.o1;
    return out;
  });
  const find = (list, v, lo, hi) => list.find((p) => v >= p[lo] && v < p[hi]) ?? (v < list[0][lo] ? list[0] : list.at(-1));
  return {
    total: at,
    pieces,
    rawAt: (o) => {
      const p = find(pieces, o, 'o0', 'o1');
      return p.a + clamp01((o - p.o0) / (p.o1 - p.o0)) * (p.b - p.a);
    },
    outAt: (r) => {
      const p = find(pieces, r, 'a', 'b');
      return p.o0 + clamp01((r - p.a) / (p.b - p.a)) * (p.o1 - p.o0);
    },
    pieceAt: (o) => find(pieces, o, 'o0', 'o1'),
  };
}

function cameraAt(tl, o, cams = CAM) {
  const p = tl.pieceAt(o);
  const i = tl.pieces.indexOf(p);
  const to = cams[p.cam];
  const from = cams[tl.pieces[i - 1]?.cam ?? p.cam];
  if (from === to) return to;
  const k = easeInOut(clamp01((o - p.o0) / (p.slow ? p.o1 - p.o0 : 0.45)));
  const mix = (a, b) => a + (b - a) * k;
  return { z: mix(from.z, to.z), fy: mix(from.fy, to.fy), y: mix(from.y, to.y) };
}

/**
 * 폰 그림자 — 한 번만 그려 두고 그림으로 깐다. resvg 의 흐림(box-shadow)은 프레임마다 그리면 한 장에 몇 초씩 걸린다
 * (반 크기로 그려 늘려 쓴다 — 흐린 그림이라 티가 안 난다)
 */
const SHADOW_M = 90;
let shadowUri = null;
function phoneShadow() {
  if (shadowUri) return shadowUri;
  const s = 0.5;
  const pw = (SCREEN_W + BEZEL * 2) * s;
  const ph = (SCREEN_H + BEZEL * 2) * s;
  const m = SHADOW_M * s;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pw + m * 2}" height="${ph + m * 2}"><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${18 * s * 2}"/></filter><rect x="${m}" y="${m}" width="${pw}" height="${ph}" rx="${74 * s}" fill="rgba(25,31,40,0.30)" filter="url(#b)"/></svg>`;
  shadowUri = `data:image/png;base64,${Buffer.from(new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng()).toString('base64')}`;
  return shadowUri;
}

export function phone(src, cam) {
  const z = cam.z;
  const sw = SCREEN_W * z;
  const sh = SCREEN_H * z;
  const bz = BEZEL * z;
  const left = W / 2 - sw / 2 - bz;
  const top = cam.y - bz - cam.fy * sh;
  const m = SHADOW_M * z;
  return [
    { type: 'img', props: { src: phoneShadow(), width: sw + bz * 2 + m * 2, height: sh + bz * 2 + m * 2, style: { position: 'absolute', left: left - m, top: top - m + 28 * z, width: sw + bz * 2 + m * 2, height: sh + bz * 2 + m * 2 } } },
    box(
      { position: 'absolute', left, top, width: sw + bz * 2, height: sh + bz * 2, borderRadius: 74 * z, backgroundColor: '#14171C', padding: bz },
      { type: 'img', props: { src, width: sw, height: sh, style: { width: sw, height: sh, borderRadius: 58 * z } } },
    ),
  ];
}

function stepPill(n, label, k = 1) {
  return row(
    { gap: 18, padding: '16px 34px 16px 16px', borderRadius: 999, backgroundColor: '#FFFFFF', border: `2px solid ${C.line}`, opacity: Math.min(1, k * 1.5), transform: `translate(0px, ${((1 - k) * 24).toFixed(1)}px)` },
    box({ width: 68, height: 68, borderRadius: 34, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' }, text(String(n), { fontSize: 38, fontWeight: 900, color: '#FFFFFF' })),
    text(label, { fontSize: 54, fontWeight: 900, color: C.ink, letterSpacing: -2 }),
  );
}

const realTag = () =>
  row(
    { gap: 10, padding: '12px 22px', borderRadius: 999, backgroundColor: '#FFFFFF', border: `2px solid ${C.line}` },
    box({ width: 14, height: 14, borderRadius: 7, backgroundColor: C.pink }),
    text('실제 앱 화면', { fontSize: 28, fontWeight: 800, color: C.sub, letterSpacing: -0.5 }),
  );

function appScene(src, cam, step, stepK, steps) {
  return box(
    { width: W, height: H, backgroundColor: C.canvas, fontFamily: 'Pretendard', overflow: 'hidden' },
    box({ position: 'absolute', left: 0, right: 0, top: 1730, justifyContent: 'center' }, signature()),
    phone(src, cam),
    box({ position: 'absolute', left: 44, top: 148 }, stepPill(step + 1, steps[step], stepK)),
    box({ position: 'absolute', right: 44, top: 260 }, realTag()),
  );
}

// ───────────── 장면: 보내면? (연출 · 예상 반응) ─────────────

function resultScene(it, mine, theirs, rate, { stage, pop = 1, dots = 0 }) {
  const msgs = it.messages.map((m) => ({ ...m }));
  const sentTime = it.sentTime ?? msgs.filter((m) => !m.day).at(-1)?.time;
  if (stage >= 1) msgs.push({ from: 'me', text: mine, time: sentTime, unread: stage === 1, note: stage === 1 && pop < 1 ? undefined : `연애코치 추천 · 성공 확률 ${rate}%` });
  if (dots) msgs.push({ from: 'them', typing: true, dots });
  if (stage >= 2) msgs.push({ from: 'them', text: theirs, time: sentTime, note: pop >= 1 ? '예상 반응' : undefined });
  // 화면에 다 안 들어가면 오래된 것부터 밀어낸다
  const visible = msgs.slice(-6);
  return col(
    { width: W, height: H, backgroundColor: C.canvas, fontFamily: 'Pretendard', padding: '250px 50px 0', overflow: 'hidden' },
    tag('연출 · 예상 반응', { size: 32, bg: C.violetSoft, color: C.violet }),
    headline(it.result?.title ?? '이렇게 보내면', { size: 92, em: it.result?.em ?? [], style: { marginTop: 24 } }),
    col({ marginTop: 50 }, popLast(chat({ name: it.name, avatar: it.avatar, messages: visible, width: 980 / CHAT_SCALE, scale: CHAT_SCALE }), pop)),
    stage >= 2 && pop >= 1 ? body('상대 반응은 연애코치 AI가 예상한 답장이에요', { size: 32, color: C.faint, style: { marginTop: 28 } }) : null,
  );
}

// ───────────── 장면: 끝 카드 ─────────────

let iconUri = null;
const appIcon = (size) => {
  iconUri ??= `data:image/png;base64,${readFileSync(path.join(ROOT, 'assets', 'images', 'icon.png')).toString('base64')}`;
  return { type: 'img', props: { src: iconUri, width: size, height: size, style: { width: size, height: size, borderRadius: size * 0.23, boxShadow: '0 18px 50px rgba(61,160,242,0.35)' } } };
};

function searchBar() {
  return row(
    { width: 760, gap: 22, padding: '30px 40px', borderRadius: 999, backgroundColor: '#FFFFFF', boxShadow: '0 12px 40px rgba(25,31,40,0.10)' },
    // 돋보기
    box({ width: 46, height: 46 }, box({ position: 'absolute', left: 0, top: 0, width: 34, height: 34, borderRadius: 17, border: `6px solid ${C.faint}` }), box({ position: 'absolute', left: 28, top: 32, width: 18, height: 7, borderRadius: 4, backgroundColor: C.faint, transform: 'rotate(45deg)' })),
    text('나만의 연애코치', { fontSize: 52, fontWeight: 800, color: C.ink, letterSpacing: -1.5 }),
    box({ width: 4, height: 54, backgroundColor: C.blue, borderRadius: 2 }),
  );
}

function endScene(it, k = 1) {
  const e = ease(k);
  return col(
    { width: W, height: H, backgroundColor: C.canvas, fontFamily: 'Pretendard', alignItems: 'center', paddingTop: 330 },
    col(
      { alignItems: 'center', opacity: Math.min(1, e * 1.4), transform: `translate(0px, ${((1 - e) * 60).toFixed(1)}px)` },
      appIcon(210),
      text('나만의 연애코치', { marginTop: 42, fontSize: 112, fontWeight: 900, color: C.ink, letterSpacing: -4.5, lineHeight: 1.1 }),
      text('AI 연애 상담 · 카톡 답장 추천', { marginTop: 10, fontSize: 44, fontWeight: 700, color: C.sub, letterSpacing: -1.2 }),
      text('앱스토어 · 플레이스토어에서', { marginTop: 90, fontSize: 40, fontWeight: 700, color: C.sub, letterSpacing: -1 }),
      box({ marginTop: 24 }, searchBar()),
      text(it.end?.ask ?? '너라면 뭐라고 보낼래?', { marginTop: 96, fontSize: 52, fontWeight: 900, color: C.blue, letterSpacing: -1.6, textAlign: 'center' }),
    ),
  );
}

// ───────────── 만들기 ─────────────

const frameAt = (frames, r) => {
  let lo = 0;
  let hi = frames.length - 1;
  if (r <= frames[0].t) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= r) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};

/** 녹화 결과 → 앱 구간 프레임 목록 (+ 누를 때 톡 소리) */
function appFrames(rec, steps, budget, cams, scene = appScene) {
  const tl = timeline(rec.marks, budget);
  const n = Math.round(tl.total * FPS);
  const tapAt = new Set(rec.taps.map((t) => Math.round(tl.outAt(t) * FPS)));
  const out = [];
  let lastIdx = -1;
  let uri = '';
  let prevStep = -1;
  let stepStart = 0;
  for (let i = 0; i < n; i++) {
    const o = i / FPS;
    const p = tl.pieceAt(o);
    if (p.step !== prevStep) {
      prevStep = p.step;
      stepStart = o;
    }
    const idx = frameAt(rec.frames, tl.rawAt(o));
    if (idx !== lastIdx) {
      lastIdx = idx;
      uri = `data:image/jpeg;base64,${rec.frames[idx].jpg.toString('base64')}`;
    }
    const stepK = i === 0 ? 1 : ease(clamp01((o - stepStart) / 0.22));
    out.push({ tree: scene(uri, cameraAt(tl, o, cams), p.step, stepK, steps), dur: 1 / FPS, pop: tapAt.has(i) });
  }
  return { frames: out, tl };
}

/**
 * file: 한 편 MP4. split: { head, tail } 를 주면 둘로 나눠 저장한다 — 훅+앱 / 보내면?+끝 카드 (ai-reel 이 사이에 사람 장면을 넣음)
 * total: 영상 전체 길이 상한(초) — 앱 구간이 남는 만큼만 쓴다
 * appSeconds: 훅+앱 길이를 바로 정할 때(초, total 대신) · hook: false 면 첫 카톡 화면 없이 바로 앱 · cams: 카메라(확대)를 바꿀 때 · endOnly: 「이렇게 보내면(예상 반응)」을 빼고 끝 카드만
 * scene: 앱 화면을 놓는 그림을 바꿀 때 (src, 카메라, 단계, 단계 진행, 단계 이름들) → 장면 · appOnly: 끝 카드도 빼고 앱만 file 에 (drama-reel — 이야기 장면과 끝을 따로 만든다)
 */
export async function makeAppReel(it, analysis, rec, file, { split, total = 19.5, appSeconds, endOnly = false, appOnly = false, hook = true, cams, scene } = {}) {
  const pick = pickIndex(it, analysis);
  const chosen = analysis.replies[pick];
  const mine = safe(chosen.text);
  const theirs = safe(chosen.expectedReaction);
  const rate = Math.max(1, Math.min(99, Math.round(chosen.successRate ?? 0)));
  const steps = it.steps ?? DEFAULT_STEPS;
  const frames = [];
  const add = (tree, dur, pop = false) => frames.push({ tree, dur, pop });

  // 1) 훅 — 첫 장면부터 제목 + 받은 카톡 전부 (넘기기 전에 상황이 다 보이게), 이어서 「연애코치한테 물어봤어」
  const received = it.messages.filter((m) => !m.day);
  if (hook) {
    add(hookScene(it, { shown: received.length }), 0.95, true);
    for (const h of [0.3, 0.6, 0.85]) add(hookScene(it, { shown: received.length, hint: h }), 1 / FPS, h === 0.3);
    add(hookScene(it, { shown: received.length, hint: 1 }), 0.75);
  }
  const hookSec = frames.reduce((a, f) => a + Math.max(1, Math.round(f.dur * FPS)) / FPS, 0);

  // 3·4) 보내면? · 끝 카드 (먼저 길이를 재서 앱 구간 몫을 정한다)
  const tail = [];
  const addT = (tree, dur, pop = false) => tail.push({ tree, dur, pop });
  if (!endOnly && !appOnly) {
    addT(resultScene(it, mine, theirs, rate, { stage: 0 }), 0.3);
    for (const p of [0.3, 0.65]) addT(resultScene(it, mine, theirs, rate, { stage: 1, pop: p }), 1 / FPS, p === 0.3);
    addT(resultScene(it, mine, theirs, rate, { stage: 1 }), 0.8);
    for (const d of [1, 2, 3]) addT(resultScene(it, mine, theirs, rate, { stage: 1.5, dots: d }), 0.15);
    for (const p of [0.3, 0.65]) addT(resultScene(it, mine, theirs, rate, { stage: 2, pop: p }), 1 / FPS, p === 0.3);
    addT(resultScene(it, mine, theirs, rate, { stage: 2 }), 1.6);
  }
  if (!appOnly) {
    for (const e of [0.25, 0.5, 0.75, 0.9]) addT(endScene(it, e), 1 / FPS, e === 0.25);
    addT(endScene(it, 1), 2.2);
  }
  const tailSec = tail.reduce((a, f) => a + Math.max(1, Math.round(f.dur * FPS)) / FPS, 0);

  // 2) 실제 앱 — 전체가 total(기본 19.5초)을 넘지 않게
  const app = appFrames(rec, steps, Math.min(11.5, appSeconds ? appSeconds - hookSec : total - hookSec - tailSec), cams, scene);
  frames.push(...app.frames);
  if (split) return (await saveMp4(frames, W, H, split.head)) + (await saveMp4(tail, W, H, split.tail));
  frames.push(...tail);
  return saveMp4(frames, W, H, file);
}

// ───────────── 화면 폭 가득 앱 (app-reel) ─────────────

/** 앱 장면의 순서 — 녹화 구간을 영상 몇 초에 걸쳐 보여 줄지, 어디로 다가갈지 */
export function planApp(rec, pick) {
  const m = rec.marks;
  const cards = (rec.rects?.replies ?? []).filter((r) => r.n >= 1 && r.n <= 3).sort((a, b) => a.n - b.n);
  const seen = cards.filter((r) => r.y + r.h < VIEW.height - 40 && r.y > 60);
  const steps = [
    { k: 'typing', a: m.typing, b: m.sent, seconds: 1.35, focus: rec.rects?.composer, say: 'ask' },
    { k: 'wait', a: m.sent, b: m.scroll, seconds: 0.75, focus: null, say: 'ask' },
    { k: 'scroll', a: m.scroll, b: m.replies, seconds: 0.4, focus: seen[0], say: 'three' },
    // 카드 하나씩 — 읽을 만큼 (답장 글이 화면 폭 가득)
    ...seen.map((r) => ({ k: `card${r.n}`, a: m.replies + 0.1, b: m.replies + 0.2, seconds: 1.15, focus: r, spot: true, say: 'three' })),
    { k: 'pick', a: m.pick, b: m.end, seconds: 1.25, focus: rec.rects?.picked ?? seen[pick], spot: true, say: 'send' },
  ];
  let t = 0;
  for (const s of steps) {
    s.at = t;
    t += s.seconds;
  }
  return { steps, seconds: t };
}

const SRC = VIEW.scale; // 녹화 1pt = 3px
const APP_W = VIEW.width * SRC;
const APP_H = VIEW.height * SRC;
/** 그 자리가 화면 가운데 위쪽(자막 위)에 오게 하는 확대·위치. 글씨가 가장 작아도 36px 가 되게 카드가 화면 폭을 채운다 */
function appCamera(focus) {
  const s = focus ? Math.min(1.06, Math.max(W / APP_W, (W * 0.985) / (focus.w * SRC))) : W / APP_W;
  const cx = (focus ? focus.x + focus.w / 2 : VIEW.width / 2) * SRC * s;
  const cy = (focus ? focus.y + focus.h / 2 : VIEW.height * 0.4) * SRC * s;
  return { s, x: Math.min(0, Math.max(W - APP_W * s, W / 2 - cx)), y: Math.min(0, Math.max(H - APP_H * s, 770 - cy)) };
}

/** 녹화 → 영상 순서대로 이은 앱 화면 토막 (1170×2532 · 30fps) */
function appStrip(rec, plan, file) {
  const n = Math.round(plan.seconds * FPS);
  const jpgs = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    const s = plan.steps.findLast((x) => x.at <= t + 1e-6);
    jpgs.push(rec.frames[frameAt(rec.frames, s.a + clamp((t - s.at) / s.seconds) * (s.b - s.a))].jpg);
  }
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', `scale=${APP_W}:${APP_H}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', file], { input: Buffer.concat(jpgs), maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`앱 화면을 못 이었어요: ${String(r.stderr).slice(-300)}`);
}

async function appShot({ rec, plan, tmp }) {
  appStrip(rec, plan, tmp);
  const cap = {
    ask: await bigText(['연애코치한테', '*그대로 물어봤다*'], { size: [92, 108], bottom: 1430 }),
    three: await bigText(['답장 *3개*를', '골라 준다'], { size: [92, 108], bottom: 1430 }),
    send: await bigText(['이걸로 *보내 봄*'], { size: [96, 124], bottom: 1400 }),
  };
  const lab = await labelSprite('실제 앱 화면 · 실제 추천 답장');
  let clip;
  let before;
  return {
    kind: 'app',
    seconds: plan.seconds,
    plan,
    texts: Object.values(cap),
    open(f) {
      before = { w: W, h: H, px: f.px.slice() };
      clip = openClip(tmp, { frames: Math.round(plan.seconds * FPS), w: APP_W, h: APP_H });
    },
    async draw(f, i) {
      const t = i / FPS;
      const k = plan.steps.findLastIndex((x) => x.at <= t + 1e-6);
      const s = plan.steps[k];
      const to = appCamera(s.focus);
      const from = appCamera(plan.steps[k - 1]?.focus ?? s.focus);
      const u = smooth((t - s.at) / 0.38);
      const c = { s: mix(from.s, to.s, u), x: mix(from.x, to.x, u), y: mix(from.y, to.y, u) };
      const px = await clip.next();
      f.px.fill(0xffffffff);
      f.draw({ w: APP_W, h: APP_H, px }, c.x, c.y, { scale: c.s });
      // 보고 있는 답장 카드만 밝게
      if (s.spot) {
        const a = plan.steps[k - 1]?.spot ? 1 : easeOut((t - s.at) / 0.25);
        const box0 = plan.steps[k - 1]?.spot ? plan.steps[k - 1].focus : s.focus;
        const top = Math.round(c.y + mix(box0.y, s.focus.y, u) * SRC * c.s) - 14;
        const bot = Math.round(c.y + mix(box0.y + box0.h, s.focus.y + s.focus.h, u) * SRC * c.s) + 14;
        f.dim(1 - 0.45 * a, { h: Math.max(0, top) }).dim(1 - 0.45 * a, { y: bot, h: H - bot });
      }
      f.shade(0.86, 940, 1210);
      const say = cap[s.say];
      const first = plan.steps.find((x) => x.say === s.say);
      const last = plan.steps.findLast((x) => x.say === s.say);
      const a = clamp((t - first.at) / 0.16) * clamp((last.at + last.seconds - t) / 0.1);
      f.draw(say.s, say.x, say.y + (1 - clamp((t - first.at) / 0.2)) * 30, { alpha: a });
      f.draw(lab.s, lab.x, 1450);
      if (i < 7) f.draw(before, 0, 0, { alpha: 1 - (i + 1) / 7 });
    },
    async close() {
      await clip.close();
      rmSync(tmp, { force: true });
    },
  };
}

const FACE_SECONDS = 1.4;

/** 앱 사용 릴스 한 편 — 얼굴 → 받은 카톡 → 실제 앱 → 보내면(예상 반응) → 질문 */
export async function makeAppBigReel(it, analysis, rec, file, cover) {
  const pick = pickIndex(it, analysis);
  const chosen = analysis.replies[pick];
  const { face, hook, em, partner } = introOf(it);
  const look = { name: it.name, title: it.name, names: { them: it.name }, avatarSrc: partner ? avatarUri(partner) : null, avatar: it.avatar };
  const got = planChat(it.messages, { pace: 0.85, tail: 0.1 });
  const app = planApp(rec, pick);
  // 보내면? — 마지막 장의 대화만 이어서 (3일 전 말은 빼고)
  const lastDay = it.messages.findLastIndex((m) => m.day);
  const room = it.messages.slice(lastDay >= 0 && got.chapters ? lastDay + 1 : 0).map(({ note: _n, ...m }) => m);
  const time = room.at(-1)?.time;
  const sentRoom = [...room, { from: 'me', text: safe(chosen.text), time }, { from: 'them', text: safe(chosen.expectedReaction), time, note: 'AI가 예상한 반응' }];
  const sent = planChat(sentRoom, { pace: 0.92, skip: room.length, tail: 0.15 });
  const ask = planEnd({ ask: it.end?.ask ?? '너라면 뭐라고 보낼래?' });
  const tmp = `${file}.app.mp4`;
  const shots = [
    await faceShot({ face, hook, em, seconds: FACE_SECONDS }),
    await chatShot({ chat: { ...look, messages: it.messages }, plan: got, backdrop: face.clip }),
    await appShot({ rec, plan: app, tmp }),
    await chatShot({ chat: { ...look, messages: sentRoom, tag: '연출한 대화' }, plan: sent, backdrop: face.clip, slideIn: false }),
    await endShot({ face, plan: ask }),
  ];
  const seconds = await renderShots(shots, file);
  if (cover) await saveFrame(await coverFrame({ face, hook, em }), cover);
  markUsed(face);
  const at = [];
  shots.reduce((t, s, i) => ((at[i] = t), t + Math.max(1, Math.round(s.seconds * FPS)) / FPS), 0);
  const cues = [
    { at: at[1], sfx: 'whoosh', volume: 0.5 },
    ...chatSounds(got).map((c) => ({ ...c, at: c.at + at[1] })),
    { at: at[2], sfx: 'typing', volume: 0.35 },
    ...app.steps.filter((s) => s.spot).map((s) => ({ at: at[2] + s.at, sfx: 'pop', volume: 0.6 })),
    ...chatSounds(sent).map((c) => ({ ...c, at: c.at + at[3] })),
    { at: at[4], sfx: 'whoosh', volume: 0.5 },
  ].map((c) => ({ ...c, at: Math.round(c.at * 1000) / 1000 }));
  return { seconds, cues, face: face.id };
}

// ───────────── 검사 · 만들기 (formats/index.mjs 가 부름) ─────────────

const str = (v) => typeof v === 'string' && v.trim().length > 0;

export function checkAppReel(it, msgProblems) {
  const out = [];
  if (!str(it.hook)) out.push('hook(맨 위 한 줄)이 비었어요');
  if (String(it.hook ?? '').split('\n').some((l) => [...l].length > 12)) out.push('hook 한 줄은 12자까지 (\\n 으로 나누기)');
  if (!str(it.name) || [...it.name].length > 10) out.push('name(상대 이름)은 1~10자');
  if (!str(it.avatar)) out.push('avatar(상대 프로필 이모지)가 필요해요');
  if (it.gender !== undefined && !['male', 'female'].includes(it.gender)) out.push('gender 는 male·female');
  if (it.myGender !== undefined && !['male', 'female', 'other'].includes(it.myGender)) out.push('myGender 는 male·female·other');
  if (it.relationship !== undefined && !RELATIONSHIPS.includes(it.relationship)) out.push(`relationship 은 ${RELATIONSHIPS.join('·')}`);
  out.push(...msgProblems(it.messages));
  const msgs = (it.messages ?? []).filter((m) => !m.day);
  if (msgs.length > 4) out.push('받은 카톡은 4개까지 (훅 화면에 다 들어가게)');
  if (msgs.at(-1)?.from !== 'them') out.push('마지막 카톡은 상대(them) 말이어야 해요 (거기에 답장)');
  if (Array.isArray(it.messages) && it.messages.some((m) => m.from)) {
    const typed = typedText(it);
    if ([...typed].length > 90) out.push(`앱에 칠 글이 너무 길어요 (${[...typed].length}/90자 — typed 로 줄이기)`);
  }
  if (it.typed !== undefined && !str(it.typed)) out.push('typed 가 비었어요');
  if (it.pick !== undefined && !(Number.isInteger(it.pick) && it.pick >= 0 && it.pick <= 2)) out.push('pick 은 0·1·2');
  if (it.steps !== undefined && (!Array.isArray(it.steps) || it.steps.length !== 4 || it.steps.some((s) => !str(s) || [...s].length > 12))) out.push('steps 는 4개, 하나에 12자까지');
  if (it.result?.title !== undefined && (!str(it.result.title) || it.result.title.split('\n').some((l) => [...l].length > 12))) out.push('result.title 한 줄은 12자까지');
  if (it.end?.ask !== undefined && (!str(it.end.ask) || [...it.end.ask].length > 20)) out.push('end.ask(끝 질문)는 1~20자');
  if (it.analysis !== undefined) out.push(...analysisProblems(it.analysis).map((p) => `analysis: ${p}`));
  if (it.format === 'app-reel') out.push(...faceProblems(it));
  return out;
}

export async function makeAppReelItem(it, dir) {
  const real = await realAnalysis(it, dir);
  console.log(`  ${it.id}: 진짜 AI 결과 ${real.source === 'api' ? '서버에서 받음' : real.source === 'cache' ? '저장해 둔 것' : '창고의 것'}`);
  const pick = pickIndex(it, real.analysis);
  const rec = await recordApp({
    user: demoUser(it),
    name: it.name,
    gender: it.gender ?? 'female',
    relationship: it.relationship ?? 'talking',
    text: typedText(it),
    analysis: real.analysis,
    pick,
  });
  // 결과를 받을 때 보낸 질문과 앱이 실제로 만든 질문이 다르면 영상에 쓰지 않는다
  const diff = requestMismatch(real.request ?? coachRequestOf(it), rec.request);
  if (diff.length) throw new Error(`${it.id}: 앱이 만든 질문이 결과를 받을 때와 달라요 — ${diff.join(' / ')}`);
  if (rec.errors.length) console.warn(`  ${it.id}: 앱 오류 ${rec.errors.length}개 — ${rec.errors[0]}`);
  const file = path.join(dir, 'reel.mp4');
  const cover = path.join(dir, 'cover.jpg');
  return { media: [file], cover, ...(await makeAppBigReel(it, real.analysis, rec, file, cover)), videoVolume: 25, ai: true };
}
