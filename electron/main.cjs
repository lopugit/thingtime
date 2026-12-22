const fs = require('node:fs');
const crypto = require('node:crypto');
const https = require('node:https');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const { app, BrowserWindow, clipboard, dialog, ipcMain, shell, Menu, nativeImage, powerMonitor, session, safeStorage } = require('electron');
const parallelDevMode = !app.isPackaged && process.env.THINGTIME_DESKTOP_PARALLEL_DEV === '1';
if (parallelDevMode) {
	const profilePath = process.env.THINGTIME_DESKTOP_DEV_PROFILE;
	if (!profilePath || !path.isAbsolute(profilePath)) {
		throw new Error('Parallel development requires an isolated absolute profile path.');
	}
	const developmentName = process.env.THINGTIME_DESKTOP_DEV_NAME || 'Thingtime Dev';
	if (developmentName !== 'Thingtime Dev' && !/^Thingtime Dev [a-z0-9][a-z0-9-]{0,63}$/.test(developmentName)) throw new Error('Choose a valid isolated development app name.');
	app.setName(developmentName);
	app.setPath('userData', profilePath);
}
// A separate app (install:local --separate or "Install as separate app") is a
// re-signed copy with its own bundle identifier and a marker in Resources. It
// gets its own name, data and ports before anything opens profile files, and
// the same isolation as the parallel development lane. A damaged marker stops
// startup rather than falling back to the stable app's data.
const separateApp = app.isPackaged ? require('./lib/separate-apps.cjs').readSeparateAppMarker(process.resourcesPath, app.getPath('home')) : null;
if (separateApp) {
	app.setName(separateApp.name);
	app.setPath('userData', separateApp.profile);
}
const isolatedMode = parallelDevMode || Boolean(separateApp);
// Read-only installed CLI discovery runs before settings, sessions, vault state,
// renderer startup or single-instance forwarding. It never opens profile files.
if (process.argv.includes('--password-agent-info')) {
	fs.writeSync(1, JSON.stringify({ profile: app.getPath('userData'), cli: app.isPackaged ? path.join(process.resourcesPath, 'password-agent.mjs') : path.join(__dirname, 'scripts/password-agent.mjs'), supported: ['linux', 'win32'].includes(process.platform) }) + '\n');
	app.exit(0);
}
const { checkEndpointCompatibility, compatibilityError, probeEndpointCapabilities } = require('./lib/endpoint-compatibility.cjs');
const { prepareAppLocations } = require('./lib/app-locations.cjs');
const { startRendererServer } = require('./lib/renderer-server.cjs');
const { createWebBundleStore } = require('./lib/web-bundle-store.cjs');
const { createWebBundleLaunch } = require('./lib/web-bundle-launch.cjs');
const { createWebBundleDownload } = require('./lib/web-bundle-download.cjs');
const { createWebBundleUpdates } = require('./lib/web-bundle-updates.cjs');
const { observeBundleLifecycle, BUNDLE_CANCELLATION_REASONS, acceptBundleActivationCheckpoint, bundleShutdownIdleState, projectBundleActivationEligibility, createBundleActivationDiagnosticReporter, queueDesktopRelaunch, sendBundleActivation, nativeBundleActivationAllowed, nativeRuntimeWorkLifecycle, reserveBundleShutdown, presentBundleWindow, createBundleWorkAdmission, BUNDLE_ACTIVATION_FEATURE, bundleActivationManifest, assertBundleActivationSender, createWebBundleActivation, closeForBundleActivation } = require('./lib/web-bundle-activation.cjs');
const { validateTrustPolicy, createElectronBundleHost, assertElectronBundleMetadata } = require('../native-bundles/host.cjs');
const { DesktopSettingsStore } = require('./lib/desktop-settings.cjs');
const { LocalRuntime, attachQuitSignals } = require('./lib/local-runtime.cjs');
const { SessionAuthority, remoteOrigin, contentOrigin } = require('./lib/session-authority.cjs');
const { ensureWindowVisible, loadWindow } = require('./lib/window-visibility.cjs');
const { attachWindowZoom, windowZoomMenu } = require('./lib/window-zoom.cjs');
const { AuthorityTransition } = require('./lib/authority-transition.cjs');
const authorityTransition = new AuthorityTransition();
const {
	cacheInstalledBundle,
	cacheReleaseArchive,
	getCachedBundles,
	removeCachedBundle,
	releaseCatalog
} = require('./lib/release-cache.cjs');
const { migrateLegacyReleaseCache, sharedReleaseCacheRoot } = require('./lib/shared-release-cache.cjs');
const { readBundleSource, stableRefusal, stableSourceVerdict } = require('./lib/separate-apps.cjs');
const { AppAutoUpdater } = require('./lib/app-auto-update.cjs');
const {
	fetchGithubReleaseCatalog: fetchAllGithubReleasePages,
	isAllowedGithubReleaseAssetUrl,
	releaseCatalogState
} = require('./lib/github-release-catalog.cjs');
const {
	ThingtimeNodeBridgeError,
	ThingtimeNodeIntegration,
	ensureLocalProjectRegistry,
	normalizePermissions,
	registerLocalProject,
	validateDeviceRequest
} = require('./lib/thingtime-node-bridge.cjs');

const { DesktopFolderSync, readAccount: verifyLocationAccount } = require('./lib/folder-sync.cjs');
const { DesktopAttachmentUpload } = require('./lib/attachment-upload.cjs');
const { incomingShareId, PendingShareStore, NativeShareProcess, IncomingShareSession } = require('./lib/incoming-share.cjs');
const { SyncWindowLease } = require('./lib/sync-window.cjs');
const { DesktopFileExport } = require('./lib/file-export.cjs');
const { DesktopSpeechRecognition, requireSpeechSender } = require('./lib/speech-recognition.cjs');
const { CommanderFileHistory } = require('./lib/commander-file-history.cjs');
const commanderFileHistory = new CommanderFileHistory();
const { TimelineSources } = require('./lib/timeline-sources.cjs');
let timelineSources = null;
const { createDesktopAgentBrowsers } = require('./lib/agent-browsers/desktop.cjs');
let agentBrowsersPromise;
const agentBrowsers = () => {
 if (desktopServicesClosing) throw new Error('Thingtime is closing.');
	if (!agentBrowsersPromise) {
		agentBrowsersPromise = createDesktopAgentBrowsers({ userData: app.getPath('userData'), resourcesRoot: app.isPackaged
			? path.join(process.resourcesPath, 'agent-browser-runtime') : path.join(__dirname, 'lib/agent-browsers/runtime'),
			applicationRoot: app.isPackaged ? path.join(process.resourcesPath, 'web/.output') : path.join(__dirname, 'dist/web/.output'),
			// Separate apps keep browser bundles inside their own data so removal takes them too.
			applicationsRoot: separateApp ? path.join(separateApp.root, 'Browsers') : undefined });
		agentBrowsersPromise.catch(() => { agentBrowsersPromise = undefined; });
	}
	return agentBrowsersPromise;
};
const desktopSpeech = new DesktopSpeechRecognition({ executable: app.isPackaged
	? path.join(process.resourcesPath, '..', 'Helpers', 'Thingtime Node.app', 'Contents', 'MacOS', 'ThingtimeSpeech')
	: path.join(__dirname, 'dist', 'native', 'Thingtime Node.app', 'Contents', 'MacOS', 'ThingtimeSpeech') });
app.on('before-quit', () => desktopSpeech.stop());

const repoRoot = path.resolve(__dirname, '..');
const localWebOutput = path.join(__dirname, 'dist', 'web', '.output');
const electronReleaseLabel = process.env.THINGTIME_DESKTOP_RELEASE_LABEL || 'Electron App Release';
const updateFeedUrl = process.env.THINGTIME_DESKTOP_UPDATE_FEED_URL || 'https://api.github.com/repos/lopugit/thingtime/releases?per_page=100';
const maxUpdateArchiveBytes = 5 * 1024 * 1024 * 1024;
const updateRepoApi = updateFeedUrl.replace(/\/releases(?:[/?].*)?$/u, '');
const macTitlebar = {
  height: 52,
  leftInset: 88,
  navStart: 132,
  trafficLightPosition: { x: 14, y: 17 }
};

let appOrigin = null;
let activeContentOrigin = null;
let webBuildMetadata = null;
let selectedWebBundle = null;
let webBundleLaunch = null;
let webBundleUpdates = null;
let webBundleActivation = null, bundleActivationTimer = null, bundleActivationContext = null;
let bundleActivationRequest = null, bundleAutomaticUpdates = null, bundleRendererReady = false, automaticBundleClosing = false, bundleClosePending = false, bundleCloseAccepted = false;
let bundledRendererServer = null, bundleShutdownReservation = null, localRuntimeInitialized = false;
let bundleLastCheckpoint = null, bundleLastCancellation = null;
let bundleLastActivity = Date.now();
const bundleRendererRequests = new Set();
const bundleWorkAdmission = createBundleWorkAdmission({ closing: () => bundleClosePending || bundleCloseAccepted, onStart: () => invalidateBundleActivation('host-work') });
// Retained task launchers suppress stdout (which may contain email links), but
// retain stderr diagnostics. Emit only this projected, credential-free record.
const reportBundleActivation = createBundleActivationDiagnosticReporter({ emit: state => console.error('[thingtime:bundle-activation] ' + JSON.stringify(state)) });
function reportBundleLifecycle(stage) {
 try {
  if (parallelDevMode && webBundleUpdates?.snapshot().status === 'pending')
   observeBundleLifecycle(event => console.error('[thingtime:bundle-lifecycle] ' + JSON.stringify({ observedAt: Date.now(), ...event })), stage);
 } catch { /* Diagnostic transport cannot affect shutdown. */ }
}
function reportBundleHttpActivity() {
 try {
  if (parallelDevMode && webBundleUpdates?.snapshot().status === 'pending' && bundledRendererServer?.snapshotActivity)
   console.error('[thingtime:bundle-http] ' + JSON.stringify({ observedAt: Date.now(), ...bundledRendererServer.snapshotActivity() }));
 } catch { /* Read-only diagnostics cannot affect admission or shutdown. */ }
}
function handleDesktopOperation(channel, handler) {
 const discovery = ['thingtime-desktop:get-info', 'thingtime-desktop:renderer-ready', 'thingtime-desktop:bundle-update-policy', 'thingtime-desktop:bundle-activation-checkpoint'];
 ipcMain.handle(channel, discovery.includes(channel) ? handler : bundleWorkAdmission.wrap(handler));
}
function invalidateBundleActivation(reason = 'host-changed') {
 if (bundleActivationRequest) {
  bundleLastCancellation = BUNDLE_CANCELLATION_REASONS.includes(reason) ? reason : 'host-changed';
  try { if (parallelDevMode && webBundleUpdates?.snapshot().status === 'pending') reportBundleActivation(bundleActivationDiagnostics()); }
  catch { /* Optional observation cannot prevent the real cancellation. */ }
 }
 webBundleActivation?.cancel();
}
function noteBundleUserActivity() { bundleLastActivity = Date.now(); invalidateBundleActivation('host-input'); }
function embeddedPlanRuntimeIdle() {
 try {
  const idle = Reflect.get(globalThis, Symbol.for('thingtime.chatgpt-plan.idle'));
  return typeof idle === 'function' && idle() === true;
 } catch { return false; }
}
function embeddedApiRuntimeWork() {
 try { return nativeRuntimeWorkLifecycle(Reflect.get(globalThis, Symbol.for('thingtime.runtime-work.lifecycle'))); }
 catch { return null; }
}
function desktopWindowPresentationBlocked() {
 return automaticBundleClosing || bundleClosePending || bundleCloseAccepted || desktopServicesClosing || desktopServicesClosed || authorityTransition.restarting;
}
function presentMainWindow() {
 return presentBundleWindow({ blocked: desktopWindowPresentationBlocked(), window: mainWindow, origin: appOrigin, create: createWindow });
}
function embeddedShutdownIdle() {
 const state = embeddedShutdownState();
 return state.reserved ? state.reservation === 'idle' : state.http === 'idle' && state.chatgpt === 'idle' && state.runtime === 'idle';
}
function embeddedShutdownState() {
 return bundleShutdownIdleState({ reservation: bundleShutdownReservation,
  http: () => { const idle = bundledRendererServer?.isIdle; return typeof idle === 'function' ? idle.call(bundledRendererServer) : undefined; },
  chatgpt: () => { const idle = Reflect.get(globalThis, Symbol.for('thingtime.chatgpt-plan.idle')); return typeof idle === 'function' ? idle() : undefined; },
  runtime: () => nativeRuntimeWorkLifecycle(Reflect.get(globalThis, Symbol.for('thingtime.runtime-work.lifecycle')))?.isIdle() });
}
function releaseBundleShutdown() {
 bundleShutdownReservation?.release(); bundleShutdownReservation = null;
}
function bundleActivationDiagnostics(allowClosing = false) {
 const available = Boolean(mainWindow && !mainWindow.isDestroyed());
 const state = projectBundleActivationEligibility({
  closeAccepted: bundleCloseAccepted, closePending: bundleClosePending, allowClosing,
  nativeAuthority: nativeBundleActivationAllowed({ initialized: localRuntimeInitialized, runtime: localRuntime, activity: embeddedApiRuntimeWork() }),
  automaticUpdates: bundleAutomaticUpdates === true, rendererReady: bundleRendererReady,
  windowAvailable: available, windowFocused: available ? mainWindow.isFocused() : null,
  servicesClosing: desktopServicesClosing, servicesClosed: desktopServicesClosed, authorityActive: authorityTransition.active,
  idleInterval: Date.now() - bundleLastActivity >= 30000,
  counts: { otherWindows: BrowserWindow.getAllWindows().filter(window => window !== mainWindow).length,
   rendererRequests: bundleRendererRequests.size, ipcWork: bundleWorkAdmission.active,
   mailWork: desktopMail.active.size, attachmentUploads: desktopAttachmentUpload.active.size,
   folderQueue: desktopFolderSync.ordinaryQueue?.length || 0, aiSyncWork: aiSyncSessions.size },
  idle: embeddedShutdownState(),
  speechActive: Boolean(desktopSpeech.current), fileExportActive: Boolean(desktopFileExport.active),
  folderSyncActive: Boolean(desktopFolderSync.active), folderStreamActive: Boolean(desktopFolderSync.streamWaiter),
  folderRequestActive: Boolean(desktopFolderSync.resourceRequest), syncWindowActive: Boolean(syncWindowLease.window),
  agentBrowserActive: Boolean(agentBrowsersPromise), contextAvailable: Boolean(bundleActivationContext),
  checkpoint: bundleLastCheckpoint, cancellation: bundleLastCancellation
 });
 return state;
}
function bundleActivationEligible(allowClosing = false) {
 const state = bundleActivationDiagnostics(allowClosing);
 if (parallelDevMode && webBundleUpdates?.snapshot().status === 'pending') reportBundleActivation(state);
 return state.eligible ? bundleActivationContext : null;
}
function startBundleUpdateCheck() {
 if (bundleAutomaticUpdates !== true || !bundleRendererReady || desktopWindowPresentationBlocked()) return;
 void webBundleUpdates?.checkAndStage().then(() => { void webBundleActivation?.attempt(); });
}

