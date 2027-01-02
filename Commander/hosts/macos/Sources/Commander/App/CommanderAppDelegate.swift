import AppKit

@MainActor
final class CommanderAppDelegate: NSObject, NSApplicationDelegate {
  private static let launcherHotKeyIdentifier = "launcher"
  private let daemon = DaemonSupervisor()
  private let portInspector = LoopbackPortInspector()
  private let keychain = KeychainStore()
  private let loginItem = LaunchAtLoginService()
  private var daemonReady: DaemonReady?
  private var launchers: [UUID: LauncherPanelController] = [:]
  private var launcherRecency: [UUID: UInt64] = [:]
  private var recencyCounter: UInt64 = 0
  private var settings: SettingsWindowController?
  private var processes: SettingsWindowController?
  private var sharedMetrics: SystemMetricsService?
  private var applicationMenus: ApplicationMenuIndexer?
  private var statusItem: CommanderStatusItem?
  private var hotKeyRegistry: GlobalHotKeyRegistry?
  private var hotKeyShortcut: String?
  private var commandHotKeyShortcuts: [String: String] = [:]
  private var windowMode = LauncherWindowMode.standard
  private var useCustomWindowResizeHandling = true
  private var pinningEnabled = true
  private var defaultPinned = false
  private var focusRecentOnCurrentDisplay = true
  private var hasAppliedWindowPinningSettings = false
  private var isTerminating = false
  private var pendingOAuthCallbacks: [URL] = []
  private var restartPolicy = DaemonRestartPolicy()
  private var pendingRestart: Task<Void, Never>?
  /// Set while Commander is restarting its service by itself.
  private var recovery: ServiceRecovery?
  private var servicePort = DaemonSupervisor.defaultPort
  private var serviceHasStarted = false

  /// Windows to bring back once an automatic restart is ready.
  private struct ServiceRecovery {
    var showLauncher = false
    var showSettings = false
    var showProcesses = false
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.setActivationPolicy(.accessory)
    NSApp.mainMenu = CommanderApplicationMenu.make()
    startDaemon()
  }

  func applicationWillTerminate(_ notification: Notification) {
    CommanderLog.append("Commander quit normally.")
    isTerminating = true
    pendingRestart?.cancel()
    pendingRestart = nil
    tearDownRuntime(stopDaemon: true)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    if daemonReady == nil, recovery != nil {
      recovery?.showLauncher = true
    } else {
      showMostRecentLauncher()
    }
    return false
  }

  func application(_ application: NSApplication, open urls: [URL]) {
    for url in urls {
      if CommanderOAuthCallback.isValid(url) {
        receiveOAuthCallback(url)
      } else if let query = CommanderSearchLink.query(url) {
        showMostRecentLauncher(query: query)
      }
    }
  }

  private func startDaemon(port: Int = DaemonSupervisor.defaultPort) {
    daemon.start(port: port, onUnexpectedExit: { [weak self] error in
      self?.handleUnexpectedDaemonExit(error)
    }) { [weak self] result in
      guard let self else { return }
      switch result {
      case .success(let ready):
        guard self.daemon.isReadyAndRunning(pid: ready.pid) else { return }
        self.servicePort = ready.port
        self.serviceHasStarted = true
        self.buildWindows(ready: ready)
        if let recovery = self.recovery {
          self.recovery = nil
          NSLog("Commander service is running again (PID %d).", ready.pid)
          if recovery.showLauncher { self.showMostRecentLauncher() }
          if recovery.showSettings { self.settings?.show() }
          if recovery.showProcesses { self.showProcessesWindow() }
        } else {
          self.showMostRecentLauncher()
        }
      case .failure(let error):
        if case .alreadyRunning? = error as? DaemonError { return }
        if let daemonError = error as? DaemonError, daemonError.restartsAutomatically {
          self.scheduleAutomaticRestart(after: daemonError)
        } else {
          self.recovery = nil
          self.presentStartupError(error)
        }
      }
    }
  }

