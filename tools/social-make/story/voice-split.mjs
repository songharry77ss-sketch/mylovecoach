// 녹음 한 파일 → 말 토막들: node D:/lovecoach-100/voice-split.mjs <주제>
// 토막 사이 [long pause] 가 가장 긴 쉼이라는 점을 쓴다: 쉼을 모두 찾아 긴 순서로 (토막 수 - 1)개를 경계로 삼고, 글자 수에 견줘 길이가 말이 되는지 본다.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const FF = 'C:/Users/shsop/AppData/Local/Programs/Python/Python313/Lib/site-packages/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe';
const dir = 'D:/lovecoach-100/voice';
const theme = process.argv[2];
mkdirSync(`${dir}/seg`, { recursive: true });
const n = (s) => [...s.replace(/[\s.,?!]/g, '')].length;
let bad = 0; let made = 0;
for (const j of readdirSync(dir).filter((f) => f.startsWith(`${theme}-`) && f.endsWith('.json'))) {
  const base = `${dir}/${j.slice(0, -5)}`; const list = JSON.parse(readFileSync(`${base}.json`, 'utf8'));
  if (!existsSync(`${base}.mp3`)) { console.log(`✖ ${base}.mp3 가 없음 → 다시 녹음`); bad++; continue; }
  // 44.1k 모노 PCM 으로 풀어 10ms 마다 소리 크기를 잰다
  const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-i', `${base}.mp3`, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  const pcm = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length >> 1); const W = 160; const lv = [];
  for (let i = 0; i + W <= pcm.length; i += W) { let s = 0; for (let k = i; k < i + W; k++) s += pcm[k] * pcm[k]; lv.push(Math.sqrt(s / W)); }
  const sorted = [...lv].sort((a, b) => a - b); const loud = sorted[Math.floor(sorted.length * 0.9)] || 1; const th = Math.max(60, loud * 0.045);
  const gaps = []; let from = null; let first = lv.findIndex((x) => x > th); let last = lv.length - 1; while (last > 0 && lv[last] <= th) last--;
  for (let i = first; i <= last; i++) { if (lv[i] <= th) { from ??= i; } else if (from !== null) { gaps.push([from, i]); from = null; } }
  const need = list.length - 1;
  // 경계 고르기: 글자 수로 짐작한 자리와 쉼 길이를 함께 보는 동적 계획
  const G = gaps.filter(([a, b]) => b - a >= 14); const total = list.reduce((a, x) => a + n(x.text) + 1.5, 0);
  const speech = lv.slice(first, last + 1).filter((x) => x > th).length; const per = speech / total;
  let cuts = null;
  if (G.length >= need) {
    const INF = 1e12; const dp = Array.from({ length: need + 1 }, () => new Float64Array(G.length + 1).fill(INF)); const bk = Array.from({ length: need + 1 }, () => new Int32Array(G.length + 1).fill(-1));
    const cost = (a, b, k) => { let voiced = 0; for (let i = a; i < b; i++) if (lv[i] > th) voiced++; const want = (n(list[k].text) + 1.5) * per; const e = Math.log((voiced + 6) / (want + 6)); return e * e * 14; };
    const bonus = (g) => -Math.min(130, g[1] - g[0]) / 32;
    const cache = new Map(); const C = (a, b, k) => { const key = a * 1e6 + b * 100 + k; if (!cache.has(key)) cache.set(key, cost(a, b, k)); return cache.get(key); };
    for (let g = 0; g < G.length; g++) if (need) { dp[1][g] = C(first, G[g][0], 0) + bonus(G[g]); }
    for (let k = 2; k <= need; k++) for (let g = k - 1; g < G.length; g++) for (let p = Math.max(k - 2, g - 9); p < g; p++) { if (dp[k - 1][p] >= INF) continue; const c = dp[k - 1][p] + C(G[p][1], G[g][0], k - 1) + bonus(G[g]); if (c < dp[k][g]) { dp[k][g] = c; bk[k][g] = p; } }
    if (!need) cuts = []; else { let best = INF; let at = -1; for (let g = need - 1; g < G.length; g++) { if (dp[need][g] >= INF) continue; const c = dp[need][g] + C(G[g][1], last + 1, need); if (c < best) { best = c; at = g; } } if (at >= 0) { cuts = []; for (let k = need, g = at; k >= 1; g = bk[k][g], k--) cuts.unshift(G[g]); } }
  }
  if (!cuts) { console.log(`✖ ${base}.mp3 쉼 ${G.length}개 < 경계 ${need}개 → 다시 녹음`); bad++; continue; }
  const odd = []; const segs = list.map((x, k) => { const a = k ? cuts[k - 1][1] : first; const b = k < need ? cuts[k][0] : last + 1; const sec = (b - a) / 100; const rate = sec / Math.max(2, n(x.text)); if (rate > 0.42 || rate < 0.06) odd.push(`${x.id}/${x.key} 「${x.text}」 ${sec.toFixed(2)}초`); return { ...x, a: Math.max(0, a / 100 - 0.04), b: b / 100 + 0.09, sec }; });
  const shortest = Math.min(...cuts.map(([a, b]) => b - a), 999);
  if (odd.length > Math.max(3, list.length * 0.12)) { console.log(`✖ ${base}.mp3 길이가 이상한 토막 ${odd.length}개 → 다시 녹음\n   ${odd.slice(0, 6).join('\n   ')}`); bad++; continue; }
  for (const s of segs) {
    const out = `${dir}/seg/${s.id}-${s.key}.wav`;
    const d = s.b - s.a; const q = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', s.a.toFixed(3), '-t', d.toFixed(3), '-i', `${base}.mp3`, '-af', `afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, d - 0.06).toFixed(3)}:d=0.06`, '-ac', '2', '-ar', '44100', out], { encoding: 'utf8' });
    if (q.status) { console.log('✖ 자르기 실패', out, q.stderr.slice(-200)); bad++; } else made++;
  }
  writeFileSync(`${base}.segs.json`, JSON.stringify(segs, null, 1));
  console.log(`✔ ${j.slice(0, -5)}: ${segs.length}토막, 가장 짧은 경계 ${(shortest / 100).toFixed(2)}초${odd.length ? `, 살펴볼 것 ${odd.length}: ${odd.slice(0, 3).join(' · ')}` : ''}`);
}
console.log(bad ? `문제 ${bad}개` : `문제 0개 — 토막 ${made}개`); process.exit(bad ? 1 : 0);
