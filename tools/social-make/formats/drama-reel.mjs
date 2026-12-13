// 「드라마」 릴스 — 화려한 가상 인물이 나오는 짧은 막장 이야기 속에서 주인공이 실제 앱을 쓴다.
//   2026-12-13 사장님 「더 후킹하고 놀랄만한 거 · 스토리 몰입되게」 → 「편집을 진짜 스토리가 전개되는 것처럼 · 처음에 광고 느낌 빼고」
//   그래서 색 상자 자막·번호 단계·밝은 안내 화면을 쓰지 않는다. 흰 자막, 말이 하나씩 오는 카톡방, 어두운 배경 위의 휴대폰으로 이어 간다.
// ai-reel 과 다른 점: 장면을 원하는 만큼 원하는 순서로 쓰고(사람·카톡방·앱), 반전이 앱 뒤에 온다.
// 정직: 사람 장면은 AI로 만든 가상 인물이라 「AI로 만든 장면」을, 이야기는 지어낸 것이라 「지어낸 이야기」를 내내 붙인다 (caption 에도 둘 다 — 검사가 막음).
//       앱 화면과 추천 답장은 운영 코치 서버의 실제 결과다. 이야기 속 카톡방(chat)·알림(notify)은 대본이라 앱의 「예상 반응」과 섞지 않는다.
// 돈: 안 든다. 정지 그림(무료 모델·Codex·ChatGPT)과 무료 움직임(Wan 2.2 · LivePortrait) 토막만 쓰고, 영상 모델(omni)은 부르지 않는다. 실제 인물 사진은 넣지 않는다.
//
// 항목 (bank.json): app-reel 항목 + format: 'drama-reel', scenes: [
//  ① 사람   { still: 그림 경로, motion?: 움직이는 토막(mp4), from?: 토막을 몇 초부터 쓸지,
//             notify?: { name, text, at? (초, 기본 0.35), top? (px, 기본 850) } — 화면에 뜨는 카톡 알림,
//             reply?: true — 앱이 추천한 실제 답장을 「내가 보낸 말풍선」으로 (앱 장면 뒤에서만),
//             punch?: true — 확 다가가기(반전), flip?: true — 좌우 뒤집기, look?: 'memory' — 회상(따뜻하고 바랜 색) }
//  ② 카톡방 { chat: { name, face?: 상대 얼굴 그림 경로(가상 인물), clock?: '11:41', keyboard?: true, before?: [{ day } | { from, text, time }], events: [
//                 { at, from: 'them' | 'me', text ('@reply' = 앱이 추천한 실제 답장), type?: 초 — 보내기 전에 입력창에 치는 시간, time? }
//                 | { at, read: true } (1 이 사라짐) | { at, typing: true } (상대가 입력 중) | { at, deleted: true } (이 장면의 마지막 상대 말들이 「삭제된 메시지입니다.」로)
//                 | { at, call: '이름' } (전화가 옴) ] }, backdrop?: 뒤에 흐리게 깔 그림 (기본: 바로 앞 사람 장면) }
//  ③ 앱     { app: true, backdrop? } — 실제 앱 녹화, 딱 하나
//  모두     seconds (사람 1.2~6 · 카톡방 2~9 · 앱 4~11), caption: '자막\n두 줄까지' 또는 subs: [{ at, to?, text }], captionTop? (px),
//           in?: 'white' | 'black' (밝아지며·어두운 데서 시작) · out?: 'black' (어두워지며 끝), sfx? (장면 시작 소리) · sounds?: [{ at, sfx, volume? }], cover?: true (이 장면을 표지로)
// ], end: { ask: '끝 질문\n두 줄까지' }. 자막에서 *별표* 로 감싼 말은 노란색
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { coachRequestOf, demoUser, realAnalysis, requestMismatch, typedText } from '../coach-call.mjs';
import { appIcon, box, chat, col, emoji, ffmpegPath, hasEmoji, png, row, text } from '../kit.mjs';
import { recordApp } from '../record-app.mjs';
import { SFX } from '../sound.mjs';
import { imageAt, motionFilter, probe, stillFilter, videoAt } from './ai-reel.mjs';
import { checkAppReel, makeAppReel, phone, pickIndex, popLast, safe } from './app-reel.mjs';
import { FPS, saveMp4 } from '../video.mjs';

const W = 1080;
const H = 1920;
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export const DEFAULT_BADGE = '지어낸 이야기';
const APP_SECONDS = 6;
/** 자막 자리 — 얼굴(위쪽 절반)도 인스타 글·버튼(맨 아래)도 가리지 않는 곳 */
const CAPTION_TOP = 1270;
const NOTIFY_AT = 0.35;
const NOTIFY_TOP = 850;
const REPLY_TOP = 830;
const END_SECONDS = 2.6;
const MAX_SECONDS = 44;

const still = (s, i) => imageAt(s.still, `scenes[${i}].still`);
const motion = (s, i) => videoAt(s.motion, `scenes[${i}].motion`);
const backdropImage = (s, i) => imageAt(s.backdrop, `scenes[${i}].backdrop`);

// ───────────── 장면 위에 얹는 그림 (투명 PNG) ─────────────

const layer = (...children) => box({ width: W, height: H, fontFamily: 'Pretendard' }, ...children);
const full = (src, style = {}) => ({ type: 'img', props: { src, width: W, height: H, style: { position: 'absolute', left: 0, top: 0, width: W, height: H, ...style } } });
const bare = (line) => line.replaceAll('*', '');
const SHADOW = '0 0 5px rgba(0,0,0,0.95), 0 3px 10px rgba(0,0,0,0.9), 0 6px 34px rgba(0,0,0,0.75)';

