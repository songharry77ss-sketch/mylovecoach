/**
 * 검색 로봇(구글·네이버)이 읽을 HTML 을 웹 빌드 때 만든다. 서버 함수는 늘리지 않는다 — 전부 dist/ 정적 파일.
 *  - appVariants(expoHtml): Expo 가 만든 앱 화면(dist/index.html)을 주소별 머리말·본문으로 복제한다
 *      index.html       홈(/)과 그 밖의 앱 화면 — 제목·설명·canonical·JSON-LD·로봇용 본문
 *      kkti.html        /kkti — KKTI 테스트 제목·설명·16유형 링크 (vercel.json 이 /kkti 를 여기로 넘긴다)
 *      kkti-result.html /kkti/result — 사람마다 다른 결과라 noindex
 *    <div id="root"> 안의 본문은 JS 가 뜨면 React(createRoot)가 지우고 앱을 그린다. 사람·로봇 모두 같은 HTML 을 받는다.
 *  - staticPages(): /kkti/types, /kkti/type/<mbti> 16개, /guide · /guide/<slug> 상황별 가이드(tools/seo-guides.mjs), sitemap.xml
 *    + 세계판 /<언어>/ 랜딩과 /<언어>/guide/<slug> 가이드(tools/seo-global.mjs — 검색에는 /en/ 만 내보내고 한국어 홈과 hreflang 으로 묶음, 나머지는 noindex)
 * 주의: dist/kkti/index.html · dist/kkti/result/… 는 만들지 않는다 — 정적 파일이 rewrites 보다 먼저라
 *       카톡 미리보기(수집기 → api/kkti-card) 규칙이 죽는다. 유형 페이지는 dist/kkti/type/ 아래에만 둔다.
 * src/lib/kkti.ts 를 그대로 불러온다 (Node 22.18+ 는 타입만 지우고 .ts 를 바로 읽는다).
 */
import { KKTI_AXES, KKTI_QUESTIONS, KKTI_TYPES, cardUrl, computeKkti, matchReason } from '../src/lib/kkti.ts';
import { GLOBAL_PATHS, globalPages, hreflangLinks } from './seo-global.mjs';
import { GUIDES } from './seo-guides.mjs';

export const SITE = (process.env.SITE_URL || 'https://lovecoach.craving.win').replace(/\/+$/, '');
export const MARK = '<!-- mylovecoach:head -->';
const IOS_APP_ID = '6813404855';
const APP_STORE_URL = `https://apps.apple.com/kr/app/id${IOS_APP_ID}`;
const PLAY_URL = 'https://play.google.com/store/apps/details?id=app.mylovecoach.android';
// 2026-12-02 이름을 다시 「나만의 연애코치」로 (11-06~12-02 「센딧」) — src/constants/brand.ts 와 같게
const BRAND = '나만의 연애코치';
const BRAND_FULL = '나만의 연애코치 - AI 연애 상담·카톡 답장 추천';
/** 예전 이름으로 찾는 사람도 같은 앱으로 이어지게 (검색 엔진이 읽는 구조화 데이터의 다른 이름) */
const BRAND_ALIASES = ['My Love Coach', '나만의 연애 코치', '나만의연애코치', '연애코치', '센딧', 'Sendit'];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const e = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// ───────── KKTI 유형 → 주소 ─────────
/** 유형 코드(선빠폭직) → MBTI 글자(ESFJ). 축 순서 = MBTI 글자 순서 */
const mbtiOf = (code) => Array.from(code).map((ch, i) => (ch === KKTI_AXES[i].plus.letter ? KKTI_AXES[i].plus.mbti : KKTI_AXES[i].minus.mbti)).join('');
const slugOf = (code) => mbtiOf(code).toLowerCase();
const typePath = (code) => `/kkti/type/${slugOf(code)}`;
/** 유형마다 대표 답 코드 — 결과 카드 그림(og:image, 이미 있는 api/kkti-card)에 쓴다. 테스트의 answersFor 와 같은 방법 */
function encodedOf(code) {
  const letters = Array.from(code);
  const answers = KKTI_QUESTIONS.map((q) => {
    const i = KKTI_AXES.findIndex((a) => a.key === q.axis);
    const sign = letters[i] === KKTI_AXES[i].plus.letter ? 1 : -1;
    return q.options.findIndex((o) => o.score === sign * 2);
  });
  return computeKkti(answers).encoded;
}
const TYPES = Object.values(KKTI_TYPES);

