/**
 * 일일 리포트의 앞부분 — 어제 처음 온 사람이 첫 답 → 값 → 결제 버튼 → 결제까지 얼마나 갔는지 (2026-12-23 결제 진단, 1.7.0~).
 * 읽기는 readUsage, 세기(funnelOf)와 글(funnelLines)은 순수 함수로 둔다. 서버 함수가 읽는 파일이라 @/ 별칭을 쓰지 않는다.
 *
 * 무엇으로 세나
 * - 사람 = 기기 하나. 결제할 수 있는 앱(아이폰·안드로이드)만 — 팀원 기기와 스토어 점검 기기는 뺀다.
 * - 값을 본 사람 = 값이 화면에 실제로 그려진 사람(offer_seen). 이 기록이 없는 1.6 이하는 결제 화면 기록으로 어림하고 몇 명인지 옆에 적는다.
 * - 답장 복사·결과서는 1.7.0 부터 남는 기록이라 그 버전을 쓰는 사람만 놓고 센다.
 * - 언어 = app_open 에 실린 앱 언어. 1.6 이하는 받은 답의 설명이 한글인지로 가린다 (글은 가져오지 않고 기기 ID 만 받는다).
 */
import { compareVersions } from '../src/lib/version';

import { fmtDuration, median, readAll, type DeviceRow, type SessionRow } from './_report-detail';
import { query } from './_supabase';

const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;
/** offer_seen·reply_copy·deep_*·앱 언어를 처음 보내는 앱 버전 */
const MEASURED_FROM = '1.7.0';
/** 새 버전이 처음 보인 뒤 이 시간 안에 처음 연 기기는 스토어 점검일 수 있다 */
const CHECK_WITHIN_MS = 8 * HOUR_MS;
/** 휴대폰 시계가 서버와 이만큼 어긋나는 것은 봐준다 */
const CLOCK_SLACK_MS = 10 * 60 * 1000;

/** 무료가 끝나 막힌 순간의 결제 화면 — 1.6 이하 비회원에게는 가입 카드만 보이고 값이 접혀 있었다 */
const BLOCKED_REASONS = new Set(['quota', 'regenerate', 'report', 'practice', 'mind', 'unlock']);
/** AI 를 쓴 기록 (막히거나 실패한 것도) */
const TRIES = ['coach_success', 'coach_error', 'coach_blocked', 'ai_blocked', 'capture_unreadable', 'mind_success', 'mind_error', 'practice_success', 'practice_error', 'report_success', 'deep_make'];
const PAID = ['purchase_granted', 'purchase_purchased'];
const EVENTS = [...TRIES, ...PAID, 'app_open', 'start', 'home_start', 'offer_seen', 'paywall_open', 'sale_popup_view', 'purchase_start', 'purchase_error', 'signup', 'login', 'reply_copy', 'reply_share', 'deep_ready', 'deep_open', 'deep_fail'];
/** AI 답이 실패한 기록과 사장님께 보일 이름 */
const FAILS: Record<string, string> = { coach_error: '코칭', deep_fail: '결과서', practice_error: '연습', mind_error: '속마음' };

export interface EventRow {
  device_id: string;
  name: string;
  props: Record<string, unknown> | null;
  created_at: string;
}

/** 코칭 답 한 건 (「코칭 내용 저장」에 동의한 기기만 남는다) */
export interface AnswerRow {
  device_id: string;
  latency_ms: number | null;
  created_at: string;
}

/** 팀원·스토어 점검 기기를 뺀 이용 기록 */
export interface Usage {
  /** 지난 7일 사이에 쓴 기기 */
  devices: DeviceRow[];
  /** 기기별 이벤트 (시간순) */
  events: Map<string, EventRow[]>;
  /** 어제 시작한 세션 */
  sessions: SessionRow[];
  /** 어제의 코칭 답 (시간순) */
  answers: AnswerRow[];
  /** 그중 설명이 한글인 답을 받은 기기 */
  /** 답의 설명이 한글이던 기기. 읽지 못했으면 null */
  korean: Set<string> | null;
  /** 어제 처음 온 스토어 점검 기기 수 */
  checks: number;
}