/** 자막 글자 크기 — 긴 줄에 맞춰 72~96px. 휴대폰에서 또렷하되 포스터처럼 커지지 않게 */
export const captionSize = (value) => {
  // 한글 한 칸 · 띄어쓰기/영문·숫자·부호 반 칸으로 어림한다
  const units = Math.max(...bare(String(value)).split('\n').map((l) => [...l].reduce((a, c) => a + (/[ -~…]/.test(c) ? 0.5 : 0.95), 0)));
  return Math.round(Math.max(72, Math.min(96, 900 / units)));
};

/** 드라마 자막 — 상자 없이 흰 글씨 + 그림자. *별표* 로 감싼 말만 노랗게 */
export const captionTree = (value, top = CAPTION_TOP) => {
  const size = captionSize(value);
  const part = (p) => text(bare(p), { color: /^\*.+\*$/.test(p) ? '#FFE45C' : '#FFFFFF', fontSize: size, fontWeight: 800, letterSpacing: -size * 0.035, lineHeight: 1.3, textShadow: SHADOW, whiteSpace: 'pre' });
  return layer(
    col(
      { position: 'absolute', left: 0, right: 0, top, alignItems: 'center' },
      ...String(value).split('\n').map((line) => row({ justifyContent: 'center' }, ...line.split(/(\*[^*]+\*)/).filter(Boolean).map(part))),
    ),
  );
};

