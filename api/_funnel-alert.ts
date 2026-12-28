/**
 * 결제 흐름·KKTI 텔레그램 알림 — 결제 화면 열림·앱 받기 누름·결제창 진입·결제 결과(완료·취소·오류·대기)·AI 가 멈춰 결제를 막음,
 * KKTI 검사 완료(같은 묶음의 결과 공유는 한 줄로).
 * /api/track 이 이용 기록을 저장한 뒤 부른다 (저장 조건을 통과한 기록만 — 만 14세 미만·처리 정지 기기·수집 판 미달은 여기까지 오지 않음).
 *
 * 한 번 받은 묶음(앱은 8초마다 모아 보냄)에서 알릴 이벤트를 모아 기기당 메시지 한 통으로 보낸다.
 * 결제 화면만 연 것(결제 시도 없음)·KKTI 검사 완료는 같은 기기에서 각각 10분에 한 번만 알린다(다시 해 보기 도배 방지). 결제창 진입·결과는 늘 알린다.
 * 스토어가 확인한 실제 결제는 따로 /api/store-apple·store-google 이 알린다 (여기는 앱이 보고한 결과).
 *
 * 환경변수 FUNNEL_ALERTS: 'off' 면 보내지 않음, 'purchase' 면 결제창 진입·결과만(결제 화면 열림·앱 받기·KKTI 제외). 없으면 전부.
 * 환경변수 KKTI_ALERTS: 'off' 면 KKTI 알림만 끈다.
 * 이용자가 적은 값(닉네임·이메일·유입 경로·오류 문구)은 escapeHtml 로 감싼다.
 *
 * 글은 세 줄까지: 무슨 일 · 누구 · 지금까지 (2026-12-29 「깔끔하게」). 소리는 결제 오류·승인 대기·AI 멈춤에만 — 구경·시도·취소는 조용히 쌓인다.
 * 앱이 보고한 결제 완료도 조용히 — 스토어 확인 알림이 소리를 낸다.
 */
import { kktiType } from '../src/lib/kkti';
import { cameFrom } from './_report-detail';
import { PLAN_LABELS } from './_store';
import { countRows, query } from './_supabase';
import { escapeHtml, kstMidnight, notifyTelegram, telegramReady } from './_telegram';

export interface AlertEvent {
  name: string;
  props: Record<string, string | number | boolean | null> | null;
}

/** 결제 화면을 연 곳 (src/lib/billing/paywall-route.ts 의 PaywallReason) */
const REASON_LABELS: Record<string, string> = {
  quota: '무료 횟수를 다 써서',
  // 잠긴 답이 도착하면 시트가 저절로 한 번 올라온다 — 누른 것처럼 적지 않는다
  unlock: '잠긴 답이 나와서',
  regenerate: '다른 답장 더 보기에서',
  my: '마이 탭에서',
  // 남은 횟수를 알려 주는 줄 — 채팅방 입력창 위와 홈
  banner: '남은 횟수 안내에서',
  // 채팅 속 「답장이 도움이 됐나요?」 카드 (1.0.5~1.6.x)
  upsell: '채팅 속 「도움이 됐나요?」 카드에서',
  report: '속마음 결과서에서',
  practice: '연애 연습에서',
  mind: '속마음 카드에서',
  renew: '이용권이 곧 끝나서',
};

const PLATFORM_LABELS: Record<string, string> = { ios: '아이폰', android: '안드로이드', web: '웹' };

