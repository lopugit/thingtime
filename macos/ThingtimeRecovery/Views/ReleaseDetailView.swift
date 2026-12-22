import SwiftUI
import ThingtimeRecoveryCore

struct ReleaseDetailView: View {
    let component: RecoveryComponent
    let release: RecoveryRelease
    @ObservedObject var store: RecoveryStore
    private enum AfterDownload { case cache, install, separate }
    @State private var showingUnsignedAcknowledgement = false
    @State private var afterDownload = AfterDownload.cache
    private var installsSeparately: Bool { !store.isMainRelease(release, component: component) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Label("\(component.title) release", systemImage: component == .recovery ? "cross.case.fill" : "arrow.down.app")
                    .font(.title2.weight(.semibold))
                Text(release.version ?? release.tag).font(.title3.monospaced())
                    .textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                ReleaseCardView(component: component, release: release)
                Grid(alignment: .leading, horizontalSpacing: 20, verticalSpacing: 10) {
                    metadataRow("Build", release.metadata.buildNumber ?? "Not recorded in release tag")
                    metadataRow("Date", release.publishedAt.map { RecoveryBuildDate.released($0).label } ?? RecoveryBuildDate.unavailable.label)
                    metadataRow("GitHub release", "#\(release.id)")
                    if let branch = release.branch { metadataRow("Branch", branch) }
                    if let commit = release.metadata.commit { metadataRow("Commit", commit) }
                    metadataRow("Archive", release.asset.name)
                }
                .font(.callout).textSelection(.enabled)
                if component == .desktop && installsSeparately {
                    Label("Not a main release", systemImage: "square.on.square").font(.headline)
                    Text("Only notarized main releases replace the stable Thingtime app. This build installs as a separate app with its own name, data, ports and helpers, beside the stable app.")
                        .foregroundStyle(.secondary)
                }
                if let reason = release.unavailableReason {
                    Label("Unavailable — damaged release archive", systemImage: "xmark.circle").font(.headline)
                    Text(reason).foregroundStyle(.secondary)
                } else if release.isUnsigned {
                    Label("Unsigned · no Developer ID or notarization", systemImage: "exclamationmark.triangle.fill")
                        .foregroundStyle(.orange).font(.headline)
                    Text("This release requires explicit acknowledgement. macOS may require Privacy & Security → Open Anyway before its first launch.")
                        .foregroundStyle(.secondary)
                } else {
                    Label("Signature checked before caching", systemImage: "checkmark.shield").font(.headline)
                    Text("Recovery verifies the app identity, code signature and team. Production Recovery also requires Developer ID notarization.")
                        .foregroundStyle(.secondary)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 16) { downloadButton; installButton; githubLink }
                    VStack(alignment: .leading, spacing: 12) { downloadButton; installButton; githubLink }
                }
                if let notice = store.notice { Text(notice).font(.callout).foregroundStyle(.secondary).textSelection(.enabled) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(24)
        }
        .alert(afterDownload == .cache ? "Cache unsigned release?" : "Install unsigned release?", isPresented: $showingUnsignedAcknowledgement) {
            Button(afterDownload == .cache ? "Cache unsigned bundle" : "Download & install unsigned bundle", role: .destructive) {
                download(afterDownload)
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This build has no Developer ID certificate or notarization. It can be launched or installed from Recovery, but macOS may require Privacy & Security → Open Anyway before it can run.")
        }
    }

    private func metadataRow(_ label: String, _ value: String) -> some View {
        GridRow(alignment: .top) {
            Text(label).foregroundStyle(.secondary)
            Text(value).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
    private var downloadButton: some View {
        Button(release.unavailableReason != nil ? "Unavailable" : (release.isUnsigned ? "Cache unsigned bundle" : "Download and verify")) {
            start(.cache)
        }
        .buttonStyle(.borderedProminent)
        .disabled(release.unavailableReason != nil || store.isRefreshing || store.isCaching)
    }
    private var installButton: some View {
        Button(installsSeparately ? "Download & install as separate app" : "Download & install") {
            start(installsSeparately ? .separate : .install)
        }
        .buttonStyle(.bordered)
        .disabled(release.unavailableReason != nil || store.isRefreshing || store.isCaching)
        .help(installsSeparately
            ? "Download and verify this release, then install it beside the stable app with its own data. The stable app is not touched."
            : "Download and verify this release, then install it. The previous app is preserved for recovery.")
    }

    private func start(_ next: AfterDownload) {
        afterDownload = next
        if release.isUnsigned { showingUnsignedAcknowledgement = true }
        else { download(next) }
    }

    private func download(_ next: AfterDownload) {
        Task {
            switch next {
            case .cache: await store.cache(release, component: component)
            case .install: await store.downloadAndInstall(release, component: component)
            case .separate: await store.downloadAndInstallSeparately(release)
            }
        }
    }
    @ViewBuilder private var githubLink: some View {
        if let url = release.releaseURL { Link("Open on GitHub", destination: url) }
    }
}
