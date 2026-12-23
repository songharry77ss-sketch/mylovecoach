/**
 * 속마음 결과서 — 그 사람과의 대화를 한 번에 읽고 「지금 나를 어떻게 보는지 · 그렇게 본 근거 · 다음에 할 일」을 정리한 한 건짜리 결과물.
 * 앱과 서버가 같이 쓰므로 zod 만 쓰는 순수 TS 로 둔다 (요청·지시문은 ai-tasks).
 *
 * 먼저 다 만들어 두고 앞부분(headline·confidence·첫 근거)만 보여 준 뒤, 결제하면 그 자리에서 나머지를 연다 —
 * 「결제했는데 못 봤다」가 이런 상품 낮은 평점의 절반이라(시장 조사) 만들기와 결제를 떼어 놓았다.
 */
import { z } from 'zod';

import { scoreFromSignals } from './coach-schema';

const line = (what: string) => z.string().describe(what);

export const DeepEvidenceSchema = z.object({
  kind: z.enum(['good', 'bad']).describe('마음이 있다고 볼 근거면 good, 걱정되는 근거면 bad'),
  quote: line('대화에 실제로 나온 말이나 있었던 일 그대로 (40자 안쪽). 지어내지 말 것'),
  meaning: line('그 말이 이 사람에게 어떤 뜻인지 1~2문장'),
  weight: z.number().describe('1 = 흔한 예의일 수 있음, 2 = 뚜렷함, 3 = 아주 뚜렷함'),
});

export const DeepReportSchema = z.object({
  headline: line('한마디 결론. 30~45자 (예: 호감은 분명한데 먼저 다가오기를 망설이는 쪽이에요)'),
  confidence: z.enum(['low', 'mid', 'high']).describe('자료가 얼마나 충분한지. 캡처 한 장·짧은 대화면 low'),
  confidenceNote: line('무엇을 얼마나 보고 썼는지, 무엇이 더 있으면 정확해지는지 한 문장'),
  evidence: z.array(DeepEvidenceSchema).describe('근거 4~7개. 가장 뚜렷한 것부터. 반대 근거도 꼭 넣기'),
  feelings: line('지금 이 사람이 나를 어떻게 보고 있는지 3~4문장. 근거와 이어서'),
  innerVoice: line('이 사람이 속으로 할 법한 혼잣말 1~2문장. 1인칭, 이 사람 말투, 따옴표 없이'),
  warmsUp: z.array(z.string()).describe('이 사람 마음이 움직이는 순간 2~3개, 각 한 문장. 대화에서 보인 것으로'),
  coolsDown: z.array(z.string()).describe('하면 식는 것 2개, 각 한 문장'),
  stageNow: line('지금 두 사람 사이 한 문장'),
  stageNext: line('다음 단계로 가려면 무엇이 필요한지 한 문장'),
  messages: z
    .array(z.object({ when: line('언제 보낼지 (예: 오늘 저녁 7시 넘어서)'), text: line('그대로 보낼 수 있는 카톡 문장. 사용자의 말투·호칭 그대로'), why: line('왜 통하는지 한 구절') }))
    .describe('지금부터 차례로 보낼 말 3개'),
  donts: z.array(z.object({ dont: line('하지 말 것 한 구절'), instead: line('대신 할 것 한 구절') })).describe('하지 말 것 2개'),
  plan: z.array(z.object({ when: line('시기 (예: 1~3일째)'), action: line('할 일 한 문장') })).describe('앞으로 2주 계획 3~4단계'),
  ifSilent: line('답이 없거나 짧아지면 어떻게 할지 1~2문장. 언제 멈출지도'),
});
export type DeepReportOutput = z.infer<typeof DeepReportSchema>;

/** 화면이 쓰는 결과서 — 관심도 숫자는 모델이 짓지 않고 근거의 세기로 계산한다 (코칭과 같은 식) */
export interface DeepReport extends DeepReportOutput {
  score: number | null;
}

const clean = (list: readonly string[], max: number) => list.map((s) => s.trim()).filter(Boolean).slice(0, max);

export function normalizeDeepReport(r: DeepReportOutput): DeepReport {
  const evidence = r.evidence
    .filter((e) => e.quote.trim() && e.meaning.trim())
    .slice(0, 7)
    .map((e) => ({ ...e, weight: Math.min(3, Math.max(1, Math.round(e.weight) || 1)) }));
  return {
    ...r,
    headline: r.headline.trim(),
    evidence,
    warmsUp: clean(r.warmsUp, 3),
    coolsDown: clean(r.coolsDown, 3),
    messages: r.messages.filter((m) => m.text.trim()).slice(0, 4),
    donts: r.donts.filter((d) => d.dont.trim()).slice(0, 3),
    plan: r.plan.filter((p) => p.action.trim()).slice(0, 5),
    score: scoreFromSignals(evidence.map((e) => ({ kind: e.kind, quote: e.quote, why: e.meaning, weight: e.weight }))),
  };
}
