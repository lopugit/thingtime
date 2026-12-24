import AppKit
import Darwin
import Foundation
import Network
import Security
import ThingtimeNodeCore
import AppleFileSync

private final class XPCService: NSObject, ThingtimeNodeXPCProtocol {
    private let controller: ThingtimeNodeController

    init(controller: ThingtimeNodeController) {
        self.controller = controller
    }

    func request(_ data: Data, withReply reply: @escaping (Data) -> Void) {
        let request: NodeRequest
        do {
            request = try NodeWireCodec.decodeRequest(data)
        } catch let error as ThingtimeNodeError {
            reply(Self.encoded(.failure(id: "", code: error.code, message: error.localizedDescription)))
            return
        } catch {
            reply(Self.encoded(.failure(id: "", code: "invalid_request", message: "The XPC request is invalid.")))
            return
        }

        Task {
            let access = ThingtimeNodeXPCRequestPolicy.access(for: request.method)
            guard access != .forbidden else {
                reply(Self.encoded(.failure(
                    id: request.id,
                    code: "xpc_method_forbidden",
                    message: "This operation is not available through the local setup bridge."
                )))
                return
            }
            if access == .pairingMutation || access == .permissionMutation {
                let approved = await LocalPairingPresenceGate.shared.confirm(method: request.method)
                guard approved else {
                    reply(Self.encoded(.failure(
                        id: request.id,
                        code: "user_presence_required",
                        message: "The pairing operation was not confirmed on this Mac."
                    )))
                    return
                }
            }
            let response = access == .folderSync
                ? await controller.handleLocalFolderSync(request)
                : await controller.handle(request)
            reply(Self.encoded(response))
        }
    }

    func stream(_ data: Data, sink: ThingtimeNodeByteSink, withReply reply: @escaping (Data) -> Void) {
        guard let request = try? NodeWireCodec.decodeRequest(data), request.method == "folder-sync.request",
              case .object(let fields) = request.parameters, fields["action"] == .string("read-range") else {
            reply(Self.encoded(.failure(id: "", code: "invalid_request", message: "Invalid folder stream.")))
            return
        }
        Task {
            let response = await controller.handleLocalFolderSync(request, stream: { bytes in
                let acknowledgement = StreamAcknowledgement()
                sink.receive(bytes) { acknowledgement.finish($0) }
                try acknowledgement.wait()
            })
            reply(Self.encoded(response))
        }
    }

    func stage(_ data: Data, source: ThingtimeNodeByteSource, withReply reply: @escaping (Data) -> Void) {
        guard let request = try? NodeWireCodec.decodeRequest(data), request.method == "folder-sync.request",
              case .object(let fields) = request.parameters, fields["action"] == .string("stage-range") else {
            reply(Self.encoded(.failure(id: "", code: "invalid_request", message: "Invalid staging stream.")))
            return
        }
        let reader = StagingStreamReader(source)
        Task {
            let response = await controller.handleLocalFolderSync(request, receive: { try reader.read($0) })
            reply(Self.encoded(response))
        }
    }

    func bulk(_ data: Data, callback: ThingtimeNodeBatchCallback, withReply reply: @escaping (Data) -> Void) {
        guard let request = try? NodeWireCodec.decodeRequest(data), request.method == "folder-sync.request",
              case .object(let fields) = request.parameters, [JSONValue.string("upload-batch"), .string("upload-single")].contains(fields["action"] ?? .null) else {
            reply(Self.encoded(.failure(id: "", code: "invalid_request", message: "Invalid folder batch."))); return
        }
        Task {
            let response = await controller.handleLocalFolderSync(request, batchCallback: { frame, seconds in
                try await NodeBatchCallback.exchange(callback, frame: frame, timeout: seconds)
            })
            reply(Self.encoded(response))
        }
    }

