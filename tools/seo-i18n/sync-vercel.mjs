// vercel.json 의 세계판 언어 묶음을 지금 언어 목록에 맞춘다 — node tools/seo-i18n/sync-vercel.mjs
// /:lang(<랜딩 언어>) · /:lang(<랜딩 언어>)/ → /:lang/index.html, /:lang(<가이드 언어>)/guide(/:slug) → …/index.html
// 언어(tools/seo-i18n/<언어>.json)를 더하거나 뺀 뒤 돌린다. tools/seo-global.test.mjs 가 맞는지 본다.
import { readFileSync, writeFileSync } from 'node:fs';

import { VERCEL_LANG_GROUPS } from '../seo-global.mjs';

const file = new URL('../../vercel.json', import.meta.url);
const raw = readFileSync(file, 'utf8');
const { landing, guide } = VERCEL_LANG_GROUPS;
const out = raw
  .replace(/"\/:lang\([^)]*\)"/g, `"/:lang(${landing})"`)
  .replace(/"\/:lang\([^)]*\)\/"/g, `"/:lang(${landing})/"`)
  .replace(/"\/(?:en|:lang\([^)]*\))\/guide"/g, `"/:lang(${guide})/guide"`)
  .replace(/"\/(?:en|:lang\([^)]*\))\/guide\/:slug"/g, `"/:lang(${guide})/guide/:slug"`)
  .replace(/"\/en\/guide\/index\.html"/g, '"/:lang/guide/index.html"')
  .replace(/"\/en\/guide\/:slug\/index\.html"/g, '"/:lang/guide/:slug/index.html"');
if (out !== raw) writeFileSync(file, out);
console.log(out === raw ? 'vercel.json 그대로' : `vercel.json 고침 — 랜딩 ${landing.split('|').length}개 · 가이드 ${guide.split('|').length}개 언어`);
