// 「카톡 드라마」 릴스 — 움직이는 얼굴 + 이미 터진 사건 한 줄 → 카톡이 하나씩(두 사람이 목소리로 연기) → 표정 컷 → 마지막 말풍선에서 뒤집힘 → A냐 B냐.
//   2026-12-30 사장님 「영상 100개 … 후킹되고 댓글 많이 달리고」 + 뮤즈(메타 AI) 점검:
//   첫 2초에 숙제(번호 고르기)를 주면 나간다 → 아직 안 끝난 사건부터. 결론을 내면 댓글이 죽는다 → 진짜 반반 갈리는 A/B 로 끝낸다. 앱은 마지막에 작게.
// 정직: 얼굴은 AI 가상 인물, 이야기는 지어낸 것 — 얼굴 장면마다 「AI 인물 · 지어낸 이야기」, 대화방에는 「연출한 대화」. 캡션에도 쓴다.
//
// 항목: { id, format: 'story-reel', hook: '두 줄', hookEm: [노란 말], hookSay, hero, heroMood, partner, them: 대화방 이름,
//         lines: [ { from: 'them'|'me', text, time?, twist? } | { cut: 'hero'|'them', mood, text } | { day } ], ask: 'A\nB', poll, caption, closing: 'mind'|'win' }
// 목소리: voiceDir/<id>-hook.wav · -l<줄 번호>.wav · -ask.wav (없는 말은 읽는 시간만큼 멈춘다)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { avatarUri } from '../faces.mjs';
import { appIcon, box, col, ffmpegPath, row, text } from '../kit.mjs';
import { mixInto, sfxFile } from '../sound.mjs';
import { Frame, clamp, easeBack, easeOut, mix, openClip, renderShots, saveFrame, sprite, withShadow } from '../stage.mjs';
import { FPS } from '../video.mjs';
import { FONT, H, INK, LS, MINE, W, bigText, chatShot, coverFrame, labelSprite, lineEm, measure, readSeconds, wordsOf } from './big-screen.mjs';

const SAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
const frames = (s) => Math.max(1, Math.round(s * FPS));
/** 프로필 사진이 없는 사람(avatar: 'none') — 익명방·모르는 번호·구매자. 얼굴이 보이면 반전이 먼저 샌다 */
const NOBODY = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100"><rect width="100" height="100" fill="#8FA6B8"/><circle cx="50" cy="40" r="17" fill="#FFFFFF"/><path d="M15 100c0-26 16-37 35-37s35 11 35 37z" fill="#FFFFFF"/></svg>').toString('base64')}`;
const chars = (s) => [...String(s ?? '')].length;
export const LABEL = 'AI 인물 · 지어낸 이야기';
/** 말 빠르기 — 속삭임·울먹임은 덜 빠르게 */
const SPEED = { whisper: 1.2, sad: 1.2, crying: 1.15, sleepy: 1.22, serious: 1.26 };
/** 초당 읽는 글자가 이보다 많아지면 못 알아듣는다 — 원래 빨리 말한 마디는 덜 당긴다 */
const TALK_MAX = 9.4;
const syllables = (s) => [...String(s).replace(/[^가-힣0-9a-zA-Z]/g, '')].reduce((n, c) => n + (/[0-9]/.test(c) ? 1.6 : 1), 0);
const wavSeconds = (file) => (existsSync(file) ? (statSync(file).size - 44) / readFileSync(file).readUInt32LE(28) : 0);
const speedOf = (tone, file, words) => {
  const want = SPEED[tone] ?? 1.32;
  const n = words ? syllables(words) : 0;
  return n ? Math.min(want, Math.max(1, (wavSeconds(file) * TALK_MAX) / n)) : want;
};

// ───────────── 얼굴 창고 (모두 AI 가상 인물) ─────────────

