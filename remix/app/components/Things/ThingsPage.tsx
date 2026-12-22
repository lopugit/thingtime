import { CharacterWorkspacePicker } from '../Characters/CharacterContentScope';
import { useCharacterContentPath } from '../Characters/CharacterScope';
import { useDataPlane } from '~/hooks/useDataPlane';
import { LocalApiView, useLocalApiView } from '~/local-workspace/LocalApiView';
import { useWorkspaceScope } from '~/hooks/useWorkspaceScope';
import { LOCAL_WORKSPACE_CHANGED } from '~/local-workspace/runtime.client';
import { requireLibraryArchiveRead, requireLibraryArchiveCapability } from '~/utils/libraryArchiveCapabilities.client';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { useMountedRef } from '~/hooks/useMountedRef';
import { MobileDeviceSetupEntry, MobileDeviceSetupPage } from '../Devices/MobileDeviceSetupEntry';
import { LidarScanControls } from '../NativeBridge/LidarScanControls';
import { openDeviceCloudFolder } from '~/fileSync/deviceFolderNavigation.client';
import { builderAppLaunchHref } from '../Builder/builderAppNavigation';
import { openSharePreview } from '~/components/Sharing/sharePreviewLink';
import { BUILDER_THING_KIND } from '~/schemas/builderThing';
import { UnfiledAttachmentsPage } from './UnfiledAttachmentsPage';
import { ActivityManagerPage } from '~/components/Activity/ActivityManagerPage';
import { DeviceSyncPanel, DeviceSyncedFilesPage } from '~/components/Devices/DeviceSyncBrowser';
import { openThingHistory, TimelineLibrary } from '~/components/Timeline/TimelineHost';
import { isManagedLibraryThing, isTopLevelLibraryThing } from './thingsCore';
import { FilesystemThingsPage } from './FilesystemThingsBrowser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { transferIntent } from '~/utils/thingTransfer/intent';
import { readThingsLocation, writeThingsLocation, thingBrowseHref, thingInspectHref, readLibraryDestination, homeLibraryHref, type ThingsLocationState } from './thingsLocation';

import { Box, Button, Flex, Input, Menu, MenuButton, MenuItem, MenuList, MenuDivider, MenuOptionGroup, MenuItemOption, Portal, Spinner, Text } from '@chakra-ui/react';
import { ArrowUpDown, Columns3, Eye, FolderDown, FolderOpen, LayoutGrid, Layers, Package, Plus, Rows3, Settings, Search as SearchIcon, Tag, X } from 'lucide-react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router';

import { useLopu } from '~/components/Lopu/useLopu';
import { archiveNounForKinds } from '~/components/Attachments/attachmentArchiveActions';
import { archiveDownloadLabel } from '~/components/Attachments/attachmentUiCore';
import { useAttachmentArchive } from '~/components/Attachments/useAttachmentArchive';
import { sendRecordingThingToLopu } from '~/components/Lopu/recordingThingHandoff';
import { useIsMobileViewport } from '~/components/Nav/Drawer/useDrawer';
import { Rainbow } from '~/components/Rainbow/Rainbow';
import { BuilderAppDialog } from '~/components/Builder/BuilderAppDialog';
import { ThingDefinitionEditor } from '~/components/Builder/DefinitionEditor/ThingDefinitionEditor';
import { BuilderAssignDialog } from '~/components/Builder/BuilderAssignDialog';
import { DeviceDetailsDrawer } from '~/components/Devices/DeviceDetailsDrawer';
import { deviceViewMode } from '~/components/Devices/deviceNavigation';
import { MobileDeviceSetupCard } from '~/components/Devices/MobileDeviceSetupCard';
import { LocalNodeSetupCard } from '~/components/Devices/LocalNodeSetupCard';
import type { DeviceActionIntent, DeviceControlResolver } from '~/components/Devices/DeviceStateGrid';
import type { DeviceActionKind, DeviceRuntimeState } from '~/components/Devices/deviceTypes';
import { useDeviceStore } from '~/components/Devices/useDeviceStore';
import { useLocalThingtimeNode } from '~/components/Devices/useLocalThingtimeNode';
import { mayReadLocalBattery, useLocalDeviceBattery } from '~/components/Devices/useLocalDeviceBattery';
import { PersistedThingContextMenu as ThingContextMenu, THING_ARCHIVE_CHANGED, type ThingArchiveChanged } from '~/components/Thingtime/ContextMenu/PersistedThingContextMenu';
import type { ThingContextMenuAction } from '~/components/Thingtime/ContextMenu/ThingContextMenu';
import { useThingContextMenu } from '~/components/Thingtime/ContextMenu/useThingContextMenu';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useApi } from '~/hooks/useApi';
import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { RAINBOW_TEXT } from '~/theme/rainbow';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import type { ShellThingsScope } from '~/components/Shell/shellScope';
import { isElectronDesktop } from '~/utils/electronBridge';


import { FolderTree } from './FolderTree';
import { ThingImportDialog } from './ThingImportDialog';
import { ThingFilePickers, ThingPasteDialog, ThingPastedTextDialog, ThingUploadDialog } from './ThingAddContentDialog';
import { pastedContentFromClipboardItems, pastedTextCrystal, shouldTryTransferImport, type PastedContent } from './thingAddContent';
import { readTransferFiles } from '~/utils/thingTransfer/readFile';
import { NAV_LOGO_SQUARES, NAV_LOGO_THEME_FILL } from '~/components/Nav/navLogoBlocks';
import { ThingExportDialog } from './ThingExportDialog';
import { bundleFromPlan, readTransferClipboard, writeTransferClipboard, MAX_CLIPBOARD_BYTES } from '~/utils/thingTransfer/browser';
import { transferChecksum, type TransferBundle } from '~/utils/thingTransfer/archive';
import { DeleteConfirmDialog, MoveDialog, NewFolderDialog, PreviewModal, RenameDialog, ShareDialog } from './ThingsDialogs';
import { ThingsColumnsView, ThingsGridView, ThingsListView } from './ThingsViews';
import { ThingsPinnedSection, visiblePinIds } from './ThingsPinnedSection';
import { useThingPathPins } from './useThingPathPins';
import { pinPathKey, thingPinPath, orderPinned, type ThingPinPath } from './thingPathPins';
import type { ThingPinControl } from './ThingPinControls';
import { browseMenuPosition } from './browseInteraction';
import type { ThingsItemAction, ThingsItemHandlers } from './ThingsViews';
import { thingStorageHref } from './thingStorageNavigation';
import { buildThingsBackgroundMenu, buildThingsDeviceMenu, buildThingsItemMenu } from './thingsMenuModel';
import {
  THINGS_GROUP_OPTIONS,
  THINGS_KIND_FILTERS,
  BUILDER_KIND_FILTERS,
  THINGS_SORT_OPTIONS,
  folderKeyOf,
  groupThings,
  isFolder,
  isBuilderApp,
  primaryKindOf,
  schemaIdOf,
  schemaRenderOf,
  sortThings,
  thingDisplayName,
  thingRenameCrystal,
  thingShareLink,
  thingsWorkspaceCacheKey,
  thingOpenHref,
  thingBuilderHref,
  thingLiveHref,
} from './thingsCore';
import type {
	ThingsCache,
	ThingsClipboard,
	ThingsDisplayMode,
	ThingsGroupBy,
	ThingsKindFilter,
	ThingsSort,
	ThingsThing,
	ThingsView
} from './thingsCore';


// Builder Thingtime draws the Things library from the viewer's Things page; the
// module is requested at boot when the cached interface is Builder.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);

const PAGE_SIZE = 50;
// listing noise: reaction/save/vote things are mechanical children, not content
const HIDDEN_KINDS = new Set(['reaction', 'save', 'vote']);
// custom sort/group loads the whole folder (honest ordering needs the full
// set) — bounded so a giant folder can't fetch forever
const MAX_ARRANGE_THINGS = 1000;
// schema render templates cached for Previews (bounded localCache footprint)
const MAX_CACHED_SCHEMA_RENDERS = 40;

const LOCAL_DEVICE_ACTIONS = new Set<DeviceActionKind>([
	'register-service',
	'unregister-service',
	'begin-pairing',
	'complete-pairing',
	'unpair',
	'request-permission',
	'open-permission-settings'
]);

const pillProps = (active: boolean) =>
  ({
    background: active ? 'var(--tt-accent-soft, rgba(244, 114, 182, 0.12))' : 'var(--tt-surface-alt, #f5f5f7)',
    border: '0',
    borderRadius: '999px',
    color: 'var(--tt-text, #26262b)',
    fontSize: '12px',
    fontWeight: 500,
    height: 'auto',
    minHeight: '26px',
    minWidth: 'auto',
    padding: 'var(--tt-things-badge-padding, 3px 8px)',
    variant: 'outline' as const,
    _hover: {
      background: active ? 'var(--tt-accent-soft, rgba(244, 114, 182, 0.18))' : 'var(--tt-surface-hover, #f5f5f7)'
    }
	} as const);

const monoLabel = {
  color: 'var(--tt-faint, #b6b6c0)',
  fontFamily: 'var(--tt-font-mono, monospace)',
  fontSize: '10px',
  textTransform: 'uppercase'
} as const;

const ToolbarGroup = ({ children, label, wrap = false }: { children: React.ReactNode; label: string; wrap?: boolean }) => (
  <Flex alignItems="center" flexShrink={0} gap={2} maxWidth="100%" width="max-content" wrap={wrap ? 'wrap' : 'nowrap'}>
    <Text {...monoLabel}>{label}</Text>
    {children}
  </Flex>
);

const dedupeById = (things: ThingsThing[]): ThingsThing[] => {
  const seen = new Set<string>();
  return things.filter((thing) => {
    if (seen.has(thing.id)) return false;
    seen.add(thing.id);
    return true;
  });
};

export type ThingsLocationPicker = { onLocationChange: (folderId: string | null, name: string) => void };
const builderItemKinds = new Set<string>(BUILDER_KIND_FILTERS.map(({ id }) => id).filter(id => id !== 'all' && id !== 'apps'));
const isBuilderItem = (thing: ThingsThing) => isBuilderApp(thing) || builderItemKinds.has(primaryKindOf(thing));

type ThingsPageProps = { builderMode?: boolean; locationPicker?: ThingsLocationPicker };

export const ThingsPage = ({ builderMode = false, locationPicker }: ThingsPageProps) => {
  const [params] = useSearchParams();
  const user = useWorkspaceUser();
  const destination = readLibraryDestination(params, user);
  if (!builderMode && !locationPicker && user && !user.localOnly && !user.offline && params.get('deviceSetup') === '1') return <MobileDeviceSetupPage />;
  if (locationPicker) return <ThingsLocationLibrary locationPicker={locationPicker} />;
  if (!builderMode && params.get('activity') === '1') return <ActivityManagerPage />;
  if (!builderMode && params.get('unfiled') === 'attachments') return <UnfiledAttachmentsPage />;
  const folder = params.get('folder');
  if (destination === 'invalid') return <Box p={6} pt="100px"><Text role="alert">This library link does not match the current account workspace.</Text><Button as={RouterLink} to="/things" mt={3}>Open current library</Button></Box>;
  return <LocalApiView.Provider value={destination === 'home' ? { localPlane: 'home' } : {}}>{!builderMode && folder?.startsWith('timeline-folder-') ? <TimelineLibrary folderId={folder} storage={destination === 'home' || params.get('historyStorage') === 'home' ? 'home' : 'selected'} /> : <ThingsPageContents builderMode={builderMode} key={builderMode ? `${folder || "root"}:${params.get("kind") || "apps"}` : undefined} />}</LocalApiView.Provider>;
};

const ThingsPageContents = ({ builderMode = false }: { builderMode?: boolean }) => {
  const [params] = useSearchParams();
  const scope = useWorkspaceScope();
  const view = useLocalApiView();
  // Device surfaces read the account plane, so the local-first home view falls
  // through to the library instead of opening the synced-file browser.
  return !builderMode && params.has("files") && !view.localPlane ? <FilesystemThingsPage /> : !builderMode && params.get("deviceFiles") && !params.get("folder") && !view.localPlane ? <DeviceSyncedFilesPage deviceId={params.get("deviceFiles")!} /> : <ThingsLibraryPage builderMode={builderMode} key={`${scope}:${view.localPlane || "selected"}:${params.get("libraryArchive") === "1"}`} />;
};

const ThingsLocationLibrary = ({ locationPicker }: { locationPicker: ThingsLocationPicker }) => {
  const scope = useWorkspaceScope();
  return <ThingsLibraryPage key={scope} locationPicker={locationPicker} />;
};

