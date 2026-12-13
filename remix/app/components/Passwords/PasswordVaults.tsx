import React from 'react';
import { Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay } from '@chakra-ui/react';
import { useApi } from '~/hooks/useApi';
import type { PasswordMetadata } from '~/passwords/model';
import {
  DEFAULT_PASSWORD_VAULT_ICON, PASSWORD_ENTRY_GRANT_ROLES, PASSWORD_GRANTABLE_VAULT_ROLES, PASSWORD_ROLE_LABELS, PASSWORD_VAULT_COLORS, validatePasswordVaultDetails,
  type PasswordGrant, type PasswordGrantRole, type PasswordGrantSubject, type PasswordPrincipal, type PasswordVault, type PasswordVaultDetails
} from '~/passwords/vaults';
import { deletePasswordVault, listPasswordGrants, movePasswordEntry, revokePasswordGrant, savePasswordGrant, savePasswordVault } from '~/passwords/vaults.client';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { TransientBlockHost, type TransientBlockActions } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { PasswordBrandMark } from './PasswordBrandMark';
import {
  editablePasswordVaults, emptyPasswordAccessState, ownPasswordGrant, passwordAccessDisplay, passwordEntryVaultDisplay, passwordVaultBlocks, passwordVaultFormDisplay,
  passwordVaultSettingsDisplay, type PasswordAccessState, type PasswordEntryPlacement
} from './passwordVaultBlocks';

const TITLES: Record<keyof typeof passwordVaultBlocks, string> = {
  nav: 'Password vault navigation layout', header: 'Password vault heading layout', form: 'New password vault layout', settings: 'Password vault settings layout', entry: 'Password entry vault and sharing layout'
};
/** API refusals are shown as written; they name the exact rule that applied. */
export const passwordVaultErrorMessage = (reason: unknown, fallback: string) =>
  (reason as { name?: string } | null)?.name === 'IncompatibleThingtimeCapabilityError' ? 'Vaults and sharing are not available on this Thingtime server yet.'
    : reason instanceof Error && reason.message ? reason.message : fallback;

/** One editable block document per vault surface. The glue below only supplies
 * display state and explicit operations; layout, copy and order stay authored. */
export function PasswordVaultDocument({ kind, scopeKey, scope, actions, busy = false }: {
  kind: keyof typeof passwordVaultBlocks; scopeKey: string; scope: Record<string, unknown>; actions: TransientBlockActions; busy?: boolean;
}) {
  return <div className="tt-password-vaults"><style>{`
    .tt-password-vaults :is(button, summary, select, input, textarea):focus-visible { outline: 2px solid var(--tt-accent, currentColor); outline-offset: 2px; }
    .tt-password-vaults button:disabled, .tt-password-vaults select:disabled, .tt-password-vaults input:disabled, .tt-password-vaults textarea:disabled { opacity: .55; cursor: not-allowed; }
    .tt-password-vaults [data-block-id="pwv-row"]:not([aria-current="true"]):hover { background: var(--tt-surface, rgba(127, 127, 127, .1)) !important; }
    @media (prefers-reduced-motion: no-preference) { .tt-password-vaults [data-block-id="pwv-row"] { transition: background-color .12s ease, border-color .12s ease; } }
  `}</style><SettingsDocumentHost documentKey={`password-vault-${kind}`} title={TITLES[kind]} defaultDocument={passwordVaultBlocks[kind]} scopeKey={scopeKey} layoutEditingDisabled={busy}>
    {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={scopeKey} scope={scope} actions={actions} enabled={!editing}>
      <WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
    </TransientBlockHost>}
  </SettingsDocumentHost></div>;
}

/** A request lifetime that ends with the component, so a closed dialog or a
 * changed account can never apply a late response. */
