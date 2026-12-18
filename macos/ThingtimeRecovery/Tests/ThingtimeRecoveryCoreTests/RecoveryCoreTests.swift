import Foundation
import Testing
@testable import ThingtimeRecoveryCore
@testable import ThingtimeRecovery

private func makeAdHocDesktopBundle(at appURL: URL) throws {
    let contents = appURL.appendingPathComponent("Contents", isDirectory: true)
    let executable = contents.appendingPathComponent("MacOS/Thingtime")
    try FileManager.default.createDirectory(at: executable.deletingLastPathComponent(), withIntermediateDirectories: true)
    try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: executable)
    let info: [String: Any] = [
        "CFBundleExecutable": "Thingtime",
        "CFBundleIdentifier": RecoveryComponent.desktop.bundleIdentifier,
        "CFBundleName": "Thingtime",
        "CFBundlePackageType": "APPL",
        "CFBundleShortVersionString": "0.0.0",
        "CFBundleVersion": "1",
        "LSMinimumSystemVersion": "13.0"
    ]
    let data = try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
    try data.write(to: contents.appendingPathComponent("Info.plist"))
    _ = try ProcessExecution.run("/usr/bin/codesign", arguments: ["--force", "--deep", "--sign", "-", "--identifier", RecoveryComponent.desktop.bundleIdentifier, appURL.path], label: "Test unsigned Thingtime signing")
}

@Test("recovery app initialization never depends on implicit StateObject storage")
@MainActor
func recoveryAppInitializesExplicitly() {
    _ = ThingtimeRecoveryApp()
}

@Test("recovery catalog follows every GitHub page and fails closed on pagination loops")
func recoveryCatalogFollowsEveryPage() async throws {
    func releaseData(page: Int) throws -> Data {
        try JSONSerialization.data(withJSONObject: [[
            "assets": [[
                "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/electron-v0.1.\(page)%2Bbuild.1/Thingtime-Electron-App-Release-0.1.\(page)-build.1-macos-arm64.zip",
                "name": "Thingtime-Electron-App-Release-0.1.\(page)-build.1-macos-arm64.zip",
                "size": 1024
            ]],
            "draft": false,
            "html_url": "https://github.com/lopugit/thingtime/releases/tag/electron-v0.1.\(page)%2Bbuild.1",
            "id": page,
            "name": "Thingtime Electron App Release 0.1.\(page)+build.1",
            "prerelease": false,
            "published_at": "2026-08-0\(page)T00:00:00Z",
            "tag_name": "electron-v0.1.\(page)+build.1"
        ]])
    }

    func response(for url: URL, next: URL?) -> HTTPURLResponse {
        HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: next.map { ["Link": "<\($0.absoluteString)>; rel=\"next\""] }
        )!
    }

    let pages = (1...4).map { URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?page=\($0)")! }
    let catalog = GitHubReleaseCatalog(endpoint: pages[0]) { url in
        guard let index = pages.firstIndex(of: url) else { throw RecoveryError.operationFailed("Unexpected test release page.") }
        return (try releaseData(page: index + 1), response(for: url, next: index + 1 < pages.count ? pages[index + 1] : nil))
    }
    let releases = try await catalog.fetch(component: .desktop)
    #expect(releases.map(\.tag) == [
        "electron-v0.1.4+build.1",
        "electron-v0.1.3+build.1",
        "electron-v0.1.2+build.1",
        "electron-v0.1.1+build.1"
    ])

    let loopCatalog = GitHubReleaseCatalog(endpoint: pages[0]) { url in
        (try releaseData(page: 1), response(for: url, next: pages[0]))
    }
    do {
        _ = try await loopCatalog.fetch(component: .desktop)
        Issue.record("Expected GitHub release catalog pagination loop to be rejected.")
    } catch {
        #expect(error.localizedDescription.contains("loop"))
    }
}

