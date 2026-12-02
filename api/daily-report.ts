/**
 * 매일 아침 운영자 리포트 — Vercel Cron 이 매일 00:05 UTC(한국 09:05)에 부른다 (vercel.json 「crons」).
 *   GET /api/daily-report  (Authorization: Bearer <CRON_SECRET> — CRON_SECRET 을 설정하면 Vercel 이 붙여 보낸다)
 * 어제(한국 날짜) 하루를 모아 운영자 텔레그램으로 보낸다:
 *   신규 회원(10명까지 닉네임·가입 방법·이메일)과 누적 회원 · 스토어 매출(실제 결제만, 스토어·상품별)·환불·해지 예약
 *   · 서비스 이용 기록이 있는 기기의 앱 실행 기기 수·코칭 결과 수·결제 화면 열람 기기 수·결제창 진입 기기 수
 *   · 이번 달·누적 매출, 어제 새 기기와 누적 회원의 아이폰/갤럭시·들어온 경로·나이·성별, 어제 세션 체류 시간 (_report-detail.ts)
 *     (1.0.4 부터는 만 14세 이상 전체, 1.0.3 까지의 앱은 이용 기록에 선택 동의한 기기만 보낸다)
 * 응답에는 리포트 내용(이메일 등)을 싣지 않는다.
 * 알림 시험: GET /api/daily-report?test=1 — 시험 안내 + 예시 가입·결제 알림(실제 아님) + 어제 리포트를 보낸다 (.github/workflows/telegram-test.yml).
 *   인증은 CRON_SECRET 또는 서버의 TELEGRAM_BOT_TOKEN (그 토큰을 가진 사람은 원래 이 대화방에 보낼 수 있으니 새로 열리는 권한이 없다).
 *   서버와 GitHub 의 텔레그램 값이 어긋나면 401 이라, 11-21~27 처럼 알림이 조용히 끊긴 것을 바로 알 수 있다.
 * 환경변수: CRON_SECRET (없으면 503), SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN·TELEGRAM_CHAT_ID
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import type { VercelRequest, VercelResponse } from '@vercel/node';

import { isSaleProduct, type PlanKey } from '../src/lib/billing/plans';

import { collectDetail, detailSections, revenueTotalLines, type DetailData } from './_report-detail';
import { formatRevenue, planLabel, STORE_LABELS, storeAlertText, sumRevenue, type StoreName } from './_store';
import { countRows, query, supabaseReady } from './_supabase';
import { escapeHtml, kstDate, kstMidnight, notifyTelegram, telegramReady } from './_telegram';
import { signupMessage } from './member';

export const config = { maxDuration: 30 };

/** 리포트에 이름을 적는 신규 회원 수 */
const MEMBER_LIST_MAX = 10;
/** 기기 수를 셀 때 한 번에 읽는 행 수 (Supabase 기본 최대 1000) · 최대 페이지 */
const PAGE = 1000;
const MAX_PAGES = 20;

const digest = (s: string) => createHash('sha256').update(s).digest();
const sameSecret = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const PROVIDER_LABELS: Record<string, string> = { kakao: '카카오', google: 'Google', apple: 'Apple' };

interface MemberRow {
  nickname: string | null;
  provider: string | null;
  email: string | null;
}

interface SaleRow {
  store: StoreName;
  kind: string;
  plan: PlanKey | null;
  product_id: string | null;
  amount: number | string | null;
  currency: string | null;
}

/** 기간 안에 기록이 있는 서로 다른 기기 수 (페이지로 나눠 읽는다). 읽지 못하면 null */
async function distinctDevices(table: string, filter: string): Promise<number | null> {
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await query<{ device_id: string | null }>(table, `select=device_id&${filter}&order=device_id.asc&limit=${PAGE}&offset=${page * PAGE}`);
    if (!rows) return null;
    for (const r of rows) if (r.device_id) seen.add(r.device_id);
    if (rows.length < PAGE) break;
  }
  return seen.size;
}

const num = (n: number | null, unit: string) => (n == null ? '확인 못 함' : `${n}${unit}`);

/** A/B 「처음 5분 무제한」(src/lib/billing/plans INTRO_FREE_MS) 시작 — 이때부터 누적해서 비교한다 */
export const AB_FREE5_START = Date.parse('2026-11-17T00:00:00+09:00');

/** 실험 한 칸의 누적 — 앱을 연 기기 · 결제한 기기 · 코칭 결과 수 (이용 기록의 props.xp 로 나눈다) */
export interface AbArm {
  devices: number | null;
  buyers: number | null;
  coaching: number | null;
}

