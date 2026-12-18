import Darwin
import Foundation

/// Tells the service that this app crashed, so it reopens it. A Force Quit
/// (SIGKILL) cannot be caught and leaves no marker, so the app stays closed.
enum CommanderCrashMarker {
  /// One file per app process; the service removes it after reading it.
  static let fileURL = CommanderLog.fileURL.deletingLastPathComponent()
    .appendingPathComponent(".crashed-\(getpid())")

  static let crashSignals: [Int32] = [SIGABRT, SIGSEGV, SIGBUS, SIGILL, SIGFPE, SIGTRAP, SIGSYS]

  static func install() {
    try? FileManager.default.createDirectory(
      at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
    // Built now: a signal handler may only make async-signal-safe calls.
    commanderCrashMarkerPath = strdup(fileURL.path)
    for signal in crashSignals {
      var action = sigaction()
      action.__sigaction_u.__sa_handler = commanderCrashSignalHandler
      action.sa_flags = SA_RESETHAND
      sigemptyset(&action.sa_mask)
      sigaction(signal, &action, nil)
    }
  }
}

nonisolated(unsafe) private var commanderCrashMarkerPath: UnsafeMutablePointer<CChar>?

private func commanderCrashSignalHandler(_ signal: Int32) {
  if let path = commanderCrashMarkerPath {
    let descriptor = open(path, O_CREAT | O_WRONLY | O_TRUNC, 0o600)
    if descriptor >= 0 { close(descriptor) }
  }
  // SA_RESETHAND restored the default action: crash as before so macOS
  // still writes its crash report.
  raise(signal)
}
