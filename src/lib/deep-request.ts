/**
 * 속마음 결과서에 쓰는 자료를 모은다 (앱 전용) — 이 방의 코칭 기록·캡처·카톡 파일.
 * 무엇을 보고 쓰는지 화면이 먼저 보여 주고(deepMaterials), 만들 때 요청으로 싣는다(deepBody).
 */
import { DEEP_CHAT_MAX, DEEP_MAX_IMAGES, type DeepRequestInput } from '@/lib/ai-tasks';
import { crushToRequest, looksLikeChat, MAX_IMAGE_BASE64_LENGTH, userToRequest } from '@/lib/coach-schema';
import { encodeForModel } from '@/lib/images';
import type { ChatMessage, Crush, UserProfile } from '@/lib/types';
import { isVariationRequest, reportProfileKey } from '@/store/app-store';

/** 한 번에 싣는 코칭 기록 수 (서버 상한과 같다) */
const MAX_SESSIONS = 15;

type Session = NonNullable<DeepRequestInput['sessions']>[number];

export interface DeepMaterials {
  /** 코칭 기록 (오래된 순, 최근 15번) */
  sessions: Session[];
  /** 읽어 낸 캡처를 올린 메시지 (오래된 순, 최근 3장) */
  captures: ChatMessage[];
  /** 카톡 대화 파일을 넣었는지 */
  chat: boolean;
  /** 상한을 넘어 오래된 것을 뺐는지 — 화면이 「최근」을 붙여, 처음부터 다 읽는 것처럼 말하지 않는다 */
  trimmed: { sessions: boolean; captures: boolean };
  /** 상대가 거절했다고 코치가 읽은 대화. 거절 뒤에 글로만 이어 물은 답은 이것을 지우지 못하고, 새 대화를 읽어야 풀린다 */
  refused: boolean;
}

/** 이 방에 결과서가 볼 자료가 무엇이 있는지. 읽지 못한 캡처·실패한 요청은 자료가 아니다 */
export function deepMaterials(messages: readonly ChatMessage[], chat: Crush['chat']): DeepMaterials {
  const sessions: Session[] = [];
  const captures: ChatMessage[] = [];
  let request: ChatMessage | undefined;
  let again = false;
  let refused = false;
  for (const m of messages) {
    if (m.role === 'user') {
      // 「다른 답장 더 보기」는 같은 대화를 다시 본 것 — 새 기록으로 세지 않는다
      again = isVariationRequest(m);
      if (!again) request = m;
      continue;
    }
    const a = m.analysis;
    if (!a || a.readable === false) continue;
    if (a.refusal) refused = true;
    else if (!again && (request?.imageUri || looksLikeChat(request?.text))) refused = false;
    const chosenReply = m.selectedReplyIndex != null ? a.replies[m.selectedReplyIndex]?.text : undefined;
    if (again) {
      if (chosenReply && sessions.length) sessions[sessions.length - 1].chosenReply = chosenReply;
      continue;
    }
    const note = request?.text?.trim();
    sessions.push({
      at: m.createdAt,
      ...(note ? { note } : {}),
      summary: a.summary,
      insights: a.insights.slice(0, 5),
      signals: a.signals?.slice(0, 4) ?? [],
      ...(a.refusal ? { refusal: true } : {}),
      ...(chosenReply ? { chosenReply } : {}),
    });
    if (request?.imageUri) {
      // 같은 캡처로 다른 질문을 또 했으면 한 장으로 센다
      const same = captures.findIndex((c) => c.imageHash != null && c.imageHash === request?.imageHash);
      if (same >= 0) captures.splice(same, 1);
      captures.push(request);
    }
  }
  return {
    sessions: sessions.slice(-MAX_SESSIONS),
    captures: captures.slice(-DEEP_MAX_IMAGES),
    chat: chat != null,
    trimmed: { sessions: sessions.length > MAX_SESSIONS, captures: captures.length > DEEP_MAX_IMAGES },
    refused,
  };
}

/**
 * 값을 받지 않는 대화 — 상대가 거절했다고 코치나 지금 결과서가 읽었다.
 * 여기서 새로 쓰는 결과서는 처음부터 열어 저장하고, 화면은 값도 결제 버튼도 보이지 않는다
 */
export const deepUnpriced = (materials: Pick<DeepMaterials, 'refused'>, deep: Crush['deep']): boolean => materials.refused || deep?.data.refusal === true;

export const hasMaterials = (m: DeepMaterials) => m.sessions.length > 0 || m.chat;

/**
 * 가장 최근 캡처부터 담고, 합친 크기가 서버 한도를 넘으면 오래된 것을 뺀다.
 * 파일이 사라졌거나 못 읽는 캡처는 건너뛴다 — 그날 나온 말은 코칭 기록의 신호에 남아 있다
 */
async function encodeCaptures(captures: readonly ChatMessage[]): Promise<NonNullable<DeepRequestInput['images']>> {
  const images: NonNullable<DeepRequestInput['images']> = [];
  let size = 0;
  for (const m of [...captures].reverse()) {
    const image = await encodeForModel(m.imageUri ?? '', 0).catch(() => null);
    if (!image || size + image.base64.length > MAX_IMAGE_BASE64_LENGTH) continue;
    size += image.base64.length;
    images.unshift({ ...image, at: m.createdAt });
  }
  return images;
}

interface DeepSource {
  crush: Crush;
  user: UserProfile;
  kkti?: string;
  messages: readonly ChatMessage[];
}

/** 만들 때 보낸 상대·내 정보의 지문 — 고친 정보로 다시 만들 수 있게 결과서에 같이 저장한다 */
export const deepProfileKey = ({ crush, user, kkti }: Omit<DeepSource, 'messages'>): string => reportProfileKey({ crush: crushToRequest(crush), user: userToRequest(user, kkti) });

export async function deepBody({ crush, user, kkti, messages }: DeepSource, now = Date.now()): Promise<Omit<DeepRequestInput, 'mode'>> {
  const { sessions, captures } = deepMaterials(messages, crush.chat);
  return {
    crush: crushToRequest(crush),
    user: userToRequest(user, kkti),
    sessions,
    heatLog: crush.heatLog?.slice(-40) ?? [],
    images: await encodeCaptures(captures),
    // 최근 대화가 길면 뒤쪽(가장 최근)을 남긴다
    ...(crush.chat ? { chat: { summary: crush.chat.summary, recent: crush.chat.recent.slice(-DEEP_CHAT_MAX.recent) } } : {}),
    now,
    tz: -new Date(now).getTimezoneOffset(),
  };
}

/**
 * 저장된 결과서를 다시 만들 까닭 — 새 대화가 생겼거나(talk) 상대·내 정보를 고쳤거나(profile). 없으면 null:
 * 같은 자료로 다시 쓰면 비슷한 글에 결과서 1건만 쓰인다
 */
export function deepRefresh(deep: NonNullable<Crush['deep']>, source: DeepSource): 'talk' | 'profile' | null {
  if (deepMaterials(source.messages, source.crush.chat).sessions.some((s) => s.at > deep.at) || (source.crush.chat?.at ?? 0) > deep.at) return 'talk';
  return deep.key && deep.key !== deepProfileKey(source) ? 'profile' : null;
}
