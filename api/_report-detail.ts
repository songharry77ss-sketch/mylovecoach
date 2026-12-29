/**
 * 일일 리포트의 뒷부분 — 접어 두는 「자세히」(기기·들어온 경로·나이·성별·머문 시간·누적)와 이번 달·누적 매출.
 * 계산은 순수 함수로 두고(시험하기 쉽게) 읽기는 collectDetail 이 맡는다. 서버 함수가 읽는 파일이라 @/ 별칭을 쓰지 않는다.
 */
import { formatRevenue, STORE_LABELS, sumRevenue, type StoreName } from './_store';
import { query } from './_supabase';
import { escapeHtml } from './_telegram';

const PAGE = 1000;
const MAX_PAGES = 20;
/** 이보다 긴 세션은 앱을 켜 둔 채 잊은 것으로 보고 머문 시간에서 뺀다 */
const MAX_SESSION_MS = 3 * 60 * 60 * 1000;

export interface DeviceRow {
  device_id: string;
  platform: string | null;
  app_version: string | null;
  first_seen_at: string;
  source: string | null;
  source_detail: { channel?: string; source?: string; medium?: string; campaign?: string; referrer?: string } | null;
  gender: string | null;
  age: number | null;
  user_id: string | null;
}

export interface SessionRow {
  device_id: string;
  platform: string | null;
  duration_ms: number | string | null;
}

export interface SaleLite {
  store: StoreName;
  kind: string;
  amount: number | string | null;
  currency: string | null;
  created_at: string;
}

type MemberDevice = Pick<DeviceRow, 'device_id' | 'platform' | 'source' | 'source_detail' | 'gender' | 'age' | 'user_id'>;

export interface DetailData {
  /** 실제 결제 전체 (누적 매출) */
  allSales: SaleLite[] | null;
  /** 이번 달(한국) 1일 0시 — 이번 달 매출을 나누는 기준 */
  monthStart: Date;
  /** 회원과 이어진 기기 (회원 한 명이 기기 여럿이면 하나만) */
  memberDevices: MemberDevice[] | null;
}

// ── 이름 붙이기 ─────────────────────────────────────────────────────────

const PLATFORM_LABELS: Record<string, string> = { ios: '아이폰', android: '안드로이드', web: '웹', apk: '안드로이드(APK)' };
const platformOf = (row: { platform: string | null; source_detail?: DeviceRow['source_detail'] }) =>
  PLATFORM_LABELS[row.platform ?? ''] ?? PLATFORM_LABELS[row.source_detail?.channel ?? ''] ?? '모름';

/** 들어온 경로 — 광고·홍보 링크·다른 사이트·스토어 자연 유입 */
export function sourceLabel(row: Pick<DeviceRow, 'platform' | 'source' | 'source_detail'>): string {
  const d = row.source_detail ?? {};
  const src = d.source?.trim();
  if (src === 'google-ads') return '구글 광고';
  if (src === 'apple-ads') return '애플 검색 광고';
  if (src?.startsWith('go-')) return `홍보 링크 ${src.slice(3)}`;
  if (src) return `링크 ${src}`;
  if (d.referrer) return `${d.referrer} 에서`;
  const channel = d.channel ?? row.platform ?? row.source ?? '';
  if (channel === 'ios') return '앱스토어 (광고 아님)';
  if (channel === 'android') return 'Play 스토어 (광고 아님)';
  if (channel === 'apk') return 'APK 직접 설치';
  if (channel === 'web') return '웹 직접 방문';
  return '모름';
}

/**
 * 바로 알림에 쓰는 들어온 경로 — 보고와 같은 이름에 캠페인을 붙인다 (이용자가 보낸 값이라 escape). 기록이 없으면 null.
 * 1.0.x 는 링크 이름을 source 칸에만 남겨 그것도 읽는다
 */
