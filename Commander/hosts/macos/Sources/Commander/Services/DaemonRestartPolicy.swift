import Foundation

/// Decides whether Commander restarts its local service by itself after the
/// service stops unexpectedly, and how long it waits first. Restarts back off,
/// and a crash loop stays bounded: after `maximumRestarts` automatic restarts
/// within `window`, Commander stops and asks the user instead.
struct DaemonRestartPolicy: Sendable {
  enum Decision: Equatable, Sendable {
    case restart(after: TimeInterval, attempt: Int)
    case giveUp(recentFailures: Int)
  }

  static let standardDelays: [TimeInterval] = [0.5, 2, 5, 15, 30]

  let window: TimeInterval
  let maximumRestarts: Int
  let delays: [TimeInterval]
  private(set) var failures: [Date] = []

  init(
    window: TimeInterval = 10 * 60,
    maximumRestarts: Int = 5,
    delays: [TimeInterval] = DaemonRestartPolicy.standardDelays
  ) {
    precondition(window > 0, "window must be positive")
    precondition(maximumRestarts > 0, "maximumRestarts must be positive")
    precondition(!delays.isEmpty && delays.allSatisfy { $0 >= 0 }, "delays must be non-negative")
    self.window = window
    self.maximumRestarts = maximumRestarts
    self.delays = delays
  }

  /// Records one unexpected stop or failed recovery start.
  mutating func recordFailure(at now: Date = Date()) -> Decision {
    failures.removeAll { now.timeIntervalSince($0) >= window }
    failures.append(now)
    let attempt = failures.count
    guard attempt <= maximumRestarts else { return .giveUp(recentFailures: attempt) }
    return .restart(after: delays[min(attempt - 1, delays.count - 1)], attempt: attempt)
  }

  /// The user chose to relaunch after Commander gave up: start a fresh budget.
  mutating func reset() {
    failures.removeAll()
  }
}

extension DaemonError {
  /// A short reason for logs, without the service's captured output.
  var restartReason: String {
    switch self {
    case .stopped(let status, _) where status == DaemonError.memoryRecoveryStatus:
      "it restarted itself to recover memory"
    case .stopped(let status, _):
      "it exited with status \(status)"
    case .timedOut(let seconds, _):
      "it was not ready within \(Int(seconds)) seconds"
    case .portInUse(let port, _):
      "port \(port) was in use"
    case .invalidHandshake:
      "its readiness message was invalid"
    case .missingResource(let name):
      "\(name) is missing"
    case .alreadyRunning:
      "it was already starting"
    }
  }

  /// The daemon exits with EX_TEMPFAIL when its heap nears V8's limit.
  static let memoryRecoveryStatus: Int32 = 75
}

extension DaemonError {
  /// Failures a fresh start can fix by itself. A busy port, a missing bundle
  /// resource or a start already in flight need a person or another path.
  var restartsAutomatically: Bool {
    switch self {
    case .stopped, .timedOut, .invalidHandshake:
      true
    case .portInUse, .missingResource, .alreadyRunning:
      false
    }
  }
}