async function abArm(arm: 'on' | 'off', untilIso: string): Promise<AbArm> {
  const xp = `props->>xp=eq.free5:${arm}`;
  const since = `created_at=gte.${encodeURIComponent(new Date(AB_FREE5_START).toISOString())}&created_at=lt.${encodeURIComponent(untilIso)}`;
  const [devices, buyers, coaching] = await Promise.all([
    distinctDevices('app_event', `name=eq.app_open&${xp}&${since}`),
    distinctDevices('app_event', `name=in.(purchase_purchased,purchase_granted)&${xp}&${since}`),
    countRows('app_event', `name=eq.coach_success&${xp}&${since}`),
  ]);
  return { devices, buyers, coaching };
}

function abLine(label: string, a: AbArm): string {
  const rate = a.devices && a.buyers != null ? ` (${((a.buyers / a.devices) * 100).toFixed(1)}%)` : '';
  const per = a.devices && a.coaching != null ? ` (기기당 ${(a.coaching / a.devices).toFixed(1)}건)` : '';
  return ` · ${label}: 기기 ${num(a.devices, '대')} → 결제 ${num(a.buyers, '대')}${rate} · 코칭 ${num(a.coaching, '건')}${per}`;
}

export interface ReportData {
  day: string;
  newMembers: number | null;
  members: MemberRow[] | null;
  totalMembers: number | null;
  sales: SaleRow[] | null;
  launches: number | null;
  coaching: number | null;
  paywall: number | null;
  checkout: number | null;
  /** A/B 「처음 5분 무제한」 누적 (실험 시작 전 날짜면 없음) */
  ab?: { on: AbArm; off: AbArm } | null;
  /** 누적 매출 · 기기 · 경로 · 나이·성별 · 체류 시간 */
  detail?: DetailData | null;
}

/** 리포트 문구 (이용자가 보낸 값은 escape) */
export function reportMessage(d: ReportData): string {
  const lines = [`📊 어제 리포트 (${d.day})`, ''];

  lines.push(`👥 신규 회원 ${num(d.newMembers, '명')} · 누적 ${num(d.totalMembers, '명')}`);
  for (const m of d.members ?? []) {
    const provider = m.provider ? (PROVIDER_LABELS[m.provider] ?? escapeHtml(m.provider)) : '모름';
    lines.push(` · ${escapeHtml(m.nickname ?? '(닉네임 없음)')} · ${provider} · ${escapeHtml(m.email ?? '(이메일 없음)')}`);
  }
  if (d.newMembers != null && d.members && d.newMembers > d.members.length) lines.push(` · 외 ${d.newMembers - d.members.length}명`);

  lines.push('');
  if (!d.sales) {
    lines.push('💰 매출 확인 못 함 (store_event 표를 읽지 못함)');
  } else {
    const paid = d.sales.filter((s) => s.kind === 'purchase' || s.kind === 'renewal');
    const revenue = sumRevenue(paid);
    lines.push(`💰 매출 ${formatRevenue(revenue)} (${revenue.count}건)`);
    const groups = new Map<string, { label: string; rows: SaleRow[] }>();
    for (const s of paid) {
      // 하루 이용권 특가는 plan 이 'day' 라도 정가 하루 이용권과 따로 센다
      const key = `${s.store}|${s.plan ?? s.product_id ?? ''}${isSaleProduct(s.product_id) ? '|sale' : ''}`;
      const group = groups.get(key) ?? { label: `${STORE_LABELS[s.store] ?? escapeHtml(s.store)} ${planLabel(s.plan, s.product_id)}`, rows: [] };
      group.rows.push(s);
      groups.set(key, group);
    }
    for (const g of groups.values()) lines.push(` · ${g.label} ${formatRevenue(sumRevenue(g.rows))} (${g.rows.length}건)`);
    const refunds = d.sales.filter((s) => s.kind === 'refund').length;
    const cancels = d.sales.filter((s) => s.kind === 'cancel').length;
    lines.push(` · ↩️ 환불 ${refunds}건 · ⚠️ 해지 예약 ${cancels}건`);
  }
  if (d.detail) lines.push(...revenueTotalLines(d.detail));

  lines.push('');
  lines.push('📱 이용 (이용 기록이 있는 기기)');
  lines.push(` · 앱 실행 기기 ${num(d.launches, '대')}`);
  lines.push(` · 코칭 결과 ${num(d.coaching, '건')}`);
  lines.push(` · 결제 화면 열람 ${num(d.paywall, '대')} → 결제창 진입 ${num(d.checkout, '대')}`);
  if (d.ab) {
    lines.push('');
    lines.push('🧪 A/B 처음 5분 무제한 (11/17부터 누적 · 새 기기 절반씩)');
    lines.push(abLine('5분 체험', d.ab.on));
    lines.push(abLine('지금 규칙', d.ab.off));
  }
  if (d.detail) lines.push(...detailSections(d.detail));
  return lines.join('\n');
}

