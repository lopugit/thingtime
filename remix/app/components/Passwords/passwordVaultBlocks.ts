import type { WebpageBlock } from '../Builder/webpageBlocks';
import {
  PASSWORD_ENTRY_GRANT_ROLES, PASSWORD_GRANTABLE_VAULT_ROLES, PASSWORD_ROLE_DESCRIPTIONS, PASSWORD_ROLE_LABELS, PASSWORD_VAULT_COLORS,
  canEditPasswordItems, canManagePasswordAccess,
  type PasswordGrant, type PasswordGrantRole, type PasswordInvite, type PasswordPerson, type PasswordScope, type PasswordVault, type PasswordVaultColor,
  type PasswordVaultDetails, type PasswordVaultRole
} from '~/passwords/vaults';

/** Vault navigation, vault forms, sharing and the entry's vault line are plain
 * block documents. The adapters publish only the display projections below:
 * names, counts, roles and tints. No decrypted entry value enters these scopes. */

// ---------------------------------------------------------------------------
// Look
export const PASSWORD_VAULT_COLOR_VALUES: Record<PasswordVaultColor, string> = {
  blue: '#3b82f6', teal: '#14b8a6', green: '#22c55e', amber: '#f59e0b', orange: '#f97316', red: '#ef4444', pink: '#ec4899', purple: '#8b5cf6', slate: '#64748b'
};
const NEUTRAL = '#7c7c8a';
const hue = (color?: string | null) => PASSWORD_VAULT_COLOR_VALUES[color as PasswordVaultColor] || NEUTRAL;
/** Translucent over the surface, so one value reads in light and dark themes. */
export const passwordVaultTint = (color?: string | null, strength = 20) => `color-mix(in srgb, ${hue(color)} ${strength}%, transparent)`;
export const PASSWORD_VAULT_ICON_CHOICES = ['🔐', '🏠', '👨‍👩‍👧', '💼', '💳', '🧾', '🛠️', '🌐', '🎮', '✈️', '❤️', '📱'] as const;

const stack = { display: 'grid', gap: '12px', 'min-width': '0' };
const row = { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px', 'min-width': '0' };
const control = { padding: '8px 12px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '8px', background: 'var(--tt-surface, white)', color: 'inherit', font: 'inherit', 'min-width': '0', 'max-width': '100%', 'min-height': '44px', 'box-sizing': 'border-box' };
const surface = { border: '1px solid var(--tt-border, #ddd)', 'border-radius': '12px', background: 'var(--tt-card, white)', 'min-width': '0' };
const danger = { color: 'var(--tt-danger, #b42318)' };

type Css = Record<string, string>;
const el = (id: string, tag: string, text = '', props: Record<string, unknown> = {}, children?: WebpageBlock[], css?: Css): WebpageBlock => ({ id, type: 'element', tag, text, props, ...(children ? { children } : {}), ...(css ? { css } : {}) });
const text = (id: string, value: string, tag = 'p', css: Css = {}, props: Record<string, unknown> = {}) => el(id, tag, value, props, undefined, { margin: '0', 'overflow-wrap': 'anywhere', 'min-width': '0', ...css });
const when = (id: string, arg: string, children: WebpageBlock[], negate = false): WebpageBlock => ({ id, type: 'condition', condition: { arg, ...(negate ? { negate: true } : {}) }, children });
const repeat = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'collection', props: { itemsPath, size: 'all', transparent: true }, children });
const action = (operation: string, inputs: Record<string, unknown> = {}) => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...inputs } });
const button = (id: string, label: string, operation: string, options: { inputs?: Record<string, unknown>; disabled?: string | boolean; props?: Record<string, unknown>; css?: Css } = {}) =>
  el(id, 'button', '', { type: 'button', disabled: options.disabled ?? false, ...action(operation, options.inputs), ...options.props }, [text(`${id}-label`, label, 'span')], { ...control, cursor: 'pointer', ...options.css });
const label = (id: string, caption: string, child: WebpageBlock, css: Css = {}) => el(id, 'label', '', {}, [text(`${id}-caption`, caption, 'span', { 'font-size': '13px', 'font-weight': '600' }), child], { ...stack, gap: '4px', ...css });
const field = (id: string, name: string, operation: string, value: string, props: Record<string, unknown> = {}, tag = 'input', inputs: Record<string, unknown> = {}) =>
  el(id, tag, '', { name, value, autoComplete: 'off', ...action(operation, inputs), ...props }, undefined, { ...control, width: '100%' });
const select = (id: string, name: string, operation: string, value: string, children: WebpageBlock[], props: Record<string, unknown> = {}, inputs: Record<string, unknown> = {}) =>
  el(id, 'select', '', { name, value, ...action(operation, inputs), ...props }, children, control);
const tile = (id: string, icon: string, tint: string, size = 32) => el(id, 'span', icon, { 'aria-hidden': true, style: { background: tint } }, undefined,
  { display: 'grid', 'place-items': 'center', width: `${size}px`, height: `${size}px`, 'flex-shrink': '0', 'border-radius': `${Math.round(size * 0.28)}px`, 'font-size': `${Math.round(size * 0.55)}px`, 'line-height': '1' });
const badge = (id: string, value: string, css: Css = {}) => text(id, value, 'span', { padding: '2px 8px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': '999px', 'font-size': '12px', 'font-weight': '600', 'line-height': '18px', 'white-space': 'nowrap', ...css });
const progress = (id: string, labelText: string) => el(id, 'progress', '', { 'aria-label': labelText }, undefined, { width: '60px', height: '4px' });
const alert = (id: string, value: string) => text(id, value, 'p', danger, { role: 'alert' });
/** A compact section that starts closed. The adapter owns `open`, so hidden
 * content is neither fetched nor mounted until its heading is activated. */
