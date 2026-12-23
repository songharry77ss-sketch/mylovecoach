/**
 * api/_report-funnel.ts — 어제 처음 온 사람이 첫 답 → 값 → 결제 버튼 → 결제까지 얼마나 갔는지.
 * 무엇을 세고 무엇을 빼는지(웹·팀원·스토어 점검 기기, 옛 버전의 어림), 글이 짧고 헷갈리지 않는지 본다.
 */
import type { DeviceRow, SessionRow } from '../../api/_report-detail';
import { funnelLines, funnelOf, isStoreCheck, readUsage, type AnswerRow, type EventRow, type Usage } from '../../api/_report-funnel';

const HOUR = 60 * 60 * 1000;
const START = new Date('2027-01-05T00:00:00+09:00');
const END = new Date('2027-01-06T00:00:00+09:00');
/** 어제 0시에서 hours 시간 뒤 */
const at = (hours: number) => new Date(+START + hours * HOUR).toISOString();

const device = (id: string, over: Partial<DeviceRow> = {}): DeviceRow => ({ device_id: id, platform: 'ios', app_version: '1.7.0', first_seen_at: at(10), source: 'ios', source_detail: null, gender: null, age: null, user_id: null, ...over });
const event = (id: string, name: string, hours: number, props: EventRow['props'] = null): EventRow => ({ device_id: id, name, props, created_at: at(hours) });
const open = (id: string, lang: string, hours = 10) => event(id, 'app_open', hours, { platform: 'ios', lang });

function usage(devices: DeviceRow[], events: EventRow[], over: Partial<Usage> = {}): Usage {
  const map = new Map<string, EventRow[]>();
  for (const e of events) map.set(e.device_id, [...(map.get(e.device_id) ?? []), e]);
  return { devices, events: map, sessions: [], answers: [], korean: new Set(), checks: 0, ...over };
}
const count = (u: Usage) => funnelOf(u, START, END);

