import AppKit
import ApplicationServices

private final class CommanderPanel: NSPanel {
  var usesCustomWindowResizeHandling = true {
    didSet {
      if !usesCustomWindowResizeHandling {
        cancelResizeSession()
        releaseHoverResizeCursor()
      }
    }
  }
  private var hoverResizeCursor: NSCursor?
  private var resizeSession: (
    edges: CommanderResizeEdges,
    frame: NSRect,
    mouseLocation: NSPoint
  )?

  // Another launcher's dismissal must not hand key status to this panel on a
  // different display; see CommanderKeyWindowHandoff.
  override var canBecomeKey: Bool { CommanderKeyWindowHandoff.allowsAutomaticKey(self) }
  // WKWebView only renders an active insertion caret when its window may be
  // main. This still behaves as a floating panel; it simply gives focused text
  // fields the normal macOS editing presentation.
  override var canBecomeMain: Bool { CommanderKeyWindowHandoff.allowsAutomaticKey(self) }

  var hasResizeSession: Bool { resizeSession != nil }

  func cancelResizeSession() {
    guard resizeSession != nil else { return }
    resizeSession = nil
    invalidateShadow()
  }

  override func sendEvent(_ event: NSEvent) {
    // Resolve the current point after AppKit dispatches overlapping tracking
    // areas. Entry/exit order is not guaranteed, and continued motion must also
    // select the border cursor when a pinned panel is not the key window.
    defer {
      switch event.type {
      case .mouseMoved, .mouseEntered, .mouseExited, .cursorUpdate:
        updateHoverResizeCursor(at: event.locationInWindow)
      default: break
      }
    }
    if !isVisible {
      switch event.type {
      case .mouseMoved, .mouseEntered, .mouseExited, .cursorUpdate:
        // Queued tracking callbacks must not change another window's cursor
        // after this panel has been hidden or closed.
        return
      default: break
      }
    }
    if resizeSession != nil {
      switch event.type {
      case .leftMouseDragged, .mouseMoved, .cursorUpdate, .mouseEntered, .mouseExited,
           .appKitDefined, .systemDefined, .applicationDefined, .periodic, .flagsChanged:
        // Tracking and framework notifications can arrive between drag steps,
        // including after setFrame moves a tracking boundary. A modifier change
        // also leaves the held mouse gesture intact. Forward these normally.
        break
      default:
        // A release or new input ends the gesture. Keep this stale-session
        // guard for missed mouse-ups (for example, before Return selects an
        // emoji), alongside the explicit window lifecycle cancellation hooks.
        let consumedMouseUp = event.type == .leftMouseUp
        cancelResizeSession()
        if consumedMouseUp { return }
      }
    }

    switch event.type {
    case .leftMouseDown:
      cancelResizeSession()
      guard usesCustomWindowResizeHandling, styleMask.contains(.resizable),
            let contentView = contentView as? CommanderLauncherContentView else { break }
      let mouseLocation = convertPoint(toScreen: event.locationInWindow)
      let edges = contentView.resizeEdges(
        at: contentView.convert(event.locationInWindow, from: nil)
      )
      if !edges.isEmpty {
        resizeSession = (edges, frame, mouseLocation)
        return
      }
    case .leftMouseDragged:
      guard usesCustomWindowResizeHandling, let resizeSession else { break }
      setFrame(
        CommanderWebView.resizedFrame(
          from: resizeSession.frame,
          edges: resizeSession.edges,
          startingMouseLocation: resizeSession.mouseLocation,
          mouseLocation: convertPoint(toScreen: event.locationInWindow),
          minimumSize: minSize
        ),
        display: true
      )
      invalidateShadow()
      return
    case .leftMouseUp:
      break
    default: break
    }
    super.sendEvent(event)
  }

