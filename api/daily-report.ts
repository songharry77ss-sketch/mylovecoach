/**
 * 매일 아침 운영자 리포트 — Cloudflare 크론이 매일 00:05 UTC(한국 09:05)에 부른다 (wrangler.jsonc 「triggers」 · cloudflare/worker.ts).
 *   GET /api/daily-report  (Authorization: Bearer <CRON_SECRET>)
 * 어제(한국 날짜) 하루를 모아 운영자 텔레그램으로 한 통 보낸다. 사장님이 휴대폰에서 읽으므로 위에서부터 중요한 것만 짧게:
 *   한 줄 결론 → 새 이용자가 첫 답 → 값 → 버튼 → 결제까지 간 수 → 다시 온 사람 → 가입 → 매출(실제 결제만, 스토어·상품별)·이번 달·누적
 *   나머지(언어별 흐름·7일·답장 복사·첫 답 기다린 시간·기기·들어온 경로·나이·성별·머문 시간·새 회원 명단)는 눌러야 펼쳐지는 「자세히」에 접어 둔다 (_report-detail.ts)
 *   이용 기록은 1.0.4 부터 만 14세 이상 전체, 1.0.3 까지의 앱은 선택 동의한 기기만 보낸다.
 * 응답에는 리포트 내용(이메일 등)을 싣지 않는다.
 * 알림 시험: GET /api/daily-report?test=1 — 시험 안내 + 예시 가입·결제 알림(실제 아님) + 어제 리포트를 보낸다 (.github/workflows/telegram-test.yml).
 *   인증은 CRON_SECRET 또는 서버의 TELEGRAM_BOT_TOKEN (그 토큰을 가진 사람은 원래 이 대화방에 보낼 수 있으니 새로 열리는 권한이 없다).
 *   서버와 GitHub 의 텔레그램 값이 어긋나면 401 이라, 11-21~27 처럼 알림이 조용히 끊긴 것을 바로 알 수 있다.
 * 환경변수: CRON_SECRET (없으면 503), SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY, TELEGRAM_BOT_TOKEN·TELEGRAM_CHAT_ID
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import type { VercelRequest, VercelResponse } from '@vercel/node';

import { isSaleProduct, type PlanKey } from '../src/lib/billing/plans';

import { collectDetail, detailLines, revenueTotals, type DetailData } from './_report-detail';
import { funnelBrief, funnelLines, funnelOf, readUsage, type Funnel, type Usage } from './_report-funnel';
import { formatRevenue, planLabel, STORE_LABELS, storeAlertText, sumRevenue, type StoreName } from './_store';
import { countRows, query, supabaseReady } from './_supabase';
import { escapeHtml, kstDate, kstMidnight, notifyTelegram, telegramReady } from './_telegram';
import { signupMessage } from './member';

export const config = { maxDuration: 30 };

/** 리포트에 이름을 적는 새 회원 수 */
const MEMBER_LIST_MAX = 10;
/** 텔레그램 한 통은 4,096자까지 — 앞에 붙는 말의 자리를 남긴다 */
const MAX_CHARS = 3900;

const digest = (s: string) => createHash('sha256').update(s).digest();
const sameSecret = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const PROVIDER_LABELS: Record<string, string> = { kakao: '카카오', google: '구글', apple: '애플' };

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

const num = (n: number | null, unit: string) => (n == null ? '확인 못 함' : `${n}${unit}`);

export interface ReportData {
  day: string;
  newMembers: number | null;
  members: MemberRow[] | null;
  totalMembers: number | null;
  sales: SaleRow[] | null;
  /** 새 이용자가 결제까지 간 길. 이용 기록을 읽지 못했으면 null */
  funnel: Funnel | null;
  /** 접어 두는 「자세히」의 글 */
  more: string[];
  /** 이번 달·누적 매출 줄 */
  totals: string[];
}

const soldOf = (d: Pick<ReportData, 'sales'>) => (d.sales ?? []).filter((s) => s.kind === 'purchase' || s.kind === 'renewal');