let mainWindow = null;
const incomingShareWindows = new Map();
const pendingIncomingShares = new Set();
let incomingSharesReady = false;
const pendingShareStore = new PendingShareStore(path.join(app.getPath('userData'), 'pending-shares.json'));
let sessionHash = null;
let aiConnectorsPromise = null;
let desktopSettings = null;
let localRuntime = null;
let sessionAuthority = null;
let desktopServicesClosing = false;
let desktopServicesClosed = false;
let desktopProviderAuthority = new AbortController();
function invalidateDesktopProviderAuthority() {
 bundleLastActivity = Date.now(); invalidateBundleActivation('host-authority'); bundleAutomaticUpdates = null;
 bundleActivationContext = mainWindow ? { window: mainWindow } : null;
 desktopProviderAuthority.abort();
 desktopProviderAuthority = new AbortController();
}
async function closeDesktopServices() {
 reportBundleLifecycle('services-close-start');
 const tasks = [];
 if (webBundleUpdates) tasks.push(webBundleUpdates.close());
 if (process.platform !== 'darwin') tasks.push(passwordProvider.close());
 if (agentBrowsersPromise) tasks.push(agentBrowsersPromise.then(controller => controller.close()));
 if (localRuntime) tasks.push((async () => {
  if (localRuntime.state?.nativeHome) {
   // Stop admission/sockets first. An unfinished handler keeps native close
   // unavailable; never force-dispose its provider or key copies.
   if (bundledRendererServer) await bundledRendererServer.close();
   await globalThis[Symbol.for('thingtime.chatgpt-plan.close')]?.();
   const close = globalThis[Symbol.for('thingtime.native-home.close')];
   if (typeof close !== 'function') throw new Error('Native account shutdown ownership is unavailable.');
   await close(); await localRuntime.stop(); return;
  }
  try { await globalThis[Symbol.for('thingtime.chatgpt-plan.close')]?.(); }
  finally { await localRuntime.stop(); }
 })());
 const results = await Promise.allSettled(tasks);
 reportBundleLifecycle('services-close-end');
 if (results.some(result => result.status === 'rejected')) console.warn('A desktop service did not close cleanly.');
}
attachQuitSignals(app);
app.on('before-quit', (event) => {
 reportBundleLifecycle('before-quit');
 webBundleActivation?.close(); clearInterval(bundleActivationTimer);
 webBundleLaunch?.close();
 if (desktopServicesClosed || (!localRuntime && !agentBrowsersPromise && !webBundleUpdates && process.platform === 'darwin')) return;
 event.preventDefault();
 if (desktopServicesClosing) return;
 desktopServicesClosing = true;
 void closeDesktopServices().finally(() => {
  desktopServicesClosed = true;
  // Electron may still be unwinding the prevented native Quit dispatch when
  // cleanup resolves immediately. Retry on the next event-loop turn.
  setImmediate(() => { reportBundleLifecycle('quit-retry'); app.quit(); });
 });
});
let desktopSettingsLastError = null;
let endpointCompatibility = null;
let activeApiEndpoint = null;
const aiSyncSessions = new Map();
const { DesktopMailSync } = require('./lib/mail-sync.cjs');
const desktopMail = new DesktopMailSync({
  trustedOrigin: () => appOrigin,
  fetchBatch: (...args) => require(app.isPackaged
    ? path.join(process.resourcesPath, 'mail', 'provider.cjs')
    : path.join(__dirname, 'dist', 'mail', 'provider.cjs')).fetchMailBatch(...args)
});
app.on('before-quit', () => desktopMail.stop());
const thingtimeNode = new ThingtimeNodeIntegration({ app, electronDir: __dirname });
const { DesktopActivityManager } = require('./lib/activity-manager.cjs');
const desktopActivities = new DesktopActivityManager({
 filePath: path.join(app.getPath('userData'), 'activity-preferences.json'), app,
 nodeAvailable: () => process.platform === 'darwin' && !isolatedMode,
 nodeStatus: () => thingtimeNode.status(), browserGuardActive: async () => { try { return !desktopServicesClosing && Boolean((await agentBrowsersPromise)?.manager.timer); } catch { return false; } },
 controlNode: async enabled => {
  if (enabled) {
   const compatibility = await checkSelectedEndpointCompatibility();
   if (compatibility.status !== 'compatible') throw compatibilityError(compatibility);
   await ensureLocalProjectRegistry(nodeProjectRegistryPath());
   await thingtimeNode.controlService('start', configuredNodeRegistration());
   await desktopSettings.setAutoStartNodeOnLaunch(true);
   nodeStoppedForSession = false;
  } else {
   nodeStoppedForSession = true;
   await desktopSettings.setAutoStartNodeOnLaunch(false);
   await thingtimeNode.controlService('disable', configuredNodeRegistration());
  }
 }
});
const syncWindowLease = new SyncWindowLease(() => ({ window: mainWindow, origin: appOrigin,
    enabled: process.platform === 'darwin' && !isolatedMode }));
const desktopFolderSync = new DesktopFolderSync({
    context: () => ({ enabled: process.platform === 'darwin' && !isolatedMode, window: mainWindow, appOrigin,
        apiOrigin: desktopSettings?.snapshot().selectedEndpoint.url }),
    requestNative: (method, parameters, options) => thingtimeNode.request(method, parameters, undefined, options),
    diagnostic: value => require('./lib/folder-sync-diagnostics.cjs').recordFolderSyncDiagnostic(
        path.join(app.getPath('logs'), 'folder-sync.log'), value)
});
const desktopFileExport = new DesktopFileExport({
    context: () => ({ enabled: process.platform === 'darwin', window: mainWindow, appOrigin,
        apiOrigin: desktopSettings?.snapshot().selectedEndpoint.url }),
    choose: (window, options) => dialog.showSaveDialog(window, options)
});
const desktopAttachmentUpload = new DesktopAttachmentUpload({
    context: () => ({ enabled: process.platform === 'darwin' && !isolatedMode, window: mainWindow, appOrigin,
        apiOrigin: activeAccountEndpoint() ? new URL(activeAccountEndpoint()).origin : null })
});
app.on('before-quit', () => { syncWindowLease.quit(); desktopFolderSync.quit(); desktopFileExport.invalidate(); desktopAttachmentUpload.invalidate(); });


function getSessionHash() {
  if (!sessionHash) {
    const seed = `${app.getName()}|${app.getPath('userData')}`;
    sessionHash = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 12);
  }

  return sessionHash;
}

function readEnvValue(rawValue) {
  let value = rawValue.trim();

	if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }

  return value.replace(/\\n/g, '\n');
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separator = trimmed.indexOf('=');

    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator).trim();
    const value = readEnvValue(trimmed.slice(separator + 1));

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function loadLocalEnv() {
  if (app.isPackaged) {
    return;
  }

  const remixDir = path.join(repoRoot, 'remix');

  loadEnvFile(path.join(remixDir, '.env'));
  loadEnvFile(path.join(remixDir, '.env.local'));
  loadEnvFile(path.join(remixDir, '.env.auto'));
}

function getShippedWebRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'web');
  }
  return path.dirname(localWebOutput);
}

function getWebOutputDir() {
  return path.join(selectedWebBundle?.directory || getShippedWebRoot(), '.output');
}

async function initializeWebBundleLaunch() {
  if (parallelDevMode && process.env.THINGTIME_DESKTOP_DEV_TEST_ORIGIN) return;
  // Trust is shipped with the native shell; a downloaded bundle or API cannot
  // supply its own keys. An empty key list keeps shipped offline startup usable.
  const policy = validateTrustPolicy(JSON.parse(fs.readFileSync(path.join(__dirname, 'native-web-policy.json'), 'utf8')));
  const host = createElectronBundleHost({ platform: process.platform, arch: process.arch,
    versions: process.versions, shellVersion: app.getVersion(), policy });
  const bundledDirectory = getShippedWebRoot();
  assertElectronBundleMetadata(JSON.parse(fs.readFileSync(path.join(bundledDirectory, 'metadata.json'), 'utf8')), host);
  const store = await createWebBundleStore({ bundledDirectory, trustedKeys: policy.trustedKeys, host,
    cacheDirectory: path.join(app.getPath('userData'), 'native-web-bundles', host.nativeAbi, host.channel) });
  if (policy.trustedKeys.some(key => key.channels.includes(host.channel) && key.platforms.includes(host.platform) && key.runtimes.includes(host.runtimeId))) {
    const origin = new URL(desktopSettings.snapshot().selectedEndpoint.url).origin;
    const downloader = createWebBundleDownload({ origin, host, trustedKeys: policy.trustedKeys,
      downloadDirectory: path.join(app.getPath('userData'), 'native-web-downloads') });
    webBundleUpdates = createWebBundleUpdates({ store, downloader });
    webBundleActivation = createWebBundleActivation({
      context: bundleActivationEligible,
      pending: async () => Boolean((await store.inspect()).pending),
      checkpoint: ({ nonce, signal }) => new Promise((resolve, reject) => {
        const window = mainWindow;
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        bundleActivationRequest = { nonce, window, respond: value => { signal.removeEventListener('abort', abort); resolve(value); } };
        bundleLastCheckpoint = { ready: null, reason: null }; bundleLastCancellation = null;
        if (!sendBundleActivation(window, { type: 'prepare', nonce })) { signal.removeEventListener('abort', abort); reject(Error('The current renderer cannot accept an update checkpoint')); }
      }),
      release: nonce => {
        const request = bundleActivationRequest;
        if (request?.nonce === nonce) {
          bundleActivationRequest = null;
          sendBundleActivation(request.window, { type: 'release', nonce, keepVeto: bundleClosePending });
        }
      },
      closeAndRelaunch: async ({ signal, assertCurrent, nonce }) => {
        const window = mainWindow;
        assertCurrent();
        bundleShutdownReservation = reserveBundleShutdown([
          () => bundledRendererServer?.reserveShutdown?.(),
          () => {
            const reserve = Reflect.get(globalThis, Symbol.for('thingtime.chatgpt-plan.reserve-shutdown'));
            return typeof reserve === 'function' ? reserve() : null;
          },
          () => {
            const activity = embeddedApiRuntimeWork(), handle = activity?.reserveShutdown();
            if (!handle) return null;
            return { isCurrent: () => embeddedApiRuntimeWork() === activity && handle.isCurrent(), release: () => handle.release() };
          }
        ]);
        if (!bundleShutdownReservation) return false;
        const assertRestart = () => {
          reportBundleLifecycle('restart-check');
          if (!bundleCloseAccepted || !bundleShutdownReservation?.isCurrent() || BrowserWindow.getAllWindows().some(candidate => !candidate.isDestroyed()))
            throw Error('The desktop update no longer owns shutdown admission');
        };
        automaticBundleClosing = true;
        try { return await closeForBundleActivation({ window, signal, observe: ({ stage }) => reportBundleLifecycle(stage),
          assertCurrent: () => { assertCurrent(); if (!bundleShutdownReservation?.isCurrent()) throw Error('Shutdown admission changed'); },
          relaunch: async () => {
            try { await restartDesktopRuntime({ assertRestart }); }
            catch {
              // The close was accepted, but no replacement process was queued.
              // Reopen the same running bundle and leave its verified update pending.
              bundleCloseAccepted = false; automaticBundleClosing = false; releaseBundleShutdown();
              if (!desktopServicesClosing && !desktopServicesClosed && !authorityTransition.restarting) {
                createWindow(); console.warn('The staged update could not relaunch; the running bundle was reopened.');
              }
              throw Error('The staged update remains pending after a relaunch failure');
            }
          },
          onCloseState: (pending, accepted) => {
            bundleClosePending = pending;
            if (accepted) bundleCloseAccepted = true;
            if (!pending) {
              automaticBundleClosing = bundleCloseAccepted;
              if (!accepted) releaseBundleShutdown();
              sendBundleActivation(window, { type: 'release', nonce, keepVeto: false });
            }
          } }); }
        finally {
          if (!bundleClosePending && !bundleCloseAccepted) { automaticBundleClosing = false; releaseBundleShutdown(); }
        }
      }
    });
    bundleActivationTimer = setInterval(() => {
      // Independent main-process heartbeat also survives a renderer IPC stall
      // or an unresolved close. It never starts/reserves work of its own.
      if (parallelDevMode && webBundleUpdates?.snapshot().status === 'pending') { reportBundleActivation(bundleActivationDiagnostics()); reportBundleHttpActivity(); }
      if (!bundleClosePending) void webBundleActivation?.attempt();
    }, 30000);
    bundleActivationTimer.unref();
  }
  webBundleLaunch = createWebBundleLaunch({ store, onFailure: async () => {
    if (desktopServicesClosing || desktopServicesClosed) return;
    // Nitro is imported into this process. Never import a second server over a
    // failed one: the next process rolls the attempted trial back before import.
    desktopSettingsLastError = 'The new web bundle did not start. Restoring the previous bundle.';
    // Recovery retains the same account, origin and profile. It must also work
    // before a renderer origin or password-provider session exists.
    await relaunchDesktopProcess();
  } });
  selectedWebBundle = await webBundleLaunch.prepare();
  webBuildMetadata = null;
  assertElectronBundleMetadata(readWebBuildMetadata(), host);
}

function readWebBuildMetadata() {
  if (webBuildMetadata) {
    return webBuildMetadata;
  }

  const metadataPath = path.join(path.dirname(getWebOutputDir()), 'metadata.json');

  try {
    const parsed = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
    webBuildMetadata = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    webBuildMetadata = {};
  }

  return webBuildMetadata;
}

function getCurrentAppVersion() {
  // A web update cannot change the native shell's updater/version identity.
  let releaseVersion;
  try { releaseVersion = JSON.parse(fs.readFileSync(path.join(getShippedWebRoot(), 'metadata.json'), 'utf8'))?.desktopRelease?.version; } catch {}
  return normalizeVersionString(releaseVersion) || app.getVersion();
}

function waitForHttp(url, attempts = 80) {
  return new Promise((resolve, reject) => {
    let remaining = attempts;

    const tryRequest = () => {
      let finished = false;
      const retryOnce = () => {
        if (finished) {
          return;
        }

        finished = true;
        retry();
      };

      const request = http.get(url, (response) => {
        response.resume();

        if (response.statusCode && response.statusCode < 500) {
          finished = true;
          resolve();
          return;
        }

        retryOnce();
      });

      request.on('error', retryOnce);
      request.setTimeout(1000, () => {
        request.destroy();
        retryOnce();
      });
    };

    const retry = () => {
      remaining -= 1;

      if (remaining <= 0) {
        reject(new Error(`Thingtime did not start at ${url}`));
        return;
      }

      setTimeout(tryRequest, 250);
    };

    tryRequest();
  });
}