@Test("recovery catalog separates unsigned release assets from verified release assets")
func recoveryCatalogLabelsUnsignedAssets() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?per_page=100")!
    let data = try JSONSerialization.data(withJSONObject: [[
        "assets": [
            [
                "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/electron-v0.1.0-pr.68.example.gabcdef123456.unsigned/Thingtime-Electron-App-UNSIGNED-Release-0.1.0-pr.68.example.gabcdef123456.unsigned-macos-arm64.zip",
                "name": "Thingtime-Electron-App-UNSIGNED-Release-0.1.0-pr.68.example.gabcdef123456.unsigned-macos-arm64.zip",
                "size": 1024
            ],
            [
                "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/electron-v0.1.0-pr.68.example.gabcdef123456.unsigned/Thingtime-Electron-App-Release-0.1.0-pr.68.example.gabcdef123456.unsigned-macos-arm64.zip",
                "name": "Thingtime-Electron-App-Release-0.1.0-pr.68.example.gabcdef123456.unsigned-macos-arm64.zip",
                "size": 1024
            ]
        ],
        "draft": false,
        "html_url": "https://github.com/lopugit/thingtime/releases/tag/electron-v0.1.0-pr.68.example.gabcdef123456.unsigned",
        "id": 68,
        "name": "Thingtime Desktop UNSIGNED 0.1.0-pr.68.example.gabcdef123456.unsigned",
        "prerelease": true,
        "published_at": "2026-08-24T00:00:00Z",
        "tag_name": "electron-v0.1.0-pr.68.example.gabcdef123456.unsigned"
    ]])
    let response = HTTPURLResponse(url: endpoint, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!
    let catalog = GitHubReleaseCatalog(endpoint: endpoint) { _ in (data, response) }

    let releases = try await catalog.fetch(component: .desktop)
    #expect(releases.count == 1)
    #expect(releases[0].isUnsigned)
    #expect(releases[0].asset.name.contains("UNSIGNED"))
    #expect(CacheReleaseDescriptor(release: releases[0]).isUnsigned)
}

@Test("shared desktop cache and independent recovery cache are stable under Application Support")
func stableCacheLocations() {
    let paths = RecoveryPaths(homeDirectory: URL(fileURLWithPath: "/Users/example"))
    #expect(paths.desktopCacheRoot.path == "/Users/example/Library/Application Support/com.thingtime.desktop/release-cache")
    #expect(paths.recoveryCacheRoot.path == "/Users/example/Library/Application Support/com.thingtime.desktop/recovery-cache")
    #expect(paths.desktopCacheRoot != paths.recoveryCacheRoot)
}

@Test("cached bundle discovery rejects traversal-shaped metadata")
func cacheDiscoveryIsConstrained() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-recovery-test-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: root) }
    let cache = RecoveryCache(component: .desktop, root: root)
    let goodKey = "release-abcdef123456"
    let app = root.appendingPathComponent("bundles/\(goodKey)/Thingtime.app", isDirectory: true)
    try FileManager.default.createDirectory(at: app, withIntermediateDirectories: true)
    let manifest = CacheManifest(entries: [
        CacheManifestEntry(key: goodKey, tag: "electron-v0.1.0"),
        CacheManifestEntry(key: "../../Applications/Thingtime.app", tag: "tampered")
    ])
    let data = try JSONEncoder().encode(manifest)
    try data.write(to: root.appendingPathComponent("manifest.json"))
    #expect(try cache.listBundles().count == 1)
}

@Test("installer derives the unsigned lane from trusted cache metadata")
func installerUsesCachedUnsignedProvenance() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-recovery-unsigned-mode-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: root) }
    let key = "unsigned-abcdef123456"
    let app = root.appendingPathComponent("bundles/\(key)/Thingtime.app", isDirectory: true)
    try FileManager.default.createDirectory(at: app, withIntermediateDirectories: true)
    let cache = RecoveryCache(component: .desktop, root: root)
    let manifest = CacheManifest(entries: [CacheManifestEntry(key: key, tag: "electron-v0.1.0.unsigned", isUnsigned: true)])
    try JSONEncoder().encode(manifest).write(to: root.appendingPathComponent("manifest.json"))
    let cachedBundle = try cache.bundle(at: app)
    let bundle = try #require(cachedBundle)
    #expect(RecoveryInstaller.verificationTrust(for: bundle) == .unsigned)
}

@Test("unsigned cached desktop bundles launch through the Recovery installer without a signing context")
func unsignedCachedBundleCanUseDetachedLaunchPath() throws {
    let home = FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-recovery-unsigned-launch-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: home) }
    let paths = RecoveryPaths(homeDirectory: home)
    let key = "unsigned-abcdef123456"
    let app = paths.desktopCacheRoot.appendingPathComponent("bundles/\(key)/Thingtime.app", isDirectory: true)
    try makeAdHocDesktopBundle(at: app)
    let manifest = CacheManifest(entries: [CacheManifestEntry(key: key, tag: "electron-v0.0.0.unsigned", isUnsigned: true)])
    try FileManager.default.createDirectory(at: paths.desktopCacheRoot, withIntermediateDirectories: true)
    try JSONEncoder().encode(manifest).write(to: paths.desktopCacheRoot.appendingPathComponent("manifest.json"))

    let plan = RecoveryInstallPlan(action: .launchDesktop, cacheRoot: paths.desktopCacheRoot, sourceApp: app, waitForPID: .max)
    try RecoveryInstaller.execute(plan: plan, paths: paths, signingContext: nil)
}

