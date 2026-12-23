/**
 * 속마음 결과서 (1.7.0) — 「그 사람은 지금 나를 어떻게 볼까」 한 편. 한 화면이 네 모습으로 바뀐다:
 *   아직 없음(차례 · 읽을 대화 · 값) → 쓰는 중 → 잠김(결론과 첫 근거까지) → 열림
 *
 * 만드는 것은 무료이고 횟수도 쓰지 않는다. 여는 데 결과서 1건이 든다(1년권·구독·팀원은 그냥 열린다).
 * 사는 것은 결제 시트(/unlock) — 산 뒤 저장소의 openDeepReport 를 부르면 보고 있던 자리에서 글이 채워진다.
 * 상대가 거절한 대화에는 값도 결제 버튼도 보이지 않는다(lib/deep-request deepUnpriced). 새로 쓰면 처음부터 다 열린다.
 * 스토어에 상품이 없으면(아직 심사 중인 스토어·웹) 새로 만들기를 꺼내지 않는다. 만들어 둔 것과 예전 보고서는 언제나 볼 수 있다.
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientButton } from '@/components/brand/brand';
import { AiReportLink } from '@/components/coach/ai-report-sheet';
import { isUnnamedCrush } from '@/components/crush/crush-name';
import { useCelebrate } from '@/components/fx/celebration';
import { LockedReport } from '@/components/report/locked-report';
import { OldReports } from '@/components/report/old-reports';
import { OpenReport } from '@/components/report/open-report';
import { ReportIntro } from '@/components/report/report-intro';
import { ReportMaking } from '@/components/report/report-making';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { useToast } from '@/components/ui/toast';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useAiBack } from '@/hooks/use-ai-back';
import { kktiLabel } from '@/hooks/use-coach';
import { reportReachable, useReportWay, type ReportWay } from '@/hooks/use-report-way';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { paywallTarget } from '@/lib/billing/paywall-route';
import { formatDay } from '@/lib/billing/quota';
import { makeDeepReport, useDeepJobs } from '@/lib/deep-job';
import { deepPreview } from '@/lib/deep-preview';
import { deepMaterials, deepRefresh, deepUnpriced, hasMaterials } from '@/lib/deep-request';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { authAvailable } from '@/lib/supabase';
import type { ChatMessage, Crush, UserProfile } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

const TITLE = L('속마음 결과서', 'Deep report');
const EMPTY: ChatMessage[] = [];
/** 지금 이 화면으로 보고 있는 상대 — 만드는 동안 나갔다 돌아왔으면 「다 됐어요」를 따로 알리지 않는다 */
const onScreen = new Set<string>();

export default function DeepReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const crush = useAppStore((s) => (id ? s.crushes[id] : undefined));
  const user = useAppStore((s) => s.user);
  if (crush && user && !crush.secret) return <Report key={crush.id} crush={crush} user={user} />;
  return (
    <Screen>
      <Stack.Screen options={{ title: TITLE }} />
      {crush?.secret ? (
        <EmptyState
          emoji="🕶️"
          title={L('비밀 상담은 결과서를 만들 수 없어요', 'No reports for private chats')}
          description={L('나가면 지워지는 대화라, 결과서를 만들어도 남길 수가 없어요.', 'Private chats are erased when you leave, so there’s nowhere to keep a report.')}
        />
      ) : (
        <EmptyState emoji="🫥" title={L('채팅방을 찾을 수 없어요', 'Chat not found')} actionTitle={L('홈으로', 'Go home')} onAction={() => router.dismissTo?.('/(tabs)')} />
      )}
    </Screen>
  );
}

