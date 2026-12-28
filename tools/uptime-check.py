"""서비스 감시 (uptime.yml) — 나만의 연애코치 운영 서버가 멈추면 알린다.

11-20 오후 Vercel 지출 예산 100% 로 팀 프로젝트가 통째로 일시 정지(DEPLOYMENT_PAUSED)됐는데
이틀 가까이 아무도 몰랐다. Vercel 이 멈추면 Vercel 안의 알림(텔레그램 일일 보고 cron)도 같이 멈추므로
바깥(GitHub Actions)에서 확인한다.

- 매번(10분마다 — uptime.yml 이 회차 끝에 다음 회차를 직접 부른다): 웹(200), 앱 버전 API(앱 토큰, 200). 30분마다: 실제 코칭 1번 — 지금 앱과 같은 3사 동의(anthropic,openai,google).
  서버는 이 감시(UA sendit-uptime)에 싼 모델(Claude Haiku, 1회 약 4원)로 답한다 (기기 번호 없이 보내 코칭 기록·통계에 남지 않음)
  ⚠ 12-23 까지는 예전 앱 동의 순서(google 먼저)로 보내 Gemini 3.5 Flash(1회 20~30원)를 하루 144번 불렀다 — 이용자보다 감시가 돈을 더 써서
  12-18 비즈라우터 키 한도(월 6만 원)가 차고 코칭이 26시간 멈췄다. 여기 부르는 횟수·순서를 늘릴 때는 하루 비용(횟수 × 1회 값)을 먼저 계산할 것
- AI 를 부르는 확인은 돈이 들어서 드물게 한다 (2026-12-23 — 감시가 AI 비용의 절반 가까이였다. 한 달 약 2만 9천 원 → 약 7천 원):
  코칭은 30분마다, 속마음·영어판·일본어판은 6시간마다(한국 3·9·15·21시), 예전 앱 경로(Gemini 만)는 하루 한 번(오전 10시대). 웹·버전 확인은 그대로 매번
  앞 회차가 실패했거나 사람이 직접 돌리면 모두 본다 — 멈춰 있는 동안은 전처럼 10분마다 알리고, 풀리면 다음 회차에 「복구」를 알린다
  실제 이용자의 요청이 실패하면 서버가 감시를 기다리지 않고 바로 알린다 (api/coach.ts)
  12-07 사슬로 바꾼 뒤로는 모든 회차가 workflow_dispatch 라 매번 다 돌았다 — 사슬이 부른 회차는 CHAINED 로 구분한다 (12-13)
- 서버는 답했는데(200) 답장이 비었거나 한글이 섞인 경우는 한 번 더 확인하고, 두 번 다 그러면 알린다
  (12-07~13 알림 11건이 모두 영어판에서 한 번 튄 것이었다. 서버도 이런 답은 스스로 다시 부른다 — api/coach.ts)
- SAMPLE=N: 감시 대신 대화를 붙여 넣은 요청을 N번 보내 답장이 빠지는 비율을 잰다 (고치기 전·후 비교용, 알림 없음)
- 문제가 있으면 텔레그램으로 알리고(비밀값이 있을 때) 작업을 실패로 끝낸다 → GitHub 실패 메일도 간다
- 멈춰 있는 동안은 회차마다(10분마다) 계속 알리고, 풀리면 「복구」를 알린다 (2026-11-26 사용자 요청)
- AI 회사 하나가 실패하고 다른 회사가 대신 답한 경우는 코치 서버가 바로 따로 알린다 (api/coach.ts)

출력에 토큰·응답 본문 전체를 찍지 않는다.
"""

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

BASE = os.environ.get('API_URL') or 'https://lovecoach.craving.win'
# 1.6.3 까지의 앱이 부르는 옛 주소 — 새 주소로 넘기는 중계만 남아 있다. 새 주소를 쓰는 앱이 다 퍼질 때까지 본다.
# 12-19 이전 뒤 감시가 새 주소만 봐서, 12-20 18:21 Vercel 무료 한도 초과로 여기가 402 가 됐는데 25시간 동안 몰랐다
OLD_BASE = 'https://mylovecoach.vercel.app'
# 저장소 변수 OLD_URL_DOWN_KNOWN=1 — 옛 주소가 막힌 것을 알고 두는 동안(2026-12-21 Vercel 결제 없이 새 주소를 쓰는 1.6.4 를 제출함, 해제 예정 2027-01-19).
# 옛 주소만 문제면 하루 한 번(오전 10시대 첫 회차)만 알리고 성공으로 끝낸다. 다른 문제가 있으면 전처럼 바로 알린다. 풀리면 변수를 지운다
OLD_URL_DOWN_KNOWN = os.environ.get('OLD_URL_DOWN_KNOWN') == '1'
APP_TOKEN = os.environ.get('APP_TOKEN', '')
UA = 'sendit-uptime'