async function startNitroServer() {
  if (parallelDevMode && process.env.THINGTIME_DESKTOP_DEV_TEST_ORIGIN) {
    const origin = new URL(process.env.THINGTIME_DESKTOP_DEV_TEST_ORIGIN);
    if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.username || origin.password || origin.pathname !== '/') throw new Error('The development test app must use a private loopback origin.');
    const response = await fetch(new URL('/api/v1/health/nitro', origin), { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const health = await response.json();
    if (!response.ok || health.testEnvironment?.mode !== 'isolated-agent-test') throw new Error('The development app requires the isolated test backend.');
    appOrigin = origin.origin;
    return appOrigin;
  }
  const outputDir = getWebOutputDir();
  const serverEntry = path.join(outputDir, 'server', 'index.mjs');

  if (!fs.existsSync(serverEntry)) {
		throw new Error(`Missing bundled web server at ${serverEntry}. Run "pnpm --dir electron build:web" before starting Electron.`);
  }

  if (readWebBuildMetadata().nitroPreset !== 'node_middleware') {
    throw new Error('Desktop requires a node_middleware web bundle. Rebuild with "pnpm --dir electron build:web".');
  }
  loadLocalEnv();

  localRuntime.applyEnvironment(process.env);
  const nativeHome = localRuntime.nativeHomeHost();
  if (nativeHome) require('./lib/native-home-profile.cjs').publishNativeHomeHost(globalThis, nativeHome);
  const fallbackOrigin = `http://127.0.0.1:${parallelDevMode ? 28640 : 28630}`;
  const remoteContentOrigin = sessionAuthority.rendererOrigin(activeApiEndpoint, fallbackOrigin, localRuntime.state.enabled);
  const port = localRuntime.state.enabled ? localRuntime.state.apiPort : Number(new URL(remoteContentOrigin).port);
  // A database failure must keep the local mode selected and recoverable in
  // Settings. A conflicting API port is fatal before any untrusted page loads.
  const { assertFreePort } = require('./lib/local-runtime.cjs');
  await assertFreePort(port);
  try { await localRuntime.start(); } catch (error) { localRuntime.error = error.message; }


  process.env.NODE_ENV = process.env.NODE_ENV || 'production';
  process.env.THINGTIME_DESKTOP = '1';
  // The Nitro server runs in this main process. Keep the protector and active
  // session check out of renderer/preload APIs. New device enrollments are an
  // explicit personal, local use; installing the app alone never enables them.
  const planOwner = require('./lib/personal-chatgpt-plan.cjs').personalChatGPTPlanOwner(process.env, activeApiEndpoint);
  if (!localRuntime.runningEnabled && planOwner) globalThis[Symbol.for('thingtime.desktop.protected-runtime')] = {
    ownerId: planOwner,
    directory: path.join(app.getPath('userData'), 'device-ai', 'chatgpt-plan'),
    available: () => !desktopServicesClosing && localRuntime.encryptionReady(),
    encrypt: (text) => {
      if (!localRuntime.encryptionReady()) throw new Error('Protected desktop storage is unavailable.');
      return safeStorage.encryptString(text);
    },
    decrypt: (bytes) => {
      if (!localRuntime.encryptionReady()) throw new Error('Protected desktop storage is unavailable.');
      return safeStorage.decryptString(bytes);
    },
    sessionSignal: () => desktopProviderAuthority.signal,
    isActiveSession: async (origin, value, requireHome) => {
      const contents = mainWindow?.webContents;
      if (desktopServicesClosing || appOrigin !== origin || !contents || contents.isDestroyed() || new URL(contents.getURL()).origin !== origin) return false;
      const cookies = await contents.session.cookies.get({ url: origin, name: 'tt_auth' });
      if (requireHome && (await contents.session.cookies.get({ url: origin, name: 'tt_mongo' })).some(cookie => cookie.value)) return false;
      return !desktopServicesClosing && mainWindow?.webContents === contents && appOrigin === origin &&
        cookies.length === 1 && cookies[0].httpOnly && cookies[0].value === value;
    }
  };
  await webBundleUpdater.load();
  const renderer = await startRendererServer({
    profilePath: app.getPath('userData'),
    selectedPort: port,
    handleRequest: (request, response) => webBundleUpdater.handle(request, response),
    loadApplication: async ({ port }) => {
      process.env.HOST = process.env.NITRO_HOST = '127.0.0.1';
      process.env.PORT = process.env.NITRO_PORT = String(port);
      return import(pathToFileURL(serverEntry).href);
    }
  });
  let closingRenderer;
  const closeRenderer = () => closingRenderer ??= renderer.close();
  bundledRendererServer = { ...renderer, close: closeRenderer };
  app.on('before-quit', () => { void closeRenderer(); });
  appOrigin = renderer.origin;
  if (webBundleLaunch?.selection?.source === 'trial') {
    const response = await fetch(new URL('/.well-known/thingtime-capabilities.json', appOrigin), {
      redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    const manifest = await response.json();
    if (!response.ok || manifest.origin !== appOrigin || !manifest.features?.['api.things']?.version) {
      throw new Error('The new bundled API did not serve its local capability manifest.');
    }
    await webBundleLaunch.serverReady();
  }
  return appOrigin;
}

function normalizeDesktopUrl(rawUrl) {
  const value = String(rawUrl || '').trim();

  if (!value) {
    throw new Error('Enter a URL to load in Thingtime desktop.');
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a valid URL, including http:// or https://.');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Thingtime desktop can only load http:// or https:// URLs.');
  }

  return url.href;
}

function setApiFallbackEndpoint(rawUrl) {
 closeIncomingShares();
	invalidateDesktopProviderAuthority();
	desktopFolderSync.invalidate(); desktopFileExport.invalidate(); desktopAttachmentUpload.invalidate();
	const endpointUrl = normalizeDesktopUrl(rawUrl);
	if (!localRuntime?.runningEnabled) process.env.THINGTIME_API_FALLBACK_ORIGIN = new URL(endpointUrl).origin;
	return endpointUrl;
}

function normalizeVersionString(version) {
  const value = String(version || '').trim();
  const match = value.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/);

  return (match ? match[1] : value.replace(/^v/i, '')).trim();
}

function parseVersionInfo(version) {
  const normalized = normalizeVersionString(version);
  const [withoutBuildMetadata, buildMetadata = ''] = normalized.split('+');
  const core = withoutBuildMetadata.split('-')[0];
  const coreParts = core.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  const buildMatch = buildMetadata.match(/(?:^|[.-])build[.-]?(\d+)|(\d+)/i);
  const buildNumber = buildMatch ? Number.parseInt(buildMatch[1] || buildMatch[2], 10) : 0;

  return {
    buildNumber: Number.isFinite(buildNumber) ? buildNumber : 0,
    coreParts,
    version: normalized
  };
}

function compareVersions(leftVersion, rightVersion) {
  const left = parseVersionInfo(leftVersion);
  const right = parseVersionInfo(rightVersion);
  const length = Math.max(left.coreParts.length, right.coreParts.length, 3);

  for (let index = 0; index < length; index += 1) {
    const leftNumber = left.coreParts[index] || 0;
    const rightNumber = right.coreParts[index] || 0;

    if (leftNumber > rightNumber) {
      return 1;
    }

    if (leftNumber < rightNumber) {
      return -1;
    }
  }

  if (left.buildNumber > right.buildNumber) {
    return 1;
  }

  if (left.buildNumber < right.buildNumber) {
    return -1;
  }

  return 0;
}

function requestJsonResponse(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Thingtime/${getCurrentAppVersion()}`
        }
      },
      (response) => {
        const statusCode = response.statusCode || 0;
        const location = response.headers.location;

        if ([301, 302, 303, 307, 308].includes(statusCode) && location && redirectCount < 5) {
          response.resume();
          resolve(requestJsonResponse(new URL(location, url).href, redirectCount + 1));
          return;
        }

        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;

          if (body.length > 1024 * 1024) {
            request.destroy(new Error('Update response was too large.'));
          }
        });
        response.on('end', () => {
          if (statusCode === 404) {
            resolve({ headers: response.headers, value: null });
            return;
          }

          if (statusCode >= 400) {
            reject(new Error(`Update feed returned HTTP ${statusCode}.`));
            return;
          }

          try {
            resolve({ headers: response.headers, value: JSON.parse(body || 'null') });
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    request.setTimeout(10000, () => {
      request.destroy(new Error('Update check timed out.'));
    });
    request.on('error', reject);
  });
}

async function requestJson(url) {
  const response = await requestJsonResponse(url);
  return response.value;
}

async function fetchGithubReleaseCatalog() {
	return fetchAllGithubReleasePages(updateFeedUrl, requestJsonResponse);
}

function releaseMatchesElectronLabel(release) {
  const needle = electronReleaseLabel.toLowerCase();
  const haystack = `${release?.name || ''} ${release?.tag_name || ''} ${release?.body || ''}`.toLowerCase();
  return haystack.includes(needle);
}

function scoreReleaseAsset(asset) {
  const name = String(asset?.name || '');
  const label = String(asset?.label || '');
  const contentType = String(asset?.content_type || '');
  const haystack = `${name} ${label} ${contentType}`.toLowerCase();
  let score = 0;

  if (!asset?.browser_download_url) {
    return 0;
  }

  if (haystack.includes(electronReleaseLabel.toLowerCase())) {
    score += 120;
  }

  if (haystack.includes('electron')) {
    score += 80;
  }

  if (haystack.includes('thingtime')) {
    score += 40;
  }

  if (haystack.includes('mac') || haystack.includes('darwin') || haystack.includes('arm64') || haystack.includes('universal')) {
    score += 25;
  }

  if (/\.(dmg)$/i.test(name)) {
    score += 35;
  } else if (/\.(zip)$/i.test(name)) {
    score += 30;
  } else if (/\.(pkg)$/i.test(name)) {
    score += 25;
  }

  if (/\.(blockmap|ya?ml|sha\d*|sig|txt)$/i.test(name)) {
    score -= 100;
  }

  return Math.max(0, score);
}

function selectElectronAsset(assets) {
  const scoredAssets = (Array.isArray(assets) ? assets : [])
    .map((asset) => ({ asset, score: scoreReleaseAsset(asset) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score);

  const selected = scoredAssets[0]?.asset;

  if (!selected) {
    return null;
  }

  return {
    contentType: selected.content_type || null,
    downloadUrl: selected.browser_download_url,
    label: selected.label || null,
    name: selected.name || null,
    size: typeof selected.size === 'number' ? selected.size : null
  };
}

function selectElectronRelease(rawReleases) {
	const releases = (Array.isArray(rawReleases) ? rawReleases : rawReleases ? [rawReleases] : []).filter((release) => release && !release.draft);

  if (releases.length === 0) {
    return { asset: null, release: null };
  }

  const scoredReleases = releases
    .map((release, index) => {
      const asset = selectElectronAsset(release.assets);
      const assetScore = (Array.isArray(release.assets) ? release.assets : []).reduce(
        (highestScore, candidate) => Math.max(highestScore, scoreReleaseAsset(candidate)),
        0
      );
      const score = (releaseMatchesElectronLabel(release) ? 200 : 0) + assetScore - index;
      return { asset, release, score };
    })
    .filter((entry) => entry.score > -1000)
    .sort((left, right) => right.score - left.score);

  return scoredReleases[0] || { asset: null, release: releases[0] };
}

async function resolveUpdateRelease() {
  const releases = await requestJson(updateFeedUrl);
  // PR and unsigned builds are prereleases: they are never offered as updates.
  const { asset, release } = selectElectronRelease((Array.isArray(releases) ? releases : []).filter((candidate) => candidate?.prerelease !== true));
  const currentVersion = getCurrentAppVersion();
  const latestVersion = normalizeVersionString(release?.tag_name || release?.name);
  const updateAvailable = latestVersion ? compareVersions(latestVersion, currentVersion) > 0 : false;

  if (!release) {
    return {
      asset: null,
      checkedAt: new Date().toISOString(),
      currentVersion,
      feedUrl: updateFeedUrl,
      latestVersion: null,
      message: `No GitHub release named or containing "${electronReleaseLabel}" was found yet.`,
      releaseName: null,
      releaseUrl: null,
      status: 'unavailable',
      updateAvailable: false
    };
  }

  return {
    asset,
    checkedAt: new Date().toISOString(),
    currentVersion,
    feedUrl: updateFeedUrl,
    latestVersion: latestVersion || null,
    message: asset
      ? updateAvailable
        ? `Thingtime ${latestVersion} is available.`
        : `Thingtime ${currentVersion} is up to date.`
      : `No downloadable Electron app bundle asset was found on ${release.name || release.tag_name}.`,
    releaseName: release.name || release.tag_name || null,
    releaseUrl: release.html_url || null,
    status: asset ? (updateAvailable ? 'available' : 'up-to-date') : 'unavailable',
    updateAvailable
  };
}

async function checkForUpdates() {
  try {
    return await resolveUpdateRelease();
  } catch (error) {
    return {
      asset: null,
      checkedAt: new Date().toISOString(),
      currentVersion: getCurrentAppVersion(),
      feedUrl: updateFeedUrl,
      latestVersion: null,
      message: error instanceof Error ? error.message : String(error),
      releaseName: null,
      releaseUrl: null,
      status: 'error',
      updateAvailable: false
    };
  }
}

function safeFileName(fileName) {
  const cleaned = String(fileName || '')
    .replace(/[^\w.\-+() ]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

	return (cleaned || 'Thingtime-Electron-App-Release.zip').slice(0, 180);
}

function downloadFile(url, targetPath, options = {}, redirectCount = 0) {
	return new Promise((resolve, reject) => {
		if (!isAllowedGithubReleaseAssetUrl(url)) {
			reject(new Error('Thingtime update download was redirected outside GitHub release storage.'));
			return;
		}
		const file = fs.createWriteStream(targetPath, { flags: 'wx' });
    let settled = false;

    const cleanup = (error) => {
      if (settled) {
        return;
      }

      settled = true;
      file.destroy();
      fs.rm(targetPath, { force: true }, () => {
        reject(error);
      });
    };

    const request = https.get(
      url,
      {
        headers: {
          Accept: 'application/octet-stream',
          'User-Agent': `Thingtime/${getCurrentAppVersion()}`
        }
      },
      (response) => {
        const statusCode = response.statusCode || 0;
        const location = response.headers.location;

			if ([301, 302, 303, 307, 308].includes(statusCode) && location && redirectCount < 5) {
				response.resume();
				file.close(() => {
					fs.rm(targetPath, { force: true }, (error) => {
						if (error) {
							reject(error);
							return;
						}
						downloadFile(new URL(location, url).href, targetPath, options, redirectCount + 1).then(resolve, reject);
					});
				});
				return;
			}

			if ([301, 302, 303, 307, 308].includes(statusCode)) {
				response.resume();
				cleanup(new Error('Thingtime update download exceeded its permitted GitHub redirect limit.'));
				return;
			}

        if (statusCode >= 400) {
          response.resume();
          cleanup(new Error(`Update download returned HTTP ${statusCode}.`));
          return;
        }

        const maximumBytes = options.maximumBytes || maxUpdateArchiveBytes;
        const declaredLength = Number.parseInt(String(response.headers['content-length'] || ''), 10);
        if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
          response.resume();
          cleanup(new Error('Update download is larger than the permitted cache size.'));
          return;
        }

        let downloadedBytes = 0;
        response.on('data', (chunk) => {
          downloadedBytes += Buffer.byteLength(chunk);
          if (downloadedBytes > maximumBytes) {
            request.destroy(new Error('Update download is larger than the permitted cache size.'));
          }
        });

        response.pipe(file);
        response.on('error', cleanup);
        file.on('finish', () => {
          file.close((error) => {
            if (error) {
              cleanup(error);
              return;
            }

            if (options.expectedBytes !== undefined && options.expectedBytes !== null && downloadedBytes !== options.expectedBytes) {
              cleanup(new Error('Update download size did not match the GitHub release metadata.'));
              return;
            }

            if (!settled) {
              settled = true;
              resolve();
            }
          });
        });
      }
    );

    file.on('error', cleanup);
    request.setTimeout(120000, () => {
      request.destroy(new Error('Update download timed out.'));
    });
    request.on('error', cleanup);
  });
}

function updateCacheRoot() {
	const sharedRoot = sharedReleaseCacheRoot(app.getPath('home'));
	try {
		migrateLegacyReleaseCache({ legacyRoot: path.join(app.getPath('userData'), 'release-cache'), sharedRoot });
	} catch {
		// A malformed old cache is never allowed to prevent a clean new cache.
	}
	return sharedRoot;
}

function publicCachedBundle(entry) {
  const { appPath, sourceSha256, ...publicEntry } = entry;
  const source = readBundleSource(appPath);
  // The UI offers Install only where the stable-app guard would accept it.
  return {
    ...publicEntry,
    isMainRelease: stableSourceVerdict(source, { notarized: true }).allowed,
    separateAppSupported: source.separateApps >= 1
  };
}

function cacheEntryForKey(key) {
  if (typeof key !== 'string' || !/^[a-z0-9.-]{1,100}-[a-f0-9]{12}$/u.test(key)) {
    throw new Error('Thingtime update cache key is invalid.');
  }
  const entry = getCachedBundles(updateCacheRoot()).find((candidate) => candidate.key === key);
  if (!entry) throw new Error('That Thingtime version is not cached on this Mac.');
  return entry;
}

function spawnCachedReleaseHelper(action, entry, { cacheRoot = updateCacheRoot(), expectedTeam, relaunch = true, resultPath, targetDir = path.dirname(installedThingtimeApp()) } = {}) {
	if (!['install', 'install-separate', 'launch'].includes(action)) throw new Error('Thingtime recovery action is invalid.');
	const pendingDirectory = path.join(cacheRoot, 'pending');
	fs.mkdirSync(pendingDirectory, { recursive: true, mode: 0o700 });
	const planPath = path.join(pendingDirectory, `${crypto.randomUUID()}.json`);
	const plan = { action, cacheRoot, format: 1, relaunch, sourceApp: entry.appPath, targetDir, waitForPid: process.pid, ...(expectedTeam ? { expectedTeam } : {}), ...(resultPath ? { resultPath } : {}), ...(action === 'install-separate' ? { separateSlug: separateApp.slug } : {}) };
	fs.writeFileSync(planPath, `${JSON.stringify(plan)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
	const helper = path.join(__dirname, 'scripts', 'install-cached-release.mjs');
	try {
		const child = spawn(process.execPath, [helper, planPath], {
			detached: true,
			env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
			stdio: 'ignore'
		});
		child.unref();
	} catch (error) {
		fs.rmSync(planPath, { force: true });
		throw error;
	}
}

function scheduleCachedReleaseHandoff(action, entry) {
	spawnCachedReleaseHelper(action, entry);
	// The version the person chose wins over a staged automatic update.
	autoUpdateHandedOff = true;
	setTimeout(() => app.quit(), 100);
}

// Automatic updates replace only the app that is running from
// ~/Applications/Thingtime.app. Development builds can rehearse against a
// scratch folder named by THINGTIME_DESKTOP_AUTO_UPDATE_TEST_TARGET.
function autoUpdateTargetApp() {
	if (process.platform !== 'darwin') return null;
	if (!app.isPackaged) {
		const folder = process.env.THINGTIME_DESKTOP_AUTO_UPDATE_TEST_TARGET;
		return folder ? path.join(path.resolve(folder), 'Thingtime.app') : null;
	}
	try {
		const installed = installedThingtimeApp();
		return fs.realpathSync(path.resolve(process.execPath, '..', '..', '..')) === fs.realpathSync(installed) ? installed : null;
	} catch {
		return null;
	}
}

// A rehearsal keeps its downloads beside its scratch app, away from the
// release cache the installed app shares.
function autoUpdateCacheRoot() {
	const folder = !app.isPackaged && process.env.THINGTIME_DESKTOP_AUTO_UPDATE_TEST_TARGET;
	return folder ? path.join(path.resolve(folder), 'release-cache') : updateCacheRoot();
}

const appAutoUpdater = new AppAutoUpdater({
	cacheRoot: autoUpdateCacheRoot,
	downloadFile,
	enabled: () => desktopSettings?.snapshot().autoUpdateApp !== false,
	fetchJson: requestJson,
	log: (message) => console.log(message),
	maxArchiveBytes: maxUpdateArchiveBytes,
	onChange: () => createApplicationMenu(),
	repoApi: updateRepoApi,
	spawnInstaller: (entry, options) => spawnCachedReleaseHelper('install', entry, { ...options, cacheRoot: autoUpdateCacheRoot() }),
	targetApp: autoUpdateTargetApp,
	verifyApp: verifyProductionReleaseApp
});
let relaunchAfterUpdate = false;
let systemShuttingDown = false;
let autoUpdateHandedOff = false;
// Runs after every window has closed and desktop services have stopped, so
// nothing is force-quit and no unsaved work is lost. Skipped at shutdown,
// when macOS may stop the detached installer partway.
app.on('will-quit', () => {
	if (autoUpdateHandedOff || systemShuttingDown) return;
	autoUpdateHandedOff = true;
	try {
		appAutoUpdater.applyOnQuit({ relaunch: relaunchAfterUpdate });
	} catch (error) {
		console.warn('Thingtime could not start the update installer.', error);
	}
});

function restartToUpdate() {
	relaunchAfterUpdate = true;
	app.quit();
}

// Web-bundle hot updates: newer client builds from the selected https origin,
// served by the local renderer server on the next reload or navigation.
// Off in local-runtime mode (the local API is the installed version) and in the
// development test app (its origin is an isolated loopback backend).
const webBundleUpdater = createWebBundleUpdater({
	storeDir: path.join(app.getPath('userData'), 'web-bundle'),
	bundled: () => readWebBuildMetadata(),
	enabled: () => !parallelDevMode && desktopSettings?.snapshot().autoUpdateWeb !== false,
	origin: () => {
		if (localRuntime?.runningEnabled) return null;
		try {
			const origin = new URL(process.env.THINGTIME_API_FALLBACK_ORIGIN || '');
			return origin.protocol === 'https:' ? origin.origin : null;
		} catch {
			return null;
		}
	},
	log: (message) => console.log(message)
});
// Build each window's document came from; a navigation after a newer build
// activates reloads that window once so it picks the build up.
const documentBuilds = new WeakMap();

function watchWebBundleNavigation(contents) {
	contents.on('did-finish-load', () => documentBuilds.set(contents, webBundleUpdater.buildId()));
	contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
		if (!isMainFrame || !documentBuilds.has(contents)) return;
		const latest = webBundleUpdater.buildId();
		if (documentBuilds.get(contents) === latest) return;
		documentBuilds.set(contents, latest);
		if (appOrigin && new URL(url).origin === appOrigin) contents.reload();
	});
}

async function desktopSetWebAutoUpdate(event, request) {
	requireTrustedAiBridgeEvent(event);
	const snapshot = await requireDesktopSettings().setAutoUpdateWeb(request?.enabled);
	if (snapshot.autoUpdateWeb) void webBundleUpdater.check();
	return snapshot;
}

async function desktopSetAppAutoUpdate(event, request) {
	requireTrustedAiBridgeEvent(event);
	const snapshot = await requireDesktopSettings().setAutoUpdateApp(request?.enabled);
	if (snapshot.autoUpdateApp) void appAutoUpdater.check();
	createApplicationMenu();
	return snapshot;
}

function packagedVerifierScript() {
  return path.join(__dirname, 'scripts', 'verify-signed-app.mjs');
}

async function verifyProductionReleaseApp(appPath) {
  const result = spawnSync(process.execPath, [packagedVerifierScript(), '--mode', 'production', appPath], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  if (result.error || result.status !== 0) {
    throw new Error('The downloaded Thingtime bundle did not pass Developer ID, notarization, and nested-code verification.');
  }
}

function installedThingtimeApp() {
  return path.join(app.getPath('home'), 'Applications', 'Thingtime.app');
}

function currentRecoveryRelease() {
  const version = getCurrentAppVersion();
  const normalized = normalizeVersionString(version) || app.getVersion();
  const details = normalized.match(/^\d+\.\d+\.\d+-pr\.(\d+)\.([a-z0-9-]+)\.g([0-9a-f]{7,40})$/iu);
  return {
    branch: details?.[2] || null,
    commit: details?.[3] || null,
    name: `Previously installed Thingtime ${normalized}`,
    pullRequestNumber: details ? Number(details[1]) : null,
    tag: `installed-${normalized}`,
    version: normalized
  };
}

async function getReleaseCatalog() {
	const currentVersion = getCurrentAppVersion();
	const cachedBundles = getCachedBundles(updateCacheRoot()).map(publicCachedBundle);
	try {
		const { releases, truncated } = await fetchGithubReleaseCatalog();
		return releaseCatalogState({
			cachedBundles,
			currentVersion,
			feedUrl: updateFeedUrl,
			releases: releaseCatalog(releases, currentVersion),
			truncated
		});
	} catch {
		return releaseCatalogState({
			cachedBundles,
			catalogError: 'GitHub releases are temporarily unavailable. Cached recovery bundles remain available on this Mac.',
			currentVersion,
			feedUrl: updateFeedUrl
		});
	}
}

async function cacheSelectedRelease(request) {
  const releaseId = typeof request?.releaseId === 'string' && request.releaseId.length <= 240 ? request.releaseId : '';
	if (!releaseId) throw new Error('Choose a Thingtime release first.');
	const catalog = await getReleaseCatalog();
	if (catalog.catalogError) throw new Error(catalog.catalogError);
	const release = catalog.releases.find((candidate) => candidate.id === releaseId);
  if (!release?.asset?.downloadUrl || !release.asset.name) {
    throw new Error('That release does not include a signed macOS ZIP bundle.');
  }
  const cacheRoot = updateCacheRoot();
  const downloadDirectory = path.join(cacheRoot, 'downloads');
  fs.mkdirSync(downloadDirectory, { recursive: true, mode: 0o700 });
  const temporaryArchive = path.join(downloadDirectory, `${crypto.randomUUID()}-${safeFileName(release.asset.name)}`);
  try {
    await downloadFile(release.asset.downloadUrl, temporaryArchive, {
      expectedBytes: release.asset.size,
      maximumBytes: maxUpdateArchiveBytes
    });
    const cachedBundle = await cacheReleaseArchive({
      archivePath: temporaryArchive,
      cacheRoot,
      release,
      verifyApp: verifyProductionReleaseApp
    });
    return { cachedBundle: publicCachedBundle(cachedBundle), catalog: await getReleaseCatalog() };
  } finally {
    await fs.promises.rm(temporaryArchive, { force: true });
  }
}

async function launchCachedRelease(request) {
	const entry = cacheEntryForKey(request?.key);
	await verifyProductionReleaseApp(entry.appPath);
	scheduleCachedReleaseHandoff('launch', entry);
	return {
		cachedBundle: publicCachedBundle(entry),
		message: `Closing this Thingtime instance and launching ${entry.version || entry.tag} as a standalone recovery bundle.`,
		status: 'relaunching'
	};
}

async function installCachedRelease(request) {
  const entry = cacheEntryForKey(request?.key);
  await verifyProductionReleaseApp(entry.appPath);
  if (separateApp) {
    // A separate app's Install updates itself; it never touches the stable app.
    const source = readBundleSource(entry.appPath);
    if (source.separateApps < 1) throw new Error('That version predates separate apps and would share the stable app\'s data. Choose a newer build.');
    scheduleCachedReleaseHandoff('install-separate', entry);
    return { cachedBundle: publicCachedBundle(entry), message: `Updating ${separateApp.name} to ${entry.version || entry.tag}. The stable Thingtime app is not affected.`, status: 'relaunching' };
  }
  // Refuse before quitting: the detached installer would refuse anyway.
  const source = readBundleSource(entry.appPath);
  const verdict = stableSourceVerdict(source, { notarized: true });
  if (!verdict.allowed) throw new Error(stableRefusal(source, verdict, 'Choose "Install as separate app" to run it beside the stable app.'));
  const installedApp = installedThingtimeApp();
  if (!fs.existsSync(installedApp)) throw new Error('The standard ~/Applications/Thingtime.app install is missing; launch the cached bundle instead.');
  await cacheInstalledBundle({
    cacheRoot: updateCacheRoot(),
    release: currentRecoveryRelease(),
    sourceApp: installedApp,
    verifyApp: verifyProductionReleaseApp
  });
	scheduleCachedReleaseHandoff('install', entry);
  return { cachedBundle: publicCachedBundle(entry), message: `Switching to ${entry.version || entry.tag} and keeping the current version as a recovery bundle.`, status: 'relaunching' };
}

function runSeparateAppScript(args) {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [path.join(__dirname, 'scripts', 'separate-app.mjs'), ...args, '--json'], {
			env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
			stdio: ['ignore', 'pipe', 'pipe']
		});
		let stdout = '';
		let stderr = '';
		child.stdout.on('data', (chunk) => { stdout += chunk; });
		child.stderr.on('data', (chunk) => { stderr += chunk; });
		child.on('error', reject);
		child.on('close', (status) => {
			if (status !== 0) return reject(new Error(stderr.trim().split('\n').pop() || 'The separate app action failed.'));
			try { resolve(JSON.parse(stdout.trim().split('\n').pop())); } catch { reject(new Error('The separate app action returned an unreadable result.')); }
		});
	});
}