const clip = (who, file, moods, len = 4.3) => ({ who, clip: path.join(SAMPLES, file), moods, len });
export const CLIPS = [
  clip('jiwoo', 'faces/jiwoo-bed.mp4', ['happy', 'curious']),
  clip('jiwoo', 'faces/jiwoo-date.mp4', ['happy', 'cool']),
  clip('jiwoo', 'faces/jiwoo-pout.mp4', ['annoyed', 'shaken']),
  clip('jiwoo', 'late-reply/motion/jiwoo-ep1-a.mp4', ['annoyed', 'shaken'], 3.5),
  clip('jiwoo', 'late-reply/motion/jiwoo-ep3-a.mp4', ['happy'], 3.5),
  clip('jiwoo', 'late-reply/motion/jiwoo-ep3-b.mp4', ['curious', 'happy'], 3.5),
  clip('harin', 'faces/harin-bed.mp4', ['happy', 'cool', 'curious']),
  clip('harin', 'survey/motion/harin-other.mp4', ['shock', 'shaken', 'annoyed'], 3),
  clip('sera', 'faces/sera-bar.mp4', ['cool', 'happy']),
  clip('sera', 'faces/sera-home.mp4', ['shock', 'shaken', 'curious', 'annoyed']),
  clip('yuna', 'faces/yuna-night.mp4', ['shaken', 'annoyed', 'curious']),
  clip('yuna', 'survey/motion/yuna-a.mp4', ['shock', 'shaken'], 3.5),
  clip('yuna', 'faces/yuna-happy.mp4', ['happy', 'cool'], 3.3),
  clip('seoyeon', 'faces/seoyeon-oops.mp4', ['annoyed', 'shaken']),
  clip('seoyeon', 'survey/motion/seoyeon-a.mp4', ['shock', 'curious'], 3.5),
  clip('seoyeon', 'faces/seoyeon-happy.mp4', ['happy', 'cool'], 3.3),
  clip('junho', 'faces/junho-cafe.mp4', ['happy', 'curious', 'cool']),
  clip('junho', 'survey/motion/junho-a.mp4', ['shock', 'shaken', 'annoyed'], 3.5),
  clip('doyun', 'faces/doyun-cafe.mp4', ['happy', 'cool']),
  clip('doyun', 'late-reply/motion/doyun-ep1-other.mp4', ['shock', 'annoyed', 'shaken'], 2.5),
  clip('doyun', 'late-reply/motion/doyun-ep2-a.mp4', ['curious', 'shaken'], 3.5),
  clip('doyun', 'late-reply/motion/doyun-ep2-b.mp4', ['curious', 'happy'], 3.5),
  clip('doyun', 'late-reply/motion/doyun-ep2-c.mp4', ['happy'], 3.5),
  clip('doyun', 'late-reply/motion/doyun-ep3-other.mp4', ['happy', 'cool'], 3.5),
  clip('taeo', 'faces/taeo-night.mp4', ['annoyed', 'curious', 'cool']),
  clip('taeo', 'survey/motion/taeo-other.mp4', ['shaken', 'shock'], 3),
  clip('taeo', 'faces/taeo-happy.mp4', ['happy', 'cool'], 3.3),
  clip('minjae', 'survey/motion/minjae-other.mp4', ['shaken', 'shock', 'annoyed', 'curious'], 3),
  clip('minjae', 'faces/minjae-happy.mp4', ['happy', 'cool', 'curious'], 3.3),
];
const MALE = new Set(['junho', 'doyun', 'taeo', 'minjae']);
const NEAR = { happy: ['cool', 'curious'], cool: ['happy', 'curious', 'annoyed'], curious: ['shaken', 'cool', 'shock'], annoyed: ['shaken', 'curious', 'shock'], shaken: ['shock', 'annoyed', 'curious'], shock: ['shaken', 'curious', 'annoyed'] };
const hash = (s) => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.codePointAt(0)) >>> 0, 7);

