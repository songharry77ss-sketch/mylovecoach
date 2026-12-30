// 장면 합성기 — 한 번 그린 조각(말풍선·자막·휴대폰 틀)을 프레임마다 옮기고 키우고 겹쳐 영상으로 만든다.
//   예전 틀은 바뀔 때마다 satori 로 화면 전체를 다시 그렸다. 한 장에 0.5초쯤 걸려 말풍선이 밀려 올라가는 것 같은
//   부드러운 움직임을 넣을 수 없었다. 여기서는 조각만 한 번 그리고, 겹치기는 정수 계산으로 한다 (1080×1920 한 장 10~60ms).
//   좌표는 px, 색은 미리 곱한(premultiplied) RGBA — resvg 가 주는 모양 그대로다.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';

import { Resvg } from '@resvg/resvg-js';

import { ffmpegPath, svgOf } from './kit.mjs';
import { FPS } from './video.mjs';

export const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
/** 0~1 → 빠르게 시작해 부드럽게 멈춤 */
export const easeOut = (x) => 1 - (1 - clamp(x)) ** 3;
export const easeInOut = (x) => (clamp(x) < 0.5 ? 4 * clamp(x) ** 3 : 1 - (-2 * clamp(x) + 2) ** 3 / 2);
/** 살짝 넘어갔다 돌아오는 튀어 오름 */
export const easeBack = (x) => 1 + 2.2 * (clamp(x) - 1) ** 3 + 1.2 * (clamp(x) - 1) ** 2;
export const mix = (a, b, k) => a + (b - a) * k;

// ───────────── 조각 ─────────────

const toSprite = (pixels, w, h) => {
  const px = new Uint32Array(w * h);
  Buffer.from(px.buffer).set(pixels);
  return { w, h, px };
};

/** 나무(satori) → 조각. 배경은 투명 */
export async function sprite(tree, w, h) {
  const img = new Resvg(await svgOf(tree, w, h), { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: false } }).render();
  return toSprite(img.pixels, img.width, img.height);
}

/** 그림 파일(jpg·png) → 화면을 채우는 조각. vf 로 흐리게·어둡게 */
export async function pictureSprite(file, w, h, vf = '') {
  const clip = openClip(file, { frames: 1, w, h, vf });
  const f = await clip.next();
  await clip.close();
  if (!f) throw new Error(`그림을 못 읽었어요: ${file}`);
  return { w, h, px: f.slice() };
}

/**
 * 글자 뒤에 그림자 — resvg 의 흐림(text-shadow)은 자막 한 장에 1~2초가 걸려 여기서 한다 (10~30ms).
 * layers: [{ r: 번지는 정도(px), k: 진하기, dy? }]. 그림자가 잘리지 않게 조각 둘레에 여백이 있어야 한다
 */
export function withShadow(s, layers) {
  const { w, h } = s;
  const sum = new Float32Array(w * h);
  for (const { r, k, dy = 0 } of layers) {
    let a = new Float32Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = s.px[i] >>> 24;
    let b = new Float32Array(w * h);
    // 네모 흐림 두 번 = 부드러운 흐림
    for (let pass = 0; pass < 2; pass++) {
      const n = r * 2 + 1;
      for (let y = 0; y < h; y++) {
        let acc = 0;
        for (let x = -r; x < w; x++) {
          acc += (x + r < w ? a[y * w + x + r] : 0) - (x - r - 1 >= 0 ? a[y * w + x - r - 1] : 0);
          if (x >= 0) b[y * w + x] = acc / n;
        }
      }
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let y = -r; y < h; y++) {
          acc += (y + r < h ? b[(y + r) * w + x] : 0) - (y - r - 1 >= 0 ? b[(y - r - 1) * w + x] : 0);
          if (y >= 0) a[y * w + x] = acc / n;
        }
      }
    }
    for (let y = dy; y < h; y++) for (let x = 0; x < w; x++) {
      const v = Math.min(255, a[(y - dy) * w + x] * k);
      const j = y * w + x;
      sum[j] = 255 - ((255 - sum[j]) * (255 - v)) / 255;
    }
    b = null;
    a = null;
  }
  const px = new Uint32Array(w * h);
  for (let i = 0; i < px.length; i++) {
    const p = s.px[i];
    const under = Math.round((sum[i] * (255 - (p >>> 24))) / 255);
    px[i] = (p + ((under << 24) >>> 0)) >>> 0;
  }
  return { w, h, px };
}

