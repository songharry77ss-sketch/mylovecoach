# 결제 루프 (2026-11-17, 1.7.0 「결제 회복」 2026-12-23)

무료 → 막힘 → 결제 → 이어 하기 → 재결제를 한 줄로 잇는다.
돈을 내는 순간은 「답장을 이어 받으려는 순간」이다. 그 순간에 **방금 물은 그 답을 잠가서 보여 주고, 값과 버튼을 바로 옆에** 둔다.
정직하게 만든다: 실제 시각 기준 카운트다운, 취소선은 지금 판매 중인 정가, 거짓 희소성·되풀이 타이머 금지(표시광고법·전자상거래법 다크 패턴).
검증된 적 없는 숫자(AI 예상 성공 %)로 팔지 않는다.

```
무료(맛보기·가입 보너스·매일 1회) 소진
  → 잠금 미리보기(하루 3번): 답은 만들어 두고 추천 답장·관심도를 가린다 (lib/billing/preview)
  → 잠긴 카드의 「열기」, 또는 미리보기도 다 써서 막힘
       │  router.push(paywallTarget(이유, { crushId, messageId }))
       ▼
  /unlock 결제 시트 ─ 비회원: 가입하면 그 답이 무료로 열린다 (주 버튼) · 「가입 없이」 누르면 같은 시트가 정가 결제로
       │            └ 회원: 하루(특가 10분) · 7일 이용권 줄 + 「2,900원으로 지금 열기」
       ▼
  결제·가입 → 그 답(결과서)을 열고 「열었어요」 1.2초 → 저절로 닫힘 · 막혔던 요청은 저절로 이어짐
       ▼
  이용권 끝나기 1시간 전 안내 줄 → /paywall (renew): 7일 이용권이 먼저
```

## 어디로 보내나 — `paywallTarget()` 하나만 쓴다 (lib/billing/paywall-route)

| 이유 | 화면 |
| --- | --- |
| quota · regenerate · unlock · mind · practice · report | `/unlock` 시트 |
| banner(안내 줄·홈 알약) · upsell | 무료가 0이면 `/unlock`, 남았으면 `/paywall` |
| my(마이 「이용권 보기」) · renew(곧 끝남) | `/paywall` |
| 웹(스토어 결제 없음) | 늘 `/paywall` — 앱 받기가 거기에 있다 |

- `{ crushId, messageId }` 를 주면 시트가 그 답을 잠긴 채로 보여 주고, 살 수 있게 되는 순간 연다(`openAsked`). 결과서는 `{ crushId }` 만.
- 비회원이 값을 눌러 왔으면 `{ buy: '1' }` — 가입을 먼저 권하지 않고 바로 결제로 연다.

## 두 화면이 같이 쓰는 것 — `components/billing/`

| 파일 | 하는 일 |
| --- | --- |
| `use-checkout.ts` | 결제 한 벌: 상품 확인·저절로 다시 묻기(두 번), 특가 10분, 결제·취소·오류·승인 대기 안내, 이용 기록 |
| `plan-row.tsx` · `plan-text.ts` | 이용권 줄과 글(언제까지·한 번만 결제·버튼). 값은 스토어가 준 것만 |
| `locked-answer.tsx` | 잠긴 답 카드. 가린 글은 길이만 담는다(`lib/veil`) — 화면 코드에도 남지 않는다 |
| `use-close-self.ts` | 가입·결제가 늦게 끝나도 그 사이 열린 다른 화면을 닫지 않게 |

- **스토어에서 확인된 상품만 판다.** 확인되지 않은 줄은 그리지 않고, 코드에 적힌 값을 쓰지 않는다. 안드로이드는 없는 상품도 빈 값과 `not-found` 로 돌려준다(`iap.ts` 의 `sellable`).
- 하루 이용권이 빠졌으면 다른 것을 팔면서 뒤에서 다시 묻는다. 하나도 없으면 「다시 불러오기」, 스토어 앱이 오래됐으면 할 일을 알린다(`store-hint.ts`).
- 결제창이 열리지 않은 상품은 그 줄을 빼고 다음 것을 권한다. 네트워크·스토어 앱·카드처럼 다른 상품도 똑같이 막히는 오류면 줄은 두고 까닭을 적는다.
- **AI 답이 멈춰 있으면 팔지 않는다** (`outage.ts` 의 `aiStopped`). 비회원이 이미 만들어 둔 답을 가입으로 여는 것은 된다.
- 특가는 무료를 다 쓴 회원이 값을 본 순간에만. 비회원으로 연 화면에서는 가입해 회원이 돼도 시작하지 않는다 → `docs/DAY_PASS_SALE.md`.
- 상대가 거절한 대화, 읽지 못한 캡처에는 잠금도 판매도 없다.