function useLifetime() {
  const lifetime = React.useRef(new AbortController());
  React.useEffect(() => {
    const controller = new AbortController(); lifetime.current = controller;
    return () => controller.abort();
  }, []);
  return lifetime;
}
function useSections<Key extends string>(keys: readonly Key[]) {
  // Every section starts collapsed; nothing behind a closed heading is fetched.
  const [sections, setSections] = React.useState(() => Object.fromEntries(keys.map(key => [key, false])) as Record<Key, boolean>);
  const toggle: TransientBlockActions[string] = ({ inputs }) => { const key = inputs.section as Key; if (keys.includes(key)) setSections(previous => ({ ...previous, [key]: !previous[key] })); };
  return { sections, toggle, close: (key: Key) => setSections(previous => ({ ...previous, [key]: false })) };
}

const FORM_FIELDS = ['name', 'description', 'icon', 'color'] as const;
function useVaultForm(initial: PasswordVaultDetails) {
  const [form, setForm] = React.useState(initial);
  const [error, setError] = React.useState('');
  const change: TransientBlockActions[string] = ({ inputs, value }) => {
    const field = inputs.field as typeof FORM_FIELDS[number], next = String(inputs.choice ?? value ?? '');
    if (!FORM_FIELDS.includes(field) || (field === 'color' && !(PASSWORD_VAULT_COLORS as readonly string[]).includes(next))) return;
    setError(''); setForm(previous => ({ ...previous, [field]: next }));
  };
  return { form, error, setError, change };
}
const vaultDetails = (vault: PasswordVaultDetails): PasswordVaultDetails => ({ name: vault.name, description: vault.description, icon: vault.icon, color: vault.color });