/** 장면 내내 깔리는 것 — 위쪽 작은 안내 글(AI·지어낸 이야기), 자막이 잘 읽히게 아래를 살짝 어둡게 */
export const frameTree = (label, shade = 0.5, { low = false } = {}) =>
  layer(
    box({ position: 'absolute', left: 0, top: 1020, width: W, height: 900, backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,${shade}) 40%, rgba(0,0,0,${shade}) 100%)` }),
    // 흰 앱 화면 위에서는 작은 글씨가 앱 글자와 겹친다 — 자막 아래 어두운 곳(low)에 놓는다
    !low && box({ position: 'absolute', left: 0, top: 0, width: W, height: 300, backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0) 100%)' }),
    box({ position: 'absolute', left: 0, right: 0, top: low ? 1546 : 150, justifyContent: 'center' }, text(label, { fontSize: 30, fontWeight: 600, color: 'rgba(255,255,255,0.88)', letterSpacing: -0.4, textShadow: '0 1px 6px rgba(0,0,0,0.9)' })),
  );

/** 휴대폰에 뜨는 카톡 알림 — 특정 메신저 상표는 쓰지 않는다 */
export const notifyTree = (n) =>
  layer(
    box(
      { position: 'absolute', left: 0, right: 0, top: n.top ?? NOTIFY_TOP, justifyContent: 'center' },
      row(
        { width: 1000, gap: 28, padding: '34px 38px', borderRadius: 48, backgroundColor: '#FFFFFF', boxShadow: '0 16px 50px rgba(0,0,0,0.4)' },
        box(
          { width: 112, height: 112, borderRadius: 32, backgroundColor: '#FFE45C', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
          box({ width: 62, height: 48, borderRadius: 24, backgroundColor: '#2B2B2B' }),
        ),
        col(
          { flexGrow: 1, flexShrink: 1 },
          row({ justifyContent: 'space-between' }, text(n.name, { fontSize: 40, fontWeight: 800, color: '#191F28', letterSpacing: -1 }), text('지금', { fontSize: 32, fontWeight: 600, color: '#8B95A1' })),
          text(n.text, { marginTop: 6, fontSize: 60, fontWeight: 900, color: '#111111', letterSpacing: -2.6, lineHeight: 1.24 }),
        ),
      ),
    ),
  );

/** 앱이 추천한 실제 답장을 내가 보낸 말풍선으로 */
export const replyTree = (value, top = REPLY_TOP) =>
  layer(
    col(
      { position: 'absolute', right: 60, left: 60, top, alignItems: 'flex-end' },
      text(value, { maxWidth: 960, padding: '30px 40px', borderRadius: 48, backgroundColor: '#FFE45C', color: '#111111', fontSize: 62, fontWeight: 900, letterSpacing: -2.6, lineHeight: 1.28, boxShadow: '0 16px 50px rgba(0,0,0,0.4)' }),
    ),
  );

// ───────────── 카톡방 장면 ─────────────

const dataUri = (file) => `data:image/${/\.png$/i.test(file) ? 'png' : 'jpeg'};base64,${readFileSync(file).toString('base64')}`;
const CHAT_SCALE = 1.46;
const PHONE = { left: 36, top: 214, width: 1008, height: 1790, bezel: 18 };
const KEYS = ['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ', 'ㅁㄴㅇㄹㅎㅗㅓㅏㅣ', 'ㅋㅌㅊㅍㅠㅜㅡ'];
const DELETED = '삭제된 메시지입니다.';
const PICTO = /(\p{Extended_Pictographic}️?)/u;

function keyboard() {
  const key = (label, w = 86, bg = '#FFFFFF') => box({ width: w, height: 104, marginLeft: 5, marginRight: 5, borderRadius: 12, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }, text(label, { fontSize: 44, fontWeight: 500, color: '#191F28' }));
  return col(
    { position: 'absolute', left: 0, right: 0, bottom: 0, height: 560, paddingTop: 18, backgroundColor: '#D1D5DB', alignItems: 'center' },
    ...KEYS.map((line, i) => row({ marginTop: i ? 16 : 0 }, ...(i === 2 ? [key('', 120, '#B4BAC4')] : []), ...[...line].map((c) => key(c)), ...(i === 2 ? [key('', 120, '#B4BAC4')] : []))),
    row({ marginTop: 16 }, key('123', 190, '#B4BAC4'), key(' ', 520), key('전송', 190, '#B4BAC4')),
  );
}

/** 이름 — 하트 같은 이모지는 그림으로 (그림이 없는 이모지는 뺀다) */
const nameRow = (value, size, color) =>
  row(
    {},
    ...String(value)
      .split(PICTO)
      .filter((p) => p.trim())
      .filter((p) => !PICTO.test(p) || hasEmoji(p))
      .map((p) => (PICTO.test(p) ? emoji(p, Math.round(size * 0.98), { marginLeft: 10 }) : text(p.trim(), { fontSize: size, fontWeight: 800, color, letterSpacing: -1 }))),
  );

function callBanner(name, face, k) {
  const round = (bg, rot) => box({ width: 104, height: 104, borderRadius: 52, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', marginLeft: 22 }, box({ width: 54, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', transform: `rotate(${rot}deg)` }));
  return row(
    { position: 'absolute', left: 22, right: 22, top: 24 - Math.round((1 - k) * 260), padding: '30px 34px', borderRadius: 54, backgroundColor: '#181A1F' },
    face ? { type: 'img', props: { src: face, width: 112, height: 112, style: { width: 112, height: 112, borderRadius: 56, marginRight: 28 } } } : null,
    col({ flexGrow: 1 }, text('전화가 왔어요', { fontSize: 34, fontWeight: 600, color: '#AEB6C1', letterSpacing: -0.6 }), nameRow(name, 54, '#FFFFFF')),
    round('#F04452', 0),
    round('#20B97A', -45),
  );
}

/** 휴대폰 속 카톡방 한 장. st: { messages, pop, dots, input, call } */
export function chatTree(c, st, { backdrop = null, face = null } = {}) {
  const inner = PHONE.width - PHONE.bezel * 2;
  const msgs = st.dots ? [...st.messages, { from: 'them', typing: true, dots: st.dots }] : st.messages;
  const short = c.name.replace(new RegExp(PICTO, 'gu'), '').trim();
  const room = popLast(chat({ name: short, avatarSrc: face, messages: msgs, width: inner, scale: CHAT_SCALE, title: false, style: { borderRadius: 0, flexShrink: 0 } }), st.pop ?? 1);
  const bottom = c.keyboard ? 560 : 150;
  const on = Boolean(st.input);
  return box(
    { width: W, height: H, backgroundColor: '#14161A', fontFamily: 'Pretendard', overflow: 'hidden' },
    backdrop ? full(backdrop) : null,
    box(
      { position: 'absolute', left: PHONE.left, top: PHONE.top, width: PHONE.width, height: PHONE.height, borderRadius: 96, backgroundColor: '#0B0C0F', border: '3px solid #3A3E46', padding: PHONE.bezel - 3 },
      box(
        { width: inner, height: PHONE.height - PHONE.bezel * 2, borderRadius: 80, backgroundColor: '#B9CDE0', overflow: 'hidden' },
        row({ position: 'absolute', left: 0, right: 0, top: 0, height: 78, padding: '16px 58px 0', justifyContent: 'space-between' }, text(c.clock ?? '11:41', { fontSize: 34, fontWeight: 800, color: '#191F28' }), box({ width: 56, height: 28, borderRadius: 8, border: '3px solid #191F28', padding: 3 }, box({ width: 26, height: 16, borderRadius: 3, backgroundColor: '#191F28' }))),
        row({ position: 'absolute', left: 0, right: 0, top: 78, height: 112, padding: '0 40px' }, box({ width: 30, height: 30, marginLeft: 10, marginRight: 34, borderLeft: '6px solid #191F28', borderBottom: '6px solid #191F28', transform: 'rotate(45deg)' }), nameRow(c.name, 48, '#191F28')),
        // 말이 넘치면 위로 밀려 올라가게 아래에 붙인다 (자판이 있을 때), 아니면 위에서부터
        col({ position: 'absolute', left: 0, right: 0, top: 190, bottom: bottom + 120, overflow: 'hidden', justifyContent: c.keyboard ? 'flex-end' : 'flex-start' }, room),
        row(
          { position: 'absolute', left: 0, right: 0, bottom, height: 120, padding: '0 28px', backgroundColor: '#FFFFFF' },
          row({ flexGrow: 1, height: 84, borderRadius: 42, backgroundColor: '#F1F3F6', paddingLeft: 36 }, on ? text(st.input, { fontSize: 46, fontWeight: 500, color: '#191F28', letterSpacing: -1, whiteSpace: 'pre' }) : null, on ? box({ width: 4, height: 50, marginLeft: 4, backgroundColor: '#3DA0F2' }) : null),
          box({ width: 84, height: 84, marginLeft: 20, borderRadius: 42, backgroundColor: on ? '#FEE500' : '#E5E8EB', alignItems: 'center', justifyContent: 'center' }, text('↑', { fontSize: 48, fontWeight: 900, color: on ? '#191F28' : '#AEB6C1' })),
        ),
        c.keyboard ? keyboard() : box({ position: 'absolute', left: 0, right: 0, bottom: 0, height: 150, backgroundColor: '#FFFFFF' }),
        st.call ? callBanner(st.call.name, face, st.call.k) : null,
      ),
    ),
  );
}

const POP = 4; // 말풍선이 튀어 오르는 프레임 수
const DOT = 6; // 「입력 중」 점이 바뀌는 프레임 수

/** t초의 카톡방 상태 — 같은 상태끼리 묶어 한 번만 그린다 */
export function chatStateAt(c, t, replyText = '') {
  const say = (e) => safe(e.text === '@reply' ? replyText : e.text);
  const before = c.before ?? [];
  const messages = before.map((m) => ({ ...m }));
  const since = (e) => Math.floor((t - e.at) * FPS + 1e-4);
  let dots = 0;
  let pop = 1;
  let input = '';
  let call = null;
  for (const e of c.events) {
    if (e.from === 'me' && e.type && t < e.at && t >= e.at - e.type) {
      const chars = [...say(e)];
      input = chars.slice(0, Math.max(1, Math.ceil(chars.length * Math.min(1, ((t - (e.at - e.type)) / e.type) * 1.2)))).join('');
    }
    if (t < e.at) continue;
    if (e.from) {
      messages.push({ from: e.from, text: say(e), time: e.time ?? '오후 11:41', ...(e.from === 'me' ? { unread: true } : {}) });
      dots = 0;
      pop = Math.min(1, (since(e) + 1) / POP);
    } else if (e.read) for (const m of messages) delete m.unread;
    else if (e.typing) dots = 1 + (Math.floor(since(e) / DOT) % 3);
    else if (e.deleted) {
      for (let i = messages.length - 1; i >= before.length && messages[i].from === 'them'; i--) Object.assign(messages[i], { text: DELETED, deleted: true });
    } else if (e.call) call = { name: e.call, k: 1 - (1 - Math.min(1, (since(e) + 1) / 7)) ** 3 };
  }
  return { messages, dots, pop, input, call };
}

function chatFrames(c, seconds, replyText, look) {
  const n = Math.round(seconds * FPS);
  const out = [];
  let last = '';
  for (let i = 0; i < n; i++) {
    const st = chatStateAt(c, i / FPS + 1e-6, replyText);
    const key = JSON.stringify(st);
    if (key === last) out.at(-1).frames += 1;
    else out.push({ tree: chatTree(c, st, look), frames: 1 });
    last = key;
  }
  return out.map((f) => ({ tree: f.tree, dur: f.frames / FPS }));
}

/** 카톡방 소리 — 첫 말은 띠링, 이어지는 말·보낸 말은 톡, 치는 동안 타닥, 지우면 둥, 전화는 진동 */
export function chatCues(c) {
  const out = [];
  let first = true;
  for (const e of c.events) {
    if (e.from === 'them') {
      out.push({ at: e.at, sfx: first ? 'ding' : 'pop' });
      first = false;
    } else if (e.from === 'me') {
      if (e.type) out.push({ at: Math.max(0, e.at - e.type), sfx: 'typing', volume: 0.35 });
      out.push({ at: e.at, sfx: 'pop' });
      first = true;
    } else if (e.deleted) out.push({ at: e.at, sfx: 'sting', volume: 0.7 });
    else if (e.call) out.push({ at: e.at, sfx: 'call' });
  }
  return out;
}

// ───────────── 앱 장면 · 끝 ─────────────

/** 앱을 크게 — 글씨가 읽히게 폰 틀이 화면 폭을 거의 채운다. 아래쪽은 자막 자리 */
const APP_CAMS = {
  full: { z: 1.5, fy: 0.42, y: 830 },
  composer: { z: 1.7, fy: 0.87, y: 1010 },
  replies: { z: 1.7, fy: 0.4, y: 760 },
};
const appTree = (backdrop) => (src, cam) => box({ width: W, height: H, backgroundColor: '#14161A', overflow: 'hidden' }, backdrop ? full(backdrop) : null, phone(src, cam));

/** 끝 — 이야기가 멈춘 어두운 화면에 질문 하나. 앱 이름은 아래에 작게 */
export function endTree(ask, backdrop, k = 1) {
  const lines = String(ask).split('\n');
  return box(
    { width: W, height: H, backgroundColor: '#0E0F12', fontFamily: 'Pretendard', overflow: 'hidden' },
    backdrop ? full(backdrop, { opacity: 0.6 }) : null,
    col(
      { position: 'absolute', left: 0, right: 0, top: 620, alignItems: 'center', opacity: k },
      ...lines.map((l, i) => text(l, { fontSize: 112, fontWeight: 900, color: i === lines.length - 1 ? '#FFE45C' : '#FFFFFF', letterSpacing: -4.4, lineHeight: 1.28, textShadow: SHADOW })),
      text('댓글로 알려 줘', { marginTop: 26, fontSize: 48, fontWeight: 700, color: 'rgba(255,255,255,0.88)', letterSpacing: -1.2 }),
    ),
    row(
      { position: 'absolute', left: 0, right: 0, top: 1310, justifyContent: 'center', opacity: k },
      appIcon(96),
      col({ marginLeft: 26 }, text('나만의 연애코치', { fontSize: 54, fontWeight: 900, color: '#FFFFFF', letterSpacing: -1.8, lineHeight: 1.2 }), text('이야기 속 그 앱 · 스토어에서 검색', { fontSize: 34, fontWeight: 600, color: 'rgba(255,255,255,0.78)', letterSpacing: -0.8 })),
    ),
  );
}

// ───────────── ffmpeg ─────────────

function ff(args) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg 실패: ${String(r.stderr).slice(-600)}`);
}
const x264 = (crf) => ['-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'];