/** 이 사람·이 기분의 토막. avoid: 이 편에서 이미 쓴 토막은 되도록 피한다 */
export function pickClip(who, mood, seed, avoid = []) {
  const mine = CLIPS.filter((c) => c.who === who && existsSync(c.clip));
  if (!mine.length) throw new Error(`${who} 의 얼굴 영상이 없어요`);
  const order = [mood, ...(NEAR[mood] ?? [])];
  const score = (c) => {
    const k = Math.min(...c.moods.map((m, i) => { const a = order.indexOf(m); return (a < 0 ? 6 : a * 2) + i * 0.6; }));
    return k + (avoid.includes(c.clip) ? 2.6 : 0) + (hash(`${seed}|${c.clip}`) % 100) / 90;
  };
  return [...mine].sort((a, b) => score(a) - score(b))[0];
}
/** 같은 토막이라도 편마다 조금 다르게 — 좌우 뒤집기 · 당겨 찍기 · 색 */
function look(c, seed) {
  const h = hash(`look|${seed}`);
  const grade = ['eq=contrast=1.05:saturation=1.07', 'eq=contrast=1.06:saturation=1.02,colorbalance=rm=0.03:bm=-0.03', 'eq=contrast=1.06:saturation=1.0,colorbalance=rm=-0.02:bm=0.04', 'eq=contrast=1.08:saturation=1.1:brightness=0.01'][h % 4];
  const small = !/faces|wedding/.test(c.clip);
  // >>> (부호 없이) — >> 로 하면 큰 해시가 음수가 돼 화면이 1배보다 작아지고 가장자리가 줄무늬로 번진다
  return { vf: [(h >>> 3) % 2 ? 'hflip' : null, small ? 'unsharp=5:5:0.7:3:3:0' : null, grade].filter(Boolean).join(','), zoom: 1.02 + ((h >>> 5) % 5) * 0.035, from: ((h >>> 8) % 3) * 0.12 };
}

// ───────────── 목소리 ─────────────

function pcmOf(file) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  return new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 1);
}
/** 토막 → 빠르기·크기를 맞춘 wav. { file, sec, volume } (말이 없으면 null) */
export function prepVoice(src, out, speed, pitch = 1) {
  if (!existsSync(src)) return null;
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-af', `${pitch === 1 ? '' : `aresample=44100,asetrate=${Math.round(44100 * pitch)},aresample=44100,`}atempo=${(speed / pitch).toFixed(4)},highpass=f=75,acompressor=threshold=-22dB:ratio=3:attack=4:release=90`, '-ac', '2', '-ar', '44100', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`목소리 다듬기 실패 ${src}: ${r.stderr.slice(-200)}`);
  const pcm = pcmOf(out);
  let peak = 1;
  const lv = [];
  for (let i = 0; i + 320 <= pcm.length; i += 320) {
    let s = 0;
    for (let k = i; k < i + 320; k++) {
      s += pcm[k] * pcm[k];
      peak = Math.max(peak, Math.abs(pcm[k]));
    }
    lv.push(Math.sqrt(s / 320));
  }
  const top = Math.max(...lv, 1);
  const voiced = lv.filter((x) => x > top * 0.15);
  const rms = Math.sqrt(voiced.reduce((a, x) => a + x * x, 0) / Math.max(1, voiced.length));
  return { file: out, sec: pcm.length / 16000, volume: clamp((0.17 * 32768) / Math.max(1, rms), 0.3, Math.min(6, (1.25 * 32768) / peak)) };
}

// ───────────── 순서와 시각 ─────────────