def call(path, method='GET', body=None, headers=None, timeout=60, base=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {'user-agent': UA, **(headers or {})}
    if data is not None:
        h['content-type'] = 'application/json'
    req = urllib.request.Request((base or BASE) + path, data=data, method=method, headers=h)
    started = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers, r.read(), time.time() - started
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read(), time.time() - started
    except Exception as e:  # 연결 자체가 안 됨
        return 0, {}, str(e).encode(), time.time() - started


def previous_conclusion():
    """이 작업의 바로 앞 회차 결과 (success/failure/None)"""
    try:
        out = subprocess.run(
            ['gh', 'run', 'list', '--workflow', 'uptime.yml', '--limit', '10', '--json', 'conclusion,status,databaseId'],
            capture_output=True, text=True, check=True,
        ).stdout
        me = os.environ.get('GITHUB_RUN_ID')
        for run in json.loads(out):
            if str(run.get('databaseId')) == me or run.get('status') != 'completed':
                continue
            # 사슬(uptime.yml)이 겹칠 때 기다리던 회차는 「취소」로 끝난다 — 성공·실패로 끝난 회차만 본다
            if run.get('conclusion') not in ('success', 'failure'):
                continue
            return run.get('conclusion')
    except Exception:
        return None
    return None


def telegram(text, silent=False):
    token, chat = os.environ.get('TG_TOKEN'), os.environ.get('TG_CHAT')
    if not token or not chat:
        print('텔레그램 비밀값이 없어 메시지는 건너뜀 (작업 실패 메일만)')
        return
    req = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendMessage',
        data=json.dumps({'chat_id': chat, 'text': text, 'disable_web_page_preview': True, 'disable_notification': silent}).encode(),
        headers={'content-type': 'application/json'},
    )
    try:
        urllib.request.urlopen(req, timeout=20).read()
        print('텔레그램 알림 보냄')
    except Exception as e:
        print('텔레그램 알림 실패:', type(e).__name__)


def coach(body, consent, lang=None):
    """코칭 한 번 → (상태 코드, 분석 결과, 답한 AI, 걸린 초, 오류 문구)"""
    headers = {'x-app-token': APP_TOKEN, 'x-ai-consent': consent, **({'x-app-lang': lang} if lang else {})}
    status, _, raw, sec = call('/api/coach', 'POST', body, headers, timeout=90)
    try:
        data = json.loads(raw)
    except Exception:
        data = {}
    return status, data.get('analysis') or {}, str(data.get('provider') or ''), sec, str(data.get('error') or '')[:80]


def has_hangul(value):
    return any('가' <= ch <= '힣' for ch in json.dumps(value, ensure_ascii=False))


# 대화를 붙여 넣기만 한 요청들 (따로 「답장 추천해줘」라고 쓰지 않음) — 모두 지어낸 대화
SAMPLES = [
    ('en', "Me: are you free this friday? there's a new rooftop bar i wanna try\nEmma: haha maybe 👀\nEmma: depends who's asking"),
    ('en', 'Me: how was the concert??\nEmma: so good omg\nEmma: you should have come'),
    ('ko', '나: 이번 주 금요일에 시간 돼? 새로 생긴 루프탑 가 보고 싶어서\n지은: ㅋㅋㅋ 글쎄 👀\n지은: 누구랑 가느냐에 따라 다르지'),
    ('ko', '나: 콘서트 어땠어??\n지은: 진짜 대박이었어\n지은: 너도 왔어야 했는데'),
]