/** 그림 → 흐리고 어두운 배경 (휴대폰 화면 뒤에 깔아 같은 자리에서 이어지는 느낌) */
function backdropOf(image, dir, name) {
  const out = path.join(dir, `_bg-${name}.jpg`);
  const [w, h] = [W / 4, H / 4];
  ff(['-i', path.resolve(image.rel), '-vf', `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=9,scale=${W}:${H}:flags=bicubic,gblur=sigma=10,eq=brightness=-0.2:saturation=0.9`, '-frames:v', '1', '-q:v', '2', out]);
  return out;
}

const MEMORY = 'eq=saturation=0.8:contrast=0.95:brightness=0.035,colorbalance=rs=0.08:gs=0.02:bs=-0.09:rm=0.04:bm=-0.04,vignette=angle=0.6';
const CINEMA = 'eq=contrast=1.04:saturation=1.03,vignette=angle=0.45';

export const labelOf = (s, badge = DEFAULT_BADGE) => (s.app ? '실제 앱 화면 · 실제 추천 답장' : s.chat ? `${badge} · 연출한 대화` : `AI로 만든 장면 · ${badge}`);
export const subsOf = (s) => s.subs ?? (str(s.caption) ? [{ at: 0.12, text: s.caption }] : []);

/** 만든 토막 위에 안내 글·자막·알림을 얹고, 밝아지기/어두워지기를 넣는다 (사람·카톡방·앱 모두 여기를 지난다) */
async function dress(it, s, i, dir, raw, { audio = false, popTree = null, popAt = NOTIFY_AT } = {}) {
  const out = path.join(dir, `_scene-${i}.mp4`);
  const subs = subsOf(s);
  const files = [];
  const draw = async (tree) => {
    const f = path.join(dir, `_scene-${i}-${files.length}.png`);
    writeFileSync(f, await png(tree, W, H));
    files.push(f);
  };
  await draw(frameTree(labelOf(s, it.badge), s.app ? 0.88 : s.chat && !subs.length ? 0 : 0.5, { low: s.app }));
  for (const sub of subs) await draw(captionTree(sub.text, s.captionTop ?? CAPTION_TOP));
  if (popTree) await draw(popTree);
  const n = Math.round(s.seconds * FPS);
  const parts = ['[0:v]fps=30,tpad=stop_mode=clone:stop_duration=1[b0]', '[b0][1:v]overlay=0:0[b1]'];
  let cur = 'b1';
  subs.forEach((sub, k) => {
    const to = sub.to ?? subs[k + 1]?.at ?? s.seconds + 1;
    parts.push(`[${2 + k}:v]format=rgba,fade=t=in:st=${sub.at}:d=0.16:alpha=1,fade=t=out:st=${Math.max(sub.at + 0.2, to - 0.12).toFixed(3)}:d=0.12:alpha=1[s${k}]`, `[${cur}][s${k}]overlay=0:0[c${k}]`);
    cur = `c${k}`;
  });
  if (popTree) {
    // 아래에서 살짝 튀어 오르며 나타난다 (알림이 「띵」 하고 뜨는 느낌)
    parts.push(`[${files.length}:v]format=rgba,fade=t=in:st=${popAt}:d=0.14:alpha=1[n]`, `[${cur}][n]overlay=x=0:y='if(lt(t,${popAt}),70,if(lt(t,${popAt}+0.22),70*pow(1-(t-${popAt})/0.22,3),0))':eval=frame[p]`);
    cur = 'p';
  }
  const last = [
    ...(s.in ? [`fade=t=in:st=0:d=${s.in === 'white' ? 0.45 : 0.3}:color=${s.in}`] : []),
    ...(s.out ? [`fade=t=out:st=${(s.seconds - 0.3).toFixed(3)}:d=0.28:color=${s.out}`] : []),
    `trim=end_frame=${n}`,
    'setpts=PTS-STARTPTS',
    'setsar=1',
    'format=yuv420p',
  ];
  parts.push(`[${cur}]${last.join(',')}[v]`);
  const loops = files.flatMap((f) => ['-loop', '1', '-framerate', '30', '-t', String(s.seconds + 0.5), '-i', f]);
  ff(['-i', raw, ...loops, '-filter_complex', parts.join(';'), '-map', '[v]', ...(audio ? ['-map', '0:a', '-c:a', 'copy'] : ['-an']), ...x264(16), '-t', (n / FPS).toFixed(3), out]);
  return { file: out, seconds: n / FPS, audio, temp: [out, ...files, raw] };
}

