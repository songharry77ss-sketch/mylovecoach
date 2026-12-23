/**
 * 화면 실험실(docs/UI_LAB.md) — 장면이 앱과 어긋나지 않는지, 실험실 코드가 보통 빌드로 새지 않는지.
 * 실제 번들에 들어가지 않는지는 ui-shots.yml 이 보통 웹 빌드를 만들어 확인한다.
 */
import fs from 'node:fs';
import path from 'node:path';

import { BASE, IOS_CARDS, SCENARIOS } from '@/lab/scenarios';
import { GUIDE_VERSION, PRIVACY_NOTICE_VERSION } from '@/store/app-store';

const SRC = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8');

/** src 아래 파일들 (POSIX 상대 경로) */
const filesIn = (dir: string): string[] =>
  fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(path.posix.join(dir, e.name)) : [path.posix.join(dir, e.name)]));

describe('화면 실험실', () => {
  it('장면 이름은 하나씩이고 주소·파일 이름으로 쓸 수 있다', () => {
    const names = SCENARIOS.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    names.forEach((name) => expect(name).toMatch(/^[a-z0-9-]+$/));
  });

  it('장면이 여는 화면이 앱에 있다', () => {
    const screens = filesIn('app')
      .filter((f) => f.endsWith('.tsx') && !/_layout|\+/.test(f))
      .map((f) => new RegExp(`^${f.replace(/^app|\.tsx$|\/index(?=\.tsx$)|\/\([^)]+\)/g, '').replace(/\[\w+\]/g, '[^/]+') || '/'}$`));
    SCENARIOS.forEach((s) => expect([s.route, screens.some((re) => re.test(s.route.split('?')[0]))]).toEqual([s.route, true]));
  });

  it('기본 기기는 지금 판의 안내를 모두 본 것이다 — 장면 앞에 안내가 끼어들지 않게', () => {
    expect(BASE.guideSeen).toBe(GUIDE_VERSION);
    expect(BASE.privacyNoticeSeen).toBeGreaterThanOrEqual(PRIVACY_NOTICE_VERSION);
  });

  it('아이폰 카드 화면 목록이 루트 레이아웃과 같다', () => {
    const cards = [...read('app/_layout.tsx').matchAll(/name="([^"]+)" options=\{\{[^\n]*presentation: 'modal'/g)].map((m) => m[1]);
    expect([...IOS_CARDS].sort()).toEqual(cards.sort());
  });

  it('실험실 코드는 스위치를 켠 빌드에서만 불러온다', () => {
    const uses = filesIn('.')
      .filter((f) => /\.tsx?$/.test(f) && !/^(lab|__tests__)\//.test(f))
      .flatMap((f) => read(f).split(/\r?\n/).filter((line) => /['"](@|\.\.?)\/([\w./]*\/)?lab\//.test(line)).map((line) => `${f}: ${line.trim()}`));
    expect(uses).toEqual([
      "app/_layout.tsx: import '@/lab/boot';",
      "lib/billing/iap.web.ts: const lab = process.env.EXPO_PUBLIC_UI_LAB === '1' ? (require('@/lab/store') as typeof import('@/lab/store')) : null;",
    ]);
    expect(read('lab/boot.ts')).not.toMatch(/import|require/);
    expect(read('lab/boot.web.ts')).toMatch(/if \(process\.env\.EXPO_PUBLIC_UI_LAB === '1'\) \{\s*(\/\/[^\n]*\s*)?require\('@\/lab\/start'\);\s*\}/);
  });
});