/** 맨 위 한 줄 결론 — 새로 온 사람이 첫 답을 받았는지, 어제 가장 멀리 간 곳이 어디인지 */
export function headline(d: Pick<ReportData, 'sales' | 'funnel'>): string {
  const sold = soldOf(d);
  const money = sold.length ? `결제는 ${sold.length}건(${formatRevenue(sumRevenue(sold))})이에요.` : null;
  if (!d.funnel) return `이용 기록을 읽지 못했어요.${money ? ` ${money}` : ''}`;
  const { fresh, back, purchases } = d.funnel;
  const [people, answered] = [fresh.people.length, fresh.answered.length];
  const came = !people
    ? '새로 온 사람이 없었어요.'
    : !answered
      ? `새 이용자 ${people}명이 왔지만 첫 답을 받은 사람이 없어요.`
      : answered === people
        ? `새 이용자 ${people}명이 ${people > 1 ? '모두 ' : ''}첫 답을 받았어요.`
        : `새 이용자 ${people}명 중 ${answered}명이 첫 답을 받았어요.`;
  const pressed = fresh.pressed.length + back.pressed.length;
  const seen = fresh.seen.length + back.seen.length;
  const far = purchases
    ? `앱에서는 결제 ${purchases}건이 있었어요.`
    : pressed
      ? `결제 버튼을 누른 ${pressed}명은 결제까지 가지 않았어요.`
      : seen
        ? `값을 본 ${seen}명은 결제 버튼을 누르지 않았어요.`
        : '값까지 본 사람은 없어요.';
  return `${came} ${money ?? far}`;
}

/** 어제 매출 — 스토어가 알려 준 실제 결제만 */
function salesLines(d: ReportData): string[] {
  if (!d.sales) return ['💰 매출 확인 못 함 (store_event 표를 읽지 못함)'];
  const sold = soldOf(d);
  const lines = [`💰 매출 ${formatRevenue(sumRevenue(sold))} (${sold.length}건)`];
  const groups = new Map<string, { label: string; rows: SaleRow[] }>();
  for (const s of sold) {
    // 하루 이용권 특가는 plan 이 'day' 라도 정가 하루 이용권과 따로 센다
    const key = `${s.store}|${s.plan ?? s.product_id ?? ''}${isSaleProduct(s.product_id) ? '|sale' : ''}`;
    const group = groups.get(key) ?? { label: `${STORE_LABELS[s.store] ?? escapeHtml(s.store)} ${planLabel(s.plan, s.product_id)}`, rows: [] };
    group.rows.push(s);
    groups.set(key, group);
  }
  for (const g of groups.values()) lines.push(` · ${g.label} ${formatRevenue(sumRevenue(g.rows))} (${g.rows.length}건)`);
  const refunds = d.sales.filter((s) => s.kind === 'refund').length;
  const cancels = d.sales.filter((s) => s.kind === 'cancel').length;
  if (refunds || cancels) lines.push(` · ↩️ 환불 ${refunds}건 · ⚠️ 해지 예약 ${cancels}건`);
  const purchases = d.funnel?.purchases ?? 0;
  if (purchases > sold.length) lines.push(` · ⚠️ 앱에서는 결제가 ${purchases}건이에요 — 시험 결제이거나 스토어 알림이 빠졌어요`);
  return [...lines, ...d.totals];
}

/** 새 회원 명단 (이용자가 적은 값은 escape) */
function memberLines(d: ReportData): string[] {
  if (!d.members?.length) return [];
  const names = d.members.map((m) => ` · ${escapeHtml(m.nickname ?? '(닉네임 없음)')} · ${m.provider ? (PROVIDER_LABELS[m.provider] ?? escapeHtml(m.provider)) : '모름'} · ${escapeHtml(m.email ?? '(이메일 없음)')}`);
  const rest = (d.newMembers ?? 0) - d.members.length;
  return ['🙋 새 회원', ...names, ...(rest > 0 ? [` · 외 ${rest}명`] : [])];
}

/** 눌러야 펼쳐지는 칸. 한 통에 다 안 들어가면 뒤쪽 줄부터 뺀다 — 태그가 잘리면 텔레그램이 메시지를 통째로 거절한다 */
function folded(lines: string[], room: number): string {
  const kept = ['<b>자세히</b>'];
  let left = room - '<blockquote expandable></blockquote>'.length - kept[0].length;
  for (const line of lines) {
    left -= line.length + 1;
    if (left < 0) break;
    kept.push(line);
  }
  return `<blockquote expandable>${kept.join('\n')}</blockquote>`;
}

