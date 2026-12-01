// 세계판 검색 페이지 번역 검사 — node tools/seo-i18n/check.mjs [언어 …] (없으면 폴더의 모든 <언어>.json)
// tools/seo-i18n/<언어>.json = { lang, landing, guideUi?, guides? } — 모양은 docs/codex/tasks/seo-i18n-src-en.json (영어 원본)과 같다.
// 랜딩만 있는 언어는 guideUi·guides 를 두지 않는다(영어 가이드로 잇는다). 가이드가 있으면 영어 첫 12편과 slug·짜임이 맞아야 한다.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const dir = new URL('./', import.meta.url);
const src = JSON.parse(readFileSync(new URL('../../docs/codex/tasks/seo-i18n-src-en.json', import.meta.url), 'utf8'));
const langs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(dir).filter((f) => /^[a-z]{2,3}(-[A-Za-z]{2,4})?\.json$/.test(f)).map((f) => f.slice(0, -5));

const str = (v) => typeof v === 'string' && v.trim().length > 0;
const blockTexts = (b) => (typeof b === 'string' ? [b] : b.ul || b.ol || b.ex.flatMap((x) => [x.tone, x.text, x.why]));
const guideTexts = (g) => [g.title, g.h1, g.description, ...g.intro, ...g.sections.flatMap((s) => [s.h, ...s.body.flatMap(blockTexts)]), ...g.faq.flatMap((f) => [f.q, f.a]), g.q];
const shape = (g) => g.sections.map((s) => s.body.map((b) => (typeof b === 'string' ? 's' : b.ul ? 'ul' : b.ol ? 'ol' : `ex${b.ex.length}`)).join(','));