/** 사람 장면 → 토막 (소리 없음 — 소리는 sound.mjs 가 마지막에 입힌다) */
async function personScene(it, s, i, dir, replyText) {
  const image = still(s, i);
  const video = motion(s, i);
  const raw = path.join(dir, `_raw-${i}.mp4`);
  const from = s.from ?? 0;
  const src = video ? [...(from ? ['-ss', String(from)] : []), '-i', path.resolve(video.rel)] : ['-loop', '1', '-framerate', '30', '-t', String(s.seconds + 0.5), '-i', path.resolve(image.rel)];
  const clip0 = video ? probe(path.resolve(video.rel)) : null;
  const opt = { punch: s.punch, flash: false };
  const filter = [
    clip0 ? motionFilter(0, s.seconds, clip0.seconds - from, 'm', { ...opt, clipFps: clip0.fps }) : stillFilter(0, s.seconds, 'm', opt),
    `[m]${[...(s.flip ? ['hflip'] : []), s.look === 'memory' ? MEMORY : CINEMA].join(',')}[v]`,
  ].join(';');
  ff([...src, '-filter_complex', filter, '-map', '[v]', '-an', ...x264(14), raw]);
  const popTree = s.notify ? notifyTree(s.notify) : s.reply ? replyTree(replyText) : null;
  const popAt = s.notify?.at ?? NOTIFY_AT;
  const clip = await dress(it, s, i, dir, raw, { popTree, popAt });
  return { ...clip, cues: popTree ? [{ at: popAt, sfx: s.notify ? 'ding' : 'pop' }] : [] };
}

