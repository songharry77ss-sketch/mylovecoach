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

test('대화방의 「웹이면 답장을 가린다」와 글자의 「웹이면 낱말을 끊지 않는다」 갈래도 앱처럼 지나간다', () => {
  for (const file of ['src/app/crush/[id]/index.tsx', 'src/components/ui/app-text.tsx']) assert.doesNotMatch(look(file), /Platform\.OS/, file);
});

test('웹 그림을 맞추는 「웹이면」 갈래는 그대로 둔다', () => {
  for (const file of ['src/components/ui/switch.tsx', 'src/components/coach/composer.tsx', 'src/components/coach/reply-cards.tsx']) {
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

test('가는 선은 휴대폰 굵기로', () => {
  const code = look('src/components/ui/list-group.tsx');
  assert.match(code, /height: 0\.34/);
  assert.doesNotMatch(code, /hairlineWidth/);
});

test('Apple 로그인과 아이폰 유리는 그린 것으로 끼운다', () => {
  assert.match(look('src/components/auth/signup-card.tsx'), /from "@\/lab\/apple-sign-in"/);
  assert.match(look('src/components/ui/glass-surface.tsx'), /require\("@\/lab\/glass"\)/);
});

test('화면을 쌓는 파일은 실험실 머리말을 쓴다 (expo-router 가 바뀌면 여기서 걸린다)', () => {
  const code = look('node_modules/expo-router/build/react-navigation/native-stack/views/NativeStackView.js');
  assert.match(code, /jsx\)\(require\("(\.\.\/)+src\/lab\/native-header"\)\.Header, \{/);
  assert.doesNotMatch(code, /elements_1\.Header,/);
});