    private static func encoded(_ response: NodeResponse) -> Data {
        (try? NodeWireCodec.encodeResponse(response))
            ?? Data(#"{"error":{"code":"encoding_error","message":"The node response could not be encoded."},"id":"","ok":false}"#.utf8)
    }
}

/// A stalled/disconnected consumer must not hold a coordinated file indefinitely.
private final class StreamAcknowledgement: @unchecked Sendable {
    private let lock = NSLock(), semaphore = DispatchSemaphore(value: 0)
    private var accepted = false
    private var completed = false
    func finish(_ value: Bool) {
        lock.lock(); defer { lock.unlock() }
        guard !completed else { return }; completed = true; accepted = value; semaphore.signal()
    }
    func wait() throws {
        let deadline = DispatchTime.now() + 15
        while semaphore.wait(timeout: .now() + 0.1) != .success {
            try Task.checkCancellation()
            guard DispatchTime.now() < deadline else { throw CancellationError() }
        }
        lock.lock(); let value = accepted; lock.unlock()
        guard value else { throw CancellationError() }; try Task.checkCancellation()
    }
}

private final class StagingStreamReader: @unchecked Sendable {
    private let source: ThingtimeNodeByteSource
    private var offset: Int64 = 0 // Called serially by the single staging worker.
    init(_ source: ThingtimeNodeByteSource) { self.source = source }
    func read(_ length: Int) throws -> Data {
        let value = StreamDataReply()
        source.read(offset, length: length) { value.finish($0) }
        let data = try value.wait()
        guard data.count == length else { throw CancellationError() }
        offset += Int64(data.count); return data
    }
}
private final class StreamDataReply: @unchecked Sendable {
    private let lock = NSLock(), semaphore = DispatchSemaphore(value: 0)
    private var data: Data?
    func finish(_ value: Data) {
        lock.lock(); defer { lock.unlock() }
        guard data == nil else { return }; data = value; semaphore.signal()
    }
    func wait() throws -> Data {
        let deadline = DispatchTime.now() + 15
        while semaphore.wait(timeout: .now() + 0.1) != .success {
            try Task.checkCancellation()
            guard DispatchTime.now() < deadline else { throw CancellationError() }
        }
        try Task.checkCancellation()
        lock.lock(); defer { lock.unlock() }; return data ?? Data()
    }
}

@MainActor
private final class LocalPairingPresenceGate {
    static let shared = LocalPairingPresenceGate()

    private var presenting = false
	private weak var activeAlert: NSAlert?
	private var timeoutTimer: Timer?

    func confirm(method: String) -> Bool {
        guard !presenting else { return false }
        presenting = true
		defer {
			timeoutTimer?.invalidate()
			timeoutTimer = nil
			activeAlert = nil
			presenting = false
		}

        let alert = NSAlert()
        alert.alertStyle = .warning
        if method == "pairing.unpair" {
            alert.messageText = "Allow Thingtime to unpair this Mac?"
        } else if method.hasPrefix("location.") {
            alert.messageText = "Allow Thingtime to change location sharing on this Mac?"
        } else if method == "permissions.request" {
            alert.messageText = "Allow Thingtime Node to request a macOS permission?"
        } else {
            alert.messageText = "Allow Thingtime to pair this Mac?"
        }
        alert.informativeText = "Only continue if you just requested this action in the Thingtime desktop app."
        alert.addButton(withTitle: "Allow")
        alert.addButton(withTitle: "Cancel")
		activeAlert = alert
		let timeout = ThingtimeNodeXPCRequestPolicy.confirmationTimeoutSeconds(for: method)
		if timeout > 0 {
			timeoutTimer = Timer.scheduledTimer(
				timeInterval: timeout,
				target: self,
				selector: #selector(expireConfirmation(_:)),
				userInfo: nil,
				repeats: false
			)
		}
        NSApp.activate(ignoringOtherApps: true)
        return alert.runModal() == .alertFirstButtonReturn
    }

	@objc private func expireConfirmation(_ timer: Timer) {
		guard presenting, timer === timeoutTimer else { return }
		NSApp.abortModal()
		activeAlert?.window.orderOut(nil)
	}
}

private struct PeerSignatureValidator {
    private let teamIdentifier: String?
    private let allowedIdentifiers: [String]
    private let allowsUnsignedDistribution: Bool