/** 카톡방 장면 → 토막. 상태가 바뀔 때만 그리고, 천천히 다가가며 손에 든 듯 흔든다 */
async function chatScene(it, s, i, dir, replyText, backdrop) {
  const flat = path.join(dir, `_flat-${i}.mp4`);
  const raw = path.join(dir, `_raw-${i}.mp4`);
  const face = imageAt(s.chat.face, `scenes[${i}].chat.face`);
  await saveMp4(chatFrames(s.chat, s.seconds, replyText, { backdrop: backdrop ? dataUri(backdrop) : null, face: face ? dataUri(path.resolve(face.rel)) : null }), W, H, flat);
  const n = Math.round(s.seconds * FPS);
  const move = `scale=2160:3840:flags=bicubic,zoompan=z='1.015+0.05*on/${n}':x='(iw-iw/zoom)/2+7*sin(on/23)':y='(ih-ih/zoom)*0.4+9*sin(on/17)':d=1:s=${W}x${H}:fps=30`;
  ff(['-i', flat, '-vf', move, '-an', ...x264(14), raw]);
  const clip = await dress(it, s, i, dir, raw);
  return { ...clip, temp: [...clip.temp, flat], cues: chatCues(s.chat) };
}

/** 토막들 → 한 편. 앱 토막의 「톡」 소리는 살리고, 소리 없는 토막에는 무음을 깐다 */
function joinClips(clips, out) {
  const inputs = clips.flatMap((c) => ['-i', c.file]);
  const total = clips.reduce((a, c) => a + c.seconds, 0);
  inputs.push('-f', 'lavfi', '-t', String(total + 1), '-i', 'anullsrc=r=44100:cl=stereo');
  const silent = clips.length;
  const A = 'aresample=44100,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo';
  const quiet = clips.filter((c) => !c.audio).length;
  const parts = [];
  if (quiet) parts.push(`[${silent}:a]asplit=${quiet}${Array.from({ length: quiet }, (_, k) => `[z${k}]`).join('')}`);
  let z = 0;
  clips.forEach((c, i) => {
    const d = c.seconds.toFixed(3);
    parts.push(`[${i}:v]scale=${W}:${H},fps=30,setsar=1,format=yuv420p[v${i}]`);
    parts.push(`[${c.audio ? `${i}:a` : `z${z++}`}]${A},apad=whole_dur=${d},atrim=0:${d},asetpts=PTS-STARTPTS[a${i}]`);
  });
  parts.push(`${clips.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${clips.length}:v=1:a=1[v][a]`);
  ff([...inputs, '-filter_complex', parts.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-maxrate', '2600k', '-bufsize', '5200k', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart', out]);
  return probe(out).seconds;
}

/** 장면마다의 소리 → 영상 전체 시각. 반전(punch)에 둥, 나머지는 장면이 알려 준 소리와 항목의 sfx·sounds */
export function dramaCues(scenes, clips) {
  const cues = [];
  let t = 0;
  scenes.forEach((s, i) => {
    if (s.sfx) cues.push({ at: t, sfx: s.sfx });
    else if (s.punch) cues.push({ at: t, sfx: 'sting' });
    for (const c of [...(clips[i].cues ?? []), ...(s.sounds ?? [])]) cues.push({ ...c, at: t + c.at });
    t += clips[i].seconds;
  });
  return cues.map((c) => ({ ...c, at: Math.round(c.at * 1000) / 1000 }));
}

// ───────────── 검사 · 만들기 (formats/index.mjs 가 부름) ─────────────

const tryTo = (out, fn) => {
  try {
    return fn();
  } catch (e) {
    out.push(e.message);
    return true; // 문제는 이미 적었다
  }
};

function checkChat(s, at, i, appAt) {
  const out = [];
  const c = s.chat;
  if (!str(c?.name) || [...c.name].length > 14) out.push(`${at}.chat.name 은 1~14자`);
  tryTo(out, () => imageAt(c?.face, `${at}.chat.face`));
  for (const m of c?.before ?? []) if (!m?.day && !(['me', 'them'].includes(m?.from) && str(m.text))) out.push(`${at}.chat.before 는 { day } 나 { from, text }`);
  if (!Array.isArray(c?.events) || !c.events.length) return [...out, `${at}.chat.events(카톡이 오가는 순서)가 비었어요`];
  let prev = 0;
  c.events.forEach((e, k) => {
    const where = `${at}.chat.events[${k}]`;
    if (!num(e?.at, 0, Math.max(0, (s.seconds ?? 2) - 0.4))) return out.push(`${where}.at 은 장면이 끝나기 0.4초 전까지`);
    if (e.at < prev) out.push(`${where}.at 은 앞의 것보다 늦어야 해요`);
    prev = e.at;
    if (['from', 'read', 'typing', 'deleted', 'call'].filter((x) => e[x]).length !== 1) out.push(`${where} 에는 from·read·typing·deleted·call 중 하나만`);
    if (e.from) {
      if (!['me', 'them'].includes(e.from)) out.push(`${where}.from 은 me·them`);
      if (!str(e.text) || [...e.text].length > 34) out.push(`${where}.text 는 1~34자`);
      if (e.text === '@reply' && i < appAt) out.push(`${where} 추천 답장(@reply)은 앱 장면 뒤에서만`);
      if (e.type !== undefined && !(e.from === 'me' && num(e.type, 0.2, 3) && e.at - e.type >= 0)) out.push(`${where}.type(치는 시간)은 내 말에만, 0.2~3초, 장면 시작 뒤부터`);
    }
    if (e.call !== undefined && (!str(e.call) || [...e.call].length > 12)) out.push(`${where}.call 은 1~12자`);
  });
  return out;
}

