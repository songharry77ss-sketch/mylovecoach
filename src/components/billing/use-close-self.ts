import { useIsFocused, useRouter } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef } from 'react';

/**
 * 이 결제 시트·결제 화면을 닫는다 — 지금 맨 앞에 있을 때만.
 * 가입·결제는 화면을 닫은 뒤에야 끝나기도 한다. 그때 그 사이 열린 다른 화면을 닫지 않게, 맨 앞인지(front)를 늘 최신으로 둔다.
 * hold 인 동안에는 닫기 버튼도, 뒤로 가기·쓸어내리기도 듣지 않는다 (결제가 진행 중일 때).
 */
export function useCloseSelf(hold = false) {
  const router = useRouter();
  const focused = useIsFocused();
  const front = useRef(true);
  usePreventRemove(hold, ignore);
  useEffect(() => {
    front.current = focused;
    return () => {
      front.current = false;
    };
  }, [focused]);
  const close = useCallback(() => {
    if (hold || !front.current) return;
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [hold, router]);
  return { focused, front, close };
}

const ignore = () => {};
