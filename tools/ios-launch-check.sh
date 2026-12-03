#!/bin/bash
# 아이폰 「들어가면 튕긴다」 재현 점검 — .github/workflows/ios-launch-check.yml 이 부른다 (macOS 러너 전용).
# 사용: bash tools/ios-launch-check.sh <시뮬레이터용 .app 경로> <결과 폴더>
# 러너에 있는 iOS 시뮬레이터 런타임마다 ① 처음 설치 → 실행 ② 다시 실행 3번 ③ 지우고 다시 설치 → 실행 ④ 주요 화면 주소 열기 를 하고
# 앱 프로세스가 살아 있는지, 충돌 기록(.ips), 앱 로그, 화면 캡처를 <결과 폴더> 에 남긴다. 요약은 <결과 폴더>/summary.md.
set -uo pipefail
APP="${1:-}"
OUT="${2:-out}"
BID="${BUNDLE_ID:-app.mylovecoach.ios}"
mkdir -p "$OUT/shots" "$OUT/crash" "$OUT/logs"
SUMMARY="$OUT/summary.md"

if [ -z "$APP" ] || [ ! -d "$APP" ]; then
  echo "- 빌드 결과(.app)를 찾지 못했습니다: '$APP'" > "$SUMMARY"
  exit 1
fi
PROC="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Info.plist")"
VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Info.plist" 2>/dev/null || echo '?')"
echo "앱: $APP (실행 파일 $PROC, 버전 $VER)"
{
  echo "앱 버전 $VER · 실행 파일 $PROC"
  echo
  echo "| 시뮬레이터 | 단계 | 결과 |"
  echo "|---|---|---|"
} > "$SUMMARY"

DIAG="$HOME/Library/Logs/DiagnosticReports"
mkdir -p "$DIAG"
FAILS=0

xcrun simctl list runtimes -j > "$OUT/logs/runtimes.json"
# 사용할 수 있는 iOS 런타임 + 그 런타임이 받는 아이폰 기종 하나(Pro 우선)
PAIRS="$(python3 - "$OUT/logs/runtimes.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
for r in d.get('runtimes', []):
    if not r.get('isAvailable') or r.get('platform') != 'iOS':
        continue
    phones = [t for t in r.get('supportedDeviceTypes', []) if t.get('productFamily') == 'iPhone']
    if not phones:
        continue
    pro = [t for t in phones if 'Pro' in t['name'] and 'Max' not in t['name']]
    pick = (pro or phones)[-1]
    print(f"{r['identifier']}|{pick['identifier']}|{r['name']} · {pick['name']}")
PY
)"
echo "런타임:"; echo "$PAIRS"
if [ -z "$PAIRS" ]; then echo "| - | 시뮬레이터 | 사용할 수 있는 iOS 런타임 없음 |" >> "$SUMMARY"; exit 1; fi

alive() { kill -0 "$1" 2>/dev/null; }

# 앱을 띄우고 기다린 뒤 살아 있는지 본다. $1=UDID $2=이름표 $3=기다릴 초
launch_and_wait() {
  local udid="$1" tag="$2" wait="$3" out pid
  out="$(xcrun simctl launch "$udid" "$BID" 2>&1)"
  pid="$(echo "$out" | awk -F': ' '/: [0-9]+$/ {print $2}' | tail -1)"
  if [ -z "$pid" ]; then echo "실행 실패: $out"; return 2; fi
  local t=0
  while [ "$t" -lt "$wait" ]; do
    sleep 1; t=$((t + 1))
    if ! alive "$pid"; then echo "죽음 ${t}초"; return 1; fi
  done
  xcrun simctl io "$udid" screenshot "$OUT/shots/$tag.png" >/dev/null 2>&1 || true
  echo "살아 있음 (${wait}초)"
  return 0
}

record() { # $1=시뮬레이터 $2=단계 $3=결과 $4=코드
  echo "| $1 | $2 | $3 |" >> "$SUMMARY"
  [ "$4" = "0" ] || FAILS=$((FAILS + 1))
}

