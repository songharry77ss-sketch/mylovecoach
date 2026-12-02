/**
 * 앱 이름·대표 문구 — 화면·알림·공유 문구는 여기 값을 쓴다 (스토어 문구는 docs/STORE_LISTING.md).
 *
 * 2026-12-02 사장님 결정: 결제가 나던 때의 이름 「나만의 연애코치」로 되돌린다(11-07~12-02 「센딧」).
 * 영어판(2026-11-27~)은 처음부터 「My Love Coach」 그대로.
 * ⚠️ 서버(api/coach.ts)도 불러 쓰는 파일이라 @/lib/i18n 을 불러오지 않는다. 화면에서 `L(APP_NAME, APP_NAME_EN)` 처럼 고른다.
 * ⚠️ 이름이 모음(치)으로 끝난다 — 문장에 붙일 때 조사는 「가·를·로·와·는·예요」.
 */
export const APP_NAME = '나만의 연애코치';
export const APP_NAME_EN = 'My Love Coach';
export const APP_SUBTITLE = 'AI 연애 상담 · 카톡 답장 추천';
export const APP_SUBTITLE_EN = 'Your AI dating coach';
/** 스토어·공유 카드처럼 이름과 부제를 같이 적을 때 */
export const APP_FULL_NAME = `${APP_NAME} - ${APP_SUBTITLE}`;
export const APP_FULL_NAME_EN = `${APP_NAME_EN} - ${APP_SUBTITLE_EN}`;

/** 시작 화면 문구 — 한국어·영어를 `L(SPLASH_COPY, SPLASH_COPY_EN)` 으로 고를 수 있게 같은 모양(글자 타입)으로 둔다 */
export interface SplashCopy {
  readonly lead: string;
  readonly main: string;
}
/** 시작 화면 문구 — 결제가 나던 1.0 시절 그대로: 큰 줄 「나만의 연애코치」, 작은 줄 「캡처 한 장으로 완성하는 답장」 */
export const SPLASH_COPY: SplashCopy = { lead: '캡처 한 장으로 완성하는 답장', main: '나만의 연애코치' };
/** 영어판 시작 화면 문구 */
export const SPLASH_COPY_EN: SplashCopy = { lead: 'Not sure what to text?', main: 'Ask your coach.' };

/** 누가 만들었는지 — 회의(11-06) 문구 「연애 특화된 고려대학교 심리학 연구진이 개발한」 */
export const RESEARCH_LINE = '고려대학교 심리학 연구진이 개발한 연애 특화 AI 코치';
export const RESEARCH_LINE_EN = 'Developed with psychology researchers at Korea University';
export const RESEARCH_SHORT = '고려대 심리학 연구진이 만든 연애 특화 AI';
export const RESEARCH_SHORT_EN = 'Built with Korea University psychology researchers';
