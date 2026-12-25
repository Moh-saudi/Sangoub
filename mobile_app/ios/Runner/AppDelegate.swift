import Flutter
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  /// The firebase_messaging plugin, once it is registered.
  private(set) var messagingPlugin: NSObject?
  private var sceneConnected = false
  private var launchNotification: [AnyHashable: Any]?
  private(set) var messagingStarted = false

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = self as? UNUserNotificationCenterDelegate
    // Ask for the APNs token early; without it there is no FCM token.
    application.registerForRemoteNotifications()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    messagingPlugin = engineBridge.pluginRegistry.valuePublished(
      byPlugin: "FLTFirebaseMessagingPlugin")
    startMessaging()
  }

  /// Called by the scene with the notification that opened the app, if any.
  func sceneDidConnect(notification: [AnyHashable: Any]?) {
    sceneConnected = true
    launchNotification = notification
    startMessaging()
  }

  /// firebase_messaging prepares itself when it hears that the app finished
  /// launching. With the implicit engine it is registered after that moment
  /// and never hears it: taps on notifications and messages in the open app
  /// were lost. Tell it here, once, with the notification that opened the app.
  private func startMessaging() {
    guard !messagingStarted, sceneConnected, let plugin = messagingPlugin else { return }
    let prepare = NSSelectorFromString("application_onDidFinishLaunchingNotification:")
    guard plugin.responds(to: prepare) else { return }
    messagingStarted = true
    var info: [AnyHashable: Any] = [:]
    if let launchNotification {
      info[UIApplication.LaunchOptionsKey.remoteNotification.rawValue] = launchNotification
    }
    plugin.perform(
      prepare,
      with: NSNotification(
        name: UIApplication.didFinishLaunchingNotification,
        object: UIApplication.shared,
        userInfo: info))
    self.launchNotification = nil
  }
}