/** voice: { hook, l0.., ask } → { sec } | undefined. 돌려줌: { hook, parts: [{ kind: 'chat'|'cut', … }], ask, seconds, says, cues } */
export function planStory(it, voice = {}) {
  const messages = [];
  const parts = [];
  let chat = null;
  let prev = null;
  it.lines.forEach((x, k) => {
    const v = voice[`l${k}`];
    if (x.cut) {
      parts.push({ kind: 'cut', key: `l${k}`, who: x.cut === 'them' ? it.partner : it.hero, mood: x.mood, text: x.text, seconds: Math.max(1.1, (v?.sec ?? readSeconds(x.text)) + 0.22) });
      chat = null;
      return;
    }
    const i = messages.length;
    messages.push(x.day ? { day: x.day } : { from: x.from, text: x.text, ...(x.time ? { time: x.time } : {}), ...(x.read ? { read: true } : {}) });
    if (x.day) {
      prev = null;
      return;
    }
    if (!chat) parts.push((chat = { kind: 'chat', steps: [], seconds: 0, first: !parts.length }));
    const mine = x.from === 'me';
    const fresh = !chat.steps.length;
    let wait = mine ? clamp(0.16 + chars(x.text) * 0.012, 0.24, 0.42) : prev === 'them' ? 0.16 : 0.26;
    if (fresh) wait = chat.first ? 0.42 : 0.2;
    if (x.twist) wait = Math.max(wait, 0.7);
    const say = v?.sec ?? 0;
    const hold = x.twist ? Math.max(say, readSeconds(x.text)) + 1.0 : Math.max(say + 0.07, say ? 0.5 : readSeconds(x.text, { base: 0.4, per: 0.04, lo: 0.6, hi: 1.3 }));
    chat.steps.push({ kind: 'msg', i, from: 0, mine, at: chat.seconds, wait, hold, key: `l${k}`, twist: Boolean(x.twist), after: prev, ...(x.read ? { seen: chat.seconds + wait + hold * 0.6 } : {}) });
    chat.seconds += wait + hold;
    prev = x.from;
  });
  const hookSec = Math.max(1.45, (voice.hook?.sec ?? 1.4) + 0.12);
  const askSay = voice.ask?.sec ?? 2.4;
  const ask = { seconds: askSay + 1.15, tA: 0.45, tB: Math.max(0.9, askSay * 0.58) };
  const says = [{ key: 'hook', at: 0.04 }];
  const cues = [{ at: 0, sfx: 'whoosh', volume: 0.5 }, { at: 0.02, sfx: 'heart', volume: 0.75 }];
  let t = hookSec;
  for (const p of parts) {
    p.at = t;
    if (p.kind === 'cut') {
      says.push({ key: p.key, at: t + 0.06 });
      cues.push({ at: t, sfx: p.mood === 'shock' || p.mood === 'shaken' ? 'sting' : 'whoosh', volume: p.mood === 'shock' || p.mood === 'shaken' ? 0.55 : 0.5 });
    } else {
      if (p.first) cues.push({ at: t, sfx: 'whoosh', volume: 0.4 });
      for (const s of p.steps) {
        const born = t + s.at + s.wait;
        says.push({ key: s.key, at: born + (s.twist ? 0.05 : 0.0) });
        if (s.mine) {
          cues.push({ at: t + s.at, sfx: 'typing', volume: 0.22 });
          cues.push({ at: born, sfx: 'pop', volume: 0.55 });
        } else cues.push({ at: born, sfx: s.after === 'them' ? 'pop' : 'ding', volume: s.after === 'them' ? 0.55 : 0.4 });
        if (s.twist) {
          cues.push({ at: Math.max(0, born - 0.62), sfx: 'rise', volume: 0.4 });
          cues.push({ at: born, sfx: 'sting', volume: 0.95 });
        }
      }
    }
    t += p.seconds;
  }
  says.push({ key: 'ask', at: t + 0.08 });
  cues.push({ at: t, sfx: 'whoosh', volume: 0.45 }, { at: t + ask.tA, sfx: 'pop', volume: 0.7 }, { at: t + ask.tB, sfx: 'pop', volume: 0.7 });
  return { messages, hook: { seconds: hookSec }, parts, ask: { ...ask, at: t }, seconds: t + ask.seconds, says, cues };
}

// ───────────── 장면 ─────────────

const WHITE = { w: W, h: H, px: new Uint32Array(W * H).fill(0xffffffff) };