const section = (id: string, key: string, title: string, hint: string, children: WebpageBlock[]) => el(id, 'details', '', { open: `{sections.${key}}` }, [
  el(`${id}-summary`, 'summary', '', action('section.toggle', { section: key }), [
    text(`${id}-title`, title, 'span', { 'font-weight': '650' }), text(`${id}-hint`, hint, 'span', { 'font-size': '13px', 'margin-left': '8px' })
  ], { 'min-height': '44px', padding: '10px 12px', cursor: 'pointer', 'box-sizing': 'border-box', 'line-height': '24px', 'overflow-wrap': 'anywhere' }),
  el(`${id}-body`, 'div', '', {}, children, { ...stack, padding: '4px 12px 14px' })
], surface);

// ---------------------------------------------------------------------------
// Shared fragments
/** Avatar with an initial fallback. `path` is the scope object holding the person. */
const avatar = (id: string, path: string) => el(id, 'span', '', { 'aria-hidden': true }, [
  when(`${id}-image-visible`, `${path}.avatar`, [el(`${id}-image`, 'img', '', { src: `{${path}.avatar}`, alt: '', width: 32, height: 32, loading: 'lazy' }, undefined, { width: '32px', height: '32px', 'border-radius': '50%', 'object-fit': 'cover', display: 'block' })]),
  when(`${id}-initial-visible`, `${path}.avatar`, [text(`${id}-initial`, `{${path}.initial}`, 'span', { 'font-weight': '650', 'font-size': '14px' })], true)
], { display: 'grid', 'place-items': 'center', width: '32px', height: '32px', 'flex-shrink': '0', 'border-radius': '50%', background: 'var(--tt-surface, #f1f1f4)', border: '1px solid var(--tt-border, #ddd)', overflow: 'hidden', 'box-sizing': 'border-box' });
const person = (id: string, path: string) => el(id, 'span', '', {}, [text(`${id}-name`, `{${path}.name}`, 'strong', { 'font-size': '14px' }), text(`${id}-detail`, `{${path}.detail}`, 'span', { 'font-size': '12px' })],
  { display: 'grid', flex: '1 1 120px', 'min-width': '0' });

/** Name, description, emoji icon and colour for a new or existing vault. */
const vaultFormFields = (p: string): WebpageBlock[] => [
  el(`${p}-preview`, 'div', '', {}, [tile(`${p}-preview-tile`, '{form.icon}', '{form.tint}', 44), text(`${p}-preview-name`, '{form.previewName}', 'strong', { 'font-size': '17px' })], row),
  label(`${p}-name-label`, 'Name', field(`${p}-name`, 'vault-name', 'vault.field', '{form.name}', { type: 'text', required: true, maxLength: 80, placeholder: 'Family, Work, Finance…', disabled: '{form.busy}' }, 'input', { field: 'name' })),
  label(`${p}-description-label`, 'Description (optional)', field(`${p}-description`, 'vault-description', 'vault.field', '{form.description}', { rows: 2, maxLength: 240, disabled: '{form.busy}' }, 'textarea', { field: 'description' })),
  el(`${p}-icon-group`, 'div', '', {}, [
    label(`${p}-icon-label`, 'Icon (emoji)', field(`${p}-icon`, 'vault-icon', 'vault.field', '{form.icon}', { type: 'text', maxLength: 16, 'aria-label': 'Vault icon emoji', disabled: '{form.busy}' }, 'input', { field: 'icon' }), { width: '120px' }),
    el(`${p}-icon-choices`, 'div', '', { role: 'group', 'aria-label': 'Suggested icons' }, [repeat(`${p}-icons`, 'form.icons', [
      el(`${p}-icon-choice`, 'button', '{item.icon}', { type: 'button', 'aria-label': 'Use {item.icon} as the vault icon', 'aria-pressed': '{item.selected}', disabled: '{form.busy}', style: { borderColor: '{item.border}' }, ...action('vault.field', { field: 'icon', choice: '{item.icon}' }) },
        undefined, { width: '44px', height: '44px', padding: '0', 'border-width': '1px', 'border-style': 'solid', 'border-radius': '10px', background: 'var(--tt-surface, white)', 'font-size': '20px', 'line-height': '1', cursor: 'pointer' })
    ])], { ...row, gap: '6px' })
  ], stack),
  el(`${p}-color-group`, 'div', '', { role: 'group', 'aria-label': 'Vault colour' }, [
    text(`${p}-color-caption`, 'Colour', 'span', { 'font-size': '13px', 'font-weight': '600' }),
    el(`${p}-color-choices`, 'div', '', {}, [repeat(`${p}-colors`, 'form.colors', [
      el(`${p}-color-choice`, 'button', '', { type: 'button', 'aria-label': '{item.label}', 'aria-pressed': '{item.selected}', disabled: '{form.busy}', ...action('vault.field', { field: 'color', choice: '{item.id}' }) },
        [el(`${p}-color-dot`, 'span', '', { style: { background: '{item.value}', boxShadow: '{item.ring}' } }, undefined, { display: 'block', width: '26px', height: '26px', 'border-radius': '50%' })],
        { display: 'grid', 'place-items': 'center', width: '44px', height: '44px', padding: '0', border: '0', background: 'transparent', 'border-radius': '50%', cursor: 'pointer' })
    ])], { ...row, gap: '0' })
  ], { ...stack, gap: '4px' })
];

const roleOptions = (p: string, roles: readonly PasswordGrantRole[]) => roles.map(role => el(`${p}-${role}`, 'option', PASSWORD_ROLE_LABELS[role], { value: role }));
/** Leaving is the one access change anyone may make for themselves. */
const leaveBlocks = (p: string, caption: string): WebpageBlock[] => [
  when(`${p}-leave-available`, 'access.canLeave', [
    when(`${p}-leave-start-visible`, 'access.leaveConfirm', [button(`${p}-leave-start`, caption, 'access.leave', { disabled: '{access.busy}', css: danger })], true),
    when(`${p}-leave-confirm-visible`, 'access.leaveConfirm', [
      text(`${p}-leave-question`, '{access.leaveQuestion}'),
      el(`${p}-leave-actions`, 'div', '', {}, [button(`${p}-leave-confirm`, '{access.leaveConfirmLabel}', 'access.leave-confirm', { disabled: '{access.busy}', css: danger }), button(`${p}-leave-cancel`, 'Keep my access', 'access.leave-cancel')], row)
    ])
  ]),
  when(`${p}-leave-group-visible`, 'access.leaveViaGroup', [text(`${p}-leave-group`, 'You have access through a group, so there is no personal access to remove here. A manager can remove the group, or you can leave the group itself.')])
];
/** Who has access, with role changes, removal and adding people or groups for
 * managers. One template serves vault membership and individual item sharing. */