/** 결제까지 가는 길 — 칸마다 그 일을 한 기기 ID */
export interface Steps {
  people: string[];
  answered: string[];
  seen: string[];
  /** 값을 본 사람 가운데 결제 화면 기록으로 어림한 사람 */
  guessed: string[];
  pressed: string[];
  paid: string[];
}

export interface Funnel {
  /** 어제 처음 온 사람 · 어제 다시 온 사람 · 지난 7일 동안 처음 온 사람 */
  fresh: Steps;
  back: Steps;
  week: Steps;
  checks: number;
  /** 어제 앱이 알린 결제 건수와 결제 오류 수 */
  purchases: number;
  errors: number;
  /** 첫 답을 기다린 시간의 가운데값 */
  waitMs: number | null;
  /** 첫 답 뒤 1시간 안에 다시 쓴 사람 */
  again: string[];
  /** 1.7.0 이상에서 어제 답을 받은 사람과, 그중 답장을 복사하거나 공유한 사람 */
  got: string[];
  used: string[];
  /** 속마음 결과서 — 어제 1.7.0 이상을 쓴 사람이 없으면 null */
  reports: { made: number; opened: number } | null;
  /** 어제 코칭 답과 실패 수 (웹 포함) */
  answers: number;
  /** AI 답이 실패한 수 — 기능별로, 0 인 것은 뺀다 */
  failures: { label: string; n: number }[];
  /** 기기 ID → 한국어 화면인지. 모르면 없음 */
  isKorean: Map<string, boolean>;
}

const at = (row: { created_at: string }) => Date.parse(row.created_at);
/** 무료가 끝나 막힌 순간에 결제 화면(1.6 이하는 특가 창도)이 열린 기록인지 */
const blockedOpen = (e: EventRow) => e.name === 'sale_popup_view' || (e.name === 'paywall_open' && BLOCKED_REASONS.has(String(e.props?.reason)));

/** 사람이 쓴 기기인지 — 캡처를 올렸거나(못 읽은 것도), 상황을 직접 적었거나, 결제했으면. 점검 기기는 예시를 누르기만 한다 */
const looksHuman = (events: EventRow[]) =>
  events.some(
    (e) =>
      e.name === 'capture_unreadable' ||
      PAID.includes(e.name) ||
      (e.name === 'coach_success' && e.props?.hasImage === true) ||
      ((e.name === 'start' || e.name === 'home_start') && (e.props?.mode === 'image' || (e.props?.typed === true && e.props?.example !== true))),
  );

/**
 * 스토어 점검 기기인지 — 새 버전을 올리면 구글은 몇 분 뒤부터, 애플은 공개하기 전에 그 버전을 여러 대로 열어 화면을 훑는다 (캡처를 올리거나 상황을 직접 적지 않는다).
 * versionSince: 그 스토어에서 그 버전이 이용 기록에 처음 보인 때. 모르면 거르지 않는다
 */
export function isStoreCheck(device: DeviceRow, events: EventRow[], versionSince: number | undefined): boolean {
  if (versionSince == null || looksHuman(events)) return false;
  const gap = Date.parse(device.first_seen_at) - versionSince;
  return gap >= -CLOCK_SLACK_MS && gap <= CHECK_WITHIN_MS;
}

function byDevice(rows: EventRow[]): Map<string, EventRow[]> {
  const out = new Map<string, EventRow[]>();
  for (const row of rows) {
    const list = out.get(row.device_id);
    if (list) list.push(row);
    else out.set(row.device_id, [row]);
  }
  for (const list of out.values()) list.sort((a, b) => at(a) - at(b));
  return out;
}