  private func updateHoverResizeCursor(at point: NSPoint) {
    guard isVisible, usesCustomWindowResizeHandling, styleMask.contains(.resizable),
          let content = contentView as? CommanderLauncherContentView else {
      releaseHoverResizeCursor()
      return
    }
    let localPoint = content.convert(point, from: nil)
    let handle = content.resizeHandles.first { handle in
      guard !handle.isHidden else { return false }
      if let resizeSession { return handle.edges == resizeSession.edges }
      return handle.frame.contains(localPoint)
    }
    guard let handle else {
      releaseHoverResizeCursor()
      return
    }
    hoverResizeCursor = handle.resizeCursor
    handle.resizeCursor.set()
  }

  private func releaseHoverResizeCursor() {
    if let hoverResizeCursor, NSCursor.current === hoverResizeCursor { NSCursor.arrow.set() }
    hoverResizeCursor = nil
  }

  override func performDrag(with event: NSEvent) {
    // The web UI's draggable regions use AppKit's drag loop. It must never
    // inherit an earlier edge-resize session.
    cancelResizeSession()
    super.performDrag(with: event)
  }

  override func resignKey() {
    cancelResizeSession()
    releaseHoverResizeCursor()
    super.resignKey()
  }

  override func cancelOperation(_ sender: Any?) {
    cancelResizeSession()
    super.cancelOperation(sender)
  }

  override func orderOut(_ sender: Any?) {
    cancelResizeSession()
    releaseHoverResizeCursor()
    super.orderOut(sender)
  }

  override func close() {
    cancelResizeSession()
    releaseHoverResizeCursor()
    super.close()
  }
}

enum LauncherWindowMode: String, Sendable {
  case standard = "default"
  case compact

  var size: NSSize {
    switch self {
    case .standard: NSSize(width: 780, height: 560)
    case .compact: NSSize(width: 720, height: 360)
    }
  }

  var minimumSize: NSSize {
    switch self {
    case .standard: NSSize(width: 520, height: 300)
    case .compact: NSSize(width: 480, height: 240)
    }
  }
}

@MainActor
final class LauncherPanelController: NSObject, NSWindowDelegate {
  private static let launcherOpenedScript =
    "window.dispatchEvent(new CustomEvent('commander:launcher-opened'))"
  private let panel: CommanderPanel
  private let webView: CommanderWebView
  private let launcherContentView: CommanderLauncherContentView
  let id: UUID
  var didBecomeKey: ((UUID) -> Void)?
  private var contentReady = false
  private var pendingShow = false
  private var pendingQuery: String?
  private var pendingCommandItemID: String?
  private var showPending = false
  private var showRequestID: UInt = 0
  private var windowMode = LauncherWindowMode.standard
  private var pasteTarget: NSRunningApplication?
  private let isAccessibilityTrusted: () -> Bool
  private var fileDragInProgress = false
  private var isPresented = false
  private var commandPresentationItemID: String?
  private var commandPresentationFallback: Task<Void, Never>?
  private var requestedScreen: NSScreen?
  /// The Commander window (for example a pinned launcher on another display)
  /// that was key when this launcher was presented. Explicit dismissal returns
  /// there instead of activating an older application.
  private weak var returnWindow: NSWindow?
  private(set) var isPinned: Bool
  private var pinningEnabled: Bool

