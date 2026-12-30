// 대본 검사기: node D:/lovecoach-100/check.mjs <파일.json> …
import { readFileSync } from 'node:fs';
const n = (s) => [...String(s ?? '')].length;
const MOODS = ['happy', 'curious', 'annoyed', 'shaken', 'shock', 'cool'];
const F=['jiwoo','harin','sera','yuna','seoyeon'];const M=['junho','doyun','taeo','minjae'];const WHO=[...F,...M];
const TONES=['casual','cold','angry','shocked','whisper','sad','crying','laughing','teasing','cute','nervous','sleepy','excited','serious','sweet'];
const BAD = /실화|100%|무조건|보장|교복|고등학|중학|초등|여고|남고|미성년|수능|급식|자살|죽어버|죽고 싶|섹|야스|모텔|호텔|스킨십|키스|가스라이팅해|ㅅㅂ|시발|씨발|병신|미친년|미친놈|김치녀|한남|맘충|된장|창녀|걸레|카카오톡|카톡앱|넷플릭스|당근마켓|에브리타임/;
export function problems(it, ids = new Set()) {
  const o = []; const say = (m) => o.push(`${it?.id ?? '?'}: ${m}`);
  if (!/^s-[a-z]{3,5}-\d{2}$/.test(it.id ?? '')) say('id 는 s-<주제>-<두 자리>');
  if (ids.has(it.id)) say('id 겹침'); ids.add(it.id);
  const lines = String(it.hook ?? '').split('\n');
  if (lines.length !== 2 || lines.some((l) => n(l) < 2 || n(l) > 11)) say(`hook 은 두 줄, 한 줄 2~11자 (지금 ${lines.map(n)})`);
  if (!Array.isArray(it.hookEm) || !it.hookEm.length || it.hookEm.some((w) => !lines.some((l) => l.includes(w)))) say('hookEm 은 hook 한 줄 안에 그대로 있는 말');
  if (n(it.hookSay) < 6 || n(it.hookSay) > 26) say(`hookSay 6~26자 (지금 ${n(it.hookSay)})`);
  if (!WHO.includes(it.hero)) say('hero 는 '+WHO.join('|'));
  if (!WHO.includes(it.partner) || it.partner===it.hero) say('partner 는 hero 와 다른 사람');
  if (!MOODS.includes(it.heroMood)) say(`heroMood 는 ${MOODS.join('|')}`);
  if (n(it.them) < 1 || n(it.them) > 9) say('them(대화방 이름) 1~9자');
  const L = Array.isArray(it.lines) ? it.lines : [];
  const msgs = L.filter((x) => x.from); const cuts = L.filter((x) => x.cut); const days = L.filter((x) => x.day);
  if (msgs.length < 5 || msgs.length > 10) say(`말풍선 5~10개 (지금 ${msgs.length})`);
  if (cuts.length < 1 || cuts.length > 2) say(`얼굴 장면(cut) 1~2개 (지금 ${cuts.length})`);
  if (days.length > 1) say('시간 이동(day)은 1개까지');
  if (!L[0]?.from && !L[0]?.day) say('첫 줄은 말풍선(또는 day)이어야 함 — 첫 장면이 이미 얼굴');
  if (!L.at(-1)?.twist) say('마지막 줄에 twist:true'); if (!L.at(-1)?.from) say('마지막 줄은 말풍선이어야 함 (반전)');
  if (L.filter((x) => x.twist).length !== 1) say('twist:true 는 딱 하나');
  for (const [i, x] of L.entries()) {
    if (x.from) {
      if (!['them', 'me'].includes(x.from)) say(`lines[${i}].from`);
      if (x.tone && !TONES.includes(x.tone)) say(`lines[${i}].tone 은 ${TONES.join('|')}`);
      if (n(x.text) < 1 || n(x.text) > 28) say(`lines[${i}] 말풍선 1~28자 (지금 ${n(x.text)}: ${x.text})`);
      if (/\n/.test(x.text)) say(`lines[${i}] 줄바꿈 빼기`);
    } else if (x.cut) {
      if (!['hero', 'them'].includes(x.cut)) say(`lines[${i}].cut 은 hero|them`);
      if (!MOODS.includes(x.mood)) say(`lines[${i}].mood`);
      const c = String(x.text ?? '').split('\n');
      if (c.length > 2 || c.some((l) => n(l) < 1 || n(l) > 12)) say(`lines[${i}] cut 자막은 두 줄까지, 한 줄 12자까지 (${x.text})`);
      if (i > 0 && L[i - 1].cut) say('cut 이 이어지면 안 됨');
    } else if (x.day) { if (n(x.day) > 12) say('day 12자까지'); } else say(`lines[${i}] 는 from|cut|day`);
  }
  const total = msgs.reduce((a, x) => a + n(x.text), 0);
  if (total < 45 || total > 150) say(`말풍선 글자 합 45~150 (지금 ${total})`);
  const ask = String(it.ask ?? '').split('\n');
  if (ask.length !== 2 || ask.some((l) => n(l) < 2 || n(l) > 13)) say(`ask 는 두 줄, 한 줄 2~13자 (지금 ${ask.map(n)})`);
  if (!Array.isArray(it.poll) || it.poll.length !== 2 || it.poll.some((p) => n(p) < 2 || n(p) > 14)) say('poll 은 2~14자 보기 2개');
  if (n(it.caption) < 40 || n(it.caption) > 420) say(`caption 40~420자 (지금 ${n(it.caption)})`);
  if (/#/.test(it.caption ?? '')) say('caption 에 해시태그 넣지 않기 (tags 에)');
  if (/앱스토어|구글플레이|연애코치/.test(it.caption ?? '')) say('caption 에 앱 이름 넣지 않기 (뒤에 자동으로 붙음)');
  if (!Array.isArray(it.tags) || it.tags.length < 3 || it.tags.length > 5 || it.tags.some((t) => !/^#[^\s#]{2,12}$/.test(t))) say('tags 는 #말 3~5개');
  if (!['mind', 'win'].includes(it.closing)) say('closing 은 mind|win');
  const all = JSON.stringify(it); const bad = all.match(BAD); if (bad) say(`쓰면 안 되는 말: ${bad[0]}`);
  if (/\p{Extended_Pictographic}/u.test([it.hook, it.hookSay, it.ask, ...cuts.map((c) => c.text)].join(''))) say('훅·질문·얼굴 자막에는 이모지 금지');
  return o;
}
if (process.argv[1]?.endsWith('check.mjs')) {
  const ids = new Set(); let bad = 0; let all = 0; const hooks = new Map();
  for (const f of process.argv.slice(2)) {
    const a = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    for (const it of a) { all++; const p = problems(it, ids); if (p.length) { bad++; p.forEach((x) => console.log('✖', x)); } const h = String(it.hook).replace(/\s/g, ''); if (hooks.has(h)) console.log('✖ 훅 겹침', it.id, hooks.get(h)); hooks.set(h, it.id); }
  }
  console.log(`${all}개 중 문제 ${bad}개`); process.exit(bad ? 1 : 0);
}
