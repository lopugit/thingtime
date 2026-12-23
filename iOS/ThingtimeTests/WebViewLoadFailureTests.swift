import WebKit
import XCTest
@testable import Thingtime

/// Drives the shell's real navigation delegate; only the network and the web
/// process are replaced, by recording what the web view was asked to load.
@MainActor
final class WebViewLoadFailureTests: XCTestCase {
    private final class RecordingWebView: WKWebView {
        var current: URL?
        var loads: [String] = []
        override var url: URL? { current }
        override func load(_ request: URLRequest) -> WKNavigation? {
            loads.append(request.url?.absoluteString ?? "")
            return nil
        }
    }

    private let root = URL(string: "https://preview.test")!
    private let post = URL(string: "https://preview.test/post/1")!
    private var web: RecordingWebView!
    private var shell: WebView.Coordinator!
    private var clock = Date(timeIntervalSince1970: 0)

    override func setUp() async throws {
        web = RecordingWebView()
        shell = WebView.Coordinator()
        shell.webView = web
        shell.loadedRootURL = root
        shell.now = { [unowned self] in clock }
    }

    private func find(_ identifier: String, in view: UIView? = nil) -> UIView? {
        let view: UIView = view ?? web
        if view.accessibilityIdentifier == identifier { return view }
        return view.subviews.lazy.compactMap { self.find(identifier, in: $0) }.first
    }

    private var isCovered: Bool { find("thingtime-load-failure") != nil }

    private func tap(_ identifier: String) throws {
        try XCTUnwrap(find(identifier) as? UIButton).sendActions(for: .touchUpInside)
    }

    private func offline(_ url: URL) -> NSError {
        NSError(domain: NSURLErrorDomain, code: NSURLErrorNotConnectedToInternet, userInfo: [NSURLErrorFailingURLErrorKey: url])
    }

    private func show(_ url: URL) {
        web.current = url
        shell.webView(web, didCommit: nil)
        shell.webView(web, didFinish: nil)
    }

    func testFirstLoadFailureRetriesTheAddressThatFailed() throws {
        shell.webView(web, didFailProvisionalNavigation: nil, withError: offline(post))
        XCTAssertTrue(isCovered)
        try tap("thingtime-load-retry")
        XCTAssertEqual(web.loads, [post.absoluteString])
        XCTAssertFalse(isCovered)
    }

    func testFailedLinkLeavesTheOpenPageUncovered() {
        show(root)
        shell.webView(web, didFailProvisionalNavigation: nil, withError: offline(post))
        XCTAssertFalse(isCovered)
        XCTAssertEqual(web.loads, [])
    }

    func testPageThatBreaksWhileLoadingIsCovered() {
        shell.webView(web, didCommit: nil)
        shell.webView(web, didFail: nil, withError: offline(post))
        XCTAssertTrue(isCovered)
    }

    func testCancelledNavigationIsNotAFailure() {
        shell.webView(web, didFailProvisionalNavigation: nil, withError: NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled))
        XCTAssertFalse(isCovered)
    }

    func testEndedProcessReloadsTheCurrentAddress() {
        show(post)
        shell.webViewWebContentProcessDidTerminate(web)
        XCTAssertEqual(web.loads, [post.absoluteString])
        XCTAssertFalse(isCovered)
    }

    func testPageThatDiesAfterLoadingReloadsOnce() throws {
        show(post)
        shell.webViewWebContentProcessDidTerminate(web)
        show(post)
        clock += 59
        shell.webViewWebContentProcessDidTerminate(web)
        XCTAssertEqual(web.loads.count, 1)
        XCTAssertTrue(isCovered)
        try tap("thingtime-load-retry")
        XCTAssertEqual(web.loads, [post.absoluteString, post.absoluteString])
    }

    func testPageThatStayedUpEarnsAnotherReload() {
        show(post)
        shell.webViewWebContentProcessDidTerminate(web)
        show(post)
        clock += 60
        shell.webViewWebContentProcessDidTerminate(web)
        XCTAssertEqual(web.loads.count, 2)
        XCTAssertFalse(isCovered)
    }

    /// Loading Thingtime.com here would keep the old destination's widgets,
    /// uploads, location and share composer; the destination owner must switch.
    func testOpenProductionOnlyAsksForTheDestinationChange() throws {
        var asked = 0
        shell.openProduction = { asked += 1 }
        shell.webView(web, didFailProvisionalNavigation: nil, withError: offline(root))
        try tap("thingtime-load-production")
        XCTAssertEqual(asked, 1)
        XCTAssertEqual(web.loads, [])
        XCTAssertEqual(shell.loadedRootURL, root)
    }

    func testProductionFailureOffersOnlyRetry() {
        shell.loadedRootURL = ThingtimeWebDestination.production.url
        shell.webView(web, didFailProvisionalNavigation: nil, withError: offline(ThingtimeWebDestination.production.url))
        XCTAssertTrue(isCovered)
        XCTAssertNil(find("thingtime-load-production"))
    }
}
