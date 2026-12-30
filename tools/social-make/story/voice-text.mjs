// 목소리 글 만들기: node D:/lovecoach-100/voice-text.mjs <주제>  → voice/<주제>-f.txt · -m.txt 와 토막 목록(.json)
import { readFileSync, writeFileSync } from 'node:fs';
const F = ['jiwoo', 'harin', 'sera', 'yuna', 'seoyeon'];
const TAG = { casual: '', cold: '[coldly]', angry: '[angry]', shocked: '[shocked]', whisper: '[whispering]', sad: '[sad]', crying: '[crying]', laughing: '[laughing]', teasing: '[teasing]', cute: '[cute]', nervous: '[nervous]', sleepy: '[sleepy]', excited: '[excited]', serious: '[serious]', sweet: '[softly]' };
const MOOD = { happy: 'excited', curious: 'casual', annoyed: 'angry', shaken: 'nervous', shock: 'shocked', cool: 'teasing' };
const theme = process.argv[2];
const dir = 'D:/lovecoach-100';
const items = JSON.parse(readFileSync(`${dir}/scripts/${theme}.json`, 'utf8').replace(/^\uFEFF/, ''));
const out = { f: [], m: [] };
/** 읽을 수 있는 글로: ㅋㅋ·ㅠㅠ·이모지·물결은 빼고, 끝에 문장부호 */
export const speak = (s) => { let t = String(s).replace(/\n/g, ' ').replace(/[ㅋㅎㅠㅜ]{1,}/g, '').replace(/\p{Extended_Pictographic}️?/gu, '').replace(/[~^]+/g, '').replace(/\bOTT\b/g, '오티티').replace(/\.{2,}|…/g, ', ').replace(/\s+/g, ' ').trim().replace(/,$/, ''); if (!t) return ''; return /[.?!]$/.test(t) ? t : `${t}.`; };
const sex = (w) => (F.includes(w) ? 'f' : 'm');
for (const it of items) {
  const add = (who, key, text, tone) => { const t = speak(text); if (t) out[sex(who)].push({ id: it.id, key, text: t, tone: tone ?? 'casual' }); };
  add(it.hero, 'hook', it.hookSay, MOOD[it.heroMood]);
  it.lines.forEach((x, i) => { if (x.from) add(x.from === 'me' ? it.hero : it.partner, `l${i}`, x.text, x.tone); else if (x.cut) add(x.cut === 'them' ? it.partner : it.hero, `l${i}`, x.text, x.tone ?? MOOD[x.mood]); });
  const [a, b] = it.ask.split('\n'); add(it.hero, 'ask', `너라면, ${a}? 아니면 ${b}?`, 'casual');
}
for (const s of ['f', 'm']) {
  // 한 번에 2,400자 안쪽으로 나눈다
  let part = 1; let buf = []; let len = 0; const flush = () => { if (!buf.length) return; const f = `${dir}/voice/${theme}-${s}${part}`; writeFileSync(`${f}.json`, JSON.stringify(buf, null, 1)); const txt = buf.map((x) => `${TAG[x.tone] ? `${TAG[x.tone]} ` : ''}${x.text}`).join(' [long pause] '); writeFileSync(`${f}.txt`, txt); console.log(`${f}.txt  ${buf.length}토막 ${[...txt].length}자`); part++; buf = []; len = 0; };
  for (const x of out[s]) { const c = [...x.text].length + 28; if (len + c > 2300) flush(); buf.push(x); len += c; }
  flush();
}
