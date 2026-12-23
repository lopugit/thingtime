import SwiftUI
import UIKit
import WebKit

struct AuthenticatorSetupDelivery {
    let id = UUID()
    let url: URL
}

struct WebView: UIViewRepresentable {
    private static let nativeMessageHandlerName = "thingtimeNative"

    let url: URL
    @Binding var widgetPath: String?
    @Binding var authenticatorSetup: AuthenticatorSetupDelivery?
    @Binding var lidarRequest: UUID?
    /// Selects Thingtime.com as the destination, so leaving a failed one runs
    /// the same teardown as picking it in the drawer.
    var openProduction: () -> Void = {}

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.websiteDataStore = .default()
        configuration.userContentController.addUserScript(Self.bridgeUserScript)
        configuration.userContentController.addUserScript(WKUserScript(
            source: "window.thingtimeNativeBridge.browserReturnVersion = '1.0.0';",
            injectionTime: .atDocumentStart, forMainFrameOnly: true
        ))
        configuration.userContentController.addUserScript(AuthenticatorSetupBridge.script)
        configuration.userContentController.add(context.coordinator, name: AuthenticatorSetupBridge.handler)
        configuration.userContentController.addUserScript(MobileDeviceBridge.script)
        configuration.userContentController.addUserScript(MobileDeviceLocationBridge.script)
        configuration.userContentController.addUserScript(MobileFolderBridge.script)
        configuration.userContentController.addUserScript(FileExportBridge.script)
        configuration.userContentController.addUserScript(FileReplicaBridge.script)
        configuration.userContentController.addUserScript(LiDARBridge.script)
        configuration.userContentController.add(context.coordinator, name: Self.nativeMessageHandlerName)
        context.coordinator.configureShareComposer(configuration: configuration, origin: url)

