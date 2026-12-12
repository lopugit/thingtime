import type { WebpageBlock } from '../Builder/webpageBlocks';

// Settings → Security → Sign-in aliases, as individually editable blocks.
// The stored layout holds only text, styling and binding paths: aliases, the
// account name and every write stay in the SignInAliasesSettings adapter.

const prefix = 'sign-in-aliases-';

const el = (id: string, tag: string, options: {
	text?: string; props?: Record<string, unknown>; css?: Record<string, string>; children?: WebpageBlock[];
} = {}): WebpageBlock => ({ id: prefix + id, type: 'element', tag, ...options });

const when = (id: string, arg: string, children: WebpageBlock[], negate = false): WebpageBlock =>
	({ id: prefix + id, type: 'condition', condition: { arg, ...(negate ? { negate: true } : {}) }, children });

const repeat = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock =>
	({ id: prefix + id, type: 'collection', props: { itemsPath, size: 'all', transparent: true }, children });

const action = (operation: string, inputs: Record<string, string> = {}) => ({
	'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...inputs }
});

const prose = {
	margin: '0', 'font-size': '13px', 'line-height': '1.6',
	color: 'var(--tt-text, #5a5a66)', 'overflow-wrap': 'anywhere'
};
const emphasis = { margin: '0', 'font-size': '14px', 'font-weight': '600', color: 'var(--tt-ink, #16161a)', 'overflow-wrap': 'anywhere' };
const row = { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px', 'min-width': '0' };
const stack = { display: 'flex', 'flex-direction': 'column', gap: '10px', 'min-width': '0' };
const control = {
	'min-height': '40px', padding: '8px 12px', border: '1px solid var(--tt-border, #ececef)',
	'border-radius': 'var(--tt-radius-sm, 9px)', background: 'var(--tt-card, #fff)', color: 'var(--tt-ink, #16161a)', font: 'inherit'
};
const button = (id: string, label: string, operation: string, disabled: string, inputs: Record<string, string> = {}, css: Record<string, string> = {}) =>
	el(id, 'button', {
		text: label,
		props: { type: 'button', disabled, ...action(operation, inputs) },
		css: { ...control, 'font-size': '13px', 'font-weight': '600', cursor: 'pointer', ...css }
	});
const card = { ...stack, gap: '6px', padding: '12px', border: '1px solid var(--tt-border, #ececef)', 'border-radius': 'var(--tt-radius-md, 12px)' };

/** Reusable platform defaults. Saved per-account layouts are private Things. */
export const SIGN_IN_ALIAS_BLOCKS: WebpageBlock[] = [
	el('root', 'div', {
		props: { 'aria-busy': '{aliases.busy}' },
		css: { ...stack, gap: '14px' },
		children: [
			el('intro', 'p', {
				text: 'Add extra sign-in names for this account, like {aliases.example}. An alias signs in with your normal password (and email 2FA), so your password manager can keep a clearly named entry for each Thingtime environment.',
				css: prose
			}),
			el('environment', 'p', {
				text: 'Aliases belong to {aliases.environment}. Production and development keep separate accounts, so add the aliases you want in each.',
				css: prose
			}),
			when('loading', 'aliases.coldLoading', [
				el('progress', 'progress', {
					props: { 'aria-label': 'Loading sign-in aliases' },
					css: { width: '38px', height: '5px', 'accent-color': 'var(--tt-accent, #805ad5)' }
				})
			]),
			when('error-visible', 'aliases.error', [
				el('error-row', 'div', {
					css: row,
					children: [
						el('error', 'p', { text: '{aliases.error}', props: { role: 'alert' }, css: { ...prose, flex: '1 1 14rem' } }),
						button('retry', 'Retry', 'aliases.reload', '{aliases.busy}')
					]
				})
			]),
			when('ready', 'aliases.ready', [
				el('add', 'fieldset', {
					props: { 'aria-label': 'Add a sign-in alias', disabled: '{aliases.busy}' },
					css: { ...stack, gap: '6px', border: '0', margin: '0', padding: '0' },
					children: [
						el('add-label', 'label', { text: 'New alias', props: { htmlFor: 'sign-in-alias-new' }, css: emphasis }),
						el('add-row', 'div', {
							css: { ...row, 'flex-wrap': 'nowrap' },
							children: [
								el('add-prefix', 'span', { text: '{aliases.namePrefix}', props: { 'aria-hidden': 'true' }, css: { ...prose, 'white-space': 'nowrap', 'max-width': '45%', overflow: 'hidden', 'text-overflow': 'ellipsis' } }),
								el('add-input', 'input', {
									props: {
										id: 'sign-in-alias-new', name: 'alias', type: 'text', value: '{aliases.draft}', placeholder: 'e.g. dev',
										autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, enterKeyHint: 'done',
										'aria-describedby': 'sign-in-alias-hint', ...action('aliases.draft')
									},
									css: { ...control, flex: '1 1 6rem', width: '100%', 'min-width': '0' }
								}),
								button('add-button', 'Add', 'aliases.create', '{aliases.addDisabled}', {}, { 'flex-shrink': '0' })
							]
						}),
						el('add-hint', 'p', {
							text: '{aliases.draftHint}',
							props: { id: 'sign-in-alias-hint', 'aria-live': 'polite' },
							css: { ...prose, 'font-size': '12px' }
						})
					]
				}),
				when('empty', 'aliases.empty', [el('empty-note', 'p', { text: 'No aliases yet.', css: prose })]),
				repeat('rows', 'aliases.rows', [
					el('row', 'div', {
						css: card,
						children: [
							el('row-heading', 'div', {
								css: row,
								children: [
									el('row-name', 'strong', { text: '{item.signInName}', css: emphasis }),
									when('row-passkey-badge', 'item.passkeyName', [
										el('row-passkey', 'span', {
											text: 'Names your passkeys',
											css: { ...prose, 'font-size': '12px', padding: '1px 8px', 'border-radius': '999px', background: 'var(--tt-surface-hover, #f5f5f7)' }
										})
									])
								]
							}),
							el('row-usage', 'p', { text: '{item.usage}', css: { ...prose, 'font-size': '12px' } }),
							when('row-actions-visible', 'item.idle', [
								el('row-actions', 'div', {
									css: row,
									children: [
										button('row-rename', 'Rename', 'aliases.rename-ask', '{aliases.busy}', { id: '{item.id}' }),
										when('row-use-visible', 'item.passkeyName', [
											button('row-use', 'Use for passkeys', 'aliases.passkey-name', '{aliases.busy}', { id: '{item.id}' })
										], true),
										button('row-delete', 'Delete', 'aliases.delete-ask', '{aliases.busy}', { id: '{item.id}' })
									]
								})
							]),
							when('row-rename-visible', 'item.renaming', [
								el('row-rename-editor', 'fieldset', {
									props: { 'aria-label': 'Rename {item.signInName}', disabled: '{aliases.busy}' },
									css: { ...stack, gap: '6px', border: '0', margin: '0', padding: '0' },
									children: [
										el('row-rename-label', 'label', {
											text: 'New name for {item.signInName}',
											props: { htmlFor: 'sign-in-alias-rename-{item.id}' },
											css: { ...prose, 'font-weight': '600' }
										}),
										el('row-rename-row', 'div', {
											css: { ...row, 'flex-wrap': 'nowrap' },
											children: [
												el('row-rename-prefix', 'span', {
													text: '{aliases.namePrefix}',
													props: { 'aria-hidden': 'true' },
													css: { ...prose, 'white-space': 'nowrap', 'max-width': '45%', overflow: 'hidden', 'text-overflow': 'ellipsis' }
												}),
												el('row-rename-input', 'input', {
													props: {
														id: 'sign-in-alias-rename-{item.id}', name: 'alias', type: 'text', value: '{item.renameDraft}',
														autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, enterKeyHint: 'done',
														'aria-describedby': 'sign-in-alias-rename-hint-{item.id}', ...action('aliases.rename-draft')
													},
													css: { ...control, flex: '1 1 6rem', width: '100%', 'min-width': '0' }
												})
											]
										}),
										el('row-rename-hint', 'p', {
											text: '{item.renameHint}',
											props: { id: 'sign-in-alias-rename-hint-{item.id}', 'aria-live': 'polite' },
											css: { ...prose, 'font-size': '12px' }
										}),
										el('row-rename-actions', 'div', {
											css: row,
											children: [
												button('row-rename-save', 'Save name', 'aliases.rename', '{item.renameDisabled}', { id: '{item.id}' }),
												button('row-rename-cancel', 'Cancel', 'aliases.rename-cancel', '{aliases.busy}')
											]
										})
									]
								})
							]),
							when('row-confirm-visible', 'item.confirming', [
								el('row-confirm', 'div', {
									props: { role: 'group', 'aria-label': 'Confirm deleting {item.signInName}' },
									css: stack,
									children: [
										el('row-confirm-text', 'p', {
											text: 'Delete {item.signInName}? It stops signing in right away, so password manager entries saved under it will stop working.',
											css: prose
										}),
										el('row-confirm-actions', 'div', {
											css: row,
											children: [
												button('row-confirm-delete', 'Delete alias', 'aliases.delete', '{aliases.busy}', { id: '{item.id}' }, { color: 'var(--tt-danger, #c53030)' }),
												button('row-confirm-cancel', 'Cancel', 'aliases.delete-cancel', '{aliases.busy}')
											]
										})
									]
								})
							])
						]
					})
				]),
				el('passkeys', 'div', {
					css: { ...stack, 'padding-top': '12px', 'border-top': '1px solid var(--tt-border, #ececef)' },
					children: [
						el('passkeys-heading', 'h4', { text: 'Passkey name', css: emphasis }),
						el('passkeys-current', 'p', { text: 'New passkeys on {aliases.environment} are saved as {aliases.passkeyName}.', css: prose }),
						when('passkeys-username-visible', 'aliases.passkeyUsesAlias', [
							el('passkeys-username-row', 'div', {
								css: row,
								children: [button('passkeys-username', 'Use my username instead', 'aliases.passkey-name', '{aliases.busy}', { id: '' })]
							})
						]),
						when('relabel-supported', 'aliases.relabelSupported', [
							el('relabel-row', 'div', {
								css: row,
								children: [button('relabel', 'Rename saved passkeys', 'aliases.relabel', '{aliases.busy}')]
							}),
							el('relabel-hint', 'p', {
								text: 'Asks this browser’s password manager to rename this account’s passkeys for {aliases.environment}. Passkeys saved for other environments are left as they are.',
								css: { ...prose, 'font-size': '12px' }
							})
						]),
						when('relabel-unsupported', 'aliases.relabelSupported', [
							el('relabel-unsupported-note', 'p', {
								text: 'This browser can’t rename passkeys you already saved. New passkeys use the name above; to rename an older one, add a new passkey and delete the old one.',
								css: { ...prose, 'font-size': '12px' }
							})
						], true),
						when('relabel-status-visible', 'aliases.relabelStatus', [
							el('relabel-status', 'p', { text: '{aliases.relabelStatus}', props: { role: 'status' }, css: prose })
						])
					]
				})
			])
		]
	})
];
