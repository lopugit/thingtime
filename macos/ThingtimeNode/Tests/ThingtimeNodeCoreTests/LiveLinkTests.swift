import XCTest
@testable import ThingtimeNodeCore

private final class FakeConnection: LiveConnection, @unchecked Sendable {
    private let stream: AsyncStream<String>
    private let continuation: AsyncStream<String>.Continuation
    private let lock = NSLock()
    private var code: Int?
    private var finished = false
    private var sentTexts: [String] = []
    init() { (stream, continuation) = AsyncStream.makeStream() }
    var sent: [String] { lock.withLock { sentTexts } }
    var closeCode: Int? { lock.withLock { code } }
    func send(_ text: String) async throws { lock.withLock { sentTexts.append(text) } }
    func receive() async throws -> String? { for await text in stream { return text }; return nil }
    var isFinished: Bool { lock.withLock { finished } }
    func close() { lock.withLock { finished = true }; continuation.finish() }
    func push(_ text: String) { continuation.yield(text) }
    func end(_ value: Int) { lock.withLock { code = value }; continuation.finish() }
}

private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    var value: Int { lock.withLock { count } }
    func take() -> Int { lock.withLock { defer { count += 1 }; return count } }
}

private actor Log {
    var events: [LiveEvent] = []
    var tickets = 0
    var delays: [Duration] = []
    func add(_ event: LiveEvent) { events.append(event) }
    func addTicket() -> Int { tickets += 1; return tickets }
    func addDelay(_ delay: Duration) { delays.append(delay) }
}

final class LiveLinkTests: XCTestCase {
    private let ticket = LiveTicket(url: URL(string: "wss://live.example/connect")!, protocolName: "p", ticket: "t")

    private func eventually(_ message: String, _ condition: () async -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while await !condition() {
            guard ContinuousClock.now < deadline else { return XCTFail(message) }
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    func testMessagesAreOnlyKnownCues() {
        XCTAssertEqual(LiveEvent.parse(#"{"type":"wake","topic":"commands"}"#), .commands)
        XCTAssertEqual(LiveEvent.parse(#"{"type":"watch","on":true}"#), .watched(true))
        for text in ["pong", "{}", #"{"type":"wake","topic":"other"}"#, #"{"type":"watch"}"#, #"{"type":"changed"}"#] { XCTAssertNil(LiveEvent.parse(text), text) }
    }

    func testOneSocketDeliversCuesAndAReplacedOneStaysClosed() async throws {
        let log = Log(), connection = FakeConnection(), ticket = ticket
        let link = LiveLink(ticket: { _ = await log.addTicket(); return ticket }, connect: { _ in connection }, onEvent: { await log.add($0) })
        await link.restart()
        connection.push("pong")
        connection.push(#"{"type":"watch","on":true}"#)
        connection.push(#"{"type":"wake","topic":"commands"}"#)
        try await eventually("cues arrive") { await log.events == [.connected, .watched(true), .commands] }
        XCTAssertEqual(connection.sent, ["ping"])
        connection.end(LiveLink.closeReplaced)
        try await eventually("watching ends with the socket") { await log.events.last == .watched(false) }
        await link.stop()
        let tickets = await log.tickets
        XCTAssertEqual(tickets, 1)
    }

    func testFailuresBackOffAndNoTicketStops() async throws {
        let log = Log()
        let link = LiveLink(
            ticket: { if await log.addTicket() < 4 { throw ThingtimeAPIClientError.rejected(status: 503) }; return nil },
            connect: { _ in FakeConnection() },
            sleep: { await log.addDelay($0) },
            onEvent: { await log.add($0) }
        )
        await link.restart()
        try await eventually("asks until told no") { await log.tickets == 4 }
        await link.stop()
        let delays = await log.delays, tickets = await log.tickets
        XCTAssertEqual(tickets, 4)
        XCTAssertEqual(delays.count, 3)
        XCTAssertEqual([0, 1, 2, 30].map { LiveLink.retryDelay(failures: $0, spread: 1) }, [.seconds(5), .seconds(10), .seconds(20), .seconds(3600)])
    }

    func testASilentSocketIsReplaced() async throws {
        let log = Log(), ticket = ticket
        let link = LiveLink(
            ticket: { await log.addTicket() < 3 ? ticket : nil },
            connect: { _ in FakeConnection() },
            sleep: { _ in await Task.yield() },
            onEvent: { await log.add($0) }
        )
        await link.restart()
        try await eventually("reconnects without an answer") { await log.tickets == 3 }
        await link.stop()
        let events = await log.events
        XCTAssertFalse(events.contains(.connected))
    }

    func testRestartsAtTheSameMomentLeaveOneLoopAndTheOldOneIsSilent() async throws {
        let log = Log(), ticket = ticket
        let connections = (0 ..< 6).map { _ in FakeConnection() }
        let next = Counter()
        let link = LiveLink(ticket: { _ = await log.addTicket(); return ticket }, connect: { _ in connections[next.take()] }, onEvent: { await log.add($0) })
        await withTaskGroup(of: Void.self) { group in for _ in 0 ..< 5 { group.addTask { await link.restart() } } }
        try await eventually("one loop connects") { next.value > 0 }
        try await Task.sleep(for: .milliseconds(100))
        let current = connections[next.value - 1]
        XCTAssertEqual(connections.prefix(next.value - 1).filter { !$0.isFinished }.count, 0, "replaced sockets are closed")
        current.push(#"{"type":"watch","on":true}"#)
        try await eventually("the live socket is heard") { await log.events.last == .watched(true) }
        for old in connections where old !== current { old.push(#"{"type":"watch","on":false}"#) }
        try await Task.sleep(for: .milliseconds(100))
        let last = await log.events.last
        XCTAssertEqual(last, .watched(true))
        await link.stop()
        let stopped = await log.events.last
        XCTAssertEqual(stopped, .watched(false))
        XCTAssertTrue(current.isFinished)
    }

    /// Opt-in: the real socket against `wrangler dev` (cloudflare/live/README.md).
    func testLocalWorker() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let url = env["LIVE_URL"].flatMap(URL.init(string:)), let name = env["LIVE_PROTOCOL"], let token = env["LIVE_TICKET"] else {
            throw XCTSkip("Set LIVE_URL, LIVE_PROTOCOL and LIVE_TICKET from a local /api/v1/live/ticket reply.")
        }
        let log = Log()
        let link = LiveLink(ticket: { LiveTicket(url: url, protocolName: name, ticket: token) }, onEvent: { await log.add($0) })
        await link.restart()
        try await eventually("a page is watching") {
            let events = await log.events
            return events.contains(.connected) && events.contains(.watched(true))
        }
        await link.stop()
        let events = await log.events
        print("EVENTS", events)
    }
}