/** 얼굴 + 큰 자막. kind 'hook' 은 첫 프레임부터 자막이 보이고 확 당겨 들어간다, 'cut' 은 번쩍이며 끼어든다 */
async function faceMove({ pick, seed, caption, em = [], seconds, kind, again = false }) {
  const lk = look(pick, seed);
  if (again) {
    // 같은 토막을 또 쓸 때는 더 바짝, 조금 뒤부터 — 같은 화면이 되풀이되는 느낌이 안 나게
    lk.zoom += 0.2;
    lk.from = clamp(pick.len - seconds - 0.1, 0, 0.9);
  }
  const lines = String(caption).split('\n');
  const cap = await bigText(kind === 'hook' ? lines : lines.map((l, i) => (i === lines.length - 1 ? `*${l}*` : l)), { size: kind === 'hook' ? [96, 150] : [88, 124], em, bottom: 1470 });
  const lab = await labelSprite(LABEL);
  const world = new Frame(W, H);
  let c;
  return {
    kind,
    seconds,
    texts: [cap],
    open() {
      c = openClip(pick.clip, { from: lk.from, frames: frames(seconds), w: W, h: H, vf: lk.vf });
    },
    async draw(f, i, n) {
      world.copy(await c.next());
      const u = i / Math.max(1, n - 1);
      const punch = kind === 'hook' ? 0.16 * (1 - easeOut((i + 1) / 9)) : 0.1 * (1 - easeOut((i + 1) / 7));
      const z = lk.zoom + punch + 0.075 * u;
      f.camera(world, z, W / 2, 700, 2 * Math.sin(i / 11), 2 * Math.sin(i / 9 + 1));
      f.shade(0.72, 930, 1400);
      f.draw(lab.s, lab.x, lab.y);
      const k = kind === 'hook' ? easeOut((i + 3) / 8) : easeBack((i + 1) / 8);
      const s = mix(kind === 'hook' ? 1.12 : 0.7, 1, k) + 0.02 * u;
      f.draw(cap.s, cap.x + (cap.s.w * (1 - s)) / 2, cap.y + (cap.s.h * (1 - s)) / 2, { scale: s, alpha: kind === 'hook' ? 1 : clamp((i + 1) / 3) });
      if (kind === 'cut' && i < 4) f.draw(WHITE, 0, 0, { alpha: 0.55 * (1 - (i + 1) / 5) });
    },
    close: () => c.close(),
  };
}

/** 뒤집히는 말풍선으로 화면이 쿵 하고 다가간다 — 그 한마디만 크게 읽힌다. hits: [{ at, k(단계 번호) }] */
function withPunch(shot, hits) {
  if (!hits.length) return shot;
  const tmp = new Frame(W, H);
  const aim = hits.map(({ at, k }) => {
    const l = shot.states[k];
    const it = l.items.at(-1);
    const z = clamp((0.9 * W) / it.w, 1.1, 1.46);
    return { at, z, sx: it.x + it.w / 2 - W / 2 / z, sy: l.top + it.y + it.h / 2 - 1010 / z, top: l.top + it.y, bottom: l.top + it.y + it.h };
  });
  return {
    ...shot,
    async draw(f, i, n) {
      await shot.draw(f, i, n);
      const t = i / FPS;
      const h = aim.findLast((x) => t >= x.at);
      if (!h) return;
      const u = t - h.at;
      const k = easeOut((u + 1 / FPS) / 0.3);
      const z = mix(1, h.z, k) + 0.03 * clamp((u - 0.3) / 1.6);
      const a = 16 * Math.exp(-9 * u);
      const x0 = clamp(mix(0, h.sx, k), 0, W - W / z);
      const y0 = clamp(mix(0, h.sy, k), 0, H - H / z);
      tmp.copy(f.px);
      f.camera(tmp, z, 0, 0, -x0 * z + a * Math.sin(u * 72), -y0 * z + a * Math.cos(u * 61));
      // 그 말만 남기고 어둡게
      const Y0 = Math.round(clamp((h.top - y0) * z - 16, 0, H));
      const Y1 = Math.round(clamp((h.bottom - y0) * z + 16, 0, H));
      const d = 1 - 0.42 * clamp((u - 0.12) / 0.35);
      f.dim(d, { x: 0, y: 0, w: W, h: Y0 });
      f.dim(d, { x: 0, y: Y1, w: W, h: H - Y1 });
    },
  };
}

async function optionCard(mark, value, bg) {
  await measure(wordsOf(value), 800);
  const z = Math.round(clamp(650 / Math.max(1, lineEm(wordsOf(value), 800)), 62, 112));
  const w = 912;
  const h = 206;
  const M = 44;
  const tree = box(
    { ...FONT, width: w + M * 2, height: h + M * 2, padding: M },
    row(
      { width: w, height: h, borderRadius: 64, backgroundColor: bg, padding: '0 40px', boxShadow: '0 16px 44px rgba(0,0,0,0.5)' },
      box({ width: 122, height: 122, borderRadius: 61, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }, text(mark, { fontSize: 78, fontWeight: 900, color: '#FFFFFF' })),
      box({ flexGrow: 1, justifyContent: 'center' }, text(value, { fontSize: z, fontWeight: 800, color: INK, letterSpacing: z * LS, whiteSpace: 'pre' })),
    ),
  );
  return { s: await sprite(tree, w + M * 2, h + M * 2), w, h, M };
}

