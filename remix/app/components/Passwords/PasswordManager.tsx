import { PasswordAuthenticatorSetup } from './PasswordAuthenticatorSetup';
import { PasswordBrandMark } from './PasswordBrandMark';
import { PasswordSource } from './PasswordSource';
import { PasswordGenerator } from './PasswordGenerator';
import { PasswordIconEditor } from './PasswordIcon';
import { PasswordPasskeySetup } from './PasswordPasskeySetup';
import { createPasswordBackup } from '~/passwords/backup.client';
import { PasswordAttachments } from './PasswordAttachments';
import { accountPasswordStorage } from '~/passwords/files.client';
import { newPasswordFile, type PasswordFile } from '~/passwords/fileCrypto';
import { PasswordPreviewList } from './PasswordPreviewList';
import { PasswordVerificationSettings } from './PasswordVerificationSettings';
import React from 'react';
import { Box, Button, Flex, Heading, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Text } from '@chakra-ui/react';
import { Link, useLocation } from 'react-router';
import { AccountPasswordWorkspace } from './AccountPasswordWorkspace';
import { DevicePasswordManager } from './DevicePasswordManager';
import type { LocalPasswordVault } from '~/local-workspace/passwordVault';
import { isAnonymousWorkspace, currentAccountWorkspace, canSyncAccountWorkspace, subscribeWorkspaceBinding, workspaceIdentityKey, subscribeWorkspaceIdentity, announceLocalWorkspaceChange, LOCAL_WORKSPACE_CHANGED } from '~/local-workspace/runtime.client';
import { useDataPlane } from '~/hooks/useDataPlane';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { TransientPrivateControls } from '../Builder/TransientPrivateControls';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { passwordAuthenticatorSetupBlocks, passwordManagerBlocks, passwordSignInBlocks, upgradePasswordManagerBlocks } from './passwordManagerBlocks';
import { passwordPropertyShape, passwordPropertyValues, patchPasswordProperty } from '~/passwords/structuredFields';
import { passwordEntryDisplay } from './passwordEntryDisplay';
import { totpCode } from '~/passwords/totp';
import { activityInterval, clearActivityInterval } from '~/activity/activityManager';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';
import { emptyPasswordEntry, FIELD_TYPES, PASSWORD_TYPES, type PasswordEntry, type PasswordMetadata, type FieldType } from '~/passwords/model';
import { passwordRequest } from '~/passwords/client';
import { acceptPasswordInvite, listPasswordEntries, listPasswordVaults, revokePasswordGrant } from '~/passwords/vaults.client';
import { canEditPasswordItems, type PasswordInvite, type PasswordScope, type PasswordVault } from '~/passwords/vaults';
import { PasswordEntryVault, PasswordVaultCreateDialog, PasswordVaultDocument, PasswordVaultSettingsDialog, passwordVaultErrorMessage } from './PasswordVaults';
import { isPasswordVaultScope, passwordEntryReadOnly, passwordVaultHeaderDisplay, passwordVaultNavDisplay, type PasswordEntryPlacement } from './passwordVaultBlocks';
import { previewPasswordFile, visitPasswordFile, passwordImportErrorMessage, exportPasswordBackup, type PasswordFormat, type PasswordImportPreview } from '~/passwords/transfer';
import { scanQrFile, scanQrScreen } from '~/passwords/qr.client';
import { hasNativePasswordProvider, nativePasswordProvider } from '~/passwords/native.client';
import { AuthenticatorSetupSession, supportsAuthenticatorSetup, type SetupNotice } from '~/passwords/authenticatorSetup.client';

/** `placement` is where the item lives and what this account may do with it.
 * It never travels in a save body except as the new item's destination vault. */
