/**
 * api/_funnel-alert.ts — 결제 화면 열림·결제 진행 텔레그램 알림.
 * 문구(escape 포함), 알릴 이벤트 고르기(모드·닫기만), 쿨다운·시간당 상한, /api/track 연동(저장 뒤에만, 텔레그램 없으면 조회 없음).
 */
import { alertEvents, eventTitle, funnelMessage, HOURLY_CAP, PAYWALL_COOLDOWN_MS, resetFunnelAlertState, shouldAlert, type AlertContext } from '../../api/_funnel-alert';
import handler from '../../api/track';

const ctx = (extra: Partial<AlertContext> = {}): AlertContext => ({
  platform: 'ios',
  appVersion: '1.0.4',
  premiumPlan: null,
  member: null,
  source: '링크 instagram',
  coachCount: 3,
  paywallOpens: 2,
  ...extra,
});

beforeEach(() => {
  resetFunnelAlertState();
  delete process.env.FUNNEL_ALERTS;
});

describe('문구', () => {
  it('결제 화면 구경 — 무슨 일 · 누구 · 지금까지, 세 줄', () => {
    const text = funnelMessage([{ name: 'paywall_open', props: { reason: 'quota' } }, { name: 'offer_seen', props: { plans: 'day' } }, { name: 'paywall_close', props: { sec: 7.4 } }], ctx());
    expect(text).toBe(['👀 <b>결제 화면 구경</b> · 무료 횟수를 다 써서 · 7초 보고 닫음', '비회원 · 아이폰 1.0.4 · 링크 instagram', '코칭 3회 · 결제 화면 2번째'].join('\n'));
  });

  it('여러 일이 한 묶음이면 가장 중요한 일만 제목으로 — 결제 완료', () => {
    const text = funnelMessage(
      [
        { name: 'paywall_open', props: { reason: 'my' } },
        { name: 'purchase_start', props: { plan: 'year' } },
        { name: 'purchase_granted', props: { plan: 'year' } },
        { name: 'paywall_close', props: { sec: 40 } },
      ],
      ctx({ member: { nickname: '하리', email: 'a@b.com' }, premiumPlan: 'year' }),
    );
    expect(text).toBe(['✅ <b>앱에서 결제 완료</b> · 1년권 · 스토어 확인 기다리는 중', '하리 · 아이폰 1.0.4 · 링크 instagram', '코칭 3회 · 결제 화면 2번째 · 이용 중 1년권'].join('\n'));
  });

  it('같은 무게면 나중 것 — 취소하고 다시 취소한 상품', () => {
    const text = funnelMessage([{ name: 'purchase_cancelled', props: { plan: 'day' } }, { name: 'purchase_cancelled', props: { plan: 'pass7' } }], ctx());
    expect(text.split('\n')[0]).toBe('↩️ <b>결제창에서 돌아감</b> · 7일 이용권');
  });

  it('이용자가 보낸 값은 HTML 로 해석되지 않게 escape 하고, 이메일은 결제 오류에만 적는다', () => {
    const member = { nickname: '<script>', email: 'a@b.com' };
    const text = funnelMessage([{ name: 'purchase_error', props: { plan: '<b>x</b>', message: '<a href="x">오류</a>' } }], ctx({ member }));
    expect(text.replace('<b>결제 오류</b>', '')).not.toMatch(/<(b|a|i|script)[\s>]/);
    expect(text).toContain('&lt;script&gt; · a@b.com');
    expect(funnelMessage([{ name: 'purchase_start', props: { plan: 'day' } }], ctx({ member }))).not.toContain('a@b.com');
  });

  it('횟수가 0 이거나 모르면 셋째 줄이 없다', () => {
    expect(funnelMessage([{ name: 'paywall_open', props: null }], ctx({ coachCount: 0, paywallOpens: null, source: null }))).toBe('👀 <b>결제 화면 구경</b>\n비회원 · 아이폰 1.0.4 · 경로 모름');
  });

  it('상품 이름, 결제 창에 머문 초와 오류 코드', () => {
    expect(eventTitle({ name: 'paywall_open', props: { reason: 'unlock', surface: 'unlock' } })).toBe('👀 <b>결제 화면 구경</b> · 잠긴 답이 나와서');
    expect(eventTitle({ name: 'purchase_start', props: { plan: 'report' } })).toBe('🛒 <b>결제창 열었어요</b> · 속마음 결과서');
    expect(eventTitle({ name: 'purchase_cancelled', props: { plan: 'day', sale: true, sec: 12 } })).toBe('↩️ <b>결제창에서 돌아감</b> · 하루 이용권 특가 · 12초 만에');
    expect(eventTitle({ name: 'purchase_error', props: { plan: 'pass7', message: '열리지 않아요', code: 'query-product', rc: 0 } })).toBe('⚠️ <b>결제 오류</b> · 7일 이용권\n열리지 않아요 (query-product · 0)');
    expect(eventTitle({ name: 'app_download_click', props: { store: 'android' } })).toBe('📲 <b>웹에서 앱 받기 누름</b> · 플레이 스토어');
    expect(eventTitle({ name: 'screen_unknown', props: null })).toBeNull();
  });

  it('AI 가 멈춰 이용권을 팔지 않은 순간은 제목부터 알린다', () => {
    const text = funnelMessage([{ name: 'paywall_open', props: { reason: 'quota' } }, { name: 'sell_stopped', props: { reason: 'quota' } }], ctx());
    expect(text.split('\n')[0]).toBe('⛔ <b>AI 가 멈춰 이용권을 못 팔았어요</b>');
  });
});

