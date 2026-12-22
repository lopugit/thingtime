import React from 'react';
import { Box, Button, Flex, Text } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider, UNSAFE_DataRouterContext } from 'react-router';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import type { WebpageBlock } from '../Builder/webpageBlocks';
import type { BuilderChrome } from '../Builder/WebpageBlocksRenderer';
import type { UseWebpageDraft } from '../Builder/useWebpage';
import { useCurrentPageBuilder } from '../Builder/CurrentPageBuilder';
import { useBuilderChrome } from '../Builder/useBuilderChrome';
import { BuilderDrawer } from '../Builder/BuilderDrawer';
import { accountSettingsDocumentAdapter } from './settingsDocument.client';
import { SETTINGS_BLOCK_TYPES, localSettingsDocumentAdapter, settingsDocumentSeed, settingsDocumentBlocks, settingsDocumentKey, type SettingsDocument } from './settingsDocument';

export type SettingsDocumentHostProps = {
  documentKey: string;
  defaultDocument: WebpageBlock[];
  /** Additive authored-template migrations; never receives live form values. */
  upgradeDocument?: (blocks: WebpageBlock[]) => WebpageBlock[];
  scopeKey: string;
  title?: string;
  editLayoutLabel?: string;
  /** Keep a live commit's transient authority mounted until it settles. */
  layoutEditingDisabled?: boolean;
  /** View-only consumers render the saved document without layout management UI. */
  showLayoutControls?: boolean;
  /** The normal view also uses the editable document as its runtime draft. */
  previewRuntimeLayoutDraft?: boolean;
  /** Opt in to the existing Builder media upload controls in this document. */
  allowMediaUploads?: boolean;
  /** Keep the duplicate floating Lopu bubble off narrow control workspaces.
   * The shared navigation opener and an already-open assistant remain available. */
  clearMobileLaunchers?: boolean;
  /** Optional scoped legacy document, consulted only when no durable document exists. */
  loadFallbackDocument?: () => SettingsDocument | null;
  persistence?: 'account' | 'device';
  /** Upgrade loaded authored blocks before both rendering and Builder selection; never transforms live edits. */
  migrateBlocks?: (blocks: WebpageBlock[]) => WebpageBlock[];
  /** Native hosts provide their selected authenticated API transport. */
  accountTransport?: { origin: string; fetch: typeof fetch; currentOrigin: () => string };
  children: (render: SettingsDocumentControls) => React.ReactNode;
};

export type SettingsDocumentControls = {
  blocks: WebpageBlock[]; chrome: BuilderChrome | null; editing: boolean;
  /** Authored blocks only; the same validation, account scope and revision fence as Builder saves. */
  setBlocks: (blocks: WebpageBlock[]) => void;
  save: () => Promise<{ ok: boolean; error?: string; id?: string }>;
  canSave: boolean; saving: boolean; dirty: boolean;
};

const OfflineContents = React.createContext<React.ReactNode>(null);
function OfflineDocument() { return <>{React.useContext(OfflineContents)}</>; }
function OfflineSettingsRouter({ children }: { children: React.ReactNode }) {
  const [router] = React.useState(() => createMemoryRouter([{ id: 'root', path: '*', element: <OfflineDocument /> }], {
    initialEntries: ['/offline-settings'], hydrationData: { loaderData: { root: { user: null, dataPlane: null } } }
  }));
  React.useEffect(() => () => router.dispose(), [router]);
  return <OfflineContents.Provider value={children}><RouterProvider router={router} /></OfflineContents.Provider>;
}

/** Offline recovery can mount outside the app router. The local boundary only
 * supplies empty route context to existing Builder controls; it never fetches
 * root data or manufactures an authenticated account. */
export function SettingsDocumentHost(props: SettingsDocumentHostProps) {
  const router = React.useContext(UNSAFE_DataRouterContext);
  return router ? <ScopedSettingsDocument {...props} /> : <OfflineSettingsRouter><ScopedSettingsDocument {...props} /></OfflineSettingsRouter>;
}

