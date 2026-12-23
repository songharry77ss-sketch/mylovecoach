/** 12월 장애와 이용권이 겹친 구매자에게 보상을 넣고 한 번만 알린다 (누구인지는 billing-outage.test.ts) */
import { act } from 'react';
import { Alert } from 'react-native';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import { useGoodwillNotice } from '@/components/billing/use-goodwill-notice';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));

function Root({ ready }: { ready: boolean }) {
  useGoodwillNotice(ready);
  return null;
}

it('첫 화면이 다 뜬 뒤, 보상을 받은 사람에게만 한 번 알린다', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const give = jest.fn().mockReturnValueOnce(true).mockReturnValue(false);
  for (let i = 0; i < 50 && !useAppStore.persist.hasHydrated(); i += 1) await act(async () => new Promise<void>((resolve) => setImmediate(resolve)));
  useAppStore.setState({ grantDecemberGoodwill: give });

  let tree!: ReactTestRenderer;
  await act(async () => void (tree = create(<Root ready={false} />)));
  expect(give).not.toHaveBeenCalled();

  await act(async () => tree.update(<Root ready />));
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0][1]).toBe('얼마 전 서버가 멈춰 이용권을 제대로 못 쓰셨죠. 이틀 무제한과 속마음 결과서 1건을 넣어 뒀어요. 정말 죄송해요.');
  act(() => tree.unmount());

  await act(async () => void (tree = create(<Root ready />)));
  expect(alert).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});
