/**
 * api/member.ts DELETE(회원 탈퇴) — Apple 취소 확인·수동 안내 확인 → 데이터베이스 정리 → 로그인 계정 삭제 순서.
 * Supabase·카카오·Apple 은 fetch 를 가짜로 바꿔 어떤 요청이 나가는지만 본다.
 */
import { generateKeyPairSync, verify } from 'node:crypto';

import { cameFrom } from '../../api/_report-detail';
import handler, { signupPlatform } from '../../api/member';
import { APPLE_REVOKE_TIMEOUT_MS, appleClientSecret, appleUserId, kakaoUserId, revokeApple } from '../../api/_unlink';

interface FakeRes {
  statusCode: number;
  body?: { error?: string; deleted?: boolean } & Record<string, unknown>;
  setHeader: () => FakeRes;
  status: (code: number) => FakeRes;
  json: (body: FakeRes['body']) => FakeRes;
  end: () => FakeRes;
}

function fakeRes(): FakeRes {
  const res = { statusCode: 200 } as FakeRes;
  res.setHeader = () => res;
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  res.end = () => res;
  return res;
}

const USER_ID = '11111111-2222-3333-4444-555555555555';
const kakaoUser = {
  id: USER_ID,
  app_metadata: { provider: 'kakao' },
  identities: [{ provider: 'kakao', id: '4200001', identity_data: { sub: '4200001', provider_id: '4200001' } }],
};
const APPLE_SUB = '001234.abc';
const appleUser = { id: USER_ID, app_metadata: { provider: 'apple' }, identities: [{ provider: 'apple', id: APPLE_SUB, identity_data: {} }] };

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PRIVATE_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

/** Apple /auth/token 응답의 id_token — 서버는 서명을 보지 않고 sub 만 꺼낸다 */
const appleIdToken = (sub: string) =>
  [{ alg: 'RS256', kid: 'apple' }, { iss: 'https://appleid.apple.com', aud: 'app.mylovecoach.ios', sub }]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .concat('signature')
    .join('.');

const setAppleKeys = () => {
  process.env.APPLE_TEAM_ID = 'TEAM123456';
  process.env.APPLE_KEY_ID = 'KEY1234567';
  process.env.APPLE_PRIVATE_KEY = PRIVATE_PEM.replace(/\n/g, '\\n'); // 한 줄로 넣은 환경변수
};

const calls: { url: string; method: string; body?: string; headers?: Record<string, string> }[] = [];
let user: object = kakaoUser;
let memberDeleteOk = true;
/** Apple 이 코드를 바꿔 준 토큰의 주인 (null 이면 id_token 없이 응답) */
let appleTokenSub: string | null = APPLE_SUB;

function deleteReq(body?: unknown) {
  return { method: 'DELETE', body, query: {}, headers: { authorization: 'Bearer user-token' } } as never;
}

beforeEach(() => {
  calls.length = 0;
  user = kakaoUser;
  memberDeleteOk = true;
  appleTokenSub = APPLE_SUB;
  process.env.SUPABASE_URL = 'https://db.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  delete process.env.COACH_APP_TOKEN;
  delete process.env.KAKAO_ADMIN_KEY;
  delete process.env.APPLE_TEAM_ID;
  delete process.env.APPLE_KEY_ID;
  delete process.env.APPLE_PRIVATE_KEY;
  delete process.env.APPLE_CLIENT_ID;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  global.fetch = jest.fn(async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
    const u = String(url);
    const method = init.method ?? 'GET';
    calls.push({ url: u, method, body: init.body, headers: init.headers });
    const reply = (ok: boolean, json: unknown = {}, status = ok ? 200 : 500) => ({
      ok,
      status,
      text: async () => (json === undefined ? '' : JSON.stringify(json)),
      json: async () => json,
    });
    if (u.endsWith('/auth/v1/user')) return reply(true, user);
    if (u.endsWith('/rest/v1/rpc/member_link')) {
      const provider = (user as { app_metadata: { provider: string } }).app_metadata.provider;
      return reply(true, { new: true, bonus: true, provider, nickname: '테스트 회원', created_at: '2026-10-08T00:00:00Z' });
    }
    if (u.endsWith('/rest/v1/rpc/member_delete')) return memberDeleteOk ? reply(true, undefined, 204) : reply(false, { message: 'boom' });
    if (u.startsWith('https://appleid.apple.com/auth/token')) {
      return reply(true, { refresh_token: 'apple-refresh', ...(appleTokenSub ? { id_token: appleIdToken(appleTokenSub) } : {}) });
    }
    return reply(true, undefined);
  }) as unknown as typeof fetch;
});