describe('알릴 이벤트 고르기', () => {
  const open = { name: 'paywall_open', props: { reason: 'my' } };
  const close = { name: 'paywall_close', props: { sec: 3 } };
  const start = { name: 'purchase_start', props: { plan: 'day' } };
  const other = { name: 'coach_success', props: null };

  it('결제와 관계없는 이벤트·닫기나 값을 본 기록만 있는 묶음은 알리지 않는다', () => {
    expect(alertEvents([other])).toEqual([]);
    expect(alertEvents([{ name: 'offer_seen', props: { plans: 'day' } }])).toEqual([]);
    expect(alertEvents([close, other])).toEqual([]);
    expect(alertEvents([open, close, other])).toEqual([open, close]);
  });

  it('FUNNEL_ALERTS=off 면 없음, purchase 면 결제창 진입·결과만', () => {
    expect(alertEvents([open, start], 'off')).toEqual([]);
    expect(alertEvents([open, close], 'purchase')).toEqual([]);
    expect(alertEvents([open, start, close], 'purchase')).toEqual([start, close]);
  });
});

describe('쿨다운·상한', () => {
  const open = [{ name: 'paywall_open', props: { reason: 'my' } }];
  const start = [{ name: 'purchase_start', props: { plan: 'day' } }];

  it('결제 화면만 연 것은 같은 기기에서 10분에 한 번, 결제 진행은 늘', () => {
    const t = 1_800_000_000_000;
    expect(shouldAlert('d_a', open, t)).toBe(true);
    expect(shouldAlert('d_a', open, t + 60_000)).toBe(false);
    expect(shouldAlert('d_b', open, t + 60_000)).toBe(true);
    expect(shouldAlert('d_a', start, t + 61_000)).toBe(true);
    expect(shouldAlert('d_a', open, t + 61_000 + PAYWALL_COOLDOWN_MS)).toBe(true);
    expect(shouldAlert('d_a', [], t)).toBe(false);
  });

  it('한 시간에 상한까지만 보낸다', () => {
    const t = 1_800_000_000_000;
    for (let i = 0; i < HOURLY_CAP; i += 1) expect(shouldAlert(`d_${i}`, start, t + i)).toBe(true);
    expect(shouldAlert('d_over', start, t + HOURLY_CAP)).toBe(false);
    expect(shouldAlert('d_over', start, t + 60 * 60 * 1000 + 1)).toBe(true);
  });
});