/** The last saved account document from this browser's preview cache, with no
 * network read. Always-mounted chrome (the navigation logo) paints from it and
 * mounts a SettingsDocumentHost only when the person opens that surface. */
export function useSettingsDocumentPreview(documentKey: string, defaultDocument: WebpageBlock[]): WebpageBlock[] {
  const user = useCurrentUser();
  const dataPlane = useDataPlane();
  const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
  const key = settingsDocumentKey({ origin, ownerId: user?.id || 'anonymous', dataPlane: dataPlane || 'unavailable', documentKey });
  const cacheKey = `tt-settings-preview:${key}`;
  const [, reread] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    const changed = (event: Event) => {
      const changedKey = event instanceof CustomEvent ? event.detail?.key : (event as StorageEvent).key;
      if (changedKey === key || changedKey === cacheKey) reread();
    };
    window.addEventListener('thingtime:settings-document-saved', changed);
    window.addEventListener('storage', changed);
    return () => { window.removeEventListener('thingtime:settings-document-saved', changed); window.removeEventListener('storage', changed); };
  }, [key, cacheKey]);
  const cached = readLocalCache<unknown>(cacheKey);
  const generation = JSON.stringify(cached);
  return React.useMemo(() => settingsDocumentSeed(defaultDocument, '', cached).blocks,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- generation is the cached document's value
    [generation, defaultDocument]);
}

function ScopedSettingsDocument(props: SettingsDocumentHostProps) {
  const user = useCurrentUser();
  const dataPlane = useDataPlane();
  const origin = props.accountTransport?.origin ?? (typeof window === 'undefined' ? 'http://localhost' : window.location.origin);
  const ownerId = props.persistence === 'device' ? 'device' : user?.id || 'anonymous';
  const plane = props.persistence === 'device' ? props.scopeKey : dataPlane || 'unavailable';
  const scope = React.useMemo(() => ({ origin, ownerId, dataPlane: plane, documentKey: props.documentKey }), [origin, ownerId, plane, props.documentKey]);
  const key = settingsDocumentKey(scope);
  return <SettingsDocumentSession key={`${key}:${props.scopeKey}`} {...props} documentScope={scope}
    writable={props.persistence === 'device' || (!!user?.id && !!dataPlane && !user.temporary)} />;
}

