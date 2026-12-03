# My Love Coach (영어판) 1.6 스토어 이미지

`en-1.5/` 과 같은 제목·배치에, 1.6.0 의 10월 말풍선 아이콘(`assets/images/brand-mark.png`)과 아이콘 색(#2F86EA → #5F8DF2 → #A594F9)을 넣고
센딧 3D 아이콘·쪽 번호를 뺀 세트입니다. 원본 화면(`raw/`)은 새 하늘색 화면으로 다시 찍었습니다.
12-03 1.6.1 에서 화면 색을 1.6.0 이전 최신 테마(파랑 #3D63F5 → 보라)로 되돌려, 원본 화면과 결과물을 그 테마로 다시 찍었습니다(틀 색·아이콘은 그대로).

| 위치 | 규격 | 수량 |
| --- | --- | --- |
| `ios-6.7-framed/` | 1290 × 2796 | 6장 |
| `play-framed/` | 1242 × 2208 | 6장 |
| `feature-graphic-1024x500.png` | 1024 × 500 | 1장 |
| `board.png` · `board-play.png` | | 한눈에 보기 |
| `raw/` | 1290 × 2796 | 영어 원본 화면 6장 |

## 원본 화면 다시 찍기

```powershell
$env:LANG_SHOT = 'en'; $env:TWEMOJI = '<twemoji.woff2 경로>'; $env:FRESH = '1'
node docs/store-assets/mylovecoach-1.6/_capture/capture-en.mjs
```

(데모 웹 `EXPO_PUBLIC_DEMO_MODE=1 npx expo start --web --port 8131`, 기기 상태는 `mylovecoach-1.6/_capture/data-en.mjs` — en-1.5 와 같은 Alex·Emma)

## 렌더·검수

```powershell
node docs/store-assets/en-1.6/_source/build.mjs
$manifest = Get-Content -LiteralPath 'docs/store-assets/en-1.6/_source/manifest.json' -Raw | ConvertFrom-Json
$renderArgs = @()
foreach ($job in $manifest.jobs) { $renderArgs += @($job.html, $job.png, [string]$job.width, [string]$job.height) }
& node 'C:/Users/shsop/mylovecoach-codex-tools/render.mjs' @renderArgs
node docs/store-assets/en-1.6/_source/verify.mjs
```
