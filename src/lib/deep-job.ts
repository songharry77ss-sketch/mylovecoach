/**
 * 속마음 결과서 만들기 (앱 전용) — 30초쯤 걸려서, 화면을 떠나도 이어서 만들고 대화방 카드와 결과서 화면이 같은 진행을 본다.
 * 다 되면 바로 잠긴 채로 저장한다. 만드는 동안에는 돈도 횟수도 쓰지 않으므로, 실패하거나 앱이 꺼지면 다시 만들면 된다.
 */
import { create } from 'zustand';

import { kktiLabel } from '@/hooks/use-coach';
import { beginAiRequest } from '@/lib/ai-request-lifetime';
import { track } from '@/lib/analytics';
import { aiRouteOf, CoachError, requestAi, requireAiConsent } from '@/lib/coach-client';
import { deepBody, deepMaterials, deepProfileKey, deepUnpriced } from '@/lib/deep-request';
import { errorText } from '@/lib/format';
import { useAppStore } from '@/store/app-store';
import { loadApiKey } from '@/store/storage';

/** 만드는 중이면 startedAt, 실패했으면 error */
interface DeepJob {
  startedAt?: number;
  error?: string;
}

/** 상대마다의 진행 (저장하지 않는다). 만들고 있지 않으면 없음 */
export const useDeepJobs = create<Record<string, DeepJob | undefined>>(() => ({}));

const running = new Set<string>();

/**
 * 결과서를 만들어 저장한다. 저장했으면 true. 동의하지 않았거나 그 사이 상대를 지웠으면 조용히 false, 실패하면 까닭을 useDeepJobs 에 남긴다.
 * onAnswer 는 AI 가 답을 돌려준 순간 부른다 (hooks/use-ai-back)
 */
export async function makeDeepReport(crushId: string, onAnswer: () => void): Promise<boolean> {
  if (running.has(crushId)) return false;
  running.add(crushId);
  const set = (job: DeepJob | undefined) => useDeepJobs.setState({ [crushId]: job });
  set(undefined);
  const request = beginAiRequest(crushId);
  try {
    const directApiKey = await loadApiKey();
    await requireAiConsent('deep', directApiKey);
    request.confirmConsent(aiRouteOf(directApiKey)?.provider);
    const { crushes, messages, user, kkti } = useAppStore.getState();
    const crush = crushes[crushId];
    if (!request.active() || !crush || !user) return false;
    const startedAt = Date.now();
    set({ startedAt });
    const source = { crush, user, kkti: kktiLabel(kkti), messages: messages[crushId] ?? [] };
    const unpriced = deepUnpriced(deepMaterials(source.messages, crush.chat), crush.deep);
    const body = await deepBody(source, startedAt);
    track('deep_make', { captures: body.images?.length ?? 0, chat: Boolean(body.chat) });
    const report = await requestAi('deep', body, { directApiKey, signal: request.controller.signal });
    if (!request.active()) return false;
    onAnswer();
    useAppStore.getState().saveDeepReport(crushId, report, body.sessions?.length ?? 0, deepProfileKey(source), startedAt, unpriced);
    track('deep_ready', { sec: Math.round((Date.now() - startedAt) / 1000) });
    set(undefined);
    return true;
  } catch (e) {
    if (request.controller.signal.aborted) return false;
    const code = e instanceof CoachError ? e.code : 'server';
    // 너무 자주 만들어 막힌 것(rate_limit)은 AI 장애가 아니다 — 같은 와이파이의 다른 사람 몫까지 세므로, 여기서 이용권 판매를 멈추면 안 된다
    if (code === 'server') useAppStore.getState().noteAiFailure();
    track('deep_fail', { code });
    set({ error: errorText(e, '결과서를 만들지 못했어요.', "Couldn't make your report.") });
    return false;
  } finally {
    request.finish();
    running.delete(crushId);
    if (request.controller.signal.aborted) set(undefined);
  }
}