function separateAppSlugRequest(request) {
	const slug = typeof request?.slug === 'string' ? request.slug : '';
	if (!/^[a-z0-9][a-z0-9-]{0,47}$/u.test(slug)) throw new Error('Choose a separate Thingtime app.');
	return slug;
}

async function installSeparateFromCache(request) {
	const entry = cacheEntryForKey(request?.key);
	await verifyProductionReleaseApp(entry.appPath);
	const name = typeof request?.name === 'string' && request.name.trim() ? request.name.trim().slice(0, 64) : null;
	if (separateApp && name === separateApp.slug) throw new Error('Use Install to update this separate app.');
	const record = await runSeparateAppScript(['install', ...(name ? ['--name', name] : []), entry.appPath]);
	await runSeparateAppScript(['launch', record.slug]);
	return { message: `${record.updated ? 'Updated' : 'Installed'} ${record.name} beside the stable app and opened it.`, separateApp: record, separateApps: await runSeparateAppScript(['list']) };
}

async function removeSeparateApp(request) {
	const slug = separateAppSlugRequest(request);
	if (separateApp?.slug === slug) throw new Error('Remove this separate app from the stable Thingtime app or another separate app.');
	const confirmation = await dialog.showMessageBox(mainWindow, {
		type: 'warning', buttons: ['Cancel', 'Remove app and its data'], defaultId: 0, cancelId: 0,
		message: `Remove Thingtime (${slug})?`,
		detail: 'This deletes the separate app, its profile and its local database. The stable Thingtime app and its data are not affected.'
	});
	if (confirmation.response !== 1) return { cancelled: true, separateApps: await runSeparateAppScript(['list']) };
	await runSeparateAppScript(['remove', slug]);
	return { cancelled: false, separateApps: await runSeparateAppScript(['list']) };
}

async function removeCachedRelease(request) {
  const key = typeof request?.key === 'string' ? request.key : '';
  removeCachedBundle({ cacheRoot: updateCacheRoot(), key });
  return getReleaseCatalog();
}

function revealUpdateCache() {
  const root = updateCacheRoot();
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  shell.showItemInFolder(root);
  return { cachePath: root };
}

async function downloadUpdateBundle() {
  const catalog = await getReleaseCatalog();
  // Updates for the stable app come only from main releases.
  const release = catalog.releases.find((candidate) => candidate.asset && !candidate.isCurrent && candidate.isMainRelease)
    || catalog.releases.find((candidate) => candidate.asset && candidate.isMainRelease);
  if (!release) throw new Error('No signed main-release macOS ZIP bundle is available in the GitHub release catalog.');
  const result = await cacheSelectedRelease({ releaseId: release.id });
  return {
    asset: release.asset,
    cachedBundle: result.cachedBundle,
    checkedAt: result.catalog.checkedAt,
    currentVersion: result.catalog.currentVersion,
    downloadedAt: new Date().toISOString(),
    latestVersion: release.version,
    message: `Verified and cached ${release.version || release.tag}. Choose Install to switch to it.`,
    releaseName: release.name,
    releaseUrl: release.releaseUrl,
    status: 'available',
    updateAvailable: !release.isCurrent
  };
}

function isAllowedContentUrl(targetUrl) {
  if (!targetUrl || targetUrl === 'about:blank') {
    return true;
  }

  try {
    const origin = new URL(targetUrl).origin;
    return origin === appOrigin;
  } catch {
    return false;
  }
}

