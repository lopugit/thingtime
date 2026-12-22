export type ThingtimeDesktopEndpointProfile = {
	id: string;
	label: string;
	url: string;
	source: 'built-in' | 'build' | 'custom';
};

export type ThingtimeDesktopMenuBarIcon = {
	id: string;
	label: string;
	custom?: boolean;
};

export type ThingtimeDesktopSettings = {
	autoStartNodeOnLaunch: boolean;
	/** Missing on desktop builds that predate automatic app updates. */
	autoUpdateApp?: boolean;
	autoUpdateWeb?: boolean;
	customMenuBarIconConfigured: boolean;
	endpointProfiles: ThingtimeDesktopEndpointProfile[];
	menuBarIcons: ThingtimeDesktopMenuBarIcon[];
	selectedEndpoint: ThingtimeDesktopEndpointProfile;
	selectedEndpointId: string;
	selectedMenuBarIconId: string;
};

export type ThingtimeDesktopEndpointCompatibility = {
	checkedAt?: string;
	message?: string;
	status: 'checking' | 'compatible' | 'incompatible' | 'unreachable';
};

export type ThingtimeLocalRuntime = {
	enabled: boolean;
	active: boolean;
	restartRequired: boolean;
	databaseMode: 'managed' | 'external';
	apiPort: number;
	databasePort: number;
	mongodPath: string | null;
	bundledMongoSelected?: boolean;
	bundledMongoSupported?: boolean;
	externalDatabaseConfigured: boolean;
	encryptionAvailable: boolean;
	origin: string;
	error: string | null;
	downloadUrl: string;
};

export type DesktopBundleCheckpointReason = 'renderer-ready' | 'renderer-disposed' | 'renderer-focused' | 'renderer-recent-activity' |
 'renderer-unhealthy' | 'identity-pending' | 'router-unready' | 'unknown-draft' | 'dirty-control' | 'host-unsupported' | 'checkpoint-invalidated' |
 'cancel-input' | 'cancel-focus' | 'cancel-pagehide' | 'cancel-router' | 'cancel-identity' | 'cancel-safety' | 'cancel-dom' | 'cancel-dispose' |
 'persistence-missing' | 'persistence-unready' | 'work-unready' | 'participant-unavailable' | 'preference-disabled' | 'preference-unavailable' | 'readiness-unavailable' | 'participant-changed' |
 'participant-checkpoint' | 'persistence-checkpoint' | 'certificate-invalid' | 'certificate-ready';
export type ThingtimeDesktopBundleActivationDiagnostics = {
 format: 1;
 eligible: boolean;
 blockers: readonly string[];
 gates: Readonly<Record<string, boolean>>;
 counts: Readonly<Record<string, number | null>>;
 idle: Readonly<{ reserved: boolean; reservation: 'absent' | 'idle' | 'busy' | 'unavailable' | 'error';
  http: 'idle' | 'busy' | 'unavailable' | 'error'; chatgpt: 'idle' | 'busy' | 'unavailable' | 'error'; runtime: 'idle' | 'busy' | 'unavailable' | 'error' }>;
 /** Optional checkpoint attribution requires native.web-bundle-activation >=1.3.0. */
 checkpoint?: Readonly<{ ready: boolean | null; reason: DesktopBundleCheckpointReason | null }> | null;
 cancellation?: 'host-changed' | 'host-input' | 'host-authority' | 'host-network' | 'host-work' | 'host-preference' | 'renderer-refused' | null;
};

export type ThingtimeDesktopInfo = {
 nativeFeatures?: { origin: string; features: Record<string, { version: string; methods: readonly string[] }> };
	webBundle?: { source: 'bundled' | 'retained' | 'trial'; releaseId: string | null;
  /** Requires native.web-bundle-activation >=1.2.0 on this loaded origin. */
  activation?: ThingtimeDesktopBundleActivationDiagnostics };
 sessionStorage?: {
  mode: 'partitioned' | 'legacy';
  legacyApiOrigin: string | null;
  legacyContentOrigin: string | null;
  recoveryAvailable: boolean;
  restartRequired?: boolean;
 };
	localRuntime?: ThingtimeLocalRuntime | null;
	appVersion?: string;
	buildIdentity?: { gitBranch?: string | null; gitCommit?: string | null };
	contentOrigin?: string | null;
	apiOrigin?: string | null;
	currentUrl?: string | null;
	desktopSettings?: ThingtimeDesktopSettings | null;
	desktopSettingsLastError?: string | null;
	endpointCompatibility?: ThingtimeDesktopEndpointCompatibility | null;
	isPackaged?: boolean;
	origin?: string | null;
	platform?: string;
	/** Set when this app is a separate install beside the stable Thingtime app. */
	separateApp?: { name: string; slug: string } | null;
	sessionHash?: string;
	titlebar?: {
		enabled?: boolean;
		height?: number;
		leftInset?: number;
		navStart?: number;
		style?: string;
		trafficLightPosition?: { x?: number; y?: number } | null;
	};
	updateFeedUrl?: string | null;
};

