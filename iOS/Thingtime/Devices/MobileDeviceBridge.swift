import UIKit
import WebKit

final class MobileDeviceRedirectPolicy: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

@MainActor
final class MobileDeviceBridge {
    static let script = WKUserScript(source: "window.thingtimeNativeBridge.devicePairingVersion = '1.3.0';",
                                     injectionTime: .atDocumentStart, forMainFrameOnly: true)
    private var task: Task<Void, Never>?
    private var generation = UUID()
    private var requestId: String?
    private var requestScope: MobileDevicePairing.Scope?
    private var cancellationReply: (() -> Void)?
    private struct PendingStatus {
        let id: String
        let scope: MobileDevicePairing.Scope
        let start: () -> Void
        let cancel: () -> Void
    }
    private var pendingStatuses: [PendingStatus] = []
    private var observer: NSObjectProtocol?
    private let session: URLSession
    private let location: MobileDeviceLocation
    private let engineFactory: ((@escaping () throws -> Void) -> MobileDevicePairing)?
    private let foreground: () -> Bool
    convenience init() { self.init(location: .shared) }
    init(location: MobileDeviceLocation,
         engineFactory: ((@escaping () throws -> Void) -> MobileDevicePairing)? = nil,
         foreground: @escaping () -> Bool = { UIApplication.shared.applicationState == .active }) {
        self.location = location
        self.engineFactory = engineFactory; self.foreground = foreground
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil; configuration.urlCredentialStorage = nil; configuration.httpShouldSetCookies = false
        session = URLSession(configuration: configuration, delegate: MobileDeviceRedirectPolicy(), delegateQueue: nil)
        observer = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.suspend() }
        }
    }
    deinit { if let observer { NotificationCenter.default.removeObserver(observer) }; session.invalidateAndCancel(); task?.cancel() }
    func suspend() {
        let reply = cancellationReply; cancellationReply = nil
        let waiting = pendingStatuses; pendingStatuses.removeAll()
        generation = UUID(); task?.cancel(); task = nil; requestId = nil; requestScope = nil
        reply?()
        waiting.forEach { $0.cancel() }
    }

    func handle(_ body: [String: Any], webView: WKWebView, root: URL,
                currentRoot: @escaping () -> URL?,
                cookies: @escaping ([HTTPCookie], URL) -> [HTTPCookie],
                reply: @escaping (String, [String: Any]) -> Void) {
        guard let payload = body["payload"] as? [String: Any], let id = payload["requestId"] as? String,
              UUID(uuidString: id) != nil, let owner = payload["ownerId"] as? String,
              let action = payload["action"] as? String, ["status", "pair", "suspend", "presence"].contains(action),
              let scope = try? MobileDevicePairing.Scope(ownerId: owner, url: root) else { return }
        let relinkDeviceId = payload["relinkDeviceId"] as? String
        guard payload["relinkDeviceId"] == nil || (action == "pair" && (1...160).contains(relinkDeviceId?.utf16.count ?? 0)) else { return }
        if action == "presence" {
            guard let enabled = payload["enabled"] as? Bool else { return }
            if !enabled {
                if requestScope == scope { suspend() }
                MobileDeviceBackgroundPresence.shared.stop(matching: scope)
                location.suspendAuthorization(matching: scope)
                MobileDeviceAlerts.shared.stop(matching: scope)
                MobileDeviceDiagnostics.shared.suspendAuthorization(matching: scope)
                reply("mobile-device-result", ["requestId": id, "ownerId": owner,
                    "origin": scope.origin.absoluteString, "state": "paused"])
                return
            }
        }
        if action == "suspend" {
            if let index = pendingStatuses.firstIndex(where: { $0.id == id && $0.scope == scope }) {
                pendingStatuses.remove(at: index).cancel()
            } else if requestId == id && requestScope == scope {
                let cancelled = cancellationReply; cancellationReply = nil
                generation = UUID(); task?.cancel(); task = nil; requestId = nil; requestScope = nil
                cancelled?()
                startNextStatus()
            }
            return
        }
        let base: [String: Any] = ["requestId": id, "ownerId": owner, "origin": scope.origin.absoluteString]
        if task != nil {
            // A status must make its own fresh authority check after the
            // current operation. Never share a result, replay a mutation, or
            // let one waiting caller cancel the active pairing/presence.
            if action == "status", requestScope == scope {
                guard requestId != id, !pendingStatuses.contains(where: { $0.id == id }) else { return }
                let cancel = { [weak webView] in
                    guard let current = webView?.url, currentRoot() == root, LopuVoiceContract.sameOrigin(current, root) else { return }
                    reply("mobile-device-result", base.merging(["error": "Device connection paused. Retry when the app is active."]) { _, new in new })
                }
                pendingStatuses.append(PendingStatus(id: id, scope: scope, start: { [weak self, weak webView] in
                    guard let self, let webView, self.foreground(), currentRoot() == root,
                          let current = webView.url, LopuVoiceContract.sameOrigin(current, root) else { cancel(); return }
                    self.handle(body, webView: webView, root: root, currentRoot: currentRoot, cookies: cookies, reply: reply)
                }, cancel: cancel))
                return
            }
            reply("mobile-device-result", base.merging(["error": "Another device request is still running. Try again shortly."]) { _, new in new }); return
        }
        let operation = UUID(); generation = operation; requestId = id; requestScope = scope
        cancellationReply = { [weak webView] in
            guard let current = webView?.url, currentRoot() == root, LopuVoiceContract.sameOrigin(current, root) else { return }
            reply("mobile-device-result", base.merging(["error": "Device connection paused. Retry when the app is active."]) { _, new in new })
        }
        let check = { [weak self, weak webView] in
            guard self?.generation == operation, let webView, currentRoot() == root,
                  let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                  self?.foreground() == true else { throw CancellationError() }
        }
        let engine = makeEngine(webView: webView, cookies: cookies, check: check)
        task = Task { [weak self] in
            defer {
                if self?.generation == operation {
                    self?.task = nil; self?.requestId = nil; self?.requestScope = nil; self?.cancellationReply = nil
                    self?.startNextStatus()
                }
            }
            do {
                let result: MobileDevicePairing.Status
                if action == "pair" {
                    let device = UIDevice.current
                    result = try await engine.pair(scope, descriptor: ["name": device.name, "model": MobileDeviceHardware.modelIdentifier,
                        "osVersion": device.systemVersion, "appVersion": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"], relinkDeviceId: relinkDeviceId)
                } else { result = try await engine.status(scope) }
                try check()
                if result.state == "paired" {
                    self?.location.verified(scope)
                    MobileDeviceAlerts.shared.approve(scope)
                    if let deviceId = result.deviceId { MobileDeviceDiagnostics.shared.verified(scope, deviceId: deviceId) }
                }
                else if result.state == "revoked" {
                    MobileDeviceAlerts.shared.stop(matching: scope)
                    MobileDeviceDiagnostics.shared.suspendAuthorization(matching: scope)
                }
                if action == "presence" {
                    if result.state == "paired" { MobileDeviceBackgroundPresence.shared.approve(scope) }
                    else { MobileDeviceBackgroundPresence.shared.stop(matching: scope) }
                }
                var response = base; response["state"] = result.state; response["deviceId"] = result.deviceId
                reply("mobile-device-result", response)
            } catch is CancellationError {
                if self?.generation == operation {
                    let reply = self?.cancellationReply; self?.cancellationReply = nil; reply?()
                }
            }
            catch {
                guard (try? check()) != nil else {
                    if self?.generation == operation {
                        let reply = self?.cancellationReply; self?.cancellationReply = nil; reply?()
                    }
                    return
                }
                if case MobileDevicePairing.Failure.identity = error { MobileDeviceDiagnostics.shared.suspendAuthorization(matching: scope) }
                if case MobileDevicePairing.Failure.revoked = error { MobileDeviceDiagnostics.shared.suspendAuthorization(matching: scope) }
                let message = (error as? MobileDevicePairing.Failure)?.errorDescription ?? "Device connection could not be checked. Retry to resume saved work."
                reply("mobile-device-result", base.merging(["error": message]) { _, new in new })
            }
        }
    }
    private func startNextStatus() {
        while task == nil, !pendingStatuses.isEmpty { pendingStatuses.removeFirst().start() }
    }
    func verifyOwner(_ scope: MobileDevicePairing.Scope, webView: WKWebView,
                     cookies: @escaping ([HTTPCookie], URL) -> [HTTPCookie], check: @escaping () throws -> Void) async throws {
        try await makeEngine(webView: webView, cookies: cookies, check: check).verifyIdentity(scope)
    }
    func verifyDevice(_ scope: MobileDevicePairing.Scope, deviceId: String, webView: WKWebView,
                      cookies: @escaping ([HTTPCookie], URL) -> [HTTPCookie], check: @escaping () throws -> Void) async throws {
        let status = try await makeEngine(webView: webView, cookies: cookies, check: check).status(scope)
        try check()
        guard status.state == "paired", status.deviceId == deviceId else { throw MobileDevicePairing.Failure.revoked }
        MobileDeviceDiagnostics.shared.verified(scope, deviceId: deviceId)
    }
    func pairedDeviceId(_ scope: MobileDevicePairing.Scope, webView: WKWebView,
                        cookies: @escaping ([HTTPCookie], URL) -> [HTTPCookie], check: @escaping () throws -> Void) async throws -> String {
        let status = try await makeEngine(webView: webView, cookies: cookies, check: check).status(scope)
        try check()
        guard status.state == "paired", let deviceId = status.deviceId else { throw MobileDevicePairing.Failure.revoked }
        MobileDeviceDiagnostics.shared.verified(scope, deviceId: deviceId)
        return deviceId
    }
    private func makeEngine(webView: WKWebView, cookies: @escaping ([HTTPCookie], URL) -> [HTTPCookie],
                            check: @escaping () throws -> Void) -> MobileDevicePairing {
        if let engineFactory { return engineFactory(check) }
        return MobileDevicePairing(load: MobileDeviceKeychain.load, save: MobileDeviceKeychain.save,
            transport: { [session] request in
                let (bytes, response) = try await session.bytes(for: request)
                guard let http = response as? HTTPURLResponse else { throw MobileDevicePairing.Failure.invalid }
                var data = Data()
                for try await byte in bytes {
                    guard data.count < 512 * 1024 else { throw MobileDevicePairing.Failure.invalid }
                    data.append(byte)
                }
                return (data, http)
            }, cookie: { [weak webView] url in
                try check()
                guard let webView else { throw CancellationError() }
                let all = await webView.configuration.websiteDataStore.httpCookieStore.allCookies()
                try check()
                return HTTPCookie.requestHeaderFields(with: cookies(all, url))["Cookie"] ?? ""
            }, check: check)
    }

}
