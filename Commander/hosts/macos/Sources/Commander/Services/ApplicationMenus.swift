import AppKit
import ApplicationServices
import Combine

/// Reads and chooses menu items of other apps through Accessibility.
enum ApplicationMenuReader {
  private static let maximumDepth = 4
  // A menu this long is a list the app builds from data (fonts, bookmarks,
  // history), not a set of commands.
  private static let maximumCommandsInMenu = 80
  // AppKit exposes a menu item's action as its identifier. These two are the
  // open windows and recent documents, which change constantly and name private files.
  private static let dynamicItemIdentifiers: Set<String> = ["makeKeyAndOrderFront:", "_openRecentDocument:"]
  // Limit: English titles only, for apps whose menus carry no identifiers.
  // Use identifiers instead if other languages need the same filtering.
  private static let skippedMenus: Set<String> = [
    "Apple", "Services", "History", "Bookmarks", "Favorites", "Favourites",
  ]

  static func read(pid: pid_t) -> [[String]] {
    guard let menuBar = menuBar(pid: pid) else { return [] }
    var paths: [[String]] = []
    for menu in children(menuBar).dropFirst() { collect(menu, path: [], into: &paths) }
    return paths
  }

  static func isSearchable(title: String, identifier: String?) -> Bool {
    // Recent Folders, Recent Items, Recently Closed, Open Recent and so on.
    !title.isEmpty && !title.hasPrefix("Recent") && !title.hasPrefix("Open Recent")
      && !skippedMenus.contains(title) && !dynamicItemIdentifiers.contains(identifier ?? "")
  }

  @MainActor
  static func choose(_ path: [String], pid: pid_t, bundlePath: String) async throws {
    guard AXIsProcessTrusted() else { throw ApplicationMenuError.needsAccessibility }
    // A process ID can be reused, so check that it is still the same app.
    guard let application = NSRunningApplication(processIdentifier: pid),
          !application.isTerminated, application.bundleURL?.path == bundlePath else {
      throw ApplicationMenuError.notRunning
    }
    let name = application.localizedName ?? "The app"
    _ = application.activate(options: [.activateAllWindows])
    for _ in 0..<50 where NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
      try await Task.sleep(for: .milliseconds(20))
    }
    // The app enables menu items for its front window just after it activates.
    try await Task.sleep(for: .milliseconds(100))
    try await Task.detached {
      guard var element = menuBar(pid: pid) else { throw ApplicationMenuError.notFound(name) }
      for title in path {
        guard let next = items(of: element).first(where: { string($0, kAXTitleAttribute) == title }) else {
          throw ApplicationMenuError.notFound(name)
        }
        element = next
      }
      var enabled: CFTypeRef?
      AXUIElementCopyAttributeValue(element, kAXEnabledAttribute as CFString, &enabled)
      guard enabled as? Bool != false else { throw ApplicationMenuError.disabled(name) }
      // An item that opens a dialog can hold the reply until it closes, which reads as a timeout.
      let result = AXUIElementPerformAction(element, kAXPressAction as CFString)
      guard result == .success || result == .cannotComplete else { throw ApplicationMenuError.notFound(name) }
    }.value
  }

  private static func collect(_ item: AXUIElement, path: [String], into paths: inout [[String]]) {
    let title = string(item, kAXTitleAttribute) ?? ""
    guard isSearchable(title: title, identifier: string(item, kAXIdentifierAttribute)) else { return }
    let path = path + [title]
    let nested = items(of: item)
    if nested.isEmpty {
      if path.count > 1 { paths.append(path) }
    } else if path.count < maximumDepth, nested.count <= maximumCommandsInMenu {
      for child in nested { collect(child, path: path, into: &paths) }
    }
  }

  /// A menu bar item or submenu item holds one AXMenu, which holds the items.
  private static func items(of element: AXUIElement) -> [AXUIElement] {
    children(element).flatMap { child in
      string(child, kAXRoleAttribute) == kAXMenuRole ? children(child) : [child]
    }
  }

  private static func menuBar(pid: pid_t) -> AXUIElement? {
    let application = AXUIElementCreateApplication(pid)
    // Set before every other call: a hung app must not hold this queue.
    AXUIElementSetMessagingTimeout(application, 0.75)
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXMenuBarAttribute as CFString, &value) == .success,
          let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
  }

  private static func children(_ element: AXUIElement) -> [AXUIElement] {
    var value: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value)
    return value as? [AXUIElement] ?? []
  }

  private static func string(_ element: AXUIElement, _ attribute: String) -> String? {
    var value: CFTypeRef?
    AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
    return value as? String
  }
}

