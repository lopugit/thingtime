import XCTest
@testable import Commander

final class ApplicationMenusTests: XCTestCase {
  func testKeepsCommandsAndSkipsOpenWindowsRecentDocumentsAndHistory() {
    XCTAssertTrue(ApplicationMenuReader.isSearchable(title: "Export…", identifier: nil))
    XCTAssertTrue(ApplicationMenuReader.isSearchable(title: "Minimise", identifier: "performMiniaturize:"))
    XCTAssertFalse(ApplicationMenuReader.isSearchable(title: "", identifier: nil))
    XCTAssertFalse(ApplicationMenuReader.isSearchable(title: "Private.pdf", identifier: "makeKeyAndOrderFront:"))
    XCTAssertFalse(ApplicationMenuReader.isSearchable(title: "Private.pdf", identifier: "_openRecentDocument:"))
    for title in ["History", "Open Recent", "Recent Folders", "Recent Items", "Recently Closed"] {
      XCTAssertFalse(ApplicationMenuReader.isSearchable(title: title, identifier: nil), title)
    }
  }
}
