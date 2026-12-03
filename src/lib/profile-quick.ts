/**
 * 가입 직후 「나를 알려 주세요」 — 나이대·성별·지금 연애 상태·가장 큰 고민을 칩 몇 번으로 고른다 (2026-12-03 사장님 지시, 1.6.2).
 * - 모두 선택 입력이다(애플 5.1.1). 안 골라도 가입·코칭이 막히지 않고, 마이 → 내 프로필에서 언제든 바꾼다.
 * - 회원에게 한 번만 묻는다: 새로 가입한 사람은 가입 직후, 이미 가입한 회원은 업데이트 뒤 다음 실행 때. 저장하든 닫든 다시 띄우지 않는다.
 * - 이미 아는 항목은 미리 골라 둔 채로 보여 주고, 네 가지를 다 알면 묻지 않는다.
 * 고른 값은 AI 코칭 개인화(coach-schema 의 [사용자(나) 프로필])와 이용 기록 이벤트(profile_quick)에 쓴다.
 */
import { AGE_BAND_AGE } from '@/lib/coach-schema';
import { L } from '@/lib/i18n';
import { ageBand as ageBandOf } from '@/lib/knowledge/age';
import { WORRIES } from '@/lib/tips';
import type { AgeBandKey, Gender, LoveStatus, UserProfile } from '@/lib/types';

/** 나이대 칩 — age 는 그 칸의 대표 나이(나이 지식·만 14세 미만 제외·일일 보고의 나이대 집계가 그대로 쓰게) */
export const AGE_BANDS: { key: AgeBandKey; label: string; age: number }[] = [
  { key: 'teen', label: L('10대', 'Teens'), age: AGE_BAND_AGE.teen },
  { key: 'early20s', label: L('20대 초반', 'Early 20s'), age: AGE_BAND_AGE.early20s },
  { key: 'late20s', label: L('20대 후반', 'Late 20s'), age: AGE_BAND_AGE.late20s },
  { key: 'early30s', label: L('30대 초반', 'Early 30s'), age: AGE_BAND_AGE.early30s },
  { key: 'late30s', label: L('30대 후반', 'Late 30s'), age: AGE_BAND_AGE.late30s },
  { key: 'forties', label: L('40대 이상', '40+'), age: AGE_BAND_AGE.forties },
];

export const QUICK_GENDERS: { key: Exclude<Gender, 'other'>; label: string }[] = [
  { key: 'female', label: L('여자', 'Woman') },
  { key: 'male', label: L('남자', 'Man') },
];

export const LOVE_STATUSES: { key: LoveStatus; label: string }[] = [
  { key: 'single', label: L('솔로', 'Single') },
  { key: 'talking', label: L('썸 타는 중', 'Talking stage') },
  { key: 'dating', label: L('연애 중', 'In a relationship') },
  { key: 'breakup', label: L('이별 후', 'After a breakup') },
];

/** 가장 큰 고민 — 연애팁 백서의 고민 카드와 같은 8개 */
export const CONCERNS: { key: string; label: string }[] = WORRIES.map((w) => ({ key: w.id, label: w.title }));

export interface QuickAnswers {
  gender?: Exclude<Gender, 'other'>;
  ageBand?: AgeBandKey;
  loveStatus?: LoveStatus;
  concern?: string;
}

/** 이미 아는 값으로 칩을 미리 골라 둔다 (나이만 적어 둔 사람은 그 나이대) */
export function answersFrom(user: UserProfile | null): QuickAnswers {
  if (!user) return {};
  const band = user.ageBand ?? (user.age ? ageBandOf(user.age) ?? undefined : undefined);
  return {
    gender: user.gender === 'other' ? undefined : user.gender,
    ageBand: band,
    loveStatus: user.loveStatus,
    concern: user.concern,
  };
}

/** 아직 모르는 항목 수 — 0 이면 묻지 않는다 */
export function missingCount(user: UserProfile | null): number {
  const a = answersFrom(user);
  return [a.gender, a.ageBand, a.loveStatus, a.concern].filter((v) => v == null).length;
}

/** 지금 「나를 알려 주세요」를 띄울지 — 회원이고, 아직 한 번도 묻지 않았고, 모르는 항목이 있을 때 */
export function shouldAskProfile(state: { member: unknown; user: UserProfile | null; profileAskedAt: number | null }): boolean {
  return Boolean(state.member) && state.profileAskedAt == null && missingCount(state.user) > 0;
}

/**
 * 고른 값을 프로필에 합친다. 고르지 않은 항목은 원래 값 그대로.
 * 나이: 정확한 나이를 이미 적어 둔 사람이 같은 나이대를 고르면 그 나이를 지키고, 다른 나이대를 고르면 그 칸의 대표 나이로 바꾼다.
 */
export function applyAnswers(user: UserProfile, a: QuickAnswers): Partial<UserProfile> {
  const patch: Partial<UserProfile> = {};
  if (a.gender) patch.gender = a.gender;
  if (a.ageBand) {
    const sameAsExact = user.age != null && !user.ageBand && ageBandOf(user.age) === a.ageBand;
    if (!sameAsExact) {
      patch.ageBand = a.ageBand;
      patch.age = AGE_BANDS.find((b) => b.key === a.ageBand)?.age;
    }
  }
  if (a.loveStatus) patch.loveStatus = a.loveStatus;
  if (a.concern) patch.concern = a.concern;
  return patch;
}

