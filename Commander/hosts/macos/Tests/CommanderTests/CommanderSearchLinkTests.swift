import XCTest
@testable import Commander

final class CommanderSearchLinkTests: XCTestCase {
  func testReadsTheSearchText() {
    let url = URL(string: "com.thingtime.commander://search?q=%2FUsers%2Fme%2FNotes%20A.txt")!
    XCTAssertEqual(CommanderSearchLink.query(url), "/Users/me/Notes A.txt")
  }

  func testRefusesOtherLinks() {
    for text in [
      "com.thingtime.commander://oauth/callback?q=x",
      "com.thingtime.commander://search?q=%20",
      "com.thingtime.commander://search",
      "com.thingtime.commander://search/other?q=x",
      "https://search?q=x",
    ] {
      XCTAssertNil(CommanderSearchLink.query(URL(string: text)!), text)
    }
  }

  @MainActor
  func testSearchScriptEncodesTheQueryAsJSON() {
    XCTAssertEqual(
      LauncherPanelController.searchScript(query: "a\"b"),
      "window.dispatchEvent(new CustomEvent('commander:search',{detail:\"a\\\"b\"}))"
    )
  }
}
