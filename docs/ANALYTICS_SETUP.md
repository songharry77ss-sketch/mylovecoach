# 이용 기록 데이터베이스 + 관리자 페이지 설정

누가 들어왔고, 어떤 화면에 얼마나 머물렀고, 무엇을 물어봤는지를 모아 보는 구조입니다.

```
앱/웹  ──(만 14세 이상 기본 수집)──────────▶  api/track   ─┐
                                                          ├──▶  Supabase (PostgreSQL)  ──▶  api/admin  ──▶  /admin.html
코치 요청 ──(「코칭 내용 저장」 동의한 경우만)──▶  api/coach   ─┘
```

- **서비스 이용 기록**(화면·체류·세션·버튼/흐름 이벤트·앱 언어·유입·기기 ID·성별/나이/MBTI/톤)은 1.0.4 앱·웹부터 만 14세 이상에게 동의 없이 보냅니다
  (처리방침 4번에 알리고 서비스 제공·개선, 결제 흐름 분석, 부정 이용 방지 목적으로 처리 — `src/lib/analytics.ts`, 수집 기준의 판 `consentVersion` 3).
  이름은 보내지 않습니다. 1.0.3 이하 앱은 예전처럼 「이용 기록 수집」에 선택 동의한 경우에만 보냅니다(판 2 — 서버가 계속 받음).
- **코칭 내용**(`coach_log` — 질문·상황 글·상대 정보·답변)은 「코칭 내용 저장」(선택)에 동의한 경우에만 남습니다(`x-content-consent: 1`, 1.0.3 이하 앱은 판 2 동의).
  철회하면 앱이 `DELETE /api/track {deviceId, scope:'content'}` 로 그 기기의 코칭 내용만 지웁니다.
- 업로드한 **대화 캡처 이미지는 저장하지 않습니다**. 첨부 여부(`has_image`)만 남습니다.
- 계정을 만들지 않으므로 이메일·전화번호는 수집하지 않고, 기기에서 만든 무작위 ID 로만 구분합니다.

---

## 1. Supabase 프로젝트 만들기 🙋 (약 3분)