// ───────────── 겹치기 ─────────────

const RB = 0xff00ff;
/** 두 색을 f/256 만큼 섞는다 (네 채널 한꺼번에) */
const lerp = (a, b, f) => {
  const g = 256 - f;
  const rb = ((Math.imul(a & RB, g) + Math.imul(b & RB, f)) >>> 8) & RB;
  const ag = (Math.imul((a >>> 8) & RB, g) + Math.imul((b >>> 8) & RB, f)) & 0xff00ff00;
  return (rb | ag) >>> 0;
};
/** 색 전체(투명도 포함)를 k/256 배 */
const fade = (a, k) => {
  const rb = (Math.imul(a & RB, k) >>> 8) & RB;
  const ag = Math.imul((a >>> 8) & RB, k) & 0xff00ff00;
  return (rb | ag) >>> 0;
};

export class Frame {
  constructor(w, h, color = 0xff000000) {
    this.w = w;
    this.h = h;
    this.px = new Uint32Array(w * h).fill(color);
  }

  /** ffmpeg 로 보낼 바이트 */
  get bytes() {
    return Buffer.from(this.px.buffer, this.px.byteOffset, this.px.byteLength);
  }

  copy(px) {
    this.px.set(px.px ?? px);
    return this;
  }

  /** 조각을 (x, y) 에. scale·alpha 를 주면 키우고 흐리게. clip: { x, y, w, h } 밖은 그리지 않는다 */
  draw(s, x, y, { scale = 1, alpha = 1, clip } = {}) {
    if (!s || alpha <= 0.003 || scale <= 0) return this;
    const cx0 = Math.max(0, clip?.x ?? 0);
    const cy0 = Math.max(0, clip?.y ?? 0);
    const cx1 = Math.min(this.w, clip ? clip.x + clip.w : this.w);
    const cy1 = Math.min(this.h, clip ? clip.y + clip.h : this.h);
    const al = Math.round(clamp(alpha) * 256);
    if (Math.abs(scale - 1) < 1e-4) return this.#blit(s, Math.round(x), Math.round(y), al, cx0, cy0, cx1, cy1);
    const X0 = Math.max(cx0, Math.floor(x));
    const X1 = Math.min(cx1, Math.ceil(x + s.w * scale));
    const Y0 = Math.max(cy0, Math.floor(y));
    const Y1 = Math.min(cy1, Math.ceil(y + s.h * scale));
    const step = Math.round(65536 / scale);
    const D = this.px;
    const S = s.px;
    const maxX = s.w - 1;
    const maxY = s.h - 1;
    for (let Y = Y0; Y < Y1; Y++) {
      const sy = (Y + 0.5 - y) / scale - 0.5;
      const iy = Math.floor(sy);
      const fy = Math.round((sy - iy) * 256);
      if (iy < -1 || iy > maxY) continue;
      const r0 = iy < 0 ? -1 : iy * s.w;
      const r1 = iy + 1 > maxY ? -1 : (iy + 1) * s.w;
      let sx = Math.round(((X0 + 0.5 - x) / scale - 0.5) * 65536);
      for (let X = X0, j = Y * this.w + X0; X < X1; X++, j++, sx += step) {
        const ix = sx >> 16;
        if (ix < -1 || ix > maxX) continue;
        const fx = (sx & 65535) >> 8;
        const a = r0 < 0 || ix < 0 ? 0 : S[r0 + ix];
        const b = r0 < 0 || ix >= maxX ? 0 : S[r0 + ix + 1];
        const c = r1 < 0 || ix < 0 ? 0 : S[r1 + ix];
        const d = r1 < 0 || ix >= maxX ? 0 : S[r1 + ix + 1];
        if (!(a | b | c | d)) continue;
        let p = a === b && c === d && a === c ? a : lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
        if (al !== 256) p = fade(p, al);
        const pa = p >>> 24;
        if (pa === 255) D[j] = p;
        else if (pa) D[j] = (0xff000000 | (p + (fade(D[j], 256 - pa) & 0xffffff))) >>> 0;
      }
    }
    return this;
  }

