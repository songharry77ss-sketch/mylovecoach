/**
 * 화면 실험실 스위치 (docs/UI_LAB.md) — 실험실 빌드(EXPO_PUBLIC_UI_LAB=1)에서만, 앱의 다른 모듈보다 먼저 장면을 채운다.
 * 보통 빌드에서는 이 비교가 번들을 만들 때 거짓으로 정해져 아래 줄이 사라지고, src/lab 은 번들에 실리지 않는다
 * (.github/workflows/ui-shots.yml 의 「보통 빌드」 확인이 지킨다).
 */
if (process.env.EXPO_PUBLIC_UI_LAB === '1') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@/lab/start');
}

export {};
