import { usePathname } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';

import { GradientButton } from '@/components/brand/brand';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { useToast } from '@/components/ui/toast';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { compareVersions } from '@/lib/app-update';
import { L } from '@/lib/i18n';
import { AGE_BANDS, answersFrom, applyAnswers, CONCERNS, LOVE_STATUSES, missingCount, QUICK_GENDERS, shouldAskProfile, type QuickAnswers } from '@/lib/profile-quick';
import type { UserProfile } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

/** 탭 첫 화면에서만 띄운다 — 가입·결제·로그인 복귀·코칭 중인 화면(막힌 요청 이어 하기)을 가리지 않게 (새 버전 안내와 같은 규칙) */
const CALM_PATHS = new Set(['/', '/practice', '/tips', '/my']);
/** 탭 화면에 돌아오자마자 덮지 않게 잠깐 기다린다 */
const SETTLE_MS = 900;

const freshUser = (): UserProfile => ({ name: '', gender: 'other', style: [], defaultTone: 'natural', emoji: 'on', createdAt: Date.now() });

/**
 * 가입 직후 「나를 알려 주세요」 — 루트 레이아웃에 한 번만 둔다 (lib/profile-quick).
 * 회원이 되었고 아직 묻지 않았으면, 탭 첫 화면에 돌아왔을 때 아래에서 올라온다. 새 버전 안내가 떠 있으면 그 뒤에.
 * 모두 선택 입력 — 「다음에 할게요」로 닫으면 다시 띄우지 않고, 마이 → 내 프로필에서 바꾼다.
 */