/** 값을 봤는지 — 1.7.0 이상은 offer_seen 만 믿고, 그 전 버전은 결제 화면 기록으로 어림한다 */
function sawPrice(device: DeviceRow, events: EventRow[]): 'seen' | 'guessed' | null {
  if (events.some((e) => e.name === 'offer_seen')) return 'seen';
  if (compareVersions(device.app_version ?? '0', MEASURED_FROM) >= 0) return null;
  const joined = events.find((e) => e.name === 'signup' || e.name === 'login');
  const memberAt = (e: EventRow) => (joined ? at(joined) <= at(e) : device.user_id != null);
  return events.some((e) => e.name === 'sale_popup_view' || (e.name === 'paywall_open' && (memberAt(e) || !blockedOpen(e)))) ? 'guessed' : null;
}

/** start ~ end 가 어제 하루. usage 에는 그 앞 6일과 뒤 1시간이 더 들어 있다 */
export function funnelOf(usage: Usage, start: Date, end: Date): Funnel {
  const from = +end - WEEK_MS;
  const eventsOf = (id: string, since: number) => (usage.events.get(id) ?? []).filter((e) => at(e) >= since && at(e) < +end);
  const did = (events: EventRow[], names: readonly string[]) => events.some((e) => names.includes(e.name));

  const apps = usage.devices.filter((d) => d.platform === 'ios' || d.platform === 'android');
  const cameSince = (d: DeviceRow, since: number) => Date.parse(d.first_seen_at) >= since && Date.parse(d.first_seen_at) < +end;
  const active = new Set([...usage.sessions.map((s) => s.device_id), ...[...usage.events.keys()].filter((id) => eventsOf(id, +start).length > 0)]);
  const fresh = apps.filter((d) => cameSince(d, +start));
  const back = apps.filter((d) => Date.parse(d.first_seen_at) < +start && active.has(d.device_id));

  const steps = (devices: DeviceRow[], since: number): Steps => {
    const rows = devices.map((d) => {
      const events = eventsOf(d.device_id, since);
      return { id: d.device_id, events, saw: sawPrice(d, events) };
    });
    const ids = (keep: (row: (typeof rows)[number]) => boolean) => rows.filter(keep).map((row) => row.id);
    return {
      people: ids(() => true),
      answered: ids((row) => did(row.events, ['coach_success'])),
      seen: ids((row) => row.saw != null),
      guessed: ids((row) => row.saw === 'guessed'),
      pressed: ids((row) => did(row.events, ['purchase_start'])),
      paid: ids((row) => did(row.events, PAID)),
    };
  };
  const freshSteps = steps(fresh, +start);

  const isKorean = new Map<string, boolean>();
  for (const list of usage.events.values()) {
    for (const e of list) if (e.name === 'app_open' && typeof e.props?.lang === 'string') isKorean.set(e.device_id, e.props.lang === 'ko');
  }
  // 한글 답 목록을 읽지 못했으면 외국어로 몰지 않고 「언어 모름」으로 둔다
  if (usage.korean) for (const a of usage.answers) if (!isKorean.has(a.device_id)) isKorean.set(a.device_id, usage.korean.has(a.device_id));

  const waits = freshSteps.answered.map((id) => Number(usage.answers.find((a) => a.device_id === id)?.latency_ms)).filter((ms) => ms > 0);
  // 다시 쓰려다 막혀 결제 화면으로 간 것도 다시 쓴 것으로 본다 — 보내기 전에 막히면 AI 기록이 남지 않는다
  const again = freshSteps.answered.filter((id) => {
    const events = usage.events.get(id) ?? [];
    const first = events.find((e) => e.name === 'coach_success');
    return first != null && events.some((e) => (TRIES.includes(e.name) || blockedOpen(e)) && at(e) > at(first) && at(e) - at(first) <= HOUR_MS);
  });
  const yesterday = [...usage.events.keys()].flatMap((id) => eventsOf(id, +start));
  const people = [...fresh, ...back];
  const measured = new Set(people.filter((d) => compareVersions(d.app_version ?? '0', MEASURED_FROM) >= 0).map((d) => d.device_id));
  const got = [...measured].filter((id) => did(eventsOf(id, +start), ['coach_success']));
  const count = (ids: Set<string>, name: string) => yesterday.filter((e) => e.name === name && ids.has(e.device_id)).length;
  const everyone = new Set(people.map((d) => d.device_id));

  return {
    fresh: freshSteps,
    back: steps(back, +start),
    week: steps(apps.filter((d) => cameSince(d, from)), from),
    checks: usage.checks,
    purchases: PAID.reduce((n, name) => n + count(everyone, name), 0),
    errors: count(everyone, 'purchase_error'),
    waitMs: median(waits),
    again,
    got,
    used: got.filter((id) => did(eventsOf(id, +start), ['reply_copy', 'reply_share'])),
    reports: measured.size ? { made: count(measured, 'deep_ready'), opened: count(measured, 'deep_open') } : null,
    answers: yesterday.filter((e) => e.name === 'coach_success').length,
    // consent(동의 안 함)·image(못 읽은 사진)·network(대부분 이용자 인터넷)는 서버 실패로 세지 않는다
    failures: Object.entries(FAILS)
      .map(([name, label]) => ({ label, n: yesterday.filter((e) => e.name === name && ['server', 'rate_limit', 'parse'].includes(String(e.props?.code))).length }))
      .filter((x) => x.n > 0),
    isKorean,
  };
}

