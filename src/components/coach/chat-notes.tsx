/** 답 대신 오는 말풍선 — 실패한 요청과, 대화를 읽지 못한 캡처 */
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { L } from '@/lib/i18n';

function Bubble({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.bubble, { backgroundColor: theme.bubbleCoach }]}>{children}</View>;
}

/** 실패한 요청. code 는 메시지에 적어 둔 오류 종류 (use-coach) */
export function ErrorBubble({ message, code, onRetry, onUpload, onSettings }: { message: string; code?: string; onRetry: () => void; onUpload: () => void; onSettings: () => void }) {
  const theme = useTheme();
  // 캡처 파일을 읽지 못했으면 같은 파일로 다시 해도 안 되니 다시 고르게 하고, 너무 큰 캡처면 안내만 남긴다
  const image = code === 'image';
  return (
    <Bubble>
      <View style={styles.head}>
        <Ionicons name="alert-circle" size={18} color={theme.danger} style={styles.icon} />
        <AppText variant="small" color="danger" style={styles.shrink}>
          {message}
        </AppText>
      </View>
      {image ? (
        <Button title={L('캡처 다시 올리기', 'Re-upload screenshot')} size="sm" variant="soft" fullWidth={false} onPress={onUpload} icon={<Ionicons name="image" size={16} color={theme.primary} />} />
      ) : code !== 'too_large' ? (
        <View style={styles.actions}>
          <Button title={L('다시 시도', 'Try again')} size="sm" variant="soft" fullWidth={false} onPress={onRetry} icon={<Ionicons name="refresh" size={15} color={theme.primary} />} />
          {code === 'not_configured' || code === 'auth' ? <Button title={L('AI 연결 설정', 'AI settings')} size="sm" variant="secondary" fullWidth={false} onPress={onSettings} /> : null}
        </View>
      ) : null}
    </Bubble>
  );
}

const TIPS = L(
  ['목록 말고 두 사람의 대화방 안을 찍어 주세요', '말풍선이 잘리거나 흐리지 않게 올려 주세요'],
  ['Open the chat itself, not your inbox', 'Keep the bubbles sharp and fully in frame'],
);

/** 대화를 읽지 못한 캡처 — 횟수를 쓰지 않았다고 먼저 말하고, 어떻게 찍으면 되는지 알려 준다 */
export function UnreadableBubble({ counted, onUpload }: { /** 횟수를 세는 이용자인지 — 무제한이면 횟수 이야기를 꺼내지 않는다 */ counted: boolean; onUpload: () => void }) {
  return (
    <Bubble>
      <View style={styles.texts}>
        <AppText variant="bodyStrong">{L('캡처에서 대화를 읽지 못했어요', 'I couldn’t read a chat in that screenshot')}</AppText>
        {counted ? (
          <AppText variant="small" color="textSecondary">
            {L('횟수는 쓰지 않았어요', 'It didn’t use up a session')}
          </AppText>
        ) : null}
      </View>
      <View style={styles.texts}>
        {TIPS.map((tip) => (
          <AppText key={tip} variant="small">
            · {tip}
          </AppText>
        ))}
      </View>
      <Button title={L('다시 올리기', 'Upload again')} size="md" onPress={onUpload} />
    </Bubble>
  );
}

const styles = StyleSheet.create({
  bubble: { borderRadius: 22, borderTopLeftRadius: 6, padding: Spacing.md + 2, gap: Spacing.md, alignSelf: 'stretch' },
  head: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
  icon: { marginTop: 1 },
  shrink: { flexShrink: 1 },
  actions: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  texts: { gap: 4 },
});