  #blit(s, x, y, al, cx0, cy0, cx1, cy1) {
    const X0 = Math.max(cx0, x);
    const X1 = Math.min(cx1, x + s.w);
    const Y0 = Math.max(cy0, y);
    const Y1 = Math.min(cy1, y + s.h);
    const D = this.px;
    const S = s.px;
    for (let Y = Y0; Y < Y1; Y++) {
      let i = (Y - y) * s.w + (X0 - x);
      let j = Y * this.w + X0;
      for (let X = X0; X < X1; X++, i++, j++) {
        let p = S[i];
        if (al !== 256 && p) p = fade(p, al);
        const pa = p >>> 24;
        if (pa === 255) D[j] = p;
        else if (pa) D[j] = (0xff000000 | (p + (fade(D[j], 256 - pa) & 0xffffff))) >>> 0;
      }
    }
    return this;
  }

  /** 네모 칸을 k 배로 어둡게 (0~1) */
  dim(k, { x = 0, y = 0, w = this.w, h = this.h } = {}) {
    const f = Math.round(clamp(k) * 256);
    if (f >= 256) return this;
    const D = this.px;
    for (let Y = Math.max(0, y); Y < Math.min(this.h, y + h); Y++) {
      for (let j = Y * this.w + Math.max(0, x), e = Y * this.w + Math.min(this.w, x + w); j < e; j++) D[j] = (0xff000000 | (fade(D[j], f) & 0xffffff)) >>> 0;
    }
    return this;
  }

  /** 아래로 갈수록 어두워지는 그늘 — from(0) ~ full(k) ~ 화면 끝 */
  shade(k, from, full) {
    if (k <= 0.003) return this;
    const D = this.px;
    for (let Y = Math.max(0, Math.round(from)); Y < this.h; Y++) {
      const e = clamp((Y - from) / Math.max(1, full - from));
      const f = Math.round((1 - k * e * e * (3 - 2 * e)) * 256);
      for (let j = Y * this.w, end = j + this.w; j < end; j++) D[j] = (0xff000000 | (fade(D[j], f) & 0xffffff)) >>> 0;
    }
    return this;
  }

  /** 다른 그림을 카메라처럼 — (cx, cy) 를 중심으로 z 배, (ox, oy) 만큼 옮겨 화면 가득 */
  camera(src, z, cx = this.w / 2, cy = this.h / 2, ox = 0, oy = 0) {
    if (Math.abs(z - 1) < 1e-4 && !ox && !oy) return this.copy(src);
    const D = this.px;
    const S = src.px;
    const { w, h } = this;
    const step = Math.round(65536 / z);
    const x0 = Math.round(((0.5 - ox - cx) / z + cx - 0.5) * 65536);
    const maxX = (w - 1) * 65536 - 1;
    for (let Y = 0; Y < h; Y++) {
      const sy = clamp((Y + 0.5 - oy - cy) / z + cy - 0.5, 0, h - 1.001);
      const iy = Math.floor(sy);
      const fy = Math.round((sy - iy) * 256);
      const r0 = iy * w;
      const r1 = r0 + w;
      let sx = x0;
      for (let j = Y * w, e = j + w; j < e; j++, sx += step) {
        const c = sx < 0 ? 0 : sx > maxX ? maxX : sx;
        const ix = c >> 16;
        const a = S[r0 + ix];
        const b = S[r0 + ix + 1];
        const p = S[r1 + ix];
        const q = S[r1 + ix + 1];
        if (a === b && p === q && a === p) D[j] = a;
        else {
          const fx = (c & 65535) >> 8;
          D[j] = lerp(lerp(a, b, fx), lerp(p, q, fx), fy);
        }
      }
    }
    return this;
  }
}

// ───────────── 영상 읽기 · 쓰기 ─────────────

/**
 * 영상(또는 그림) → 프레임을 하나씩 (Uint32Array, 다음 것을 읽으면 덮어쓴다). 토막이 모자라면 마지막 장면을 잡아 둔다.
 * vf: 자르기·어둡게 같은 필터 (크기 맞추기는 여기서 뒤에 붙인다)
 */
