const { contextBridge, ipcRenderer } = require('electron');

if (process.argv?.includes('--thingtime-native-password-approval')) {
	contextBridge.exposeInMainWorld('thingtimeDesktop', {
		passwordApprovalReady: ownerId => ipcRenderer.invoke('thingtime-desktop:password-approval-ready', ownerId),
		passwordApprovalRespond: response => ipcRenderer.invoke('thingtime-desktop:password-approval-respond', response),
	});
} else contextBridge.exposeInMainWorld('thingtimeDesktop', {
	activityVersion: '1.0.0',
	activityRequest: (request) => ipcRenderer.invoke('thingtime-desktop:activity', request),
	fileHistoryVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	fileHistoryRequest: (request) => ipcRenderer.invoke('thingtime-desktop:file-history', request),
	timelineSourcesVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	timelineSourcesRequest: (request) => ipcRenderer.invoke('thingtime-desktop:timeline-sources', request),
	passwordsVersion: process.platform === 'darwin' ? '1.2.0' : ['linux', 'win32'].includes(process.platform) ? '1.3.0' : undefined,
	passwordsMode: process.platform === 'darwin' ? 'system' : ['linux', 'win32'].includes(process.platform) ? 'scopedDesktop' : undefined,
	passwordProvider: (request) => ipcRenderer.invoke('thingtime-desktop:password-provider', request),
	fileExportVersion: process.platform === 'darwin' ? '1.1.0' : undefined,
	fileExportRequest: (request) => ipcRenderer.invoke('thingtime-desktop:file-export', request),
	attachmentUploadVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	attachmentUploadRequest: (request) => {
		if (request?.action === 'chunk' && (!(request.bytes instanceof Uint8Array) || request.bytes.length > 256 * 1024))
			throw Error('Invalid upload chunk.');
		return ipcRenderer.invoke('thingtime-desktop:attachment-upload', request);
	},
	folderSyncRequest: (request) => ipcRenderer.invoke('thingtime-desktop:folder-sync', request),
	folderSyncTaskVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	setFolderSyncActive: (request) => ipcRenderer.invoke('thingtime-desktop:folder-sync-active', request),
	agentBrowserVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	agentBrowsers: request => ipcRenderer.invoke('thingtime-desktop:agent-browsers', request),
	mailSyncVersion: '1.0.0',
	syncMail: (request) => ipcRenderer.invoke('thingtime-desktop:mail-sync', request),
	cancelMailSync: (request) => ipcRenderer.invoke('thingtime-desktop:mail-cancel', request),
	speechRecognitionVersion: process.platform === 'darwin' ? '1.1.0' : undefined,
	startSpeechRecognition: (request) => ipcRenderer.invoke('thingtime-desktop:speech-start', request),
	stopSpeechRecognition: (request) => ipcRenderer.invoke('thingtime-desktop:speech-stop', request),
	onSpeechRecognition: (callback) => {
		const listener = (_event, payload) => callback(payload);
		ipcRenderer.on('thingtime-desktop:speech-event', listener);
		return () => ipcRenderer.removeListener('thingtime-desktop:speech-event', listener);
	},
	discoverAiSources: () => ipcRenderer.invoke('thingtime-desktop:ai-discover'),
	beginAiSync: (request) => ipcRenderer.invoke('thingtime-desktop:ai-begin-sync', request),
	readAiSyncBatch: (request) => ipcRenderer.invoke('thingtime-desktop:ai-read-batch', request),
	cancelAiSync: (request) => ipcRenderer.invoke('thingtime-desktop:ai-cancel-sync', request),
	checkForUpdates: () => ipcRenderer.invoke('thingtime-desktop:check-for-updates'),
	downloadUpdateBundle: () => ipcRenderer.invoke('thingtime-desktop:download-update-bundle'),
	listUpdateCatalog: () => ipcRenderer.invoke('thingtime-desktop:list-update-catalog'),
	cacheReleaseBundle: (request) => ipcRenderer.invoke('thingtime-desktop:cache-release-bundle', request),
	installCachedRelease: (request) => ipcRenderer.invoke('thingtime-desktop:install-cached-release', request),
	launchCachedRelease: (request) => ipcRenderer.invoke('thingtime-desktop:launch-cached-release', request),
	removeCachedRelease: (request) => ipcRenderer.invoke('thingtime-desktop:remove-cached-release', request),
	revealUpdateCache: () => ipcRenderer.invoke('thingtime-desktop:reveal-update-cache'),
	// 1.0.0: list, install (from a cached release), launch and remove separate apps.
	separateAppsVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	listSeparateApps: () => ipcRenderer.invoke('thingtime-desktop:list-separate-apps'),
	installSeparateApp: (request) => ipcRenderer.invoke('thingtime-desktop:install-separate-app', request),
	launchSeparateApp: (request) => ipcRenderer.invoke('thingtime-desktop:launch-separate-app', request),
	removeSeparateApp: (request) => ipcRenderer.invoke('thingtime-desktop:remove-separate-app', request),
	getInfo: () => ipcRenderer.invoke('thingtime-desktop:get-info'),
	rendererReady: () => ipcRenderer.invoke('thingtime-desktop:renderer-ready'),
 bundleActivationVersion: process.argv.find(value => value.startsWith('--thingtime-bundle-activation='))?.split('=')[1],
 setBundleUpdatePolicy: request => ipcRenderer.invoke('thingtime-desktop:bundle-update-policy', request),
 bundleActivationCheckpoint: request => ipcRenderer.invoke('thingtime-desktop:bundle-activation-checkpoint', request),
 onBundleActivation: callback => {
  const listener = (_event, message) => callback(message);
  ipcRenderer.on('thingtime-desktop:bundle-activation', listener);
  return () => ipcRenderer.removeListener('thingtime-desktop:bundle-activation', listener);
 },
	getNodePanelPreference: (request) => ipcRenderer.invoke('thingtime-desktop:get-node-panel-preference', request),
	setNodePanelPreference: (request) => ipcRenderer.invoke('thingtime-desktop:set-node-panel-preference', request),
	configureLocalRuntime: (request) => ipcRenderer.invoke('thingtime-desktop:configure-local-runtime', request),
	chooseLocalMongod: () => ipcRenderer.invoke('thingtime-desktop:choose-local-mongod'),
	restartRuntime: () => ipcRenderer.invoke('thingtime-desktop:restart-runtime'),
	recoverDesktopSession: request => ipcRenderer.invoke('thingtime-desktop:recover-session', request),
	useCurrentDesktopSession: request => ipcRenderer.invoke('thingtime-desktop:use-current-session', request),
	getDesktopSettings: () => ipcRenderer.invoke('thingtime-desktop:get-settings'),
	addEndpoint: (request) => ipcRenderer.invoke('thingtime-desktop:add-endpoint', request),
	removeEndpoint: (request) => ipcRenderer.invoke('thingtime-desktop:remove-endpoint', request),
	selectEndpoint: (request) => ipcRenderer.invoke('thingtime-desktop:select-endpoint', request),
	checkEndpointCompatibility: () => ipcRenderer.invoke('thingtime-desktop:check-endpoint-compatibility'),
	selectMenuBarIcon: (request) => ipcRenderer.invoke('thingtime-desktop:select-menu-bar-icon', request),
	uploadMenuBarIcon: () => ipcRenderer.invoke('thingtime-desktop:upload-menu-bar-icon'),
	setNodeAutoStart: (request) => ipcRenderer.invoke('thingtime-desktop:set-node-auto-start', request),
	setAppAutoUpdate: (request) => ipcRenderer.invoke('thingtime-desktop:set-app-auto-update', request),
	setWebAutoUpdate: (request) => ipcRenderer.invoke('thingtime-desktop:set-web-auto-update', request),
	restartToUpdate: () => ipcRenderer.invoke('thingtime-desktop:restart-to-update'),
	loadUrl: (url) => ipcRenderer.invoke('thingtime-desktop:load-url', url),
	openAppLocations: () => ipcRenderer.invoke('thingtime-desktop:open-app-locations'),
	restartAfterPermissions: () => ipcRenderer.invoke('thingtime-desktop:permission-restart'),
	nodeControl: (request) => ipcRenderer.invoke('thingtime-desktop:node-control', request),
	deviceLocationVersion: process.platform === 'darwin' ? '1.0.0' : undefined,
	deviceLocationRequest: (request) => ipcRenderer.invoke('thingtime-desktop:node-location', request),
	nodeGetStatus: () => ipcRenderer.invoke('thingtime-desktop:node-status'),
	nodeRegisterService: () => ipcRenderer.invoke('thingtime-desktop:node-register-service'),
	nodeUnregisterService: () => ipcRenderer.invoke('thingtime-desktop:node-unregister-service'),
	nodeBeginPairing: () => ipcRenderer.invoke('thingtime-desktop:node-begin-pairing'),
	nodeCompletePairing: (request) => ipcRenderer.invoke('thingtime-desktop:node-complete-pairing', request),
	nodeResumePairing: (request) => ipcRenderer.invoke('thingtime-desktop:node-resume-pairing', request),
	nodeUnpair: (request) => ipcRenderer.invoke('thingtime-desktop:node-unpair', request),
	nodeGetPermissions: () => ipcRenderer.invoke('thingtime-desktop:node-permissions'),
	nodeOpenPermissionSettings: (request) => ipcRenderer.invoke('thingtime-desktop:node-open-permission-settings', request),
	nodeAddProject: () => ipcRenderer.invoke('thingtime-desktop:node-add-project'),
	localAIProxy: (request) => ipcRenderer.invoke('thingtime-desktop:local-ai-proxy', request),
	nodeConnector: (request) => ipcRenderer.invoke('thingtime-desktop:node-connector', request),
	nodeDevice: (request) => ipcRenderer.invoke('thingtime-desktop:node-device', request),
	platform: process.platform,
	versions: {
		chrome: process.versions.chrome,
		electron: process.versions.electron
	}
});

if (process.argv?.includes('--thingtime-incoming-share')) contextBridge.exposeInMainWorld('thingtimeShare', Object.freeze({
 version: '1.0.0', request: body => ipcRenderer.invoke('thingtime-desktop:incoming-share', body)
}));