  init(
    id: UUID = UUID(),
    ready: DaemonReady,
    bridge: CommanderNativeBridge,
    pinned: Bool = false,
    pinningEnabled: Bool = true,
    isAccessibilityTrusted: @escaping () -> Bool = { AXIsProcessTrusted() }
  ) {
    let panel = CommanderPanel(
      contentRect: NSRect(origin: .zero, size: LauncherWindowMode.standard.size),
      styleMask: [.borderless, .nonactivatingPanel, .resizable, .fullSizeContentView],
      backing: .buffered,
      defer: false
    )
    self.id = id
    self.panel = panel
    let webView = CommanderWebView(ready: ready, surface: "launcher", bridge: bridge)
    self.webView = webView
    self.launcherContentView = CommanderLauncherContentView(
      webView: webView, frame: NSRect(origin: .zero, size: LauncherWindowMode.standard.size)
    )
    self.isPinned = pinningEnabled && pinned
    self.pinningEnabled = pinningEnabled
    self.isAccessibilityTrusted = isAccessibilityTrusted
    super.init()
    panel.delegate = self
    panel.level = .statusBar
    panel.collectionBehavior = Self.collectionBehavior(pinned: self.isPinned)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = true
    panel.isMovableByWindowBackground = true
    // A nonactivating panel can be automatically hidden while AppKit still reports
    // it as visible. Commander owns dismissal through windowDidResignKey instead.
    panel.hidesOnDeactivate = false
    panel.acceptsMouseMovedEvents = true
    panel.animationBehavior = .utilityWindow
    panel.minSize = LauncherWindowMode.standard.minimumSize
    panel.contentView = launcherContentView
    panel.contentView?.wantsLayer = true
    panel.contentView?.layer?.backgroundColor = NSColor.clear.cgColor
    panel.contentView?.superview?.wantsLayer = true
    panel.contentView?.superview?.layer?.backgroundColor = NSColor.clear.cgColor
    webView.frame = NSRect(origin: .zero, size: LauncherWindowMode.standard.size)
    webView.autoresizingMask = [.width, .height]
    webView.maskToSurface(inset: CommanderWebView.launcherSurfaceInset, cornerRadius: 19)
    webView.firstPresentationReady = { [weak self] in
      guard let self else { return }
      self.contentReady = true
      if self.pendingShow {
        let commandItemID = self.pendingCommandItemID
        self.pendingShow = false
        self.pendingCommandItemID = nil
        self.requestShow(commandItemID: commandItemID)
      }
    }
    webView.fileDragSessionChanged = { [weak self] active, completed in
      self?.fileDragSessionChanged(active: active, completed: completed)
    }
  }

  /// Shows the launcher; `query`, when given, replaces the search text.
  func show(on screen: NSScreen? = nil, query: String? = nil) {
    requestedScreen = screen
    if let query { pendingQuery = query }
    requestShow(commandItemID: nil)
  }

  func focus() {
    rememberPasteTarget()
    guard contentReady else {
      show()
      return
    }
    present(reposition: false)
  }

  func runCommandHotKey(itemID: String) { requestShow(commandItemID: itemID) }

  private func requestShow(commandItemID: String?) {
    rememberPasteTarget()
    guard contentReady else {
      pendingShow = true
      pendingCommandItemID = commandItemID
      return
    }
    pendingShow = false
    pendingCommandItemID = nil
    showPending = true
    showRequestID &+= 1
    let requestID = showRequestID
    if let commandItemID {
      beginCommandHotKeyPresentation(itemID: commandItemID)
    } else {
      cancelCommandHotKeyPresentation()
    }
    present(reposition: true)
    let query = pendingQuery
    pendingQuery = nil
    Task { [weak self] in
      guard let self else { return }
      _ = try? await self.webView.evaluateJavaScript(Self.launcherOpenedScript)
      if let query {
        _ = try? await self.webView.evaluateJavaScript(Self.searchScript(query: query))
      }
      if let commandItemID {
        _ = try? await self.webView.evaluateJavaScript(Self.commandHotKeyScript(itemID: commandItemID))
      }
      await Task.yield()
      guard self.showPending, self.showRequestID == requestID else { return }
      self.showPending = false
      self.focusCurrentInput()
    }
  }

  private func present(reposition: Bool) {
    if NSApp.isActive, let keyWindow = NSApp.keyWindow {
      if keyWindow !== panel { returnWindow = keyWindow }
    } else {
      returnWindow = nil
    }
    isPresented = true
    if reposition { center(on: requestedScreen) }
    requestedScreen = nil
    NSApp.unhide(nil)
    NSApp.activate(ignoringOtherApps: true)
    panel.makeKeyAndOrderFront(nil)
    webView.window?.makeFirstResponder(webView)
    focusCurrentInput()
  }

