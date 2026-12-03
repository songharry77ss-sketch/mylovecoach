/**
 * iOS 27 「켜자마자 튕김」 고침 (2026-12-03).
 *
 * iOS 27 SDK(Xcode 27)로 빌드한 앱은 장면(UIScene) 생명 주기를 쓰지 않으면 iOS 27 기기에서 실행 직후
 * UIKit 이 일부러 앱을 멈춘다(_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption → EXC_BREAKPOINT).
 * 11-27 에 빌드를 Xcode 27 로 옮긴(PR #119) 뒤 나온 아이폰 빌드가 iOS 27 에서 모두 이렇게 튕겼다
 * (tools/ios-launch-check.sh 로 시뮬레이터 iOS 27.0·27.1·27.2 에서 실행할 때마다 1~6초 만에 죽는 것을 확인).
 *
 * Expo SDK 57 의 prebuild 템플릿은 아직 옛 방식(AppDelegate 가 창을 만듦)이라, SDK 58 템플릿과 같게 바꾼다.
 * expo 57.0.23 에는 필요한 부품(ExpoAppSceneDelegate·ExpoReactNativeFactoryProvider)이 이미 들어 있다.
 *  1) Info.plist 에 UIApplicationSceneManifest — 장면 대리자 SceneDelegate 를 쓴다고 알림
 *  2) SceneDelegate.swift 추가 — ExpoAppSceneDelegate 를 물려받아 창을 만들고 React Native 를 띄움
 *  3) AppDelegate — ExpoReactNativeFactoryProvider 를 따르게 하고, 창 만들기·React Native 시작은 지운다
 * SDK 58 로 올리면 템플릿이 같은 일을 하므로 이 플러그인은 아무것도 바꾸지 않는다(이미 적용됨으로 보고 건너뜀).
 */
const { IOSConfig, withAppDelegate, withInfoPlist } = require('expo/config-plugins');

const SCENE_DELEGATE_SWIFT = `internal import Expo

// iOS 27 SDK 는 장면(UIScene) 생명 주기를 요구한다 — 창을 만들고 React Native 를 띄우는 일은
// ExpoAppSceneDelegate 가 한다 (plugins/with-ios-scene-lifecycle.js 가 만든 파일).
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  // Extension point for config plugins.
}
`;

const SCENE_MANIFEST = {
  UIApplicationSupportsMultipleScenes: false,
  UISceneConfigurations: {
    UIWindowSceneSessionRoleApplication: [
      {
        UISceneConfigurationName: 'Default Configuration',
        UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
      },
    ],
  },
};

// SDK 57 템플릿 AppDelegate 의 창 만들기 + React Native 시작 블록
const START_IN_APP_DELEGATE =
  /\n[ \t]*#if os\(iOS\) \|\| os\(tvOS\)[ \t]*\n[ \t]*window = UIWindow\(frame: UIScreen\.main\.bounds\)[ \t]*\n[ \t]*factory\.startReactNative\([\s\S]*?\)[ \t]*\n[ \t]*#endif[ \t]*\n/;

/** AppDelegate.swift 를 장면 방식으로 바꾼다. 이미 바뀌었으면 그대로 돌려준다. 모양이 예상과 다르면 빌드를 멈춘다. */
function adoptSceneLifecycleInAppDelegate(src) {
  if (/ExpoReactNativeFactoryProvider/.test(src)) return src;
  const decl = /class AppDelegate: ExpoAppDelegate \{/;
  if (!decl.test(src) || !START_IN_APP_DELEGATE.test(src)) {
    throw new Error(
      '[with-ios-scene-lifecycle] AppDelegate.swift 모양이 SDK 57 템플릿과 달라 장면 방식으로 바꾸지 못했습니다. ' +
        '이대로 빌드하면 iOS 27 에서 켜자마자 튕깁니다 — 플러그인을 새 템플릿에 맞게 고치세요.',
    );
  }
  return src
    .replace(decl, 'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {')
    .replace(
      START_IN_APP_DELEGATE,
      '\n    // 창 만들기와 React Native 시작은 SceneDelegate(ExpoAppSceneDelegate)가 한다 — iOS 27 SDK 의 장면 생명 주기.\n\n',
    );
}

function withIosSceneLifecycle(config) {
  config = withInfoPlist(config, (c) => {
    c.modResults.UIApplicationSceneManifest = SCENE_MANIFEST;
    return c;
  });
  config = withAppDelegate(config, (c) => {
    if (c.modResults.language !== 'swift') {
      throw new Error('[with-ios-scene-lifecycle] Swift AppDelegate 만 지원합니다.');
    }
    c.modResults.contents = adoptSceneLifecycleInAppDelegate(c.modResults.contents);
    return c;
  });
  config = IOSConfig.XcodeProjectFile.withBuildSourceFile(config, {
    filePath: 'SceneDelegate.swift',
    contents: SCENE_DELEGATE_SWIFT,
    overwrite: true,
  });
  return config;
}

module.exports = withIosSceneLifecycle;
module.exports.adoptSceneLifecycleInAppDelegate = adoptSceneLifecycleInAppDelegate;
module.exports.SCENE_MANIFEST = SCENE_MANIFEST;