  /// Restarts the service after a crash, hang at startup or memory-recovery
  /// exit, backing off between attempts. Asks the user only once the restart
  /// budget for the recent window is spent.
  private func scheduleAutomaticRestart(after error: DaemonError) {
    guard !isTerminating else { return }
    switch restartPolicy.recordFailure() {
    case .restart(let delay, let attempt):
      NSLog(
        "Commander service stopped because %@; restarting automatically in %.1f s (attempt %d of %d).",
        error.restartReason, delay, attempt, restartPolicy.maximumRestarts
      )
      // A first launch that is still retrying shows the launcher as usual.
      if recovery == nil { recovery = ServiceRecovery(showLauncher: !serviceHasStarted) }
      pendingRestart?.cancel()
      let port = servicePort
      pendingRestart = Task { @MainActor [weak self] in
        try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
        guard let self, !Task.isCancelled, !self.isTerminating else { return }
        self.pendingRestart = nil
        self.startDaemon(port: port)
      }
    case .giveUp(let recentFailures):
      NSLog("Commander service stopped %d times in a row; waiting for the user.", recentFailures)
      recovery = nil
      let automaticRestarts = recentFailures - 1
      if serviceHasStarted {
        presentServiceError(error, automaticRestarts: automaticRestarts)
      } else {
        presentStartupError(error, automaticRestarts: automaticRestarts)
      }
    }
  }

  private func buildWindows(ready: DaemonReady) {
    daemonReady = ready
    sharedMetrics = SystemMetricsService(daemonPID: ready.pid)
    applicationMenus = ApplicationMenuIndexer(ready: ready)
    settings = SettingsWindowController(ready: ready, bridge: makeBridge(ready: ready, launcherID: nil))
    _ = try? createLauncher(show: false)
    let callbacks = pendingOAuthCallbacks
    pendingOAuthCallbacks.removeAll(keepingCapacity: false)
    callbacks.forEach(receiveOAuthCallback)
  }

  private func receiveOAuthCallback(_ url: URL) {
    guard CommanderOAuthCallback.isValid(url) else { return }
    guard let ready = daemonReady else {
      pendingOAuthCallbacks.append(url)
      return
    }
    Task { @MainActor [weak self] in
      do {
        try await OAuthCallbackHandoff(ready: ready).deliver(url)
        self?.settings?.show(tab: .account)
      } catch {
        NSLog("Commander OAuth callback handoff failed: %@", error.localizedDescription)
      }
    }
  }

  private func makeBridge(ready: DaemonReady, launcherID: UUID?) -> CommanderNativeBridge {
    CommanderNativeBridge(
      ready: ready,
      keychain: keychain,
      loginItem: loginItem,
      showLauncher: { [weak self] in self?.showLauncher(id: launcherID) },
      hideLauncher: { [weak self] in self?.launcher(id: launcherID)?.hide() },
      dismissLauncher: { [weak self] in
        self?.launcher(id: launcherID)?.hide(restoringPreviousApplication: true)
      },
      launcherState: { [weak self] in
        guard let self, let launcher = self.launcher(id: launcherID) else {
          throw CommanderHostError.launcherUnavailable
        }
        return launcher.statePayload
      },
      updateLauncherPin: { [weak self] pinned in
        guard let self else { throw CommanderHostError.launcherUnavailable }
        return try self.setLauncherPinned(id: launcherID, pinned: pinned)
      },
      openNewLauncherWindow: { [weak self] in
        guard let self else { throw CommanderHostError.launcherUnavailable }
        return try self.createLauncher(show: true, screen: self.activeScreen()).statePayload
      },
      commandHotKeyReady: { [weak self] itemID in
        self?.launcher(id: launcherID)?.commandHotKeyReady(itemID: itemID)
      },
      pasteClipboard: { [weak self] text, preserveClipboard in
        await self?.launcher(id: launcherID)?.paste(text, preserveClipboard: preserveClipboard) ?? [
          "copied": false,
          "pasted": false,
          "requiresAccessibility": false,
        ]
      },
      pasteTargetName: { [weak self] in self?.launcher(id: launcherID)?.pasteTargetName },
      showSettings: { [weak self] tab in self?.settings?.show(tab: tab) },
      updateHotKeys: { [weak self] launcherShortcut, commandShortcuts in
        try self?.updateHotKeys(
          launcherShortcut: launcherShortcut,
          commandShortcuts: commandShortcuts
        )
      },
      updateMenuBar: { [weak self] visible in self?.setMenuBarVisible(visible) },
      updateWindowMode: { [weak self] mode in try self?.setWindowMode(mode) },
      updateCustomWindowResizeHandling: { [weak self] enabled in
        self?.setCustomWindowResizeHandling(enabled)
      },
      updateWindowPinning: { [weak self] enabled, pinned, focusCurrentDisplay in
        self?.setWindowPinning(
          enabled: enabled,
          defaultPinned: pinned,
          focusRecentOnCurrentDisplay: focusCurrentDisplay
        )
      },
      sharedMetrics: sharedMetrics,
      showProcesses: { [weak self] in self?.showProcessesWindow() }
    )
  }