// ───────── 머리말 ─────────
function headTags({ title, description, path, ogTitle = title, ogDescription = description, image = `${SITE}/og-2.png`, size = [1024, 500], robots, siteName = BRAND_FULL, extra = [] }) {
  const url = path == null ? null : `${SITE}${path}`;
  return [
    MARK,
    `<title>${e(title)}</title>`,
    `<meta name="description" content="${e(description)}">`,
    robots ? `<meta name="robots" content="${robots}">` : '',
    url ? `<link rel="canonical" href="${e(url)}">` : '',
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${e(siteName)}">`,
    '<meta property="og:locale" content="ko_KR">',
    `<meta property="og:title" content="${e(ogTitle)}">`,
    `<meta property="og:description" content="${e(ogDescription)}">`,
    url ? `<meta property="og:url" content="${e(url)}">` : '',
    `<meta property="og:image" content="${e(image)}">`,
    `<meta property="og:image:width" content="${size[0]}">`,
    `<meta property="og:image:height" content="${size[1]}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="theme-color" content="#3D63F5">',
    // 아이폰 사파리 앱 설치 배너 — 홈에만 있던 것을 가이드·KKTI 까지 모든 쪽에 (2026-12-23, 웹에서 앱으로 이어지는 길)
    `<meta name="apple-itunes-app" content="app-id=${IOS_APP_ID}">`,
    ...extra,
  ]
    .filter(Boolean)
    .join('\n');
}

// 소유 확인 메타 태그 (Vercel 환경 변수에 값만 넣는다. HTML 파일 방식이면 site/ 에 파일을 두면 되고 이건 비워 둔다)
const verifyTags = () =>
  [
    process.env.GOOGLE_SITE_VERIFICATION && `<meta name="google-site-verification" content="${e(process.env.GOOGLE_SITE_VERIFICATION)}">`,
    process.env.NAVER_SITE_VERIFICATION && `<meta name="naver-site-verification" content="${e(process.env.NAVER_SITE_VERIFICATION)}">`,
  ].filter(Boolean);

// 로봇용 본문 스타일 — JS 가 뜨기 전 잠깐 보이므로 인트로 배경색에 맞춘다
const SHELL_CSS = `<style>.seo{flex:1;overflow:auto;padding:40px 20px 64px;background:#F4F6FF;color:#191F28;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard","Noto Sans KR",sans-serif}.seo>*{max-width:560px;margin-left:auto;margin-right:auto}.seo h1{font-size:24px;line-height:1.35;margin-top:0}.seo h2{font-size:18px;margin-top:28px}.seo a{color:#2F4FE0;font-weight:600}.seo .cta a{display:inline-block;margin:4px 12px 4px 0}.seo-center{display:flex;flex-direction:column;justify-content:center;text-align:center;background:#F4F6FF}@media (prefers-color-scheme:dark){.seo,.seo-center{background:#0D1018;color:#F2F4F8}.seo a{color:#9DB4FF}}</style>`;

// sameAs: 검색엔진이 공식 인스타·스토어 페이지를 같은 회사 것으로 묶게 한다
const ORG = { '@type': 'Organization', '@id': `${SITE}/#org`, name: '크레이빙(CRAVING)', url: `${SITE}/`, email: 'contact@craving.win', logo: `${SITE}/icon.png`, sameAs: ['https://www.instagram.com/my.lovecoach/', APP_STORE_URL, PLAY_URL] };
const APP_DESC = '대화 캡처를 올리면 상대에게 딱 맞는 답장 3개와 호감 온도를 알려주는 AI 연애 코치';
const app = (os, url) => ({
  '@type': 'MobileApplication',
  name: BRAND_FULL,
  alternateName: BRAND_ALIASES,
  operatingSystem: os,
  applicationCategory: 'LifestyleApplication',
  inLanguage: 'ko',
  description: APP_DESC,
  image: `${SITE}/icon.png`,
  url,
  installUrl: url,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
  publisher: { '@id': `${SITE}/#org` },
});

const HOME = {
  head: () =>
    headTags({
      title: '나만의 연애코치 - 카톡 답장 추천·호감도 분석 AI 연애 상담',
      description: '나만의 연애코치는 고려대학교 심리학 연구진이 개발한 연애 특화 AI 코치. 카톡·인스타 DM 캡처 한 장이면 상대 속마음과 호감 온도를 읽고 보낼 답장 3개를 추천해요. 썸·소개팅·읽씹 고민부터 연애 연습, 카톡 연애 MBTI 테스트까지.',
      ogTitle: '나만의 연애코치 · 캡처 한 장이면 답장이 나와요',
      ogDescription: APP_DESC,
      path: '/',
      extra: [
        ...verifyTags(),
        // 영어 소개(/en/)와 서로 잇는다 — 같은 묶음이 /en/ 에도 들어간다
        ...hreflangLinks(),
        ld({
          '@context': 'https://schema.org',
          '@graph': [
            ORG,
            { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: BRAND_FULL, alternateName: BRAND_ALIASES, inLanguage: 'ko-KR', publisher: { '@id': `${SITE}/#org` } },
            app('iOS', APP_STORE_URL),
            app('Android', PLAY_URL),
          ],
        }),
        SHELL_CSS,
      ],
    }),
  body: () => `<main class="seo">
<h1>나만의 연애코치 · 카톡 캡처 한 장으로 받는 AI 연애 상담</h1>
<p>고려대학교 심리학 연구진이 개발한 연애 특화 AI 코치예요. 카톡·인스타 DM 캡처를 올리거나 지금 상황을 글로 적으면, 나만의 연애코치가 상대의 속마음과 호감 온도를 읽고 지금 보내기 좋은 답장 3개를 추천해요. 회원가입 없이 먼저 체험할 수 있어요.</p>
<p>App Store·Google Play에서 「나만의 연애코치」나 「연애코치」로 찾을 수 있어요. (11월에 잠시 쓰던 이름 「센딧」으로 찾아도 같은 앱이에요.)</p>
<h2>이런 고민에 써요</h2>
<ul>
<li><b><a href="/guide/ai-love-counseling">AI 연애 상담</a></b> — 썸·연애·다툼·재회·이별 고민을 캡처 한 장이나 상황 한 줄로</li>
<li><b><a href="/guide/reply-recommend">카톡 답장 추천</a></b> — 썸남·썸녀가 「뭐해?」라고 보냈을 때, 톤별 답장 3개를 바로 복사</li>
<li><b>호감도 분석</b> — 답장 속도·질문·이모티콘으로 상대 호감 온도를 숫자로</li>
<li><b>속마음 풀이</b> — 애매한 한마디에 숨은 <a href="/guide/his-mind">남자 속마음</a>·<a href="/guide/her-mind">여자 속마음</a> 해석</li>
<li><b>연애 연습</b> — AI 상대와 소개팅·썸 대화를 미리 연습</li>
<li><b><a href="/kkti">KKTI 연애 MBTI 테스트</a></b> — 카톡 습관 12문항으로 보는 16가지 연애 유형</li>
</ul>
<h2>상황별 연애 카톡 가이드</h2>
<ul>${GUIDES.map((g) => `<li><a href="/guide/${g.slug}">${e(g.h1)}</a></li>`).join('')}</ul>
<p class="cta"><a href="/start">웹에서 바로 써 보기</a><a href="${APP_STORE_URL}">App Store에서 받기</a><a href="${PLAY_URL}">Google Play에서 받기</a></p>
<p><a href="/support.html">고객지원·자주 묻는 질문</a> · <a href="/privacy.html">개인정보 처리방침</a> · <a href="/terms.html">이용약관</a></p>
</main>`,
};

const KKTI_TITLE = 'KKTI 연애 MBTI 테스트 · 카톡 습관으로 보는 진짜 연애 유형 (무료 1분)';
const KKTI_DESC = '선톡, 답장 속도, 이모지 습관 12문항으로 보는 카톡 연애 테스트. 16가지 연애 유형과 카톡 속 진짜 MBTI, 애니어그램, 나만의 연애 컬러, 친구와 궁합까지 1분이면 끝나요.';
const KKTI = {
  head: () =>
    headTags({
      title: KKTI_TITLE,
      description: KKTI_DESC,
      ogTitle: '카톡으로 보는 진짜 연애 MBTI · KKTI',
      path: '/kkti',
      siteName: 'KKTI',
      image: `${SITE}/api/kkti-card`,
      size: [1200, 630],
      extra: [
        ld({
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: 'KKTI 카톡 연애 MBTI 테스트',
          url: `${SITE}/kkti`,
          applicationCategory: 'EntertainmentApplication',
          operatingSystem: 'Web',
          inLanguage: 'ko',
          isAccessibleForFree: true,
          description: KKTI_DESC,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'KRW' },
          publisher: ORG,
        }),
        SHELL_CSS,
      ],
    }),
  // 공유 링크로 오는 사람이 가장 많은 입구라 짧게 — JS 가 뜨기 전 잠깐 보이는 로딩 문구처럼 가운데에 둔다.
  // 16유형 자세한 글은 /kkti/types · /kkti/type/<mbti> 정적 페이지가 맡는다
  body: () => `<main class="seo seo-center">
<h1>KKTI · 카톡으로 보는 진짜 연애 MBTI 테스트</h1>
<p>${e(KKTI_DESC)}</p>
<p><a href="/kkti/types">16가지 연애 유형 보기</a></p>
</main>`,
};

const RESULT = {
  head: () => headTags({ title: 'KKTI 결과 · 카톡으로 보는 진짜 연애 MBTI', description: KKTI_DESC, path: null, robots: 'noindex, follow', siteName: 'KKTI', extra: [SHELL_CSS] }),
  body: () => `<main class="seo"><h1>KKTI 결과</h1><p><a href="/kkti">나도 1분 테스트 하기</a> · <a href="/kkti/types">16유형 보기</a></p></main>`,
};

/** Expo 가 만든 앱 화면 HTML 하나 → 주소별 파일들 */
export function appVariants(expoHtml) {
  for (const anchor of ['</head>', '<div id="root"></div>', '<title>']) {
    if (!expoHtml.includes(anchor)) throw new Error(`dist/index.html 에 ${anchor} 가 없습니다 (Expo 웹 출력 형식이 바뀜)`);
  }
  if (expoHtml.includes(MARK)) throw new Error('dist/index.html 에 이미 머리말이 들어 있습니다 (expo export 를 다시 하세요)');
  const make = ({ head, body }) =>
    expoHtml
      .replace('<html lang="en">', '<html lang="ko">')
      .replace(/<title>[^<]*<\/title>\s*/, '')
      .replace('</head>', `${head()}\n</head>`)
      .replace(/<noscript>[\s\S]*?<\/noscript>/, '<noscript>자바스크립트를 켜면 나만의 연애코치를 바로 쓸 수 있어요.</noscript>')
      .replace('<div id="root"></div>', `<div id="root">${body()}</div>`);
  return { 'index.html': make(HOME), 'kkti.html': make(KKTI), 'kkti-result.html': make(RESULT) };
}

// ───────── 정적 페이지 (유형 16개 + 모아 보기) ─────────
const PAGE_CSS = `:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;background:#F4F6FF;color:#191F28;font:16px/1.7 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard","Noto Sans KR",sans-serif}main{max-width:640px;margin:0 auto;padding:32px 20px 72px}nav{font-size:14px;color:#6B7684}nav a,main a{color:#2F4FE0}h1{font-size:26px;line-height:1.35;margin:12px 0}h2{font-size:19px;margin-top:32px}.card{background:#fff;border-radius:20px;padding:18px 20px;margin:12px 0}.cta{display:block;text-align:center;background:linear-gradient(135deg,#5D86FF 0%,#3D63F5 50%,#7559F6 100%);box-shadow:0 10px 24px rgba(61,79,232,.28);color:#fff!important;text-decoration:none;font-weight:700;border-radius:16px;padding:16px;margin:28px 0}img{width:100%;height:auto;border-radius:16px}ul.grid{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}ul.grid a{display:block;background:#fff;border-radius:14px;padding:10px 12px;text-decoration:none}small{color:#6B7684}.on-phone,.phone .on-pc{display:none}.phone .on-phone{display:block}@media (prefers-color-scheme:dark){body{background:#0D1018;color:#F2F4F8}.card,ul.grid a{background:#161A24}nav,small{color:#AEB6C4}main a{color:#9DB4FF}}`;

const KKTI_FOOTER = `KKTI는 카톡 습관으로 보는 재미용 연애 유형 테스트예요. 공식 MBTI® 검사와는 관계가 없어요. · <a href="/">${BRAND}</a> · <a href="/privacy.html">개인정보 처리방침</a>`;
function page({ path, title, description, image, size = [1200, 630], jsonLd, main, siteName = 'KKTI', footer = KKTI_FOOTER, script = '' }) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headTags({ title, description, path, image, size, siteName }).replace(`${MARK}\n`, '')}
<link rel="icon" href="/favicon.ico">
${jsonLd.map(ld).join('\n')}
<style>${PAGE_CSS}</style>${script}
</head>
<body>
<main>
${main}
<p><small>${footer}</small></p>
</main>
</body>
</html>
`;
}

const crumbs = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
});
const typeLink = (t) => `<a href="${typePath(t.code)}">${mbtiOf(t.code)} ${t.emoji} ${e(t.name)}</a>`;

function typePage(t) {
  const mbti = mbtiOf(t.code);
  const best = KKTI_TYPES[t.bestMatch];
  const worst = KKTI_TYPES[t.worstMatch];
  const poles = Array.from(t.code).map((ch, i) => {
    const a = KKTI_AXES[i];
    const p = ch === a.plus.letter ? a.plus : a.minus;
    return `<li><b>${a.emoji} ${e(a.label)}</b>: ${e(p.label)} (${e(p.letter)} · ${p.mbti})</li>`;
  });
  const cta = `/kkti?utm_source=seo&utm_medium=kkti_type&utm_campaign=${mbti.toLowerCase()}`;
  return page({
    path: typePath(t.code),
    title: `${mbti} 연애 스타일 · 카톡 속 ${t.name} ${t.emoji} | KKTI 연애 MBTI`,
    description: `${mbti} ${t.name}(${t.code}) — ${t.oneLiner}. ${t.description}`,
    image: cardUrl(encodedOf(t.code), null, 'og', SITE),
    jsonLd: [crumbs([[BRAND, '/'], ['KKTI 연애 MBTI 테스트', '/kkti'], ['16가지 유형', '/kkti/types'], [`${mbti} ${t.name}`, typePath(t.code)]])],
    main: `<nav><a href="/kkti">KKTI 테스트</a> › <a href="/kkti/types">16가지 유형</a> › ${mbti}</nav>
<h1>${mbti} 연애 유형: ${t.emoji} ${e(t.name)} <small>(${e(t.code)})</small></h1>
<p><b>${e(t.oneLiner)}</b></p>
<p>${e(t.description)}</p>
<h2>${mbti} ${e(t.name)}의 카톡 습관</h2>
<ul>${poles.join('')}</ul>
<div class="card"><h2>연애할 때 장점</h2><ul>${t.strengths.map((s) => `<li>${e(s)}</li>`).join('')}</ul></div>
<div class="card"><h2>조심하면 좋은 점</h2><ul>${t.watchOut.map((s) => `<li>${e(s)}</li>`).join('')}</ul></div>
<h2>${mbti}와 잘 맞는 유형</h2>
<p>${typeLink(best)} — ${e(matchReason(t.code, best.code))}</p>
<h2>${mbti}와 안 맞는 유형</h2>
<p>${typeLink(worst)} — ${e(matchReason(t.code, worst.code))}</p>
<h2>연애 코치 한마디</h2>
<p>${e(t.coachTip)}</p>
<a class="cta" href="${cta}">나도 1분 카톡 연애 테스트 하기</a>
<h2>다른 연애 유형</h2>
<ul class="grid">${TYPES.filter((x) => x.code !== t.code).map((x) => `<li>${typeLink(x)}</li>`).join('')}</ul>`,
  });
}

function typesHub() {
  return page({
    path: '/kkti/types',
    title: '연애 MBTI 16유형 총정리 · 카톡 습관으로 보는 KKTI 연애 유형',
    description: '선톡·답장 속도·리액션·진도, 4가지 카톡 습관으로 나누는 16가지 연애 유형. ESFJ 직진 불도저부터 INTP 신비주의 읽씹러까지 유형별 특징과 궁합을 한눈에.',
    image: `${SITE}/api/kkti-card`,
    jsonLd: [
      crumbs([[BRAND, '/'], ['KKTI 연애 MBTI 테스트', '/kkti'], ['16가지 유형', '/kkti/types']]),
      { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: TYPES.map((t, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${typePath(t.code)}`, name: `${mbtiOf(t.code)} ${t.name}` })) },
    ],
    main: `<nav><a href="/kkti">KKTI 테스트</a> › 16가지 유형</nav>
<h1>연애 MBTI 16유형 총정리 · KKTI</h1>
<p>KKTI는 카톡 습관 4가지로 연애 유형을 나눠요. 글자 하나가 MBTI 글자 하나와 이어져요.</p>
<ul>${KKTI_AXES.map((a) => `<li><b>${a.emoji} ${e(a.label)}</b>: ${e(a.plus.letter)} ${e(a.plus.label)}(${a.plus.mbti}) / ${e(a.minus.letter)} ${e(a.minus.label)}(${a.minus.mbti})</li>`).join('')}</ul>
${TYPES.map((t) => `<div class="card"><h2>${typeLink(t)}</h2><p>${e(t.oneLiner)}</p></div>`).join('\n')}
<a class="cta" href="/kkti?utm_source=seo&utm_medium=kkti_types">내 유형 1분 만에 알아보기</a>`,
  });
}

