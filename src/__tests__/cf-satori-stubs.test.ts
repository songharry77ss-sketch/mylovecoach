/**
 * Cloudflare Worker 의 카드 그림 (2026-12-15 이전): satori 안의 harfbuzz 가 실행 중에 만드는 작은 wasm 은 Workers 에서 컴파일할 수 없어
 * 미리 컴파일한 껍데기(cloudflare/wasm-stubs.ts)로 바꿔 끼운다. 실제 카드를 그리면서 만들어지는 wasm 이 그 껍데기 하나뿐인지 확인한다 —
 * satori 를 올려 달라지면 여기서 실패한다(그대로 배포하면 Cloudflare 에서만 카드가 깨진다).
 */
import { VI_STUB_HEX } from '../../cloudflare/wasm-stubs';

jest.setTimeout(60_000);

it('카드를 그릴 때 실행 중에 만드는 wasm 은 미리 컴파일해 둔 껍데기뿐', async () => {
  const seen = new Set<string>();
  const Original = WebAssembly.Module;
  function Recording(bytes: BufferSource) {
    const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array((bytes as ArrayBufferView).buffer, (bytes as ArrayBufferView).byteOffset, (bytes as ArrayBufferView).byteLength);
    // 큰 것(satori 의 harfbuzz·yoga 본체)은 cloudflare/satori.ts 가 따로 다룬다
    if (view.byteLength < 4096) seen.add(Buffer.from(view).toString('hex'));
    return new Original(bytes);
  }
  Recording.prototype = Original.prototype;
  Object.setPrototypeOf(Recording, Original);
  (WebAssembly as { Module: unknown }).Module = Recording;
  try {
    // 바꿔 끼운 뒤에 불러와야 satori 가 처음 harfbuzz 를 준비하는 순간도 기록된다
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { renderCard } = require('../../api/_kkti-card') as typeof import('../../api/_kkti-card');
    for (const shape of ['og', 'story', 'square'] as const) {
      for (const lang of ['ko', 'en'] as const) expect((await renderCard(shape, null, null, lang)).length).toBeGreaterThan(1000);
    }
  } finally {
    (WebAssembly as { Module: unknown }).Module = Original;
  }
  expect([...seen]).toEqual([VI_STUB_HEX]);
});
