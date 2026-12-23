/** 다시 온 사람에게 이어 묻기 (lib/return-visit) — 언제, 어느 코칭에 대해 「답이 왔어요?」를 묻는지 */
import { RETURN_FROM_MS, RETURN_UNTIL_MS, returnVisit } from '@/lib/return-visit';
import type { ChatMessage, CoachAnalysis, Crush } from '@/lib/types';

const NOW = 1_800_000_000_000;
const room = (id: string): Crush => ({ id, name: id, gender: 'other', relationship: 'talking', style: [], notes: '', createdAt: 1, updatedAt: 1 });
const answer = (patch: Partial<CoachAnalysis> = {}): CoachAnalysis => ({ summary: '좋은 신호예요.', temperature: 'warm', interestScore: 60, insights: [], replies: [], nextStep: '', warnings: [], ...patch });
const coached = (crushId: string, ago: number, patch: Partial<CoachAnalysis> = {}): ChatMessage => ({ id: `${crushId}-${ago}`, crushId, role: 'coach', createdAt: NOW - ago, analysis: answer(patch) });
const asked = (crushId: string, ago: number): ChatMessage => ({ id: `q-${crushId}-${ago}`, crushId, role: 'user', createdAt: NOW - ago, text: '뭐라고 답하지?' });

const visit = (messages: Record<string, ChatMessage[]>) => returnVisit(Object.keys(messages).map(room), messages, NOW);

describe('returnVisit', () => {
  it('마지막 코칭이 2시간~14일 전일 때만 묻는다', () => {
    expect(visit({ 민수: [coached('민수', RETURN_FROM_MS - 1)] })).toBeNull();
    expect(visit({ 민수: [coached('민수', RETURN_FROM_MS)] })?.crush.id).toBe('민수');
    expect(visit({ 민수: [coached('민수', RETURN_UNTIL_MS)] })?.crush.id).toBe('민수');
    expect(visit({ 민수: [coached('민수', RETURN_UNTIL_MS + 1)] })).toBeNull();
  });

  it('여러 방이면 가장 최근에 코칭받은 방 — 더 새로운 코칭이 아직 2시간이 안 됐으면 옛 방으로 돌아가 묻지 않는다', () => {
    expect(visit({ 민수: [coached('민수', 5 * RETURN_FROM_MS)], 지은: [coached('지은', 2 * RETURN_FROM_MS)] })?.crush.id).toBe('지은');
    expect(visit({ 민수: [coached('민수', 5 * RETURN_FROM_MS)], 지은: [coached('지은', 1000)] })).toBeNull();
  });

  it('답을 받지 못한 질문은 코칭으로 치지 않는다', () => {
    expect(visit({ 민수: [asked('민수', 5 * RETURN_FROM_MS)] })).toBeNull();
    expect(visit({})).toBeNull();
  });

  it('상대가 거절한 대화와 읽지 못한 캡처에는 묻지 않는다', () => {
    expect(visit({ 민수: [coached('민수', 3 * RETURN_FROM_MS, { refusal: true })] })).toBeNull();
    expect(visit({ 민수: [coached('민수', 3 * RETURN_FROM_MS, { readable: false })] })).toBeNull();
  });
});
