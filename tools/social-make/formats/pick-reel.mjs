// 「너라면 몇 번?」 9초 릴스 — 받은 카톡을 보는 얼굴(AI 인물) + 훅 → 받은 카톡이 화면 가득 → 답장 보기 1~4번이 큰 말풍선으로 하나씩 → 넷이 다 보이는 화면 3초 넘게.
// 레퍼런스: 7초 고르기 쇼츠(조회 대비 댓글 비율 최상위), 밸런스 게임. 정답 없는 고르기라 댓글 장벽이 가장 낮다.
// 화면은 big-screen.mjs (2026-12-23 「크고 꽉 찬 화면」).
// 항목: { hook, hookEm?, name, avatar?, relation?, message, time?, options: [4개 이하], ask?(끝 질문, 한 줄), caption, face?(chat-reel 과 같음) }
import { markUsed } from '../faces.mjs';
import { renderShots, saveFrame } from '../stage.mjs';
import { chatOf, introOf } from './chat-reel.mjs';
import { chatShot, chatSounds, coverFrame, faceShot, pickShot, planChat, planPick } from './big-screen.mjs';

const FACE_SECONDS = 1.35;

export function planPickReel(it) {
  const chat = planChat([{ from: 'them', text: it.message, time: it.time }], { pace: 0.9, tail: 0 });
  const pick = planPick(it.options);
  return { chat, pick, seconds: FACE_SECONDS + chat.seconds + pick.seconds };
}

export async function makePickReel(it, file, cover) {
  const { face, hook, em, partner } = introOf(it);
  const plan = planPickReel(it);
  const base = chatOf({ ...it, messages: [{ from: 'them', text: it.message, time: it.time }] }, partner);
  const chat = { ...base, title: it.relation ? `${it.name} (${it.relation})` : it.name };
  const shots = [
    await faceShot({ face, hook, em, seconds: FACE_SECONDS }),
    await chatShot({ chat, plan: plan.chat, backdrop: face.clip }),
    await pickShot({ chat, message: it.message, options: it.options, plan: plan.pick, backdrop: face.clip, ...(it.ask ? { ask: it.ask } : {}), hold: it.time }),
  ];
  const seconds = await renderShots(shots, file);
  if (cover) await saveFrame(await coverFrame({ face, hook, em }), cover);
  markUsed(face);
  const pickAt = FACE_SECONDS + plan.chat.seconds;
  const cues = [
    { at: FACE_SECONDS, sfx: 'whoosh', volume: 0.5 },
    ...chatSounds(plan.chat).map((c) => ({ ...c, at: c.at + FACE_SECONDS })),
    ...plan.pick.steps.map((s) => ({ at: pickAt + s.at, sfx: 'pop' })),
    { at: pickAt + plan.pick.listAt, sfx: 'whoosh', volume: 0.5 },
  ];
  return { seconds, cues, face: face.id };
}
