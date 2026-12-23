/** 화면 실험실 웹 빌드 전용 Metro 설정 — EXPO_OVERRIDE_METRO_CONFIG 로 줄 때만 쓰인다. 보통 빌드는 Expo 기본 설정 그대로다 (docs/UI_LAB.md) */
module.exports = { transformer: { babelTransformerPath: require.resolve('./babel-transformer.js') } };
