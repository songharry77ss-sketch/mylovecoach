/**
 * api/daily-report.ts — 매일 아침 운영자 리포트 (Cloudflare 크론).
 * CRON_SECRET 인증, 어제(한국 날짜) 기간으로 묻는지, 리포트 글(결론·새 이용자 흐름·매출·접어 둔 자세히)을 가짜 PostgREST 응답으로 확인한다.
 */
import handler, { headline, reportMessage, type ReportData } from '../../api/daily-report';
import type { Funnel, Steps } from '../../api/_report-funnel';
import { countRows } from '../../api/_supabase';

interface FakeRes {
  statusCode: number;
  body?: Record<string, unknown>;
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

const SECRET = 'cron-secret-0123456789';
const calls: { url: string; method: string; body?: string }[] = [];

const NEW_MEMBERS = [
  { nickname: '민수', provider: 'kakao', email: 'minsu@example.com' },
  { nickname: '<지은>', provider: 'apple', email: 'abc@privaterelay.appleid.com' },
];
const SALES = [
  { store: 'apple', kind: 'purchase', plan: 'day', product_id: 'mylovecoach.pass.day', amount: 2700, currency: 'KRW' },
  { store: 'apple', kind: 'purchase', plan: 'day', product_id: 'mylovecoach.pass.day', amount: '2700', currency: 'KRW' },
  { store: 'google', kind: 'renewal', plan: 'weekly', product_id: 'mylovecoach.premium.weekly', amount: 9900, currency: 'KRW' },
  { store: 'apple', kind: 'refund', plan: 'lifetime', product_id: 'mylovecoach.premium.lifetime', amount: 29800, currency: 'KRW' },
  { store: 'google', kind: 'cancel', plan: 'weekly', product_id: 'mylovecoach.premium.weekly', amount: null, currency: 'KRW' },
];

// 10/20 오전에 처음 온 아이폰 두 대(1.7.0) — d_1 은 영어 화면에서 답을 받고 결제 버튼까지, d_2 는 구경만
const USERS = ['d_1', 'd_2'].map((id) => ({ device_id: id, platform: 'ios', app_version: '1.7.0', first_seen_at: '2026-10-20T01:00:00+00:00', source: 'ios', source_detail: { channel: 'ios' }, gender: null, age: null, user_id: null }));
const EVENTS = (
  [
    ['d_1', 'app_open', '00', { lang: 'en' }],
    ['d_1', 'coach_success', '01', { hasImage: true }],
    ['d_1', 'offer_seen', '02', { plans: 'day' }],
    ['d_1', 'purchase_start', '03', { plan: 'day' }],
    ['d_2', 'app_open', '05', { lang: 'ko' }],
  ] as const
).map(([device_id, name, min, props]) => ({ device_id, name, props, created_at: `2026-10-20T01:${min}:00+00:00` }));

beforeEach(() => {
  calls.length = 0;
  process.env.CRON_SECRET = SECRET;
  process.env.SUPABASE_URL = 'https://db.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  process.env.TELEGRAM_BOT_TOKEN = 'bot-token';
  process.env.TELEGRAM_CHAT_ID = '777';
  global.fetch = jest.fn(async (url: string, init: { method?: string; body?: string } = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method ?? 'GET', body: init.body });
    const rows = (json: unknown, total?: number) => ({
      ok: true,
      status: 200,
      headers: { get: (k: string) => (k === 'content-range' && total != null ? `0-0/${total}` : null) },
      json: async () => json,
      text: async () => JSON.stringify(json),
    });
    if (u.startsWith('https://api.telegram.org/')) return rows({ ok: true });
    if (u.includes('/rest/v1/member?select=*')) return rows([], u.includes('created_at=gte.') ? 12 : 340);
    if (u.includes('/rest/v1/member?select=nickname')) return rows(NEW_MEMBERS);
    if (u.includes('/rest/v1/store_event?')) return rows(SALES);
    if (u.includes('/rest/v1/app_user?') && u.includes('last_seen_at=gte.')) return rows(USERS);
    if (u.includes('/rest/v1/app_event?')) return rows(EVENTS);
    if (u.includes('/rest/v1/app_session?') && u.includes('duration_ms')) return rows([{ device_id: 'd_1', platform: 'ios', duration_ms: 90_000 }]);
    return rows([]);
  }) as unknown as typeof fetch;
});

