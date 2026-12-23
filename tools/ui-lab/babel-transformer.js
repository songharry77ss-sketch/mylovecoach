/** Expo 의 Babel 변환에 기기 모양 흉내(native-look.js)만 더한다 — 화면 실험실 빌드 전용 (metro.config.js) */
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');

const expo = require('@expo/metro-config/babel-transformer');

const nativeLook = require('./native-look');

module.exports = {
  transform: (args) => expo.transform({ ...args, plugins: [...(args.plugins ?? []), nativeLook] }),
  // 흉내 규칙이 바뀌면 저장해 둔 변환 결과를 다시 쓰지 않는다
  getCacheKey: (options) => `${expo.getCacheKey(options)}$${createHash('sha1').update(readFileSync(require.resolve('./native-look'))).digest('hex')}`,
};