// ───────── 상황별 연애 카톡 가이드 (tools/seo-guides.mjs) ─────────
const guidePath = (g) => `/guide/${g.slug}`;
const GUIDE_FOOTER = `답장 예시와 해석은 참고용이에요. 상대의 마음과 속도를 존중하는 대화를 응원해요. · <a href="/">${BRAND}</a> · <a href="/privacy.html">개인정보 처리방침</a>`;
/** 휴대폰이면 <html class="phone"> — api/_go.ts 의 goDevice 와 같은 기준이라, 여기서 휴대폰인 기기는 /go 가 꼭 스토어로 보낸다 */
const PHONE_JS = `<script>if(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent))document.documentElement.className="phone"</script>`;
/**
 * 가이드의 큰 버튼 — 휴대폰은 앱 받기(/go/seo-<글 이름>: 기기에 맞는 스토어로 보내고 누른 수를 센다, docs/PROMO_TRACKING.md),
 * 컴퓨터는 웹에서 바로 써 보기. 스크립트가 꺼져 있으면 컴퓨터 쪽이 보인다
 */
const guideCta = (label, web, code) => `<a class="cta on-pc" href="${e(web)}">${label}</a><a class="cta on-phone" href="/go/seo-${code}" rel="nofollow">앱에서 ${label}</a>`;
/** 큰 버튼 아래 작은 링크는 반대쪽 길 — 컴퓨터는 두 스토어, 휴대폰은 웹 */
const otherWay = (web) => `<p class="on-pc"><a href="${APP_STORE_URL}">App Store에서 받기</a> · <a href="${PLAY_URL}">Google Play에서 받기</a></p><p class="on-phone"><a href="${e(web)}">앱 없이 웹에서 써 보기</a></p>`;

