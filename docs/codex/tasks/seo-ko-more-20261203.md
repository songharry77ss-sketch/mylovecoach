# Codex 작업: 한국어 연애 카톡 가이드 늘리기·보강 (2026-12-03, 한국 검색 상위노출)

「나만의 연애코치」(카톡 캡처나 상황 한 줄을 넣으면 바로 보낼 답장 3개와 호감 온도를 알려 주는 AI 연애 코치 앱)의 한국어 검색 페이지 `/guide/<slug>` 를 늘리고 깊게 만든다.
지금 한국어 가이드는 16편(`tools/seo-guides.mjs`)이고 글이 짧다. 구글·네이버에서 20대가 실제로 치는 검색어로 새 글을 쓰고, 기존 글에는 깊은 설명 문단을 더한다.

## 먼저 읽기
- `tools/seo-guides.mjs` — 원칙(머리말)과 기존 16편. 칸: `slug, keyword, title, h1, description, intro, read[], replies[{tone,text,why}], avoid[], faq[{q,a}], q`. **말투·수준을 이 글들에 맞춘다**(설명은 다정한 「~해요」체, 예시 카톡은 실제 20대 반말).
- `tools/seo-pages.mjs` 의 `guidePage` — 화면 순서: intro → 「먼저 이것부터 봐요」(read) → **sections**(새 칸: `{ h, p[] }`, 소제목+문단) → 「이렇게 보내 보세요」(replies) → 「이런 말은 피해요」(avoid) → 앱 버튼 → FAQ.
- `docs/STORE_LISTING.md` — 앱 기능은 여기 있는 것만 말한다.

## 작업 종류 (지시문에 적힌 하나만)

### A. 새 글 (묶음 1·2·3) — `tools/seo-guides-ko-more-<n>.mjs` 의 `GUIDES_KO_MORE_<n>` 배열만 채운다
- 아래 「쓸 글」 목록에서 **그 묶음의 글만**, 적힌 slug 그대로, 적힌 순서로.
- 칸: 기존 글과 같고 + `published: '2026-12-03'` + `sections`(2~3개, 각 `{ h: '소제목', p: ['문단', '문단'(, '문단')] }`).
- 분량: read 4~5개, sections 2~3개(각 문단 2~3개, 문단 하나는 두세 문장), replies 4~5개, avoid 3~5개, faq 3~4개. 공백 빼고 1800자 이상.
- `title`: 40자 이하, 검색어를 앞쪽에(예: 「소개팅 첫 카톡 예시 · 주선 후 첫 연락 언제, 뭐라고?」). `h1`: 45자 이하 질문형. `description`: 50~160자, 검색 결과에 보일 한두 문장.
- `keyword`: 노리는 검색어 1~2개.
- `sections` 는 그 상황을 깊게 — 상황별로 갈라 보기(예: 아직 안 친한 사이 / 몇 번 만난 사이), 상대 입장에서 보기, 흔한 실수와 바로잡는 법, 다음 단계. read·replies 와 같은 말을 되풀이하지 않는다.
- `replies.text` 는 실제 카톡 한두 줄(140자 이하) — 「ㅋㅋ」「ㅎㅎ」, 이모지 조금, 호칭·말투 자연스럽게. `tone` 은 짧은 꼬리표(자연스럽게·유머러스·진심으로·약속 잡기 등). `why` 는 왜 통하는지 한 문장.
- `q`: 웹 앱 입력칸에 미리 채울 그 상황의 1인칭 한두 문장(200자 이하).

### B. 기존 16편 보강 — `tools/seo-guides-ko-deep.mjs` 의 `GUIDES_KO_DEEP` 객체만 채운다
- 기존 16편 **모두**: `'<slug>': [ { h, p: [..] }, { h, p: [..] } (, 세 번째) ]`. 원래 글(`seo-guides.mjs`)은 고치지 않는다.
- 각 글 sections 2~3개, 문단 2~3개씩. 원래 read·replies·faq 와 겹치지 않는 새 내용(상황별로 갈라 보기, 상대 입장, 흔한 실수, 다음 단계). 보강 뒤 그 글 전체가 공백 빼고 1500자 이상.

## 쓸 글 (slug — 노리는 검색어)

