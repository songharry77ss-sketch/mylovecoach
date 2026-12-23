/**
 * 화면 실험실 전용 Babel 플러그인 — 웹으로 그린 화면을 아이폰·안드로이드 앱 모양으로 맞춘다 (docs/UI_LAB.md).
 *
 * 웹 빌드는 Platform.OS 를 'web' 으로 박아 넣는다. 그대로 찍으면 스토어 이름·Apple 로그인·쿠폰 줄·탭 바 높이·가린 답장이
 * 실제 앱과 달라진다. 그래서 화면 코드의 Platform.OS 를 주소의 os= 값(ios·android)으로 바꾼다.
 * 앱의 원본 파일은 고치지 않는다. 보통 빌드는 이 파일을 읽지 않는다 (metro.config.js 를 EXPO_OVERRIDE_METRO_CONFIG 로 줄 때만).
 */
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

/** 앱 모양을 따를 파일 — 화면·부품과, 화면에 무엇이 보일지 정하는 모듈 둘. 빼 둔 넷은 웹에 없는 기능(뒤로 가기 단추 등)을 부르거나, 위 여백을 촬영 도구가 따로 맞춘다 */
const LOOK = /^src\/(app\/(?!_layout\.|auth\/|kkti\/)|components\/(?!ui\/screen\.|fx\/intro-splash\.)|lib\/billing\/coupon\.ts$|lib\/auth\.ts$|lab\/start\.ts$)/;
/**
 * 「웹이면」 갈래까지 앱 쪽으로 보낼 파일 — 웹에서만 답장을 가리거나(대화방) 줄을 더 보여 주거나(계정) 낱말을 끊지 않는다(글자 부품. 기기마다 다른 줄바꿈은 src/lab/start.ts 가 정한다).
 * 다른 파일의 「웹이면」은 웹 그림을 맞추는 코드라 그대로 둔다
 */
const NOT_WEB = /^src\/(app\/crush\/\[id\]\/index|app\/settings\/account|components\/ui\/app-text)\.tsx$/;
/** expo-router 가 웹에서 화면을 쌓는 파일 — 앱의 머리말은 시스템이 그려서 높이·단추·제목 자리가 다르다. 실험실 머리말을 끼운다 */
const STACK = /\/expo-router\/build\/react-navigation\/native-stack\/views\/NativeStackView\.js$/;
const LAB_HEADER = path.join(ROOT, 'src/lab/native-header');

/** 웹에 없는 부품을 같은 모양으로 그린 것으로 바꾼다 */
const STAND_INS = { 'expo-apple-authentication': '@/lab/apple-sign-in', 'expo-glass-effect': '@/lab/glass' };

/** 가는 선(StyleSheet.hairlineWidth)은 3배 화면에서 1/3 이다. 웹은 1 로 박아 두어 세 배 굵다 — 딱 1/3 이면 자리에 따라 사라져서 조금 크게 */
const HAIRLINE = 0.34;

/** 지금 흉내 내는 기기 — 화면 주소가 바뀌기 전에 처음 읽는 모듈이 정해 둔다 */
const OS = "(globalThis.__UI_LAB_OS__ ||= new URLSearchParams(location.search).get('os') || 'web')";

module.exports = ({ template, types: t }) => {
  const os = template.expression(OS, { placeholderPattern: false });
  /** Platform 이거나 (이미 바뀐 코드의) react_native_1.Platform */
  const isPlatform = (node) => t.isIdentifier(node, { name: 'Platform' }) || t.isIdentifier(node.property, { name: 'Platform' });
  const isMember = (node, name) => !node.computed && t.isIdentifier(node.property, { name });

  /** 아이폰 창 덮개(FullWindowOverlay)로 가르는 자리 — 웹에는 덮개가 없어 시트가 접힌다. 웹·안드로이드처럼 Modal 로 띄운다 (모양은 같다) */
  const opensOverlay = (node, code) => {
    const branch = node.findParent((p) => p.isIfStatement());
    return Boolean(branch) && code.slice(branch.node.start, branch.node.end).includes('FullWindowOverlay');
  };

  return {
    name: 'ui-lab-native-look',
    visitor: {
      // 다른 플러그인이 Platform.OS 를 'web' 으로 박아 넣기 전에 파일 전체를 먼저 훑는다
      Program(program, { filename, file }) {
        const at = path.resolve(ROOT, filename);
        const name = path.relative(ROOT, at).split(path.sep).join('/');
        if (STACK.test(name)) {
          const header = t.stringLiteral(path.relative(path.dirname(at), LAB_HEADER).split(path.sep).join('/'));
          program.traverse({
            MemberExpression({ node }) {
              if (isMember(node, 'Header') && t.isIdentifier(node.object, { name: 'elements_1' })) node.object = t.callExpression(t.identifier('require'), [header]);
            },
          });
        }
        if (!LOOK.test(name)) return;
        program.traverse({
          ImportDeclaration({ node }) {
            if (STAND_INS[node.source.value]) node.source = t.stringLiteral(STAND_INS[node.source.value]);
          },
          CallExpression({ node }) {
            const [from] = node.arguments;
            if (t.isIdentifier(node.callee, { name: 'require' }) && STAND_INS[from?.value]) node.arguments = [t.stringLiteral(STAND_INS[from.value])];
          },
          MemberExpression(member) {
            const { node, parent } = member;
            if (isMember(node, 'OS') && isPlatform(node.object)) {
              const compared = t.isBinaryExpression(parent) && [parent.left, parent.right].some((side) => t.isStringLiteral(side, { value: 'web' }));
              if ((compared && !NOT_WEB.test(name)) || opensOverlay(member, file.code)) return;
              member.replaceWith(os());
            } else if (isMember(node, 'hairlineWidth')) member.replaceWith(t.numericLiteral(HAIRLINE));
          },
        });
      },
    },
  };
};