@Test("a missing unsigned cache marker never downgrades signed verification")
func signedCachedBundleStillRequiresSigningContext() throws {
    let home = FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-recovery-signed-context-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: home) }
    let paths = RecoveryPaths(homeDirectory: home)
    let key = "signed-abcdef123456"
    let app = paths.desktopCacheRoot.appendingPathComponent("bundles/\(key)/Thingtime.app", isDirectory: true)
    try makeAdHocDesktopBundle(at: app)
    let manifest = CacheManifest(entries: [CacheManifestEntry(key: key, tag: "electron-v0.0.0")])
    try FileManager.default.createDirectory(at: paths.desktopCacheRoot, withIntermediateDirectories: true)
    try JSONEncoder().encode(manifest).write(to: paths.desktopCacheRoot.appendingPathComponent("manifest.json"))

    let plan = RecoveryInstallPlan(action: .launchDesktop, cacheRoot: paths.desktopCacheRoot, sourceApp: app, waitForPID: .max)
    #expect(throws: RecoveryError.self) { try RecoveryInstaller.execute(plan: plan, paths: paths, signingContext: nil) }
}

@Test("handoff plans accept only the exact shared cache and expected cached bundle layout")
func planValidationIsConstrained() throws {
    let temporaryHome = FileManager.default.temporaryDirectory.appendingPathComponent("thingtime-recovery-plan-\(UUID().uuidString)", isDirectory: true)
    let paths = RecoveryPaths(homeDirectory: temporaryHome)
    let source = paths.desktopCacheRoot.appendingPathComponent("bundles/release-abcdef123456/Thingtime.app")
    try FileManager.default.createDirectory(at: source, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: temporaryHome) }
    let plan = RecoveryInstallPlan(action: .installDesktop, cacheRoot: paths.desktopCacheRoot, sourceApp: source, waitForPID: 100)
    #expect(try plan.validate(paths: paths) == .desktop)
    let invalid = RecoveryInstallPlan(action: .installDesktop, cacheRoot: paths.recoveryCacheRoot, sourceApp: source, waitForPID: 100)
    #expect(throws: RecoveryError.self) { try invalid.validate(paths: paths) }
}

@Test("one catalog snapshot deduplicates pages and selects this Mac's architecture")
func catalogSnapshotMatchesArchitecture() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?per_page=100")!
    let assets = ["arm64", "x64", "x86_64", "universal"].map { arch in
        ["name": "Thingtime-Electron-App-Release-0.2.0-macos-\(arch).zip", "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/electron-v0.2.0/Thingtime-Electron-App-Release-0.2.0-macos-\(arch).zip"]
    }
    let release: [String: Any] = ["id": 5, "tag_name": "electron-v0.2.0", "assets": assets]
    let data = try JSONSerialization.data(withJSONObject: [release, release])
    let catalog = GitHubReleaseCatalog(endpoint: endpoint, architecture: "x64") { url in
        (data, HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
    }
    let snapshot = try await catalog.fetchAll()
    #expect(snapshot.publishedReleaseCount == 1)
    #expect(snapshot.desktop.count == 1)
    #expect(snapshot.recovery.isEmpty)
    #expect(!snapshot.desktop[0].asset.name.contains("arm64"))
}

@Test("catalog fails instead of returning a partial snapshot on a later-page rate limit")
func catalogRejectsPartialRefresh() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?page=1")!
    let next = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?page=2")!
    let catalog = GitHubReleaseCatalog(endpoint: endpoint) { url in
        if url == endpoint {
            return (Data("[]".utf8), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Link": "<\(next)>; rel=\"next\""])!)
        }
        return (Data("{}".utf8), HTTPURLResponse(url: url, statusCode: 403, httpVersion: nil, headerFields: nil)!)
    }
    do {
        _ = try await catalog.fetchAll()
        Issue.record("Expected rate limit rejection")
    } catch {
        #expect(error.localizedDescription.contains("limiting"))
    }
}

@Test("archive cache rejects missing signature resources and removes staging without changing installed apps")
func archiveRejectsMissingResourceSeal() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("recovery-archive-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    let app = root.appendingPathComponent("source/Thingtime.app")
    try makeAdHocDesktopBundle(at: app)
    try FileManager.default.removeItem(at: app.appendingPathComponent("Contents/_CodeSignature"))
    let archive = root.appendingPathComponent("broken.zip")
    try ProcessExecution.run("/usr/bin/ditto", arguments: ["-c", "-k", "--keepParent", app.path, archive.path], label: "Test archive")
    let release = RecoveryRelease(asset: .init(downloadURL: URL(string: "https://github.com/lopugit/thingtime/releases/download/test/broken.zip")!, name: "broken.zip", size: nil), id: "test", isPrerelease: true, isUnsigned: true, name: "test", publishedAt: nil, releaseURL: nil, tag: "test.unsigned", version: nil)
    let cacheRoot = root.appendingPathComponent("cache")
    do {
        _ = try RecoveryArchive.cache(archive, release: release, component: .desktop, cacheRoot: cacheRoot, signingContext: nil)
        Issue.record("Expected malformed archive to be rejected")
    } catch {
        #expect(error.localizedDescription.contains("resource seal"))
    }
    #expect(try FileManager.default.contentsOfDirectory(atPath: cacheRoot.path).isEmpty)
}

