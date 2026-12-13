// 「드라마」 릴스 — 화려한 가상 인물이 나오는 짧은 막장 이야기 한가운데에 실제 앱 화면을 넣는다 (2026-12-13 사장님 「더 후킹하고 놀랄만한 거 · 스토리 몰입되게」).
//   훅(얼굴 + 카톡 알림) → 사연 → 실제 앱(진짜 AI 답장 3개) → 그 답장을 그대로 보냄 → 반전(예상 못 한 답) → 끝 질문
// ai-reel 과 다른 점: 장면을 원하는 만큼 원하는 순서로 쓰고(앱도 그중 하나), 장면 위에 카톡 알림·보낸 답장 말풍선을 띄우고, 반전이 앱 뒤에 온다.
// 정직: 사람 장면은 AI로 만든 가상 인물이라 내내 「AI로 만든 장면」을, 이야기는 지어낸 것이라 「지어낸 이야기」 꼬리표를 붙인다 (caption 에도 둘 다 — 검사가 막음).
//       앱 화면과 추천 답장은 운영 코치 서버의 실제 결과다. 이야기 속 상대 답(notify)은 대본이라 앱의 「예상 반응」과 섞지 않는다.
// 돈: 안 든다. 정지 그림(무료 모델·Codex)이나 무료 Wan 2.2 토막만 쓰고, 영상 모델(omni)은 부르지 않는다. 실제 인물 사진은 넣지 않는다.
//
// 항목 (bank.json): app-reel 항목 + format: 'drama-reel', scenes: [
//   { still: 그림 경로, motion?: 움직이는 토막(mp4), seconds (1.5~6), caption: '두 줄\n자막', captionTop? (px),
//     notify?: { name, text, at? (초, 기본 0.35), top? (px, 기본 850) } — 화면에 뜨는 카톡 알림,
//     reply?: true — 앱이 추천한 실제 답장을 「내가 보낸 말풍선」으로 보여 준다 (앱 장면 뒤에서만),
//     punch?: true — 흰 번쩍임 + 확 다가가기(반전), flip?: true — 좌우 뒤집기 (같은 인물 그림을 다른 컷처럼), sfx? — 이 장면이 시작될 때 낼 소리 },
//   { app: true, seconds? (5~11, 기본 8 — 실제 앱 녹화 + 추천 답장 크게 보기 2.8초) } — 딱 하나 ]
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { coachRequestOf, demoUser, realAnalysis, requestMismatch, typedText } from '../coach-call.mjs';
import { box, col, ffmpegPath, png, row, text } from '../kit.mjs';
import { recordApp } from '../record-app.mjs';
import { SFX } from '../sound.mjs';
import { imageAt, motionFilter, probe, stillFilter, videoAt } from './ai-reel.mjs';
import { checkAppReel, makeAppReel, pickIndex, safe } from './app-reel.mjs';
import { saveMp4 } from '../video.mjs';

const W = 1080;
const H = 1920;
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export const DEFAULT_BADGE = '지어낸 이야기';
const APP_SECONDS = 8;
/** 자막 기본 자리 — 얼굴(위쪽 절반)을 가리지 않게 가슴께 */
const CAPTION_TOP = 1130;
const NOTIFY_AT = 0.35;
const NOTIFY_TOP = 850;
const REPLY_TOP = 830;

const still = (s, i) => imageAt(s.still, `scenes[${i}].still`);
const motion = (s, i) => videoAt(s.motion, `scenes[${i}].motion`);

// ───────────── 장면 위에 얹는 그림 (투명 PNG) ─────────────

const layer = (...children) => box({ width: W, height: H, fontFamily: 'Pretendard' }, ...children);

/** 자막 글자 크기 — 가장 긴 줄이 화면을 꽉 채우게 (2026-12-13 사장님 「더 가시성 좋게」: 64px 고정 → 78~112px) */
export const captionSize = (value) => {
  // 한글 한 칸 · 띄어쓰기/영문·숫자·부호 반 칸으로 어림한다
  const units = Math.max(...String(value).split('\n').map((l) => [...l].reduce((a, c) => a + (/[ -~]/.test(c) ? 0.52 : 0.96), 0)));
  return Math.round(Math.max(78, Math.min(112, 900 / units)));
};

