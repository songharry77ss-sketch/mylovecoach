// 카톡 드라마 여러 편 만들기 — node tools/social-make/story/batch.mjs <자료 폴더> <out> [--part 0/20] [--ids a,b] [--jobs 2]
//   자료 폴더: scripts/*.json(대본 배열) · voice/<주제>-*.mp3 + .segs.json(voice-split.mjs 가 찾은 말 경계)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { makeStoryReel, readItems } from '../formats/story-reel.mjs';
import { ffmpegPath } from '../kit.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const [src, out] = args;
const [part, parts] = opt('--part', '0/1').split('/').map(Number);
const jobs = Number(opt('--jobs', 1));
const ids = opt('--ids', '');
const all = readdirSync(path.join(src, 'scripts')).filter((f) => /^[a-z]+\.json$/.test(f)).sort().flatMap((f) => readItems(path.join(src, 'scripts', f)));
const mine = ids ? all.filter((x) => ids.split(',').includes(x.id)) : all.filter((_, i) => i % parts === part);

/** 이 편의 말 토막들을 녹음에서 잘라 낸다 */
function cut(it) {
  const dir = path.join(src, 'voice');
  const seg = path.join(out, '_seg');
  mkdirSync(seg, { recursive: true });
  for (const f of readdirSync(dir).filter((x) => x.startsWith(`${it.id.split('-')[1]}-`) && x.endsWith('.segs.json'))) {
    for (const s of JSON.parse(readFileSync(path.join(dir, f), 'utf8')).filter((x) => x.id === it.id)) {
      const d = s.b - s.a;
      const r = spawnSync(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-ss', s.a.toFixed(3), '-t', d.toFixed(3), '-i', path.join(dir, f.replace('.segs.json', '.mp3')), '-af', `afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, d - 0.06).toFixed(3)}:d=0.06`, '-ac', '2', '-ar', '44100', path.join(seg, `${s.id}-${s.key}.wav`)], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`${s.id}/${s.key} 자르기 실패: ${r.stderr.slice(-200)}`);
    }
  }
  return seg;
}

async function one(it) {
  const dir = path.join(out, it.id);
  if (existsSync(path.join(dir, 'made.json'))) return;
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const r = await makeStoryReel(it, dir, { voiceDir: cut(it), sfxDir: path.join(out, `_sfx-${process.pid}`) });
  writeFileSync(path.join(dir, 'made.json'), JSON.stringify({ id: it.id, ...r }));
  console.log(`✔ ${it.id} ${r.seconds.toFixed(1)}초 · 제작 ${((Date.now() - t0) / 1000).toFixed(0)}초 · ${r.faces.join(',')}${r.voiceless.length ? ` · 목소리 없음 ${r.voiceless}` : ''}`);
}

let bad = 0;
if (jobs > 1) {
  // 한 프로세스는 한 줄로만 그린다 → 코어를 다 쓰게 여러 프로세스로
  const left = [...mine];
  const run = () => new Promise((done) => {
    const it = left.shift();
    if (!it) return done();
    spawn(process.execPath, [process.argv[1], src, out, '--ids', it.id], { stdio: 'inherit' }).on('close', (code) => {
      if (code) bad++;
      run().then(done);
    });
  });
  await Promise.all(Array.from({ length: jobs }, run));
} else {
  for (const it of mine) {
    try {
      await one(it);
    } catch (e) {
      bad++;
      console.log(`✖ ${it.id} ${e.stack?.split('\n').slice(0, 4).join(' | ')}`);
    }
  }
}
process.exit(bad ? 1 : 0);