@Test("cached bundles are reverified even when the release key already exists")
func cacheRechecksExistingBundle() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("recovery-recheck-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    let source = root.appendingPathComponent("source/Thingtime.app")
    try makeAdHocDesktopBundle(at: source)
    let cache = RecoveryCache(component: .desktop, root: root.appendingPathComponent("cache"))
    let descriptor = CacheReleaseDescriptor(id: "test", tag: "test.unsigned", isUnsigned: true)
    let cached = try cache.cacheBundle(sourceApp: source, descriptor: descriptor) { try BundleVerifier.verifyUnsigned($0, component: .desktop) }
    try Data("corrupt".utf8).write(to: cached.appURL.appendingPathComponent("Contents/MacOS/Thingtime"))
    #expect(throws: RecoveryError.self) {
        try cache.cacheBundle(sourceApp: source, descriptor: descriptor) { try BundleVerifier.verifyUnsigned($0, component: .desktop) }
    }
}

@Test("process output exceeding pipe capacity is drained before waiting for exit")
func processDrainsOutput() throws {
    let output = try ProcessExecution.run("/bin/sh", arguments: ["-c", "i=0; while [ $i -lt 10000 ]; do echo 'recovery stdout test line'; echo 'recovery stderr test line' >&2; i=$((i+1)); done"], label: "Output test")
    #expect(output.utf8.count > 400_000)
}

@Test("a valid replacement repairs a damaged installed app and preserves its untrusted backup")
func installOverDamagedApp() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("recovery-damaged-install-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    let source = root.appendingPathComponent("source/Thingtime.app")
    let target = root.appendingPathComponent("Applications/Thingtime.app")
    try makeAdHocDesktopBundle(at: source)
    try makeAdHocDesktopBundle(at: target)
    try Data("broken executable".utf8).write(to: target.appendingPathComponent("Contents/MacOS/Thingtime"))
    let cache = RecoveryCache(component: .desktop, root: root.appendingPathComponent("cache"))
    let preserved = try RecoveryInstaller.installCachedBundle(source: source, target: target, component: .desktop, cache: cache, trust: .unsigned, signingContext: nil)
    let backup = try #require(preserved)
    try BundleVerifier.verifyUnsigned(target, component: .desktop)
    #expect(try Data(contentsOf: backup.appendingPathComponent("Contents/MacOS/Thingtime")) == Data("broken executable".utf8))
    #expect(try cache.listBundles().isEmpty)
}

@Test("an invalid replacement never displaces an installed app")
func invalidReplacementPreservesInstallation() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("recovery-invalid-install-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    let source = root.appendingPathComponent("source/Thingtime.app")
    let target = root.appendingPathComponent("Applications/Thingtime.app")
    try makeAdHocDesktopBundle(at: source)
    try makeAdHocDesktopBundle(at: target)
    try Data("broken replacement".utf8).write(to: source.appendingPathComponent("Contents/MacOS/Thingtime"))
    let cache = RecoveryCache(component: .desktop, root: root.appendingPathComponent("cache"))
    #expect(throws: RecoveryError.self) {
        try RecoveryInstaller.installCachedBundle(source: source, target: target, component: .desktop, cache: cache, trust: .unsigned, signingContext: nil)
    }
    try BundleVerifier.verifyUnsigned(target, component: .desktop)
}

@Test("installer results survive helper exit and are consumed once")
func installNoticeRoundTrip() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("recovery-notice-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    let paths = RecoveryPaths(homeDirectory: root)
    try RecoveryInstallNotice(message: "The app was preserved", isError: true).save(paths: paths)
    let notice = try #require(RecoveryInstallNotice.consume(paths: paths))
    #expect(notice.isError)
    #expect(notice.message == "The app was preserved")
    #expect(RecoveryInstallNotice.consume(paths: paths) == nil)
}