// ---------------------------------------------------------------------------
// Who has access (vault membership and individual item sharing)
type AccessOptions = { ownerId: string; subject: PasswordGrantSubject; subjectName: string; active: boolean; onChanged?: (grantCount: number) => void; onLeft?: () => void };
function usePasswordAccess({ ownerId, subject, subjectName, active, onChanged, onLeft }: AccessOptions) {
  const api = useApi(), apiRef = React.useRef(api); apiRef.current = api;
  const roles: readonly PasswordGrantRole[] = subject.type === 'vault' ? PASSWORD_GRANTABLE_VAULT_ROLES : PASSWORD_ENTRY_GRANT_ROLES;
  const [state, setState] = React.useState<PasswordAccessState>(() => emptyPasswordAccessState('viewer'));
  const current = React.useRef(state); current.current = state;
  const callbacks = React.useRef({ onChanged, onLeft }); callbacks.current = { onChanged, onLeft };
  const lifetime = useLifetime();
  const started = React.useRef(false), groupsStarted = React.useRef(false), working = React.useRef(false), loadEpoch = React.useRef(0), searchEpoch = React.useRef(0);
  const patch = React.useCallback((value: Partial<PasswordAccessState>) => setState(previous => ({ ...previous, ...value })), []);
  const subjectType = subject.type, subjectId = subject.id;
  const load = React.useCallback(async () => {
    const epoch = ++loadEpoch.current, signal = lifetime.current.signal;
    patch({ loading: true, error: '' });
    try {
      const result = await listPasswordGrants(ownerId, { type: subjectType, id: subjectId }, signal);
      if (signal.aborted || epoch !== loadEpoch.current) return;
      patch({ grants: result.grants, owner: result.owner, canManage: result.canManage, loading: false });
    } catch (reason) { if (!signal.aborted && epoch === loadEpoch.current) patch({ loading: false, error: passwordVaultErrorMessage(reason, 'Could not load who has access.') }); }
  }, [ownerId, subjectType, subjectId, lifetime, patch]);
  React.useEffect(() => {
    if (!active || started.current) return;
    started.current = true; void load();
  }, [active, load]);
  React.useEffect(() => () => { started.current = false; groupsStarted.current = false; loadEpoch.current++; searchEpoch.current++; }, []);
  const canManage = state.grants !== null && state.canManage;
  React.useEffect(() => {
    const query = state.query.trim();
    if (!canManage || query.length < 2) {
      searchEpoch.current++;
      setState(previous => previous.results === null && !previous.searching ? previous : { ...previous, results: null, searching: false });
      return;
    }
    const epoch = ++searchEpoch.current; patch({ searching: true });
    const timer = setTimeout(() => {
      apiRef.current.v1.profile.search({ q: query, limit: 8 }).then((response: any) => {
        if (epoch !== searchEpoch.current) return;
        patch({ searching: false, results: (Array.isArray(response?.users) ? response.users : []).filter((user: any) => typeof user?.id === 'string')
          .map((user: any) => ({ id: user.id, username: user.username || undefined, name: user.displayName || undefined, avatar: user.avatarUrl || undefined })) });
      }).catch(() => { if (epoch === searchEpoch.current) patch({ searching: false, results: null, status: 'People search is unavailable right now. Try again in a moment.' }); });
    }, 250);
    return () => clearTimeout(timer);
  }, [state.query, canManage, patch]);
  React.useEffect(() => {
    if (!canManage || groupsStarted.current) return;
    groupsStarted.current = true;
    const signal = lifetime.current.signal;
    apiRef.current.v1.groups.list().then((response: any) => {
      if (signal.aborted) return;
      patch({ groups: (Array.isArray(response?.groups) ? response.groups : []).filter((group: any) => typeof group?.id === 'string' && typeof group?.name === 'string')
        .map((group: any) => ({ id: group.id, name: group.name, ...(typeof group.memberCount === 'number' ? { memberCount: group.memberCount } : {}) })) });
    }).catch(() => { if (!signal.aborted) patch({ groups: [] }); });
  }, [canManage, lifetime, patch]);
  const mutate = async (work: (signal: AbortSignal) => Promise<void>) => {
    if (working.current) return;
    const signal = lifetime.current.signal;
    working.current = true; patch({ working: true, error: '', status: '' });
    try { await work(signal); }
    catch (reason) { if (!signal.aborted) patch({ error: passwordVaultErrorMessage(reason, 'That change could not be saved. Please try again.') }); }
    finally { working.current = false; if (!signal.aborted) patch({ working: false }); }
  };
  const settle = (grants: PasswordGrant[], extra: Partial<PasswordAccessState>) => { patch({ grants, ...extra }); callbacks.current.onChanged?.(grants.length); };
  const grant = (principal: PasswordPrincipal, name: string, role: PasswordGrantRole, extra: Partial<PasswordAccessState> = {}) => mutate(async signal => {
    const result = await savePasswordGrant(ownerId, { subject: { type: subjectType, id: subjectId }, principal, role }, signal);
    if (signal.aborted) return;
    const same = (value: PasswordGrant) => value.id === result.grant.id || (value.principal.type === principal.type && value.principal.id === principal.id);
    const previous = current.current.grants || [];
    settle(previous.some(same) ? previous.map(value => same(value) ? result.grant : value) : [...previous, result.grant], { status: `${name} · ${PASSWORD_ROLE_LABELS[result.grant.role]}`, ...extra });
  });
  const actions: TransientBlockActions = {
    'access.retry': () => load(),
    'access.search': ({ value }) => patch({ query: String(value ?? ''), status: '' }),
    'access.new-role': ({ value }) => { if (roles.includes(value as PasswordGrantRole)) patch({ newRole: value as PasswordGrantRole }); },
    'access.group': ({ value }) => patch({ groupId: String(value ?? '') }),
    'access.add-user': ({ inputs }) => {
      const user = (current.current.results || []).find(value => value.id === inputs.id);
      if (!user || !canManage) return;
      return grant({ type: 'user', id: user.id }, user.name || (user.username ? `@${user.username}` : 'Person'), current.current.newRole, { query: '', results: null });
    },
    'access.add-group': () => {
      const group = (current.current.groups || []).find(value => value.id === current.current.groupId);
      if (!group || !canManage) return;
      return grant({ type: 'group', id: group.id }, group.name, current.current.newRole, { groupId: '' });
    },
    'access.role': ({ inputs, value }) => {
      const target = (current.current.grants || []).find(item => item.id === inputs.id);
      if (!target || !canManage || !roles.includes(value as PasswordGrantRole) || value === target.role) return;
      return grant({ type: target.principal.type, id: target.principal.id }, target.principal.name, value as PasswordGrantRole);
    },
    'access.revoke': ({ inputs }) => {
      const target = (current.current.grants || []).find(item => item.id === inputs.id);
      if (!target || !canManage) return;
      return mutate(async signal => {
        await revokePasswordGrant(ownerId, target.id, signal);
        if (signal.aborted) return;
        settle((current.current.grants || []).filter(item => item.id !== target.id), { status: `${target.principal.name} no longer has access.` });
      });
    },
    'access.leave': () => patch({ leaveConfirm: true, error: '' }),
    'access.leave-cancel': () => patch({ leaveConfirm: false }),
    'access.leave-confirm': () => {
      const own = ownPasswordGrant(current.current.grants, ownerId);
      if (!own || !current.current.leaveConfirm) return;
      return mutate(async signal => {
        await revokePasswordGrant(ownerId, own.id, signal);
        if (!signal.aborted) callbacks.current.onLeft?.();
      });
    }
  };
  return { scope: passwordAccessDisplay(state, { viewerId: ownerId, subject: subjectType, subjectName }), actions, working: state.working };
}