while IFS='|' read -r RT DT LABEL; do
  [ -z "$RT" ] && continue
  SAFE="$(echo "$LABEL" | tr -c 'A-Za-z0-9.' '-')"
  echo "===== $LABEL ====="
  UDID="$(xcrun simctl create "check-$SAFE" "$DT" "$RT")" || { record "$LABEL" 만들기 "시뮬레이터 생성 실패" 1; continue; }
  xcrun simctl boot "$UDID"
  xcrun simctl bootstatus "$UDID" -b > /dev/null 2>&1
  MARK="$OUT/logs/.mark-$SAFE"; touch "$MARK"
  START="$(date '+%Y-%m-%d %H:%M:%S')"

  xcrun simctl install "$UDID" "$APP"
  r="$(launch_and_wait "$UDID" "$SAFE-1-first" 30)"; c=$?; record "$LABEL" "처음 설치 → 실행" "$r" $c
  for i in 1 2 3; do
    xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1; sleep 2
    r="$(launch_and_wait "$UDID" "$SAFE-2-again$i" 15)"; c=$?; record "$LABEL" "다시 실행 $i" "$r" $c
  done
  xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1
  xcrun simctl uninstall "$UDID" "$BID"; sleep 2
  xcrun simctl install "$UDID" "$APP"
  r="$(launch_and_wait "$UDID" "$SAFE-3-reinstall" 30)"; c=$?; record "$LABEL" "지우고 다시 설치 → 실행" "$r" $c
  # 주요 화면 — 홈·마이·연습·팁·결제·가입 (expo-router 주소, 탭 그룹 이름은 주소에 안 들어감)
  for route in "/" "/my" "/practice" "/tips" "/paywall?reason=quota" "/signup" "/welcome"; do
    pid="$(pgrep -nx "$PROC" || true)"
    xcrun simctl openurl "$UDID" "mylovecoach://${route#/}" >/dev/null 2>&1
    sleep 7
    name="$(echo "$route" | tr -c 'A-Za-z0-9' '_')"
    xcrun simctl io "$UDID" screenshot "$OUT/shots/$SAFE-4-route$name.png" >/dev/null 2>&1 || true
    if [ -n "$pid" ] && ! alive "$pid"; then record "$LABEL" "화면 $route" "죽음" 1
      xcrun simctl launch "$UDID" "$BID" >/dev/null 2>&1; sleep 8
    else record "$LABEL" "화면 $route" "살아 있음" 0; fi
  done

  xcrun simctl spawn "$UDID" log show --start "$START" --style compact --predicate "process == \"$PROC\"" > "$OUT/logs/app-$SAFE.log" 2>/dev/null || true
  grep -iE "fatal|exception|crash|Unhandled|TypeError|ReferenceError|RCTFatal|terminat|SIGABRT|EXC_" "$OUT/logs/app-$SAFE.log" | head -40 > "$OUT/logs/app-$SAFE-errors.log" || true
  find "$DIAG" -newer "$MARK" -type f \( -name "*.ips" -o -name "*.crash" \) -exec cp {} "$OUT/crash/" \; 2>/dev/null
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1; xcrun simctl delete "$UDID" >/dev/null 2>&1
done <<< "$PAIRS"

# 충돌 기록 요약 — 예외 종류·이유·튕긴 스레드 위쪽 프레임
CRASHES="$(ls "$OUT"/crash 2>/dev/null | wc -l | tr -d ' ')"
{
  echo
  echo "충돌 기록(.ips): $CRASHES 개 · 실패 단계: $FAILS 개"
} >> "$SUMMARY"
if [ "$CRASHES" != "0" ]; then
  python3 - "$OUT/crash" >> "$SUMMARY" <<'PY'
import json, os, sys
d = sys.argv[1]
for f in sorted(os.listdir(d)):
    p = os.path.join(d, f)
    try:
        raw = open(p, encoding='utf-8', errors='replace').read()
        head, _, body = raw.partition('\n')
        j = json.loads(body)
    except Exception as e:
        print(f"\n- {f}: 읽기 실패 {e}")
        continue
    ex = j.get('exception', {})
    term = j.get('termination', {})
    asi = j.get('asi', {})
    print(f"\n### {f}")
    print(f"- 예외: {ex.get('type')} {ex.get('signal')} {ex.get('subtype') or ''}")
    print(f"- 종료: {term.get('namespace')} {term.get('code')} {(term.get('indicator') or '')} {' / '.join(term.get('reasons') or [])[:300]}")
    for k, v in asi.items():
        print(f"- asi {k}: {' | '.join(v)[:500]}")
    images = j.get('usedImages', [])
    def frames(fr):
        out = []
        for x in fr[:12]:
            img = images[x.get('imageIndex', 0)].get('name', '?') if images else '?'
            out.append(f"{img} {x.get('symbol', '')}")
        return out
    leb = j.get('lastExceptionBacktrace')
    if leb:
        print("- 마지막 예외 스택:"); [print(f"  - {s}") for s in frames(leb)]
    ft = j.get('faultingThread')
    th = j.get('threads', [])
    if ft is not None and ft < len(th):
        print(f"- 튕긴 스레드 {ft} ({th[ft].get('queue') or th[ft].get('name') or ''}):")
        [print(f"  - {s}") for s in frames(th[ft].get('frames', []))]
PY
fi
echo "실패 단계 $FAILS · 충돌 기록 $CRASHES"
exit 0