1. [supabase.com](https://supabase.com) → **Start your project** → GitHub 계정으로 로그인
2. **New project**
   - Name: `mylovecoach`
   - Database Password: 아무거나 (잊어도 됩니다. 아래에서 쓰는 건 다른 키입니다)
   - Region: **Northeast Asia (Seoul)**
3. 프로젝트가 만들어지면 좌측 **SQL Editor** → **New query** → 이 저장소의
   [`supabase/schema.sql`](../supabase/schema.sql) 내용을 통째로 붙여넣고 **Run**
4. 좌측 **Project Settings → API** 에서 두 값을 복사
   - `Project URL` (예: `https://abcdefgh.supabase.co`)
   - `service_role` 키 (⚠️ 비밀키입니다. 절대 앱이나 깃허브에 넣지 마세요 — 서버 환경변수로만 씁니다)

## 2. 서버에 연결 💻

복사한 두 값을 `%USERPROFILE%\wolha-secrets\mylovecoach-supabase.txt` 에 이렇게 저장하고,

```
SUPABASE_URL=https://abcdefgh.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...
```

아래를 실행하면 Vercel 환경변수 등록 + 재배포까지 한 번에 됩니다.

```bash
node tools/set-analytics-env.mjs --deploy
```

> **이용 기록 저장은 기본으로 꺼져 있습니다.** Supabase 는 팀원 명단에도 쓰기 때문에, 연결만으로 이용 기록이 쌓이지 않게
> `ANALYTICS_ENABLED=1` 일 때만 저장합니다. 4번(스토어 신고 갱신)을 끝낸 뒤 `node tools/set-analytics-env.mjs --analytics on --deploy` 로 켜세요.

## 3. 관리자 페이지 열기

- 주소: **https://lovecoach.craving.win/admin.html**
- 비밀번호: `%USERPROFILE%\wolha-secrets\mylovecoach-admin-token.txt` 의 `ADMIN_TOKEN` 값.
  바꾸려면 `node tools/set-analytics-env.mjs --admin-password <새 비밀번호> --deploy`
- **등록한 브라우저에서만** 열립니다: 서버의 `ADMIN_DEVICE_SECRET`(관리자 기기 열쇠)을 가진 브라우저만 비밀번호를 물어요.
  컴퓨터에서 `node tools/admin-enroll.mjs` 를 실행하면 등록 링크가 기본 브라우저로 열리고, 그 브라우저가 열쇠를 저장합니다
  (다른 기기는 `--print` 로 링크를 보고 그 기기에서 열기). 열쇠를 바꾸면(`set-analytics-env.mjs --new-device-secret --deploy`) 등록한 브라우저가 모두 끊깁니다.
- 검색엔진에 노출되지 않도록 `noindex` 처리돼 있고, 등록 열쇠와 비밀번호 없이는 아무 데이터도 내려가지 않습니다(열쇠가 없으면 데이터베이스도 건드리지 않음).
- 짧은 비밀번호를 대입하지 못하게, 등록한 브라우저에서도 같은 IP 가 15분에 10번을 넘게 틀리면 잠시 잠깁니다(전체 잠금은 없음).
  `admin_auth_fail` 표에 남고, 맞게 들어오면 그 IP 기록은 지우며 30일 지난 기록은 매일 파기됩니다. 잠기면 기다리거나 SQL Editor 에서 `delete from admin_auth_fail;`.
- **회원 계정으로 들어가기 (2026-10-15~):** 웹 앱의 「마이」에서 Google·카카오·Apple 로 로그인한 뒤 관리자 페이지의 **「회원 계정으로 들어가기」**를 누르면, 등록 열쇠·비밀번호 없이 들어갑니다.
  Vercel 환경변수 `ADMIN_MEMBER_IDS`(Config, 쉼표로 여러 명)에 적은 회원 ID 만 통과합니다. 비어 있으면 아무도 이 길로 못 들어옵니다.
  처음 한 번은 버튼을 누르면 「아직 관리자로 허용되지 않았어요 (이메일 · 회원 ID …)」가 뜨니, 그 회원 ID 를 `ADMIN_MEMBER_IDS` 에 넣고 다시 배포(`gh workflow run vercel.yml`)하면 됩니다.
  회원 확인은 Supabase Auth 가 하고(같은 IP 15분 30번까지), 로그인이 만료됐으면 관리자 페이지가 웹 앱과 같은 저장 칸에서 새로 고칩니다.
  보안은 그 회원 계정(Google 계정 등)의 보안에 달려 있으니 관리자 계정은 2단계 인증을 켜 둡니다.
- **결제 흐름 · 가입자 목록 (2026-10-20~):** 이미 schema.sql 을 실행한 DB 에는 SQL Editor 에서 [`supabase/admin_funnel.sql`](../supabase/admin_funnel.sql) 을 한 번 실행합니다
  (표는 만들지 않고 집계 함수 `admin_funnel`·`admin_members` 만 추가). 실행 전에는 관리자 페이지가 「admin_funnel.sql 을 실행해 주세요」를 띄우고 나머지는 그대로 보여 줍니다.
  - 결제 흐름: 앱 실행 → 첫 화면 통과 → 코칭 → 결제 화면 → 결제창(스토어) → 결제 완료 단계별 기기 수, 결제 화면을 연 이유별·상품별 결과, 결제 화면 앞뒤 화면·머문 시간, 많이 다닌 길, 앱을 떠난 화면.
    **이용 기록이 있는 기기만** 들어 있다(1.0.4 앱·웹은 만 14세 이상 전체, 1.0.3 이하 앱은 동의한 기기만) — 전체 매출·구매 수는 App Store Connect·Play Console 에서 본다.
  - 상품 고름(`paywall_plan`)·결제 없이 닫음(`paywall_close`)·구매 복원(`restore_start`·`restore_result`)은 1.0.4 앱부터 쌓인다.
    웹 결제 화면의 앱 받기 버튼(`app_download_click`, `store`=ios·android · `reason`)은 웹 배포 즉시 쌓인다.
  - 1.7.0 앱부터 쌓이는 것 — 어제 리포트(`api/_report-funnel.ts`)가 이 이름으로 센다. 대화 내용·이름은 넣지 않고, 속성은 이벤트마다 8개·문자열 100자까지만 남는다:
    `app_open { lang }` 앱 언어 · `offer_seen { surface, reason, guest, plans, sale }` 값이 화면에 그려짐 · `lock_seen`·`lock_tap` 잠긴 답을 봄·누름 ·
    `reply_copy { i, rank, guest, free }`·`reply_share { i }` 답장 복사·공유 · `sell_stopped { reason }` AI 가 멈춰 팔지 않음 ·
    `deep_make`·`deep_ready`·`deep_open` 결과서 만들기·다 됨·전체 열기 · `chat_parsed { app, n }` 대화 파일(메시지 수는 천 단위).
    `purchase_cancelled` 에는 결제창에 머문 초(`sec`), `purchase_error` 에는 스토어 오류 코드(`code`·`rc`)가 붙는다.
  - 가입자 목록 (2026-10-21 갱신): 이용 기록 여부와 상관없이 모든 회원 — 닉네임·가입 방법(로그인 기기 수)·**전체 이메일**·가입 → 최근 로그인.
    운영자만 보는 화면이라 이메일을 가리지 않는다(`admin_members` 는 service_role 만 부를 수 있음).
    이 회원과 이어진(`app_user.user_id`) 기기 중 **이용 기록이 있는 기기를 모두 합쳐** 유입(처음 기록된 기기)·실행 횟수·체류 시간·코칭 횟수·최근 이용·이용권을 보여 주고,
    「기록 보기」는 가장 최근 기기의 이동 경로·화면별 체류·버튼 기록·코칭 대화(코칭 내용 저장에 동의한 기기만)를 연다. 이용 기록이 있는 기기가 없으면 「이용 기록 미동의」로 보인다.
    10-21 이전에 admin_funnel.sql 을 실행했다면 새 열을 보려면 한 번 더 실행한다(함수만 바뀌고 표는 그대로).

## 3-1. 팀원 무제한

관리자 페이지 맨 위 **「팀원 무제한」** 칸에서 팀원 기기를 등록하면, 그 기기는 무료 횟수 제한 없이 씁니다 (앱에는 「팀원 · 무제한」으로 보임).

1. 팀원이 앱 **마이 → 내 기기 ID** 를 누르고, 「팀원 등록용인가요?」에서 **팀원 등록 요청** 을 고른 뒤 복사한 ID 를 보내 준다
2. 관리자 페이지에 기기 ID 와 이름을 넣고 **무제한 허용**
3. 팀원이 마이 탭을 열거나 앱을 다시 켜면 반영 (`GET /api/team` 으로 확인, 7일 동안은 서버에 못 닿아도 유지)

- 앱은 「팀원 등록 요청」을 고른 뒤 **14일 동안만** 팀원 여부를 묻습니다(기기 ID 를 아무 때나 보내지 않으려고). 14일이 지났으면 팀원에게 다시 눌러 달라고 하세요.
  문의·삭제 요청용으로 누를 때는 「아니요」를 고르면 기기 ID 를 서버에 보내지 않습니다.

- 앱을 지우고 다시 설치하면 기기 ID 가 바뀌므로 다시 등록해야 합니다.
- 해제는 목록의 **해제** 를 두 번 누르면 됩니다.
- 이용 기록 저장을 켜면 「최근 코칭 기록」의 각 줄에 있는 **팀원 등록** 으로 기기 ID 를 바로 채울 수 있습니다
  (이때도 팀원이 앱에서 「팀원 등록 요청」을 한 번 눌러야 적용됩니다).
- 직접 설치 APK(`android-apk.yml`)는 원래 누구나 무제한이라 등록이 필요 없습니다.

보이는 것:

| 구역 | 내용 |
|---|---|
| 상단 숫자 | 전체/신규/활동 이용자, 프리미엄 수, 실행 횟수, **평균 체류 시간**, 코칭 요청 수 |
| 날짜별 코칭 요청 | 하루에 몇 건·몇 명이 썼는지 |
| 화면별 체류 시간 | 어느 화면(`/(tabs)`, `/crush/[id]`, `/paywall` …)에 얼마나 머물렀는지 |
| 관계 단계 · 톤 | 썸/소개팅/연인 비율, 어떤 말투를 고르는지 |
| 이벤트 | 온보딩 완료, 페이월 열림, 구매 시작/완료, 무료 소진 등 |
| 최근 코칭 기록 | **무엇을 물어봤는지**(입력한 상황 글), 상대 MBTI·관계, 결과 호감 온도·요약 |

## 4. 스토어 신고 내용 갱신 🙋

이용 기록을 저장하기 시작하면 아래 두 곳의 답변을 바꿔야 합니다. (지금은 "저장하지 않음"으로 신고돼 있습니다)

- **Play Console → 앱 콘텐츠 → 데이터 보안**: 해당 데이터 유형에서 「데이터가 임시로 처리됨」을 **아니요**로 바꾸고, 목적에 「분석」을 추가
- **App Store Connect → 앱이 수집하는 개인정보**: `사용자 콘텐츠`, `사용 데이터`, `식별자(기기 ID)` 를 「앱 기능·분석」 목적으로 수집, **사용자에게 연결되지 않음**으로 신고

앱의 개인정보 처리방침(`site/privacy.html` 4번 조항)은 이미 이 내용으로 갱신돼 있습니다.

## 자주 묻는 것

**Q. Supabase 무료 플랜으로 충분한가요?**
무료 플랜은 500MB 데이터베이스 + 월 5GB 전송입니다. 이 앱의 기록은 한 건에 1KB 안팎이라 수십만 건까지 여유가 있습니다.

**Q. Supabase 를 연결하지 않으면 어떻게 되나요?**
`api/track` 은 조용히 204 를 돌려주고, `api/admin` 은 "아직 연결되지 않았어요" 를 표시합니다. 팀원 무제한도 쓸 수 없습니다(명단을 저장할 곳이 없음). 앱과 코칭 기능은 정상 동작합니다.

**Q. 이용자가 동의를 철회하거나 삭제·처리 정지를 요청하면?**
- 코칭 내용: 앱 「마이 → 개인정보 설정 → 코칭 내용 저장」을 끄면 저장이 멈추고, 앱이 서버에 그 기기의 코칭 내용(`coach_log`)만 지우라고 요청합니다
  (연결이 안 되면 다음 실행 때 다시 요청, 철회 직전에 보낸 코칭이 늦게 저장된 것까지 2분 30초 뒤 한 번 더 지움, 삭제가 끝날 때까지는 다시 동의해도 저장하지 않음).
- 서버 기록 전체: 마이 화면 맨 아래 「모든 데이터 삭제」가 그 기기의 기록 전체 삭제를 요청합니다 — 첫 화면 동의·코칭 내용 저장 동의는 그 뒤 다시 묻습니다.
  위 동작은 최신 앱·웹 기준이고, 스토어의 예전 빌드(iOS 116·Android 113)는 메일 요청으로 처리합니다.
- 서비스 이용 기록 처리 정지: 이용자가 「마이 → 개인정보 설정 → 처리 정지·삭제 요청」으로 기기 ID 가 적힌 메일을 보냅니다. 받으면 아래처럼 기록을 지운 뒤,
  Vercel 환경변수 `ANALYTICS_OPTOUT_DEVICES`(Config, 쉼표로 여러 기기)에 그 기기 ID 를 더하고 다시 배포(`gh workflow run vercel.yml`)합니다 —
  그 기기의 이용 기록·코칭 내용은 받기만 하고 저장하지 않습니다. 처리방침이 약속한 10일 안에 처리하고 답장합니다.
메일로 삭제 요청을 받으면 관리자 페이지 「이용자」 칸의 **기기 ID로 열기** → **기록 삭제**(두 번 누름)로 지웁니다 — 목록(90일·300명) 밖의 기기도 열립니다.
기기 ID 없이 이름·날짜만 온 요청은 SQL Editor 에서 찾아본 뒤 지웁니다:
```sql
select device_id, name, platform, first_seen_at, last_seen_at from app_user where name ilike '%별명%' order by last_seen_at desc;
select device_id, created_at, crush_alias, left(question, 40) from coach_log where created_at::date = '2026-10-07' order by created_at;
```
SQL Editor 에서는 `select delete_device('기기 ID');` — 코칭·이벤트·화면·세션·이용자 다섯 표를 모두 지웁니다
(`delete from app_user …` 만 하면 코칭 기록 등이 남으니 쓰지 마세요). 만 14세 미만으로 입력한 이용자의 기록은 서버가 저장하지 않고 지웁니다.