const LEAD = { mind: '걔 속마음 궁금하면', win: '좋아하는 사람 꼬시고 싶으면' };
async function closingSprite(closing) {
  const h = 230;
  const tree = col(
    { ...FONT, width: W, height: h, alignItems: 'center', justifyContent: 'center' },
    text(LEAD[closing] ?? LEAD.mind, { fontSize: 46, fontWeight: 700, color: 'rgba(255,255,255,0.92)', letterSpacing: -1.4 }),
    row({ marginTop: 16, gap: 20 }, appIcon(74), text('나만의 연애코치', { fontSize: 60, fontWeight: 900, color: '#FFFFFF', letterSpacing: -2 })),
  );
  return withShadow(await sprite(tree, W, h), [{ r: 6, k: 1.1, dy: 1 }]);
}

/** 끝 — 어두워진 얼굴 위에 「너라면?」 + A / B 큰 카드 둘 (읽는 순서대로 하나씩) + 작은 앱 이름 */
async function askShot({ pick, seed, options, closing, plan }) {
  const lk = look(pick, seed);
  const top = await bigText(['너라면?'], { size: [150, 176], y: 330 });
  const cards = [await optionCard('A', options[0], MINE), await optionCard('B', options[1], '#FFFFFF')];
  const say = await bigText(['댓글로 골라 줘'], { size: [62, 66], weight: 800, y: 1168, maxW: 900 });
  const sig = await closingSprite(closing);
  const world = new Frame(W, H);
  const at = [plan.tA, plan.tB];
  const Y = [620, 876];
  let c;
  return {
    kind: 'ask',
    seconds: plan.seconds,
    texts: [top, say],
    open() {
      const len = Math.min(pick.len - 0.2, 2.6);
      c = openClip(pick.clip, { frames: frames(plan.seconds), w: W, h: H, vf: `${lk.vf ? `${lk.vf},` : ''}trim=start=0.2:duration=${len},setpts=PTS-STARTPTS,scale=540:960:force_original_aspect_ratio=increase,crop=540:960,split[a][b];[b]reverse[r];[a][r]concat,split[c][d];[c][d]concat,setpts=1.25*PTS,fps=${FPS},gblur=sigma=2.2,colorchannelmixer=rr=0.5:gg=0.5:bb=0.52` });
    },
    async draw(f, i, n) {
      const t = i / FPS;
      world.copy(await c.next());
      f.camera(world, lk.zoom + 0.05 * (i / n), W / 2, 700);
      f.shade(0.55, 980, 1500);
      const k = easeBack((i + 2) / 8);
      f.draw(top.s, top.x + (top.s.w * (1 - k)) / 2, top.y + (top.s.h * (1 - k)) / 2, { scale: k, alpha: clamp((i + 2) / 4) });
      cards.forEach((q, j) => {
        const u = t - at[j];
        if (u < 0) return;
        const p = clamp((u + 1 / FPS) / 0.26);
        const both = t - at[1] - 0.5;
        const beat = both > 0 ? 0.035 * Math.max(0, Math.sin(both * 5.2 + (j ? Math.PI : 0))) : 0;
        const s = mix(0.6, 1, easeBack(p)) + beat;
        f.draw(q.s, W / 2 - (q.w / 2 + q.M) * s, Y[j] + q.h / 2 - (q.h / 2 + q.M) * s, { scale: s, alpha: clamp(p * 3) });
      });
      f.draw(say.s, Math.round((W - say.s.w) / 2), say.y, { alpha: clamp((t - at[1] - 0.2) / 0.2) });
      f.draw(sig, 0, 1276, { alpha: clamp((t - 0.3) / 0.3) });
    },
    close: () => c.close(),
  };
}