const accessBlocks = (p: string, roles: readonly PasswordGrantRole[]): WebpageBlock[] => [
  when(`${p}-loading-visible`, 'access.loading', [progress(`${p}-loading`, 'Loading who has access')]),
  when(`${p}-error-visible`, 'access.error', [alert(`${p}-error`, '{access.error}')]),
  when(`${p}-retry-visible`, 'access.canRetry', [button(`${p}-retry`, 'Retry', 'access.retry')]),
  when(`${p}-list-visible`, 'access.loaded', [el(`${p}-list`, 'div', '', { role: 'list', 'aria-label': 'People and groups with access' }, [
    when(`${p}-owner-visible`, 'access.hasOwner', [el(`${p}-owner`, 'div', '', { role: 'listitem' }, [avatar(`${p}-owner-avatar`, 'access.owner'), person(`${p}-owner-copy`, 'access.owner'), badge(`${p}-owner-role`, PASSWORD_ROLE_LABELS.owner)], { ...row, 'min-height': '44px' })]),
    repeat(`${p}-grants`, 'access.grants', [el(`${p}-grant`, 'div', '', { role: 'listitem' }, [
      avatar(`${p}-grant-avatar`, 'item'), person(`${p}-grant-copy`, 'item'),
      when(`${p}-grant-role-edit`, 'item.editable', [select(`${p}-grant-role`, 'role-{item.id}', 'access.role', '{item.role}', roleOptions(`${p}-grant-role`, roles), { 'aria-label': 'Access for {item.name}', disabled: '{access.busy}' }, { id: '{item.id}' })]),
      when(`${p}-grant-role-view`, 'item.editable', [badge(`${p}-grant-role-label`, '{item.roleLabel}')], true),
      when(`${p}-grant-remove-visible`, 'item.removable', [button(`${p}-grant-remove`, 'Remove', 'access.revoke', { inputs: { id: '{item.id}' }, disabled: '{access.busy}', props: { 'aria-label': 'Remove {item.name}' } })])
    ], { ...row, 'min-height': '44px', 'padding-block': '4px' })]),
    when(`${p}-empty-visible`, 'access.empty', [text(`${p}-empty`, '{access.emptyLabel}', 'p', { 'font-size': '14px' })])
  ], { ...stack, gap: '4px' })]),
  when(`${p}-manage-visible`, 'access.canManage', [el(`${p}-add`, 'fieldset', '', { 'aria-label': 'Add people or groups' }, [
    label(`${p}-new-role-label`, 'Access for people and groups you add', select(`${p}-new-role`, 'new-role', 'access.new-role', '{access.newRole}', roleOptions(`${p}-new-role`, roles), { disabled: '{access.busy}' })),
    text(`${p}-new-role-help`, '{access.newRoleHelp}', 'p', { 'font-size': '13px' }),
    label(`${p}-search-label`, 'Add a person', field(`${p}-search`, 'person-search', 'access.search', '{access.query}', { type: 'search', placeholder: 'Search by name or @username', enterKeyHint: 'search' })),
    when(`${p}-searching-visible`, 'access.searching', [progress(`${p}-searching`, 'Searching people')]),
    el(`${p}-results`, 'div', '', { role: 'group', 'aria-label': 'People found' }, [repeat(`${p}-result-rows`, 'access.results', [
      el(`${p}-result`, 'button', '', { type: 'button', disabled: '{access.busy}', 'aria-label': 'Add {item.name} {item.detail}', ...action('access.add-user', { id: '{item.id}' }) }, [
        avatar(`${p}-result-avatar`, 'item'), person(`${p}-result-copy`, 'item'), text(`${p}-result-add`, 'Add', 'span', { 'font-size': '13px', 'font-weight': '600' })
      ], { ...control, ...row, 'flex-wrap': 'nowrap', width: '100%', 'text-align': 'left', cursor: 'pointer' })
    ])], { ...stack, gap: '6px' }),
    when(`${p}-no-results-visible`, 'access.noResults', [text(`${p}-no-results`, 'No one found. Check the spelling of their name or username.', 'p', { 'font-size': '14px' })]),
    when(`${p}-groups-visible`, 'access.hasGroups', [el(`${p}-group-row`, 'div', '', {}, [
      label(`${p}-group-label`, 'Add one of your groups', select(`${p}-group`, 'group', 'access.group', '{access.groupId}', [
        el(`${p}-group-none`, 'option', 'Choose a group', { value: '' }), repeat(`${p}-group-options`, 'access.groups', [el(`${p}-group-option`, 'option', '{item.label}', { value: '{item.id}' })])
      ], { disabled: '{access.busy}' }), { flex: '1 1 180px' }),
      button(`${p}-group-add`, 'Add group', 'access.add-group', { disabled: '{access.cannotAddGroup}' })
    ], { ...row, 'align-items': 'end' })]),
    when(`${p}-no-groups-visible`, 'access.noGroups', [text(`${p}-no-groups`, 'You have no groups to add yet. Save a group from any audience picker to share with it here.', 'p', { 'font-size': '13px' })])
  ], { ...stack, border: '0', 'border-top': '1px solid var(--tt-border, #ddd)', padding: '12px 0 0', margin: '0' })]),
  when(`${p}-status-visible`, 'access.status', [text(`${p}-status`, '{access.status}', 'p', { 'font-size': '14px' }, { role: 'status' })])
];

