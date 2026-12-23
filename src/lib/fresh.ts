import { L } from '@/lib/i18n';
import type { Crush, UserProfile } from '@/lib/types';

/**
 * 아무것도 묻지 않고 시작할 때의 빈 프로필·빈 상대.
 * 모르는 것은 모른다고 둔다 — 예전 기본값(상대 「여성」·이모지 「넣기」)이 고른 것처럼 AI 에 전해져 답이 어긋났다 (2026-12-23 진단)
 */
export const freshUser = (now = Date.now()): UserProfile => ({ name: '', gender: 'other', style: [], defaultTone: 'natural', emoji: 'auto', createdAt: now });

export const freshCrush = (): Omit<Crush, 'id' | 'createdAt' | 'updatedAt'> => ({ name: L('상대', 'Them'), gender: 'other', relationship: 'talking', style: [], notes: '' });