  private func showProcessesWindow() {
    guard let ready = daemonReady else { return }
    if processes == nil {
      processes = SettingsWindowController(ready: ready, bridge: makeBridge(ready: ready, launcherID: nil), surface: "processes", title: "Commander Processes")
    }
    processes?.show()
  }

  private func createLauncher(
    show: Bool,
    screen: NSScreen? = nil
  ) throws -> LauncherPanelController {
    guard let ready = daemonReady else { throw CommanderHostError.launcherUnavailable }
    let id = UUID()
    let controller = LauncherPanelController(
      id: id,
      ready: ready,
      bridge: makeBridge(ready: ready, launcherID: id),
      pinned: Self.initialPinnedState(defaultPinned: defaultPinned),
      pinningEnabled: pinningEnabled
    )
    controller.setWindowMode(windowMode)
    controller.setCustomWindowResizeHandling(useCustomWindowResizeHandling)
    controller.didBecomeKey = { [weak self] id in self?.markRecent(id) }
    launchers[id] = controller
    markRecent(id)
    if show { controller.show(on: screen) }
    return controller
  }

  static func initialPinnedState(defaultPinned: Bool) -> Bool {
    defaultPinned
  }

  private func launcher(id: UUID?) -> LauncherPanelController? {
    if let id, let launcher = launchers[id] { return launcher }
    return mostRecentLauncher()
  }

  /// The launcher a bridge request without its own window refers to.
  private func mostRecentLauncher() -> LauncherPanelController? {
    let candidates: [LauncherPanelController]
    if focusRecentOnCurrentDisplay, let screenNumber = activeScreenNumber() {
      let sameScreen = launchers.values.filter { $0.screenNumber == screenNumber }
      candidates = sameScreen.isEmpty ? Array(launchers.values) : sameScreen
    } else {
      candidates = Array(launchers.values)
    }
    return candidates.max {
      (launcherRecency[$0.id] ?? 0) < (launcherRecency[$1.id] ?? 0)
    }
  }

  /// The launcher a hotkey, reopen or Open request should present on the
  /// active display, or nil when a new launcher should be created there.
  private func launcher(for request: LauncherWindowSelection.Request) -> LauncherPanelController? {
    let candidates = launchers.values.map { launcher in
      LauncherWindowSelection.Candidate(
        id: launcher.id,
        recency: launcherRecency[launcher.id] ?? 0,
        screenNumber: launcher.screenNumber,
        isVisible: launcher.isVisible,
        isPinned: launcher.isPinned
      )
    }
    guard let id = LauncherWindowSelection.choose(
      request,
      among: candidates,
      activeScreenNumber: activeScreenNumber(),
      preferCurrentDisplay: focusRecentOnCurrentDisplay
    ) else { return nil }
    return launchers[id]
  }