// ---------------------------------------------------------------------------
// Create
export function PasswordVaultCreateDialog({ ownerId, isOpen, onClose, onCreated }: { ownerId: string; isOpen: boolean; onClose: () => void; onCreated: (vault: PasswordVault) => void }) {
  const body = React.useRef<HTMLDivElement>(null);
  const nameField = React.useMemo(() => ({ get current() { return body.current?.querySelector<HTMLElement>('input[name="vault-name"]') ?? body.current; } }), []);
  return <Modal isOpen={isOpen} onClose={onClose} size="lg" initialFocusRef={nameField as React.RefObject<HTMLElement>}><ModalOverlay /><ModalContent mx={3}>
    <ModalHeader><span style={{ display: 'flex', alignItems: 'center', gap: 12 }}><PasswordBrandMark /><span>New vault</span></span></ModalHeader><ModalCloseButton />
    <ModalBody pb={6}><div ref={body} tabIndex={-1}>{isOpen && <PasswordVaultCreateForm ownerId={ownerId} onClose={onClose} onCreated={onCreated} />}</div></ModalBody>
  </ModalContent></Modal>;
}
function PasswordVaultCreateForm({ ownerId, onClose, onCreated }: { ownerId: string; onClose: () => void; onCreated: (vault: PasswordVault) => void }) {
  const { form, error, setError, change } = useVaultForm({ name: '', description: '', icon: DEFAULT_PASSWORD_VAULT_ICON, color: 'blue' });
  const [busy, setBusy] = React.useState(false);
  const lifetime = useLifetime();
  // One identity for this dialog: a retry after an uncertain response can never
  // create a second vault, and an unchanged payload reuses its writeId exactly.
  const id = React.useRef(''), retry = React.useRef<{ payload: string; writeId: string } | null>(null);
  const save = async () => {
    if (busy) return;
    let details: PasswordVaultDetails;
    try { details = validatePasswordVaultDetails(form); } catch (reason) { setError(passwordVaultErrorMessage(reason, 'Check the vault details.')); return; }
    id.current ||= crypto.randomUUID();
    const payload = JSON.stringify(details); if (retry.current?.payload !== payload) retry.current = { payload, writeId: crypto.randomUUID() };
    const signal = lifetime.current.signal;
    setBusy(true); setError('');
    try {
      const result = await savePasswordVault(ownerId, { id: id.current, revision: 0, writeId: retry.current.writeId, vault: details }, signal);
      if (signal.aborted) return;
      retry.current = null; onCreated(result.vault);
    } catch (reason) { if (!signal.aborted) setError(passwordVaultErrorMessage(reason, 'The vault could not be created. Please try again.')); }
    finally { if (!signal.aborted) setBusy(false); }
  };
  return <PasswordVaultDocument kind="form" scopeKey={`${ownerId}:new-vault`} busy={busy} scope={{ form: passwordVaultFormDisplay(form, { busy, error, saveLabel: 'Create vault' }) }}
    actions={{ 'vault.field': change, 'vault.save': save, 'vault.cancel': () => { if (!busy) onClose(); } }} />;
}