describe('새 이용자가 결제까지 간 길', () => {
  const people = [device('ko1'), device('ko2'), device('en1'), device('web', { platform: 'web' }), device('old', { first_seen_at: at(-24 * 20), user_id: 'u' }), device('week', { first_seen_at: at(-24 * 3) })];
  const events = [
    open('ko1', 'ko'),
    event('ko1', 'coach_success', 10.1, { hasImage: true }),
    event('ko1', 'coach_success', 10.5, { preview: true }),
    event('ko1', 'paywall_open', 10.51, { reason: 'unlock' }),
    event('ko1', 'offer_seen', 10.51, { surface: 'unlock', plans: 'day+pass7' }),
    event('ko1', 'purchase_start', 10.52, { plan: 'day' }),
    event('ko1', 'purchase_granted', 10.53, { plan: 'day' }),
    event('ko1', 'reply_copy', 10.6, { i: 1 }),
    open('ko2', 'ko'),
    open('en1', 'ja'),
    event('en1', 'coach_success', 11),
    event('en1', 'coach_error', 13, { code: 'server' }),
    open('web', 'ko'),
    event('web', 'coach_success', 11),
    open('old', 'ko', 20),
    event('old', 'offer_seen', 20.1, { surface: 'paywall' }),
    event('old', 'purchase_start', 20.2, { plan: 'pass7' }),
    // 6일 앞부터 어제까지의 새 이용자는 「최근 7일」에 든다
    open('week', 'ko', -70),
    event('week', 'coach_success', -69),
    event('week', 'offer_seen', -68, { surface: 'unlock' }),
  ];
  const answers: AnswerRow[] = [
    { device_id: 'ko1', latency_ms: 8000, created_at: at(10.1) },
    { device_id: 'ko1', latency_ms: 30000, created_at: at(10.5) },
    { device_id: 'en1', latency_ms: 14000, created_at: at(11) },
  ];

  it('앱을 처음 연 사람만 한국어·외국어로 나눠 세고, 웹은 빼고, 다시 온 사람은 따로 적는다', () => {
    expect(funnelLines(count(usage(people, events, { answers, checks: 3 })))).toEqual([
      '🆕 새 이용자 3명 · 한국어 2 · 외국어 1 (점검 기기 3대 제외)',
      '💬 첫 답 2명 · 한국어 1 · 외국어 1',
      '👀 값 봄 1명 · 한국어 1',
      '🛒 결제 버튼 1명 · 한국어 1',
      '💳 결제 1명 · 한국어 1',
      '🔁 다시 온 1명 · 값 1 · 버튼 1 · 결제 0',
      '📅 최근 7일 새 이용자 4명',
      ' → 답 3 → 값 2 → 버튼 1 → 결제 1',
      '',
      '⏱ 첫 답 기다린 시간 11초 (가운데값)',
      '↪️ 첫 답 뒤 또 씀 2명 중 1명 (1시간 안)',
      '📋 답장 복사·공유 2명 중 1명 (50%)',
      ' · 한국어 1/1 · 외국어 0/1',
      '📄 속마음 결과서 만든 0건 · 전체 연 0건',
    ]);
  });

  it('결제 건수와 오류·AI 답과 실패 수 — AI 실패는 서버 탓인 것만', () => {
    const more = [event('ko2', 'deep_fail', 12, { code: 'server' }), event('ko2', 'coach_error', 12, { code: 'consent' }), event('ko2', 'coach_error', 12, { code: 'network' }), event('old', 'purchase_error', 20.3, { plan: 'pass7', code: 'query-product' })];
    const f = count(usage(people, [...events, ...more]));
    expect(f).toMatchObject({ purchases: 1, errors: 1, answers: 4, failures: [{ label: '코칭', n: 1 }, { label: '결과서', n: 1 }] });
  });

  it('아무도 오지 않은 날에도 깨지지 않는다 — 0 이 이어지는 칸과 셀 것이 없는 줄은 적지 않는다', () => {
    expect(funnelLines(count(usage([], [], { checks: 2 })))).toEqual(['🆕 새 이용자 0명 (점검 기기 2대 제외)', '🔁 다시 온 0명', '📅 최근 7일 새 이용자 0명', ' → 답 0 → 값 0 → 버튼 0 → 결제 0']);
  });

  it('이용 기록이 화면·세션뿐인 사람도 「다시 온」 사람에 든다', () => {
    const sessions: SessionRow[] = [{ device_id: 'old', platform: 'ios', duration_ms: 1000 }];
    expect(count(usage([device('old', { first_seen_at: at(-50) })], [], { sessions })).back.people).toEqual(['old']);
    expect(count(usage([device('old', { first_seen_at: at(-50) })], [])).back.people).toEqual([]);
  });
});

describe('값을 본 사람', () => {
  const seen = (d: DeviceRow, events: EventRow[]) => {
    const f = count(usage([d], events));
    return { seen: f.fresh.seen.length, guessed: f.fresh.guessed.length };
  };
  const paywall = (reason: string, hours = 11) => event('a', 'paywall_open', hours, { reason });

  it('1.7.0 부터는 값이 화면에 그려진 기록(offer_seen)으로만 센다 — 가입을 권하는 시트만 열린 것은 아니다', () => {
    expect(seen(device('a'), [paywall('unlock')])).toEqual({ seen: 0, guessed: 0 });
    expect(seen(device('a'), [paywall('unlock'), event('a', 'offer_seen', 11)])).toEqual({ seen: 1, guessed: 0 });
  });

  it('1.6 이하는 결제 화면 기록으로 어림한다 — 비회원이 막혀 연 화면은 값이 접혀 있었으니 뺀다', () => {
    const old = device('a', { app_version: '1.6.4' });
    expect(seen(old, [paywall('quota')])).toEqual({ seen: 0, guessed: 0 });
    expect(seen(old, [paywall('my')])).toEqual({ seen: 1, guessed: 1 });
    expect(seen(old, [event('a', 'sale_popup_view', 11)])).toEqual({ seen: 1, guessed: 1 });
    expect(seen({ ...old, user_id: 'u' }, [paywall('quota')])).toEqual({ seen: 1, guessed: 1 });
    // 어제 가입했으면 가입한 뒤에 연 것만
    expect(seen({ ...old, user_id: 'u' }, [paywall('quota', 11), event('a', 'signup', 12)])).toEqual({ seen: 0, guessed: 0 });
    expect(seen({ ...old, user_id: 'u' }, [event('a', 'signup', 12), paywall('quota', 13)])).toEqual({ seen: 1, guessed: 1 });
    expect(funnelLines(count(usage([old], [paywall('my')])))[2]).toBe('👀 값 봄 1명 · 언어 모름 1 (1명은 어림)');
  });
});

