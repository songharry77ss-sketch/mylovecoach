/**
 * satori 안의 harfbuzz 가 실행 중에 만드는 작은 wasm 모듈 (Emscripten addFunction 이 JS 함수를 시그니처 'vi' 의 wasm 함수로 바꾸는 껍데기).
 * Workers 는 실행 중 컴파일을 막으므로 tools/cf-assets.mjs 가 이 바이트를 cloudflare/.gen/fn-vi.wasm 으로 써 두고,
 * wrangler 가 미리 컴파일해 싣는다(cloudflare/satori.ts 가 바꿔 끼운다).
 * satori 를 올려 바이트나 종류가 바뀌면 src/__tests__/cf-satori-stubs.test.ts 가 실패한다 — 그때 이 값을 고친다.
 */
export const VI_STUB_HEX = '0061736d01000000018700016081007f800002070101650166000007050101660000';
