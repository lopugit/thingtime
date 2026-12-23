import Foundation
import XCTest
@testable import ThingtimeNodeCore

private actor TestControlPlaneClient: ControlPlaneClient {
    enum Failure: Error { case heartbeat, leaseHeartbeat }

    var heartbeatCount = 0
    var leaseCount = 0
    var leaseFailures = 0
    func failLeases(_ count: Int) { leaseFailures = count }
    var leaseWaits: [Int] = []
    var leaseHeartbeatCount = 0
    var leaseHeartbeatCounts: [String: Int] = [:]
    var reports: [CommandExecutionReport] = []
    var batches: [CommandLeaseBatch]
    let heartbeatFails: Bool
    let leaseHeartbeatFails: Bool

    init(batch: CommandLeaseBatch, heartbeatFails: Bool = false, leaseHeartbeatFails: Bool = false) {
        batches = [batch]
        self.heartbeatFails = heartbeatFails
        self.leaseHeartbeatFails = leaseHeartbeatFails
    }

    init(batches: [CommandLeaseBatch], heartbeatFails: Bool = false, leaseHeartbeatFails: Bool = false) {
        self.batches = batches
        self.heartbeatFails = heartbeatFails
        self.leaseHeartbeatFails = leaseHeartbeatFails
    }

    func preparePairing(_ request: PairingPrepareRequest) async throws -> PairingPrepareResponse {
        PairingPrepareResponse(pairingID: "pairing", serverNonce: Data(repeating: 1, count: 32), expiresAt: Date().addingTimeInterval(60))
    }

    func claimPairing(_ request: PairingClaimRequest) async throws -> PairingClaimResponse {
        PairingClaimResponse(deviceID: "device", refreshToken: "token")
    }

    func sendHeartbeat(_ heartbeat: DeviceHeartbeat) async throws {
        heartbeatCount += 1
        if heartbeatFails { throw Failure.heartbeat }
    }

    func leaseCommands(_ request: CommandLeaseRequest) async throws -> CommandLeaseBatch {
        leaseCount += 1
        leaseWaits.append(request.waitSeconds)
        if leaseFailures > 0 { leaseFailures -= 1; throw Failure.heartbeat }
        return batches.isEmpty ? .init(commands: []) : batches.removeFirst()
    }

    func heartbeatCommand(commandID: String, leaseID: String) async throws -> Date {
        leaseHeartbeatCount += 1
        leaseHeartbeatCounts[commandID, default: 0] += 1
        if leaseHeartbeatFails { throw Failure.leaseHeartbeat }
        return Date().addingTimeInterval(30)
    }

    func waitForLeaseHeartbeats(atLeast minimum: Int, within timeout: Duration) async -> Bool {
        let clock = ContinuousClock()
        let deadline = clock.now + timeout
        while leaseHeartbeatCount < minimum {
            guard clock.now < deadline else { return false }
            try? await Task.sleep(for: .milliseconds(1))
        }
        return true
    }

    func reportCommand(_ report: CommandExecutionReport) async throws {
        reports.append(report)
    }
}

private actor ConcurrentDispatchProbe {
    private(set) var dispatched: [String] = []
    private(set) var completed: [String] = []
    private(set) var maximumSerialDispatches = 0
    private var activeSerialDispatches = 0
    private var completedControls = Set<String>()
    private var releaseQueue = false

    func dispatch(_ command: LeasedCommand) async -> NodeResponse {
        dispatched.append(command.commandID)
        if command.parameters.objectValue?["delivery"]?.stringValue == "queue" {
            while !releaseQueue {
                do {
                    try await Task.sleep(for: .milliseconds(2))
                } catch {
                    return .failure(
                        id: command.leaseID,
                        code: ThingtimeNodeError.commandOutcomeUncertain.code,
                        message: "cancelled"
                    )
                }
            }
            completed.append(command.commandID)
            return .success(id: command.leaseID)
        }

        activeSerialDispatches += 1
        maximumSerialDispatches = max(maximumSerialDispatches, activeSerialDispatches)
        do {
            try await Task.sleep(for: .milliseconds(15))
        } catch {
            activeSerialDispatches -= 1
            return .failure(
                id: command.leaseID,
                code: ThingtimeNodeError.commandOutcomeUncertain.code,
                message: "cancelled"
            )
        }
        completedControls.insert(command.commandID)
        completed.append(command.commandID)
        if completedControls.isSuperset(of: ["interrupt", "steer"]) { releaseQueue = true }
        activeSerialDispatches -= 1
        return .success(id: command.leaseID)
    }
}