@Test("withdrawn release components stay visible without disabling other archives in that release")
func withdrawnReleaseComponents() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases")!
    func catalog(body: String) throws -> GitHubReleaseCatalog {
        let assets = ["Thingtime-Electron-App-Release-", "Thingtime-Recovery-App-Release-"].map { prefix in
            ["name": "\(prefix)1.2.3-macos-arm64.zip", "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/v1.2.3/\(prefix)1.2.3-macos-arm64.zip"]
        }
        let data = try JSONSerialization.data(withJSONObject: [["id": 42, "tag_name": "v1.2.3", "body": body, "assets": assets]])
        return GitHubReleaseCatalog(endpoint: endpoint) { url in
            (data, HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!)
        }
    }
    let withdrawn = try await catalog(body: "Release history\n<!-- thingtime-recovery-unavailable:v1:desktop:missing-resource-seal -->\n").fetchAll()
    #expect(withdrawn.publishedReleaseCount == 1)
    #expect(withdrawn.desktop.count == 1)
    #expect(withdrawn.desktop.first?.unavailableReason != nil)
    #expect(withdrawn.recovery.count == 1)
    #expect(withdrawn.recovery.first?.unavailableReason == nil)
    let ordinary = try await catalog(body: "The phrase missing-resource-seal alone is not a withdrawal marker.").fetchAll()
    #expect(ordinary.desktop.first?.unavailableReason == nil)
}

@Test("a withdrawn release cannot start a download through the store")
@MainActor
func withdrawnReleaseDoesNotDownload() async {
    let reason = "This release archive was withdrawn. Choose a newer release."
    let release = RecoveryRelease(asset: RecoveryReleaseAsset(downloadURL: URL(string: "https://example.invalid/never-download.zip")!, name: "never-download.zip", size: nil), id: "withdrawn", isPrerelease: false, name: "withdrawn", publishedAt: nil, releaseURL: nil, tag: "v1.2.3", version: "1.2.3", unavailableReason: reason)
    let store = RecoveryStore()
    let result = await store.cache(release, component: .desktop)
    #expect(result == nil)
    await store.downloadAndInstall(release, component: .desktop)
    #expect(store.notice == reason)
    #expect(!store.isCaching)
}

@Test("download and install stops on a rejected download instead of installing an older cached bundle")
@MainActor
func failedDownloadDoesNotInstall() async {
    let release = RecoveryRelease(asset: RecoveryReleaseAsset(downloadURL: URL(string: "file:///not-a-release.zip")!, name: "not-a-release.zip", size: nil), id: "rejected", isPrerelease: false, name: "rejected", publishedAt: nil, releaseURL: nil, tag: "v1.2.3", version: "1.2.3")
    let store = RecoveryStore()
    await store.downloadAndInstall(release, component: .commander)
    #expect(!store.isCaching)
    // The rejection message must survive untouched: a handoff would overwrite
    // errorMessage with the installer-helper failure, so an exact match is what
    // proves install was skipped rather than attempted and failed.
    #expect(store.errorMessage == "Thingtime Recovery accepts only GitHub-hosted macOS ZIP release assets.")
    #expect(store.notice == "Download was not cached. Installed apps and existing cached versions are unchanged.")
}

@Test("legacy cached bundles expose their embedded build ID without changing the manifest")
func legacyBuildMetadata() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: root) }
    let contents = root.appendingPathComponent("Contents")
    try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
    let info = ["CFBundleShortVersionString": "2.3.4", "CFBundleVersion": "6789"]
    try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0).write(to: contents.appendingPathComponent("Info.plist"))
    let oldJSON = Data(#"{"key":"old-abcdef123456","name":"Thingtime Desktop wrong recovery name"}"#.utf8)
    let entry = try JSONDecoder().decode(CacheManifestEntry.self, from: oldJSON)
    let bundle = CachedBundle(entry: entry, appURL: root, component: .recovery)
    #expect(bundle.metadata.buildNumber == "6789")
    #expect(bundle.displayName == "Thingtime Recovery 2.3.4")
    #expect(RecoveryBuildMetadata(tag: "electron-v0.1.0+build.42.gabcdef123456").buildNumber == "42")
    #expect(RecoveryBuildMetadata(tag: "electron-v0.1.0-pr.627.feature.gabcdef123456.unsigned").pullRequest == "627")
    #expect(RecoveryBuildMetadata(tag: "electron-v0.1.0-pr.627.feature.gabcdef123456.unsigned").shortCommit == "abcdef123456")
    #expect(RecoveryBuildMetadata().buildLabel == "Build ID unavailable")
}

