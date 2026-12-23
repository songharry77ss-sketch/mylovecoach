# 화면 실험실 — 앱 화면 사진을 GitHub 에서 받기

화면을 고칠 때마다 눈으로 확인하는 길. 이 PC 에서 빌드하지 않고, 가지를 올리면 GitHub 서버가 웹으로 그린 앱 화면을
아이폰(390×844)·안드로이드(360×800) 크기로 찍어 준다. 결제 화면처럼 앱에서만 보이는 것도 가짜 스토어로 그대로 나온다(실제 결제·AI 호출 없음).

## 찍기

커밋 메시지에 `[shots]` 를 넣고 가지를 올린다. 장면을 고르려면 `[shots paywall-*,home]` (쉼표로 여러 개, `*` 로 묶음). 이름이 `ui/` 로 시작하는 가지는 늘 찍는다.

```bash
git commit -m "결제 버튼 글자 줄이기 [shots paywall-*]" && git push
# 커밋 없이 다시 찍을 때 (그 가지에 이 작업 파일이 있어야 한다)
gh workflow run ui-shots.yml --ref <가지> -f scenes='paywall-*,home' -f devices=ios
```

## 받기

```bash
gh run list --workflow ui-shots.yml --branch <가지> -L 3      # 실행 번호
gh run watch <실행 번호> --exit-status                         # 끝날 때까지 (전부 약 4분, 장면 몇 개면 2분쯤)
gh run download <실행 번호> -n ui-sheets -D <폴더>/sheets       # 모아보기만 (먼저 이것부터)
gh run download <실행 번호> -n ui-shots -D <폴더>/shots         # 장면마다 한 장씩, 전부
```

- `sheet-ios-1.png` … — 모아보기(한 장에 12칸). 실패한 장면은 빨간 테두리
- `ios/<장면>.png` · `android/<장면>.png` — 3배 크기 한 장씩. 한 화면을 넘으면 맨 아래까지 내린 `<장면>.end.png` 도 있다
- `report.json` — 장면마다 오류. 콘솔 오류·밖으로 나가려는 요청이 있거나 버튼을 못 찾으면 실패(작업이 빨간불)이고, 사진은 그래도 남는다

이 PC 에서 볼 때: AI 담당은 Read 도구로 PNG 를 바로 연다(모아보기 → 이상한 장면만 크게). 사람은 파일을 더블클릭한다. 7일 뒤 지워진다.

## 장면 더하기

`src/lab/scenarios.ts` 의 `LIST` 에 한 칸만 적으면 된다. 사진 찍는 도구나 작업 파일은 고칠 것이 없다.

```ts
{ name: 'paywall-report', title: '결제 — 보고서에서 막힘', route: '/paywall?reason=report', state: { ...MEMBER, ...OUT, ...SALE_REST } },
```

| 칸 | 뜻 |
|---|---|
| `name` | 주소(`?lab=`)와 파일 이름. 영어 소문자·숫자·줄표 |
| `title` | 모아보기에 적히는 이름 |
| `route` | 여는 앱 경로 |
| `state` | 저장소(app-store)에 채울 값. 안 적은 칸은 `BASE`(가입하지 않고 처음 시작을 마친 기기). 자주 쓰는 조각은 `MEMBER`(회원)·`USED`(무료 소진)·`OUT`(무료·미리보기 모두 소진)·`SALE_ON`(특가 중)·`SALE_REST`(특가 쉬는 중)·`NAMED`(이름 있음)·`answered(TALK)`(답 받은 방)·`locked(TALK)`(잠금 미리보기) |
| `store` | 가짜 스토어. `products`: `sale`(기본, 특가 포함)·`regular`·`none`·`error`(`responseCode` 와 함께)·`loading`, `purchase`: `success`(기본)·`cancelled`·`error`·`pending`·`waiting` |
| `coach` | 코치 서버 답. `answer`(기본)·`waiting`(계속 분석 중)·`error` |
| `platform` | `ios`·`android` 하나만 찍을 때 |
| `lang` · `scheme` | `en` · `dark`. 이미 있는 장면을 다크로 한 번 더 찍으려면 맨 아래 목록에 이름만 더한다 |
| `steps` | 찍기 전에 할 일. `{ tap: '버튼 이름' }`·`{ type: '입력할 글' }`·`{ see: '보일 때까지 기다릴 글' }`·`{ wait: ms }`. 저절로 떠오르는 시트·팝업을 찍는 장면에는 `see` 를 꼭 넣는다 — 뜨기 전에 찍혀도 오류로 잡히지 않는다 |
| `scroll` | 이 글자가 보이게 내려서 찍는다 |

