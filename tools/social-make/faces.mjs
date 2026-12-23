// 얼굴 창고 — 릴스 첫 장면에 나오는 AI 가상 인물 토막 (samples/faces/*.mp4, 1080×1920 · 4.4초 · 소리 없음).
//   모두 Codex 그림 생성으로 만든 가상 인물이고, 정지 그림을 LivePortrait 로 눈·입·고개만 살짝 움직인 것이다. 실제 인물 사진은 없다.
//   앞 1.6초는 「받은 카톡을 보는 표정 → 바뀌는 표정」(첫 장면), 뒤는 이어지는 표정(끝 장면의 어두운 배경)이다.
//   입을 크게 벌린 과장된 표정은 넣지 않는다 (2026-12-23).
// 글마다 주인공 성별·기분에 맞는 얼굴을 고른다. 창고 항목에 face: '<id>' 를 쓰면 그 얼굴을 쓴다.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples', 'faces');

/** moods: happy(설렘·반가움) · curious(의아함) · annoyed(어이없음·서운함) · shaken(흔들림·걱정) · shock(아차) · cool(여유) */
export const FACES = [
  { id: 'junho-cafe', who: 'junho', sex: 'm', moods: ['curious', 'happy'], about: '남 · 해 질 녘 카페 — 의아해하다 씩 웃는다' },
  { id: 'doyun-cafe', who: 'doyun', sex: 'm', moods: ['happy', 'cool'], about: '남 · 밤 카페 — 읽다가 웃음이 커진다' },
  { id: 'taeo-night', who: 'taeo', sex: 'm', moods: ['annoyed', 'shaken'], about: '남 · 밤 방 — 어이없다는 듯 고개를 젓는다' },
  { id: 'jiwoo-bed', who: 'jiwoo', sex: 'f', moods: ['happy'], about: '여 · 침대 — 읽고 웃음이 번진다' },
  { id: 'harin-bed', who: 'harin', sex: 'f', moods: ['happy'], about: '여 · 침대(단발) — 입술 깨물며 좋아한다' },
  { id: 'jiwoo-date', who: 'jiwoo', sex: 'f', moods: ['happy', 'curious'], about: '여 · 화장대 — 웃음을 참는다' },
  { id: 'sera-bar', who: 'sera', sex: 'f', moods: ['cool', 'shaken'], about: '여 · 밤 바 — 눈을 들고 한쪽 눈썹을 올리며 씩' },
  { id: 'jiwoo-pout', who: 'jiwoo', sex: 'f', moods: ['annoyed'], about: '여 · 침대 — 입 내밀고 뾰로통' },
  { id: 'sera-home', who: 'sera', sex: 'f', moods: ['shaken', 'annoyed', 'curious'], about: '여 · 밤 거실 — 폰에서 눈을 들고 미간을 모은다' },
  { id: 'yuna-night', who: 'yuna', sex: 'f', moods: ['shaken'], about: '여 · 밤 창가 — 웃음기가 가신다' },
  { id: 'seoyeon-oops', who: 'seoyeon', sex: 'f', moods: ['shock'], about: '여 · 침대 — 아차, 눈이 커진다' },
  { id: 'couple-autumn', who: 'couple', sex: 'both', moods: ['happy'], to: 2.7, about: '커플 · 노을 강변 — 웃는 두 사람' },
];

const byId = new Map(FACES.map((f) => [f.id, f]));
export const faceFile = (id) => path.join(DIR, `${id}.mp4`);
/** 상대 프로필 자리에 쓰는 작은 얼굴 (가상 인물) */
export const avatarFile = (who) => path.join(DIR, 'avatar', `${who}.jpg`);
export function avatarUri(who) {
  const f = avatarFile(who);
  return existsSync(f) ? `data:image/jpeg;base64,${readFileSync(f).toString('base64')}` : null;
}

const textOf = (it) => [it.label, it.hook, it.relation, it.message, it.caption, ...(it.messages ?? []).map((m) => m.day ?? '')].join(' ');
const HE = /썸남|남친|남자친구|전남친|남사친|남편|오빠|짝남/;
const SHE = /썸녀|여친|여자친구|전여친|여사친|아내|누나|짝녀/;