// ---------------------------------------------------------------------------
// Documents
const navRow = el('pwv-row', 'button', '', { type: 'button', 'aria-current': '{item.current}', style: { background: '{item.background}', borderColor: '{item.border}' }, ...action('vault.select', { id: '{item.id}' }) }, [
  tile('pwv-row-tile', '{item.icon}', '{item.tint}'),
  el('pwv-row-copy', 'span', '', {}, [text('pwv-row-name', '{item.name}', 'strong', { 'font-size': '14px' }), text('pwv-row-meta', '{item.meta}', 'span', { 'font-size': '12px' })], { display: 'grid', flex: '1 1 auto', 'min-width': '0' }),
  text('pwv-row-count', '{item.count}', 'span', { 'font-size': '12px', 'font-weight': '600', 'font-variant-numeric': 'tabular-nums' })
], { display: 'flex', 'align-items': 'center', gap: '10px', width: '100%', 'min-width': '0', 'min-height': '48px', padding: '6px 8px', 'border-width': '1px', 'border-style': 'solid', 'border-radius': '10px', color: 'inherit', font: 'inherit', 'text-align': 'left', cursor: 'pointer', 'box-sizing': 'border-box' });

/** Invitations addressed to the viewer. Nothing opens until they accept. */
const inviteRow = el('pwv-invite', 'div', '', { role: 'listitem' }, [
  tile('pwv-invite-tile', '{item.icon}', '{item.tint}'),
  el('pwv-invite-copy', 'span', '', {}, [text('pwv-invite-name', '{item.name}', 'strong', { 'font-size': '14px' }), text('pwv-invite-meta', '{item.meta}', 'span', { 'font-size': '12px' })], { display: 'grid', flex: '1 1 140px', 'min-width': '0' }),
  el('pwv-invite-actions', 'span', '', {}, [
    button('pwv-invite-decline', 'Decline', 'invite.decline', { inputs: { id: '{item.id}' }, disabled: '{nav.busy}', props: { 'aria-label': 'Decline {item.name}' }, css: { border: '0', background: 'transparent' } }),
    button('pwv-invite-accept', 'Accept', 'invite.accept', { inputs: { id: '{item.id}' }, disabled: '{nav.busy}', props: { 'aria-label': 'Accept {item.name}' }, css: { border: '0', background: 'var(--tt-card, #ffffff)', color: 'var(--tt-ink, #16161a)', 'font-weight': '650' } })
  ], { ...row, 'flex-wrap': 'nowrap' })
], { ...row, 'min-height': '48px', 'padding-block': '6px', 'border-top': '1px solid var(--tt-border-light, #f0f0f2)' });