// ── 리포트 글 ─────────────────────────────────────────────────────────

/** 접지 않고 보이는 요약 — 나머지(언어별·7일·기다린 시간 등)는 「자세히」의 funnelLines */
export function funnelBrief(f: Funnel): string[] {
  const { fresh, back } = f;
  return [
    `🆕 새 이용자 ${fresh.people.length}명`,
    ...(fresh.people.length ? [` → 첫 답 ${fresh.answered.length} → 값 ${fresh.seen.length} → 버튼 ${fresh.pressed.length} → 결제 ${fresh.paid.length}`] : []),
    `🔁 다시 온 ${back.people.length}명${back.paid.length ? ` · 결제 ${back.paid.length}` : ''}`,
  ];
}

/** 새 이용자가 어디까지 갔는지 — 한 줄에 한 칸씩. 휴대폰 텔레그램에서 한 줄이 접히지 않을 만큼 짧게 쓴다 */
export function funnelLines(f: Funnel): string[] {
  const { fresh, back, week } = f;
  /** 「 · 한국어 3 · 외국어 2」 — 0 인 쪽은 적지 않는다 */
  const byLang = (ids: string[], all?: string[]) => {
    const line = (label: string, want: boolean | undefined) => {
      const mine = (list: string[]) => list.filter((id) => f.isKorean.get(id) === want).length;
      const total = all ? mine(all) : mine(ids);
      return total ? ` · ${label} ${mine(ids)}${all ? `/${total}` : ''}` : '';
    };
    return line('한국어', true) + line('외국어', false) + line('언어 모름', undefined);
  };
  const step = (label: string, ids: string[], note = '') => `${label} ${ids.length}명${byLang(ids)}${note}`;

  const lines = [step('🆕 새 이용자', fresh.people, f.checks ? ` (점검 기기 ${f.checks}대 제외)` : '')];
  if (fresh.people.length) {
    lines.push(
      step('💬 첫 답', fresh.answered),
      step('👀 값 봄', fresh.seen, fresh.guessed.length ? ` (${fresh.guessed.length}명은 어림)` : ''),
      step('🛒 결제 버튼', fresh.pressed),
      step('💳 결제', fresh.paid),
    );
  }
  lines.push(`🔁 다시 온 ${back.people.length}명${back.people.length ? ` · 값 ${back.seen.length} · 버튼 ${back.pressed.length} · 결제 ${back.paid.length}` : ''}`);
  lines.push(`📅 최근 7일 새 이용자 ${week.people.length}명`, ` → 답 ${week.answered.length} → 값 ${week.seen.length}${week.guessed.length ? `(어림 ${week.guessed.length})` : ''} → 버튼 ${week.pressed.length} → 결제 ${week.paid.length}`);

  const use: string[] = [];
  if (f.waitMs != null) use.push(`⏱ 첫 답 기다린 시간 ${fmtDuration(f.waitMs)} (가운데값)`);
  if (fresh.answered.length) use.push(`↪️ 첫 답 뒤 또 씀 ${fresh.answered.length}명 중 ${f.again.length}명 (1시간 안)`);
  if (f.got.length) use.push(`📋 답장 복사·공유 ${f.got.length}명 중 ${f.used.length}명 (${Math.round((f.used.length / f.got.length) * 100)}%)`, byLang(f.used, f.got));
  if (f.reports) use.push(`📄 속마음 결과서 만든 ${f.reports.made}건 · 전체 연 ${f.reports.opened}건`);
  return use.length ? [...lines, '', ...use] : lines;
}

