import Foundation

/// The Mac's end of the live link (cloudflare/live): one idle socket that says
/// when a command is waiting or a device page is open, so the Mac does not have
/// to ask on a timer. A message is only a cue to make an ordinary API call.
public struct LiveTicket: Sendable, Equatable {
    public let url: URL
    public let protocolName: String
    public let ticket: String
    public init(url: URL, protocolName: String, ticket: String) {
        self.url = url
        self.protocolName = protocolName
        self.ticket = ticket
    }
}

public enum LiveEvent: Sendable, Equatable {
    /// The socket is open: catch up on anything missed while it was not.
    case connected
    case commands
    /// Whether anyone has a device page open.
    case watched(Bool)

    static func parse(_ text: String) -> LiveEvent? {
        guard let message = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return nil }
        switch message["type"] as? String {
        case "wake" where message["topic"] as? String == "commands": return .commands
        case "watch": return (message["on"] as? Bool).map(LiveEvent.watched)
        default: return nil
        }
    }
}

public protocol LiveConnection: Sendable {
    func send(_ text: String) async throws
    /// The next text message, or nil when the socket closed. `closeCode` is then set.
    func receive() async throws -> String?
    var closeCode: Int? { get }
    func close()
}

public actor LiveLink {
    static let closeReplaced = 4000
    private let ticket: @Sendable () async throws -> LiveTicket?
    private let connect: @Sendable (LiveTicket) -> any LiveConnection
    private let onEvent: @Sendable (LiveEvent) async -> Void
    private let pingInterval: Duration
    private let sleep: @Sendable (Duration) async throws -> Void
    private var loop: Task<Void, Never>?
    private var generation = 0

    /// - Parameter ticket: nil means the live link is off or this device is no
    ///   longer paired; the link then stays closed until `restart()`.
    public init(
        ticket: @escaping @Sendable () async throws -> LiveTicket?,
        connect: @escaping @Sendable (LiveTicket) -> any LiveConnection = { URLSessionLiveConnection($0) },
        pingInterval: Duration = .seconds(50),
        sleep: @escaping @Sendable (Duration) async throws -> Void = { try await Task.sleep(for: $0) },
        onEvent: @escaping @Sendable (LiveEvent) async -> Void
    ) {
        self.ticket = ticket
        self.connect = connect
        self.pingInterval = pingInterval
        self.sleep = sleep
        self.onEvent = onEvent
    }

    /// Opens a fresh socket. Called on real events (start, wake, reconnect),
    /// because a socket from before sleep may be dead without saying so.
    /// Nothing here suspends, so calls at the same moment cannot start two loops:
    /// each new loop first waits for the one it replaces.
    public func restart() {
        generation += 1
        let current = generation
        let previous = loop
        previous?.cancel()
        loop = Task { [weak self] in
            if let previous {
                await previous.value
                await self?.emit(.watched(false), current)
            }
            await self?.run(current)
        }
    }

    public func stop() async {
        generation += 1
        let current = generation
        loop?.cancel()
        await loop?.value
        await emit(.watched(false), current)
    }

    /// A replaced or stopped loop has nothing more to say.
    private func emit(_ event: LiveEvent, _ from: Int) async {
        if from == generation { await onEvent(event) }
    }

    /// 5 s, 10 s, 20 s … up to an hour, spread out so devices do not return together.
    static func retryDelay(failures: Int, spread: Double = .random(in: 0.75 ... 1.25)) -> Duration {
        .milliseconds(Int(min(3_600_000, 5_000 * pow(2, Double(min(failures, 20)))) * spread))
    }

    private func run(_ current: Int) async {
        var failures = 0
        while !Task.isCancelled {
            do {
                guard let ticket = try await ticket() else { return }
                let opened = ContinuousClock.now
                let closeCode = await session(connect(ticket), current)
                await emit(.watched(false), current)
                if closeCode == Self.closeReplaced { return }
                if ContinuousClock.now - opened > .seconds(60) { failures = 0 }
            } catch {
                if Task.isCancelled { return }
            }
            let delay = Self.retryDelay(failures: failures)
            failures += 1
            do { try await sleep(delay) } catch { return }
        }
    }

    /// Runs one socket until it closes. Returns its close code.
    private func session(_ connection: any LiveConnection, _ current: Int) async -> Int? {
        let interval = pingInterval
        let sleep = sleep
        let answered = LiveAnswer()
        let keepAlive = Task {
            do {
                try await connection.send("ping")
                while true {
                    try await sleep(interval)
                    // No answer since the last ping: the connection is gone without a close.
                    guard await answered.take() else { break }
                    try await connection.send("ping")
                }
            } catch {}
            connection.close()
        }
        await withTaskCancellationHandler {
            var announced = false
            while let text = try? await connection.receive() {
                await answered.set()
                // The first message, normally the pong, proves the socket is open.
                if !announced {
                    announced = true
                    await emit(.connected, current)
                }
                if let event = LiveEvent.parse(text) { await emit(event, current) }
            }
        } onCancel: {
            connection.close()
        }
        keepAlive.cancel()
        await keepAlive.value
        return connection.closeCode
    }
}

/// Reports status once a minute, only while someone has a device page open.
public actor LiveStatusReporter {
    private let report: @Sendable () async -> Void
    private let interval: Duration
    private var task: Task<Void, Never>?

    public init(interval: Duration = .seconds(60), report: @escaping @Sendable () async -> Void) {
        self.interval = interval
        self.report = report
    }

    public func set(_ watched: Bool) {
        if !watched {
            task?.cancel()
            task = nil
        } else if task == nil {
            let report = report, interval = interval
            task = Task {
                while !Task.isCancelled {
                    await report()
                    do { try await Task.sleep(for: interval) } catch { return }
                }
            }
        }
    }
}

private actor LiveAnswer {
    private var value = false
    func set() { value = true }
    func take() -> Bool { defer { value = false }; return value }
}

public final class URLSessionLiveConnection: LiveConnection, @unchecked Sendable {
    private let task: URLSessionWebSocketTask

    public init(_ ticket: LiveTicket, session: URLSession = .shared) {
        // The ticket travels as a subprotocol, so it never appears in a URL.
        task = session.webSocketTask(with: ticket.url, protocols: [ticket.protocolName, ticket.ticket])
        task.maximumMessageSize = 65_536
        task.resume()
    }

    public func send(_ text: String) async throws { try await task.send(.string(text)) }

    public func receive() async throws -> String? {
        if case let .string(text) = try await task.receive() { return text }
        return nil
    }

    public var closeCode: Int? { task.closeCode == .invalid ? nil : task.closeCode.rawValue }
    public func close() { task.cancel(with: .goingAway, reason: nil) }
}
