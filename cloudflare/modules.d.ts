// Cloudflare 빌드(wrangler)가 넘겨 주는 모듈 모양 — wrangler.jsonc 의 rules 와 짝
declare module '*.md' {
  const text: string;
  export default text;
}

declare module '*.wasm' {
  const wasm: WebAssembly.Module;
  export default wasm;
}