function Report({ crush, user }: { crush: Crush; user: UserProfile }) {
  const theme = useTheme();
  const router = useRouter();
  const toast = useToast();
  const celebrate = useCelebrate();
  const messages = useAppStore((s) => s.messages[crush.id]) ?? EMPTY;
  const kkti = useAppStore((s) => s.kkti);
  const guest = useAppStore((s) => authAvailable && s.member == null);
  const openDeepReport = useAppStore((s) => s.openDeepReport);
  const job = useDeepJobs((s) => s[crush.id]);
  const [attempt, setAttempt] = useState(0);
  const way = useReportWay(attempt);
  /** 지난 결과서를 펼쳐 보는 중이면 그 순서 */
  const [pastIndex, setPastIndex] = useState<number | null>(null);

  const { deep } = crush;
  const past = pastIndex == null ? undefined : crush.deepPast?.[pastIndex];
  const materials = useMemo(() => deepMaterials(messages, crush.chat), [messages, crush.chat]);
  const refresh = deep ? deepRefresh(deep, { crush, user, kkti: kktiLabel(kkti), messages }) : null;
  const making = job?.startedAt != null;
  const reachable = reportReachable(way);
  const unpriced = deepUnpriced(materials, deep);
  const phase = past ? 'open' : making ? 'making' : deep ? (deep.opened || way.kind === 'free' ? 'open' : 'locked') : reachable ? 'intro' : 'closed';

  // ── 열기 ────────────────────────────────────
  const how = useRef<'owned' | 'premium' | null>(null);
  useEffect(() => {
    if (!deep || deep.opened || way.kind !== 'free') return;
    how.current = 'premium';
    openDeepReport(crush.id);
  }, [deep, way.kind, openDeepReport, crush.id]);
  const before = useRef(deep);
  useEffect(() => {
    const prev = before.current;
    before.current = deep;
    if (!deep?.opened || prev?.at !== deep.at || prev.opened) return;
    // 내 버튼도 이용권도 아니면 결제 시트가 산 뒤에 연 것이다
    track('deep_open', { how: how.current ?? 'bought' });
    how.current = null;
  }, [deep]);
  const openOwned = () => {
    how.current = 'owned';
    if (!openDeepReport(crush.id)) return;
    haptic.celebrate();
    celebrate({ kind: 'sparkles', count: 16, haptic: false });
  };
  const buy = () => router.push(paywallTarget('report', { crushId: crush.id }));

  // ── 이용 기록 ─────────────────────────────────
  useEffect(() => {
    if (phase === 'locked') track('deep_locked_view');
  }, [phase, deep?.at]);
  const priced = way.kind === 'buy' && !unpriced && ((phase === 'intro' && hasMaterials(materials)) || phase === 'locked');
  const seen = useRef(false);
  useEffect(() => {
    if (!priced || seen.current) return;
    seen.current = true;
    track('offer_seen', { surface: 'report', reason: 'report', guest, plans: 'report', sale: false, ask: 'none' });
  }, [priced, guest]);

  // ── 만들기 ──────────────────────────────────
  const aiBack = useAiBack();
  useEffect(() => {
    onScreen.add(crush.id);
    return () => void onScreen.delete(crush.id);
  }, [crush.id]);
  const make = async () => {
    setPastIndex(null);
    const made = await makeDeepReport(crush.id, aiBack);
    const here = onScreen.has(crush.id);
    if (made && here) haptic.arrive();
    // 다른 화면에 가 있으면 다 됐다고 알린다
    else if (made) toast.show(L('속마음 결과서가 나왔어요. 대화방에서 볼 수 있어요', 'Your deep report is ready. Find it in your chat'), 'success');
    else if (here && useDeepJobs.getState()[crush.id]?.error) haptic.error();
  };
  const toChat = () => router.dismissTo({ pathname: '/crush/[id]', params: { id: crush.id } });

  const name = isUnnamedCrush(crush.name) ? null : crush.name.trim();
  const eyebrowOf = (at: number) => (name ? L(`${name}님 속마음 결과서 · ${formatDay(at)}`, `Deep report on ${name} · ${formatDay(at)}`) : L(`속마음 결과서 · ${formatDay(at)}`, `Deep report · ${formatDay(at)}`));
  const shown = past ?? deep;
  /** 버튼이 화면 아래에 붙는 모습인지 */
  const bar = phase === 'intro' || phase === 'locked';
  const canRemake = refresh != null && reachable;
  const old = <OldReports past={crush.deepPast ?? []} legacy={crush.report} expanded={phase === 'closed'} onOpen={setPastIndex} />;

  return (
    <View style={styles.flex}>
      <Stack.Screen options={{ title: phase !== 'closed' ? TITLE : crush.report ? L('상대 분석 보고서', 'Crush report') : '' }} />
      {/* 모습이 바뀌면 맨 위부터 다시 — 잠긴 것이 열릴 때만 보던 자리를 지킨다 */}
      <Screen key={past ? `past-${past.at}` : shown && !making ? `report-${shown.at}` : phase} safeBottom={!bar} contentStyle={bar ? styles.aboveBar : styles.content}>
        {phase === 'making' ? <ReportMaking startedAt={job?.startedAt ?? Date.now()} /> : null}

        {phase === 'intro' ? (
          <>
            <ReportIntro title={titleOf(name)} materials={materials} chat={crush.chat} />
            {old}
          </>
        ) : null}

        {phase === 'closed' ? (
          way.kind === 'loading' ? (
            <ActivityIndicator style={styles.wait} />
          ) : crush.report ? (
            old
          ) : (
            <EmptyState emoji="🫥" title={L('지금은 볼 수 없는 화면이에요', 'This page isn’t available right now')} actionTitle={L('대화방으로', 'Back to chat')} onAction={toChat} />
          )
        ) : null}

        {(phase === 'locked' || phase === 'open') && shown ? (
          <>
            {job?.error && !past ? <Failure text={job.error} /> : null}
            {phase === 'locked' && unpriced ? (
              // 거절 앞의 다정한 결론이 지금 이야기로 읽히지 않게
              <View style={[styles.box, styles.newTalk, { backgroundColor: theme.surface }]}>
                <AppText variant="small" style={styles.flex}>
                  {L('이 결과서는 상대가 거절하기 전에 쓴 글이에요. 지금 마음과 다를 수 있어요.', 'This was written before they said no, so it may not match how things are now.')}
                </AppText>
              </View>
            ) : phase === 'locked' && canRemake ? (
              <NewTalk why={refresh} onPress={make} />
            ) : null}
            {phase === 'open' ? <OpenReport report={shown.data} eyebrow={eyebrowOf(shown.at)} /> : <LockedReport preview={deepPreview(shown.data)} eyebrow={eyebrowOf(shown.at)} />}
            <View style={styles.end}>
              {phase === 'open' ? (
                <View style={styles.actions}>
                  <GradientButton title={L('이어서 물어보기', 'Keep asking')} onPress={toChat} />
                  {canRemake && !past ? (
                    <>
                      <Button variant="secondary" title={refresh === 'talk' ? L('새 대화까지 넣어 다시 만들기', 'Redo it with your new chats') : L('바뀐 정보로 다시 만들기', 'Redo it with the new info')} onPress={make} />
                      <AppText variant="caption" color="textSecondary" align="center">
                        {remakeNote(way, unpriced)}
                      </AppText>
                    </>
                  ) : null}
                  {past ? <Button variant="ghost" title={L('가장 최근 결과서로', 'Back to the latest report')} onPress={() => setPastIndex(null)} /> : null}
                </View>
              ) : null}
              <AppText variant="caption" color="textSecondary" align="center">
                {L('AI가 대화만 보고 쓴 추측이에요.\n실제 마음과 다를 수 있으니 참고로만 봐 주세요.', 'This is an AI guess based only on your chat. It may not match how they really feel, so take it as a second opinion.')}
              </AppText>
              <AiReportLink mode="deep" report={shown.data} open={phase === 'open'} label={L('이 결과서 신고', 'Report this AI report')} />
            </View>
            {past ? null : old}
          </>
        ) : null}
      </Screen>

      {phase === 'intro' ? (
        <Bar note={hasMaterials(materials) ? makeNote(way, unpriced) : L('캡처를 올리면 답장 추천도 같이 받아요', 'You’ll get reply ideas for it too')}>
          {job?.error ? <Failure text={job.error} /> : null}
          {hasMaterials(materials) ? (
            <GradientButton title={job?.error ? L('다시 만들기', 'Try again') : L('결과서 만들기', 'Write my report')} onPress={make} />
          ) : (
            <GradientButton title={L('대화 캡처 올리기', 'Upload a screenshot')} onPress={toChat} />
          )}
        </Bar>
      ) : null}
      {phase === 'locked' ? (
        <Bar note={openNote(way, unpriced)}>
          {unpriced ? (
            // 거절 앞에 써 둔 결과서는 팔지 않는다 — 새로 쓰면 전체가 열린다
            <GradientButton title={L('무료로 새로 쓰기', 'Rewrite for free')} onPress={make} />
          ) : way.kind === 'owned' ? (
            <GradientButton title={L('결과서 1건으로 열기', 'Open with 1 report')} onPress={openOwned} />
          ) : way.kind === 'buy' ? (
            <GradientButton title={L(`${way.price}${way.price.endsWith('원') ? '으로' : '로'} 전체 보기`, `Read it all for ${way.price}`)} onPress={buy} />
          ) : way.kind === 'loading' || (way.kind === 'none' && way.again) ? (
            <GradientButton title={L('다시 확인', 'Check again')} loading={way.kind === 'loading'} onPress={() => setAttempt((n) => n + 1)} />
          ) : null}
        </Bar>
      ) : null}
    </View>
  );
}