const deletedAuthUser = () => calls.some((c) => c.method === 'DELETE' && c.url.includes(`/auth/v1/admin/users/${USER_ID}`));
const deletedMember = () => calls.some((c) => c.url.endsWith('/rest/v1/rpc/member_delete'));

it('POST /api/member는 Google의 기본 프로필·이메일로 회원을 연결한다', async () => {
  user = { id: USER_ID, app_metadata: { provider: 'google' }, user_metadata: { full_name: '테스트 회원' }, email: 'member@example.test' };
  const res = fakeRes();
  await handler({ method: 'POST', body: { deviceId: 'd_google_test' }, query: {}, headers: { authorization: 'Bearer user-token' } } as never, res as never);
  expect(res.statusCode).toBe(200);
  const linked = calls.find((c) => c.url.endsWith('/rest/v1/rpc/member_link'));
  expect(JSON.parse(linked?.body ?? '{}')).toMatchObject({ p_user: USER_ID, p_provider: 'google', p_nickname: '테스트 회원', p_email: 'member@example.test' });
  expect(res.body).toMatchObject({ bonus: true, member: { provider: 'google', nickname: '테스트 회원' } });
});

describe('가입 알림 (운영자 텔레그램)', () => {
  let linkNew = true;
  let sourceRows: unknown[] | null = [];
  const telegramTexts = () => calls.filter((c) => c.url.startsWith('https://api.telegram.org/')).map((c) => String(JSON.parse(c.body ?? '{}').text));

  beforeEach(() => {
    linkNew = true;
    sourceRows = [{ source: 'instagram', source_detail: { medium: 'social', campaign: 'launch<1021>' }, platform: 'ios' }];
    process.env.TELEGRAM_BOT_TOKEN = 'bot-token';
    process.env.TELEGRAM_CHAT_ID = '777';
    const base = global.fetch as jest.Mock;
    const original = base.getMockImplementation()!;
    base.mockImplementation(async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
      const u = String(url);
      if (u.endsWith('/rest/v1/rpc/member_link')) {
        calls.push({ url: u, method: 'POST', body: init.body });
        return { ok: true, status: 200, text: async () => JSON.stringify({ new: linkNew, bonus: linkNew, provider: 'kakao', nickname: '<민수>', created_at: '2026-10-21T00:00:00Z' }) };
      }
      if (u.includes('/rest/v1/app_user?')) {
        calls.push({ url: u, method: 'GET' });
        return sourceRows ? { ok: true, status: 200, json: async () => sourceRows } : { ok: false, status: 500, text: async () => 'boom' };
      }
      if (u.includes('/rest/v1/member?')) {
        calls.push({ url: u, method: 'GET', headers: init.headers });
        const total = u.includes('created_at=gte.') ? 3 : 120;
        return { ok: true, status: 206, headers: { get: (k: string) => (k === 'content-range' ? `0-0/${total}` : null) }, json: async () => [] };
      }
      if (u.startsWith('https://api.telegram.org/')) {
        calls.push({ url: u, method: 'POST', body: init.body });
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return original(url, init);
    });
  });

  afterEach(() => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  });

  const signup = async (headers: Record<string, string> = {}, body: Record<string, unknown> = { deviceId: 'd_signup_1' }) => {
    user = { ...kakaoUser, email: 'minsu@example.com', user_metadata: { nickname: '<민수>' } };
    const res = fakeRes();
    await handler({ method: 'POST', body, query: {}, headers: { authorization: 'Bearer user-token', ...headers } } as never, res as never);
    return res;
  };

  it('처음 가입하면 닉네임·가입 방법·기기·유입 경로·오늘/누적 수를 세 줄로 알린다 (이용자 값은 escape)', async () => {
    const res = await signup({ 'user-agent': 'mylovecoach/124 CFNetwork/1568.100.1 Darwin/24.0.0' });
    expect(res.statusCode).toBe(200);
    const texts = telegramTexts();
    expect(texts).toHaveLength(1);
    expect(texts[0]).toBe(
      [
        '🙋 <b>새 가입</b> · &lt;민수&gt;',
        '카카오 · 아이폰 · 링크 instagram · launch&lt;1021&gt;',
        '오늘 3번째 · 누적 120명',
      ].join('\n'),
    );
    // 유입 경로는 이 기기의 이용 기록에서, 회원 수는 count=exact 로 센다
    expect(calls.some((c) => c.url.includes('/rest/v1/app_user?select=source,source_detail,platform&device_id=eq.d_signup_1'))).toBe(true);
    const count = calls.find((c) => c.url.includes('/rest/v1/member?') && !c.url.includes('created_at'));
    expect(count?.headers).toMatchObject({ Prefer: 'count=exact', Range: '0-0' });
    expect(count?.url).toContain('provider=not.is.null');
  });

  it('이용 기록이 없는 기기는 유입 경로를 「경로 모름」으로, 기기 종류는 user-agent 로 짐작한다', async () => {
    sourceRows = [];
    await signup({ 'user-agent': 'okhttp/4.12.0' });
    expect(telegramTexts()[0]).toContain('카카오 · 안드로이드 · 경로 모름');
  });

  it('이미 가입한 회원의 로그인은 알리지 않고, 알림을 위한 조회도 하지 않는다', async () => {
    linkNew = false;
    const res = await signup();
    expect(res.statusCode).toBe(200);
    expect(telegramTexts()).toHaveLength(0);
    expect(calls.some((c) => c.url.includes('/rest/v1/app_user?') || c.url.includes('/rest/v1/member?'))).toBe(false);
  });

  it('텔레그램을 설정하지 않았으면 유입 경로를 읽지도 않는다', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    await signup();
    expect(calls.some((c) => c.url.includes('/rest/v1/app_user?') || c.url.startsWith('https://api.telegram.org/'))).toBe(false);
  });

  it('텔레그램이 실패해도 가입 응답은 그대로 200', async () => {
    const base = global.fetch as jest.Mock;
    const original = base.getMockImplementation()!;
    base.mockImplementation(async (url: string, init: never) => {
      if (String(url).startsWith('https://api.telegram.org/')) throw new Error('network');
      return original(url, init);
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await signup();
    warn.mockRestore();
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ new: true, bonus: true });
  });

  it('기기 종류: 앱이 보낸 platform 이 먼저, 브라우저는 웹', () => {
    expect(signupPlatform('okhttp/4.12.0', 'ios')).toBe('ios');
    expect(signupPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBe('web');
    expect(signupPlatform('Mozilla/5.0 (Linux; Android 14) Chrome/130.0')).toBe('web');
    expect(signupPlatform('mylovecoach/124 CFNetwork/1568 Darwin/24.0.0')).toBe('ios');
    expect(signupPlatform('okhttp/4.12.0')).toBe('android');
    expect(signupPlatform(undefined)).toBeNull();
  });

  it('유입 경로 문구', () => {
    expect(cameFrom(null)).toBeNull();
    expect(cameFrom({ source: null, source_detail: null, platform: 'web' })).toBeNull();
    expect(cameFrom({ source: 'ios', source_detail: { channel: 'ios' }, platform: 'ios' })).toBe('앱스토어 (광고 아님)');
    expect(cameFrom({ source: 'ios', source_detail: { channel: 'ios', source: 'apple-ads', campaign: 'brand' }, platform: 'ios' })).toBe('애플 검색 광고 · brand');
    expect(cameFrom({ source: 'naver', source_detail: { medium: 3 }, platform: 'web' })).toBe('링크 naver');
  });
});