function guidePage(g) {
  const web = `/start?q=${encodeURIComponent(g.q)}&utm_source=seo&utm_medium=guide&utm_campaign=${g.slug}`;
  return page({
    path: guidePath(g),
    title: `${g.title} | ${BRAND}`,
    description: g.description,
    image: `${SITE}/og-2.png`,
    size: [1024, 500],
    siteName: BRAND,
    footer: GUIDE_FOOTER,
    script: PHONE_JS,
    jsonLd: [
      crumbs([[BRAND, '/'], ['연애 카톡 가이드', '/guide'], [g.h1, guidePath(g)]]),
      { '@context': 'https://schema.org', '@type': 'Article', headline: g.h1, description: g.description, inLanguage: 'ko-KR', mainEntityOfPage: `${SITE}${guidePath(g)}`, image: `${SITE}/og-2.png`, author: ORG, publisher: ORG, ...(g.published ? { datePublished: g.published } : {}), ...(g.updated || g.published ? { dateModified: g.updated ?? g.published } : {}) },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: g.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    ],
    main: `<nav><a href="/">${BRAND}</a> › <a href="/guide">연애 카톡 가이드</a></nav>
<h1>${e(g.h1)}</h1>
<p>${e(g.intro)}</p>
<h2>먼저 이것부터 봐요</h2>
<ul>${g.read.map((r) => `<li>${e(r)}</li>`).join('')}</ul>
${(g.sections ?? []).map((s) => `<h2>${e(s.h)}</h2>\n${s.p.map((x) => `<p>${e(x)}</p>`).join('\n')}`).join('\n')}
<h2>이렇게 보내 보세요</h2>
${g.replies.map((r) => `<div class="card"><p><b>${e(r.tone)}</b></p><p>「${e(r.text)}」</p><p><small>${e(r.why)}</small></p></div>`).join('\n')}
<h2>이런 말은 피해요</h2>
<ul>${g.avoid.map((a) => `<li>${e(a)}</li>`).join('')}</ul>
${guideCta('내 상황에 맞는 답장 3가지 받기', web, g.slug)}
<p>캡처 한 장이나 상황 한 줄이면 나만의 연애코치가 호칭·말투를 살린 답장 3가지와 호감 온도를 알려 줘요.</p>
${otherWay(web)}
<h2>자주 묻는 질문</h2>
${g.faq.map((f) => `<h3>${e(f.q)}</h3><p>${e(f.a)}</p>`).join('\n')}
<h2>다른 상황 가이드</h2>
<ul>${GUIDES.filter((x) => x.slug !== g.slug).map((x) => `<li><a href="${guidePath(x)}">${e(x.h1)}</a></li>`).join('')}</ul>
<p><a href="/kkti">카톡 습관으로 보는 연애 유형 테스트(KKTI) 해 보기</a></p>`,
  });
}

