import { useEffect } from 'react';

import { clearImageCaches, deleteImageQuietly } from '@/lib/images';
import { useAppStore } from '@/store/app-store';

/** 지우기 예약 (대화방 id → 타이머) */
const wipes = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * 비밀 상담 — 화면을 떠나면 대화·캡처를 모두 지운다 (저장소에도 처음부터 저장되지 않는다).
 * 개발 모드처럼 화면이 잠깐 해제됐다 다시 붙는 경우를 위해 조금 기다렸다가 지운다
 */
export function useSecretWipe(crushId: string | undefined, secret: boolean): void {
  useEffect(() => {
    if (!secret || !crushId) return;
    const pending = wipes.get(crushId);
    if (pending) clearTimeout(pending);
    return () => {
      wipes.set(
        crushId,
        setTimeout(() => {
          wipes.delete(crushId);
          const s = useAppStore.getState();
          (s.messages[crushId] ?? []).forEach((m) => deleteImageQuietly(m.imageUri));
          // 사진 선택기·전송용 축소본이 캐시 폴더에 남긴 사본도 지운다
          clearImageCaches();
          s.removeCrush(crushId);
        }, 400),
      );
    };
  }, [secret, crushId]);
}
