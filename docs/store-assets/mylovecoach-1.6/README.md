# 나만의 연애코치 1.6 스토어 이미지 (한국어)

2026-12-03 이름·아이콘·색을 결제 나던 때의 「나만의 연애코치」로 되돌린 1.6.0(PR #157)에 맞춘 세트입니다.
`sendit-1.1/` 과 같은 틀(아이폰 틀·Pretendard)에 이름 「나만의 연애코치」, 10월 말풍선 아이콘(`assets/images/brand-mark.png`),
10월 아이콘 색(#2F86EA → #5F8DF2 → #A594F9)을 넣었습니다. 센딧 3D 아이콘과 쪽 번호는 뺐습니다.
12-03 1.6.1 에서 화면 색을 1.6.0 이전 최신 테마(파랑 #3D63F5 → 보라)로 되돌려, 원본 화면(`raw/`)과 결과물을 그 테마로 다시 찍었습니다(틀 색·아이콘은 그대로).

## 결과물

| 위치 | 규격 | 수량 |
| --- | --- | --- |
| `ios-6.7-framed/` | 1290 × 2796 | 6장 (App Store 6.7") |
| `play-framed/` | 1242 × 2208 | 6장 (Play 휴대전화) |
| `feature-graphic-1024x500.png` | 1024 × 500 | 1장 (Play 그래픽 이미지) |
| `board.png` · `board-play.png` | | 한눈에 보기 |
| `raw/` | 1290 × 2796 | 새 화면 원본 6장 |

| 장 | 제목 | 화면 |
| --- | --- | --- |
| 1 | 캡처 한 장으로 / **완성하는 답장** (+ 고려대 연구진 배지) | 홈 |
| 2 | 뭐라고 보낼지, / **답장 3가지**로 | 채팅방 답장 3가지·성공 확률 |
| 3 | 그 사람 마음, / **몇 %**일까? | 관심 있을 가능성·호감 온도 |
| 4 | 지난 대화도 / **코치가 기억**해요 | 코치가 기억하는 이야기 시트 |
| 5 | 우리 사이, / **호감 온도**로 봐요 | 상대 분석 보고서 |
| 6 | 연애가 더 / **재밌어지는** 것들 | 탐색 탭 |

## 원본 화면(raw) 다시 찍기

데모 웹(`EXPO_PUBLIC_DEMO_MODE=1 npx expo start --web --port 8131`)을 Edge 헤드리스로 430×932 @3x 로 찍습니다(en-1.5 도구를 한국어·영어 겸용으로 옮김).
기기 상태(사용자 민준, 상대 수연·하은·지민 — `_capture/data-ko.mjs`)를 심고, 수연 채팅방에서 실제 데모 흐름으로 답장을 받은 뒤(`final-state-ko.json`) 화면마다 찍습니다.
데모 응답의 「(데모 샘플)」 표시는 빼고 찍습니다. 상태 표시줄(9:41)·홈 막대는 덧그림, 이모지는 Twemoji(`TWEMOJI` 환경 변수로 경로).

```powershell
$env:TWEMOJI = '<twemoji.woff2 경로>'   # 없으면 시스템 이모지
$env:FRESH = '1'                        # 데모 흐름부터 다시 (없으면 final-state-ko.json 재사용)
node docs/store-assets/mylovecoach-1.6/_capture/capture-ko.mjs
```

## 렌더·검수 (저장소 루트, PowerShell)

```powershell
node docs/store-assets/mylovecoach-1.6/_source/build.mjs
$manifest = Get-Content -LiteralPath 'docs/store-assets/mylovecoach-1.6/_source/manifest.json' -Raw | ConvertFrom-Json
$renderArgs = @()
foreach ($job in $manifest.jobs) { $renderArgs += @($job.html, $job.png, [string]$job.width, [string]$job.height) }
& node 'C:/Users/shsop/mylovecoach-codex-tools/render.mjs' @renderArgs
node docs/store-assets/mylovecoach-1.6/_source/verify.mjs
```

`verify.mjs` 는 sendit-1.1 검사(규격·이미지·폰트 로드·글자가 캔버스 안·제목 폭 80% 이내·화면 비율·위 여백·원본 해시)에 「센딧/Sendit 없음」을 더해 `qa-report.json` 에 남깁니다.