def sample(total):
    from concurrent.futures import ThreadPoolExecutor

    def one(i):
        lang, text = SAMPLES[i % len(SAMPLES)]
        body = {
            'crush': {'name': 'Emma' if lang == 'en' else '지은', 'gender': 'female', 'relationship': 'talking', 'style': [], 'notes': ''},
            'user': {'name': '', 'gender': 'male', 'style': []},
            'tone': 'natural',
            'text': text,
            'remember': False,
            **({'lang': 'en'} if lang == 'en' else {}),
        }
        status, a, provider, sec, err = coach(body, 'anthropic,openai,google', 'en' if lang == 'en' else None)
        return i % len(SAMPLES), lang, status, a, provider, sec, err

    with ThreadPoolExecutor(3) as pool:
        rows = list(pool.map(one, range(total)))
    for k, (lang, text) in enumerate(SAMPLES):
        mine = [r for r in rows if r[0] == k]
        ok = [r for r in mine if r[2] == 200]
        empty = [r for r in ok if not r[3].get('replies')]
        mixed = [r for r in ok if lang == 'en' and has_hangul(r[3])]
        sec = sorted(r[5] for r in ok)
        print(f'대화 {k + 1}({lang}): {len(mine)}번 중 성공 {len(ok)} · 답장 빠짐 {len(empty)} · 한글 섞임 {len(mixed)} · 가운데 시간 {sec[len(sec) // 2] if sec else 0:.1f}초')
        for r in empty + mixed:
            a = r[3]
            print(f'  ↳ {r[4]} {r[5]:.1f}초 온도 {a.get("temperature")} 주의 {len(a.get("warnings") or [])}개 답장 {len(a.get("replies") or [])}개 · 요약: {str(a.get("summary") or "")[:160]} · 다음: {str(a.get("nextStep") or "")[:120]}')
        for r in mine:
            if r[2] != 200:
                print(f'  ↳ 실패 {r[2]} {r[6]}')


def ai_checks(now, manual, broken):
    """이번 회차에 AI 를 부르는 확인 → (코칭, 속마음·영어·일본어까지, 예전 앱 경로)

    now 는 UTC. 회차는 약 9분 30초 간격이라 10분 폭이면 그 안에 한 번은 온다
    """
    first = now.tm_min < 10
    legacy = manual or (now.tm_hour == 1 and (first or broken))  # 1회 20~30원 — 한국 오전 10시대에 한 번만
    full = manual or broken or (first and now.tm_hour % 6 == 0)  # 한국 3·9·15·21시
    return full or legacy or now.tm_min % 30 < 10, full, legacy


