import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

/**
 * 글을 시스템 공유 창으로 보낸다. 공유 기능이 없는 웹 브라우저에서는 복사로 대신한다('copied'). 보내지 않고 닫았으면 null.
 * 안드로이드는 공유 창이 뜨자마자 끝난 것으로 알려 준다 — 정말 보냈는지는 알 수 없다
 */
export async function shareText(message: string): Promise<'shared' | 'copied' | null> {
  if (Platform.OS === 'web') {
    const share = (globalThis as { navigator?: { share?: (data: { text: string }) => Promise<void> } }).navigator?.share;
    if (!share) {
      await Clipboard.setStringAsync(message);
      return 'copied';
    }
    return share.call(globalThis.navigator, { text: message }).then(
      () => 'shared' as const,
      () => null,
    );
  }
  const result = await Share.share({ message }).catch(() => null);
  return !result || result.action === Share.dismissedAction ? null : 'shared';
}