export type ThingtimeDesktopUpdateAsset = {
	contentType?: string | null;
	downloadUrl?: string | null;
	label?: string | null;
	name?: string | null;
	size?: number | null;
};

export type ThingtimeDesktopUpdateInfo = {
	asset?: ThingtimeDesktopUpdateAsset | null;
	cachedBundle?: ThingtimeDesktopCachedBundle | null;
	checkedAt?: string;
	currentVersion?: string;
	downloadedAt?: string;
	downloadPath?: string;
	feedUrl?: string | null;
	latestVersion?: string | null;
	message?: string;
	releaseName?: string | null;
	releaseUrl?: string | null;
	status?: 'available' | 'error' | 'unavailable' | 'up-to-date';
	updateAvailable?: boolean;
};

export type ThingtimeDesktopRelease = {
	asset?: ThingtimeDesktopUpdateAsset | null;
	branch?: string | null;
	commit?: string | null;
	id: string;
	isCurrent?: boolean;
	isPrerelease?: boolean;
	/** Only main releases may replace the stable app. */
	isMainRelease?: boolean;
	name?: string | null;
	publishedAt?: string | null;
	pullRequestNumber?: number | null;
	releaseUrl?: string | null;
	tag?: string | null;
	version?: string | null;
};

export type ThingtimeDesktopCachedBundle = {
	assetName?: string | null;
	branch?: string | null;
	cachedAt?: string | null;
	cacheState?: 'ready';
	commit?: string | null;
	/** Install over the stable app is allowed only for notarized main releases. */
	isMainRelease?: boolean;
	key: string;
	name?: string | null;
	pullRequestNumber?: number | null;
	releaseUrl?: string | null;
	/** The build's main process honours separate-app isolation. */
	separateAppSupported?: boolean;
	tag?: string | null;
	version?: string | null;
};

export type ThingtimeDesktopSeparateApp = {
	app: string;
	appExists: boolean;
	bundleIdentifier: string;
	installedAt?: string | null;
	name: string;
	ports: { rendererPort: number; apiPort: number; databasePort: number };
	running: boolean;
	signing: string;
	slug: string;
	source?: { branch?: string | null; commit?: string | null; releaseVersion?: string | null } | null;
};

export type ThingtimeDesktopReleaseCatalog = {
	cachedBundles: ThingtimeDesktopCachedBundle[];
	catalogError?: string | null;
	checkedAt?: string;
	currentVersion?: string;
	feedUrl?: string | null;
	releases: ThingtimeDesktopRelease[];
	truncated?: boolean;
};

export type ThingtimeAiDesktopSource = {
	sourceId: 'chatgpt' | 'claude' | 'claude-thingtime';
	provider: 'chatgpt' | 'claude';
	label: string;
	description: string;
	installed: boolean;
	localAvailable: boolean;
	exportSupported: boolean;
	localDetail?: string | null;
};

export type ThingtimeAiSyncBatch = {
	syncId: string;
	source: {
		provider: 'chatgpt' | 'claude';
		sourceId: string;
		label: string;
		connector: string;
		mode: 'local' | 'export';
	};
	groups: Array<{ id: string; name: string; kind: 'workspace' | 'project' | 'group' }>;
	conversations: Array<{
		id: string;
		title: string;
		groupId: string | null;
		createdAt: string | null;
		updatedAt: string | null;
	}>;
	messages: Array<{
		id: string;
		conversationId: string;
		role: 'user' | 'assistant' | 'system' | 'unknown';
		authorName: string | null;
		text: string;
		createdAt: string | null;
	}>;
	final: boolean;
	totals: { groups: number; conversations: number; messages: number };
	progress: { completed: number; total: number };
};