/** 주인공(말풍선의 「나」) 성별. 상대 성별·대비형 이름·글 속 낱말로 짐작하고, 모르면 여자 */
export function heroSex(it) {
  if (it.myGender === 'male') return 'm';
  if (it.myGender === 'female') return 'f';
  if (it.format === 'app-reel' || it.gender) return (it.gender ?? 'female') === 'female' ? 'm' : 'f';
  const me = String(it.cast?.me ?? '');
  if (/여|언니|아내/.test(me)) return 'f';
  if (/남|오빠|형/.test(me)) return 'm';
  const s = textOf(it);
  const he = s.search(HE);
  const she = s.search(SHE);
  if (he < 0 && she < 0) return 'f';
  // 둘 다 나오면 먼저 나온 쪽이 상대
  return she < 0 || (he >= 0 && he < she) ? 'f' : 'm';
}

/** 글의 기분 — 첫 장면 표정을 고를 때 */
export function heroMood(it) {
  const s = textOf(it);
  const topics = it.topics ?? [];
  if (/잘못 보|단톡|실수|들킴|들켰|헉/.test(s)) return 'shock';
  if (topics.includes('재회·전 애인') || /전 애인|전남친|전여친|헤어/.test(s)) return 'shaken';
  if (/읽씹|안읽씹|단답|식은|식었|잠수|늦|미루|바쁘|바빠|답 없/.test(s)) return 'annoyed';
  if (it.end?.tone === 'red') return 'shaken';
  if (/왜|뭐지|갑자기|무슨 뜻|\?/.test(String(it.hook ?? ''))) return 'curious';
  return 'happy';
}

const hash = (s) => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.codePointAt(0)) >>> 0, 7);
const used = [];

/** 이 글에 쓸 얼굴 → { id, who, sex, clip }. avoid: 바로 앞에 쓴 사람들 (한 번에 여러 편 만들 때 같은 얼굴이 이어지지 않게) */
export function pickFace(it, { avoid = used.slice(-3) } = {}) {
  const out = (f) => ({ ...f, clip: faceFile(f.id) });
  if (it.face) {
    const f = byId.get(typeof it.face === 'string' ? it.face : it.face.id);
    if (!f) throw new Error(`얼굴 ${JSON.stringify(it.face)} 이 창고에 없어요 (${FACES.map((x) => x.id).join('·')})`);
    return out(f);
  }
  const sex = heroSex(it);
  const mood = heroMood(it);
  const pool = FACES.filter((f) => f.sex === sex);
  const couple = (it.topics ?? []).includes('꼴: 대비') && !it.cast;
  if (couple) return out(byId.get('couple-autumn'));
  const score = (f) => {
    const m = f.moods.indexOf(mood);
    return (m < 0 ? 4 : m) + (avoid.includes(f.who) ? 3 : 0) + (hash(`${it.id}|${f.id}`) % 100) / 200;
  };
  return out([...pool].sort((a, b) => score(a) - score(b))[0]);
}
/** 골랐다고 적어 둔다 — 다음 글이 같은 사람으로 이어지지 않게 */
export const markUsed = (face) => used.push(face.who);

/** 상대 프로필에 쓸 얼굴 — 주인공과 다른 성별, 글마다 고정 */
export function partnerFace(it, hero) {
  const want = hero.sex === 'both' ? null : hero.sex === 'm' ? 'f' : 'm';
  const people = [...new Set([...FACES, { who: 'minjae', sex: 'm' }].filter((f) => f.sex !== 'both' && f.who !== hero.who && (!want || f.sex === want)).map((f) => f.who))].filter((w) => existsSync(avatarFile(w)));
  if (!people.length) return null;
  return people[hash(`p|${it.id}`) % people.length];
}

/** 창고 항목의 face 칸 검사 */
export function faceProblems(it) {
  const out = [];
  const f = it.face;
  if (f === undefined) return out;
  const id = typeof f === 'string' ? f : f?.id;
  if (!byId.has(id)) out.push(`face 는 ${FACES.map((x) => x.id).join('·')} 중 하나`);
  const hook = typeof f === 'object' ? f?.hook : undefined;
  if (hook !== undefined && (typeof hook !== 'string' || !hook.trim() || hook.split('\n').length > 2 || hook.split('\n').some((l) => [...l].length > 15))) out.push('face.hook(첫 장면 자막)은 두 줄까지, 한 줄 15자까지');
  const partner = typeof f === 'object' ? f?.partner : undefined;
  if (partner !== undefined && !existsSync(avatarFile(partner))) out.push(`face.partner(상대 프로필 얼굴) ${partner} 가 없어요`);
  return out;
}