export function cameFrom(row: { platform?: string | null; source: string | null; source_detail: Record<string, unknown> | null } | null | undefined): string | null {
  if (!row?.source) return null;
  const detail = Object.fromEntries(Object.entries(row.source_detail ?? {}).filter(([, v]) => typeof v === 'string')) as NonNullable<DeviceRow['source_detail']>;
  if (!detail.source && !detail.referrer && !PLATFORM_LABELS[row.source]) detail.source = row.source;
  const campaign = detail.campaign?.trim();
  return escapeHtml([sourceLabel({ platform: row.platform ?? null, source: row.source, source_detail: detail }), campaign].filter(Boolean).join(' · ').slice(0, 80));
}

/** 앱은 성별을 건너뛰면 'other' 로 저장한다 (start.tsx·about-me) — 그래서 'other'·빈 값은 「선택 안 함」 */
export function genderLabel(g: string | null | undefined): string {
  return g === 'female' ? '여' : g === 'male' ? '남' : '선택 안 함';
}

export function ageBand(age: number | null | undefined): string {
  if (age == null || !Number.isFinite(age) || age <= 0) return '미입력';
  if (age < 20) return '10대';
  if (age < 25) return '20대 초반';
  if (age < 30) return '20대 후반';
  if (age < 40) return '30대';
  return '40대 이상';
}

const AGE_ORDER = ['10대', '20대 초반', '20대 후반', '30대', '40대 이상', '미입력'];

// ── 세기·그리기 ─────────────────────────────────────────────────────────

/** 이름별 개수 (많은 순, 같으면 order 순) */
export function tally<T>(rows: T[], key: (row: T) => string, order?: string[]): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
  const rank = (k: string) => (order ? (order.indexOf(k) < 0 ? order.length : order.indexOf(k)) : 0);
  return [...m.entries()].sort((a, b) => (order ? rank(a[0]) - rank(b[0]) : b[1] - a[1] || a[0].localeCompare(b[0])));
}

/** 한 줄 요약 — 「여 12 · 남 8 · 미입력 3」. 앞의 6개까지만 적고 나머지는 「그 밖」 */
export function inline(entries: [string, number][]): string {
  if (!entries.length) return '없음';
  const rest = entries.slice(6).reduce((sum, [, n]) => sum + n, 0);
  return [...entries.slice(0, 6).map(([label, n]) => `${escapeHtml(label)} ${n}`), ...(rest ? [`그 밖 ${rest}`] : [])].join(' · ');
}

