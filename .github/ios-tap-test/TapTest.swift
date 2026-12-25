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
    XCTAssertTrue(banner.waitForExistence(timeout: 90), "no notification appeared")
    banner.tap()
    sleep(4)
  }
}