/** 이벤트 하나의 중요도 — 클수록 제목에 쓴다. 0 이면 알리지 않는다 */
const RANK: Record<string, number> = {
  paywall_close: 1,
  offer_seen: 1,
  paywall_open: 2,
  app_download_click: 3,
  sell_stopped: 3,
  purchase_start: 4,
  purchase_cancelled: 5,
  purchase_pending: 6,
  purchase_error: 7,
  purchase_purchased: 8,
  purchase_granted: 8,
  kkti_complete: 3,
  kkti_share: 1,
  kkti_open_shared: 1,
};
/** 결제창 진입·결과 — 쿨다운 없이 늘 알림 */
const PURCHASE_EVENTS = new Set(['purchase_start', 'purchase_cancelled', 'purchase_pending', 'purchase_error', 'purchase_purchased', 'purchase_granted']);
/** 소리를 내는 것 — 사장님이 바로 볼 일 */
const LOUD = new Set(['purchase_error', 'purchase_pending', 'sell_stopped']);
/** 이것만 있으면(값을 봄·결제 화면 닫기·KKTI 공유·친구 링크로 들어옴) 알리지 않는다 — 다른 알림에 한 줄로만 붙인다 */
const TAIL_ONLY = new Set(['offer_seen', 'paywall_close', 'kkti_share', 'kkti_open_shared']);
const KKTI_EVENTS = new Set(['kkti_complete', 'kkti_share', 'kkti_open_shared']);

/** KKTI 결과 공유 방법 (src/app/kkti/result.tsx 의 channel) */
const SHARE_LABELS: Record<string, string> = {
  kakao: '카카오톡',
  instagram: '인스타그램',
  link: '링크 복사',
  copy: '링크 복사',
  x: 'X',
  threads: '스레드',
  web_share: '공유 창',
  system: '공유 창',
  image: '이미지 저장',
};

export const PAYWALL_COOLDOWN_MS = 10 * 60 * 1000;
/** 한 서버 인스턴스가 한 시간에 보내는 알림 상한 (가짜 기기 ID 로 대화방을 도배하지 못하게) */
export const HOURLY_CAP = 40;

const text = (v: unknown, max = 80): string => escapeHtml(String(v ?? '').slice(0, max));
const planName = (plan: string): string => (PLAN_LABELS as Record<string, string>)[plan] ?? text(plan, 24);
/** 결제 화면이 보낸 상품 — 타임 세일 특가로 결제하면 sale: true 가 함께 온다 */
const planText = (props: AlertEvent['props']): string => `${props?.plan ? planName(String(props.plan)) : '상품 모름'}${props?.sale === true ? ' 특가' : ''}`;

/** 그 일이 무엇인지 한 줄 — 굵은 제목과 짧은 설명. 제목이 되지 않는 이벤트(닫기·공유 등)는 null */
export function eventTitle(e: AlertEvent): string | null {
  const p = e.props;
  const line = (icon: string, title: string, ...notes: (string | null | false | undefined)[]) => [`${icon} <b>${title}</b>`, ...notes.filter(Boolean)].join(' · ');
  switch (e.name) {
    case 'paywall_open':
      return line('👀', '결제 화면 구경', REASON_LABELS[String(p?.reason ?? '')] ?? (p?.reason ? text(p.reason, 24) : null));
    case 'sell_stopped':
      return line('⛔', 'AI 가 멈춰 이용권을 못 팔았어요');
    case 'app_download_click':
      return line('📲', '웹에서 앱 받기 누름', p?.store === 'ios' ? '앱스토어' : p?.store === 'android' ? '플레이 스토어' : null, p?.reason === 'start' ? '첫 화면 띠' : p?.reason === 'tabs' ? '탭 아래 띠' : null);
    case 'purchase_start':
      return line('🛒', '결제창 열었어요', planText(p));
    case 'purchase_purchased':
    case 'purchase_granted':
      return line('✅', '앱에서 결제 완료', planText(p), '스토어 확인 기다리는 중');
    case 'purchase_cancelled':
      return line('↩️', '결제창에서 돌아감', planText(p), typeof p?.sec === 'number' && `${Math.round(p.sec)}초 만에`);
    case 'purchase_pending':
      return line('⏳', '결제 승인 대기', planText(p));
    case 'purchase_error': {
      const code = [p?.code, p?.rc].filter((v) => v != null && v !== '').map((v) => text(v, 40)).join(' · ');
      return `${line('⚠️', '결제 오류', planText(p))}${p?.message || code ? `\n${[p?.message ? text(p.message, 100) : '', code ? `(${code})` : ''].filter(Boolean).join(' ')}` : ''}`;
    }
    case 'kkti_complete': {
      const code = String(p?.code ?? '');
      const type = kktiType(code);
      return line('🧪', 'KKTI 검사 완료', type ? `${type.emoji} ${type.code} ${type.name}` : code ? text(code, 12) : '유형 모름', p?.via === 'friend' && '친구 링크로');
    }
    default:
      return null;
  }
}

