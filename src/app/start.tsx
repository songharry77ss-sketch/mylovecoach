import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GradientButton, SenditLogo, WashBackground } from '@/components/brand/brand';
import { roomIdFor, WhoSheet, type WhoTarget } from '@/components/coach/who-sheet';
import { StartConsentSheet, type StartConsentAnswer } from '@/components/consent/start-consent-sheet';
import { DemoReel } from '@/components/fx/demo-reel';
import { AppStrip } from '@/components/ui/app-strip';
import { AppText } from '@/components/ui/app-text';
import { IconButton } from '@/components/ui/icon-button';
import { useInsetFill } from '@/components/ui/list-group';
import { PressableScale } from '@/components/ui/pressable-scale';
import { StatusBarScrim, useScrolledPast } from '@/components/ui/system-bars';
import { useToast } from '@/components/ui/toast';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { track } from '@/lib/analytics';
import { useQuota } from '@/lib/billing/gate';
import { APP_CONFIG } from '@/lib/config';
import { errorText } from '@/lib/format';
import { freshUser } from '@/lib/fresh';
import { haptic } from '@/lib/haptics';
import { L } from '@/lib/i18n';
import { deleteImageQuietly, pickImage, type PickedImage } from '@/lib/images';
import { privacyUrl } from '@/lib/privacy-copy';
import { GUIDE_VERSION, sortCrushes, useAppStore } from '@/store/app-store';

type StartMode = 'image' | 'text' | 'browse';
/** 글칸을 연 까닭 — 글 버튼 · 상황 칩 · 사진 고르기를 취소함 · 검색 가이드에서 채워 옴 */
type WriteFrom = 'button' | 'example' | 'cancel' | 'guide';

/** 검색 가이드(/guide/…)의 「답장 받기」로 들어오면 그 상황을 입력칸에 채워 둔다 (?q=). 너무 길면 자른다 */
const prefillOf = (q: string | string[] | undefined) => (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 200) ?? '';

/** 상황 칩 셋 — 칩은 짧게, 채우는 글은 좋은 답이 나올 만큼 자세히 (이렇게 적으면 된다는 본보기이기도 하다) */
const EXAMPLES = L(
  [
    { label: '읽씹 3시간째… 또 보내도 돼?', text: '읽씹 3시간째인데 한 번 더 보내도 돼? 뭐라고 보내지?' },
    { label: '「뭐해?」에 뭐라 답하지?', text: '썸 타는 사람이 「뭐해?」라고 보냈어. 뭐라고 답하지?' },
    { label: '먼저 연락해도 될까?', text: '소개팅 다음 날이야. 먼저 연락해도 될까? 뭐라고 보내지?' },
  ],
  [
    { label: 'Left on read. Text again?', text: 'They left me on read 3 hours ago. Should I text again? What do I say?' },
    { label: 'What do I say to “wyd”?', text: 'My crush texted “wyd”. What do I say?' },
    { label: 'Should I text first?', text: 'It’s the day after a blind date. Should I text first? What do I say?' },
  ],
);

/** 쓸 수 있는 높이(위 상태 줄·갤럭시 아래 버튼을 뺀 것)가 이보다 짧으면 간격을 좁힌다 — 맨 아래 약관 링크가 화면 밖으로 밀리지 않게 */
const SHORT = 740;

/** 기기마다 캡처하는 법 (아이폰 앱에는 다른 회사 기기 이름을 적지 않는다 — App Store 심사 2.3.10) */
const CAPTURE_HOW =
  Platform.OS === 'ios'
    ? L('측면 버튼과 음량 높이기 버튼을 동시에 눌러요', 'Press the side button and volume up at the same time')
    : Platform.OS === 'android'
      ? L('전원 버튼과 음량 낮추기 버튼을 동시에 눌러요', 'Press the power and volume down buttons at the same time')
      : L('휴대폰에서 대화방을 캡처해 두세요', 'Take a screenshot of the chat on your phone');

const STEPS = [
  { title: L('카톡·DM 대화방 열기', 'Open the chat (texts or DMs)'), body: L('답장이 고민되는 대화가 보이게', 'Scroll to the part you’re stuck on') },
  { title: L('화면 캡처하기', 'Take a screenshot'), body: CAPTURE_HOW },
  { title: L('여기로 돌아와 올리기', 'Come back and upload it'), body: L('사진에서 캡처를 고르면 바로 읽기 시작해요', 'Pick it from your photos and I’ll start reading right away') },
];