export function checkDramaReel(it, msgProblems) {
  // 끝 질문은 두 줄까지 쓸 수 있어 app-reel 검사(한 줄)에서는 빼고 여기서 본다
  const out = checkAppReel({ ...it, end: undefined }, msgProblems);
  const ask = it.end?.ask;
  if (!str(ask) || ask.split('\n').length > 2 || ask.split('\n').some((l) => [...l].length > 11)) out.push('end.ask(끝 질문)는 두 줄까지, 한 줄 11자까지');
  const scenes = it.scenes;
  if (!Array.isArray(scenes) || scenes.length < 3 || scenes.length > 16) return [...out, 'scenes(장면)는 3~16개'];
  const appAt = scenes.findIndex((s) => s?.app);
  if (scenes.filter((s) => s?.app).length !== 1) out.push('scenes 에 앱 장면({ app: true })이 딱 하나 있어야 해요');
  if (!scenes[0]?.still) out.push('첫 장면은 사람 얼굴이어야 해요 (앱·카톡방부터 시작하면 넘겨요)');
  let total = END_SECONDS;
  scenes.forEach((s, i) => {
    const at = `scenes[${i}]`;
    if (!s || typeof s !== 'object') return out.push(`${at} 가 비었어요`);
    const [kind, lo, hi] = s.app ? ['앱', 4, 11] : s.chat ? ['카톡방', 2, 9] : ['사람', 1.2, 6];
    const seconds = s.seconds ?? (s.app ? APP_SECONDS : undefined);
    if (!num(seconds, lo, hi)) out.push(`${at}.seconds(${kind})는 ${lo}~${hi}`);
    else total += seconds;
    tryTo(out, () => backdropImage(s, i));
    if (s.chat) out.push(...checkChat(s, at, i, appAt));
    else if (!s.app) {
      if (!tryTo(out, () => still(s, i))) out.push(`${at}.still(그림 경로)이 필요해요`);
      tryTo(out, () => motion(s, i));
      if (s.from !== undefined && !num(s.from, 0, 5)) out.push(`${at}.from 은 0~5초`);
      if (s.look !== undefined && s.look !== 'memory') out.push(`${at}.look 은 memory 만`);
    }
    if (s.caption !== undefined && s.subs !== undefined) out.push(`${at} 에는 caption 과 subs 중 하나만`);
    const subs = subsOf(s);
    if (!subs.length && !s.chat) out.push(`${at}.caption(자막)이 비었어요`);
    subs.forEach((sub, k) => {
      if (!str(sub?.text)) return out.push(`${at} 자막이 비었어요`);
      if (bare(sub.text).split('\n').some((l) => [...l].length > 14)) out.push(`${at}.caption 한 줄은 14자까지 (\\n 으로 나누기)`);
      if (sub.text.split('\n').length > 2) out.push(`${at}.caption 은 2줄까지`);
      if (!num(sub.at, 0, (seconds ?? 2) - 0.6) || (k && sub.at <= subs[k - 1].at)) out.push(`${at}.subs[${k}].at 은 순서대로, 장면이 끝나기 0.6초 전까지`);
    });
    if (s.captionTop !== undefined && !num(s.captionTop, 160, 1400)) out.push(`${at}.captionTop 은 160~1400 (px)`);
    if (s.notify !== undefined) {
      const n = s.notify;
      if (!str(n?.name) || [...n.name].length > 14) out.push(`${at}.notify.name 은 1~14자`);
      if (!str(n?.text) || [...n.text].length > 34) out.push(`${at}.notify.text 는 1~34자 (알림 두 줄)`);
      if (n?.at !== undefined && !num(n.at, 0, Math.max(0, (seconds ?? 2) - 1))) out.push(`${at}.notify.at 은 장면이 끝나기 1초 전까지`);
      if (n?.top !== undefined && !num(n.top, 300, 1300)) out.push(`${at}.notify.top 은 300~1300 (px)`);
    }
    if (s.reply && s.notify) out.push(`${at} 에는 notify 와 reply 중 하나만`);
    if (s.reply && i < appAt) out.push(`${at}.reply(앱이 추천한 답장)는 앱 장면 뒤에서만`);
    if (s.in !== undefined && !['white', 'black'].includes(s.in)) out.push(`${at}.in 은 white·black`);
    if (s.out !== undefined && s.out !== 'black') out.push(`${at}.out 은 black`);
    for (const x of [...(s.sfx === undefined ? [] : [s.sfx]), ...(s.sounds ?? []).map((c) => c?.sfx)]) if (!SFX[x]) out.push(`${at}.sfx 는 ${Object.keys(SFX).join('·')} 중 하나`);
  });
  if (total > MAX_SECONDS) out.push(`영상이 너무 길어요 (약 ${total.toFixed(0)}초 — ${MAX_SECONDS}초까지)`);
  if (it.badge !== undefined && !(str(it.badge) && [...it.badge].length <= 16)) out.push('badge 는 16자까지 한 줄');
  // 사람도 이야기도 진짜가 아니라는 걸 캡션에서 밝힌다
  if (!/AI\s*로\s*만든|AI\s*연출|AI\s*생성/.test(String(it.caption ?? ''))) out.push('caption 에 사람 장면이 AI로 만든 것이라고 써 주세요 (예: 「사람 나오는 장면은 AI로 만든 연출」)');
  if (!/지어낸|지어냈|각색|꾸며\s*낸|허구/.test(String(it.caption ?? ''))) out.push('caption 에 지어낸 이야기라고 써 주세요 (예: 「이야기는 지어냈어요」)');
  const said = [it.caption, it.badge, ...scenes.flatMap((s) => (s ? subsOf(s).map((x) => x?.text) : []))].join(' ');
  if (/실화|실제\s*사연/.test(said)) out.push('지어낸 이야기를 「실화·실제 사연」이라고 쓸 수 없어요');
  return out;
}