**묶음 1 — 소개팅·썸·고백**
1. `sogaeting-first-kakao` — 소개팅 첫 카톡, 소개팅 첫 연락 (주선 받고 첫 인사·약속 잡기)
2. `sogaeting-topics` — 소개팅 대화 주제, 소개팅 질문 (카톡으로·만나서)
3. `sogaeting-decline` — 소개팅 거절 카톡, 애프터 거절 문자 (정중하게 거절하기 + 거절을 받았을 때 답하기)
4. `confession-kakao` — 카톡 고백 멘트, 고백 문자 (카톡 고백이 괜찮은 때·만나서 말하기로 잇는 법)
5. `confession-reject` — 고백 거절하는 법, 고백 거절 문자 (상처 덜 주게, 친구로 남고 싶을 때·아닐 때)
6. `end-sseom` — 썸 끝내는 법, 썸 정리 카톡
7. `crush-first-text` — 짝사랑 선톡, 짝사랑 카톡 시작하는 법
8. `sseom-topics` — 썸 카톡 주제, 썸남·썸녀 대화 주제
9. `date-ask` — 데이트 신청 카톡, 약속 잡는 카톡

**묶음 2 — 연애 중**
10. `contact-less` — 남자친구 연락 줄었을 때, 연락 문제로 대화하는 법
11. `tell-hurt-feelings` — 서운한 거 말하는 법, 서운함 카톡
12. `apology-message` — 여자친구 사과 카톡, 연인 사과 문자 (내가 잘못했을 때 — 기존 `make-up-after-fight` 화해와 겹치지 않게 「사과문 자체」에 집중)
13. `breakup-message` — 이별 통보 카톡, 헤어지자는 말 하는 법 (만나서 말하는 게 나은 경우 포함, 존중하는 마무리)
14. `ex-contacted` — 전 애인에게 연락 왔을 때 답장, 전남친·전여친 연락 (받는 쪽 — 기존 `reunion-message` 는 보내는 쪽)
15. `jealousy-talk` — 질투 날 때 말하는 법, 연인 이성친구 문제 대화
16. `long-distance` — 장거리 연애 연락, 장거리 커플 카톡
17. `military-gomsin` — 군대 남자친구 연락·편지(곰신), 군인 남친 전화 못 받을 때
18. `tf-kakao` — T 남친 F 여친 카톡, 공감 답장하는 법 (MBTI 는 재미로, 사람을 단정하지 않게)

**묶음 3 — 카톡 해석·기념일**
19. `kk-meaning` — 카톡 ㅋㅋ 의미, ㅋ 개수 심리
20. `emoticon-meaning` — 카톡 이모티콘 의미, 썸 하트 이모티콘
21. `eojang-signs` — 어장관리 특징, 썸인지 어장인지 구별하는 법 (상대를 몰아붙이지 않고 내 마음 지키기)
22. `compliment-reply` — 칭찬 답장, 「예쁘다」「잘생겼다」는 말에 답장
23. `good-night-text` — 잘자 카톡, 굿밤 인사 썸
24. `birthday-message` — 생일 축하 카톡, 썸남·애인 생일 메시지
25. `anniversary-message` — 100일 편지, 기념일 카톡 문구
26. `dating-app-first` — 데이팅앱 첫 메시지, 소개팅 앱 첫 인사 (특정 앱 이름 쓰지 않기)
27. `drunk-text` — 술 먹고 연락하는 심리, 취중 카톡 답장

## 지켜야 할 것 (모든 작업)
- **지어낸 숫자·통계·연구·설문·후기 금지**(「~%」「연구에 따르면」 등). 앱 기능은 스토어 문구에 있는 것만.
- **건강한 연애**: 상대를 조종하는 기술(밀당 공식·떠보기·질투 유발·어장 치기) 권하지 않기. 거절·무응답을 존중하는 문장을 꼭 넣는다(「싫다는 답이면 그대로 존중해요」 같은). 이별·거절 글은 안전과 존중을 먼저.
- 다른 앱·AI·브랜드 이름(데이팅 앱 이름, ChatGPT 등)을 쓰지 않는다. 메신저 「카톡·카카오톡·인스타 DM」은 괜찮다.
- 바깥 주소·HTML·마크다운을 쓰지 않는다(글자만).
- 기존 16편(read-no-reply, sogaeting-after, mwohae-reply, crush-signals, before-confession, blunt-reply, keep-conversation, slow-reply, ai-love-counseling, his-mind, her-mind, reunion-message, make-up-after-fight, couple-slump, reply-recommend, christmas-kakao)과 같은 제목·같은 내용을 쓰지 않는다.
- 남자/여자를 단정하는 고정관념(「남자는 다 ~」)을 피하고, 「그런 경우가 많아요」처럼 말한다.

## 확인
- `node tools/seo-guides-ko-check.mjs` 가 ✓ 가 될 때까지 고친다. `npx eslint <고친 파일> --max-warnings=0` 도.
- 다른 파일은 고치지 않는다.
- 마지막 답에는 만든 글 slug 목록(또는 보강한 slug 수)과 검사 결과만 짧게.
