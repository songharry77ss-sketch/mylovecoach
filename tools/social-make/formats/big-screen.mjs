// 「크고 꽉 찬 화면」 — chat-reel · pick-reel · app-reel 이 같이 쓰는 장면들 (2026-12-23).
//   첫 장면: 얼굴이 화면을 채운 AI 인물 + 두 줄 훅 → 대화: 휴대폰 화면을 꽉 채운 큰 말풍선 → 끝: 어두워진 얼굴 위 큰 자막 + 큰 답장 말풍선
//   예전 틀은 제목 아래 작은 상자 안에 말풍선이 들어가 휴대폰에서 안 읽히고 화면 아래 절반이 비어 있었다.
//
// 지키는 것 (big-reel.test.mjs 가 확인)
//   - 인스타 화면이 덮는 곳(위 220 · 아래 400 · 오른쪽 아래 120px)에는 글을 두지 않는다. 배경과 말풍선 바탕은 끝까지 채운다.
//   - 가장 작은 글씨도 36px. 안내 글(「AI로 만든 장면」·「연출한 대화」)도 같다 — 대신 눈에 덜 띄는 색으로.
//   - 상자 자막 · 포스터 같은 첫 화면 · 큰 앱 로고는 쓰지 않는다.
//   - 한 장면이 2.5초 넘게 멈춰 있지 않는다 (카메라가 천천히 다가가고, 그 안에 새 일이 생긴다).
import { appIcon, box, col, emoji, hasEmoji, row, svgOf, text } from '../kit.mjs';
import { Frame, clamp, easeBack, easeInOut, easeOut, mix, openClip, pictureSprite, sprite, withShadow } from '../stage.mjs';
import { FPS } from '../video.mjs';

export const W = 1080;
export const H = 1920;
/** 인스타가 덮지 않는 곳 — 글은 이 안에만 */
export const SAFE = { left: 40, top: 220, right: W - 40, bottom: H - 400, buttonsTop: 1000, buttonsLeft: W - 120 };
export const MIN_TEXT = 36;

const FONT = { fontFamily: 'Pretendard' };
const INK = '#191F28';
const YELLOW = '#FFE45C';
const MINE = '#FEE500';
const WALL = '#B9CDE0';
/** 자막 그림자 — 테두리처럼 또렷하게 한 겹, 넓게 번지게 한 겹 */
const SHADOW = [{ r: 4, k: 1.5, dy: 2 }, { r: 18, k: 0.95, dy: 6 }];
const SMALL_SHADOW = [{ r: 5, k: 1.1, dy: 1 }];
const chars = (s) => [...String(s ?? '')].length;
const frames = (sec) => Math.max(1, Math.round(sec * FPS));

// ───────────── 글자 재기 ─────────────

/** 글자 사이 (em) */
const LS = -0.028;
const widths = new Map();

/** 낱말들의 너비(em)를 한 번에 재서 기억해 둔다 */
async function measure(words, weight) {
  const need = [...new Set(words)].filter((w) => w && !widths.has(`${weight}|${w}`));
  if (!need.length) return;
  const S = 200;
  const tree = col({ ...FONT, alignItems: 'flex-start' }, ...need.map((w, i) => ({ type: 'div', key: `m${i}`, props: { style: { display: 'flex', whiteSpace: 'pre', fontSize: S, fontWeight: weight, letterSpacing: S * LS }, children: w } })));
  await svgOf(tree, 12000, need.length * S * 1.4 + 200, {
    onNode: (n) => {
      const m = /^m(\d+)$/.exec(String(n.key ?? ''));
      if (m) widths.set(`${weight}|${need[Number(m[1])]}`, n.width / S);
    },
  });
}
const SPACE = 0.215;
const wordsOf = (line) => String(line).split(' ').filter(Boolean);
const lineEm = (words, weight) => words.reduce((a, w) => a + (widths.get(`${weight}|${w}`) ?? chars(w) * 0.87), 0) + Math.max(0, words.length - 1) * SPACE;

/** 낱말을 maxEm 안에서 줄로 — 줄 수는 가장 적게, 그 안에서 가장 긴 줄이 가장 짧게 (한 줄만 삐죽 길지 않게) */
export function wrapWords(words, maxEm, weight = 600) {
  const n = words.length;
  if (!n) return [''];
  const memo = new Map();
  // best(i) = { lines, max, rag, at } : i 번째 낱말부터 끝까지
  const best = (i) => {
    if (i === n) return { lines: 0, max: 0, rag: 0, at: n };
    if (memo.has(i)) return memo.get(i);
    let out = null;
    for (let j = i + 1; j <= n; j++) {
      const w = lineEm(words.slice(i, j), weight);
      if (w > maxEm && j > i + 1) break;
      const next = best(j);
      const cand = { lines: next.lines + 1, max: Math.max(w, next.max), rag: next.rag + w * w, at: j };
      if (!out || cand.lines < out.lines || (cand.lines === out.lines && (cand.max < out.max - 0.01 || (Math.abs(cand.max - out.max) <= 0.01 && cand.rag < out.rag)))) out = cand;
    }
    memo.set(i, out);
    return out;
  };
  const lines = [];
  for (let i = 0; i < n; ) {
    const j = best(i).at;
    lines.push(words.slice(i, j).join(' '));
    i = j;
  }
  return lines;
}

/** 여러 줄이 maxW(px) 안에 들어가는 가장 큰 글자 크기 */
const fitSize = (lines, maxW, lo, hi, weight) => Math.round(clamp(maxW / Math.max(0.1, ...lines.map((l) => lineEm(wordsOf(l), weight))), lo, hi));

// ───────────── 큰 자막 ─────────────