    init() {
        teamIdentifier = Self.currentTeamIdentifier()
        allowsUnsignedDistribution = ProcessInfo.processInfo.environment["THINGTIME_NODE_UNSIGNED_DISTRIBUTION"] == "1"
        let configured = ProcessInfo.processInfo.environment["THINGTIME_NODE_ALLOWED_CLIENT_IDENTIFIERS"]
            .map { $0.split(separator: ",").map { String($0) } }
        allowedIdentifiers = (configured ?? [
            "com.thingtime.desktop",
            "com.thingtime.desktop.node",
            "com.thingtime.desktop.node.bridge"
        ])
            .filter {
                !$0.isEmpty
                    && $0.utf8.count <= 255
                    && $0.range(of: #"^[A-Za-z0-9.-]+$"#, options: .regularExpression) != nil
            }
    }

    func accepts(_ connection: NSXPCConnection) -> Bool {
        guard connection.effectiveUserIdentifier == getuid() else { return false }
        guard !allowedIdentifiers.isEmpty else { return false }

        var guest: SecCode?
        let attributes = [kSecGuestAttributePid as String: NSNumber(value: connection.processIdentifier)] as CFDictionary
        guard SecCodeCopyGuestWithAttributes(nil, attributes, [], &guest) == errSecSuccess,
              let guest else { return false }

        if allowsUnsignedDistribution {
            var requirement: SecRequirement?
            guard SecRequirementCreateWithString("identifier \"com.thingtime.desktop.node.bridge\"" as CFString, [], &requirement) == errSecSuccess,
                  let requirement else { return false }
            return SecCodeCheckValidity(guest, SecCSFlags(rawValue: kSecCSStrictValidate), requirement) == errSecSuccess
        }

        guard let teamIdentifier,
              teamIdentifier.range(of: #"^[A-Z0-9]{10}$"#, options: .regularExpression) != nil else {
            // A Mach service that is not stably signed must not accept control
            // requests from arbitrary same-user processes.
            return false
        }

        var requirement: SecRequirement?
        let identifiers = allowedIdentifiers.map { "identifier \"\($0)\"" }.joined(separator: " or ")
        let source = "anchor apple generic and certificate leaf[subject.OU] = \"\(teamIdentifier)\" and (\(identifiers))" as CFString
        guard SecRequirementCreateWithString(source, [], &requirement) == errSecSuccess,
              let requirement else { return false }
        return SecCodeCheckValidity(guest, [], requirement) == errSecSuccess
    }

    private static func currentTeamIdentifier() -> String? {
        var code: SecCode?
        guard SecCodeCopySelf([], &code) == errSecSuccess, let code else { return nil }
        var staticCode: SecStaticCode?
        guard SecCodeCopyStaticCode(code, [], &staticCode) == errSecSuccess,
              let staticCode else { return nil }
        var information: CFDictionary?
        guard SecCodeCopySigningInformation(staticCode, SecCSFlags(rawValue: kSecCSSigningInformation), &information) == errSecSuccess,
              let dictionary = information as? [String: Any] else { return nil }
        return dictionary[kSecCodeInfoTeamIdentifier as String] as? String
    }
}

private final class XPCListenerDelegate: NSObject, NSXPCListenerDelegate {
    private let service: XPCService
    private let validator = PeerSignatureValidator()

    init(service: XPCService) {
        self.service = service
    }