  private func markRecent(_ id: UUID) {
    recencyCounter &+= 1
    launcherRecency[id] = recencyCounter
  }

  private func showLauncher(id: UUID?) {
    guard let id else {
      showMostRecentLauncher()
      return
    }
    if let launcher = launchers[id] {
      markRecent(launcher.id)
      launcher.show()
      return
    }
    _ = try? createLauncher(show: true, screen: activeScreen())
  }

  private func showMostRecentLauncher(query: String? = nil) {
    guard let launcher = launcher(for: .open) else {
      let created = try? createLauncher(show: query == nil, screen: activeScreen())
      if let query { created?.show(on: activeScreen(), query: query) }
      return
    }
    markRecent(launcher.id)
    if query == nil && launcher.isPinned && launcher.isVisible { launcher.focus() }
    else { launcher.show(on: activeScreen(), query: query) }
  }

  private func toggleMostRecentLauncher() {
    guard let launcher = launcher(for: .open) else {
      _ = try? createLauncher(show: true, screen: activeScreen())
      return
    }
    markRecent(launcher.id)
    if launcher.isPinned && launcher.isVisible { launcher.focus() }
    else { launcher.toggle() }
  }

  private func runCommandHotKey(itemID: String) {
    guard let launcher = launcher(for: .command) else {
      guard let created = try? createLauncher(show: false) else { return }
      created.runCommandHotKey(itemID: itemID)
      return
    }
    markRecent(launcher.id)
    launcher.runCommandHotKey(itemID: itemID)
  }

  private func setLauncherPinned(id: UUID?, pinned: Bool) throws -> [String: Any] {
    guard pinningEnabled else { throw CommanderHostError.windowPinningDisabled }
    guard let launcher = launcher(id: id) else { throw CommanderHostError.launcherUnavailable }
    markRecent(launcher.id)
    return launcher.setPinned(pinned)
  }

  private func setWindowPinning(
    enabled: Bool,
    defaultPinned: Bool,
    focusRecentOnCurrentDisplay: Bool
  ) {
    let firstApplication = !hasAppliedWindowPinningSettings
    hasAppliedWindowPinningSettings = true
    pinningEnabled = enabled
    self.defaultPinned = defaultPinned
    self.focusRecentOnCurrentDisplay = focusRecentOnCurrentDisplay
    for launcher in launchers.values {
      launcher.setPinning(enabled: enabled, pinned: firstApplication ? defaultPinned : nil)
    }
  }

  private func installMenuBar() {
    statusItem = CommanderStatusItem(
      open: { [weak self] in self?.showMostRecentLauncher() },
      settings: { [weak self] in self?.settings?.show() }
    )
  }

  private func setMenuBarVisible(_ visible: Bool) {
    if visible, statusItem == nil { installMenuBar() }
    if !visible {
      statusItem?.remove()
      statusItem = nil
    }
  }

  private func updateHotKeys(
    launcherShortcut: String?,
    commandShortcuts: [String: String]?
  ) throws {
    let nextLauncherShortcut = launcherShortcut ?? hotKeyShortcut
    guard let nextLauncherShortcut, !nextLauncherShortcut.isEmpty else {
      throw HotKeyError.invalidShortcut(launcherShortcut ?? "")
    }
    let nextCommandShortcuts = commandShortcuts ?? commandHotKeyShortcuts
    guard nextCommandShortcuts[Self.launcherHotKeyIdentifier] == nil else {
      throw HotKeyError.invalidShortcut(Self.launcherHotKeyIdentifier)
    }
    if hotKeyShortcut == nextLauncherShortcut,
       commandHotKeyShortcuts == nextCommandShortcuts,
       hotKeyRegistry != nil { return }

    let previousLauncherShortcut = hotKeyShortcut
    let previousCommandShortcuts = commandHotKeyShortcuts
    hotKeyRegistry?.invalidate()
    hotKeyRegistry = nil
    do {
      hotKeyRegistry = try makeHotKeyRegistry(
        launcherShortcut: nextLauncherShortcut,
        commandShortcuts: nextCommandShortcuts
      )
      hotKeyShortcut = nextLauncherShortcut
      commandHotKeyShortcuts = nextCommandShortcuts
    } catch {
      hotKeyRegistry = nil
      do {
        hotKeyRegistry = try makeHotKeyRegistry(
          launcherShortcut: previousLauncherShortcut,
          commandShortcuts: previousCommandShortcuts
        )
        hotKeyShortcut = previousLauncherShortcut
        commandHotKeyShortcuts = previousCommandShortcuts
      } catch {
        hotKeyShortcut = nil
        commandHotKeyShortcuts = [:]
        NSLog("Commander could not restore its previous hotkeys: %@", error.localizedDescription)
      }
      throw error
    }
  }