/** 이름이 길면 줄을 강제로 나누지 않는다 */
function titleOf(name: string | null): string {
  if (!name) return L('그 사람은 지금\n나를 어떻게 볼까', 'How do they\nreally see you?');
  const br = Array.from(name).length > 8 ? ' ' : '\n';
  return L(`${name}님은 지금${br}나를 어떻게 볼까`, `How does ${name}${br}really see you?`);
}

const NO_CHARGE = L('상대가 거절한 대화에는 돈을 받지 않아요', 'We don’t charge when they’ve said no');

/** 만들기 버튼 아래 한 줄 — 누르기 전에 값을 먼저 밝힌다. unpriced: 값을 받지 않는 대화 (거절) */
function makeNote(way: ReportWay, unpriced: boolean): string {
  if (unpriced) return `${NO_CHARGE}\n${L('전체를 바로 볼 수 있어요', 'You’ll see all of it')}`;
  if (way.kind === 'paused') return L('앞부분은 무료예요 · 전체 보기는 AI가 돌아오면 열려요', 'The first part is free. The full report opens once our AI is back');
  if (way.kind === 'buy') return L(`앞부분은 무료예요 · 전체 보기 ${way.price}`, `The first part is free · Full report ${way.price}`);
  if (way.kind === 'owned') return L(`가진 결과서 ${way.left}건으로 전체를 볼 수 있어요`, `You have ${way.left} ${way.left === 1 ? 'report' : 'reports'} to open it with`);
  return L('무제한 이용 중이라 전체를 바로 볼 수 있어요', 'Included in your plan, open in full');
}

