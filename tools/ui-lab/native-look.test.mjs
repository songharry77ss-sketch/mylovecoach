// 기기 모양 흉내(native-look.js)가 진짜 화면 파일에서 바꿀 곳만 바꾸는지 — node --test tools/ui-lab/native-look.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { transformSync } = require('@babel/core');
const plugin = require('./native-look');

const look = (file) =>
  transformSync(readFileSync(path.join(ROOT, file), 'utf8'), {
    filename: path.join(ROOT, file),
    babelrc: false,
    configFile: false,
    plugins: [plugin],
    parserOpts: { plugins: ['typescript', 'jsx'] },
  }).code;
const lab = /__UI_LAB_OS__/;

test('결제 화면·특가 팝업의 스토어 이름은 흉내 내는 기기를 따른다', () => {
  for (const file of ['src/app/paywall.tsx', 'src/app/sale.tsx']) {
    const code = look(file);
    assert.match(code, lab);
    assert.doesNotMatch(code, /Platform\.OS === '(ios|android)'/);
  }
});

test('대화방은 「웹이면 답장을 가린다」 갈래도 앱처럼 지나간다', () => {
  assert.doesNotMatch(look('src/app/crush/[id]/index.tsx'), /Platform\.OS/);
});

test('웹 그림을 맞추는 「웹이면」 갈래는 그대로 둔다', () => {
  for (const file of ['src/components/ui/app-text.tsx', 'src/components/ui/switch.tsx', 'src/components/coach/composer.tsx', 'src/components/coach/analysis-card.tsx']) {
    assert.match(look(file), /Platform\.OS === 'web'/, file);
  }
});

test('아이폰 창 덮개로 가르는 시트는 그대로 Modal 로 뜬다 (스토어 이름은 바뀐다)', () => {
  assert.match(look('src/components/coach/ai-consent-sheet.tsx'), /Platform\.OS === 'ios'/);
  const update = look('src/components/ui/app-update-sheet.tsx');
  assert.match(update, /Platform\.OS === 'ios'/);
  assert.match(update, lab);
});

test('화면 틀·루트 레이아웃·저장·언어 모듈은 웹 그대로', () => {
  for (const file of ['src/components/ui/screen.tsx', 'src/app/_layout.tsx', 'src/lib/config.ts', 'src/lib/i18n.ts', 'src/lib/images.ts']) assert.doesNotMatch(look(file), lab, file);
});

test('Apple 로그인은 그린 버튼으로 끼운다', () => {
  assert.match(look('src/components/auth/signup-card.tsx'), /from "@\/lab\/apple-sign-in"/);
});

test('웹 머리말은 앱 머리말의 높이·제목 자리를 따른다 (expo-router 가 바뀌면 여기서 걸린다)', () => {
  const header = 'node_modules/expo-router/build/react-navigation/elements/Header';
  assert.match(look(`${header}/Header.js`), lab);
  assert.doesNotMatch(look(`${header}/Header.js`), /EXPO_OS/);
  assert.match(look(`${header}/Header.js`), /marginEnd: insets\.right \+ 16/);
  assert.match(look(`${header}/Header.js`), /minWidth: "max-content"/);
  assert.match(look(`${header}/HeaderBackButton.js`), /in map \? map\[os\] : map\.default/);
  assert.match(look(`${header}/getDefaultHeaderHeight.js`), /headerHeight = 56;\s*\}\s*return headerHeight/);
});
