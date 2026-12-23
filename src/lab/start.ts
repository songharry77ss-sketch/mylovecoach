/**
 * 화면 실험실 시작 — 주소 `?lab=<장면>&os=ios|android` 의 장면을 이 기기 상태로 채우고, 라우터가 읽기 전에 그 화면 주소로 바꾼다.
 * 저장소(app-store)는 평소처럼 기기에 저장된 값을 읽어 켜지므로, 실제로 앱을 다시 켠 것과 같은 길(merge)을 지난다.
 * boot.web.ts 가 실험실 빌드에서만 맨 먼저 불러온다.
 */
import '@/lab/clock';

import { Appearance, Platform } from 'react-native';

import { BASE, IOS_CARDS, SCENARIOS } from './scenarios';
import { installServer } from './server';

const STORE_KEY = 'mylovecoach.store.v1';
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;

const query = new URLSearchParams(window.location.search);
const name = query.get('lab');
export const scenario = SCENARIOS.find((s) => s.name === name);
export const device = query.get('os') === 'android' ? 'android' : 'ios';

if (name && !scenario) throw new Error(`없는 장면이에요: ${name} — 있는 장면: ${SCENARIOS.map((s) => s.name).join(', ')}`);

if (scenario) {
  const lang = scenario.lang ?? 'ko';
  if (query.get('lang') !== lang || !query.get('os')) {
    // 언어와 기기 모양은 앱의 다른 모듈이 켜질 때 주소에서 한 번만 읽는다 — 빠졌으면 채워서 다시 연다
    window.location.replace(`/?${new URLSearchParams({ lab: scenario.name, os: scenario.platform ?? device, lang })}`);
  } else {
    window.localStorage.clear();
    window.localStorage.setItem(STORE_KEY, JSON.stringify({ state: { ...BASE, ...scenario.state }, version: 1 }));
    // 회원 장면은 로그인 세션도 있어야 한다 — 없으면 앱이 켜질 때 회원 표시를 지운다(app/_layout.tsx). 끝나지 않은 세션이라 서버에 묻지 않는다
    if (scenario.state?.member && SUPABASE_URL) {
      const session = { access_token: 'ui-lab', refresh_token: 'ui-lab', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'ui-lab' } };
      window.localStorage.setItem(`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`, JSON.stringify(session));
    }
    if (scenario.scheme) Object.assign(Appearance, { getColorScheme: () => scenario.scheme });
    installServer(scenario.coach);
    window.history.replaceState(null, '', scenario.route);
  }
}

/** 촬영 도구(tools/ui-shots.mjs)가 읽는 것 — nativeLook 은 기기 모양 흉내(tools/ui-lab/native-look.js)가 들어간 빌드인지 */
Object.assign(globalThis, {
  __UI_LAB__: { scene: scenario?.name, scenes: SCENARIOS.map(({ state: _state, ...rest }) => rest), iosCards: IOS_CARDS, nativeLook: Platform.OS === device },
});
