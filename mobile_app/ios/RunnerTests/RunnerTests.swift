import Flutter
import UIKit
import XCTest

@testable import Runner

class RunnerTests: XCTestCase {

  /// Without this the app never learns that a notification was tapped.
  func testMessagingIsPreparedAfterLaunch() throws {
    let delegate = try XCTUnwrap(UIApplication.shared.delegate as? AppDelegate)
    let started = expectation(
      for: NSPredicate { _, _ in delegate.messagingStarted }, evaluatedWith: nil)
    wait(for: [started], timeout: 60)

    let plugin = try XCTUnwrap(delegate.messagingPlugin)
    XCTAssertEqual(plugin.value(forKey: "initialNotificationGathered") as? Bool, true)
    XCTAssertTrue(UNUserNotificationCenter.current().delegate is FlutterAppDelegate)
  }

}
