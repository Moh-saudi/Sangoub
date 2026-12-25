import XCTest

/// Walks through the app as a guest for the App Store pictures. A line
/// "SHOT <name>" tells run.sh to take the picture while the screen waits.
final class StoreMedia: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "com.el7lm.sangoub")
  let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  func item(_ label: String) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
  }

  @discardableResult
  func press(_ label: String, wait: TimeInterval = 25) -> Bool {
    let element = item(label)
    guard element.waitForExistence(timeout: wait) else {
      print("MEDIA missing: \(label)")
      print(app.debugDescription.prefix(5000))
      return false
    }
    element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    sleep(3)
    return true
  }

  func shot(_ name: String) {
    sleep(2)
    // The simulator shares the Mac's files, so the test saves pictures itself.
    let folder = ProcessInfo.processInfo.environment["MEDIA_FOLDER"] ?? "/tmp"
    let file = URL(fileURLWithPath: folder).appendingPathComponent("\(name).png")
    do {
      try XCUIScreen.main.screenshot().pngRepresentation.write(to: file)
      print("SHOT \(name)")
    } catch {
      XCTFail("MEDIA not saved: \(error)")
    }
  }

  func scroll(_ from: CGFloat, _ to: CGFloat) {
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: from))
      .press(
        forDuration: 0.05,
        thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: to)))
    sleep(2)
  }

  /// The app's moving pictures never rest, and the test tool waits for that
  /// before every touch. Skip the wait.
  override class func setUp() {
    let name = NSSelectorFromString("waitForQuiescenceIncludingAnimationsIdle:isPreEvent:")
    guard let process = NSClassFromString("XCUIApplicationProcess"),
      let method = class_getInstanceMethod(process, name)
    else { return }
    let skip: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }
    method_setImplementation(method, imp_implementationWithBlock(skip))
  }

  func testWalk() {
    continueAfterFailure = true
    app.launch()
    for name in ["Allow", "Allow While Using App", "Allow"] {
      let button = springboard.buttons[name]
      if button.waitForExistence(timeout: 12) { button.tap() }
    }
    sleep(6)
    press("إغلاق العرض", wait: 5)
    shot("home")
    scroll(0.75, 0.3)
    shot("home-products")
    press("المتاجر")
    shot("stores")
    press("كشريستا")
    sleep(3)
    shot("store")
    if press("كشري جامبو") { shot("product") }
    app.terminate()
    app.launch()
    sleep(12)
    press("إغلاق العرض", wait: 5)
    press("افتح سنجوب فولت")
    shot("volt")
    press("طلب مجمّع")
    let field = app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields.firstMatch
    if field.waitForExistence(timeout: 10) {
      field.tap()
      sleep(2)
      let tip = app.buttons["Continue"]
      if tip.exists { tip.tap() }
      sleep(1)
      field.typeText("2 فول\n3 طعمية\n1 بطاطس")
      sleep(1)
      shot("list-writing")
      press("إرسال القائمة")
      sleep(4)
      shot("list-review")
      scroll(0.45, 0.2)
      shot("list-review-more")
    }
  }
}
