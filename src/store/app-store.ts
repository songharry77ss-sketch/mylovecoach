import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { AiProvider } from '@/lib/ai-consent';
import { freeRules, INTRO_FREE_MS, INTRO_FREE_SHARE, type ConsumablePlanKey, type IntroArm } from '@/lib/billing/plans';
import { track, type Acquisition } from '@/lib/analytics';
import type { AppUpdate } from '@/lib/app-update';
import { decemberGoodwill, lostPassMs, noteFailure, type AiTrouble } from '@/lib/billing/outage';
import {
  consumeOne,
  EMPTY_USAGE,
  EMPTY_WALLET,
  grantConsumable,
  grantCoupon,
  grantSignupBonus,
  quotaStatus,
  reportsLeft,
  reportsOpenable,
  type PremiumState,
  type TeamState,
  type UsageState,
  type WalletState,
} from '@/lib/billing/quota';
import { MEMORY_FORGOTTEN_MAX, cleanMemory, memoryKey, type CoachRequest } from '@/lib/coach-schema';
import { freshCrush, freshUser } from '@/lib/fresh';
import { L } from '@/lib/i18n';
import { createId } from '@/lib/id';
import { authAvailable } from '@/lib/supabase';
import type {
  ChatDigest,
  ChatMessage,
  CoachAnalysis,
  Crush,
  CrushReport,
  DeepReport,
  HistoryTurn,
  KktiSaved,
  MindAnswer,
  MindReading,
  PracticePersona,
  PracticeSession,
  PracticeTurn,
  Temperature,
  Tone,
  UserProfile,
} from '@/lib/types';
import { appStorage } from '@/store/storage';

/** 카카오·Apple 로 가입한 회원 정보 (로그인 세션은 Supabase 가 따로 저장) */
export interface MemberState {
  userId: string;
  /** kakao · apple */
  provider: string;
  nickname: string | null;
  joinedAt: number;
}

/**
 * 서버 기록 삭제 요청 — 어느 기기의 기록을, 언제(요청 시각) 기준으로 지울지.
 * scope 가 'content' 면 코칭 내용(coach_log)만 지운다 (「코칭 내용 저장」 동의 철회). 없으면 그 기기의 서버 기록 전체
 * (모든 데이터 삭제·만 14세 미만·예전 기록 지우기 — 예전 판에서 저장된 요청도 scope 가 없어 전체로 읽는다)
 */
export interface PendingDeletion {
  deviceId: string;
  at: number;
  sent: number;
  scope?: 'content';
}

/** 전체 삭제 요청인지 (코칭 내용만 지우는 요청이 아닌지) */
export const isFullDeletion = (pending: PendingDeletion | null | undefined): boolean => pending != null && pending.scope !== 'content';

export interface AppState {
  hydrated: boolean;
  user: UserProfile | null;
  crushes: Record<string, Crush>;
  messages: Record<string, ChatMessage[]>; // crushId -> messages (오래된 순)
  /** 직접 호출 모드 API 키 보유 여부 (실제 키는 SecureStore) */
  hasApiKey: boolean;
  /** 동일 요청(캡처+질문+톤) 재호출 방지용 결과 캐시. 키 → { analysis, at } */
  analysisCache: Record<string, { analysis: CoachAnalysis; at: number }>;
  /** 프리미엄 상태 (스토어 조회 결과의 캐시). null 이면 무료 이용자 */
  premium: PremiumState | null;
  /** 무료 코칭 사용량 */
  usage: UsageState;
  /** 하루 이용권·횟수권 */
  wallet: WalletState;
  /** 관리자가 무제한을 허용한 팀원 기기면 그 정보 (서버 확인 결과의 캐시) */
  team: TeamState | null;
  /** 가입한 회원이면 그 정보. null 이면 비회원 */
  member: MemberState | null;
  /** 「내 기기 ID」를 눌러 팀원 등록을 하려는 기기 — 이때부터 팀원 여부를 서버에 묻는다 (teamCheckAt 부터 14일 동안) */
  teamCheck: boolean;
  /** 팀원 확인을 켠 시각 (0 이면 예전 판에서 켠 것 — 처음 확인할 때 지금으로 채운다) */
  teamCheckAt: number;
  /**
   * 서버에 남은 이 기기의 기록 삭제 요청 (코칭 내용 저장 철회·모든 데이터 삭제·만 14세 미만·예전 기록 지우기).
   * 서버가 지웠다고 답할 때까지 남아 있다가 앱을 켤 때·돌아올 때 다시 보낸다. sent 는 성공한 횟수(요청 직후 1번 + 2분 30초 뒤 1번)
   */
  pendingDeletion: PendingDeletion | null;
  /** 예전 판 정리(동의를 꺼 둔 기기·만 14세 미만 기기의 서버 기록 삭제 요청)를 한 번 했는지 — 저장값을 읽을 때(merge) 쓴다 */
  legacyDeletionChecked: boolean;
  /**
   * 예전 첫 화면(미리 체크된 체크박스)의 「동의」로 이용 기록을 보냈던 기기 — 그 동의는 「아직 묻지 않음」으로 읽지만
   * 서버에 기록이 남아 있을 수 있어, 마이 → 개인정보 설정에서 지울 수 있게 표시한다. 서버 기록 전체 삭제를 요청하면(requestServerDeletion) 내린다
   */
  legacyServerRecords: boolean;
  /** 「모든 데이터 삭제」 횟수 (저장하지 않음) — 삭제 전에 보낸 AI 요청의 늦은 결과를 다시 저장하지 않으려고 쓴다 */
  resetEpoch: number;
  /** 채팅 하단의 프리미엄 안내 카드를 닫았는지 */
  upsellDismissed: boolean;
  /** 결제 화면을 결제 없이 닫을 때 이유를 물어봤는지 — 기기당 한 번만 (반복해서 묻지 않는다) */
  paywallWhyAsked: boolean;
  /** 잠금 미리보기를 마지막으로 쓴 날 (YYYY-MM-DD, 기기 현지)과 그날 쓴 횟수 (lib/billing/preview) */
  previewDay: string | null;
  previewCount: number;
  /** AI 요청이 서버 오류로 멈춰 있으면 그 시작·마지막 시각. 한 번이라도 성공하면 null (lib/billing/outage) */
  aiTrouble: AiTrouble | null;
  /** 대화방 「가입하고 무료 코칭 더 받기」 카드를 닫은 시각 — 3일 뒤 다시 보여 준다 (signup-nudge.ts) */
  signupNudgeDismissedAt: number | null;
  /** 가입 직후 「나를 알려 주세요」(나이대·성별·연애 상태·고민)를 띄운 시각 — 저장하든 닫든 한 번만 (lib/profile-quick) */
  profileAskedAt: number | null;
  /** 스토어에 나와 있는 새 버전 (저장하지 않음 — 켤 때마다 서버에 다시 묻는다). 없으면 null */
  appUpdate: AppUpdate | null;
  /** 새 버전 안내를 미룬 기록 — 그 버전은 until 까지 다시 권하지 않는다 */
  updateSnooze: { version: string; until: number } | null;
  /** 기기 구분용 무작위 ID (광고 ID 아님 — 이용 기록·코칭 내용 저장·팀원 확인·삭제 요청에 사용) */
  deviceId: string;
  /** 첫 화면에서 필수 항목(이용약관 동의·개인정보 처리방침 확인)에 답한 시각. null 이면 아직 — 시작 버튼을 누르면 동의 창을 띄운다 */
  termsAgreedAt: number | null;
  /**
   * 「코칭 내용 저장」(선택) 동의 — 질문·답변을 서버에 보관해도 되는지. null 이면 아직 묻지 않음.
   * 예전 판의 「이용 기록 수집」 동의(직접 체크한 판 2)는 코칭 내용까지 포함한 동의였으므로 그대로 이어 읽는다 (merge)
   */
  contentConsent: boolean | null;
  /** 코칭 내용 저장 동의에 마지막으로 답한(동의·동의 안 함·철회) 시각 */
  contentConsentAt: number | null;
  /** 이용자가 본 개인정보 안내의 판 (PRIVACY_NOTICE_VERSION). 낮으면 기존 이용자에게 홈에서 바뀐 내용을 한 번 알린다 */
  privacyNoticeSeen: number;
  /** AI 분석 동의 (대화 캡처·글·프로필을 외부 AI 로 보내기) — null 이면 아직 묻지 않음, false 면 동의 안 함·철회 */
  aiConsent: boolean | null;
  /** 동의할 때 안내한 AI 회사. 개인 키로 다른 회사에 보내게 되면 다시 묻는다 */
  aiConsentProvider: AiProvider | null;
  /** AI 분석 동의에 마지막으로 답한(동의·동의 안 함·철회) 시각 */
  aiConsentAt: number | null;
  /** 처음 앱을 연 곳 (이용 기록과 함께 전송) */
  acquisition: Acquisition | null;
  /** 광고 유입(Play 설치 경로·애플 광고 귀속)을 확인한 시각 — 한 번만 본다 (install-attribution.ts) */
  attributionCheckedAt: number | null;
  /** 진동 효과 */
  hapticsOn: boolean;
  /** 채팅방 목록에서 대화 미리보기 숨기기 */
  hidePreviews: boolean;
  /** 홈의 「답이 왔어요?」 카드를 닫은 코칭(메시지 id) — 그 코칭에 대해서는 다시 묻지 않는다 (lib/return-visit) */
  returnClosedFor: string | null;
  /** 처음 실행 소개(사용법 슬라이드)를 끝냈거나 건너뛰었는지 */
  onboardingSeen: boolean;
  /**
   * 마지막으로 본 사용법 안내의 판 (GUIDE_VERSION). 센딧 전 판을 쓰던 기기는 GUIDE_BEFORE_SENDIT 로 읽혀 「센딧으로 새로워졌어요」 안내를 한 번 본다.
   * null 이면 센딧 판에서 시작해 아직 못 봄 (lib/intro-paths entryRoute)
   */
  guideSeen: string | null;
  /** 타임 세일(하루 이용권 특가)이 시작된 시각 — 정해진 시간이 지나면 끝나고, 한동안 다시 열리지 않는다 (lib/billing/sale) */
  saleOfferStartedAt: number | null;
  /** 연애 연습을 켰는지 — 기본은 숨김, 마이 → 추가 기능에서 켠다 (예전에 연습한 기록이 있으면 켠 채로 읽는다) */
  practiceEnabled: boolean;
  /** 「이런 기능도 있어요」 연애 연습 빨간 점을 봤는지(연습을 켜거나 열면 true) — 11/12 회의 3번 */
  practiceDotSeen: boolean;
  /** A/B 「처음 5분 무제한」 실험 칸 — on 실험군 · off 대조군 · na 실험 전부터 쓰던 기기 (lib/billing/plans INTRO_FREE_MS) */
  introArm: IntroArm;
  /** 실험군의 5분 무제한이 시작된 시각 (첫 코칭이 끝난 순간). 아직이면 null */
  introStartedAt: number | null;
  /** 별점 요청용 — 답장 복사 같은 좋은 순간의 횟수와 별점을 부탁한 시각들 (lib/store-review) */
  reviewWins: number;
  reviewAsks: number[];
  /** KKTI 검사 결과 */
  kkti: KktiSaved | null;
  /** 연애 연습 기록 (최근 12개) */
  practice: Record<string, PracticeSession>;
  /** 최근에 본 속마음 풀이 (최근 10개, 최신이 앞) */
  mindHistory: MindAnswer[];
  /** 속마음 풀이 결과 재사용 — 같은 상황·대상 성별·내 프로필이면 AI 를 다시 부르지 않는다. 키(mindCacheKey) → { reading, at } */
  mindCache: Record<string, { reading: MindReading; at: number }>;