        let webView = ThingtimeWKWebView(frame: .zero, configuration: configuration)
        context.coordinator.webView = webView
        context.coordinator.authenticatorSetup.configure(webView: webView, origin: url)
        context.coordinator.shareComposer?.webView = webView
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = true
        webView.backgroundColor = .white
        webView.scrollView.backgroundColor = .white
        if #available(iOS 15.0, *) {
            webView.underPageBackgroundColor = .white
        }
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.alwaysBounceHorizontal = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.applyThingtimeScrollInsets(forceSafeAreaUpdate: true)
        context.coordinator.loadedRootURL = url
        context.coordinator.openProduction = openProduction
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        let rootChanged = context.coordinator.loadedRootURL != url
        context.coordinator.openProduction = openProduction
        if rootChanged { context.coordinator.authenticatorSetup.cancel() }
        // Consume a pending widget request even when it cannot resolve, so a stale
        // value cannot suppress the teardown for a later destination change.
        var widgetTarget = widgetPath.flatMap { URL(string: $0, relativeTo: url)?.absoluteURL }
        if widgetPath != nil { DispatchQueue.main.async { widgetPath = nil } }
        if lidarRequest != nil {
            DispatchQueue.main.async { lidarRequest = nil }
            if !rootChanged {
                context.coordinator.pendingNativeScanOrigin = url
                context.coordinator.openLiDAR()
            }
        }
        if let delivery = authenticatorSetup, !rootChanged, let loaded = context.coordinator.loadedRootURL {
            context.coordinator.authenticatorSetup.configure(webView: webView, origin: loaded)
            context.coordinator.authenticatorSetup.offer(delivery.url, deliveryID: delivery.id)
            if webView.url?.path != "/passwords" { widgetTarget = loaded.appendingPathComponent("passwords") }
            DispatchQueue.main.async { if authenticatorSetup?.id == delivery.id { authenticatorSetup = nil } }
        } else if rootChanged, authenticatorSetup != nil {
            DispatchQueue.main.async { authenticatorSetup = nil }
        }
        guard rootChanged || widgetTarget != nil else { return }
        context.coordinator.lidar.invalidate()

        // A destination switch always drops the previous origin's widget content
        // and detaches its queued uploads, even when a widget tap is delivered in
        // the same update. Widget navigation alone stays within the same origin.
        if rootChanged {
            context.coordinator.showsPage = false
            context.coordinator.pendingNativeScanOrigin = nil
            MobileDeviceDiagnostics.shared.suspendAuthorization()
            NativeDeferredUpload.shared.disarm()
            MobileDeviceBackgroundPresence.shared.destinationChanged()
            context.coordinator.mobileLocation.invalidate()
            MobileDeviceAlerts.shared.stop()
            WidgetStore.clear(); context.coordinator.resetChatActivity()
            context.coordinator.configureShareComposer(configuration: webView.configuration, origin: url)
            context.coordinator.shareComposer?.webView = webView
        }
        context.coordinator.mobileDevice.suspend()
        context.coordinator.mobileFolders.suspend()
        context.coordinator.fileExports.suspend()
        context.coordinator.fileReplicas.suspend()
        context.coordinator.cancelVoice()
        if rootChanged { context.coordinator.suspendRecordingUploads() }
        context.coordinator.loadedRootURL = url
        webView.load(URLRequest(url: widgetTarget ?? url))
    }

    static let bridgeUserScript = ThingtimeBridgeScript.script

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        weak var webView: WKWebView?
        var loadedRootURL: URL?
        var openProduction: () -> Void = {}
        /// The web view shows a page from the selected destination, so a failed
        /// navigation leaves something usable (and maybe unsaved) on screen.
        var showsPage = false
        private var failedURL: URL?
        private var reloadedProcess = false
        private var pageFinishedAt: Date?
        var now: () -> Date = { Date() }
        private var failureOverlay: UIView?
        var shareComposer: ShareComposerBridge?
        func configureShareComposer(configuration: WKWebViewConfiguration, origin: URL) {
            configuration.userContentController.removeScriptMessageHandler(forName: ShareComposerBridge.name, contentWorld: .page)
            let bridge = ShareComposerBridge(origin: origin)
            shareComposer = bridge
            configuration.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: ShareComposerBridge.name)
            configuration.userContentController.addUserScript(ShareComposerBridge.script(origin: origin))
        }
        let authenticatorSetup = AuthenticatorSetupBridge()
        let lidar = LiDARBridge()
        let mobileDevice = MobileDeviceBridge()
        let mobileLocation = MobileDeviceLocationBridge()
        let mobileFolders = MobileFolderBridge()
        let fileExports = FileExportBridge()
        let fileReplicas = FileReplicaBridge()
        private let lopuVoice = LopuVoiceSessionController()
        private let lopuChats = LopuChatActivityController()

        func resetChatActivity() { lopuChats.reset() }
        var pendingNativeScanOrigin: URL?
        func openLiDAR() {
            guard let webView, let root = loadedRootURL,
                  LiDARLaunchRoute.canConsume(pendingOrigin: pendingNativeScanOrigin,
                      selectedOrigin: root, currentURL: webView.url, isLoading: webView.isLoading) else { return }
            pendingNativeScanOrigin = nil
            if let url = LiDARLaunchRoute.libraryURL(origin: root) { webView.load(URLRequest(url: url)) }
        }
        private var pendingVoiceStart = UUID()
        private var pendingRecordingSync = UUID()
        private var recordingOwnerId: String?

        func suspendRecordingUploads() { lopuVoice.suspendRecordingUploads() }

        func cancelVoice() {
            pendingVoiceStart = UUID()
            lopuVoice.stop()
        }

        override init() {
            super.init()
            mobileFolders.conditionsChanged = { [weak self] in
                guard let self, UIApplication.shared.applicationState == .active, let root = self.loadedRootURL,
                      let url = self.webView?.url, LopuVoiceContract.sameOrigin(url, root) else { return }
                self.sendToWeb(type: "mobile-files-conditions-changed", payload: [String: String]())
            }
            mobileFolders.photoProgressChanged = { [weak self] immediate, lifecycle in
                guard let self, UIApplication.shared.applicationState == .active, let root = self.loadedRootURL,
                      let url = self.webView?.url, LopuVoiceContract.sameOrigin(url, root) else { return }
                self.sendToWeb(type: "mobile-files-photo-progress", payload: ["immediate": immediate, "lifecycle": lifecycle])
            }
            lopuChats.register = { [weak self] root, owner, activityId, token, contextKey, chats in
                await self?.registerChatActivity(root: root, owner: owner, activityId: activityId, token: token, contextKey: contextKey, chats: chats)
            }
            lopuChats.sendToWeb = { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) }
            lopuVoice.sendToWeb = { [weak self] type, payload in
                self?.sendToWeb(type: type, payload: payload)
            }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            hideLoadFailure()
            authenticatorSetup.navigationStarted()
            lidar.invalidate()
            // A background refresh may construct the initial web scene. Only a
            // foreground navigation invalidates its persisted approval here.
            if UIApplication.shared.applicationState == .active {
                MobileDeviceBackgroundPresence.shared.destinationChanged()
                mobileLocation.invalidate()
            }
            mobileDevice.suspend()
            mobileFolders.suspend()
            fileExports.suspend()
            fileReplicas.suspend()
        }

        // OAuth consent must run in the system browser. Explicit new-window web
        // links retain this app's signed-in page for the session-bound completion.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            guard navigationAction.targetFrame == nil,
                  navigationAction.navigationType == .linkActivated,
                  let target = navigationAction.request.url,
                  ["https", "http"].contains(target.scheme?.lowercased() ?? ""),
                  target.user == nil, target.password == nil else { return nil }
            UIApplication.shared.open(target)
            return nil
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            (webView as? ThingtimeWKWebView)?.applyThingtimeScrollInsets(forceSafeAreaUpdate: true)

            if let rootURL = loadedRootURL ?? webView.url { ThingtimeNativeNotifications.shared.attach(webView: webView, rootURL: rootURL) }
            if pendingNativeScanOrigin != nil { openLiDAR() }

            var capabilities: [String: Any] = [
                "platform": "ios",
                "version": "1.3.0",
                "lopuVoiceVersion": "1.3.0",
                "lopuChatActivityVersion": "1.0.0",
                "notificationsVersion": "1.0.0",
                "devicePairingVersion": "1.3.0",
                "deviceLocationVersion": "1.1.0",
                "fileAccessVersion": MobileFolderBridge.accessVersion,
                "filePhotoAutomationVersion": MobileFolderBridge.photoAutomationVersion,
                "fileUploadPolicyVersion": MobileFolderBridge.uploadPolicyVersion,
                "fileUploadVersion": MobileFolderBridge.uploadVersion,
                "fileExportVersion": FileExportBridge.version,
                "fileReplicaVersion": FileReplicaBridge.version,
                "lidarVersion": LiDARBridge.version,
                "fileStagingVersion": MobileFolderBridge.stagingVersion, "filePublicationVersion": MobileFolderBridge.publicationVersion,
                "watchNotifications": true
            ]
            capabilities["filePhotoContinuationVersion"] = MobileFolderBridge.photoContinuationVersion
            sendToWeb(type: "native-ready", payload: capabilities)
            pageFinishedAt = pageFinishedAt ?? now()
            hideLoadFailure()
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            showsPage = true
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            let ns = error as NSError
            if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
            showsPage = false
            failedURL = ns.userInfo[NSURLErrorFailingURLErrorKey] as? URL
            showLoadFailure(on: webView, message: "Thingtime didn't open. Check your connection and try again.")
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            // The page the person was on is still there; do not cover it.
            if showsPage { return }
            self.webView(webView, didFail: navigation, withError: error)
        }

        // A jetsam-killed web process otherwise stays white. One reload, then a
        // visible way back. Only a page that then stayed up for a minute earns
        // another reload, so one that dies after loading cannot loop.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            let stayedUp = pageFinishedAt.map { now().timeIntervalSince($0) >= 60 } ?? false
            showsPage = false
            pageFinishedAt = nil
            failedURL = webView.url
            if !reloadedProcess || stayedUp, let target = failedURL ?? loadedRootURL {
                reloadedProcess = true
                hideLoadFailure()
                webView.load(URLRequest(url: target))
                return
            }
            showLoadFailure(on: webView, message: "The page was interrupted. Try again.")
        }

        private func hideLoadFailure() {
            failureOverlay?.removeFromSuperview()
            failureOverlay = nil
        }

        private func showLoadFailure(on webView: WKWebView, message: String) {
            hideLoadFailure()
            let overlay = UIView()
            overlay.translatesAutoresizingMaskIntoConstraints = false
            overlay.backgroundColor = .systemBackground
            overlay.accessibilityIdentifier = "thingtime-load-failure"
            overlay.accessibilityViewIsModal = true

            let title = UILabel()
            title.text = "Thingtime didn't open"
            title.font = .preferredFont(forTextStyle: .title2)
            title.adjustsFontForContentSizeCategory = true
            title.numberOfLines = 0
            title.textColor = .label

            let detail = UILabel()
            detail.text = message
            detail.font = .preferredFont(forTextStyle: .body)
            detail.adjustsFontForContentSizeCategory = true
            detail.numberOfLines = 0
            detail.textColor = .secondaryLabel

            let retry = UIButton(type: .system)
            retry.setTitle("Try again", for: .normal)
            retry.titleLabel?.font = .preferredFont(forTextStyle: .headline)
            retry.accessibilityIdentifier = "thingtime-load-retry"
            retry.addTarget(self, action: #selector(retryFailedLoad), for: .touchUpInside)

            let stack = UIStackView(arrangedSubviews: [title, detail, retry])
            let host = (loadedRootURL ?? webView.url)?.host?.lowercased()
            if host != "thingtime.com" && host != "www.thingtime.com" {
                let production = UIButton(type: .system)
                production.setTitle("Open Thingtime.com", for: .normal)
                production.titleLabel?.font = .preferredFont(forTextStyle: .body)
                production.accessibilityIdentifier = "thingtime-load-production"
                production.addTarget(self, action: #selector(openProductionHome), for: .touchUpInside)
                stack.addArrangedSubview(production)
            }
            stack.axis = .vertical
            stack.alignment = .leading
            stack.spacing = 12
            stack.translatesAutoresizingMaskIntoConstraints = false
            overlay.addSubview(stack)
            webView.addSubview(overlay)
            NSLayoutConstraint.activate([
                overlay.topAnchor.constraint(equalTo: webView.topAnchor),
                overlay.leadingAnchor.constraint(equalTo: webView.leadingAnchor),
                overlay.trailingAnchor.constraint(equalTo: webView.trailingAnchor),
                overlay.bottomAnchor.constraint(equalTo: webView.bottomAnchor),
                stack.leadingAnchor.constraint(equalTo: overlay.safeAreaLayoutGuide.leadingAnchor, constant: 24),
                stack.trailingAnchor.constraint(equalTo: overlay.safeAreaLayoutGuide.trailingAnchor, constant: -24),
                stack.centerYAnchor.constraint(equalTo: overlay.centerYAnchor)
            ])
            failureOverlay = overlay
        }

        @objc private func retryFailedLoad() {
            guard let webView else { return }
            hideLoadFailure()
            guard let target = failedURL ?? loadedRootURL else { return }
            webView.load(URLRequest(url: target))
        }

        @objc private func openProductionHome() {
            openProduction()
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == AuthenticatorSetupBridge.handler { authenticatorSetup.handle(message); return }
            guard message.name == WebView.nativeMessageHandlerName else { return }
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else {
                sendToWeb(type: "native-ack", payload: ["received": jsonCompatibleValue(message.body)])
                return
            }
            if type.hasPrefix("widget-") {
                guard message.frameInfo.isMainFrame, let current = webView?.url, let root = loadedRootURL,
                      LopuVoiceContract.sameOrigin(current, root) else { return }
                if type == "widget-state-request" {
                    sendToWeb(type: "widget-state", payload: ["enabled": WidgetStore.enabled])
                } else if type == "widget-clear" { WidgetStore.clear() }
                else if type == "widget-snapshot", let payload = body["payload"] as? [String: Any] {
                    WidgetStore.save(payload, origin: root.absoluteString)
                }
                return
            }
            switch type {
            case "browser-return-open":
                guard message.frameInfo.isMainFrame, let root = loadedRootURL, let current = webView?.url,
                      LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root),
                      let payload = body["payload"] as? [String: Any], let raw = payload["url"] as? String,
                      let target = URL(string: raw), target.scheme == "https", target.host?.isEmpty == false,
                      target.user == nil, target.password == nil else { return }
                UIApplication.shared.open(target)
            case "lidar-scan":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root) else { return }
                lidar.handle(body, webView: webView, root: root,
                    currentRoot: { [weak self] in self?.loadedRootURL },
                    cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] },
                    reply: { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) })
            case "file-export":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root) else { return }
                fileExports.handle(body, webView: webView, root: root,
                    currentRoot: { [weak self] in self?.loadedRootURL },
                    cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] },
                    reply: { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) })
            case "file-replica":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root) else { return }
                fileReplicas.handle(body, webView: webView, root: root,
                    currentRoot: { [weak self] in self?.loadedRootURL },
                    cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] },
                    verifyDevice: { [weak self, weak webView] scope, deviceId, check in
                        guard let self, let webView else { throw CancellationError() }
                        try await self.mobileDevice.verifyDevice(scope, deviceId: deviceId, webView: webView,
                            cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] }, check: check)
                    }, reply: { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) })
            case "mobile-files":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root) else { return }
                mobileFolders.handle(body, webView: webView, root: root,
                    currentRoot: { [weak self] in self?.loadedRootURL },
                    cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] },
                    verifyOwner: { [weak self, weak webView] scope, check in
                        guard let self, let webView else { throw CancellationError() }
                        try await self.mobileDevice.verifyOwner(scope, webView: webView,
                            cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] }, check: check)
                    }, verifyDevice: { [weak self, weak webView] scope, deviceId, check in
                        guard let self, let webView else { throw CancellationError() }
                        try await self.mobileDevice.verifyDevice(scope, deviceId: deviceId, webView: webView,
                            cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] }, check: check)
                    }, pairedDevice: { [weak self, weak webView] scope, check in
                        guard let self, let webView else { throw CancellationError() }
                        return try await self.mobileDevice.pairedDeviceId(scope, webView: webView,
                            cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] }, check: check)
                    }, reply: { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) })
            case "mobile-device-location":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root) else { return }
                mobileLocation.handle(body, webView: webView, root: root,
                    currentRoot: { [weak self] in self?.loadedRootURL },
                    cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] },
                    reply: { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) })
            case "mobile-device":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frame = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frame, root) else { return }
                mobileDevice.handle(body, webView: webView, root: root,
                    currentRoot: { [weak self] in self?.loadedRootURL },
                    cookies: { [weak self] values, url in self?.cookies(values, matching: url) ?? [] },
                    reply: { [weak self] type, payload in self?.sendToWeb(type: type, payload: payload) })
            case "lopu-chat-activity-sync":
                guard message.frameInfo.isMainFrame, let webView, let root = loadedRootURL,
                      let current = webView.url, LopuVoiceContract.sameOrigin(current, root),
                      let frameURL = message.frameInfo.request.url, LopuVoiceContract.sameOrigin(frameURL, root),
                      let payload = body["payload"] as? [String: Any],
                      let snapshot = LopuChatActivitySnapshot(payload: payload) else { return }
                lopuChats.sync(snapshot, root: root)
            case "notification-settings":
                guard message.frameInfo.isMainFrame, let webView, let rootURL = loadedRootURL,
                      let currentURL = webView.url, LopuVoiceContract.sameOrigin(currentURL, rootURL),
                      let payload = body["payload"] as? [String: Any], let ownerId = payload["ownerId"] as? String,
                      let action = payload["action"] as? String, ["status", "enable", "open-settings"].contains(action) else { return }
                Task { await ThingtimeNativeNotifications.shared.notificationSettings(action: action, ownerId: ownerId) }

            case "lopu-voice-start", "lopu-voice-recordings-sync":
                guard message.frameInfo.isMainFrame, let webView, let rootURL = loadedRootURL,
                      let currentURL = webView.url, LopuVoiceContract.sameOrigin(currentURL, rootURL) else { return }
                let payload = body["payload"] as? [String: Any] ?? [:]
                let ownerId = payload["ownerId"] as? String
                if recordingOwnerId != ownerId {
                    pendingVoiceStart = UUID()
                    pendingRecordingSync = UUID()
                    recordingOwnerId = ownerId
                }
                let startID = UUID()
                if type == "lopu-voice-recordings-sync" { pendingRecordingSync = startID }
                else { pendingVoiceStart = startID }
                let settings = LopuVoiceSessionController.Settings(
                    textResponse: payload["textResponse"] as? Bool ?? false,
                    transcribeMode: payload["transcribeMode"] as? Bool ?? false,
                    providerId: payload["providerId"] as? String ?? "",
                    sessionId: payload["sessionId"] as? String ?? "voice-\(UUID().uuidString)",
                    inputMode: payload["inputMode"] as? String ?? "native-transcript",
                    model: payload["model"] as? String == "__custom__" ? (payload["customModel"] as? String ?? "") : (payload["model"] as? String ?? ""),
                    effort: payload["effort"] as? String ?? "",
                    speed: payload["speed"] as? String ?? "normal",
                    chatId: payload["chatId"] as? String,
                    ownerId: payload["ownerId"] as? String,
                    history: LopuVoiceHistory.bounded(payload["history"] as? [[String: String]] ?? [])
                )
                webView.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
                    let replyURL = URL(string: "/api/v1/lopu/voice/reply", relativeTo: rootURL)?.absoluteURL ?? rootURL
                    let scopedCookies = self?.cookies(cookies, matching: replyURL) ?? []
                    let header = HTTPCookie.requestHeaderFields(with: scopedCookies)["Cookie"] ?? ""
                    Task { @MainActor in
                        guard let self, self.loadedRootURL == rootURL,
                              let currentURL = self.webView?.url, LopuVoiceContract.sameOrigin(currentURL, rootURL),
                              (type == "lopu-voice-recordings-sync" ? self.pendingRecordingSync : self.pendingVoiceStart) == startID else { return }
                        if type == "lopu-voice-recordings-sync" {
                            self.lopuVoice.syncRecordings(ownerId: settings.ownerId, baseURL: rootURL, cookieHeader: header, autoImport: payload["autoImportRecordings"] as? Bool ?? true)
                        } else {
                            self.lopuVoice.start(settings: settings, baseURL: rootURL, cookieHeader: header)
                        }
                    }
                }
            case "lopu-voice-stop":
                cancelVoice()
            default:
                sendToWeb(type: "native-ack", payload: ["received": jsonCompatibleValue(message.body)])
            }
        }

        private func registerChatActivity(root: URL, owner: String, activityId: String, token: String?, contextKey: String, chats: [LopuChatActivitySnapshot.Chat]) async {
            guard let webView, loadedRootURL == root, let current = webView.url,
                  LopuVoiceContract.sameOrigin(current, root) else { return }
            var body: [String: Any] = ["ownerId": owner, "activityId": activityId, "contextKey": contextKey]
            if let token {
                body["token"] = token
#if DEBUG
                body["environment"] = "sandbox"
#else
                body["environment"] = "production"
#endif
                body["chats"] = chats.map { ["chatId": $0.chatId, "status": $0.status, "management": $0.management] }
            }
            guard let data = try? JSONSerialization.data(withJSONObject: body), let json = String(data: data, encoding: .utf8) else { return }
            // Cookie and selected-data-source ownership stay inside the current
            // first-party web session. Never persist or transfer its credentials.
            _ = try? await webView.callAsyncJavaScript(
                """
                if (location.origin !== expectedOrigin) return false;
                const manifestResponse = await fetch('/.well-known/thingtime-capabilities.json', {signal: AbortSignal.timeout(10000)});
                const manifest = await manifestResponse.json();
                const version = manifest.features?.['api.lopu-live-activity']?.version;
                if (!manifestResponse.ok || manifest.schemaVersion !== 1 || manifest.origin !== expectedOrigin || !/^1\\.\\d+\\.\\d+$/.test(version ?? '')) return false;
                if (location.origin !== expectedOrigin) return false;
                const response = await fetch('/api/v1/lopu/live-activity', {
                  method, credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(10000),
                  headers: {'Content-Type':'application/json', Accept:'application/json'}, body: bodyJSON
                });
                return response.ok;
                """,
                arguments: ["expectedOrigin": root.scheme! + "://" + root.host! + (root.port.map { ":\($0)" } ?? ""),
                            "bodyJSON": json, "method": token == nil ? "DELETE" : "POST"],
                in: nil, contentWorld: .page
            )
        }

        fileprivate func sendToWeb(type: String, payload: Any) {
            let envelope: [String: Any] = [
                "type": type,
                "payload": jsonCompatibleValue(payload),
                "sentAt": ISO8601DateFormatter().string(from: Date())
            ]

            guard
                let jsonData = try? JSONSerialization.data(withJSONObject: envelope, options: []),
                let json = String(data: jsonData, encoding: .utf8)
            else {
                return
            }

            webView?.evaluateJavaScript(
                "window.thingtimeNativeBridge?.receiveMessageFromNative(\(json));"
            )
        }

        private func cookies(_ cookies: [HTTPCookie], matching url: URL) -> [HTTPCookie] {
            guard let host = url.host?.lowercased() else { return [] }
            let requestPath = url.path.isEmpty ? "/" : url.path
            let isHTTPS = url.scheme?.lowercased() == "https"
            let now = Date()
            return cookies.filter { cookie in
                let domain = cookie.domain.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
                let cookiePath = cookie.path.isEmpty ? "/" : cookie.path
                let domainMatches = host == domain || host.hasSuffix(".\(domain)")
                let pathMatches = requestPath == cookiePath
                    || (cookiePath.hasSuffix("/") && requestPath.hasPrefix(cookiePath))
                    || requestPath.hasPrefix("\(cookiePath)/")
                let secureMatches = !cookie.isSecure || isHTTPS
                let unexpired = cookie.expiresDate.map { $0 > now } ?? true
                return domainMatches && pathMatches && secureMatches && unexpired
            }
        }

        private func jsonCompatibleValue(_ value: Any) -> Any {
            if JSONSerialization.isValidJSONObject(["value": value]) {
                return value
            }

            return String(describing: value)
        }
    }
}