export async function makeDramaReelItem(it, dir) {
  const real = await realAnalysis(it, dir);
  console.log(`  ${it.id}: 진짜 AI 결과 ${real.source === 'api' ? '서버에서 받음' : real.source === 'cache' ? '저장해 둔 것' : '창고의 것'}`);
  const pick = pickIndex(it, real.analysis);
  const replyText = safe(real.analysis.replies[pick].text);
  // DRAMA_SKIP_APP=1: 이야기 장면만 빨리 보는 시험용 — 앱 자리를 비워 둔다 (게시용으로는 쓰지 않는다)
  const rec = process.env.DRAMA_SKIP_APP === '1' ? null : await recordApp({ user: demoUser(it), name: it.name, gender: it.gender ?? 'male', relationship: it.relationship ?? 'talking', text: typedText(it), analysis: real.analysis, pick });
  if (rec) {
    const diff = requestMismatch(real.request ?? coachRequestOf(it), rec.request);
    if (diff.length) throw new Error(`${it.id}: 앱이 만든 질문이 결과를 받을 때와 달라요 — ${diff.join(' / ')}`);
    if (rec.errors.length) console.warn(`  ${it.id}: 앱 오류 ${rec.errors.length}개 — ${rec.errors[0]}`);
  }

  const temp = [];
  const faces = it.scenes.map((s, i) => (s.still ? still(s, i) : null));
  const backdrop = (image, name) => {
    if (!image) return null;
    const f = backdropOf(image, dir, name);
    temp.push(f);
    return f;
  };
  const clips = [];
  for (const [i, s] of it.scenes.entries()) {
    if (s.still) {
      clips.push(await personScene(it, s, i, dir, replyText));
      continue;
    }
    // 휴대폰 화면 뒤에는 바로 앞 사람 장면을 흐리게 깐다 (backdrop 으로 바꿀 수 있음)
    const back = backdrop(backdropImage(s, i) ?? faces.slice(0, i).filter(Boolean).at(-1), i);
    if (s.chat) {
      clips.push(await chatScene(it, s, i, dir, replyText, back));
      continue;
    }
    const raw = path.join(dir, `_raw-${i}.mp4`);
    const seconds = s.seconds ?? APP_SECONDS;
    if (rec) await makeAppReel(it, real.analysis, rec, raw, { appSeconds: seconds, appOnly: true, hook: false, cams: APP_CAMS, scene: appTree(back ? dataUri(back) : null) });
    else await saveMp4([{ tree: box({ width: W, height: H, backgroundColor: '#14161A' }), dur: seconds }], W, H, raw);
    clips.push(await dress(it, { ...s, seconds: Math.min(seconds, probe(raw).seconds) }, i, dir, raw, { audio: true }));
  }
  const endRaw = path.join(dir, '_part-end.mp4');
  const endBack = dataUri(backdrop(faces.filter(Boolean).at(-1), 'end'));
  temp.push(endRaw);
  await saveMp4([...[0.2, 0.45, 0.7, 0.88].map((k) => ({ tree: endTree(it.end.ask, endBack, k), dur: 1 / FPS })), { tree: endTree(it.end.ask, endBack), dur: END_SECONDS - 4 / FPS }], W, H, endRaw);

  const file = path.join(dir, 'reel.mp4');
  const seconds = joinClips([...clips, { file: endRaw, seconds: END_SECONDS, audio: true }], file);
  // 표지: cover 로 고른 장면(없으면 첫 장면)에 자막이 다 뜬 순간
  const coverAt = Math.max(0, it.scenes.findIndex((s) => s.cover));
  const cover = path.join(dir, 'cover.jpg');
  ff(['-ss', String(Math.max(0, clips[coverAt].seconds - 0.5)), '-i', clips[coverAt].file, '-frames:v', '1', '-q:v', '2', cover]);
  const cues = dramaCues(it.scenes, clips);
  const people = it.scenes.filter((s) => s.still);
  const moving = people.filter((s) => s.motion).length;
  const about = (s, i) => (s.app ? { app: true } : s.chat ? { chat: s.chat.name, seconds: s.seconds } : { still: s.still, sha: faces[i].sha, ...(s.motion ? { motion: s.motion } : {}), seconds: s.seconds });
  writeFileSync(path.join(dir, 'person.json'), `${JSON.stringify({ at: new Date().toISOString(), mode: 'drama', note: 'AI로 만든 가상 인물 — 영상에 「AI로 만든 장면」·「지어낸 이야기」 표시', reply: replyText, scenes: it.scenes.map(about) }, null, 2)}\n`);
  console.log(`  ${it.id}: 사람 장면 ${people.length}개(움직이는 토막 ${moving}개) · 카톡방 ${it.scenes.filter((s) => s.chat).length}개 · ${seconds.toFixed(1)}초 · 보낸 답장 「${replyText}」`);
  for (const f of [...clips.flatMap((c) => c.temp), ...temp]) rmSync(f, { force: true });
  return { media: [file], cover, seconds, cues };
}