function trustedAiBridgeOrigins() {
  const configured = String(process.env.THINGTIME_DESKTOP_AI_TRUSTED_ORIGINS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
	return new Set([appOrigin, ...configured].filter(Boolean));
}

function requireTrustedAiBridgeEvent(event) {
  const frameUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  let origin = '';
  try {
    origin = new URL(frameUrl).origin;
  } catch {
    throw new Error('AI desktop access requires a trusted Thingtime page.');
  }
  if (!trustedAiBridgeOrigins().has(origin)) {
    throw new Error('This page is not allowed to read AI desktop sources.');
  }
}

function requireMacNode(event) {
	requireTrustedAiBridgeEvent(event);
	if (isolatedMode) {
		throw new ThingtimeNodeBridgeError('dev_node_unavailable', 'Use the installed signed Thingtime app to test Thingtime Node.');
	}
	if (process.platform !== 'darwin') {
		throw new ThingtimeNodeBridgeError('unsupported_platform', 'Thingtime Node is currently available on macOS only.');
	}
}

function requireRendererMatchesConfiguredNode(event) {
	const frameUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
	let pageOrigin;
	try {
		pageOrigin = new URL(frameUrl).origin;
	} catch {
		throw new ThingtimeNodeBridgeError('endpoint_mismatch', 'Open a configured Thingtime page before pairing this Mac.');
	}
	if (!appOrigin || pageOrigin !== new URL(appOrigin).origin) {
		throw new ThingtimeNodeBridgeError(
			'endpoint_mismatch',
			'This request did not come from the bundled Thingtime interface. Reopen the installed Thingtime app, then pair again.'
		);
	}
}

async function confirmNodeChange({ title, message, detail, confirmLabel }) {
	const result = await dialog.showMessageBox(mainWindow || undefined, {
		type: 'question',
		title,
		message,
		detail,
		buttons: [confirmLabel, 'Cancel'],
		defaultId: 1,
		cancelId: 1,
		noLink: true
	});
	return result.response === 0;
}

async function nodeLocationRequest(event, request) {
    requireMacNode(event);
    requireRendererMatchesConfiguredNode(event);
    if (!request || !['status', 'set-enabled', 'request-permission', 'request-notification-permission', 'open-settings'].includes(request.action)
        || typeof request.deviceId !== 'string' || !/^[a-f0-9-]{36}$/i.test(request.deviceId)
        || typeof request.ownerId !== 'string' || !request.ownerId || request.ownerId.length > 512
        || (request.action === 'set-enabled' && typeof request.enabled !== 'boolean')) {
        throw new ThingtimeNodeBridgeError('invalid_request', 'Choose a paired device and supported location action.');
    }
    const apiOrigin = new URL(configuredNodeRegistration().apiBaseUrl).origin;
    const context = { window: mainWindow, appOrigin: new URL(appOrigin).origin, apiOrigin, ownerId: request.ownerId };
    const frame = event.senderFrame;
    await verifyLocationAccount(context, AbortSignal.timeout(20_000));
    if (event.senderFrame !== frame || frame.isDestroyed?.()) throw Error('The requesting account view changed.');
    const parameters = { deviceId: request.deviceId, ownerId: request.ownerId };
    if (request.action === 'set-enabled') parameters.enabled = request.enabled;
    return thingtimeNode.request(`location.${request.action}`, parameters,
        request.action === 'status' ? undefined : `location-${crypto.randomUUID()}`);
}

async function nodeGetStatus(event) {
	requireMacNode(event);
	return thingtimeNode.status();
}

function nodeProjectRegistryPath() {
	return path.join(app.getPath('userData'), 'thingtime-node', 'projects.json');
}

function configuredNodeRegistration() {
	if (!desktopSettings) throw new Error('Thingtime desktop settings are not ready.');
	return {
		...desktopSettings.nodeRegistration(),
		...(localRuntime?.runningEnabled && appOrigin ? { apiBaseUrl: appOrigin } : {}),
		projectRegistryPath: nodeProjectRegistryPath()
	};
}

let nodeStoppedForSession = false;

async function reconcileConfiguredNode({ startIfStopped } = {}) {
	if (isolatedMode) return null;
	if (process.platform !== 'darwin' || !desktopSettings) return null;
	if (!desktopActivities.nodeEnabled()) return thingtimeNode.status();
	if (endpointCompatibility && endpointCompatibility.status !== 'compatible') return thingtimeNode.status();
	await ensureLocalProjectRegistry(nodeProjectRegistryPath());
	const shouldStart = typeof startIfStopped === 'boolean' ? startIfStopped : desktopSettings.snapshot().autoStartNodeOnLaunch && !nodeStoppedForSession;
	return thingtimeNode.reconcileRegisteredService(configuredNodeRegistration(), { startIfStopped: shouldStart });
}

async function initializeDesktopSettings() {
 await desktopActivities.initialize();
 localRuntime = new LocalRuntime({
  userData: app.getPath('userData'), safeStorage, parallelDev: isolatedMode,
  defaultPorts: separateApp ? { apiPort: separateApp.apiPort, databasePort: separateApp.databasePort } : null,
  bundledMongodPath: path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'dist'), 'database', 'mongodb', 'bin', 'mongod'),
  createMongoClient: (uri, options) => {
   const driver = require(app.isPackaged ? path.join(process.resourcesPath, 'database', 'driver.cjs') : path.join(__dirname, 'dist', 'database', 'driver.cjs'));
   return new driver.MongoClient(uri, options);
  }
 });
 await localRuntime.initialize();
 localRuntimeInitialized = true;
 if (localRuntime.snapshot().enabled && !parallelDevMode) await passwordProvider.disconnect();
	desktopSettings = new DesktopSettingsStore({
		filePath: path.join(app.getPath('userData'), 'desktop-settings.json'),
		metadata: readWebBuildMetadata()
	});
	const settings = await desktopSettings.initialize();
 if (process.platform === 'darwin' && !isolatedMode && !desktopActivities.nodeEnabled()) await desktopActivities.controlNode(false);
	activeApiEndpoint = settings.selectedEndpoint.url;
 sessionAuthority = new SessionAuthority({ userData: app.getPath('userData'), isolated: isolatedMode });
 await sessionAuthority.initialize();
	setApiFallbackEndpoint(settings.selectedEndpoint.url);
	endpointCompatibility = { checkedAt: new Date().toISOString(), message: 'Checking computers API compatibility…', status: 'checking' };
	return desktopSettings.snapshot();
}

async function checkSelectedEndpointCompatibility({ syncNode = false } = {}) {
	const selected = effectiveDesktopSettings().selectedEndpoint;
	endpointCompatibility = { checkedAt: new Date().toISOString(), message: 'Checking computers API compatibility…', status: 'checking' };
	const compatibility = await checkEndpointCompatibility({
		endpointUrl: selected.url,
		origin: appOrigin,
		local: Boolean(localRuntime?.runningEnabled),
		userAgent: `Thingtime/${getCurrentAppVersion()}`
	});
	endpointCompatibility = compatibility;
	if (compatibility.status !== 'compatible' || !syncNode) return compatibility;
	try {
		await reconcileConfiguredNode();
		desktopSettingsLastError = null;
	} catch (error) {
		desktopSettingsLastError = error instanceof Error ? error.message : String(error);
		console.warn('Unable to reconcile Thingtime Node configuration', error);
	}
	return compatibility;
}

async function nodeControlService(event, request) {
	requireMacNode(event);
	return controlConfiguredNode(request?.action);
}

async function controlConfiguredNode(action) {
	if (isolatedMode) {
		throw new ThingtimeNodeBridgeError('dev_node_unavailable', 'Use the installed signed Thingtime app to control Thingtime Node.');
	}
	if (!['start', 'stop', 'restart'].includes(action)) throw new ThingtimeNodeBridgeError('invalid_request', 'Unsupported node control.');
	if (action !== 'stop') {
		if (!desktopActivities.nodeEnabled()) throw new Error('Enable Thingtime Node in Activity Manager before starting it.');
		const compatibility = await checkSelectedEndpointCompatibility();
		if (compatibility.status !== 'compatible') throw compatibilityError(compatibility);
		await ensureLocalProjectRegistry(nodeProjectRegistryPath());
	}
	const status = await thingtimeNode.controlService(action, configuredNodeRegistration());
	nodeStoppedForSession = action === 'stop';
	return status;
}

async function nodeRegisterService(event) {
	requireMacNode(event);
	if (!desktopActivities.nodeEnabled()) throw new Error('Enable Thingtime Node in Activity Manager before registering it.');
	const compatibility = await checkSelectedEndpointCompatibility();
	if (compatibility.status !== 'compatible') throw compatibilityError(compatibility);
	const confirmed = await confirmNodeChange({
		title: 'Start Thingtime Node at login?',
		message: 'Allow Thingtime to run its local node while you are signed in?',
		detail:
			'The node keeps device state and approved desktop-chat connectors available even when the Thingtime window is closed. You can turn it off again from Thingtime.',
		confirmLabel: 'Enable Node'
	});
	if (!confirmed) return thingtimeNode.status();
	const projectRegistryPath = nodeProjectRegistryPath();
	await ensureLocalProjectRegistry(projectRegistryPath);
	return thingtimeNode.registerService({ ...configuredNodeRegistration(), projectRegistryPath });
}

async function nodeAddProject(event) {
	requireMacNode(event);
	if (!desktopActivities.nodeEnabled()) throw new Error('Enable Thingtime Node in Activity Manager before adding a project.');
	const registration = await thingtimeNode.registrationStatus();
	if (!registration.registered) {
		throw new ThingtimeNodeBridgeError('node_not_registered', 'Start Thingtime Node before adding a local Codex project.');
	}
	const selection = await dialog.showOpenDialog(mainWindow || undefined, {
		title: 'Add a local Codex project to Thingtime Node',
		buttonLabel: 'Add Project',
		properties: ['openDirectory', 'createDirectory']
	});
	if (selection.canceled || selection.filePaths.length !== 1) return { cancelled: true };
	const projectRegistryPath = nodeProjectRegistryPath();
	const project = await registerLocalProject(projectRegistryPath, selection.filePaths[0]);
	const status = await thingtimeNode.registerService({ ...configuredNodeRegistration(), projectRegistryPath });
	return { cancelled: false, project, status };
}

async function nodeUnregisterService(event) {
	requireMacNode(event);
	const confirmed = await confirmNodeChange({
		title: 'Stop Thingtime Node?',
		message: 'Turn off the Thingtime login node on this Mac?',
		detail: 'Remote device state and desktop-chat connectors will be unavailable after the node stops.',
		confirmLabel: 'Turn Off Node'
	});
	return confirmed ? thingtimeNode.unregisterService() : thingtimeNode.status();
}

async function nodeBeginPairing(event) {
	requireMacNode(event);
	const challenge = await thingtimeNode.request('pairing.begin');
	return {
		code: challenge?.pairingID || null,
		expiresAt: challenge?.expiresAt || null,
		nonce: challenge?.nonce || null,
		publicKey: challenge?.publicKey || null,
		status: 'pairing'
	};
}

async function nodeCompletePairing(event, request) {
	requireMacNode(event);
	requireRendererMatchesConfiguredNode(event);
	const pairingSecret = typeof request?.pairingSecret === 'string' ? request.pairingSecret : '';
	const commandId = typeof request?.commandId === 'string' ? request.commandId : '';
	if (!pairingSecret || !commandId) {
		throw new ThingtimeNodeBridgeError('invalid_request', 'Pairing requires a secret and commandId.');
	}
	// The signed helper presents the authoritative local-presence confirmation.
	// Avoid stacking a second Electron dialog in front of it.
	await thingtimeNode.request('pairing.claim', { pairingSecret }, commandId);
	return thingtimeNode.status();
}

async function nodeResumePairing(event, request) {
	requireMacNode(event);
	requireRendererMatchesConfiguredNode(event);
	const commandId = typeof request?.commandId === 'string' ? request.commandId : '';
	if (!commandId) throw new ThingtimeNodeBridgeError('invalid_request', 'Resuming pairing requires a commandId.');
	await thingtimeNode.request('pairing.resume', {}, commandId);
	return thingtimeNode.status();
}

async function nodeUnpair(event, request) {
	requireMacNode(event);
	const commandId = typeof request?.commandId === 'string' ? request.commandId : '';
	if (!commandId) throw new ThingtimeNodeBridgeError('invalid_request', 'Unpairing requires a commandId.');
	await thingtimeNode.request('pairing.unpair', {}, commandId);
	return thingtimeNode.status();
}

async function nodeGetPermissions(event) {
	requireMacNode(event);
	return normalizePermissions(await thingtimeNode.request('permissions.preflight'));
}

const NODE_PERMISSION_SETTINGS = Object.freeze({
	accessibility: {
		label: 'Accessibility',
		url: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
	},
	'screen-recording': {
		label: 'Screen Recording',
		url: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
	}
});

let permissionRecoveryPending = false;
let permissionRecoveryAway = false;
let permissionRestartPrompt = false;
let appLocationsOperation = null;

function armPermissionRecovery() {
	permissionRecoveryPending = true;
	permissionRecoveryAway = !mainWindow?.isFocused();
}

async function offerPermissionRestart() {
	if (permissionRestartPrompt) return;
	permissionRecoveryPending = false;
	permissionRecoveryAway = false;
	permissionRestartPrompt = true;
	let restarting = false;
	try {
		const { response } = await dialog.showMessageBox(mainWindow || undefined, {
			type: 'info', title: 'Thingtime permission recovery',
			message: 'Restart Thingtime Node after changing permissions?',
			detail: 'If you removed and re-added Thingtime Node in System Settings, restart it to apply the change. macOS controls its own restart prompts and may not show one. Pairing and settings are kept. For other Thingtime apps, quit and reopen the app you changed.',
			buttons: ['Later', 'Restart Node Now'], defaultId: 0, cancelId: 0
		});
		if (response !== 1) return;
		restarting = true;
		await controlConfiguredNode('restart');
	} catch (error) {
		// Only a failed restart is worth reporting, and only the restart may claim
		// it failed. A prompt that never appeared changed nothing, and this runs
		// from the focus listener, so the report itself must not reject.
		if (!restarting) return;
		await dialog.showMessageBox(mainWindow || undefined, {
			type: 'error', title: 'Thingtime Node', message: 'The node could not restart.',
			detail: error instanceof Error ? error.message : 'Try Restart node in Desktop settings.'
		}).catch(() => {});
	} finally { permissionRestartPrompt = false; }
}

app.on('browser-window-blur', (_event, window) => {
	if (window === mainWindow && permissionRecoveryPending) permissionRecoveryAway = true;
});
app.on('browser-window-focus', (_event, window) => {
	if (window === mainWindow && permissionRecoveryPending && permissionRecoveryAway) void offerPermissionRestart();
});

async function openAppLocations(event) {
	requireMacNode(event);
	if (!app.isPackaged) throw new Error('Open App Locations is available in the installed Thingtime app.');
	if (appLocationsOperation) return appLocationsOperation;
	appLocationsOperation = (async () => {
		const paths = thingtimeNode.paths();
		await thingtimeNode.verify(paths);
		const result = await prepareAppLocations({
			root: path.join(app.getPath('userData'), 'App Locations'),
			outerApp: paths.outerApp, helperApp: paths.helperApp,
			applicationDirs: [path.join(app.getPath('home'), 'Applications'), '/Applications']
		});
		armPermissionRecovery();
		const error = await shell.openPath(result.directory);
		if (error) { permissionRecoveryPending = false; throw new Error(error); }
		return { opened: true, count: result.count };
	})().finally(() => { appLocationsOperation = null; });
	return appLocationsOperation;
}

async function nodeOpenPermissionSettings(event, request) {
	requireMacNode(event);
	const kind = typeof request?.kind === 'string' && Object.hasOwn(NODE_PERMISSION_SETTINGS, request.kind) ? request.kind : null;
	const permission = kind ? NODE_PERMISSION_SETTINGS[kind] : null;
	if (!permission) {
		throw new ThingtimeNodeBridgeError('invalid_request', 'Choose a supported Thingtime Node permission.');
	}
	await openAppLocations(event);
	const permissions = normalizePermissions(await thingtimeNode.request('permissions.request', { kind }, `permission-${crypto.randomUUID()}`));
	try { await shell.openExternal(permission.url); } catch (error) { permissionRecoveryPending = false; throw error; }
	return { kind, opened: true, permissions: permissions.permissions };
}

const localAIProxyOperations = new Set([
	'manifest', 'status', 'enable', 'disable', 'save', 'catalog', 'discover', 'activity', 'legacy', 'key', 'rotate-key', 'clear-activity'
]);