/** 제목 뒤에 짧게 붙이는 말 — 같은 묶음에 함께 온 닫기·공유 */
function tailNote(e: AlertEvent): string | null {
  const p = e.props;
  if (e.name === 'paywall_close') return typeof p?.sec === 'number' ? `${Math.round(p.sec)}초 보고 닫음` : '닫음';
  if (e.name === 'kkti_share') return `${SHARE_LABELS[String(p?.channel ?? '')] ?? (p?.channel ? text(p.channel, 20) : '')} 공유`.trim();
  return null;
}

/** 이 묶음에서 알릴 이벤트만 (모드·닫기만 있는 경우 반영) */
export function alertEvents(events: AlertEvent[], mode: string | undefined = process.env.FUNNEL_ALERTS, kktiMode: string | undefined = process.env.KKTI_ALERTS): AlertEvent[] {
  const m = (mode ?? '').trim().toLowerCase();
  if (m === 'off' || m === '0' || m === 'false') return [];
  const k = (kktiMode ?? '').trim().toLowerCase();
  const kktiOff = k === 'off' || k === '0' || k === 'false' || m === 'purchase';
  const picked = events.filter(
    (e) => RANK[e.name] && !(kktiOff && KKTI_EVENTS.has(e.name)) && (m !== 'purchase' || PURCHASE_EVENTS.has(e.name) || TAIL_ONLY.has(e.name)),
  );
  return picked.some((e) => !TAIL_ONLY.has(e.name)) ? picked : [];
}

export interface AlertContext {
  platform: string | null;
  appVersion: string | null;
  premiumPlan: string | null;
  member: { nickname: string | null; email: string | null } | null;
  /** 들어온 경로 (escape 된 값) */
  source: string | null;
  coachCount: number | null;
  paywallOpens: number | null;
  /** 오늘(한국 시간) KKTI 검사 완료 수 — KKTI 알림일 때만 */
  kktiToday?: number | null;
}

