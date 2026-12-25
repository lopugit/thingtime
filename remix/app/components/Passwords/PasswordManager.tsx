import { usePasswordAuthenticatorSetup } from './PasswordAuthenticatorSetup';
import { PasswordBrandMark } from './PasswordBrandMark';
import { PasswordSource } from './PasswordSource';
import { PasswordGenerator } from './PasswordGenerator';
import { PasswordIconEditor } from './PasswordIcon';
import { PasswordPasskeySetup } from './PasswordPasskeySetup';
import { createPasswordBackup } from '~/passwords/backup.client';
import { PasswordAttachments } from './PasswordAttachments';
import { uploadPasswordFile } from '~/passwords/files.client';
import { newPasswordFile, type PasswordFile } from '~/passwords/fileCrypto';
import { PasswordPreviewList } from './PasswordPreviewList';
import { PasswordVerificationSettings } from './PasswordVerificationSettings';
import React from 'react';
import { Box, type BoxProps, Button, Flex, Grid, Heading, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay, Text } from '@chakra-ui/react';
import { Link, useLocation } from 'react-router';
import { isBuilderNavVariant, readNavVariantCache } from '~/components/Nav/navVariant';
import { useNavVariant } from '~/components/Nav/useNavVariant';
import { useElectronDesktop } from '~/components/Shell/ShellProvider';
import { passwordsPageScope } from '~/components/Shell/shellScope';
import { isElectronDesktop } from '~/utils/electronBridge';
import { useDataPlane } from '~/hooks/useDataPlane';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { TransientBlockHost } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { passwordTransferBlocks } from './passwordEntryBlocks';
import { PasswordWorkspaceControls } from './PasswordWorkspaceControls';
import type { TransientBlockActions } from '../Builder/TransientBlockHost';
import { PasswordEntryEditor } from './PasswordEntryEditor';
import { QuietDisclosure } from '../Quiet';
import { emptyPasswordEntry, passwordPreviewUsername, type PasswordEntry, type PasswordMetadata } from '~/passwords/model';
import { passwordWebsiteOrigins } from '~/passwords/icons';
import { passwordRequest } from '~/passwords/client';
import { acceptPasswordInvite, listPasswordEntries, listPasswordVaults, revokePasswordGrant } from '~/passwords/vaults.client';
import { canEditPasswordItems, type PasswordInvite, type PasswordScope, type PasswordVault } from '~/passwords/vaults';
import { PasswordEntryVault, PasswordVaultCreateDialog, PasswordVaultDocument, PasswordVaultSettingsDialog, passwordVaultErrorMessage } from './PasswordVaults';
import { isPasswordVaultScope, passwordEntryReadOnly, passwordVaultHeaderDisplay, passwordVaultNavDisplay, type PasswordEntryPlacement } from './passwordVaultBlocks';
import { previewPasswordFile, visitPasswordFile, passwordImportErrorMessage, exportPasswordBackup, type PasswordFormat, type PasswordImportPreview } from '~/passwords/transfer';
import { scanQrFile, scanQrScreen } from '~/passwords/qr.client';
import { totpField } from '~/passwords/totp';
import { hasNativePasswordProvider } from '~/passwords/native.client';

/** `placement` is where the item lives and what this account may do with it.
 * It never travels in a save body except as the new item's destination vault. */
type Draft = { id: string; revision: number; entry: PasswordEntry; placement: PasswordEntryPlacement };
const placementOf = (record: Partial<PasswordMetadata>): PasswordEntryPlacement => ({ vaultId: record.vaultId ?? null, ...(record.role ? { role: record.role } : {}), ...(record.ownerId ? { ownerId: record.ownerId } : {}), ...(record.shared ? { shared: true } : {}) });
const changed = () => window.dispatchEvent(new Event('thingtime:passwords-changed'));
const card = { borderRadius: '12px', p: 4, background: 'var(--tt-card, #fff)', boxShadow: 'var(--tt-shadow-card)' };
// Builder Thingtime draws the viewer's passwords page (Shell/ShellPageHost.tsx,
// page `passwords`) in place of the layout below; it is loaded only then, and
// starts with this module when the last visit used Builder Thingtime.
const loadShellPageHost = () => import('~/components/Shell/ShellPageHost');
if (typeof window !== 'undefined' && isBuilderNavVariant(readNavVariantCache()) && !isElectronDesktop()) void loadShellPageHost();
const ShellPageHost = React.lazy(loadShellPageHost);
/** Moves focus to an entry's heading once each time one opens. It draws inside the
 * editor, which a Builder page mounts a moment after the entry opens. */