async function nodeLocalAIProxy(event, request) {
	requireMacNode(event);
	requireRendererMatchesConfiguredNode(event);
	const window = mainWindow;
	const frame = event.senderFrame;
	if (!window || event.sender !== window.webContents || frame !== window.webContents.mainFrame ||
		!localAIProxyOperations.has(request?.operation) || typeof request.ownerId !== 'string' || !request.ownerId ||
		!request.input || typeof request.input !== 'object' || Array.isArray(request.input)) {
		throw new Error('Open local AI endpoints in your Thingtime account settings.');
	}
	const apiOrigin = new URL(activeAccountEndpoint()).origin;
	const context = { window, appOrigin: new URL(appOrigin).origin, apiOrigin, ownerId: request.ownerId };
	const verify = async () => {
		await verifyLocationAccount(context, AbortSignal.timeout(20_000));
		if (mainWindow !== window || window.isDestroyed() || frame.isDestroyed?.() || window.webContents.mainFrame !== frame ||
			new URL(activeAccountEndpoint()).origin !== apiOrigin) throw new Error('The requesting account view changed.');
	};
	await verify();
	const confirmations = {
		enable: ['Start local AI endpoints?', 'Local API clients with this account’s API key can send prompts to the configured apps. This access stays active until you turn it off.', 'Enable'],
		disable: ['Stop local AI endpoints?', 'Local clients using your endpoints will lose access.', 'Disable'],
		legacy: ['Import Codex LLM Proxy profiles?', 'Imports model settings from this Mac into the current account. The existing proxy and its key stay in place.', 'Import profiles'],
		key: ['Copy your local AI API key?', 'Only share the key with a local client you want to give access to your models.', 'Copy key'],
		'rotate-key': ['Replace your local AI API key?', 'Clients using the previous API key will lose access.', 'Replace key'],
		'clear-activity': ['Clear saved local AI activity?', 'This permanently removes this account’s saved local proxy activity and usage on this Mac.', 'Clear activity']
	};
	const confirmation = confirmations[request.operation]
		?? (request.operation === 'save' ? ['Save local AI profiles?', 'Local API clients can send prompts to these profiles when local endpoints are enabled.', 'Save profiles'] : null);
	if (confirmation) {
		const [message, detail, confirmLabel] = confirmation;
		if (!await confirmNodeChange({ title: 'Local AI endpoints', message, detail, confirmLabel })) return { cancelled: true };
		await verify();
	}
	const result = await thingtimeNode.request('local-ai-proxy.manage', {
		origin: apiOrigin, ownerId: request.ownerId, operation: request.operation, input: request.input
	});
	await verify();
	if (request.operation === 'key') {
		if (typeof result?.key !== 'string' || !/^[a-f0-9]{64}$/u.test(result.key)) throw new Error('The local API key is unavailable.');
		clipboard.writeText(result.key);
		return { copied: true };
	}
	return result;
}

async function nodeConnectorCommand(event, request) {
	requireMacNode(event);
	return thingtimeNode.connector(request);
}

function describeDeviceAction(request) {
	switch (request.request.kind) {
		case 'system.volume.set': {
			const volume = request.request.parameters.volume;
			const label = typeof volume === 'number' && Number.isFinite(volume) ? `${Math.round(volume * 100)}%` : 'the requested level';
			return { message: `Set this Mac's output volume to ${label}?`, confirmLabel: 'Set Volume' };
		}
		case 'system.audio.mute.set':
			return { message: 'Change this Mac\'s audio mute state?', confirmLabel: 'Change Mute' };
		case 'system.audio.input.volume.set':
			return { message: 'Change this Mac\'s microphone input level?', confirmLabel: 'Set Microphone Level' };
		case 'system.audio.input.mute.set':
			return { message: 'Change this Mac\'s microphone mute state?', confirmLabel: 'Change Microphone Mute' };
		case 'system.audio.output.set':
			return { message: 'Switch this Mac\'s default audio output device?', confirmLabel: 'Switch Output' };
		case 'system.audio.input.set':
			return { message: 'Switch this Mac\'s default audio input device?', confirmLabel: 'Switch Input' };
		case 'system.audio.sound-effects-output.set':
			return { message: 'Switch this Mac\'s sound-effects output device?', confirmLabel: 'Switch Sound Effects' };
		case 'system.audio.sound-effects.volume.set':
			return { message: 'Change this Mac\'s alerts and sound-effects level?', confirmLabel: 'Set Alerts Level' };
		case 'system.audio.sound-effects.mute.set':
			return { message: 'Change this Mac\'s alerts and sound-effects mute state?', confirmLabel: 'Change Alerts Mute' };
		case 'system.wifi.connect':
			return { message: 'Connect this Mac to the requested available Wi-Fi network using only an existing local credential?', confirmLabel: 'Connect Wi-Fi' };
		case 'system.wifi.disconnect':
			return { message: 'Disconnect this Mac from Wi-Fi? This may end the current remote session.', confirmLabel: 'Disconnect Wi-Fi' };
		case 'system.wifi.power.set':
			return { message: 'Change this Mac\'s Wi-Fi power state? This may end the current remote session.', confirmLabel: 'Change Wi-Fi Power' };
		case 'system.lock':
			return { message: 'Lock this Mac now?', confirmLabel: 'Lock Mac' };
		case 'system.sleep':
			return { message: 'Put this Mac to sleep now? It will need to wake locally before it can reconnect.', confirmLabel: 'Sleep Mac' };
		case 'application.activate':
			return { message: 'Bring the requested application to the front?', confirmLabel: 'Activate App' };
		case 'application.launch':
			return { message: 'Launch the requested application on this Mac?', confirmLabel: 'Launch App' };
		case 'application.force-quit':
			return { message: 'Force quit the requested application? Unsaved work in that app may be lost.', confirmLabel: 'Force Quit App' };
		case 'application.hide-others':
			return { message: 'Hide every other running application on this Mac?', confirmLabel: 'Hide Other Apps' };
		default:
			return { message: 'Run this approved device action?', confirmLabel: 'Run Action' };
	}
}

async function nodeDeviceCommand(event, value) {
	requireMacNode(event);
	const request = validateDeviceRequest(value);
	if (request.action !== 'execute' || request.request.kind === 'telemetry.refresh') {
		return thingtimeNode.device(request);
	}
	const description = describeDeviceAction(request);
	const confirmed = await confirmNodeChange({
		title: 'Approve Thingtime device action',
		message: description.message,
		detail: 'Thingtime Node will also refuse this action if the Mac user session is locked.',
		confirmLabel: description.confirmLabel
	});
	if (!confirmed) {
		throw new ThingtimeNodeBridgeError('approval_required', 'The device action was not approved.');
	}
	return thingtimeNode.device(request, { userApproved: true });
}

function aiConnectorPath() {
	return app.isPackaged ? path.join(process.resourcesPath, 'ai', 'ai-connectors.mjs') : path.join(__dirname, 'dist', 'ai', 'ai-connectors.mjs');
}

function loadAiConnectors() {
  if (!aiConnectorsPromise) aiConnectorsPromise = import(pathToFileURL(aiConnectorPath()).href);
  return aiConnectorsPromise;
}

function aiSyncSession(request) {
  const syncId = typeof request?.syncId === 'string' ? request.syncId : '';
  const session = syncId ? aiSyncSessions.get(syncId) : null;
  if (!session) throw new Error('That AI sync session expired. Start it again.');
  if (Date.now() - session.touchedAt > 30 * 60 * 1000) {
    aiSyncSessions.delete(syncId);
    throw new Error('That AI sync session expired. Start it again.');
  }
  session.touchedAt = Date.now();
  return { syncId, session };
}

async function discoverAiSources(event) {
  requireTrustedAiBridgeEvent(event);
  const connectors = await loadAiConnectors();
  return connectors.discoverDesktopSources();
}

async function beginAiSync(event, request) {
  requireTrustedAiBridgeEvent(event);
  const sourceId = ['chatgpt', 'claude', 'claude-thingtime'].includes(request?.sourceId) ? request.sourceId : null;
  const mode = request?.mode === 'local' || request?.mode === 'export' ? request.mode : null;
  if (!sourceId || !mode) throw new Error('Choose a valid AI desktop source and sync mode.');
  let archivePath = null;
  if (mode === 'export') {
    const selection = await dialog.showOpenDialog(mainWindow || undefined, {
      title: `Choose the official ${sourceId === 'chatgpt' ? 'ChatGPT' : 'Claude'} export`,
      properties: ['openFile'],
      filters: [
        { name: 'Provider export', extensions: ['zip', 'json'] },
        { name: 'All files', extensions: ['*'] }
      ]
    });
    if (selection.canceled || !selection.filePaths[0]) return { cancelled: true };
    archivePath = selection.filePaths[0];
  }
  const connectors = await loadAiConnectors();
  const prepared = await connectors.prepareDesktopSync({ sourceId, mode, archivePath });
  const syncId = crypto.randomUUID();
  aiSyncSessions.set(syncId, { prepared, cursor: 0, touchedAt: Date.now() });
  while (aiSyncSessions.size > 4) aiSyncSessions.delete(aiSyncSessions.keys().next().value);
  return { syncId, totals: prepared.totals };
}

async function readAiSyncBatch(event, request) {
  requireTrustedAiBridgeEvent(event);
  const { syncId, session } = aiSyncSession(request);
  const connectors = await loadAiConnectors();
  const batch = connectors.nextDesktopSyncBatch(session.prepared, session.cursor);
  session.cursor = batch.nextCursor;
  const { nextCursor: _nextCursor, ...publicBatch } = batch;
  return { syncId, ...publicBatch };
}

async function cancelAiSync(event, request) {
  requireTrustedAiBridgeEvent(event);
  const syncId = typeof request?.syncId === 'string' ? request.syncId : '';
  if (syncId) aiSyncSessions.delete(syncId);
  return { ok: true };
}

function requireDesktopSettings() {
	if (!desktopSettings) throw new Error('Thingtime desktop settings are not ready.');
	return desktopSettings;
}

async function switchDesktopEndpoint(endpointId, options) {
 return authorityTransition.run(() => switchDesktopEndpointGuarded(endpointId, options));
}
async function switchDesktopEndpointGuarded(endpointId, { confirm = true } = {}) {
 if (localRuntime?.runningEnabled) throw new Error('Turn off the local API in desktop settings and restart before selecting a remote API.');
	const settings = requireDesktopSettings();
	const before = settings.snapshot();
	const target = before.endpointProfiles.find((entry) => entry.id === String(endpointId || ''));
	if (!target) throw new Error('Choose a known Thingtime API endpoint.');
	if (target.id === before.selectedEndpointId) {
		setApiFallbackEndpoint(target.url);
		const compatibility = await checkSelectedEndpointCompatibility({ syncNode: true });
		if (compatibility.status !== 'compatible') throw compatibilityError(compatibility);
		if (mainWindow && appOrigin) await loadBundledRenderer();
		return getDesktopInfo();
	}
	const directCompatibility = await probeEndpointCapabilities(target.url, { userAgent: `Thingtime/${getCurrentAppVersion()}` });
	if (directCompatibility.status !== 'compatible') throw compatibilityError(directCompatibility);
	if (confirm) {
		const approved = await confirmNodeChange({
			title: 'Switch Thingtime API endpoint?',
			message: `Use ${target.label} for this Thingtime app and Mac node?`,
			detail: `${target.url}\n\nThe bundled Thingtime interface stays on this Mac. Its account data and Thingtime Node will use this API endpoint. Thingtime restarts to isolate this endpoint’s cookies and storage. Pairing and sessions are kept separately for each endpoint.`,
			confirmLabel: 'Switch and Restart'
		});
		if (!approved) return getDesktopInfo();
	}
 // Keep the running server pinned to its old endpoint until it exits.
 // Changing global proxy state in-place could redirect queued old-account
 // requests into the new API even after stopping the renderer.
 await passwordProvider.disconnect();
 await settings.selectEndpoint(target.id);
 mainWindow?.webContents.stop();
 desktopSpeech.stop(); desktopMail.stop();
 await restartDesktopRuntime();
 return getDesktopInfo();
}

async function desktopSelectEndpoint(event, request) {
	requireTrustedAiBridgeEvent(event);
	return switchDesktopEndpoint(request?.endpointId);
}

async function desktopCheckEndpointCompatibility(event) {
	requireTrustedAiBridgeEvent(event);
	await checkSelectedEndpointCompatibility({ syncNode: true });
	return getDesktopInfo();
}

async function desktopAddEndpoint(event, request) {
	requireTrustedAiBridgeEvent(event);
	await requireDesktopSettings().addEndpoint({ label: request?.label, url: request?.url });
	createApplicationMenu();
	return effectiveDesktopSettings();
}

async function desktopRemoveEndpoint(event, request) {
	requireTrustedAiBridgeEvent(event);
	await requireDesktopSettings().removeEndpoint(request?.endpointId);
	createApplicationMenu();
	return effectiveDesktopSettings();
}

async function selectMenuBarIcon(iconId, customIconPath) {
	const settings = requireDesktopSettings();
	const previous = settings.snapshot().selectedMenuBarIconId;
	try {
		const snapshot = await settings.selectMenuBarIcon(iconId, customIconPath);
		await reconcileConfiguredNode();
		desktopSettingsLastError = null;
		return snapshot;
	} catch (error) {
		await settings.selectMenuBarIcon(previous);
		throw error;
	}
}

async function desktopSelectMenuBarIcon(event, request) {
	requireTrustedAiBridgeEvent(event);
	return selectMenuBarIcon(request?.iconId);
}

async function desktopSetNodeAutoStart(event, request) {
	requireTrustedAiBridgeEvent(event);
	const settings = requireDesktopSettings();
	if (request?.enabled && !desktopActivities.nodeEnabled()) throw new Error('Enable Thingtime Node in Activity Manager before enabling automatic launch.');
	const previous = settings.snapshot().autoStartNodeOnLaunch;
	const snapshot = await settings.setAutoStartNodeOnLaunch(request?.enabled);
	if (!snapshot.autoStartNodeOnLaunch) return snapshot;
	try {
		await reconcileConfiguredNode({ startIfStopped: true });
		desktopSettingsLastError = null;
		return settings.snapshot();
	} catch (error) {
		await settings.setAutoStartNodeOnLaunch(previous);
		desktopSettingsLastError = error instanceof Error ? error.message : String(error);
		throw error;
	}
}