afterAll(() => {
  delete process.env.CRON_SECRET;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
});

const cronReq = (authorization?: string) => ({ method: 'GET', query: {}, headers: authorization ? { authorization } : {} }) as never;
const telegramTexts = () => calls.filter((c) => c.url.startsWith('https://api.telegram.org/')).map((c) => String(JSON.parse(c.body ?? '{}').text));

describe('/api/daily-report', () => {
  it('CRON_SECRET 이 없으면 503', async () => {
    delete process.env.CRON_SECRET;
    const res = fakeRes();
    await handler(cronReq(`Bearer ${SECRET}`), res as never);
    expect(res.statusCode).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it.each([undefined, 'Bearer wrong', SECRET])('인증 머리글이 맞지 않으면(%s) 401 — 데이터베이스를 읽지 않는다', async (auth) => {
    const res = fakeRes();
    await handler(cronReq(auth), res as never);
    expect(res.statusCode).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('어제(한국 날짜) 회원·매출·이용을 모아 텔레그램으로 보내고, 응답에는 내용을 싣지 않는다', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-21T00:05:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      const res = fakeRes();
      await handler(cronReq(`Bearer ${SECRET}`), res as never);
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ sent: true });
    } finally {
      jest.useRealTimers();
    }
    // 어제 = 10/20 00:00 ~ 10/21 00:00 KST = 10/19 15:00Z ~ 10/20 15:00Z
    const memberQuery = calls.find((c) => c.url.includes('/rest/v1/member?select=nickname'))!.url;
    expect(memberQuery).toContain(`created_at=gte.${encodeURIComponent('2026-10-19T15:00:00.000Z')}`);
    expect(memberQuery).toContain(`created_at=lt.${encodeURIComponent('2026-10-20T15:00:00.000Z')}`);
    expect(calls.find((c) => c.url.includes('/rest/v1/store_event?'))!.url).toContain('environment=eq.Production');

    const [text] = telegramTexts();
    // 접힌 칸 앞까지가 휴대폰에서 바로 보이는 글이다
    expect(text.split('\n\n<blockquote expandable>')[0]).toBe(
      [
        '📊 어제 리포트 (10/20)',
        '<b>새 이용자 2명 중 1명이 첫 답을 받았어요. 결제는 3건(₩15,300)이에요.</b>',
        '',
        '🆕 새 이용자 2명 · 한국어 1 · 외국어 1',
        '💬 첫 답 1명 · 외국어 1',
        '👀 값 봄 1명 · 외국어 1',
        '🛒 결제 버튼 1명 · 외국어 1',
        '💳 결제 0명',
        '🔁 다시 온 0명',
        '📅 최근 7일 새 이용자 2명',
        ' → 답 1 → 값 1 → 버튼 1 → 결제 0',
        '',
        '↪️ 첫 답 뒤 또 씀 1명 중 0명 (1시간 안)',
        '📋 답장 복사·공유 1명 중 0명 (0%)',
        ' · 외국어 0/1',
        '📄 속마음 결과서 만든 0건 · 전체 연 0건',
        '',
        '💰 매출 ₩15,300 (3건)',
        ' · iOS 하루 이용권 ₩5,400 (2건)',
        ' · Android 주간 구독 ₩9,900 (1건)',
        ' · ↩️ 환불 1건 · ⚠️ 해지 예약 1건',
        ' · 이번 달 ₩0 (0건)',
        ' · 누적 ₩15,300 (3건, 환불 1건)',
        '🙋 가입 12명 · 누적 340명',
      ].join('\n'),
    );
    expect(text.endsWith('</blockquote>')).toBe(true);
    for (const line of ['📱 새 기기 — 아이폰 2', '⏱ 머문 시간 — 한 번에 1분 30초', ' · &lt;지은&gt; · Apple · abc@privaterelay.appleid.com', ' · 외 10명']) expect(text).toContain(line);
  });

  it('알림 시험(?test=1)은 서버 봇 토큰으로도 부를 수 있고, 예시(실제 아님)와 어제 리포트를 보낸다', async () => {
    const res = fakeRes();
    await handler({ method: 'GET', query: { test: '1' }, headers: { authorization: 'Bearer bot-token' } } as never, res as never);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ sent: true, report: true });
    const [sample, report] = telegramTexts();
    expect(sample).toContain('연애코치 서버 알림 시험');
    expect(sample).toContain('실제 가입·결제 아님');
    expect(sample).toContain('🎉 새 회원가입');
    expect(sample).toContain('💳 결제 · 하루 이용권 ₩3,900 · iOS');
    expect(report.startsWith('🧪 (시험 발송) 어제 리포트')).toBe(true);
  });

  it('봇 토큰은 시험(?test=1)에서만 통한다 — 진짜 리포트 인증은 CRON_SECRET 만', async () => {
    const res = fakeRes();
    await handler(cronReq('Bearer bot-token'), res as never);
    expect(res.statusCode).toBe(401);
    const wrong = fakeRes();
    await handler({ method: 'GET', query: { test: '1' }, headers: { authorization: 'Bearer other-token' } } as never, wrong as never);
    expect(wrong.statusCode).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('텔레그램을 설정하지 않았으면 데이터베이스를 읽지 않고 sent: false', async () => {
    delete process.env.TELEGRAM_CHAT_ID;
    const res = fakeRes();
    await handler(cronReq(`Bearer ${SECRET}`), res as never);
    expect(res.body).toEqual({ sent: false, reason: 'telegram' });
    expect(calls).toHaveLength(0);
  });

  it('1년권·속마음 결과서 매출은 스토어별로 따로 적는다', () => {
    const text = reportMessage(
      report({
        sales: [
          { store: 'google', kind: 'purchase', plan: 'year', product_id: 'mylovecoach.pass.year', amount: 29800, currency: 'KRW' },
          { store: 'apple', kind: 'purchase', plan: 'year', product_id: 'mylovecoach.pass.year', amount: 29800, currency: 'KRW' },
          { store: 'apple', kind: 'purchase', plan: 'report', product_id: 'mylovecoach.report.1', amount: 6900, currency: 'KRW' },
        ],
      }),
    );
    expect(text).toContain('💰 매출 ₩66,500 (3건)');
    expect(text).toContain(' · Android 1년권 ₩29,800 (1건)');
    expect(text).toContain(' · iOS 1년권 ₩29,800 (1건)');
    expect(text).toContain(' · iOS 속마음 결과서 ₩6,900 (1건)');
  });

  it('읽지 못한 항목은 「확인 못 함」으로 적는다', () => {
    const text = reportMessage(report({ newMembers: null, totalMembers: null, sales: null, funnel: null }));
    expect(text).toContain('이용 기록을 읽지 못했어요.');
    expect(text).toContain('💰 매출 확인 못 함');
    expect(text).toContain('🙋 가입 확인 못 함 · 누적 확인 못 함');
  });
});

