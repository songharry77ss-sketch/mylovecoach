/**
 * 잠금 미리보기 — 무료를 다 쓴 뒤에도 막지 않고 답을 만들어 보여 주되, 가장 좋은 것(추천 답장·관심도 숫자와 근거)을 잠근다.
 *
 * 2026-11-28 처음 넣을 때는 하루 한 번, 1번(가장 좋은) 답장을 공짜로 주고 더 약한 2·3번을 가렸다.
 * 2026-12-23 진단: 막힌 화면 대부분에 방금 물은 답이 아예 없었고, 가린 답장을 누르는 사람도 드물었다.
 * 그래서 1.7.0 부터 ① 하루 세 번까지 ② 추천 답장과 관심도를 잠그고, 그날의 첫 미리보기만 맨 아래(가장 무난한) 답장 하나를 열어 둔다 —
 * 두 번째부터는 답장을 모두 잠근다(무료가 너무 늘면 막히는 순간이 사라진다) ③ 「다른 답장 더 보기」·실패 뒤 「다시 시도」도 미리보기로 받는다
 * ④ 한 번 연 답은 다시 가리지 않는다(메시지의 preview 표시를 지운다).
 * 앱(스토어 결제가 되는 곳)에서만 — 웹은 결제를 못 하고 비회원 가림(가입 유도)이 따로 있다.
 */
import { currentQuota, quotaEnforced } from '@/lib/billing/gate';
import { billingSupported } from '@/lib/billing/iap';
import { dayKey } from '@/lib/billing/quota';
import type { ChatMessage, CoachAnalysis } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

/** 하루 미리보기 횟수 — 코칭 1건 AI 값이 약 60원이라 끝없이 주지는 않는다 */
export const PREVIEWS_PER_DAY = 3;

/** 지금 막힌 요청을 미리보기로 보낼 수 있는지 — 무료를 다 썼고, 오늘 미리보기가 남았을 때 */
export function previewAvailable(now = Date.now()): boolean {
  if (!quotaEnforced || !billingSupported) return false;
  if (currentQuota(now).remaining > 0) return false;
  const s = useAppStore.getState();
  return s.previewDay !== dayKey(now) || s.previewCount < PREVIEWS_PER_DAY;
}

/** 지금 받는 미리보기를 메시지에 적을 표시 — 그날의 첫 번째면 true, 두 번째부터 'all' (세기 전에 부른다) */
export function nextPreview(now = Date.now()): true | 'all' {
  const s = useAppStore.getState();
  return s.previewDay === dayKey(now) && s.previewCount > 0 ? 'all' : true;
}

/** 미리보기 결과에서 가리는 것 */
export interface PreviewLock {
  /** 가리는 답장 번호 (0 부터) */
  replies: readonly number[];
  /** 관심도 숫자와 근거를 가리는지 */
  score: boolean;
  /** 다음 단계·포인트·주의할 점을 가리는지 — 가릴 답장이 없는 조언형 답에서만 */
  advice: boolean;
}

/**
 * 이 결과에서 무엇을 가릴지. 가릴 것이 없으면 null.
 * 상대가 거절했거나(멈추라는 조언을 돈 뒤에 숨기지 않는다) 캡처를 못 읽은 결과는 가리지 않는다.
 */
export function previewLock(analysis: Pick<CoachAnalysis, 'replies' | 'refusal' | 'readable'>, preview: ChatMessage['preview']): PreviewLock | null {
  if (!preview || analysis.refusal || analysis.readable === false) return null;
  const count = analysis.replies.length;
  const hidden = preview === 'all' ? count : Math.max(0, count - 1);
  return { replies: Array.from({ length: hidden }, (_, i) => i), score: true, advice: hidden === 0 };
}