  setHydrated: () => void;
  setUser: (user: UserProfile) => void;
  updateUser: (patch: Partial<UserProfile>) => void;

  addCrush: (input: Omit<Crush, 'id' | 'createdAt' | 'updatedAt'>) => Crush;
  /** 가입·설문 없이 바로 시작 — 기본 프로필과 첫 채팅방을 만들고 채팅방 id 를 돌려준다 */
  quickStart: () => string;
  /** 비밀 상담 채팅방 — 저장되지 않고, 나가면 지운다 */
  createSecretChat: () => string;
  updateCrush: (id: string, patch: Partial<Omit<Crush, 'id' | 'createdAt'>>) => void;
  removeCrush: (id: string) => void;
  /** 보고서 저장. profileKey 는 보고서를 만들 때 보낸 프로필의 지문 (reportProfileKey) */
  saveReport: (crushId: string, report: CrushReport, basedOn: number, profileKey?: string) => void;
  /** 새로 만든 속마음 결과서를 잠긴 채로 저장한다 (앞부분만 보임) */
  saveDeepReport: (crushId: string, data: DeepReport, basedOn: number, key?: string) => void;
  /** 저장해 둔 속마음 결과서를 연다 — 결과서 1건을 쓴다(1년권·구독·팀원은 그냥). 이미 열렸거나 열었으면 true, 가진 것이 없으면 false */
  openDeepReport: (crushId: string, now?: number) => boolean;
  /** 카톡 대화 파일에서 센 것을 이 상대에게 붙인다 (null 이면 지움) */
  setChatDigest: (crushId: string, chat: ChatDigest | null) => void;

  addMessage: (message: Omit<ChatMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) => ChatMessage;
  updateMessage: (crushId: string, id: string, patch: Partial<ChatMessage>) => void;
  removeMessage: (crushId: string, id: string) => void;
  clearMessages: (crushId: string) => void;
  /** 분석 결과 반영. applyHeat 면 누적 호감 온도를 움직인다 (다른 답장 더 보기·저장된 결과 재사용은 제외) */
  completeAnalysis: (crushId: string, messageId: string, analysis: CoachAnalysis, options?: { applyHeat?: boolean; fromCapture?: boolean }) => void;
  selectReply: (crushId: string, messageId: string, index: number) => void;

  setHasApiKey: (v: boolean) => void;
  /** since 를 주면 그 시각보다 먼저 만든 결과는 쓰지 않는다 (그 뒤 사용자가 새 요청을 했으면 다시 답해야 하므로) */
  getCachedAnalysis: (key: string, since?: number | null) => CoachAnalysis | null;
  putCachedAnalysis: (key: string, analysis: CoachAnalysis) => void;
  /** 첫 화면 동의 창의 답 — 필수 항목에 답한 시각과 「코칭 내용 저장」(선택) 답을 함께 남긴다 */
  agreeToStart: (contentConsent: boolean) => void;
  /** 「코칭 내용 저장」(선택) 동의·철회. 켜져 있다가 끄면 서버에 저장된 코칭 내용 삭제를 요청한다 */
  setContentConsent: (consent: boolean) => void;
  /** 바뀐 개인정보 안내를 봤다고 표시 (홈 안내 카드를 닫음) */
  dismissPrivacyNotice: () => void;
  /** AI 분석 동의 기록 — 동의한 AI 회사, 동의 안 함·철회면 null */
  setAiConsent: (provider: AiProvider | null) => void;
  setAcquisition: (acquisition: Acquisition) => void;
  markAttributionChecked: (at: number) => void;
  setPremium: (premium: PremiumState | null) => void;
  setTeam: (team: TeamState | null) => void;
  setMember: (member: MemberState | null) => void;
  /** 가입 보너스 지급 (같은 회원에게 한 번). 지급했으면 true */
  grantSignupBonus: (userId: string) => boolean;
  enableTeamCheck: () => void;
  disableTeamCheck: () => void;
  /** 서버에 남은 이 기기의 기록을 모두 지워 달라고 요청해 둔다 (실제 전송은 lib/server-deletion) */
  requestServerDeletion: () => void;
  markDeletionSent: () => void;
  clearPendingDeletion: () => void;
  /** 하루 이용권·횟수권 결제 1건 충전. 이미 충전한 거래면 무시하고 false */
  grantConsumable: (plan: ConsumablePlanKey, transactionId: string) => boolean;
  /** 쿠폰 지급 (days 일 무제한, 같은 코드는 이 기기에서 한 번). 지급했으면 끝나는 시각, 이미 받았으면 null */
  grantCoupon: (code: string, days: number) => number | null;
  /** AI 를 한 번 쓴 만큼 차감 (무료 → 횟수권 순, 프리미엄·하루 이용권은 차감 없음) */
  consumeQuota: () => void;
  /** 예전 이름 — consumeQuota 와 같다 */
  consumeFreeCredit: () => void;
  dismissUpsell: () => void;
  setPaywallWhyAsked: () => void;
  markPreviewUsed: (day: string) => void;
  /**
   * 가린 미리보기 하나를 연다 — 무제한이면 그냥, 횟수가 남았으면 1회를 쓰고. 횟수가 없으면 false (가입·결제로 보낸다).
   * 한 번 연 답은 다시 가려지지 않는다
   */
  openPreview: (crushId: string, messageId: string, now?: number) => boolean;
  /** 무제한이 된 순간 — 이 방의 가린 미리보기를 모두 연다 */
  openPreviews: (crushId: string) => void;
  /** AI 요청이 서버 오류로 실패했다 */
  noteAiFailure: (now?: number) => void;
  /** AI 요청이 성공했다 — 멈춰 있던 만큼 이용권을 늘리고, 늘린 시간(ms, 없으면 0)을 돌려준다 */
  noteAiSuccess: (now?: number) => number;
  /** 12월 장애와 이용권이 겹쳤던 구매자에게 한 번만 보상. 줬으면 true */
  grantDecemberGoodwill: (now?: number) => boolean;
  dismissSignupNudge: (at: number) => void;
  markProfileAsked: (at: number) => void;
  setAppUpdate: (update: AppUpdate | null) => void;
  /** 새 버전 안내를 until 까지 미룬다. null 이면 미룬 기록을 지워 바로 다시 권한다 */
  snoozeUpdate: (snooze: { version: string; until: number } | null) => void;
  setHapticsOn: (on: boolean) => void;
  setHidePreviews: (on: boolean) => void;
  closeReturnCard: (messageId: string) => void;
  setOnboardingSeen: () => void;
  /** 사용법 안내를 이 판까지 봤다고 표시 */
  setGuideSeen: (version: string) => void;
  /** 타임 세일 시작 시각을 남긴다 */
  startSaleOffer: (at: number) => void;
  /** 코치가 기억하는 이야기를 바꾼다 (null 이면 모두 지움) */
  setCrushMemory: (crushId: string, facts: string[] | null) => void;
  /** 사용자가 기억 줄을 지운다 (lines 를 주지 않으면 모두) — 지운 줄은 다시 기억하지 않게 memoryForgotten 에 남긴다 */
  forgetCrushMemory: (crushId: string, lines?: string[]) => void;
  /** 「다시 기억하지 않을 이야기」 목록을 비운다 */
  clearForgottenMemory: (crushId: string) => void;
  setPracticeEnabled: (on: boolean) => void;
  /** 연애 연습 빨간 점을 그만 띄운다 */
  seePracticeDot: () => void;
  noteReviewWin: () => void;
  markReviewAsked: (at: number) => void;
  setKkti: (kkti: KktiSaved | null) => void;