describe('DELETE /api/member (회원 탈퇴)', () => {
  it('Google 회원도 회원 기록을 먼저 지운 뒤 Supabase 로그인 계정을 삭제한다', async () => {
    user = { id: USER_ID, app_metadata: { provider: 'google' }, identities: [{ provider: 'google', id: 'google-sub', identity_data: { sub: 'google-sub' } }] };
    process.env.KAKAO_ADMIN_KEY = 'kakao-admin';
    setAppleKeys();
    const res = fakeRes();
    await handler(deleteReq(), res as never);
    expect(res.statusCode).toBe(200);
    const memberDeleteIndex = calls.findIndex((c) => c.url.endsWith('/rest/v1/rpc/member_delete'));
    const authDeleteIndex = calls.findIndex((c) => c.method === 'DELETE' && c.url.includes(`/auth/v1/admin/users/${USER_ID}`));
    expect(memberDeleteIndex).toBeGreaterThan(-1);
    expect(authDeleteIndex).toBeGreaterThan(memberDeleteIndex);
    expect(calls.every((c) => c.url.startsWith('https://db.example/'))).toBe(true);
  });

  it('데이터베이스 정리(member_delete)가 실패하면 로그인 계정을 지우지 않고 502 — 다시 시도할 수 있다', async () => {
    memberDeleteOk = false;
    const res = fakeRes();
    await handler(deleteReq(), res as never);
    expect(res.statusCode).toBe(502);
    expect(deletedAuthUser()).toBe(false);
  });

  it('키가 없으면 연결 끊기는 건너뛰고 탈퇴는 마친다', async () => {
    const res = fakeRes();
    await handler(deleteReq(), res as never);
    expect(res.statusCode).toBe(200);
    expect(res.body?.deleted).toBe(true);
    expect(calls.some((c) => c.url.includes('kapi.kakao.com') || c.url.includes('appleid.apple.com'))).toBe(false);
    expect(deletedAuthUser()).toBe(true);
  });

  it('카카오 회원: 어드민 키로 그 회원번호의 연결을 끊은 뒤 로그인 계정을 지운다', async () => {
    process.env.KAKAO_ADMIN_KEY = 'kakao-admin';
    const res = fakeRes();
    await handler(deleteReq(), res as never);
    expect(res.statusCode).toBe(200);
    const unlinkIndex = calls.findIndex((c) => c.url === 'https://kapi.kakao.com/v1/user/unlink');
    const authDeleteIndex = calls.findIndex((c) => c.method === 'DELETE' && c.url.includes('/auth/v1/admin/users/'));
    expect(unlinkIndex).toBeGreaterThan(-1);
    expect(unlinkIndex).toBeLessThan(authDeleteIndex);
    const unlink = calls[unlinkIndex];
    expect(unlink.headers?.Authorization).toBe('KakaoAK kakao-admin');
    expect(Object.fromEntries(new URLSearchParams(unlink.body))).toEqual({ target_id_type: 'user_id', target_id: '4200001' });
  });

  it('Apple 회원: 탈퇴 직전 코드를 토큰으로 바꾸고, 토큰의 sub 가 이 회원의 Apple ID 와 같으면 취소한 뒤 로그인 계정을 지운다', async () => {
    user = appleUser;
    setAppleKeys();
    const res = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
    expect(res.statusCode).toBe(200);
    const token = calls.find((c) => c.url === 'https://appleid.apple.com/auth/token');
    const revoke = calls.find((c) => c.url === 'https://appleid.apple.com/auth/revoke');
    expect(Object.fromEntries(new URLSearchParams(token?.body))).toMatchObject({
      client_id: 'app.mylovecoach.ios',
      code: 'apple-code',
      grant_type: 'authorization_code',
    });
    expect(Object.fromEntries(new URLSearchParams(revoke?.body))).toMatchObject({
      client_id: 'app.mylovecoach.ios',
      token: 'apple-refresh',
      token_type_hint: 'refresh_token',
    });
    expect(calls.indexOf(revoke!)).toBeLessThan(calls.findIndex((c) => c.method === 'DELETE' && c.url.includes('/auth/v1/admin/users/')));
    expect(calls.indexOf(revoke!)).toBeLessThan(calls.findIndex((c) => c.url.endsWith('/rest/v1/rpc/member_delete')));
    expect(res.body?.appleRevocation).toBe('revoked');
    expect(deletedAuthUser()).toBe(true);
  });

  it.each([
    ['다른 Apple ID 의 코드(토큰의 sub 가 다름)', '009999.other'],
    ['토큰 응답에 id_token 이 없어 확인할 수 없음', null],
  ])('Apple 회원: %s → 토큰·회원·로그인 계정을 지우지 않는다', async (_label, sub) => {
    user = appleUser;
    setAppleKeys();
    appleTokenSub = sub;
    const res = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
    expect(res.statusCode).toBe(sub ? 409 : 502);
    expect(res.body?.code).toBe(sub ? 'apple_account_mismatch' : 'apple_identity_unavailable');
    expect(calls.some((c) => c.url === 'https://appleid.apple.com/auth/token')).toBe(true);
    expect(calls.some((c) => c.url === 'https://appleid.apple.com/auth/revoke')).toBe(false);
    expect(deletedMember()).toBe(false);
    expect(deletedAuthUser()).toBe(false);
  });

  it.each([undefined, false, 'true', 1, {}])('Apple 코드가 없고 수동 확인도 true가 아니면(%j) 어떤 계정 데이터도 지우지 않는다', async (ack) => {
    user = appleUser;
    setAppleKeys();
    const res = fakeRes();
    await handler(deleteReq({ appleManualRevocationAcknowledged: ack }), res as never);
    expect(res.statusCode).toBe(409);
    expect(res.body?.code).toBe('apple_code_required');
    expect(deletedMember()).toBe(false);
    expect(deletedAuthUser()).toBe(false);
  });

  it('Apple 취소용 키가 없으면 자동 삭제를 멈추고 수동 안내 선택 오류를 돌려준다', async () => {
    user = appleUser;
    const res = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
    expect(res.statusCode).toBe(502);
    expect(res.body?.code).toBe('apple_revocation_unavailable');
    expect(deletedMember()).toBe(false);
    expect(deletedAuthUser()).toBe(false);
  });

  it('Apple 계정 정보가 불완전해도 자동 삭제로 우회하지 않는다', async () => {
    user = { id: USER_ID, app_metadata: { provider: 'apple' }, identities: [] };
    const res = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
    expect(res.body?.code).toBe('apple_identity_unavailable');
    expect(deletedMember()).toBe(false);
  });

  it.each(['/auth/token', '/auth/revoke'])('Apple %s 실패 시 DB·Auth를 보존한다', async (endpoint) => {
    user = appleUser;
    setAppleKeys();
    const base = global.fetch as jest.Mock;
    const original = base.getMockImplementation()!;
    base.mockImplementation(async (url: string, init: never) => String(url) === `https://appleid.apple.com${endpoint}` ? { ok: false, status: 500 } : original(url, init));
    const res = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
    expect(res.body?.code).toBe('apple_revocation_failed');
    expect(deletedMember()).toBe(false);
    expect(deletedAuthUser()).toBe(false);
  });

  it('Apple 연결이 있는 Google 로그인도 자동 취소를 확인하기 전에는 지우지 않는다', async () => {
    user = { ...appleUser, app_metadata: { provider: 'google', providers: ['google', 'apple'] } };
    const res = fakeRes();
    await handler(deleteReq(), res as never);
    expect(res.body?.code).toBe('apple_code_required');
    expect(deletedMember()).toBe(false);
  });

  it('본인이 수동 해제 안내를 명시적으로 확인하면 키·코드 없이 삭제하고 manual로 구분한다', async () => {
    user = appleUser;
    const res = fakeRes();
    await handler(deleteReq({ appleManualRevocationAcknowledged: true }), res as never);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ deleted: true, appleRevocation: 'manual' });
    expect(deletedMember()).toBe(true);
    expect(deletedAuthUser()).toBe(true);
    expect(calls.some((c) => c.url.includes('appleid.apple.com'))).toBe(false);
  });

  it('수동 확인 플래그가 있어도 인증 안 된 사용자의 데이터는 지우지 않는다', async () => {
    const res = fakeRes();
    await handler({ method: 'DELETE', body: { appleManualRevocationAcknowledged: true }, headers: {} } as never, res as never);
    expect(res.statusCode).toBe(401);
    expect(deletedMember()).toBe(false);
    expect(deletedAuthUser()).toBe(false);
  });

  it('Apple 취소 뒤 DB가 실패해도 Auth는 남고 새 코드로 안전하게 다시 시도할 수 있다', async () => {
    user = appleUser;
    setAppleKeys();
    memberDeleteOk = false;
    const first = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'first-code' }), first as never);
    expect(first.statusCode).toBe(502);
    expect(deletedAuthUser()).toBe(false);
    memberDeleteOk = true;
    const second = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'fresh-code' }), second as never);
    expect(second.statusCode).toBe(200);
    const exchanges = calls.filter((c) => c.url === 'https://appleid.apple.com/auth/token');
    expect(exchanges.map((c) => new URLSearchParams(c.body).get('code'))).toEqual(['first-code', 'fresh-code']);
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
  });

  it('Auth 삭제가 실패하면 재시도할 수 있고, 이미 삭제된 Auth의 404는 반복 완료로 처리한다', async () => {
    user = appleUser;
    const base = global.fetch as jest.Mock;
    const original = base.getMockImplementation()!;
    let attempts = 0;
    base.mockImplementation(async (url: string, init: { method?: string }) => {
      if (String(url).includes('/auth/v1/admin/users/') && init.method === 'DELETE') {
        attempts += 1;
        return { ok: false, status: attempts === 1 ? 500 : 404 };
      }
      return original(url, init);
    });
    const first = fakeRes();
    await handler(deleteReq({ appleManualRevocationAcknowledged: true }), first as never);
    expect(first.statusCode).toBe(502);
    const second = fakeRes();
    await handler(deleteReq({ appleManualRevocationAcknowledged: true }), second as never);
    expect(second.statusCode).toBe(200);
    expect(second.body).toEqual({ deleted: true, appleRevocation: 'manual' });
    expect(calls.filter((c) => c.url.endsWith('/rest/v1/rpc/member_delete'))).toHaveLength(2);
    expect(attempts).toBe(2);
  });

  it.each(['null', 'true', '[]'])('수동 안내 확인 본문이 올바른 객체가 아니면(%s) 삭제하지 않는다', async (body) => {
    user = appleUser;
    const res = fakeRes();
    await handler(deleteReq(body), res as never);
    expect(res.body?.code).toBe('apple_code_required');
    expect(deletedMember()).toBe(false);
  });

  it('Apple 네트워크가 멈추면 시간 제한으로 중단하고 데이터를 지우지 않는다', async () => {
    jest.useFakeTimers();
    try {
      user = appleUser;
      setAppleKeys();
      const base = global.fetch as jest.Mock;
      const original = base.getMockImplementation()!;
      base.mockImplementation((url: string, init: { signal?: AbortSignal }) => String(url).includes('appleid.apple.com')
        ? new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
        : original(url, init));
      const res = fakeRes();
      const pending = handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
      await jest.advanceTimersByTimeAsync(APPLE_REVOKE_TIMEOUT_MS + 1);
      await pending;
      expect(res.body?.code).toBe('apple_revocation_failed');
      expect(deletedMember()).toBe(false);
      expect(deletedAuthUser()).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('Apple 로그인이 없는 계정이면 코드가 와도 Apple 에 요청하지 않는다', async () => {
    setAppleKeys();
    const res = fakeRes();
    await handler(deleteReq({ appleAuthorizationCode: 'apple-code' }), res as never);
    expect(res.statusCode).toBe(200);
    expect(calls.some((c) => c.url.includes('appleid.apple.com'))).toBe(false);
    expect(deletedAuthUser()).toBe(true);
  });

  it('연결 끊기가 실패해도 탈퇴는 마친다', async () => {
    process.env.KAKAO_ADMIN_KEY = 'kakao-admin';
    const base = global.fetch as jest.Mock;
    const original = base.getMockImplementation()!;
    base.mockImplementation(async (url: string, init: never) => {
      if (String(url).includes('kapi.kakao.com')) throw new Error('network');
      return original(url, init);
    });
    const res = fakeRes();
    await handler(deleteReq(), res as never);
    expect(res.statusCode).toBe(200);
    expect(deletedAuthUser()).toBe(true);
  });
});

describe('연결 끊기 도우미', () => {
  it('카카오 회원번호는 identity_data.provider_id → sub → id 순으로 찾는다', () => {
    expect(kakaoUserId(kakaoUser)).toBe('4200001');
    expect(kakaoUserId({ id: 'x', identities: [{ provider: 'kakao', id: '77' }] })).toBe('77');
    expect(kakaoUserId(appleUser)).toBeNull();
  });

  it('Apple 회원 ID 는 identity_data.sub → provider_id → id 순으로 찾는다', () => {
    const apple = (identity: object) => ({ id: 'x', identities: [{ provider: 'apple', ...identity }] });
    expect(appleUserId(apple({ id: '3', identity_data: { sub: '1', provider_id: '2' } }))).toBe('1');
    expect(appleUserId(apple({ id: '3', identity_data: { provider_id: '2' } }))).toBe('2');
    expect(appleUserId(appleUser)).toBe(APPLE_SUB);
    expect(appleUserId(kakaoUser)).toBeNull();
  });

  it('Apple client_secret 은 ES256 으로 서명되고 팀·키·앱 ID 를 담는다', () => {
    process.env.APPLE_TEAM_ID = 'TEAM123456';
    process.env.APPLE_KEY_ID = 'KEY1234567';
    process.env.APPLE_PRIVATE_KEY = PRIVATE_PEM;
    const jwt = appleClientSecret(1_800_000_000)!;
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
      iss: 'TEAM123456',
      iat: 1_800_000_000,
      exp: 1_800_000_300,
      aud: 'https://appleid.apple.com',
      sub: 'app.mylovecoach.ios',
    });
    const valid = verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
    expect(valid).toBe(true);
  });

  it('Apple 키가 없으면 null', () => {
    expect(appleClientSecret()).toBeNull();
  });

  it('Apple 취소 HTTP 200은 본문이 없어도 성공으로 처리한다(이미 취소된 토큰도 같은 응답)', async () => {
    setAppleKeys();
    await expect(revokeApple('apple-code', APPLE_SUB)).resolves.toBe('ok');
  });
});