/** 결과서는 서버에 올리지 않아 이 기기에만 있다 — 앱을 지우거나 기기를 바꾸면 되찾지 못한다 */
const KEPT_HERE = L('이 기기에서 계속 볼 수 있어요', 'Yours to keep on this device');

/** 여는 버튼 아래 한두 줄 */
function openNote(way: ReportWay, unpriced: boolean): string {
  if (unpriced) return `${NO_CHARGE}\n${L('새로 쓰면 전체를 볼 수 있어요', 'Rewrite it to read all of it')}`;
  if (way.kind === 'owned') return `${L(`가진 결과서 ${way.left}건`, `You have ${way.left} ${way.left === 1 ? 'report' : 'reports'}`)} · ${KEPT_HERE}`;
  if (way.kind === 'buy') return `${L('한 번만 결제 · 하루 무제한 포함', 'Pay once · 24h unlimited included')}\n${KEPT_HERE}`;
  if (way.kind === 'paused') return L('지금 AI가 잠시 멈춰 있어요\n고쳐지면 열 수 있어요', 'Our AI is down right now\nYou can open this once it’s back');
  return way.kind === 'loading' ? L('스토어에서 값을 확인하고 있어요', 'Checking the price in the store') : L('지금은 스토어에서 전체 보기를 열 수 없어요', 'The full report isn’t available in the store right now');
}

function remakeNote(way: ReportWay, unpriced: boolean): string {
  const keep = L('지금 결과서는 그대로 남아요', 'This report stays here');
  if (unpriced) return `${keep} · ${L('새 결과서도 무료예요', 'The new one is free too')}`;
  if (way.kind === 'buy') return `${keep} · ${L(`새 결과서 전체 보기 ${way.price}`, `New full report ${way.price}`)}`;
  return way.kind === 'owned' ? `${keep} · ${L('새 결과서는 1건을 써서 열어요', 'The new one uses 1 report')}` : keep;
}

/** 화면 아래 붙은 버튼 자리 — 작은 화면에서도 값과 버튼이 늘 보인다 */
function Bar({ note, children }: { note: string; children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { backgroundColor: theme.background, borderTopColor: theme.separator, paddingBottom: insets.bottom + Spacing.md }]}>
      <View style={styles.barInner}>
        {children}
        <AppText variant="caption" color="textSecondary" align="center">
          {note}
        </AppText>
      </View>
    </View>
  );
}

function Failure({ text }: { text: string }) {
  const theme = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={[styles.box, { backgroundColor: theme.surface }]}>
      <AppText variant="small" color="danger">
        {text}
      </AppText>
      <AppText variant="small" color="textSecondary">
        {L('돈도 횟수도 쓰지 않았어요.', 'You weren’t charged, and no session was used.')}
      </AppText>
    </View>
  );
}

/** 아직 열지 않은 결과서보다 새 대화가 생겼다 — 옛 결과서를 팔지 않게, 새로 쓰기를 먼저 권한다 (무료) */
function NewTalk({ why, onPress }: { why: 'talk' | 'profile' | null; onPress: () => void }) {
  const theme = useTheme();
  return (
    <PressableScale feedback="tap" onPress={onPress} style={[styles.box, styles.newTalk, { backgroundColor: theme.surface }]}>
      <AppText variant="small" style={styles.flex}>
        {why === 'talk' ? L('이 결과서를 쓴 뒤에 새 대화가 생겼어요', 'You’ve had new chats since this was written') : L('이 결과서를 쓴 뒤에 정보가 바뀌었어요', 'Their info changed since this was written')}
      </AppText>
      <AppText variant="smallStrong" color="primary">
        {L('무료로 새로 쓰기', 'Rewrite for free')}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg },
  aboveBar: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg, paddingBottom: Spacing.xxxl },
  wait: { paddingTop: Spacing.xxxl },
  end: { gap: Spacing.xl, paddingTop: Spacing.xxxl },
  actions: { gap: Spacing.sm + 2 },
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.md, paddingHorizontal: Spacing.lg },
  barInner: { gap: Spacing.sm, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  box: { borderRadius: Radius.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, gap: 2 },
  newTalk: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginBottom: Spacing.xl, minHeight: 48 },
});