/** 텔레그램 메시지 (HTML) — 가장 중요한 일 하나를 제목으로, 그다음 누구인지와 지금까지 쓴 것 */
export function funnelMessage(events: AlertEvent[], ctx: AlertContext): string {
  const rank = (e: AlertEvent) => RANK[e.name] ?? 0;
  // 같은 무게면 나중 것 (특가를 닫고 다른 상품을 다시 연 경우 등)
  const top = events.reduce<AlertEvent | null>((best, e) => (!best || rank(e) >= rank(best) ? e : best), null);
  // 결제까지 간 묶음에서는 「몇 초 보고 닫음」이 헷갈리게만 한다
  const tails = top && !PURCHASE_EVENTS.has(top.name) ? [...new Set(events.map(tailNote).filter(Boolean))] : [];
  const title = [top && eventTitle(top), ...tails].filter(Boolean).join(' · ');
  // 이메일은 연락이 필요한 결제 오류에만
  const email = top?.name === 'purchase_error' && ctx.member?.email ? text(ctx.member.email, 80) : null;
  const device = [ctx.platform ? (PLATFORM_LABELS[ctx.platform] ?? text(ctx.platform, 16)) : '기기 모름', ctx.appVersion ? text(ctx.appVersion, 16) : null].filter(Boolean).join(' ');
  const who = [ctx.member ? text(ctx.member.nickname ?? '닉네임 없음', 40) : '비회원', email, device, ctx.source ?? '경로 모름'].filter(Boolean).join(' · ');
  const stats = [
    ctx.kktiToday != null ? `KKTI 오늘 ${ctx.kktiToday}번째` : null,
    ctx.coachCount ? `코칭 ${ctx.coachCount}회` : null,
    ctx.paywallOpens ? `결제 화면 ${ctx.paywallOpens}번째` : null,
    ctx.premiumPlan ? `이용 중 ${planName(ctx.premiumPlan)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return [title, who, stats].filter(Boolean).join('\n');
}

// ── 쿨다운·상한 (인스턴스 메모리 — 최선 노력. 인스턴스가 여러 개면 조금 더 갈 수 있음) ──
const lastPaywallAlert = new Map<string, number>();
let hourStart = 0;
let sentThisHour = 0;

/** 테스트용 */
export function resetFunnelAlertState(): void {
  lastPaywallAlert.clear();
  hourStart = 0;
  sentThisHour = 0;
}

/** 보낼지 정하고 보낼 거면 기록한다 */
export function shouldAlert(deviceId: string, events: AlertEvent[], now = Date.now()): boolean {
  if (!events.length) return false;
  if (now - hourStart >= 60 * 60 * 1000) {
    hourStart = now;
    sentThisHour = 0;
  }
  if (sentThisHour >= HOURLY_CAP) return false;
  const purchase = events.some((e) => PURCHASE_EVENTS.has(e.name));
  // 결제 화면과 KKTI 는 따로 센다 (KKTI 를 하고 바로 결제 화면을 열어도 둘 다 알림)
  const key = `${deviceId}:${events.some((e) => e.name === 'kkti_complete') ? 'kkti' : 'paywall'}`;
  if (!purchase) {
    const last = lastPaywallAlert.get(key);
    if (last != null && now - last < PAYWALL_COOLDOWN_MS) return false;
  }
  lastPaywallAlert.set(key, now);
  if (lastPaywallAlert.size > 2000) lastPaywallAlert.delete(lastPaywallAlert.keys().next().value as string);
  sentThisHour += 1;
  return true;
}

interface UserRow {
  user_id: string | null;
  source: string | null;
  source_detail: Record<string, unknown> | null;
}

/** 알림에 붙일 회원·유입·횟수를 모은다. 못 읽은 값은 비워 둔다 */
async function loadContext(
  deviceId: string,
  base: Pick<AlertContext, 'platform' | 'appVersion' | 'premiumPlan'> & { source: string | null },
  kkti: boolean,
): Promise<AlertContext> {
  const device = `device_id=eq.${encodeURIComponent(deviceId)}`;
  const [users, coachCount, paywallOpens, kktiToday] = await Promise.all([
    query<UserRow>('app_user', `select=user_id,source,source_detail&${device}&limit=1`),
    countRows('app_event', `${device}&name=eq.coach_success`),
    countRows('app_event', `${device}&name=eq.paywall_open`),
    kkti ? countRows('app_event', `name=eq.kkti_complete&created_at=gte.${encodeURIComponent(kstMidnight().toISOString())}`) : Promise.resolve(undefined),
  ]);
  const user = users?.[0] ?? null;
  const members = user?.user_id
    ? await query<{ nickname: string | null; email: string | null }>('member', `select=nickname,email&user_id=eq.${encodeURIComponent(user.user_id)}&provider=not.is.null&limit=1`)
    : null;
  const source = cameFrom(user && { ...user, platform: base.platform }) ?? cameFrom({ source: base.source, source_detail: null, platform: base.platform });
  return { ...base, source, member: members?.[0] ?? null, coachCount, paywallOpens, ...(kktiToday !== undefined ? { kktiToday } : {}) };
}

/**
 * 결제 흐름 알림을 보낸다. 텔레그램이 없거나 알릴 이벤트가 없으면 아무것도 읽지 않는다. 실패해도 예외 없음.
 * 이용 기록 응답이 늘어지지 않게 조회·전송을 합쳐 timeoutMs 안에 끝낸다.
 */
export async function alertFunnel(
  deviceId: string,
  events: AlertEvent[],
  base: Pick<AlertContext, 'platform' | 'appVersion' | 'premiumPlan'> & { source: string | null },
  timeoutMs = 6000,
): Promise<boolean> {
  if (!telegramReady()) return false;
  const picked = alertEvents(events);
  if (!shouldAlert(deviceId, picked)) return false;
  const work = (async () => {
    try {
      return await notifyTelegram(funnelMessage(picked, await loadContext(deviceId, base, picked.some((e) => e.name === 'kkti_complete'))), { silent: !picked.some((e) => LOUD.has(e.name)) });
    } catch (e) {
      console.warn('[funnel-alert] 실패:', e instanceof Error ? e.name : 'unknown');
      return false;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
