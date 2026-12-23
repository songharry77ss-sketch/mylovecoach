/** 글 공유 (lib/share-text) — 공유 창을 닫기만 했으면 보내지 않은 것으로, 공유 기능이 없는 웹에서는 복사로 */
import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

import { shareText } from '@/lib/share-text';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' }, Share: { share: jest.fn(), sharedAction: 'sharedAction', dismissedAction: 'dismissedAction' } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const share = Share.share as jest.Mock;

it('앱 — 보냈으면 shared, 닫았거나 창을 띄우지 못했으면 null', async () => {
  share.mockResolvedValueOnce({ action: 'sharedAction' });
  expect(await shareText('안녕')).toBe('shared');
  expect(share).toHaveBeenCalledWith({ message: '안녕' });
  share.mockResolvedValueOnce({ action: 'dismissedAction' });
  expect(await shareText('안녕')).toBeNull();
  share.mockRejectedValueOnce(new Error('no window'));
  expect(await shareText('안녕')).toBeNull();
});

it('공유 기능이 없는 웹에서는 복사한다', async () => {
  (Platform as { OS: string }).OS = 'web';
  expect(await shareText('안녕')).toBe('copied');
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith('안녕');
});