@Test("Commander catalog assets and handoff plans cannot select or replace Electron bundles")
func commanderRecoveryIsolation() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?per_page=100")!
    let names = ["Commander-App-Release-1.2.3-macos-arm64.zip", "Thingtime-Electron-App-Release-1.2.3-macos-arm64.zip"]
    let data = try JSONSerialization.data(withJSONObject: [["id": 101, "tag_name": "commander-v1.2.3+build.99.gabcdef123456", "body": "- Branch: `main`\n- Commit: `abcdef123456abcdef123456abcdef123456abcdef`", "assets": names.map { ["name": $0, "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/v1/\($0)"] }]])
    let catalog = GitHubReleaseCatalog(endpoint: endpoint) { _ in (data, HTTPURLResponse(url: endpoint, statusCode: 200, httpVersion: nil, headerFields: nil)!) }
    let snapshot = try await catalog.fetchAll()
    #expect(snapshot.commander.count == 1)
    #expect(snapshot.commander[0].asset.name.hasPrefix("Commander-"))
    #expect(snapshot.commander[0].branch == "main")
    #expect(snapshot.commander[0].metadata.buildNumber == "99")
    #expect(snapshot.desktop.count == 1)
    let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: home) }
    let paths = RecoveryPaths(homeDirectory: home)
    let commanderRoot = paths.cacheRoot(for: .commander)
    #expect(commanderRoot != paths.desktopCacheRoot)
    #expect(paths.installedApp(for: .commander).lastPathComponent == "Commander.app")
    let source = commanderRoot.appendingPathComponent("bundles/test-abcdef123456/Commander.app")
    try FileManager.default.createDirectory(at: source, withIntermediateDirectories: true)
    let good = RecoveryInstallPlan(action: .installCommander, cacheRoot: commanderRoot, sourceApp: source, waitForPID: .max)
    #expect(try good.validate(paths: paths) == .commander)
    let crossApp = RecoveryInstallPlan(action: .installDesktop, cacheRoot: commanderRoot, sourceApp: source, waitForPID: .max)
    #expect(throws: RecoveryError.self) { try crossApp.validate(paths: paths) }
    let mismatchedBundle = RecoveryInstallPlan(action: .installCommander, cacheRoot: commanderRoot, sourceApp: source.deletingLastPathComponent().appendingPathComponent("Thingtime.app"), waitForPID: .max)
    #expect(throws: RecoveryError.self) { try mismatchedBundle.validate(paths: paths) }
}


@Test("Commander and Recovery retain cloud provenance in cached bundles without a network catalog")
func nativeCloudBuildMetadata() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: root) }
    let contents = root.appendingPathComponent("Contents")
    try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
    let info = ["CFBundleShortVersionString": "0.1.0", "CFBundleVersion": "103",
                "ThingtimeReleaseVersion": "0.1.0+build.103.gabcdef123456",
                "ThingtimeReleaseTag": "commander-v0.1.0+build.103.gabcdef123456",
                "ThingtimeGitCommit": "abcdef123456abcdef123456abcdef123456abcdef",
                "ThingtimeGitBranch": "main"]
    try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0).write(to: contents.appendingPathComponent("Info.plist"))
    for component in [RecoveryComponent.commander, .recovery] {
        let entry = try JSONDecoder().decode(CacheManifestEntry.self, from: Data(#"{"key":"saved-abcdef123456","name":"Previously installed"}"#.utf8))
        let cached = CachedBundle(entry: entry, appURL: root, component: component)
        #expect(cached.metadata.buildLabel == "Build 103")
        #expect(cached.metadata.shortCommit == "abcdef123456")
        #expect(cached.metadata.commit == "abcdef123456abcdef123456abcdef123456abcdef")
        #expect(cached.metadata.branch == "main")
        #expect(cached.metadata.version == "0.1.0+build.103.gabcdef123456")
    }
}

@Test("a signed Commander cloud release exposes Commander and matching Recovery but no Electron asset")
func commanderCloudReleasePair() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?per_page=100")!
    let version = "0.1.0+build.103.gabcdef123456"
    let tag = "commander-v\(version)"
    let names = ["Commander-App-Release-\(version)-macos-arm64.zip", "Thingtime-Recovery-App-Release-\(version)-macos-arm64.zip", "SHA256SUMS.txt"]
    let data = try JSONSerialization.data(withJSONObject: [["id": 103, "tag_name": tag, "name": "Commander \(version)", "published_at": "2026-09-05T12:00:00Z", "body": "- Branch: `main`\n- Commit: `abcdef123456abcdef123456abcdef123456abcdef`", "assets": names.map { ["name": $0, "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/\(tag)/\($0)"] }]])
    let catalog = GitHubReleaseCatalog(endpoint: endpoint, architecture: "arm64") { _ in (data, HTTPURLResponse(url: endpoint, statusCode: 200, httpVersion: nil, headerFields: nil)!) }
    let snapshot = try await catalog.fetchAll()
    #expect(snapshot.commander.count == 1)
    #expect(snapshot.recovery.count == 1)
    #expect(snapshot.desktop.isEmpty)
    #expect(snapshot.commander.first?.metadata.buildNumber == "103")
    #expect(snapshot.commander.first?.isUnsigned == false)
    #expect(snapshot.recovery.first?.metadata.shortCommit == "abcdef123456")
}

