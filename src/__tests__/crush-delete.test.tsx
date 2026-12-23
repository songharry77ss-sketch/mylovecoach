/** 채팅방 지우기 — 열어 본 속마음 결과서는 이 기기에만 있어 함께 사라진다. 지우기 전에 그렇다고 알린다 */
import { act } from 'react';
import { Alert } from 'react-native';
import { create, type ReactTestRenderer } from 'react-test-renderer';

import EditCrush from '@/app/crush/[id]/edit';
import type { Crush } from '@/lib/types';
import { useAppStore } from '@/store/app-store';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ dismissTo: jest.fn() }), useLocalSearchParams: () => ({ id: 'c1' }), Stack: { Screen: () => null } }));
jest.mock('@/components/crush/crush-form', () => ({ CrushForm: () => null }));
jest.mock('@/components/coach/memory-sheet', () => ({ MemorySheet: () => null }));
jest.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }));
jest.mock('@/components/ui/list-group', () => ({ ListGroup: ({ children }: { children: unknown }) => children }));
jest.mock('@/components/ui/list-row', () => ({ ListRow: () => null }));
jest.mock('@/components/ui/screen', () => ({ Screen: ({ children }: { children: unknown }) => children }));
jest.mock('@/components/ui/toast', () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock('@/lib/images', () => ({ deleteImageQuietly: jest.fn() }));

const CRUSH: Crush = { id: 'c1', name: '지훈', gender: 'male', relationship: 'talking', style: [], notes: '', createdAt: 1, updatedAt: 1 };
const deep = (opened: boolean) => ({ data: { refusal: false } as never, at: 1, basedOn: 1, opened });

let renderer: ReactTestRenderer | undefined;
/** 「채팅방 삭제」를 눌렀을 때 묻는 말 */
function questionFor(crush: Partial<Crush>): string {
  useAppStore.setState({ crushes: { c1: { ...CRUSH, ...crush } }, messages: { c1: [] } });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  act(() => {
    renderer = create(<EditCrush />);
  });
  const row = renderer!.root.find((n) => n.props.title === '채팅방 삭제' && typeof n.props.onPress === 'function');
  act(() => row.props.onPress());
  return String(alert.mock.calls[0][1]);
}
afterEach(() => {
  act(() => renderer?.unmount());
  jest.restoreAllMocks();
});

it.each<[string, Partial<Crush>, boolean]>([
  ['열어 본 결과서', { deep: deep(true) }, true],
  ['지난 결과서만 열어 봄', { deep: deep(false), deepPast: [deep(true)] }, true],
  ['잠긴 채로 둔 결과서', { deep: deep(false) }, false],
  ['결과서 없음', {}, false],
])('%s', (_name, crush, warned) => {
  const question = questionFor(crush);
  expect(question).toContain('지훈 채팅방과 모든 캡처를 삭제할까요?');
  expect(question).toContain('되돌릴 수 없어요.');
  expect(question.includes('열어 본 속마음 결과서도 함께 지워져요.')).toBe(warned);
});
