// 번역 원본 묶음 만들기 (Codex 지시서용) — node tools/seo-i18n/en-source.mjs > docs/codex/tasks/seo-i18n-src-en.json
// 영어 랜딩 문구·가이드 화면 문구·가이드 글(첫 12편)을 한 JSON 으로 — 언어별 tools/seo-i18n/<언어>.json 과 같은 모양
import { GUIDE_UI_EN, LANDING_EN } from '../seo-global.mjs';
import { GUIDES_EN } from '../seo-guides-en.mjs';

const count = Number(process.argv[2] || 12);
process.stdout.write(`${JSON.stringify({ lang: 'en', landing: LANDING_EN, guideUi: GUIDE_UI_EN, guides: GUIDES_EN.slice(0, count) }, null, 2)}\n`);
