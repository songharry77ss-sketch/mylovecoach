// Cloudflare 빌드 전용 — 카드 그림이 쓰는 글꼴·이모지를 dist/_cf/ 에 넣는다.
// Workers 에는 파일 시스템이 없어 Worker 가 ASSETS 에서 꺼내 쓴다 (cloudflare/worker.ts). Vercel 빌드(build:web)는 건드리지 않는다.
import { Buffer } from 'node:buffer';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

if (!existsSync('dist/index.html')) throw new Error('dist 가 없어요 — npm run build:web 을 먼저 돌려 주세요');
mkdirSync('dist/_cf/fonts', { recursive: true });
for (const file of ['Pretendard-Medium.otf', 'Pretendard-Bold.otf', 'OFL.txt']) cpSync(`api/_assets/fonts/${file}`, `dist/_cf/fonts/${file}`);
cpSync('api/_assets/emoji.json', 'dist/_cf/emoji.json');
console.log('card assets copied into dist/_cf/');

// satori 0.47 은 글자 모양(harfbuzz) wasm 을 standalone.js 안에 base64 로 품고 실행 중에 컴파일한다 — Workers 는 이를 막는다.
// 그 바이트를 꺼내 .wasm 파일로 두면 wrangler 가 미리 컴파일한 모듈로 싣는다(cloudflare/satori.ts 가 바꿔 끼운다).
// satori 를 올려 모양이 바뀌면 여기서 멈춘다 — 그때 cloudflare/satori.ts 도 같이 본다.
{
  const src = readFileSync('node_modules/satori/dist/standalone.js', 'utf8');
  const found = [...src.matchAll(/"(AGFzbQ[A-Za-z0-9+/=]+)"/g)];
  if (found.length !== 1) throw new Error(`satori 안의 harfbuzz wasm 을 찾지 못했어요 (${found.length}개) — cloudflare/satori.ts 를 확인해 주세요`);
  mkdirSync('cloudflare/.gen', { recursive: true });
  const wasm = Buffer.from(found[0][1], 'base64');
  writeFileSync('cloudflare/.gen/harfbuzz.wasm', wasm);
  console.log(`harfbuzz wasm extracted (${wasm.length} bytes) → cloudflare/.gen/harfbuzz.wasm`);
}

// harfbuzz 가 실행 중에 만드는 껍데기 wasm (cloudflare/wasm-stubs.ts — 바이트가 맞는지는 src/__tests__/cf-satori-stubs.test.ts 가 본다)
{
  const { VI_STUB_HEX } = await import('../cloudflare/wasm-stubs.ts');
  writeFileSync('cloudflare/.gen/fn-vi.wasm', Buffer.from(VI_STUB_HEX, 'hex'));
  console.log('harfbuzz callback stub written → cloudflare/.gen/fn-vi.wasm');
}