  func hide(restoringPreviousApplication: Bool = false) {
    let restoreTarget = restoringPreviousApplication && Self.shouldRestorePreviousApplication(
      isPresented: isPresented,
      applicationIsActive: NSApp.isActive,
      hasOtherKeyWindow: NSApp.keyWindow.map { $0 !== panel } ?? false
    )
    let returnWindow = returnWindow.flatMap { $0 !== panel && $0.isVisible ? $0 : nil }
    self.returnWindow = nil
    pendingShow = false
    pendingCommandItemID = nil
    showPending = false
    showRequestID &+= 1
    isPresented = false
    cancelCommandHotKeyPresentation()
    panel.cancelResizeSession()
    CommanderKeyWindowHandoff.orderOut(panel)
    guard restoreTarget else { return }
    if let returnWindow {
      returnWindow.makeKeyAndOrderFront(nil)
    } else if let pasteTarget, !pasteTarget.isTerminated {
      _ = pasteTarget.activate(options: [.activateAllWindows])
    }
  }

  static func shouldRestorePreviousApplication(
    isPresented: Bool,
    applicationIsActive: Bool,
    hasOtherKeyWindow: Bool
  ) -> Bool {
    // Explicit dismissal returns focus, but a late hide after opening a result
    // or moving to Settings must not steal it from the user's new destination.
    isPresented && applicationIsActive && !hasOtherKeyWindow
  }

  var pasteTargetName: String? {
    guard let pasteTarget, !pasteTarget.isTerminated else { return nil }
    return pasteTarget.localizedName
  }

  func paste(_ text: String, preserveClipboard: Bool) async -> [String: Any] {
    let trusted = isAccessibilityTrusted()
    var result: [String: Any] = [
      "copied": false,
      "pasted": false,
      "requiresAccessibility": !trusted,
    ]
    if let pasteTargetName { result["targetApplication"] = pasteTargetName }
    // A denied keep-clipboard action must not write even transiently: clipboard
    // observers can retain a failed emoji paste despite a later restoration.
    if preserveClipboard, !trusted || pasteTarget == nil || pasteTarget?.isTerminated == true {
      return result
    }
    let target = pasteTarget
    let pasteResult = await ClipboardPasteCoordinator.shared.paste(
      text,
      preserveClipboard: preserveClipboard,
      prepareTarget: { [self] in
        guard trusted, let target, !target.isTerminated, !Task.isCancelled else { return false }
        hide()
        guard target.activate(options: [.activateAllWindows]) else { return false }
        // A fixed 120ms delay can send Cmd-V before the target becomes active.
        // Wait for activation, then allow the window focus handoff to settle.
        for _ in 0..<50 {
          do { try await Task.sleep(for: .milliseconds(20)) }
          catch { return false }
          guard !target.isTerminated else { return false }
          if NSWorkspace.shared.frontmostApplication?.processIdentifier == target.processIdentifier {
            do { try await Task.sleep(for: .milliseconds(100)) }
            catch { return false }
            return NSWorkspace.shared.frontmostApplication?.processIdentifier == target.processIdentifier
          }
        }
        return false
      },
      sendPaste: {
        guard let target, !target.isTerminated,
              NSWorkspace.shared.frontmostApplication?.processIdentifier == target.processIdentifier,
              let source = CGEventSource(stateID: .hidSystemState),
              let keyDown = CGEvent(keyboardEventSource: source, virtualKey: 0x09, keyDown: true),
              let keyUp = CGEvent(keyboardEventSource: source, virtualKey: 0x09, keyDown: false) else {
          return false
        }
        keyDown.flags = .maskCommand
        keyUp.flags = .maskCommand
        keyDown.post(tap: .cghidEventTap)
        keyUp.post(tap: .cghidEventTap)
        return true
      }
    )
    result["copied"] = pasteResult.copied
    result["pasted"] = pasteResult.pasted
    return result
  }
  func toggle() {
    if NSApp.isHidden {
      show()
    } else if isPinned && isPresented && panel.isVisible {
      focus()
    } else if (isPresented && panel.isVisible) || pendingShow || showPending {
      hide(restoringPreviousApplication: true)
    } else {
      show()
    }
  }

