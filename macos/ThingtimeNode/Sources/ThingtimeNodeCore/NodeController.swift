import Foundation
import AppleFileSync

public struct NodeStatus: Codable, Equatable, Sendable {
    public let service: String
    public let pairing: PairingStatus
    public let recoverablePairing: Bool
    public let connector: ConnectorRuntimeHealth
    public let permissions: PermissionPreflight
    public let journalEntryCount: Int

    public init(
        service: String,
        pairing: PairingStatus,
        recoverablePairing: Bool,
        connector: ConnectorRuntimeHealth,
        permissions: PermissionPreflight,
        journalEntryCount: Int
    ) {
        self.service = service
        self.pairing = pairing
        self.recoverablePairing = recoverablePairing
        self.connector = connector
        self.permissions = permissions
        self.journalEntryCount = journalEntryCount
    }
}

public actor ThingtimeNodeController {
    private struct PairingClaimParameters: Decodable {
        let pairingSecret: String
    }

    private struct PermissionRequestParameters: Decodable {
        let kind: ThingtimePermissionKind
    }

    private struct ActionEnvelope: Codable {
        let action: SafeActionRequest
        let context: SafeActionContext
    }

    private struct ConnectorSendParameters: Decodable {
        let operation: String
        let payload: JSONValue
    }

    private struct DesktopChatSendParameters: Decodable {
        let connectorID: String
        let operation: String
        let payload: JSONValue
        let explicitlyApproved: Bool
        let sessionLocked: Bool
    }

    private static let connectorID = "codex-app-server"
    private static let maximumPairingAttempts = 3
    private static let basePairingCapabilities = [
        "filesystem.v1",
        "script.bash.v1",
        "ai.session.create",
        "ai.session.interrupt",
        "ai.session.list",
        "ai.session.message",
        "ai.session.read",
        "apps.launch",
        "apps.quit",
        "apps.force-quit",
        "apps.read",
        "approvals.respond",
        "device.lock.read",
        "system.lock",
        "system.power.sleep",
        "system.display.off",
        "system.display.on",
        "system.volume.read",
        "system.volume.write",
        "system.audio.mute.write",
        "system.audio.input.volume.write",
        "system.audio.input.mute.write",
        "system.audio.output.write",
        "system.audio.input.write",
        "system.audio.sound-effects.volume.write",
        "system.audio.sound-effects.mute.write",
        "system.audio.sound-effects-output.write",
        "system.wifi.connect",
        "system.wifi.disconnect",
        "system.wifi.power.write",
        "system.display.read",
        "system.display.mode.write",
        "system.display.layout.write",
        "system.display.mirroring.write",
        "system.printers.read",
        "system.printer.default.write",
        "system.camera.read",
        "system.camera.preferred.write",
        "system.bluetooth.read",
        "system.bluetooth.device.connection.write",
        "system.vpn.read",
        "system.vpn.connection.write",
        "system.power.battery.read",
        "system.power.idle-sleep-prevention.write",
        "system.power.idle-timer.read",
        "system.power.idle-timer.write",
        "system.policy.airdrop.profile.write",
        "system.policy.camera.profile.write",
        "system.media.apple-music.read",
        "system.media.apple-music.playback.write",
        "system.media.apple-music.volume.write",
        "system.media.spotify.read",
        "system.media.spotify.playback.write",
        "system.media.spotify.volume.write",
        "system.media.chrome-youtube.read",
        "system.media.chrome-youtube.volume.write",
        "screen.view",
        "input.pointer.write",
        "input.keyboard.write",
        "system.power.restart",
        "system.power.shutdown",
        "system.session.logout",
        "apps.visibility"
    ]
    private static let connectorMethods: Set<String> = [
        "session.list",
        "session.read",
        "session.create",
        "session.send",
        "session.interrupt",
        "approval.respond"
    ]

    private static let readMethods: Set<String> = [
        "node.status",
        "node.check-in",
        "location.status",
        "telemetry.snapshot",
        "telemetry.battery",
        "permissions.preflight",
        "pairing.status",
        "pairing.begin",
        "connector.health",
        "action.evaluate",
        "command.status"
    ]

    private static let mutatingMethods: Set<String> = [
        "pairing.claim",
        "pairing.resume",
        "pairing.unpair",
        "pairing.forget",
        "permissions.request",
        "location.set-enabled",
        "location.request-permission",
        "location.request-notification-permission",
        "location.open-settings",
        "action.execute",
        "connector.start",
        "connector.stop",
        "connector.send",
        "desktop-chat.send"
    ]

    private let alerts: DeviceAlertService?
    private let location: DeviceLocationService?
    private let folderSync: MacFolderSync?
    private let journal: CommandJournal
    private let pairing: PairingManager
    private let connector: ConnectorRuntime
    private let telemetry: any DeviceTelemetryProviding
    private let actionExecutor: SafeActionExecutor
    private let controlPlaneClient: (any ControlPlaneClient)?
    private let desktopChat: DesktopChatRuntime?
    private let pairingScopeChanged: @Sendable (String?) async throws -> Void
    /// Reports status for one device entry, or for all of them when nil.
    private let checkIn: @Sendable (String?) async -> [NodeCheckIn]

    public init(
        journal: CommandJournal,
        folderSync: MacFolderSync? = nil,
        location: DeviceLocationService? = nil,
        alerts: DeviceAlertService? = nil,
        pairing: PairingManager,
        connector: ConnectorRuntime,
        telemetry: any DeviceTelemetryProviding,
        actionExecutor: SafeActionExecutor,
        controlPlaneClient: (any ControlPlaneClient)? = nil,
        desktopChat: DesktopChatRuntime? = nil,
        pairingScopeChanged: @escaping @Sendable (String?) async throws -> Void = { _ in },
        checkIn: @escaping @Sendable (String?) async -> [NodeCheckIn] = { _ in [] }
    ) {
        self.alerts = alerts
        self.location = location
        self.folderSync = folderSync
        self.journal = journal
        self.pairing = pairing
        self.connector = connector
        self.telemetry = telemetry
        self.actionExecutor = actionExecutor
        self.controlPlaneClient = controlPlaneClient
        self.desktopChat = desktopChat
        self.pairingScopeChanged = pairingScopeChanged
        self.checkIn = checkIn
    }

    public func handleLocalFolderSync(_ request: NodeRequest, stream: (@Sendable (Data) throws -> Void)? = nil, receive: (@Sendable (Int) throws -> Data)? = nil, batchCallback: (@Sendable (JSONValue, TimeInterval) async throws -> JSONValue)? = nil) async -> NodeResponse {
        guard request.method == "folder-sync.request", let folderSync else {
            return .failure(id: request.id, code: "unsupported_feature", message: "This node does not support local folder sync.")
        }
        do { return .success(id: request.id, result: try await folderSync.handle(request.parameters, stream: stream, receive: receive, batchCallback: batchCallback)) }
        catch let error as FolderReconnectFailure {
            return .failure(id: request.id, code: "folder_volume_retry", message: error.localizedDescription)
        }
        catch let error as MobileFolderStore.Failure { return .failure(id: request.id, code: "folder_unavailable", message: error.localizedDescription) }
        catch is CancellationError { return .failure(id: request.id, code: "cancelled", message: "Folder access was cancelled.") }
        catch where MacFolderSync.identityVerificationIsTransient(error) {
            // Electron IPC preserves messages, but may drop custom Error fields.
            // This fixed marker carries no upstream error text or private data.
            return .failure(id: request.id, code: "folder_identity_retry", message: "[folder_identity_retry] Folder identity verification is temporarily unavailable. Retry after reconnecting.")
        }
        catch { return .failure(id: request.id, code: "folder_unavailable", message: "Folder access could not be verified. Check pairing, consent and the selected account.") }
    }

    public func handle(_ request: NodeRequest) async -> NodeResponse {
        do {
            // Local signed XPC only. Profile changes are revision-checked in the
            // runtime and secrets must never enter the durable command journal.
            if request.method == "local-ai-proxy.manage" {
                let reply = try await connector.send(ConnectorCommand(
                    id: request.id,
                    operation: "local-ai-proxy/manage",
                    payload: request.parameters
                ))
                if let error = reply.error {
                    return .failure(id: request.id, code: error.code, message: error.message)
                }
                guard reply.ok, let result = reply.result else {
                    throw ThingtimeNodeError.connectorProtocol("Local AI proxy did not return a result.")
                }
                return .success(id: request.id, result: result)
            }
            if request.method == "device-things.save" {
                return await saveDeviceThings(request)
            }
            if Self.readMethods.contains(request.method) {
                return try await executeRead(request)
            }
            if Self.mutatingMethods.contains(request.method) {
                return try await executeJournaled(request)
            }
            throw ThingtimeNodeError.invalidRequest("Unknown node method: \(request.method)")
        } catch let error as ThingtimeNodeError {
            return .failure(id: request.id, code: error.code, message: error.localizedDescription)
        } catch {
            return .failure(id: request.id, code: "internal_error", message: "The node could not complete the request.")
        }
    }

    public func handleLeasedCommand(_ command: LeasedCommand) async -> NodeResponse {
        if ["notification.show", "media.play", "media.prepare"].contains(command.method) {
            return await handleAlert(command)
        }
        do {
            let request = try await request(for: command)
            return await handle(request)
        } catch {
            return failureResponse(requestID: command.leaseID, error: error)
        }
    }

    private func handleAlert(_ command: LeasedCommand) async -> NodeResponse {
        do {
            guard let alerts, let client = controlPlaneClient as? ThingtimeAPIClient else { throw ThingtimeNodeError.invalidRequest("Alerts are unavailable.") }
            let encoder = JSONEncoder(); encoder.outputFormatting = [.sortedKeys]
            let payload = try encoder.encode(JSONValue.object(["method": .string(command.method), "input": command.parameters, "deviceId": command.deviceID.map(JSONValue.string) ?? .null]))
            switch try await journal.begin(commandId: command.commandID, payload: payload) {
            case .replay(let outcome): return outcome.response(requestId: command.leaseID)
            case .inProgress: throw ThingtimeNodeError.commandInProgress
            case .uncertain: throw ThingtimeNodeError.commandOutcomeUncertain
            case .execute(let hash):
                do {
                    let result = try await alerts.execute(command, client: client)
                    let response = NodeResponse.success(id: command.leaseID, result: result)
                    try await journal.finish(commandId: command.commandID, payloadHash: hash, outcome: JournaledOutcome(response: response))
                    return response
                } catch {
                    // Every uncertain audible delivery remains review-only, including crashes during execution.
                    try await journal.markUncertain(commandId: command.commandID, payloadHash: hash)
                    throw error
                }
            }
        } catch { return failureResponse(requestID: command.leaseID, error: error) }
    }

    private func executeRead(_ request: NodeRequest) async throws -> NodeResponse {
        let result: JSONValue
        switch request.method {
        case "location.status":
            guard let location, let client = controlPlaneClient as? ThingtimeAPIClient,
                  let deviceID = request.parameters.objectValue?["deviceId"]?.stringValue,
                  let ownerID = request.parameters.objectValue?["ownerId"]?.stringValue else { throw ThingtimeNodeError.invalidRequest("Location requires a paired deviceId.") }
            try await client.verifyFileSyncIdentity(ownerID: ownerID, deviceID: deviceID)
            result = await location.status(deviceID: deviceID)
        case "node.status":
            let status = try await NodeStatus(
                service: "running",
                pairing: pairing.status(),
                recoverablePairing: pairing.hasRecoverablePairing(),
                connector: connector.health(),
                permissions: telemetry.permissionPreflight(),
                journalEntryCount: journal.count()
            )
            result = try JSONValue.from(status)
        case "node.check-in":
            result = try await JSONValue.from(checkIn(nil))
        case "telemetry.snapshot":
            result = try await JSONValue.from(telemetry.snapshot())
        case "telemetry.battery":
            result = .object(["battery": try await JSONValue.from(telemetry.batterySnapshot())])
        case "permissions.preflight":
            result = try await JSONValue.from(telemetry.permissionPreflight())
        case "pairing.status":
            result = try await JSONValue.from(pairing.status())
        case "pairing.begin":
            result = try await JSONValue.from(pairing.begin())
        case "connector.health":
            result = try await JSONValue.from(connector.health())
        case "action.evaluate":
            let envelope = try request.parameters.decode(ActionEnvelope.self)
            let decision = await actionExecutor.evaluate(action: envelope.action, context: envelope.context)
            result = try JSONValue.from(decision)
        case "command.status":
            let object = try requireObject(request.parameters)
            guard let commandID = object["commandId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("command.status requires commandId.")
            }
            if let entry = await journal.entry(commandId: commandID) {
                result = try JSONValue.from(entry)
            } else {
                result = .null
            }
        default:
            throw ThingtimeNodeError.invalidRequest("Unknown read method.")
        }
        return .success(id: request.id, result: result)
    }

    private func executeJournaled(_ request: NodeRequest) async throws -> NodeResponse {
        guard let commandID = request.commandId else { throw ThingtimeNodeError.commandIdRequired }
        let payload = try request.canonicalCommandPayload
        let isExactlyRetryablePairing = request.method == "pairing.claim" || request.method == "pairing.resume"
        switch try await journal.begin(
            commandId: commandID,
            payload: payload,
            retryableOnRecovery: isExactlyRetryablePairing
        ) {
        case let .replay(outcome):
            try await clearCompletedPairingClaimIfNeeded(request)
            return outcome.response(requestId: request.id)
        case .inProgress:
            throw ThingtimeNodeError.commandInProgress
        case .uncertain:
            throw ThingtimeNodeError.commandOutcomeUncertain
        case let .execute(payloadHash):
            do {
                let response = try await executeMutation(request, commandID: commandID)
                try await journal.finish(
                    commandId: commandID,
                    payloadHash: payloadHash,
                    outcome: JournaledOutcome(response: response)
                )
                try await clearCompletedPairingClaimIfNeeded(request)
                return response
            } catch ThingtimeAPIClientError.pairingClaimOutcomeUncertain {
                try await journal.resetRetryable(commandId: commandID, payloadHash: payloadHash)
                throw ThingtimeNodeError.pairingClaimRetryable
            } catch let error as ThingtimeNodeError where error == .commandOutcomeUncertain {
                try await journal.markUncertain(commandId: commandID, payloadHash: payloadHash)
                throw error
            } catch {
                let response = failureResponse(requestID: request.id, error: error)
                try await journal.finish(
                    commandId: commandID,
                    payloadHash: payloadHash,
                    outcome: JournaledOutcome(response: response)
                )
                return response
            }
        }
    }

    private func executeMutation(_ request: NodeRequest, commandID: String) async throws -> NodeResponse {
        let result: JSONValue
        switch request.method {
        case "location.set-enabled", "location.request-permission", "location.request-notification-permission", "location.open-settings":
            guard let location, let client = controlPlaneClient as? ThingtimeAPIClient,
                  let deviceID = request.parameters.objectValue?["deviceId"]?.stringValue,
                  let ownerID = request.parameters.objectValue?["ownerId"]?.stringValue else { throw ThingtimeNodeError.invalidRequest("Location requires a paired deviceId.") }
            try await client.verifyFileSyncIdentity(ownerID: ownerID, deviceID: deviceID)
            if request.method == "location.set-enabled" {
                guard case let .bool(enabled) = request.parameters.objectValue?["enabled"] else { throw ThingtimeNodeError.invalidRequest("Location requires enabled.") }
                try await location.setEnabled(enabled, deviceID: deviceID)
            } else if request.method == "location.open-settings" { await location.openSettings()
            } else if request.method == "location.request-notification-permission" {
                guard let alerts else { throw ThingtimeNodeError.invalidRequest("Notifications unavailable.") }; _ = try await alerts.requestPermission()
            } else { await location.requestPermission() }
            result = await location.status(deviceID: deviceID)
        case "pairing.claim":
            guard let controlPlaneClient else {
                throw ThingtimeNodeError.invalidRequest("This node has no Thingtime API connection configured.")
            }
            let parameters = try request.parameters.decode(PairingClaimParameters.self)
            result = try await JSONValue.from(executePairingClaim(
                pairingSecret: parameters.pairingSecret,
                client: controlPlaneClient
            ))
        case "pairing.resume":
            guard let controlPlaneClient else {
                throw ThingtimeNodeError.invalidRequest("This node has no Thingtime API connection configured.")
            }
            let parameters = try requireObject(request.parameters)
            guard parameters.isEmpty else {
                throw ThingtimeNodeError.invalidRequest("pairing.resume does not accept parameters.")
            }
            let pairingSecret = try await pairing.pendingPairingSecretForResume()
            result = try await JSONValue.from(executePairingClaim(
                pairingSecret: pairingSecret,
                client: controlPlaneClient
            ))
        case "pairing.unpair":
            let status = try await pairing.unpair()
            try await pairingScopeChanged(nil)
            result = try JSONValue.from(status)
        case "pairing.forget":
            guard let deviceID = request.parameters.objectValue?["deviceID"]?.stringValue,
                  try await pairing.status().deviceIDs.contains(deviceID) else {
                throw ThingtimeNodeError.invalidRequest("This Mac holds no pairing for that device.")
            }
            // Only a credential the account already refuses may be removed
            // without asking the person at this Mac.
            guard await checkIn(deviceID).first?.outcome == .revoked else {
                throw ThingtimeNodeError.invalidRequest("That device is still connected or could not be checked. Disconnect it, then try again.")
            }
            let status = try await pairing.forget(deviceID: deviceID)
            try await pairingScopeChanged(nil)
            result = try JSONValue.from(status)
        case "permissions.request":
            let parameters = try request.parameters.decode(PermissionRequestParameters.self)
            result = try await JSONValue.from(telemetry.requestPermission(parameters.kind))
        case "action.execute":
            let envelope = try request.parameters.decode(ActionEnvelope.self)
            result = try await actionExecutor.execute(action: envelope.action, context: envelope.context)
        case "connector.start":
            try await connector.start()
            result = try await JSONValue.from(connector.health())
        case "connector.stop":
            await connector.stop()
            result = try await JSONValue.from(connector.health())
        case "connector.send":
            let parameters = try request.parameters.decode(ConnectorSendParameters.self)
            let reply = try await connector.send(ConnectorCommand(
                id: commandID,
                operation: parameters.operation,
                payload: parameters.payload
            ))
            guard reply.ok else {
                if reply.error?.code == ThingtimeNodeError.commandOutcomeUncertain.code {
                    throw ThingtimeNodeError.commandOutcomeUncertain
                }
                throw ThingtimeNodeError.connectorProtocol(reply.error?.message ?? "Connector rejected the command.")
            }
            result = reply.result ?? .object([:])
        case "desktop-chat.send":
            guard let desktopChat else {
                throw ThingtimeNodeError.connectorUnavailable("Desktop chat Accessibility support is unavailable.")
            }
            let parameters = try request.parameters.decode(DesktopChatSendParameters.self)
            result = try await desktopChat.execute(DesktopChatCommand(
                connectorID: parameters.connectorID,
                operation: parameters.operation,
                payload: parameters.payload,
                commandID: commandID,
                sessionLocked: parameters.sessionLocked,
                explicitlyApproved: parameters.explicitlyApproved
            ))
        default:
            throw ThingtimeNodeError.invalidRequest("Unknown mutation method.")
        }
        return .success(id: request.id, result: result)
    }

    private func clearCompletedPairingClaimIfNeeded(_ request: NodeRequest) async throws {
        switch request.method {
        case "pairing.claim":
            let parameters = try request.parameters.decode(PairingClaimParameters.self)
            try await pairing.clearCompletedClaim(pairingID: parameters.pairingSecret)
        case "pairing.resume":
            try await pairing.clearCompletedClaimForResume()
        default:
            return
        }
    }

    private func executePairingClaim(
        pairingSecret: String,
        client: any ControlPlaneClient
    ) async throws -> PairingStatus {
        for attempt in 1 ... Self.maximumPairingAttempts {
            do {
                return try await executePairingClaimAttempt(pairingSecret: pairingSecret, client: client)
            } catch let error as ThingtimeAPIClientError {
                if case let .rejected(status) = error,
                   (400 ..< 500).contains(status),
                   status != 408,
                   status != 425,
                   status != 429 {
                    try await pairing.cancelClaim(pairingID: pairingSecret)
                    throw error
                }
                if attempt < Self.maximumPairingAttempts {
                    await Task.yield()
                    continue
                }
            } catch let error as ThingtimeNodeError {
                try await pairing.cancelClaim(pairingID: pairingSecret)
                throw error
            } catch is KeychainError {
                // A local persistence failure is definitive: retrying the
                // network cannot fix it, and claiming an unknown server outcome
                // would incorrectly advertise a resumable pairing that was
                // never saved on this Mac.
                throw ThingtimeNodeError.credentialStoreUnavailable
            } catch {
                // Only ThingtimeAPIClientError represents an ambiguous remote
                // response. Preserve every other local failure as-is.
                throw error
            }

            // Prepare is key-bound and complete reuses the durable signed
            // request, so a missing response is safe to replay in place. Keep
            // the pending record only after these bounded attempts are spent.
            throw ThingtimeAPIClientError.pairingClaimOutcomeUncertain
        }

        preconditionFailure("The bounded pairing attempt loop must return or throw.")
    }

    public static func runtimeCapabilities(for device: DeviceTelemetry) -> [String] {
        var pairingCapabilities = Self.basePairingCapabilities
        pairingCapabilities.append(contentsOf: ["notification.show.v1", "media.play.v1", "media.prepare.v1"])
        if device.menuBar != nil { pairingCapabilities.append("system.menu-bar.read.v1") }
        if let mainDisplay = device.displays.first(where: { $0.isMain }), mainDisplay.brightness != nil {
            pairingCapabilities.append("system.brightness.read")
            if mainDisplay.brightnessControlSupported {
                pairingCapabilities.append("system.brightness.write")
            }
        }
        if !device.displays.isEmpty {
            pairingCapabilities.append("system.display.read")
            pairingCapabilities.append(contentsOf: [
                "system.display.mode.write",
                "system.display.layout.write",
                "system.display.mirroring.write"
            ])
            if device.displays.contains(where: { $0.brightnessControlSupported }) {
                pairingCapabilities.append("system.display.brightness.write")
            }
        }
        return Array(Set(pairingCapabilities)).sorted()
    }

    private func executePairingClaimAttempt(
        pairingSecret: String,
        client: any ControlPlaneClient
    ) async throws -> PairingStatus {
        let device = await telemetry.snapshot()
        let challenge = try await pairing.begin(pairingID: pairingSecret)
        let descriptor = PairingDeviceDescriptor(
            name: device.deviceName,
            platform: "macos",
            model: device.modelIdentifier,
            osVersion: device.operatingSystemVersion,
            appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.1.0"
        )
        let pairingCapabilities = Self.runtimeCapabilities(for: device)
        let claimRequest: PairingClaimRequest
        if let prepared = try await pairing.preparedClaim(pairingID: challenge.pairingID) {
            claimRequest = prepared
        } else {
            let serverProof = try await client.preparePairing(PairingPrepareRequest(
                pairingSecret: challenge.pairingID,
                publicKey: challenge.publicKey,
                nonce: challenge.nonce
            ))
            claimRequest = try await pairing.bindPreparedClaim(
                pairingID: challenge.pairingID,
                serverProof: serverProof,
                device: descriptor,
                capabilities: pairingCapabilities
            )
        }
        let claim = try await client.claimPairing(claimRequest)
        let status = try await pairing.complete(
            pairingID: challenge.pairingID,
            deviceID: claim.deviceID,
            refreshToken: claim.refreshToken
        )
        try await pairingScopeChanged(claim.deviceID)
        return status
    }

    private func request(for command: LeasedCommand) async throws -> NodeRequest {
        let requestID = command.leaseID
        if command.method == "connector.start" || command.method == "connector.stop" {
            let input = try requireObject(command.parameters)
            guard input["connectorId"]?.stringValue == Self.connectorID else {
                throw ThingtimeNodeError.invalidRequest("The connector identifier is invalid.")
            }
            return NodeRequest(
                id: requestID,
                commandId: command.commandID,
                method: command.method
            )
        }

        if Self.connectorMethods.contains(command.method) {
            var payload = try requireObject(command.parameters)
            guard let connectorID = payload.removeValue(forKey: "connectorId")?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("The connector identifier is invalid.")
            }
            payload["commandId"] = .string(command.commandID)
            if DesktopChatRuntime.supports(connectorID: connectorID) {
                let session = await telemetry.sessionSnapshot()
                return NodeRequest(
                    id: requestID,
                    commandId: command.commandID,
                    method: "desktop-chat.send",
                    parameters: .object([
                        "connectorID": .string(connectorID),
                        "operation": .string(command.method),
                        "payload": .object(payload),
                        "explicitlyApproved": .bool(command.approvedForExecution),
                        "sessionLocked": .bool(session.isLocked)
                    ])
                )
            }
            guard connectorID == Self.connectorID else {
                throw ThingtimeNodeError.invalidRequest("The connector identifier is invalid.")
            }
            payload["connectorId"] = .string(connectorID)
            if command.method == "session.send" {
                guard let delivery = payload.removeValue(forKey: "delivery")?.stringValue,
                      delivery == "queue" || delivery == "steer" else {
                    throw ThingtimeNodeError.invalidRequest("session.send delivery must be queue or steer.")
                }
                payload["mode"] = .string(delivery)
            } else if command.method == "approval.respond" {
                guard let approvalID = payload.removeValue(forKey: "approvalId")?.stringValue,
                      let decision = payload["decision"]?.stringValue else {
                    throw ThingtimeNodeError.invalidRequest("approval.respond input is invalid.")
                }
                payload["requestId"] = .string(approvalID)
                switch decision {
                case "approved": payload["decision"] = .string("accept")
                case "denied": payload["decision"] = .string("decline")
                default: throw ThingtimeNodeError.invalidRequest("The approval decision is invalid.")
                }
            }
            return NodeRequest(
                id: requestID,
                commandId: command.commandID,
                method: "connector.send",
                parameters: .object([
                    "operation": .string(command.method.replacingOccurrences(of: ".", with: "/")),
                    "payload": .object(payload)
                ])
            )
        }

        let action: SafeActionRequest
        let input = try requireObject(command.parameters)
        switch command.method {
        case "script.run":
            guard command.approvedForExecution else { throw ThingtimeNodeError.approvalRequired("Approve this exact script before execution.") }
            action = SafeActionRequest(kind: .runScript, parameters: input)
        case "filesystem":
            action = SafeActionRequest(kind: .filesystem, parameters: input)
        case "system.volume.set":
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.volume.set requires level.")
            }
            action = SafeActionRequest(kind: .setOutputVolume, parameters: ["volume": .number(level)])
        case "system.audio.mute.set":
            try requireOnlyKeys(input, ["muted"])
            guard case let .bool(muted)? = input["muted"] else {
                throw ThingtimeNodeError.invalidRequest("system.audio.mute.set requires muted.")
            }
            action = SafeActionRequest(kind: .setOutputMuted, parameters: ["muted": .bool(muted)])
        case "system.audio.input.volume.set":
            try requireOnlyKeys(input, ["level"])
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.audio.input.volume.set requires level.")
            }
            action = SafeActionRequest(kind: .setInputVolume, parameters: ["volume": .number(level)])
        case "system.audio.input.mute.set":
            try requireOnlyKeys(input, ["muted"])
            guard case let .bool(muted)? = input["muted"] else {
                throw ThingtimeNodeError.invalidRequest("system.audio.input.mute.set requires muted.")
            }
            action = SafeActionRequest(kind: .setInputMuted, parameters: ["muted": .bool(muted)])
        case "system.audio.sound-effects.volume.set":
            try requireOnlyKeys(input, ["level"])
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.audio.sound-effects.volume.set requires level.")
            }
            action = SafeActionRequest(kind: .setSoundEffectsOutputVolume, parameters: ["volume": .number(level)])
        case "system.audio.sound-effects.mute.set":
            try requireOnlyKeys(input, ["muted"])
            guard case let .bool(muted)? = input["muted"] else {
                throw ThingtimeNodeError.invalidRequest("system.audio.sound-effects.mute.set requires muted.")
            }
            action = SafeActionRequest(kind: .setSoundEffectsOutputMuted, parameters: ["muted": .bool(muted)])
        case "system.audio.output.set":
            try requireOnlyKeys(input, ["deviceId"])
            guard let deviceID = input["deviceId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.audio.output.set requires deviceId.")
            }
            action = SafeActionRequest(kind: .setDefaultOutputDevice, parameters: ["deviceId": .string(deviceID)])
        case "system.audio.input.set":
            try requireOnlyKeys(input, ["deviceId"])
            guard let deviceID = input["deviceId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.audio.input.set requires deviceId.")
            }
            action = SafeActionRequest(kind: .setDefaultInputDevice, parameters: ["deviceId": .string(deviceID)])
        case "system.audio.sound-effects-output.set":
            try requireOnlyKeys(input, ["deviceId"])
            guard let deviceID = input["deviceId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.audio.sound-effects-output.set requires deviceId.")
            }
            action = SafeActionRequest(kind: .setDefaultSoundEffectsOutputDevice, parameters: ["deviceId": .string(deviceID)])
        case "system.brightness.set":
            try requireOnlyKeys(input, ["level"])
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.brightness.set requires level.")
            }
            action = SafeActionRequest(kind: .setDisplayBrightness, parameters: ["brightness": .number(level)])
        case "system.display.brightness.set":
            try requireOnlyKeys(input, ["displayId", "level"])
            guard let displayID = input["displayId"]?.numberValue, let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.display.brightness.set requires displayId and level.")
            }
            action = SafeActionRequest(kind: .setDisplayBrightnessForDisplay, parameters: ["displayId": .number(displayID), "brightness": .number(level)])
        case "system.display.mode.set":
            try requireOnlyKeys(input, ["displayId", "modeId"])
            guard let displayID = input["displayId"]?.numberValue, let modeID = input["modeId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.display.mode.set requires displayId and modeId.")
            }
            action = SafeActionRequest(kind: .setDisplayMode, parameters: ["displayId": .number(displayID), "modeId": .string(modeID)])
        case "system.display.origin.set":
            try requireOnlyKeys(input, ["displayId", "x", "y"])
            guard let displayID = input["displayId"]?.numberValue,
                  let x = input["x"]?.numberValue,
                  let y = input["y"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.display.origin.set requires displayId, x, and y.")
            }
            action = SafeActionRequest(kind: .setDisplayOrigin, parameters: ["displayId": .number(displayID), "x": .number(x), "y": .number(y)])
        case "system.display.mirroring.set":
            try requireOnlyKeys(input, ["displayId", "sourceDisplayId"])
            guard let displayID = input["displayId"]?.numberValue,
                  let source = input["sourceDisplayId"] else {
                throw ThingtimeNodeError.invalidRequest("system.display.mirroring.set requires displayId and sourceDisplayId.")
            }
            action = SafeActionRequest(kind: .setDisplayMirroring, parameters: ["displayId": .number(displayID), "sourceDisplayId": source])
        case "system.printer.default.set":
            try requireOnlyKeys(input, ["id"])
            guard let id = input["id"]?.stringValue else { throw ThingtimeNodeError.invalidRequest("system.printer.default.set requires id.") }
            action = SafeActionRequest(kind: .setDefaultPrinter, parameters: ["id": .string(id)])
        case "system.camera.preferred.set":
            try requireOnlyKeys(input, ["id"])
            guard let id = input["id"]?.stringValue else { throw ThingtimeNodeError.invalidRequest("system.camera.preferred.set requires id.") }
            action = SafeActionRequest(kind: .setPreferredCamera, parameters: ["id": .string(id)])
        case "system.bluetooth.device.connection.set":
            try requireOnlyKeys(input, ["id", "connected"])
            guard let id = input["id"]?.stringValue, case let .bool(connected)? = input["connected"] else {
                throw ThingtimeNodeError.invalidRequest("system.bluetooth.device.connection.set requires id and connected.")
            }
            action = SafeActionRequest(kind: .setBluetoothDeviceConnected, parameters: ["id": .string(id), "connected": .bool(connected)])
        case "system.vpn.connection.set":
            try requireOnlyKeys(input, ["id", "connected"])
            guard let id = input["id"]?.stringValue, case let .bool(connected)? = input["connected"] else {
                throw ThingtimeNodeError.invalidRequest("system.vpn.connection.set requires id and connected.")
            }
            action = SafeActionRequest(kind: .setVPNConnected, parameters: ["id": .string(id), "connected": .bool(connected)])
        case "system.power.idle-sleep-prevention.set":
            try requireOnlyKeys(input, ["enabled"])
            guard case let .bool(enabled)? = input["enabled"] else {
                throw ThingtimeNodeError.invalidRequest("system.power.idle-sleep-prevention.set requires enabled.")
            }
            action = SafeActionRequest(kind: .setPreventIdleSleep, parameters: ["enabled": .bool(enabled)])
        case "system.power.idle-timer.set":
            try requireOnlyKeys(input, ["scope", "minutes"])
            guard let scope = input["scope"]?.stringValue,
                  let minutes = input["minutes"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.power.idle-timer.set requires scope and minutes.")
            }
            action = SafeActionRequest(kind: .setPowerIdleTimer, parameters: ["scope": .string(scope), "minutes": .number(minutes)])
        case "system.policy.airdrop.profile.propose":
            try requireOnlyKeys(input, ["enabled"])
            guard case let .bool(enabled)? = input["enabled"] else {
                throw ThingtimeNodeError.invalidRequest("system.policy.airdrop.profile.propose requires enabled.")
            }
            action = SafeActionRequest(kind: .proposeAirDropPolicy, parameters: ["enabled": .bool(enabled)])
        case "system.policy.camera.profile.propose":
            try requireOnlyKeys(input, ["enabled"])
            guard case let .bool(enabled)? = input["enabled"] else {
                throw ThingtimeNodeError.invalidRequest("system.policy.camera.profile.propose requires enabled.")
            }
            action = SafeActionRequest(kind: .proposeCameraPolicy, parameters: ["enabled": .bool(enabled)])
        case "system.media.apple-music.playback.set":
            try requireOnlyKeys(input, ["operation"])
            guard let operation = input["operation"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.media.apple-music.playback.set requires operation.")
            }
            action = SafeActionRequest(kind: .setAppleMusicPlayback, parameters: ["operation": .string(operation)])
        case "system.media.apple-music.volume.set":
            try requireOnlyKeys(input, ["level"])
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.media.apple-music.volume.set requires level.")
            }
            action = SafeActionRequest(kind: .setAppleMusicVolume, parameters: ["level": .number(level)])
        case "system.media.spotify.playback.set":
            try requireOnlyKeys(input, ["operation"])
            guard let operation = input["operation"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.media.spotify.playback.set requires operation.")
            }
            action = SafeActionRequest(kind: .setSpotifyPlayback, parameters: ["operation": .string(operation)])
        case "system.media.spotify.volume.set":
            try requireOnlyKeys(input, ["level"])
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.media.spotify.volume.set requires level.")
            }
            action = SafeActionRequest(kind: .setSpotifyVolume, parameters: ["level": .number(level)])
        case "system.media.chrome-youtube.volume.set":
            try requireOnlyKeys(input, ["level"])
            guard let level = input["level"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("system.media.chrome-youtube.volume.set requires level.")
            }
            action = SafeActionRequest(kind: .setChromeYouTubeVolume, parameters: ["level": .number(level)])
        case "input.pointer.move":
            try requireOnlyKeys(input, ["displayId", "x", "y"])
            guard let displayID = input["displayId"]?.numberValue,
                  let x = input["x"]?.numberValue,
                  let y = input["y"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("input.pointer.move requires displayId, x, and y.")
            }
            action = SafeActionRequest(kind: .movePointer, parameters: ["displayId": .number(displayID), "x": .number(x), "y": .number(y)])
        case "input.pointer.click":
            try requireOnlyKeys(input, ["displayId", "x", "y", "button"])
            guard let displayID = input["displayId"]?.numberValue,
                  let x = input["x"]?.numberValue,
                  let y = input["y"]?.numberValue,
                  let button = input["button"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("input.pointer.click requires displayId, x, y, and button.")
            }
            action = SafeActionRequest(kind: .clickPointer, parameters: ["displayId": .number(displayID), "x": .number(x), "y": .number(y), "button": .string(button)])
        case "input.pointer.scroll":
            try requireOnlyKeys(input, ["deltaX", "deltaY"])
            guard let deltaX = input["deltaX"]?.numberValue,
                  let deltaY = input["deltaY"]?.numberValue else {
                throw ThingtimeNodeError.invalidRequest("input.pointer.scroll requires deltaX and deltaY.")
            }
            action = SafeActionRequest(kind: .scrollPointer, parameters: ["deltaX": .number(deltaX), "deltaY": .number(deltaY)])
        case "input.keyboard.type":
            try requireOnlyKeys(input, ["text"])
            guard let text = input["text"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("input.keyboard.type requires text.")
            }
            action = SafeActionRequest(kind: .typeText, parameters: ["text": .string(text)])
        case "input.keyboard.shortcut":
            try requireOnlyKeys(input, ["key", "modifiers"])
            guard let key = input["key"]?.stringValue,
                  case let .array(modifiers)? = input["modifiers"] else {
                throw ThingtimeNodeError.invalidRequest("input.keyboard.shortcut requires key and modifiers.")
            }
            action = SafeActionRequest(kind: .sendShortcut, parameters: ["key": .string(key), "modifiers": .array(modifiers)])
        case "app.launch":
            try requireOnlyKeys(input, ["appId"])
            guard let appID = input["appId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("app.launch requires appId.")
            }
            action = SafeActionRequest(kind: .launchApplication, parameters: ["bundleIdentifier": .string(appID)])
        case "app.focus":
            try requireOnlyKeys(input, ["appId"])
            guard let appID = input["appId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("app.focus requires appId.")
            }
            action = SafeActionRequest(kind: .activateApplication, parameters: ["bundleIdentifier": .string(appID)])
        case "app.quit":
            try requireOnlyKeys(input, ["appId"])
            guard let appID = input["appId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("app.quit requires appId.")
            }
            action = SafeActionRequest(kind: .terminateApplication, parameters: ["bundleIdentifier": .string(appID)])
        case "app.force-quit":
            try requireOnlyKeys(input, ["appId"])
            guard let appID = input["appId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("app.force-quit requires appId.")
            }
            action = SafeActionRequest(kind: .forceTerminateApplication, parameters: ["bundleIdentifier": .string(appID)])
        case "app.hide":
            try requireOnlyKeys(input, ["appId"])
            guard let appID = input["appId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("app.hide requires appId.")
            }
            action = SafeActionRequest(kind: .hideApplication, parameters: ["bundleIdentifier": .string(appID)])
        case "app.unhide":
            try requireOnlyKeys(input, ["appId"])
            guard let appID = input["appId"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("app.unhide requires appId.")
            }
            action = SafeActionRequest(kind: .unhideApplication, parameters: ["bundleIdentifier": .string(appID)])
        case "app.hide-others":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .hideOtherApplications)
        case "system.lock":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .lockScreen)
        case "system.display.off", "system.display.on":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: command.method == "system.display.on" ? .wakeDisplay : .sleepDisplay)
        case "system.sleep":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .sleepSystem)
        case "system.restart":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .restartSystem)
        case "system.shutdown":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .shutDownSystem)
        case "system.logout":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .logOutSession)
        case "system.wifi.connect":
            try requireOnlyKeys(input, ["ssid"])
            guard let ssid = input["ssid"]?.stringValue else {
                throw ThingtimeNodeError.invalidRequest("system.wifi.connect requires ssid.")
            }
            action = SafeActionRequest(kind: .connectWiFi, parameters: ["ssid": .string(ssid)])
        case "system.wifi.disconnect":
            try requireOnlyKeys(input, [])
            action = SafeActionRequest(kind: .disconnectWiFi)
        case "system.wifi.power.set":
            try requireOnlyKeys(input, ["enabled"])
            guard case let .bool(enabled)? = input["enabled"] else {
                throw ThingtimeNodeError.invalidRequest("system.wifi.power.set requires enabled.")
            }
            action = SafeActionRequest(kind: .setWiFiPower, parameters: ["enabled": .bool(enabled)])
        case "screen.start", "screen.stop":
            throw ThingtimeNodeError.policyDenied("This capability is not installed on this node version.")
        default:
            throw ThingtimeNodeError.invalidRequest("Unknown leased command kind.")
        }
        let session = await telemetry.sessionSnapshot()
        let envelope = ActionEnvelope(
            action: action,
            context: SafeActionContext(
                origin: .remoteAccount,
                sessionLocked: session.isLocked,
                userApproved: command.approvedForExecution
            )
        )
        return NodeRequest(
            id: requestID,
            commandId: command.commandID,
            method: "action.execute",
            parameters: try JSONValue.from(envelope)
        )
    }

    /// Forwards a save of device-stored Things for the selected paired account.
    /// The server is idempotent, so this is not journaled; replies carry no paths.
    private func saveDeviceThings(_ request: NodeRequest) async -> NodeResponse {
        guard let client = controlPlaneClient as? ThingtimeAPIClient,
              let parameters = request.parameters.objectValue,
              Set(parameters.keys) == ["deviceId", "ownerId", "body"],
              let deviceID = parameters["deviceId"]?.stringValue,
              let ownerID = parameters["ownerId"]?.stringValue,
              let body = parameters["body"], body.objectValue != nil else {
            return .failure(id: request.id, code: "invalid_request", message: "Saving device Things needs a paired deviceId, ownerId and body.")
        }
        do {
            try await client.verifyFileSyncIdentity(ownerID: ownerID, deviceID: deviceID)
            return .success(id: request.id, result: try await client.saveDeviceThings(body, deviceID: deviceID))
        } catch ThingtimeAPIClientError.rejected(let status) {
            return .failure(id: request.id, code: "device_things_\(status)", message: Self.deviceThingsMessage(status: status))
        } catch ThingtimeAPIClientError.incompatibleCapabilities {
            return .failure(id: request.id, code: "update_required", message: "This Thingtime server cannot save device Things yet.")
        } catch ThingtimeAPIClientError.notPaired {
            return .failure(id: request.id, code: "not_paired", message: "Pair this Mac with the selected account first.")
        } catch {
            return .failure(id: request.id, code: "device_things_failed", message: "Thingtime could not save these device Things. Try again.")
        }
    }

    static func deviceThingsMessage(status: Int) -> String {
        switch status {
        case 401: return "Pair this Mac with the selected account first."
        case 403: return "This Mac's records are saved by another paired device. Disconnect it first."
        case 404: return "One of these device Things belongs to another account."
        case 409: return "A device Thing changed while saving. Try again."
        case 413: return "Too many device Things in one save. Try again."
        case 429: return "Saving is moving too quickly. Try again shortly."
        default: return "Thingtime could not save these device Things. Try again."
        }
    }

    private func failureResponse(requestID: String, error: Error) -> NodeResponse {
        if let nodeError = error as? ThingtimeNodeError {
            return .failure(id: requestID, code: nodeError.code, message: nodeError.localizedDescription)
        }
        return .failure(id: requestID, code: "internal_error", message: "The node could not complete the request.")
    }

    private func requireObject(_ value: JSONValue) throws -> [String: JSONValue] {
        guard let object = value.objectValue else {
            throw ThingtimeNodeError.invalidRequest("Request parameters must be an object.")
        }
        return object
    }

    private func requireOnlyKeys(_ input: [String: JSONValue], _ allowed: Set<String>) throws {
        guard Set(input.keys) == allowed else {
            throw ThingtimeNodeError.invalidRequest("The command input contains an unsupported field.")
        }
    }
}
