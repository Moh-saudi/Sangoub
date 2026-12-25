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

  /// Tapped notifications go to the app over this channel. A tap that arrives
  /// before Dart is listening waits in `waitingTaps`.
  private var tapChannel: FlutterMethodChannel?
  private var dartListensForTaps = false
  private(set) var waitingTaps: [[String: String]] = []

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
    let channel = FlutterMethodChannel(
      name: "sangoub/notification_taps",
      binaryMessenger: engineBridge.applicationRegistrar.messenger())
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self, call.method == "listen" else {
        result(FlutterMethodNotImplemented)
        return
      }
      self.dartListensForTaps = true
      result(self.waitingTaps)
      self.waitingTaps = []
    }
    tapChannel = channel
  }

  override func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    if response.actionIdentifier == UNNotificationDefaultActionIdentifier {
      notificationTapped(response.notification.request.content.userInfo)
    }
    super.userNotificationCenter(
      center, didReceive: response, withCompletionHandler: completionHandler)
  }

  /// Passes a tapped push message to Dart. iOS can report the same tap twice
  /// when it starts the app; Dart opens each message once.
  func notificationTapped(_ userInfo: [AnyHashable: Any]) {
    guard userInfo["gcm.message_id"] != nil else { return }
    var tap: [String: String] = [:]
    for (key, value) in userInfo {
      if let key = key as? String, let value = value as? String { tap[key] = value }
    }
    if dartListensForTaps, let tapChannel {
      tapChannel.invokeMethod("tapped", arguments: tap)
    } else {
      waitingTaps.append(tap)
    }
  }

  /// Called by the scene with the notification that opened the app, if any.
  func sceneDidConnect(notification: [AnyHashable: Any]?) {
    sceneConnected = true
    launchNotification = notification
    if let notification { notificationTapped(notification) }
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
