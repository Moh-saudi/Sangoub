import Flutter
import UIKit

class SceneDelegate: FlutterSceneDelegate {
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    super.scene(scene, willConnectTo: session, options: connectionOptions)
    // With scenes, iOS hands over the tapped notification here instead of in
    // the launch options.
    (UIApplication.shared.delegate as? AppDelegate)?.sceneDidConnect(
      notification: connectionOptions.notificationResponse?.notification.request.content.userInfo)
  }
}
