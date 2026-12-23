/**
 * 잠긴 결과서에서 화면으로 넘겨도 되는 것만 꺼낸다 — 결론·확신·첫 근거는 그대로, 나머지는 개수와 낱말 길이만.
 * 가린 글은 여기서 끝난다: 화면 코드에는 글자로도, 화면 읽기 라벨로도 넘기지 않는다 (잠긴 답장의 lib/veil 과 같은 약속).
 */
import type { DeepEvidence, DeepReport } from '@/lib/deep-report';
import { hideAll, type Peek } from '@/lib/veil';

export interface DeepPreview {
  headline: string;
  confidence: DeepReport['confidence'];
  confidenceNote: string;
  /** 공짜로 보여 주는 첫 근거 */
  lead: DeepEvidence | null;
  evidence: number;
  /** 흐리게 그릴 그다음 근거 하나 */
  next: { who: DeepEvidence['who']; quote: Peek; meaning: Peek } | null;
  /** 관심도 숫자가 나왔는지 (숫자는 넘기지 않는다) */
  scored: boolean;
  feelings: Peek;
  missed: Peek;
  /** 보낼 말 — 흐린 말풍선 */
  messages: Peek[];
  changes: number;
  moments: number;
  donts: number;
  plan: number;
}

export function deepPreview(r: DeepReport): DeepPreview {
  const [lead = null, next] = r.evidence;
  return {
    headline: r.headline,
    confidence: r.confidence,
    confidenceNote: r.confidenceNote,
    lead,
    evidence: r.evidence.length,
    next: next ? { who: next.who, quote: hideAll(next.quote), meaning: hideAll(next.meaning) } : null,
    scored: r.score != null,
    feelings: hideAll(r.feelings),
    missed: hideAll(r.missed),
    messages: r.messages.map((m) => hideAll(m.text)),
    changes: r.changes.length,
    moments: r.warmsUp.length + r.coolsDown.length,
    donts: r.donts.length,
    plan: r.plan.length,
  };
}