/** 어제(한국 날짜) 하루치 데이터를 모은다 */
export async function collectReport(now = Date.now()): Promise<ReportData> {
  const start = kstMidnight(now, -1);
  const end = kstMidnight(now, 0);
  const between = (col: string) => `${col}=gte.${encodeURIComponent(start.toISOString())}&${col}=lt.${encodeURIComponent(end.toISOString())}`;
  const joined = 'provider=not.is.null';
  const [newMembers, members, totalMembers, sales, launches, coaching, paywall, checkout] = await Promise.all([
    countRows('member', `${joined}&${between('created_at')}`),
    query<MemberRow>('member', `select=nickname,provider,email&${joined}&${between('created_at')}&order=created_at.asc&limit=${MEMBER_LIST_MAX}`),
    countRows('member', joined),
    query<SaleRow>('store_event', `select=store,kind,plan,product_id,amount,currency&environment=eq.Production&kind=in.(purchase,renewal,refund,cancel)&${between('created_at')}&limit=1000`), // Supabase 한 번에 최대 1000행 — 하루 결제가 그보다 많아지면 집계 함수로 바꿀 것
    distinctDevices('app_session', between('started_at')),
    // 코칭 결과는 기본 이용 기록의 coach_success 로 센다 (coach_log 는 「코칭 내용 저장」에 동의한 기기만 있어 적게 나온다)
    countRows('app_event', `name=eq.coach_success&${between('created_at')}`),
    distinctDevices('app_event', `name=eq.paywall_open&${between('created_at')}`),
    distinctDevices('app_event', `name=eq.purchase_start&${between('created_at')}`),
  ]);
  const ab = end.getTime() > AB_FREE5_START ? { on: await abArm('on', end.toISOString()), off: await abArm('off', end.toISOString()) } : null;
  // 이번 달 = 어제가 속한 달(한국 시간) 1일 0시부터
  const kst = new Date(start.getTime() + 9 * 60 * 60 * 1000);
  const monthStart = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1) - 9 * 60 * 60 * 1000);
  const detail = await collectDetail(start, end, monthStart).catch(() => null);
  return { day: kstDate(start), newMembers, members, totalMembers, sales, launches, coaching, paywall, checkout, ab, detail };
}

/** 알림 시험 문구 — 예시는 실제 가입·결제가 아니라고 분명히 적는다 */
export function testMessage(): string {
  const signup = signupMessage({ nickname: '예시회원', email: 'example@example.com', provider: 'kakao', platform: 'android', source: 'instagram · reel', bonus: true, today: 1, total: 120 });
  const pay = storeAlertText(
    { store: 'apple', environment: 'Production', kind: 'purchase', notification: null, product_id: 'mylovecoach.pass.day', plan: 'day', amount: 3900, currency: 'KRW', transaction_id: null, original_transaction_id: null, raw: null },
    sumRevenue([{ amount: 3900, currency: 'KRW' }]),
  );
  return [
    '🔔 <b>연애코치 서버 알림 시험</b>',
    '이 메시지가 보이면 운영 서버의 가입·결제·장애 알림이 이 대화방으로 정상 도착해요.',
    '',
    '— 아래는 <b>예시</b>예요 (실제 가입·결제 아님) —',
    '',
    signup,
    '',
    pay ?? '',
  ].join('\n');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'GET·POST만 지원합니다.' });
    return;
  }
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    res.status(503).json({ error: 'CRON_SECRET 환경변수가 설정되지 않았어요.' });
    return;
  }
  const header = req.headers.authorization ?? '';
  const test = req.query?.test === '1';
  const bot = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const given = header.startsWith('Bearer ') ? header.slice(7) : null;
  const allowed = given !== null && (sameSecret(given, secret) || (test && bot !== '' && sameSecret(given, bot)));
  if (!allowed) {
    res.status(401).json({ error: '인증에 실패했어요.' });
    return;
  }
  if (test) {
    if (!telegramReady()) {
      res.status(200).json({ sent: false, reason: 'telegram' });
      return;
    }
    const sample = await notifyTelegram(testMessage());
    const report = sample && supabaseReady() ? await notifyTelegram(`🧪 (시험 발송) 어제 리포트\n\n${reportMessage(await collectReport())}`) : false;
    res.status(sample ? 200 : 502).json({ sent: sample, report });
    return;
  }
  if (!supabaseReady()) {
    res.status(503).json({ error: 'Supabase 가 연결되지 않았어요.' });
    return;
  }
  if (!telegramReady()) {
    res.status(200).json({ sent: false, reason: 'telegram' });
    return;
  }
  const sent = await notifyTelegram(reportMessage(await collectReport()));
  res.status(sent ? 200 : 502).json({ sent });
}