describe('KKTI 검사 완료 알림', () => {
  const done = { name: 'kkti_complete', props: { code: '선빠폭직', via: 'friend' } };
  const share = { name: 'kkti_share', props: { channel: 'kakao', match: true } };

  it('유형 이름·친구 링크·같은 묶음의 공유를 한 통에', () => {
    const text = funnelMessage([done, share], ctx({ kktiToday: 7, coachCount: null, paywallOpens: null }));
    expect(text.split('\n')[0]).toBe('🧪 <b>KKTI 검사 완료</b> · 🚜 선빠폭직 직진 불도저 · 친구 링크로 · 카카오톡 공유');
    expect(text).toContain('KKTI 오늘 7번째');
  });

  it('모르는 유형 코드는 escape 해서 그대로, 공유만 있는 묶음은 알리지 않는다', () => {
    expect(eventTitle({ name: 'kkti_complete', props: { code: '<b>' } })).toBe('🧪 <b>KKTI 검사 완료</b> · &lt;b&gt;');
    expect(alertEvents([share])).toEqual([]);
    expect(alertEvents([{ name: 'kkti_open_shared', props: { pair: true } }])).toEqual([]);
  });

  it('KKTI_ALERTS=off 나 FUNNEL_ALERTS=purchase 면 KKTI 는 빼고, 결제와는 따로 쿨다운', () => {
    expect(alertEvents([done], undefined, 'off')).toEqual([]);
    expect(alertEvents([done], 'purchase')).toEqual([]);
    expect(alertEvents([done, { name: 'paywall_open', props: { reason: 'my' } }], undefined, 'off')).toEqual([{ name: 'paywall_open', props: { reason: 'my' } }]);
    const t = 1_900_000_000_000;
    expect(shouldAlert('d_k', [done], t)).toBe(true);
    expect(shouldAlert('d_k', [done], t + 60_000)).toBe(false);
    // KKTI 바로 뒤에 결제 화면을 열어도 알린다
    expect(shouldAlert('d_k', [{ name: 'paywall_open', props: { reason: 'my' } }], t + 61_000)).toBe(true);
  });
});