    func listener(_ listener: NSXPCListener, shouldAcceptNewConnection connection: NSXPCConnection) -> Bool {
        guard validator.accepts(connection) else {
            ThingtimeNodeLog.lifecycle.error("Rejected an XPC connection that did not meet the peer requirement")
            return false
        }
        connection.exportedInterface = ThingtimeNodeXPC.interface()
        connection.exportedObject = service
        connection.resume()
        return true
    }
}

private actor NodeControllerRelay {
    private var controller: ThingtimeNodeController?

    func install(_ controller: ThingtimeNodeController) {
        self.controller = controller
    }

    func dispatch(_ command: LeasedCommand) async -> NodeResponse {
        guard let controller else {
            return .failure(
                id: command.leaseID,
                code: ThingtimeNodeError.commandOutcomeUncertain.code,
                message: "Thingtime was still starting, so the command was not run."
            )
        }
        return await controller.handleLeasedCommand(command)
    }
}

private actor MultiAccountControlPlaneRuntime {
    private struct AccountRuntime {
        let refreshToken: String
        let scheduler: ControlPlaneScheduler
        let liveSync: LiveAISyncCoordinator
        let flushTask: Task<Void, Never>
        let checkIn: @Sendable () async -> NodeCheckIn
        let live: LiveLink
        let watcher: LiveStatusReporter
    }
    private var checkInTask: Task<[NodeCheckIn], Never>?
    private var checkInStartedAt = ContinuousClock.now
    /// Whether the administrator's `mac.node` Automation switch let the
    /// command and status loops run at the last check.
    private var commandsRunning = false

    private let location: DeviceLocationService
    private let baseURL: URL
    private let endpointScope: ThingtimeNodeEndpointScope
    private let credentialStore: any DeviceCredentialStore
    private let telemetry: DeviceTelemetryCollector
    private let connector: ConnectorRuntime
    private let desktopChat: DesktopChatRuntime
    private let controllerRelay: NodeControllerRelay
    private var accounts: [String: AccountRuntime] = [:]

    init(
        baseURL: URL,
        location: DeviceLocationService,
        endpointScope: ThingtimeNodeEndpointScope,
        credentialStore: any DeviceCredentialStore,
        telemetry: DeviceTelemetryCollector,
        connector: ConnectorRuntime,
        desktopChat: DesktopChatRuntime,
        controllerRelay: NodeControllerRelay
    ) {
        self.location = location
        self.baseURL = baseURL
        self.endpointScope = endpointScope
        self.credentialStore = credentialStore
        self.telemetry = telemetry
        self.connector = connector
        self.desktopChat = desktopChat
        self.controllerRelay = controllerRelay
    }

    func reconcile() async throws {
        checkInTask = nil
        let credentials = try await credentialStore.loadAll()
        let desired = Dictionary(uniqueKeysWithValues: credentials.map { ($0.deviceID, $0) })
        try await location.reconcilePairings(Set(desired.keys))

        for deviceID in accounts.keys where desired[deviceID] == nil {
            await stopAccount(deviceID, revoke: true)
        }
        for credential in credentials {
            if let current = accounts[credential.deviceID], current.refreshToken == credential.refreshToken {
                continue
            }
            if accounts[credential.deviceID] != nil { await stopAccount(credential.deviceID) }
            try await startAccount(credential)
        }
    }

    func captureConnectorEvent(_ event: ConnectorEvent) async {
        for (deviceID, runtime) in accounts.sorted(by: { $0.key < $1.key }) {
            do {
                try await runtime.liveSync.bindPairing(deviceID: deviceID)
                _ = try await runtime.liveSync.captureConnectorEvent(event)
            } catch {
                ThingtimeNodeLog.connector.error(
                    "Live AI event capture failed for a paired account: \(error.localizedDescription, privacy: .public)"
                )
            }
        }
    }

    func stop() async {
        for deviceID in Array(accounts.keys) { await stopAccount(deviceID) }
    }

    private func startAccount(_ credential: DeviceCredential) async throws {
        let deviceID = credential.deviceID
        let fixedStore = InMemoryDeviceCredentialStore(credential: credential)
        let client = try ThingtimeAPIClient(baseURL: baseURL, credentialStore: fixedStore)
        let liveSync = try LiveAISyncCoordinator(
            fileURL: endpointScope.liveAIJournalFileURL(deviceID: deviceID)
        ) { body in
            try await client.syncLiveAI(body)
        }
        try await liveSync.bindPairing(deviceID: deviceID)

        let telemetry = telemetry
        let connector = connector
        let desktopChat = desktopChat
        let controllerRelay = controllerRelay
        let location = location
        let heartbeat: @Sendable () async -> DeviceHeartbeat = {
            await DeviceHeartbeat(
                deviceID: deviceID,
                telemetry: telemetry.snapshot(),
                connector: connector.health(),
                connectorProjects: connector.cachedProjectReferences(),
                additionalConnectors: desktopChat.connectorStates()
            )
        }
        let origin = baseURL
        // One switch covers location history of every device.
        let publishLocation: @Sendable () async -> Void = {
            guard await ThingtimeAutomationSwitches.shared.isEnabled("iphone.location", origin: origin) else { return }
            await location.publish(client: client, deviceID: deviceID)
        }
        let scheduler = ControlPlaneScheduler(
            client: client,
            hooks: ControlPlaneSchedulerHooks(
                makeHeartbeat: {
                    await publishLocation()
                    return await heartbeat()
                },
                dispatchCommand: { command in
                    let response = await controllerRelay.dispatch(command)
                    do {
                        _ = try await liveSync.captureSuccessfulLeasedResponse(command: command, response: response)
                    } catch {
                        ThingtimeNodeLog.connector.error(
                            "Live AI command capture failed for a paired account: \(error.localizedDescription, privacy: .public)"
                        )
                    }
                    return response
                },
                reportError: { error in
                    ThingtimeNodeLog.lifecycle.error(
                        "Control-plane cycle failed for a paired account: \(error.localizedDescription, privacy: .public)"
                    )
                }
            )
        )
        let flushTask = Task {
            while !Task.isCancelled {
                let retryDelay: Duration
                do {
                    _ = try await liveSync.flush(maximumRequests: 8)
                    retryDelay = .seconds(2)
                } catch {
                    ThingtimeNodeLog.connector.error(
                        "Live AI sync failed for a paired account; the durable outbox will retry: \(error.localizedDescription, privacy: .public)"
                    )
                    retryDelay = .seconds(10)
                }
                do {
                    try await Task.sleep(for: retryDelay)
                } catch {
                    return
                }
            }
        }
        let checkIn: @Sendable () async -> NodeCheckIn = {
            // Not awaited: Core Location can take 15 seconds, and the status report must not wait.
            Task { await publishLocation() }
            return await NodeCheckIn.send(deviceID: deviceID) { try await client.sendHeartbeat(heartbeat()) }
        }
        let watcher = LiveStatusReporter {
            _ = await checkIn()
            // Also collects a command whose cue was lost.
            Task { await scheduler.drain() }
        }
        let live = LiveLink(ticket: { try await client.liveTicket(deviceID: deviceID) }) { event in
            switch event {
            // Not awaited: a long command must not hold up the next cue.
            case .connected, .commands: Task { await scheduler.drain() }
            case let .watched(on): await watcher.set(on)
            }
        }
        accounts[deviceID] = AccountRuntime(
            refreshToken: credential.refreshToken,
            scheduler: scheduler,
            liveSync: liveSync,
            flushTask: flushTask,
            checkIn: checkIn,
            live: live,
            watcher: watcher
        )
        if await ThingtimeAutomationSwitches.shared.isEnabled("mac.node", origin: baseURL) {
            await scheduler.start()
            commandsRunning = true
        } else {
            commandsRunning = false
            ThingtimeNodeLog.lifecycle.info("Remote commands and status reports are off (Admin → Automation → Mac Thingtime Node).")
        }
        await linkAccounts()
    }

    /// Opens a fresh live link for every account while the repeating loop is
    /// off and `mac.live` is on; closes them otherwise.
    private func linkAccounts() async {
        let liveOn = await ThingtimeAutomationSwitches.shared.isEnabled("mac.live", origin: baseURL)
        let enabled = liveOn && !commandsRunning
        for runtime in accounts.values {
            if enabled { await runtime.live.restart() } else { await runtime.live.stop() }
        }
    }

    /// Re-reads the `mac.node` switch (on wake) and starts or stops the
    /// command, status and location loops of every paired account to match.
    func applyAutomationSwitch() async {
        let enabled = await ThingtimeAutomationSwitches.shared.isEnabled("mac.node", origin: baseURL)
        guard enabled != commandsRunning else { return }
        commandsRunning = enabled
        // `checkInAfterEvent` follows every wake and opens the link again.
        if enabled { for runtime in accounts.values { await runtime.live.stop() } }
        for runtime in accounts.values {
            if enabled { await runtime.scheduler.start() } else { await runtime.scheduler.stop() }
        }
        ThingtimeNodeLog.lifecycle.info("Remote commands and status reports turned \(enabled ? "on" : "off", privacy: .public) by Admin → Automation.")
    }

    /// Sends one status report per paired device. Requests within 15 seconds
    /// share a report. A single named device is always checked afresh.
    func checkIn(_ deviceID: String? = nil) async -> [NodeCheckIn] {
        if let deviceID {
            guard let runtime = accounts[deviceID] else { return [] }
            return [await runtime.checkIn()]
        }
        if let checkInTask, ContinuousClock.now - checkInStartedAt < .seconds(15) { return await checkInTask.value }
        let reports = accounts.sorted(by: { $0.key < $1.key }).map(\.value.checkIn)
        let task = Task {
            await withTaskGroup(of: NodeCheckIn.self) { group in
                for report in reports { group.addTask { await report() } }
                return await group.reduce(into: [NodeCheckIn]()) { $0.append($1) }.sorted { $0.deviceID < $1.deviceID }
            }
        }
        checkInTask = task
        checkInStartedAt = ContinuousClock.now
        let results = await task.value
        // A failed report must not block the retry that follows a reconnect.
        if checkInTask == task, results.contains(where: { $0.outcome == .failed }) { checkInTask = nil }
        ThingtimeNodeLog.lifecycle.info(
            "Status report: \(results.map(\.outcome.rawValue).joined(separator: ", "), privacy: .public)"
        )
        return results
    }

    /// Reports status on a real event (start, wake, reconnect, pairing). The
    /// repeating loop already reports when the `mac.node` switch is on.
    func checkInAfterEvent() async {
        guard !commandsRunning else { return }
        _ = await checkIn()
        await linkAccounts()
    }

    /// Tells pages this Mac is going, rather than leaving a silent socket.
    func closeLinksForSleep() async {
        for runtime in accounts.values { await runtime.live.stop() }
    }

    private func stopAccount(_ deviceID: String, revoke: Bool = false) async {
        guard let runtime = accounts.removeValue(forKey: deviceID) else { return }
        if revoke { try? await location.revoke(deviceID: deviceID) }
        else { await location.suspend() }
        runtime.flushTask.cancel()
        await runtime.live.stop()
        await runtime.watcher.set(false)
        await runtime.scheduler.stop()
        await runtime.flushTask.value
    }
}

@MainActor
private final class AppDelegate: NSObject, NSApplicationDelegate {
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    // Construct telemetry with the delegate, before NSApplication begins its
    // launch notifications. An agent restarted inside an inactive/locked Aqua
    // session then observes sessionDidResignActive before did-finish instead of
    // briefly treating that session as unlocked.
    private let telemetry = DeviceTelemetryCollector()
    private var controller: ThingtimeNodeController?
    private var connectorRuntime: ConnectorRuntime?
    private var desktopChatRuntime: DesktopChatRuntime?
    private var controlPlaneRuntime: MultiAccountControlPlaneRuntime?
    private var wakeObservers: [NSObjectProtocol] = []
    private let networkMonitor = NWPathMonitor()
    private var liveSyncEventTask: Task<Void, Never>?
    private var desktopChatEventTask: Task<Void, Never>?
    private var listener: NSXPCListener?
    private var listenerDelegate: XPCListenerDelegate?
    private var summaryItem: NSMenuItem?
    private let launchdManaged = ProcessInfo.processInfo.environment["THINGTIME_NODE_MACH_SERVICE"] == "1"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        telemetry.establishSessionActivityAfterApplicationLaunch()
        configureMenu()
        do {
            let telemetry = self.telemetry
            let baseURL = try apiBaseURL()
            let endpointScope = try ThingtimeNodeEndpointScope(baseURL: baseURL)
            let journal = try CommandJournal(fileURL: endpointScope.commandJournalFileURL())
            let credentialStore = KeychainDeviceCredentialStore(
                account: endpointScope.credentialAccount,
                legacyAccount: endpointScope.legacyCredentialAccount
            )
            let pairing = PairingManager(store: credentialStore)
            let connectorConfiguration = try connectorConfiguration()
            let connector = ConnectorRuntime(configuration: connectorConfiguration)
            let desktopChat = DesktopChatRuntime(
                connector: DesktopChatAccessibilityConnector(
                    backend: SystemDesktopChatAccessibilityBackend()
                )
            )
            let actionExecutor = SafeActionExecutor(telemetry: telemetry)
            let apiClient = try ThingtimeAPIClient(
                baseURL: endpointScope.canonicalBaseURL,
                credentialStore: credentialStore
            )
            let location = try DeviceLocationService(fileURL: endpointScope.commandJournalFileURL().deletingLastPathComponent()
                .appendingPathComponent("location-" + endpointScope.identifier + ".json"))
            let controllerRelay = NodeControllerRelay()
            let controlPlaneRuntime = MultiAccountControlPlaneRuntime(
                baseURL: endpointScope.canonicalBaseURL,
                location: location,
                endpointScope: endpointScope,
                credentialStore: credentialStore,
                telemetry: telemetry,
                connector: connector,
                desktopChat: desktopChat,
                controllerRelay: controllerRelay
            )
            let folderDialogs = MacFolderSyncDialogs()
            let folderConditions = MacSyncConditions()
            let folderSync = try MacFolderSync(origin: endpointScope.canonicalBaseURL,
                store: MobileFolderStore(),
                staging: MobileSyncStaging(directory: endpointScope.commandJournalFileURL().deletingLastPathComponent()
                    .appendingPathComponent("FolderSync-v1-" + endpointScope.identifier, isDirectory: true)),
                trash: MobileSyncTrash(directory: endpointScope.commandJournalFileURL().deletingLastPathComponent()
                    .appendingPathComponent("FolderSyncTrash-v1-" + endpointScope.identifier, isDirectory: true)),
                verify: { owner, device in try await apiClient.verifyFileSyncIdentity(ownerID: owner, deviceID: device) },
                choose: { try await folderDialogs.choose() }, approve: { try await folderDialogs.approve($0) },
                chooseSource: { try await folderDialogs.chooseSource() },
                approveTrash: { try await folderDialogs.approve($0, allowTrash: true) },
                approveRestore: { try await folderDialogs.restore($0, request: $1) },
                cancelDialog: { folderDialogs.cancel() }, conditions: { folderConditions.snapshot() })
            let controller = ThingtimeNodeController(
                journal: journal,
                folderSync: folderSync,
                location: location,
                alerts: DeviceAlertService(),
                pairing: pairing,
                connector: connector,
                telemetry: telemetry,
                actionExecutor: actionExecutor,
                controlPlaneClient: apiClient,
                desktopChat: desktopChat,
                pairingScopeChanged: { _ in
                    await folderSync.suspend()
                    try await controlPlaneRuntime.reconcile()
                    if try await pairing.status().paired == false {
                        await desktopChat.clearActiveSessions()
                    }
                    Task { await controlPlaneRuntime.checkInAfterEvent() }
                },
                checkIn: { await controlPlaneRuntime.checkIn($0) }
            )
            self.controller = controller
            connectorRuntime = connector
            desktopChatRuntime = desktopChat
            self.controlPlaneRuntime = controlPlaneRuntime
            if ProcessInfo.processInfo.environment["THINGTIME_NODE_MACH_SERVICE"] == "1" {
                let service = XPCService(controller: controller)
                let delegate = XPCListenerDelegate(service: service)
                let listener = NSXPCListener(machServiceName: ThingtimeNodeXPC.machServiceName)
                listener.delegate = delegate
                listener.resume()
                self.listener = listener
                self.listenerDelegate = delegate
            }
            let networkMonitor = networkMonitor
            networkMonitor.pathUpdateHandler = { path in
                guard path.status == .satisfied else { return }
                Task { await controlPlaneRuntime.checkInAfterEvent() }
            }
            liveSyncEventTask = Task {
                do {
                    await controllerRelay.install(controller)
                    try await controlPlaneRuntime.reconcile()
                } catch {
                    ThingtimeNodeLog.connector.error(
                        "Paired account runtime setup failed closed: \(error.localizedDescription, privacy: .public)"
                    )
                    return
                }
                // Reports the current path at once, then again after each reconnect.
                networkMonitor.start(queue: .main)
                let events = await connector.events()
                if connectorConfiguration != nil {
                    do {
                        try await connector.start()
                        try await connector.refreshProjectReferences()
                    } catch {
                        ThingtimeNodeLog.connector.error("Connector startup failed: \(error.localizedDescription, privacy: .public)")
                    }
                }
                for await event in events {
                    if Task.isCancelled { return }
                    await controlPlaneRuntime.captureConnectorEvent(event)
                }
            }
            desktopChatEventTask = Task {
                let events = await desktopChat.events()
                await desktopChat.startMonitoring()
                for await event in events {
                    if Task.isCancelled { return }
                    await controlPlaneRuntime.captureConnectorEvent(event)
                }
            }
            // No timer re-checks the Automation switch: the Mac waking up is
            // the cue to apply an administrator's change.
            wakeObservers = [NSWorkspace.didWakeNotification, NSWorkspace.screensDidWakeNotification].map { name in
                NSWorkspace.shared.notificationCenter.addObserver(forName: name, object: nil, queue: .main) { _ in
                    Task {
                        await controlPlaneRuntime.applyAutomationSwitch()
                        await controlPlaneRuntime.checkInAfterEvent()
                    }
                }
            }
            wakeObservers.append(NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { _ in
                Task { await controlPlaneRuntime.closeLinksForSleep() }
            })
            refreshStatus(nil)
            ThingtimeNodeLog.lifecycle.info("Thingtime Node started")
        } catch {
            summaryItem?.title = ThingtimeStatusMenuCopy.unavailable
            ThingtimeNodeLog.lifecycle.error("Thingtime Node setup failed: \(error.localizedDescription, privacy: .public)")
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        listener?.invalidate()
        networkMonitor.cancel()
        liveSyncEventTask?.cancel()
        desktopChatEventTask?.cancel()
        let controlPlaneRuntime = controlPlaneRuntime
        let connector = connectorRuntime
        let desktopChat = desktopChatRuntime
        Task {
            await controlPlaneRuntime?.stop()
            await connector?.stop()
            await desktopChat?.stopMonitoring(clearSessions: true)
        }
        ThingtimeNodeLog.lifecycle.info("Thingtime Node stopped")
    }