export type ThingtimeNodeServiceStatus = 'absent' | 'needs-approval' | 'starting' | 'running' | 'degraded' | 'stopped' | 'version-mismatch';
export type ThingtimeNodePairingStatus = 'unpaired' | 'pairing' | 'paired' | 'revoked';
export type ThingtimeNodeTransportStatus = 'unknown' | 'offline' | 'connecting' | 'online' | 'backoff';
export type ThingtimeNodePermissionStatus = 'not-determined' | 'denied' | 'restricted' | 'authorized';

export type ThingtimeNodeStatus = {
	deviceId?: string | null;
	deviceIds?: string[];
	pairedAccountCount?: number;
	serviceStatus: ThingtimeNodeServiceStatus;
	pairingStatus: ThingtimeNodePairingStatus;
	recoverablePairing?: boolean;
	transportStatus: ThingtimeNodeTransportStatus;
	version?: string | null;
	lastSeenAt?: string | null;
	lastError?: { code: string; message?: string | null; at?: string | null } | null;
	capabilities?: string[];
	connector?: { state: string; detail?: string | null; processIdentifier?: number | null };
	journalEntryCount?: number;
	loginItem?: { label: string; registered: boolean; state: string };
	permissions?: ThingtimeNodePermission[];
	rawStatus?: Record<string, unknown>;
};

export type ThingtimeNodePermission = {
	kind: string;
	status: ThingtimeNodePermissionStatus;
	updatedAt?: string | null;
};

export type ThingtimeNodePermissions = {
	permissions: ThingtimeNodePermission[];
};

export type ThingtimeNodeProjectReference = {
	projectId: string;
	projectLabel: string;
};

export type ThingtimeNodePairingChallenge = {
	code?: string | null;
	expiresAt?: string | null;
	nonce?: string | null;
	publicKey?: string | null;
	status?: ThingtimeNodePairingStatus;
};

export type ThingtimeNodeConnectorRequest =
	| { action: 'start' | 'stop'; commandId: string }
	| {
			action: 'send';
			commandId: string;
			operation:
				| 'connector/list'
				| 'connector/start'
				| 'connector/stop'
				| 'session/list'
				| 'session/read'
				| 'session/create'
				| 'session/send'
				| 'session/interrupt'
				| 'approval/respond';
			payload?: Record<string, unknown>;
	  };

export type ThingtimeNodeDeviceRequest =
	| { action: 'snapshot' | 'battery' | 'permissions' }
	| {
			action: 'evaluate' | 'execute';
			commandId?: string;
			request: {
				kind:
					| 'telemetry.refresh'
					| 'system.volume.set'
					| 'system.audio.mute.set'
					| 'system.audio.output.set'
					| 'system.audio.input.set'
					| 'system.audio.sound-effects-output.set'
					| 'system.brightness.set'
					| 'application.activate'
					| 'application.launch'
					| 'application.quit'
					| 'application.force-quit'
					| 'application.hide'
					| 'application.unhide'
					| 'application.hide-others'
					| 'system.lock'
					| 'system.sleep'
					| 'system.wifi.connect'
					| 'system.wifi.disconnect'
					| 'system.wifi.power.set';
				parameters?: Record<string, unknown>;
			};
	  };

export type DesktopSpeechEvent = {
	sessionId: string;
	type: 'ready' | 'partial' | 'final' | 'error' | 'end';
	text?: string;
	error?: string;
};

export type ThingtimeNativeActivity = {
 id: string; label: string; kind: string; scope: 'desktop' | 'native-node';
 enabled: boolean; running: boolean | null; controllable: boolean; description: string;
};
export type ThingtimeNativeActivitySnapshot = {
 version: '1.0.0'; collectedAt: string; activities: ThingtimeNativeActivity[];
 metrics: { scope: 'electron-processes'; processCount: number; cpuPercent: number | null; rssBytes: number | null };
 limitations: string[];
};
export type ThingtimeNativeActivityRequest = { version: '1.0.0'; action: 'list' } |
 { version: '1.0.0'; action: 'set-enabled'; id: string; enabled: boolean };