  startPractice: (persona: PracticePersona) => string;
  addPracticeTurn: (sessionId: string, turn: Omit<PracticeTurn, 'id' | 'at'> & { id?: string }) => PracticeTurn | null;
  updatePracticeTurn: (sessionId: string, turnId: string, patch: Partial<PracticeTurn>) => void;
  applyPracticeResult: (sessionId: string, delta: number, mood: string, ended: boolean) => void;
  endPractice: (sessionId: string) => void;
  removePractice: (sessionId: string) => void;
  /** 속마음 기록에 넣는다. 같은 키(같은 상황·대상·내 프로필)의 예전 기록은 빼서 한 번만 보이게 */
  addMindAnswer: (answer: MindAnswer) => void;
  getCachedMind: (key: string) => MindReading | null;
  putCachedMind: (key: string, reading: MindReading) => void;
  resetAll: () => void;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 40;
/** 속마음 풀이는 대화처럼 지나가는 내용이 아니라서 오래 둔다 (새로 풀고 싶으면 「다시 풀이」) */
const MIND_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIND_CACHE_MAX = 60;
const PRACTICE_MAX = 12;
export const HEAT_MIN = -20;
export const HEAT_MAX = 100;

export const clampHeat = (v: number) => Math.max(HEAT_MIN, Math.min(HEAT_MAX, Math.round(v)));

/** 예전 서버(온도 변화 폭을 주지 않음) 응답이면 분위기로 대신 정한다 */
const FALLBACK_DELTA: Record<Temperature, number> = { hot: 10, warm: 5, neutral: 0, cold: -6, unknown: 0 };

/**
 * 예전 판(1.0.3 까지)의 「이용 기록 수집」 동의를 받은 방식의 판. 2 = 첫 화면 체크박스를 직접 눌러야 켜지는 방식.
 * 그 전 첫 화면은 체크박스가 미리 체크돼 있어서, 그때 저장된 동의(판 표시 없음)는 유효한 선택 동의로 보지 않는다
 */
const LEGACY_CONSENT_VERSION = 2;

/**
 * 개인정보 안내의 판. 3 = 서비스 이용 기록 기본 수집·「코칭 내용 저장」 선택 동의로 바뀐 안내 (2026-10-21 처리방침).
 * 4 = AI 예비 경로(Google 이 답하지 못할 때 Anthropic·OpenAI) 추가 (2026-11-20 처리방침).
 * 새 이용자는 첫 화면 동의 창에서, 기존 이용자는 홈의 안내 카드로 한 번 본다
 */
export const PRIVACY_NOTICE_VERSION = 5;

/** 「분석 중」인 채로 저장돼 있던 코치 말풍선을 앱을 다시 켤 때 바꿔 읽는 안내 (「다시 시도」 버튼이 뜬다) */
const STALLED_ERROR = L('분석이 중간에 멈췄어요. 다시 시도해주세요.', 'The analysis stopped partway. Please try again.');

/** 예전 판의 저장값 (지금은 쓰지 않는 칸 — 읽어서 옮기기만 한다) */
interface LegacySaved {
  /** 「이용 기록 수집」(선택) 동의 — 화면·버튼 기록과 코칭 질문·답 저장을 함께 묻던 동의 */
  analyticsConsent?: boolean | null;
  /** 그 동의를 받은 방식의 판 (LEGACY_CONSENT_VERSION) */
  analyticsConsentVersion?: number | null;
}

/**
 * 저장된 「코칭 내용 저장」 동의. 새 칸이 없으면 예전 「이용 기록 수집」 동의에서 옮긴다 —
 * 직접 체크한 판 2 의 동의는 코칭 질문·답 저장까지 포함했으므로 동의로, 동의 안 함은 동의 안 함으로,
 * 판 표시 없이 저장된 「동의」(미리 체크된 체크박스)는 유효한 동의가 아니라 「아직 묻지 않음」으로 읽는다
 */
function savedContentConsent(saved: Partial<AppState> & LegacySaved): boolean | null {
  if ('contentConsent' in saved) return typeof saved.contentConsent === 'boolean' ? saved.contentConsent : null;
  if (saved.analyticsConsent === false) return false;
  return saved.analyticsConsent === true && saved.analyticsConsentVersion === LEGACY_CONSENT_VERSION ? true : null;
}

/** 결과에서 기억(memory)을 뺀 사본 — 메시지·재사용 사본에는 기억을 남기지 않는다 */
export function withoutMemory(analysis: CoachAnalysis): CoachAnalysis {
  if (!('memory' in analysis)) return analysis;
  const rest = { ...analysis };
  delete rest.memory;
  return rest;
}

/** 저장돼 있던 메시지의 결과에서 기억 사본을 지운다 */
function stripSavedMemory(messages: Record<string, ChatMessage[]>): Record<string, ChatMessage[]> {
  return Object.fromEntries(
    Object.entries(messages).map(([crushId, list]) => [crushId, Array.isArray(list) ? list.map((m) => (m.analysis && 'memory' in m.analysis ? { ...m, analysis: withoutMemory(m.analysis) } : m)) : list]),
  );
}

/** 저장돼 있던 재사용 사본에서 기억을 지운다 */
function stripCachedMemory(cache: AppState['analysisCache']): AppState['analysisCache'] {
  return Object.fromEntries(Object.entries(cache).map(([key, hit]) => [key, hit?.analysis && 'memory' in hit.analysis ? { ...hit, analysis: withoutMemory(hit.analysis) } : hit]));
}

/** 지운 기억 목록에 더한다 — 같은 줄은 한 번, 최근 20줄까지 */
function mergeForgotten(before: readonly string[] | undefined, added: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of [...added].reverse().concat([...(before ?? [])].reverse())) {
    const clean = line.replace(/\s+/g, ' ').trim();
    const key = memoryKey(clean);
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.unshift(clean);
  }
  return out.slice(-MEMORY_FORGOTTEN_MAX);
}

/** 「분석 중」인 채로 저장된 코치 말풍선을 「다시 시도」할 수 있는 실패로 바꾼다 */
function settlePending(messages: Record<string, ChatMessage[]>): Record<string, ChatMessage[]> {
  return Object.fromEntries(
    Object.entries(messages).map(([crushId, list]) => [
      crushId,
      Array.isArray(list) ? list.map((m) => (m.pending ? { ...m, pending: false, error: STALLED_ERROR, text: 'network' } : m)) : list,
    ]),
  );
}

/** 「처음 5분 무제한」 체험이 끝나는 시각 — 실험군이 아니거나 아직 시작 전이면 0 */
export const introUntil = (s: { introArm: IntroArm; introStartedAt: number | null }): number =>
  s.introArm === 'on' && s.introStartedAt != null ? s.introStartedAt + INTRO_FREE_MS : 0;

