/**
 * 잠긴 답에서 화면으로 넘겨도 되는 것만 꺼낸다 (1.7.0) — 그대로 보여 줄 앞부분과, 가린 낱말의 길이.
 * 가린 글은 여기서 끝난다: 화면 코드에는 글자로도, 화면 읽기 라벨로도 넘기지 않는다 (그리는 쪽은 components/coach/veil.tsx).
 */
import type { PreviewLock } from '@/lib/billing/preview';
import type { CoachAnalysis } from '@/lib/types';

/** 보여 줄 앞부분과 가린 낱말들의 길이(한글 글자 수로 어림, 1~VEIL_MAX) */
export interface Peek {
  show: string;
  hidden: number[];
}

/** 흐린 낱말 그림의 가장 긴 것 (assets/images/veil) */
export const VEIL_MAX = 7;
/** 가린 글이 아무리 길어도 이만큼만 그린다 (세 줄쯤) */
const HIDDEN_WORDS = 16;
/** 보여 주는 앞부분이 한 줄을 넘지 않게 (한글 글자 수) */
const SHOW_WIDTH = 13;
/** 한글·한자·가나처럼 폭이 넓은 글자. 나머지(영문·숫자)는 절반쯤 */
const WIDE = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/;
const CJK_RUN = 4;

const width = (text: string) => Array.from(text).reduce((sum, c) => sum + (c.length > 1 || WIDE.test(c) ? 1 : 0.55), 0);
const veiled = (words: readonly string[]) => words.slice(0, HIDDEN_WORDS).map((w) => Math.min(VEIL_MAX, Math.max(1, Math.round(width(w)))));

/** 띄어쓰기로 나눈다. 띄어 쓰지 않는 말(일본어·중국어)은 네 글자씩 끊는다 */
function wordsOf(text: string): { words: string[]; glue: string } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1 || width(words[0] ?? '') <= VEIL_MAX) return { words, glue: ' ' };
  const chars = Array.from(words[0]);
  return { words: Array.from({ length: Math.ceil(chars.length / CJK_RUN) }, (_, i) => chars.slice(i * CJK_RUN, (i + 1) * CJK_RUN).join('')), glue: '' };
}

/** 추천 답장 — 앞 두 어절만 보인다. 두 어절이 아주 짧으면(「아 맞다」) 하나 더, 절반 넘게는 보이지 않는다 */
export function peekReply(text: string): Peek {
  const { words, glue } = wordsOf(text);
  const show = (n: number) => words.slice(0, n).join(glue);
  let n = width(show(2)) < 4.5 ? 3 : 2;
  n = Math.min(n, Math.floor(words.length / 2));
  while (n > 1 && width(show(n)) > SHOW_WIDTH) n -= 1;
  return { show: show(n), hidden: veiled(words.slice(n)) };
}

/** 요약 — 첫 문장만 보인다. 문장이 하나뿐이면 가릴 것이 없다 */
export function peekSummary(text: string): Peek {
  const clean = text.trim();
  const end = /[.!?…]+(?=\s)|[。！？]+/.exec(clean);
  const cut = end ? end.index + end[0].length : clean.length;
  return { show: clean.slice(0, cut), hidden: hideAll(clean.slice(cut)).hidden };
}

/** 통째로 가린 글 — 낱말 길이만 남긴다 */
export const hideAll = (text: string): Peek => ({ show: '', hidden: veiled(wordsOf(text).words) });

/** 이 잠금이 실제로 가리는 것이 있는지 — 없으면(한 문장으로 끝난 답) 잠긴 모양으로 그리지 않는다 */
export function hidesAnything(analysis: Pick<CoachAnalysis, 'summary' | 'interestScore' | 'insights' | 'nextStep'>, lock: PreviewLock): boolean {
  if (lock.replies.length) return true;
  if (lock.score && (analysis.interestScore != null || peekSummary(analysis.summary).hidden.length > 0)) return true;
  return lock.advice && Boolean(analysis.nextStep.trim() || analysis.insights.length);
}