/**
 * 첫 화면 — 처음 설치하면 앱이 바로 여는 화면이자(11-26 부터 소개 슬라이드·「나에 대해」 없이), 가입·설문 없이 바로 코칭을 받는 입구.
 * 1.7.0: 무엇을 해 주는지(제목 + 결과 예시)를 먼저 보이고, 캡처가 있는 길과 없는 길을 같은 크기로 둔다 — 첫 답을 받기 전에 여기서 떠나는 사람이 많았다.
 * - 고르기: 제목 → 결과 예시 → [대화 캡처 올리기] [캡처 없이 적어서 물어보기] → 상황 칩 셋 → 작은 글자 「캡처하는 법」·「먼저 둘러보기」.
 * - 적기: 글 버튼·칩을 누르거나, 사진 고르기를 취소하거나, 검색 가이드의 ?q= 로 들어오면 같은 화면이 글칸으로 바뀐다.
 *   칩은 글칸을 채우기만 한다 — 무료가 한 번뿐이라 고칠 틈 없이 보내지 않는다.
 * 처음 설치한 기기가 이 화면을 열면 소개를 본 것으로 적는다 — 첫 코칭 뒤 다음 실행에 사용법 안내가 끼어들지 않게
 * (사용법은 마이 → 「사용법 다시 보기」, 나에 대해는 홈의 「나에 대해 알려주세요」 카드로 원할 때).
 * 아직 이용약관에 답하지 않았으면 버튼을 누를 때 동의 창을 띄우고, 답하면 누른 버튼의 일을 이어서 한다.
 * 이미 쓰던 사람이 링크로 다시 열었으면 보내기 전에 누구와의 대화인지 묻는다 — 옛 상대의 방에 새 이야기가 섞이지 않게.
 */
