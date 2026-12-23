# Cloudflare Workers 이전 (2026-12-15 시작)

Vercel 계정을 무료(Hobby)로 내리기 위해 웹·API 를 Cloudflare Workers(`lovecoach.craving.win`)로 옮긴다.

> **지금 상태 (2026-12-23)**: 12-19 에 옮겼고 운영 주소는 `https://lovecoach.craving.win` 하나다. 앱의 서버 호출은 1.6.4 부터, KKTI 공유 링크·검색 태그(canonical·og·사이트맵)·도구 기본값은 12-23 에 이 주소로 바꿨다(1.6.4 까지의 앱이 보내는 KKTI 공유 링크는 아직 옛 주소다).
> 옛 주소 `mylovecoach.vercel.app` 은 12-20 18:21 부터 무료 한도 초과로 402 다(풀리는 예정일 2027-01-19). 1.6.3 이하 앱은 업데이트해야 쓸 수 있고, 풀려도 새 주소로 넘기는 중계만 남는다.
> 옛 주소를 `src`·`api`·`site`·`tools` 에 다시 적으면 `src/__tests__/old-host.test.ts` 가 실패한다(꼭 있어야 하는 파일은 까닭과 함께 허용 목록에). 배포 뒤 확인(`cloudflare.yml`)은 홈·가이드·KKTI 의 canonical 이 새 주소인지 본다.

Cloudflare 사용료는 스타트업 크레딧(2027-11 까지)에서 나간다. 데이터는 그대로 Supabase 라 두 곳이 같이 돌아도 회원·기록이 갈리지 않는다.

## 어떻게 돌아가나

| 할 일 | Vercel | Cloudflare |
|---|---|---|
| 정적 화면(dist) | 자동 | `assets`(ASSETS) — Worker 가 먼저 받아 vercel.json 순서대로 고른다 |
| `api/*.ts` | 서버 함수 | 고치지 않고 `cloudflare/vercel-adapter.ts` 로 실행 (`process.env` 는 Worker 변수·비밀) |
| 주소 규칙 | `vercel.json` | 같은 `vercel.json` 을 `cloudflare/routes.ts` 가 읽는다 — **규칙은 vercel.json 한 곳만 고친다** |
| 크론 `5 0 * * *` | `vercel.json` crons | `wrangler.jsonc` triggers — `CF_CRONS=on` 일 때만 돈다 |
| KKTI 카드 그림 | satori + resvg(네이티브) | 같은 satori 버전 + resvg WebAssembly 판. Node 판과 픽셀 단위로 같은 그림(2026-12-15 확인) |

카드 그림에서 알아둘 것:
- Workers 는 실행 중에 wasm 을 컴파일하지 못한다. satori 가 품은 harfbuzz wasm 과 harfbuzz 가 실행 중에 만드는 작은 껍데기 wasm 은
  `tools/cf-assets.mjs` 가 `cloudflare/.gen/` 에 꺼내 두고 wrangler 가 미리 컴파일해 싣는다(`cloudflare/satori.ts` 가 바꿔 끼움).
- satori 를 올리면 `src/__tests__/cf-satori-stubs.test.ts` 가 껍데기가 달라졌는지 알려 준다. 실패하면 `cloudflare/wasm-stubs.ts` 를 고친다.
- 글꼴·이모지는 Worker 번들이 아니라 `dist/_cf/` 에 실린다(번들을 작게, 시작을 빠르게 — 로컬 측정 시작 시간 약 175ms).

## 명령

```bash
npm run cf:build              # 웹 export + 카드 자료(dist/_cf, cloudflare/.gen)
npx wrangler dev --local      # 로컬 확인 (Vercel 과 같은 주소 규칙)
npx wrangler deploy           # 배포 (cf:deploy = 둘 다)
```

운영 배포는 GitHub Actions `cloudflare.yml`(수동 실행)로 한다 — 웹 번들에 들어갈 `EXPO_PUBLIC_*` 값과 서버 비밀이 GitHub 시크릿에 있기 때문.
Cloudflare 대시보드의 Worker `lovecoach` 는 Git 연결(Workers Builds)이 되어 있지만 「Disable builds」를 켜 두었다(2026-12-15) —
그 빌드에는 `EXPO_PUBLIC_*` 가 없어 웹 로그인·AI 가 빠진 판이 올라가기 때문.
- `secrets`: Vercel 운영 환경변수 + GitHub 시크릿 → Worker 비밀 (`tools/cf-secrets.mjs`, 값은 로그에 안 나옴)
- `switch_vercel`: `mylovecoach.vercel.app` 을 Cloudflare 로 넘기는 중계로 바꾸고(Vercel 함수·크론 끔) `CF_CRONS=on`

애플은 Workers 에서 오는 앱스토어 공개 조회(`itunes.apple.com/lookup`·`apps.apple.com`)를 403 으로 막는다(2026-12-21 확인.
결제 확인 `api.storekit.itunes.apple.com`·애플 로그인은 정상). 그래서 아이폰 최신 버전은 `uptime.yml` 이 10분마다
`tools/ios-version-sync.py` 로 읽어, 바뀐 때에만 Worker 비밀값 `IOS_LATEST_VERSION` 을 고친다.

## 옮기는 순서

1. Worker `lovecoach` 를 만들고 `lovecoach.craving.win` 에 연결(위 Git 연결 또는 `wrangler deploy`).
2. 비밀을 넣는다 — Vercel 프로젝트 mylovecoach 의 환경변수 이름 그대로(Settings → Variables and Secrets).
   `EXPO_PUBLIC_*` 는 빌드 때 쓰는 값이라 Worker 빌드 변수로 넣는다. 값은 사장님이 직접 붙여 넣는다.
3. `https://lovecoach.craving.win/` · `/kkti` · `/api/version?platform=ios` · `/api/coach`(토큰 없이 401) 확인.
4. 새 스토어 빌드의 `EXPO_PUBLIC_API_URL`(eas.json·워크플로)을 `https://lovecoach.craving.win` 으로 — 이미 깔린 앱은
   계속 `mylovecoach.vercel.app` 을 부르므로 Vercel 쪽은 앱 업데이트가 퍼질 때까지 그대로 두거나 프록시로 바꾼다.
5. 크론 넘기기: Worker 에 `CF_CRONS=on` 을 켜는 것과 `vercel.json` 의 `crons` 를 지우는 것을 **같은 때에** (둘 다 돌면 텔레그램 보고가 두 번).

KKTI 공유 주소(`KKTI_SITE`)의 기본값은 2026-12-23 에 새 주소로 바꿨다(앱은 다음 스토어 빌드부터, 웹은 배포 즉시). 「주소를 바꾸면 예전 주소에서 테스트한 사람이
웹에서 「내 결과」로 인식되지 않는다」던 걱정은 옛 주소가 열리지 않아 뜻이 없어졌다. 앱에서 테스트한 사람은 기기에 저장돼 있어 처음부터 영향이 없다.