## 이용권과 지갑

| 상품 | 얻는 것 | 스토어 종류 |
| --- | --- | --- |
| 하루 이용권(`day`, 특가 포함) | 24시간 무제한 (결과서는 없음) | 소모성 |
| 속마음 결과서(`report`) | 결과서 1건 + 24시간 무제한 | 소모성 |
| 7일 이용권(`pass7`) | 7일 무제한 + 결과서 1건 | 아이폰 자동 갱신 없는 구독 · 안드로이드 소모성 |
| 횟수권(`credits`) | 코칭 10회 | 소모성 |
| 1년권(`year`) | 1년 무제한, 결과서도 무제한 | 아이폰 자동 갱신 없는 구독 · 안드로이드 선불 요금제 |

- 아이폰의 자동 갱신 없는 구독은 앱을 다시 깔아도 스토어가 옛 거래를 계속 돌려준다. 그래서 7일 이용권은 **산 시각부터** 7일만 지갑에 넣고, 다 지난 거래는 버린다(`quota.ts` 의 `grantConsumable`). 덕분에 기기를 바꿔도 「구매 복원」으로 남은 기간을 쓸 수 있다.
- 12월 서버 장애와 이용권이 겹친 구매자에게는 앱을 켤 때 이틀 무제한과 결과서 1건을 한 번 넣고 알린다(`use-goodwill-notice.ts`).

## 막혔던 요청 이어 보내기 (`hooks/use-resume-after-paywall.ts`)

막힌 화면이 `remember()` 해 두면, 결제 화면이 떠 있는 동안이나 닫힌 뒤 15초 안에 횟수가 생길 때 한 번 저절로 보낸다.
시트가 「다른 이용권」에서 결제 화면으로 바뀌는 것(1초 안에 다시 열림)은 닫지 않은 것으로 본다. 나중에 다시 연 결제 화면은 옛 요청을 되살리지 않는다.

## A/B 실험 「처음 5분 무제한」 (2026-11-28 끝남)

실험군은 첫 코칭이 끝난 순간부터 5분 동안 깎지 않았다. 새 기기에는 더 나누지 않고(`INTRO_FREE_SHARE = 0`), 이미 실험군인 기기만 그대로 둔다.
실험 안 기기의 이용 기록에는 `xp: 'free5:on' | 'free5:off'` 가 붙는다.

## 이용 기록 (track)

| 이벤트 | 속성 |
| --- | --- |
| `paywall_open` | reason, surface(`unlock`·`paywall`) |
| `offer_seen` | surface, reason, guest, plans(`day+pass7`), sale — 값이 실제로 그려졌을 때 화면마다 한 번 |
| `paywall_plan` · `paywall_more` · `paywall_guest_buy` | 고른 상품 · 「다른 이용권」 · 비회원이 「가입 없이」를 누름 |
| `purchase_start` · `purchase_granted` · `purchase_purchased` · `purchase_pending` | plan, reason, surface, sale |
| `purchase_cancelled` | + sec(결제창에 머문 초) |
| `purchase_error` | + code, rc(Google Play 응답 코드), message |
| `sale_offer_start` · `sale_offer_view` · `sale_offer_missed` | reason, surface, left |
| `store_unavailable` · `store_retry` | reason, code, rc · attempt |
| `sell_stopped` | reason — AI 가 멈춰 팔지 않았다 |
| `paywall_close` | reason, surface, plan, sec, picked, result, sale — 결제 없이 닫았을 때만 (result `signup` = 가입하고 닫음) |
| `restore_start` · `restore_result` | result(`restored`·`none`·`error`) |
| `goodwill` | kind |

화면은 「화면 실험실」(docs/UI_LAB.md)에서 가짜 스토어로 찍어 본다.