final class ControlPlaneSchedulerTests: XCTestCase {
    private func heartbeat(at now: Date) -> DeviceHeartbeat {
        DeviceHeartbeat(
            deviceID: "device-1",
            telemetry: DeviceTelemetry(
                deviceName: "Mac",
                hostName: "mac.local",
                modelIdentifier: "Mac1,1",
                operatingSystemVersion: "macOS",
                architecture: "arm64",
                outputVolume: 0.5,
                session: SessionTelemetry(isLocked: false, isOnConsole: true),
                permissions: PermissionPreflight(accessibility: .denied, screenRecording: .denied),
                runningApplications: [],
                displays: [],
                collectedAt: now
            ),
            connector: ConnectorRuntimeHealth(state: .running),
            observedAt: now
        )
    }

    func testRunOnceHeartbeatsDispatchesAndReports() async throws {
        let now = Date(timeIntervalSince1970: 4_000)
        let command = LeasedCommand(
            commandID: "command-1",
            leaseID: "lease-1",
            method: "connector.send",
            parameters: .object([:]),
            leaseExpiresAt: now.addingTimeInterval(30)
        )
        let client = TestControlPlaneClient(batch: CommandLeaseBatch(commands: [command]))
        let heartbeat = heartbeat(at: now)
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: ControlPlaneSchedulerHooks(
                makeHeartbeat: { heartbeat },
                dispatchCommand: { leased in
                    .success(id: leased.leaseID, result: .bool(true))
                }
            )
        )

