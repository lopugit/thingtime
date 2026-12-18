import Foundation

/// Plain-text log for crashes and self-recovery, readable after the app is gone.
/// The installed app writes ~/Library/Logs/Commander/Commander.log; the
/// isolated development app writes logs/Commander.log beside its bundle.
enum CommanderLog {
  static var fileURL: URL {
    if CommanderDevelopmentEnvironment.enabled {
      return CommanderDevelopmentEnvironment.root.appendingPathComponent("logs/Commander.log")
    }
    return FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent("Library/Logs/Commander/Commander.log")
  }

  static func append(_ message: String, to url: URL = fileURL, date: Date = Date()) {
    let stamp = date.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    let line = "\(stamp) [app \(getpid())] \(message)\n"
    try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    guard let data = line.data(using: .utf8) else { return }
    if let handle = try? FileHandle(forWritingTo: url) {
      defer { try? handle.close() }
      _ = try? handle.seekToEnd()
      try? handle.write(contentsOf: data)
    } else {
      try? data.write(to: url)
    }
  }

  /// Records an Objective-C exception before AppKit aborts the process. The
  /// service notices the app is gone and reopens it.
  static func installUncaughtExceptionHandler() {
    NSSetUncaughtExceptionHandler { exception in
      let stack = exception.callStackSymbols.prefix(40).joined(separator: "\n  ")
      CommanderLog.append("Crashing on uncaught exception \(exception.name.rawValue): \(exception.reason ?? "no reason")\n  \(stack)")
    }
  }
}

