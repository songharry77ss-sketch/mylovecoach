/**
 * plugins/with-ios-scene-lifecycle.js — iOS 27 「켜자마자 튕김」 고침.
 * SDK 57 템플릿 AppDelegate 를 장면(UIScene) 방식으로 바꾸는지, 두 번 돌려도 같은지,
 * 모양이 다르면 조용히 넘어가지 않고 빌드를 멈추는지 본다.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../plugins/with-ios-scene-lifecycle');
const appJson = require('../../app.json');

const adopt: (src: string) => string = plugin.adoptSceneLifecycleInAppDelegate;

// expo-template-bare-minimum@57 의 ios/HelloWorld/AppDelegate.swift (앞부분)
const SDK57_APP_DELEGATE = `internal import Expo
import React
import ReactAppDependencyProvider

@main
class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  // Linking API
  public override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)
  }
}
`;

describe('iOS 장면 생명 주기 플러그인', () => {
  it('app.json 플러그인 목록에 들어 있다', () => {
    expect(appJson.expo.plugins).toContain('./plugins/with-ios-scene-lifecycle');
  });

  it('AppDelegate 가 팩토리를 넘겨주고, 창 만들기·React Native 시작은 지운다', () => {
    const out = adopt(SDK57_APP_DELEGATE);
    expect(out).toContain('class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {');
    expect(out).not.toContain('UIWindow(frame: UIScreen.main.bounds)');
    expect(out).not.toContain('startReactNative');
    expect(out).not.toMatch(/#if os\(iOS\) \|\| os\(tvOS\)/);
    // 팩토리는 그대로 만들고, 링크 처리와 super 호출은 남는다
    expect(out).toContain('reactNativeFactory = factory');
    expect(out).toContain('return super.application(application, didFinishLaunchingWithOptions: launchOptions)');
    expect(out).toContain('RCTLinkingManager.application(app, open: url, options: options)');
  });

  it('두 번 돌려도 같다', () => {
    const once = adopt(SDK57_APP_DELEGATE);
    expect(adopt(once)).toBe(once);
  });

  it('모양이 다르면 조용히 넘어가지 않고 멈춘다', () => {
    const changed = SDK57_APP_DELEGATE.replace('window = UIWindow(frame: UIScreen.main.bounds)', 'window = makeWindow()');
    expect(() => adopt(changed)).toThrow(/iOS 27/);
  });

  it('Info.plist 장면 설정은 SceneDelegate 하나', () => {
    const roles = plugin.SCENE_MANIFEST.UISceneConfigurations.UIWindowSceneSessionRoleApplication;
    expect(plugin.SCENE_MANIFEST.UIApplicationSupportsMultipleScenes).toBe(false);
    expect(roles).toHaveLength(1);
    expect(roles[0].UISceneDelegateClassName).toBe('$(PRODUCT_MODULE_NAME).SceneDelegate');
  });
});