const ThingsLibraryPage = ({ builderMode = false, locationPicker }: ThingsPageProps) => {
  const contentPath = useCharacterContentPath();
  const scope = useWorkspaceScope();
  const localView = useLocalApiView();
  const homeView = localView.localPlane === "home";
  const selectedPlane = useDataPlane();
  const destinationKey = JSON.stringify([scope, localView.localPlane || "selected"]);
  const user = useWorkspaceUser();
  const authenticatedUser = useCurrentUser();
  const mounted = useMountedRef();
  const [importOpen, setImportOpen] = useState(false);
  const [importBundle, setImportBundle] = useState<TransferBundle<Uint8Array | Blob> | null>(null);
  const [importDestination, setImportDestination] = useState<string | null>(null);
  const [importBundles, setImportBundles] = useState<TransferBundle[] | null>(null);
  // Paste / attachments: the dialog, files being uploaded and where, and plain text to confirm.
  const [pasteOpen, setPasteOpen] = useState(false);
  const [upload, setUpload] = useState<{ files: File[]; folderId: string | null } | null>(null);
  const [pastedText, setPastedText] = useState<{ text: string; reason: string; folderId: string | null } | null>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [exportIds, setExportIds] = useState<string[]>([]);
  const transferOperation = useRef<AbortController | null>(null);
  const transferAccount = useRef(user?.id);
  useEffect(() => {
    if (transferAccount.current !== user?.id) {
      transferAccount.current = user?.id;
      setImportOpen(false); setImportBundle(null); setImportBundles(null); setExportIds([]); setClipboard(null); setPasteOpen(false); setUpload(null); setPastedText(null);
    }
    return () => { transferOperation.current?.abort(); };
  }, [user?.id]);
  const api = useApi();
  const lopu = useLopu();
  const dataPlane = homeView ? 'home' : selectedPlane;
  const canUseAccountLinks = !!authenticatedUser?.id && authenticatedUser.id === user?.id && !authenticatedUser.temporary && !user?.offline;
  const deviceFolderScope = useRef({ ownerId: user?.id, dataPlane });
  deviceFolderScope.current = { ownerId: user?.id, dataPlane };
  const navigate = useNavigate();
  const isMobile = useIsMobileViewport();
  const { mode: interfaceMode } = useNavVariant();
  const electron = useElectronDesktop();
  const [searchParams, setSearchParams] = useSearchParams();
  const archiveOnly = !locationPicker && searchParams.get('libraryArchive') === '1';
  const archiveScope = !locationPicker && !homeView && canUseAccountLinks && dataPlane === 'home' && user?.accountKind === 'user' && !user.temporary && !user.localOnly ? user.id : null;
  const [archiveSupport, setArchiveSupport] = useState<{ owner: string; supported: boolean } | null>(null);
  const archiveReady = !!archiveScope && archiveSupport?.owner === archiveScope && archiveSupport.supported;
  const archivePending = !!archiveScope && archiveSupport?.owner !== archiveScope;
  useEffect(() => {
    if (!archiveScope) return;
    let current = true;
    const origin = window.location.origin;
    void Promise.all([
      requireLibraryArchiveRead(origin),
      requireLibraryArchiveCapability('api.things-search', '1.8.0', origin),
      requireLibraryArchiveCapability('api.things-bulk', '1.9.0', origin)
    ]).then(
      () => { if (current) setArchiveSupport({ owner: archiveScope, supported: true }); },
      () => { if (current) setArchiveSupport({ owner: archiveScope, supported: false }); }
    );
    return () => { current = false; };
  }, [archiveScope]);
  const changeArchiveView = useCallback(() => setSearchParams(previous => {
    const next = new URLSearchParams(previous);
    if (archiveOnly) next.delete('libraryArchive');
    else {
      next.set('libraryArchive', '1');
      next.delete('folder');
    }
    next.delete('preview');
    return next;
  }), [archiveOnly, setSearchParams]);

  const apiRef = useRef(api);
  // A save-location picker has one explicit storage/identity destination.
  // These fences reject a concurrent account/database switch before a request.
  const pickerScope = { expectedActor: user?.id, expectedApiOrigin: typeof window === 'undefined' ? undefined : window.location.origin, expectedDataPlane: 'home', storageMode: 'cloud' as const };
  apiRef.current = locationPicker ? { ...api, v1: { ...api.v1, things: { ...api.v1.things,
    get: (args, options) => api.v1.things.get(args, { ...options, ...pickerScope }),
    list: (args, options) => api.v1.things.list(args, { ...options, ...pickerScope }),
    search: (args, options) => api.v1.things.search(args, { ...options, ...pickerScope }),
    create: (args, options) => api.v1.things.create(args, { ...options, ...pickerScope })
  } } } : api;
  const lopuRef = useRef(lopu);
  lopuRef.current = lopu;
  const recordingOwner = useRef(user?.id);
  recordingOwner.current = user?.id;
  const recordingHandoffBusy = useRef(false);

  const folderId = archiveOnly ? null : searchParams.get('folder') || null;
  const previewParam = searchParams.get('preview') || null;
	// Embedded destination pickers retain their containing page URL, but must
	// browse folders rather than recursively render that page's device view.
	const deviceParam = locationPicker || homeView ? null : searchParams.get('device') || null;
	const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
	const deviceView = locationPicker || homeView ? null : deviceViewMode(searchParams);
  const currentKey = folderKeyOf(folderId);

  const archive = useAttachmentArchive();

	const devicesEnabled = Boolean(!archiveOnly && !locationPicker && !builderMode && !homeView && authenticatedUser && authenticatedUser.id === user?.id && authenticatedUser.accountKind === 'user' && !authenticatedUser.temporary);
	const deviceStore = useDeviceStore({
		userId: user?.id,
		selectedDeviceId: deviceParam,
		enabled: devicesEnabled
	});
	const currentAccountDeviceIds = useMemo(
		() => deviceStore.devices.flatMap((device) => (device.summary?.id ? [device.summary.id] : [])),
		[deviceStore.devices]
	);
	const localNode = useLocalThingtimeNode(deviceParam, deviceStore.refreshList, deviceStore.loading ? undefined : currentAccountDeviceIds);
	const localBattery = useLocalDeviceBattery(
		user?.id,
		deviceParam,
		mayReadLocalBattery(deviceParam, currentAccountDeviceIds, localNode.pairedDeviceIds, devicesEnabled, deviceStore.loading)
	);
	const serverDeviceControlFor = deviceStore.controlFor;
	const executeServerDeviceAction = deviceStore.executeAction;
	const setDevicePermissionMode = deviceStore.setPermissionMode;
	const localDeviceControlFor = localNode.controlFor;
	const executeLocalDeviceAction = localNode.executeAction;

  // Never seed a destination with the ambiguous legacy account-only cache.
  const cacheKey = `${thingsWorkspaceCacheKey(scope, localView.localPlane)}${archiveOnly ? ":archived" : ""}${locationPicker ? ":share-picker" : builderMode ? `:builder:${folderId || "root"}:${searchParams.get("kind") || "apps"}` : ""}`;
  const cached = useMemo(() => archiveOnly && !archiveScope ? null : readLocalCache<ThingsCache>(cacheKey), [cacheKey, archiveOnly, archiveScope]);

  const locationState = readThingsLocation(searchParams, cached);
  const { q: urlQ, view: selectedView, display: displayMode, sort, group: groupBy } = locationState;
  const view = archiveOnly && selectedView === 'columns' ? 'list' : selectedView;
  const kindFilter = locationState.kind;
  // Router navigation may transition asynchronously; the input itself must
  // update synchronously so fast typing/paste cannot lose characters.
  const [q, setQueryDraft] = useState(urlQ);
  useEffect(() => {
    if (typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('q') || '') !== urlQ) return;
    setQueryDraft(urlQ);
  }, [urlQ]);
  const updateLocation = useCallback((patch: Partial<ThingsLocationState>, replace = false) => {
    setSearchParams(previous => {
      // A second click can arrive before the first navigation commits React
      // state. Merge against the latest browser URL, not that stale render.
      const current = typeof window === 'undefined' ? previous : new URLSearchParams(window.location.search);
      return writeThingsLocation(current, { ...readThingsLocation(current, cached), ...patch });
    },
      { replace, preventScrollReset: true });
  }, [setSearchParams, cached]);
  // Normalize missing preferences once per entry, not on every keystroke. The
  // URL remains the source of truth on POP/back/forward and shared links.
  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).toString() !== searchParams.toString()) return;
    const state = readThingsLocation(searchParams, cached);
    const next = writeThingsLocation(searchParams, state);
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true, preventScrollReset: true });
  }, [searchParams, setSearchParams, cached]);
  const setQ = useCallback((value: string) => { setQueryDraft(value); updateLocation({ q: value }, true); }, [updateLocation]);
  const setView = useCallback((value: ThingsView) => updateLocation({ view: value }), [updateLocation]);
  const setDisplayMode = useCallback((value: ThingsDisplayMode) => updateLocation({ display: value }), [updateLocation]);
  const setSort = useCallback((value: ThingsSort) => updateLocation({ sort: value }), [updateLocation]);
  const setGroupBy = useCallback((value: ThingsGroupBy) => updateLocation({ group: value }), [updateLocation]);
  const setKindFilter = useCallback((value: ThingsKindFilter) => updateLocation({ kind: value }), [updateLocation]);
  const [folderPages, setFolderPages] = useState<Record<string, ThingsThing[]>>(cached?.folders || {});
  const [cursors, setCursors] = useState<Record<string, string | null>>({});
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(new Set());
  const [folderMeta, setFolderMeta] = useState<NonNullable<ThingsCache['folderMeta']>>(cached?.folderMeta || {});

  useEffect(() => {
    locationPicker?.onLocationChange(folderId, folderId ? folderMeta[folderId]?.name || 'Folder' : 'All things');
  }, [folderId, folderMeta, locationPicker]);

  // "Download all files" for the folder being browsed: one small manifest read
  // says whether a ZIP would hold anything (folders with no stored files show
  // no button). The answer is cached per folder AND per listed contents, so
  // walking back into an unchanged folder costs nothing, while adding, moving
  // or deleting a Thing in it re-probes — a stale pill never survives a change.
  // The probe waits for the folder's own listing so a never-loaded folder is
  // not probed twice, and it draws on the manifest rate window, never the
  // download one.
  const [folderArchives, setFolderArchives] = useState<Record<string, { signature: string; archive: { fileCount: number; totalBytes: number } | null }>>({});
  const folderSignature = folderId && folderPages[currentKey] ? folderPages[currentKey].map((item) => item.id).join('\n') : null;
  useEffect(() => {
    if (!user?.id || !folderId || folderSignature === null) return;
    if (folderArchives[folderId]?.signature === folderSignature) return;
    let cancelled = false;
    const remember = (value: { fileCount: number; totalBytes: number } | null) => {
      if (!cancelled) setFolderArchives((prev) => ({ ...prev, [folderId]: { signature: folderSignature, archive: value } }));
    };
    apiRef.current.v1.attachments.archive
      .manifest({ id: folderId })
      .then((manifest: any) => remember(manifest?.ok && manifest.fileCount > 0 ? { fileCount: manifest.fileCount, totalBytes: manifest.totalBytes || 0 } : null))
      .catch(() => remember(null));
    return () => {
      cancelled = true;
    };
  }, [user?.id, folderId, folderSignature]); // eslint-disable-line react-hooks/exhaustive-deps
  const folderArchive = folderId ? folderArchives[folderId]?.archive ?? null : null;

  const [searchResults, setSearchResults] = useState<ThingsThing[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchCursor, setSearchCursor] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchIncomplete, setSearchIncomplete] = useState(false);
  const searchRequest = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);
  // bumped after mutations (duplicate) so an active search re-fetches and the
  // fresh copies appear in the results the user is actually looking at
  const [searchSeq, setSearchSeq] = useState(0);

  const [selection, setSelection] = useState<Set<string>>(new Set());
  const anchorRef = useRef<string | null>(null);
  const [clipboard, setClipboard] = useState<ThingsClipboard>(() => {
    const cut = transferIntent.peek(user?.id, destinationKey);
    return cut ? { mode: 'cut', ids: [...cut.ids] } : null;
  });

  // drag-and-drop: the ids in flight + the folder currently hovered as a drop
  // target (null = the root row/breadcrumb, undefined = nothing hovered)
  const draggingIdsRef = useRef<string[]>([]);
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined);

  // schema shareId → its render template (null = fetched, none) for Previews
	const [schemaRenders, setSchemaRenders] = useState<NonNullable<ThingsCache['schemaRenders']>>(cached?.schemaRenders || {});
  const schemaFetchRef = useRef<Set<string>>(new Set());

  // right-click menus (the design-system Thing Context Menu, 'context'
  // presentation) — one instance for items, one for the background
  const itemMenu = useThingContextMenu();
  const backgroundMenu = useThingContextMenu();
  const deviceMenu = useThingContextMenu();
  const closeItemMenu = itemMenu.closeMenu;
  const closeBackgroundMenu = backgroundMenu.closeMenu;
  const closeDeviceMenu = deviceMenu.closeMenu;
  const openDeviceMenu = deviceMenu.openAtPointer;
  const [menuDeviceId, setMenuDeviceId] = useState<string | null>(null);
  const [menuThing, setMenuThing] = useState<ThingsThing | null>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const openNewFolder = useCallback((parent: string | null) => { setNewFolderParent(parent); setNewFolderOpen(true); }, []);
  useEffect(() => {
    const action = searchParams.get('widget');
    if (!user || (action !== 'search' && action !== 'newFolder')) return;
    if (action === 'newFolder' && !archiveOnly) openNewFolder(folderId);
    else requestAnimationFrame(() => document.getElementById('thingtime-things-search')?.focus());
    const next = new URLSearchParams(searchParams);
    next.delete('widget');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, user, folderId, openNewFolder, archiveOnly]);

  const [renameThing, setRenameThing] = useState<ThingsThing | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [shareThings, setShareThings] = useState<ThingsThing[]>([]);
  const [deleteThings, setDeleteThings] = useState<ThingsThing[]>([]);
  const { refreshList: refreshDevices } = deviceStore;
  const [deviceToDelete, setDeviceToDelete] = useState<{ id: string; name: string; ownerId: string } | null>(null);
  const pendingDeviceDelete = deviceToDelete && deviceToDelete.ownerId === user?.id ? deviceToDelete : null;
  useEffect(() => setDeviceToDelete(null), [user?.id]);
  const [previewThing, setPreviewThing] = useState<ThingsThing | null>(null);
  const [builderAppDialog, setBuilderAppDialog] = useState<ThingsThing | 'new' | null>(null);
  const [definitionThingId, setDefinitionThingId] = useState<string | null>(null);

	const dialogOpen = importOpen || pasteOpen || !!upload || !!pastedText || !!exportIds.length || newFolderOpen || !!renameThing || moveOpen || assignOpen || !!builderAppDialog || !!definitionThingId || !!shareThings.length || !!deleteThings.length || !!pendingDeviceDelete || !!previewThing || !!deviceParam;

  // ------------------------------------------------------------------ data

  const rememberFolderMeta = useCallback((things: ThingsThing[]) => {
    const folders = things.filter(isFolder);
    if (!folders.length) return;
    setFolderMeta((prev) => {
      const next = { ...prev };
      for (const folder of folders) {
        next[folder.id] = {
          name: typeof folder.crystal?.name === 'string' ? folder.crystal.name : 'Folder',
          ...(typeof folder.crystal?.icon === 'string' && folder.crystal.icon ? { icon: folder.crystal.icon } : {}),
          folderId: folder.folderId
        };
      }
      return next;
    });
  }, []);

  const fetchSeqRef = useRef<Record<string, number>>({});
  const activeFolderKey = useRef(currentKey); activeFolderKey.current = currentKey;

  const fetchFolder = useCallback(
    async (targetFolderId: string | null, cursor?: string | null) => {
      if (archivePending || (archiveOnly && !archiveReady)) return;
      const key = folderKeyOf(targetFolderId);
      const seq = (fetchSeqRef.current[key] = (fetchSeqRef.current[key] || 0) + 1);
      setLoadingKeys((prev) => new Set(prev).add(key));
      let refreshed = false, refreshFailed = false;
      const current = () => mounted.current && fetchSeqRef.current[key] === seq;
      const finish = () => {
        if (!current()) return;
        setLoadingKeys((prev) => { const next = new Set(prev); next.delete(key); return next; });
      };
      const accept = (resp: any) => {
        if (!current()) return;
        if (resp?.ok === false) throw new Error(resp.error || 'Could not load your Things.');
        const incoming: ThingsThing[] = resp?.things || [];
        setFolderPages((prev) => ({ ...prev, [key]: cursor ? dedupeById([...(prev[key] || []), ...incoming]) : incoming }));
        setCursors((prev) => ({ ...prev, [key]: resp?.nextCursor || null }));
        rememberFolderMeta(incoming);
        if (!resp?.refreshing) finish();
      };
      const failed = (err: any) => {
        if (current() && key === activeFolderKey.current) {
          lopuRef.current({ title: 'Couldn’t load things 😔', description: err?.error || err?.message || undefined, status: 'error' });
        }
        finish();
      };
      try {
        const resp = await apiRef.current.v1.things.list({
          libraryArchive: archiveReady ? archiveOnly ? 'archived' : 'active' : undefined,
          folder: archiveOnly ? builderMode && kindFilter === 'apps' ? 'root' : undefined : targetFolderId || (builderMode && kindFilter !== 'apps' ? undefined : 'root'),
          ...(!targetFolderId && kindFilter === 'apps' ? { builderApp: true } : {}),
          ...(builderMode && !targetFolderId && kindFilter !== 'apps' && kindFilter !== 'all' ? { thingtime: kindFilter } : {}),
          cursor: cursor || undefined,
          limit: PAGE_SIZE
        }, { onRefresh: (page: any) => { refreshed = true; accept(page); }, onError: (error: unknown) => { refreshFailed = true; failed(error); } });
        // A fast fresh page may arrive before the cached read resolves. Never
        // replace that fresh membership with the older optimistic seed.
        if (!refreshed) accept(refreshFailed ? { ...resp, refreshing: false } : resp);
      } catch (err: any) { failed(err); }
    },
    [rememberFolderMeta, builderMode, kindFilter, archiveOnly, archiveReady, archivePending, mounted]
  );

  const ensureLoaded = useCallback(
    (targetFolderId: string | null) => {
      const key = folderKeyOf(targetFolderId);
      if (fetchSeqRef.current[key]) return; // fetched (or fetching) this session
      fetchFolder(targetFolderId);
    },
    [fetchFolder]
  );

  // current folder + the tree root refresh on login/folder change (cached
  // pages keep painting while these land — the optimistic house rule)
  useEffect(() => {
    if (!user) return;
    fetchFolder(folderId);
    if (currentKey !== 'root') ensureLoaded(null);
  }, [user?.id, folderId, archiveReady, archivePending, fetchFolder]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync conflict choices and other tabs mutate the same local workspace.
  // Refresh visible folders as well as search, retaining their current paint.
  useEffect(() => {
    if (!user?.id) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchFolder(folderId);
        if (folderId) void fetchFolder(null);
      }, 0);
    };
    window.addEventListener(LOCAL_WORKSPACE_CHANGED, refresh);
    return () => { clearTimeout(timer); window.removeEventListener(LOCAL_WORKSPACE_CHANGED, refresh); };
  }, [user?.id, folderId, fetchFolder]);

  // deep-linked folder (?folder=) whose ancestry we haven't met yet — resolve
  // folder names upward so breadcrumbs/columns stay honest, cycle-safe
  useEffect(() => {
    if (!user || !folderId) return;
    let cancelled = false;
    (async () => {
      let cursor: string | null = folderId;
      const visited = new Set<string>();
      while (cursor && !cancelled && !visited.has(cursor)) {
        visited.add(cursor);
        const known = folderMeta[cursor];
        if (known) {
          cursor = known.folderId;
          continue;
        }
        try {
          const resp = await apiRef.current.v1.things.get({ id: cursor });
          const thing: ThingsThing | undefined = resp?.thing;
          if (cancelled || !thing || !isFolder(thing)) return;
          rememberFolderMeta([thing]);
          cursor = thing.folderId;
        } catch {
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, folderId, folderMeta, rememberFolderMeta]);

  // ?preview= deep link — the shareable permalink for non-post things
  useEffect(() => {
    if (!previewParam) return;
    const local = Object.values(folderPages)
      .flat()
      .find((thing) => thing.id === previewParam);
    if (local) {
      setPreviewThing(local);
      return;
    }
    let cancelled = false;
    apiRef.current.v1.things
      .get({ id: previewParam })
      .then((resp: any) => {
        if (!cancelled && resp?.thing) setPreviewThing(resp.thing);
      })
      .catch(() => {
        if (!cancelled) lopuRef.current({ title: 'That thing isn’t viewable 🔒', status: 'info' });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewParam]);

  // Search the current workspace first; a confirmed account can refresh its
  // owned remote results without replacing the local view with a blank screen.
  const fetchSearch = useCallback(async (cursor?: string) => {
    const query = q.trim();
    if (!user?.id || !query || archivePending || (archiveOnly && !archiveReady)) return;
    const seq = ++searchRequest.current;
    searchAbort.current?.abort();
    const controller = new AbortController(); searchAbort.current = controller;
    setSearching(true); setSearchError(null);
    let refreshed = false, refreshFailed = false;
    const accept = (resp: any) => {
      if (seq !== searchRequest.current || controller.signal.aborted) return;
      if (resp?.ok === false) throw new Error(resp.error || 'Could not search your Things.');
      setSearchResults(previous => cursor ? dedupeById([...(previous || []), ...(resp.things || [])]) : resp.things || []);
      setSearchCursor(resp.nextCursor || null); setSearchIncomplete(!!resp.incomplete);
      setSearching(!!resp.refreshing);
    };
    const failed = (error: any) => {
      if (seq !== searchRequest.current || controller.signal.aborted) return;
      setSearchError(error?.message || error?.error || 'Could not search your Things. Please retry.');
      setSearching(false);
    };
    try {
      // A signed-in account without a resolved data plane gets the plain remote
      // facade, which has no owner to pin — keep sending the account scope so
      // the library never widens into other authors' public Things. Local-only
      // and offline workspaces are already single-owner and refuse the filter.
      const result = await apiRef.current.v1.things.search({ q: query, workspace: true,
        libraryArchive: archiveReady ? archiveOnly ? 'archived' : 'active' : undefined,
        author: user.localOnly || user.offline ? undefined : user.username,
        thingtime: kindFilter === 'apps' ? 'folder' : kindFilter === 'all' ? undefined : kindFilter,
        ...(builderMode || kindFilter === 'apps' ? { conditions: [
          ...(folderId ? [{ field: 'folderId', op: 'eq', value: folderId }] : []),
          ...(kindFilter === 'apps' ? [{ field: 'builderApp', op: 'eq', value: true }, { field: 'folderId', op: 'eq', value: null }] : [])
        ] } : {}), limit: PAGE_SIZE, cursor },
        { signal: controller.signal, onRefresh: (resp: any) => { refreshed = true; accept(resp); }, onError: (error: unknown) => { refreshFailed = true; failed(error); } });
      if (!refreshed) accept(refreshFailed ? { ...result, refreshing: false } : result);
    } catch (error) { failed(error); }
  }, [q, kindFilter, user?.id, user?.username, user?.offline, user?.localOnly, builderMode, folderId, archiveOnly, archiveReady, archivePending]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!q.trim() || !user?.id) {
      setSearchResults(null); setSearchCursor(null); setSearchError(null); setSearchIncomplete(false); setSearching(false);
      return;
    }
    const requests = searchRequest, abort = searchAbort;
    const timer = setTimeout(() => void fetchSearch(), 350);
    return () => { clearTimeout(timer); requests.current++; abort.current?.abort(); };
  }, [fetchSearch, searchSeq, q, user?.id]);
  useEffect(() => {
    const refresh = () => setSearchSeq(seq => seq + 1);
    window.addEventListener(LOCAL_WORKSPACE_CHANGED, refresh);
    window.addEventListener('online', refresh); window.addEventListener('offline', refresh);
    return () => {
      window.removeEventListener(LOCAL_WORKSPACE_CHANGED, refresh);
      window.removeEventListener('online', refresh); window.removeEventListener('offline', refresh);
    };
  }, []);

  const loadMoreBuilderSearch = () => fetchSearch(searchCursor || undefined);

  // persist the optimistic seed (writeLocalCache swallows quota errors)
  useEffect(() => {
    if (!user || (archiveOnly && !archiveReady)) return;
    const folders: Record<string, ThingsThing[]> = {};
    for (const [key, things] of Object.entries(folderPages)) folders[key] = things.slice(0, PAGE_SIZE);
    const cachedRenders = Object.fromEntries(Object.entries(schemaRenders).slice(0, MAX_CACHED_SCHEMA_RENDERS));
		writeLocalCache(cacheKey, { view, displayMode, sort, groupBy, folders, folderMeta, schemaRenders: cachedRenders } satisfies ThingsCache);
  }, [user?.id, cacheKey, view, displayMode, sort, groupBy, folderPages, folderMeta, schemaRenders, archiveOnly, archiveReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // custom sort/group orders the WHOLE folder, so keep pulling pages until the
  // cursor runs dry (bounded) — the default newest order pages lazily as before
  const arranged = sort !== 'newest' || groupBy !== 'none';
  useEffect(() => {
    if (!arranged || !user || searchMode) return;
    const cursor = cursors[currentKey];
    if (!cursor || loadingKeys.has(currentKey)) return;
    if (!builderMode && !locationPicker && (folderPages[currentKey] || []).length >= MAX_ARRANGE_THINGS) return;
    fetchFolder(folderId, cursor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arranged, user?.id, currentKey, cursors, loadingKeys, folderId, builderMode]);

  // Previews: fetch the render template of every referenced community schema
  // once (data things stamp crystal.schemaId server-side). Missing/none caches
  // as null so a schema without a template is never re-fetched.
  useEffect(() => {
    if (displayMode !== 'preview' || !user) return;
    const everything = [...Object.values(folderPages).flat(), ...(searchResults || [])];
    for (const thing of everything) {
      const schemaId = schemaIdOf(thing);
      if (!schemaId || schemaRenders[schemaId] !== undefined || schemaFetchRef.current.has(schemaId)) continue;
      schemaFetchRef.current.add(schemaId);
      apiRef.current.v1.things
        .get({ id: schemaId })
        .then((resp: any) => {
          const render = schemaRenderOf(resp?.thing);
          setSchemaRenders((prev) => ({ ...prev, [schemaId]: render }));
        })
        .catch(() => setSchemaRenders((prev) => ({ ...prev, [schemaId]: null })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayMode, folderPages, searchResults, user?.id]);

  const schemaRenderFor = useCallback(
    (thing: ThingsThing): Record<string, unknown> | null => {
      const schemaId = schemaIdOf(thing);
      return schemaId ? schemaRenders[schemaId] || null : null;
    },
    [schemaRenders]
  );

  // ------------------------------------------------------------------ derived

  const allBuilderKinds = builderMode && !folderId && kindFilter === 'all';
  const itemsFor = useCallback(
    (targetFolderId: string | null): ThingsThing[] | undefined => {
      const page = folderPages[folderKeyOf(targetFolderId)];
      if (!page || (archiveOnly && !archiveReady)) return undefined;
      return sortThings(
        page.filter((thing) => (!allBuilderKinds || targetFolderId !== null || isBuilderItem(thing)) && (archiveOnly || !HIDDEN_KINDS.has(primaryKindOf(thing))) && (archiveOnly ? thing.libraryArchived === true : (!archiveReady || !thing.libraryArchived) && (builderMode || targetFolderId !== null || isTopLevelLibraryThing(thing)))),
        sort
      );
    },
    [folderPages, sort, builderMode, archiveOnly, archiveReady, allBuilderKinds]
  );

  const browseItems = useMemo(() => {
    const page = itemsFor(folderId) || [];
    if (kindFilter === 'all') return page;
    return page.filter((thing) => kindFilter === 'apps' ? isBuilderApp(thing) : primaryKindOf(thing) === kindFilter);
  }, [itemsFor, folderId, kindFilter]);

  const searchMode = q.trim().length > 0;

	const allVisibleDevices = useMemo<DeviceRuntimeState[]>(() => {
		if (!devicesEnabled || kindFilter !== 'all' || (!searchMode && folderId)) return [];
		const query = q.trim().toLocaleLowerCase();
		if (!query) return deviceStore.devices;
		return deviceStore.devices.filter((state) => {
			const summary = state.summary;
			if (!summary) return false;
			const searchable = [
				summary.name,
				summary.platform,
				summary.system?.model,
				summary.system?.osName,
				summary.system?.osVersion,
				...(state.snapshot?.observed.runningApps.flatMap((app) => [app.name, app.bundleId]) || []),
				...(state.snapshot?.connectors.flatMap((connector) => [connector.label, connector.kind]) || [])
			]
				.filter((value): value is string => typeof value === 'string')
				.join(' ')
				.toLocaleLowerCase();
			return searchable.includes(query);
		});
	}, [deviceStore.devices, devicesEnabled, folderId, kindFilter, q, searchMode]);

  const unpinnedDisplayItems = useMemo(() => {
    const rows = searchMode
      ? (searchResults || []).filter(thing => !allBuilderKinds || isBuilderItem(thing)).filter(thing => archiveOnly ? thing.libraryArchived === true : !archiveReady || !thing.libraryArchived)
      : browseItems;
    if (searchMode || folderId || locationPicker || !allVisibleDevices.length) return rows;
    const represented = new Map(allVisibleDevices.map(device => [device.deviceId, device.summary?.rootFolderId]));
    return rows.filter(thing => !(isFolder(thing) && thing.author?.id === user?.id &&
      thing.crystal?.metadata?.deviceFolderRole === 'root' && represented.get(thing.crystal?.metadata?.deviceId) === thing.id));
  }, [allBuilderKinds, archiveOnly, archiveReady, browseItems, folderId, locationPicker, searchMode, searchResults, user?.id, allVisibleDevices]);

  const breadcrumbs = useMemo(() => {
    const trail: { id: string; name: string; icon?: string }[] = [];
    let cursor = folderId;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const meta = folderMeta[cursor];
      trail.unshift({ id: cursor, name: meta?.name || '…', icon: meta?.icon });
      cursor = meta?.folderId ?? null;
    }
    return trail;
  }, [folderId, folderMeta]);

  const columnsPath = useMemo<(string | null)[]>(() => [null, ...breadcrumbs.map((crumb) => crumb.id)], [breadcrumbs]);

  // Scope follows navigation, never a search, type filter, grouping or layout.
  const pathForFolder = useCallback((target: string | null): ThingPinPath | null => {
    const parents: string[] = [], visited = new Set<string>();
    let cursor = target;
    while (cursor) {
      if (visited.has(cursor) || !folderMeta[cursor]) return null;
      visited.add(cursor); parents.unshift(cursor); cursor = folderMeta[cursor].folderId;
    }
    return thingPinPath(builderMode ? '/builder' : '/things', parents);
  }, [builderMode, folderMeta]);
  const currentPinPath = useMemo(() => pathForFolder(folderId) || [builderMode ? '/builder' : '/things', 'unresolved', folderId || 'root'], [pathForFolder, folderId, builderMode]);
  const pinPaths = (view === 'columns' && !searchMode ? columnsPath : [folderId]).map(pathForFolder).filter((path): path is ThingPinPath => path !== null);
  const pins = useThingPathPins(pinPaths, !locationPicker && !!pathForFolder(folderId));
  const currentPins = pins.state(currentPinPath);
  const currentPinKey = pinPathKey(currentPinPath);
  const [reorderingPinPath, setReorderingPinPath] = useState<string | null>(null);
  const [menuPinPath, setMenuPinPath] = useState<ThingPinPath | null>(null);
  const [hydratedPins, setHydratedPins] = useState<{ identity: string; things: Record<string, ThingsThing> }>({ identity: '', things: {} });
  const pinIdentity = pins.identity;
  const pinPresentations = Object.assign({}, ...pinPaths.map(path => pins.state(path).presentations || {})) as Record<string, ThingsThing>;
  const pinPresentationsKey = JSON.stringify(pinPresentations);
  const hydrated = useMemo(() => ({ ...(hydratedPins.identity === pinIdentity ? hydratedPins.things : {}), ...JSON.parse(pinPresentationsKey) }), [hydratedPins, pinIdentity, pinPresentationsKey]) as Record<string, ThingsThing>;
  const hydratedRef = useRef(hydrated); hydratedRef.current = hydrated;
  const failedHydration = useRef<{ identity: string; ids: Set<string> }>({ identity: pinIdentity, ids: new Set() });
  if (failedHydration.current.identity !== pinIdentity) failedHydration.current = { identity: pinIdentity, ids: new Set() };
  const [hydrationRetry, setHydrationRetry] = useState(0);
  const [hydrationStatus, setHydrationStatus] = useState<{ identity: string; loading: string[]; failures: Record<string, string> }>({ identity: '', loading: [], failures: {} });
  const deviceIdsKey = JSON.stringify(deviceStore.devices.map(device => device.deviceId).sort());
  const allPinIdsKey = JSON.stringify([...new Set(pinPaths.flatMap(path => pins.state(path).ids))]);
  useEffect(() => {
    if (!pins.enabled) return;
    const operation = new AbortController();
    const deviceIds = new Set(JSON.parse(deviceIdsKey) as string[]);
    const ids = (JSON.parse(allPinIdsKey) as string[]).filter(id => !deviceIds.has(id));
    const known = new Set(Object.values(folderPages).flat().map(thing => thing.id));
    const missing = ids.filter(id => !known.has(id) && !hydratedRef.current[id] && !failedHydration.current.ids.has(id));
    setHydrationStatus(previous => ({ identity: pinIdentity, loading: missing, failures: previous.identity === pinIdentity ? previous.failures : {} }));
    void (async () => {
      // Exact target hydration avoids scanning unrelated library pages. Bounded
      // request concurrency is a processing detail, not a pin count limit.
      for (let index = 0; index < missing.length && !operation.signal.aborted; index += 4) {
        await Promise.all(missing.slice(index, index + 4).map(async id => {
          try {
            const result = await apiRef.current.v1.things.get({ id }, { expectedActor: user?.id, expectedDataPlane: dataPlane, expectedApiOrigin: window.location.origin, signal: operation.signal });
            if (!operation.signal.aborted && result?.thing) setHydratedPins(previous => ({ identity: pinIdentity, things: { ...(previous.identity === pinIdentity ? previous.things : {}), [id]: result.thing } }));
            else if (!operation.signal.aborted) throw Object.assign(Error('A pinned Thing is unavailable.'), { status: 404 });
          } catch (cause: any) {
            if (operation.signal.aborted) return;
            failedHydration.current.ids.add(id);
            const error = cause?.status === 403 || cause?.status === 404 ? 'A pinned Thing is no longer available. Retry pins to refresh this path.' : 'Could not load a pinned Thing. Retry pins to reconnect.';
            setHydrationStatus(previous => ({ identity: pinIdentity, loading: previous.identity === pinIdentity ? previous.loading : [], failures: { ...(previous.identity === pinIdentity ? previous.failures : {}), [id]: error } }));
          }
        }));
      }
      if (!operation.signal.aborted) setHydrationStatus(previous => previous.identity === pinIdentity ? { ...previous, loading: [] } : previous);
    })();
    return () => { operation.abort(); };
  }, [allPinIdsKey, pinIdentity, pins.enabled, user?.id, dataPlane, deviceIdsKey, folderPages, hydrationRetry]);
  const pinCandidates = dedupeById([...unpinnedDisplayItems, ...Object.values(folderPages).flat(), ...Object.values(hydrated)]).filter(thing =>
    currentPins.ids.includes(thing.id) && (!allBuilderKinds || isBuilderItem(thing)) && (kindFilter === 'all' || (kindFilter === 'apps' ? isBuilderApp(thing) : primaryKindOf(thing) === kindFilter)) &&
    (!q.trim() || unpinnedDisplayItems.some(row => row.id === thing.id) || [thingDisplayName(thing), ...thing.tags].join(' ').toLocaleLowerCase().includes(q.trim().toLocaleLowerCase())) &&
    (archiveOnly ? thing.libraryArchived === true : !thing.libraryArchived));
  const displayItems = unpinnedDisplayItems.filter(thing => !currentPins.ids.includes(thing.id));
  const visibleDevices = allVisibleDevices.filter(device => !currentPins.ids.includes(device.deviceId));
  const pinnedCandidatesFor = (target: string | null): ThingsThing[] => target === folderId && (view !== 'columns' || searchMode)
    ? pinCandidates : dedupeById([...(itemsFor(target) || []), ...Object.values(folderPages).flat(), ...Object.values(hydrated)]).filter(thing => pins.state(pathForFolder(target) || currentPinPath).ids.includes(thing.id) && (archiveOnly ? thing.libraryArchived === true : !thing.libraryArchived));
  const selectionOrderRef = useRef<ThingsThing[]>([]);
  selectionOrderRef.current = view === 'columns' && !searchMode
    ? dedupeById(columnsPath.flatMap(target => {
      const ids = pins.state(pathForFolder(target) || currentPinPath).ids;
      return [...orderPinned(pinnedCandidatesFor(target), ids, thing => thing.id), ...(itemsFor(target) || []).filter(thing => !ids.includes(thing.id))];
    }))
    : [...orderPinned(pinCandidates, currentPins.ids, thing => thing.id), ...(groupBy === 'kind' ? groupThings(displayItems, groupBy).flatMap(group => group.items) : displayItems)];
  const pinControl = (id: string, label: string, path = currentPinPath): ThingPinControl => {
    const target = path.length > 1 ? path[path.length - 1] : null;
    const visibleThings = pinnedCandidatesFor(target);
    const visible = new Set([...visibleThings.map(thing => thing.id), ...(target === null ? allVisibleDevices.map(device => device.deviceId) : [])]);
    const ids = pins.state(path).ids.filter(value => visible.has(value));
    const moveTo = (index: number) => {
      const next = ids.filter(value => value !== id); next.splice(Math.max(0, Math.min(next.length, index)), 0, id);
      void pins.mutate(path, { operation: 'reorder', thingIds: next }).catch(() => {});
    };
    return { id, label, pinned: ids.includes(id), reordering: reorderingPinPath === pinPathKey(path), index: ids.indexOf(id), count: ids.length,
      moveBy: offset => moveTo(ids.indexOf(id) + offset),
      moveBefore: (target, after) => { const next = ids.filter(value => value !== id); const index = next.indexOf(target); if (index >= 0) moveTo(index + (after ? 1 : 0)); } };
  };
  const pinStateFor = (thing: ThingsThing, path = currentPinPath) => pins.enabled ? { pinned: (selection.has(thing.id) && selection.size > 1 ? selectedThings : [thing]).every(target => pins.state(path).ids.includes(target.id)) } : undefined;

  // columns view needs every folder on the path loaded — fetch from an effect,
  // never from the view's render (setState during render is a React error)
  useEffect(() => {
    if (view !== 'columns' || !user) return;
    for (const pathFolderId of columnsPath) ensureLoaded(pathFolderId);
  }, [view, columnsPath, ensureLoaded, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

	const cutIds = useMemo(() => new Set(clipboard?.mode === 'cut' ? clipboard.ids : []), [clipboard]);

  const selectedThings = useMemo(() => {
    const all = [...(searchMode ? searchResults || [] : Object.values(folderPages).flat()), ...Object.values(hydrated)];
    const byId = new Map(all.map((thing) => [thing.id, thing]));
    return [...selection].map((id) => byId.get(id)).filter(Boolean) as ThingsThing[];
  }, [selection, folderPages, searchMode, searchResults, hydrated]);

  const applyPinAction = useCallback((thing: ThingsThing, action: ThingsItemAction, path = currentPinPath): boolean => {
    if (!pins.enabled || !['pin', 'unpin', 'reorder-pins'].includes(action)) return false;
    if (action === 'reorder-pins') setReorderingPinPath(pinPathKey(path));
    else {
      const targets = selection.has(thing.id) && selection.size > 1 ? selectedThings : [thing];
      for (const target of targets) void pins.mutate(path, { operation: action as 'pin' | 'unpin', thingId: target.id }).catch(() => {});
    }
    return true;
  }, [currentPinPath, pins, selection, selectedThings]);
  const [libraryArchivePending, setLibraryArchivePending] = useState(false);
  const libraryActionFor = useCallback((thing: ThingsThing) => {
    if (!archiveReady || !archiveScope || libraryArchivePending || thing.inode || thing.executionHeld || (thing.creationProgress && thing.creationProgress.phase !== 'complete')) return;
    const count = selection.has(thing.id) ? Math.max(1, selection.size) : 1;
    const group = count > 1 ? selectedThings : [thing];
    const archived = thing.libraryArchived === true;
    if (group.length !== count || group.some(entry => entry.libraryArchiveEligible !== true ||
        entry.inode || entry.executionHeld || (entry.creationProgress && entry.creationProgress.phase !== 'complete') ||
        entry.id.startsWith('timeline-folder-') || (entry.libraryArchived === true) !== archived)) return;
    return archived ? 'restore' as const : 'archive' as const;
  }, [archiveReady, archiveScope, libraryArchivePending, selection, selectedThings]);

  // ------------------------------------------------------------------ actions

	const openDeviceQuickView = useCallback(
		(deviceId: string) => {
			setSelection(new Set());
			anchorRef.current = null;
			setPreviewThing(null);
			setSearchParams(
				(previous) => {
					const next = new URLSearchParams(previous);
					next.set('device', deviceId);
					next.set('deviceView', 'quick');
					next.delete('preview');
					return next;
				},
				{ preventScrollReset: true }
			);
		},
		[setSearchParams]
	);

	const closeDevice = useCallback(() => {
		setSearchParams(
			(previous) => {
				const next = new URLSearchParams(previous);
				next.delete('device');
				next.delete('deviceView');
				return next;
			},
			{ preventScrollReset: true, replace: true }
		);
	}, [setSearchParams]);

	const deviceControlFor = useCallback<DeviceControlResolver>(
		(action, targetKey) => (LOCAL_DEVICE_ACTIONS.has(action) ? localDeviceControlFor(action, targetKey) : serverDeviceControlFor(action, targetKey)),
		[localDeviceControlFor, serverDeviceControlFor]
	);

	const onDeviceAction = useCallback(
		(intent: DeviceActionIntent) => {
			if (LOCAL_DEVICE_ACTIONS.has(intent.action)) executeLocalDeviceAction(intent);
			else void executeServerDeviceAction(intent);
		},
		[executeLocalDeviceAction, executeServerDeviceAction]
	);

  const navigateToFolder = useCallback(
    (targetFolderId: string | null) => {
      setSelection(new Set());
      anchorRef.current = null;
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (targetFolderId) next.set('folder', targetFolderId);
          else next.delete('folder');
          if (builderMode) next.set('kind', 'all');
          next.delete('q');
          next.delete('preview');
          next.delete('libraryArchive');
					next.delete('device');
          return next;
        },
        { preventScrollReset: true }
      );
    },
    [setSearchParams, builderMode]
  );

  const closePreview = useCallback(() => {
    setPreviewThing(null);
    if (previewParam) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('preview');
          return next;
        },
        { preventScrollReset: true, replace: true }
      );
    }
  }, [previewParam, setSearchParams]);

  const refreshAfterMutation = useCallback(
    (touchedFolderKeys: Iterable<string | null>) => {
      const keys = new Set<string>([currentKey]);
      for (const key of touchedFolderKeys) keys.add(folderKeyOf(key));
      for (const key of keys) {
        if (fetchSeqRef.current[key]) fetchFolder(key === 'root' ? null : key);
      }
    },
    [currentKey, fetchFolder]
  );

  // Owners open saved Builder content in its editor. Other Things retain
  // their readable page; ordinary folders navigate within the current view.
  // The PreviewModal stays the explicit quick-look ('preview' / ?preview=).
  const openThing = useCallback(
    (thing: ThingsThing) => {
      if (thing.libraryArchivePresentation === 'metadata') return;
      if (locationPicker) {
        if (isFolder(thing)) navigateToFolder(thing.id);
        else setPreviewThing(thing);
        return;
      }
      const launchHref = builderMode ? builderAppLaunchHref(thing) : null;
      if (launchHref) { navigate(launchHref); return; }

      const builderHref = thingBuilderHref(thing, user?.id);
      if (builderHref) { navigate(builderHref); return; }
      if (isFolder(thing)) {
        navigateToFolder(thing.id);
        return;
      }
      navigate(thingBrowseHref(thing, searchParams.toString(), user?.id));
    },
    [navigate, navigateToFolder, searchParams, user?.id, locationPicker, builderMode]
  );

  const toggleSelect = useCallback((thing: ThingsThing) => {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(thing.id)) next.delete(thing.id);
      else next.add(thing.id);
      return next;
    });
    anchorRef.current = thing.id;
  }, []);

  const clickSelect = useCallback(
    (thing: ThingsThing, event: React.MouseEvent) => {
      if (event.metaKey || event.ctrlKey) {
        toggleSelect(thing);
        return;
      }
      if (event.shiftKey && anchorRef.current) {
        const order = selectionOrderRef.current.map((entry) => entry.id);
        const from = order.indexOf(anchorRef.current);
        const to = order.indexOf(thing.id);
        if (from !== -1 && to !== -1) {
          const [lo, hi] = from < to ? [from, to] : [to, from];
          setSelection(new Set(order.slice(lo, hi + 1)));
          return;
        }
      }
      if (event.shiftKey) toggleSelect(thing);
      else openThing(thing);
    },
    [openThing, toggleSelect]
  );

  const selectAll = useCallback(() => {
		setSelection(prev => selectionOrderRef.current.length && selectionOrderRef.current.every(thing => prev.has(thing.id)) ? new Set() : new Set(selectionOrderRef.current.map(thing => thing.id)));
  }, []);

	const copyToClipboard = useCallback((mode: 'copy' | 'cut', ids: string[]) => {
      if (!ids.length) return;
      transferOperation.current?.abort();
      const controller = new AbortController();
      transferOperation.current = controller;
      const ownerId = recordingOwner.current;
      const ticket = transferIntent.ticket(ownerId, destinationKey);
      const bundle = apiRef.current.v1.things.export({ ids }, { signal: controller.signal }).then(async (result) => {
        if (!result?.ok) throw new Error(result?.error || 'Export failed');
        const value = await bundleFromPlan(result.plan, { originalStream: true, signal: controller.signal });
        controller.signal.throwIfAborted();
        return value;
      });
      // Invoke synchronously in the gesture, before the export promise resolves.
      void writeTransferClipboard(bundle, controller.signal).then(async (text) => {
        const digest = await transferChecksum(new TextEncoder().encode(text));
        if (controller.signal.aborted || recordingOwner.current !== ownerId) return;
        if (mode === 'cut') {
          if (!transferIntent.record(ticket, digest, ids)) return;
        } else transferIntent.clear();
        setClipboard({ mode, ids });
        lopuRef.current({ title: mode === 'copy' ? `Copied ${ids.length} 📋` : `Cut ${ids.length} ✂️`,
          description: 'Copied portable content to your clipboard. Paste in Things to import; cut moves only within this workspace.', status: 'success' });
      }).catch((error) => {
        const cancelled = controller.signal.aborted;
        controller.abort();
        if (!cancelled && recordingOwner.current === ownerId) lopuRef.current({ title: 'Could not copy', description: error instanceof Error ? error.message : 'Use Download instead.', status: 'error' });
      });
	}, [destinationKey]);

	const runBulk = useCallback(async (op: 'move' | 'copy' | 'delete', ids: string[], destination?: string | null) => {
      try {
        const resp = await apiRef.current.v1.things.bulk({ op, ids, folderId: destination ?? null });
        const results: { id: string; ok: boolean; error?: string; newId?: string }[] = resp?.results || [];
        const failures = results.filter((entry) => !entry.ok);
        return { ok: true as const, succeeded: resp?.succeeded || 0, failures, results };
      } catch (err: any) {
        lopuRef.current({ title: 'That didn’t work 😔', description: err?.error || undefined, status: 'error' });
        return { ok: false as const, succeeded: 0, failures: [], results: [] };
      }
	}, []);

  const summarize = useCallback((verb: string, succeeded: number, failures: { error?: string }[]) => {
    if (!failures.length) {
      lopuRef.current({ title: `${verb} ${succeeded} ✨`, status: 'success', duration: 6000 });
    } else {
      lopuRef.current({
        title: `${verb} ${succeeded}, ${failures.length} skipped`,
        description: failures[0]?.error,
        status: failures.length && !succeeded ? 'error' : 'info'
      });
    }
  }, []);

  const sourceKeysOf = useCallback(
    (ids: string[]): (string | null)[] => {
      const idSet = new Set(ids);
      const keys: (string | null)[] = [];
      for (const [key, things] of Object.entries(folderPages)) {
        if (things.some((thing) => idSet.has(thing.id))) keys.push(key === 'root' ? null : key);
      }
      return keys;
    },
    [folderPages]
  );

  // Files go to an import when every one is a Thingtime transfer, otherwise to
  // the upload dialog (photos, media, files and folders keep their paths).
  const receiveFiles = useCallback(async (files: File[], destination: string | null) => {
    if (!files.length) return;
    if (shouldTryTransferImport(files)) {
      try {
        const bundles = await readTransferFiles(files, new AbortController().signal);
        setImportBundle(null); setImportBundles(bundles); setImportDestination(destination); setImportOpen(true);
        return;
      } catch { /* not a Thingtime transfer: store the files themselves */ }
    }
    setUpload((current) => current && current.folderId === destination ? { ...current, files: [...current.files, ...files] } : { files, folderId: destination });
  }, []);

  const pasteClipboardTo = useCallback(
    async (destination: string | null, pastedText?: string) => {
      if (pastedText === undefined) {
        // A menu Paste reads the system clipboard; images and files upload.
        let content: PastedContent | null = null;
        try { content = navigator.clipboard?.read ? await pastedContentFromClipboardItems(await navigator.clipboard.read()) : null; }
        catch { content = null; }
        if (content?.files.length) { void receiveFiles(content.files, destination); return; }
        if (content?.text) pastedText = content.text;
        else if (!content) {
          try { pastedText = await navigator.clipboard.readText(); }
          catch { setPasteOpen(true); return; }
        }
        if (!pastedText) { setPasteOpen(true); return; }
      }
      const ownerId = recordingOwner.current;
      transferOperation.current?.abort();
      const controller = new AbortController();
      transferOperation.current = controller;
      try {
        const text = pastedText ?? await navigator.clipboard.readText();
        if (text.length > MAX_CLIPBOARD_BYTES) throw new Error('Clipboard content is too large. Import the ZIP file instead.');
        const digest = await transferChecksum(new TextEncoder().encode(text));
        if (controller.signal.aborted || recordingOwner.current !== ownerId) return;
        const cut = transferIntent.match(ownerId, digest, destinationKey);
        if (cut) {
          const ids = [...cut.ids];
          const result = await runBulk('move', ids, destination);
          if (!result.ok || recordingOwner.current !== ownerId) return;
          summarize('Moved', result.succeeded, result.failures);
          const succeeded = new Set(result.results.filter((entry) => entry.ok).map((entry) => entry.id));
          const remaining = ids.filter((id) => !succeeded.has(id));
          setClipboard(remaining.length ? { mode: 'cut', ids: remaining } : null);
          transferIntent.settle(cut, [...succeeded]);
          setSelection(new Set()); refreshAfterMutation([...sourceKeysOf(ids), destination]);
        } else {
          let bundle: TransferBundle;
          try { bundle = await readTransferClipboard(text, controller.signal); }
          catch (cause) {
            if (controller.signal.aborted || recordingOwner.current !== ownerId) return;
            setPastedText({ text, reason: cause instanceof Error ? cause.message : 'not a Thingtime transfer', folderId: destination });
            return;
          }
          if (controller.signal.aborted || recordingOwner.current !== ownerId) return;
          setImportBundle(bundle); setImportDestination(destination); setImportOpen(true);
        }
      } catch (error) {
        if (!controller.signal.aborted && recordingOwner.current === ownerId) lopuRef.current({ title: 'Could not paste', description: error instanceof Error ? error.message : 'Choose a Thingtime transfer file instead.', status: 'error' });
      }
    },
    [destinationKey, refreshAfterMutation, runBulk, sourceKeysOf, summarize]
  );

  const pasteClipboard = useCallback(() => pasteClipboardTo(folderId), [folderId, pasteClipboardTo]);
  const receiveContent = useCallback((content: PastedContent) => {
    setPasteOpen(false);
    if (content.files.length) void receiveFiles(content.files, folderId);
    else if (content.text) void pasteClipboardTo(folderId, content.text);
  }, [folderId, pasteClipboardTo, receiveFiles]);
  const pickFiles = useCallback(() => filesInput.current?.click(), []);
  const pickFolder = useCallback(() => folderInput.current?.click(), []);
  const savePastedText = useCallback(async () => {
    if (!pastedText) return;
    await apiRef.current.v1.things.create({ thingtime: ['data'], crystal: pastedTextCrystal(pastedText.text), folderId: pastedText.folderId, visibility: 'private' });
    refreshAfterMutation([pastedText.folderId]);
    lopuRef.current({ title: 'Text saved', status: 'success', duration: 4000 });
  }, [pastedText, refreshAfterMutation]);

  // one-click Duplicate: bulk-copy each target into ITS OWN folder (beside the
  // original — NOT the browsed folder, which can differ when acting on search
  // results or ancestor columns), no clipboard round-trip. Originals are
  // untouched — the copy op mints NEW things through the real create path. The
  // response's per-item newIds let the copies paint instantly with REAL server
  // ids (createFolder pattern, never phantom rows) into the source folder's
  // page; the refetch right after reconciles authoritative crystals and order.
  const duplicateThings = useCallback(
    async (targets: ThingsThing[]) => {
      if (!targets.length) return;
      // one bulk copy per source folder, so every copy lands beside its original
      const groups = new Map<string | null, ThingsThing[]>();
      for (const thing of targets) {
        const sourceFolderId = thing.folderId ?? null;
        const group = groups.get(sourceFolderId);
        if (group) group.push(thing);
        else groups.set(sourceFolderId, [thing]);
      }
      let succeeded = 0;
      const failures: { error?: string }[] = [];
      let anyOk = false;
      const now = new Date().toISOString();
      for (const [sourceFolderId, group] of groups) {
        const result = await runBulk('copy', group.map((thing) => thing.id), sourceFolderId);
        if (!result.ok) continue; // runBulk already toasted the transport error
        anyOk = true;
        succeeded += result.succeeded;
        failures.push(...result.failures);
        const newIdBySource = new Map(
          result.results.filter((entry) => entry.ok && entry.newId).map((entry) => [entry.id, entry.newId as string])
        );
        if (!newIdBySource.size) continue;
        const copies: ThingsThing[] = group
          .filter((thing) => newIdBySource.has(thing.id))
          .map((thing) => ({
            ...thing,
            id: newIdBySource.get(thing.id) as string,
            folderId: sourceFolderId,
            // mirror the server's top-level copy naming (Copy of X for named
            // things) so the instant paint matches what the refetch confirms
            crystal:
              typeof thing.crystal?.name === 'string' && thing.crystal.name.trim()
                ? { ...thing.crystal, name: `Copy of ${thing.crystal.name}`.slice(0, 120) }
                : thing.crystal,
            createdAt: now,
            updatedAt: now
          }));
        const paintKey = folderKeyOf(sourceFolderId);
        setFolderPages((prev) => ({ ...prev, [paintKey]: dedupeById([...copies, ...(prev[paintKey] || [])]) }));
        rememberFolderMeta(copies);
      }
      if (!anyOk) return;
      summarize('Duplicated', succeeded, failures);
      setSelection(new Set());
      refreshAfterMutation([...groups.keys()]);
      // the search overlay hides folder pages — re-run the active search so the
      // fresh "Copy of X" rows show up where the user is actually looking
      if (searchMode) setSearchSeq((seq) => seq + 1);
    },
    [refreshAfterMutation, rememberFolderMeta, runBulk, searchMode, summarize]
  );

  // one move path for the Move dialog, drag-and-drop, and cut-paste-into
  const moveIdsTo = useCallback(
    async (ids: string[], destination: string | null) => {
      if (!ids.length) return false;
      const sources = sourceKeysOf(ids);
      const result = await runBulk('move', ids, destination);
      if (!result.ok) return false;
      summarize('Moved', result.succeeded, result.failures);
      setSelection(new Set());
      refreshAfterMutation([...sources, destination]);
      return true;
    },
    [refreshAfterMutation, runBulk, sourceKeysOf, summarize]
  );

  const deleteConfirmed = useCallback(async () => {
    const ids = deleteThings.map((thing) => thing.id);
    if (!ids.length) return false;
    const sources = sourceKeysOf(ids);
    // optimistic: rows vanish immediately, the refetch reconciles
    setFolderPages((prev) => {
      const next: typeof prev = {};
      const idSet = new Set(ids);
      for (const [key, things] of Object.entries(prev)) next[key] = things.filter((thing) => !idSet.has(thing.id));
      return next;
    });
    setSelection(new Set());
    const managed = deleteThings.filter((thing) => ['chat-archive', 'attachment', 'theme', 'feed-algorithm', 'file'].includes(thing.thingtime[0]));
    const managedIds = new Set(managed.map((thing) => thing.id));
    const ordinaryIds = ids.filter((id) => !managedIds.has(id));
    const result = ordinaryIds.length ? await runBulk('delete', ordinaryIds) : { ok: true, succeeded: 0, failures: [] };
    const failures = [...result.failures];
    let succeeded = result.succeeded;
    for (const thing of managed) {
      try {
        if (!archiveScope || deviceFolderScope.current.ownerId !== archiveScope || deviceFolderScope.current.dataPlane !== 'home')
          throw new Error('The selected account or library changed.');
        const options = { expectedActor: archiveScope, expectedApiOrigin: window.location.origin, expectedDataPlane: 'home' };
        const requests = apiRef.current.v1;
        switch (thing.thingtime[0]) {
          case 'file':
            await relocateCloudFilesystemFile(thing, archiveScope, thing.folderId, true, AbortSignal.timeout(60_000));
            break;
          case 'attachment':
            await requests.attachments.remove({ id: thing.id, targetId: thing.targetId || undefined }, options);
            break;
          case 'theme':
            await requests.themes.remove({ id: thing.id }, options);
            break;
          case 'feed-algorithm':
            await requests.algorithms.remove({ id: thing.id }, options);
            break;
          default:
            await requests.things.remove({ id: thing.id }, options);
        }
        succeeded++;
      } catch (cause) {
        failures.push({ error: cause instanceof Error ? cause.message : 'Could not delete the Thing.' });
      }
    }
    if (result.ok || managed.length) summarize('Deleted', succeeded, failures);
    refreshAfterMutation(sources);
    return result.ok;
  }, [archiveScope, deleteThings, refreshAfterMutation, runBulk, sourceKeysOf, summarize]);

  const confirmDeviceDelete = useCallback(async () => {
    if (!pendingDeviceDelete) return false;
    const { id, ownerId } = pendingDeviceDelete;
    try {
      await apiRef.current.v1.deleteDevice(id, { expectedActor: ownerId, expectedApiOrigin: window.location.origin });
      if (deviceFolderScope.current.ownerId === ownerId) {
        // Drain a list request that may have started before the deletion.
        await refreshDevices();
        if (mounted.current && deviceFolderScope.current.ownerId === ownerId) {
          void refreshDevices();
          if (deviceParam === id) closeDevice();
          lopuRef.current({ title: 'Device deleted', status: 'success' });
        }
      }
      return true;
    } catch (cause) {
      if (mounted.current && deviceFolderScope.current.ownerId === ownerId)
        lopuRef.current({ title: 'Could not delete the device', description: cause instanceof Error ? cause.message : 'Refresh the device list and retry.', status: 'error' });
      return false;
    }
  }, [closeDevice, deviceParam, mounted, pendingDeviceDelete, refreshDevices]);

  const moveConfirmed = useCallback(
    async (destination: string | null) => {
      const ids = selectedThings.length ? selectedThings.map((thing) => thing.id) : previewThing ? [previewThing.id] : [];
      return moveIdsTo(ids, destination);
    },
    [moveIdsTo, previewThing, selectedThings]
  );

  // audience changes ride the bulk share op (per-item server results; folders
  // optionally flow the acl to everything inside)
  const shareApplied = useCallback(
    async (acl: string[], recursive: boolean) => {
      const targets = shareThings;
      if (!targets.length) return false;
      try {
        const resp = await apiRef.current.v1.things.bulk({
          op: 'share',
          ids: targets.map((thing) => thing.id),
          acl,
          recursive
        });
        const results: any[] = resp?.results || [];
        const failures = results.filter((entry) => !entry.ok);
        const inside = results.reduce((sum, entry) => sum + (entry.applied || 0), 0);
        const skippedInside = results.reduce((sum, entry) => sum + (entry.skipped || 0), 0);
        summarize('Updated audience for', resp?.succeeded || 0, failures);
        if (recursive && (inside || skippedInside)) {
          lopuRef.current({
            title: `Audience flowed to ${inside} thing${inside === 1 ? '' : 's'} inside 📂`,
						description: skippedInside ? `${skippedInside} skipped (attached things keep inheriting their target’s audience).` : undefined,
            status: 'info',
            duration: 6000
          });
        }
        // recursive shares touch the folders' own listings too, not just the
        // folders' parents — refresh both (already-fetched keys only)
        refreshAfterMutation([
          ...sourceKeysOf(targets.map((thing) => thing.id)),
          ...(recursive ? targets.filter(isFolder).map((thing) => thing.id) : [])
        ]);
        return failures.length === 0;
      } catch (err: any) {
        lopuRef.current({ title: 'That didn’t work 😔', description: err?.error || undefined, status: 'error' });
        return false;
      }
    },
    [refreshAfterMutation, shareThings, sourceKeysOf, summarize]
  );

  const renameApplied = useCallback(
    async (thing: ThingsThing, name: string) => {
      // optimistic rename, revert-by-refetch on failure
      setFolderPages((prev) => {
        const next: typeof prev = {};
        for (const [key, things] of Object.entries(prev)) {
					next[key] = things.map((entry) => (entry.id === thing.id ? { ...entry, crystal: { ...entry.crystal, ...thingRenameCrystal(entry, name) } } : entry));
        }
        return next;
      });
      if (isFolder(thing)) {
        setFolderMeta((prev) => ({ ...prev, [thing.id]: { ...(prev[thing.id] || { folderId: thing.folderId }), name } }));
      }
      try {
        // The selected adapter validates local writes and negotiates remote
        // capabilities only when it actually sends an account request.
        const response = isManagedLibraryThing(thing)
          ? await apiRef.current.v1.things.renameLibrary({ id: thing.id, displayTitle: name, expectedUpdatedAt: thing.updatedAt })
          : thing.thingtime.includes('attachment')
          ? await apiRef.current.v1.attachments.annotate({ id: thing.id, title: name })
          : await apiRef.current.v1.things.update({ id: thing.id, crystal: thingRenameCrystal(thing, name) });
        if (response?.ok === false) throw new Error(response.error || 'Rename failed');
        setSearchResults(previous => previous?.map(entry => entry.id === thing.id ? { ...entry, crystal: { ...entry.crystal, ...thingRenameCrystal(entry, name) } } : entry) || null);
        lopuRef.current({ title: 'Renamed ✏️', status: 'success', duration: 4000 });
        return true;
      } catch (err: any) {
        lopuRef.current({ title: 'Rename failed 😔', description: err?.error || err?.message || undefined, status: 'error' });
        refreshAfterMutation(sourceKeysOf([thing.id]));
        return false;
      }
    },
    [refreshAfterMutation, sourceKeysOf]
  );

  const createFolder = useCallback(
    async (name: string, icon: string) => {
      try {
        const resp = await apiRef.current.v1.things.create({
          thingtime: builderMode ? ['folder', BUILDER_THING_KIND] : ['folder'],
          crystal: { name, ...(icon ? { icon } : {}) },
          folderId: newFolderParent
        });
        const thing: ThingsThing | undefined = resp?.thing;
        if (thing) {
          setFolderPages((prev) => ({ ...prev, [folderKeyOf(newFolderParent)]: dedupeById([thing, ...(prev[folderKeyOf(newFolderParent)] || [])]) }));
          rememberFolderMeta([thing]);
        }
        lopuRef.current({ title: `Folder “${name}” created 📁`, status: 'success', duration: 5000 });
        return true;
      } catch (err: any) {
        lopuRef.current({ title: 'Couldn’t create the folder 😔', description: err?.error || undefined, status: 'error' });
        return false;
      }
    },
    [newFolderParent, rememberFolderMeta, builderMode]
  );

  const saveBuilderApp = useCallback(async (draft: { name: string; description: string; icon: string; iconUrl: string; metadata: Record<string, unknown> }) => {
    if (!builderMode) throw new Error('Builder apps are available in Builder.');
    const existing = builderAppDialog && builderAppDialog !== 'new' ? builderAppDialog : null;
    const crystal = { name: draft.name, description: draft.description, icon: draft.icon, iconUrl: draft.iconUrl, metadata: draft.metadata, builderApp: true };
    const resp = existing
      ? await apiRef.current.v1.things.update({ id: existing.id, crystal, expectedUpdatedAt: existing.updatedAt })
      : await apiRef.current.v1.things.create({ thingtime: ['folder'], crystal, folderId: null, acl: ['tt:user'] });
    if (!resp?.ok) throw new Error(resp?.error || 'Could not save the Builder app.');
    const thing: ThingsThing | undefined = resp.thing;
    if (thing) {
      setFolderPages(previous => ({ ...previous, root: dedupeById([thing, ...(previous.root || []).filter(item => item.id !== thing.id)]) }));
      rememberFolderMeta([thing]);
    }
    lopuRef.current({ title: existing ? 'App updated' : 'App created', status: 'success' });
  }, [builderMode, builderAppDialog, rememberFolderMeta]);

  const creatingBuilderPage = useRef(false);
  const createBuilderPage = useCallback(async (parentId: string | null) => {
    if (creatingBuilderPage.current) return;
    creatingBuilderPage.current = true;
    try {
      const response = await apiRef.current.v1.things.create({ thingtime: ['webpage'], crystal: { name: 'Untitled page', version: 1, blocks: [] }, folderId: parentId, acl: ['tt:user'] });
      if (!mounted.current) return;
      if (!response?.ok || !response?.thing?.id) throw new Error(response?.error || 'Could not create the page.');
      navigate(`/builder?page=${encodeURIComponent(response.thing.id)}`);
    } catch (failure) {
      if (mounted.current) lopuRef.current({ title: 'Could not create the page', description: failure instanceof Error ? failure.message : undefined, status: 'error' });
    } finally {
      creatingBuilderPage.current = false;
    }
  }, [mounted, navigate]);

  const copyLink = useCallback(async (thing: ThingsThing) => {
    const url = `${window.location.origin}${homeView ? thingBrowseHref(thing, searchParams.toString()) : thingShareLink(thing)}`;
    try {
      await navigator.clipboard.writeText(url);
      lopuRef.current({
        title: thing.acl.includes('tt:hidden') ? 'Secret link copied 🕵️' : 'Link copied 🔗',
        description: url,
        status: 'success',
        duration: 5000
      });
    } catch {
      lopuRef.current({ title: 'Couldn’t copy the link', description: url, status: 'error' });
    }
  }, [homeView, searchParams]);

  const sendRecording = useCallback(async (thing: ThingsThing) => {
    const ownerId = recordingOwner.current;
    if (!ownerId || recordingHandoffBusy.current) return;
    if (homeView && selectedPlane !== 'home') {
      lopuRef.current({ title: 'Select home before sending this recording', description: 'Local home browsing does not change the connected database.', status: 'error' });
      return;
    }
    recordingHandoffBusy.current = true;
    try {
      const sent = await sendRecordingThingToLopu(thing, ownerId, {
        origin: window.location.origin, activeOwner: () => recordingOwner.current,
        confirm: (message) => window.confirm(message), fetch: window.fetch.bind(window)
      });
      if (sent && recordingOwner.current === ownerId) lopuRef.current({ title: 'Recording sent to Lopu 🦄',
        description: 'Follow transcription and the linked conversation in Recording activity.', status: 'success', link: { label: 'Recording activity', href: '/lopu/recordings' } });
    } catch (error) {
      if (recordingOwner.current === ownerId) lopuRef.current({ title: 'Recording needs attention',
        description: error instanceof Error ? error.message : 'Check Recording activity before retrying.', status: 'error', link: { label: 'Recording settings', href: '/lopu/recordings' } });
    } finally { recordingHandoffBusy.current = false; }
  }, [homeView, selectedPlane]);

  useEffect(() => {
    const onArchived = (event: Event) => {
      const detail = (event as CustomEvent<ThingArchiveChanged>).detail;
      if (!detail || detail.origin !== window.location.origin || detail.ownerId !== user?.id ||
          detail.dataPlane !== dataPlane || !Array.isArray(detail.ids)) return;
      const ids = new Set(detail.ids);
      if (detail.archived !== archiveOnly) {
        setFolderPages(previous => Object.fromEntries(Object.entries(previous).map(([key, entries]) =>
          [key, entries.filter(entry => !ids.has(entry.id))])));
        setSearchResults(previous => previous?.filter(entry => !ids.has(entry.id)) || null);
        setSelection(previous => new Set([...previous].filter(id => !ids.has(id))));
      }
      refreshAfterMutation(sourceKeysOf(detail.ids));
      setSearchSeq(previous => previous + 1);
    };
    window.addEventListener(THING_ARCHIVE_CHANGED, onArchived);
    return () => window.removeEventListener(THING_ARCHIVE_CHANGED, onArchived);
  }, [user?.id, dataPlane, archiveOnly, refreshAfterMutation, sourceKeysOf]);

  const libraryArchiveBusy = useRef(false);
  const changeLibraryArchive = useCallback(async (group: ThingsThing[], action: 'archive' | 'restore') => {
    if (!archiveScope || libraryArchiveBusy.current) return;
    const scope = { expectedActor: archiveScope, expectedApiOrigin: window.location.origin, expectedDataPlane: 'home' };
    const stillInScope = () => mounted.current && deviceFolderScope.current.ownerId === archiveScope &&
      deviceFolderScope.current.dataPlane === 'home' && window.location.origin === scope.expectedApiOrigin;
    const ids = group.map(thing => thing.id);
    const completed = new Set<string>();
    let skipped = 0, failure: string | undefined;
    libraryArchiveBusy.current = true;
    setLibraryArchivePending(true);
    try {
      for (let offset = 0; offset < ids.length && stillInScope(); offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        const response = await apiRef.current.v1.things.bulk({ op: action, ids: batch }, scope);
        if (!response?.ok || !Array.isArray(response.results)) throw new Error(response?.error || 'The change could not be confirmed.');
        for (const result of response.results) {
          if (result.ok && batch.includes(result.id)) completed.add(result.id);
          else { skipped++; failure ||= result.error; }
        }
      }
    } catch (error: any) {
      failure = error?.error || error?.message || 'The change could not be confirmed.';
    } finally {
      libraryArchiveBusy.current = false;
      if (stillInScope()) setLibraryArchivePending(false);
    }
    if (!stillInScope()) return;
    const reconcile = (entries: ThingsThing[]) => entries.filter(entry => !completed.has(entry.id));
    if (completed.size) {
      setFolderPages(previous => Object.fromEntries(Object.entries(previous).map(([key, entries]) => [key, reconcile(entries)])));
      setSearchResults(previous => previous ? reconcile(previous) : null);
      setSelection(previous => new Set([...previous].filter(id => !completed.has(id))));
      if (anchorRef.current && completed.has(anchorRef.current)) anchorRef.current = null;
      requestAnimationFrame(() => {
        const focused = document.activeElement;
        // Builder Thingtime's page draws its own heading.
        if (stillInScope() && (!focused || focused === document.body)) (libraryHeadingRef.current || document.querySelector<HTMLElement>('.ttShellThingsPage h1'))?.focus();
      });
    }
    if (!completed.size) {
      refreshAfterMutation([...sourceKeysOf(ids), ...group.map(thing => thing.folderId)]);
      setSearchSeq(previous => previous + 1);
    }
    if (completed.size) window.dispatchEvent(new CustomEvent<ThingArchiveChanged>(THING_ARCHIVE_CHANGED, {
      detail: { origin: scope.expectedApiOrigin, ownerId: archiveScope, dataPlane: 'home', ids: [...completed], archived: action === 'archive' }
    }));
    const verb = action === 'archive' ? 'Archived' : 'Restored';
    if (failure || skipped) {
      lopuRef.current({ title: completed.size ? `${verb} ${completed.size} of ${ids.length}` : action === 'archive' ? 'Could not archive' : 'Could not restore',
        description: failure, status: completed.size ? 'info' : 'error' });
    } else {
      lopuRef.current({ title: completed.size === 1 ? `${verb} Thing` : `${verb} ${completed.size} Things`, status: 'success' });
    }
  }, [archiveScope, mounted, refreshAfterMutation, sourceKeysOf]);
  const libraryHeadingRef = useRef<HTMLHeadingElement>(null);

  const onItemAction = useCallback(
    (thing: ThingsThing, action: ThingsItemAction) => {
      if (homeView && selectedPlane !== 'home' && ['download-archive', 'share-download-link'].includes(action)) {
        lopuRef.current({ title: 'Select home for account download links', description: 'Use Download for a portable device copy.', status: 'error' });
        return;
      }
      const group = selection.has(thing.id) && selection.size > 1 ? selectedThings : [thing];
      switch (action) {
        case 'share-preview': if (canUseAccountLinks) openSharePreview(thingShareLink(thing)); break;
        case 'history': openThingHistory(thing.id, thing.thingtime, homeView ? 'home' : undefined); break;
        case 'open-builder': { const href = thingBuilderHref(thing, user?.id); if (href) navigate(href); break; }
        case 'open-live': { const href = thingLiveHref(thing); if (href) navigate(href); break; }
        case 'edit-definition':
          if (builderMode && thing.thingtime.includes('component') && thing.author?.id === user?.id) setDefinitionThingId(thing.id);
          break;
        case 'download':
          setExportIds(group.map((entry) => entry.id));
          break;
        case 'download-archive':
          void archive.download(thing.id, archiveNounForKinds(thing.thingtime) || 'post');
          break;
        case 'share-download-link':
          void archive.shareLink(thing.id, archiveNounForKinds(thing.thingtime) || 'post');
          break;
        case 'send-to-lopu':
          void sendRecording(thing);
          break;
        case 'open':
          openThing(thing);
          break;
        case 'preview':
          setPreviewThing(thing);
          break;
        case 'storage-placement':
          if (canUseAccountLinks) navigate(thingStorageHref(thing.id, { archive: thing.thingtime.includes('chat-archive'), dataPlane, fromThings: true }));
          break;
        case 'inspect':
          navigate(thingInspectHref(thing.id, searchParams.toString()));
          break;
        case 'paste-into':
          pasteClipboardTo(thing.id);
          break;
        case 'rename':
        case 'edit':
          if (builderMode && isBuilderApp(thing)) setBuilderAppDialog(thing);
          else setRenameThing(thing);
          break;
        case 'archive':
        case 'restore':
          if (libraryActionFor(thing) === action) void changeLibraryArchive(group, action);
          break;
        case 'move':
          setSelection(new Set(group.map((entry) => entry.id)));
          if (builderMode) setAssignOpen(true);
          else setMoveOpen(true);
          break;
        case 'share':
          setShareThings(group);
          break;
        case 'copy':
          // folders copy their whole subtree server-side (bounded, honest)
					copyToClipboard(
						'copy',
						group.map((entry) => entry.id)
					);
          break;
        case 'cut':
					copyToClipboard(
						'cut',
						group.map((entry) => entry.id)
					);
          break;
        case 'duplicate':
          // server-side per-item results skip uncopyable kinds honestly
          duplicateThings(group);
          break;
        case 'copyLink':
          copyLink(thing);
          break;
        case 'delete':
          setDeleteThings(group);
          break;
      }
    },
    [dataPlane, changeLibraryArchive, libraryActionFor, archive, copyLink, copyToClipboard, duplicateThings, openThing, selectedThings, selection, sendRecording, navigate, pasteClipboardTo, homeView, selectedPlane, searchParams, builderMode, user?.id, canUseAccountLinks]
  );

  // ------------------------------------------------------------------ drag & drop

  const onItemDragStart = useCallback(
    (thing: ThingsThing, event: React.DragEvent) => {
      const ids = selection.has(thing.id) && selection.size > 1 ? [...selection] : [thing.id];
      if (!selection.has(thing.id)) {
        setSelection(new Set([thing.id]));
        anchorRef.current = thing.id;
      }
      draggingIdsRef.current = ids;
      event.dataTransfer.effectAllowed = 'move';
      // some browsers need data set for the drag to start at all
      event.dataTransfer.setData('text/plain', `${ids.length} thing${ids.length === 1 ? '' : 's'}`);
    },
    [selection]
  );

  const onItemDragEnd = useCallback(() => {
    draggingIdsRef.current = [];
    setDropTarget(undefined);
  }, []);

  const onFolderDragOver = useCallback((target: string | null, event: React.DragEvent) => {
    if (!draggingIdsRef.current.length) return;
    // a folder can't be dropped into itself (the server also cycle-checks
    // deeper descendants — this just keeps the obvious case from highlighting)
    if (target && draggingIdsRef.current.includes(target)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget((prev) => (prev === target ? prev : target));
  }, []);

  const onFolderDragLeave = useCallback((target: string | null) => {
    setDropTarget((prev) => (prev === target ? undefined : prev));
  }, []);

  const onFolderDrop = useCallback(
    (target: string | null, event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const ids = draggingIdsRef.current.filter((id) => id !== target);
      draggingIdsRef.current = [];
      setDropTarget(undefined);
      if (!ids.length) return;
      moveIdsTo(ids, target);
    },
    [moveIdsTo]
  );

  // ------------------------------------------------------------------ context menus

  // right-click a thing: select it (Finder semantics) and open the item menu
  // at the pointer. Text selections keep the browser menu (copy).
  const onItemContextMenu = useCallback(
    (thing: ThingsThing, event: React.MouseEvent) => {
      const domSelection = window.getSelection?.();
      if (domSelection && !domSelection.isCollapsed && domSelection.toString().length > 0) return;
      backgroundMenu.closeMenu();
      if (!selection.has(thing.id)) {
        setSelection(new Set([thing.id]));
        anchorRef.current = thing.id;
      }
      setMenuThing(thing);
      setMenuPinPath(currentPinPath);
      itemMenu.openAtPointer(event);
    },
    [backgroundMenu.closeMenu, currentPinPath, itemMenu.openAtPointer, selection] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // right-click the browse canvas (not an item): create/paste/arrange/select
  const backgroundFolder = useRef<string | null>(null);
  const onBackgroundContextMenu = useCallback(
    (event: React.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, [contenteditable="true"], [contenteditable=""]')) return;
      const domSelection = window.getSelection?.();
      if (domSelection && !domSelection.isCollapsed && domSelection.toString().length > 0) return;
      itemMenu.closeMenu();
      setMenuThing(null);
      const column = target?.closest?.('[data-pin-parent]');
      const parent = column?.getAttribute('data-pin-parent');
      backgroundFolder.current = parent == null ? folderId : parent || null;
      setMenuPinPath(parent !== undefined && parent !== null ? pathForFolder(parent || null) : currentPinPath);
      backgroundMenu.openAtPointer(event);
    },
    [backgroundMenu.openAtPointer, currentPinPath, folderId, itemMenu.closeMenu, pathForFolder] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Touch and pen: press and hold empty space for the same menu (Paste leads).
  // iOS fires no contextmenu on a long press, so time it from pointer events.
  const longPress = useRef<{ timer: number; x: number; y: number } | null>(null);
  const backgroundPressProps = useCallback((ownSpaceOnly: boolean) => {
    const cancel = () => { if (longPress.current) window.clearTimeout(longPress.current.timer); longPress.current = null; };
    return {
      onPointerDown: (event: React.PointerEvent) => {
        cancel();
        if (event.pointerType === 'mouse' || !event.isPrimary) return;
        const target = event.target as HTMLElement | null;
        if (!target?.closest || target.closest('[data-thing-id], [data-pin-id], [role="group"], [role="button"], button, a, input, textarea, select, label, [contenteditable]')) return;
        if (ownSpaceOnly && !target.closest('[data-user-things-background]')) return;
        const { clientX, clientY } = event;
        longPress.current = { x: clientX, y: clientY, timer: window.setTimeout(() => {
          longPress.current = null;
          onBackgroundContextMenu({ target, clientX, clientY, type: 'contextmenu', preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent);
        }, 500) };
      },
      onPointerMove: (event: React.PointerEvent) => {
        const press = longPress.current;
        if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      // No iOS text-selection callout on the browse canvas; fields keep theirs.
      sx: { '@media (pointer: coarse)': { WebkitTouchCallout: 'none', userSelect: 'none', '& input, & textarea, & [contenteditable]': { WebkitTouchCallout: 'default', userSelect: 'text' } } }
    };
  }, [onBackgroundContextMenu]);
  useEffect(() => () => { if (longPress.current) window.clearTimeout(longPress.current.timer); }, []);

	const onDeviceContextMenu = useCallback((deviceId: string, event: React.MouseEvent) => {
		closeItemMenu();
		closeBackgroundMenu();
		setMenuDeviceId(deviceId);
		event.preventDefault();
		event.stopPropagation();
		openDeviceMenu(browseMenuPosition(event));
	}, [closeItemMenu, closeBackgroundMenu, openDeviceMenu]);

  const menuActCount = menuThing && selection.has(menuThing.id) && selection.size > 1 ? selection.size : 1;

  // The shared lazy controller is an account API adapter. Device-only menus
  // keep their existing local/bulk handlers and never acquire remote actions.
  const scopeItemMenu = useCallback((model: ReturnType<typeof buildThingsItemMenu>) =>
    homeView || !canUseAccountLinks ? { ...model, subjectId: undefined } : model, [homeView, canUseAccountLinks]);

  const itemMenuModel = useMemo(
    () =>
			menuThing ? scopeItemMenu(buildThingsItemMenu({ thing: menuThing, actCount: menuActCount, clipboardCount: clipboard?.ids.length || 0, ownerId: user?.id, locationSearch: searchParams.toString(), builderMode, dataPlane, canUseAccountLinks, allowCreation: !archiveOnly, libraryAction: libraryActionFor(menuThing) })) : { sections: [] },
    [menuThing, menuActCount, clipboard?.ids.length, user?.id, searchParams, builderMode, dataPlane, canUseAccountLinks, archiveOnly, libraryActionFor, scopeItemMenu]
  );

  const onItemMenuAction = useCallback(
    ({ action }: ThingContextMenuAction) => {
      if (!menuThing) return;
      if (applyPinAction(menuThing, action.command as ThingsItemAction, menuPinPath || currentPinPath)) return;
      switch (action.command) {
        case 'history': openThingHistory(menuThing.id, menuThing.thingtime, homeView ? 'home' : undefined); break;
        case 'open-builder':
        case 'open-live': onItemAction(menuThing, action.command); break;
        case 'edit-definition': onItemAction(menuThing, 'edit-definition'); break;
        case 'storage-placement': onItemAction(menuThing, 'storage-placement'); break;
        case 'download':
          onItemAction(menuThing, 'download');
          break;
        case 'download-archive':
        case 'share-download-link':
          onItemAction(menuThing, action.command);
          break;
        case 'send-to-lopu':
          onItemAction(menuThing, 'send-to-lopu');
          break;
        case 'open':
          openThing(menuThing);
          break;
        case 'preview':
          setPreviewThing(menuThing);
          break;
        case 'inspect':
          onItemAction(menuThing, 'inspect');
          break;
        case 'share-preview':
          onItemAction(menuThing, 'share-preview');
          break;
        case 'copy-link':
          copyLink(menuThing);
          break;
        case 'rename':
        case 'edit':
          onItemAction(menuThing, 'rename');
          break;
        case 'archive':
        case 'restore':
          onItemAction(menuThing, action.command);
          break;
        case 'move':
          onItemAction(menuThing, 'move');
          break;
        case 'share':
          onItemAction(menuThing, 'share');
          break;
        case 'copy':
          onItemAction(menuThing, 'copy');
          break;
        case 'cut':
          onItemAction(menuThing, 'cut');
          break;
        case 'duplicate':
          onItemAction(menuThing, 'duplicate');
          break;
        case 'paste-into':
          pasteClipboardTo(menuThing.id);
          break;
        case 'delete':
          onItemAction(menuThing, 'delete');
          break;
      }
    },
    [copyLink, menuThing, onItemAction, openThing, pasteClipboardTo, homeView]
  );

  const backgroundMenuModel =       buildThingsBackgroundMenu({
        reorderPins: pins.enabled,
        clipboardCount: clipboard?.ids.length || 0,
        itemCount: selectionOrderRef.current.length,
        allowCreation: !archiveOnly,
        allowNewPage: !locationPicker,
        libraryNavigation: !locationPicker && !builderMode && !archiveOnly,
        sort,
        groupBy,
        view,
        displayMode
      });
  const menuDevice = deviceStore.devices.find((device) => device.deviceId === menuDeviceId)?.summary;
  const deviceMenuModel = menuDevice ? buildThingsDeviceMenu({
    deviceId: menuDevice.id,
    pinState: pins.enabled ? { pinned: currentPins.ids.includes(menuDevice.id) } : undefined,
    canDelete: devicesEnabled
  }) : { sections: [] };

  const onBackgroundMenuAction = useCallback(
    ({ action }: ThingContextMenuAction) => {
      const payload = (action.payload || {}) as {
        sort?: ThingsSort;
        groupBy?: ThingsGroupBy;
        view?: ThingsView;
        displayMode?: ThingsDisplayMode;
      };
      switch (action.command) {
        case 'reorder-pins': setReorderingPinPath(pinPathKey(menuPinPath || currentPinPath)); break;
        case 'import':
          setImportBundle(null); setImportDestination(folderId); setImportOpen(true);
          break;
        case 'new-page':
          void createBuilderPage(backgroundFolder.current);
          break;
        case 'new-folder':
          openNewFolder(folderId);
          break;
        case 'paste':
          pasteClipboard();
          break;
        case 'upload':
          pickFiles();
          break;
        case 'select-all':
          selectAll();
          break;
        case 'set-sort':
          if (payload.sort) setSort(payload.sort);
          break;
        case 'set-group':
          if (payload.groupBy) setGroupBy(payload.groupBy);
          break;
        case 'set-view':
          if (payload.view) setView(payload.view);
          break;
        case 'set-display':
          if (payload.displayMode) setDisplayMode(payload.displayMode);
          break;
      }
    },
    [createBuilderPage, currentPinPath, menuPinPath, folderId, openNewFolder, pasteClipboard, pickFiles, selectAll, setSort, setGroupBy, setView, setDisplayMode]
  );

  // context menus close on any outside press (their surfaces portal to <body>,
  // so this checks the class, not the React tree)
  useEffect(() => {
    if (!itemMenu.open && !backgroundMenu.open && !deviceMenu.open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('.thing-context-menu')) return;
      closeItemMenu();
      closeBackgroundMenu();
      closeDeviceMenu();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [itemMenu.open, backgroundMenu.open, deviceMenu.open, closeItemMenu, closeBackgroundMenu, closeDeviceMenu]);

  // ------------------------------------------------------------------ keyboard

  useEffect(() => {
    if (locationPicker) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialogOpen || itemMenu.open || backgroundMenu.open) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectAll();
      } else if (meta && event.key.toLowerCase() === 'c' && selection.size) {
        event.preventDefault();
        copyToClipboard('copy', [...selection]);
      } else if (meta && event.key.toLowerCase() === 'x' && selection.size) {
        event.preventDefault();
        copyToClipboard('cut', [...selection]);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selection.size) {
        event.preventDefault();
        setDeleteThings(selectedThings);
      } else if (event.key === 'Escape' && selection.size) {
        setSelection(new Set());
      }
    };
    // Native paste supplies the text without requiring clipboard-read permission.
    // Leave editable controls and other dialogs' clipboard handling untouched.
    const onPaste = (event: ClipboardEvent) => {
      if (archiveOnly || event.defaultPrevented || dialogOpen || itemMenu.open || backgroundMenu.open) return;
      const target = event.target as HTMLElement | null;
      // Paste can target a non-Element node (the document) when nothing is
      // focused; call closest() optionally so the listener cannot throw.
      if (target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')) return;
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length) { event.preventDefault(); void receiveFiles(files, folderId); return; }
      const text = event.clipboardData?.getData('text/plain');
      if (!text) return;
      event.preventDefault();
      void pasteClipboardTo(folderId, text);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('paste', onPaste); };
  }, [backgroundMenu.open, clipboard, copyToClipboard, dialogOpen, itemMenu.open, pasteClipboardTo, receiveFiles, folderId, selectAll, selectedThings, selection, locationPicker, archiveOnly]);

  // ------------------------------------------------------------------ render

  if (!user) {
    return (
      <Flex
        alignItems="center"
        background="var(--tt-surface, #fafafb)"
        justifyContent="center"
        minHeight="100vh"
        paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))"
        width="100%"
      >
        <Flex alignItems="center" direction="column" gap={4} paddingX={4} textAlign="center">
          <Text fontSize="42px">📦</Text>
          <Text fontSize="24px" fontWeight={700} sx={{ background: RAINBOW_TEXT, backgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            Your things live here
          </Text>
          <Text color="var(--tt-muted, #9a9aa6)" fontSize="14px" maxWidth="360px">
            Log in to collect, organise, and share everything you make on Thingtime.
          </Text>
          <Button
            as={RouterLink}
            size="sm"
            to="/login"
            background="var(--tt-accent, hotpink)"
            color="var(--tt-accent-contrast, #ffffff)"
            _hover={{ opacity: 0.9 }}
          >
            Log in 🗝️
          </Button>
        </Flex>
      </Flex>
    );
  }

  const eventlessItemContextMenu: ThingsItemHandlers['onItemContextMenu'] = (_thing, event) => { event.preventDefault(); event.stopPropagation(); };
  const itemHandlers: ThingsItemHandlers = {
    pinControlFor: thing => pinControl(thing.id, thingDisplayName(thing)),
    builderMode,
    ...(locationPicker ? { itemMenuFor: () => ({ sections: [] }) } : { itemMenuFor: (thing: ThingsThing) => scopeItemMenu(buildThingsItemMenu({ thing, actCount: selection.has(thing.id) ? Math.max(1, selection.size) : 1, clipboardCount: clipboard?.ids.length || 0, ownerId: user?.id, locationSearch: searchParams.toString(), builderMode, dataPlane, canUseAccountLinks, allowCreation: !archiveOnly, libraryAction: libraryActionFor(thing) })) }),
    itemHref: (thing: ThingsThing) => thing.libraryArchivePresentation === 'metadata' ? undefined : locationPicker ? (isFolder(thing) ? `?${new URLSearchParams({ ...Object.fromEntries(searchParams), folder: thing.id })}` : undefined) : (builderMode ? builderAppLaunchHref(thing) : null) || thingBrowseHref(thing, searchParams.toString(), user?.id),

    locationSearch: searchParams.toString(),
    clipboardCount: clipboard?.ids.length || 0,
    ownerId: user?.id,
    selected: selection,
    cutIds,
    isMobile,
    onItemClick: clickSelect,
    onItemOpen: openThing,
    onItemToggle: toggleSelect,
    onItemAction,
    onItemContextMenu: locationPicker ? eventlessItemContextMenu : onItemContextMenu,
    onItemDragStart: locationPicker ? () => {} : onItemDragStart,
    onItemDragEnd,
    dropTargetId: dropTarget,
    onFolderDragOver: locationPicker ? () => {} : onFolderDragOver,
    onFolderDragLeave: locationPicker ? () => {} : onFolderDragLeave,
    onFolderDrop: locationPicker ? () => {} : onFolderDrop
  };

  const treeDnd = { dropTargetId: dropTarget, onDragOver: locationPicker ? () => {} : onFolderDragOver, onDragLeave: locationPicker ? () => {} : onFolderDragLeave, onDrop: locationPicker ? () => {} : onFolderDrop };

  // drop-target props for the breadcrumb row (null = root)
  const crumbDropProps = (target: string | null) => ({
    onDragOver: (event: React.DragEvent) => onFolderDragOver(target, event),
    onDragLeave: () => onFolderDragLeave(target),
    onDrop: (event: React.DragEvent) => onFolderDrop(target, event),
    ...(dropTarget === target
			? {
					background: 'var(--tt-accent-soft, rgba(244, 114, 182, 0.14))',
					borderRadius: '6px',
					boxShadow: 'inset 0 0 0 2px var(--tt-accent, #f472b6)'
			  }
      : {})
  });

  const loading = archivePending || (loadingKeys.has(currentKey) && !folderPages[currentKey]);
	const deviceSurfaceLoading = devicesEnabled && kindFilter === 'all' && (searchMode || !folderId) && deviceStore.loading && !visibleDevices.length;
	const canPaintContent = !loading || visibleDevices.length > 0;
  const allSelected = selectionOrderRef.current.length > 0 && selectionOrderRef.current.every(thing => selection.has(thing.id));
  const moveDisabledIds = new Set(selectedThings.filter(isFolder).map((thing) => thing.id));
  // group-by renders one titled section per kind (grid/list; columns is
  // already hierarchical)
  const groupedSections = groupBy === 'kind' && view !== 'columns' ? groupThings(displayItems, groupBy) : null;
	const devicePresentation = {
    devicePinControlFor: (state: DeviceRuntimeState) => pinControl(state.deviceId, state.summary?.name || 'Device'),
		devices: visibleDevices,
    deviceFooter: (state: DeviceRuntimeState) => mobileSetupStatus && mobileSetupStatus.state !== 'paired' && mobileSetupStatus.deviceId === state.deviceId ? <Box padding={3}><MobileDeviceSetupEntry /></Box> : null,
    deviceSetup: devicesEnabled && !folderId && !searchMode && kindFilter === 'all' && mobileSetupStatus && mobileSetupStatus.state !== 'paired' && !visibleDevices.some(state => state.deviceId === mobileSetupStatus.deviceId) ? <Box><Text fontWeight={600} marginBottom={2}>This device</Text><MobileDeviceSetupEntry /></Box> : null,
		deviceCounts: deviceStore.countsById,
		selectedDeviceId: deviceParam || selectedDevice,
		deviceMenuId: deviceMenu.open ? menuDeviceId : null,
		onDeviceSelect: (id: string) => setSelectedDevice(current => current === id ? null : id),
		onDeviceContextMenu
	};
  const handlersForFolder = (target: string | null): ThingsItemHandlers => {
    const path = pathForFolder(target);
    if (!path) return itemHandlers;
    return { ...itemHandlers,
      pinControlFor: thing => pinControl(thing.id, thingDisplayName(thing), path),
      itemMenuFor: thing => buildThingsItemMenu({ pinState: pinStateFor(thing, path), thing, actCount: selection.has(thing.id) ? Math.max(1, selection.size) : 1, clipboardCount: clipboard?.ids.length || 0, ownerId: user?.id, locationSearch: searchParams.toString(), builderMode, dataPlane, allowCreation: !archiveOnly, libraryAction: libraryActionFor(thing) }),
      onItemAction: (thing, action) => { if (!applyPinAction(thing, action, path)) onItemAction(thing, action); },
      onItemContextMenu: (thing, event) => { onItemContextMenu(thing, event); setMenuPinPath(path); }
    };
  };
  const renderPinned = (target = folderId, compact = false) => {
    const path = pathForFolder(target);
    if (!path) return null;
    const candidates = pinnedCandidatesFor(target);
    return <ThingsPinnedSection controller={pins} path={path} items={candidates}
      loadingTargets={hydrationStatus.identity === pinIdentity && pins.state(path).ids.some(id => hydrationStatus.loading.includes(id))}
      targetError={hydrationStatus.identity === pinIdentity ? pins.state(path).ids.filter(id => !hydrated[id]).map(id => hydrationStatus.failures[id]).find(Boolean) : undefined}
      retryTargets={() => { failedHydration.current.ids.clear(); setHydrationStatus(previous => ({ ...previous, failures: {} })); setHydrationRetry(value => value + 1); void pins.reload(path).catch(() => {}); }} devices={target === null ? allVisibleDevices : []} handlers={handlersForFolder(target)}
      devicePresentation={devicePresentation} displayMode={displayMode} list={compact || view === 'list'} compact={compact} reordering={reorderingPinPath === pinPathKey(path)}
      onReorderingChange={value => setReorderingPinPath(value ? pinPathKey(path) : null)} schemaRenderFor={schemaRenderFor}
      leading={target === folderId && !compact && addCardInPins ? addCard : null} />;
  };
	const searchResultCount = (allBuilderKinds ? unpinnedDisplayItems.length : (searchResults || []).length) + allVisibleDevices.length;
  const deviceContextMenu = (
    <>
      <DeleteConfirmDialog
        onClose={() => setDeviceToDelete(null)}
        onConfirm={confirmDeviceDelete}
        deviceName={pendingDeviceDelete?.name}
        things={[]}
      />
		<ThingContextMenu
			{...deviceMenu.menuProps}
			meta={menuDeviceId ? { path: deviceStore.devices.find((device) => device.deviceId === menuDeviceId)?.summary?.name || 'Device', type: 'Device' } : undefined}
			model={deviceMenuModel}
			onAction={({ action }) => {
        if (action.command === 'reorder-pins') setReorderingPinPath(currentPinKey);
        if ((action.command === 'pin' || action.command === 'unpin') && menuDeviceId) void pins.mutate(currentPinPath, { operation: action.command, thingId: menuDeviceId }).catch(() => {});
        if (action.command === 'delete' && menuDevice && user?.id && devicesEnabled) {
          setDeviceToDelete({ id: menuDevice.id, name: menuDevice.name || 'Device', ownerId: user.id });
        }
        if (action.command === 'inspect-device' && menuDeviceId) openDeviceQuickView(menuDeviceId);
        if (action.command === 'show-device-folder' && menuDeviceId && user?.id && dataPlane) {
          void openDeviceCloudFolder({ deviceId: menuDeviceId, ownerId: user.id, dataPlane, requests: api.v1.deviceFolders,
            isCurrent: () => mounted.current && deviceFolderScope.current.ownerId === user.id && deviceFolderScope.current.dataPlane === dataPlane, navigate }).catch(cause => lopu({ title: 'Device folder unavailable', description: cause instanceof Error ? cause.message : 'Refresh this device and retry.', status: 'error' }));
        }
      }}
		/>
    </>
  );
	if (deviceView === 'sync' && deviceParam) return (
    <Flex justify="center" background="var(--tt-surface, #fafafb)" minHeight="100vh" paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 24px)" paddingBottom={16} paddingX={{ base: 4, md: 6 }} width="100%">
      <Flex direction="column" gap={6} width="100%" maxWidth="1100px" minWidth={0}>
        <DeviceSyncPanel initiallyOpen deviceId={deviceParam} devicePlatform={deviceStore.devices.find(device => device.summary?.id === deviceParam)?.summary?.platform} ownerId={user?.id} pairedDeviceIds={localNode.pairedDeviceIds} ownedDeviceIds={currentAccountDeviceIds} />
        {devicesEnabled && user?.id ? <MobileDeviceSetupCard ownerId={user.id} onPaired={deviceStore.refreshList} showFolderEditor={false} /> : null}
        {devicesEnabled && localNode.available ? <LocalNodeSetupCard onRefresh={localNode.refresh} controlFor={localDeviceControlFor} onAction={executeLocalDeviceAction} state={localNode} /> : null}
      </Flex>
    </Flex>
  );
	if (deviceView === 'page') return (
		<Flex background="var(--tt-surface, #fafafb)" minHeight="100vh" paddingBottom={16} paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 20px)" paddingX={{ base: 3, md: 6 }} width="100%">
			<DeviceDetailsDrawer
				controlFor={deviceControlFor}
				localBattery={localBattery}
				ownerId={user?.id}
				pairedDeviceIds={localNode.pairedDeviceIds}
				ownedDeviceIds={currentAccountDeviceIds}
				isOpen
				onAction={onDeviceAction}
				onClose={closeDevice}
				onContextMenu={onDeviceContextMenu}
				onPermissionModeChange={setDevicePermissionMode}
				presentation="page"
				screenAvailability="not-installed"
				state={deviceStore.selectedState}
			/>
      {deviceContextMenu}
		</Flex>
	);

  // The page's native parts. The native layout and Builder Thingtime's Things
  // page draw the same ones, so both keep the page's state and handlers.
  const settingsMenu = (
          <Menu placement="bottom-end" closeOnSelect={false}>
            <MenuButton as={Button} size="sm" variant="ghost" aria-label="Things settings" minW="36px" px={2}><Settings size={18} /></MenuButton>
            <Portal><MenuList zIndex={10250} maxH="70vh" overflowY="auto" maxW="calc(100vw - 32px)">
              <MenuOptionGroup title="Layout" type="radio" value={view} onChange={value => setView(value as ThingsView)}>
                <MenuItemOption value="grid">Grid</MenuItemOption><MenuItemOption value="list">List</MenuItemOption>{!archiveOnly && <MenuItemOption value="columns">Folder columns</MenuItemOption>}
              </MenuOptionGroup>
              <MenuOptionGroup title="Display" type="radio" value={displayMode} onChange={value => setDisplayMode(value as ThingsDisplayMode)}>
                <MenuItemOption value="name">Names</MenuItemOption><MenuItemOption value="preview">Rendered previews</MenuItemOption>
              </MenuOptionGroup>
              <MenuOptionGroup title="Sort" type="radio" value={sort} onChange={value => setSort(value as ThingsSort)}>{THINGS_SORT_OPTIONS.map(option => <MenuItemOption key={option.id} value={option.id}>{option.label}</MenuItemOption>)}</MenuOptionGroup>
              <MenuOptionGroup title="Group" type="radio" value={groupBy} onChange={value => setGroupBy(value as ThingsGroupBy)}>{THINGS_GROUP_OPTIONS.map(option => <MenuItemOption key={option.id} value={option.id}>{option.label}</MenuItemOption>)}</MenuOptionGroup>
              <MenuDivider />
              {!archiveOnly && <MenuItem onClick={() => { setImportBundle(null); setImportDestination(folderId); setImportOpen(true); }}>Import Things…</MenuItem>}
              <MenuItem onClick={() => void fetchFolder(folderId)}>{archiveOnly ? 'Refresh archive' : 'Refresh this folder'}</MenuItem>
              <MenuItem onClick={selectAll}>{allSelected ? 'Clear selection' : 'Select all'}</MenuItem>
              {!locationPicker && !builderMode && <><MenuDivider /><MenuItem as={RouterLink} to="/things?lidar=1">LiDAR scans</MenuItem><MenuItem as={RouterLink} to="/things?unfiled=attachments">Unfiled files</MenuItem></>}
              {!locationPicker && <><MenuDivider /><MenuItem as={RouterLink} to="/things?logs=1">Error logs</MenuItem></>}
            </MenuList></Portal>
          </Menu>
  );
  const createMenuItems = (
              <MenuList fontSize="13px" zIndex={10250}>
                {builderMode && !folderId ? <MenuItem onClick={() => setBuilderAppDialog('new')}>New app</MenuItem> : null}
                {!locationPicker ? <MenuItem onClick={() => void createBuilderPage(folderId)}>New page</MenuItem> : null}
                {builderMode ? <MenuItem as={RouterLink} to="/components">New component</MenuItem> : null}
                {builderMode ? <MenuItem as={RouterLink} to="/actions">New action</MenuItem> : null}
                {!locationPicker && !builderMode && <MenuItem as={RouterLink} to="/things?lidar=1">LiDAR scan</MenuItem>}
                {(!builderMode || folderId) && <MenuItem onClick={() => openNewFolder(folderId)}>📁 New folder</MenuItem>}
                {!locationPicker && <MenuItem onClick={pickFiles}>📎 Attachments, files and folders</MenuItem>}
              {!locationPicker && !builderMode && <MenuItem as={RouterLink} to="/feed">
                  📝 New post
                </MenuItem>}
                {!locationPicker && <MenuItem as={RouterLink} to="/schemas">
                  💎 New data thing
                </MenuItem>}
              </MenuList>
  );
  const createMenu = archiveOnly ? null : (
          <Menu placement="bottom-end">
            <MenuButton as={Button} bg="var(--tt-accent, hotpink)" color="var(--tt-accent-contrast, #ffffff)" leftIcon={<Plus size={14} />} size="sm" _hover={{ opacity: 0.9 }}>
              New
            </MenuButton>
            <Portal>{createMenuItems}</Portal>
          </Menu>
  );
  // The first card in every view (grid, list, columns, search results and
  // Archived): the Thingtime mark in the theme's primary colour, opening the
  // same New menu without reaching for the header. New Things land in the
  // current folder (the library root in search and Archived).
  const addCardRow = view === 'list' || (view === 'columns' && !searchMode);
  const addCard = locationPicker || !user?.id || user.temporary ? null : (
          <Menu placement="bottom-start" isLazy>
            <MenuButton as={Box} role="button" tabIndex={0} aria-label="New: add a page, folder, attachment or other Thing" data-testid="things-add-card"
              cursor="pointer" borderRadius="var(--tt-radius-sm, 8px)" background="var(--tt-surface-alt, rgba(0,0,0,0.03))" minHeight={addCardRow ? '48px' : '150px'} width="100%"
              transition="background 120ms ease" _hover={{ background: 'var(--tt-surface-hover, rgba(0,0,0,0.06))' }}
              _focusVisible={{ outline: '2px solid var(--tt-accent, hotpink)', outlineOffset: '2px' }}>
              <Flex alignItems="center" justifyContent="center" direction={addCardRow ? 'row' : 'column'} gap={addCardRow ? 3 : 2} height="100%" minHeight="inherit" paddingX={3}>
                <svg viewBox="0 0 3 3" width={addCardRow ? 20 : 44} height={addCardRow ? 20 : 44} aria-hidden="true" style={{ shapeRendering: 'crispEdges', flexShrink: 0 }}>
                  {NAV_LOGO_SQUARES.map(square => <rect key={square.id} x={square.x} y={square.y} width={1} height={1} fill={NAV_LOGO_THEME_FILL} />)}
                </svg>
                <Text fontSize="13px" fontWeight={600} color="var(--tt-text, inherit)">New</Text>
              </Flex>
            </MenuButton>
            <Portal>{createMenuItems}</Portal>
          </Menu>
  );
  // Pinned Things render above the list, so the card moves into the pinned
  // section whenever it shows anything; otherwise it leads the list itself.
  const mainPinPath = pathForFolder(folderId);
  const addCardInPins = (view !== 'columns' || searchMode) && !!mainPinPath
    && visiblePinIds(pins, mainPinPath, pinnedCandidatesFor(folderId), folderId === null ? allVisibleDevices : []).length > 0;
  const listAddCard = addCardInPins ? null : addCard;
  const searchBox = (
        <Box borderRadius="var(--tt-radius-sm, 8px)" height="40px" overflow="hidden" padding="2px" position="relative" width="100%">
          <Rainbow instant opacity={0.6} position="absolute" repeats={2} thickness={10} />
          <Flex
            alignItems="center"
            background="var(--tt-card, #ffffff)"
            borderRadius="var(--tt-radius-xs, 6px)"
            gap={2}
            height="100%"
            paddingX={3}
            position="relative"
            width="100%"
            zIndex={1}
          >
            <SearchIcon color="var(--tt-faint, #b6b6c0)" size={16} />
            <Input
              _placeholder={{ color: 'var(--tt-text, #5a5a66)' }}
              border="none"
              fontSize="14px"
              height="100%"
              onChange={(event) => setQ(event.target.value)}
              padding={0}
							id="thingtime-things-search"
                            placeholder={builderMode ? 'Search this Builder view…' : archiveOnly ? 'Search archived Things…' : 'Search all your things and computers…'}
              value={q}
              variant="unstyled"
            />
            {q && (
              <Box as="button" color="var(--tt-faint, #b6b6c0)" onClick={() => setQ('')} type="button">
                <X size={14} />
              </Box>
            )}
          </Flex>
        </Box>
  );
  const sortMenu = (
            <Menu placement="bottom-start">
              <MenuButton as={Button} {...pillProps(sort !== 'newest')} leftIcon={<ArrowUpDown size={13} />}>
                {THINGS_SORT_OPTIONS.find((option) => option.id === sort)?.label || 'Sort'}
              </MenuButton>
              <Portal>
                <MenuList fontSize="13px" zIndex={10250}>
                  {THINGS_SORT_OPTIONS.map((option) => (
										<MenuItem key={option.id} fontWeight={sort === option.id ? 600 : 400} onClick={() => setSort(option.id)}>
                      {option.icon} {option.label}
                    </MenuItem>
                  ))}
                </MenuList>
              </Portal>
            </Menu>
  );
  const groupMenu = (
            <Menu placement="bottom-start">
              <MenuButton as={Button} {...pillProps(groupBy !== 'none')} leftIcon={<Layers size={13} />}>
                {groupBy === 'none' ? 'Group' : THINGS_GROUP_OPTIONS.find((option) => option.id === groupBy)?.label}
              </MenuButton>
              <Portal>
                <MenuList fontSize="13px" zIndex={10250}>
                  {THINGS_GROUP_OPTIONS.map((option) => (
										<MenuItem key={option.id} fontWeight={groupBy === option.id ? 600 : 400} onClick={() => setGroupBy(option.id)}>
                      {option.icon} {option.label}
                    </MenuItem>
                  ))}
                </MenuList>
              </Portal>
            </Menu>
  );
  const breadcrumbsBar = (
          <Flex alignItems="center" color="var(--tt-muted, #9a9aa6)" fontSize="13px" gap={1} wrap="wrap">
            <Box
              as="button"
              fontWeight={folderId ? 400 : 600}
              onClick={() => navigateToFolder(null)}
              paddingX={1}
              type="button"
              {...crumbDropProps(null)}
            >
              {builderMode ? 'Builder' : '🏠 All things'}
            </Box>
            {breadcrumbs.map((crumb, index) => (
              <React.Fragment key={crumb.id}>
                <Text>/</Text>
                <Box
                  as="button"
                  fontWeight={index === breadcrumbs.length - 1 ? 600 : 400}
                  onClick={() => navigateToFolder(crumb.id)}
                  paddingX={1}
                  type="button"
                  {...crumbDropProps(crumb.id)}
                >
                  {crumb.icon || '📁'} {crumb.name}
                </Box>
              </React.Fragment>
            ))}
          </Flex>
  );
  const showFolderTree = !archiveOnly && !isMobile && !searchMode && view !== 'columns' && (!builderMode || kindFilter === 'apps' || !!folderId);
  const folderTree = (
							<FolderTree handlers={itemHandlers} currentFolderId={folderId} dnd={treeDnd} ensureLoaded={ensureLoaded} itemsFor={itemsFor} onPick={navigateToFolder} onNewFolder={builderMode ? undefined : openNewFolder} rootLabel={builderMode ? 'Builder' : undefined} />
  );
  const thingsContent = (
    <>
						{canPaintContent &&
							view === 'grid' &&
              (groupedSections ? (
								<>
									{visibleDevices.length || devicePresentation.deviceSetup ? (
										<Box marginBottom={4}>
                    <Text {...monoLabel} marginBottom={2}>
												🖥️ Devices{visibleDevices.length ? ` · ${visibleDevices.length}` : ''}
                    </Text>
                    <ThingsGridView
												{...devicePresentation}
                      displayMode={displayMode}
                      handlers={itemHandlers}
												items={[]}
                      schemaRenderFor={schemaRenderFor}
                    />
                  </Box>
									) : null}
									{groupedSections.map((section, sectionIndex) => (
										<Box key={section.key} marginBottom={4}>
											<Text {...monoLabel} marginBottom={2}>
												{section.icon} {section.label} · {section.items.length}
											</Text>
											<ThingsGridView displayMode={displayMode} handlers={itemHandlers} items={section.items} schemaRenderFor={schemaRenderFor} leading={sectionIndex === 0 ? listAddCard : null} />
										</Box>
									))}
								</>
              ) : (
                <ThingsGridView
									{...devicePresentation}
                  displayMode={displayMode}
                  handlers={itemHandlers}
                  leading={listAddCard}
                  items={displayItems}
                  schemaRenderFor={schemaRenderFor}
                />
              ))}
						{canPaintContent &&
							view === 'list' &&
              (groupedSections ? (
								<>
									{visibleDevices.length || devicePresentation.deviceSetup ? (
										<Box marginBottom={4}>
											<Text {...monoLabel} marginBottom={2}>
												🖥️ Devices{visibleDevices.length ? ` · ${visibleDevices.length}` : ''}
											</Text>
											<ThingsListView
												{...devicePresentation}
												allSelected={false}
												displayMode={displayMode}
												handlers={itemHandlers}
												items={[]}
												onToggleAll={selectAll}
												schemaRenderFor={schemaRenderFor}
											/>
										</Box>
									) : null}
									{groupedSections.map((section, sectionIndex) => (
                  <Box key={section.key} marginBottom={4}>
                    <Text {...monoLabel} marginBottom={2}>
                      {section.icon} {section.label} · {section.items.length}
                    </Text>
                    <ThingsListView
                      allSelected={allSelected}
                      displayMode={displayMode}
                      handlers={itemHandlers}
                      items={section.items}
                      leading={sectionIndex === 0 ? listAddCard : null}
                      onToggleAll={selectAll}
                      schemaRenderFor={schemaRenderFor}
                    />
                  </Box>
									))}
								</>
              ) : (
                <ThingsListView
									{...devicePresentation}
                  allSelected={allSelected}
                  leading={listAddCard}
                  displayMode={displayMode}
                  handlers={itemHandlers}
                  items={displayItems}
                  onToggleAll={selectAll}
                  schemaRenderFor={schemaRenderFor}
                />
              ))}
						{canPaintContent && view === 'columns' && !searchMode && (
              <ThingsColumnsView
                onNewFolder={openNewFolder}
								{...devicePresentation}
                activeFolderAt={(depth) => columnsPath[depth + 1] ?? null}
                displayMode={displayMode}
                handlers={itemHandlers}
                itemsFor={target => (itemsFor(target) || []).filter(thing => !pins.state(pathForFolder(target) || currentPinPath).ids.includes(thing.id))}
                handlersForFolder={handlersForFolder}
                pinnedForFolder={target => renderPinned(target, true)}
                hasPinnedForFolder={target => pinnedCandidatesFor(target).length > 0}
                onOpenFolderAt={(_depth, id) => navigateToFolder(id)}
                leading={addCard}
                path={columnsPath}
                schemaRenderFor={schemaRenderFor}
              />
            )}
						{canPaintContent && view === 'columns' && searchMode && (
              <ThingsGridView
								{...devicePresentation}
                displayMode={displayMode}
                handlers={itemHandlers}
                leading={listAddCard}
                items={displayItems}
                schemaRenderFor={schemaRenderFor}
              />
            )}
    </>
  );
  const overlays = (
    <>
			<DeviceDetailsDrawer
				controlFor={deviceControlFor}
				localBattery={localBattery}
				ownerId={user?.id}
				pairedDeviceIds={localNode.pairedDeviceIds}
				ownedDeviceIds={currentAccountDeviceIds}
				isOpen={deviceView === 'quick'}
				onAction={onDeviceAction}
				onClose={closeDevice}
				onContextMenu={onDeviceContextMenu}
				onPermissionModeChange={setDevicePermissionMode}
				screenAvailability="not-installed"
				state={deviceStore.selectedState}
			/>

      {/* dialogs */}
      {!!exportIds.length && transferAccount.current === user?.id && <ThingExportDialog key={user?.id || 'anonymous'} ids={exportIds} onClose={() => setExportIds([])} />}
      {user?.id && !archiveOnly && !locationPicker && <ThingFilePickers filesRef={filesInput} folderRef={folderInput} onFiles={(files) => {
        // Pickers add to an open upload; otherwise classify like a paste.
        if (upload) setUpload({ ...upload, files: [...upload.files, ...files] }); else void receiveFiles(files, folderId);
      }} />}
      {pasteOpen && user?.id && <ThingPasteDialog destination={folderId ? folderMeta[folderId]?.name || 'this folder' : 'All things'} onClose={() => setPasteOpen(false)} onContent={receiveContent}
        onPickFiles={() => { setPasteOpen(false); pickFiles(); }} onPickFolder={() => { setPasteOpen(false); pickFolder(); }} />}
      {upload && user?.id && transferAccount.current === user.id && <ThingUploadDialog key={user.id} ownerId={user.id} folderId={upload.folderId} files={upload.files}
        destination={upload.folderId ? folderMeta[upload.folderId]?.name || 'this folder' : 'All things'}
        onClose={() => setUpload(null)} onSaved={() => refreshAfterMutation([upload.folderId])} onAddFiles={pickFiles} onAddFolder={pickFolder} />}
      {pastedText && <ThingPastedTextDialog text={pastedText.text} reason={pastedText.reason} onClose={() => setPastedText(null)} onSave={savePastedText} />}
      {importOpen && user?.id && transferAccount.current === user.id && <ThingImportDialog key={user.id} ownerId={user.id} initialBundle={importBundle} initialBundles={importBundles} folderId={importDestination} onClose={() => { setImportOpen(false); setImportBundle(null); setImportBundles(null); }} onImported={(destination) => {
        refreshAfterMutation([destination]);
        lopu({ title: 'Things imported', description: 'Your new private copies are ready.', status: 'success' });
      }} />}
      <NewFolderDialog isOpen={newFolderOpen} onClose={() => setNewFolderOpen(false)} onCreate={createFolder} />
      {builderMode && <BuilderAssignDialog isOpen={assignOpen} onClose={() => setAssignOpen(false)} onAssign={moveConfirmed} />}
      {builderMode && <BuilderAppDialog isOpen={builderAppDialog !== null} app={builderAppDialog === 'new' ? null : builderAppDialog} onClose={() => setBuilderAppDialog(null)} onSave={saveBuilderApp} />}
      {builderMode && definitionThingId && <ThingDefinitionEditor id={definitionThingId} onClose={() => setDefinitionThingId(null)} onSaved={() => refreshAfterMutation([folderId])} />}
      <RenameDialog onClose={() => setRenameThing(null)} onRename={renameApplied} thing={renameThing} />
      <MoveDialog
        count={selectedThings.length || (previewThing ? 1 : 0)}
        isOpen={moveOpen}
        onClose={() => setMoveOpen(false)}
        onMove={moveConfirmed}
        treeProps={{ itemsFor, ensureLoaded, disabledIds: moveDisabledIds }}
      />
      <ShareDialog onApply={shareApplied} onClose={() => setShareThings([])} things={shareThings} />
      <DeleteConfirmDialog onClose={() => setDeleteThings([])} onConfirm={deleteConfirmed} things={deleteThings}
        description={deleteThings.some(thing => thing.thingtime[0] === 'file') ? 'Synced files move to Trash. Other selected Things are deleted.' : undefined}
      />
      <PreviewModal
        onAction={(thing, action) => {
          closePreview();
          onItemAction(thing, action);
        }}
        onClose={closePreview}
        thing={previewThing}
      />

      {/* right-click menus — the design-system Thing Context Menu surface */}
      <ThingContextMenu
        {...itemMenu.menuProps}
        meta={
          menuThing
            ? { path: thingDisplayName(menuThing), type: menuActCount > 1 ? `${menuActCount} selected` : primaryKindOf(menuThing) }
            : undefined
        }
        model={itemMenuModel}
        onAction={onItemMenuAction}
      />
      <ThingContextMenu
        {...backgroundMenu.menuProps}
        meta={{
          path: folderId ? breadcrumbs[breadcrumbs.length - 1]?.name || 'Folder' : 'All things',
          type: `${displayItems.length} thing${displayItems.length === 1 ? '' : 's'}`
        }}
        model={backgroundMenuModel}
        onAction={onBackgroundMenuAction}
      />
      {deviceContextMenu}
    </>
  );
  const renderLayout = (withOverlays: boolean) => (
    <Flex
      background="var(--tt-surface, #fafafb)"
      justifyContent="center"
      minHeight={locationPicker ? "320px" : "100vh"}
      paddingBottom={locationPicker ? 4 : 16}
      paddingTop={locationPicker ? 0 : "calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))"}
      width="100%"
    >
      <Flex direction="column" gap={4} maxWidth="100%" paddingTop={[4, 6]} paddingX={4} width={['100%', '100%', '1100px']}
        style={{ boxSizing: 'border-box', minWidth: 0, paddingInline: 16 }}>
        {!locationPicker && <CharacterWorkspacePicker />}
        <Flex alignItems="baseline" gap={3} wrap="wrap">
          {!archiveOnly && !locationPicker && !builderMode && !homeView && !folderId && !searchMode && devicesEnabled && <MobileDeviceSetupEntry />}
          <Text {...monoLabel}>Thingtime · {builderMode ? 'Builder' : 'Things'}</Text>
          {!locationPicker && (builderMode ? <Button as={RouterLink} to={contentPath("/things")} size="sm" variant="ghost">All Things</Button> : <Button as={RouterLink} to={contentPath("/things?files=thingtime")} size="sm" variant="ghost">Browse files</Button>)}
          {!archiveOnly && !locationPicker && !builderMode && !folderId && !searchMode ? <Button as={RouterLink} to={contentPath("/things?unfiled=attachments")} size="sm" variant="outline" minHeight="44px">Unfiled files</Button> : null}
          {!locationPicker && user && !user.localOnly ? <Flex gap={2} wrap="wrap" aria-label="Library storage">
            <Button as={RouterLink} to={contentPath("/things")} size="sm" variant={homeView ? 'outline' : 'solid'} aria-pressed={!homeView}>Selected library</Button>
            <Button as={RouterLink} to={contentPath(homeLibraryHref(user.id))} size="sm" variant={homeView ? 'solid' : 'outline'} aria-pressed={homeView}>Home library</Button>
          </Flex> : null}
        </Flex>
        {homeView ? <Text fontSize="sm">Home library on this device. Local edits and imports finish here; account sync runs separately when its matching connection is available.</Text> : null}
        <Flex alignItems="center" gap={3} wrap="wrap">
          <Text
            as="h1"
            ref={libraryHeadingRef}
            tabIndex={-1}
            fontSize={['28px', '34px']}
            fontWeight={800}
            sx={{
              background: RAINBOW_TEXT,
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundSize: '300% 300%',
              animation: 'moving-rainbow 12s linear infinite'
            }}
          >
            {archiveOnly ? builderMode ? 'Archived Builder Things' : 'Archived Things' : builderMode ? 'Builder' : 'Things'}
          </Text>
          <Box flex={1} />
          {(archiveReady || archiveOnly) && <Button {...pillProps(archiveOnly)} leftIcon={<Package size={14} />}
            aria-pressed={archiveOnly} onClick={changeArchiveView} isDisabled={libraryArchivePending}>
            {archiveOnly ? 'Active Things' : 'Archived'}
          </Button>}
          {(libraryArchivePending || archivePending || (archiveOnly && loading)) &&
            <Spinner size="xs" sx={{ '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} label={libraryArchivePending ? 'Updating library archive' : 'Loading Things'} /> }
          <Menu placement="bottom-end" closeOnSelect={false}>
            <MenuButton as={Button} size="sm" variant="ghost" aria-label="Things settings" minW="36px" px={2}><Settings size={18} /></MenuButton>
            <Portal><MenuList zIndex={10250} maxH="70vh" overflowY="auto" maxW="calc(100vw - 32px)">
              <MenuOptionGroup title="Layout" type="radio" value={view} onChange={value => setView(value as ThingsView)}>
                <MenuItemOption value="grid">Grid</MenuItemOption><MenuItemOption value="list">List</MenuItemOption>{!archiveOnly && <MenuItemOption value="columns">Folder columns</MenuItemOption>}
              </MenuOptionGroup>
              <MenuOptionGroup title="Display" type="radio" value={displayMode} onChange={value => setDisplayMode(value as ThingsDisplayMode)}>
                <MenuItemOption value="name">Names</MenuItemOption><MenuItemOption value="preview">Rendered previews</MenuItemOption>
              </MenuOptionGroup>
              <MenuOptionGroup title="Sort" type="radio" value={sort} onChange={value => setSort(value as ThingsSort)}>{THINGS_SORT_OPTIONS.map(option => <MenuItemOption key={option.id} value={option.id}>{option.label}</MenuItemOption>)}</MenuOptionGroup>
              <MenuOptionGroup title="Group" type="radio" value={groupBy} onChange={value => setGroupBy(value as ThingsGroupBy)}>{THINGS_GROUP_OPTIONS.map(option => <MenuItemOption key={option.id} value={option.id}>{option.label}</MenuItemOption>)}</MenuOptionGroup>
              <MenuDivider />
              {!archiveOnly && <MenuItem onClick={() => { setImportBundle(null); setImportDestination(folderId); setImportOpen(true); }}>Import Things…</MenuItem>}
              <MenuItem onClick={() => void fetchFolder(folderId)}>{archiveOnly ? 'Refresh archive' : 'Refresh this folder'}</MenuItem>
              <MenuItem onClick={selectAll}>{allSelected ? 'Clear selection' : 'Select all'}</MenuItem>
              {!locationPicker && <><MenuDivider /><MenuItem as={RouterLink} to="/things?logs=1">Error logs</MenuItem></>}
            </MenuList></Portal>
          </Menu>
          {!archiveOnly && <Menu placement="bottom-end">
            <MenuButton as={Button} bg="var(--tt-accent, hotpink)" color="var(--tt-accent-contrast, #ffffff)" leftIcon={<Plus size={14} />} size="sm" _hover={{ opacity: 0.9 }}>
              New
            </MenuButton>
            <Portal>
              <MenuList fontSize="13px" zIndex={10250}>
                {builderMode && !folderId ? <MenuItem onClick={() => setBuilderAppDialog('new')}>New app</MenuItem> : null}
                {builderMode ? <MenuItem onClick={() => void createBuilderPage()}>New page</MenuItem> : null}
                {builderMode ? <MenuItem as={RouterLink} to="/components">New component</MenuItem> : null}
                {builderMode ? <MenuItem as={RouterLink} to="/actions">New action</MenuItem> : null}
                {(!builderMode || folderId) && <MenuItem onClick={() => openNewFolder(folderId)}>📁 New folder</MenuItem>}
              {!locationPicker && !builderMode && <MenuItem as={RouterLink} to="/feed">
                  📝 {homeView && selectedPlane !== 'home' ? 'New post in selected library' : 'New post'}
                </MenuItem>}
                {!locationPicker && <MenuItem as={RouterLink} to={contentPath("/schemas")}>
                  💎 {homeView && selectedPlane !== 'home' ? 'New data in selected library' : 'New data thing'}
                </MenuItem>}
              </MenuList>
            </Portal>
          </Menu>}
        </Flex>
        {!archiveOnly && !locationPicker && !builderMode && !homeView && !folderId && !searchMode && devicesEnabled ? <LidarScanControls onSaved={() => { void fetchFolder(null); }} /> : null}
        {builderMode && <Flex alignItems="center" justifyContent="space-between" gap={3} wrap="wrap">
          <Text color="var(--tt-muted, #9a9aa6)" fontSize="sm">
            {folderId ? 'This app contains independent Things. Moving one here changes its organization, not who can read it.' : 'Group pages, components, Actions, schemas and data into apps. Ungrouped Things remain in their type views.'}
          </Text>
          {folderId ? <Button size="sm" variant="outline" onClick={() => { void apiRef.current.v1.things.get({ id: folderId }).then((response: any) => { if (response?.thing && isBuilderApp(response.thing)) setBuilderAppDialog(response.thing); }); }}>Edit app</Button> :
            <Button size="sm" variant="outline" onClick={() => setBuilderAppDialog('new')}>New app</Button>}
        </Flex>}

        {/* search — the same rainbow-ringed input /search uses, page-sized */}
        {searchBox}

        {/* toolbar: browse controls stay available while contextual selection actions appear below */}
        <Flex alignItems="center" columnGap={4} rowGap={2} wrap="wrap">
          {user?.id && <>
            {!archiveOnly && <>
              <Button {...pillProps(false)} onClick={() => { setImportBundle(null); setImportDestination(folderId); setImportOpen(true); }}>Import…</Button>
              <Button {...pillProps(false)} onClick={() => setPasteOpen(true)}>Paste</Button>
            </>}
            {!!selection.size && <Button {...pillProps(false)} onClick={() => setExportIds([...selection])}>Download…</Button>}
            {folderId && folderArchive ? (
              <Button {...pillProps(false)} leftIcon={<FolderDown size={13} />} title="Every stored file in this folder (and its sub-folders) as one ZIP" onClick={() => void archive.download(folderId, 'folder')}>
                {archiveDownloadLabel(folderArchive.fileCount, folderArchive.totalBytes)}
              </Button>
            ) : null}
          </>}
          <ToolbarGroup label="view">
            <Button {...pillProps(view === 'grid')} leftIcon={<LayoutGrid size={13} />} onClick={() => setView('grid')}>
              Grid
            </Button>
            <Button {...pillProps(view === 'list')} leftIcon={<Rows3 size={13} />} onClick={() => setView('list')}>
              List
            </Button>
            {!archiveOnly && <Button {...pillProps(view === 'columns')} leftIcon={<Columns3 size={13} />} onClick={() => setView('columns')}>
              Columns
            </Button>}
          </ToolbarGroup>
          <ToolbarGroup label="show">
            <Button {...pillProps(displayMode === 'name')} leftIcon={<Tag size={13} />} onClick={() => setDisplayMode('name')}>
              Names
            </Button>
						<Button {...pillProps(displayMode === 'preview')} leftIcon={<Eye size={13} />} onClick={() => setDisplayMode('preview')}>
              Previews
            </Button>
          </ToolbarGroup>
          <ToolbarGroup label="arrange">
            {sortMenu}
            {groupMenu}
          </ToolbarGroup>
          <ToolbarGroup label="kind" wrap>
            {(builderMode ? BUILDER_KIND_FILTERS.filter(entry => !folderId || entry.id !== 'apps') : THINGS_KIND_FILTERS).map((entry) => (
              <Button key={entry.id} aria-pressed={kindFilter === entry.id} {...pillProps(kindFilter === entry.id)} onClick={() => setKindFilter(entry.id)}>
                {entry.icon} {entry.label}
              </Button>
            ))}
          </ToolbarGroup>
          {!archiveOnly && clipboard?.ids.length ? (
            <>
              <Box flex={1} />
              <Button {...pillProps(true)} onClick={pasteClipboard}>
                📥 Paste {clipboard.ids.length} here
              </Button>
              <Button {...pillProps(false)} onClick={() => { transferIntent.clear(); setClipboard(null); }}>
                ✕
              </Button>
            </>
          ) : null}
        </Flex>

        {selection.size > 0 ? (
          <Flex
            alignItems="center"
            background="var(--tt-accent-soft, rgba(244, 114, 182, 0.08))"
            borderRadius="12px"
            gap={2}
            paddingX={3}
            paddingY={2}
            wrap="wrap"
          >
            <Text fontSize="13px" fontWeight={600}>
              {selection.size} selected
            </Text>
            <Box flex={1} />
            <Button {...pillProps(false)} onClick={() => setMoveOpen(true)}>
              📁 Move
            </Button>
            <Button {...pillProps(false)} onClick={() => setShareThings(selectedThings)}>
              🌐 Share
            </Button>
            <Button
              {...pillProps(false)}
							onClick={() =>
								copyToClipboard(
									'copy',
									selectedThings.filter((thing) => !isFolder(thing)).map((thing) => thing.id)
								)
							}
            >
              📋 Copy
            </Button>
            {builderMode && <Button {...pillProps(false)} onClick={() => setAssignOpen(true)}>Assign to app</Button>}
            <Button {...pillProps(false)} onClick={() => copyToClipboard('cut', [...selection])}>
              ✂️ Cut
            </Button>
						<Button {...pillProps(false)} color="var(--tt-danger, #e5484d)" onClick={() => setDeleteThings(selectedThings)}>
              🗑️ Delete
            </Button>
            <Button {...pillProps(false)} onClick={() => setSelection(new Set())}>
              ✕ Clear
            </Button>
          </Flex>
        ) : null}

        {/* breadcrumbs — every crumb is also a drag-and-drop move target */}
        {(!searchMode || builderMode) && breadcrumbsBar}
        {searchMode && (
          <Box>
          <Text color="var(--tt-muted, #9a9aa6)" fontSize="13px">
						{searching
							? (builderMode ? (folderId ? 'Searching this app…' : 'Searching this Builder view…') : archiveOnly ? 'Searching archived Things…' : 'Searching all your folders…')
							: `${searchResultCount} result${searchResultCount === 1 ? '' : 's'} ${builderMode ? (folderId ? 'in this app' : 'in this Builder view') : archiveOnly ? 'in Archived' : 'across your things and computers'}`}
          </Text>
          {searchIncomplete && <Text fontSize="sm">Showing Things saved on this device. Your account may contain more results.</Text>}
          {searchError && <Box role="alert"><Text color="var(--tt-danger, #e5484d)" fontSize="sm">{searchError}</Text><Button size="sm" onClick={() => void fetchSearch()}>Retry search</Button></Box>}
          </Box>
        )}

        <Flex alignItems="flex-start" gap={4}>
          {/* folder tree sidebar (desktop, browse mode) */}
          {showFolderTree && (
            <Box flexShrink={0} paddingTop={1} width="220px">
							{folderTree}
            </Box>
          )}

          <Box flex={1} minHeight="45vh" minWidth={0} onContextMenu={onBackgroundContextMenu} {...(archiveOnly ? {} : backgroundPressProps(false))}>
            {!builderMode && !locationPicker && !archiveOnly && !folderId && !searchMode && kindFilter === 'all' && user && !user.temporary && user.accountKind !== 'service' && (
              <Button as={RouterLink} to="/things?mail=1" leftIcon={<FolderOpen size={18} />} variant="outline" justifyContent="start" mb={4}>
                Mail
              </Button>
            )}
            {(view !== 'columns' || searchMode) && renderPinned()}
						{loading && !archivePending && !archiveOnly && !visibleDevices.length && (
              <Text color="var(--tt-faint, #b6b6c0)" fontSize="13px" paddingY={6} textAlign="center">
                Loading your things… 🌀
              </Text>
            )}
						{!loading && deviceSurfaceLoading && !displayItems.length ? (
							<Text color="var(--tt-faint, #b6b6c0)" fontSize="13px" paddingY={6} textAlign="center">
								Finding your computers… 🖥️
							</Text>
						) : null}
						{thingsContent}

						{canPaintContent && !displayItems.length && !visibleDevices.length && !searching && !searchError && !deviceSurfaceLoading && (
              <Flex
                alignItems="center"
                color="var(--tt-muted, #9a9aa6)"
                direction="column"
                gap={2}
                paddingY={10}
              >
                <Text fontSize="28px">{searchMode ? '🔍' : builderMode ? '▦' : '🪺'}</Text>
								<Text fontSize="13px">{searchMode ? 'Nothing matched that search.' : archiveOnly ? archiveReady ? 'No archived Things.' : archivePending ? '' : 'The archive is unavailable for this library.' : builderMode && kindFilter === 'apps' ? 'No Builder apps yet. Create one to group your Things.' : builderMode ? 'No Things in this Builder view yet.' : 'Nothing here yet — create something with New ✨'}</Text>
              </Flex>
            )}

            {searchMode && searchCursor && <Flex justifyContent="center" paddingY={4}>
              <Button isDisabled={searching} onClick={() => void fetchSearch(searchCursor)} size="sm" variant="outline">Load more search results</Button>
            </Flex>}
            {!searchMode && cursors[currentKey] && view !== 'columns' && (
              <Flex justifyContent="center" paddingY={4}>
                <Button onClick={() => fetchFolder(folderId, cursors[currentKey])} size="sm" variant="outline">
                  Load more
                </Button>
              </Flex>
            )}
            {(builderMode || archiveOnly) && searchMode && searchCursor && (
              <Flex justifyContent="center" paddingY={4}>
                <Button onClick={() => void loadMoreBuilderSearch()} isLoading={searching} size="sm" variant="outline">Load more results</Button>
              </Flex>
            )}
          </Box>
        </Flex>
      </Flex>

      {withOverlays && overlays}
    </Flex>
  );

  if (interfaceMode !== 'builder' || electron || builderMode || locationPicker) return renderLayout(true);

  // Builder Thingtime: the same parts in the viewer's Things page. Until its
  // module arrives the native layout shows, so the page is never empty.
  const showEmpty = canPaintContent && !displayItems.length && !pinCandidates.length && !visibleDevices.length && !allVisibleDevices.length && !searching && !deviceSurfaceLoading;
  const folderMore = !searchMode && !!cursors[currentKey] && view !== 'columns';
  const searchMore = archiveOnly && searchMode && !!searchCursor;
  const pinned = view !== 'columns' || searchMode ? renderPinned() : null;
  const loadingText = loading && !archivePending && !archiveOnly && !visibleDevices.length ? 'Loading your things… 🌀' : !loading && deviceSurfaceLoading && !displayItems.length ? 'Finding your computers… 🖥️' : '';
  const thingsScope: ShellThingsScope = {
    title: archiveOnly ? 'Archived Things' : 'Things',
    archive: { visible: archiveReady || archiveOnly, on: archiveOnly, label: archiveOnly ? 'Active Things' : 'Archived' },
    busy: { visible: libraryArchivePending || archivePending || (archiveOnly && loading), label: libraryArchivePending ? 'Updating library archive' : 'Loading Things' },
    transfer: { import: !!user?.id && !archiveOnly, paste: !!user?.id && !archiveOnly, download: !!user?.id && selection.size > 0 },
    folderArchive: { visible: !!user?.id && !!folderId && !!folderArchive, label: folderArchive ? archiveDownloadLabel(folderArchive.fileCount, folderArchive.totalBytes) : '' },
    view: { grid: view === 'grid', list: view === 'list', columns: view === 'columns', columnsAvailable: !archiveOnly },
    display: { names: displayMode === 'name', previews: displayMode === 'preview' },
    kinds: THINGS_KIND_FILTERS.map((entry) => ({ id: entry.id, label: `${entry.icon} ${entry.label}`, active: kindFilter === entry.id })),
    clipboard: { visible: !archiveOnly && !!clipboard?.ids.length, label: clipboard?.ids.length ? `📥 Paste ${clipboard.ids.length} here` : '' },
    selection: { visible: selection.size > 0, label: `${selection.size} selected` },
    mail: !archiveOnly && !folderId && !searchMode && kindFilter === 'all' && !!user && !user.temporary && user.accountKind !== 'service',
    search: {
      active: searchMode,
      status: searching ? (archiveOnly ? 'Searching archived Things…' : 'Searching all your folders…') : `${searchResultCount} result${searchResultCount === 1 ? '' : 's'} ${archiveOnly ? 'in Archived' : 'across your things and computers'}`
    },
    loading: { visible: !!loadingText, text: loadingText },
    empty: {
      visible: showEmpty,
      icon: searchMode ? '🔍' : '🪺',
      text: searchMode ? 'Nothing matched that search.' : archiveOnly ? (archiveReady ? 'No archived Things.' : archivePending ? '' : 'The archive is unavailable for this library.') : 'Nothing here yet — create something with New ✨'
    },
    more: { visible: folderMore || searchMore, label: searchMore ? (searchingMore ? 'Loading more results…' : 'Load more results') : 'Load more' },
    has: {
      settings: true,
      create: !!createMenu,
      search: true,
      sort: true,
      group: true,
      breadcrumbs: !searchMode,
      tree: showFolderTree,
      pinned: !!pinned,
      content: canPaintContent
    }
  };
  const selectionOp = (action: unknown) => {
    if (action === 'clear') return setSelection(new Set());
    if (!selection.size) return;
    if (action === 'move') setMoveOpen(true);
    else if (action === 'share') setShareThings(selectedThings);
    else if (action === 'copy') copyToClipboard('copy', selectedThings.filter((thing) => !isFolder(thing)).map((thing) => thing.id));
    else if (action === 'cut') copyToClipboard('cut', [...selection]);
    else if (action === 'delete') setDeleteThings(selectedThings);
  };
  return (
    <>
      <React.Suspense fallback={renderLayout(false)}>
        {/* Right-clicking the page's own empty space opens its background menu. */}
        <Box display="contents" {...(archiveOnly ? {} : backgroundPressProps(true))} onContextMenu={(event: React.MouseEvent) => { if ((event.target as Element | null)?.closest?.('[data-user-things-background]')) onBackgroundContextMenu(event); }}>
          <ShellPageHost
            page="things"
            scope={{ things: thingsScope }}
            parts={{
              'things-settings': settingsMenu,
              'things-create': createMenu,
              'things-search': searchBox,
              'things-sort': sortMenu,
              'things-group': groupMenu,
              'things-breadcrumbs': searchMode ? null : breadcrumbsBar,
              'things-tree': showFolderTree ? folderTree : null,
              'things-pinned': pinned,
              'things-content': canPaintContent ? thingsContent : null
            }}
            handlers={{
              'things.archive.toggle': () => { if (!libraryArchivePending && (archiveReady || archiveOnly)) changeArchiveView(); },
              'things.import': () => { if (!user?.id || archiveOnly) return; setImportBundle(null); setImportDestination(folderId); setImportOpen(true); },
              'things.paste': () => { if (user?.id && !archiveOnly) setPasteOpen(true); },
              'things.download': () => { if (selection.size) setExportIds([...selection]); },
              'things.download.folder': () => { if (folderId && folderArchive) void archive.download(folderId, 'folder'); },
              'things.view': ({ input }) => { if (input.view === 'grid' || input.view === 'list' || (input.view === 'columns' && !archiveOnly)) setView(input.view); },
              'things.display': ({ input }) => { if (input.mode === 'name' || input.mode === 'preview') setDisplayMode(input.mode); },
              'things.kind': ({ input }) => { const entry = THINGS_KIND_FILTERS.find((filter) => filter.id === input.id); if (entry) setKindFilter(entry.id); },
              'things.clipboard.clear': () => { transferIntent.clear(); setClipboard(null); },
              'things.selection': ({ input }) => selectionOp(input.action),
              'things.more': () => {
                if (searchMore) { if (!searchingMore) void loadMoreSearch(); }
                else if (folderMore) void fetchFolder(folderId, cursors[currentKey]);
              },
              'things.go': ({ input }) => {
                if (input.to === 'files') navigate('/things?files=thingtime');
                else if (input.to === 'mail' && thingsScope.mail) navigate('/things?mail=1');
              }
            }}
          />
        </Box>
      </React.Suspense>
      {overlays}
    </>
  );
};
