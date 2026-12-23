/**
 * 다시 온 사람에게 하던 이야기부터 (1.7.0) — 마지막 코칭 뒤 얼마쯤 지났으면 홈이 「답이 왔어요?」를 묻는다 (components/crush/return-card).
 * 보낸 답장의 결과는 상대가 답해야 알 수 있으므로, 다시 온 까닭은 대개 「답이 왔다」 아니면 「아직 안 왔다」 둘 중 하나다.
 */
import type { ChatMessage, Crush } from '@/lib/types';

const HOUR = 60 * 60 * 1000;
/** 이보다 이르면 아직 답을 기다리는 중이고, 이보다 늦으면 이미 지나간 이야기다 */
export const RETURN_FROM_MS = 2 * HOUR;
export const RETURN_UNTIL_MS = 14 * 24 * HOUR;

export interface ReturnVisit {
  crush: Crush;
  /** 마지막 코칭 (코치 메시지) */
  message: ChatMessage;
}

/** 지금 이어서 물어볼 마지막 코칭. 상대가 거절한 대화와 읽지 못한 캡처에는 묻지 않는다 */
export function returnVisit(crushes: readonly Crush[], messages: Record<string, ChatMessage[]>, now: number): ReturnVisit | null {
  let last: ReturnVisit | null = null;
  for (const crush of crushes) {
    for (const message of messages[crush.id] ?? []) {
      // 읽지 못한 캡처는 건너뛰고 그 앞의 코칭으로 본다
      if (message.analysis && message.analysis.readable !== false && (!last || message.createdAt > last.message.createdAt)) last = { crush, message };
    }
  }
  if (!last || last.message.analysis?.refusal) return null;
  const age = now - last.message.createdAt;
  return age >= RETURN_FROM_MS && age <= RETURN_UNTIL_MS ? last : null;
}