// ---------------------------------------------------------------------------
// Settings: details, people & groups, leave, delete
type SettingsProps = { ownerId: string; vault: PasswordVault | null; onClose: () => void; onSaved: (vault: PasswordVault) => void; onDeleted: (vault: PasswordVault) => void; onLeft: (vault: PasswordVault) => void; onAccessChanged: (vault: PasswordVault, grantCount: number) => void };
export function PasswordVaultSettingsDialog(props: SettingsProps) {
  const { vault, onClose } = props;
  // A delete in flight finishes (or fails) in view; closing would abandon its result.
  const [locked, setLocked] = React.useState(false);
  const close = () => { if (!locked) onClose(); };
  return <Modal isOpen={!!vault} onClose={close} size="xl" scrollBehavior="inside" closeOnEsc={!locked} closeOnOverlayClick={!locked}><ModalOverlay /><ModalContent mx={3}>
    <ModalHeader><span style={{ display: 'flex', alignItems: 'center', gap: 12 }}><PasswordBrandMark /><span>Vault settings</span></span></ModalHeader><ModalCloseButton isDisabled={locked} />
    <ModalBody pb={6}>{vault && <PasswordVaultSettingsPanel key={vault.id} {...props} vault={vault} onLockedChange={setLocked} />}</ModalBody>
  </ModalContent></Modal>;
}
function PasswordVaultSettingsPanel({ ownerId, vault, onSaved, onDeleted, onLeft, onAccessChanged, onLockedChange }: SettingsProps & { vault: PasswordVault; onLockedChange: (locked: boolean) => void }) {
  const { sections, toggle } = useSections(['details', 'people', 'leave', 'delete'] as const);
  const { form, error: formError, setError: setFormError, change } = useVaultForm(vaultDetails(vault));
  const [saving, setSaving] = React.useState(false), [deleting, setDeleting] = React.useState(false), [deleteText, setDeleteText] = React.useState(''), [error, setError] = React.useState('');
  const lifetime = useLifetime(), retry = React.useRef<{ payload: string; writeId: string } | null>(null);
  const access = usePasswordAccess({ ownerId, subject: { type: 'vault', id: vault.id }, subjectName: vault.name, active: sections.people || sections.leave,
    onChanged: grantCount => onAccessChanged(vault, grantCount), onLeft: () => onLeft(vault) });
  React.useEffect(() => () => onLockedChange(false), [onLockedChange]);
  const display = passwordVaultSettingsDisplay(vault, { deleteText, busy: saving || deleting || access.working, deleting, error });
  const unchanged = JSON.stringify(vaultDetails(vault)) === JSON.stringify({ ...form, name: form.name.trim(), description: form.description.trim(), icon: form.icon.trim() || DEFAULT_PASSWORD_VAULT_ICON });
  const save = async () => {
    if (saving || deleting || !display.canEdit) return;
    let details: PasswordVaultDetails;
    try { details = validatePasswordVaultDetails(form); } catch (reason) { setFormError(passwordVaultErrorMessage(reason, 'Check the vault details.')); return; }
    const payload = JSON.stringify([vault.revision, details]); if (retry.current?.payload !== payload) retry.current = { payload, writeId: crypto.randomUUID() };
    const signal = lifetime.current.signal;
    setSaving(true); setFormError('');
    try {
      const result = await savePasswordVault(ownerId, { id: vault.id, revision: vault.revision, writeId: retry.current.writeId, vault: details }, signal);
      if (signal.aborted) return;
      retry.current = null; onSaved(result.vault);
    } catch (reason) { if (!signal.aborted) setFormError(passwordVaultErrorMessage(reason, 'The vault details could not be saved. Please try again.')); }
    finally { if (!signal.aborted) setSaving(false); }
  };
  const remove = async () => {
    if (display.cannotDelete || deleting) return;
    const signal = lifetime.current.signal;
    setDeleting(true); onLockedChange(true); setError('');
    try {
      await deletePasswordVault(ownerId, { id: vault.id, revision: vault.revision }, signal);
      if (!signal.aborted) onDeleted(vault);
    } catch (reason) {
      if (!signal.aborted) setError(`${passwordVaultErrorMessage(reason, 'The vault could not be deleted.')} Nothing else changed; choose Delete again to continue.`);
    } finally { if (!signal.aborted) { setDeleting(false); onLockedChange(false); } }
  };
  return <PasswordVaultDocument kind="settings" scopeKey={`${ownerId}:${vault.id}`} busy={saving || deleting || access.working}
    scope={{ settings: display, sections, access: access.scope, form: passwordVaultFormDisplay(form, { busy: saving || deleting, error: formError, saveLabel: 'Save details', unchanged }) }}
    actions={{ ...access.actions, 'section.toggle': toggle, 'vault.field': change, 'vault.save': save,
      'vault.delete-text': ({ value }) => setDeleteText(String(value ?? '')), 'vault.delete': remove }} />;
}