  func setPinning(enabled: Bool, pinned: Bool? = nil) {
    pinningEnabled = enabled
    isPinned = enabled && (pinned ?? isPinned)
    panel.collectionBehavior = Self.collectionBehavior(pinned: isPinned)
    dispatchWindowState()
  }

  @discardableResult
  func setPinned(_ pinned: Bool) -> [String: Any] {
    isPinned = pinningEnabled && pinned
    panel.collectionBehavior = Self.collectionBehavior(pinned: isPinned)
    dispatchWindowState()
    return statePayload
  }

  var statePayload: [String: Any] {
    [
      "windowId": id.uuidString.lowercased(),
      "pinned": isPinned,
      "pinningEnabled": pinningEnabled,
    ]
  }

  var isVisible: Bool { panel.isVisible && isPresented }

  var screenNumber: Int? { panel.commanderScreenNumber }

  func setWindowMode(_ mode: LauncherWindowMode) {
    guard mode != windowMode else { return }
    windowMode = mode
    panel.minSize = mode.minimumSize
    let surfaceInset: CGFloat = mode == .compact ? 12 : CommanderWebView.launcherSurfaceInset
    launcherContentView.surfaceInset = surfaceInset
    webView.maskToSurface(inset: surfaceInset, cornerRadius: 19)
    let size = mode.size
    guard panel.isVisible else {
      panel.setContentSize(size)
      panel.invalidateShadow()
      return
    }
    let oldFrame = panel.frame
    let frame = NSRect(
      x: oldFrame.midX - size.width / 2,
      y: oldFrame.maxY - size.height,
      width: size.width,
      height: size.height
    )
    panel.animator().setFrame(frame, display: true)
    panel.invalidateShadow()
  }

  func setCustomWindowResizeHandling(_ enabled: Bool) {
    panel.usesCustomWindowResizeHandling = enabled
    launcherContentView.usesCustomWindowResizeHandling = enabled
  }

  func shutdown() {
    hide()
    commandPresentationFallback?.cancel()
    webView.firstPresentationReady = nil
    webView.shutdown()
    panel.delegate = nil
  }

  func windowDidResignKey(_ notification: Notification) {
    panel.cancelResizeSession()
    guard isPresented else { return }
    guard !fileDragInProgress else { return }
    guard !isPinned else { return }
    let commandPresentationWasActive = commandPresentationItemID != nil
    let hasOtherKeyWindow = NSApp.keyWindow.map { $0 !== panel } ?? false
    if !Self.shouldRestoreAfterResign(
      commandPresentationActive: commandPresentationWasActive,
      applicationIsActive: NSApp.isActive,
      hasOtherKeyWindow: hasOtherKeyWindow
    ) {
      hide()
      return
    }
    Task { @MainActor [weak self] in
      await Task.yield()
      guard let self, self.isPresented, !self.fileDragInProgress else { return }
      if self.panel.isKeyWindow { return }
      let hasOtherKeyWindow = NSApp.keyWindow.map { $0 !== self.panel } ?? false
      if Self.shouldRestoreAfterResign(
        commandPresentationActive: commandPresentationWasActive
          || self.commandPresentationItemID != nil,
        applicationIsActive: NSApp.isActive,
        hasOtherKeyWindow: hasOtherKeyWindow
      ) {
        self.restoreCommandPresentationFocus()
        return
      }
      self.hide()
    }
  }

  func windowDidBecomeKey(_ notification: Notification) {
    panel.cancelResizeSession()
    didBecomeKey?(id)
  }

  func beginCommandHotKeyPresentation(itemID: String) {
    isPresented = true
    commandPresentationFallback?.cancel()
    commandPresentationItemID = itemID
    commandPresentationFallback = Task { @MainActor [weak self] in
      try? await Task.sleep(for: .seconds(1))
      guard !Task.isCancelled else { return }
      self?.commandHotKeyReady(itemID: itemID)
    }
  }

