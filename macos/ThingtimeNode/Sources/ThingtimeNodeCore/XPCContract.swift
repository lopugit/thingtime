import Foundation

@objc public protocol ThingtimeNodeXPCProtocol {
    func request(_ data: Data, withReply reply: @escaping (Data) -> Void)
    func stream(_ data: Data, sink: ThingtimeNodeByteSink, withReply reply: @escaping (Data) -> Void)
    func stage(_ data: Data, source: ThingtimeNodeByteSource, withReply reply: @escaping (Data) -> Void)
    func bulk(_ data: Data, callback: ThingtimeNodeBatchCallback, withReply reply: @escaping (Data) -> Void)
}

@objc public protocol ThingtimeNodeBatchCallback {
    /// Fixed indexed upload callbacks only. Cookies and signed URLs never cross
    /// this boundary; each reply is bounded and owned by this one operation.
    func exchange(_ frame: Data, withReply reply: @escaping (Data) -> Void)
}

@objc public protocol ThingtimeNodeByteSink {
    /// At most one 64 KiB frame may be outstanding. A false/missing ack stops
    /// the read; the normal final response alone establishes success.
    func receive(_ data: Data, withReply reply: @escaping (Bool) -> Void)
}

@objc public protocol ThingtimeNodeByteSource {
    func read(_ offset: Int64, length: Int, withReply reply: @escaping (Data) -> Void)
}

public enum ThingtimeNodeXPC {
    public static func interface() -> NSXPCInterface {
        let interface = NSXPCInterface(with: ThingtimeNodeXPCProtocol.self)
        interface.setInterface(NSXPCInterface(with: ThingtimeNodeByteSink.self),
            for: #selector(ThingtimeNodeXPCProtocol.stream(_:sink:withReply:)), argumentIndex: 1, ofReply: false)
        interface.setInterface(NSXPCInterface(with: ThingtimeNodeByteSource.self),
            for: #selector(ThingtimeNodeXPCProtocol.stage(_:source:withReply:)), argumentIndex: 1, ofReply: false)
        interface.setInterface(NSXPCInterface(with: ThingtimeNodeBatchCallback.self),
            for: #selector(ThingtimeNodeXPCProtocol.bulk(_:callback:withReply:)), argumentIndex: 1, ofReply: false)
        return interface
    }
    public static let machServiceName = "com.thingtime.desktop.node.xpc"
    public static let maximumMessageBytes = 1_048_576
}

public enum ThingtimeNodeXPCRequestAccess: Equatable, Sendable {
    case onboardingRead
    case connectionMaintenance
    case pairingMutation
    case permissionMutation
    case folderSync
    case localAIProxy
    /// Saves this Mac's device-stored Things to the paired account with the node's own credential.
    case deviceThings
    case forbidden
}

public enum ThingtimeNodeXPCRequestPolicy {
	public static let pairingConfirmationTimeoutSeconds: TimeInterval = 9 * 60
	public static let presenceConfirmationTimeoutSeconds: TimeInterval = 2 * 60
	private static let bridgeResponseGraceSeconds: TimeInterval = 15

    private static let onboardingReads: Set<String> = [
        "node.status",
        "location.status",
        "telemetry.battery",
        "permissions.preflight",
        "pairing.status",
        "pairing.begin"
    ]
    /// Status reports, and removal of a credential the account already
    /// refuses. Neither can grant or end access, so neither asks for presence.
    private static let connectionMaintenance: Set<String> = ["node.check-in", "pairing.forget"]
    private static let pairingMutations: Set<String> = [
        "pairing.claim",
        "pairing.resume",
        "pairing.unpair"
    ]
    private static let permissionMutations: Set<String> = ["permissions.request", "location.set-enabled", "location.request-permission", "location.request-notification-permission", "location.open-settings"]

    public static func access(for method: String) -> ThingtimeNodeXPCRequestAccess {
        if method == "folder-sync.request" { return .folderSync }
        if method == "local-ai-proxy.manage" { return .localAIProxy }
        if method == "device-things.save" { return .deviceThings }
        if onboardingReads.contains(method) { return .onboardingRead }
        if connectionMaintenance.contains(method) { return .connectionMaintenance }
        if pairingMutations.contains(method) { return .pairingMutation }
        if permissionMutations.contains(method) { return .permissionMutation }
        return .forbidden
    }

	public static func confirmationTimeoutSeconds(for method: String) -> TimeInterval {
		switch method {
		case "pairing.claim", "pairing.resume":
			return pairingConfirmationTimeoutSeconds
		case "pairing.unpair", "permissions.request", "location.set-enabled", "location.request-permission", "location.request-notification-permission", "location.open-settings":
			return presenceConfirmationTimeoutSeconds
		default:
			return 0
		}
	}

	public static func bridgeResponseTimeoutSeconds(for method: String) -> TimeInterval {
		if method == "folder-sync.request" { return 5 * 60 }
		if method == "device-things.save" || access(for: method) == .connectionMaintenance { return 60 }
		let confirmation = confirmationTimeoutSeconds(for: method)
		if confirmation > 0 { return confirmation + bridgeResponseGraceSeconds }
		return access(for: method) == .onboardingRead ? 15 : bridgeResponseGraceSeconds
	}
}

public enum NodeWireCodec {
    public static func decodeRequest(
        _ data: Data,
        maximumBytes: Int = ThingtimeNodeXPC.maximumMessageBytes
    ) throws -> NodeRequest {
        try validate(data, maximumBytes: maximumBytes)
        return try decoder().decode(NodeRequest.self, from: data)
    }

    public static func encodeRequest(
        _ request: NodeRequest,
        maximumBytes: Int = ThingtimeNodeXPC.maximumMessageBytes
    ) throws -> Data {
        let data = try encoder().encode(request)
        try validate(data, maximumBytes: maximumBytes)
        return data
    }

    public static func decodeResponse(
        _ data: Data,
        maximumBytes: Int = ThingtimeNodeXPC.maximumMessageBytes
    ) throws -> NodeResponse {
        try validate(data, maximumBytes: maximumBytes)
        return try decoder().decode(NodeResponse.self, from: data)
    }

    public static func encodeResponse(
        _ response: NodeResponse,
        maximumBytes: Int = ThingtimeNodeXPC.maximumMessageBytes
    ) throws -> Data {
        let data = try encoder().encode(response)
        try validate(data, maximumBytes: maximumBytes)
        return data
    }

    private static func validate(_ data: Data, maximumBytes: Int) throws {
        guard maximumBytes > 0, !data.isEmpty, data.count <= maximumBytes else {
            throw ThingtimeNodeError.invalidRequest("XPC payload is empty or exceeds the message limit.")
        }
    }

    private static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        encoder.dateEncodingStrategy = .iso8601
        return encoder
    }

    private static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return decoder
    }
}