@Test("Widgets releases are isolated from Desktop, Commander, and Recovery assets")
func widgetsRecoveryIsolation() async throws {
    let endpoint = URL(string: "https://api.github.com/repos/lopugit/thingtime/releases?per_page=100")!
    let names = ["Thingtime-Widgets-App-Release-1.0.0-macos-arm64.zip", "Thingtime-Widgets-App-Release-1.0.0-macos-x64.zip", "Thingtime-Recovery-App-Release-1.0.0-macos-arm64.zip", "Commander-App-Release-1.0.0-macos-arm64.zip"]
    let data = try JSONSerialization.data(withJSONObject: [["id": 901, "tag_name": "widgets-v1.0.0+build.2.gabcdef123456", "assets": names.map { ["name": $0, "browser_download_url": "https://github.com/lopugit/thingtime/releases/download/v1/\($0)"] }]])
    let catalog = GitHubReleaseCatalog(endpoint: endpoint) { _ in (data, HTTPURLResponse(url: endpoint, statusCode: 200, httpVersion: nil, headerFields: nil)!) }
    let snapshot = try await catalog.fetchAll()
    #expect(snapshot.widgets.count == 1)
    #expect(snapshot.widgets[0].asset.name == names[0])
    #expect(snapshot.widgets[0].metadata.buildNumber == "2")
    #expect(snapshot.desktop.isEmpty)
    #expect(snapshot.recovery.count == 1)
    #expect(RecoveryProduct.widgets.component == .widgets)
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: root) }
    let paths = RecoveryPaths(homeDirectory: root)
    let cache = paths.cacheRoot(for: .widgets)
    #expect(cache != paths.cacheRoot(for: .desktop))
    #expect(cache != paths.cacheRoot(for: .commander))
    let source = cache.appendingPathComponent("bundles/widgets-abcdef123456/Thingtime Widgets.app")
    try FileManager.default.createDirectory(at: source, withIntermediateDirectories: true)
    let plan = RecoveryInstallPlan(action: .installWidgets, cacheRoot: cache, sourceApp: source, waitForPID: .max)
    #expect(try plan.validate(paths: paths) == .widgets)
    let wrong = RecoveryInstallPlan(action: .installDesktop, cacheRoot: cache, sourceApp: source, waitForPID: .max)
    #expect(throws: (any Error).self) { try wrong.validate(paths: paths) }
    #expect(paths.installedApp(for: .widgets).lastPathComponent == "Thingtime Widgets.app")
}

@Test("Recovery has its own product and each app selects only its component")
func recoveryIsIndependentProduct() {
    #expect(RecoveryProduct.allCases.count == 4)
    #expect(RecoveryProduct(rawValue: "recovery") == .recovery)
    #expect(RecoveryProduct.recovery.title == "Thingtime Recovery")
    #expect(Set(RecoveryProduct.allCases.map(\.component)) == Set(RecoveryComponent.allCases))
    #expect(RecoveryProduct.electron.component == .desktop)
    #expect(RecoveryProduct.commander.component == .commander)
    #expect(RecoveryProduct.widgets.component == .widgets)
}