export const passwordVaultBlocks: Record<'nav' | 'header' | 'form' | 'settings' | 'entry', WebpageBlock[]> = {
  nav: [
    when('pwv-invites-visible', 'nav.hasInvites', [el('pwv-invites', 'section', '', { id: 'invites', 'aria-label': 'Pending invites' }, [
      el('pwv-invites-head', 'div', '', {}, [text('pwv-invites-heading', 'Pending invites', 'h2', { 'font-size': '15px', 'font-weight': '650', 'line-height': '1.25' }), text('pwv-invites-count', '{nav.inviteCount}', 'span', { 'font-size': '12px', 'font-weight': '600' })], { ...row, 'justify-content': 'space-between' }),
      text('pwv-invites-help', 'Nothing opens until you accept. If you decline, the sender can invite you again.', 'p', { 'font-size': '13px' }),
      el('pwv-invites-list', 'div', '', { role: 'list', 'aria-label': 'Pending invites' }, [repeat('pwv-invites-rows', 'nav.invites', [inviteRow])], { display: 'grid' })
    ], { ...stack, gap: '6px', padding: '12px', margin: '0 0 12px', 'border-radius': '12px', background: 'var(--tt-surface-alt, #f5f5f7)', 'scroll-margin-top': 'calc(var(--tt-nav-clearance, 54px) + 12px)' })]),
    when('pwv-rail-visible', 'nav.rail', [el('pwv-rail', 'nav', '', { 'aria-label': 'Vaults' }, [
      el('pwv-rail-head', 'div', '', {}, [text('pwv-rail-heading', 'Vaults', 'h2', { 'font-size': '15px', 'font-weight': '650', 'line-height': '1.25' }), button('pwv-rail-new', 'New vault', 'vault.new', { disabled: '{nav.busy}', css: { padding: '6px 10px', 'font-size': '13px' } })], { ...row, 'justify-content': 'space-between' }),
      repeat('pwv-rail-rows', 'nav.rows', [navRow])
    ], { ...surface, display: 'grid', gap: '4px', padding: '12px' })]),
    when('pwv-compact-visible', 'nav.compact', [el('pwv-compact', 'div', '', {}, [
      label('pwv-compact-label', 'Vault', select('pwv-compact-select', 'vault-scope', 'vault.select', '{nav.scope}', [repeat('pwv-compact-options', 'nav.rows', [el('pwv-compact-option', 'option', '{item.optionLabel}', { value: '{item.id}' })])], { 'aria-label': 'Choose a vault' }), { flex: '1 1 160px' }),
      button('pwv-compact-new', 'New vault', 'vault.new', { disabled: '{nav.busy}' })
    ], { ...row, 'align-items': 'end', margin: '0 0 12px' })]),
    when('pwv-nav-loading-visible', 'nav.loading', [progress('pwv-nav-loading', 'Refreshing vaults')]),
    when('pwv-nav-error-visible', 'nav.error', [el('pwv-nav-problem', 'div', '', {}, [alert('pwv-nav-error', '{nav.error}'), button('pwv-nav-retry', 'Retry vaults', 'vault.reload')], { ...stack, gap: '8px', margin: '8px 0' })])
  ],
  header: [el('pwv-header', 'div', '', {}, [
    tile('pwv-header-tile', '{header.icon}', '{header.tint}', 40),
    el('pwv-header-copy', 'div', '', {}, [text('pwv-header-name', '{header.name}', 'h2', { 'font-size': '20px', 'font-weight': '650', 'line-height': '1.25' }), text('pwv-header-summary', '{header.summary}', 'p', { 'font-size': '13px' })], { display: 'grid', gap: '2px', flex: '1 1 160px', 'min-width': '0' }),
    when('pwv-header-role-visible', 'header.roleLabel', [badge('pwv-header-role', '{header.roleLabel}')]),
    when('pwv-header-manage-visible', 'header.isVault', [button('pwv-header-manage', '{header.manageLabel}', 'vault.settings', { disabled: '{header.busy}' })])
  ], { ...row, margin: '0 0 12px' })],
  form: [el('pwv-form', 'fieldset', '', { 'aria-label': 'New vault' }, [
    text('pwv-form-help', 'A vault keeps related logins, authenticator codes and notes together. Share the whole vault with family or colleagues after you create it.', 'p', { 'font-size': '14px' }),
    ...vaultFormFields('pwv-form'),
    when('pwv-form-error-visible', 'form.error', [alert('pwv-form-error', '{form.error}')]),
    when('pwv-form-busy-visible', 'form.busy', [progress('pwv-form-busy', 'Saving vault')]),
    el('pwv-form-actions', 'div', '', {}, [button('pwv-form-cancel', 'Cancel', 'vault.cancel'), button('pwv-form-save', '{form.saveLabel}', 'vault.save', { disabled: '{form.cannotSave}', css: { 'font-weight': '650' } })], { ...row, 'justify-content': 'flex-end' })
  ], { ...stack, border: '0', padding: '0', margin: '0' })],
  settings: [el('pwv-settings', 'div', '', {}, [
    el('pwv-settings-hero', 'div', '', {}, [
      tile('pwv-settings-tile', '{settings.icon}', '{settings.tint}', 44),
      el('pwv-settings-copy', 'div', '', {}, [text('pwv-settings-name', '{settings.name}', 'h3', { 'font-size': '18px', 'font-weight': '650', 'line-height': '1.25' }), text('pwv-settings-summary', '{settings.summary}', 'p', { 'font-size': '13px' })], { display: 'grid', gap: '2px', flex: '1 1 160px', 'min-width': '0' }),
      badge('pwv-settings-role', '{settings.roleLabel}')
    ], row),
    when('pwv-settings-error-visible', 'settings.error', [alert('pwv-settings-error', '{settings.error}')]),
    section('pwv-details', 'details', 'Details', '{settings.detailsHint}', [
      when('pwv-details-edit', 'settings.canEdit', [el('pwv-details-form', 'fieldset', '', { 'aria-label': 'Vault details' }, [
        ...vaultFormFields('pwv-set'),
        when('pwv-set-error-visible', 'form.error', [alert('pwv-set-error', '{form.error}')]),
        when('pwv-set-busy-visible', 'form.busy', [progress('pwv-set-busy', 'Saving vault details')]),
        el('pwv-set-actions', 'div', '', {}, [button('pwv-set-save', '{form.saveLabel}', 'vault.save', { disabled: '{form.cannotSave}', css: { 'font-weight': '650' } })], { ...row, 'justify-content': 'flex-end' })
      ], { ...stack, border: '0', padding: '0', margin: '0' })]),
      when('pwv-details-view', 'settings.canEdit', [
        when('pwv-details-description-visible', 'settings.description', [text('pwv-details-description', '{settings.description}')]),
        text('pwv-details-owner', '{settings.ownerLabel}', 'p', { 'font-size': '14px' }),
        text('pwv-details-locked', 'Only the owner and managers can change the name, icon and colour.', 'p', { 'font-size': '13px' })
      ], true)
    ]),
    section('pwv-people', 'people', 'People & groups', '{settings.peopleHint}', [
      text('pwv-people-help', '{settings.peopleHelp}', 'p', { 'font-size': '13px' }),
      ...accessBlocks('pwv-access', PASSWORD_GRANTABLE_VAULT_ROLES)
    ]),
    when('pwv-leave-visible', 'settings.canLeaveSection', [section('pwv-leave', 'leave', 'Leave vault', 'Remove your own access', [
      text('pwv-leave-help', 'You stop seeing this vault and its items. Someone who manages it can add you again.', 'p', { 'font-size': '14px' }),
      when('pwv-leave-loading-visible', 'access.loading', [progress('pwv-leave-loading', 'Checking your access')]),
      ...leaveBlocks('pwv-leave', 'Leave vault')
    ])]),
    when('pwv-delete-visible', 'settings.owner', [section('pwv-delete', 'delete', 'Delete vault', 'Permanently removes the vault and its items', [
      text('pwv-delete-warning', '{settings.deleteWarning}', 'p', { 'font-size': '14px', ...danger }),
      label('pwv-delete-label', 'Type the vault name to confirm', field('pwv-delete-text', 'vault-delete-name', 'vault.delete-text', '{settings.deleteText}', { type: 'text', placeholder: '{settings.name}', disabled: '{settings.busy}', spellCheck: false })),
      when('pwv-delete-busy-visible', 'settings.deleting', [progress('pwv-delete-busy', 'Deleting vault')]),
      button('pwv-delete-confirm', '{settings.deleteLabel}', 'vault.delete', { disabled: '{settings.cannotDelete}', css: { ...danger, 'font-weight': '650', 'justify-self': 'start' } })
    ])])
  ], stack)],
  entry: [el('pwv-entry', 'section', '', { 'aria-label': 'Vault and sharing' }, [
    el('pwv-entry-line', 'div', '', {}, [
      text('pwv-entry-caption', 'Vault', 'span', { 'font-size': '13px', 'font-weight': '600' }),
      tile('pwv-entry-tile', '{entryVault.icon}', '{entryVault.tint}', 28),
      text('pwv-entry-name', '{entryVault.name}', 'strong', { 'font-size': '15px' }),
      when('pwv-entry-readonly-visible', 'entryVault.readOnly', [badge('pwv-entry-readonly', 'View only')]),
      when('pwv-entry-shared-visible', 'entryVault.sharedLabel', [badge('pwv-entry-shared', '{entryVault.sharedLabel}')])
    ], row),
    when('pwv-entry-readonly-help-visible', 'entryVault.readOnly', [text('pwv-entry-readonly-help', 'You can view and copy this item. Ask someone who manages it for edit access to change it.', 'p', { 'font-size': '13px' })]),
    when('pwv-entry-choose-visible', 'entryVault.canChoose', [label('pwv-entry-choose-label', 'Save this new item in', select('pwv-entry-choose', 'entry-vault', 'entry.vault', '{entryVault.target}', [
      repeat('pwv-entry-choose-options', 'entryVault.destinations', [el('pwv-entry-choose-option', 'option', '{item.label}', { value: '{item.id}' })])
    ], { disabled: '{entryVault.busy}' }))]),
    when('pwv-entry-error-visible', 'entryVault.error', [alert('pwv-entry-error', '{entryVault.error}')]),
    when('pwv-entry-move-visible', 'entryVault.canMove', [section('pwv-move', 'move', 'Move to…', 'Another vault or Personal', [
      el('pwv-move-row', 'div', '', {}, [
        label('pwv-move-label', 'Destination', select('pwv-move-target', 'move-target', 'entry.move-target', '{entryVault.target}', [
          el('pwv-move-none', 'option', 'Choose where to move it', { value: '' }), repeat('pwv-move-options', 'entryVault.destinations', [el('pwv-move-option', 'option', '{item.label}', { value: '{item.id}' })])
        ], { disabled: '{entryVault.busy}' }), { flex: '1 1 180px' }),
        button('pwv-move-confirm', 'Move item', 'entry.move', { disabled: '{entryVault.cannotMove}' })
      ], { ...row, 'align-items': 'end' }),
      when('pwv-move-busy-visible', 'entryVault.moving', [progress('pwv-move-busy', 'Moving item')]),
      text('pwv-move-help', 'Everyone with access to the destination can open this item after the move. People who only had access through the current vault lose it.', 'p', { 'font-size': '13px' })
    ])]),
    when('pwv-entry-sharing-visible', 'entryVault.saved', [section('pwv-sharing', 'sharing', 'Sharing', '{entryVault.sharingHint}', [
      text('pwv-sharing-help', '{entryVault.sharingHelp}', 'p', { 'font-size': '13px' }),
      ...accessBlocks('pwv-share', PASSWORD_ENTRY_GRANT_ROLES),
      ...leaveBlocks('pwv-share', 'Remove my access')
    ])])
  ], { ...stack, margin: '0 0 16px' })]
};

