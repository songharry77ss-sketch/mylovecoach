import { useCallback, useEffect, useRef, useState } from 'react';

import { useAiBack } from '@/hooks/use-ai-back';
import { track } from '@/lib/analytics';
import { beginAiRequest } from '@/lib/ai-request-lifetime';
import { currentQuota } from '@/lib/billing/gate';
import { nextPreview, previewAvailable } from '@/lib/billing/preview';
import { dayKey } from '@/lib/billing/quota';
import { aiRouteOf, CoachError, requestCoaching, requireAiConsent } from '@/lib/coach-client';
import { crushToRequest, todayLabel, userToRequest } from '@/lib/coach-schema';
import { errorText } from '@/lib/format';
import { AI_LANG, L } from '@/lib/i18n';
import { encodeForModel, ImageReadError, type PickedImage } from '@/lib/images';
import type { EmojiPref, KktiSaved, Tone } from '@/lib/types';
import { analysisCacheKey, analyzedCaptureBefore, buildEarlierNotes, buildHistory, lastRequestAt, memoryAfterResult, quickHash, useAppStore, withoutMemory } from '@/store/app-store';
import { loadApiKey } from '@/store/storage';

export interface SendInput {
  crushId: string;
  image: PickedImage | null;
  text: string;
  tone: Tone;
  /** 답장에 이모지 넣기 (없으면 내 프로필 기본값) */
  emoji?: EmojiPref;
  /** 입력창에서 직접 고른 값인지 (프로필 기본값을 다시 골라도 true) */
  toneChosen?: boolean;
  emojiChosen?: boolean;
  /** 같은 캡처로 다른 답장을 요청하는 경우 */
  variationOf?: string;
}

/** preview: 무료를 다 써서 미리보기로 보냈다 (추천 답장과 관심도가 잠긴다 — lib/billing/preview) */
export type SendResult = 'sent' | 'blocked' | 'skipped' | 'preview';

/** 프롬프트에 넣을 KKTI 한 줄 (예: 선빠폭직 직진 불도저) */
export const kktiLabel = (k: KktiSaved | null | undefined) => (k ? `${k.code} ${k.name}`.slice(0, 40) : undefined);

/**
 * 코칭 요청 전체 플로우 (메시지 추가 → AI 분석 동의 → 이미지 인코딩 → API → 결과 반영).
 * 무료 횟수를 다 쓴 상태면 아무것도 보내지 않고 'blocked' 를 돌려줍니다 (화면에서 프리미엄 안내를 띄움).
 * 단 오늘 미리보기가 남았으면(하루 3번) 횟수를 깎지 않고 보내, 가장 좋은 것을 잠근 결과를 보여 준다 — 'preview'.
 * 캡처에서 대화를 읽지 못한 답(readable === false)은 횟수도 미리보기도 쓰지 않는다.
 */