// ── 읽기 ────────────────────────────────────────────────────────────────

/** 어제(start ~ end)와 그 앞 6일의 이용 기록. 읽지 못하면 null */
export async function readUsage(start: Date, end: Date): Promise<Usage | null> {
  const from = new Date(+end - WEEK_MS);
  // 「첫 답 뒤 1시간」을 끝까지 보려고 오늘 첫 1시간도 읽는다
  const until = new Date(+end + HOUR_MS);
  const between = (col: string, a: Date, b: Date) => `${col}=gte.${encodeURIComponent(a.toISOString())}&${col}=lt.${encodeURIComponent(b.toISOString())}`;
  const answered = `device_id=not.is.null&${between('created_at', start, until)}&order=id.asc`;
  const [team, devices, rows, sessions, answers, korean] = await Promise.all([
    readAll<{ device_id: string }>('team_member', 'select=device_id&order=device_id.asc'),
    readAll<DeviceRow>('app_user', `select=device_id,platform,app_version,first_seen_at,source,source_detail,gender,age,user_id&last_seen_at=gte.${encodeURIComponent(from.toISOString())}&order=device_id.asc`),
    readAll<EventRow>('app_event', `select=device_id,name,props,created_at&name=in.(${EVENTS.join(',')})&${between('created_at', from, until)}&order=id.asc`),
    readAll<SessionRow>('app_session', `select=device_id,platform,duration_ms&${between('started_at', start, end)}&order=id.asc`),
    readAll<AnswerRow>('coach_log', `select=device_id,latency_ms,created_at&summary=not.is.null&${answered}`),
    readAll<{ device_id: string }>('coach_log', `select=device_id&summary=match.${encodeURIComponent('[가-힣]')}&${answered}`),
  ]);
  if (!team || !devices || !rows || !sessions) return null;

  const out = new Set(team.map((t) => t.device_id));
  const events = byDevice(rows.filter((e) => !out.has(e.device_id)));
  // 점검 기기를 가리려면 그 버전이 처음 보인 때를 알아야 한다 — 7일 안에 처음 온 앱 기기의 버전만 묻는다
  const recent = devices.filter((d) => (d.platform === 'ios' || d.platform === 'android') && !out.has(d.device_id) && Date.parse(d.first_seen_at) >= +from);
  const build = (d: DeviceRow) => `platform=eq.${d.platform}&app_version=eq.${encodeURIComponent(d.app_version ?? '')}`;
  const skipTeam = out.size ? `&device_id=not.in.(${[...out].join(',')})` : '';
  const since = new Map<string, number>();
  await Promise.all(
    [...new Set(recent.map(build))].map(async (key) => {
      const first = await query<{ started_at: string }>('app_session', `select=started_at&${key}${skipTeam}&order=started_at.asc&limit=1`);
      if (first?.[0]) since.set(key, Date.parse(first[0].started_at));
    }),
  );
  const checks = recent.filter((d) => isStoreCheck(d, events.get(d.device_id) ?? [], since.get(build(d))));
  for (const d of checks) {
    out.add(d.device_id);
    events.delete(d.device_id);
  }
  const keep = <T extends { device_id: string }>(list: T[] | null) => (list ?? []).filter((row) => !out.has(row.device_id));
  return {
    devices: keep(devices),
    events,
    sessions: keep(sessions),
    answers: keep(answers),
    korean: korean && new Set(keep(korean).map((row) => row.device_id)),
    checks: checks.filter((d) => Date.parse(d.first_seen_at) >= +start && Date.parse(d.first_seen_at) < +end).length,
  };
}