    private func configureMenu() {
        let environment = ProcessInfo.processInfo.environment
        let iconID = ThingtimeMenuBarIconID(environmentValue: environment["THINGTIME_NODE_MENU_BAR_ICON"])
        let image = ThingtimeMenuBarIconRenderer.image(
            id: iconID,
            customPath: environment["THINGTIME_NODE_MENU_BAR_CUSTOM_ICON_PATH"]
        )
        statusItem.length = image.size.width + 8
        statusItem.button?.title = ""
        statusItem.button?.image = image
        statusItem.button?.imagePosition = .imageOnly
        statusItem.button?.setAccessibilityLabel("Thingtime")
        let menu = NSMenu()
        let summary = NSMenuItem(title: ThingtimeStatusMenuCopy.starting, action: nil, keyEquivalent: "")
        summary.isEnabled = false
        menu.addItem(summary)
        summaryItem = summary
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: ThingtimeStatusMenuCopy.refreshStatus, action: #selector(refreshStatus(_:)), keyEquivalent: "r"))
        menu.addItem(NSMenuItem(title: ThingtimeStatusMenuCopy.openThingtime, action: #selector(openThingtime(_:)), keyEquivalent: "o"))
        menu.addItem(NSMenuItem(title: ThingtimeStatusMenuCopy.aboutThingtime, action: #selector(showAbout(_:)), keyEquivalent: ""))
        menu.addItem(.separator())
        if launchdManaged {
            menu.addItem(NSMenuItem(title: ThingtimeStatusMenuCopy.restartThingtime, action: #selector(restart(_:)), keyEquivalent: ""))
        }
        menu.addItem(NSMenuItem(title: ThingtimeStatusMenuCopy.quitThingtime, action: #selector(quit(_:)), keyEquivalent: "q"))
        menu.items.forEach { $0.target = self }
        statusItem.menu = menu
    }

    @objc private func showAbout(_ sender: Any?) {
        let info = ThingtimeNodeAboutInfo(bundleInfo: Bundle.main.infoDictionary ?? [:])
        NSApp.activate(ignoringOtherApps: true)
        NSApp.orderFrontStandardAboutPanel(options: [
            .applicationName: "Thingtime Node",
            .applicationVersion: info.version,
            .version: info.build,
            .credits: NSAttributedString(string: info.details)
        ])
    }

    @objc private func refreshStatus(_ sender: Any?) {
        guard let controller else { return }
        Task {
            let response = await controller.handle(NodeRequest(method: "node.status"))
            if response.ok, let status = try? response.result?.decode(NodeStatus.self) {
                summaryItem?.title = ThingtimeStatusMenuCopy.healthy(accountCount: status.pairing.deviceIDs.count)
            } else {
                summaryItem?.title = ThingtimeStatusMenuCopy.degraded
            }
        }
    }

    @objc private func openThingtime(_ sender: Any?) {
        guard let url = URL(string: "things", relativeTo: try? apiBaseURL()) else { return }
        NSWorkspace.shared.open(url)
    }

    @objc private func restart(_ sender: Any?) {
        NSApp.terminate(nil)
    }

    @objc private func quit(_ sender: Any?) {
        guard launchdManaged else {
            NSApp.terminate(nil)
            return
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        process.arguments = ["bootout", "gui/\(getuid())/com.thingtime.desktop.node"]
        do {
            try process.run()
        } catch {
            summaryItem?.title = ThingtimeStatusMenuCopy.couldNotQuit
            ThingtimeNodeLog.lifecycle.error(
                "Thingtime could not stop its login service: \(error.localizedDescription, privacy: .public)"
            )
        }
    }

    private func connectorConfiguration() throws -> ConnectorRuntimeConfiguration? {
        let environment = ProcessInfo.processInfo.environment
        guard let path = environment["THINGTIME_NODE_CONNECTOR_EXECUTABLE"], !path.isEmpty else { return nil }
        let decoder = JSONDecoder()
        let arguments: [String]
        if let json = environment["THINGTIME_NODE_CONNECTOR_ARGUMENTS_JSON"]?.data(using: .utf8) {
            arguments = try decoder.decode([String].self, from: json)
        } else {
            arguments = []
        }
        let childEnvironment: [String: String]
        if let json = environment["THINGTIME_NODE_CONNECTOR_ENV_JSON"]?.data(using: .utf8) {
            childEnvironment = try decoder.decode([String: String].self, from: json)
        } else {
            childEnvironment = [:]
        }
        return try ConnectorRuntimeConfiguration(
            executableURL: URL(fileURLWithPath: path),
            arguments: arguments,
            environment: childEnvironment
        )
    }

    private func apiBaseURL() throws -> URL {
        let rawValue = ProcessInfo.processInfo.environment["THINGTIME_NODE_API_BASE_URL"]
            ?? "https://thingtime.com/"
        guard var components = URLComponents(string: rawValue),
              components.query == nil,
              components.fragment == nil else {
            throw ThingtimeAPIClientError.invalidBaseURL
        }
        if components.path.isEmpty { components.path = "/" }
        guard components.path.hasSuffix("/"), let url = components.url else {
            throw ThingtimeAPIClientError.invalidBaseURL
        }
        return url
    }
}

@main
private enum ThingtimeNodeApplication {
    @MainActor
    static func main() {
        if Bundle.main.object(forInfoDictionaryKey: "ThingtimeNodeElectronManaged") as? Bool == true,
           ProcessInfo.processInfo.environment["THINGTIME_NODE_MACH_SERVICE"] != "1" {
            // System Settings may relaunch a TCC client through LaunchServices.
            // The Electron-embedded helper is launchd-owned, so that unmanaged
            // copy exits before creating a second menu item or control loop.
            exit(EXIT_SUCCESS)
        }
        let application = NSApplication.shared
        let delegate = AppDelegate()
        application.delegate = delegate
        application.run()
    }
}