/** 사람 장면 자막 — 크고 두꺼운 글씨, 마지막 줄(핵심)은 노란 상자 */
export const captionTree = (value, top, badge) => {
  const size = captionSize(value);
  const lines = String(value).split('\n');
  return layer(
    box(
      { position: 'absolute', left: 0, right: 0, top: 150, justifyContent: 'center' },
      text(`AI로 만든 장면 · ${badge}`, { padding: '9px 24px', borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.5)', fontSize: 30, fontWeight: 700, color: '#FFFFFF', letterSpacing: -0.5 }),
    ),
    col(
      { position: 'absolute', left: 0, right: 0, top, alignItems: 'center' },
      ...lines.map((line, i) =>
        text(line, { marginTop: i ? 12 : 0, padding: '6px 30px 10px', borderRadius: 20, backgroundColor: i === lines.length - 1 ? '#FFE812' : '#FFFFFF', color: '#111111', fontSize: size, fontWeight: 900, letterSpacing: -size * 0.045, lineHeight: 1.18, boxShadow: '0 10px 30px rgba(0,0,0,0.35)' }),
      ),
    ),
  );
};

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
      text('연애코치가 골라 준 답장', { padding: '10px 26px', borderRadius: 999, backgroundColor: '#1E7BE0', color: '#FFFFFF', fontSize: 38, fontWeight: 800, letterSpacing: -0.6 }),
      text(value, { marginTop: 14, maxWidth: 960, padding: '30px 40px', borderRadius: 48, backgroundColor: '#FFE45C', color: '#111111', fontSize: 62, fontWeight: 900, letterSpacing: -2.6, lineHeight: 1.28, boxShadow: '0 16px 50px rgba(0,0,0,0.4)' }),
    ),
  );

// ───────────── 추천 답장 크게 보기 ─────────────