export type DesktopAttachmentUploadRequest = { version: '1.0.0'; requestId: string } & (
	| { action: 'open'; origin: string; ownerId: string; uploadId: string; partNumber: number; length: number; checksum: string }
	| { action: 'chunk'; offset: number; bytes: Uint8Array }
	| { action: 'finish' | 'cancel' }
);

/** One record of Commander's on-device file history: metadata only, never contents. */
export type DesktopFileHistoryEntry = {
	id: number;
	path: string;
	kind: 'application' | 'file' | 'directory';
	event: 'added' | 'changed' | 'removed';
	modifiedAtMs: number | null;
	size: number | null;
	indexedAtMs: number;
};

export type DesktopTimelineSourcesRequest = { version: '1.0.0'; action: string; source?: string; [key: string]: unknown };
/** Each action's reply; the renderer checks the fields it reads (desktopTimelineSources.ts). */
export type DesktopTimelineSourcesResponse = { version: '1.0.0'; [key: string]: unknown };
export type DesktopFileHistoryRequest = { version: '1.0.0'; before?: number; limit?: number; path?: string; includeIgnored?: boolean };

export type DesktopFileHistoryPage =
	| { version: '1.0.0'; available: true; entries: DesktopFileHistoryEntry[]; next: number | null }
	| { version: '1.0.0'; available: false; reason: 'commander-missing' | 'not-indexed' | 'commander-outdated' };