let bad = 0;
for (const lang of langs) {
  const errs = [];
  const fail = (m) => errs.push(m);
  const file = new URL(`${lang}.json`, dir);
  if (!existsSync(file)) {
    console.log(`✗ ${lang}: tools/seo-i18n/${lang}.json 없음`);
    bad++;
    continue;
  }
  let d;
  try {
    d = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.log(`✗ ${lang}: JSON 아님 — ${err.message}`);
    bad++;
    continue;
  }
  if (d.lang !== lang) fail(`lang 이 「${d.lang}」 (파일 이름은 ${lang})`);
  if (!existsSync(new URL(`../../docs/store-listing/${lang}.json`, import.meta.url))) fail(`docs/store-listing/${lang}.json 없음 — 스토어 문구가 있는 언어만`);

  // 랜딩 문구 — 영어 원본과 같은 칸
  const L = d.landing ?? {};
  for (const k of ['htmlLang', 'ogLocale', 'label', 'h1', 'featuresH']) if (!str(L[k])) fail(`landing.${k} 빠짐`);
  if (!str(L.how?.h) || !Array.isArray(L.how?.steps) || L.how.steps.length !== 3 || !L.how.steps.every(str)) fail('landing.how = { h, steps[3] }');
  for (const k of ['play', 'ios', 'web']) if (!str(L.cta?.[k])) fail(`landing.cta.${k} 빠짐`);
  for (const k of ['alt', 'caption']) if (!str(L.shot?.[k])) fail(`landing.shot.${k} 빠짐`);
  for (const k of ['h', 'intro', 'all']) if (!str(L.guides?.[k])) fail(`landing.guides.${k} 빠짐`);
  for (const k of ['ai', 'privacy', 'terms', 'support']) if (!str(L.footer?.[k])) fail(`landing.footer.${k} 빠짐`);
  if (str(L.htmlLang) && !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(L.htmlLang)) fail(`landing.htmlLang 「${L.htmlLang}」`);
  if (str(L.ogLocale) && !/^[a-z]{2,3}_[A-Z]{2}$/.test(L.ogLocale)) fail(`landing.ogLocale 「${L.ogLocale}」 (예: ja_JP)`);
  if (str(L.h1) && L.h1.length > 90) fail(`landing.h1 ${L.h1.length}자 (90자 이하)`);

  if (d.guides !== undefined || d.guideUi !== undefined) {
    const U = d.guideUi ?? {};
    for (const k of Object.keys(src.guideUi)) if (!str(U[k])) fail(`guideUi.${k} 빠짐`);
    if (str(U.updated) && !U.updated.includes('{date}')) fail('guideUi.updated 에 {date} 자리가 없음');
    if (str(U.minRead) && !U.minRead.includes('{n}')) fail('guideUi.minRead 에 {n} 자리가 없음');
    if (str(U.dateLocale)) {
      try {
        new Intl.DateTimeFormat(U.dateLocale);
      } catch {
        fail(`guideUi.dateLocale 「${U.dateLocale}」`);
      }
    }
    if (str(U.hubTitle) && U.hubTitle.length > 70) fail(`guideUi.hubTitle ${U.hubTitle.length}자 (70자 이하)`);
    if (str(U.hubDescription) && (U.hubDescription.length < 40 || U.hubDescription.length > 200)) fail(`guideUi.hubDescription ${U.hubDescription.length}자 (40~200)`);

    const guides = Array.isArray(d.guides) ? d.guides : [];
    const want = src.guides.map((g) => g.slug);
    const got = guides.map((g) => g?.slug);
    if (JSON.stringify(got) !== JSON.stringify(want)) fail(`guides 의 slug 가 영어 원본과 같은 순서여야 함 — 지금 [${got.join(', ')}]`);
    const slugs = new Set(want);
    for (const g of guides) {
      const en = src.guides.find((x) => x.slug === g?.slug);
      if (!en) continue;
      const tag = `guides[${g.slug}]`;
      for (const k of ['title', 'h1', 'description', 'q']) if (!str(g[k])) fail(`${tag}.${k} 빠짐`);
      if (!Array.isArray(g.intro) || !g.intro.length || !g.intro.every(str)) fail(`${tag}.intro`);
      if (!Array.isArray(g.sections) || !Array.isArray(g.faq)) {
        fail(`${tag}: sections·faq 배열`);
        continue;
      }
      if (JSON.stringify(shape(g)) !== JSON.stringify(shape(en))) fail(`${tag}: 짜임이 영어와 다름 (sections 수·문단/목록/예시 순서·예시 수) — 영어 ${JSON.stringify(shape(en))} / 지금 ${JSON.stringify(shape(g))}`);
      if (g.faq.length !== en.faq.length || !g.faq.every((f) => str(f?.q) && str(f?.a))) fail(`${tag}: faq ${g.faq.length}개 (영어 ${en.faq.length}개, q·a 모두)`);
      for (const s of g.sections) {
        if (!str(s?.h)) fail(`${tag}: 소제목 빠짐`);
        for (const b of s?.body ?? []) {
          if (typeof b === 'string') continue;
          const list = b.ul || b.ol;
          if (list && !(Array.isArray(list) && list.every(str))) fail(`${tag}: 목록 칸`);
          if (b.ex && !b.ex.every((x) => str(x?.tone) && str(x?.text) && str(x?.why))) fail(`${tag}: 예시 칸(tone·text·why)`);
        }
      }
      if (str(g.title) && g.title.length > 70) fail(`${tag}.title ${g.title.length}자 (70자 이하)`);
      if (str(g.description) && (g.description.length < 40 || g.description.length > 200)) fail(`${tag}.description ${g.description.length}자 (40~200)`);
      if (str(g.q) && g.q.length > 200) fail(`${tag}.q ${g.q.length}자 (200자 이하)`);
      let text = '';
      try {
        text = guideTexts(g).join('\n');
      } catch {
        fail(`${tag}: 글 칸 모양이 이상함`);
      }
      if (/\d\s?[%％]|percent|por ?ciento|por ?cento|prozent|pour ?cent|persen/i.test(text)) fail(`${tag}: 퍼센트 수치 — 지어낸 수치 금지`);
      if (/https?:\/\//.test(text)) fail(`${tag}: 바깥 주소 금지`);
      if (/<[a-z/][^>]*>/i.test(text)) fail(`${tag}: HTML 태그 금지`);
      for (const [, href] of text.matchAll(/\]\(([^)]+)\)/g)) {
        const m = href.match(new RegExp(`^/${lang}/guide/([a-z0-9-]+)$`));
        if (!m || !slugs.has(m[1]) || m[1] === g.slug) fail(`${tag}: 링크 ${href} — /${lang}/guide/<다른 slug> 만`);
      }
      // 영어 원문을 그대로 둔 칸 (이름·짧은 말 말고 긴 문장)
      const enTexts = new Set(guideTexts(en).filter((t) => t.length > 40));
      for (const t of guideTexts(g)) if (enTexts.has(t)) fail(`${tag}: 번역 안 된 문장 — ${t.slice(0, 50)}`);
    }
  }
  if (errs.length) {
    bad++;
    console.log(`✗ ${lang}: ${errs.length}개\n${[...new Set(errs)].slice(0, 25).map((m) => `   - ${m}`).join('\n')}`);
  } else console.log(`✓ ${lang}${d.guides ? ` (랜딩 + 가이드 ${d.guides.length}편)` : ' (랜딩)'}`);
}
process.exit(bad ? 1 : 0);