/** 앱 화면 안의 글씨는 휴대폰에서 작아서, 방금 앱이 준 답장 3개(실제 결과 그대로)를 화면 가득 크게 다시 보여 준다 */
export function repliesTree(replies, pick, { shown = 3, picked = 0 } = {}) {
  return col(
    { width: W, height: H, backgroundColor: '#EAF4FF', fontFamily: 'Pretendard', padding: '470px 50px 0' },
    text('나만의 연애코치', { fontSize: 46, fontWeight: 800, color: '#1E7BE0', letterSpacing: -1.6 }),
    text('이렇게 답장해 봐', { marginTop: 4, fontSize: 104, fontWeight: 900, color: '#111111', letterSpacing: -4.6, lineHeight: 1.2 }),
    col(
      { marginTop: 40 },
      ...replies.slice(0, 3).map((r, i) => {
        const on = picked > 0 && i === pick;
        return box(
          { marginTop: i ? 26 : 0, width: 980, opacity: i < shown ? (picked > 0 && !on ? 0.38 : 1) : 0 },
          row(
            { width: 980, gap: 28, padding: '34px 36px', borderRadius: 44, backgroundColor: on ? '#FFE812' : '#FFFFFF', border: `5px solid ${on ? '#111111' : '#FFFFFF'}` },
            box({ width: 78, height: 78, borderRadius: 39, flexShrink: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#111111' : '#1E7BE0' }, text(String(i + 1), { fontSize: 44, fontWeight: 900, color: '#FFFFFF' })),
            text(safe(r.text), { flexShrink: 1, fontSize: 58, fontWeight: 800, color: '#111111', letterSpacing: -2.2, lineHeight: 1.28 }),
          ),
        );
      }),
    ),
    text('앱이 실제로 추천한 답장이에요', { marginTop: 44, fontSize: 34, fontWeight: 700, color: '#4E5968', letterSpacing: -0.8 }),
  );
}

const repliesFrames = (replies, pick) => [
  { tree: repliesTree(replies, pick, { shown: 1 }), dur: 0.3, pop: true },
  { tree: repliesTree(replies, pick, { shown: 2 }), dur: 0.3, pop: true },
  { tree: repliesTree(replies, pick, { shown: 3 }), dur: 1.1, pop: true },
  { tree: repliesTree(replies, pick, { shown: 3, picked: 1 }), dur: 1.1, pop: true },
];
const REPLIES_SECONDS = 2.8;

/** 앱을 화면 가득 크게 — 폰 틀이 화면 폭을 거의 채운다 (답장은 바로 뒤 큰 카드로 읽힌다) */
const APP_CAMS = {
  full: { z: 1.34, fy: 0.5, y: 1060 },
  composer: { z: 1.62, fy: 0.88, y: 1330 },
  replies: { z: 1.6, fy: 0.42, y: 1030 },
};

// ───────────── ffmpeg ─────────────

function ff(args) {
  const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg 실패: ${String(r.stderr).slice(-600)}`);
}

/** 장면 하나 → 1080×1920·30fps 토막 (소리 없음 — 소리는 sound.mjs 가 마지막에 입힌다) */
export async function sceneClip(it, s, i, dir, replyText) {
  const image = still(s, i);
  const video = motion(s, i);
  const out = path.join(dir, `_scene-${i}.mp4`);
  const over = path.join(dir, `_scene-${i}.png`);
  const pop = path.join(dir, `_scene-${i}-pop.png`);
  writeFileSync(over, await png(captionTree(s.caption, s.captionTop ?? CAPTION_TOP, it.badge ?? DEFAULT_BADGE), W, H));
  const popTree = s.notify ? notifyTree(s.notify) : s.reply ? replyTree(replyText) : null;
  if (popTree) writeFileSync(pop, await png(popTree, W, H));
  const at = s.notify?.at ?? NOTIFY_AT;
  const n = Math.round(s.seconds * 30);
  const src = video ? ['-i', path.resolve(video.rel)] : ['-loop', '1', '-framerate', '30', '-t', String(s.seconds + 0.5), '-i', path.resolve(image.rel)];
  const loop = (f) => ['-loop', '1', '-framerate', '30', '-t', String(s.seconds + 0.5), '-i', f];
  const filter = [
    video ? motionFilter(0, s.seconds, probe(path.resolve(video.rel)).seconds, 'm', { punch: s.punch }) : stillFilter(0, s.seconds, 'm', { punch: s.punch }),
    `[m]${s.flip ? 'hflip' : 'null'}[p]`,
    `[p][1:v]overlay=0:0[q]`,
    ...(popTree
      ? [
          `[2:v]format=rgba,fade=t=in:st=${at}:d=0.14:alpha=1[n]`,
          // 아래에서 살짝 튀어 오르며 나타난다 (알림이 「띵」 하고 뜨는 느낌)
          `[q][n]overlay=x=0:y='if(lt(t,${at}),70,if(lt(t,${at}+0.22),70*pow(1-(t-${at})/0.22,3),0))':eval=frame[r]`,
        ]
      : ['[q]null[r]']),
    `[r]trim=end_frame=${n},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[v]`,
  ].join(';');
  ff([...src, ...loop(over), ...(popTree ? loop(pop) : []), '-filter_complex', filter, '-map', '[v]', '-an', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', out]);
  return { file: out, seconds: n / 30, temp: [out, over, ...(popTree ? [pop] : [])], pop: popTree ? at : null };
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

/** 장면 시작 시각 + 기본 소리 — 알림이 뜰 때 띠링, 반전에 둥, 답장을 보낼 때 톡 */
export function dramaCues(scenes, clips) {
  const cues = [];
  let t = 0;
  scenes.forEach((s, i) => {
    if (!s.app) {
      if (s.sfx) cues.push({ at: t, sfx: s.sfx });
      else if (s.punch) cues.push({ at: t, sfx: 'sting' });
      if (clips[i].pop !== null && clips[i].pop !== undefined) cues.push({ at: t + clips[i].pop, sfx: s.notify ? 'ding' : 'pop' });
    }
    t += clips[i].seconds;
  });
  return cues.map((c) => ({ ...c, at: Math.round(c.at * 1000) / 1000 }));
}

// ───────────── 검사 · 만들기 (formats/index.mjs 가 부름) ─────────────

export function checkDramaReel(it, msgProblems) {
  const out = checkAppReel(it, msgProblems);
  const scenes = it.scenes;
  if (!Array.isArray(scenes) || scenes.length < 3 || scenes.length > 9) return [...out, 'scenes(장면)는 3~9개'];
  const appAt = scenes.findIndex((s) => s?.app);
  if (scenes.filter((s) => s?.app).length !== 1) out.push('scenes 에 앱 장면({ app: true })이 딱 하나 있어야 해요');
  if (appAt === 0) out.push('첫 장면은 사람 얼굴이어야 해요 (앱부터 시작하면 넘겨요)');
  let total = 2.4;
  scenes.forEach((s, i) => {
    const at = `scenes[${i}]`;
    if (!s || typeof s !== 'object') return out.push(`${at} 가 비었어요`);
    if (s.app) {
      if (s.seconds !== undefined && !num(s.seconds, 5, 11)) out.push(`${at}.seconds(앱)는 5~11`);
      total += s.seconds ?? APP_SECONDS;
      return;
    }
    for (const [k, get] of [['still', still], ['motion', motion]]) {
      try {
        if (!get(s, i) && k === 'still') out.push(`${at}.still(그림 경로)이 필요해요`);
      } catch (e) {
        out.push(e.message);
      }
    }
    if (!num(s.seconds, 1.5, 6)) out.push(`${at}.seconds 는 1.5~6`);
    else total += s.seconds;
    if (!str(s.caption)) out.push(`${at}.caption(자막)이 비었어요`);
    else {
      if (s.caption.split('\n').some((l) => [...l].length > 14)) out.push(`${at}.caption 한 줄은 14자까지 (\\n 으로 나누기)`);
      if (s.caption.split('\n').length > 3) out.push(`${at}.caption 은 3줄까지`);
    }
    if (s.captionTop !== undefined && !num(s.captionTop, 160, 1300)) out.push(`${at}.captionTop 은 160~1300 (px)`);
    if (s.notify !== undefined) {
      const n = s.notify;
      if (!str(n?.name) || [...n.name].length > 14) out.push(`${at}.notify.name 은 1~14자`);
      if (!str(n?.text) || [...n.text].length > 34) out.push(`${at}.notify.text 는 1~34자 (알림 두 줄)`);
      if (n?.at !== undefined && !num(n.at, 0, Math.max(0, (s.seconds ?? 2) - 1))) out.push(`${at}.notify.at 은 장면이 끝나기 1초 전까지`);
      if (n?.top !== undefined && !num(n.top, 300, 1300)) out.push(`${at}.notify.top 은 300~1300 (px)`);
    }
    if (s.reply && s.notify) out.push(`${at} 에는 notify 와 reply 중 하나만`);
    if (s.reply && i < appAt) out.push(`${at}.reply(앱이 추천한 답장)는 앱 장면 뒤에서만`);
    if (s.sfx !== undefined && !SFX[s.sfx]) out.push(`${at}.sfx 는 ${Object.keys(SFX).join('·')} 중 하나`);
  });
  if (total > 34) out.push(`영상이 너무 길어요 (약 ${total.toFixed(0)}초 — 34초까지)`);
  if (it.badge !== undefined && !(str(it.badge) && [...it.badge].length <= 16)) out.push('badge 는 16자까지 한 줄');
  // 사람도 이야기도 진짜가 아니라는 걸 캡션에서 밝힌다
  if (!/AI\s*로\s*만든|AI\s*연출|AI\s*생성/.test(String(it.caption ?? ''))) out.push('caption 에 사람 장면이 AI로 만든 것이라고 써 주세요 (예: 「사람 나오는 장면은 AI로 만든 연출」)');
  if (!/지어낸|지어냈|각색|꾸며\s*낸|허구/.test(String(it.caption ?? ''))) out.push('caption 에 지어낸 이야기라고 써 주세요 (예: 「이야기는 지어냈어요」)');
  if (/실화|실제\s*사연/.test(`${it.caption ?? ''} ${it.badge ?? ''} ${scenes.map((s) => s?.caption ?? '').join(' ')}`)) out.push('지어낸 이야기를 「실화·실제 사연」이라고 쓸 수 없어요');
  return out;
}

export async function makeDramaReelItem(it, dir) {
  const real = await realAnalysis(it, dir);
  console.log(`  ${it.id}: 진짜 AI 결과 ${real.source === 'api' ? '서버에서 받음' : real.source === 'cache' ? '저장해 둔 것' : '창고의 것'}`);
  const pick = pickIndex(it, real.analysis);
  const replyText = safe(real.analysis.replies[pick].text);
  const rec = await recordApp({ user: demoUser(it), name: it.name, gender: it.gender ?? 'male', relationship: it.relationship ?? 'talking', text: typedText(it), analysis: real.analysis, pick });
  const diff = requestMismatch(real.request ?? coachRequestOf(it), rec.request);
  if (diff.length) throw new Error(`${it.id}: 앱이 만든 질문이 결과를 받을 때와 달라요 — ${diff.join(' / ')}`);
  if (rec.errors.length) console.warn(`  ${it.id}: 앱 오류 ${rec.errors.length}개 — ${rec.errors[0]}`);

  const head = path.join(dir, '_part-app.mp4');
  const tail = path.join(dir, '_part-end.mp4');
  const appScene = it.scenes.find((s) => s.app);
  await makeAppReel(it, real.analysis, rec, null, { split: { head, tail }, appSeconds: (appScene.seconds ?? APP_SECONDS) - REPLIES_SECONDS, endOnly: true, hook: false, cams: APP_CAMS });
  const cards = path.join(dir, '_part-replies.mp4');
  await saveMp4(repliesFrames(real.analysis.replies, pick), W, H, cards);
  joinClips([head, cards].map((f) => ({ file: f, seconds: probe(f).seconds, audio: true })), path.join(dir, '_part-app2.mp4'));

  const clips = [];
  for (const [i, s] of it.scenes.entries()) clips.push(s.app ? { file: path.join(dir, '_part-app2.mp4'), seconds: probe(path.join(dir, '_part-app2.mp4')).seconds, audio: true, temp: [head, cards, path.join(dir, '_part-app2.mp4')] } : await sceneClip(it, s, i, dir, replyText));
  const endSeconds = probe(tail).seconds;
  const file = path.join(dir, 'reel.mp4');
  const seconds = joinClips([...clips, { file: tail, seconds: endSeconds, audio: true }], file);
  // 표지: 첫 장면에 자막과 알림이 다 뜬 순간 (얼굴 + 무슨 일인지가 한눈에)
  const cover = path.join(dir, 'cover.jpg');
  ff(['-ss', String(Math.min(clips[0].seconds - 0.1, (clips[0].pop ?? 0.4) + 0.5)), '-i', clips[0].file, '-frames:v', '1', '-q:v', '2', cover]);
  const cues = dramaCues(it.scenes, clips);
  const moving = it.scenes.filter((s) => s.motion).length;
  writeFileSync(
    path.join(dir, 'person.json'),
    `${JSON.stringify({ at: new Date().toISOString(), mode: 'drama', note: 'AI로 만든 가상 인물 — 영상에 「AI로 만든 장면」·「지어낸 이야기」 표시', reply: replyText, scenes: it.scenes.map((s, i) => (s.app ? { app: true } : { still: s.still, sha: still(s, i).sha, ...(s.motion ? { motion: s.motion } : {}), seconds: s.seconds })) }, null, 2)}\n`,
  );
  console.log(`  ${it.id}: 사람 장면 ${it.scenes.length - 1}개(움직이는 토막 ${moving}개) · ${seconds.toFixed(1)}초 · 보낸 답장 「${replyText}」`);
  for (const f of [...clips.flatMap((c) => c.temp), tail]) rmSync(f, { force: true });
  return { media: [file], cover, seconds, cues };
}