export function ProfileQuickHost({ enabled }: { enabled: boolean }) {
  const hydrated = useAppStore((s) => s.hydrated);
  const member = useAppStore((s) => s.member);
  const user = useAppStore((s) => s.user);
  const profileAskedAt = useAppStore((s) => s.profileAskedAt);
  const update = useAppStore((s) => s.appUpdate);
  const snooze = useAppStore((s) => s.updateSnooze);
  const pathname = usePathname();
  const toast = useToast();
  const [settled, setSettled] = useState(false);

  const wanted = enabled && hydrated && shouldAskProfile({ member, user, profileAskedAt });
  // 새 버전 안내(AppUpdateHost)가 같은 자리에 뜰 차례면 양보한다 — 미뤄 두면 그다음에 띄운다
  const updateFirst = update != null && (update.required || !(snooze != null && compareVersions(snooze.version, update.latest) >= 0 && Date.now() < snooze.until));
  const calm = CALM_PATHS.has(pathname);

  useEffect(() => {
    if (!wanted || !calm || updateFirst) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [wanted, calm, updateFirst]);

  const show = wanted && calm && settled && !updateFirst;
  useEffect(() => {
    if (!show) return;
    // 아이폰의 창 덮개는 키보드 아래에 깔린다 — 입력하다 떴으면 내린다
    Keyboard.dismiss();
    track('profile_quick', { action: 'show', missing: missingCount(useAppStore.getState().user) });
  }, [show]);

  if (!show) return null;

  const initial = answersFrom(user);
  const finish = (answers: QuickAnswers | null) => {
    const store = useAppStore.getState();
    store.markProfileAsked(Date.now());
    if (!answers) {
      track('profile_quick', { action: 'skip' });
      return;
    }
    const base = store.user ?? freshUser();
    const patch = applyAnswers(base, answers);
    store.setUser({ ...base, ...patch });
    track('profile_quick', {
      action: 'save',
      picked: [answers.gender, answers.ageBand, answers.loveStatus, answers.concern].filter(Boolean).length,
      gender: answers.gender ?? null,
      ageBand: answers.ageBand ?? null,
      loveStatus: answers.loveStatus ?? null,
      concern: answers.concern ?? null,
    });
    toast.show(L('고마워요! 다음 답장부터 반영할게요', 'Thanks! Your next replies will use this'), 'success');
  };

  const sheet = <ProfileQuickSheet initial={initial} onSave={(a) => finish(a)} onSkip={() => finish(null)} />;
  if (Platform.OS === 'ios') return <FullWindowOverlay>{sheet}</FullWindowOverlay>;
  return (
    // 안드로이드 뒤로 가기는 「다음에 할게요」
    <Modal visible transparent animationType="slide" onRequestClose={() => finish(null)}>
      {sheet}
    </Modal>
  );
}

export function ProfileQuickSheet({ initial, onSave, onSkip }: { initial: QuickAnswers; onSave: (answers: QuickAnswers) => void; onSkip: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [answers, setAnswers] = useState<QuickAnswers>(initial);
  const picked = [answers.gender, answers.ageBand, answers.loveStatus, answers.concern].filter(Boolean).length;
  // 고른 칩을 다시 누르면 고르지 않은 상태로
  const toggle = <K extends keyof QuickAnswers>(key: K, value: QuickAnswers[K]) => setAnswers((prev) => ({ ...prev, [key]: prev[key] === value ? undefined : value }));

  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
      <View style={[StyleSheet.absoluteFill, styles.backdrop]} />
      <View accessibilityViewIsModal onAccessibilityEscape={onSkip} style={[styles.sheet, { backgroundColor: theme.background, paddingBottom: insets.bottom + Spacing.lg }]}>
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={styles.head}>
            <AppText variant="title2" accessibilityRole="header">
              {L('나에게 꼭 맞는 코칭을 위해 알려 주세요', 'Tell us a little about you')}
            </AppText>
            <AppText variant="small" color="textSecondary">
              {L('모두 선택이에요. 고른 것만 답장에 반영하고, 마이 → 내 프로필에서 언제든 바꿀 수 있어요.', 'All optional. We only use what you pick, and you can change it anytime in My → Profile.')}
            </AppText>
          </View>
          <Group title={L('성별', 'Gender')}>
            {QUICK_GENDERS.map((g) => (
              <Chip key={g.key} label={g.label} selected={answers.gender === g.key} onPress={() => toggle('gender', g.key)} />
            ))}
          </Group>
          <Group title={L('나이', 'Age')}>
            {AGE_BANDS.map((b) => (
              <Chip key={b.key} label={b.label} selected={answers.ageBand === b.key} onPress={() => toggle('ageBand', b.key)} />
            ))}
          </Group>
          <Group title={L('지금 연애 상태', 'Where you are right now')}>
            {LOVE_STATUSES.map((s) => (
              <Chip key={s.key} label={s.label} selected={answers.loveStatus === s.key} onPress={() => toggle('loveStatus', s.key)} />
            ))}
          </Group>
          <Group title={L('요즘 가장 큰 고민', 'Your biggest worry lately')}>
            {CONCERNS.map((c) => (
              <Chip key={c.key} label={c.label} selected={answers.concern === c.key} onPress={() => toggle('concern', c.key)} />
            ))}
          </Group>
        </ScrollView>
        <View style={styles.actions}>
          <GradientButton title={picked ? L('저장하고 계속하기', 'Save and continue') : L('하나라도 골라 주세요', 'Pick at least one')} disabled={!picked} onPress={() => onSave(answers)} />
          <Button title={L('다음에 할게요', 'Maybe later')} variant="ghost" size="md" onPress={onSkip} />
        </View>
      </View>
    </View>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <AppText variant="smallStrong" color="textSecondary">
        {title}
      </AppText>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    width: '100%',
    maxWidth: MaxContentWidth,
    maxHeight: '90%',
    alignSelf: 'center',
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.xl,
    gap: Spacing.md,
  },
  handle: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: -Spacing.xs },
  scroll: { flexGrow: 0 },
  body: { gap: Spacing.lg, paddingBottom: Spacing.xs },
  head: { gap: Spacing.xs },
  group: { gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  actions: { gap: Spacing.xs, paddingTop: Spacing.xs },
});
