"""아이폰 최신 버전을 운영 서버(Cloudflare Worker)에 알려 준다 — uptime.yml 이 10분마다 부른다.

애플은 Cloudflare Workers 에서 오는 앱스토어 공개 조회(itunes.apple.com/lookup·apps.apple.com)를 모두 403 으로 거절한다
(2026-12-21 확인 — 결제 확인 api.storekit.itunes.apple.com·애플 로그인 appleid.apple.com 은 정상). 그래서 12-19 이전 뒤
/api/version?platform=ios 가 계속 503 이었다. 조회가 되는 바깥(GitHub Actions)에서 읽어, 버전이 바뀐 때에만
Worker 비밀값 IOS_LATEST_VERSION 을 고친다 (api/version.ts 는 iOS 에서 이 값을 공개 조회보다 먼저 쓴다).

- 출시 6시간 뒤부터 알린다 (api/version.ts RELEASE_SETTLE_MS 와 같은 규칙)
- 서버가 스스로 조회에 성공해 같은 버전으로 답해도(x-version-source: store) 값을 넣어 둔다 — 애플이 막는지는 Cloudflare 지점마다 달라
  미국(GitHub)에서 부르면 200, 한국에서 부르면 503 이었다 (2026-12-21)
- 버전은 올리기만 한다 — 애플 캐시가 옛 버전을 돌려줘도 내려가지 않게
- 애플 조회나 서버 확인이 안 되면 아무것도 바꾸지 않고 경고만 남긴다 (서버는 마지막으로 알던 버전으로 답한다)
- DRY_RUN=1: 바꾸지 않고 무엇을 할지만 적는다
"""

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime

IOS_APP_ID = '6813404855'
WORKER = 'lovecoach'
NAME = 'IOS_LATEST_VERSION'
SETTLE_SECONDS = 6 * 60 * 60
VERSION = re.compile(r'\d{1,4}(\.\d{1,4}){0,3}')
UA = 'mylovecoach-version-sync'


def request(url, headers=None, method='GET', body=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {'user-agent': UA, **(headers or {})}
    if data is not None:
        h['content-type'] = 'application/json'
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=h), timeout=20) as r:
            return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers
    except Exception as e:  # 연결 자체가 안 됨
        return 0, str(e).encode(), {}


def clean(value):
    value = value.strip() if isinstance(value, str) else ''
    return value if VERSION.fullmatch(value) else None


def parts(version):
    nums = [int(n) for n in version.split('.')]
    return nums + [0] * (4 - len(nums))


def settled_version(body, now):
    """조회 응답에서 출시 6시간이 지난 버전 (아직이거나 모르면 None)"""
    app = (json.loads(body).get('results') or [{}])[0]
    version = clean(app.get('version'))
    released = app.get('currentVersionReleaseDate')
    if not version or not isinstance(released, str):
        return None
    if now - datetime.fromisoformat(released.replace('Z', '+00:00')).timestamp() < SETTLE_SECONDS:
        print(f'앱스토어 {version} — 나온 지 6시간이 안 돼 아직 알리지 않음')
        return None
    return version


def needs_update(store, server, source='env'):
    if not store or not server:
        return bool(store)
    # 넣어 둔 값(env)이 아니라 그 지점이 직접 조회한 답이면, 같은 버전이라도 값을 넣는다
    return parts(store) > parts(server) or (source != 'env' and parts(store) == parts(server))


def server_version(base, token):
    """서버가 지금 알리는 아이폰 버전 — (확인됨?, 버전, 어디서 읽었는지)"""
    status, body, headers = request(f'{base}/api/version?platform=ios', {'x-app-token': token} if token else {})
    if status == 503:  # 서버가 버전을 모른다고 답함
        return True, None, 'none'
    if status != 200:
        print(f'::warning::서버 버전 확인 실패 ({status}) — 이번에는 건너뜀')
        return False, None, 'none'
    return True, clean(json.loads(body).get('latest')), headers.get('x-version-source') or 'none'


def main():
    base = os.environ.get('API_URL') or 'https://lovecoach.craving.win'
    token = os.environ.get('APP_TOKEN', '')
    now = time.time()
    # 같은 주소의 답은 애플 캐시에 오래 남는다 (api/version.ts lookupUrl) — 10분마다 바뀌는 값을 붙인다
    status, body, _ = request(f'https://itunes.apple.com/lookup?id={IOS_APP_ID}&country=kr&_={int(now // 600)}')
    if status != 200:
        print(f'::warning::앱스토어 공개 조회 실패 ({status}) — 서버는 마지막으로 알던 버전을 계속 씁니다')
        return 0
    store = settled_version(body, now)
    ok, server, source = server_version(base, token)
    print(f'아이폰 버전: 앱스토어 {store} · 서버 {server} ({source})')
    if not ok or not needs_update(store, server, source):
        return 0
    if os.environ.get('DRY_RUN'):
        print(f'(시험) {NAME} 을 {store} 로 바꿀 차례')
        return 0

    account, cf_token = os.environ.get('CLOUDFLARE_ACCOUNT_ID'), os.environ.get('CLOUDFLARE_API_TOKEN')
    if not account or not cf_token:
        print('::warning::CLOUDFLARE_API_TOKEN·CLOUDFLARE_ACCOUNT_ID 가 없어 서버에 알리지 못했어요')
        return 1
    status, body, _ = request(
        f'https://api.cloudflare.com/client/v4/accounts/{account}/workers/scripts/{WORKER}/secrets',
        {'authorization': f'Bearer {cf_token}'}, 'PUT', {'name': NAME, 'text': store, 'type': 'secret_text'},
    )
    if status != 200:
        try:
            why = '; '.join(str(e.get('message')) for e in json.loads(body).get('errors') or [])[:200]
        except Exception:
            why = ''
        print(f'::warning::{NAME} 넣기 실패 ({status}) {why}')
        return 1
    for _ in range(10):  # 새 값이 퍼지는 데 몇 초 걸린다
        time.sleep(3)
        _, server, source = server_version(base, token)
        if server == store and source == 'env':
            print(f'서버가 이제 아이폰 {store} 를 알립니다')
            return 0
    print(f'::warning::{NAME} 을 {store} 로 넣었지만 서버가 아직 {server} ({source}) 로 답해요')
    return 1


if __name__ == '__main__':
    sys.exit(main())