// ---------------------------------------------------------------------------
// Display projections
const BUILT_IN_SCOPES = {
  all: { name: 'All items', icon: '🗂️', summary: 'Everything you can open, in every vault.' },
  personal: { name: 'Personal', icon: '👤', summary: 'Only you can open these items, unless you share one.' },
  shared: { name: 'Shared with me', icon: '🤝', summary: 'Single items other people shared directly with you.' }
} as const;
const count = (value: number, noun: string) => `${value.toLocaleString()} ${noun}${value === 1 ? '' : 's'}`;
const principals = (value: number) => value === 1 ? '1 person or group' : `${value.toLocaleString()} people or groups`;
/** Who else can open a vault, from the caller's point of view. */
export const passwordVaultAccessLabel = (vault: Pick<PasswordVault, 'role' | 'grantCount'>) => vault.role === 'owner'
  ? vault.grantCount ? `Shared with ${principals(vault.grantCount)}` : 'Private'
  : `Shared · ${PASSWORD_ROLE_LABELS[vault.role]}`;
export const isPasswordVaultScope = (scope: PasswordScope) => !Object.prototype.hasOwnProperty.call(BUILT_IN_SCOPES, scope);

export function passwordVaultNavDisplay(input: { vaults: PasswordVault[]; sharedCount: number; invites?: PasswordInvite[]; scope: PasswordScope; loading: boolean; error: string; rail: boolean; busy: boolean }) {
  const item = (id: string, name: string, icon: string, color: string | null, meta: string, items: number | null) => {
    const selected = input.scope === id;
    return { id, name, icon, meta, count: items === null ? '' : items.toLocaleString(), tint: passwordVaultTint(color), current: selected ? 'true' : 'false',
      background: selected ? passwordVaultTint(color, 14) : 'transparent', border: selected ? passwordVaultTint(color, 55) : 'transparent',
      optionLabel: `${icon} ${name}${items === null ? '' : ` (${items.toLocaleString()})`}` };
  };
  const invites = (input.invites || []).map(invite => ({ id: invite.id, name: invite.name, icon: invite.icon || (invite.subject.type === 'vault' ? '🔐' : '🔑'), tint: passwordVaultTint(invite.color ?? null),
    meta: `${invite.subject.type === 'vault' ? 'Vault' : 'Item'} · ${PASSWORD_ROLE_LABELS[invite.role]} · from ${personDisplay(invite.from).name}` }));
  return { scope: input.scope, rail: input.rail, compact: !input.rail, loading: input.loading, error: input.error, busy: input.busy,
    invites, hasInvites: invites.length > 0, inviteCount: invites.length.toLocaleString(), rows: [
    item('all', BUILT_IN_SCOPES.all.name, BUILT_IN_SCOPES.all.icon, null, 'Every vault', null),
    item('personal', BUILT_IN_SCOPES.personal.name, BUILT_IN_SCOPES.personal.icon, null, 'Only you', null),
    ...input.vaults.map(vault => item(vault.id, vault.name, vault.icon, vault.color, passwordVaultAccessLabel(vault), vault.itemCount)),
    item('shared', BUILT_IN_SCOPES.shared.name, BUILT_IN_SCOPES.shared.icon, null, 'Single items', input.sharedCount)
  ] };
}

