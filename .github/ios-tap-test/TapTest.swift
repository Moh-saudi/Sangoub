import XCTest

/// Touches only the simulator's own screen: the permission question and the
/// notification banners. run.sh starts the app and checks what opened.
final class TapTest: XCTestCase {
  let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  func testAllowNotifications() {
    let allow = springboard.buttons["Allow"]
    if allow.waitForExistence(timeout: 60) { allow.tap() }
  }

  func testTapNotification() {
    // iOS shows no banner over the open app; leave it running behind.
    XCUIDevice.shared.press(.home)
    let banner = springboard.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS 'TAP-CHECK'")).firstMatch
    // A banner can leave between seeing it and touching it, so touch its place
    // on the screen and try the next one until the app is in front.
    let app = XCUIApplication(bundleIdentifier: "com.el7lm.sangoub")
    for _ in 1...6 {
      guard banner.waitForExistence(timeout: 60) else { break }
      springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()
      sleep(4)
      if app.state == .runningForeground { return }
    }
    XCTFail("no notification could be tapped")
  }
}