  private func makeHotKeyRegistry(
    launcherShortcut: String?,
    commandShortcuts: [String: String]
  ) throws -> GlobalHotKeyRegistry? {
    guard !CommanderDevelopmentEnvironment.enabled else { return nil }
    var shortcuts = commandShortcuts
    if let launcherShortcut { shortcuts[Self.launcherHotKeyIdentifier] = launcherShortcut }
    guard !shortcuts.isEmpty else { return nil }
    return try GlobalHotKeyRegistry(shortcuts: shortcuts) { [weak self] identifier in
      guard let self else { return }
      if identifier == Self.launcherHotKeyIdentifier { toggleMostRecentLauncher() }
      else { runCommandHotKey(itemID: identifier) }
    }
  }

  private func setWindowMode(_ rawValue: String) throws {
    guard let mode = LauncherWindowMode(rawValue: rawValue) else {
      throw CommanderHostError.invalidWindowMode(rawValue)
    }
    windowMode = mode
    for launcher in launchers.values { launcher.setWindowMode(mode) }
  }

  private func setCustomWindowResizeHandling(_ enabled: Bool) {
    useCustomWindowResizeHandling = enabled
    for launcher in launchers.values { launcher.setCustomWindowResizeHandling(enabled) }
  }

  private func activeScreen() -> NSScreen? {
    let mouse = NSEvent.mouseLocation
    return NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
  }

  private func activeScreenNumber() -> Int? { activeScreen()?.commanderScreenNumber }

  private func tearDownRuntime(stopDaemon: Bool) {
    for launcher in launchers.values { launcher.shutdown() }
    settings?.shutdown()
    processes?.shutdown()
    launchers.removeAll()
    launcherRecency.removeAll()
    settings = nil
    processes = nil
    sharedMetrics = nil
    applicationMenus = nil
    daemonReady = nil
    statusItem?.remove()
    statusItem = nil
    hotKeyRegistry?.invalidate()
    hotKeyRegistry = nil
    hotKeyShortcut = nil
    commandHotKeyShortcuts = [:]
    hasAppliedWindowPinningSettings = false
    if stopDaemon { daemon.stop() }
  }

  private func handleUnexpectedDaemonExit(_ error: DaemonError) {
    guard !isTerminating else { return }
    var recovery = self.recovery ?? ServiceRecovery()
    recovery.showLauncher = recovery.showLauncher || launchers.values.contains { $0.isVisible }
    recovery.showSettings = recovery.showSettings || settings?.isVisible == true
    recovery.showProcesses = recovery.showProcesses || processes?.isVisible == true
    self.recovery = recovery
    tearDownRuntime(stopDaemon: false)
    scheduleAutomaticRestart(after: error)
  }

  private static func describe(_ error: Error, automaticRestarts: Int) -> String {
    guard automaticRestarts > 0 else { return error.localizedDescription }
    let times = automaticRestarts == 1 ? "once" : "\(automaticRestarts) times"
    return "Commander restarted its service automatically \(times) in the last few minutes, "
      + "but it stopped again.\n\n\(error.localizedDescription)"
  }