export function passwordVaultHeaderDisplay(input: { vaults: PasswordVault[]; scope: PasswordScope; busy: boolean }) {
  const vault = input.vaults.find(value => value.id === input.scope);
  if (vault) return { isVault: true, busy: input.busy, name: vault.name, icon: vault.icon, tint: passwordVaultTint(vault.color),
    summary: [vault.description, count(vault.itemCount, 'item'), passwordVaultAccessLabel(vault)].filter(Boolean).join(' · '),
    roleLabel: vault.role === 'owner' ? '' : PASSWORD_ROLE_LABELS[vault.role], manageLabel: canManagePasswordAccess(vault.role) ? 'Share & settings' : 'Vault details' };
  const builtIn = BUILT_IN_SCOPES[input.scope as keyof typeof BUILT_IN_SCOPES] || BUILT_IN_SCOPES.all;
  return { isVault: false, busy: input.busy, name: builtIn.name, icon: builtIn.icon, tint: passwordVaultTint(null), summary: builtIn.summary, roleLabel: '', manageLabel: '' };
}

export function passwordVaultFormDisplay(form: PasswordVaultDetails, state: { busy: boolean; error: string; saveLabel: string; unchanged?: boolean }) {
  return { name: form.name, description: form.description, icon: form.icon, tint: passwordVaultTint(form.color), previewName: form.name.trim() || 'New vault',
    icons: PASSWORD_VAULT_ICON_CHOICES.map(icon => ({ icon, selected: icon === form.icon.trim(), border: icon === form.icon.trim() ? PASSWORD_VAULT_COLOR_VALUES[form.color] : 'var(--tt-border, #ddd)' })),
    colors: PASSWORD_VAULT_COLORS.map(id => ({ id, label: `${id[0].toUpperCase()}${id.slice(1)}`, value: PASSWORD_VAULT_COLOR_VALUES[id], selected: id === form.color,
      ring: id === form.color ? `0 0 0 2px var(--tt-card, #fff), 0 0 0 4px ${PASSWORD_VAULT_COLOR_VALUES[id]}` : 'none' })),
    busy: state.busy, error: state.error, saveLabel: state.saveLabel, cannotSave: state.busy || !form.name.trim() || state.unchanged === true };
}

export function passwordVaultSettingsDisplay(vault: PasswordVault, state: { deleteText: string; busy: boolean; deleting: boolean; error: string }) {
  const canEdit = canManagePasswordAccess(vault.role), owner = vault.role === 'owner';
  const ownerName = vault.owner?.name || (vault.owner?.username ? `@${vault.owner.username}` : '');
  return { name: vault.name, icon: vault.icon, tint: passwordVaultTint(vault.color), description: vault.description,
    summary: `${count(vault.itemCount, 'item')} · ${passwordVaultAccessLabel(vault)}`, roleLabel: PASSWORD_ROLE_LABELS[vault.role],
    canEdit, owner, canLeaveSection: !owner, busy: state.busy, deleting: state.deleting, error: state.error,
    detailsHint: canEdit ? 'Name, description, icon and colour' : vault.description || 'Name, icon and colour',
    ownerLabel: ownerName ? `Owned by ${ownerName}.` : 'Shared with you.',
    peopleHint: vault.grantCount ? principals(vault.grantCount) : owner ? 'Only you' : 'See who has access',
    peopleHelp: canEdit ? 'Everyone here can open every item in this vault. Choose what each person or group may do.' : 'Everyone here can open every item in this vault.',
    deleteText: state.deleteText,
    deleteWarning: `Deleting “${vault.name}” permanently deletes ${vault.itemCount === 1 ? 'the 1 item' : `all ${vault.itemCount.toLocaleString()} items`} in it, their attachments, and everyone’s access. This cannot be undone. Move anything you want to keep to another vault first.`,
    deleteLabel: `Delete vault and ${count(vault.itemCount, 'item')}`,
    cannotDelete: state.busy || !owner || state.deleteText.trim() !== vault.name.trim() };
}

export type PasswordAccessCandidate = { id: string; username?: string; name?: string; avatar?: string };
export type PasswordAccessGroup = { id: string; name: string; memberCount?: number };
export type PasswordAccessState = {
  grants: PasswordGrant[] | null; owner: PasswordPerson | null; canManage: boolean; loading: boolean; error: string; status: string; working: boolean;
  query: string; searching: boolean; results: PasswordAccessCandidate[] | null; groups: PasswordAccessGroup[] | null; groupId: string; newRole: PasswordGrantRole; leaveConfirm: boolean;
};
export const emptyPasswordAccessState = (newRole: PasswordGrantRole = 'viewer'): PasswordAccessState => ({
  grants: null, owner: null, canManage: false, loading: false, error: '', status: '', working: false, query: '', searching: false, results: null, groups: null, groupId: '', newRole, leaveConfirm: false
});
const personDisplay = (value: { name?: string; username?: string; avatar?: string }, detail?: string) => {
  const name = value.name?.trim() || (value.username ? `@${value.username}` : 'Thingtime member');
  return { name, detail: detail ?? (value.username ? `@${value.username}` : ''), avatar: value.avatar || '', initial: ([...name.replace(/^@/, '')][0] || '?').toUpperCase() };
};
/** The viewer's own direct grant: the only one a non-manager may revoke. */
export const ownPasswordGrant = (grants: PasswordGrant[] | null, viewerId: string) => grants?.find(grant => grant.principal.type === 'user' && grant.principal.id === viewerId) || null;

/** Role gating mirrors the API: only `canManage` callers see role selects,
 * Remove and the add controls; a non-owner may always leave their own grant. */