@Test("build dates read native and fractional Electron timestamps without using cache time")
func embeddedBuildDates() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: root) }
    let web = root.appendingPathComponent("Contents/Resources/web")
    try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
    let built = try #require(RecoveryBuildDate.parse("2026-09-12T02:03:04.125Z"))
    try Data(#"{"builtAt":"2026-09-12T02:03:04.125Z"}"#.utf8).write(to: web.appendingPathComponent("metadata.json"))
    #expect(RecoveryBuildMetadata(bundleURL: root).builtAt == built)
    let native = try #require(RecoveryBuildDate.parse("2026-09-13T02:03:04Z"))
    let plist = root.appendingPathComponent("Contents/Info.plist")
    try PropertyListSerialization.data(fromPropertyList: ["ThingtimeBuildDate": "2026-09-13T02:03:04Z"], format: .xml, options: 0).write(to: plist)
    let entry = CacheManifestEntry(cachedAt: "2026-09-14T00:00:00Z", key: "date-abcdef123456", publishedAt: "2026-09-13T03:00:00Z")
    #expect(CachedBundle(entry: entry, appURL: root, component: .desktop).buildDate == .built(native))
    try FileManager.default.removeItem(at: plist)
    try FileManager.default.removeItem(at: web.appendingPathComponent("metadata.json"))
    #expect(CachedBundle(entry: entry, appURL: root, component: .desktop).buildDate == .released(try #require(RecoveryBuildDate.parse(entry.publishedAt))))
    let legacy = try JSONDecoder().decode(CacheManifestEntry.self, from: Data(#"{"key":"old-abcdef123456","cachedAt":"2026-09-14T00:00:00Z"}"#.utf8))
    #expect(CachedBundle(entry: legacy, appURL: root, component: .desktop).buildDate == .unavailable)
    #expect(RecoveryBuildDate.parse("not a date") == nil)
}

@Test("release dates persist in new caches and backfill legacy entries for offline lists")
func cachedReleaseDatesSurviveOffline() throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: root) }
    let source = root.appendingPathComponent("source/Thingtime.app")
    try FileManager.default.createDirectory(at: source, withIntermediateDirectories: true)
    let date = try #require(RecoveryBuildDate.parse("2026-09-13T04:05:06Z"))
    let release = RecoveryRelease(asset: .init(downloadURL: URL(string: "https://github.com/lopugit/thingtime/releases/download/v1/test.zip")!, name: "test.zip", size: nil), id: "date", isPrerelease: false, name: "test", publishedAt: date, releaseURL: nil, tag: "v1", version: "1")
    let cache = RecoveryCache(component: .desktop, root: root.appendingPathComponent("cache"))
    let saved = try cache.cacheBundle(sourceApp: source, descriptor: CacheReleaseDescriptor(release: release)) { _ in }
    #expect(saved.buildDate == .released(date))
    let legacy = try cache.cacheBundle(sourceApp: source, descriptor: .init(id: "legacy", tag: "v1", isUnsigned: true)) { _ in }
    #expect(legacy.buildDate == .unavailable)
    try cache.updateReleaseDates(from: [release])
    let offline = RecoveryCache(component: .desktop, root: cache.root)
    let restored = try #require(offline.listBundles().first { $0.id == legacy.id })
    #expect(restored.buildDate == .released(date))
    #expect(restored.entry.cachedAt == legacy.entry.cachedAt)
    #expect(restored.entry.isUnsigned == legacy.entry.isUnsigned)
    let before = try Data(contentsOf: cache.root.appendingPathComponent("manifest.json"))
    try offline.updateReleaseDates(from: [release])
    #expect(try Data(contentsOf: cache.root.appendingPathComponent("manifest.json")) == before)
}

@Test("production installs accept only Gatekeeper's notarized Developer ID result")
func productionInstallsRequireNotarizedAssessment() throws {
    let notarized = "/Applications/Thingtime.app: accepted\nsource=Notarized Developer ID\norigin=Developer ID Application: Example (TEAMID1234)\n"
    try BundleVerifier.requireNotarized(notarized, component: .desktop)
    for assessment in [
        "/Applications/Thingtime.app: rejected\nsource=Unnotarized Developer ID\n",
        "/Applications/Thingtime.app: accepted\noverride=security disabled\n",
        "/Applications/Thingtime.app: accepted\nsource=Notarized Developer ID (spoofed)\n"
    ] {
        #expect(throws: RecoveryError.self) { try BundleVerifier.requireNotarized(assessment, component: .desktop) }
    }
}

// Regression (Dec 2026): Recovery verified notarization with `xcrun stapler`.
// On a Mac without the Command Line Tools that shim fails and macOS asks to
// install them, so no one could install Thingtime Desktop. Code that runs on
// users' Macs may only start tools that ship with macOS. Every developer-tool
// shim links libxcselect (`otool -L /usr/bin/git`).
@Test("Recovery never starts a developer-tool shim on users' Macs")
func recoveryNeverStartsDeveloperTools() throws {
    let packageRoot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let shims = "xcrun|xcodebuild|xcode-select|stapler|notarytool|altool|otool|lipo|nm|strings|strip|size|vtool|dyld_info|install_name_tool|codesign_allocate|ld|clang|cc|gcc|swift|swiftc|make|git|python3|pip3|lldb|dwarfdump|dsymutil|objdump"
    let call = try Regex("/usr/bin/(?:\(shims))\\b|/Applications/Xcode|/Library/Developer/CommandLineTools|\"(?:xcrun|xcodebuild|xcode-select|stapler|notarytool|otool|lipo|git|python3)\"")
    var calls: [String] = []
    var scanned = 0
    for folder in ["App", "Models", "Services", "Stores", "Views"] {
        let directory = packageRoot.appendingPathComponent(folder, isDirectory: true)
        guard let files = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: nil) else { continue }
        for case let file as URL in files where file.pathExtension == "swift" {
            scanned += 1
            for (index, line) in try String(contentsOf: file, encoding: .utf8).components(separatedBy: "\n").enumerated() {
                if let match = line.firstMatch(of: call) {
                    calls.append("\(folder)/\(file.lastPathComponent):\(index + 1) \(line[match.range])")
                }
            }
        }
    }
    #expect(scanned > 5)
    #expect(calls == [])
}
