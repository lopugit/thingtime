import XCTest
@testable import Commander

final class DaemonRestartPolicyTests: XCTestCase {
  private let start = Date(timeIntervalSinceReferenceDate: 1_000_000)

  func testRestartsBackOffAndStopAfterTheBudget() {
    var policy = DaemonRestartPolicy(window: 600, maximumRestarts: 5, delays: [0.5, 2, 5, 15, 30])
    let decisions = (0..<6).map { policy.recordFailure(at: start.addingTimeInterval(Double($0) * 10)) }
    XCTAssertEqual(decisions, [
      .restart(after: 0.5, attempt: 1),
      .restart(after: 2, attempt: 2),
      .restart(after: 5, attempt: 3),
      .restart(after: 15, attempt: 4),
      .restart(after: 30, attempt: 5),
      .giveUp(recentFailures: 6),
    ])
  }

  func testCrashesOutsideTheWindowNoLongerCount() {
    var policy = DaemonRestartPolicy(window: 600, maximumRestarts: 2, delays: [1, 4])
    XCTAssertEqual(policy.recordFailure(at: start), .restart(after: 1, attempt: 1))
    XCTAssertEqual(policy.recordFailure(at: start.addingTimeInterval(60)), .restart(after: 4, attempt: 2))
    // A week-long run that crashes again starts from the first, fastest restart.
    XCTAssertEqual(
      policy.recordFailure(at: start.addingTimeInterval(7 * 24 * 3600)),
      .restart(after: 1, attempt: 1)
    )
    XCTAssertEqual(policy.failures.count, 1)
  }

  func testLaterAttemptsReuseTheLongestDelay() {
    var policy = DaemonRestartPolicy(window: 600, maximumRestarts: 4, delays: [1, 3])
    _ = policy.recordFailure(at: start)
    _ = policy.recordFailure(at: start)
    XCTAssertEqual(policy.recordFailure(at: start), .restart(after: 3, attempt: 3))
    XCTAssertEqual(policy.recordFailure(at: start), .restart(after: 3, attempt: 4))
  }

  func testResetGivesTheUserAFreshBudget() {
    var policy = DaemonRestartPolicy(window: 600, maximumRestarts: 1, delays: [1])
    XCTAssertEqual(policy.recordFailure(at: start), .restart(after: 1, attempt: 1))
    XCTAssertEqual(policy.recordFailure(at: start), .giveUp(recentFailures: 2))
    policy.reset()
    XCTAssertEqual(policy.recordFailure(at: start), .restart(after: 1, attempt: 1))
  }

  func testOnlyFailuresAFreshStartCanFixRestartAutomatically() {
    XCTAssertTrue(DaemonError.stopped(status: 6, details: "FATAL ERROR: heap out of memory").restartsAutomatically)
    XCTAssertTrue(DaemonError.stopped(status: DaemonError.memoryRecoveryStatus, details: nil).restartsAutomatically)
    XCTAssertTrue(DaemonError.timedOut(seconds: 12, details: nil).restartsAutomatically)
    XCTAssertTrue(DaemonError.invalidHandshake("bad").restartsAutomatically)
    XCTAssertFalse(DaemonError.portInUse(port: 47820, details: nil).restartsAutomatically)
    XCTAssertFalse(DaemonError.missingResource("commander-daemon.mjs").restartsAutomatically)
    XCTAssertFalse(DaemonError.alreadyRunning.restartsAutomatically)
  }

  func testRestartReasonsNameMemoryRecoveryWithoutServiceOutput() {
    XCTAssertEqual(
      DaemonError.stopped(status: DaemonError.memoryRecoveryStatus, details: "secret output").restartReason,
      "it restarted itself to recover memory"
    )
    XCTAssertEqual(DaemonError.stopped(status: 6, details: "secret output").restartReason, "it exited with status 6")
  }
}