- 상대 이름·대화는 지어낸 것만 쓴다(`src/lab/samples.ts` 의 민수·지은·현우). 공개 저장소라 이용자 자료를 넣지 않는다.
- 스토어 값을 바꾸면 `src/lab/store.ts` 의 가격도 같이 고친다.
- 시각은 늘 2026-12-23 저녁 8:41 에서 시작한다 — 고치기 전·뒤 사진을 나란히 놓고 볼 수 있다.

## 어떻게 도는가

- **스위치**: 빌드 변수 `EXPO_PUBLIC_UI_LAB=1`. 보통 빌드에서는 비교가 번들을 만들 때 거짓으로 정해져 `src/lab` 이 통째로 빠진다 — `ui-shots.yml` 의 「보통 빌드에 실험실 코드가 없는지」가 매번 실제 번들로 확인하고, `ui-lab.test.ts` 가 다른 파일이 `src/lab` 을 불러오지 못하게 막는다.
- **장면 열기**: 주소 `/?lab=<장면>&os=ios` 로 열면 저장소를 채우고 그 화면 주소로 한 번 다시 연다 — 앱을 껐다 켠 것과 같은 길을 지난다(`src/lab/start.ts`).
- **앱에 끼운 자리는 둘**: `app/_layout.tsx` 첫 줄의 `@/lab/boot`(앱에서는 빈 파일)와 `lib/billing/iap.web.ts` 의 가짜 스토어.
- **앱 모양**: 웹 빌드는 `Platform.OS` 가 `web` 이라 스토어 이름·Apple 로그인·쿠폰 줄·탭 바 높이가 앱과 다르다. 실험실 빌드만 `tools/ui-lab/native-look.js` 가 화면 코드의 값을 아이폰·안드로이드로 바꾸고, 시스템이 그리는 부품 셋(화면 머리말 `native-header.tsx`·아이폰 유리 `glass.tsx`·Apple 로그인 버튼 `apple-sign-in.tsx`)을 `src/lab` 의 것으로 끼운다. 아이폰 카드 화면(결제·가입)의 위 모양, 시계·홈 막대·버튼 3개는 `tools/ui-shots.mjs` 가 그린다.

## 실제 앱과 다른 점

2026-12-23 에 진짜 앱(1.6.4 코드)을 iOS 27 시뮬레이터와 안드로이드 15 에뮬레이터에서 같은 장면으로 찍어 나란히 놓고 맞췄다. 남은 차이:

- 글꼴은 비슷한 공개 글꼴이다(아이폰 Pretendard, 안드로이드 Roboto + Noto Sans KR — 순정 안드로이드와 같다). 삼성 기본 글꼴과는 폭이 조금 다르고, 아이폰 이모지도 구글 이모지로 나온다.
- 가려진 답장(`chat-locked`)의 흐린 글자는 사진에는 보이지만 1.6.4 아이폰 앱에서는 빈칸이다 — 글자색이 투명이라 시스템이 그림자도 그리지 않는다(`components/coach/reply-cards.tsx` 의 `veilShadow`).
- 줄이 한 칸 차이로 넘어가는 자리는 실제와 다를 수 있다. 아이폰은 「1회」의 1과 회 사이에서도 줄을 바꾼다.
- 위 상태 표시줄 높이는 아이폰 47·안드로이드 28 기준이다. 카메라 구멍이 큰 기기는 더 높다(픽셀 6 은 43).
- 화면 전환·키보드·결제창·사진 고르기 같은 시스템 화면은 없다. 출시 전에는 실제 휴대폰으로 한 번 더 본다.