describe('언어·다시 쓰기·답장 복사·결과서', () => {
  it('언어는 app_open 의 앱 언어, 없으면 받은 답의 설명이 한글인지로 가린다', () => {
    const answers: AnswerRow[] = ['a', 'b', 'c'].map((id) => ({ device_id: id, latency_ms: 9000, created_at: at(10) }));
    const f = count(usage([device('a'), device('b'), device('c'), device('d')], [open('a', 'en')], { answers, korean: new Set(['a', 'b']) }));
    expect([...f.isKorean]).toEqual([['a', false], ['b', true], ['c', false]]);
    // 한글 답 목록을 읽지 못한 날에는 외국어로 몰지 않는다
    expect([...count(usage([device('a'), device('b')], [open('a', 'en')], { answers, korean: null })).isKorean]).toEqual([['a', false]]);
  });

  it('첫 답 뒤 1시간 — 자정을 넘겨도 끝까지 보고, 1시간이 지나면 세지 않는다', () => {
    const late = [event('a', 'coach_success', 23.7), event('a', 'mind_success', 24.5)];
    const slow = [event('b', 'coach_success', 10), event('b', 'coach_success', 11.1)];
    // 다시 쓰려다 막힌 것도 다시 쓴 것, 마이에서 이용권을 구경한 것은 아니다
    const blocked = [event('c', 'coach_success', 10), event('c', 'paywall_open', 10.1, { reason: 'quota' })];
    const looking = [event('d', 'coach_success', 10), event('d', 'paywall_open', 10.1, { reason: 'my' })];
    const f = count(usage(['a', 'b', 'c', 'd'].map((id) => device(id)), [...late, ...slow, ...blocked, ...looking]));
    expect(f.again).toEqual(['a', 'c']);
    expect(f.answers).toBe(5);
  });

  it('답장 복사와 결과서는 그 기록을 보내는 1.7.0 이상만 놓고 센다', () => {
    const old = [device('a', { app_version: '1.6.4' })];
    const answered = event('a', 'coach_success', 10);
    expect(count(usage(old, [answered]))).toMatchObject({ got: [], used: [], reports: null });
    const f = count(usage([device('a', { app_version: '1.10.0' })], [answered, event('a', 'reply_share', 10.1), event('a', 'deep_make', 11), event('a', 'deep_ready', 11.1), event('a', 'deep_open', 11.2)]));
    expect(f).toMatchObject({ got: ['a'], used: ['a'], reports: { made: 1, opened: 1 } });
    expect(funnelLines(f).at(-1)).toBe('📄 속마음 결과서 만든 1건 · 전체 연 1건');
  });
});