private final class ThingtimeWKWebView: WKWebView {
    private var lastAppliedSafeAreaInsets: UIEdgeInsets?

    override func layoutSubviews() {
        super.layoutSubviews()
        applyThingtimeScrollInsets()
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        applyThingtimeScrollInsets()
    }

    func applyThingtimeScrollInsets(forceSafeAreaUpdate: Bool = false) {
        let currentSafeAreaInsets = resolvedSafeAreaInsets()

        var contentInset = scrollView.contentInset
        contentInset.top = 0
        contentInset.left = 0
        contentInset.right = 0
        contentInset.bottom = 0
        scrollView.contentInset = contentInset

        var indicatorInsets = scrollView.verticalScrollIndicatorInsets
        indicatorInsets.top = currentSafeAreaInsets.top
        indicatorInsets.bottom = currentSafeAreaInsets.bottom
        scrollView.verticalScrollIndicatorInsets = indicatorInsets

        applyNativeSafeAreaVariables(currentSafeAreaInsets, force: forceSafeAreaUpdate)
    }

    private func resolvedSafeAreaInsets() -> UIEdgeInsets {
        var insets = safeAreaInsets

        guard let window else {
            return insets
        }

        let windowInsets = window.safeAreaInsets
        let frameInWindow = convert(bounds, to: window)
        let bottomUnsafeStart = window.bounds.height - windowInsets.bottom
        let rightUnsafeStart = window.bounds.width - windowInsets.right

        insets.top = max(insets.top, windowInsets.top - frameInWindow.minY, 0)
        insets.right = max(insets.right, frameInWindow.maxX - rightUnsafeStart, 0)
        insets.bottom = max(insets.bottom, frameInWindow.maxY - bottomUnsafeStart, 0)
        insets.left = max(insets.left, windowInsets.left - frameInWindow.minX, 0)

        if insets.top < 1, frameInWindow.minY < 1, let statusBarHeight = window.windowScene?.statusBarManager?.statusBarFrame.height {
            insets.top = max(insets.top, statusBarHeight)
        }

        return insets
    }