export function openClip(file, { from = 0, frames, w, h, vf = '' }) {
  const chain = [...(vf ? [vf] : []), ...(frames === 1 ? [] : [`fps=${FPS}`]), `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=bicubic`, `crop=${w}:${h}`, 'format=rgba'].join(',');
  const ff = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', ...(from ? ['-ss', String(from)] : []), '-i', file, '-an', '-vf', chain, '-frames:v', String(frames), '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  ff.stderr.on('data', (d) => (err += d));
  ff.on('error', (e) => (err += e.message));
  const size = w * h * 4;
  const cur = new Uint32Array(w * h);
  const bytes = Buffer.from(cur.buffer);
  const it = ff.stdout[Symbol.asyncIterator]();
  let rest = null;
  let got = 0;
  let ended = false;
  return {
    async next() {
      let at = 0;
      while (at < size && !ended) {
        if (!rest?.length) {
          const r = await it.next();
          if (r.done) {
            ended = true;
            break;
          }
          rest = r.value;
        }
        const n = Math.min(rest.length, size - at);
        rest.copy(bytes, at, 0, n);
        rest = n === rest.length ? null : rest.subarray(n);
        at += n;
      }
      if (at === size) got += 1;
      else if (!got) throw new Error(`영상을 못 읽었어요 (${file}): ${err.slice(-300) || '프레임이 없음'}`);
      return cur;
    },
    async close() {
      ended = true;
      ff.stdout.destroy();
      ff.kill();
    },
  };
}

/** 프레임을 받아 MP4 로 (H.264 · 소리는 무음 — 효과음은 sound.mjs 가 마지막에 입힌다) */
export function openVideo(file, { w, h, seconds, crf = 27, preset = 'slow', maxrate = 1900 }) {
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(FPS), '-i', '-',
    '-f', 'lavfi', '-t', seconds.toFixed(3), '-i', 'anullsrc=r=44100:cl=stereo',
    '-map', '0:v', '-map', '1:a',
    // 한 편 2MB 안팎으로 — 게시 가지가 20MB 를 넘으면 그림 주소(jsDelivr)가 막힌다. 글자와 넓은 단색이 많아 crf 27 로도 또렷하다
    '-c:v', 'libx264', '-preset', preset, '-tune', 'animation', '-crf', String(crf), '-maxrate', `${maxrate}k`, '-bufsize', `${maxrate * 2}k`, '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart', file,
  ];
  const ff = spawn(ffmpegPath(), args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  ff.stderr.on('data', (d) => (err += d));
  const done = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg 실패 (${code}): ${err.slice(-400)}`))));
  });
  done.catch(() => {});
  ff.stdin.on('error', () => {}); // 끝난 이유는 close 가 알려 준다
  return {
    // 보낸 버퍼는 다음 프레임이 덮어쓰므로, 다 나갈 때까지 기다린다
    write: (frame) =>
      new Promise((resolve, reject) => {
        ff.stdin.write(frame.bytes, (e) => (e ? done.then(() => reject(e), reject) : resolve()));
      }),
    async close() {
      ff.stdin.end();
      await done;
    },
  };
}

/**
 * 장면(shot)들을 이어 한 편으로. shot: { seconds, open?(앞 장면의 마지막 그림), draw(frame, i, n), close? }
 * draw 는 frame 을 처음부터 다시 그린다. 돌려주는 값은 영상 길이(초)
 */
export async function renderShots(shots, file, { w = 1080, h = 1920, crf, preset, maxrate } = {}) {
  const counts = shots.map((s) => Math.max(1, Math.round(s.seconds * FPS)));
  const seconds = counts.reduce((a, b) => a + b, 0) / FPS;
  const out = openVideo(file, { w, h, seconds, crf, preset, maxrate });
  const frame = new Frame(w, h);
  try {
    for (const [k, s] of shots.entries()) {
      await s.open?.(frame);
      for (let i = 0; i < counts[k]; i++) {
        await s.draw(frame, i, counts[k]);
        await out.write(frame);
      }
      await s.close?.();
    }
  } catch (e) {
    await out.close().catch(() => {});
    throw e;
  }
  await out.close();
  return seconds;
}

/** 프레임 한 장 → JPG (표지) */
export async function saveFrame(frame, file) {
  const ff = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${frame.w}x${frame.h}`, '-i', '-', '-frames:v', '1', '-q:v', '2', file], { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  ff.stderr.on('data', (d) => (err += d));
  await new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`그림 저장 실패 (${code}): ${err.slice(-300)}`))));
    ff.stdin.on('error', () => {});
    ff.stdin.end(frame.bytes);
  });
}