/** 센딧 전 판(「나만의 연애 코치」)을 쓰던 기기의 guideSeen — 업데이트 뒤 「센딧으로 새로워졌어요」 안내를 한 번 본다 (아래 merge 가 쓰므로 저장소보다 먼저 둔다) */
export const GUIDE_BEFORE_SENDIT = 'before-sendit';

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      user: null,
      crushes: {},
      messages: {},
      hasApiKey: false,
      analysisCache: {},
      premium: null,
      usage: EMPTY_USAGE,
      wallet: EMPTY_WALLET,
      team: null,
      member: null,
      teamCheck: false,
      teamCheckAt: 0,
      pendingDeletion: null,
      legacyDeletionChecked: false,
      legacyServerRecords: false,
      resetEpoch: 0,
      upsellDismissed: false,
      paywallWhyAsked: false,
      previewDay: null,
      previewCount: 0,
      aiTrouble: null,
      signupNudgeDismissedAt: null,
      profileAskedAt: null,
      appUpdate: null,
      updateSnooze: null,
      deviceId: createId('d_'),
      termsAgreedAt: null,
      contentConsent: null,
      contentConsentAt: null,
      privacyNoticeSeen: 0,
      aiConsent: null,
      aiConsentProvider: null,
      aiConsentAt: null,
      acquisition: null,
      attributionCheckedAt: null,
      hapticsOn: true,
      hidePreviews: false,
      returnClosedFor: null,
      onboardingSeen: false,
      guideSeen: null,
      saleOfferStartedAt: null,
      practiceEnabled: false,
      practiceDotSeen: false,
      // 새로 설치한 기기만 절반씩 나눈다 (저장값이 있으면 아래 merge 가 정한다)
      introArm: Math.random() < INTRO_FREE_SHARE ? 'on' : 'off',
      introStartedAt: null,
      reviewWins: 0,
      reviewAsks: [],
      kkti: null,
      practice: {},
      mindHistory: [],
      mindCache: {},

      setHydrated: () => set({ hydrated: true }),
      setUser: (user) => set({ user }),
      updateUser: (patch) => set((s) => (s.user ? { user: { ...s.user, ...patch } } : {})),

      addCrush: (input) => {
        const now = Date.now();
        const crush: Crush = { heat: 0, ...input, id: createId('c_'), createdAt: now, updatedAt: now };
        set((s) => ({ crushes: { ...s.crushes, [crush.id]: crush }, messages: { ...s.messages, [crush.id]: [] } }));
        return crush;
      },
      quickStart: () => {
        const s = get();
        const existing = Object.values(s.crushes)
          .filter((c) => !c.secret)
          .sort((a, b) => a.createdAt - b.createdAt)[0];
        if (!s.user) set({ user: freshUser() });
        if (existing) return existing.id;
        return s.addCrush(freshCrush()).id;
      },
      createSecretChat: () => {
        const s = get();
        if (!s.user) set({ user: freshUser() });
        return s.addCrush({ ...freshCrush(), name: '비밀 상담', secret: true }).id;
      },

      updateCrush: (id, patch) =>
        set((s) => {
          const prev = s.crushes[id];
          if (!prev) return {};
          return { crushes: { ...s.crushes, [id]: { ...prev, ...patch, updatedAt: Date.now() } } };
        }),
      removeCrush: (id) =>
        set((s) => {
          const crushes = { ...s.crushes };
          const messages = { ...s.messages };
          delete crushes[id];
          delete messages[id];
          // 해시 키만 남는 재사용 사본은 방별로 역추적할 수 없으므로 함께 비운다. 다른 방 원본은 보존한다.
          return { crushes, messages, analysisCache: {} };
        }),
      saveReport: (crushId, report, basedOn, profileKey) =>
        set((s) => {
          const crush = s.crushes[crushId];
          if (!crush) return {};
          return { crushes: { ...s.crushes, [crushId]: { ...crush, report: { data: report, at: Date.now(), basedOn, profileKey } } } };
        }),
      saveDeepReport: (crushId, data, basedOn, key) =>
        set((s) => {
          const crush = s.crushes[crushId];
          if (!crush) return {};
          return { crushes: { ...s.crushes, [crushId]: { ...crush, deep: { data, at: Date.now(), basedOn, opened: false, ...(key ? { key } : {}) } } } };
        }),
      openDeepReport: (crushId, now = Date.now()) => {
        const s = get();
        const crush = s.crushes[crushId];
        if (!crush?.deep) return false;
        if (crush.deep.opened) return true;
        const openable = reportsOpenable(s.premium, s.team, s.wallet, now);
        if (openable <= 0) return false;
        set({
          crushes: { ...s.crushes, [crushId]: { ...crush, deep: { ...crush.deep, opened: true } } },
          ...(Number.isFinite(openable) ? { wallet: { ...s.wallet, reports: reportsLeft(s.wallet) - 1 } } : {}),
        });
        return true;
      },
      setChatDigest: (crushId, chat) => get().updateCrush(crushId, { chat: chat ?? undefined }),

      addMessage: (input) => {
        const message: ChatMessage = { ...input, id: input.id ?? createId('m_'), createdAt: input.createdAt ?? Date.now() };
        set((s) => {
          const list = s.messages[message.crushId] ?? [];
          const crush = s.crushes[message.crushId];
          return {
            messages: { ...s.messages, [message.crushId]: [...list, message] },
            crushes: crush ? { ...s.crushes, [crush.id]: { ...crush, lastMessageAt: message.createdAt } } : s.crushes,
          };
        });
        return message;
      },
      updateMessage: (crushId, id, patch) =>
        set((s) => ({
          messages: {
            ...s.messages,
            [crushId]: (s.messages[crushId] ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
          },
        })),
      removeMessage: (crushId, id) =>
        set((s) => ({
          messages: { ...s.messages, [crushId]: (s.messages[crushId] ?? []).filter((m) => m.id !== id) },
        })),
      clearMessages: (crushId) => set((s) => ({ messages: { ...s.messages, [crushId]: [] } })),
      completeAnalysis: (crushId, messageId, analysis, options = {}) => {
        const crush = get().crushes[crushId];
        if (!crush) return;
        const before = crush.heat ?? 0;
        const delta = options.applyHeat ? (analysis.heatDelta ?? FALLBACK_DELTA[analysis.temperature]) : 0;
        const after = clampHeat(before + delta);
        const now = Date.now();
        // 기억(memory)은 채팅방의 기억에만 둔다 — 메시지에 사본을 남기면 사용자가 지운 기억이 기기에 그대로 남는다
        get().updateMessage(crushId, messageId, {
          analysis: withoutMemory(analysis),
          pending: false,
          error: undefined,
          heat: options.applyHeat ? { before, after, delta: after - before } : undefined,
        });
        // 캡처에서 읽은 호칭·말투를 기억해 두면, 캡처 없이 물어볼 때도 같은 호칭·말투로 답장이 나온다.
        // 말투는 캡처가 있을 때만 믿는다 (글만 보낸 요청의 말투는 기본값 추측이라서). 호칭은 글에서도 읽힌다 (예: 「오빠가 바쁘대」)
        const callName = analysis.callName?.trim();
        const speech = options.fromCapture !== false && (analysis.speechLevel === 'polite' || analysis.speechLevel === 'casual') ? analysis.speechLevel : undefined;
        const detected = callName || speech ? { ...crush.detected, ...(callName ? { callName } : {}), ...(speech ? { speech } : {}), at: now } : crush.detected;
        set((s) => {
          const current = s.crushes[crushId];
          if (!current) return {};
          return {
            crushes: {
              ...s.crushes,
              [crushId]: {
                ...current,
                detected,
                heat: after,
                heatLog: options.applyHeat ? [...(current.heatLog ?? []), { at: now, value: after, delta: after - before }].slice(-60) : current.heatLog,
                lastTemperature: analysis.temperature,
                lastInterestScore: analysis.interestScore ?? current.lastInterestScore,
                lastMessageAt: now,
              },
            },
          };
        });
      },
      selectReply: (crushId, messageId, index) => get().updateMessage(crushId, messageId, { selectedReplyIndex: index }),

      setHasApiKey: (hasApiKey) => set({ hasApiKey }),
      getCachedAnalysis: (key, since) => {
        const hit = get().analysisCache[key];
        if (!hit) return null;
        if (Date.now() - hit.at > CACHE_TTL_MS) return null;
        if (since != null && hit.at < since) return null;
        return hit.analysis;
      },
      putCachedAnalysis: (key, analysis) =>
        set((s) => {
          const entries = Object.entries(s.analysisCache)
            .filter(([, v]) => Date.now() - v.at <= CACHE_TTL_MS)
            .sort((a, b) => b[1].at - a[1].at)
            .slice(0, CACHE_MAX - 1);
          // 재사용 사본에도 기억은 넣지 않는다 (지운 기억이 남지 않게 · 재사용한 결과는 기억을 고치지 않는다)
          return { analysisCache: { ...Object.fromEntries(entries), [key]: { analysis: withoutMemory(analysis), at: Date.now() } } };
        }),
      // 첫 화면 동의 창 — 필수 항목에 답한 시각을 남기고, 선택 항목은 아래 setContentConsent 와 같이 처리한다. 새 이용자는 바뀐 안내를 여기서 본다
      agreeToStart: (contentConsent) => {
        set({ termsAgreedAt: Date.now(), privacyNoticeSeen: PRIVACY_NOTICE_VERSION });
        get().setContentConsent(contentConsent);
      },
      // 켜져 있다가 끄면(철회) 어느 화면에서 껐든 서버에 저장된 코칭 내용 삭제를 요청한다.
      // 이미 전체 삭제 요청이 남아 있으면 그것이 코칭 내용까지 지우므로 그대로 둔다
      setContentConsent: (contentConsent) =>
        set((s) => {
          const withdrawn = s.contentConsent === true && !contentConsent;
          const pendingDeletion: PendingDeletion | null =
            withdrawn && !isFullDeletion(s.pendingDeletion) ? { deviceId: s.deviceId, at: Date.now(), sent: 0, scope: 'content' } : s.pendingDeletion;
          return { contentConsent, contentConsentAt: Date.now(), pendingDeletion };
        }),
      dismissPrivacyNotice: () => set({ privacyNoticeSeen: PRIVACY_NOTICE_VERSION }),
      setAiConsent: (provider) => set({ aiConsent: provider !== null, aiConsentProvider: provider, aiConsentAt: Date.now() }),
      setAcquisition: (acquisition) => set({ acquisition }),
      markAttributionChecked: (at) => set({ attributionCheckedAt: at }),
      setPremium: (premium) => set({ premium }),
      setTeam: (team) => set({ team }),
      setMember: (member) => set({ member }),
      grantSignupBonus: (userId) => {
        const next = grantSignupBonus(get().wallet, userId);
        if (!next) return false;
        set({ wallet: next });
        return true;
      },
      enableTeamCheck: () => set({ teamCheck: true, teamCheckAt: Date.now() }),
      disableTeamCheck: () => set({ teamCheck: false, teamCheckAt: 0 }),
      // 기기의 서버 기록을 모두 지우므로(코칭 내용만 지우는 요청이 남아 있어도 이것으로 바꾼다) 예전 기록 표시도 내린다
      requestServerDeletion: () => set((s) => ({ pendingDeletion: { deviceId: s.deviceId, at: Date.now(), sent: 0 }, legacyServerRecords: false })),
      markDeletionSent: () => set((s) => (s.pendingDeletion ? { pendingDeletion: { ...s.pendingDeletion, sent: s.pendingDeletion.sent + 1 } } : {})),
      clearPendingDeletion: () => set({ pendingDeletion: null }),
      grantConsumable: (plan, transactionId) => {
        const next = grantConsumable(get().wallet, plan, transactionId, Date.now());
        if (!next) return false;
        set({ wallet: next });
        return true;
      },
      grantCoupon: (code, days) => {
        const next = grantCoupon(get().wallet, code, days, Date.now());
        if (!next) return null;
        set({ wallet: next });
        return next.passUntil;
      },
      consumeQuota: () => {
        const before = get().introStartedAt;
        set((s) => {
          const now = Date.now();
          // 「처음 5분 무제한」 체험 중이면 깎지 않는다
          if (introUntil(s) > now) return {};
          const next = consumeOne(s.premium, s.usage, s.wallet, now, s.team, freeRules(authAvailable, s.member != null));
          // 실험군은 첫 코칭이 끝난 이 순간부터 5분 무제한 (첫 코칭은 대조군과 똑같이 1회 깎인다)
          const startIntro = s.introArm === 'on' && s.introStartedAt == null;
          return { usage: next.usage, wallet: next.wallet, ...(startIntro ? { introStartedAt: now } : {}) };
        });
        if (before == null && get().introStartedAt != null) track('intro_start', { min: INTRO_FREE_MS / 60_000 });
      },
      consumeFreeCredit: () => get().consumeQuota(),
      dismissUpsell: () => set({ upsellDismissed: true }),
      setPaywallWhyAsked: () => set({ paywallWhyAsked: true }),
      markPreviewUsed: (previewDay) => set((s) => ({ previewDay, previewCount: s.previewDay === previewDay ? s.previewCount + 1 : 1 })),
      openPreview: (crushId, messageId, now = Date.now()) => {
        const s = get();
        const quota = quotaStatus(s.premium, s.usage, now, s.wallet, s.team, freeRules(authAvailable, s.member != null), introUntil(s));
        if (quota.remaining <= 0) return false;
        // 무제한이면 consumeQuota 가 아무것도 깎지 않는다
        s.consumeQuota();
        s.updateMessage(crushId, messageId, { preview: false });
        return true;
      },
      openPreviews: (crushId) =>
        set((s) => {
          const list = s.messages[crushId];
          if (!list?.some((m) => m.preview)) return {};
          return { messages: { ...s.messages, [crushId]: list.map((m) => (m.preview ? { ...m, preview: false } : m)) } };
        }),
      noteAiFailure: (now = Date.now()) => set((s) => ({ aiTrouble: noteFailure(s.aiTrouble, now) })),
      noteAiSuccess: (now = Date.now()) => {
        const s = get();
        if (!s.aiTrouble) return 0;
        const back = lostPassMs(s.wallet, s.aiTrouble, now);
        set({ aiTrouble: null, ...(back ? { wallet: { ...s.wallet, passUntil: Math.max(now, s.wallet.passUntil) + back } } : {}) });
        return back;
      },
      grantDecemberGoodwill: (now = Date.now()) => {
        const wallet = decemberGoodwill(get().wallet, now);
        if (!wallet) return false;
        set({ wallet });
        return true;
      },
      dismissSignupNudge: (at) => set({ signupNudgeDismissedAt: at }),
      markProfileAsked: (at) => set({ profileAskedAt: at }),
      setAppUpdate: (appUpdate) => set({ appUpdate }),
      snoozeUpdate: (updateSnooze) => set({ updateSnooze }),
      setHapticsOn: (hapticsOn) => set({ hapticsOn }),
      setHidePreviews: (hidePreviews) => set({ hidePreviews }),
      closeReturnCard: (returnClosedFor) => set({ returnClosedFor }),
      setOnboardingSeen: () => set({ onboardingSeen: true }),
      setGuideSeen: (guideSeen) => set({ guideSeen }),
      startSaleOffer: (saleOfferStartedAt) => set({ saleOfferStartedAt }),
      setCrushMemory: (crushId, facts) =>
        set((s) => {
          const prev = s.crushes[crushId];
          // 비밀 상담은 기억하지 않는다
          if (!prev || prev.secret) return {};
          // 사용자가 지운 줄은 다시 넣지 않는다
          const forgotten = new Set((prev.memoryForgotten ?? []).map(memoryKey));
          const clean = cleanMemory(facts ?? []).filter((f) => !forgotten.has(memoryKey(f)));
          const next = { ...prev };
          if (clean.length) next.memory = { facts: clean, at: Date.now() };
          else delete next.memory;
          return { crushes: { ...s.crushes, [crushId]: next } };
        }),
      forgetCrushMemory: (crushId, lines) =>
        set((s) => {
          const prev = s.crushes[crushId];
          if (!prev) return {};
          const facts = prev.memory?.facts ?? [];
          const drop = new Set((lines ?? facts).map(memoryKey));
          const removed = facts.filter((f) => drop.has(memoryKey(f)));
          const kept = facts.filter((f) => !drop.has(memoryKey(f)));
          const next = { ...prev, memoryForgotten: mergeForgotten(prev.memoryForgotten, lines ?? removed) };
          if (kept.length) next.memory = { facts: kept, at: Date.now() };
          else delete next.memory;
          return { crushes: { ...s.crushes, [crushId]: next } };
        }),
      clearForgottenMemory: (crushId) =>
        set((s) => {
          const prev = s.crushes[crushId];
          if (!prev?.memoryForgotten) return {};
          const next = { ...prev };
          delete next.memoryForgotten;
          return { crushes: { ...s.crushes, [crushId]: next } };
        }),
      setPracticeEnabled: (practiceEnabled) => set(practiceEnabled ? { practiceEnabled, practiceDotSeen: true } : { practiceEnabled }),
      seePracticeDot: () => set({ practiceDotSeen: true }),
      noteReviewWin: () => set((s) => ({ reviewWins: s.reviewWins + 1 })),
      markReviewAsked: (at) => set((s) => ({ reviewAsks: [...s.reviewAsks, at].slice(-6) })),
      setKkti: (kkti) => set({ kkti }),

      startPractice: (persona) => {
        const now = Date.now();
        const id = createId('pr_');
        const opener: PracticeTurn = { id: createId('t_'), role: 'them', text: persona.opener, at: now };
        const session: PracticeSession = { id, persona, turns: [opener], heat: 0, mood: persona.emoji, startedAt: now, updatedAt: now };
        set((s) => {
          const kept = Object.values(s.practice)
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, PRACTICE_MAX - 1);
          return { practice: { ...Object.fromEntries(kept.map((p) => [p.id, p])), [id]: session } };
        });
        return id;
      },
      addPracticeTurn: (sessionId, input) => {
        const session = get().practice[sessionId];
        if (!session) return null;
        const turn: PracticeTurn = { ...input, id: input.id ?? createId('t_'), at: Date.now() };
        set((s) => ({ practice: { ...s.practice, [sessionId]: { ...session, turns: [...session.turns, turn], updatedAt: turn.at } } }));
        return turn;
      },
      updatePracticeTurn: (sessionId, turnId, patch) =>
        set((s) => {
          const session = s.practice[sessionId];
          if (!session) return {};
          return { practice: { ...s.practice, [sessionId]: { ...session, turns: session.turns.map((t) => (t.id === turnId ? { ...t, ...patch } : t)) } } };
        }),
      applyPracticeResult: (sessionId, delta, mood, ended) =>
        set((s) => {
          const session = s.practice[sessionId];
          if (!session) return {};
          return {
            practice: {
              ...s.practice,
              [sessionId]: { ...session, heat: clampHeat(session.heat + delta), mood: mood || session.mood, ended: session.ended || ended, charged: true, updatedAt: Date.now() },
            },
          };
        }),
      endPractice: (sessionId) =>
        set((s) => {
          const session = s.practice[sessionId];
          if (!session) return {};
          return { practice: { ...s.practice, [sessionId]: { ...session, ended: true, updatedAt: Date.now() } } };
        }),
      removePractice: (sessionId) =>
        set((s) => {
          const practice = { ...s.practice };
          delete practice[sessionId];
          return { practice };
        }),
      addMindAnswer: (answer) =>
        set((s) => ({ mindHistory: [answer, ...s.mindHistory.filter((h) => !answer.key || h.key !== answer.key)].slice(0, 10) })),
      getCachedMind: (key) => {
        const hit = get().mindCache[key];
        if (!hit || Date.now() - hit.at > MIND_CACHE_TTL_MS) return null;
        return hit.reading;
      },
      putCachedMind: (key, reading) =>
        set((s) => {
          const entries = Object.entries(s.mindCache)
            .filter(([k, v]) => k !== key && Date.now() - v.at <= MIND_CACHE_TTL_MS)
            .sort((a, b) => b[1].at - a[1].at)
            .slice(0, MIND_CACHE_MAX - 1);
          return { mindCache: { ...Object.fromEntries(entries), [key]: { reading, at: Date.now() } } };
        }),
      // 구매 상태·이용권·무료 사용량·팀원·회원 여부는 「모든 데이터 삭제」로 지우지 않는다 (회원은 마이 → 로그아웃·탈퇴로)
      // (구매는 스토어 계정에 묶여 있고, 삭제로 무료 횟수가 초기화되면 안 됨). 서버에 남은 이 기기의 기록도 모두 지워 달라고 요청하고,
      // 첫 화면 동의·코칭 내용 저장·AI 분석 동의는 처음 상태로 돌려 다시 묻는다 (첫 화면 동의 창은 체크가 꺼진 채로 뜨므로, 저장된 동의도 지워야 화면과 실제가 맞는다)
      resetAll: () =>
        set((s) => ({
          termsAgreedAt: null,
          contentConsent: null,
          contentConsentAt: null,
          legacyServerRecords: false,
          resetEpoch: s.resetEpoch + 1,
          user: null,
          crushes: {},
          messages: {},
          hasApiKey: false,
          analysisCache: {},
          kkti: null,
          practice: {},
          mindHistory: [],
          mindCache: {},
          aiConsent: null,
          aiConsentProvider: null,
          aiConsentAt: null,
          teamCheck: false,
          teamCheckAt: 0,
          pendingDeletion: { deviceId: s.deviceId, at: Date.now(), sent: 0 },
        })),
    }),
    {
      name: 'mylovecoach.store.v1',
      storage: appStorage,
      // 판은 올리지 않는다 (아래 merge 설명). 10-07 의 웹 배포 하나가 판 2 로 저장했으므로, 판이 달라도 저장값을 그대로 받아 merge 에 넘긴다
      version: 1,
      migrate: (persisted) => persisted as AppState,
      // 비밀 상담 채팅방과 그 메시지는 기기에 저장하지 않는다
      partialize: (s) => {
        const secretIds = Object.values(s.crushes)
          .filter((c) => c.secret)
          .map((c) => c.id);
        const crushes = secretIds.length ? Object.fromEntries(Object.entries(s.crushes).filter(([id]) => !secretIds.includes(id))) : s.crushes;
        const messages = secretIds.length ? Object.fromEntries(Object.entries(s.messages).filter(([id]) => !secretIds.includes(id))) : s.messages;
        return {
          user: s.user,
          crushes,
          messages,
          hasApiKey: s.hasApiKey,
          analysisCache: s.analysisCache,
          premium: s.premium,
          usage: s.usage,
          wallet: s.wallet,
          team: s.team,
          member: s.member,
          teamCheck: s.teamCheck,
          teamCheckAt: s.teamCheckAt,
          pendingDeletion: s.pendingDeletion,
          legacyDeletionChecked: s.legacyDeletionChecked,
          legacyServerRecords: s.legacyServerRecords,
          upsellDismissed: s.upsellDismissed,
          paywallWhyAsked: s.paywallWhyAsked,
          previewDay: s.previewDay,
          previewCount: s.previewCount,
          aiTrouble: s.aiTrouble,
          signupNudgeDismissedAt: s.signupNudgeDismissedAt,
          profileAskedAt: s.profileAskedAt,
          updateSnooze: s.updateSnooze,
          deviceId: s.deviceId,
          termsAgreedAt: s.termsAgreedAt,
          contentConsent: s.contentConsent,
          contentConsentAt: s.contentConsentAt,
          privacyNoticeSeen: s.privacyNoticeSeen,
          aiConsent: s.aiConsent,
          aiConsentProvider: s.aiConsentProvider,
          aiConsentAt: s.aiConsentAt,
          acquisition: s.acquisition,
          attributionCheckedAt: s.attributionCheckedAt,
          hapticsOn: s.hapticsOn,
          hidePreviews: s.hidePreviews,
          returnClosedFor: s.returnClosedFor,
          onboardingSeen: s.onboardingSeen,
          guideSeen: s.guideSeen,
          saleOfferStartedAt: s.saleOfferStartedAt,
          practiceEnabled: s.practiceEnabled,
          practiceDotSeen: s.practiceDotSeen,
          introArm: s.introArm,
          introStartedAt: s.introStartedAt,
          reviewWins: s.reviewWins,
          reviewAsks: s.reviewAsks,
          kkti: s.kkti,
          practice: s.practice,
          mindHistory: s.mindHistory,
          mindCache: s.mindCache,
        };
      },
      // 저장값은 읽을 때 바로잡는다. version 을 올리면 이전 버전 앱(되돌린 웹 배포 등)이 저장값을 통째로 버리므로 올리지 않는다
      // - 예전 버전에서 올라온 기기에는 AI 분석 동의 기록이 없다 → 「아직 묻지 않음」(null)으로 읽어 처음 AI 를 쓸 때 묻는다
      // - 저장소를 늦게 다 읽었으면(루트 레이아웃의 2.5초 안전장치로 먼저 시작) 그사이 첫 화면 동의 창·시트에서 고른 답이 더 새롭다 → 그 답을 남긴다
      // - 예전 판의 「이용 기록 수집」 동의는 「코칭 내용 저장」 동의로 옮긴다 (savedContentConsent — 미리 체크된 예전 동의는 「아직 묻지 않음」).
      //   화면·버튼 같은 기본 이용 기록은 이제 동의와 상관없이 보낸다 (lib/analytics)
      // - 「분석 중」인 채로 저장된 코치 말풍선은 답을 받기 전에 앱이 닫힌 것 → 「다시 시도」할 수 있는 실패로 읽는다 (막 켠 앱에는 진행 중인 요청이 없다)
      // - 예전 판 정리(한 번, legacyDeletionChecked): 서버 기록 삭제 요청(pendingDeletion)이 생기기 전에 동의를 직접 꺼 뒀거나
      //   만 14세 미만 나이로 저장된 기기는 서버 기록 삭제를 한 번 요청한다. 미리 체크된 예전 「동의」는 「아직 묻지 않음」으로 읽을 뿐
      //   그 기록은 지우지 않는다 (사용자 결정 10-07 「새 동의만 저장, 예전 기록은 둔다」)
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AppState> & LegacySaved;
        const provider = saved.aiConsentProvider === 'relay2' || saved.aiConsentProvider === 'relay' || saved.aiConsentProvider === 'google' || saved.aiConsentProvider === 'anthropic' ? saved.aiConsentProvider : null;
        const savedAiAt = typeof saved.aiConsentAt === 'number' ? saved.aiConsentAt : null;
        // 저장소를 늦게 다 읽었고(2.5초 안전장치로 먼저 시작) 그사이 이번 실행에서 동의를 새로 골랐으면 그 답이 더 새롭다 —
        // 기기 시계와 상관없이 지금 고른 답을 남긴다 (저장소를 다시 읽는 곳은 없으므로 current 의 답은 이번 실행의 것)
        const answeredMeanwhile = current.aiConsentAt != null;
        const contentMeanwhile = current.contentConsentAt != null;
        const savedContent = savedContentConsent(saved);
        const underAge = saved.user?.age != null && saved.user.age < 14;
        const legacyDeletion =
          !saved.legacyDeletionChecked && !saved.pendingDeletion && saved.deviceId && (saved.analyticsConsent === false || (saved.analyticsConsent === true && underAge))
            ? { pendingDeletion: { deviceId: saved.deviceId, at: Date.now(), sent: 0 } }
            : {};
        // 저장돼 있던 코칭 내용 저장 동의를 그사이 「동의 안 함」으로 바꾼 셈이면 저장된 기기 ID 의 코칭 내용을 지운다
        // (전체 삭제 요청이 이미 있으면 그것이 코칭 내용까지 지운다)
        const withdrawnMeanwhile =
          contentMeanwhile && current.contentConsent !== true && savedContent === true && !saved.pendingDeletion && !('pendingDeletion' in legacyDeletion) && saved.deviceId
            ? { pendingDeletion: { deviceId: saved.deviceId, at: Date.now(), sent: 0, scope: 'content' as const } }
            : {};
        // 판 표시 없는 「동의」(미리 체크된 예전 첫 화면) → 서버에 기록이 남아 있을 수 있다는 표시 (지우지는 않음, 개인정보 설정에서 지울 수 있게)
        const prechecked = saved.analyticsConsent === true && saved.analyticsConsentVersion == null && !underAge;
        // 예전 판의 칸은 옮겨 읽은 뒤 버린다 (저장하지 않는다)
        const rest = { ...saved };
        delete rest.analyticsConsent;
        delete rest.analyticsConsentVersion;
        return {
          ...current,
          ...rest,
          ...(answeredMeanwhile
            ? { aiConsent: current.aiConsent, aiConsentProvider: current.aiConsentProvider, aiConsentAt: current.aiConsentAt }
            : { aiConsent: saved.aiConsent === false ? false : saved.aiConsent === true && provider ? true : null, aiConsentProvider: provider, aiConsentAt: savedAiAt }),
          ...(contentMeanwhile
            ? { contentConsent: current.contentConsent, contentConsentAt: current.contentConsentAt }
            : { contentConsent: savedContent, contentConsentAt: typeof saved.contentConsentAt === 'number' ? saved.contentConsentAt : null }),
          termsAgreedAt: current.termsAgreedAt ?? (typeof saved.termsAgreedAt === 'number' ? saved.termsAgreedAt : null),
          privacyNoticeSeen: Math.max(current.privacyNoticeSeen, typeof saved.privacyNoticeSeen === 'number' ? saved.privacyNoticeSeen : 0),
          ...(saved.messages ? { messages: stripSavedMemory(settlePending(saved.messages)) } : {}),
          // 예전 판(11-06 개편 직후)이 결과 사본에 남긴 기억을 지운다 — 기억은 채팅방의 기억에만 둔다
          ...(saved.analysisCache ? { analysisCache: stripCachedMemory(saved.analysisCache) } : {}),
          ...legacyDeletion,
          ...withdrawnMeanwhile,
          ...(prechecked ? { legacyServerRecords: true } : {}),
          // 연애 연습을 숨기기 전(10-29 이전 판)에 연습해 본 사람은 켠 채로 둔다
          practiceEnabled: typeof saved.practiceEnabled === 'boolean' ? saved.practiceEnabled : Object.keys(saved.practice ?? {}).length > 0,
          // 소개를 넣기 전부터 쓰던 사람은 소개를 다시 보지 않는다
          onboardingSeen: saved.onboardingSeen === true || current.onboardingSeen || Boolean(saved.user) || Object.keys(saved.crushes ?? {}).length > 0,
          // 센딧으로 바뀌기 전 판에는 없던 값 — 기존 이용자는 null 로 읽혀 업데이트 뒤 사용법을 한 번 본다
          // 센딧 전 판은 이 칸을 쓰지 않았다(센딧 판은 null 이라도 늘 쓴다) — 칸이 없는데 쓰던 흔적(소개·프로필·채팅방)이 있으면 센딧 전 이용자로 적어
          // 「새로워졌어요」 안내를 한 번 보여 준다. null 은 센딧 판에서 시작해 아직 안내를 못 본 사람 (lib/intro-paths entryRoute)
          guideSeen:
            typeof saved.guideSeen === 'string'
              ? saved.guideSeen
              : !('guideSeen' in saved) && (saved.onboardingSeen === true || Boolean(saved.user) || Object.keys(saved.crushes ?? {}).length > 0)
                ? GUIDE_BEFORE_SENDIT
                : current.guideSeen,
          saleOfferStartedAt: typeof saved.saleOfferStartedAt === 'number' ? saved.saleOfferStartedAt : current.saleOfferStartedAt,
          // 하루 한 번이던 판(1.6.4 까지)은 횟수를 적지 않았다 — 오늘 이미 봤으면 한 번 본 것으로 센다
          previewCount: typeof saved.previewCount === 'number' ? saved.previewCount : saved.previewDay ? 1 : 0,
          // 연습을 이미 켰거나 해 본 사람에게는 빨간 점을 띄우지 않는다
          practiceDotSeen: saved.practiceDotSeen === true || saved.practiceEnabled === true || Object.keys(saved.practice ?? {}).length > 0,
          // 실험 칸: 이미 정해졌으면 그대로, 실험 전부터 코칭을 써 본 기기는 넣지 않고(na), 아직 안 써 본 기기는 새로 나눈다
          introArm:
            saved.introArm === 'on' || saved.introArm === 'off' || saved.introArm === 'na'
              ? saved.introArm
              : (saved.usage?.total ?? 0) > 0
                ? 'na'
                : current.introArm,
          introStartedAt: typeof saved.introStartedAt === 'number' ? saved.introStartedAt : null,
          legacyDeletionChecked: true,
        };
      },
      onRehydrateStorage: () => (state) => state?.setHydrated(),
    },
  ),
);