const bare = (s) => String(s).replaceAll('*', '');
/** 줄 → [글, 강조] 토막. em: 강조할 낱말들, 또는 글 안의 *별표* */
function parts(line, em = []) {
  if (line.includes('*')) return line.split(/(\*[^*]+\*)/).filter(Boolean).map((p) => [bare(p), /^\*.+\*$/.test(p)]);
  if (!em.length) return [[line, false]];
  const re = new RegExp(`(${em.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return line.split(re).filter(Boolean).map((p) => [p, em.includes(p)]);
}

/**
 * 상자 없는 큰 자막 → { s: 조각, x, y, size, w, h, lines }. 가운데 정렬이되, 오른쪽 아래(인스타 단추 자리)에 걸리면 왼쪽으로 민다.
 * lines: 줄 목록 · em: 노란 낱말 · yellow: 노란 줄 번호 · y: 위쪽, 또는 bottom: 아래쪽
 */
export async function bigText(lines, { size: [lo, hi] = [88, 104], weight = 900, em = [], yellow = [], color = '#FFFFFF', y, bottom, lineHeight = 1.24, maxW } = {}) {
  await measure(lines.flatMap((l) => wordsOf(bare(l))), weight);
  const inButtons = (y ?? bottom - 200) > SAFE.buttonsTop - 260;
  const room = maxW ?? (inButtons ? SAFE.buttonsLeft - SAFE.left : SAFE.right - SAFE.left);
  const plain = lines.map(bare);
  const size = fitSize(plain, room, Math.min(lo, hi), hi, weight);
  const M = 60; // 그림자 자리
  const textW = Math.ceil(Math.max(...plain.map((l) => lineEm(wordsOf(l), weight))) * size) + 8;
  const w = textW + M * 2;
  const h = Math.ceil(lines.length * size * lineHeight) + M * 2;
  const tree = col(
    { ...FONT, width: w, height: h, padding: `${M}px 0`, alignItems: 'center' },
    ...lines.map((line, i) =>
      row(
        { height: size * lineHeight, justifyContent: 'center' },
        ...parts(line, em).map(([p, on]) => text(p, { fontSize: size, fontWeight: weight, color: on || yellow.includes(i) ? YELLOW : color, letterSpacing: size * LS, lineHeight, whiteSpace: 'pre' })),
      ),
    ),
  );
  const top = y ?? bottom - (h - M * 2);
  let x = Math.round((W - textW) / 2);
  if (inButtons) x = Math.min(x, SAFE.buttonsLeft - textW);
  x = Math.max(SAFE.left - 10, x);
  return { s: withShadow(await sprite(tree, w, h), SHADOW), x: x - M, y: top - M, size, lines: plain, box: { x, y: top, w: textW, h: h - M * 2 } };
}

/** 글을 자막 줄로 — 한 줄 maxEm 안에서, 길어도 max 줄까지 (넘치면 글자를 줄인다) */
export async function captionLines(value, { maxEm = 9.4, max = 3, weight = 900 } = {}) {
  const src = bare(value).trim();
  if (src.includes('\n')) return src.split('\n');
  const words = wordsOf(src);
  await measure(words, weight);
  let lines = wrapWords(words, maxEm, weight);
  for (let m = maxEm + 0.6; lines.length > max && m < 20; m += 0.6) lines = wrapWords(words, m, weight);
  return lines;
}

/** 위쪽 작은 안내 글 — 정직 표시. 눈에 덜 띄는 색이되 36px 아래로 줄이지 않는다 */
async function labelSprite(value) {
  const h = 90;
  const s = withShadow(await sprite(row({ ...FONT, width: W, height: h, justifyContent: 'center' }, text(value, { fontSize: MIN_TEXT, fontWeight: 600, color: 'rgba(255,255,255,0.8)', letterSpacing: -0.8 })), W, h), SMALL_SHADOW);
  return { s, x: 0, y: SAFE.top - 4 };
}

/** 아래 작은 앱 이름 — 로고 화면이 아니라 이야기 끝의 한 줄 */
async function signSprite(line = '나만의 연애코치') {
  const h = 100;
  const s = withShadow(await sprite(row({ ...FONT, width: W, height: h, justifyContent: 'center', gap: 18 }, appIcon(60), text(line, { fontSize: 44, fontWeight: 800, color: 'rgba(255,255,255,0.94)', letterSpacing: -1.4 })), W, h), SMALL_SHADOW);
  return { s, x: 0, y: SAFE.bottom - 110 };
}

// ───────────── 얼굴 장면 ─────────────

const headSpan = (k, n, len = 6) => clamp((k + 1) / Math.min(len, n));

/**
 * 첫 장면 — 얼굴이 화면을 채우고 두 줄 훅. 첫 프레임부터 훅이 보인다 (넘기는 사람도 무슨 이야기인지 알게).
 * face: { clip, from? } · hook: 두 줄 · em: 노란 낱말
 */
export async function faceShot({ face, hook, em = [], seconds = 1.45, label = 'AI로 만든 장면' }) {
  const lines = String(hook).split('\n');
  const cap = await bigText(lines, { size: [88, 104], em, bottom: 1466 });
  const lab = await labelSprite(label);
  let clip;
  return {
    kind: 'face',
    seconds,
    texts: [cap],
    open() {
      clip = openClip(face.clip, { from: face.from ?? 0, frames: frames(seconds), w: W, h: H });
    },
    async draw(f, i, n) {
      f.copy(await clip.next());
      f.shade(0.62, 980, 1420);
      f.draw(lab.s, lab.x, lab.y);
      const k = easeOut(headSpan(i, n, 5));
      const out = clamp((n - i) / 4);
      const s = mix(0.94, 1, k);
      f.draw(cap.s, cap.x + (cap.s.w * (1 - s)) / 2, cap.y + (cap.s.h * (1 - s)) / 2, { scale: s, alpha: out });
    },
    close: () => clip.close(),
  };
}

/** 표지 — 프로필 격자(가운데 4:5 · 3:4)에서도 훅이 읽히게 더 크게 */
export async function coverFrame({ face, hook, em = [], label = 'AI로 만든 장면' }) {
  const f = new Frame(W, H);
  const pic = await pictureSprite(face.clip, W, H);
  f.copy(pic.px);
  f.shade(0.7, 860, 1400);
  const lab = await labelSprite(label);
  f.draw(lab.s, lab.x, 296);
  const cap = await bigText(String(hook).split('\n'), { size: [92, 138], em, bottom: 1520, maxW: 960 });
  f.draw(cap.s, Math.round((W - cap.s.w) / 2), cap.y);
  return f;
}

// ───────────── 휴대폰 속 대화 ─────────────

/** 휴대폰 뒤에 까는 흐린 배경 (첫 장면의 얼굴 — 같은 자리에서 이어지는 느낌) */
const BLUR = 'scale=135:240,gblur=sigma=6,scale=1080:1920:flags=bicubic,gblur=sigma=8,eq=brightness=-0.16:saturation=0.9';

/** 휴대폰 화면 자리. 대화 칸(chatTop~chatBottom) 아래 입력창과 자판이 인스타 글·단추가 덮는 곳을 채운다 */
export const PHONE = { x: 10, y: 196, w: 1060, bezel: 14, r: 100, head: 142, inputTop: 1400, inputH: 120 };
const INNER = { x: PHONE.x + PHONE.bezel, y: PHONE.y + PHONE.bezel, w: PHONE.w - PHONE.bezel * 2 };
export const CHAT = { top: INNER.y + PHONE.head, bottom: PHONE.inputTop };
/** 해설 자막이 뜨는 동안 대화가 올라가 있는 자리의 아래끝 */
const NOTE_BOTTOM = 1128;
/** 말풍선 글자 크기 — 짧은 대화는 크게, 아무리 길어도 60px (그 뒤로는 위로 밀려 올라간다) */
export const BUBBLE = { min: 60, max: 118 };
/** em 단위 크기 */
const B = { padX: 0.56, padY: 0.38, line: 1.32, same: 0.22, turn: 0.56, avatar: 1.55, weight: 600 };
/** 오른쪽 끝 — 말풍선 바탕은 조금 더 나가도 글은 단추 자리에 안 걸린다 */
const RIGHT = 988;

const KEYS = ['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ', 'ㅁㄴㅇㄹㅎㅗㅓㅏㅣ', 'ㅋㅌㅊㅍㅠㅜㅡ'];
function keyboard(w) {
  const u = w / 10.6;
  const key = (label, kw = u - 10, bg = '#FFFFFF') => box({ width: kw, height: 112, margin: '0 5px', borderRadius: 14, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }, text(label, { fontSize: 48, fontWeight: 500, color: INK }));
  return col(
    { position: 'absolute', left: 0, right: 0, top: PHONE.inputTop + PHONE.inputH - INNER.y, height: 700, paddingTop: 20, backgroundColor: '#D1D5DB', alignItems: 'center' },
    ...KEYS.map((line, i) => row({ marginTop: i ? 18 : 0 }, ...(i === 2 ? [key('', u * 1.4, '#B4BAC4')] : []), ...[...line].map((c) => key(c)), ...(i === 2 ? [key('', u * 1.4, '#B4BAC4')] : []))),
  );
}

/** 휴대폰 틀 · 이름 줄 · 입력창 · 자판 (말풍선은 그 위에 따로) */
async function phoneSprite({ name, tag, input = true }) {
  const chevron = box({ width: 34, height: 34, marginLeft: 14, marginRight: 30, borderLeft: `8px solid ${INK}`, borderBottom: `8px solid ${INK}`, transform: 'rotate(45deg)' });
  return sprite(
    box(
      { ...FONT, width: W, height: H },
      box(
        { position: 'absolute', left: PHONE.x, top: PHONE.y, width: PHONE.w, height: H, borderRadius: PHONE.r, backgroundColor: '#0B0C0F', border: '3px solid #3A3E46', padding: PHONE.bezel - 3 },
        box(
          { width: INNER.w, height: H, borderRadius: PHONE.r - PHONE.bezel, overflow: 'hidden', backgroundColor: WALL },
          row(
            { position: 'absolute', left: 0, right: 0, top: 0, height: PHONE.head, padding: '6px 44px 0', backgroundColor: '#C6D7E7' },
            chevron,
            nameRow(name, 58, INK),
            tag ? text(tag, { marginLeft: 22, marginTop: 8, fontSize: MIN_TEXT, fontWeight: 600, color: '#6B7F93', letterSpacing: -0.8 }) : null,
          ),
          input && row(
            { position: 'absolute', left: 0, right: 0, top: PHONE.inputTop - INNER.y, height: PHONE.inputH, padding: '0 26px', backgroundColor: '#FFFFFF' },
            box({ flexGrow: 1, height: 88, borderRadius: 44, backgroundColor: '#F1F3F6' }),
            box({ width: 88, height: 88, marginLeft: 20, borderRadius: 44, backgroundColor: '#E5E8EB', alignItems: 'center', justifyContent: 'center' }, arrow('#AEB6C1')),
          ),
          input && keyboard(INNER.w),
        ),
      ),
    ),
    W,
    H,
  );
}
const arrow = (color) => text('↑', { fontSize: 52, fontWeight: 900, color });

const PICTO = /(\p{Extended_Pictographic}️?)/u;
const nameRow = (value, size, color) =>
  row(
    {},
    ...String(value)
      .split(PICTO)
      .filter((p) => p.trim())
      .filter((p) => !PICTO.test(p) || hasEmoji(p))
      .map((p) => (PICTO.test(p) ? emoji(p, Math.round(size * 0.96), { marginLeft: 10 }) : text(p.trim(), { fontSize: size, fontWeight: 800, color, letterSpacing: size * LS }))),
  );

/** 말풍선 한 개 (글자 z px) */
async function bubbleSprite(lines, z, { mine, first, ring }) {
  const w = Math.ceil(Math.max(...lines.map((l) => lineEm(wordsOf(l), B.weight))) * z + z * B.padX * 2) + 6;
  const h = Math.ceil((lines.length * B.line + B.padY * 2) * z);
  const R = 14; // 테두리 자리
  const r = Math.round(z * 0.62);
  const tail = Math.round(z * 0.14);
  const tree = box(
    { ...FONT, width: w + R * 2, height: h + R * 2, padding: R },
    col(
      { width: w, height: h, justifyContent: 'center', padding: `0 ${Math.round(z * B.padX)}px`, borderRadius: r, ...(first ? (mine ? { borderTopRightRadius: tail } : { borderTopLeftRadius: tail }) : {}), backgroundColor: mine ? MINE : '#FFFFFF', ...(ring ? { boxShadow: `0 0 0 10px ${ring}` } : {}) },
      ...lines.map((l) => text(l, { fontSize: z, fontWeight: B.weight, color: INK, letterSpacing: z * LS, lineHeight: B.line, whiteSpace: 'pre' })),
    ),
  );
  return { s: await sprite(tree, w + R * 2, h + R * 2), pad: R, w, h };
}

const dotsSprite = async (z, on) => {
  const d = Math.round(z * 0.3);
  const w = Math.round(z * 2.5);
  const h = Math.round(z * (B.line + B.padY * 2));
  const s = await sprite(
    row({ width: w, height: h, justifyContent: 'center', gap: Math.round(d * 0.7), borderRadius: Math.round(z * 0.62), borderTopLeftRadius: Math.round(z * 0.14), backgroundColor: '#FFFFFF' }, ...[0, 1, 2].map((i) => box({ width: d, height: d, borderRadius: d, backgroundColor: i === on ? '#7C8894' : '#CBD2D9' }))),
    w,
    h,
  );
  return { s, pad: 0, w, h };
};

const faceSprite = (src, size) => sprite(box({ width: size, height: size }, { type: 'img', props: { src, width: size, height: size, style: { width: size, height: size, borderRadius: Math.round(size * 0.38) } } }), size, size);
const emojiFace = (e, size) => sprite(box({ width: size, height: size, borderRadius: Math.round(size * 0.38), backgroundColor: '#E6DEFF', alignItems: 'center', justifyContent: 'center' }, emoji(e, Math.round(size * 0.66))), size, size);

const tagSprite = async (value, size, { color = '#3C4A58', bg, weight = 700 } = {}) => {
  await measure(wordsOf(value), weight);
  const w = Math.ceil(lineEm(wordsOf(value), weight) * size) + (bg ? size * 1.5 : 10);
  const h = Math.ceil(size * (bg ? 1.75 : 1.3));
  return sprite(row({ ...FONT, width: w, height: h, justifyContent: bg ? 'center' : 'flex-start', ...(bg ? { backgroundColor: bg, borderRadius: h } : {}) }, text(value, { fontSize: size, fontWeight: weight, color, letterSpacing: size * LS, whiteSpace: 'pre' })), w, h);
};

const smallSize = (z) => Math.max(MIN_TEXT, Math.round(z * 0.56));

/**
 * 말풍선들을 글자 크기 z 로 놓아 본다 → { items: [{ m, lines, x|right, y, w, h, first }], h }. (y 는 대화 맨 위 기준)
 * msgs: [{ from, text } | { day }], names: { them, me } — 이름표 (me 는 대비형에서만)
 */
export function layoutChat(msgs, z, { names = {}, avatar = true } = {}) {
  const av = avatar ? Math.round(clamp(z * B.avatar, 92, 140)) : 0;
  const left = INNER.x + 24 + (avatar ? av + 20 : 6);
  const maxThem = (RIGHT - left) / z - B.padX * 2;
  const maxMe = (RIGHT - (INNER.x + 90)) / z - B.padX * 2;
  const small = smallSize(z);
  let y = 0;
  let prev = null;
  const items = [];
  for (const m of msgs) {
    if (m.day) {
      if (items.length) y += z * B.turn;
      const h = Math.ceil(small * 1.75);
      items.push({ m, day: true, y, h, w: 0 });
      y += h;
      prev = null;
      continue;
    }
    const mine = m.from === 'me';
    const first = m.from !== prev;
    if (items.length) y += z * (first ? B.turn : B.same);
    const label = first ? (mine ? names.me : names.them) : null;
    const labelY = y;
    if (label) y += Math.ceil(small * 1.42);
    const lines = String(m.text).includes('\n') ? m.text.split('\n') : wrapWords(wordsOf(m.text), mine ? maxMe : maxThem, B.weight);
    const w = Math.ceil(Math.max(...lines.map((l) => lineEm(wordsOf(l), B.weight))) * z + z * B.padX * 2) + 6;
    const h = Math.ceil((lines.length * B.line + B.padY * 2) * z);
    items.push({ m, mine, first, lines, y, h, w, x: mine ? RIGHT - w : left, ...(label ? { label, labelY } : {}), ...(first && !mine && avatar ? { av, avX: INNER.x + 24, avY: labelY } : {}) });
    y += h;
    prev = m.from;
  }
  return { z, items, h: y, small };
}

/** 칸 높이 room 안에 다 들어가는 가장 큰 글자. 안 들어가면 min (위로 밀려 올라감) */
export function fitChat(msgs, room, { min = BUBBLE.min, max = BUBBLE.max, ...opt } = {}) {
  for (let z = Math.round(max); z > min; z -= 2) {
    const l = layoutChat(msgs, z, opt);
    if (l.h > room) continue;
    // 한 낱말이 칸보다 넓어 잘리는 크기는 건너뛴다
    if (l.items.some((it) => !it.day && it.w > (it.mine ? RIGHT - INNER.x - 60 : RIGHT - it.x) + 2)) continue;
    return l;
  }
  return layoutChat(msgs, min, opt);
}

/** 읽는 데 걸리는 시간(초) */
export const readSeconds = (s, { base = 0.5, per = 0.045, lo = 0.75, hi = 1.7 } = {}) => clamp(base + chars(s) * per, lo, hi);
const EMOJI_HEAD = /^[\p{Extended_Pictographic}️‍\s]+/u;
/** 해설 꼬리표 → 자막 글 (앞의 ✅ · 👀 같은 표시는 뺀다) */
export const noteText = (s) => String(s ?? '').replace(EMOJI_HEAD, '').trim();

/**
 * 대화가 오가는 순서와 시각. 말풍선마다: 준비(상대는 「입력 중」, 나는 자판 치기) → 뜸 → 읽는 시간(해설이 있으면 자막).
 * 날짜 줄이 둘 이상이면(1개월 vs 2년) 장(章)을 나눠 큰 글씨로 알리고 대화를 새로 시작한다.
 * skip: 앞의 몇 개는 이미 오간 말 — 처음부터 보이고 시간을 쓰지 않는다
 * 돌려줌: { steps: [{ kind: 'card' | 'msg', at, ... }], seconds }
 */
export function planChat(messages, { pace = 1, lead = true, tail = 0.25, holdLast, skip = 0 } = {}) {
  const days = messages.filter((m) => m.day).length;
  const chapters = !skip && days >= 2 && messages[0].day;
  const steps = [];
  let t = 0;
  let from = 0; // 이 장의 첫 말
  let prev = null;
  messages.forEach((m, i) => {
    if (i < skip) {
      prev = m.day ? null : m.from;
      return;
    }
    if (m.day) {
      if (chapters) {
        const seconds = 0.8 * pace;
        steps.push({ kind: 'card', i, at: t, seconds, text: m.day });
        t += seconds;
        from = i + 1;
      }
      prev = null;
      return;
    }
    const mine = m.from === 'me';
    const note = noteText(m.note);
    const wait = lead ? (mine ? clamp(0.2 + chars(m.text) * 0.026, 0.34, 0.8) : prev === 'them' ? 0.24 : 0.36) * pace : 0;
    let hold = readSeconds(m.text, mine ? { base: 0.42, per: 0.018, lo: 0.52, hi: 0.9 } : {}) * pace;
    let noteAt = null;
    if (note) {
      noteAt = 0.42 * pace;
      hold = noteAt + readSeconds(note, { base: 0.62, per: 0.05, lo: 1.0, hi: 1.55 }) * pace;
    }
    steps.push({ kind: 'msg', i, from, mine, at: t, wait, hold, ...(note ? { note, noteAt: t + wait + noteAt } : {}) });
    t += wait + hold;
    prev = m.from;
  });
  if (holdLast) t += holdLast;
  return { steps, seconds: t + tail, chapters };
}

/** 대화 소리 — 첫 말은 띠링, 이어지는 말·보낸 말은 톡, 치는 동안 타닥 */
export function chatSounds(plan) {
  const out = [];
  let prev = null;
  for (const s of plan.steps) {
    if (s.kind === 'card') {
      out.push({ at: s.at, sfx: 'whoosh', volume: 0.45 });
      prev = null;
      continue;
    }
    if (s.mine) {
      if (s.wait >= 0.3) out.push({ at: s.at, sfx: 'typing', volume: 0.3 });
      out.push({ at: s.at + s.wait, sfx: 'pop' });
    } else out.push({ at: s.at + s.wait, sfx: prev === 'them' ? 'pop' : 'ding', volume: prev === 'them' ? 0.8 : 0.6 });
    prev = s.mine ? 'me' : 'them';
  }
  return out;
}

/**
 * 휴대폰 화면을 꽉 채운 대화. 말이 늘면 글자가 들어가는 만큼 줄고(60px 까지), 그래도 넘치면 위로 밀려 올라간다.
 * 해설은 말풍선 아래 꼬리표 대신 화면 아래 큰 자막 — 그동안 그 말풍선만 밝게 남긴다.
 * chat: { name, tag, messages, names?, avatarSrc?, avatar? } · plan: planChat() · backdrop: 흐린 배경 그림
 */
export async function chatShot({ chat, plan, backdrop, slideIn = true, clock = true }) {
  const msgs = chat.messages;
  await measure(msgs.flatMap((m) => wordsOf(m.text ?? '')), B.weight);
  const opt = { names: chat.names ?? { them: chat.name }, avatar: chat.showAvatar !== false };
  const phone = await phoneSprite({ name: chat.title ?? chat.name, tag: chat.tag ?? '연출한 대화' });
  const back = await pictureSprite(backdrop, W, H, BLUR);
  const base = new Frame(W, H).copy(back.px).draw(phone, 0, 0);
  const region = (note) => ({ top: CHAT.top + 26, bottom: (note ? NOTE_BOTTOM : CHAT.bottom) - 30 });

  // 단계마다의 배치 (장이 바뀌면 글자 크기도 새로)
  const states = [];
  let zPrev = Infinity;
  for (const s of plan.steps) {
    if (s.kind === 'card') {
      zPrev = Infinity;
      states.push(null);
      continue;
    }
    // 장이 하나면 앞의 날짜 줄(「헤어지고 석 달 뒤」)도 같이 보인다. 장을 나누면 장 이름을 위에 남긴다
    const seen = plan.chapters ? [{ day: msgs[s.from - 1]?.day }, ...msgs.slice(s.from, s.i + 1)].filter((m) => m.day || m.text) : msgs.slice(0, s.i + 1);
    const R = region(s.note);
    const l = fitChat(seen, R.bottom - R.top, { ...opt, max: Math.min(BUBBLE.max, zPrev) });
    zPrev = l.z;
    const H0 = R.bottom - R.top;
    l.top = l.h <= H0 ? R.top + (H0 - l.h) / 2 : R.bottom - l.h;
    states.push(l);
  }

  // 조각 그려 두기: 말풍선은 (단계 글자 크기, 줄 나눔)마다
  const cache = new Map();
  const once = async (key, make) => {
    if (!cache.has(key)) cache.set(key, await make());
    return cache.get(key);
  };
  const pic = (z, it, ring) => once(`b|${z}|${it.mine}|${it.first}|${it.lines.join('/')}|${ring ?? ''}`, () => bubbleSprite(it.lines, z, { mine: it.mine, first: it.first, ring }));
  const avatarPic = (size) => once(`a|${size}`, () => (chat.avatarSrc ? faceSprite(chat.avatarSrc, size) : emojiFace(chat.avatar ?? '🙂', size)));
  for (const [k, l] of states.entries()) {
    if (!l) continue;
    for (const it of l.items) {
      if (it.day) it.s = await once(`d|${l.small}|${it.m.day}`, () => tagSprite(it.m.day, Math.max(l.small, 40), { color: '#FFFFFF', bg: 'rgba(40,58,78,0.42)' }));
      else {
        it.p = await pic(l.z, it);
        if (it.label) it.ls = await once(`n|${l.small}|${it.label}`, () => tagSprite(it.label, l.small, { weight: 700 }));
        if (it.av) it.as = await avatarPic(it.av);
      }
    }
    const s = plan.steps[k];
    const last = l.items.at(-1);
    if (!s.mine) l.dots = await Promise.all([0, 1, 2].map((d) => once(`t|${l.z}|${d}`, () => dotsSprite(Math.min(l.z, 84), d))));
    if (s.note) {
      last.ringed = await pic(l.z, last, ringColor(last.m.hl));
      const lines = await captionLines(s.note, { maxEm: 9.2, max: 2 });
      l.note = await bigText(lines, { size: [84, 122], yellow: lines.length > 1 ? [lines.length - 1] : [], y: lines.length > 1 ? 1180 : 1226 });
    }
  }
  const cards = await Promise.all(plan.steps.map((s) => (s.kind === 'card' ? cardText(s.text) : null)));
  // 입력창에 치는 글
  const typed = [];
  for (const [k, s] of plan.steps.entries()) typed[k] = s.kind === 'msg' && s.mine && s.wait >= 0.2 ? await typedSprites(msgs[s.i].text) : null;
  const clocks = new Map();
  if (clock) for (const m of msgs) if (m.time && !clocks.has(m.time)) clocks.set(m.time, await tagSprite(m.time, 42, { color: '#4C6075', weight: 700 }));

  const world = new Frame(W, H);
  let before = null;
  const SLIDE = slideIn ? 9 : 0;
  const clip = { x: INNER.x, y: CHAT.top, w: INNER.w, h: CHAT.bottom - CHAT.top };
  const stepAt = (t) => {
    let k = 0;
    while (k + 1 < plan.steps.length && plan.steps[k + 1].at <= t + 1e-6) k++;
    return k;
  };

  const drawState = (t) => {
    const k = stepAt(t);
    const s = plan.steps[k];
    world.copy(base);
    if (s.kind === 'card') {
      // 장이 바뀔 때는 앞 대화가 위로 빠져나간다
      const u = (t - s.at) / 0.28;
      const prev = states[k - 1];
      if (prev && u < 1) drawItems(prev, prev, 1, { dy: -easeInOut(u) * 1100, alpha: 1 - u });
      return { k, s, shade: 0 };
    }
    const l = states[k];
    const prev = plan.steps[k - 1]?.kind === 'msg' ? states[k - 1] : null;
    // 상대 말은 「입력 중」이 뜰 때 자리가 먼저 난다. 내 말은 보낼 때 밀려 올라간다
    const moveAt = s.mine ? s.at + s.wait : s.at;
    const u = prev ? easeOut((t - moveAt) / 0.3) : 1;
    const born = s.at + s.wait;
    const time = msgs[t >= born ? s.i : Math.max(0, s.i - 1)]?.time ?? msgs[s.i].time;
    const cs = clocks.get(time);
    if (cs) world.draw(cs, INNER.x + INNER.w - 44 - cs.w, INNER.y + 48);
    // 해설이 뜨면 나머지를 어둡게
    const spot = s.note ? easeOut((t - s.noteAt) / 0.22) : 0;
    const last = l.items.length - 1;
    if (u < 1 && t < moveAt) drawItems(prev, prev, 1);
    else drawItems(prev ?? l, l, u, { upto: last - 1, read: !s.mine || seenAt(s, t) < 0.5 });
    if (spot) world.dim(1 - 0.3 * spot, { ...clip, y: CHAT.top, h: H - CHAT.top });
    const it = l.items[last];
    const top = (prev && prev.items.length ? mix(l.top + entry(l, prev), l.top, u) : l.top) + it.y;
    if (t < born) {
      if (!s.mine && l.dots && t >= s.at) {
        const d = l.dots[Math.floor((t - s.at) / 0.12) % 3];
        head(l, it, u, top, clamp((t - s.at) / 0.1));
        world.draw(d.s, it.x, top, { alpha: clamp((t - s.at) / 0.08), clip });
      } else if (s.mine) typing(typed[k], (t - s.at) / Math.max(0.01, s.wait));
    } else {
      head(l, it, 1, top, 1);
      const p = clamp((t - born + 1 / FPS) / 0.26);
      const g = p < 1 ? mix(0.55, 1, easeBack(p)) : 1 + 0.035 * Math.sin(Math.PI * clamp((t - (s.noteAt ?? Infinity)) / 0.32));
      const q = spot > 0.5 ? it.ringed : it.p;
      place(q, it, top, g, clamp(p * 3));
      // 「1」 — 보낸 말 옆에, 상대가 읽으면 사라진다
      if (s.mine) unread(it, top, l, seenAt(s, t));
    }
    return { k, s, l, spot };
  };
  /** 새 말이 들어올 때 앞 말들이 있던 자리와의 차이 (새 말풍선도 같이 올라오게) */
  const entry = (l, prev) => prev.top + prev.h - (l.top + l.items.at(-1).y) + 40;
  const place = (q, it, y, g, alpha) => {
    // 꼬리 쪽(상대는 왼쪽 위, 나는 오른쪽 위)을 붙잡고 커진다
    const x = it.mine ? it.x + it.w - (it.w + q.pad) * g : it.x - q.pad * g;
    world.draw(q.s, x, y - q.pad * g, { scale: g, alpha, clip });
  };
  const head = (l, it, u, top, alpha) => {
    if (it.as) world.draw(it.as, it.avX, top - it.y + it.avY, { alpha, clip });
    if (it.ls) world.draw(it.ls, it.mine ? RIGHT - it.ls.w : it.x + 4, top - it.y + it.labelY - 2, { alpha, clip });
  };
  /** 「1이 사라짐」 해설이면 그 순간, 읽힌 말(read)이면 seen 에 「1」이 사라진다 */
  const seenAt = (s, t) => (s.seen !== undefined ? 1 - clamp((t - s.seen) / 0.15) : /1이/.test(s.note ?? '') ? 1 - clamp((t - s.noteAt) / 0.15) : 1);
  const unread = (it, top, l, alpha) => {
    const u1 = cache.get(`u|${l.small}`);
    if (u1) world.draw(u1, it.x - u1.w - 14, top + it.h - u1.h - 4, { alpha, clip });
  };
  const drawItems = (a, b, u, { upto = b.items.length - 1, dy = 0, alpha = 1, read = false } = {}) => {
    const r = mix(a.z / b.z, 1, u);
    // 상대가 답한 뒤에는 그 앞에 보낸 말의 「1」이 없다
    const lastThem = b.items.findLastIndex((x, j) => j <= upto && !x.day && !x.mine);
    for (let j = 0; j <= upto; j++) {
      const it = b.items[j];
      const old = a.items[j] ?? it;
      const y = mix(a.top + old.y, b.top + it.y, u) + dy;
      if (it.day) {
        world.draw(it.s, (W - it.s.w * r) / 2, y, { scale: r, alpha, clip });
        continue;
      }
      if (y + it.h * r < CHAT.top - 40) continue;
      if (it.as) world.draw(it.as, it.avX, mix(a.top + (old.avY ?? it.avY), b.top + it.avY, u) + dy, { scale: mix((old.av ?? it.av) / it.av, 1, u), alpha, clip });
      if (it.ls) world.draw(it.ls, it.mine ? RIGHT - it.ls.w : mix(old.x, it.x, u) + 4, mix(a.top + (old.labelY ?? it.labelY), b.top + it.labelY, u) - 2 + dy, { alpha, clip });
      // 줄 수가 바뀌는 순간(큰 글자 두 줄 → 작은 글자 한 줄) 옛 크기로 부풀린 한 줄이 화면 밖으로 잘리지 않게
      const q = Math.min(r, (it.mine ? RIGHT - INNER.x - 16 : INNER.x + INNER.w - 16 - it.x) / it.w);
      const x = it.mine ? it.x + it.w - it.w * q - it.p.pad * q : mix(old.x, it.x, u) - it.p.pad * q;
      world.draw(it.p.s, x, y - it.p.pad * q, { scale: q, alpha, clip });
      if (!read && it.mine && !it.m?.read && j > lastThem) unread(it, y, b, alpha);
    }
  };
  const typing = (list, k) => {
    if (!list) return;
    const t = list[Math.min(list.length - 1, Math.floor(clamp(k * 1.12) * list.length))];
    const room = INNER.w - 26 * 2 - 88 - 20 - 36 - 30;
    const x0 = INNER.x + 26 + 36;
    const field = { x: x0, y: PHONE.inputTop, w: room, h: PHONE.inputH };
    world.draw(t, Math.min(x0, x0 + room - t.w), PHONE.inputTop + (PHONE.inputH - t.h) / 2, { clip: field });
    world.draw(cache.get('send'), INNER.x + INNER.w - 26 - 88, PHONE.inputTop + 16);
  };
  for (const l of states) if (l && !cache.has(`u|${l.small}`)) cache.set(`u|${l.small}`, await tagSprite('1', Math.max(44, l.small), { color: '#FF9500', weight: 800 }));
  cache.set('send', await sprite(box({ ...FONT, width: 88, height: 88, borderRadius: 44, backgroundColor: MINE, alignItems: 'center', justifyContent: 'center' }, arrow(INK)), 88, 88));

  return {
    kind: 'chat',
    seconds: plan.seconds,
    plan,
    states,
    texts: states.filter((l) => l?.note).map((l) => l.note),
    open(f) {
      if (slideIn) before = f.px.slice();
    },
    draw(f, i, n) {
      const t = i / FPS;
      const st = drawState(t);
      // 손에 든 휴대폰처럼 아주 천천히 다가가며 흔들린다 · 해설이 뜨면 조금 더 다가간다
      const z = 1.008 + 0.014 * (i / Math.max(1, n)) + 0.012 * (st.spot ?? 0);
      f.camera(world, z, W / 2, 900, 2.6 * Math.sin(t * 1.9), 2.6 * Math.sin(t * 1.4 + 1));
      if (i < SLIDE) {
        // 휴대폰을 들어 올린다: 얼굴 위로 화면이 올라온다
        const k = easeOut((i + 1) / SLIDE);
        const off = Math.round((1 - k) * 1500);
        const shot = { w: W, h: H, px: f.px.slice() };
        f.copy(before).dim(1 - 0.35 * k);
        f.draw(shot, 0, off, { clip: { x: 0, y: PHONE.y + off, w: W, h: H } });
        if (k > 0.85) f.draw({ w: W, h: PHONE.y, px: back.px.subarray(0, W * PHONE.y) }, 0, 0, { alpha: (k - 0.85) / 0.15 });
      }
      if (st.s.kind === 'card') {
        const c = cards[st.k];
        const u = (t - st.s.at) / st.s.seconds;
        const a = clamp(u / 0.14) * clamp((1 - u) / 0.14);
        f.dim(1 - 0.55 * a);
        const g = mix(0.9, 1, easeOut(u / 0.3)) + 0.03 * u;
        f.draw(c.s, c.x + (c.s.w * (1 - g)) / 2, c.y + (c.s.h * (1 - g)) / 2, { scale: g, alpha: a });
      } else if (st.spot) {
        f.shade(0.76 * st.spot, 1020, 1300);
        const c = st.l.note;
        f.draw(c.s, c.x, c.y + (1 - st.spot) * 40, { alpha: st.spot });
      }
    },
  };
}
const ringColor = (hl) => ({ '#20B97A': '#17C07E', '#12B886': '#17C07E', '#F5A623': '#FF9F1A', '#3DA0F2': '#3DA0F2' })[hl] ?? '#FF9F1A';

/** 장 이름 (「연애 1개월 차」) */
const cardText = async (value) => {
  const lines = await captionLines(value, { maxEm: 7, max: 2 });
  return bigText(lines, { size: [96, 150], yellow: [lines.length - 1], y: 780 });
};

async function typedSprites(value) {
  const all = [...String(value)];
  const step = Math.max(1, Math.ceil(all.length / 7));
  const out = [];
  for (let n = step; ; n = Math.min(all.length, n + step)) {
    const part = all.slice(0, n).join('');
    await measure(wordsOf(part), 500);
    const w = Math.ceil(lineEm(wordsOf(part), 500) * 48 + (part.endsWith(' ') ? 12 : 0)) + 24;
    out.push(await sprite(row({ ...FONT, width: w, height: 66 }, text(part, { fontSize: 48, fontWeight: 500, color: INK, letterSpacing: 48 * LS, whiteSpace: 'pre' }), box({ width: 5, height: 52, marginLeft: 5, backgroundColor: '#3DA0F2' })), w, 66));
    if (n >= all.length) break;
  }
  return out;
}

// ───────────── 고르기: 큰 말풍선 하나씩 → 넷이 다 ─────────────

/** 보기마다 보여 줄 시간 + 넷이 다 보이는 시간 */
export function planPick(options, { last = 3.3 } = {}) {
  let t = 0;
  const steps = options.map((o, i) => {
    const seconds = readSeconds(o, { base: 0.42, per: 0.03, lo: 0.66, hi: 0.98 });
    const s = { i, at: t, seconds };
    t += seconds;
    return s;
  });
  return { steps, listAt: t, last, seconds: t + last };
}

const numberSprite = (n, d) => sprite(box({ ...FONT, width: d, height: d, borderRadius: d, backgroundColor: INK, alignItems: 'center', justifyContent: 'center' }, text(String(n), { fontSize: Math.round(d * 0.58), fontWeight: 900, color: '#FFFFFF' })), d, d);

/** 넷이 다 보이는 자리 (보기 말풍선 글자 크기는 들어가는 만큼) */
const LIST = { top: 580, bottom: 1330, numX: INNER.x + 26, num: 96, x: INNER.x + 146 };
/**
 * 답장 보기를 화면을 채우는 노란 말풍선으로 하나씩, 끝에 넷을 한꺼번에(3초 넘게).
 * 받은 말은 위에 남고, 넷이 보이는 동안에는 1번부터 차례로 살짝 커져 화면이 멈추지 않는다
 */
export async function pickShot({ chat, message, options, plan, backdrop, ask = '너라면 *몇 번?*', hold }) {
  await measure([message, ...options].flatMap(wordsOf), 700);
  await measure(wordsOf(message), B.weight);
  const phone = await phoneSprite({ name: chat.title ?? chat.name, tag: chat.tag ?? '연출한 대화', input: false });
  const back = await pictureSprite(backdrop, W, H, BLUR);
  const base = new Frame(W, H).copy(back.px).draw(phone, 0, 0);
  // 받은 말 — 위에 작게(그래도 52px 이상) 남긴다
  const got = fitChat([{ from: 'them', text: message }], 190, { min: 52, max: 62, names: {}, avatar: true });
  const it = got.items[0];
  const bub = await bubbleSprite(it.lines, got.z, { mine: false, first: true });
  const av = await (chat.avatarSrc ? faceSprite(chat.avatarSrc, it.av) : emojiFace(chat.avatar ?? '🙂', it.av));
  const gotY = CHAT.top + 30;
  base.draw(av, it.avX, gotY).draw(bub.s, it.x - bub.pad, gotY - bub.pad);
  if (hold) base.draw(await tagSprite(hold, 42, { color: '#4C6075', weight: 700 }), INNER.x + INNER.w - 230, INNER.y + 48);

  // 하나씩: 화면 폭을 채우는 크기
  const bigs = [];
  for (const [i, o] of options.entries()) {
    const words = wordsOf(o);
    let z = 150;
    let lines = [o];
    for (; z > 84; z -= 2) {
      lines = wrapWords(words, 900 / z - 1.2, 700);
      if (lines.length <= 3 && Math.max(...lines.map((l) => lineEm(wordsOf(l), 700))) * z + z * 1.2 <= 902) break;
    }
    const q = await replyBubble(lines, z);
    bigs.push({ q, n: await numberSprite(i + 1, 168), x: Math.min(Math.round((W - q.w) / 2), RIGHT - q.w), y: Math.round(1040 - q.h / 2 + 40) });
  }
  // 넷 다: 가장 큰 공통 글자
  const n = options.length;
  let z = 84;
  let rows;
  const gap = 34;
  for (; ; z -= 2) {
    const lines = options.map((o) => wrapWords(wordsOf(o), (RIGHT - LIST.x) / z - 1.2, 700));
    const h = lines.map((l) => Math.ceil((l.length * 1.3 + 0.86) * z));
    rows = { lines, h, total: h.reduce((a, b) => a + b, 0) + gap * (n - 1) };
    if (rows.total <= LIST.bottom - LIST.top || z <= 56) break;
  }
  let y = LIST.top + Math.max(0, (LIST.bottom - LIST.top - rows.total) / 2);
  const list = [];
  for (let i = 0; i < n; i++) {
    const q = await replyBubble(rows.lines[i], z);
    list.push({ q, n: await numberSprite(i + 1, LIST.num), x: LIST.x, y: Math.round(y) });
    y += rows.h[i] + gap;
  }
  const cap = await bigText([ask], { size: [96, 118], y: 1366 });
  const world = new Frame(W, H);
  return {
    kind: 'pick',
    seconds: plan.seconds,
    plan,
    list: { z, rows },
    bigs,
    texts: [cap],
    draw(f, i, total) {
      const t = i / FPS;
      world.copy(base);
      if (t < plan.listAt) {
        const k = plan.steps.findLastIndex((s) => s.at <= t + 1e-6);
        const s = plan.steps[k];
        const pop = clamp((t - s.at + 1 / FPS) / 0.24);
        const out = clamp((s.at + s.seconds - t) / 0.1);
        const b = bigs[k];
        const g = mix(0.6, 1, easeBack(pop)) + 0.03 * ((t - s.at) / s.seconds);
        const dy = (1 - out) * -90;
        const cx = b.x + b.q.w / 2;
        const cy = b.y + b.q.h / 2 + dy;
        world.draw(b.q.s, cx - (b.q.w / 2 + b.q.pad) * g, cy - (b.q.h / 2 + b.q.pad) * g, { scale: g, alpha: clamp(pop * 3) * out });
        world.draw(b.n, SAFE.left + 26, cy - (b.q.h / 2) * g - 132, { scale: mix(0.6, 1, easeBack(pop)), alpha: clamp(pop * 3) * out });
      } else {
        const u = t - plan.listAt;
        list.forEach((b, j) => {
          const p = clamp((u - j * 0.07 + 1 / FPS) / 0.24);
          if (p <= 0) return;
          // 1번부터 차례로 살짝 커진다
          const turn = ((u - 0.75) % (n * 0.55)) / 0.55 - j;
          const beat = u > 0.75 && turn > 0 && turn < 1 ? Math.sin(Math.PI * turn) : 0;
          const g = mix(0.7, 1, easeBack(p)) + 0.045 * beat;
          const cy = b.y + b.q.h / 2;
          world.draw(b.q.s, b.x - b.q.pad * g, cy - (b.q.h / 2 + b.q.pad) * g, { scale: g, alpha: clamp(p * 3) });
          const ng = g + 0.12 * beat;
          world.draw(b.n, LIST.numX + (LIST.num * (1 - ng)) / 2, cy - (LIST.num * ng) / 2, { scale: ng, alpha: clamp(p * 3) });
        });
      }
      const z0 = 1.008 + 0.014 * (i / Math.max(1, total));
      f.camera(world, z0, W / 2, 900, 2.6 * Math.sin(t * 1.9), 2.6 * Math.sin(t * 1.4 + 1));
      if (t >= plan.listAt) {
        const a = easeOut((t - plan.listAt - 0.4) / 0.25);
        f.shade(0.8 * a, 1270, 1440);
        f.draw(cap.s, cap.x, cap.y + (1 - a) * 40, { alpha: a });
      }
    },
  };
}

// ───────────── 끝: 어두워진 얼굴 위 큰 자막 + 큰 답장 ─────────────

/** 판정 설명을 자막 한 장씩으로 — 문장마다 */
export const sentences = (s) =>
  String(s ?? '')
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((x) => x.trim().replace(/[.。]$/, ''))
    .filter(Boolean);

/** 끝 장면의 순서와 시각 — 결론(두 줄) → 이유 → 「이렇게 보내 보면」 큰 노란 말풍선(또는 질문) */
export function planEnd(end, { pace = 1 } = {}) {
  const beats = end.title ? [{ kind: 'title', text: end.title, seconds: readSeconds(end.title, { base: 0.75, per: 0.055, lo: 1.35, hi: 1.9 }) * pace }] : [];
  for (const s of sentences(end.body)) beats.push({ kind: 'body', text: s, seconds: readSeconds(s, { base: 0.55, per: 0.055, lo: 1.25, hi: 2.4 }) * pace });
  if (end.reply) beats.push({ kind: 'reply', text: end.reply, seconds: 2.45 });
  if (end.ask) beats.push({ kind: 'ask', text: end.ask, seconds: 2.0 });
  let t = 0;
  for (const b of beats) {
    b.at = t;
    t += b.seconds;
  }
  return { beats, seconds: t };
}

const dark = (k) => `colorchannelmixer=rr=${k}:gg=${k}:bb=${k}`;

/** face: { clip, from?, to? } — 첫 장면 뒤쪽 토막을 앞뒤로 오가며 천천히 */
export async function endShot({ face, plan, label = 'AI로 만든 장면', sign = true, replyLabel = '이렇게 보내 보면' }) {
  const lab = await labelSprite(label);
  const sig = sign ? await signSprite() : null;
  for (const b of plan.beats) {
    if (b.kind === 'title') {
      const lines = b.text.split('\n');
      b.cap = await bigText(lines, { size: [88, 118], yellow: [lines.length - 1], bottom: 1400 });
    } else if (b.kind === 'body') {
      const lines = await captionLines(b.text, { maxEm: 9.8, max: 3, weight: 800 });
      b.cap = await bigText(lines, { size: [72, 98], weight: 800, bottom: 1420 });
    } else if (b.kind === 'ask') {
      const lines = await captionLines(b.text, { maxEm: 8, max: 2 });
      b.cap = await bigText(lines, { size: [92, 132], yellow: [lines.length - 1], bottom: 1370 });
    } else {
      await measure(wordsOf(b.text), 700);
      const words = wordsOf(b.text);
      // 노란 말풍선은 들어가는 만큼 크게 (세 줄까지)
      let z = 112;
      let lines = [b.text];
      for (; z > 72; z -= 2) {
        lines = wrapWords(words, 836 / z - 1.24, 700);
        if (lines.length <= 3 && Math.max(...lines.map((l) => lineEm(wordsOf(l), 700))) * z + z * 1.24 <= 838) break;
      }
      b.bubble = await replyBubble(lines, z);
      b.x = Math.round((W - b.bubble.w) / 2);
      b.y = 1360 - b.bubble.h;
      b.cap = await bigText([replyLabel], { size: [60, 66], weight: 800, y: b.y - 112 });
    }
  }
  let clip;
  let before;
  return {
    kind: 'end',
    seconds: plan.seconds,
    plan,
    texts: plan.beats.map((b) => b.cap),
    open(f) {
      before = f.px.slice();
      const from = face.from ?? 1.5;
      const len = (face.to ?? 4.3) - from;
      // 짧은 토막을 앞으로 → 뒤로 오가며 조금 느리게. 배경이라 작게 풀어 살짝 흐리게 키운다
      const vf = `trim=start=${from}:duration=${len},setpts=PTS-STARTPTS,scale=540:960,split[a][b];[b]reverse[r];[a][r]concat,split[c][d];[c][d]concat,setpts=1.3*PTS,fps=${FPS},gblur=sigma=0.6,${dark(0.7)}`;
      clip = openClip(face.clip, { frames: frames(plan.seconds), w: W, h: H, vf });
    },
    async draw(f, i, n) {
      const t = i / FPS;
      f.copy(await clip.next());
      f.shade(0.72, 640, 1240);
      let k = 0;
      while (k + 1 < plan.beats.length && plan.beats[k + 1].at <= t + 1e-6) k++;
      const b = plan.beats[k];
      const u = clamp((t - b.at + 1 / FPS) / 0.2);
      const out = k + 1 < plan.beats.length ? clamp((b.at + b.seconds - t) / 0.12) : 1;
      f.draw(lab.s, lab.x, lab.y);
      const g = mix(0.92, 1, easeOut(u)) + 0.02 * ((t - b.at) / b.seconds);
      f.draw(b.cap.s, b.cap.x + (b.cap.s.w * (1 - g)) / 2, b.cap.y + (b.cap.s.h * (1 - g)) / 2, { scale: g, alpha: u * out });
      if (b.bubble) {
        const p = clamp((t - b.at - 0.12) / 0.3);
        const s = p <= 0 ? 0 : mix(0.5, 1, easeBack(p)) + 0.02 * clamp((t - b.at - 0.5) / 2);
        const q = b.bubble;
        f.draw(q.s, b.x + q.w / 2 - (q.w / 2 + q.pad) * s, b.y + q.h / 2 - (q.h / 2 + q.pad) * s, { scale: s, alpha: clamp(p * 4) * out });
      }
      if (sig && k === plan.beats.length - 1) f.draw(sig.s, sig.x, sig.y, { alpha: clamp((t - b.at - 0.45) / 0.3) });
      // 앞 장면(휴대폰)이 아래로 내려간다
      if (i < 8) {
        const e = easeInOut((i + 1) / 8);
        const off = Math.round(e * (H - PHONE.y + 20));
        f.draw({ w: W, h: H, px: before }, 0, off, { clip: { x: 0, y: PHONE.y + off, w: W, h: H } });
      }
    },
    close: () => clip.close(),
  };
}

async function replyBubble(lines, z) {
  const pad = 46;
  const w = Math.ceil(Math.max(...lines.map((l) => lineEm(wordsOf(l), 700))) * z + z * 1.2) + 6;
  const h = Math.ceil((lines.length * 1.3 + 0.86) * z);
  const tree = box(
    { ...FONT, width: w + pad * 2, height: h + pad * 2, padding: pad },
    col({ width: w, height: h, justifyContent: 'center', alignItems: 'flex-start', padding: `0 ${Math.round(z * 0.6)}px`, borderRadius: Math.round(z * 0.62), borderTopRightRadius: Math.round(z * 0.14), backgroundColor: MINE, boxShadow: '0 14px 40px rgba(0,0,0,0.45)' }, ...lines.map((l) => text(l, { fontSize: z, fontWeight: 700, color: INK, letterSpacing: z * LS, lineHeight: 1.3, whiteSpace: 'pre' }))),
  );
  return { s: await sprite(tree, w + pad * 2, h + pad * 2), pad, w, h, z, lines };
}

export { measure, wordsOf, lineEm, tagSprite, labelSprite, signSprite, replyBubble, bubbleSprite, faceSprite, emojiFace, phoneSprite, INNER, RIGHT, YELLOW, MINE, WALL, INK, FONT, LS, frames, chars, dark, fitSize };
