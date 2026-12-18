import AppKit

@main
enum CommanderMain {
  @MainActor
  static func main() {
    CommanderLog.installUncaughtExceptionHandler()
    CommanderLog.append("Commander \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?") started.")
    let application = NSApplication.shared
    let delegate = CommanderAppDelegate()
    application.delegate = delegate
    application.run()
    _ = delegate
  }
}