/** 최근 코칭 맥락을 모델에 넘길 형태로 압축 */
/** 코칭 요청에 그대로 싣는 최근 턴 수 (서버 상한 8) */
/** 사용법 안내의 판 — 안내 내용을 크게 바꾸면 올린다. 저장된 값(guideSeen)과 다르면 기존 이용자에게 한 번 다시 보여 준다 */
export const GUIDE_VERSION = 'sendit-1.1';

export const HISTORY_TURNS = 8;
/** 그중 코치가 제안한 답장·읽어낸 포인트까지 싣는 최근 턴 수 (토큰을 아끼려고 최근 것만) */
const DETAILED_TURNS = 3;
/** 최근 턴보다 앞선 대화에서 사용자가 직접 쓴 말을 몇 개까지 싣는지 (서버 상한 12) */
const EARLIER_NOTES = 10;

interface ChatTurn {
  /** 요청에 실을 사용자 메모 (캡처 표시 포함) */
  note?: string;
  /** 사용자가 직접 쓴 글만 (「다른 답장 더 보기」 같은 자동 문구 제외) */
  typed?: string;
  analysis?: CoachAnalysis;
  selectedReplyIndex?: number;
}

/** 채팅방 메시지를 「사용자 → 코치」 턴으로 묶는다 (실패·대기 중 메시지는 뺀다) */
function chatTurns(messages: ChatMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const m of messages) {
    if (m.pending || m.error) continue;
    if (m.role === 'user') {
      const text = m.text?.trim() || undefined;
      const auto = Boolean(text?.startsWith('🔄'));
      // 캡처와 글을 같이 보냈으면 둘 다 남긴다 — 캡처는 다시 보내지 않으므로 「캡처를 올렸었다」는 사실이 맥락이다
      const note = m.imageUri ? (text ? `(대화 캡처 업로드) ${text}` : '(대화 캡처 업로드)') : text;
      turns.push({ note, typed: auto ? undefined : text });
    } else if (m.analysis) {
      const last = turns[turns.length - 1];
      if (last && !last.analysis) {
        last.analysis = m.analysis;
        last.selectedReplyIndex = m.selectedReplyIndex;
      } else {
        turns.push({ analysis: m.analysis, selectedReplyIndex: m.selectedReplyIndex });
      }
    }
  }
  return turns;
}