function SettingsDocumentSession({ defaultDocument, upgradeDocument, title = 'Settings layout', persistence = 'account', accountTransport, children, documentScope, writable, layoutEditingDisabled = false, showLayoutControls = true, loadFallbackDocument, migrateBlocks }: SettingsDocumentHostProps & {
  documentScope: Parameters<typeof settingsDocumentKey>[0]; writable: boolean;
}) {
  const key = settingsDocumentKey(documentScope);
  const [defaults] = React.useState(() => settingsDocumentBlocks(defaultDocument));
  const upgrade = React.useCallback((value: SettingsDocument): SettingsDocument => upgradeDocument ? { ...value, blocks: settingsDocumentBlocks(upgradeDocument(value.blocks)) } : value, [upgradeDocument]);
  const cacheKey = `tt-settings-preview:${key}`;
  const initial = (): SettingsDocument => settingsDocumentSeed(defaults, title,
    readLocalCache<unknown>(persistence === 'device' ? key : cacheKey), loadFallbackDocument);
  const [document, setDocument] = React.useState<SettingsDocument>(() => { const seed = upgrade(initial()); return migrateBlocks ? { ...seed, blocks: settingsDocumentBlocks(migrateBlocks(seed.blocks)) } : seed; });
  const [saved, setSaved] = React.useState(document);
  const [editing, setEditing] = React.useState(false);
  const { active: pageBuilderActive } = useCurrentPageBuilder();
  const showControls = showLayoutControls && pageBuilderActive;
  if (!pageBuilderActive && editing) setEditing(false);
  const [ready, setReady] = React.useState(!writable);
  const [error, setError] = React.useState('');
  const [reload, setReload] = React.useState(0);
  const controller = React.useRef(new AbortController());
  const current = React.useRef(document); current.current = document;
  const revision = React.useRef(0);
  const loadingRevision = React.useRef(0);
  const dirty = JSON.stringify(document.blocks) !== JSON.stringify(saved.blocks) || document.name !== saved.name;
  const dirtyRef = React.useRef(dirty); dirtyRef.current = dirty;
  const adapter = React.useMemo(() => typeof window === 'undefined' ? null : persistence === 'device'
    ? localSettingsDocumentAdapter(documentScope, window.localStorage, navigator.locks)
    : accountSettingsDocumentAdapter(documentScope, accountTransport), [documentScope, persistence, accountTransport]);
  React.useEffect(() => {
    if (controller.current.signal.aborted) controller.current = new AbortController();
    return () => controller.current.abort();
  }, []);
  React.useEffect(() => {
    if (!writable || !adapter) return;
    const signal = controller.current.signal;
    let active = true;
    const load = ++loadingRevision.current;
    const edit = revision.current;
    void adapter.load(signal).then(value => {
      if (!active || signal.aborted || load !== loadingRevision.current) return;
      setReady(true); setError('');
      if (revision.current !== edit || dirtyRef.current) return;
      const fallback = !value ? loadFallbackDocument?.() : null;
      const next = upgrade(value || (fallback ? { blocks: settingsDocumentBlocks(fallback.blocks), name: fallback.name, revision: null } : { blocks: defaults, name: title, revision: null }));
      setDocument(migrateBlocks ? { ...next, blocks: settingsDocumentBlocks(migrateBlocks(next.blocks)) } : next); setSaved(next);
      if (persistence === 'account' && value) writeLocalCache(cacheKey, value);
    }).catch(() => { if (active && !signal.aborted && load === loadingRevision.current) { setReady(false); setError('Could not load your layout. The current view is preserved; retry before saving.'); } });
    return () => { active = false; };
  }, [adapter, reload, writable, cacheKey, defaults, persistence, title, upgrade, loadFallbackDocument, migrateBlocks]);
  React.useEffect(() => {
    const reconcile = (event: Event) => {
      const changedKey = event instanceof CustomEvent ? event.detail?.key : (event as StorageEvent).key;
      if ((changedKey === key || changedKey === cacheKey) && !dirtyRef.current && !saving.current) setReload(value => value + 1);
    };
    window.addEventListener('thingtime:settings-document-saved', reconcile);
    window.addEventListener('storage', reconcile);
    return () => { window.removeEventListener('thingtime:settings-document-saved', reconcile); window.removeEventListener('storage', reconcile); };
  }, [key, cacheKey]);
  const update = (blocks: WebpageBlock[]) => {
    if (saving.current) return;
    try { const safe = settingsDocumentBlocks(blocks); revision.current++; setDocument(previous => ({ ...previous, blocks: safe })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'This layout change is unavailable.'); }
  };
  const saving = React.useRef(false);
  const [saveBusy, setSaveBusy] = React.useState(false);
  const save = async () => {
    if (saving.current) return { ok: false, error: 'A layout save is already running.' };
    if (!writable || !ready || !adapter) return { ok: false, error: 'Reload the current account layout before saving.' };
    const signal = controller.current.signal;
    saving.current = true; setSaveBusy(true);
    const snapshot = current.current;
    const edit = revision.current;
    try {
      const next = await adapter.save(snapshot, signal);
      if (signal.aborted) return { ok: false, error: 'Settings scope changed.' };
      loadingRevision.current++;
      setSaved(next);
      setDocument(previous => revision.current === edit ? next : { ...previous, id: next.id, revision: next.revision });
      if (persistence === 'account') writeLocalCache(cacheKey, next);
      setError('');
      window.dispatchEvent(new CustomEvent('thingtime:settings-document-saved', { detail: { key } }));
      return { ok: true, id: next.id };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The layout could not be saved.';
      if (!signal.aborted) setError(message);
      return { ok: false, error: message };
    } finally { saving.current = false; if (!signal.aborted) setSaveBusy(false); }
  };
  const draft: UseWebpageDraft = {
    loading: !ready, error: !!error, blocks: document.blocks, setBlocks: update, dirty,
    resolved: { page: { id: document.id || `local-${documentScope.documentKey}`, crystal: { name: document.name, blocks: document.blocks }, author: { id: documentScope.ownerId }, acl: ['tt:user'] }, source: 'user', componentsByRef: {} },
    componentsByRef: {}, addComponent: () => setError('External component sources cannot run inside this settings layout.'),
    ensureComponent: async () => { throw new Error('Use intrinsic blocks in this settings layout.'); }, markSaved: () => {},
    save, resetToDefault: async () => { update(defaults); return { ok: true }; },
    discardDraft: () => { revision.current++; setDocument(saved); }, refresh: () => setReload(value => value + 1)
  };
  // Keep unsaved edits available for reentry without applying them to the live view.
  const viewBlocks = !pageBuilderActive && !previewRuntimeLayoutDraft && dirty
    ? migrateBlocks ? settingsDocumentBlocks(migrateBlocks(saved.blocks)) : saved.blocks
    : document.blocks;
  return <Box minW={0} data-settings-document={documentScope.documentKey} data-tt-mobile-control-workspace={clearMobileLaunchers ? true : undefined}>
    {showControls && <Flex gap={2} mb={2} align="center" flexWrap="wrap">
      <Button size="xs" variant="ghost" isDisabled={saveBusy || layoutEditingDisabled} onClick={() => setEditing(value => !value)}>{editing ? 'Done editing layout' : editLayoutLabel}</Button>
      {dirty && <Text fontSize="xs">Unsaved layout</Text>}
      {editing && <Button size="xs" isDisabled={!ready || !writable || !dirty || saveBusy} onClick={() => void save()}>Save layout</Button>}
      {!writable && <Text fontSize="xs">Sign in to save a personal layout.</Text>}
    </Flex>}
    {showLayoutControls && error && <Flex gap={2} align="center"><Text role="alert" fontSize="xs">{error}</Text><Button size="xs" onClick={() => setReload(value => value + 1)}>Retry</Button></Flex>}
    {showControls && editing ? <SettingsEditor key="edit" allowMediaUploads={allowMediaUploads} draft={draft} name={document.name} onName={name => { if (saving.current) return; revision.current++; setDocument(previous => ({ ...previous, name })); }}>
      {chrome => children({ blocks: document.blocks, chrome, editing: true, setBlocks: update, save, canSave: ready && writable && !saveBusy, saving: saveBusy, dirty })}
    </SettingsEditor> : <React.Fragment key="view">{children({ blocks: viewBlocks, chrome: null, editing: false, setBlocks: update, save, canSave: ready && writable && !saveBusy, saving: saveBusy, dirty })}</React.Fragment>}
  </Box>;
}

