import Foundation

/// `com.thingtime.commander://search?q=<text>` opens the launcher with that
/// search, so other apps (Thingtime's History) can show a file in Commander.
enum CommanderSearchLink {
  static func query(_ url: URL) -> String? {
    guard url.scheme?.lowercased() == CommanderOAuthCallback.scheme,
          url.host?.lowercased() == "search",
          url.path.isEmpty || url.path == "/",
          url.user == nil, url.password == nil, url.port == nil,
          let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
          let query = items.first(where: { $0.name == "q" })?.value,
          !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    else { return nil }
    return query
  }
}