async function desktopUploadMenuBarIcon(event) {
	requireTrustedAiBridgeEvent(event);
	const selection = await dialog.showOpenDialog(mainWindow || undefined, {
		title: 'Choose a Thingtime Node menu bar icon',
		buttonLabel: 'Use Icon',
		properties: ['openFile'],
		filters: [
			{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'tiff', 'gif'] },
			{ name: 'All files', extensions: ['*'] }
		]
	});
	if (selection.canceled || selection.filePaths.length !== 1) return { cancelled: true };
	const sourcePath = selection.filePaths[0];
	const sourceStat = await fs.promises.lstat(sourcePath);
	if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || sourceStat.size > 10 * 1024 * 1024) {
		throw new Error('Choose a regular image no larger than 10 MB.');
	}
	const image = nativeImage.createFromPath(sourcePath);
	if (image.isEmpty()) throw new Error('That file is not a readable image.');
	const dimensions = image.getSize();
	const scale = Math.min(1, 256 / Math.max(dimensions.width, dimensions.height));
	const normalized =
		scale < 1
			? image.resize({
					width: Math.max(1, Math.round(dimensions.width * scale)),
					height: Math.max(1, Math.round(dimensions.height * scale)),
					quality: 'best'
			  })
			: image;
	const png = normalized.toPNG();
	if (!png.length || png.length > 4 * 1024 * 1024) throw new Error('The normalized icon is too large.');
	const directory = path.join(app.getPath('userData'), 'thingtime-node');
	const targetPath = path.join(directory, 'menu-bar-custom.png');
	const temporaryPath = `${targetPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
	await fs.promises.mkdir(directory, { mode: 0o700, recursive: true });
	try {
		await fs.promises.writeFile(temporaryPath, png, { flag: 'wx', mode: 0o600 });
		await fs.promises.rename(temporaryPath, targetPath);
		await fs.promises.chmod(targetPath, 0o600);
	} finally {
		await fs.promises.rm(temporaryPath, { force: true });
	}
	return { cancelled: false, settings: await selectMenuBarIcon('custom', targetPath) };
}

async function relaunchDesktopProcess() {
 return queueDesktopRelaunch({ app, authorityTransition, parallelDevMode, process, observe: ({ stage }) => reportBundleLifecycle(stage) });
}
async function restartDesktopRuntime({ assertRestart = () => {} } = {}) {
 assertRestart();
 mainWindow?.webContents.stop();
 reportBundleLifecycle('password-disconnect-start');
 await passwordProvider.disconnect();
 reportBundleLifecycle('password-disconnect-end');
 assertRestart();
 await relaunchDesktopProcess();
}
function effectiveDesktopSettings() {
 const settings = desktopSettings?.snapshot();
 if (!settings || !localRuntime?.runningEnabled || !appOrigin) return settings || null;
 const local = { id: 'local-runtime', label: 'Local API on this computer', source: 'built-in', url: appOrigin + '/' };
 return { ...settings, endpointProfiles: [local, ...settings.endpointProfiles], selectedEndpoint: local, selectedEndpointId: local.id };
}
function requireLocalRuntimeSender(event) {
 if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame || new URL(event.senderFrame.url).origin !== appOrigin) throw new Error('Open local runtime settings in the bundled Thingtime interface.');
}
async function configureLocalRuntime(event, request) {
 invalidateBundleActivation();
 return authorityTransition.run(() => configureLocalRuntimeGuarded(event, request));
}
async function configureLocalRuntimeGuarded(event, request) {
 requireLocalRuntimeSender(event);
 closeIncomingShares();
 await localRuntime.configure(request, () => passwordProvider.disconnect());
 return getDesktopInfo();
}
async function changeDesktopSession(event, request, legacy) {
 invalidateBundleActivation();
 return authorityTransition.run(() => changeDesktopSessionGuarded(event, request, legacy));
}
async function changeDesktopSessionGuarded(event, request, legacy) {
 requireLocalRuntimeSender(event);
 const frame = event.senderFrame;
 const apiOrigin = remoteOrigin(request?.apiOrigin);
 const previousContent = legacy ? contentOrigin(request?.contentOrigin) : null;
 const validateAuthority = () => {
  requireLocalRuntimeSender(event);
  if (event.senderFrame !== frame || isolatedMode || desktopServicesClosing || localRuntime?.runningEnabled || localRuntime?.state.enabled ||
   new URL(activeApiEndpoint).origin !== apiOrigin || new URL(requireDesktopSettings().snapshot().selectedEndpoint.url).origin !== apiOrigin)
   throw new Error('Choose the original remote API and keep this settings page open before recovering its workspace.');
 };
 validateAuthority();
  const result = await dialog.showMessageBox(mainWindow, {
   type: 'warning', buttons: ['Cancel', legacy ? 'Restore previous workspace' : 'Use current workspace'], defaultId: 0, cancelId: 0,
   title: 'Choose workspace storage',
   message: legacy ? `Restore the previous workspace for ${apiOrigin}?` : `Return to the current workspace for ${apiOrigin}?`,
   detail: legacy ? `Only continue if ${previousContent} was the previous app address for this exact account API. Its cookies, local storage and IndexedDB will be reused in place. The newer workspace remains separate. Other historical app addresses are not merged. Thingtime will restart.` : 'The newer endpoint-specific workspace will be reopened. The previous workspace remains preserved and associated with this API. Thingtime will restart.'
  });
  if (result.response !== 1) return getDesktopInfo();
  const beforeCommit = async () => { validateAuthority(); await passwordProvider.disconnect(); validateAuthority(); };
  if (legacy) await sessionAuthority.recover({ apiOrigin, contentOrigin: previousContent }, beforeCommit);
  else await sessionAuthority.useCurrent(apiOrigin, beforeCommit);
  authorityTransition.retainUntilRestart();
  // Respond before the renderer is torn down; do not clear either session store.
  setTimeout(() => { void restartDesktopRuntime().catch(showLoadUrlError); }, 150);
  return getDesktopInfo();
}
async function chooseLocalMongod(event) {
 requireLocalRuntimeSender(event);
 const selection = await dialog.showOpenDialog(mainWindow, { title: 'Choose MongoDB Server (mongod)', properties: ['openFile'] });
 if (!selection.canceled && selection.filePaths[0]) await localRuntime.chooseMongod(selection.filePaths[0]);
 return getDesktopInfo();
}
function getDesktopInfo() {
  const buildMetadata = readWebBuildMetadata();
  return {
    nativeFeatures: bundleActivationManifest(appOrigin),
    appVersion: getCurrentAppVersion(),
    webBundle: { source: selectedWebBundle?.source || 'bundled', releaseId: selectedWebBundle?.releaseId || null,
      update: webBundleUpdates?.snapshot() || { status: 'unconfigured' }, activation: bundleActivationDiagnostics() },
    buildIdentity: {
      gitBranch: typeof buildMetadata.gitBranch === 'string' ? buildMetadata.gitBranch : null,
      gitCommit: typeof buildMetadata.gitCommit === 'string' && /^[0-9a-f]{7,40}$/u.test(buildMetadata.gitCommit)
        ? buildMetadata.gitCommit
        : null
    },
    contentOrigin: activeContentOrigin || appOrigin,
    apiOrigin: parallelDevMode && process.env.THINGTIME_DESKTOP_DEV_TEST_ORIGIN ? appOrigin : activeAccountEndpoint(),
    currentUrl: mainWindow?.webContents.getURL() || appOrigin,
		desktopSettings: effectiveDesktopSettings(),
		localRuntime: localRuntime?.snapshot() || null,
    sessionStorage: sessionAuthority?.snapshot(activeAccountEndpoint(), Boolean(localRuntime?.runningEnabled || localRuntime?.state.enabled)) || null,
		desktopSettingsLastError,
		endpointCompatibility,
    isPackaged: app.isPackaged,
    origin: appOrigin,
    separateApp: separateApp ? { name: separateApp.name, slug: separateApp.slug } : null,
    platform: process.platform,
    sessionHash: getSessionHash(),
    titlebar:
      process.platform === 'darwin'
        ? {
            enabled: true,
            style: 'hidden',
            ...macTitlebar
          }
        : {
            enabled: false,
            height: 0,
            leftInset: 0,
            navStart: 34,
            style: 'default',
            trafficLightPosition: null
          },
    updateFeedUrl
  };
}

async function loadBundledRenderer() {
  if (!mainWindow) {
    throw new Error('Thingtime desktop window is not ready yet.');
  }
	if (!appOrigin) throw new Error('The bundled Thingtime interface is not ready yet.');
	activeContentOrigin = new URL(appOrigin).origin;
	await mainWindow.loadURL(appOrigin);

  return getDesktopInfo();
}

async function selectAndLoadDesktopUrl(rawUrl) {
 if (localRuntime?.runningEnabled) throw new Error('Turn off the local API in desktop settings and restart before selecting a remote API.');
	const targetUrl = normalizeDesktopUrl(rawUrl);
	const settings = requireDesktopSettings();
	let snapshot = settings.snapshot();
	let target = snapshot.endpointProfiles.find((entry) => entry.url === targetUrl);
	if (!target) {
		const parsed = new URL(targetUrl);
		const label = parsed.protocol === 'http:' ? `Local development · ${parsed.host}` : parsed.host;
		snapshot = await settings.addEndpoint({ label, url: targetUrl });
		target = snapshot.endpointProfiles.find((entry) => entry.url === targetUrl);
	}
	if (!target) throw new Error('Thingtime could not save that API endpoint.');
	if (target.id !== snapshot.selectedEndpointId) return switchDesktopEndpoint(target.id);
	setApiFallbackEndpoint(target.url);
	return loadBundledRenderer();
}

function showLoadUrlError(error) {
  dialog.showErrorBox('Thingtime URL failed', error instanceof Error ? error.message : String(error));
}

function createApplicationMenu() {
	const endpointSettings = effectiveDesktopSettings();
	const stagedUpdate = appAutoUpdater.snapshot();
  const template = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              ...(stagedUpdate.enabled && stagedUpdate.staged
                ? [{ label: `Restart to Update (${stagedUpdate.staged.version})`, click: restartToUpdate }]
                : []),
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ]
      : []),
    { label: 'File', submenu: incomingShareRecoveryMenu() },
    {
      label: 'Thingtime',
      submenu: [
        {
					label: 'API Endpoint',
					submenu: (endpointSettings?.endpointProfiles || []).map((endpoint) => ({
						label: endpoint.label,
						type: 'radio',
						checked: endpoint.id === endpointSettings?.selectedEndpointId,
						enabled: !localRuntime?.runningEnabled,
						click: () => switchDesktopEndpoint(endpoint.id).catch(showLoadUrlError)
					}))
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' }
      ]
    },
    { role: 'editMenu' },
    windowZoomMenu(() => mainWindow),
    { role: 'windowMenu' }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function activeAccountEndpoint() {
 return localRuntime?.runningEnabled ? appOrigin : activeApiEndpoint;
}
function rendererPartition() {
 const target = activeAccountEndpoint();
 return sessionAuthority.partition(target, { local: Boolean(localRuntime?.runningEnabled), databaseIdentity: localRuntime?.runningEnabled ? localRuntime.runningDatabaseIdentity : '' });
}
function incomingShareRecoveryMenu() {
 let rows;
 try { rows = pendingShareStore.list(new URL(activeAccountEndpoint()).origin); }
 catch { return [{ label: 'Resume shared content (recovery unavailable)', enabled: false }]; }
 if (!rows.length) return [{ label: 'Resume shared content', enabled: false }];
 return [{ label: 'Resume shared content', click: () => receiveIncomingShare('thingtime-share://incoming/' + rows[0].id) },
  { label: 'Saved shares', submenu: rows.map(row => ({ label: new Date(row.createdAt).toLocaleString() + ' · ' + row.id.slice(0, 8),
   click: () => receiveIncomingShare('thingtime-share://incoming/' + row.id) })) }];
}
function closeIncomingShares(onlyBound = false) {
 for (const state of incomingShareWindows.values()) { if (onlyBound && !state.session.accountId) continue; state.session.close(); state.upload.invalidate(); if (!state.window.isDestroyed()) state.window.destroy(); }
 if (!onlyBound) incomingShareWindows.clear();
}
function receiveIncomingShare(raw) {
 const id = incomingShareId(raw); if (!id || process.platform !== 'darwin' || separateApp || (parallelDevMode && process.env.THINGTIME_SHARE_TEST_MODE !== '1')) return;
 if (!incomingSharesReady) { pendingIncomingShares.add(id); return; }
 try { openIncomingShare(id); } catch { dialog.showErrorBox('Thingtime share unavailable', 'The signed sharing helper could not open this saved share. Your shared content remains on this Mac. Reinstall the current Thingtime app and retry sharing.'); }
}
function openIncomingShare(id) {
 const existing = incomingShareWindows.get(id);
 if (existing && !existing.window.isDestroyed()) { existing.window.show(); existing.window.focus(); return; }
 if (!mainWindow || mainWindow.isDestroyed()) createWindow();
 const endpoint = new URL(activeAccountEndpoint()).origin;
 pendingShareStore.add(id, endpoint);
 createApplicationMenu();
 // A later incoming share stays in recovery while the current composer retains
 // its edits. Never stack composers or discard an unfinished draft.
 const currentShare = [...incomingShareWindows.values()].find(state => !state.window.isDestroyed());
 if (currentShare) { currentShare.window.show(); currentShare.window.focus(); return; }
 const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, 'dist', 'native');
 const executable = path.join(resources, 'ThingtimeShareBridge');
 const settings = JSON.parse(fs.readFileSync(path.join(resources, 'thingtime-share.json'), 'utf8'));
 if (typeof settings.appGroup !== 'string' || !/^[A-Za-z0-9.-]+$/.test(settings.appGroup)) throw Error('Sharing configuration unavailable.');
 let testRoot;
 if (parallelDevMode) {
  if (process.env.THINGTIME_SHARE_TEST_MODE !== '1' || settings.testing !== true || settings.appGroup !== 'group.com.thingtime.share-test.mac-share-extension' || typeof settings.testRoot !== 'string' || !path.isAbsolute(settings.testRoot)) throw Error('An isolated synthetic share fixture is required.');
  const profile = fs.realpathSync(app.getPath('userData')), root = fs.lstatSync(settings.testRoot);
  testRoot = fs.realpathSync(settings.testRoot);
  if (root.isSymbolicLink() || !root.isDirectory() || root.uid !== process.getuid() || (root.mode & 0o077) !== 0 ||
      testRoot !== settings.testRoot || !testRoot.startsWith(profile + path.sep)) throw Error('Share fixtures must stay inside this private development profile.');
 } else if (settings.testing === true || settings.testRoot !== undefined) throw Error('Synthetic sharing is unavailable in the installed app.');
 fs.accessSync(executable, fs.constants.X_OK);
 const origin = appOrigin;
 // macOS sheets hide their traffic-light close control. A titled child window
 // keeps dismissal available and leaves the main window usable while composing.
 const window = new BrowserWindow({ parent: mainWindow, modal: false, width: 740, height: 840, minWidth: 360, minHeight: 480,
  show: false, title: 'Share to Thingtime', backgroundColor: '#ffffff',
  webPreferences: { partition: rendererPartition(), contextIsolation: true, nodeIntegration: false, sandbox: true,
   preload: path.join(__dirname, 'preload.cjs'), additionalArguments: ['--thingtime-incoming-share'] } });
 const native = new NativeShareProcess({ executable, appGroup: settings.appGroup, requestId: id, origin, endpoint, testRoot });
 const shareSession = new IncomingShareSession({ requestId: id, window, origin, endpoint,
  context: () => ({ origin: appOrigin, endpoint: new URL(activeAccountEndpoint()).origin }), verifyAccount: verifyLocationAccount, native });
 const upload = new DesktopAttachmentUpload({ context: () => ({ enabled: !desktopServicesClosing, window, appOrigin: origin, apiOrigin: endpoint }) });
 const state = { window, session: shareSession, upload }; incomingShareWindows.set(id, state);
 window.on('closed', () => { shareSession.close(); upload.invalidate(); incomingShareWindows.delete(id); });
 window.webContents.on('before-input-event', (event, input) => {
  if (input.type === 'keyDown' && input.meta && !input.control && !input.alt && !input.shift && input.key.toLowerCase() === 'w') {
   event.preventDefault(); window.close();
  }
 });
 window.webContents.on('render-process-gone', () => { shareSession.close(); upload.invalidate(); });
 window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
 window.webContents.on('will-navigate', (event, rawUrl) => {
  const url = new URL(rawUrl);
  if (url.origin !== origin || !['/share', '/login', '/register', '/forgot-password'].includes(url.pathname)) event.preventDefault();
 });
 ensureWindowVisible(window);
 void loadWindow(window, origin + '/share?requestId=' + id, { isClosing: () => desktopServicesClosing || window.isDestroyed(),
  onError: () => { dialog.showErrorBox('Thingtime share unavailable', 'The share dialog could not load. Your content remains saved on this Mac.'); } });
}
app.on('open-url', (event, url) => {
  if (incomingShareId(url)) {
    event.preventDefault();
    receiveIncomingShare(url);
  } else if (url === 'thingtime-desktop://browser-return' || url === 'thingtime-desktop://browser-return/') {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  }
});
app.on('before-quit', closeIncomingShares);

function createWindow() {
  if (desktopWindowPresentationBlocked()) return;
	if (!appOrigin) throw new Error('The bundled Thingtime interface is not ready yet.');
	activeContentOrigin = new URL(appOrigin).origin;

  const macWindowChrome =
    process.platform === 'darwin'
      ? {
          titleBarStyle: 'hidden',
          trafficLightPosition: macTitlebar.trafficLightPosition
        }
      : {};

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 920,
    minHeight: 640,
    backgroundColor: '#ffffff',
    show: false,
    title: 'Thingtime',
    ...macWindowChrome,
    webPreferences: {
      partition: rendererPartition(),
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      additionalArguments: [`--thingtime-bundle-activation=${BUNDLE_ACTIVATION_FEATURE.version}`]
    }
  });


  bundleActivationContext = { window: mainWindow };
  bundleAutomaticUpdates = null; bundleRendererReady = false; bundleRendererRequests.clear();
  mainWindow.on('focus', noteBundleUserActivity);
  mainWindow.on('blur', noteBundleUserActivity);
  mainWindow.webContents.on('before-input-event', noteBundleUserActivity);
  mainWindow.on('close', event => {
    if (automaticBundleClosing && !bundleActivationEligible(true)) event.preventDefault();
  });
  const updateSession = mainWindow.webContents.session;
  updateSession.webRequest.onBeforeRequest((details, callback) => {
    if (mainWindow) { bundleRendererRequests.add(details.id); invalidateBundleActivation('host-network'); }
    callback({});
  });
  const requestFinished = details => {
    if (bundleRendererRequests.delete(details.id)) invalidateBundleActivation('host-network');
  };
  updateSession.webRequest.onCompleted(requestFinished);
  updateSession.webRequest.onErrorOccurred(requestFinished);
  attachWindowZoom(mainWindow);
  mainWindow.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) { invalidateDesktopProviderAuthority(); syncWindowLease.invalidate(); desktopSpeech.stop(); desktopFolderSync.invalidate(); desktopFileExport.invalidate(); desktopAttachmentUpload.invalidate(); }
  });
  watchWebBundleNavigation(mainWindow.webContents);
  mainWindow.webContents.on('render-process-gone', () => { invalidateDesktopProviderAuthority(); syncWindowLease.invalidate(); desktopSpeech.stop(); desktopFolderSync.invalidate(); desktopFileExport.invalidate(); desktopAttachmentUpload.invalidate(); });
  const folderCookies = mainWindow.webContents.session.cookies;
  const folderAccountChanged = (_event, cookie) => {
    if (cookie.name === 'tt_auth' || cookie.name === 'tt_accounts' || cookie.name === 'tt_mongo') invalidateDesktopProviderAuthority();
    if (cookie.name === 'tt_auth' || cookie.name === 'tt_accounts' || cookie.name === 'tt_mongo') { closeIncomingShares(true); desktopFolderSync.invalidate(); desktopFileExport.invalidate(); desktopAttachmentUpload.invalidate(); }
  };
  folderCookies.on('changed', folderAccountChanged);
  mainWindow.on('closed', () => {
    invalidateDesktopProviderAuthority(); syncWindowLease.invalidate(); desktopSpeech.stop(); desktopFolderSync.invalidate(); desktopFileExport.invalidate(); desktopAttachmentUpload.invalidate(); folderCookies.removeListener('changed', folderAccountChanged);
    mainWindow = null;
  });
  const syncWindow = mainWindow;
  mainWindow.on('close', (event) => syncWindowLease.close(event, syncWindow));

  ensureWindowVisible(mainWindow);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedContentUrl(url)) {
      mainWindow.loadURL(url);
      return { action: 'deny' };
    }

    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAllowedContentUrl(url)) {
      return;
    }

    event.preventDefault();
    shell.openExternal(url);
  });

	void loadWindow(mainWindow, appOrigin, {
		isClosing: () => desktopServicesClosing || desktopServicesClosed,
		onError(error) {
			desktopSettingsLastError = error instanceof Error ? error.message : String(error);
			if (webBundleLaunch?.selection?.source === 'trial') {
				void webBundleLaunch.fail(error).then(recovering => {
					if (!recovering && !webBundleLaunch.failure && !desktopServicesClosing && !desktopServicesClosed) showLoadUrlError(error);
				}).catch(showLoadUrlError);
				return;
			}
			showLoadUrlError(error);
		}
	});
}

handleDesktopOperation('thingtime-desktop:file-export', (event, request) => desktopFileExport.request(event, request));
handleDesktopOperation('thingtime-desktop:attachment-upload', (event, request) => desktopAttachmentUpload.request(event, request));
handleDesktopOperation('thingtime-desktop:folder-sync', (event, request) => desktopFolderSync.request(event, request));
handleDesktopOperation('thingtime-desktop:folder-sync-active', (event, request) => syncWindowLease.set(event, request));

handleDesktopOperation('thingtime-desktop:speech-start', (event, request) => {
	requireSpeechSender(event, mainWindow, appOrigin);
	if (process.platform !== 'darwin') throw new Error('Native speech is available on macOS only.');
	const frame = event.senderFrame;
	return desktopSpeech.start(request, payload => {
		try { frame.send('thingtime-desktop:speech-event', payload); } catch { desktopSpeech.stop(request.sessionId); }
	});
});
handleDesktopOperation('thingtime-desktop:agent-browsers', async (event, request) => {
	requireSpeechSender(event, mainWindow, appOrigin);
	if (process.platform !== 'darwin') throw new Error('The agent browser manager currently requires macOS.');
	const frame = event.senderFrame;
	const controller = await agentBrowsers();
	// Recheck after async initialization so a replaced page cannot inherit the
	// previous document's native request.
	requireSpeechSender(event, mainWindow, appOrigin);
	if (event.senderFrame !== frame || desktopServicesClosing) throw new Error('The desktop document changed or is closing.');
	return controller.request(request);
});
handleDesktopOperation('thingtime-desktop:speech-stop', (event, request) => {
	requireSpeechSender(event, mainWindow, appOrigin);
	if (typeof request?.sessionId !== 'string') throw new Error('Invalid speech session.');
	return desktopSpeech.stop(request.sessionId);
});

const passwordProvider = require('./lib/password-provider.cjs').createPasswordProvider({ app, root: __dirname, origin: () => appOrigin, endpoint: activeAccountEndpoint,
  safeStorage, dialog, BrowserWindow, ipcMain, window: () => mainWindow,
  unavailable: separateApp ? 'System AutoFill runs only in the stable Thingtime app. Separate apps do not include the AutoFill helper.' : null,
  context: () => ({ origin: appOrigin, endpoint: activeAccountEndpoint(), session: mainWindow?.webContents?.session }) });
handleDesktopOperation('thingtime-desktop:password-provider', (event, request) => passwordProvider(event, request));

handleDesktopOperation('thingtime-desktop:mail-sync', (event, request) => desktopMail.sync(event, request));
handleDesktopOperation('thingtime-desktop:mail-cancel', (event, request) => desktopMail.cancel(event, request));
handleDesktopOperation('thingtime-desktop:get-info', () => getDesktopInfo());
handleDesktopOperation('thingtime-desktop:get-node-panel-preference', (event, request) => {
	requireTrustedAiBridgeEvent(event);
	const store = requireDesktopSettings();
	return store.enqueue(() => store.nodePanelPreference(request?.accountId));
});
handleDesktopOperation('thingtime-desktop:set-node-panel-preference', (event, request) => {
	requireTrustedAiBridgeEvent(event);
	return requireDesktopSettings().setNodePanelPreference(request);
});
handleDesktopOperation('thingtime-desktop:get-settings', (event) => {
	requireTrustedAiBridgeEvent(event);
	return requireDesktopSettings().snapshot();
});
handleDesktopOperation('thingtime-desktop:add-endpoint', (event, request) => desktopAddEndpoint(event, request));
handleDesktopOperation('thingtime-desktop:remove-endpoint', (event, request) => desktopRemoveEndpoint(event, request));
handleDesktopOperation('thingtime-desktop:configure-local-runtime', configureLocalRuntime);
handleDesktopOperation('thingtime-desktop:recover-session', (event, request) => changeDesktopSession(event, request, true));
handleDesktopOperation('thingtime-desktop:use-current-session', (event, request) => changeDesktopSession(event, request, false));
handleDesktopOperation('thingtime-desktop:choose-local-mongod', chooseLocalMongod);
handleDesktopOperation('thingtime-desktop:restart-runtime', async (event) => { requireLocalRuntimeSender(event); await restartDesktopRuntime(); });
handleDesktopOperation('thingtime-desktop:select-endpoint', (event, request) => desktopSelectEndpoint(event, request));
handleDesktopOperation('thingtime-desktop:check-endpoint-compatibility', (event) => desktopCheckEndpointCompatibility(event));
handleDesktopOperation('thingtime-desktop:select-menu-bar-icon', (event, request) => desktopSelectMenuBarIcon(event, request));
handleDesktopOperation('thingtime-desktop:upload-menu-bar-icon', (event) => desktopUploadMenuBarIcon(event));
handleDesktopOperation('thingtime-desktop:set-node-auto-start', (event, request) => desktopSetNodeAutoStart(event, request));
handleDesktopOperation('thingtime-desktop:load-url', (event, url) => {
	requireTrustedAiBridgeEvent(event);
	return selectAndLoadDesktopUrl(url);
});
handleDesktopOperation('thingtime-desktop:check-for-updates', (event) => {
  requireTrustedAiBridgeEvent(event);
  return checkForUpdates();
});
handleDesktopOperation('thingtime-desktop:download-update-bundle', (event) => {
  requireTrustedAiBridgeEvent(event);
  return downloadUpdateBundle();
});
handleDesktopOperation('thingtime-desktop:list-update-catalog', (event) => {
  requireTrustedAiBridgeEvent(event);
  return getReleaseCatalog();
});
handleDesktopOperation('thingtime-desktop:cache-release-bundle', (event, request) => {
  requireTrustedAiBridgeEvent(event);
  return cacheSelectedRelease(request);
});
handleDesktopOperation('thingtime-desktop:install-cached-release', (event, request) => {
  requireTrustedAiBridgeEvent(event);
  return installCachedRelease(request);
});
handleDesktopOperation('thingtime-desktop:launch-cached-release', (event, request) => {
  requireTrustedAiBridgeEvent(event);
  return launchCachedRelease(request);
});
handleDesktopOperation('thingtime-desktop:remove-cached-release', (event, request) => {
  requireTrustedAiBridgeEvent(event);
  return removeCachedRelease(request);
});
handleDesktopOperation('thingtime-desktop:reveal-update-cache', (event) => {
  requireTrustedAiBridgeEvent(event);
  return revealUpdateCache();
});
handleDesktopOperation('thingtime-desktop:ai-discover', (event) => discoverAiSources(event));
handleDesktopOperation('thingtime-desktop:ai-begin-sync', (event, request) => beginAiSync(event, request));
handleDesktopOperation('thingtime-desktop:ai-read-batch', (event, request) => readAiSyncBatch(event, request));
handleDesktopOperation('thingtime-desktop:ai-cancel-sync', (event, request) => cancelAiSync(event, request));
handleDesktopOperation('thingtime-desktop:open-app-locations', (event) => openAppLocations(event));
handleDesktopOperation('thingtime-desktop:permission-restart', (event) => { requireMacNode(event); return offerPermissionRestart(); });
handleDesktopOperation('thingtime-desktop:activity', (event, request) => {
 requireSpeechSender(event, mainWindow, appOrigin);
 requireRendererMatchesConfiguredNode(event);
 return desktopActivities.request(request);
});
handleDesktopOperation('thingtime-desktop:node-control', (event, request) => nodeControlService(event, request));

handleDesktopOperation('thingtime-desktop:bundle-update-policy', (event, request) => {
 assertBundleActivationSender(event, mainWindow, appOrigin);
 if (!request || Object.keys(request).length !== 1 || typeof request.enabled !== 'boolean') throw Error('Invalid update preference');
 const changed = bundleAutomaticUpdates !== request.enabled;
 bundleAutomaticUpdates = request.enabled;
 if (!request.enabled) { invalidateBundleActivation('host-preference'); webBundleUpdates?.cancel(); }
 if (changed && request.enabled) startBundleUpdateCheck();
 return true;
});
handleDesktopOperation('thingtime-desktop:bundle-activation-checkpoint', (event, request) => {
 assertBundleActivationSender(event, mainWindow, appOrigin);
 return acceptBundleActivationCheckpoint({ request, pending: bundleActivationRequest, window: mainWindow,
  record: value => { bundleLastCheckpoint = value; }, cancel: invalidateBundleActivation });
});
handleDesktopOperation('thingtime-desktop:renderer-ready', async (event) => {
  requireLocalRuntimeSender(event);
  if (desktopServicesClosing || desktopServicesClosed) return false;
  const confirmed = await webBundleLaunch?.rendererReady() || false;
  bundleRendererReady = true;
  if (!desktopServicesClosing && !desktopServicesClosed) startBundleUpdateCheck();
  return confirmed;
});
handleDesktopOperation('thingtime-desktop:node-location', (event, request) => nodeLocationRequest(event, request));
handleDesktopOperation('thingtime-desktop:node-status', (event) => nodeGetStatus(event));
handleDesktopOperation('thingtime-desktop:node-register-service', (event) => nodeRegisterService(event));
handleDesktopOperation('thingtime-desktop:node-unregister-service', (event) => nodeUnregisterService(event));
handleDesktopOperation('thingtime-desktop:node-begin-pairing', (event) => nodeBeginPairing(event));
handleDesktopOperation('thingtime-desktop:node-complete-pairing', (event, request) => nodeCompletePairing(event, request));
handleDesktopOperation('thingtime-desktop:node-resume-pairing', (event, request) => nodeResumePairing(event, request));
handleDesktopOperation('thingtime-desktop:node-unpair', (event, request) => nodeUnpair(event, request));
handleDesktopOperation('thingtime-desktop:node-permissions', (event) => nodeGetPermissions(event));
handleDesktopOperation('thingtime-desktop:node-open-permission-settings', (event, request) => nodeOpenPermissionSettings(event, request));
handleDesktopOperation('thingtime-desktop:node-add-project', (event) => nodeAddProject(event));
handleDesktopOperation('thingtime-desktop:node-connector', (event, request) => nodeConnectorCommand(event, request));
handleDesktopOperation('thingtime-desktop:node-device', (event, request) => nodeDeviceCommand(event, request));

const singleInstanceLock = app.requestSingleInstanceLock();

if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', presentMainWindow);

	app
		.whenReady()
		.then(async () => {
   await initializeDesktopSettings();
   await initializeWebBundleLaunch();
   await startNitroServer();
   // Each API/database has its own persisted cookie/storage partition. Clear
   // only HTTP cache so new bundles cannot revive stale root-data responses.
   const partition = rendererPartition();
   await (partition ? session.fromPartition(partition) : session.defaultSession).clearCache();
			createWindow();
      await passwordProvider.start()?.catch(() => { console.warn('The native password bridge could not start.'); });
      createApplicationMenu();
      powerMonitor.on('shutdown', () => { systemShuttingDown = true; });
      appAutoUpdater.start();
      incomingSharesReady = true;
      for (const argument of process.argv) if (incomingShareId(argument)) pendingIncomingShares.add(incomingShareId(argument));
      for (const id of pendingIncomingShares) receiveIncomingShare('thingtime-share://incoming/' + id);
      pendingIncomingShares.clear();
      if (!(parallelDevMode && process.env.THINGTIME_DESKTOP_DEV_TEST_ORIGIN)) void checkSelectedEndpointCompatibility({ syncNode: true }).catch((error) => {
        desktopSettingsLastError = error instanceof Error ? error.message : String(error);
        console.warn('Unable to check Thingtime API endpoint compatibility', error);
      });
    })
    .catch(async (error) => {
      if (await webBundleLaunch?.fail(error).catch(() => false)) return;
      dialog.showErrorBox('Thingtime failed to start', error instanceof Error ? error.message : String(error));
      app.quit();
    });
}

app.on('activate', presentMainWindow);

app.on('window-all-closed', () => {
  if (automaticBundleClosing) return;
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