        try await scheduler.runOnce(now: now)
        let heartbeatCount = await client.heartbeatCount
        let reports = await client.reports
        XCTAssertEqual(heartbeatCount, 1)
        XCTAssertEqual(reports.count, 1)
        XCTAssertEqual(reports.first?.commandID, "command-1")
        XCTAssertEqual(reports.first?.status, .succeeded)
    }

    func testDrainRetriesAFailedClaimRunsEverythingAndReportsOnce() async throws {
        let commands = (1 ... 3).map {
            LeasedCommand(commandID: "command-\($0)", leaseID: "lease-\($0)", method: "connector.send", parameters: .object([:]), leaseExpiresAt: Date().addingTimeInterval(30))
        }
        let client = TestControlPlaneClient(batches: commands.map { CommandLeaseBatch(commands: [$0]) })
        await client.failLeases(2)
        let scheduler = ControlPlaneScheduler(client: client, hooks: .init(
            makeHeartbeat: { self.heartbeat(at: Date()) },
            dispatchCommand: { .success(id: $0.leaseID, result: .bool(true)) }
        ), maximumConcurrentCommands: 1)
        await scheduler.drain(retries: [.milliseconds(1), .milliseconds(1)])
        let reports = await client.reports.map(\.commandID), heartbeats = await client.heartbeatCount
        XCTAssertEqual(reports, ["command-1", "command-2", "command-3"])
        XCTAssertEqual(heartbeats, 1)
        await client.failLeases(9)
        await scheduler.drain(retries: [.milliseconds(1)])
        let left = await client.leaseFailures, after = await client.heartbeatCount
        XCTAssertEqual(left, 7, "a lasting failure stops")
        XCTAssertEqual(after, 1)
    }

    func testLongRunningDispatchRenewsLeaseAndStopsRenewingAfterCompletion() async throws {
        let now = Date()
        let command = LeasedCommand(
            commandID: "command-long",
            leaseID: "lease-long",
            method: "session.send",
            parameters: .object([:]),
            leaseExpiresAt: now.addingTimeInterval(30)
        )
        let client = TestControlPlaneClient(batch: .init(commands: [command]))
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { leased in
                    guard await client.waitForLeaseHeartbeats(atLeast: 3, within: .seconds(1)) else {
                        return .failure(
                            id: leased.leaseID,
                            code: "test_timeout",
                            message: "The lease heartbeat did not renew three times while dispatch was active."
                        )
                    }
                    return .success(id: leased.leaseID, result: .bool(true))
                }
            ),
            leaseHeartbeatInterval: .milliseconds(10)
        )

        try await scheduler.runOnce(now: now)
        let countAtCompletion = await client.leaseHeartbeatCount
        let statusAtCompletion = await client.reports.first?.status
        XCTAssertGreaterThanOrEqual(countAtCompletion, 3)
        XCTAssertEqual(statusAtCompletion, .succeeded)
        try await Task.sleep(for: .milliseconds(35))
        let countAfterWaiting = await client.leaseHeartbeatCount
        XCTAssertEqual(countAfterWaiting, countAtCompletion)
    }

    func testLeaseHeartbeatFailureReportsAmbiguousOutcome() async throws {
        let now = Date()
        let command = LeasedCommand(
            commandID: "command-uncertain",
            leaseID: "lease-uncertain",
            method: "session.send",
            parameters: .object([:]),
            leaseExpiresAt: now.addingTimeInterval(30)
        )
        let client = TestControlPlaneClient(
            batch: .init(commands: [command]),
            leaseHeartbeatFails: true
        )
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { leased in
                    // Keep dispatch active until the failed renewal cancels it;
                    // elapsed wall time does not prove that the heartbeat ran.
                    do {
                        try await Task.sleep(for: .seconds(5))
                        XCTFail("The failed lease heartbeat did not cancel dispatch.")
                    } catch is CancellationError {
                        // A successful dispatch result must still be uncertain
                        // when the scheduler lost its lease during execution.
                    } catch {
                        XCTFail("Unexpected dispatch wait error: \(error)")
                    }
                    return .success(id: leased.leaseID, result: .bool(true))
                }
            ),
            leaseHeartbeatInterval: .milliseconds(5)
        )

        try await scheduler.runOnce(now: now)
        let reports = await client.reports
        let heartbeatCount = await client.leaseHeartbeatCount
        XCTAssertEqual(heartbeatCount, 1)
        XCTAssertEqual(reports.count, 1)
        let report = try XCTUnwrap(reports.first)
        XCTAssertEqual(report.status, .uncertain)
        XCTAssertEqual(report.response.error?.code, ThingtimeNodeError.commandOutcomeUncertain.code)
    }

    func testStateHeartbeatFailureDoesNotStrandCommandClaimOrReport() async throws {
        let now = Date()
        let command = LeasedCommand(
            commandID: "command-after-state-rejection",
            leaseID: "lease-after-state-rejection",
            method: "connector.stop",
            parameters: .object([:]),
            leaseExpiresAt: now.addingTimeInterval(30)
        )
        let client = TestControlPlaneClient(batch: .init(commands: [command]), heartbeatFails: true)
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { .success(id: $0.leaseID, result: .bool(true)) }
            ),
            leaseHeartbeatInterval: .seconds(10)
        )

        try await scheduler.runOnce(now: now)
        let heartbeatCount = await client.heartbeatCount
        let leaseCount = await client.leaseCount
        let reportStatus = await client.reports.first?.status
        XCTAssertEqual(heartbeatCount, 1)
        XCTAssertEqual(leaseCount, 1)
        XCTAssertEqual(reportStatus, .succeeded)
    }

    func testStoppingSchedulerCancelsInFlightLeaseHeartbeatWithoutReporting() async throws {
        let now = Date()
        let command = LeasedCommand(
            commandID: "command-stop",
            leaseID: "lease-stop",
            method: "session.send",
            parameters: .object([:]),
            leaseExpiresAt: now.addingTimeInterval(30)
        )
        let client = TestControlPlaneClient(batch: .init(commands: [command]))
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { leased in
                    do {
                        try await Task.sleep(for: .seconds(5))
                    } catch {}
                    return .success(id: leased.leaseID, result: .bool(true))
                }
            ),
            leaseHeartbeatInterval: .milliseconds(5)
        )

        await scheduler.start(delayBetweenPolls: .seconds(5))
        for _ in 0 ..< 50 {
            if await client.leaseHeartbeatCount > 0 { break }
            try await Task.sleep(for: .milliseconds(5))
        }
        let countBeforeStop = await client.leaseHeartbeatCount
        XCTAssertGreaterThan(countBeforeStop, 0)
        await scheduler.stop()
        try await Task.sleep(for: .milliseconds(25))
        let countAfterStop = await client.leaseHeartbeatCount
        let reportsAfterStop = await client.reports
        try await Task.sleep(for: .milliseconds(25))
        let finalCount = await client.leaseHeartbeatCount
        XCTAssertEqual(finalCount, countAfterStop)
        XCTAssertTrue(reportsAfterStop.isEmpty)
    }

    func testRemoteInterruptAndSteerOvertakeBlockedQueueWithIndependentLeaseRenewal() async throws {
        let now = Date()
        let queue = LeasedCommand(
            commandID: "queue",
            leaseID: "lease-queue",
            method: "session.send",
            parameters: .object(["delivery": .string("queue")]),
            leaseExpiresAt: now.addingTimeInterval(60)
        )
        let interrupt = LeasedCommand(
            commandID: "interrupt",
            leaseID: "lease-interrupt",
            method: "session.interrupt",
            parameters: .object([:]),
            leaseExpiresAt: now.addingTimeInterval(60)
        )
        let steer = LeasedCommand(
            commandID: "steer",
            leaseID: "lease-steer",
            method: "session.send",
            parameters: .object(["delivery": .string("steer")]),
            leaseExpiresAt: now.addingTimeInterval(60)
        )
        let client = TestControlPlaneClient(batches: [queue, interrupt, steer].map {
            .init(commands: [$0])
        })
        let probe = ConcurrentDispatchProbe()
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { await probe.dispatch($0) }
            ),
            leaseHeartbeatInterval: .milliseconds(2)
        )

        await scheduler.start(delayBetweenPolls: .milliseconds(1))
        for _ in 0 ..< 400 {
            if await client.reports.count == 3 { break }
            try await Task.sleep(for: .milliseconds(5))
        }
        await scheduler.stop()

        let dispatched = await probe.dispatched
        let completed = await probe.completed
        let maximumSerialDispatches = await probe.maximumSerialDispatches
        let reports = await client.reports
        let heartbeatCounts = await client.leaseHeartbeatCounts
        XCTAssertEqual(dispatched, ["queue", "interrupt", "steer"])
        XCTAssertEqual(reports.count, 3)
        XCTAssertLessThan(
            try XCTUnwrap(completed.firstIndex(of: "interrupt")),
            try XCTUnwrap(completed.firstIndex(of: "queue"))
        )
        XCTAssertLessThan(
            try XCTUnwrap(completed.firstIndex(of: "steer")),
            try XCTUnwrap(completed.firstIndex(of: "queue"))
        )
        XCTAssertGreaterThan(heartbeatCounts["queue", default: 0], 0)
        XCTAssertEqual(maximumSerialDispatches, 1)
    }

    func testQueueWaitConcurrencyCapFailsOverflowAndStopCancelsTheTrackedWait() async throws {
        let now = Date()
        let queues = (1 ... 2).map { index in
            LeasedCommand(
                commandID: "queue-\(index)",
                leaseID: "lease-queue-\(index)",
                method: "session.send",
                parameters: .object(["delivery": .string("queue")]),
                leaseExpiresAt: now.addingTimeInterval(60)
            )
        }
        let client = TestControlPlaneClient(batches: queues.map { .init(commands: [$0]) })
        let probe = ConcurrentDispatchProbe()
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { await probe.dispatch($0) }
            ),
            leaseHeartbeatInterval: .milliseconds(2),
            maximumConcurrentCommands: 4,
            maximumConcurrentQueueWaits: 1
        )

        await scheduler.start(delayBetweenPolls: .milliseconds(1))
        for _ in 0 ..< 200 {
            if await client.reports.contains(where: { $0.commandID == "queue-2" }) { break }
            try await Task.sleep(for: .milliseconds(5))
        }
        let overflowReport = await client.reports.first(where: { $0.commandID == "queue-2" })
        let dispatched = await probe.dispatched
        XCTAssertEqual(overflowReport?.status, .failed)
        XCTAssertEqual(dispatched, ["queue-1"])
        await scheduler.stop()
        let reportsAfterStop = await client.reports
        XCTAssertFalse(reportsAfterStop.contains(where: { $0.commandID == "queue-1" }))
    }

    func testIdleCadenceStopsLongPollingAndBacksOffToTheCap() {
        var cadence = ControlPlanePollCadence(activeWaitSeconds: 20, idleAfterEmptyPolls: 3, maximumIdleDelay: .seconds(30))
        XCTAssertEqual(cadence.waitSeconds, 20)
        XCTAssertEqual(cadence.delay(base: .seconds(5)), .seconds(5))
        var delays: [Duration] = []
        for _ in 0 ..< 6 {
            cadence.record(leasedCommands: 0, hasRunningWork: false)
            delays.append(cadence.delay(base: .seconds(5)))
        }
        XCTAssertTrue(cadence.isIdle)
        XCTAssertEqual(cadence.waitSeconds, 0, "an idle node claims without holding a request open")
        XCTAssertEqual(delays, [.seconds(5), .seconds(5), .seconds(10), .seconds(20), .seconds(30), .seconds(30)])
        cadence.record(leasedCommands: 1, hasRunningWork: false)
        XCTAssertEqual(cadence.waitSeconds, 20, "a leased command restores long-polling at once")
        XCTAssertEqual(cadence.delay(base: .seconds(5)), .seconds(5))
        for _ in 0 ..< 5 { cadence.record(leasedCommands: 0, hasRunningWork: true) }
        XCTAssertFalse(cadence.isIdle, "running work keeps the node responsive")
    }

    func testIdleSchedulerSwitchesToImmediateClaims() async throws {
        let now = Date()
        let client = TestControlPlaneClient(batch: .init(commands: []))
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: .init(
                makeHeartbeat: { self.heartbeat(at: now) },
                dispatchCommand: { leased in .success(id: leased.leaseID, result: .bool(true)) }
            )
        )
        await scheduler.start(delayBetweenPolls: .milliseconds(1), cadence: .init(activeWaitSeconds: 20, idleAfterEmptyPolls: 2, maximumIdleDelay: .milliseconds(4)))
        for _ in 0 ..< 400 {
            if await client.leaseWaits.count >= 5 { break }
            try await Task.sleep(for: .milliseconds(5))
        }
        await scheduler.stop()
        let waits = await client.leaseWaits
        XCTAssertGreaterThanOrEqual(waits.count, 5)
        XCTAssertEqual(Array(waits.prefix(2)), [20, 20])
        XCTAssertEqual(Array(waits.dropFirst(2).prefix(3)), [0, 0, 0])
    }
}
