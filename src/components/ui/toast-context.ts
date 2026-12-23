import { createContext, useContext } from 'react';

export type ToastTone = 'default' | 'success' | 'error';

/**
 * 토스트를 띄우는 길 — 그리는 쪽(toast.tsx)과 나눠 둔다.
 * 코칭 훅(use-coach·use-ai-action)도 알려 줄 말이 있는데, 훅이 움직임 부품(reanimated)까지 끌고 오지 않게.
 */
export const ToastContext = createContext<{ show: (message: string, tone?: ToastTone) => void }>({ show: () => {} });

export const useToast = () => useContext(ToastContext);