export function useCoach() {
  const [sending, setSending] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  const aiBack = useAiBack();

  const send = useCallback(async (input: SendInput): Promise<SendResult> => {
    const state = useAppStore.getState();
    const crush = state.crushes[input.crushId];
    const user = state.user;
    if (!crush || !user) return 'skipped';
    const quota = currentQuota();
    const preview = previewAvailable();
    if (quota.remaining <= 0 && !preview) {
      track('coach_blocked', { reason: 'quota' });
      return 'blocked';
    }

    abortRef.current?.abort();
    const request = beginAiRequest(crush.id);
    const { controller } = request;
    abortRef.current = controller;
    const secret = Boolean(crush.secret);
    let coachMessageId: string | undefined;
    let locked = false;
    const userMessage = state.addMessage({
      crushId: crush.id,
      role: 'user',
      imageUri: input.variationOf ? undefined : (input.image?.uri ?? undefined),
      text: input.variationOf ? L('🔄 다른 답장 더 보기', '🔄 More replies') : input.text || undefined,
      tone: input.tone,
      emoji: input.emoji,
      toneChosen: input.toneChosen,
      emojiChosen: input.emojiChosen,
      // 실패 뒤 「다시 시도」가 같은 카드의 다른 답장을 다시 요청할 수 있게
      ...(input.variationOf ? { variationOf: input.variationOf } : {}),
    });
    // 「분석 중」 말풍선은 AI 분석 동의를 받은 뒤에 띄운다 — 동의 시트가 떠 있는 동안 분석이 시작된 것처럼 보이지 않게.
    // 동의 안 함이면 아무것도 보내지 않고 안내만 남긴다 (횟수도 그대로)
    try {
      const directApiKey = await loadApiKey();
      if (!request.active()) return 'skipped';
      await requireAiConsent('coach', directApiKey);
      request.confirmConsent(aiRouteOf(directApiKey)?.provider);
      if (!request.active()) return 'skipped';
      const coachMessage = state.addMessage({ crushId: crush.id, role: 'coach', pending: true });
      coachMessageId = coachMessage.id;
      setSending(true);
      const emoji = input.emoji ?? user.emoji ?? 'auto';
      // 이 채팅방의 지난 대화 — 최근 턴은 그대로, 더 앞선 턴은 사용자가 직접 쓴 말만 (앞에서 한 요청을 계속 기억하게)
      const past = (useAppStore.getState().messages[crush.id] ?? []).filter((m) => m.id !== userMessage.id && m.id !== coachMessage.id);
      const history = buildHistory(past);
      const earlierNotes = buildEarlierNotes(past);
      const image = input.image ? await encodeForModel(input.image.uri, input.image.width) : undefined;
      if (!request.active()) return 'skipped';
      // 캡처 지문을 남겨 둔다 — 같은 캡처를 질문·톤만 바꿔 다시 물어도 누적 온도는 처음 한 번만
      const imageHash = image ? quickHash(image.base64) : undefined;
      if (imageHash) useAppStore.getState().updateMessage(crush.id, userMessage.id, { imageHash });
      const noteParts = [input.text.trim()];
      if (input.variationOf) {
        // 누른 카드의 답장을 그대로 적어 보낸다 — 「직전 답장」이 누른 카드가 아닐 수도 있으므로
        const target = past.find((m) => m.id === input.variationOf)?.analysis;
        const before = (target?.replies ?? [])
          .map((r, i) => (r.text?.trim() ? L(`버전${i + 1} "${Array.from(r.text.trim()).slice(0, 200).join('')}"`, `Version ${i + 1} "${Array.from(r.text.trim()).slice(0, 200).join('')}"`) : ''))
          .filter(Boolean)
          .join(' ');
        noteParts.push(
          before
            ? L(`바꿀 답장(${before})과 겹치지 않는 다른 각도의 새로운 답장 3개를 제안해주세요.`, `Suggest 3 new replies from a different angle that don't overlap with these (${before}).`)
            : L('이전에 제안한 답장과는 다른 각도의 새로운 답장 3개를 제안해주세요.', 'Suggest 3 new replies from a different angle than the ones you suggested before.'),
        );
      }
      const text = noteParts.filter(Boolean).join(' ');

      // 같은 캡처·질문·톤을 다시 보내면 API 를 다시 부르지 않고 저장된 결과를 씁니다 (비용 절감).
      // 단 그 결과 뒤에 사용자가 새로 요청했으면(예: 「이모지 빼 줘」, 새 캡처) 쓰지 않는다 — 앞의 요청을 기억해서 다시 답해야 하므로
      const cacheKey = analysisCacheKey({ crushId: crush.id, tone: input.tone, text, imageBase64: image?.base64, variation: Boolean(input.variationOf), emoji, toneChosen: input.toneChosen, emojiChosen: input.emojiChosen });
      // 예전에 같은 요청이나 같은 캡처를 분석한 적이 있으면(재사용은 못 해도) 누적 온도는 다시 움직이지 않는다 — 같은 캡처를 두 번 세지 않게
      const seenBefore = Boolean(useAppStore.getState().analysisCache[cacheKey]) || (imageHash ? analyzedCaptureBefore(past, imageHash) : false);
      const cached = input.variationOf || secret ? null : useAppStore.getState().getCachedAnalysis(cacheKey, lastRequestAt(past));
      const latest = useAppStore.getState().crushes[crush.id] ?? crush;
      // 코치가 기억하는 이야기 — 상대 정보에 실려 간다(crushToRequest). 비밀 상담과 「다른 답장 더 보기」는 기억을 고치지 않는다
      const remember = !secret && !input.variationOf;
      const sentMemory = latest.memory?.facts;
      const answer =
        cached ??
        (await requestCoaching(
          {
            crush: crushToRequest(latest),
            user: userToRequest(user, kktiLabel(useAppStore.getState().kkti)),
            tone: input.tone,
            emoji,
            // 기본값을 다시 골랐어도 직접 선택한 요청이 앞 대화보다 우선한다.
            toneChosen: input.toneChosen === true,
            emojiChosen: input.emojiChosen === true,
            text: text || undefined,
            image,
            history,
            ...(earlierNotes.length ? { earlierNotes } : {}),
            ...(remember ? {} : { remember: false }),
            today: todayLabel(new Date(), AI_LANG),
          },
          { directApiKey, deviceId: secret ? undefined : useAppStore.getState().deviceId, signal: controller.signal },
        ));
      if (!request.active()) return 'skipped';
      if (!cached) aiBack();
      // 캡처를 올리지 않았으면 「캡처를 못 읽었다」는 답은 있을 수 없다 (모델이 잘못 적은 것)
      const analysis = image || answer.readable !== false ? answer : { ...answer, readable: true };
      // 읽지 못한 캡처 — 횟수·미리보기·온도·기억·재사용 사본을 모두 그대로 둔다. 같은 캡처라도 다시 올리면 새로 읽는다
      if (analysis.readable === false) {
        useAppStore.getState().updateMessage(crush.id, coachMessage.id, { analysis: withoutMemory(analysis), pending: false });
        track('capture_unreadable');
        return 'sent';
      }
      // 새 결과는 저장하고, 저장된 결과를 다시 쓴 경우도 시각을 새로 고친다 — 같은 요청을 연달아 보내도 계속 재사용되게
      if (!input.variationOf && !secret) useAppStore.getState().putCachedAnalysis(cacheKey, analysis);
      // 같은 요청을 다시 보내 저장된 답을 쓰면 그 답의 잠금도 그대로 — 이미 연 답은 다시 가리지 않고, 잠긴 답은 그때 보이던 만큼만 보인다
      const same = cached ? past.filter((m) => m.analysis?.summary === cached.summary) : [];
      const opened = same.some((m) => !m.preview);
      // 기다리는 사이에 가입·결제로 횟수가 생겼으면 미리보기가 아니라 보통 요청으로 센다
      locked = preview && !opened && currentQuota().remaining <= 0;
      if (locked) {
        // 결과를 그리기 전에 표시해 둔다 — 가려야 할 답장이 한순간이라도 보이지 않게
        useAppStore.getState().updateMessage(crush.id, coachMessage.id, { preview: same.at(-1)?.preview || nextPreview() });
        if (!cached) useAppStore.getState().markPreviewUsed(dayKey(Date.now()));
      } else if (!cached && currentQuota().kind !== 'premium') {
        // 실제로 AI 를 호출해 결과를 받은 경우에만 횟수를 차감한다 (오류·저장된 결과 재사용·무제한은 차감 없음)
        useAppStore.getState().consumeQuota();
      }
      // 누적 온도는 처음 분석한 대화에서만 움직인다 (같은 캡처 재사용·다시 분석·다른 답장 더 보기는 그대로)
      useAppStore.getState().completeAnalysis(crush.id, coachMessage.id, analysis, { applyHeat: !cached && !seenBefore && !input.variationOf, fromCapture: Boolean(image) });
      // 새로 받은 결과의 기억만 저장한다 — 저장해 둔 예전 결과를 다시 쓴 경우(cached)는 그때의 기억이라 지금 기억을 되돌릴 수 있다
      if (remember && !cached) {
        const now = useAppStore.getState().crushes[crush.id];
        const nextMemory = memoryAfterResult(sentMemory, now?.memory?.facts, analysis.memory, now?.memoryForgotten);
        if (nextMemory) useAppStore.getState().setCrushMemory(crush.id, nextMemory);
      }
      // 비밀 상담은 내용(결과 온도·톤·캡처 여부)을 이용 기록으로 보내지 않고 이용했다는 사실만 남긴다.
      // 결과 온도는 대화 내용에서 나온 값이라 「코칭 내용 저장」에 동의한 경우에만 싣는다 (기본 이용 기록에는 설정·흐름만)
      track(
        'coach_success',
        secret
          ? { secret: true }
          : {
              cached: Boolean(cached),
              hasImage: Boolean(image),
              tone: input.tone,
              variation: Boolean(input.variationOf),
              secret,
              emoji,
              ...(locked ? { preview: true } : {}),
            },
      );
    } catch (e) {
      if (!request.active()) return 'skipped';
      // 영어판인데 아직 한국어인 오류 글이면 영어 안내로 (errorText)
      const message = errorText(e, '알 수 없는 오류가 발생했어요.', 'Something went wrong. Please try again.');
      // 캡처를 읽지 못한 경우는 「캡처 다시 올리기」를 띄우도록 따로 표시한다 (원래 오류 문장 대신 안내 문장)
      const code = e instanceof CoachError ? e.code : e instanceof ImageReadError ? 'image' : 'server';
      if (coachMessageId) useAppStore.getState().updateMessage(crush.id, coachMessageId, { pending: false, error: message, text: code });
      else useAppStore.getState().addMessage({ crushId: crush.id, role: 'coach', pending: false, error: message, text: code });
      if (code === 'server' || code === 'rate_limit') useAppStore.getState().noteAiFailure();
      track('coach_error', secret ? { code, secret: true } : { code });
    } finally {
      request.finish();
      if (controller.signal.aborted && coachMessageId && useAppStore.getState().crushes[crush.id]) {
        useAppStore.getState().updateMessage(crush.id, coachMessageId, { pending: false, error: L('요청이 취소됐어요. 다시 시도해주세요.', 'Request canceled. Please try again.'), text: 'cancelled' });
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSending(false);
      }
    }
    return locked ? 'preview' : 'sent';
  }, [aiBack]);

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  return { send, sending, cancel };
}
