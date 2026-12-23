/**
 * 화면 실험실 시작 (boot.web.ts 가 실험실 빌드에서만 불러온다).
 *
 * 주소 `/?lab=<장면>&os=ios|android` 로 열면 그 장면을 이 기기의 저장소에 채우고, 장면의 화면 주소로 다시 연다(ready=1).
 * 라우터는 화면 모듈을 부르기 전에 주소를 읽고 저장소도 어느 화면이 먼저 켤지 정해져 있지 않아, 한 번에 바꿔 끼우면 늦는다.
 * 다시 열면 앱은 평소처럼 켜지므로, 실제로 앱을 껐다 켠 것과 같은 길(저장값 읽기 → 링크로 화면 열기)을 지난다.
 */
import '@/lab/clock';

import { Appearance, Platform, StyleSheet } from 'react-native';

import { BASE, isIosCard, SCENARIOS, type LabScenario } from './scenarios';
import { installServer } from './server';

const STORE_KEY = 'mylovecoach.store.v1';
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;

const query = new URLSearchParams(window.location.search);
const name = query.get('lab');
const ready = query.has('ready');
export const scenario = SCENARIOS.find((s) => s.name === name);
export const device = (query.get('os') ?? scenario?.platform) === 'android' ? 'android' : 'ios';

/** 장면을 이 기기의 저장값으로 적는다 */
function fill({ state }: LabScenario) {
  window.localStorage.clear();
  window.localStorage.setItem(STORE_KEY, JSON.stringify({ state: { ...BASE, ...state }, version: 1 }));
  // 회원 장면은 로그인 세션도 있어야 한다 — 없으면 앱이 켜질 때 회원 표시를 지운다(app/_layout.tsx). 끝나지 않은 세션이라 서버에 묻지 않는다
  if (state?.member && SUPABASE_URL) {
    const session = { access_token: 'ui-lab', refresh_token: 'ui-lab', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'ui-lab' } };
    window.localStorage.setItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`, JSON.stringify(session));
  }
  // 다시 열릴 때까지 지금 켜지던 앱이 이 값을 덮어쓰지 않게
  Storage.prototype.setItem = () => {};
}

if (name && !scenario) throw new Error(`없는 장면이에요: ${name} — 있는 장면: ${SCENARIOS.map((s) => s.name).join(', ')}`);

if (scenario && !ready) {
  fill(scenario);
  // 언어(lang)와 기기 모양(os)은 앱의 모듈이 켜질 때 주소에서 읽는다
  const url = new URL(scenario.route, window.location.origin);
  for (const [key, value] of Object.entries({ lab: scenario.name, os: device, lang: scenario.lang ?? 'ko', ready: '1' })) url.searchParams.set(key, value);
  window.location.replace(url);
} else if (scenario) {
  if (scenario.scheme) Object.assign(Appearance, { getColorScheme: () => scenario.scheme });
  // 가는 선은 휴대폰에서 1/3 이다. 웹은 1 로 박아 두어 세 배 굵다 (딱 1/3 이면 자리에 따라 사라져서 조금 크게)
  Object.assign(StyleSheet, { hairlineWidth: 0.34 });
  const { style } = document.documentElement;
  // 안드로이드는 한글을 띄어쓰기에서만 줄바꿈한다 (브라우저와 아이폰은 낱말 중간에서도 바꾼다). 아이폰은 글꼴의 띄어쓰기가 조금 넓다
  if (device === 'android') style.wordBreak = 'keep-all';
  else style.wordSpacing = '0.3px';
  installServer(scenario.coach);
}

/** 촬영 도구(tools/ui-shots.mjs)가 읽는 것 — nativeLook 은 기기 모양 흉내(tools/ui-lab/native-look.js)가 들어간 빌드인지 */
Object.assign(globalThis, {
  __UI_LAB__: { ready, scenes: SCENARIOS.map(({ state: _state, ...rest }) => rest), isIosCard, nativeLook: Platform.OS === device },
});
