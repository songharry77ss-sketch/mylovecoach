/**
 * Cloudflare 빌드에서 '@resvg/resvg-js'(네이티브) 대신 쓰는 판 (wrangler.jsonc alias). 같은 Resvg 사용법의 WebAssembly 판이다.
 * 준비는 prepareResvg() 가 한 번 한다.
 */
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import resvgWasm from '../node_modules/@resvg/resvg-wasm/index_bg.wasm';

let ready: Promise<void> | null = null;

export function prepareResvg(): Promise<void> {
  ready ??= initWasm(resvgWasm);
  return ready;
}

export { Resvg };
