import Foundation

/// The stable ~/Applications/Thingtime.app is replaced only by a notarized
/// release built from main. Pull request prereleases, unsigned releases and
/// local or branch builds install as separate apps beside it instead.
///
/// Incident (13 December 2026): a feature-branch build was copied over the
/// stable app, leaving it 98 commits behind main. This policy and the matching
/// electron/lib/separate-apps.cjs check stop that from happening again.
public enum RecoveryStablePolicy {
    /// Main releases are `<base>+build.<run>.g<sha>`; PR and unsigned releases add a prerelease suffix.
    static let mainReleasePattern = "^[0-9]+\\.[0-9]+\\.[0-9]+\\+build\\.[0-9]+\\.g([0-9a-f]{7,40})$"

    public static func isMainReleaseVersion(_ version: String?) -> Bool { mainReleaseCommit(version) != nil }

    static func mainReleaseCommit(_ version: String?) -> String? {
        guard let version, let regex = try? NSRegularExpression(pattern: mainReleasePattern),
              let match = regex.firstMatch(in: version, range: NSRange(version.startIndex..., in: version)),
              let range = Range(match.range(at: 1), in: version) else { return nil }
        return String(version[range])
    }

    /// The bundle's own signed build record (Contents/Resources/web/metadata.json).
    public struct Source: Equatable {
        public let branch: String?
        public let commit: String?
        public let releaseVersion: String?
        public let separateApps: Int

        public init(appURL: URL) {
            let metadata = (try? Data(contentsOf: appURL.appendingPathComponent("Contents/Resources/web/metadata.json")))
                .flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
            let release = metadata?["desktopRelease"] as? [String: Any]
            branch = metadata?["gitBranch"] as? String
            // Older CI releases recorded a 7-character commit; local builds record all 40.
            commit = (metadata?["gitCommit"] as? String).flatMap { $0.range(of: "^[0-9a-f]{7,40}$", options: .regularExpression) != nil ? $0 : nil }
            releaseVersion = release?["version"] as? String
            separateApps = metadata?["separateApps"] as? Int ?? 0
        }
    }

    /// A refusal message when this cached desktop bundle may not replace the stable app, or nil when it may.
    public static func stableRefusal(entry: CacheManifestEntry, appURL: URL) -> String? {
        let source = Source(appURL: appURL)
        let reason: String?
        if entry.isUnsigned == true {
            reason = "it is an unsigned release"
        } else if let number = entry.pullRequestNumber {
            reason = "it is a prerelease from pull request #\(number)"
        } else if source.releaseVersion == nil {
            reason = "it records no main release version"
        } else if !isMainReleaseVersion(source.releaseVersion) {
            reason = "its version is not a main release"
        } else if let releaseCommit = mainReleaseCommit(source.releaseVersion),
                  !(source.commit.map { $0.hasPrefix(releaseCommit) || releaseCommit.hasPrefix($0) } ?? false) {
            reason = "its recorded commit does not match its release version"
        } else {
            reason = nil
        }
        guard let reason else { return nil }
        let branch = source.branch ?? entry.branch ?? "an unknown branch"
        let commit = (source.commit ?? entry.commit).map { String($0.prefix(12)) } ?? "an unknown commit"
        let version = (source.releaseVersion ?? entry.version).map { " (release \($0))" } ?? ""
        let alternative = source.separateApps >= 1
            ? "Choose Install as separate app to run it beside the stable app."
            : "This build predates separate apps, so it can only be launched from the cache."
        return "Refusing to replace the stable Thingtime.app: this build is from \(branch) at \(commit)\(version), and \(reason). The stable app is only replaced by a notarized main release. \(alternative)"
    }

    public static func supportsSeparateApps(_ appURL: URL) -> Bool { Source(appURL: appURL).separateApps >= 1 }
}

/// Installs a cached desktop bundle as its own app, with its own bundle
/// identity, profile, ports and helpers, by running the bundle's own
/// separate-app script (electron/scripts/separate-app.mjs) in Node mode.
public enum RecoverySeparateApps {
    public static func install(_ appURL: URL) throws -> String {
        guard RecoveryStablePolicy.supportsSeparateApps(appURL) else {
            throw RecoveryError.operationFailed("This Thingtime build predates separate apps, so it can only be launched from the cache.")
        }
        let output = try runScript(in: appURL, arguments: ["install", "--json", appURL.path], label: "Separate app installation")
        guard let line = output.split(separator: "\n").last(where: { $0.hasPrefix("{") }),
              let record = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any],
              let slug = record["slug"] as? String, let name = record["name"] as? String else {
            throw RecoveryError.operationFailed("The separate app installer returned an unreadable result.")
        }
        try runScript(in: appURL, arguments: ["launch", slug], label: "Opening \(name)")
        return name
    }

    @discardableResult
    private static func runScript(in appURL: URL, arguments: [String], label: String) throws -> String {
        let executable = appURL.appendingPathComponent("Contents/MacOS/Thingtime").path
        let script = appURL.appendingPathComponent("Contents/Resources/app.asar/scripts/separate-app.mjs").path
        return try ProcessExecution.run(executable, arguments: [script] + arguments, label: label, environment: ["ELECTRON_RUN_AS_NODE": "1"])
    }
}
