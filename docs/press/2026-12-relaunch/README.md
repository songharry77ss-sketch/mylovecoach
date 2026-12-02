# 리런치 보도·마케팅 묶음 (2026-12-02)

이름을 「센딧」에서 결제 나던 시절 이름 **「나만의 연애코치」**(해외 **My Love Coach**)로 되돌리고 10월 말풍선(··✦) 아이콘으로 돌아가며 내는 보도·마케팅 자료.
앱·스토어 이름 변경과 출시는 별도 PR(주 세션)이 맡는다. 이 폴더의 어떤 것도 아직 밖으로 나가지 않았다.

| 파일 | 내용 |
|---|---|
| `press-ko.md` · `press-en.md` | 보도자료 원본(한국어·영어). 자리표시 `[일]`·`[DATE]`·`[연락처]`·`[CONTACT]`·인용문은 사장님 확인 뒤 채운다 |
| `press-ja.md` · `press-es.md` · `press-pt.md` · `press-id.md` · `press-zh-TW.md` · `press-de.md` · `press-fr.md` | 현지어판 (Codex, 지시서 `docs/codex/tasks/press-20261202.md`) |
| `media-list.md` | 받을 곳 — 확인된 주소와 근거, 유료 배포 비용. 보내지 않음 |
| `PLAN.md` | 채널별 총공격 실행안 한 장 + 사장님 승인 항목(금액) |

## 보낼 때 같이 줄 그림 (저장소 안)

- 앱 아이콘: `assets/images/icon.png` — **이름 변경 PR 이 10월 아이콘으로 바꾼 뒤의 파일**을 쓴다 (지금 파일은 센딧 화살표 아이콘).
- 영어 화면: `docs/store-assets/en-1.5/play-framed/` (1-hero, 2-replies, 3-mind, 4-memory, 5-report, 6-explore), 대표 그림 `docs/store-assets/en-1.5/feature-graphic-1024x500.png`
- 한국어 화면: `docs/store-assets/play-framed/`, 대표 그림 `docs/store-assets/feature-graphic-1024x500.png`
- 주의: 스크린샷 속 앱 이름·아이콘이 「센딧」이면 이름 변경 뒤 다시 찍은 것으로 바꾼다. 스토어 그림 속 인물은 AI 가상 인물이라고 같이 적는다.

## 사실 근거

- 기능: `docs/STORE_LISTING.md`, `docs/STORE_LISTING_EN.md`, `docs/store-listing/en.json`
- 33개 언어: `src/lib/i18n.ts` 의 `LANGS`
- 가격: `src/lib/billing/plans.ts`(하루 3,900원·특가 2,900원), `docs/GLOBAL_LAUNCH.md`(미국 하루 $1.99)
- App Store 판매 174개 국가·지역(중국 본토 제외, 2026-11-29)
- 회사·대표: `site/privacy.html`
- 「고려대학교 심리학 연구진이 개발한 연애 특화 AI 코치」: `src/constants/brand.ts` RESEARCH_LINE (커밋 41405fe, MOU 확인)
