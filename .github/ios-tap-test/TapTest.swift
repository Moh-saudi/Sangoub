import XCTest

/// Taps real notifications on a simulator. run.sh keeps sending them; the
/// title says what each one opens.
final class TapTest: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "com.el7lm.sangoub")
  let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  override func setUp() {
    continueAfterFailure = true
  }

  func start() {
    app.launch()
    let allow = springboard.buttons["Allow"]
    if allow.waitForExistence(timeout: 40) { allow.tap() }
    sleep(12)
  }

  func tapNotification(_ title: String) {
    let banner = springboard.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
    XCTAssertTrue(banner.waitForExistence(timeout: 90), "no banner \(title)")
    banner.tap()
  }

  func expect(_ text: String, _ step: String) {
    let found = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
      .waitForExistence(timeout: 90)
    print("TAPTEST \(step): \(found ? "opened" : "NOT OPENED")")
    if !found { print("TAPTEST screen: \(app.debugDescription.prefix(6000))") }
    XCTAssertTrue(found, step)
  }

  func testOffersFromBackground() {
    start()
    XCUIDevice.shared.press(.home)
    tapNotification("OFFERS-CHECK")
    expect("عروض التوفير", "offers from background")
  }

  func testOffersFromClosed() {
    start()
    app.terminate()
    tapNotification("OFFERS-CHECK")
    expect("عروض التوفير", "offers from closed")
  }

  // The simulator has no TestFlight, so the app says to update from the store.
  func testUpdateFromClosed() {
    start()
    app.terminate()
    tapNotification("UPDATE-CHECK")
    expect("حدّث سنجوب", "update from closed")
  }
}