export function passwordAccessDisplay(state: PasswordAccessState, input: { viewerId: string; subject: 'vault' | 'entry'; subjectName: string }) {
  const loaded = state.grants !== null, grants = state.grants || [], canManage = loaded && state.canManage;
  const own = ownPasswordGrant(state.grants, input.viewerId), viewerIsOwner = state.owner?.id === input.viewerId;
  const taken = new Set(grants.map(grant => `${grant.principal.type}:${grant.principal.id}`));
  const groups = (state.groups || []).filter(group => !taken.has(`group:${group.id}`));
  const results = (state.results || []).filter(user => user.id !== input.viewerId && user.id !== state.owner?.id && !taken.has(`user:${user.id}`));
  return { loaded, loading: state.loading, error: state.error, canRetry: Boolean(state.error && !loaded && !state.loading), status: state.status, busy: state.working,
    hasOwner: loaded && !!state.owner, owner: state.owner ? personDisplay(state.owner, state.owner.id === input.viewerId ? 'You' : undefined) : personDisplay({}),
    grants: grants.map(grant => {
      const self = grant.principal.type === 'user' && grant.principal.id === input.viewerId, group = grant.principal.type === 'group';
      return { id: grant.id, role: grant.role, roleLabel: PASSWORD_ROLE_LABELS[grant.role], self, group,
        ...personDisplay(grant.principal, group ? `Group${grant.principal.memberCount === undefined ? '' : ` · ${count(grant.principal.memberCount, 'member')}`}` : self ? 'You'
        : grant.pending ? `${grant.principal.username ? `@${grant.principal.username} · ` : ''}Invited, not accepted yet` : undefined),
        ...(group ? { initial: '👥' } : {}),
        // Changing or removing your own access goes through Leave, never a stray click.
        editable: canManage && !self, removable: canManage && !self };
    }),
    empty: loaded && !grants.length, emptyLabel: input.subject === 'vault' ? 'Not shared with anyone yet.' : 'Not shared individually with anyone yet.',
    canManage, query: state.query, searching: state.searching, results: results.map(user => ({ id: user.id, ...personDisplay(user) })),
    noResults: canManage && !state.searching && state.results !== null && state.query.trim().length >= 2 && !results.length,
    groups: groups.map(group => ({ id: group.id, label: `${group.name}${group.memberCount === undefined ? '' : ` (${count(group.memberCount, 'member')})`}` })),
    hasGroups: canManage && groups.length > 0, noGroups: canManage && state.groups !== null && !groups.length,
    groupId: groups.some(group => group.id === state.groupId) ? state.groupId : '', cannotAddGroup: state.working || !groups.some(group => group.id === state.groupId),
    newRole: state.newRole, newRoleHelp: PASSWORD_ROLE_DESCRIPTIONS[state.newRole],
    canLeave: loaded && !!own && !viewerIsOwner, leaveViaGroup: loaded && !own && !viewerIsOwner && !canManage, leaveConfirm: state.leaveConfirm,
    leaveQuestion: input.subject === 'vault' ? `Leave “${input.subjectName}”? You lose access to every item in it straight away.` : 'Remove your access to this item? It disappears from your password manager straight away.',
    leaveConfirmLabel: input.subject === 'vault' ? 'Leave vault' : 'Remove my access' };
}

export type PasswordEntryPlacement = { vaultId: string | null; role?: PasswordVaultRole; ownerId?: string; shared?: boolean };
/** Missing role or owner means a pre-1.11 personal record: the caller's own item. */
export const passwordEntryRole = (placement: PasswordEntryPlacement | null | undefined, vaults: PasswordVault[]): PasswordVaultRole =>
  placement?.role || vaults.find(vault => vault.id === placement?.vaultId)?.role || 'owner';
export const passwordEntryReadOnly = (placement: PasswordEntryPlacement | null | undefined, vaults: PasswordVault[]) => !canEditPasswordItems(passwordEntryRole(placement, vaults));
/** Vaults the caller may add items to: the only valid homes for a new or moved item. */
export const editablePasswordVaults = (vaults: PasswordVault[]) => vaults.filter(vault => canEditPasswordItems(vault.role));

export function passwordEntryVaultDisplay(input: { placement: PasswordEntryPlacement; saved: boolean; vaults: PasswordVault[]; viewerId: string; target: string; busy: boolean; moving: boolean; error: string }) {
  const { placement, vaults, viewerId } = input;
  const vault = vaults.find(value => value.id === placement.vaultId), role = passwordEntryRole(placement, vaults);
  const mine = (placement.ownerId ?? viewerId) === viewerId, readOnly = !canEditPasswordItems(role);
  const personal = { id: 'personal', label: `${BUILT_IN_SCOPES.personal.icon} ${BUILT_IN_SCOPES.personal.name}` };
  const homes = editablePasswordVaults(vaults).map(value => ({ id: value.id, label: `${value.icon} ${value.name}` }));
  // An item returns to Personal only for its storage owner; the API refuses anyone else.
  const destinations = input.saved ? [...(placement.vaultId && mine ? [personal] : []), ...homes.filter(value => value.id !== placement.vaultId)] : [personal, ...homes];
  const canMove = input.saved && !readOnly && (placement.vaultId ? true : mine) && destinations.length > 0;
  const canShare = input.saved && (placement.vaultId ? canManagePasswordAccess(role) : mine);
  const target = input.saved ? (destinations.some(value => value.id === input.target) ? input.target : '') : placement.vaultId || 'personal';
  return { saved: input.saved, readOnly, busy: input.busy, moving: input.moving, error: input.error,
    name: vault ? vault.name : placement.vaultId ? 'Shared vault' : mine ? BUILT_IN_SCOPES.personal.name : BUILT_IN_SCOPES.shared.name,
    icon: vault ? vault.icon : placement.vaultId ? '🔐' : mine ? BUILT_IN_SCOPES.personal.icon : BUILT_IN_SCOPES.shared.icon, tint: passwordVaultTint(vault?.color),
    sharedLabel: placement.shared ? (mine ? 'Shared individually' : 'Shared with you') : !mine && !placement.vaultId ? 'Shared with you' : '',
    canChoose: !input.saved && homes.length > 0, destinations, target, canMove, cannotMove: input.busy || !canMove || !target, canShare,
    sharingHint: canShare ? (placement.shared ? 'Shared individually' : placement.vaultId ? 'Share outside this vault' : 'Only you') : 'See who has access',
    sharingHelp: placement.vaultId
      ? `Everyone in ${vault ? `“${vault.name}”` : 'this vault'} can already open this item.${canShare ? ' Add someone here to share just this item with them.' : ' These people also have this single item.'}`
      : canShare ? 'Share this one item without moving it into a vault. They see it under “Shared with me”.' : 'These people can open this single item.' };
}