/** 글자(코드포인트) 단위로 자른다 — 이모지를 반으로 잘라 깨진 글자를 보내지 않게 */
const clip = (s: string, max: number) => {
  const chars = Array.from(s);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : s;
};

/**
 * 코칭 요청에 싣는 최근 대화 맥락 (오래된 순).
 * 최근 DETAILED_TURNS 턴은 코치가 제안한 답장과 읽어낸 포인트까지 싣는다 —
 * 사용자가 「2번 답장 더 짧게」처럼 앞 내용을 가리키거나 「다른 답장 더 보기」를 누를 때 AI 가 앞 답장을 알아야 한다
 */
export function buildHistory(messages: ChatMessage[], limit = HISTORY_TURNS): HistoryTurn[] {
  const turns = chatTurns(messages).slice(-limit);
  return turns.map((t, i) => {
    const turn: HistoryTurn = { userNote: t.note };
    if (!t.analysis) return turn;
    turn.coachSummary = t.analysis.summary;
    turn.chosenReply = t.selectedReplyIndex != null ? t.analysis.replies?.[t.selectedReplyIndex]?.text : undefined;
    if (i >= turns.length - DETAILED_TURNS) {
      const replies = (t.analysis.replies ?? []).map((r) => r.text?.trim()).filter((s): s is string => Boolean(s)).slice(0, 3);
      if (replies.length) turn.replies = replies.map((s) => clip(s, 200));
      const insights = (t.analysis.insights ?? []).map((s) => s?.trim()).filter((s): s is string => Boolean(s)).slice(0, 3);
      if (insights.length) turn.insights = insights.map((s) => clip(s, 160));
    }
    return turn;
  });
}