const ids = (n: number) => Array.from({ length: n }, (_, i) => `d_${i}`);
const steps = (over: Partial<Record<keyof Steps, number>> = {}): Steps => {
  const of = (key: keyof Steps) => ids(over[key] ?? 0);
  return { people: of('people'), answered: of('answered'), seen: of('seen'), guessed: of('guessed'), pressed: of('pressed'), paid: of('paid') };
};
const funnel = (fresh: Partial<Record<keyof Steps, number>>, over: Partial<Funnel> = {}): Funnel => ({
  fresh: steps(fresh), back: steps(), week: steps(), checks: 0, purchases: 0, errors: 0, waitMs: null, again: [], got: [], used: [], reports: null, answers: 0, failures: [], isKorean: new Map(), ...over,
});
const report = (over: Partial<ReportData> = {}): ReportData => ({ day: '12/23', newMembers: 0, members: [], totalMembers: 0, sales: [], totals: [], funnel: funnel({}), more: [], ...over });
const SALE = { store: 'apple' as const, kind: 'purchase', plan: 'day' as const, product_id: 'mylovecoach.pass.day', amount: 2900, currency: 'KRW' };

describe('맨 위 한 줄 결론', () => {
  const says = (f: Funnel | null, sales: ReportData['sales'] = []) => headline({ funnel: f, sales });

  it('첫 답을 받은 사람과, 어제 가장 멀리 간 곳을 말한다', () => {
    expect(says(funnel({ people: 9, answered: 6 }))).toBe('새 이용자 9명 중 6명이 첫 답을 받았어요. 값까지 본 사람은 없어요.');
    expect(says(funnel({ people: 9, answered: 6, seen: 2 }, { back: steps({ people: 5, seen: 3 }) }))).toBe('새 이용자 9명 중 6명이 첫 답을 받았어요. 값을 본 5명은 결제 버튼을 누르지 않았어요.');
    expect(says(funnel({ people: 1, answered: 1 }))).toBe('새 이용자 1명이 첫 답을 받았어요. 값까지 본 사람은 없어요.');
    expect(says(funnel({ people: 9, answered: 9, seen: 2, pressed: 1 }))).toBe('새 이용자 9명이 모두 첫 답을 받았어요. 결제 버튼을 누른 1명은 결제까지 가지 않았어요.');
    expect(says(funnel({ people: 9, answered: 6, seen: 2, pressed: 1, paid: 1 }, { purchases: 1 }), [SALE])).toBe('새 이용자 9명 중 6명이 첫 답을 받았어요. 결제는 1건(₩2,900)이에요.');
  });

  it('아무도 안 왔거나 답을 받은 사람이 없으면 그것부터', () => {
    expect(says(funnel({}))).toBe('새로 온 사람이 없었어요. 값까지 본 사람은 없어요.');
    expect(says(funnel({ people: 3 }))).toBe('새 이용자 3명이 왔지만 첫 답을 받은 사람이 없어요. 값까지 본 사람은 없어요.');
    expect(says(null, [SALE])).toBe('이용 기록을 읽지 못했어요. 결제는 1건(₩2,900)이에요.');
  });

  it('앱에서는 결제가 됐는데 스토어 알림이 없으면 매출 칸에서 알린다 (12-20 애플 알림이 거절돼 매출에서 빠졌던 일)', () => {
    const text = reportMessage(report({ funnel: funnel({ people: 1, answered: 1 }, { purchases: 1 }) }));
    expect(text).toContain('앱에서는 결제 1건이 있었어요.');
    expect(text).toContain(' · ⚠️ 앱에서는 결제가 1건이에요 — 시험 결제이거나 스토어 알림이 빠졌어요');
    expect(reportMessage(report({ sales: [SALE], funnel: funnel({}, { purchases: 1 }) }))).not.toContain('⚠️');
  });

  it('AI 답이 실패했거나 결제 오류가 난 날은 결론 바로 아래에 적는다', () => {
    const lines = reportMessage(report({ funnel: funnel({ people: 2, answered: 1 }, { answers: 3, failures: [{ label: '코칭', n: 13 }, { label: '결과서', n: 7 }], errors: 2 }) })).split('\n');
    expect(lines.slice(2, 4)).toEqual(['⚠️ AI 답 실패 20번 (코칭 13 · 결과서 7 · 받은 답 3번)', '⚠️ 결제 오류 2번']);
  });
});

