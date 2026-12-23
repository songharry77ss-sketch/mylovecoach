import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Chapter } from '@/components/report/deep-parts';
import { AppText } from '@/components/ui/app-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DeepMaterials } from '@/lib/deep-request';
import { L } from '@/lib/i18n';
import type { ChatDigest } from '@/lib/types';

/** 결과서의 차례 — 무엇이 어떤 결로 나오는지 */
const CONTENTS = L(
  [
    ['그렇게 본 근거', '느낌이 아니라 실제로 나온 말을 짚어서'],
    ['지금 그 사람 마음', '처음과 달라진 것, 속으로 할 법한 혼잣말까지'],
    ['놓치기 쉬운 것', '날짜와 말을 겹쳐 봐야 보이는 것 하나'],
    ['지금 보낼 말 3개', '내 말투 그대로, 언제 보낼지까지'],
    ['하지 말 것과 2주 계획', '답이 없을 때 언제 멈출지도'],
  ],
  [
    ['The clues', 'Real lines from your chat, not just a vibe'],
    ['What they’re feeling', 'What’s changed, and what’s on their mind'],
    ['What’s easy to miss', 'What shows up when you line up the dates'],
    ['3 texts to send', 'In your own style, with when to send each'],
    ['What not to do + a 2-week plan', 'Including when to stop if they go quiet'],
  ],
);

/** 상대가 거절한 대화의 차례 — 마음을 움직일 말도 다음 약속 계획도 나오지 않는다 */
const CONTENTS_REFUSED = [
  ...CONTENTS.slice(0, 3),
  ...L(
    [
      ['마지막으로 보낼 말', '보내고 싶다면, 받아들이는 말 하나'],
      ['하지 말 것과 앞으로 2주', '연락을 멈추고 내 마음을 챙기는 계획'],
    ],
    [
      ['One last text', 'If you want to send one, a text that takes no for an answer'],
      ['What not to do + the next 2 weeks', 'Stepping back and looking after yourself'],
    ],
  ),
];

/** 아직 만들지 않은 결과서 — 무엇이 나오고 무엇을 보고 쓰는지 */
export function ReportIntro({ title, materials, chat }: { title: string; materials: DeepMaterials; chat?: ChatDigest }) {
  const theme = useTheme();
  const { captures, sessions, trimmed } = materials;
  const thin = !chat && sessions.length <= 1;
  const reads = [
    captures.length ? L(`${trimmed.captures ? '최근 ' : ''}캡처 ${captures.length}장`, `${trimmed.captures ? 'Latest ' : ''}${captures.length} ${captures.length === 1 ? 'screenshot' : 'screenshots'}`) : null,
    sessions.length ? L(`${trimmed.sessions ? '최근 ' : ''}코칭 ${sessions.length}번`, `${trimmed.sessions ? 'Latest ' : ''}${sessions.length} coaching ${sessions.length === 1 ? 'session' : 'sessions'}`) : null,
    chat ? L(`카톡 대화 파일 (${chat.total.toLocaleString('ko-KR')}개)`, `Chat export (${chat.total.toLocaleString('en-US')} messages)`) : null,
  ].filter((x): x is string => x != null);
  return (
    <View>
      <View style={styles.head}>
        <AppText accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        <AppText style={styles.lead} color="textSecondary">
          {sessions.length && !captures.length
            ? L('지금까지 물어본 이야기를 다시 읽고,\n실제로 나온 말을 짚어 가며 써 드려요.', 'I reread what you’ve told me so far and write it all up, pointing to what they actually said.')
            : L('최근 캡처와 코칭을 다시 읽고,\n실제로 나온 말을 짚어 가며 써 드려요.', 'I reread your latest screenshots and coaching and write it all up, pointing to what they actually said.')}
        </AppText>
      </View>

      <View style={styles.contents}>
        {(materials.refused ? CONTENTS_REFUSED : CONTENTS).map(([name, about], i) => (
          <View key={name} style={[styles.item, { borderTopColor: theme.separator }, i ? null : styles.first]}>
            <AppText style={[styles.number, { color: theme.textTertiary }]}>{i + 1}</AppText>
            <View style={styles.flex}>
              <AppText variant="bodyStrong">{name}</AppText>
              <AppText variant="small" color="textSecondary">
                {about}
              </AppText>
            </View>
          </View>
        ))}
      </View>

      <Chapter title={reads.length ? L('이 대화를 읽어요', 'What I’ll read') : L('읽을 대화가 아직 없어요', 'Nothing to read yet')}>
        {captures.length ? (
          <View style={styles.thumbs} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {captures.map((m) => (
              <Image key={m.id} source={{ uri: m.imageUri }} style={[styles.thumb, { borderColor: theme.border, backgroundColor: theme.surface }]} contentFit="cover" contentPosition="top" />
            ))}
          </View>
        ) : null}
        <View style={styles.reads}>
          <AppText variant="bodyStrong">{reads.length ? reads.join(' · ') : L('대화 캡처를 한 장 올리면 쓸 수 있어요', 'Upload one screenshot and I can write it')}</AppText>
          {reads.length && thin ? (
            <AppText variant="small" color="textSecondary">
              {L('지금은 하루치라 확신이 낮게 나올 수 있어요. 다른 날 대화를 한두 장 더 올리면 훨씬 또렷해져요.', 'This is just one day, so confidence may come out low. A screenshot or two from other days makes it much sharper.')}
            </AppText>
          ) : null}
        </View>
      </Chapter>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { gap: Spacing.md, paddingBottom: Spacing.xl },
  title: { fontSize: 28, lineHeight: 38, fontWeight: '700', letterSpacing: -0.7 },
  lead: { fontSize: 16, lineHeight: 25, letterSpacing: -0.1 },
  contents: {},
  item: { flexDirection: 'row', gap: Spacing.md, paddingVertical: Spacing.md + 2, borderTopWidth: StyleSheet.hairlineWidth },
  first: { borderTopWidth: 0 },
  number: { width: 16, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  thumbs: { flexDirection: 'row', gap: Spacing.sm },
  thumb: { width: 64, height: 88, borderRadius: Radius.sm, borderWidth: StyleSheet.hairlineWidth },
  reads: { gap: Spacing.xs },
});
