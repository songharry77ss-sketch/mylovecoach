/**
 * Cloudflare 빌드에서 'satori' 대신 쓰는 판 (wrangler.jsonc alias). Workers 는 실행 중에 바이트에서 WebAssembly 를 만들 수 없어서
 * (기본 satori 는 그렇게 한다) 레이아웃(yoga) wasm 은 모듈로 싣고 standalone 판을 init 하며, 글자 모양(harfbuzz) wasm 과 harfbuzz 가
 * 실행 중에 만드는 작은 껍데기 wasm 은 미리 컴파일한 모듈로 바꿔 끼운다. 같은 satori 버전을 그대로 쓰므로 카드 모양은 Vercel 판과 같다.
 * 준비는 prepareSatori() 가 한 번 한다.
 *
 * satori 안의 Emscripten 로더(harfbuzz·yoga)는 Worker 환경이면 처음 불릴 때 self.location.href 를 읽는데, Workers 에는 location 이 없다.
 * wasm 은 모듈·내장 바이트로 넘어가 주소는 실제로 쓰이지 않는다 — 그래서 satori 를 불러오고 init 하는 동안만 빈 자리를 채웠다가 치운다
 * (계속 두면 다른 라이브러리가 브라우저로 착각할 수 있다). 불러오기를 늦추는 것도 같은 이유다(모듈을 읽는 순간 harfbuzz 가 시작된다).
 */
import layoutWasm from '../node_modules/satori/layout.wasm';
// tools/cf-assets.mjs 가 satori 안의 base64 에서 꺼내 둔 글자 모양(harfbuzz) wasm, 그리고 harfbuzz 가 실행 중에 만드는 껍데기 —
// wrangler 가 둘 다 미리 컴파일해 싣는다
import harfbuzzWasm from './.gen/harfbuzz.wasm';
import viStubWasm from './.gen/fn-vi.wasm';
import { VI_STUB_HEX } from './wasm-stubs';

type SatoriModule = typeof import('../node_modules/satori/dist/standalone.js');

let mod: SatoriModule | null = null;
let ready: Promise<void> | null = null;
let patched = false;

/**
 * Workers 는 바이트에서 wasm 을 컴파일하지 못한다. satori 가 품은 harfbuzz 를 바이트로 instantiate 하려 하면,
 * 같은 것을 미리 컴파일해 둔 모듈로 바꿔 끼운다. 넘겨받은 imports 가 그 모듈이 요구하는 것을 모두 갖췄을 때만 바꾼다
 * (다른 wasm 이면 원래대로 — 어차피 Workers 에서는 실패하는 호출이라 동작이 달라지는 경우가 없다).
 */
function patchInstantiate(): void {
  if (patched) return;
  patched = true;
  const original = WebAssembly.instantiate.bind(WebAssembly) as (source: unknown, imports?: WebAssembly.Imports) => Promise<unknown>;
  const needs = WebAssembly.Module.imports(harfbuzzWasm);
  const fits = (imports?: WebAssembly.Imports) =>
    !!imports && needs.every((need) => {
      const ns = imports[need.module] as Record<string, unknown> | undefined;
      return !!ns && need.name in ns;
    });
  (WebAssembly as { instantiate: unknown }).instantiate = (source: unknown, imports?: WebAssembly.Imports) => {
    if (!(source instanceof WebAssembly.Module) && fits(imports)) {
      return (original(harfbuzzWasm, imports) as Promise<WebAssembly.Instance>).then((instance) => ({ instance, module: harfbuzzWasm }));
    }
    return original(source, imports);
  };

  // harfbuzz 가 JS 콜백을 wasm 표에 넣을 때 쓰는 `new WebAssembly.Module(작은 바이트)` 도 미리 컴파일한 것으로 (바이트가 똑같을 때만)
  const OriginalModule = WebAssembly.Module;
  const stubLength = VI_STUB_HEX.length / 2;
  const hexOf = (bytes: unknown): string | null => {
    const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null;
    if (!view || view.byteLength !== stubLength) return null;
    return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
  };
  function PatchedModule(bytes: BufferSource) {
    if (hexOf(bytes) === VI_STUB_HEX) return viStubWasm;
    return new OriginalModule(bytes);
  }
  PatchedModule.prototype = OriginalModule.prototype;
  Object.setPrototypeOf(PatchedModule, OriginalModule);
  (WebAssembly as { Module: unknown }).Module = PatchedModule;
}

export function prepareSatori(): Promise<void> {
  ready ??= (async () => {
    patchInstantiate();
    const g = globalThis as { location?: unknown };
    const shim = g.location === undefined;
    if (shim) Object.defineProperty(globalThis, 'location', { value: { href: 'https://lovecoach.craving.win/' }, configurable: true });
    try {
      const loaded = await import('../node_modules/satori/dist/standalone.js');
      await loaded.init(layoutWasm);
      mod = loaded;
    } finally {
      if (shim) delete g.location;
    }
  })().catch((e) => {
    ready = null; // 다음 요청에서 다시 해 본다
    throw e;
  });
  return ready;
}

export default async function satori(...args: Parameters<SatoriModule['default']>): Promise<string> {
  await prepareSatori();
  return mod!.default(...args);
}
