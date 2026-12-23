import { useCallback } from 'react';

import { useToast } from '@/components/ui/toast-context';
import { L } from '@/lib/i18n';
import { useAppStore } from '@/store/app-store';

/** AI 가 답을 돌려줄 때마다 부른다 — 멈춰 있던 시간이 이용권과 겹쳤으면 그만큼 늘리고 그렇게 알린다 (lib/billing/outage) */
export function useAiBack(): () => void {
  const toast = useToast();
  return useCallback(() => {
    if (useAppStore.getState().noteAiSuccess() > 0) toast.show(L('멈춰 있던 만큼 이용권을 늘려 뒀어요', 'We added back the time you lost'), 'success');
  }, [toast]);
}