type Draft = { id: string; revision: number; entry: PasswordEntry; placement: PasswordEntryPlacement };
const placementOf = (record: Partial<PasswordMetadata>): PasswordEntryPlacement => ({ vaultId: record.vaultId ?? null, ...(record.role ? { role: record.role } : {}), ...(record.ownerId ? { ownerId: record.ownerId } : {}), ...(record.shared ? { shared: true } : {}) });
const changed = () => window.dispatchEvent(new Event('thingtime:passwords-changed'));
export function PasswordManager() {
  const user = useCurrentUser(), location = useLocation(), plane = useDataPlane();
  const identity = React.useSyncExternalStore(subscribeWorkspaceIdentity, workspaceIdentityKey, () => '');
  const accountScope = React.useMemo(() => identity ? currentAccountWorkspace() : null, [identity]);
  return <Box width="100%" pt="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))">{isAnonymousWorkspace() ? <DevicePasswordManager key={`${identity}:${location.key}`}>{vault => <PasswordManagerScope ownerId="local-workspace" localVault={vault} />}</DevicePasswordManager> : accountScope ? <DevicePasswordManager key={`${identity}:${location.key}`} scope={accountScope}>{vault => <AccountPasswordWorkspace vault={vault} scope={accountScope}><PasswordManagerScope ownerId={accountScope.ownerId} localVault={vault} /></AccountPasswordWorkspace>}</DevicePasswordManager> : user && !user.temporary ? <PasswordManagerScope key={`${user.id}:${plane}:${location.key}`} ownerId={user.id} /> : <Box p={6}><Flex alignItems="center" gap={3}><PasswordBrandMark /><Heading size="md">Password manager</Heading></Flex><Text mt={3}>Sign in to unlock your password manager.</Text><Button as={Link} to="/login" mt={3}>Sign in</Button></Box>}</Box>;
}
export function PasswordManagerScope({ ownerId, localVault }: { ownerId: string; localVault?: LocalPasswordVault }) {
  const lopu = useLopu();
  // Account-password approvals belong to an account. The anonymous device
  // vault instead uses its independent passphrase and existing lock lifecycle;
  // mounting account settings here would send a fictitious owner to the API.
  const hasAccountVerification = !localVault || localVault.scope.kind === 'account';
  const storage = React.useMemo(() => {
    if (!localVault) return accountPasswordStorage(ownerId);
    const device = localVault.fileStorage();
    return { ...device,
      uploadFile: async (...args: Parameters<typeof device.uploadFile>) => { const file = await device.uploadFile(...args); announceLocalWorkspaceChange(); return file; },
      removeFile: async (...args: Parameters<typeof device.removeFile>) => { await device.removeFile(...args); announceLocalWorkspaceChange(); }
    };
  }, [ownerId, localVault]);
  const [records, setRecords] = React.useState<PasswordMetadata[]>([]), [cursor, setCursor] = React.useState<string | null>(null);
  // Both belong to one draft, so opening another entry hides them without an effect.
  const [qrFeedback, setQrFeedback] = React.useState<{ draftId: string; ok: boolean; message: string } | null>(null);
  const [highlight, setHighlight] = React.useState<{ draftId: string; fieldId: string } | null>(null);
  const [configured, setConfigured] = React.useState<boolean | null>(null), [busy, setBusy] = React.useState(false), [error, setError] = React.useState('');
  const [iconBusyState, setIconBusy] = React.useState(false), [moveBusy, setMoveBusy] = React.useState(false);
  const iconBusy = iconBusyState || moveBusy;
  // Vault selection lives in component memory only; a reload starts at All items.
  const [scope, setScope] = React.useState<PasswordScope>('all');
  const invitesShown = React.useRef(false);
  const [vaults, setVaults] = React.useState<PasswordVault[]>([]), [sharedCount, setSharedCount] = React.useState(0), [invites, setInvites] = React.useState<PasswordInvite[]>([]);
  const [vaultsLoading, setVaultsLoading] = React.useState(true), [vaultsReady, setVaultsReady] = React.useState(false), [vaultError, setVaultError] = React.useState('');
  // False only when the selected API predates vaults: the personal list keeps working.
  const [vaultSupport, setVaultSupport] = React.useState(true);
  const [vaultDialog, setVaultDialog] = React.useState<{ kind: 'create' } | { kind: 'settings'; vaultId: string } | null>(null);
  const [wide, setWide] = React.useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  React.useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)'), update = () => setWide(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const vaultEpoch = React.useRef(0), vaultAbort = React.useRef<AbortController | null>(null), scopeRef = React.useRef(scope); scopeRef.current = scope;
  const [draft, setDraft] = React.useState<Draft | null>(null);
  // An opened entry is read first, like any saved Thing; Edit switches the same
  // renderer to edit mode and Cancel returns to the last saved copy.
  const [editing, setEditing] = React.useState(false), [baseline, setBaseline] = React.useState<PasswordEntry | null>(null);
  const editorHeading = React.useRef<HTMLDivElement>(null);
  const editorControls = React.useRef<HTMLDivElement>(null);
  const returnFocus = React.useRef<HTMLElement | null>(null);
  const [openCount, setOpenCount] = React.useState(0);
  React.useLayoutEffect(() => {
    if (!openCount) return;
    const heading = editorHeading.current?.querySelector<HTMLElement>('[data-block-id="pw-entry-heading"]');
    heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: 'start' });
  }, [openCount]);
  const [search, setSearch] = React.useState(''), [sort, setSort] = React.useState('title');
  const [listLoading, setListLoading] = React.useState(true), [settledSearch, setSettledSearch] = React.useState<string | null>(null);
  const listEpoch = React.useRef(0), listAbort = React.useRef<AbortController | null>(null);
  const [transfer, setTransfer] = React.useState<'import' | 'export' | null>(null), [imported, setImported] = React.useState<PasswordImportPreview | null>(null);
  const [format, setFormat] = React.useState<PasswordFormat>('1pux'), [acknowledged, setAcknowledged] = React.useState(false), [progress, setProgress] = React.useState('');
  const [readingImport, setReadingImport] = React.useState(false);
  const importRead = React.useRef<AbortController | null>(null);
  const [deleteConfirm, setDeleteConfirm] = React.useState(false);
  const [nativeAvailable, setNativeAvailable] = React.useState(false);
  React.useEffect(() => { const check = () => setNativeAvailable((!localVault || (localVault.scope.kind === 'account' && canSyncAccountWorkspace(localVault.scope))) && hasNativePasswordProvider()); check(); const off = subscribeWorkspaceBinding(check); window.addEventListener('thingtime:native-bridge-ready', check); return () => { off(); window.removeEventListener('thingtime:native-bridge-ready', check); }; }, [localVault]);
  const generation = React.useRef(0), active = React.useRef(true), controllers = React.useRef(new Set<AbortController>());
  const invocationSignal = React.useRef<AbortSignal | null>(null), runSignal = React.useRef<AbortSignal | null>(null);
  const operationSignal = (own: AbortSignal) => AbortSignal.any([own, ...(runSignal.current ? [runSignal.current] : []), ...(invocationSignal.current ? [invocationSignal.current] : [])]);
  const retry = React.useRef<{ payload: string; writeId: string } | null>(null), importSource = React.useRef<{ file: File; count: number; saved: number; archive?: { id: string; writeId: string; saved: boolean }; filesSaved?: number; entryIds?: Map<number, string>; restoredIds?: Map<string, string>; iconFiles?: Map<number, string>; pendingIcon?: { id: string; revision: number; writeId: string; entry: PasswordEntry }; pendingFile?: PasswordFile; pending?: { id: string; writeId: string; entry: PasswordEntry } } | null>(null);
  const clear = React.useCallback(() => {
    listEpoch.current++; setListLoading(false); generation.current++; controllers.current.forEach(controller => controller.abort()); controllers.current.clear(); runSignal.current = null;
    resetCopy(); setRevealed({}); setCodes({}); setDraft(null); setIconBusy(false); setImported(null); importSource.current = null; importRead.current?.abort(); importRead.current = null; setReadingImport(false); retry.current = null; setTransfer(null); setBusy(false); setDeleteConfirm(false); setCustomLabel(''); setAcknowledged(false); setProgress('');
  }, []);
  const retire = React.useCallback(() => { copyEpoch.current++; copyCleanup.current?.(); active.current = false; generation.current++; controllers.current.forEach(controller => controller.abort()); controllers.current.clear(); }, []);
  React.useEffect(() => {
    active.current = true;
    // Tab switching and the screen picker must not silently discard unsaved
    // entries. Mask visible secrets, retain drafts only in component memory.
    const hidden = () => { if (document.visibilityState === 'hidden') window.dispatchEvent(new Event('thingtime:mask-vault-values')); };
    window.addEventListener('pagehide', clear); window.addEventListener('thingtime:hide-vault-values', clear); document.addEventListener('visibilitychange', hidden);
    return () => { active.current = false; generation.current++; controllers.current.forEach(c => c.abort()); controllers.current.clear(); window.removeEventListener('pagehide', clear); window.removeEventListener('thingtime:hide-vault-values', clear); document.removeEventListener('visibilitychange', hidden); };
  }, [clear]);
  const request = React.useCallback(async (body?: Record<string, unknown>, next?: string, query?: string, signal?: AbortSignal) => {
    const controller = new AbortController(), version = generation.current; controllers.current.add(controller);
    const requestSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
    try { let result;
      for (let attempt = 0; ; attempt++) {
        try { result = localVault ? await localVault.request(body, next, requestSignal, query) : await passwordRequest(ownerId, body, requestSignal, next, query, !body);
          if (localVault && (body?.operation === 'save' || body?.operation === 'delete')) announceLocalWorkspaceChange(); break; }
        catch (error: any) {
          if (error?.status !== 429 || attempt >= 3 || requestSignal.aborted) throw error;
          setProgress(`Rate limit reached. Continuing in ${error.retryAfter} seconds…`);
          await new Promise<void>((resolve, reject) => {
            const abort = () => { clearTimeout(timer); reject(new DOMException('Cancelled', 'AbortError')); };
            const timer = setTimeout(() => { requestSignal.removeEventListener('abort', abort); resolve(); }, error.retryAfter * 1000);
            requestSignal.addEventListener('abort', abort, { once: true });
            if (requestSignal.aborted) abort();
          });
        }
      } if (!active.current || version !== generation.current || requestSignal.aborted) throw new DOMException('Cancelled', 'AbortError'); return result; }
    finally { controllers.current.delete(controller); }
  }, [ownerId, localVault]);
  const refresh = React.useCallback(async (next?: string) => {
    listAbort.current?.abort();
    const controller = new AbortController(), epoch = ++listEpoch.current, version = generation.current;
    const signal = parentSignal ? AbortSignal.any([controller.signal, parentSignal]) : controller.signal;
    listAbort.current = controller; controllers.current.add(controller); setListLoading(true);
    const current = () => active.current && epoch === listEpoch.current && version === generation.current && !signal.aborted;
    try {
      const result = await request(undefined, next, search.trim(), controller.signal);
      if (!current()) return;
      setRecords(prev => next ? [...prev.filter(item => !result.entries.some((entry: PasswordMetadata) => entry.id === item.id)), ...result.entries] : result.entries);
      setCursor(result.nextCursor); setConfigured(result.configured); setSettledSearch(search);
    } catch (reason) { if (current()) throw reason; }
    finally { controllers.current.delete(controller); if (current()) setListLoading(false); }
  }, [request, search]);
  const showError = React.useCallback((reason: any) => { if (reason?.name === 'AbortError' || !active.current) return; if (reason?.status === 401 || reason?.code === 'WORKSPACE_CHANGED' || (!localVault && reason?.status === 409 && /account/.test(reason.message))) { clear(); setRecords([]); } setError(reason instanceof Error ? reason.message : 'Please try again.'); }, [clear, localVault]);
  React.useEffect(() => {
    const timer = setTimeout(() => refresh().catch(showError), 200);
    const check = () => { clearTimeout(timer); refresh().catch(showError); };
    window.addEventListener('focus', check);
    if (localVault) window.addEventListener(LOCAL_WORKSPACE_CHANGED, check);
    return () => { clearTimeout(timer); listAbort.current?.abort(); window.removeEventListener('focus', check); window.removeEventListener(LOCAL_WORKSPACE_CHANGED, check); };
  }, [refresh, showError, localVault]);
  const clearAndRefresh = () => { clear(); refresh().catch(showError); };
  const closeEntry = () => {
    const trigger = returnFocus.current;
    clearAndRefresh();
    if (trigger?.isConnected) trigger.focus();
  };
  const changeSearch = (value: string) => {
    listEpoch.current++; listAbort.current?.abort(); setListLoading(true); setError(''); setSearch(value);
  };
  const run = async (work: () => Promise<void>) => {
    if (busy || iconBusy || (runSignal.current && !runSignal.current.aborted) || invocationSignal.current?.aborted) return;
    const version = generation.current, controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, ...(invocationSignal.current ? [invocationSignal.current] : [])]);
    controllers.current.add(controller); runSignal.current = signal; setBusy(true); setError('');
    const release = () => { if (runSignal.current === signal) { runSignal.current = null; if (active.current && version === generation.current) setBusy(false); } };
    signal.addEventListener('abort', release, { once: true });
    try { signal.throwIfAborted(); await work(); signal.throwIfAborted(); }
    catch (reason) { if (!signal.aborted && version === generation.current) showError(reason); }
    finally { signal.removeEventListener('abort', release); controllers.current.delete(controller); release(); }
  };
  const updateEntry = (entry: PasswordEntry) => { resetCopy(); setDraft(prev => prev ? { ...prev, entry } : prev); };
  const addTotp = (value: string) => setDraft(prev => prev ? { ...prev, entry: { ...prev.entry, fields: [...prev.entry.fields, { id: crypto.randomUUID(), label: 'Verification code', type: 'totp', value }] } } : prev);
  const save = () => run(async () => {
    if (!draft) return;
    const payload = JSON.stringify(draft); if (retry.current?.payload !== payload) retry.current = { payload, writeId: crypto.randomUUID() };
    const result = await request({ operation: 'save', ...draft, writeId: retry.current.writeId });
    retry.current = null; setDraft(prev => prev?.id === draft.id ? { ...prev, revision: result.record.revision } : prev);
    const username = passwordPreviewUsername(draft.entry);
    const record = { ...result.record, ...(username ? { username } : {}), ...(!localVault && !result.record.icon && passwordWebsiteOrigins(draft.entry).length ? { websiteIcon: true } : {}) };
    setRecords(prev => [...prev.filter(item => item.id !== record.id), record]); changed(); lopu({ title: 'Password entry saved', status: 'success' });
  }); };
  const read = (record: PasswordMetadata, trigger: HTMLElement | null) => run(async () => {
    const result = await request({ operation: 'read', id: record.id });
    returnFocus.current = trigger;
    setDraft({ id: result.id, revision: result.revision, entry: result.entry });
    retry.current = null;
    setDeleteConfirm(false);
    setOpenCount(value => value + 1);
  });
  const read = (record: PasswordMetadata) => run(async () => { resetCopy(); const result = await request({ operation: 'read', id: record.id }); setRevealed({}); setDraft({ id: result.id, revision: result.revision, entry: result.entry }); retry.current = null; setDeleteConfirm(false); });
  const loadImport = async (file?: File) => {
    if (!file || busy) return;
    importRead.current?.abort();
    const controller = new AbortController(), version = generation.current, signal = operationSignal(controller.signal);
    importRead.current = controller; controllers.current.add(controller);
    const current = () => active.current && version === generation.current && importRead.current === controller && !signal.aborted;
    setError(''); setProgress('Reading export…'); setImported(null); importSource.current = null; setReadingImport(true);
    try {
      const result = await previewPasswordFile(file, signal, count => { if (current() && count % 50 === 0) setProgress(`${count} entries checked…`); });
      if (!current()) return;
      setImported(localVault && file.name.toLowerCase().endsWith('.1pux') ? { ...result, warnings: [...result.warnings, 'Imported icon images are retained as encrypted archive attachments. Applying them as device entry icons is not available yet.'] } : result); importSource.current = { file, count: result.count, saved: 0 }; setProgress('');
    } catch (reason) {
      if (current()) { setError(passwordImportErrorMessage(reason)); setProgress(''); }
    } finally { controllers.current.delete(controller); if (active.current && version === generation.current && importRead.current === controller) setReadingImport(false); }
  };
  const commitImport = () => run(async () => {
    const source = importSource.current;
    if (!source || readingImport) return;
    const controller = new AbortController(), signal = operationSignal(controller.signal); controllers.current.add(controller);
    try {
      if (source.file.name.toLowerCase().endsWith('.1pux')) {
        source.archive ??= { id: crypto.randomUUID(), writeId: crypto.randomUUID(), saved: false };
        if (!source.archive.saved) {
          await request({ operation: 'save', id: source.archive.id, writeId: source.archive.writeId, revision: 0, entry: { title: `1Password archive · ${source.file.name}`, passwordType: 'document', fields: [{ id: 'archive-format', label: 'Archive format', type: 'text', value: '1pux' }, { id: 'notes', label: 'Notes', type: 'notes', value: 'Original archive members, including account and vault metadata, documents, icons, and unknown properties. Each member is encrypted separately. Keep this entry to preserve the complete source export.' }] } });
          source.archive.saved = true;
        }
      }
      // Re-read the immutable File, retaining only the current save. On retry,
      // skip acknowledged entries and reuse the pending id/writeId exactly.
      await visitPasswordFile(source.file, { signal, onEntry: async (entry, index, sourceId) => {
        signal.throwIfAborted();
        source.entryIds ??= new Map(); source.restoredIds ??= new Map();
        // Attachment IDs belong to the source vault. Bind an icon only after
        // its encrypted file has been restored to this new owner-local entry.
        if (entry.icon?.kind === 'attachment') {
          if (!localVault) { source.iconFiles ??= new Map(); source.iconFiles.set(index, entry.icon.fileId); }
          const { icon: _sourceIcon, ...withoutIcon } = entry; entry = withoutIcon;
        }
        const mapped = (old: string) => { if (!source.restoredIds!.has(old)) source.restoredIds!.set(old, crypto.randomUUID()); return source.restoredIds!.get(old)!; };
        if (sourceId) source.entryIds.set(index, mapped(sourceId));
        if (index < source.saved) return;
        if (entry.importArchiveId && sourceId) entry = { ...entry, importArchiveId: mapped(entry.importArchiveId) };
        source.pending ??= { entry: { ...entry, ...(!sourceId && source.archive ? { importArchiveId: source.archive.id } : {}) }, id: source.entryIds.get(index) || crypto.randomUUID(), writeId: crypto.randomUUID() };
        source.entryIds.set(index, source.pending.id);
        await request({ operation: 'save', ...source.pending, revision: 0 });
        source.pending = undefined; source.saved++; setProgress(`${source.saved} of ${source.count} saved`);
      }, onFile: async (file, index) => {
        signal.throwIfAborted();
        if (!source.archive || index < (source.filesSaved || 0)) return;
        source.pendingFile ??= { ...newPasswordFile(file.original?.name || file.name, file.size), ...(file.original || { archivePath: file.path, role: file.path.startsWith('files/') ? 'attachment' as const : 'source' as const }) };
        const entryId = file.entryIndex === undefined ? source.archive.id : source.entryIds!.get(file.entryIndex)!;
        const uploaded = await storage.uploadFile(entryId, source.pendingFile, file.open, controller.signal);
        if (file.entryIndex !== undefined && file.original?.id && source.iconFiles?.get(file.entryIndex) === file.original.id) {
          if (!source.pendingIcon) {
            const current = await request({ operation: 'read', id: entryId });
            source.pendingIcon = { id: entryId, revision: current.revision, writeId: crypto.randomUUID(), entry: { ...current.entry, icon: { kind: 'attachment', fileId: uploaded.id } } };
          }
          // Keep the complete identity and payload if the save outcome is
          // uncertain so retry cannot create a second revision or overwrite.
          await request({ operation: 'save', ...source.pendingIcon });
          source.pendingIcon = undefined; signal.throwIfAborted();
        }
        source.pendingFile = undefined; source.filesSaved = index + 1;
        setProgress(`${source.saved} entries and ${source.filesSaved} archive files saved`);
      } });
      signal.throwIfAborted(); importSource.current = null; setImported(null); setTransfer(null); await refresh(undefined, signal); signal.throwIfAborted(); changed(); lopu({ title: 'Password import complete', status: 'success' });
    } finally { controllers.current.delete(controller); }
  });
  const download = () => run(async () => {
    if (format === '1pux') {
      const controller = new AbortController(), signal = operationSignal(controller.signal); controllers.current.add(controller);
      try {
        const blob = await createPasswordBackup(storage, controller.signal, setProgress); controller.signal.throwIfAborted();
        const url = URL.createObjectURL(blob), anchor = document.createElement('a'); anchor.href = url; anchor.download = 'thingtime-passwords.1pux'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        setTransfer(null); setAcknowledged(false); setProgress(''); return;
      } finally { controllers.current.delete(controller); }
    }
    const values: PasswordEntry[] = []; let next: string | undefined;
    do { const page = await request({ operation: 'export', ...(next ? { cursor: next } : {}) }); values.push(...page.entries.map((record: { entry: PasswordEntry }) => record.entry)); next = page.nextCursor || undefined; setProgress(`${values.length} entries prepared`); } while (next);
    const result = exportPasswordBackup(values, format), blob = new Blob([result.bytes as BlobPart], { type: result.mime }), url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `thingtime-passwords.${result.extension}`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    setTransfer(null); setAcknowledged(false); setProgress('');
  });
  const visible = records.filter(record => record.title.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => sort === 'updated' ? b.updatedAt.localeCompare(a.updatedAt) : a.title.localeCompare(b.title));
  const workspaceScope = { sessionLabel: localVault ? localVault.scope.kind === 'anonymous' ? 'Encrypted on this device · never uploaded' : 'Encrypted on this device · account sync runs separately' : 'Unlocked with your Thingtime session', canLock: Boolean(localVault), busy: busy || iconBusy, cannotAdd: busy || iconBusy || configured === false, search, sort,
    loading: listLoading, loadingLabel: search.trim() ? 'Searching all password titles' : 'Refreshing passwords',
    empty: !listLoading && settledSearch === search && !visible.length, emptyLabel: search.trim() ? 'No matching password titles.' : 'Add a login, API key, secure note or authenticator.',
    hasMore: Boolean(cursor && settledSearch === search), cannotLoadMore: listLoading || busy || iconBusy, canRetry: Boolean(error && !listLoading),
    entryTitle: draft?.revision ? 'Edit entry' : 'New entry', saved: Boolean(draft?.revision), deleteConfirm };
  const workspaceActions: TransientBlockActions = {
    'password.add': () => { if (busy || iconBusy || configured === false) return; clearAndRefresh(); setDraft({ id: crypto.randomUUID(), revision: 0, entry: emptyPasswordEntry() }); setOpenCount(value => value + 1); },
    'password.import': () => { if (!busy && !iconBusy) { clearAndRefresh(); setTransfer('import'); } },
    'password.export': () => { if (!busy && !iconBusy) { clearAndRefresh(); setTransfer('export'); } },
    'password.close': closeEntry,
    'password.lock': () => { if (localVault) { clear(); localVault.lock(); } },
    'password.search': ({ value }) => changeSearch(String(value ?? '')),
    'password.sort': ({ value }) => { if (value === 'title' || value === 'updated') setSort(value); },
    'password.read': ({ inputs }) => { const record = records.find(record => record.id === inputs.id); if (record) return read(record); },
    'password.more': () => { if (cursor && settledSearch === search && !listLoading) return run(() => refresh(cursor, runSignal.current || undefined)); },
    'password.retry': ({ signal }) => { setError(''); return refresh(undefined, signal).catch(showError); },
    'native.connect': () => run(async () => { const signal = runSignal.current!; const result = await nativePasswordProvider('connect', ownerId); signal.throwIfAborted(); setNativeMessage(result.message); }),
    'native.disconnect': () => run(async () => { const signal = runSignal.current!; const result = await nativePasswordProvider('disconnect', ownerId); signal.throwIfAborted(); setNativeMessage(result.message); }),
    'entry.title': ({ value }) => edit(entry => ({ ...entry, title: String(value || '') })),
    'entry.tags': ({ value }) => edit(entry => ({ ...entry, tags: String(value || '').split('\n') })),
    'entry.type': ({ value }) => { if (value !== 'passkey' && PASSWORD_TYPES.includes(value as any) && draft?.entry.passwordType !== 'passkey') edit(entry => ({ ...entry, passwordType: value as PasswordEntry['passwordType'] })); },
    'entry.favorite': ({ value }) => edit(entry => ({ ...entry, favorite: value === true })),
    'entry.archived': ({ value }) => edit(entry => ({ ...entry, archived: value === true })),
    'entry.save': save,
    'entry.delete': () => { if (draft?.revision) setDeleteConfirm(true); },
    'entry.keep': () => setDeleteConfirm(false),
    'entry.confirm-delete': () => run(async () => { if (!draft || !deleteConfirm) return; await request({ operation: 'delete', id: draft.id, revision: draft.revision }); setRecords(prev => prev.filter(record => record.id !== draft.id)); changed(); clearAndRefresh(); }),
    'field.change': ({ inputs, value }) => { const id = fieldId(inputs.id); if (id) { propertyIdentities.current.delete(id); edit(entry => ({ ...entry, fields: entry.fields.map(field => field.id === id ? { ...field, value: String(value || '') } : field) })); } },
    'field.property': ({ inputs, value, setValidity }) => {
      const id = fieldId(inputs.id), identity = id && propertyIdentities.current.get(id);
      if (!id || !identity || String(identity.epoch) !== String(inputs.epoch) || rawFields[id]) return;
      const source = draft!.entry.fields.find(field => field.id === id)!;
      let patched;
      try { patched = patchPasswordProperty(source, inputs.path, value); }
      catch { setValidity?.('Enter a value with the original property type.'); return; }
      setValidity?.('');
      edit(entry => ({ ...entry, fields: entry.fields.map(field => field.id === id ? patched : field) }));
    },
    'field.mode': ({ inputs }) => { const id = fieldId(inputs.id); if (id && !busy) { propertyIdentities.current.delete(id); setRawFields(previous => ({ ...previous, [id]: !previous[id] })); } },
    'field.copy': async ({ inputs, signal }) => {
      const id = fieldId(inputs.id), source = draft;
      // Resolve values only inside this transient adapter. Passkey fields are
      // deliberately excluded: Copy must never become a signing-key export.
      if (!id || !source || source.entry.passwordType === 'passkey' || busy) return;
      const field = source.entry.fields.find(field => field.id === id)!;
      resetCopy();
      const epoch = copyEpoch.current;
      const current = () => active.current && !signal.aborted && epoch === copyEpoch.current && currentDraft.current === source;
      const cancel = () => { if (epoch === copyEpoch.current) resetCopy(); };
      signal.addEventListener('abort', cancel, { once: true });
      copyCleanup.current = () => signal.removeEventListener('abort', cancel);
      try {
        if (!current()) return;
        // Authenticator Copy always means the current code, never its seed or
        // the countdown text displayed alongside it.
        const value = field.type === 'totp' ? (await totpCode(field.value)).code : field.value;
        if (!current()) return;
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(value);
        if (current()) setCopyFeedback({ [id]: field.type === 'totp' ? 'Verification code copied.' : 'Copied.' });
      } catch {
        // Clipboard/crypto exceptions may include sensitive input. Never show
        // their messages or send them through generic Action error reporting.
        if (current()) setCopyFeedback({ [id]: 'Could not copy. Try again.' });
      }
    },
    'field.reveal': ({ inputs }) => { const id = fieldId(inputs.id); if (id) setRevealed(prev => ({ ...prev, [id]: !prev[id] })); },
    'field.up': ({ inputs }) => move(inputs.id, -1), 'field.down': ({ inputs }) => move(inputs.id, 1),
    'field.remove': ({ inputs }) => edit(entry => ({ ...entry, fields: entry.fields.filter(field => field.id !== inputs.id) })),
    'field.label': ({ value }) => setCustomLabel(String(value || '')),
    'field.type': ({ value }) => { if (FIELD_TYPES.includes(value as FieldType)) setCustomType(value as FieldType); },
    'field.add': () => { if (!customLabel.trim()) return; edit(entry => ({ ...entry, fields: [...entry.fields, { id: crypto.randomUUID(), label: customLabel.trim(), type: customType, value: '' }] })); setCustomLabel(''); },
    'field.noop': () => {},
    'qr.screen': () => run(async () => { const version = generation.current, controller = new AbortController(); controllers.current.add(controller); try { const signal = operationSignal(controller.signal); const result = await scanQrScreen(signal); if (!signal.aborted && version === generation.current) addTotp(result); } finally { controllers.current.delete(controller); } }),
    'qr.file': ({ readFile }) => { const file = readFile('qr-file'); if (file) return run(async () => { const version = generation.current, signal = runSignal.current!, result = await scanQrFile(file, signal); if (!signal.aborted && version === generation.current) addTotp(result); }); },
    'transfer.file': ({ readFile }) => loadImport(readFile('import-file')),
    'transfer.format': ({ value }) => { if (['1pux', '1password', 'chrome', 'apple'].includes(String(value))) setFormat(value as PasswordFormat); },
    'transfer.acknowledge': ({ value }) => setAcknowledged(value === true),
    'transfer.confirm': () => { if (scope.passwords.cannotTransfer) return; return transfer === 'import' ? commitImport() : download(); }
  };
  const controls = (kind: React.ComponentProps<typeof PasswordWorkspaceControls>['kind']) => <PasswordWorkspaceControls kind={kind} scopeKey={ownerId} scope={workspaceScope} actions={workspaceActions} />;
  return <Box width="100%" maxWidth="1100px" mx="auto" px={{ base: 3, md: 6 }} py={6}>
    {controls('toolbar')}
    <PasswordAuthenticatorSetup ownerId={ownerId} draft={draft} busy={busy || iconBusy} configured={configured} onSetup={(value, previous) => {
      const base = previous || { id: crypto.randomUUID(), revision: 0, entry: emptyPasswordEntry() };
      setDraft({ ...base, entry: { ...base.entry, fields: [...base.entry.fields, { id: crypto.randomUUID(), label: 'Verification code', type: 'totp', value }] } });
      setOpenCount(count => count + 1);
    }} />
    {configured === false && <Text mt={4}>Password encryption needs deployment configuration before you can save entries.</Text>}
    {hasAccountVerification && <Box mt={4}><PasswordVerificationSettings ownerId={ownerId} /></Box>}
    <PasswordPasskeySetup ownerId={ownerId} nativeAvailable={nativeAvailable} />
    {error && <Text role="alert" color="red.600" mt={4}>{error}</Text>}
    <Flex gap={5} mt={6} alignItems="start" direction={{ base: 'column', md: 'row' }}>
      <Box width={{ base: '100%', md: draft ? '34%' : '100%' }} minWidth={0}>
        {controls('filters')}
        <PasswordPreviewList storage={localVault ? storage : undefined} ownerId={ownerId} entries={visible} disabled={busy || iconBusy} onOpen={read} />
        {controls('status')}
      </Box>
      {draft && <Box ref={editorControls} {...card} flex={1} width={{ base: '100%', md: 'auto' }} minWidth={0}>
        <PasswordWorkspaceControls kind="entry-heading" scopeKey={ownerId} scope={workspaceScope} actions={workspaceActions} headingRef={editorHeading} />
        <PasswordEntryEditor key={`password-fields:${draft.id}`} entry={draft.entry} scopeKey={`${ownerId}:${draft.id}`} disabled={busy || iconBusy} onChange={updateEntry} />
        {draft.entry.passwordType !== 'passkey' && <PasswordGenerator key={`password-generator:${draft.id}`} ownerId={ownerId} origin={window.location.origin} targets={draft.entry.fields.filter(field => field.type === 'password').map(({ id, label }) => ({ id, label }))} disabled={busy || iconBusy} onGenerate={(value, fieldId) => setDraft(current => current?.id === draft.id && current.entry.passwordType !== 'passkey' ? { ...current, entry: { ...current.entry, fields: current.entry.fields.map(field => field.id === fieldId && field.type === 'password' ? { ...field, value } : field) } } : current)} />}
        {hasAccountVerification && <PasswordVerificationSettings key={draft.id} ownerId={ownerId} entryWindow={draft.entry.verificationWindow ?? 'global'} onEntryChange={value=>updateEntry({...draft.entry,verificationWindow:value})} />}
        <PasswordIconEditor storage={localVault ? storage : undefined} ownerId={ownerId} entryId={draft.id} saved={draft.revision > 0} icon={draft.entry.icon} website={draft.entry.fields.find(field => field.type === 'url')?.value} disabled={busy} onBusyChange={setIconBusy} onChange={icon => setDraft(current => current?.id === draft.id ? { ...current, entry: { ...current.entry, icon } } : current)} />
        {draft.entry.onePassword && <PasswordSource ownerId={ownerId} entryId={draft.id} entry={draft.entry} />}
        {draft.revision > 0 ? <PasswordAttachments key={`password-files:${draft.id}`} ownerId={ownerId} storage={storage} entryId={draft.id} /> : <Text mt={5} fontSize="sm">Save this entry to add attachments.</Text>}
        {draft.entry.importArchiveId && <PasswordAttachments key={`password-source-files:${draft.entry.importArchiveId}`} ownerId={ownerId} storage={storage} entryId={draft.entry.importArchiveId} sourceItem={draft.entry.onePassword} readOnly />}
        {controls('authenticator')}
        {controls('entry-actions')}
      </Box>}
    </Flex>
    <Modal isOpen={transfer !== null} onClose={clearAndRefresh} size="xl"><ModalOverlay /><ModalContent mx={3}><ModalHeader><Flex alignItems="center" gap={3}><PasswordBrandMark /><span>{transfer === 'import' ? 'Import passwords' : 'Export passwords'}</span></Flex></ModalHeader><ModalCloseButton /><ModalBody>
      <SettingsDocumentHost documentKey="password-transfer" title="Password transfer layout" defaultDocument={passwordTransferBlocks} scopeKey={ownerId} layoutEditingDisabled={busy}>
        {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={`${ownerId}:${transfer}`} enabled={!editing} actions={workspaceActions} scope={{ passwords: {
          busy, importing: transfer === 'import', exporting: transfer === 'export', importReady: Boolean(imported),
          importSummary: imported ? `${imported.count} entries and ${imported.fileCount} archive files ready` : '',
          importEntries: (imported?.entries || []).map(entry => ({ title: entry.title, type: entry.passwordType.replace(/-/g, ' ') })),
          importMore: imported && imported.count > imported.entries.length ? `and ${imported.count - imported.entries.length} more` : '',
          importWarnings: (imported?.warnings || []).map(message => ({ message })), format, acknowledged, progress, error,
          transferAction: transfer === 'import' ? 'Import entries' : 'Download export',
          cannotTransfer: busy || (transfer === 'import' ? readingImport || !imported || (!imported.count && !imported.fileCount) : !acknowledged)
        } }}><WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare /></TransientBlockHost>}
      </SettingsDocumentHost>
    </ModalBody></ModalContent></Modal>
  </Box>;
}