function guidesHub() {
  const web = '/start?utm_source=seo&utm_medium=guide&utm_campaign=hub';
  return page({
    path: '/guide',
    title: `연애 카톡 가이드 · 읽씹·소개팅·고백·이별 상황별 답장 예시 | ${BRAND}`,
    description: '읽씹·선톡·소개팅 첫 카톡부터 고백 멘트, 서운함·사과·이별 카톡, 장거리·곰신 연락까지. 썸·연애 카톡 고민을 상황별로 정리하고 바로 쓸 수 있는 답장 예시를 모았어요.',
    image: `${SITE}/og-2.png`,
    size: [1024, 500],
    siteName: BRAND,
    footer: GUIDE_FOOTER,
    script: PHONE_JS,
    jsonLd: [
      crumbs([[BRAND, '/'], ['연애 카톡 가이드', '/guide']]),
      { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: GUIDES.map((g, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${guidePath(g)}`, name: g.h1 })) },
    ],
    main: `<nav><a href="/">${BRAND}</a> › 연애 카톡 가이드</nav>
<h1>연애 카톡 가이드 · 상황별 답장 예시</h1>
<p>썸·소개팅·짝사랑부터 연애 중 서운함·사과·이별까지, 카톡에서 가장 많이 막히는 순간을 골라 상황을 읽는 법과 바로 보낼 수 있는 답장 예시를 정리했어요.</p>
${GUIDES.map((g) => `<div class="card"><h2><a href="${guidePath(g)}">${e(g.h1)}</a></h2><p>${e(g.description)}</p></div>`).join('\n')}
${guideCta('내 상황 적고 답장 받기', web, 'hub')}
${otherWay(web)}`,
  });
}

// 날짜를 아는 페이지(새로 쓰거나 보강한 한국어 가이드)만 lastmod 를 붙인다 — 모르는 날짜를 지어 넣지 않는다
const LASTMOD = new Map(GUIDES.filter((g) => g.updated || g.published).map((g) => [guidePath(g), g.updated ?? g.published]));

function sitemap(paths) {
  const urls = paths.map((p) => `  <url><loc>${SITE}${p}</loc>${LASTMOD.has(p) ? `<lastmod>${LASTMOD.get(p)}</lastmod>` : ''}</url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** dist/ 아래 경로 → 내용 */
export function staticPages() {
  const files = { 'kkti/types/index.html': typesHub(), 'guide/index.html': guidesHub() };
  for (const g of GUIDES) files[`guide/${g.slug}/index.html`] = guidePage(g);
  for (const t of TYPES) files[`kkti/type/${slugOf(t.code)}/index.html`] = typePage(t);
  Object.assign(files, globalPages());
  files['sitemap.xml'] = sitemap(['/', '/kkti', '/kkti/types', ...TYPES.map((t) => typePath(t.code)), '/guide', ...GUIDES.map(guidePath), '/support.html', '/privacy.html', '/terms.html', ...GLOBAL_PATHS]);
  return files;
}
