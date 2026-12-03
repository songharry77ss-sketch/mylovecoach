// 한국어 연애 카톡 가이드 검사 — node tools/seo-guides-ko-check.mjs
// tools/seo-guides.mjs 의 GUIDES(처음 16편 + seo-guides-ko-deep 보강 + seo-guides-ko-more-* 새 글)를 본다.
import { GUIDES } from './seo-guides.mjs';
import { GUIDES_KO_DEEP } from './seo-guides-ko-deep.mjs';
import { GUIDES_KO_MORE_1 } from './seo-guides-ko-more-1.mjs';
import { GUIDES_KO_MORE_2 } from './seo-guides-ko-more-2.mjs';
import { GUIDES_KO_MORE_3 } from './seo-guides-ko-more-3.mjs';

const NEW = new Set([...GUIDES_KO_MORE_1, ...GUIDES_KO_MORE_2, ...GUIDES_KO_MORE_3].map((g) => g.slug));
const str = (v) => typeof v === 'string' && v.trim().length > 0;
const texts = (g) => [g.keyword, g.title, g.h1, g.description, g.intro, ...g.read, ...(g.sections ?? []).flatMap((s) => [s.h, ...s.p]), ...g.replies.flatMap((r) => [r.tone, r.text, r.why]), ...g.avoid, ...g.faq.flatMap((f) => [f.q, f.a]), g.q];
// 지어낸 수치·연구 인용, 바깥 주소·HTML, 다른 앱·AI 이름 (메신저 카톡·카카오톡·인스타 DM 은 괜찮다)
const BANNED = [
  [/\d\s?[%％]|퍼센트|\d+\s?프로\b/, '퍼센트 수치'],
  [/연구에 따르면|연구 결과|통계에 따르면|조사에 따르면|설문(?:조사)?에 따르면|논문/, '연구·통계 인용'],
  [/https?:\/\/|www\./, '바깥 주소'],
  [/<[a-z/][^>]*>/i, 'HTML 태그'],
  [/틴더|tinder|위피|글램|정오의\s?데이트|아만다|범블|bumble|힌지|hinge|챗\s?gpt|chatgpt|제미나이|gemini|클로드|claude|센딧/i, '다른 앱·AI 이름'],
];

const errs = [];
const seen = new Set();
for (const g of GUIDES) {
  const tag = g?.slug ?? '(slug 없음)';
  const fail = (m) => errs.push(`${tag}: ${m}`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(g.slug ?? '')) fail('slug 는 영어 소문자·숫자·- 만');
  if (seen.has(g.slug)) fail('slug 중복');
  seen.add(g.slug);
  for (const k of ['keyword', 'title', 'h1', 'description', 'intro', 'q']) if (!str(g[k])) fail(`${k} 빠짐`);
  for (const k of ['read', 'replies', 'avoid', 'faq']) if (!Array.isArray(g[k])) fail(`${k} 배열 아님`);
  if (errs.some((x) => x.startsWith(`${tag}:`))) continue;
  if (g.title.length > 40) fail(`title ${g.title.length}자 (40자 이하 — 뒤에 「 | 나만의 연애코치」가 붙음)`);
  if (g.h1.length > 45) fail(`h1 ${g.h1.length}자 (45자 이하)`);
  if (g.description.length < 50 || g.description.length > 160) fail(`description ${g.description.length}자 (50~160)`);
  if (g.q.length > 200) fail(`q ${g.q.length}자 (200 이하)`);
  if (!g.read.every(str) || g.read.length < 3 || g.read.length > 6) fail(`read ${g.read.length}개 (3~6, 글자)`);
  if (!g.replies.every((r) => str(r?.tone) && str(r?.text) && str(r?.why))) fail('replies 칸(tone·text·why)');
  if (g.replies.some((r) => r.text?.length > 140)) fail('replies.text 140자 이하 (실제 카톡 한두 줄)');
  if (!g.avoid.every(str) || g.avoid.length < 3 || g.avoid.length > 6) fail(`avoid ${g.avoid.length}개 (3~6)`);
  if (!g.faq.every((f) => str(f?.q) && str(f?.a))) fail('faq 칸(q·a)');
  if (g.sections !== undefined) {
    if (!Array.isArray(g.sections) || g.sections.length < 2 || g.sections.length > 4) fail('sections 2~4개');
    else for (const s of g.sections) if (!str(s?.h) || !Array.isArray(s?.p) || s.p.length < 2 || s.p.length > 4 || !s.p.every(str)) fail(`sections 「${s?.h}」 = { h, p[2~4] }`);
  }
  if (NEW.has(g.slug)) {
    if (!g.published) fail('새 글은 published: \'2026-12-03\'');
    if (!g.sections) fail('새 글은 sections 필수');
    if (g.read.length < 4) fail('새 글 read 4개 이상');
    if (g.replies.length < 4) fail('새 글 replies 4개 이상');
    if (g.faq.length < 3) fail('새 글 faq 3개 이상');
  }
  if (GUIDES_KO_DEEP[g.slug] && NEW.has(g.slug)) fail('보강 문단은 처음 16편만');
  const all = texts(g).join('\n');
  for (const [re, why] of BANNED) if (re.test(all)) fail(`${why} — 「${all.match(re)[0]}」`);
  const len = all.replace(/\s/g, '').length;
  if (NEW.has(g.slug) && len < 1800) fail(`본문 ${len}자 (새 글은 공백 빼고 1800자 이상)`);
  if (GUIDES_KO_DEEP[g.slug] && len < 1500) fail(`본문 ${len}자 (보강 뒤 1500자 이상)`);
}
for (const slug of Object.keys(GUIDES_KO_DEEP)) if (!GUIDES.some((g) => g.slug === slug)) errs.push(`seo-guides-ko-deep: 없는 slug ${slug}`);
const titles = new Map();
for (const g of GUIDES) { if (titles.has(g.title)) errs.push(`${g.slug}: title 이 ${titles.get(g.title)} 와 같음`); titles.set(g.title, g.slug); }

if (errs.length) {
  console.log(`✗ ${errs.length}개\n${errs.map((m) => `  - ${m}`).join('\n')}`);
  process.exitCode = 1;
} else console.log(`✓ 한국어 가이드 ${GUIDES.length}편 (새 글 ${NEW.size}편, 보강 ${Object.keys(GUIDES_KO_DEEP).length}편)`);
