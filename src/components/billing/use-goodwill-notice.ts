import { useEffect } from 'react';
import { Alert } from 'react-native';

import { track } from '@/lib/analytics';
import { L } from '@/lib/i18n';
import { useAppStore } from '@/store/app-store';

/**
 * 2026-12 서버 장애와 이용권이 겹친 구매자에게 보상을 넣고 한 번 알린다 (누구인지는 lib/billing/outage decemberGoodwill).
 * 저장된 지갑을 실제로 다 읽은 뒤에만 — 늦게 읽히면 그때 한다 (앱은 2.5초 안전장치로 먼저 열리기도 한다)
 */
export function useGoodwillNotice(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const give = () => {
      if (!useAppStore.persist.hasHydrated() || !useAppStore.getState().grantDecemberGoodwill()) return;
      track('goodwill', { kind: '202612' });
      Alert.alert(
        L('이용권을 넣어 뒀어요', 'We added to your pass'),
        L(
          '얼마 전 서버가 멈춰 이용권을 제대로 못 쓰셨죠. 이틀 무제한과 속마음 결과서 1건을 넣어 뒀어요. 정말 죄송해요.',
          "Our server went down recently and you couldn't use the pass you paid for. We've added 2 days unlimited and 1 deep report. We're really sorry.",
        ),
        [{ text: L('확인', 'OK') }],
      );
    };
    give();
    return useAppStore.persist.onFinishHydration(give);
  }, [ready]);
}