export default function Start() {
  const router = useRouter();
  const theme = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const fill = useInsetFill();
  const { scrolled, onScroll } = useScrolledPast();
  const agreeToStart = useAppStore((s) => s.agreeToStart);
  const agreed = useAppStore((s) => s.termsAgreedAt != null);
  const userName = useAppStore((s) => s.user?.name?.trim());
  const crushMap = useAppStore((s) => s.crushes);
  const rooms = useMemo(() => sortCrushes(crushMap).filter((c) => !c.secret), [crushMap]);
  const quota = useQuota();
  const [busy, setBusy] = useState(false);
  // 동의 창이 떠 있으면 그 창을 띄운 버튼 (답하면 그 일을 이어서 한다)
  const [asking, setAsking] = useState<StartMode | null>(null);
  // 「누구와의 대화예요?」 시트 — 고른 캡처를, 글이면 null 을 들고 연다
  const [who, setWho] = useState<{ image: PickedImage | null } | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const params = useLocalSearchParams<{ q?: string }>();
  const [situation, setSituation] = useState(() => prefillOf(params.q));
  /** 지금 글이 칩이나 가이드가 채운 그대로인지 — 한 글자라도 고치면 null */
  const [filledBy, setFilledBy] = useState<'example' | 'guide' | null>(() => (prefillOf(params.q) ? 'guide' : null));
  /** 글칸이 열려 있으면 연 까닭 */
  const [writing, setWriting] = useState<WriteFrom | null>(() => (prefillOf(params.q) ? 'guide' : null));
  const typed = situation.trim();
  const scroller = useRef<ScrollView>(null);
  const input = useRef<TextInput>(null);

  // 처음 설치: 소개를 건너뛰고 바로 왔다고 적는다 (이미 소개를 본·쓰던 이용자가 링크로 연 경우는 건드리지 않는다)
  useEffect(() => {
    const s = useAppStore.getState();
    if (s.onboardingSeen) return;
    s.setOnboardingSeen();
    if (s.guideSeen == null) s.setGuideSeen(GUIDE_VERSION);
    track('onboarding', { step: 'slides', action: 'bypass', mode: 'fresh' });
  }, []);

  // 안드로이드 뒤로 가기 — 글칸에서는 앱을 나가지 않고 고르기로 돌아간다
  useEffect(() => {
    if (!writing || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setWriting(null);
      return true;
    });
    return () => sub.remove();
  }, [writing]);

  const openWriting = (from: WriteFrom) => {
    track('start_write_open', { from });
    setWriting(from);
    // 사진 고르기를 닫아도 알려 주지 않는 옛 브라우저에서 「여는 중」에 묶여 글도 못 보내는 일이 없게
    setBusy(false);
    // 스스로 적으려고 연 때만 키보드를 바로 올린다 — 칩은 이미 채워졌고, 사진 고르기를 취소한 사람은 안내부터 읽는다
    if (from === 'button') setTimeout(() => input.current?.focus(), 250);
  };

  const pickExample = (i: number) => {
    haptic.select();
    track('start_demo', { i: i + 1 });
    setSituation(EXAMPLES[i].text);
    setFilledBy('example');
    if (!writing) openWriting('example');
  };

  /** 고른 캡처나 적은 글을 들고 채팅방으로 — 들어가자마자 코칭을 보낸다 (빈 채팅방에서 무엇을 쓸지 몰라 떠나지 않게) */
  const openRoom = (target: WhoTarget, image: PickedImage | null) => {
    const content = useAppStore.getState().contentConsent === true;
    track('start', image ? { mode: 'image', content } : { mode: 'text', content, typed: true, example: filledBy === 'example', ...(filledBy === 'guide' ? { prefilled: true } : {}) });
    const id = roomIdFor(target);
    router.replace({ pathname: '/crush/[id]', params: image ? { id, pendingImage: image.uri, pendingWidth: String(image.width) } : { id, pendingText: typed } });
  };
  const send = (image: PickedImage | null) => (rooms.length ? setWho({ image }) : openRoom({ kind: 'new' }, image));

  const withCapture = async () => {
    setBusy(true);
    try {
      const picked = await pickImage('screenshot');
      if (picked) {
        haptic.thud();
        send(picked);
      } else {
        // 지금 올릴 캡처가 없는 사람 — 같은 화면으로 그냥 돌려보내지 않고 글로 묻는 길을 연다
        track('capture_cancel', { from: 'start' });
        openWriting('cancel');
      }
    } catch (e) {
      toast.show(errorText(e, '사진을 불러오지 못했어요.', 'Couldn’t load the photo.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  // 아직 물어볼 것이 없으면 홈부터 둘러본다 — 다음에 열어도 이 화면으로 되돌아오지 않게 빈 프로필을 만들어 둔다.
  // 퍼널의 「첫 화면 통과」(start 이벤트)에 섞이지 않게 따로 남긴다
  const browse = () => {
    track('start_browse', { content: useAppStore.getState().contentConsent === true });
    const s = useAppStore.getState();
    if (!s.user) s.setUser(freshUser());
    router.replace('/(tabs)');
  };

  const run = (mode: StartMode) => {
    if (mode === 'image') withCapture();
    else if (mode === 'text') send(null);
    else browse();
  };

  // 아직 동의 창에 답하지 않았으면 먼저 띄운다
  const go = (mode: StartMode) => {
    if (busy) return;
    if (!agreed) {
      track('start_consent_open', { mode });
      setAsking(mode);
      return;
    }
    run(mode);
  };

  const onAgree = ({ content, all }: StartConsentAnswer) => {
    const mode = asking;
    haptic.select();
    agreeToStart(content);
    track('start_consent', { all, content, mode });
    setAsking(null);
    // 같은 누름 안에서 이어서 연다 — 웹은 사용자가 누른 직후에만 사진 선택 창을 열 수 있다
    if (mode) run(mode);
  };

  const toggleHow = () => {
    haptic.select();
    setHowOpen(!howOpen);
    // 맨 아래에 펼쳐지므로 보이게 내린다
    if (!howOpen) setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 60);
  };

  const chips = (
    <View style={styles.chips}>
      {EXAMPLES.map((example, i) => (
        <Pressable
          key={example.label}
          accessibilityRole="button"
          accessibilityHint={L('글칸에 채워요. 바로 보내지는 않아요', 'Fills the text box. Nothing is sent yet')}
          onPress={() => pickExample(i)}
          hitSlop={4}
          style={({ pressed }) => [styles.chip, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}>
          <AppText variant="small" weight="600" style={styles.chipText}>
            {example.label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
  // 갤럭시의 아래 버튼 3개 자리 — 한 화면을 넘는 글이 그 뒤로 겹쳐 읽히지 않게 위에서 끊는다 (아이폰의 가는 홈 막대 뒤로는 글이 지나가도 된다)
  const navBar = Platform.OS === 'android' ? insets.bottom : 0;
  const pad = { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom - navBar + Spacing.sm };

  return (
    <WashBackground style={{ paddingBottom: navBar }}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {writing ? (
          <ScrollView key="write" contentContainerStyle={[styles.scroll, pad]} onScroll={onScroll} scrollEventThrottle={32} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            <View style={styles.top}>
              <IconButton name="chevron-back" size={26} accessibilityLabel={L('뒤로', 'Back')} onPress={() => setWriting(null)} style={styles.back} />
              <SenditLogo size="sm" />
            </View>
            <Animated.View entering={FadeInDown.duration(240)} style={styles.form}>
              <View style={styles.lead}>
                <AppText variant="display" accessibilityRole="header" maxFontSizeMultiplier={1.4}>
                  {writing === 'cancel' ? L('지금 캡처가 없어도 돼요', 'No screenshot? No problem') : L('지금 어떤 상황이에요?', 'What’s going on?')}
                </AppText>
                <AppText color="textSecondary" style={styles.leadText}>
                  {writing === 'cancel'
                    ? L('상황만 적어 주세요. 상대 말을 그대로 써도 돼요', 'Just tell me what’s going on. You can paste their texts, too')
                    : L('상대가 한 말을 그대로 적어도 좋아요', 'You can paste exactly what they said, too')}
                </AppText>
              </View>
              <TextInput
                ref={input}
                value={situation}
                onChangeText={(value) => {
                  setSituation(value);
                  setFilledBy(null);
                }}
                placeholder={L('예) 소개팅 다음 날인데 먼저 연락해도 될까?', 'e.g. Should I text first the day after a blind date?')}
                placeholderTextColor={theme.textTertiary}
                accessibilityLabel={L('지금 상황 적기', 'Describe your situation')}
                multiline
                maxLength={800}
                lineBreakStrategyIOS="hangul-word"
                style={[styles.input, WEB_INPUT, { color: theme.text, backgroundColor: fill }]}
              />
              <GradientButton title={L('답장·조언 받기', 'Get reply ideas')} onPress={() => go('text')} disabled={busy || !typed} />
              {/* 직접 적은 글을 칩이 덮어쓰지 않게, 비었거나 채워 준 그대로일 때만 */}
              {!typed || filledBy === 'example' ? (
                <View style={styles.starters}>
                  <AppText variant="small" color="textSecondary">
                    {L('이런 상황이면 눌러서 채워요', 'Or start with one of these')}
                  </AppText>
                  {chips}
                </View>
              ) : null}
            </Animated.View>
          </ScrollView>
        ) : (
          <ScrollView key="choose" ref={scroller} contentContainerStyle={[styles.scroll, height - insets.top - navBar < SHORT ? styles.chooseShort : styles.choose, pad]} onScroll={onScroll} scrollEventThrottle={32} showsVerticalScrollIndicator={false}>
            <SenditLogo size="sm" />
            <View>
              {userName ? (
                <AppText variant="body" color="textSecondary">
                  {L(`${userName}님, 안녕하세요`, `Hi ${userName}!`)}
                </AppText>
              ) : null}
              <AppText variant="display" accessibilityRole="header" maxFontSizeMultiplier={1.3}>
                {L('뭐라고 답할지,\n같이 골라 줄게요', 'Not sure what to text back? Let’s pick one')}
              </AppText>
            </View>
            <DemoReel />
            <View style={styles.buttons}>
              <GradientButton title={L('대화 캡처 올리기', 'Upload a screenshot')} onPress={() => go('image')} loading={busy} />
              {/* 같은 크기·같은 자리 — 캡처가 없는 사람에게도 이쪽이 정식 길이다. 색은 위 버튼 하나에만 */}
              <PressableScale feedback="thud" pressedScale={0.97} onPress={() => openWriting('button')} style={[styles.write, { backgroundColor: fill }]}>
                <AppText variant="title3" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.5}>
                  {L('캡처 없이 적어서 물어보기', 'Ask without a screenshot')}
                </AppText>
              </PressableScale>
            </View>
            {chips}

            <View style={styles.bottom}>
              <AppText color="textSecondary" align="center" style={styles.trust}>
                {quota.kind === 'trial' ? L('첫 답은 가입 없이 무료 · ', 'First answer free · ') : ''}
                {L('캡처는 우리 서버에 남지 않아요', 'We don’t keep your screenshots')}
              </AppText>
              <View style={styles.links}>
                <TextLink title={L('캡처하는 법', 'How to screenshot')} expanded={howOpen} onPress={toggleHow} />
                <View style={[styles.linkLine, { backgroundColor: theme.border }]} />
                <TextLink title={rooms.length ? L('홈으로', 'Go to home') : L('먼저 둘러보기', 'Look around first')} onPress={() => go('browse')} />
              </View>
              {howOpen ? (
                <View style={[styles.how, { backgroundColor: fill }]}>
                  {STEPS.map((step, i) => (
                    <View key={step.title} style={styles.step}>
                      <AppText variant="smallStrong" color="textSecondary">
                        {i + 1}
                      </AppText>
                      <View style={styles.flex}>
                        <AppText variant="smallStrong">{step.title}</AppText>
                        <AppText variant="caption" color="textSecondary">
                          {step.body}
                        </AppText>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
              <AppText variant="caption" color="textTertiary" align="center" style={styles.notice}>
                {L(
                  '앱을 쓰는 동안 화면·버튼 이용 기록이 서비스 제공·개선을 위해 자동으로 수집돼요 (만 14세 미만 제외).',
                  'While you use the app, screen and button usage is collected automatically to provide and improve the service (not collected for users under 14).',
                )}{' '}
                {/* 영어판 처리방침·약관 주소는 APP_CONFIG 가 /en/ 문서로 바꿔 준다 */}
                <AppText variant="caption" color="primary" weight="700" accessibilityRole="link" onPress={() => Linking.openURL(privacyUrl('analytics'))}>
                  {L('개인정보 처리방침', 'Privacy Policy')}
                </AppText>
                {' · '}
                <AppText variant="caption" color="primary" weight="700" accessibilityRole="link" onPress={() => Linking.openURL(APP_CONFIG.termsUrl)}>
                  {L('이용약관', 'Terms of Use')}
                </AppText>
              </AppText>
            </View>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
      <AppStrip from="start" />
      {/* 내려가면 아래 내용이 시계·배터리 뒤로 비치지 않게 바탕색 띠를 깐다 */}
      <StatusBarScrim height={insets.top} color={theme.background} visible={scrolled} />
      <StartConsentSheet visible={asking != null} onAgree={onAgree} onClose={() => setAsking(null)} />
      <WhoSheet
        visible={who != null}
        crushes={rooms}
        imageUri={who?.image?.uri}
        subtitle={who?.image ? undefined : L('고르면 바로 물어봐요', 'Pick one and I’ll ask right away')}
        onPick={(target) => {
          haptic.select();
          setWho(null);
          openRoom(target, who?.image ?? null);
        }}
        onClose={() => {
          // 고르지 않고 닫으면 방금 고른 캡처 사본(대화 내용)을 바로 지운다
          deleteImageQuietly(who?.image?.uri);
          setWho(null);
        }}
      />
    </WashBackground>
  );
}

/** 웹 입력칸 — 브라우저의 굵은 테두리를 지우고, 한글을 낱말 단위로 줄바꿈 */
const WEB_INPUT = Platform.select({ web: { outlineStyle: 'none', wordBreak: 'keep-all' }, default: {} }) as object;

/** 맨 아래 작은 글자 버튼 — 눈에는 덜 띄어도 누르는 자리는 44 */
function TextLink({ title, expanded, onPress }: { title: string; expanded?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={expanded == null ? undefined : { expanded }} onPress={onPress} style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}>
      <AppText variant="smallStrong" color="textSecondary">
        {title}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  // 컴퓨터 웹·태블릿에서 버튼이 화면 끝까지 늘어나지 않게 휴대폰 폭 안팎으로 모은다
  scroll: { flexGrow: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: Spacing.xl - 4 },
  // 360×800(갤럭시 버튼 3개)에서 맨 아래 안내까지 한 화면에 들어가는 간격
  choose: { gap: Spacing.md },
  chooseShort: { gap: Spacing.sm },
  buttons: { gap: Spacing.sm + 2 },
  // 위 파란 버튼(GradientButton)과 같은 높이·모서리
  write: { height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm - 1 },
  // maxWidth — 글자를 아주 크게 켜도 화면 밖으로 넘치지 않고 칩 안에서 줄이 바뀐다
  chip: { minHeight: 36, maxWidth: '100%', justifyContent: 'center', borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: Spacing.md - 1 },
  chipText: { fontSize: 13, lineHeight: 18 },
  bottom: { marginTop: 'auto' },
  trust: { fontSize: 13, lineHeight: 18 },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' },
  linkLine: { width: 1, height: 12 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.lg },
  how: { borderRadius: 18, padding: Spacing.lg, gap: Spacing.md, marginBottom: Spacing.sm },
  step: { flexDirection: 'row', gap: Spacing.md },
  notice: { lineHeight: 17, paddingTop: 2 },
  // 글칸
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  back: { marginLeft: -Spacing.sm - 2 },
  form: { gap: Spacing.md, paddingTop: Spacing.sm },
  lead: { gap: Spacing.xs },
  leadText: { fontSize: 15, lineHeight: 22 },
  input: { minHeight: 116, maxHeight: 200, textAlignVertical: 'top', borderRadius: 18, paddingHorizontal: Spacing.lg, paddingTop: Spacing.md + 2, paddingBottom: Spacing.md + 2, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  starters: { gap: Spacing.sm, paddingTop: Spacing.xs },
});
