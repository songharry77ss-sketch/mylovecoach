# Codex 작업: 영어 문자 가이드 12편 더 쓰기 (2026-12-01, 해외 구글 상위노출)

My Love Coach(AI 연애 코치 앱 — 대화 캡처나 상황을 넣으면 바로 보낼 답장 3개와 상대 관심도를 알려 줌)의 영어 검색 페이지 `/en/guide/<slug>` 에 글을 12편 더한다.
**`tools/seo-guides-en-more.mjs` 의 `GUIDES_EN_MORE` 배열만** 채운다. 다른 파일은 고치지 않는다.

## 형식·원칙 — 먼저 읽기
- `tools/seo-guides-en.mjs` — 머리말(원칙)과 이미 있는 12편. **같은 형식·같은 수준**으로 쓴다(상황 읽는 법 → 보낼 문장 예시와 왜 통하는지 → 피할 말 → 언제 멈출지 → FAQ).
- `docs/STORE_LISTING_EN.md` — 앱 기능은 여기 있는 것만 말한다.
- 검사: `node --test tools/seo-global.test.mjs` — 단어 수 600~1000, `title` 60자 이하, `description` 100~165자, 예시 4개 이상(tone·text·why), FAQ 3개 이상, `q` 200자 이하, 퍼센트 수치·「studies show」 금지, 글 안 링크는 있는 가이드로만.

## 쓸 글 (slug — 노리는 검색어)
1. `how-to-flirt-over-text` — how to flirt over text, flirty texts
2. `how-to-reply-to-wyd` — how to reply to wyd, what to say when someone says wyd
3. `how-to-reply-to-hey` — what to reply to hey, how to respond to a dry "hey"
4. `good-morning-good-night-texts` — good morning texts for him/her, good night texts for your crush
5. `dating-app-openers` — dating app opening lines, first message on a dating app (특정 앱 이름은 쓰지 않는다)
6. `text-your-crush-first` — how to text your crush first, what to text your crush
7. `how-to-reply-to-i-miss-you` — how to respond to "I miss you" (사귀는 사이·썸·전 애인 각각)
8. `losing-interest-over-text` — signs he/she is losing interest over text, and what to do
9. `end-conversation-politely` — how to end a text conversation politely (without ghosting)
10. `ask-for-second-date` — how to ask for a second date over text
11. `turn-someone-down-nicely` — how to reject someone nicely over text
12. `mixed-signals` — mixed signals over text, hot and cold texting

## 지켜야 할 것
- 이미 있는 12편(left-on-read, haha-maybe-reply, double-texting, ask-someone-out-over-text, dry-texter, keep-conversation-going, signs-they-like-you-over-text, rizz-lines, text-after-first-date, make-up-after-fight-text, talking-stage-texting, text-your-ex)과 내용이 겹치지 않게, 관련 있으면 `[글자](/en/guide/<slug>)` 로 이어 준다(새 글끼리도 링크 가능, 자기 자신 금지).
- 지어낸 숫자·통계·연구·후기 금지. 조종 기술(네깅·밀당 공식·떠보기)·거절 무시 금지, 상대의 「싫다」를 존중하는 문장을 넣는다.
- 예시 문장은 실제 20대가 보내는 자연스러운 영어 문자(소문자·이모지 적당히). 「rizz」 같은 검색어는 자연스럽게.
- 특정 데이팅 앱·다른 AI 이름(Tinder·Hinge·Bumble·ChatGPT 등)은 쓰지 않는다.
- `q`: 웹 앱 입력칸에 미리 채울, 그 상황의 1인칭 한두 문장.

## 확인
- `node --test tools/seo-global.test.mjs` 가 모두 통과할 때까지 고친다. `npx eslint tools/seo-guides-en-more.mjs --max-warnings=0` 도.
- 마지막 답에는 만든 글 목록(slug·단어 수)과 검사 결과만 짧게.