/**
 * 최근 맥락(buildHistory) 밖으로 밀려난 더 앞선 턴에서 사용자가 직접 쓴 말 (오래된 순).
 * 「이모지 빼 줘」「상대는 회사 선배야」처럼 앞에서 한 요청·정보를 대화가 길어져도 계속 지키게 한다
 */
export function buildEarlierNotes(messages: ChatMessage[], recent = HISTORY_TURNS, limit = EARLIER_NOTES): string[] {
  const turns = chatTurns(messages);
  return typedOf(turns.slice(0, Math.max(0, turns.length - recent)))
    .slice(-limit)
    .map((s) => clip(s, 160));
}

const typedOf = (turns: ChatTurn[]) => turns.map((t) => t.typed?.replace(/\s+/g, ' ')).filter((s): s is string => Boolean(s));

/** 이 캡처(지문)를 이 채팅방에서 이미 분석했는지 — 그 요청 바로 뒤 코치 답이 결과를 냈으면 이미 누적 온도에 반영된 캡처 */
export function analyzedCaptureBefore(messages: ChatMessage[], imageHash: string): boolean {
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'user' || m.imageHash !== imageHash) continue;
    const reply = messages.slice(i + 1).find((x) => x.role === 'coach');
    if (reply?.analysis) return true;
  }
  return false;
}