// ---------------------------------------------------------------------------
// The open entry: where it lives, moving it, and sharing just this item
export function PasswordEntryVault(props: {
  ownerId: string; entryId: string; revision: number; placement: PasswordEntryPlacement; vaults: PasswordVault[]; busy: boolean;
  onChoose: (vaultId: string | null) => void; onMoved: (record: PasswordMetadata) => void; onAccessChanged: (shared: boolean) => void; onLeft: () => void; onBusyChange: (busy: boolean) => void;
}) {
  // Sharing belongs to the item where it currently lives; a move starts it afresh.
  return <PasswordEntryVaultScope key={`${props.entryId}:${props.placement.vaultId ?? 'personal'}`} {...props} />;
}
function PasswordEntryVaultScope({ ownerId, entryId, revision, placement, vaults, busy, onChoose, onMoved, onAccessChanged, onLeft, onBusyChange }: React.ComponentProps<typeof PasswordEntryVault>) {
  const { sections, toggle, close } = useSections(['move', 'sharing'] as const);
  const [target, setTarget] = React.useState(''), [moving, setMoving] = React.useState(false), [error, setError] = React.useState('');
  const lifetime = useLifetime(), saved = revision > 0;
  const access = usePasswordAccess({ ownerId, subject: { type: 'entry', id: entryId }, subjectName: 'this item', active: saved && sections.sharing,
    onChanged: grantCount => onAccessChanged(grantCount > 0), onLeft });
  const busyChange = React.useRef(onBusyChange); busyChange.current = onBusyChange;
  React.useEffect(() => () => busyChange.current(false), []);
  const display = passwordEntryVaultDisplay({ placement, saved, vaults, viewerId: ownerId, target, busy: busy || moving || access.working, moving, error });
  const move = async () => {
    if (display.cannotMove || moving) return;
    const signal = lifetime.current.signal, destination = display.target;
    setMoving(true); onBusyChange(true); setError('');
    try {
      const result = await movePasswordEntry(ownerId, { id: entryId, revision, vaultId: destination === 'personal' ? null : destination }, signal);
      if (signal.aborted) return;
      setTarget(''); close('move'); onMoved(result.record);
    } catch (reason) { if (!signal.aborted) setError(passwordVaultErrorMessage(reason, 'The item could not be moved. Please try again.')); }
    finally { busyChange.current(false); if (!signal.aborted) setMoving(false); }
  };
  return <PasswordVaultDocument kind="entry" scopeKey={`${ownerId}:${entryId}`} busy={busy || moving || access.working} scope={{ entryVault: display, sections, access: access.scope }}
    actions={{ ...access.actions, 'section.toggle': toggle,
      'entry.vault': ({ value }) => {
        if (saved || busy) return;
        if (value === 'personal') onChoose(null);
        else if (editablePasswordVaults(vaults).some(vault => vault.id === value)) onChoose(String(value));
      },
      'entry.move-target': ({ value }) => { setError(''); setTarget(String(value ?? '')); },
      'entry.move': move }} />;
}