enum ApplicationMenuError: LocalizedError {
  case needsAccessibility, notRunning, notFound(String), disabled(String)

  var errorDescription: String? {
    switch self {
    case .needsAccessibility:
      "Allow Commander in System Settings → Privacy & Security → Accessibility to choose menu items."
    case .notRunning: "This app is no longer open."
    case .notFound(let name): "\(name) no longer has this menu item."
    case .disabled(let name): "\(name) has this menu item turned off right now."
    }
  }
}

/// Sends each open app's menu items to the service: once at launch, then when
/// the user switches to an app. Nothing polls.
@MainActor
final class ApplicationMenuIndexer {
  private static let launchDelay: Duration = .seconds(10)
  private static let activationDelay: Duration = .seconds(2)
  private static let minimumSecondsBetweenReads: TimeInterval = 120

  private let endpoint: URL
  private let nativeToken: String
  private let queue = DispatchQueue(label: "com.thingtime.Commander.application-menus", qos: .utility)
  private var observers: Set<AnyCancellable> = []
  private var lastRead: [pid_t: Date] = [:]
  private var wasEnabled = false

  init(ready: DaemonReady) {
    endpoint = URL(string: ready.url)!.appendingPathComponent("api/native/application-menus")
    nativeToken = ready.nativeToken
    observe(NSWorkspace.didActivateApplicationNotification) { [weak self] in
      await self?.index($0, after: Self.activationDelay)
    }
    observe(NSWorkspace.didTerminateApplicationNotification) { [weak self] in await self?.forget($0) }
    Task { [weak self] in
      try? await Task.sleep(for: Self.launchDelay)
      await self?.indexOpenApplications()
    }
  }

  private func observe(
    _ name: Notification.Name,
    perform: @escaping @MainActor (NSRunningApplication) async -> Void
  ) {
    NSWorkspace.shared.notificationCenter.publisher(for: name)
      .compactMap { $0.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication }
      .sink { application in Task { @MainActor in await perform(application) } }
      .store(in: &observers)
  }

  private func indexOpenApplications() async {
    guard await isEnabled() else { return }
    for application in NSWorkspace.shared.runningApplications { await read(application) }
  }

  private func index(_ application: NSRunningApplication, after delay: Duration) async {
    guard isStale(application.processIdentifier) else { return }
    // An app that was just opened builds its menus in its first moments.
    try? await Task.sleep(for: delay)
    let wasEnabled = wasEnabled
    guard await isEnabled() else { return }
    if wasEnabled { await read(application) } else { await indexOpenApplications() }
  }

  private func isStale(_ pid: pid_t) -> Bool {
    lastRead[pid].map { -$0.timeIntervalSinceNow > Self.minimumSecondsBetweenReads } ?? true
  }

  private func read(_ application: NSRunningApplication) async {
    let pid = application.processIdentifier
    guard application.activationPolicy == .regular, !application.isTerminated,
          pid != ProcessInfo.processInfo.processIdentifier, isStale(pid), AXIsProcessTrusted(),
          let name = application.localizedName, let bundlePath = application.bundleURL?.path else { return }
    lastRead[pid] = Date()
    let menus = await withCheckedContinuation { continuation in
      queue.async { continuation.resume(returning: ApplicationMenuReader.read(pid: pid)) }
    }
    guard !application.isTerminated, !menus.isEmpty else { return }
    await send(["pid": Int(pid), "name": name, "bundlePath": bundlePath, "menus": menus])
  }

  private func forget(_ application: NSRunningApplication) async {
    guard lastRead.removeValue(forKey: application.processIdentifier) != nil else { return }
    await send(["pid": Int(application.processIdentifier), "name": "", "bundlePath": "", "menus": [String]()])
  }

  private func isEnabled() async -> Bool {
    let reply = try? await URLSession.shared.data(for: request(method: "GET")).0
    let object = reply.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
    let enabled = object?["enabled"] as? Bool ?? false
    // Turning the setting off clears the service's list, so read every app again next time.
    if !enabled { lastRead.removeAll() }
    wasEnabled = enabled
    return enabled
  }

  private func send(_ body: [String: Any]) async {
    var request = request(method: "PUT")
    request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    _ = try? await URLSession.shared.data(for: request)
  }

  private func request(method: String) -> URLRequest {
    var request = URLRequest(url: endpoint)
    request.httpMethod = method
    request.timeoutInterval = 10
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue(nativeToken, forHTTPHeaderField: "X-Commander-Native")
    return request
  }
}