  private func presentStartupError(_ error: Error, automaticRestarts: Int = 0) {
    if let daemonError = error as? DaemonError,
       case let .portInUse(port, _) = daemonError {
      presentPortConflict(port: port)
      return
    }
    NSApp.setActivationPolicy(.regular)
    NSApp.activate(ignoringOtherApps: true)
    let alert = NSAlert()
    alert.alertStyle = .critical
    alert.messageText = "Commander could not start"
    alert.informativeText = Self.describe(error, automaticRestarts: automaticRestarts)
    alert.addButton(withTitle: "Try Again")
    alert.addButton(withTitle: "Quit")
    if alert.runModal() == .alertFirstButtonReturn {
      NSApp.setActivationPolicy(.accessory)
      restartPolicy.reset()
      startDaemon(port: servicePort)
    } else {
      NSApp.terminate(nil)
    }
  }

  private func presentServiceError(_ error: Error, automaticRestarts: Int = 0) {
    if let daemonError = error as? DaemonError,
       case let .portInUse(port, _) = daemonError {
      presentPortConflict(port: port)
      return
    }
    NSApp.setActivationPolicy(.regular)
    NSApp.activate(ignoringOtherApps: true)
    let alert = NSAlert()
    alert.alertStyle = .critical
    alert.messageText = automaticRestarts > 0 ? "Commander’s service keeps stopping" : "Commander’s service stopped"
    alert.informativeText = Self.describe(error, automaticRestarts: automaticRestarts)
    alert.addButton(withTitle: "Relaunch Service")
    alert.addButton(withTitle: "Quit")
    if alert.runModal() == .alertFirstButtonReturn {
      NSApp.setActivationPolicy(.accessory)
      restartPolicy.reset()
      startDaemon(port: servicePort)
    } else {
      NSApp.terminate(nil)
    }
  }

  private func presentPortConflict(port: Int) {
    NSApp.setActivationPolicy(.regular)
    NSApp.activate(ignoringOtherApps: true)
    let listener = portInspector.listener(on: port)
    let alert = NSAlert()
    alert.alertStyle = .warning
    alert.messageText = "Commander’s local port is busy"
    if let listener {
      alert.informativeText = "Port \(port) is currently used by \(listener.command) (PID \(listener.pid)). Choose how Commander should recover."
    } else {
      alert.informativeText = "Port \(port) is currently unavailable. Choose how Commander should recover."
    }
    alert.addButton(withTitle: "Close Commander")
    alert.addButton(withTitle: "Start on Next Available Port")
    if let listener {
      alert.addButton(withTitle: "Close \(listener.command) (PID \(listener.pid))")
    }
    switch alert.runModal() {
    case .alertSecondButtonReturn:
      guard let nextPort = portInspector.nextAvailablePort(after: port) else {
        presentStartupError(LoopbackPortInspectorError.listenerChanged(port: port))
        return
      }
      NSApp.setActivationPolicy(.accessory)
      startDaemon(port: nextPort)
    case .alertThirdButtonReturn:
      guard let listener else {
        NSApp.terminate(nil)
        return
      }
      do {
        try portInspector.terminate(listener, listeningOn: port)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
          NSApp.setActivationPolicy(.accessory)
          self?.startDaemon(port: port)
        }
      } catch {
        presentStartupError(error)
      }
    default:
      NSApp.terminate(nil)
    }
  }
}

private enum CommanderHostError: LocalizedError {
  case invalidWindowMode(String)
  case launcherUnavailable
  case windowPinningDisabled

  var errorDescription: String? {
    switch self {
    case .invalidWindowMode(let value):
      "Unsupported Commander window mode: \(value)"
    case .launcherUnavailable:
      "The Commander launcher window is unavailable."
    case .windowPinningDisabled:
      "Window pinning is disabled in Commander Settings."
    }
  }
}