// ───────────── 만들기 ─────────────

/** 한 편. outDir 에 reel.mp4 · cover.jpg. 돌려줌: { seconds, faces, voiceless } */
export async function makeStoryReel(it, outDir, { voiceDir, sfxDir }) {
  const work = path.join(outDir, 'sound');
  mkdirSync(work, { recursive: true });
  const tones = Object.fromEntries(it.lines.map((x, k) => [`l${k}`, x.tone]));
  // 두 사람이 같은 성별이면(같은 목소리) 상대 쪽을 조금 낮춰 누가 말하는지 들리게
  const same = MALE.has(it.hero) === MALE.has(it.partner);
  const theirs = new Set(it.lines.flatMap((x, k) => (x.from === 'them' || x.cut === 'them' ? [`l${k}`] : [])));
  const voice = {};
  for (const key of ['hook', ...it.lines.map((_, k) => `l${k}`), 'ask']) {
    const src = path.join(voiceDir, `${it.id}-${key}.wav`);
    const v = prepVoice(src, path.join(work, `${key}.wav`), speedOf(tones[key], src, it.lines[Number(key.slice(1))]?.text), same && theirs.has(key) ? 0.92 : 1);
    if (v) voice[key] = v;
  }
  const plan = planStory(it, voice);
  const used = [];
  const face = (who, mood, tag) => {
    const p = pickClip(who, mood, `${it.id}|${tag}`, used);
    const again = used.includes(p.clip);
    used.push(p.clip);
    return { ...p, again };
  };
  const first = face(it.hero, it.heroMood, 'hook');
  const shots = [await faceMove({ pick: first, seed: `${it.id}|hook`, caption: it.hook, em: it.hookEm ?? [], seconds: plan.hook.seconds, kind: 'hook' })];
  const chatBase = { name: it.them, title: it.them, names: { them: it.them }, messages: plan.messages, avatarSrc: it.avatar === 'none' ? NOBODY : avatarUri(it.avatar ?? it.partner), tag: '연출한 대화' };
  let mood = it.heroMood;
  for (const [k, p] of plan.parts.entries()) {
    if (p.kind === 'cut') {
      if (p.who === it.hero) mood = p.mood;
      const pick = face(p.who, p.mood, `cut${k}`);
      shots.push(await faceMove({ pick, again: pick.again, seed: `${it.id}|cut${k}`, caption: p.text, seconds: p.seconds, kind: 'cut' }));
    } else {
      const shot = await chatShot({ chat: chatBase, plan: { steps: p.steps, seconds: p.seconds, chapters: false }, backdrop: first.clip, slideIn: p.first });
      shots.push(withPunch(shot, p.steps.flatMap((s, j) => (s.twist ? [{ at: s.at + s.wait, k: j }] : []))));
    }
  }
  shots.push(await askShot({ pick: face(it.hero, mood, 'ask'), seed: `${it.id}|ask`, options: it.ask.split('\n'), closing: it.closing, plan: plan.ask }));
  const file = path.join(outDir, 'reel.mp4');
  // 한꺼번에 많이 만들 때는 STORY_PRESET=faster 로 빨리 (글자·단색이 많아 눈으로는 차이가 없다)
  const seconds = await renderShots(shots, file, { crf: 24, preset: process.env.STORY_PRESET || 'slow', maxrate: 2400 });
  await saveFrame(await coverFrame({ face: { clip: first.clip }, hook: it.hook, em: it.hookEm ?? [], label: LABEL }), path.join(outDir, 'cover.jpg'));
  const layers = [
    ...plan.cues.map((c) => ({ file: sfxFile(c.sfx, sfxDir), t: c.at, volume: c.volume })),
    ...plan.says.filter((s) => voice[s.key]).map((s) => ({ file: voice[s.key].file, t: s.at, volume: voice[s.key].volume })),
  ].filter((l) => l.t < seconds - 0.05);
  mixInto(file, layers, seconds);
  return { seconds, faces: used.map((u) => path.basename(u, '.mp4')), voiceless: ['hook', 'ask'].filter((k) => !voice[k]) };
}

export const readItems = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