export type ThingtimeDesktopBridge = {
	fileHistoryVersion?: string;
	fileHistoryRequest?: (request: DesktopFileHistoryRequest) => Promise<DesktopFileHistoryPage>;
	/** Local Timeline sources (electron/lib/timeline-sources.cjs): a registry of
	 * read-only histories on this device, as events about device-stored Things. */
	timelineSourcesVersion?: '1.0.0';
	timelineSourcesRequest?: (request: DesktopTimelineSourcesRequest) => Promise<DesktopTimelineSourcesResponse>;
	attachmentUploadVersion?: string;
	attachmentUploadRequest?: (request: DesktopAttachmentUploadRequest) => Promise<void>;
	activityVersion?: string;
	activityRequest?: (request: ThingtimeNativeActivityRequest) => Promise<ThingtimeNativeActivitySnapshot>;
	fileExportVersion?: string;
	fileExportRequest?: (request: Record<string, unknown>) => Promise<unknown>;
	folderSyncRequest?: (request: Record<string, unknown>) => Promise<unknown>;
	folderSyncTaskVersion?: string;
	setFolderSyncActive?: (request: { active: boolean }) => Promise<{ ok: true; version: '1.0.0' }>;
	agentBrowserVersion?: string;
	agentBrowsers?: (request: { method: string; params?: Record<string, unknown> }) => Promise<unknown>;
	speechRecognitionVersion?: string;
	startSpeechRecognition?: (request: { sessionId: string; lang: string; continuous?: boolean }) => Promise<{ ok: true }>;
	stopSpeechRecognition?: (request: { sessionId: string }) => Promise<{ ok: true }>;
	onSpeechRecognition?: (callback: (event: DesktopSpeechEvent) => void) => () => void;
	discoverAiSources?: () => Promise<{ sources: ThingtimeAiDesktopSource[] }>;
	beginAiSync?: (request: {
		sourceId: string;
		mode: 'local' | 'export';
	}) => Promise<{ syncId: string; totals: ThingtimeAiSyncBatch['totals'] } | { cancelled: true }>;
	readAiSyncBatch?: (request: { syncId: string }) => Promise<ThingtimeAiSyncBatch>;
	cancelAiSync?: (request: { syncId: string }) => Promise<{ ok: true }>;
	checkForUpdates?: () => Promise<ThingtimeDesktopUpdateInfo>;
	downloadUpdateBundle?: () => Promise<ThingtimeDesktopUpdateInfo>;
	listUpdateCatalog?: () => Promise<ThingtimeDesktopReleaseCatalog>;
	cacheReleaseBundle?: (request: {
		releaseId: string;
	}) => Promise<{ cachedBundle: ThingtimeDesktopCachedBundle; catalog: ThingtimeDesktopReleaseCatalog }>;
	installCachedRelease?: (request: {
		key: string;
	}) => Promise<{ cachedBundle: ThingtimeDesktopCachedBundle; message: string; status: 'relaunching' }>;
	launchCachedRelease?: (request: { key: string }) => Promise<{ cachedBundle: ThingtimeDesktopCachedBundle; message: string; status: 'relaunching' }>;
	removeCachedRelease?: (request: { key: string }) => Promise<ThingtimeDesktopReleaseCatalog>;
	revealUpdateCache?: () => Promise<{ cachePath: string }>;
	separateAppsVersion?: string;
	listSeparateApps?: () => Promise<ThingtimeDesktopSeparateApp[]>;
	installSeparateApp?: (request: { key: string; name?: string }) => Promise<{ message: string; separateApp: ThingtimeDesktopSeparateApp; separateApps: ThingtimeDesktopSeparateApp[] }>;
	launchSeparateApp?: (request: { slug: string }) => Promise<ThingtimeDesktopSeparateApp[]>;
	removeSeparateApp?: (request: { slug: string }) => Promise<{ cancelled: boolean; separateApps: ThingtimeDesktopSeparateApp[] }>;
	getInfo?: () => Promise<ThingtimeDesktopInfo>;
	rendererReady?: () => Promise<boolean>;
 bundleActivationVersion?: string;
 setBundleUpdatePolicy?: (request: { enabled: boolean }) => Promise<boolean>;
 bundleActivationCheckpoint?: (request: { nonce: string; ready: boolean; reason?: DesktopBundleCheckpointReason }) => Promise<boolean>;
 onBundleActivation?: (callback: (message: { type: 'prepare' | 'release'; nonce: string; keepVeto?: boolean }) => void) => () => void;
	getNodePanelPreference?: (request: { accountId: string }) => Promise<{ scope: string; dismissed: boolean }>;
	setNodePanelPreference?: (request: { accountId: string; scope: string; dismissed: boolean }) => Promise<{ scope: string; dismissed: boolean }>;
	configureLocalRuntime?: (request: {
		enabled: boolean;
		databaseMode: 'managed' | 'external';
		apiPort: number;
		databasePort: number;
		mongoUri?: string;
	}) => Promise<ThingtimeDesktopInfo>;
	chooseLocalMongod?: () => Promise<ThingtimeDesktopInfo>;
	restartRuntime?: () => Promise<void>;
 recoverDesktopSession?: (request: { apiOrigin: string; contentOrigin: string }) => Promise<ThingtimeDesktopInfo>;
 useCurrentDesktopSession?: (request: { apiOrigin: string }) => Promise<ThingtimeDesktopInfo>;
	getDesktopSettings?: () => Promise<ThingtimeDesktopSettings>;
	addEndpoint?: (request: { label: string; url: string }) => Promise<ThingtimeDesktopSettings>;
	removeEndpoint?: (request: { endpointId: string }) => Promise<ThingtimeDesktopSettings>;
	selectEndpoint?: (request: { endpointId: string }) => Promise<ThingtimeDesktopInfo>;
	checkEndpointCompatibility?: () => Promise<ThingtimeDesktopInfo>;
	selectMenuBarIcon?: (request: { iconId: string }) => Promise<ThingtimeDesktopSettings>;
	uploadMenuBarIcon?: () => Promise<{ cancelled: true } | { cancelled: false; settings: ThingtimeDesktopSettings }>;
	setNodeAutoStart?: (request: { enabled: boolean }) => Promise<ThingtimeDesktopSettings>;
	setAppAutoUpdate?: (request: { enabled: boolean }) => Promise<ThingtimeDesktopSettings>;
	setWebAutoUpdate?: (request: { enabled: boolean }) => Promise<ThingtimeDesktopSettings>;
	restartToUpdate?: () => Promise<void>;
	loadUrl?: (url: string) => Promise<ThingtimeDesktopInfo>;
	navigateToUrl?: (url: string) => Promise<ThingtimeDesktopInfo>;
	// Narrow local-node setup and macOS privacy surface. Ordinary device
	// commands deliberately do not travel through a loaded renderer page; they
	// are authenticated server commands claimed by the local node.
	openAppLocations?: () => Promise<{ opened: boolean; count: number }>;
	restartAfterPermissions?: () => Promise<void>;
	nodeControl?: (request: { action: 'start' | 'stop' | 'restart' }) => Promise<ThingtimeNodeStatus>;
	nodeGetStatus?: () => Promise<ThingtimeNodeStatus>;
	nodeRegisterService?: () => Promise<ThingtimeNodeStatus>;
	nodeUnregisterService?: () => Promise<ThingtimeNodeStatus>;
	nodeBeginPairing?: () => Promise<ThingtimeNodePairingChallenge>;
	nodeCompletePairing?: (request: { pairingSecret: string; commandId: string }) => Promise<ThingtimeNodeStatus>;
	nodeResumePairing?: (request: { commandId: string }) => Promise<ThingtimeNodeStatus>;
	nodeUnpair?: (request: { commandId: string }) => Promise<ThingtimeNodeStatus>;
	nodeGetPermissions?: () => Promise<ThingtimeNodePermissions>;
	nodeOpenPermissionSettings?: (request: { kind: 'accessibility' | 'screen-recording' }) => Promise<{
		kind: 'accessibility' | 'screen-recording';
		opened: boolean;
		permissions?: ThingtimeNodePermission[];
	}>;
	nodeAddProject?: () => Promise<{ cancelled: true } | { cancelled: false; project: ThingtimeNodeProjectReference; status: ThingtimeNodeStatus }>;
	localAIProxy?: (request: { ownerId: string; operation: string; input: Record<string, unknown> }) => Promise<unknown>;
	nodeConnector?: (request: ThingtimeNodeConnectorRequest) => Promise<unknown>;
	nodeDevice?: (request: ThingtimeNodeDeviceRequest) => Promise<unknown>;
	platform?: string;
	versions?: {
		chrome?: string;
		electron?: string;
	};
};

