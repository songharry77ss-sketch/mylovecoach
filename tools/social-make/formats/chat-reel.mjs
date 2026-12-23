// 「카톡 재현 릴스」 — 받은 카톡을 보는 얼굴(AI 인물) + 훅 → 휴대폰 화면을 꽉 채운 대화(해설은 큰 자막) → 어두워진 얼굴 위 결론 + 큰 답장.
// 화면은 big-screen.mjs 가 그린다 (2026-12-23 「크고 꽉 찬 화면」 — 예전의 제목 + 작은 카톡 상자 + 하얀 판정 카드는 없앴다).
// 항목 모양 (bank.json):
// { id, format: 'chat-reel', hook: '썸남 답장이\n갑자기 단답이 됐다', hookEm: ['단답'], name: '민준',
//   messages: [{ from: 'them'|'me', text, time?, note?(해설 — 자막으로), hl? } | { day }] (day 가 둘 이상이면 「1개월 vs 2년」처럼 장을 나눈다),
//   cast?: { me, them } (대비형 이름), end: { title(두 줄), body?, reply? | ask? }, caption, audio?,
//   face?: '<얼굴 창고 id>' | { id, hook?(첫 장면 자막을 따로), partner?(상대 프로필 얼굴) } (없으면 성별·기분에 맞춰 고름 — faces.mjs) }
import { avatarUri, markUsed, partnerFace, pickFace } from '../faces.mjs';
import { renderShots, saveFrame } from '../stage.mjs';
import { chatShot, chatSounds, coverFrame, endShot, faceShot, planChat, planEnd } from './big-screen.mjs';

export const FACE_SECONDS = 1.45;
/** 이보다 길어지면 조금 빨리 넘긴다 (끝까지 보게) */
const TARGET_SECONDS = 19;

/** 첫 장면에 쓸 얼굴과 자막 */
export function introOf(it) {
  const face = pickFace(it);
  const own = typeof it.face === 'object' ? it.face : {};
  const hook = own.hook ?? it.hook;
  const em = (it.hookEm ?? []).filter((w) => hook.includes(w));
  // 노란 낱말이 없으면 둘째 줄을 노랗게
  const lines = hook.split('\n');
  return { face, hook: em.length || hook.includes('*') ? hook : [...lines.slice(0, -1), `*${lines.at(-1)}*`].join('\n'), em, partner: own.partner ?? partnerFace(it, face) };
}

/** 장면 순서와 시각 (그리지 않고 계산만) */
export function planChatReel(it) {
  let pace = 1;
  let chat = planChat(it.messages);
  let end = planEnd(it.end);
  const total = () => FACE_SECONDS + chat.seconds + end.seconds;
  if (total() > TARGET_SECONDS) {
    pace = Math.max(0.86, (TARGET_SECONDS - FACE_SECONDS) / (total() - FACE_SECONDS));
    chat = planChat(it.messages, { pace });
    end = planEnd(it.end, { pace });
  }
  return { pace, chat, end, seconds: total() };
}

export const chatOf = (it, partner) => ({
  name: it.name,
  title: it.cast?.them ?? it.name,
  names: it.cast ? { them: it.cast.them, me: it.cast.me } : { them: it.name },
  messages: it.messages,
  avatarSrc: partner ? avatarUri(partner) : null,
  avatar: it.avatar,
});

/** 장면마다의 소리 (초) — 인스타 음원 아래에 작게 깔린다 */
export function reelSounds(chatPlan, endPlan, chatAt) {
  const endAt = chatAt + chatPlan.seconds;
  const out = [{ at: chatAt, sfx: 'whoosh', volume: 0.5 }, ...chatSounds(chatPlan).map((c) => ({ ...c, at: c.at + chatAt }))];
  if (endPlan) {
    out.push({ at: endAt, sfx: 'whoosh', volume: 0.5 });
    for (const b of endPlan.beats) if (b.kind === 'reply' || b.kind === 'ask') out.push({ at: endAt + b.at + 0.12, sfx: 'pop' });
  }
  return out.map((c) => ({ ...c, at: Math.round(c.at * 1000) / 1000 }));
}

export async function makeChatReel(it, file, cover) {
  const { face, hook, em, partner } = introOf(it);
  const plan = planChatReel(it);
  const shots = [
    await faceShot({ face, hook, em, seconds: FACE_SECONDS }),
    await chatShot({ chat: chatOf(it, partner), plan: plan.chat, backdrop: face.clip }),
    await endShot({ face, plan: plan.end }),
  ];
  const seconds = await renderShots(shots, file);
  if (cover) await saveFrame(await coverFrame({ face, hook, em }), cover);
  markUsed(face);
  return { seconds, cues: reelSounds(plan.chat, plan.end, FACE_SECONDS), face: face.id };
}
