import CoreLocation
import UIKit

@MainActor
protocol MobileLocationDriving: AnyObject {
    var authorization: CLAuthorizationStatus { get }
    var fullAccuracy: Bool { get }
    var received: (([CLLocation]) -> Void)? { get set }
    var authorizationChanged: (() -> Void)? { get set }
    func requestPermission(always: Bool)
    func start(background: Bool)
    /// Asks for one new fix, moved or not.
    func refresh()
    func stop()
}

@MainActor
private final class SystemMobileLocationDriver: NSObject, MobileLocationDriving, @preconcurrency CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private let relaunchManager = CLLocationManager()
    private var backgroundActive = false
    var received: (([CLLocation]) -> Void)?
    var authorizationChanged: (() -> Void)?
    var authorization: CLAuthorizationStatus { manager.authorizationStatus }
    var fullAccuracy: Bool { manager.accuracyAuthorization == .fullAccuracy }
    override init() {
        super.init()
        manager.delegate = self
        relaunchManager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        // Core Location reports movement only. `refresh` covers a phone at rest.
        manager.distanceFilter = MobileDeviceLocation.movedDistance
        manager.activityType = .other
    }
    func requestPermission(always: Bool) {
        if always { manager.requestAlwaysAuthorization() }
        else { manager.requestWhenInUseAuthorization() }
    }
    func start(background: Bool) {
        if background {
            guard !backgroundActive else { return }
            backgroundActive = true
            manager.allowsBackgroundLocationUpdates = true
            // Opted-in history needs regular real fixes even after a stop in travel.
            manager.pausesLocationUpdatesAutomatically = false
            manager.startUpdatingLocation()
            // Standard updates do not relaunch a terminated app. Retain this
            // separate low-power monitor so iOS can wake us on eligible movement.
            if CLLocationManager.significantLocationChangeMonitoringAvailable() {
                relaunchManager.startMonitoringSignificantLocationChanges()
            }
        } else {
            if backgroundActive { stop() }
            manager.requestLocation()
        }
    }
    func refresh() {
        guard backgroundActive else { manager.requestLocation(); return }
        // A restarted session delivers its first fix whatever the distance filter.
        manager.stopUpdatingLocation(); manager.startUpdatingLocation()
    }
    func stop() {
        backgroundActive = false
        relaunchManager.stopMonitoringSignificantLocationChanges()
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
    }
    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        if manager === relaunchManager {
            // This service may immediately replay a cached event. Standard
            // updates supply regular fixes; retain a fresh wake-up fix if needed.
            guard backgroundActive else { return }
        }
        received?(locations)
    }
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if manager === self.manager { authorizationChanged?() }
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Failure is not a position. A later location event or explicit foreground
        // request may retry; no fabricated coordinate or polling loop is emitted.
    }
}