    private func applyNativeSafeAreaVariables(_ insets: UIEdgeInsets, force: Bool) {
        if !force, let lastAppliedSafeAreaInsets, lastAppliedSafeAreaInsets.isApproximatelyEqual(to: insets) {
            return
        }

        lastAppliedSafeAreaInsets = insets

        let script = """
        (() => {
          const root = document.documentElement;
          if (!root) return;
          const values = {
            top: '\(Self.cssPixels(insets.top))',
            right: '\(Self.cssPixels(insets.right))',
            bottom: '\(Self.cssPixels(insets.bottom))',
            left: '\(Self.cssPixels(insets.left))'
          };
          root.style.setProperty('--thingtime-native-safe-area-top', values.top);
          root.style.setProperty('--thingtime-native-safe-area-right', values.right);
          root.style.setProperty('--thingtime-native-safe-area-bottom', values.bottom);
          root.style.setProperty('--thingtime-native-safe-area-left', values.left);
          root.style.setProperty('--thingtime-safe-area-top', values.top);
          root.style.setProperty('--thingtime-safe-area-right', values.right);
          root.style.setProperty('--thingtime-safe-area-bottom', values.bottom);
          root.style.setProperty('--thingtime-safe-area-left', values.left);
        })();
        """

        evaluateJavaScript(script, completionHandler: nil)
    }

    private static func cssPixels(_ value: CGFloat) -> String {
        "\(Int(ceil(value)))px"
    }
}

private extension UIEdgeInsets {
    func isApproximatelyEqual(to other: UIEdgeInsets) -> Bool {
        abs(top - other.top) < 0.5
            && abs(right - other.right) < 0.5
            && abs(bottom - other.bottom) < 0.5
            && abs(left - other.left) < 0.5
    }
}