function OpenedEntryFocus({ openCount, focused, heading }: { openCount: number; focused: React.RefObject<number>; heading: React.RefObject<HTMLDivElement | null> }) {
  React.useLayoutEffect(() => {
    if (focused.current === openCount) return;
    focused.current = openCount;
    const target = heading.current?.querySelector<HTMLElement>('[data-block-id="pw-entry-heading"]');
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'start' });
  }, [openCount, focused, heading]);
  return null;
}
export function PasswordManager() {
  const user = useCurrentUser(), location = useLocation(), plane = useDataPlane();
  return <Box width="100%" pt="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))">{user && !user.temporary ? <PasswordManagerScope key={`${user.id}:${plane}:${location.key}`} ownerId={user.id} /> : <Box p={6}><Flex alignItems="center" gap={3}><PasswordBrandMark /><Heading size="md">Password manager</Heading></Flex><Text mt={3}>Sign in to unlock your password manager.</Text><Button as={Link} to="/login" mt={3}>Sign in</Button></Box>}</Box>;
}
function PasswordManagerScope({ ownerId }: { ownerId: string }) {
  const lopu = useLopu();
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
  const [openCount, setOpenCount] = React.useState(0), focusedCount = React.useRef(0);
  const { mode: interfaceMode } = useNavVariant(), electron = useElectronDesktop();
  const [search, setSearch] = React.useState(''), [sort, setSort] = React.useState('title');
  const [listLoading, setListLoading] = React.useState(true), [settledSearch, setSettledSearch] = React.useState<string | null>(null);
  const listEpoch = React.useRef(0), listAbort = React.useRef<AbortController | null>(null);
  const [transfer, setTransfer] = React.useState<'import' | 'export' | null>(null), [imported, setImported] = React.useState<PasswordImportPreview | null>(null);
  const [format, setFormat] = React.useState<PasswordFormat>('1pux'), [acknowledged, setAcknowledged] = React.useState(false), [progress, setProgress] = React.useState('');
  const [readingImport, setReadingImport] = React.useState(false);
  const importRead = React.useRef<AbortController | null>(null);
  const [deleteConfirm, setDeleteConfirm] = React.useState(false);
  const [nativeAvailable, setNativeAvailable] = React.useState(false);
  React.useEffect(() => { const check = () => setNativeAvailable(hasNativePasswordProvider()); check(); window.addEventListener('thingtime:native-bridge-ready', check); return () => window.removeEventListener('thingtime:native-bridge-ready', check); }, []);
  const generation = React.useRef(0), active = React.useRef(true), controllers = React.useRef(new Set<AbortController>());
  const retry = React.useRef<{ payload: string; writeId: string } | null>(null), importSource = React.useRef<{ file: File; count: number; saved: number; archive?: { id: string; writeId: string; saved: boolean }; filesSaved?: number; entryIds?: Map<number, string>; restoredIds?: Map<string, string>; iconFiles?: Map<number, string>; pendingIcon?: { id: string; revision: number; writeId: string; entry: PasswordEntry }; pendingFile?: PasswordFile; pending?: { id: string; writeId: string; entry: PasswordEntry } } | null>(null);
  const clear = React.useCallback(() => {
    listEpoch.current++; setListLoading(false); generation.current++; controllers.current.forEach(controller => controller.abort()); controllers.current.clear();
    returnFocus.current = null; setDraft(null); setEditing(false); setBaseline(null); setIconBusy(false); setMoveBusy(false); setVaultDialog(null); setImported(null); importSource.current = null; importRead.current?.abort(); importRead.current = null; setReadingImport(false); retry.current = null; setTransfer(null); setBusy(false); setDeleteConfirm(false); setAcknowledged(false); setProgress('');
  }, []);
  React.useEffect(() => {
    active.current = true;
    // Tab switching and the screen picker must not silently discard unsaved
    // entries. Mask visible secrets, retain drafts only in component memory.
    const hidden = () => { if (document.visibilityState === 'hidden') window.dispatchEvent(new Event('thingtime:mask-vault-values')); };
    window.addEventListener('pagehide', clear); window.addEventListener('thingtime:hide-vault-values', clear); document.addEventListener('visibilitychange', hidden);
    return () => { active.current = false; generation.current++; controllers.current.forEach(c => c.abort()); controllers.current.clear(); window.removeEventListener('pagehide', clear); window.removeEventListener('thingtime:hide-vault-values', clear); document.removeEventListener('visibilitychange', hidden); };
  }, [clear]);
  const request = React.useCallback(async (body?: Record<string, unknown>, next?: string) => {
    const controller = new AbortController(), version = generation.current; controllers.current.add(controller);
    try { const result = await passwordRequest(ownerId, body, controller.signal, next); if (!active.current || version !== generation.current) throw new DOMException('Cancelled', 'AbortError'); return result; }
    finally { controllers.current.delete(controller); }
  }, [ownerId]);
  const refresh = React.useCallback(async (next?: string) => {
    listAbort.current?.abort();
    const controller = new AbortController(), epoch = ++listEpoch.current, version = generation.current;
    listAbort.current = controller; controllers.current.add(controller); setListLoading(true);
    const current = () => active.current && epoch === listEpoch.current && version === generation.current && !controller.signal.aborted;
    try {
      const result = vaultSupport ? await listPasswordEntries(ownerId, scope, controller.signal, next, search.trim())
        : await passwordRequest(ownerId, undefined, controller.signal, next, search.trim(), true);
      if (!current()) return;
      setRecords(prev => next ? [...prev.filter(item => !result.entries.some((entry: PasswordMetadata) => entry.id === item.id)), ...result.entries] : result.entries);
      setCursor(result.nextCursor); setConfigured(result.configured); setSettledSearch(search);
    } catch (reason: any) {
      if (!current()) return;
      // An API without vaults still serves the caller's own items; refetch them unscoped.
      if (vaultSupport && reason?.name === 'IncompatibleThingtimeCapabilityError') { setVaultSupport(false); return; }
      throw reason;
    }
    finally { controllers.current.delete(controller); if (current()) setListLoading(false); }
  }, [ownerId, search, scope, vaultSupport]);
  const changeScope = React.useCallback((value: PasswordScope) => {
    listEpoch.current++; listAbort.current?.abort(); setListLoading(true); setError('');
    setRecords([]); setCursor(null); setSettledSearch(null); setScope(value);
  }, []);
  const loadVaults = React.useCallback(async () => {
    vaultAbort.current?.abort();
    const controller = new AbortController(), epoch = ++vaultEpoch.current; vaultAbort.current = controller;
    const current = () => active.current && epoch === vaultEpoch.current && !controller.signal.aborted;
    setVaultsLoading(true);
    try {
      const result = await listPasswordVaults(ownerId, controller.signal);
      if (!current()) return;
      const next: PasswordVault[] = Array.isArray(result.vaults) ? result.vaults : [];
      setVaults(next); setSharedCount(Number(result.sharedCount) || 0); setInvites(Array.isArray(result.invites) ? result.invites : []); setVaultError('');
      setVaultSupport(true); setVaultsReady(true);
      // A vault that was deleted, or that this account left, is no longer a place to browse.
      if (isPasswordVaultScope(scopeRef.current) && !next.some(vault => vault.id === scopeRef.current)) changeScope('all');
      setVaultDialog(previous => previous?.kind === 'settings' && !next.some(vault => vault.id === previous.vaultId) ? null : previous);
    } catch (reason: any) {
      if (!current()) return;
      if (reason?.name === 'IncompatibleThingtimeCapabilityError') setVaultSupport(false);
      else setVaultError(passwordVaultErrorMessage(reason, 'Vaults could not be loaded.'));
    } finally { if (current()) setVaultsLoading(false); }
  }, [ownerId, changeScope]);
  React.useEffect(() => {
    void loadVaults();
    const check = () => { void loadVaults(); };
    window.addEventListener('focus', check);
    return () => { vaultAbort.current?.abort(); window.removeEventListener('focus', check); };
  }, [loadVaults]);
  // The notification links to #invites, which exists only after the vault blocks render.
  // The rail scrolls on its own, so show its top, then bring the rail below the top bar.
  React.useEffect(() => {
    if (invitesShown.current || !invites.length || window.location.hash !== '#invites') return;
    invitesShown.current = true;
    let frame = 0, tries = 0;
    const show = () => {
      const rail = document.getElementById('invites')?.closest('aside');
      if (!rail) { if (++tries < 120) frame = requestAnimationFrame(show); return; }
      rail.scrollTop = 0;
      window.scrollTo({ top: Math.max(0, rail.getBoundingClientRect().top + window.scrollY - 66) });
    };
    // A late native anchor jump would win over an immediate scroll.
    const timer = setTimeout(show, 150);
    return () => { clearTimeout(timer); cancelAnimationFrame(frame); };
  }, [invites]);
  const showError = React.useCallback((reason: any) => { if (reason?.name === 'AbortError' || !active.current) return; if (reason?.status === 401 || (reason?.status === 409 && /account/.test(reason.message))) { clear(); setRecords([]); setVaults([]); setSharedCount(0); setInvites([]); } setError(reason instanceof Error ? reason.message : 'Please try again.'); }, [clear]);
  React.useEffect(() => {
    const timer = setTimeout(() => refresh().catch(showError), 200);
    const check = () => { clearTimeout(timer); refresh().catch(showError); };
    window.addEventListener('focus', check);
    return () => { clearTimeout(timer); listAbort.current?.abort(); window.removeEventListener('focus', check); };
  }, [refresh, showError]);
  const clearAndRefresh = () => { clear(); refresh().catch(showError); };
  const closeEntry = () => {
    const trigger = returnFocus.current;
    clearAndRefresh();
    if (trigger?.isConnected) trigger.focus();
  };
  const changeSearch = (value: string) => {
    listEpoch.current++; listAbort.current?.abort(); setListLoading(true); setError(''); setSearch(value);
  };
  const run = async (work: () => Promise<void>) => { if (busy || iconBusy) return; const version = generation.current; setBusy(true); setError(''); try { await work(); } catch (reason) { if (version === generation.current) showError(reason); } finally { if (active.current && version === generation.current) setBusy(false); } };
  const inScope = (record: Partial<PasswordMetadata>) => {
    const mine = (record.ownerId ?? ownerId) === ownerId;
    return scope === 'all' || (scope === 'personal' ? !record.vaultId && mine : scope === 'shared' ? !!record.shared && !mine : record.vaultId === scope);
  };
  /** New items start in the vault being browsed when this account may add to it. */
  const newDraft = (): Draft => {
    const vault = vaults.find(value => value.id === scope);
    return { id: crypto.randomUUID(), revision: 0, entry: emptyPasswordEntry(), placement: vault && canEditPasswordItems(vault.role) ? { vaultId: vault.id, role: vault.role, ownerId: vault.ownerId } : { vaultId: null, role: 'owner', ownerId } };
  };
  const updateEntry = (entry: PasswordEntry) => setDraft(prev => prev ? { ...prev, entry } : prev);
  /** Each scan adds its own field: some services allow several authenticators. */
  const addTotp = (value: string) => { const field = totpField(value); setDraft(prev => prev ? { ...prev, entry: { ...prev.entry, fields: [...prev.entry.fields, field] } } : prev); return field; };
  /** Scans a setup QR into the open draft, then selects the new field and reports the result beside the scan controls and as a toast. */
  const scanQr = (scan: (signal: AbortSignal) => Promise<string>) => { const draftId = draft?.id; if (draftId) return run(async () => {
    const version = generation.current, controller = new AbortController(); controllers.current.add(controller); setQrFeedback(null);
    try {
      const value = await scan(controller.signal); if (version !== generation.current) return;
      const field = addTotp(value); setHighlight({ draftId, fieldId: field.id });
      const message = 'Verification code added. It is highlighted below; save the entry to keep it.';
      setQrFeedback({ draftId, ok: true, message }); lopu({ title: 'Verification code added', description: 'Save the entry to keep it.', status: 'success' });
    } catch (reason) {
      const name = (reason as Error | undefined)?.name;
      if (name === 'AbortError' || version !== generation.current) return;
      const message = name === 'NotAllowedError' ? 'Screen capture was cancelled or not allowed. Try again, or upload a screenshot of the QR code.' : reason instanceof Error ? reason.message : 'The QR code could not be read. Try again.';
      setQrFeedback({ draftId, ok: false, message });
      if (name !== 'NotAllowedError') lopu({ title: 'QR code not added', description: message, status: 'error' });
    } finally { controllers.current.delete(controller); }
  }); };
  const save = () => {
    if (!editing) return;
    for (const field of editorControls.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input,textarea,select') || []) if (!field.disabled && !field.reportValidity()) return;
    return run(async () => {
    if (!draft || passwordEntryReadOnly(draft.placement, vaults)) return;
    // A new item is created directly inside its vault; later saves keep it where it is.
    const { placement, ...body } = draft, vaultId = body.revision === 0 ? placement.vaultId : null;
    const payload = JSON.stringify([body, vaultId]); if (retry.current?.payload !== payload) retry.current = { payload, writeId: crypto.randomUUID() };
    const result = await request({ operation: 'save', ...body, writeId: retry.current.writeId, ...(vaultId ? { vaultId } : {}) });
    retry.current = null; setDraft(prev => prev?.id === draft.id ? { ...prev, revision: result.record.revision, placement: placementOf({ ...prev.placement, ...result.record }) } : prev);
    setBaseline(draft.entry); setEditing(false); setDeleteConfirm(false);
    const username = passwordPreviewUsername(draft.entry);
    const record = { ...placement, ...result.record, ...(username ? { username } : {}), ...(!result.record.icon && passwordWebsiteOrigins(draft.entry).length ? { websiteIcon: true } : {}) };
    setRecords(prev => prev.some(item => item.id === record.id) || inScope(record) ? [...prev.filter(item => item.id !== record.id), record] : prev); changed(); lopu({ title: 'Password entry saved', status: 'success' });
    if (vaultId) void loadVaults();
  }); };
  const read = (record: PasswordMetadata, trigger: HTMLElement | null) => run(async () => {
    const result = await request({ operation: 'read', id: record.id });
    returnFocus.current = trigger;
    // The response's top-level ownerId is the signed-in account, so the storage owner comes from the listed record.
    setDraft({ id: result.id, revision: result.revision, entry: result.entry, placement: placementOf({ ...record, ...(result.vaultId !== undefined ? { vaultId: result.vaultId } : {}), ...(result.role ? { role: result.role } : {}), ...(result.shared !== undefined ? { shared: result.shared } : {}) }) });
    retry.current = null;
    setBaseline(result.entry); setEditing(false);
    setDeleteConfirm(false);
    setOpenCount(value => value + 1);
  });
  const loadImport = async (file?: File) => {
    if (!file || busy) return;
    importRead.current?.abort();
    const controller = new AbortController(), version = generation.current;
    importRead.current = controller; controllers.current.add(controller);
    const current = () => active.current && version === generation.current && importRead.current === controller && !controller.signal.aborted;
    setError(''); setProgress('Reading export…'); setImported(null); importSource.current = null; setReadingImport(true);
    try {
      const result = await previewPasswordFile(file, controller.signal, count => { if (current() && count % 50 === 0) setProgress(`${count} entries checked…`); });
      if (!current()) return;
      setImported(result); importSource.current = { file, count: result.count, saved: 0 }; setProgress('');
    } catch (reason) {
      if (current()) { setError(passwordImportErrorMessage(reason)); setProgress(''); }
    } finally { controllers.current.delete(controller); if (current()) setReadingImport(false); }
  };
  const commitImport = () => run(async () => {
    const source = importSource.current;
    if (!source || readingImport) return;
    const controller = new AbortController(); controllers.current.add(controller);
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
      await visitPasswordFile(source.file, { signal: controller.signal, onEntry: async (entry, index, sourceId) => {
        source.entryIds ??= new Map(); source.restoredIds ??= new Map();
        // Attachment IDs belong to the source vault. Bind an icon only after
        // its encrypted file has been restored to this new owner-local entry.
        if (entry.icon?.kind === 'attachment') {
          source.iconFiles ??= new Map(); source.iconFiles.set(index, entry.icon.fileId);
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
        if (!source.archive || index < (source.filesSaved || 0)) return;
        source.pendingFile ??= { ...newPasswordFile(file.original?.name || file.name, file.size), ...(file.original || { archivePath: file.path, role: file.path.startsWith('files/') ? 'attachment' as const : 'source' as const }) };
        const entryId = file.entryIndex === undefined ? source.archive.id : source.entryIds!.get(file.entryIndex)!;
        const uploaded = await uploadPasswordFile(ownerId, entryId, source.pendingFile, file.open, controller.signal);
        if (file.entryIndex !== undefined && file.original?.id && source.iconFiles?.get(file.entryIndex) === file.original.id) {
          if (!source.pendingIcon) {
            const current = await request({ operation: 'read', id: entryId });
            source.pendingIcon = { id: entryId, revision: current.revision, writeId: crypto.randomUUID(), entry: { ...current.entry, icon: { kind: 'attachment', fileId: uploaded.id } } };
          }
          // Keep the complete identity and payload if the save outcome is
          // uncertain so retry cannot create a second revision or overwrite.
          await request({ operation: 'save', ...source.pendingIcon });
          source.pendingIcon = undefined;
        }
        source.pendingFile = undefined; source.filesSaved = index + 1;
        setProgress(`${source.saved} entries and ${source.filesSaved} archive files saved`);
      } });
      importSource.current = null; setImported(null); setTransfer(null);
      // Imported entries are Personal items; show them rather than an unrelated vault.
      if (scope !== 'all' && scope !== 'personal') changeScope('personal'); else await refresh();
      changed(); lopu({ title: 'Password import complete', status: 'success' });
    } finally { controllers.current.delete(controller); }
  });
  const download = () => run(async () => {
    if (format === '1pux') {
      const controller = new AbortController(); controllers.current.add(controller);
      try {
        const blob = await createPasswordBackup(ownerId, controller.signal, setProgress); controller.signal.throwIfAborted();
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
  const selectedVault = vaults.find(vault => vault.id === scope);
  const readOnly = draft ? passwordEntryReadOnly(draft.placement, vaults) : false;
  const rail = vaultSupport && wide && !draft;
  const forgetVault = (vault: PasswordVault) => {
    setVaults(previous => previous.filter(value => value.id !== vault.id)); setVaultDialog(null);
    if (draft?.placement.vaultId === vault.id) clear();
    if (scope === vault.id) changeScope('all'); else refresh().catch(showError);
    changed(); void loadVaults();
  };
  const vaultActions: TransientBlockActions = {
    'vault.select': ({ inputs, value }) => {
      const next = String(inputs.id ?? value ?? '');
      if (next !== scope && (!isPasswordVaultScope(next) || vaults.some(vault => vault.id === next))) changeScope(next);
    },
    'vault.new': () => { if (!busy && !iconBusy) setVaultDialog({ kind: 'create' }); },
    'vault.settings': () => { if (selectedVault) setVaultDialog({ kind: 'settings', vaultId: selectedVault.id }); },
    'vault.reload': () => loadVaults(),
    'invite.accept': ({ inputs }) => {
      const invite = invites.find(value => value.id === String(inputs.id));
      if (invite) return run(async () => {
        await acceptPasswordInvite(ownerId, invite.id);
        setInvites(previous => previous.filter(value => value.id !== invite.id));
        await loadVaults(); refresh().catch(showError);
        if (invite.subject.type === 'vault') changeScope(invite.subject.id);
        lopu({ title: `You joined “${invite.name}”`, status: 'success' });
      });
    },
    'invite.decline': ({ inputs }) => {
      const invite = invites.find(value => value.id === String(inputs.id));
      if (invite) return run(async () => {
        await revokePasswordGrant(ownerId, invite.id);
        setInvites(previous => previous.filter(value => value.id !== invite.id));
        lopu({ title: `Declined “${invite.name}”`, status: 'success' });
      });
    },
  };
  const qrResult = qrFeedback && qrFeedback.draftId === draft?.id ? qrFeedback : null;
  const workspaceScope = { busy: busy || iconBusy, cannotAdd: busy || iconBusy || configured === false, search, sort,
    loading: listLoading, loadingLabel: search.trim() ? 'Searching all password titles' : 'Refreshing passwords',
    empty: !listLoading && settledSearch === search && !visible.length,
    emptyLabel: search.trim() ? 'No matching password titles.' : scope === 'shared' ? 'Nothing has been shared directly with you yet.'
      : selectedVault ? (canEditPasswordItems(selectedVault.role) ? 'This vault is empty. Add a login, API key, secure note or authenticator.' : 'This vault is empty.') : 'Add a login, API key, secure note or authenticator.',
    hasMore: Boolean(cursor && settledSearch === search), cannotLoadMore: listLoading || busy || iconBusy, canRetry: Boolean(error && !listLoading),
    entryTitle: draft?.revision ? (editing ? 'Edit entry' : 'View entry') : 'New entry', saved: Boolean(draft?.revision), deleteConfirm,
    editing, canEdit: Boolean(draft && !editing && !readOnly),
    qrMessage: qrResult?.message || '', qrOk: qrResult?.ok === true, qrFailed: qrResult?.ok === false };
  const workspaceActions: TransientBlockActions = {
    'password.add': () => { if (busy || iconBusy || configured === false) return; clearAndRefresh(); setDraft(newDraft()); setEditing(true); setOpenCount(value => value + 1); },
    'password.import': () => { if (!busy && !iconBusy) { clearAndRefresh(); setTransfer('import'); } },
    'password.export': () => { if (!busy && !iconBusy) { clearAndRefresh(); setTransfer('export'); } },
    'password.close': closeEntry,
    'password.search': ({ value }) => changeSearch(String(value ?? '')),
    'password.sort': ({ value }) => { if (value === 'title' || value === 'updated') setSort(value); },
    'password.more': () => { if (cursor && settledSearch === search && !listLoading) return run(() => refresh(cursor)); },
    'password.retry': () => { setError(''); return refresh().catch(showError); },
    'transfer.file': ({ readFile }) => loadImport(readFile('import-file')),
    'transfer.format': ({ value }) => { if (['1pux', '1password', 'chrome', 'apple'].includes(String(value))) setFormat(value as PasswordFormat); },
    'transfer.acknowledge': ({ value }) => setAcknowledged(value === true),
    'transfer.confirm': () => { if (busy || iconBusy || (transfer === 'import' ? readingImport || !imported || (!imported.count && !imported.fileCount) : !acknowledged)) return; return transfer === 'import' ? commitImport() : download(); },
    'entry.save': save,
    'entry.edit': () => { if (draft && !readOnly && !busy && !iconBusy) setEditing(true); },
    // A new entry has nothing to return to, so Cancel closes it.
    'entry.cancel': () => {
      if (busy || iconBusy) return;
      if (!draft?.revision || !baseline) return closeEntry();
      retry.current = null; setDraft(current => current ? { ...current, entry: baseline } : current); setEditing(false); setDeleteConfirm(false);
    },
    'entry.delete': () => { if (!busy && !iconBusy && draft?.revision && !readOnly) setDeleteConfirm(true); },
    'entry.keep': () => setDeleteConfirm(false),
    'entry.confirm-delete': () => run(async () => { if (!draft || !deleteConfirm || readOnly) return; await request({ operation: 'delete', id: draft.id, revision: draft.revision }); setRecords(prev => prev.filter(record => record.id !== draft.id)); changed(); clearAndRefresh(); if (draft.placement.vaultId) void loadVaults(); }),
    'qr.screen': () => scanQr(signal => scanQrScreen(signal)),
    'qr.file': ({ readFile }) => { const file = readFile('qr-file'); if (file) return scanQr(signal => scanQrFile(file, signal)); },
    'qr.dismiss': () => setQrFeedback(null),
  };
  const vaultNav = vaultSupport && <PasswordVaultDocument kind="nav" scopeKey={ownerId} busy={busy || iconBusy} actions={vaultActions}
    scope={{ nav: passwordVaultNavDisplay({ vaults, sharedCount, invites, scope, loading: vaultsLoading && !vaultsReady, error: vaultError, rail, busy: busy || iconBusy }) }} />;
  const controls = (kind: React.ComponentProps<typeof PasswordWorkspaceControls>['kind']) => <PasswordWorkspaceControls kind={kind} scopeKey={ownerId} scope={workspaceScope} actions={workspaceActions} />;
  const setup = usePasswordAuthenticatorSetup({ ownerId, draft, busy: busy || iconBusy, configured, onSetup: (value, previous) => {
    const base: Draft = previous ? { placement: draft?.id === previous.id ? draft.placement : newDraft().placement, ...previous } : newDraft();
    const field = totpField(value);
    setDraft({ ...base, entry: { ...base.entry, fields: [...base.entry.fields, field] } }); setHighlight({ draftId: base.id, fieldId: field.id });
    setBaseline(current => previous ? (draft?.id === previous.id && current ? current : previous.entry) : null); setEditing(true);
    setOpenCount(count => count + 1);
  } });
  // Each region is built once; the native layout and the Builder page both place these.
  const toolbar = controls('toolbar'), filters = controls('filters'), status = controls('status');
  const verification = <PasswordVerificationSettings ownerId={ownerId} />;
  const passkey = <PasswordPasskeySetup ownerId={ownerId} nativeAvailable={nativeAvailable} />;
  // The rail sticks inside whichever column holds it.
  const vaultRail = <Box as="aside" gridArea="nav" minWidth={0} {...(rail ? { position: 'sticky', top: 'calc(var(--tt-nav-clearance, 54px) + 12px)', maxHeight: 'calc(100vh - var(--tt-nav-clearance, 54px) - 24px)', overflowY: 'auto' } : {})}>{vaultNav}</Box>;
  const vaultHeader = vaultSupport && <PasswordVaultDocument kind="header" scopeKey={ownerId} busy={busy || iconBusy} scope={{ header: passwordVaultHeaderDisplay({ vaults, scope, busy: busy || iconBusy }) }} actions={vaultActions} />;
  const list = <PasswordPreviewList ownerId={ownerId} entries={visible} vaults={vaults} showVault={scope === 'all'} disabled={busy || iconBusy} onOpen={read} />;
  const editor = (frame: BoxProps) => draft && <Box ref={editorControls} {...frame} minWidth={0}>
    <PasswordWorkspaceControls kind="entry-heading" scopeKey={ownerId} scope={workspaceScope} actions={workspaceActions} headingRef={editorHeading} />
    <OpenedEntryFocus openCount={openCount} focused={focusedCount} heading={editorHeading} />
    {controls('entry-mode')}
    {vaultSupport && <PasswordEntryVault ownerId={ownerId} entryId={draft.id} revision={draft.revision} placement={draft.placement} vaults={vaults} busy={busy || iconBusyState}
      onBusyChange={setMoveBusy}
      onChoose={vaultId => setDraft(current => {
        if (!current || current.id !== draft.id || current.revision) return current;
        const vault = vaults.find(value => value.id === vaultId);
        return { ...current, placement: vault && canEditPasswordItems(vault.role) ? { vaultId: vault.id, role: vault.role, ownerId: vault.ownerId } : { vaultId: null, role: 'owner', ownerId } };
      })}
      onMoved={record => {
        const merged = { ...records.find(item => item.id === record.id), ...record };
        retry.current = null;
        setDraft(current => current?.id === record.id ? { ...current, revision: record.revision, placement: placementOf(merged) } : current);
        setRecords(previous => inScope(merged) ? [...previous.filter(item => item.id !== record.id), merged] : previous.filter(item => item.id !== record.id));
        changed(); void loadVaults();
        lopu({ type: 'toast:password-moved', title: `Moved to ${vaults.find(vault => vault.id === record.vaultId)?.name || 'Personal'}`, status: 'success' });
      }}
      onAccessChanged={shared => {
        setDraft(current => current?.id === draft.id ? { ...current, placement: placementOf({ ...current.placement, shared }) } : current);
        setRecords(previous => previous.map(item => item.id === draft.id ? { ...item, shared } : item));
      }}
      onLeft={() => { setRecords(previous => previous.filter(item => item.id !== draft.id)); changed(); clearAndRefresh(); void loadVaults(); lopu({ title: 'Your access was removed', status: 'success' }); }} />}
    <PasswordEntryEditor key={`password-fields:${draft.id}`} ownerId={ownerId} entryId={draft.id} entry={draft.entry} editing={editing && !readOnly} disabled={busy || iconBusy} selectedFieldId={highlight?.draftId === draft.id ? highlight.fieldId : null} onChange={updateEntry} />
    {/* Tools an owner reaches for now and then stay folded, so the fields lead. Folded bodies stay mounted and keep their state. */}
    {editing && !readOnly && <Box mt={4} minWidth={0} data-password-entry-tools>
      {draft.entry.passwordType !== 'passkey' && <QuietDisclosure first title="Generate a password"><PasswordGenerator key={`password-generator:${draft.id}`} ownerId={ownerId} origin={window.location.origin} targets={draft.entry.fields.filter(field => field.type === 'password').map(({ id, label }) => ({ id, label }))} disabled={busy || iconBusy} onGenerate={(value, fieldId) => setDraft(current => current?.id === draft.id && current.entry.passwordType !== 'passkey' ? { ...current, entry: { ...current.entry, fields: current.entry.fields.map(field => field.id === fieldId && field.type === 'password' ? { ...field, value } : field) } } : current)} /></QuietDisclosure>}
      <QuietDisclosure first={draft.entry.passwordType === 'passkey'} title="Confirmation for this entry"><PasswordVerificationSettings key={draft.id} ownerId={ownerId} entryWindow={draft.entry.verificationWindow ?? 'global'} onEntryChange={value=>updateEntry({...draft.entry,verificationWindow:value})} /></QuietDisclosure>
      <QuietDisclosure title="Change icon"><PasswordIconEditor ownerId={ownerId} entryId={draft.id} saved={draft.revision > 0} icon={draft.entry.icon} website={draft.entry.fields.find(field => field.type === 'url')?.value} disabled={busy || moveBusy || readOnly} onBusyChange={setIconBusy} onChange={icon => setDraft(current => current?.id === draft.id ? { ...current, entry: { ...current.entry, icon } } : current)} /></QuietDisclosure>
      <QuietDisclosure title="Scan an authenticator QR code">{controls('authenticator')}</QuietDisclosure>
    </Box>}
    {draft.entry.onePassword && <PasswordSource ownerId={ownerId} entryId={draft.id} entry={draft.entry} />}
    {draft.revision > 0 ? <PasswordAttachments key={`password-files:${draft.id}`} ownerId={ownerId} entryId={draft.id} locked={readOnly || !editing} /> : <Text mt={5} fontSize="sm">Save this entry to add attachments.</Text>}
    {draft.entry.importArchiveId && <PasswordAttachments key={`password-source-files:${draft.entry.importArchiveId}`} ownerId={ownerId} entryId={draft.entry.importArchiveId} sourceItem={draft.entry.onePassword} readOnly />}
    {editing && !readOnly && controls('entry-actions')}
  </Box>;
  const layout = <Box width="100%" maxWidth="1100px" mx="auto" px={{ base: 3, md: 6 }} py={6}>
    {toolbar}
    {setup}
    {configured === false && <Text mt={4}>Password encryption needs deployment configuration before you can save entries.</Text>}
    <Box mt={4}>{verification}</Box>
    {passkey}
    {error && <Text role="alert" color="red.600" mt={4}>{error}</Text>}
    {/* Named areas keep every region mounted in place while the vault rail becomes a compact selector beside an open entry or on a phone. */}
    <Grid mt={6} columnGap={5} rowGap={0} alignItems="start"
      templateColumns={{ base: 'minmax(0, 1fr)', md: rail ? '248px minmax(0, 1fr)' : draft ? 'minmax(0, 34%) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}
      templateRows={{ base: 'none', md: !rail && draft ? 'auto 1fr' : 'none' }}
      templateAreas={{ base: draft ? '"nav" "list" "editor"' : '"nav" "list"', md: rail ? '"nav list"' : draft ? '"nav editor" "list editor"' : '"nav" "list"' }}>
      {vaultRail}
      <Box gridArea="list" minWidth={0}>
        {vaultHeader}
        {filters}
        {list}
        {status}
      </Box>
      {editor({ ...card, gridArea: 'editor', mt: { base: 5, md: 0 } })}
    </Grid>
  </Box>;
  return <>
    {/* Until the Builder page's module arrives the native layout shows, so the page is never empty. */}
    {interfaceMode !== 'builder' || electron ? layout : <React.Suspense fallback={layout}>
      <ShellPageHost page="passwords" scope={{ passwords: passwordsPageScope({ configured, error, vaultSupport, rail, setup: !!setup, draft }) }} handlers={{}} parts={{
        'passwords-toolbar': toolbar, 'passwords-setup': setup, 'passwords-verification': verification, 'passwords-passkey': passkey,
        'passwords-vaults': vaultRail, 'passwords-vault-header': vaultHeader, 'passwords-filters': filters, 'passwords-list': list, 'passwords-status': status,
        'passwords-editor': editor({}),
      }} />
    </React.Suspense>}
    <PasswordVaultCreateDialog ownerId={ownerId} isOpen={vaultDialog?.kind === 'create'} onClose={() => setVaultDialog(null)} onCreated={vault => {
      setVaults(previous => [...previous.filter(value => value.id !== vault.id), vault]); setVaultDialog(null); changeScope(vault.id); void loadVaults();
      lopu({ title: `Vault “${vault.name}” created`, description: 'Open Share & settings to invite people or groups.', status: 'success' });
    }} />
    <PasswordVaultSettingsDialog ownerId={ownerId} vault={vaultDialog?.kind === 'settings' ? vaults.find(vault => vault.id === vaultDialog.vaultId) || null : null} onClose={() => setVaultDialog(null)}
      onSaved={vault => { setVaults(previous => previous.map(value => value.id === vault.id ? vault : value)); lopu({ title: 'Vault details saved', status: 'success' }); }}
      onAccessChanged={(vault, grantCount) => setVaults(previous => previous.map(value => value.id === vault.id ? { ...value, grantCount } : value))}
      onDeleted={vault => { forgetVault(vault); lopu({ title: `Vault “${vault.name}” deleted`, status: 'success' }); }}
      onLeft={vault => { forgetVault(vault); lopu({ title: `You left “${vault.name}”`, status: 'success' }); }} />
    <Modal isOpen={transfer !== null} onClose={clearAndRefresh} size="xl"><ModalOverlay /><ModalContent mx={3}><ModalHeader><Flex alignItems="center" gap={3}><PasswordBrandMark /><span>{transfer === 'import' ? 'Import passwords' : 'Export passwords'}</span></Flex></ModalHeader><ModalCloseButton /><ModalBody>
      <SettingsDocumentHost documentKey="password-transfer" title="Password transfer layout" defaultDocument={passwordTransferBlocks} scopeKey={ownerId} layoutEditingDisabled={busy}>
        {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={`${ownerId}:${transfer}`} enabled={!editing} actions={workspaceActions} scope={{ passwords: {
          busy, locked: busy, importing: transfer === 'import', exporting: transfer === 'export', importReady: Boolean(imported),
          importSummary: imported ? `${imported.count} entries and ${imported.fileCount} archive files ready` : '',
          importEntries: (imported?.entries || []).map(entry => ({ title: entry.title, type: entry.passwordType.replace(/-/g, ' ') })),
          importMore: imported && imported.count > imported.entries.length ? `and ${imported.count - imported.entries.length} more` : '',
          importWarnings: (imported?.warnings || []).map(message => ({ message })), format, acknowledged, progress, error,
          transferAction: transfer === 'import' ? 'Import entries' : 'Download export',
          cannotTransfer: busy || (transfer === 'import' ? readingImport || !imported || (!imported.count && !imported.fileCount) : !acknowledged)
        } }}><WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare /></TransientBlockHost>}
      </SettingsDocumentHost>
    </ModalBody></ModalContent></Modal>
  </>;
}