declare global {
	interface Window {
		thingtimeDesktop?: ThingtimeDesktopBridge;
	}
}

export const electronUrlSettingKey = (sessionHash: string) => `${sessionHash}URL`;
export const electronAutoUpdateSettingKey = (sessionHash: string) => `${sessionHash}AutoUpdateEnabled`;

export const electronUrlSettingPath = (sessionHash: string) => `settings.electron.${electronUrlSettingKey(sessionHash)}`;
export const electronAutoUpdateSettingPath = (sessionHash: string) => `settings.electron.${electronAutoUpdateSettingKey(sessionHash)}`;

export const getElectronBridge = () => {
	if (typeof window === 'undefined') {
		return undefined;
	}

	return window.thingtimeDesktop;
};

/** True in the Thingtime desktop app, which keeps the classic navbar. */
export const isElectronDesktop = (): boolean =>
	typeof window !== 'undefined' && (!!getElectronBridge() || document.documentElement.classList.contains('thingtime-electron-desktop'));

/** Bind a selected account endpoint to the renderer that asked for it. */
export function selectedDesktopApiOrigin(rendererOrigin: string, info: Pick<ThingtimeDesktopInfo, 'contentOrigin' | 'apiOrigin'>): string | null {
 if (info.contentOrigin !== rendererOrigin || !info.apiOrigin) return null;
 try {
  const selected = new URL(info.apiOrigin);
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(selected.hostname) || selected.hostname.endsWith('.localhost');
  if (selected.href !== `${selected.origin}/` || (selected.protocol !== 'https:' && !(selected.protocol === 'http:' && loopback))) return null;
  return selected.origin;
 } catch {
  return null;
 }
}

export const getElectronSettingUrl = (thingtime: any, sessionHash?: string | null) => {
	if (!sessionHash) {
		return '';
	}

	const value = thingtime?.settings?.electron?.[electronUrlSettingKey(sessionHash)];
	return typeof value === 'string' ? value : '';
};

export const getElectronAutoUpdateEnabled = (thingtime: any, sessionHash?: string | null) => {
	if (!sessionHash) {
		return true;
	}

	const value = thingtime?.settings?.electron?.[electronAutoUpdateSettingKey(sessionHash)];
	return typeof value === 'boolean' ? value : true;
};

export const normalizeElectronUrl = (rawUrl?: string | null) => {
	const value = String(rawUrl || '').trim();

	if (!value) {
		return '';
	}

	try {
		const url = new URL(value);

		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			return '';
		}

		return url.href;
	} catch {
		return '';
	}
};

export const loadElectronUrl = (bridge: ThingtimeDesktopBridge, url: string) => {
	if (bridge.loadUrl) {
		return bridge.loadUrl(url);
	}

	if (bridge.navigateToUrl) {
		return bridge.navigateToUrl(url);
	}

	return Promise.reject(new Error('Thingtime desktop URL loading is unavailable.'));
};
