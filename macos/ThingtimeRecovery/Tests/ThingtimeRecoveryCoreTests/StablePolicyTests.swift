import Foundation
import Testing
@testable import ThingtimeRecoveryCore

private let mainCommit = "f194e9bed46d0123456789abcdef0123456789ab"
private let branchCommit = "0a1b2c3d4e5f60718293a4b5c6d7e8f901234567"

private func writeMetadata(_ appURL: URL, branch: String, commit: String, releaseVersion: String?, separateApps: Int = 1) throws {
    let web = appURL.appendingPathComponent("Contents/Resources/web", isDirectory: true)
    try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
    var metadata: [String: Any] = ["gitBranch": branch, "gitCommit": commit, "gitDirty": false, "separateApps": separateApps]
    metadata["desktopRelease"] = releaseVersion.map { ["version": $0] } ?? NSNull()
    try JSONSerialization.data(withJSONObject: metadata).write(to: web.appendingPathComponent("metadata.json"))
}

private func temporaryApp(_ label: String) -> URL {
    FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-stable-policy-\(label)-\(UUID().uuidString)/Thingtime.app", isDirectory: true)
}

@Test("only notarized-lane main releases may replace the stable desktop app")
func stablePolicyAcceptsOnlyMainReleases() throws {
    let app = temporaryApp("main")
    defer { try? FileManager.default.removeItem(at: app.deletingLastPathComponent()) }
    try writeMetadata(app, branch: "main", commit: mainCommit, releaseVersion: "0.1.2+build.128.gf194e9bed46d")
    #expect(RecoveryStablePolicy.stableRefusal(entry: CacheManifestEntry(key: "release-1", tag: "electron-v0.1.2+build.128.gf194e9bed46d"), appURL: app) == nil)

    let unsigned = RecoveryStablePolicy.stableRefusal(entry: CacheManifestEntry(key: "release-2", tag: "t", isUnsigned: true), appURL: app)
    #expect(unsigned?.contains("unsigned release") == true)
    let pullRequest = RecoveryStablePolicy.stableRefusal(entry: CacheManifestEntry(key: "release-3", pullRequestNumber: 1639, tag: "t"), appURL: app)
    #expect(pullRequest?.contains("pull request #1639") == true)

    // Older CI releases recorded a 7-character commit from a detached HEAD.
    try writeMetadata(app, branch: "HEAD", commit: "f194e9b", releaseVersion: "0.1.2+build.128.gf194e9bed46d")
    #expect(RecoveryStablePolicy.stableRefusal(entry: CacheManifestEntry(key: "release-4", tag: "t"), appURL: app) == nil)
}

@Test("branch builds, PR versions and mismatched commits never replace the stable desktop app")
func stablePolicyRefusesOtherBuilds() throws {
    let app = temporaryApp("branch")
    defer { try? FileManager.default.removeItem(at: app.deletingLastPathComponent()) }
    let entry = CacheManifestEntry(key: "release-1", tag: "t")

    // The 13 December 2026 incident: a local feature-branch build with no release version.
    try writeMetadata(app, branch: "codex/linked-mac-display-power", commit: branchCommit, releaseVersion: nil)
    let local = try #require(RecoveryStablePolicy.stableRefusal(entry: entry, appURL: app))
    #expect(local.contains("codex/linked-mac-display-power at 0a1b2c3d4e5f"))
    #expect(local.contains("records no main release version"))
    #expect(local.contains("Install as separate app"))

    try writeMetadata(app, branch: "codex/x", commit: branchCommit, releaseVersion: "0.1.2-pr.1639.codex-x.g0a1b2c3d4e5f")
    #expect(RecoveryStablePolicy.stableRefusal(entry: entry, appURL: app)?.contains("not a main release") == true)

    try writeMetadata(app, branch: "main", commit: branchCommit, releaseVersion: "0.1.2+build.128.gf194e9bed46d")
    #expect(RecoveryStablePolicy.stableRefusal(entry: entry, appURL: app)?.contains("does not match its release version") == true)

    try writeMetadata(app, branch: "codex/old", commit: branchCommit, releaseVersion: nil, separateApps: 0)
    #expect(RecoveryStablePolicy.stableRefusal(entry: entry, appURL: app)?.contains("predates separate apps") == true)
    #expect(RecoveryStablePolicy.supportsSeparateApps(app) == false)
}

@Test("the Recovery installer refuses a non-main bundle before touching the stable app")
func installerRefusesNonMainOverStable() throws {
    let home = FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-recovery-stable-guard-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: home) }
    let paths = RecoveryPaths(homeDirectory: home)
    let key = "unsigned-abcdef123456"
    let app = paths.desktopCacheRoot.appendingPathComponent("bundles/\(key)/Thingtime.app", isDirectory: true)
    try writeMetadata(app, branch: "codex/linked-mac-display-power", commit: branchCommit, releaseVersion: "0.1.2-pr.1639.codex-linked.g0a1b2c3d4e5f.unsigned")
    try makeAdHocDesktopBundle(at: app)
    let manifest = CacheManifest(entries: [CacheManifestEntry(key: key, pullRequestNumber: 1639, tag: "electron-v0.1.2-pr.1639.unsigned", isUnsigned: true)])
    try JSONEncoder().encode(manifest).write(to: paths.desktopCacheRoot.appendingPathComponent("manifest.json"))
    let stable = paths.installedApp(for: .desktop)
    try FileManager.default.createDirectory(at: stable, withIntermediateDirectories: true)
    try Data("stable".utf8).write(to: stable.appendingPathComponent("marker"))

    // waitForPID .max would block for a minute if the guard ran after the handoff wait.
    let plan = RecoveryInstallPlan(action: .installDesktop, cacheRoot: paths.desktopCacheRoot, sourceApp: app, waitForPID: .max)
    #expect { try RecoveryInstaller.execute(plan: plan, paths: paths, signingContext: nil) } throws: { error in
        (error as? RecoveryError)?.localizedDescription.contains("Refusing to replace the stable Thingtime.app") == true
    }
    #expect(try String(contentsOf: stable.appendingPathComponent("marker"), encoding: .utf8) == "stable")
}
