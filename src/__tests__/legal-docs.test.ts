/**
 * 처리방침·약관의 날짜 — 한국어판과 영어판, 맨 위 시행일과 「방침의 변경」 첫 줄이 같은 날인지.
 * 출시하는 날에 맞춰 고칠 때 한 군데만 바뀌어 두 말이 어긋나지 않게 한다.
 */
import fs from 'node:fs';
import path from 'node:path';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 문서에서 mark 다음에 처음 나오는 날짜 → 「2026-12-24」 */
function dateAfter(file: string, mark: string): string {
  const html = fs.readFileSync(path.join(__dirname, '../../site', file), 'utf8');
  const from = html.indexOf(mark);
  expect(from).toBeGreaterThan(-1);
  const rest = html.slice(from + mark.length);
  const ko = /(\d{4})년 (\d{1,2})월 (\d{1,2})일/.exec(rest);
  const en = new RegExp(`(${MONTHS.join('|')}) (\\d{1,2}), (\\d{4})`).exec(rest);
  const [y, m, d] = ko ? ko.slice(1).map(Number) : [Number(en?.[3]), MONTHS.indexOf(en?.[1] ?? '') + 1, Number(en?.[2])];
  return [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
}

it('처리방침 — 맨 위 시행일과 바뀐 점 첫 줄, 한국어판과 영어판이 같은 날', () => {
  const day = dateAfter('privacy.html', '시행일: ');
  expect(day).toMatch(/^20\d\d-\d\d-\d\d$/);
  expect(dateAfter('privacy.html', '<h2>17. 방침의 변경</h2>')).toBe(day);
  expect(dateAfter('en/privacy.html', 'Effective date: ')).toBe(day);
  expect(dateAfter('en/privacy.html', '<h2>17. Changes to This Policy</h2>')).toBe(day);
});

it('약관 — 최근 개정일이 한국어판과 영어판에서 같은 날', () => {
  expect(dateAfter('en/terms.html', 'Last revised: ')).toBe(dateAfter('terms.html', '최근 개정: '));
});