def main():
    if int(os.environ.get('SAMPLE') or 0) > 0:
        sample(min(60, int(os.environ['SAMPLE'])))
        return
    problems = []
    # 서버는 답했는데 답 내용만 모자란 문제 — 알림에 「서버는 살아 있음」이라고 적는다
    soft = []
    # 「새 버전 안내」만 못 하는 문제 — 앱을 쓰는 데는 지장이 없다
    version_only = []

    status, headers, body, _ = call('/')
    if status != 200:
        why = headers.get('x-vercel-error') if hasattr(headers, 'get') else None
        problems.append(f'웹 {status}' + (f' ({why})' if why else ''))

    # 이미 깔린 앱이 쓰는 옛 주소가 새 서버까지 닿는지
    old_url = False
    if BASE != OLD_BASE:
        status, headers, _, _ = call('/api/version?platform=android', headers={'x-app-token': APP_TOKEN} if APP_TOKEN else {}, base=OLD_BASE)
        if status != 200:
            why = headers.get('x-vercel-error') if hasattr(headers, 'get') else None
            problems.append(f'옛 주소({OLD_BASE.split("//")[1]}) {status}' + (f' ({why})' if why else '') + ' — 이미 깔린 앱이 서버에 못 닿아요')
            old_url = True
        else:
            print('옛 주소 중계 정상')

    # 두 플랫폼의 최신·최소(강제 업데이트) 버전을 남긴다 — 12-02 아이폰은 애플 조회 캐시 때문에 새 버전이 늦게 보였다
    for plat in ('android', 'ios'):
        status, headers, body, _ = call(f'/api/version?platform={plat}', headers={'x-app-token': APP_TOKEN} if APP_TOKEN else {})
        if status != 200:
            why = headers.get('x-vercel-error') if hasattr(headers, 'get') else None
            problems.append(f'버전 API({plat}) {status}' + (f' ({why})' if why else ''))
            version_only.append(problems[-1])
            continue
        try:
            v = json.loads(body)
            print(f'버전 {plat}: 최신 {v.get("latest")} · 최소 {v.get("min")}')
        except Exception:
            pass

    prev = previous_conclusion()
    chained = os.environ.get('CHAINED') == 'true'
    manual = os.environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch' and not chained
    coach_now, full, legacy = ai_checks(time.gmtime(), manual, prev == 'failure')
    if APP_TOKEN and not coach_now:
        print('AI 확인은 이번 회차에 쉼 (30분마다)')
    if APP_TOKEN and coach_now:
        req = {
            'crush': {'name': '점검', 'gender': 'female', 'relationship': 'talking', 'style': [], 'notes': ''},
            'user': {'name': '감시', 'gender': 'male', 'style': []},
            'tone': 'natural',
            'text': '어제 영화 재밌었다고 톡이 왔어. 뭐라고 답하지?',
            'remember': False,
        }
        paths = [('AI 코칭', 'anthropic,openai,google')]
        if legacy:
            paths.append(('예전 앱 AI 코칭(Gemini)', 'google'))
        for label, consent in paths:
            status, _, body, sec = call('/api/coach', 'POST', req, {'x-app-token': APP_TOKEN, 'x-ai-consent': consent}, timeout=90)
            replies = 0
            provider = ''
            try:
                data = json.loads(body)
                replies = len((data.get('analysis') or {}).get('replies') or [])
                provider = str(data.get('provider') or '')
            except Exception:
                pass
            if status != 200 or replies == 0:
                try:
                    err = str(json.loads(body).get('error') or '')[:80]
                except Exception:
                    err = ''
                problems.append(f'{label} {status}' + (f' · {err}' if err else ''))
            else:
                print(f'{label} 정상 ({sec:.1f}초, 답장 {replies}개, 답한 AI {provider or "?"})')

        # 속마음(mode mind) — 12-02 추가: 11-29 안드로이드에서 속마음만 연달아 실패했는데 감시는 코칭만 봐서 알 수 없었다
        if full:
            mind = {'mode': 'mind', 'situation': '썸남이 하루 종일 답이 없다가 밤에 「오늘 바빴어 ㅠ」라고만 보냈어', 'perspective': 'male', 'user': {'gender': 'female'}}
            status, _, body, sec = call('/api/coach', 'POST', mind, {'x-app-token': APP_TOKEN, 'x-ai-consent': 'anthropic,openai,google'}, timeout=90)
            headline = ''
            try:
                headline = str((json.loads(body).get('result') or {}).get('headline') or '')
            except Exception:
                pass
            if status != 200 or not headline:
                try:
                    err = str(json.loads(body).get('error') or '')[:80]
                except Exception:
                    err = ''
                problems.append(f'속마음 {status}' + (f' · {err}' if err else ''))
            else:
                print(f'속마음 정상 ({sec:.1f}초) — {headline[:40]}')

        # 영어판(My Love Coach, 2026-11-27~) — 설명은 영어, 답장은 대화 언어(여기선 영어)로 오는지. 한글이 섞이면 문제로 본다
        if full:
            en = {
                'crush': {'name': 'Emma', 'gender': 'female', 'relationship': 'talking', 'style': [], 'notes': ''},
                'user': {'name': '', 'gender': 'male', 'style': []},
                'tone': 'natural',
                'text': SAMPLES[0][1],
                'remember': False,
                'lang': 'en',
            }
            for attempt in range(2):
                status, analysis, _, sec, err = coach(en, 'anthropic,openai,google', 'en')
                replies = analysis.get('replies') or []
                hangul = has_hangul(analysis)
                if status == 200 and replies and not hangul:
                    print(f'영어판 AI 코칭 정상 ({sec:.1f}초, 답장 {len(replies)}개)')
                    print(f'  요약: {str(analysis.get("summary") or "")[:160]}')
                    for r in replies[:3]:
                        print(f'  - {str(r.get("text") or "")[:120]}')
                    break
                what = f'영어판 AI 코칭 {status}' + (f' · {err}' if err else '') + (' · 한글 섞임' if hangul else '') + ('' if replies else ' · 답장 없음')
                if status != 200:
                    problems.append(what)
                    break
                # 답은 왔는데 내용만 모자라면 한 번 더 — 두 번 다 그러면 알린다
                if attempt == 0:
                    print(f'⚠ {what} — 한 번 더 확인합니다 (요약: {str(analysis.get("summary") or "")[:160]})')
                else:
                    problems.append(what + ' (두 번 연속)')
                    soft.append(problems[-1])

            # 세계판 다른 언어(일본어) — 설명이 일본어(가나)로 오고 한글이 없는지
            ja = dict(en, text='私: 金曜の夜あいてる？新しいバー行ってみたくて\nEmma: えーどうしよっかな😏\nEmma: 誰と行くかによるかも', lang='ja')
            ja['crush'] = dict(en['crush'], name='Emma')
            status, _, body, sec = call('/api/coach', 'POST', ja, {'x-app-token': APP_TOKEN, 'x-ai-consent': 'anthropic,openai,google', 'x-app-lang': 'ja'}, timeout=90)
            analysis = {}
            try:
                analysis = json.loads(body).get('analysis') or {}
            except Exception:
                pass
            replies = analysis.get('replies') or []
            text = json.dumps(analysis, ensure_ascii=False)
            hangul = any('가' <= ch <= '힣' for ch in text)
            kana = any('぀' <= ch <= 'ヿ' for ch in str(analysis.get('summary') or ''))
            if status != 200 or not replies or hangul or not kana:
                # 알림 없이 기록만 (세계판 다른 언어 확인을 다듬는 중 — 2026-11-27)
                print(f'⚠ 일본어판 AI 코칭 {status}' + (' · 한글 섞임' if hangul else '') + ('' if kana else ' · 설명이 일본어가 아님') + ('' if replies else ' · 답장 없음'))
                print(f'  응답 앞부분: {body[:600]!r}')
            else:
                print(f'일본어판 AI 코칭 정상 ({sec:.1f}초, 답장 {len(replies)}개)')
                print(f'  요약: {str(analysis.get("summary") or "")[:160]}')
                for r in replies[:3]:
                    print(f'  - {str(r.get("text") or "")[:120]}')

    now = time.strftime('%m-%d %H:%M', time.gmtime(time.time() + 9 * 3600))
    if OLD_URL_DOWN_KNOWN and old_url and len(problems) == 1:
        print('알고 있는 문제(옛 주소)만 있음:', problems[0])
        kst = time.gmtime(time.time() + 9 * 3600)
        if kst.tm_hour == 10 and kst.tm_min < 11:
            telegram('ℹ️ 연애코치 옛 주소가 아직 막혀 있어요 (하루 한 번)\n1.6.3 이하 앱만 못 써요. 새 서버는 정상이에요', silent=True)
        return
    if problems:
        print('문제:', ' / '.join(problems))
        # 처음 멈췄을 때 바로 알리고, 그대로 멈춰 있으면 30분에 한 번(앱을 쓰는 데 지장이 없으면 한 시간에 한 번)만 짧게 (12-19~21 에 같은 알림이 약 380통 갔다)
        lines = '\n'.join('· ' + p for p in problems)
        if prev == 'failure':
            # 회차는 10분 안쪽 간격으로 돈다 — 매시 0분·30분 뒤 첫 회차만 보낸다. 앞 회차와 다른 고장이 새로 나도 이때 알 수 있다
            minor = set(problems) <= set(soft) | set(version_only)
            if time.gmtime().tm_min % (60 if minor else 30) < 10:
                telegram(f'🚨 연애코치 아직 멈춰 있어요 ({now})\n{lines}')
            else:
                print('계속 멈춰 있음 — 알림은 30분~1시간에 한 번')
            sys.exit(1)
        if len(soft) == len(problems):
            hint = '👉 서버는 살아 있어요. AI 답 내용만 모자란 문제예요'
        elif len(version_only) == len(problems):
            hint = '👉 앱은 정상이에요. 「새 버전이 나왔어요」 안내만 멈췄어요'
        else:
            hint = '👉 옛 주소가 402 면 Vercel 요금제·한도 확인\n' if old_url else ''
            hint += '👉 서버가 안 열리면 Cloudflare 의 lovecoach 확인\n👉 크레딧 소진이면 AI 회사(비즈라우터 등) 충전'
        telegram(f'🚨 연애코치 이상 ({now})\n{lines}\n\n{hint}')
        sys.exit(1)
    print('정상')
    if prev == 'failure':
        telegram(f'✅ 연애코치 다시 정상이에요 ({now})')


if __name__ == '__main__':
    main()