describe('/api/track 연동', () => {
  const calls: { url: string; method: string; body?: string }[] = [];
  let ip = 0;
  const req = (body: unknown) => {
    ip += 1;
    return { method: 'POST', body, query: {}, headers: { 'x-forwarded-for': `10.9.0.${ip}` } } as never;
  };
  const res = () => {
    const r = { statusCode: 200 } as { statusCode: number; setHeader: () => unknown; status: (c: number) => unknown; json: () => unknown; end: () => unknown };
    r.setHeader = () => r;
    r.status = (c: number) => {
      r.statusCode = c;
      return r;
    };
    r.json = () => r;
    r.end = () => r;
    return r;
  };
  const body = (events: unknown[], extra: Record<string, unknown> = {}) => ({ deviceId: 'd_funnel0001', sessionId: 's_funnel01', consentVersion: 3, platform: 'android', appVersion: '1.0.4', events, ...extra });

  beforeEach(() => {
    calls.length = 0;
    process.env.SUPABASE_URL = 'https://db.example';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    process.env.ANALYTICS_ENABLED = '1';
    delete process.env.COACH_APP_TOKEN;
    delete process.env.ANALYTICS_OPTOUT_DEVICES;
    process.env.TELEGRAM_BOT_TOKEN = 'bot-token';
    process.env.TELEGRAM_CHAT_ID = '42';
    global.fetch = jest.fn(async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
      const u = String(url);
      calls.push({ url: u, method: init.method ?? 'GET', body: init.body });
      if (u.includes('/rpc/take_quota')) return new Response('true', { status: 200 });
      if (u.includes('/rest/v1/app_user?select=user_id')) return new Response(JSON.stringify([{ user_id: 'u1', source: 'naver', source_detail: { medium: 'blog' } }]), { status: 200 });
      if (u.includes('/rest/v1/member?select=nickname')) return new Response(JSON.stringify([{ nickname: '민지', email: 'm@j.kr', provider: 'google' }]), { status: 200 });
      if (init.method === 'HEAD' || (init.headers && JSON.stringify(init.headers).includes('count=exact'))) return new Response(null, { status: 200, headers: { 'content-range': '0-0/5' } });
      if (u.startsWith('https://api.telegram.org/')) return new Response('{}', { status: 200 });
      return new Response(null, { status: 201 });
    }) as never;
  });

  afterEach(() => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  });

  const telegramBodies = () => calls.filter((c) => c.url.startsWith('https://api.telegram.org/')).map((c) => JSON.parse(c.body ?? '{}').text as string);

  it('결제 화면 열림을 저장한 뒤 회원·유입을 붙여 한 통 보낸다', async () => {
    const r = res();
    await handler(req(body([{ type: 'event', name: 'paywall_open', props: { reason: 'regenerate' } }])), r as never);
    expect(r.statusCode).toBe(204);
    const sent = telegramBodies();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('다른 답장 더 보기에서');
    expect(sent[0]).toContain('민지 · 안드로이드 1.0.4 · 링크 naver');
    // 저장이 알림보다 먼저
    const insertAt = calls.findIndex((c) => c.url.includes('/rest/v1/app_event') && c.method === 'POST');
    const sendAt = calls.findIndex((c) => c.url.startsWith('https://api.telegram.org/'));
    expect(insertAt).toBeGreaterThanOrEqual(0);
    expect(sendAt).toBeGreaterThan(insertAt);
  });

  it('구경·결제 시도·취소는 소리 없이, 결제 오류는 소리 나게', async () => {
    const quiet = async (name: string) => {
      calls.length = 0;
      await handler(req(body([{ type: 'event', name, props: { plan: 'day' } }])), res() as never);
      return JSON.parse(calls.find((c) => c.url.startsWith('https://api.telegram.org/'))?.body ?? '{}').disable_notification === true;
    };
    expect(await quiet('paywall_open')).toBe(true);
    expect(await quiet('purchase_start')).toBe(true);
    expect(await quiet('purchase_cancelled')).toBe(true);
    expect(await quiet('purchase_granted')).toBe(true);
    expect(await quiet('purchase_error')).toBe(false);
  });

  it('결제와 관계없는 이벤트만 오면 조회·전송하지 않는다', async () => {
    await handler(req(body([{ type: 'event', name: 'coach_success', props: { tone: 'warm' } }])), res() as never);
    expect(telegramBodies()).toHaveLength(0);
    expect(calls.some((c) => c.url.includes('select=user_id'))).toBe(false);
  });

  it('저장하지 않는 기록(수집 판 미달·만 14세 미만)은 알리지 않는다', async () => {
    await handler(req(body([{ type: 'event', name: 'purchase_start', props: { plan: 'day' } }], { consentVersion: null })), res() as never);
    await handler(req(body([{ type: 'event', name: 'purchase_start', props: { plan: 'day' } }], { user: { age: 12 } })), res() as never);
    expect(telegramBodies()).toHaveLength(0);
  });

  it('KKTI 검사 완료도 저장한 뒤 회원·유입·오늘 몇 번째를 붙여 보낸다', async () => {
    await handler(req(body([{ type: 'event', name: 'kkti_complete', props: { code: '후빠폭직', via: 'direct' } }], { platform: 'web' })), res() as never);
    const sent = telegramBodies();
    expect(sent).toHaveLength(1);
    expect(sent[0].split('\n')[0]).toContain('🧪 <b>KKTI 검사 완료</b>');
    expect(sent[0]).toContain('후빠폭직');
    expect(sent[0]).toContain('민지 · 웹 1.0.4');
    expect(sent[0]).toContain('KKTI 오늘 5번째');
    expect(calls.some((c) => c.url.includes('name=eq.kkti_complete&created_at=gte.'))).toBe(true);
  });

  it('텔레그램을 설정하지 않았으면 아무것도 읽지 않는다', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    await handler(req(body([{ type: 'event', name: 'purchase_start', props: { plan: 'day' } }])), res() as never);
    expect(calls.some((c) => c.url.includes('select=user_id') || c.url.startsWith('https://api.telegram.org/'))).toBe(false);
  });
});
