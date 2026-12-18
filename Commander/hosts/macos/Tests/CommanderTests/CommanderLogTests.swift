import XCTest
@testable import Commander

final class CommanderLogTests: XCTestCase {
  func testAppendsLinesAndCreatesTheFolder() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: folder) }
    let url = folder.appendingPathComponent("logs/Commander.log")
    CommanderLog.append("first", to: url, date: Date(timeIntervalSince1970: 0))
    CommanderLog.append("second", to: url, date: Date(timeIntervalSince1970: 1))
    let lines = try String(contentsOf: url, encoding: .utf8).split(separator: "\n")
    XCTAssertEqual(lines.count, 2)
    XCTAssertTrue(lines[0].hasPrefix("1970-01-01T00:00:00.000Z [app "))
    XCTAssertTrue(lines[0].hasSuffix("] first"))
    XCTAssertTrue(lines[1].hasSuffix("] second"))
  }
}