describe('접어 두는 칸', () => {
  it('한 통(4,096자)을 넘기지 않게 뒤쪽 줄부터 빼고, 태그는 꼭 닫는다', () => {
    const more = Array.from({ length: 300 }, (_, i) => `줄 ${i} ${'가'.repeat(20)}`);
    const text = reportMessage(report({ more, members: [{ nickname: '끝', provider: 'kakao', email: null }], newMembers: 1 }));
    expect(text.length).toBeLessThanOrEqual(3900);
    expect(text).toContain('줄 0 ');
    expect(text).not.toContain('줄 299 ');
    expect(text.endsWith('</blockquote>')).toBe(true);
  });

  it('접을 것이 없으면 칸을 만들지 않는다', () => {
    expect(reportMessage(report())).not.toContain('blockquote');
  });
});

describe('countRows (PostgREST 행 수)', () => {
  const reply = (status: number, range: string | null) => ({ ok: status < 300, status, headers: { get: (k: string) => (k === 'content-range' ? range : null) }, json: async () => [] });

  it('content-range 의 전체 수를 읽고, 0건(416 · */0)도 0 으로 센다', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(reply(206, '0-0/42'));
    await expect(countRows('member', 'provider=not.is.null')).resolves.toBe(42);
    (global.fetch as jest.Mock).mockResolvedValueOnce(reply(416, '*/0'));
    await expect(countRows('member')).resolves.toBe(0);
  });

  it('전체 수를 모르면(머리글 없음·오류) null', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    (global.fetch as jest.Mock).mockResolvedValueOnce(reply(500, null));
    await expect(countRows('member')).resolves.toBeNull();
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('network'));
    await expect(countRows('member')).resolves.toBeNull();
    warn.mockRestore();
  });
});