@MainActor
final class MobileDeviceLocation {
    typealias Scope = MobileDevicePairing.Scope
    static let shared = MobileDeviceLocation()
    // Sampling targets, not wake-up timers. Never manufacture absent fixes.
    // A moving phone records a fix a minute; a phone at rest records one an hour,
    // or one per `sampleInterval` while the app is open.
    static let movingInterval: TimeInterval = 60
    static let sampleInterval: TimeInterval = 5 * 60
    static let restingInterval: TimeInterval = 60 * 60
    static let movedDistance: CLLocationDistance = 50
    /// Fixes wait on the phone and go up together, at most this often while the
    /// app is in the background. Every upload is a billed server request.
    static let uploadInterval: TimeInterval = 5 * 60
    /// About 35 KB of the 64 KB request the server accepts.
    static let batchSize = 100
    static let authorizationChangedNotification = Notification.Name("ThingtimeMobileLocationAuthorizationChanged")
    struct Binding: Codable, Equatable {
        let scope: Scope
        let collectionId: String
        var backgroundAuthorized: Bool
        var enabledAt: Date?
        var lastObservationAt: Date?
        init(scope: Scope, collectionId: String, backgroundAuthorized: Bool = true, enabledAt: Date? = nil) {
            self.scope = scope; self.collectionId = collectionId; self.backgroundAuthorized = backgroundAuthorized
            self.enabledAt = enabledAt
        }
        private enum CodingKeys: CodingKey { case scope, collectionId, backgroundAuthorized, enabledAt, lastObservationAt }
        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: CodingKeys.self)
            scope = try values.decode(Scope.self, forKey: .scope)
            collectionId = try values.decode(String.self, forKey: .collectionId)
            // Older/partial preferences never imply fresh background authority.
            backgroundAuthorized = try values.decodeIfPresent(Bool.self, forKey: .backgroundAuthorized) ?? false
            enabledAt = try values.decodeIfPresent(Date.self, forKey: .enabledAt)
            lastObservationAt = try values.decodeIfPresent(Date.self, forKey: .lastObservationAt)
        }
    }
    private let driver: MobileLocationDriving
    private let outbox: MobileDeviceLocationOutbox
    private let load: () -> Binding?
    private let save: (Binding?) -> Void
    private let now: () -> Date
    private let appIsActive: () -> Bool
    /// Uploads a batch and returns the fixes the server settled.
    typealias Send = ([MobileDeviceLocationObservation], Scope, @escaping () throws -> Void) async throws -> Set<UUID>
    private let send: Send
    /// Decides whether background location may run for an origin and reports
    /// the answer to `decide`, which may be called later. The app asks the
    /// administrator's `iphone.location` Automation switch.
    typealias AutomationGate = @MainActor (_ origin: URL, _ decide: @escaping @MainActor (Bool) -> Void) -> Void
    static let automationSwitchGate: AutomationGate = { origin, decide in
        Task { @MainActor in decide(await ThingtimeAutomationSwitches.shared.isEnabled("iphone.location", origin: origin)) }
    }
    private let automationGate: AutomationGate
    private var binding: Binding?
    private var scope: Scope? { binding?.scope }
    private var generation = UUID()
    private var work: Task<Void, Never>?
    private var nextUpload: Task<Void, Never>?
    private var lastUploadAt: Date?
    /// Kept in memory only: a coordinate never goes into the saved preference.
    private var lastFix: CLLocation?
    /// Set while a request waits for a new fix, which then counts whatever its distance.
    private var wantsFix = false
    /// Fixes the server refused (for example a clock set wrong). They stay on the
    /// phone and are tried again after the next launch.
    private var refused: Set<UUID> = []
    private(set) var error: String?
    private var started = false
    private var foregroundObserver: NSObjectProtocol?
    private var paused = false

    convenience init() {
        let root = URL.applicationSupportDirectory.appendingPathComponent("MobileLocationOutbox", isDirectory: true)
        let transport = MobileDeviceLocationTransport.make()
        let key = "thingtime.mobile-device.location.v1"
        self.init(driver: SystemMobileLocationDriver(), outbox: .init(root: root), load: {
            guard let data = UserDefaults.standard.data(forKey: key),
                  let decoded = try? JSONDecoder().decode(Binding.self, from: data),
                  let validated = try? Scope(ownerId: decoded.scope.ownerId, url: decoded.scope.origin), decoded.scope == validated, UUID(uuidString: decoded.collectionId) != nil else { return nil }
            return decoded
        }, save: { scope in
            if let scope, let data = try? JSONEncoder().encode(scope) { UserDefaults.standard.set(data, forKey: key) }
            else { UserDefaults.standard.removeObject(forKey: key) }
        }, send: { observations, scope, check in try await transport.send(observations, scope: scope, check: check) },
           automationGate: MobileDeviceLocation.automationSwitchGate)
    }
    init(driver: MobileLocationDriving, outbox: MobileDeviceLocationOutbox, load: @escaping () -> Binding?,
         save: @escaping (Binding?) -> Void, now: @escaping () -> Date = Date.init,
         appIsActive: @escaping () -> Bool = { UIApplication.shared.applicationState == .active },
         send: @escaping Send,
         automationGate: @escaping AutomationGate = { _, decide in decide(true) }) {
        self.driver = driver; self.outbox = outbox; self.load = load; self.save = save; self.now = now; self.appIsActive = appIsActive; self.send = send
        self.automationGate = automationGate
        driver.received = { [weak self] locations in self?.receive(locations) }
        driver.authorizationChanged = { [weak self] in
            self?.reconcile()
            NotificationCenter.default.post(name: Self.authorizationChangedNotification, object: nil)
        }
    }
    /// Restore only existing opt-in; never ask for permission during launch.
    func activate(foreground: Bool = false) {
        guard !started else { return }; started = true
        foregroundObserver = NotificationCenter.default.addObserver(forName: UIScene.willEnterForegroundNotification,
            object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.pauseForVerification() } }
        binding = load(); paused = foreground || binding?.backgroundAuthorized != true
        if foreground { suspendAuthorization() } else { reconcile() }
    }
    deinit { if let foregroundObserver { NotificationCenter.default.removeObserver(foregroundObserver) } }
    func pauseForVerification() { suspendAuthorization() }
    /// Drop execution authority while preserving the user's scoped preference and
    /// immutable offline observations. A background-only relaunch cannot resume
    /// until the same foreground owner/origin is authenticated again.
    func suspendAuthorization(matching selected: Scope? = nil) {
        if let selected, scope != selected { return }
        paused = true; generation = UUID(); work?.cancel(); work = nil; driver.stop()
        if var binding { binding.backgroundAuthorized = false; self.binding = binding; save(binding) }
    }
    func verified(_ selected: Scope) {
        guard scope == selected else { if scope != nil { suspendAuthorization() }; return }
        if var binding { binding.backgroundAuthorized = true; self.binding = binding; save(binding) }
        paused = false; reconcile()
    }
    /// The native bridge calls this only after matching foreground account and
    /// paired-device verification. It never grants Core Location permission.
    func enable(_ selected: Scope, collectionId: String) throws {
        guard UUID(uuidString: collectionId) != nil else { throw MobileDevicePairing.Failure.invalid }
        if binding?.scope == selected, binding?.collectionId == collectionId {
            verified(selected)
            return
        }
        if let old = scope { disable(matching: old) }
        let newBinding = Binding(scope: selected, collectionId: collectionId, enabledAt: now())
        binding = newBinding; save(newBinding); paused = false; error = nil; reconcile()
    }
    func disable(matching selected: Scope? = nil) {
        if let selected, scope != selected { return }
        let old = scope
        binding = nil; save(nil); generation = UUID(); work?.cancel(); work = nil; driver.stop()
        lastFix = nil; lastUploadAt = nil; refused = []
        if let old { do { try outbox.clear(scope: old) } catch { self.error = "Saved location cleanup is pending. Retry when this device is unlocked." } }
    }
    func requestPermission(always: Bool) {
        guard appIsActive() else { return }
        driver.requestPermission(always: always)
    }
    var status: [String: Any] {
        let authorization: String
        switch driver.authorization {
        case .authorizedAlways: authorization = "always"
        case .authorizedWhenInUse: authorization = "when-in-use"
        case .denied: authorization = "denied"
        case .restricted: authorization = "restricted"
        default: authorization = "not-requested"
        }
        var result: [String: Any] = ["enabled": scope != nil, "authorization": authorization,
            "precision": driver.fullAccuracy ? "precise" : "approximate",
            "backgroundAvailable": driver.authorization == .authorizedAlways,
            // Keep the existing relaunch mode readable by 1.1 web clients.
            "collectionMode": "significant-change", "samplingMode": "standard"]
        if let error { result["error"] = error }
        return result
    }
    func status(for selected: Scope) -> [String: Any] {
        var result = status
        if scope != selected {
            result["enabled"] = false
            result.removeValue(forKey: "error")
        }
        return result
    }
    private var canUseLocation: Bool {
        driver.authorization == .authorizedAlways || (driver.authorization == .authorizedWhenInUse && appIsActive())
    }
    private func reconcile() {
        guard scope != nil, binding?.backgroundAuthorized == true, !paused else { driver.stop(); return }
        guard canUseLocation else {
            driver.stop()
            generation = UUID(); work?.cancel(); work = nil
            return
        }
        // The administrator's Automation switch decides whether background
        // location history runs at all; off (or unknown) keeps it stopped.
        guard let origin = scope?.origin else { driver.stop(); return }
        let token = generation
        automationGate(origin) { [weak self] allowed in
            guard let self, self.generation == token, !self.paused, self.scope?.origin == origin else { return }
            guard allowed else { self.driver.stop(); return }
            self.driver.start(background: self.driver.authorization == .authorizedAlways)
            self.flush()
        }
    }
    private func receive(_ locations: [CLLocation]) {
        guard !paused, var binding, binding.backgroundAuthorized, canUseLocation else { return }
        let receivedAt = now()
        var queued = false
        do {
            for location in locations.sorted(by: { $0.timestamp < $1.timestamp }) {
                let observedAt = location.timestamp
                // Cached fixes must never predate an explicit new collection grant.
                if let enabledAt = binding.enabledAt, observedAt < enabledAt { continue }
                // Older installations have no stored watermark. Avoid importing an
                // arbitrary cached initial fix when upgrading their active grant.
                if binding.enabledAt == nil, binding.lastObservationAt == nil,
                   observedAt < receivedAt.addingTimeInterval(-Self.sampleInterval) { continue }
                if let last = binding.lastObservationAt, !isDue(location, after: observedAt.timeIntervalSince(last)) { continue }
                guard let observation = MobileDeviceLocationObservation(location: location, fullAccuracy: driver.fullAccuracy,
                    collectionId: binding.collectionId, now: receivedAt) else { continue }
                try outbox.append(observation, scope: binding.scope)
                queued = true; lastFix = location; wantsFix = false
                binding.lastObservationAt = observation.observedAt
                self.binding = binding
                save(binding)
            }
        } catch { self.error = "Location could not be saved securely. Free local storage or unlock this device and retry." }
        // High-frequency Core Location callbacks do not drive network retries.
        if queued { flushWhenDue() }
    }
    private func isDue(_ location: CLLocation, after elapsed: TimeInterval) -> Bool {
        // Core Location can hand over a remembered fix first; a request needs a new one.
        if wantsFix, elapsed > 0, now().timeIntervalSince(location.timestamp) < 30 { return true }
        if elapsed >= (appIsActive() ? Self.sampleInterval : Self.restingInterval) { return true }
        guard elapsed >= Self.movingInterval else { return false }
        // Without an earlier fix in memory iOS has just relaunched us for movement.
        guard let lastFix else { return true }
        // A jump inside the fix's own error is not movement.
        return location.distance(from: lastFix) >= max(Self.movedDistance, location.horizontalAccuracy)
    }
    private func flushWhenDue() {
        let wait = appIsActive() ? 0 : Self.uploadInterval - now().timeIntervalSince(lastUploadAt ?? .distantPast)
        guard wait > 0 else { flush(); return }
        guard nextUpload == nil else { return }
        // Carries the last fixes of a trip, when no further movement wakes us.
        nextUpload = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(wait)) } catch { return }
            self?.nextUpload = nil
            self?.flush()
        }
    }
    private var isStale: Bool {
        guard !paused, let binding, binding.backgroundAuthorized, canUseLocation else { return false }
        return now().timeIntervalSince(binding.lastObservationAt ?? .distantPast) >= Self.restingInterval
    }
    /// A background refresh: records where a phone at rest is, then uploads.
    func flushAndWait(check: @escaping () throws -> Void) async throws {
        if isStale { await takeFix(); try check() }
        flush(check: check)
        await work?.value
        try check()
    }
    /// Another device asked for this phone's location: take one fix and upload
    /// everything saved. It obeys the same consent, account and Automation switch.
    func answerRequest() async {
        guard !paused, let selected = scope, binding?.backgroundAuthorized == true, canUseLocation else { return }
        let allowed = await withCheckedContinuation { answer in automationGate(selected.origin) { answer.resume(returning: $0) } }
        guard allowed, !paused, scope == selected else { return }
        await takeFix()
        try? await flushAndWait(check: {})
    }
    /// iOS gives a background task about 30 seconds, so a fix gets at most 10.
    private func takeFix() async {
        wantsFix = true
        driver.refresh()
        for _ in 0..<20 where wantsFix { try? await Task.sleep(for: .milliseconds(500)) }
        wantsFix = false
    }
    func flush(check externalCheck: @escaping () throws -> Void = {}) {
        guard !paused, binding?.backgroundAuthorized == true, let selected = scope, work == nil, canUseLocation else { return }
        nextUpload?.cancel(); nextUpload = nil
        let operation = generation
        work = Task { [weak self] in
            guard let self else { return }
            defer { if generation == operation { work = nil } }
            let check = { [weak self] in
                try Task.checkCancellation(); try externalCheck()
                guard self?.paused == false, self?.binding?.backgroundAuthorized == true, self?.generation == operation, self?.scope == selected,
                      self?.canUseLocation == true else { throw CancellationError() }
            }
            do {
                // Resource batch only: queued history has no product item cap.
                // Further events, foreground verification and refreshes resume it.
                for _ in 0..<25 {
                    try check()
                    let batch = try outbox.batch(Self.batchSize, skipping: refused, scope: selected)
                    if batch.isEmpty { break }
                    lastUploadAt = now()
                    let settled = try await send(batch, selected, check)
                    try check()
                    for id in settled { try outbox.acknowledge(id, scope: selected) }
                    refused.formUnion(Set(batch.map(\.id)).subtracting(settled))
                }
                error = nil
            } catch MobileDeviceLocationTransport.Failure.collectionChanged { if generation == operation { disable(matching: selected) } }
            catch MobileDevicePairing.Failure.revoked { if generation == operation { disable(matching: selected) } }
            catch is CancellationError { }
            catch { if generation == operation { self.error = "Location history is saved on this device and will retry when the connection is available." } }
        }
    }
}