describe('스토어 점검 기기', () => {
  const since = +START + 10 * HOUR;
  const fresh = (hours: number, over: Partial<DeviceRow> = {}) => device('r', { platform: 'android', first_seen_at: at(hours), ...over });

  it('새 버전이 처음 보인 뒤 8시간 안에 처음 열었고 캡처를 올린 적이 없으면 점검 기기', () => {
    expect(isStoreCheck(fresh(10), [event('r', 'paywall_open', 10)], since)).toBe(true);
    expect(isStoreCheck(fresh(17.9, { platform: 'ios' }), [], since)).toBe(true);
    expect(isStoreCheck(fresh(18.1), [], since)).toBe(false);
  });

  it('캡처를 올려 봤거나, 그 버전이 나오기 전부터 쓰던 기기거나, 버전이 언제 나왔는지 모르면 거르지 않는다', () => {
    expect(isStoreCheck(fresh(11), [event('r', 'coach_success', 11, { hasImage: true })], since)).toBe(false);
    expect(isStoreCheck(fresh(11), [event('r', 'start', 11, { mode: 'image' })], since)).toBe(false);
    expect(isStoreCheck(fresh(11), [event('r', 'start', 11, { mode: 'text' })], since)).toBe(true);
    // 상황을 직접 적은 사람은 이용자다 — 예시만 누른 것은 점검 기기도 한다
    expect(isStoreCheck(fresh(11), [event('r', 'start', 11, { mode: 'text', typed: true, example: false })], since)).toBe(false);
    expect(isStoreCheck(fresh(11), [event('r', 'start', 11, { mode: 'text', typed: true, example: true })], since)).toBe(true);
    expect(isStoreCheck(fresh(11), [event('r', 'capture_unreadable', 11)], since)).toBe(false);
    expect(isStoreCheck(fresh(-100), [], since)).toBe(false);
    expect(isStoreCheck(fresh(11), [], undefined)).toBe(false);
  });
});

describe('읽기', () => {
  const asked: string[] = [];
  let broken = '';
  beforeEach(() => {
    asked.length = 0;
    broken = '';
    process.env.SUPABASE_URL = 'https://db.example';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    const tables: [string, unknown[]][] = [
      ['team_member?', [{ device_id: 'd_team' }]],
      ['app_user?', [device('d_team'), device('d_real', { app_version: '1.7.0' }), device('d_robot', { platform: 'android', app_version: '1.7.1', first_seen_at: at(12) })]],
      ['app_event?', [event('d_team', 'purchase_start', 11), event('d_real', 'coach_success', 11, { hasImage: true }), event('d_robot', 'paywall_open', 12, { reason: 'my' })]],
      ['app_session?select=started_at&platform=eq.android&app_version=eq.1.7.1', [{ started_at: at(11.9) }]],
      ['app_session?select=started_at&platform=eq.ios&app_version=eq.1.7.0', [{ started_at: at(-100) }]],
      ['app_session?select=device_id', ['d_team', 'd_real', 'd_robot'].map((id) => ({ device_id: id, platform: 'ios', duration_ms: 60_000 }))],
      ['coach_log?select=device_id,', [{ device_id: 'd_real', latency_ms: 9000, created_at: at(11) }]],
      ['coach_log?select=device_id&summary=match.', [{ device_id: 'd_real' }]],
    ];
    global.fetch = jest.fn(async (url: string) => {
      const q = String(url).replace('https://db.example/rest/v1/', '');
      asked.push(decodeURIComponent(q));
      if (broken && q.startsWith(broken)) return { ok: false, status: 500, text: async () => '' };
      const hit = tables.find(([start]) => decodeURIComponent(q).startsWith(start));
      if (!hit) throw new Error(`모르는 질의 ${q}`);
      return { ok: true, status: 200, json: async () => hit[1] };
    }) as unknown as typeof fetch;
  });

  it('팀원 기기와 점검 기기를 뺀 기록만 남기고, 어제 온 점검 기기 수를 센다', async () => {
    const u = (await readUsage(START, END))!;
    expect(u.devices.map((d) => d.device_id)).toEqual(['d_real']);
    expect([...u.events.keys()]).toEqual(['d_real']);
    expect(u.sessions).toHaveLength(1);
    expect(u.checks).toBe(1);
    expect(u.korean).toEqual(new Set(['d_real']));
    // 버전이 처음 보인 때를 물을 때 팀원이 먼저 깔아 본 것은 빼고 묻는다
    expect(asked.filter((q) => q.startsWith('app_session?select=started_at')).every((q) => q.includes('device_id=not.in.(d_team)'))).toBe(true);
    // 답의 글은 가져오지 않는다
    expect(asked.filter((q) => q.startsWith('coach_log')).every((q) => /select=device_id(,latency_ms,created_at)?&/.test(q))).toBe(true);
  });

  it('이용 기록을 읽지 못하면 null — 반쪽 숫자를 내지 않는다', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    broken = 'app_event';
    await expect(readUsage(START, END)).resolves.toBeNull();
    warn.mockRestore();
  });
});