/** 그런 날에만 결론 바로 아래에 적는 것 — 고장은 숫자들 사이에 묻히지 않게 */
function warnings(f: Funnel | null): string[] {
  const failed = f?.failures ?? [];
  const total = failed.reduce((n, x) => n + x.n, 0);
  // 「⚠️ AI 답 실패 44번 (코칭 13 · 연습 31 · 받은 답 77번)」
  return [...(total ? [`⚠️ AI 답 실패 ${total}번 (${failed.map((x) => `${x.label} ${x.n}`).join(' · ')} · 받은 답 ${f?.answers}번)`] : []), ...(f?.errors ? [`⚠️ 결제 오류 ${f.errors}번`] : [])];
}

/** 리포트 글 */
export function reportMessage(d: ReportData): string {
  const head = [
    `📊 어제 보고 (${d.day})`,
    `<b>${headline(d)}</b>`,
    ...warnings(d.funnel),
    '',
    ...(d.funnel ? funnelBrief(d.funnel) : []),
    `🙋 가입 ${num(d.newMembers, '명')} · 누적 ${num(d.totalMembers, '명')}`,
    '',
    ...salesLines(d),
  ].join('\n');
  // 새 회원을 흐름 숫자 바로 뒤에 — 길어서 잘리면 뒤쪽(누적 회원 통계)부터 빠진다
  const more = [...(d.funnel ? [...funnelLines(d.funnel), ''] : []), ...memberLines(d), ...d.more];
  return more.length ? `${head}\n\n${folded(more, MAX_CHARS - head.length - 2)}` : head;
}

/** 접어 두는 칸에 넣을 글 */
function moreLines(usage: Usage, funnel: Funnel, detail: DetailData, start: Date, end: Date): string[] {
  const yesterday = usage.devices.filter((r) => Date.parse(r.first_seen_at) >= +start && Date.parse(r.first_seen_at) < +end);
  return [
    `🤖 코칭 답 — ${funnel.answers}번`,
    ...detailLines(detail, yesterday, usage.sessions),
    'ℹ️ 사람은 기기 수예요 (앱만, 팀원·점검 기기 제외). 「어림」은 1.6 이하 앱이라 결제 화면을 연 것으로 센 수예요.',
  ];
}

/** 어제(한국 날짜) 하루치 데이터를 모은다 */
export async function collectReport(now = Date.now()): Promise<ReportData> {
  const start = kstMidnight(now, -1);
  const end = kstMidnight(now, 0);
  const between = (col: string) => `${col}=gte.${encodeURIComponent(start.toISOString())}&${col}=lt.${encodeURIComponent(end.toISOString())}`;
  const joined = 'provider=not.is.null';
  // 이번 달 = 어제가 속한 달(한국 시간) 1일 0시부터
  const kst = new Date(start.getTime() + 9 * 60 * 60 * 1000);
  const monthStart = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1) - 9 * 60 * 60 * 1000);
  const [newMembers, members, totalMembers, sales, usage, detail] = await Promise.all([
    countRows('member', `${joined}&${between('created_at')}`),
    query<MemberRow>('member', `select=nickname,provider,email&${joined}&${between('created_at')}&order=created_at.asc&limit=${MEMBER_LIST_MAX}`),
    countRows('member', joined),
    query<SaleRow>('store_event', `select=store,kind,plan,product_id,amount,currency&environment=eq.Production&kind=in.(purchase,renewal,refund,cancel)&${between('created_at')}&limit=1000`), // Supabase 한 번에 최대 1000행 — 하루 결제가 그보다 많아지면 집계 함수로 바꿀 것
    readUsage(start, end),
    collectDetail(end, monthStart),
  ]);
  const funnel = usage && funnelOf(usage, start, end);
  return {
    day: kstDate(start),
    newMembers,
    members,
    totalMembers,
    sales,
    funnel,
    more: usage && funnel ? moreLines(usage, funnel, detail, start, end) : [],
    totals: revenueTotals(detail),
  };
}

/** 알림 시험 문구 — 예시는 실제 가입·결제가 아니라고 분명히 적는다 */
export function testMessage(): string {
  const signup = signupMessage({ nickname: '예시회원', provider: 'kakao', platform: 'android', source: '링크 instagram · reel', bonus: true, today: 1, total: 120 });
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
    const report = sample && supabaseReady() ? await notifyTelegram(`🧪 (시험 발송)\n${reportMessage(await collectReport())}`) : false;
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