function SettingsEditor({ draft, name, onName, allowMediaUploads, children }: { allowMediaUploads: boolean; draft: UseWebpageDraft; name: string; onName: (name: string) => void; children: (chrome: BuilderChrome) => React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const inspectBlock = React.useCallback(() => setOpen(true), []);
  const builder = useBuilderChrome(draft, { allowedBlockTypes: SETTINGS_BLOCK_TYPES, onInspect: inspectBlock });
  React.useEffect(() => { if (builder.selectedId) setOpen(true); }, [builder.selectedId]);
  return <>
    <Button size="xs" mb={2} onClick={() => setOpen(true)}>Open Builder inspector</Button>
    {children(builder.chrome)}{builder.insertMenu}
    {open && <BuilderDrawer allowedBlockTypes={SETTINGS_BLOCK_TYPES} allowDataSources={false} title="Settings layout" mode="site" hideTransfer draft={draft} selectedId={builder.selectedId}
      onSelectBlock={id => builder.chrome.onSelect(id)} onDeselect={builder.deselect} onClose={() => setOpen(false)} pageName={name} onPageName={onName}
      onUploadToBlock={allowMediaUploads ? builder.uploadToBlock : undefined}
      audienceAcl={['tt:user']} onAudienceAcl={() => {}} helpText="Edit this layout with normal Builder blocks. Live operations pause while editing. Save stores only the authored layout." />}
  </>;
}