  func commandHotKeyReady(itemID: String) {
    guard commandPresentationItemID == itemID else { return }
    commandPresentationFallback?.cancel()
    commandPresentationFallback = nil
    commandPresentationItemID = nil
    guard isPresented else { return }
    restoreCommandPresentationFocus()
  }

  var commandPresentationItemIDForTesting: String? { commandPresentationItemID }

  static func shouldRestoreAfterResign(
    commandPresentationActive: Bool,
    applicationIsActive: Bool,
    hasOtherKeyWindow: Bool
  ) -> Bool {
    commandPresentationActive || (applicationIsActive && !hasOtherKeyWindow)
  }

  var panelForTesting: NSPanel { panel }
  var customWindowResizeHandlingEnabledForTesting: Bool {
    panel.usesCustomWindowResizeHandling && launcherContentView.usesCustomWindowResizeHandling
  }
  var resizeSessionActiveForTesting: Bool { panel.hasResizeSession }
  static var launcherOpenedScriptForTesting: String { launcherOpenedScript }
  static func commandHotKeyScriptForTesting(itemID: String) -> String {
    commandHotKeyScript(itemID: itemID)
  }

  static func searchScript(query: String) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: query, options: [.fragmentsAllowed]),
          let encoded = String(data: data, encoding: .utf8) else { return "" }
    return "window.dispatchEvent(new CustomEvent('commander:search',{detail:\(encoded)}))"
  }

  private static func commandHotKeyScript(itemID: String) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: itemID, options: [.fragmentsAllowed]),
          let encoded = String(data: data, encoding: .utf8) else { return "" }
    return "window.dispatchEvent(new CustomEvent('commander:command-hotkey',{detail:\(encoded)}))"
  }

  private func rememberPasteTarget() {
    guard let active = NSWorkspace.shared.frontmostApplication,
          active.processIdentifier != ProcessInfo.processInfo.processIdentifier,
          !active.isTerminated else { return }
    pasteTarget = active
  }

  private func fileDragSessionChanged(active: Bool, completed: Bool) {
    fileDragInProgress = active
    guard !active else { return }
    if completed {
      if !isPinned { hide() }
    } else if panel.isVisible {
      NSApp.activate(ignoringOtherApps: true)
      panel.makeKeyAndOrderFront(nil)
      panel.makeFirstResponder(webView)
    }
  }

  private func cancelCommandHotKeyPresentation() {
    commandPresentationFallback?.cancel()
    commandPresentationFallback = nil
    commandPresentationItemID = nil
  }

  private func restoreCommandPresentationFocus() {
    guard isPresented else { return }
    NSApp.unhide(nil)
    NSApp.activate(ignoringOtherApps: true)
    panel.makeKeyAndOrderFront(nil)
    panel.makeFirstResponder(webView)
    focusCurrentInput()
  }

  private func focusCurrentInput() {
    webView.evaluateJavaScript("document.querySelector('input')?.focus()")
  }

  private func center(on preferredScreen: NSScreen?) {
    let mouse = NSEvent.mouseLocation
    let screen = preferredScreen
      ?? NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) }
      ?? NSScreen.main
    guard let visible = screen?.visibleFrame else { return }
    let size = panel.frame.size
    let origin = NSPoint(x: visible.midX - size.width / 2, y: visible.maxY - size.height - min(100, visible.height * 0.12))
    panel.setFrameOrigin(origin)
    panel.invalidateShadow()
  }

  private func dispatchWindowState() {
    guard let data = try? JSONSerialization.data(withJSONObject: statePayload),
          let json = String(data: data, encoding: .utf8) else { return }
    webView.evaluateJavaScript(
      "window.dispatchEvent(new CustomEvent('commander:window-state',{detail:\(json)}))"
    )
  }

  private static func collectionBehavior(pinned: Bool) -> NSWindow.CollectionBehavior {
    var behavior: NSWindow.CollectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    if !pinned { behavior.insert(.transient) }
    return behavior
  }
}
