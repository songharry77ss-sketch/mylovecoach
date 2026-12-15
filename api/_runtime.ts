/**
 * Cloudflare Workers 에서 돌 때만 채워지는 실행 환경 (2026-12-15 Vercel → Cloudflare 이전).
 *
 * Workers 에는 파일 시스템이 없어서 글꼴·이모지 그림·스토어 문서를 파일로 읽을 수 없다. 그래서 Worker 입구(cloudflare/worker.ts)가
 * 번들에 함께 실은 것을 여기 전역 칸에 넣고, 서버 코드는 이 칸이 있으면 그것을, 없으면(Vercel·로컬·테스트) 종전처럼 파일을 읽는다.
 * 이 파일은 Cloudflare 를 import 하지 않는다 — Vercel 빌드·jest 에 영향이 없다.
 */

export type CfFont = { name: string; data: ArrayBuffer; weight: 500 | 700; style: 'normal' };

export type CfRuntime = {
  /** 카드 그림용 Pretendard 글꼴 (Medium·Bold) — prepareCard() 뒤에 채워진다 */
  fonts: CfFont[];
  /** 이모지 → Twemoji SVG (api/_assets/emoji.json) — prepareCard() 뒤에 채워진다 */
  emoji: Record<string, string>;
  /** 스토어 등록 문구 (docs/STORE_LISTING.md) */
  storeListing: string;
  /** satori·resvg 의 WebAssembly 와 글꼴·이모지를 처음 한 번 준비한다 (카드를 그리기 전에 부른다) */
  prepareCard(): Promise<void>;
};

const KEY = Symbol.for('mylovecoach.cfRuntime');

export function setCfRuntime(runtime: CfRuntime | undefined): void {
  (globalThis as unknown as Record<symbol, unknown>)[KEY] = runtime;
}

/** Cloudflare 에서 돌 때만 값이 있다 */
export function cfRuntime(): CfRuntime | null {
  const value = (globalThis as unknown as Record<symbol, unknown>)[KEY];
  return value && typeof value === 'object' ? (value as CfRuntime) : null;
}