/** 「다른 답장 더 보기」가 보낸 자동 요청 메시지인지 */
export const isVariationRequest = (m: ChatMessage) => m.role === 'user' && (Boolean(m.variationOf) || Boolean(m.text?.trim().startsWith('🔄')));

/**
 * 코치 카드를 만든 요청 — 같은 턴의 사용자 메시지(「다른 답장」 자동 요청은 건너뛰고 그 앞의 실제 요청).
 * 「다른 버전 더 보기」가 이 요청의 캡처·글로 다시 묻는다
 */
export function turnRequestOf(messages: ChatMessage[], coachMessageId: string): ChatMessage | undefined {
  const idx = messages.findIndex((m) => m.id === coachMessageId);
  for (let i = idx - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user' || isVariationRequest(m)) continue;
    if (m.imageUri || m.text?.trim()) return m;
  }
  return undefined;
}

/** 실패한 「다른 답장」 요청이 바꾸려던 코치 카드 (예전 메시지처럼 id 가 없으면 그 앞의 마지막 결과 카드) */
export function variationTargetOf(messages: ChatMessage[], request: ChatMessage): ChatMessage | undefined {
  if (request.variationOf) return messages.find((m) => m.id === request.variationOf && m.analysis);
  const idx = messages.findIndex((m) => m.id === request.id);
  for (let i = idx - 1; i >= 0; i--) if (messages[i].role === 'coach' && messages[i].analysis) return messages[i];
  return undefined;
}

/**
 * 이 채팅방에서 사용자가 마지막으로 직접 요청한 시각 — 글이든 캡처든 (「다른 답장 더 보기」 자동 요청은 빼고, 없으면 null).
 * 저장된 코칭 결과는 이보다 나중에 만든 것만 다시 쓴다 — 그 사이 「이모지 빼 줘」 같은 새 요청이나 새 캡처가 있었다면 그걸 기억해서 다시 답해야 하므로
 */
export function lastRequestAt(messages: ChatMessage[]): number | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user' || m.pending || m.error || isVariationRequest(m)) continue;
    if (m.text?.trim() || m.imageUri) return m.createdAt;
  }
  return null;
}

/** 상대 분석 보고서용 코칭 기록 (최근 15개, 오래된 순) */
export function buildReportSessions(messages: ChatMessage[], limit = 15) {
  const sessions: { at: number; note?: string; summary: string; insights: string[]; temperature: Temperature; chosenReply?: string }[] = [];
  let lastNote: string | undefined;
  for (const m of messages) {
    if (m.role === 'user') {
      lastNote = m.text?.startsWith('🔄') ? lastNote : m.text?.trim() || (m.imageUri ? '(대화 캡처)' : undefined);
      continue;
    }
    if (!m.analysis) continue;
    sessions.push({
      at: m.createdAt,
      note: lastNote?.slice(0, 400),
      summary: m.analysis.summary.slice(0, 600),
      insights: m.analysis.insights.slice(0, 5).map((s) => s.slice(0, 200)),
      temperature: m.analysis.temperature,
      chosenReply: m.selectedReplyIndex != null ? m.analysis.replies[m.selectedReplyIndex]?.text?.slice(0, 300) : undefined,
    });
  }
  return sessions.slice(-limit);
}

/**
 * 마지막 보고서 뒤로 새 코칭 기록이 생겼는지 — 없으면 「다시 분석하기」를 막는다 (같은 기록으로 다시 부르면 비슷한 보고서에 1회만 쓰인다).
 * 분석 개수가 늘었거나, 채팅을 지운 뒤 다시 쌓은 경우처럼 보고서보다 늦게 생긴 분석이 있으면 새 기록으로 본다. 보고서가 없으면 언제나 true
 */
export function hasNewSessionsSince(report: { at: number; basedOn: number } | undefined, messages: ChatMessage[]): boolean {
  if (!report) return true;
  const analyzed = messages.filter((m) => m.analysis);
  return analyzed.length > report.basedOn || analyzed.some((m) => m.createdAt > report.at);
}

/**
 * 보고서 요청에 넣는 상대·내 프로필의 지문 (관계 단계·목표·MBTI·메모·호칭·말투·내 프로필·KKTI 등 보내는 그대로).
 * 누적 온도는 뺀다 — 온도는 새 코칭 기록과 함께만 바뀌어서 hasNewSessionsSince 가 따로 본다
 */
export function reportProfileKey(profile: { crush: CoachRequest['crush']; user: CoachRequest['user'] }): string {
  // 기억도 뺀다 — 기억은 새 코칭과 함께 바뀌고(그때는 새 기록으로 열린다), 지운 것만으로 같은 보고서를 다시 부르지 않게
  return quickHash(JSON.stringify({ crush: { ...profile.crush, heat: undefined, memory: undefined }, user: profile.user }));
}

/**
 * 코칭 결과의 기억(returned)을 저장해도 되는지 보고, 저장할 목록을 돌려준다. 바꿀 게 없으면 null.
 * - 예전 서버(memory 없음)·빈 목록은 지금 기억을 그대로 둔다 — 모델이 빠뜨렸다고 쌓인 기억을 지우지 않는다(지우는 건 사용자만)
 * - 요청을 보낸 뒤 사용자가 기억을 지웠으면(sent 와 지금이 다름) 이번 결과로 덮지 않는다 — 지운 줄이 되살아나지 않게.
 *   이번 대화는 다음 요청의 최근 맥락에 있으니 그때 다시 기억된다
 * - 사용자가 지운 줄(forgotten)과 같은 줄은 모델이 다시 적어 와도 걸러 낸다
 */
export function memoryAfterResult(
  sent: readonly string[] | undefined,
  current: readonly string[] | undefined,
  returned: readonly string[] | undefined,
  forgotten: readonly string[] = [],
): string[] | null {
  if (!returned) return null;
  const gone = new Set(forgotten.map(memoryKey));
  const next = cleanMemory(returned).filter((f) => !gone.has(memoryKey(f)));
  if (!next.length) return null;
  const same = (a: readonly string[] = [], b: readonly string[] = []) => a.length === b.length && a.every((v, i) => v === b[i]);
  if (!same(sent, current)) return null;
  return same(next, current) ? null : next;
}

/**
 * 보고서를 (다시) 만들 수 있는 까닭 — 같은 기록·같은 프로필로 다시 부르면 비슷한 보고서에 1회만 쓰이므로 바뀐 게 없으면 null 로 막는다.
 * first: 아직 보고서가 없음 · sessions: 새 코칭 기록이 생김 · profile: 상대·내 프로필이 바뀜 ·
 * unknown: 지문이 없는 예전 보고서 (프로필이 바뀌었는지 알 수 없어 열어 둔다)
 */
export type ReportRefresh = 'first' | 'sessions' | 'profile' | 'unknown' | null;

export function reportRefresh(report: Crush['report'], messages: ChatMessage[], profileKey: string): ReportRefresh {
  if (!report) return 'first';
  if (hasNewSessionsSince(report, messages)) return 'sessions';
  if (!report.profileKey) return 'unknown';
  return report.profileKey === profileKey ? null : 'profile';
}

/** 채팅방 목록 정렬 (최근 활동순). 셀렉터 안에서 새 배열을 만들면 무한 렌더가 나므로 useMemo 로 감싸 사용 */
export const sortCrushes = (crushes: Record<string, Crush>): Crush[] =>
  Object.values(crushes).sort((a, b) => (b.lastMessageAt ?? b.updatedAt) - (a.lastMessageAt ?? a.updatedAt));

export const defaultTone = (s: AppState): Tone => s.user?.defaultTone ?? 'natural';

/** 빠른 문자열 해시 (djb2). 캐시 키 용도라 암호학적 강도는 필요 없음 */
export function quickHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return h.toString(36) + input.length.toString(36);
}

export function analysisCacheKey(parts: { crushId: string; tone: string; text: string; imageBase64?: string; variation?: boolean; emoji?: string; toneChosen?: boolean; emojiChosen?: boolean }): string {
  return quickHash([parts.crushId, parts.tone, parts.text.trim(), parts.imageBase64 ?? '', parts.variation ? 'v' : '', parts.emoji ?? '', ...(parts.toneChosen ? ['tone-chosen'] : []), ...(parts.emojiChosen ? ['emoji-chosen'] : [])].join('\u0001'));
}

/** 속마음 풀이 재사용 키 — AI 에 보내는 것(상황 글·대상 성별·묻는 사람의 성별·나이·MBTI)이 같으면 같은 키 */
export function mindCacheKey(parts: { situation: string; perspective: string; user?: { gender: string; age?: number; mbti?: string } }): string {
  return quickHash(['mind', parts.situation.trim(), parts.perspective, parts.user?.gender ?? '', parts.user?.age ?? '', parts.user?.mbti ?? ''].join('\u0001'));
}
