import Foundation

@MainActor
final class MobileDeviceLocationTransport {
    enum Failure: Error { case collectionChanged }
    private static let requirement = ["api.devices-node-observations": [1, 1, 0]]
    /// The capability answer is a large download, so it is kept for a day. Any
    /// failed upload drops it, and the next attempt asks the server again.
    private static let negotiationLifetime: TimeInterval = 24 * 60 * 60
    private var negotiated: (scope: MobileDevicePairing.Scope, at: Date)?
    private let client: MobileDeviceNodeTransport
    init(load: @escaping (MobileDevicePairing.Scope) throws -> MobileDevicePairing.Record? = MobileDeviceKeychain.load,
         save: @escaping (MobileDevicePairing.Record) throws -> Void = MobileDeviceKeychain.save,
         transport: @escaping MobileDevicePairing.Transport) {
        client = MobileDeviceNodeTransport(load: load, save: save, transport: transport)
    }
    private init(client: MobileDeviceNodeTransport) { self.client = client }
    static func make() -> MobileDeviceLocationTransport { .init(client: .make()) }
    func verifyCollection(_ collectionId: String, scope: MobileDevicePairing.Scope, check: () throws -> Void) async throws {
        try await client.negotiate(Self.requirement, scope: scope, check: check)
        let policy = try await client.request(scope, "/api/v1/devices/node/observations", check: check)
        guard let settings = policy["settings"] as? [String: Any], settings["enabled"] as? Bool == true,
              settings["collectionId"] as? String == collectionId else { throw Failure.collectionChanged }
    }
    /// Uploads one batch in one request and returns the fixes the server settled.
    /// A refused fix is left out, so it stays on the phone. The server checks the
    /// collection itself and answers 409, so no policy read goes first.
    func send(_ observations: [MobileDeviceLocationObservation], scope: MobileDevicePairing.Scope,
              check: () throws -> Void) async throws -> Set<UUID> {
        do { return try await upload(observations, scope: scope, check: check) }
        catch { negotiated = nil; throw error }
    }
    private func upload(_ observations: [MobileDeviceLocationObservation], scope: MobileDevicePairing.Scope,
                        check: () throws -> Void) async throws -> Set<UUID> {
        try check(); try Task.checkCancellation()
        let deviceId = try client.deviceId(scope)
        if negotiated?.scope != scope || Date().timeIntervalSince(negotiated?.at ?? .distantPast) > Self.negotiationLifetime {
            try await client.negotiate(Self.requirement, scope: scope, check: check)
            negotiated = (scope, Date())
        }
        let formatter = ISO8601DateFormatter(); formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let samples: [[String: Any]] = observations.map { observation in
            ["id": observation.id.uuidString, "collectionId": observation.collectionId, "type": "location",
             "observedAt": formatter.string(from: observation.observedAt), "value": [
                "latitude": observation.latitude, "longitude": observation.longitude,
                "accuracyMeters": observation.horizontalAccuracy, "precision": observation.precision,
                "source": observation.source]]
        }
        let body = try MobileDevicePairing.json(["observations": samples])
        let result: [String: Any]
        do { result = try await client.request(scope, "/api/v1/devices/node/observations", body: body, check: check) }
        catch MobileDeviceNodeTransport.Failure.http(409, let code) {
            if code == "OBSERVATION_COLLECTION_CHANGED" || code == "OBSERVATION_COLLECTION_DISABLED" { throw Failure.collectionChanged }
            throw MobileDeviceNodeTransport.Failure.http(409, code)
        }
        guard result["deviceId"] as? String == deviceId, let receipts = result["results"] as? [[String: Any]],
              receipts.map({ $0["id"] as? String }) == observations.map(\.id.uuidString) else { throw MobileDevicePairing.Failure.invalid }
        // `expired` counts as settled: the owner's finite retention policy may
        // intentionally discard a late offline fix, and a retry would never end.
        return Set(zip(observations, receipts).filter { $0.1["code"] == nil }.map(\.0.id))
    }
}