export function fmtDuration(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return '확인 못 함';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분 ${s % 60}초`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

/** 가운데값. 없으면 null */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 한 번 켰을 때 머문 시간의 평균·가운데값, 기기 한 대가 하루에 쓴 시간 평균 */
export function sessionStats(rows: SessionRow[]): { avgMs: number | null; medianMs: number | null; perDeviceMs: number | null } {
  const valid = rows.map((r) => ({ id: r.device_id, ms: Number(r.duration_ms) })).filter((r) => r.ms > 0 && r.ms <= MAX_SESSION_MS);
  const sum = valid.reduce((s, r) => s + r.ms, 0);
  const devices = new Set(valid.map((r) => r.id)).size;
  return {
    avgMs: valid.length ? sum / valid.length : null,
    medianMs: median(valid.map((r) => r.ms)),
    perDeviceMs: devices ? sum / devices : null,
  };
}

// ── 리포트 글 ─────────────────────────────────────────────────────────

const paidOnly = (sales: SaleLite[]) => sales.filter((s) => s.kind === 'purchase' || s.kind === 'renewal');

/** 이번 달·누적 매출 (어제 매출 아래에 붙인다) */
export function revenueTotals(d: Pick<DetailData, 'allSales' | 'monthStart'>): string[] {
  if (!d.allSales) return [' · 누적 매출 확인 못 함'];
  const paid = paidOnly(d.allSales);
  const month = paid.filter((s) => Date.parse(s.created_at) >= d.monthStart.getTime());
  const refunds = d.allSales.filter((s) => s.kind === 'refund').length;
  return [` · 이번 달 ${formatRevenue(sumRevenue(month))} (${month.length}건)`, ` · 누적 ${formatRevenue(sumRevenue(paid))} (${paid.length}건${refunds ? `, 환불 ${refunds}건` : ''})`];
}

/** 접어 두는 「자세히」 — newDevices: 어제 새 기기(웹 포함), sessions: 어제 세션. 둘 다 팀원·점검 기기를 뺀 것 */
export function detailLines(d: DetailData, newDevices: DeviceRow[], sessions: SessionRow[]): string[] {
  const s = sessionStats(sessions);
  const lines = [
    `📱 새 기기 — ${inline(tally(newDevices, platformOf))}`,
    `🧭 들어온 경로 — ${inline(tally(newDevices, sourceLabel))}`,
    `👤 성별 — ${inline(tally(newDevices, (r) => genderLabel(r.gender)))}`,
    `🎂 나이 — ${inline(tally(newDevices, (r) => ageBand(r.age), AGE_ORDER))}`,
    `⏱ 머문 시간 — 한 번에 ${fmtDuration(s.avgMs)} (가운데값 ${fmtDuration(s.medianMs)}), 한 사람이 하루에 ${fmtDuration(s.perDeviceMs)}`,
  ];
  const members = d.memberDevices;
  if (members) {
    lines.push(
      `👥 누적 회원 (앱 기록이 있는 ${members.length}명)`,
      ` · ${inline(tally(members, platformOf))}`,
      ` · ${inline(tally(members, sourceLabel))}`,
      ` · 성별 ${inline(tally(members, (r) => genderLabel(r.gender)))}`,
      ` · 나이 ${inline(tally(members, (r) => ageBand(r.age), AGE_ORDER))}`,
    );
  }
  const paid = paidOnly(d.allSales ?? []);
  const stores = (['apple', 'google'] as StoreName[])
    .map((store) => [store, sumRevenue(paid.filter((sale) => sale.store === store))] as const)
    .filter(([, r]) => r.count > 0)
    .map(([store, r]) => `${STORE_LABELS[store]} ${formatRevenue(r)} (${r.count}건)`);
  if (stores.length) lines.push(`💰 누적 매출 — ${stores.join(' · ')}. 스토어 수수료·부가세를 빼기 전 금액`);
  return lines;
}

// ── 읽기 ────────────────────────────────────────────────────────────────

/** 표를 쪽으로 나눠 끝까지 읽는다. 실패했거나 다 읽지 못할 만큼 많으면 null — 읽다 만 숫자를 맞는 숫자처럼 적지 않게 */
export async function readAll<T>(table: string, q: string): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await query<T>(table, `${q}&limit=${PAGE}&offset=${page * PAGE}`);
    if (!rows) return null;
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
  console.warn(`[report] ${table} 이 ${MAX_PAGES * PAGE}행을 넘어 읽지 못했어요`);
  return null;
}

/** 회원 한 명당 기기 하나 — 마지막에 쓴 기기 */
function onePerMember(rows: (MemberDevice & { last_seen_at?: string })[]): MemberDevice[] {
  const m = new Map<string, MemberDevice & { last_seen_at?: string }>();
  for (const r of rows) {
    if (!r.user_id) continue;
    const prev = m.get(r.user_id);
    if (!prev || (r.last_seen_at ?? '') > (prev.last_seen_at ?? '')) m.set(r.user_id, r);
  }
  return [...m.values()];
}

export async function collectDetail(end: Date, monthStart: Date): Promise<DetailData> {
  const [allSales, memberRows] = await Promise.all([
    readAll<SaleLite>('store_event', `select=store,kind,amount,currency,created_at&environment=eq.Production&kind=in.(purchase,renewal,refund)&created_at=lt.${encodeURIComponent(end.toISOString())}&order=created_at.asc`),
    readAll<MemberDevice & { last_seen_at?: string }>('app_user', 'select=device_id,platform,source,source_detail,gender,age,user_id,last_seen_at&user_id=not.is.null&order=last_seen_at.asc'),
  ]);
  return { allSales, monthStart, memberDevices: memberRows ? onePerMember(memberRows) : null };
}
