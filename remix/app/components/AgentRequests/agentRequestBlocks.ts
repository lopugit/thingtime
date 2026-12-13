import type { WebpageBlock } from '../Builder/webpageBlocks';

// The agent-requests page and its approval popup, authored as ordinary Builder
// blocks: every heading, line, button, preset row, token option, selected
// thing and search result is its own selectable, editable block (Edit layout).
// The React adapter (AgentRequests.tsx) supplies display state under `agent`
// and handles the named transient operations; no credential ever enters scope.

const el = (id: string, tag: string, text = '', props: Record<string, unknown> = {}, children?: WebpageBlock[], css?: Record<string, string>): WebpageBlock =>
	({ id, type: 'element', tag, text, props, ...(children ? { children } : {}), ...(css ? { css } : {}) }) as WebpageBlock;
const action = (operation: string, inputs: Record<string, unknown> = {}) => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...inputs } });
const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'condition', condition: { arg }, children });
const repeat = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock => ({ id, type: 'collection', props: { itemsPath, size: 'all', transparent: true }, children });

const muted = 'var(--tt-text, #5a5a66)';
const lineCss = { margin: '0', 'font-size': '13px', 'line-height': '1.55', color: muted, 'overflow-wrap': 'anywhere', 'min-width': '0' };
const rowCss = { display: 'flex', 'flex-wrap': 'wrap', gap: '8px', 'align-items': 'center', 'min-width': '0' };
const stackCss = { display: 'grid', gap: '12px', 'min-width': '0' };
const controlCss = { 'min-height': '44px', padding: '8px 12px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': 'var(--tt-radius-sm, 9px)', background: 'var(--tt-card, #fff)', color: 'inherit', font: 'inherit', 'max-width': '100%', 'min-width': '0', 'box-sizing': 'border-box' };
const line = (id: string, text: string, props: Record<string, unknown> = {}) => el(id, 'p', text, props, undefined, lineCss);
const button = (id: string, label: string, operation: string, inputs: Record<string, unknown> = {}, primary = false, disabled: string | null = '{agent.busy}') =>
	el(id, 'button', label, { type: 'button', ...(disabled ? { disabled } : {}), ...action(operation, inputs) }, undefined, {
		...controlCss, cursor: 'pointer', 'font-size': '13px', 'font-weight': '600', 'white-space': 'normal', 'overflow-wrap': 'anywhere',
		...(primary ? { background: 'var(--tt-ink, #16161a)', color: 'var(--tt-card, #fff)', 'border-color': 'transparent' } : {})
	});
const progress = (id: string, arg: string, label: string) => when(id, arg, [
	el(`${id}-indicator`, 'progress', '', { 'aria-label': label }, undefined, { width: '72px', height: '4px', 'accent-color': 'var(--tt-accent, #805ad5)' })
]);
const details = (id: string, summary: string, children: WebpageBlock[]) => el(id, 'details', '', {}, [
	el(`${id}-summary`, 'summary', summary, {}, undefined, { cursor: 'pointer', 'font-weight': '600', 'font-size': '14px', 'min-height': '32px' }),
	el(`${id}-body`, 'div', '', {}, children, { ...stackCss, 'padding-top': '8px' })
], { border: '1px solid var(--tt-border, #ececef)', 'border-radius': 'var(--tt-radius, 12px)', padding: '10px 14px', 'min-width': '0' });
const selectField = (id: string, caption: string, value: string, operation: string, options: WebpageBlock[]) => el(`${id}-field`, 'label', '', {}, [
	el(`${id}-caption`, 'span', caption, {}, undefined, { 'font-size': '13px', 'font-weight': '600' }),
	el(id, 'select', '', { name: id, 'aria-label': caption, value, disabled: '{agent.busy}', ...action(operation) }, options, { ...controlCss, width: '100%' })
], { display: 'grid', gap: '6px', 'min-width': '0' });
const option = (id: string, label: string, value: string) => el(id, 'option', label, { value });
const tickCss = { width: '20px', height: '20px', margin: '2px 0 0', 'accent-color': 'var(--tt-accent, #805ad5)', 'flex-shrink': '0' };
const tickRowCss = { display: 'flex', gap: '10px', 'align-items': 'flex-start', padding: '10px', border: '1px solid var(--tt-border, #ececef)', 'border-radius': '10px', cursor: 'pointer', 'min-height': '44px', 'min-width': '0' };
// Inline tick rows (audience, fences): box beside its label at every width.
const inlineTickRowCss = { display: 'flex', 'flex-wrap': 'nowrap', gap: '10px', 'align-items': 'flex-start', 'min-height': '44px', 'min-width': '0', padding: '10px 0', cursor: 'pointer' };
const inlineTickTextCss = { flex: '1 1 auto', 'min-width': '0', 'font-size': '13px', 'line-height': '20px', 'overflow-wrap': 'anywhere' };
const tickTitleCss = { display: 'block', 'font-weight': '600', 'font-size': '14px', 'overflow-wrap': 'anywhere' };
const tickDescriptionCss = { display: 'block', 'font-size': '12px', color: muted, 'line-height': '1.5', 'overflow-wrap': 'anywhere' };

// 2: every rule, permission and audience is an independent tick box.
export const AGENT_REQUESTS_TEMPLATE_VERSION = '2';

export const agentRequestBlocks: WebpageBlock[] = [el('agent-requests-root', 'section', '', { 'aria-label': 'Agent requests', 'aria-busy': '{agent.busy}', 'data-tt-agent-requests-version': AGENT_REQUESTS_TEMPLATE_VERSION }, [
	el('agent-requests-header', 'div', '', {}, [
		el('agent-requests-heading', 'h1', 'Agent requests', {}, undefined, { margin: '0', 'font-size': '22px', 'font-weight': '650' }),
		progress('agent-requests-loading', 'agent.loading', 'Loading agent requests')
	], rowCss),
	line('agent-requests-intro', 'Agents that can only open links ask for access here. Nothing is shared until you approve, and you choose exactly what each token may do.'),
	when('agent-requests-signed-out', 'agent.signedOut', [
		line('agent-requests-signed-out-text', 'Sign in to answer agent requests.'),
		button('agent-requests-sign-in', 'Sign in', 'agent.sign-in', {}, true, null)
	]),
	when('agent-requests-error', 'agent.hasError', [line('agent-requests-error-text', '{agent.error}', { role: 'alert' })]),
	when('agent-requests-notice', 'agent.hasNotice', [line('agent-requests-notice-text', '{agent.notice}', { role: 'status' })]),
	when('agent-requests-retry-visible', 'agent.canRetry', [button('agent-requests-retry', 'Retry', 'agent.reload')]),
	when('agent-requests-empty', 'agent.empty', [line('agent-requests-empty-text', 'No agent requests right now. When an agent asks, you get a notification on every device.')]),
	repeat('agent-requests-rows', 'agent.rows', [el('agent-request-card', 'article', '', { 'aria-label': 'Request from {item.title}' }, [
		el('agent-request-card-header', 'div', '', {}, [
			el('agent-request-emoji', 'span', '🤖', { 'aria-hidden': true }),
			el('agent-request-title', 'h2', '{item.title}', {}, undefined, { margin: '0', 'font-size': '16px', 'font-weight': '600', 'overflow-wrap': 'anywhere', 'min-width': '0' }),
			el('agent-request-status', 'span', '{item.statusLabel}', {}, undefined, { 'font-size': '12px', padding: '2px 8px', 'border-radius': '999px', border: '1px solid var(--tt-border, #ddd)' })
		], rowCss),
		when('agent-request-reason-visible', 'item.reason', [line('agent-request-reason', '“{item.reason}”', {})]),
		line('agent-request-meta', '{item.meta}'),
		when('agent-request-ask-visible', 'item.askLabel', [line('agent-request-ask', 'Asked for: {item.askLabel}')]),
		when('agent-request-grant-visible', 'item.grantLabel', [line('agent-request-grant', '{item.grantLabel}')]),
		when('agent-request-actions-visible', 'item.pending', [el('agent-request-actions', 'div', '', {}, [
			button('agent-request-review', 'Review & approve', 'agent.open', { id: '{item.id}' }, true),
			button('agent-request-deny', 'Deny', 'agent.deny', { id: '{item.id}' })
		], rowCss)])
	], { ...stackCss, gap: '8px', padding: '16px', border: '1px solid var(--tt-border, #ececef)', 'border-radius': 'var(--tt-radius-lg, 16px)', background: 'var(--tt-card, #fff)' })]),
	details('agent-requests-how', 'How agents ask', [
		line('agent-requests-how-text', 'An agent opens one link — no headers, no POST:'),
		el('agent-requests-how-url', 'code', '{agent.exampleUrl}', {}, undefined, { display: 'block', 'font-size': '12px', padding: '8px', 'border-radius': '8px', background: 'var(--tt-surface, #f6f6f8)', 'overflow-wrap': 'anywhere', 'white-space': 'pre-wrap' }),
		line('agent-requests-how-poll', 'It then opens the statusUrl from the reply until you decide. Approved tokens work with every API endpoint as a GET link: /api/v1/<endpoint>-get?payload={"token":"…"}.'),
		line('agent-requests-how-revoke', 'Revoke any token at any time in Settings → Token minter.')
	]),
	el('agent-request-dialog', 'dialog', '', { 'aria-label': 'Approve or deny agent request', ...action('agent.close', { open: '{agent.dialogOpen}' }) }, [
		el('agent-request-form', 'fieldset', '', {}, [
			el('agent-request-dialog-title', 'legend', '{agent.dialog.title}', {}, undefined, { 'font-size': '17px', 'font-weight': '650', padding: '0', 'margin-bottom': '4px', 'overflow-wrap': 'anywhere' }),
			when('agent-request-dialog-reason-visible', 'agent.dialog.reason', [line('agent-request-dialog-reason', '“{agent.dialog.reason}”')]),
			line('agent-request-dialog-meta', '{agent.dialog.meta}'),
			line('agent-request-dialog-choose', 'Choose what this agent may do — tick as many as it needs'),
			repeat('agent-request-presets', 'agent.presets', [el('agent-request-preset', 'label', '', {}, [
				el('agent-request-preset-input', 'input', '', { type: 'checkbox', name: 'agent-request-rule', value: '{item.id}', checked: '{item.selected}', disabled: '{item.locked}', 'aria-label': '{item.title}', ...action('agent.preset', { id: '{item.id}' }) }, undefined, tickCss),
				el('agent-request-preset-text', 'span', '', {}, [
					el('agent-request-preset-title', 'span', '{item.emoji} {item.title}', {}, undefined, tickTitleCss),
					el('agent-request-preset-description', 'span', '{item.description}', {}, undefined, tickDescriptionCss),
					when('agent-request-preset-included-visible', 'item.includedBy', [el('agent-request-preset-included', 'span', '{item.includedBy}', {}, undefined, { ...tickDescriptionCss, 'font-style': 'italic' })])
				], { 'min-width': '0' })
			], tickRowCss)]),
			el('agent-request-existing', 'label', '', {}, [
				el('agent-request-existing-input', 'input', '', { type: 'checkbox', name: 'agent-request-existing', value: 'existing', checked: '{agent.isExisting}', 'aria-label': 'Use an existing token', ...action('agent.existing') }, undefined, tickCss),
				el('agent-request-existing-text', 'span', '', {}, [
					el('agent-request-existing-title', 'span', '🔑 Use an existing token', {}, undefined, tickTitleCss),
					el('agent-request-existing-description', 'span', 'Hand over a token you already minted instead of a new one. Its rules stay as they are and its GET links are turned on.', {}, undefined, tickDescriptionCss)
				], { 'min-width': '0' })
			], tickRowCss),
			when('agent-request-permissions-visible', 'agent.isNew', [details('agent-request-permissions', 'Permissions · {agent.scopeSummary}', [
				line('agent-request-permissions-intro', 'Every permission a token can hold. Rules above tick these for you; tick or untick any of them.'),
				el('agent-request-permissions-actions', 'div', '', {}, [
					button('agent-request-permissions-all', 'Tick all', 'agent.scopes-all'),
					button('agent-request-permissions-none', 'Untick all', 'agent.scopes-none')
				], rowCss),
				repeat('agent-request-scopes', 'agent.scopes', [el('agent-request-scope', 'label', '', {}, [
					el('agent-request-scope-input', 'input', '', { type: 'checkbox', name: 'agent-request-scope', value: '{item.id}', checked: '{item.selected}', disabled: '{agent.busy}', 'aria-label': '{item.title}', ...action('agent.scope', { id: '{item.id}' }) }, undefined, tickCss),
					el('agent-request-scope-text', 'span', '', {}, [
						el('agent-request-scope-title', 'span', '{item.emoji} {item.title}', {}, undefined, { ...tickTitleCss, 'font-size': '13px' }),
						el('agent-request-scope-description', 'span', '{item.description}', {}, undefined, tickDescriptionCss)
					], { 'min-width': '0' })
				], { ...tickRowCss, padding: '8px' })])
			])]),
			when('agent-request-capability-note-visible', 'agent.capabilityNote', [line('agent-request-capability-note', '⚠️ {agent.capabilityNote}', { role: 'note' })]),
			when('agent-request-existing-visible', 'agent.isExisting', [
				progress('agent-request-tokens-loading', 'agent.tokensLoading', 'Loading your tokens'),
				when('agent-request-tokens-available', 'agent.hasTokens', [selectField('agent-request-token', 'Token', '{agent.tokenId}', 'agent.token', [
					option('agent-request-token-placeholder', 'Choose a token', ''),
					repeat('agent-request-token-options', 'agent.tokens', [option('agent-request-token-option', '{item.label}', '{item.id}')])
				])]),
				when('agent-request-no-tokens', 'agent.noTokens', [line('agent-request-no-tokens-text', 'You have no active tokens yet — pick one of the rules above instead.')])
			]),
			when('agent-request-things-visible', 'agent.showThings', [el('agent-request-things', 'div', '', {}, [
				el('agent-request-things-heading', 'span', '{agent.thingsHeading}', {}, undefined, { 'font-weight': '600', 'font-size': '14px' }),
				repeat('agent-request-selected-things', 'agent.selectedThings', [el('agent-request-selected-thing', 'div', '', {}, [
					el('agent-request-selected-thing-title', 'span', '{item.icon} {item.title}', {}, undefined, { flex: '1', 'min-width': '0', 'overflow-wrap': 'anywhere', 'font-size': '13px' }),
					button('agent-request-selected-thing-remove', 'Remove', 'agent.thing-remove', { id: '{item.id}' })
				], rowCss)]),
				when('agent-request-no-things', 'agent.noSelectedThings', [line('agent-request-no-things-text', 'No things selected yet.')]),
				el('agent-request-thing-search-field', 'label', '', {}, [
					el('agent-request-thing-search-caption', 'span', 'Search your things', {}, undefined, { 'font-size': '13px' }),
					el('agent-request-thing-search', 'input', '', { type: 'search', name: 'agent-request-thing-search', 'aria-label': 'Search your things', value: '{agent.query}', autoComplete: 'off', ...action('agent.search') }, undefined, { ...controlCss, width: '100%' })
				], { display: 'grid', gap: '6px', 'min-width': '0' }),
				when('agent-request-search-status-visible', 'agent.searchMessage', [line('agent-request-search-status', '{agent.searchMessage}', { role: 'status' })]),
				repeat('agent-request-results', 'agent.results', [button('agent-request-result', '+ {item.icon} {item.title}', 'agent.thing-add', { id: '{item.id}' })])
			], { ...stackCss, gap: '8px', padding: '10px', border: '1px dashed var(--tt-border, #ddd)', 'border-radius': '10px' })]),
			when('agent-request-customise-visible', 'agent.isNew', [details('agent-request-customise', 'Customise', [
				selectField('agent-request-expiry', 'Expires', '{agent.expiry}', 'agent.expiry', [
					repeat('agent-request-expiry-options', 'agent.expiryOptions', [option('agent-request-expiry-option', '{item.label}', '{item.value}')])
				]),
				el('agent-request-uses-field', 'label', '', {}, [
					el('agent-request-uses-caption', 'span', 'Maximum uses (empty = unlimited)', {}, undefined, { 'font-size': '13px', 'font-weight': '600' }),
					el('agent-request-uses', 'input', '', { type: 'number', min: '1', step: '1', inputMode: 'numeric', name: 'agent-request-uses', 'aria-label': 'Maximum uses', value: '{agent.maxUses}', placeholder: 'Unlimited', ...action('agent.max-uses') }, undefined, { ...controlCss, width: '100%' })
				], { display: 'grid', gap: '6px', 'min-width': '0' }),
				el('agent-request-audience', 'fieldset', '', {}, [
					el('agent-request-audience-caption', 'legend', 'Audience it may see', {}, undefined, { 'font-size': '13px', 'font-weight': '600', padding: '0' }),
					repeat('agent-request-audiences', 'agent.audiences', [el('agent-request-audience-option', 'label', '', {}, [
						el('agent-request-audience-input', 'input', '', { type: 'checkbox', name: 'agent-request-audience', value: '{item.id}', checked: '{item.selected}', disabled: '{agent.busy}', 'aria-label': '{item.label}', ...action('agent.audience', { id: '{item.id}' }) }, undefined, { ...tickCss, margin: '0' }),
						el('agent-request-audience-text', 'span', '{item.label}', { title: '{item.description}' }, undefined, inlineTickTextCss)
					], inlineTickRowCss)])
				], { border: '0', margin: '0', padding: '0', display: 'grid', gap: '2px', 'min-width': '0' }),
				el('agent-request-write-fence', 'label', '', {}, [
					el('agent-request-write-fence-input', 'input', '', { type: 'checkbox', checked: '{agent.onlyCreatedThings}', 'aria-label': 'Only let it change things it created or was given', ...action('agent.only-created') }, undefined, { ...tickCss, margin: '0' }),
					el('agent-request-write-fence-text', 'span', 'Only let it change things it created or was given', {}, undefined, inlineTickTextCss)
				], inlineTickRowCss),
				el('agent-request-fence', 'label', '', {}, [
					el('agent-request-fence-input', 'input', '', { type: 'checkbox', checked: '{agent.sandboxReads}', 'aria-label': 'Only let it read things it created or was given', ...action('agent.sandbox-reads') }, undefined, { ...tickCss, margin: '0' }),
					el('agent-request-fence-text', 'span', 'Only let it read things it created or was given', {}, undefined, inlineTickTextCss)
				], inlineTickRowCss),
				line('agent-request-get-note', 'Tokens issued to agents always work through GET links, so treat a shared link like the token itself.')
			])]),
			when('agent-request-dialog-error', 'agent.dialogError', [line('agent-request-dialog-error-text', '{agent.dialogError}', { role: 'alert' })]),
			el('agent-request-dialog-actions', 'div', '', {}, [
				button('agent-request-approve', 'Approve', 'agent.approve', {}, true, '{agent.approveDisabled}'),
				button('agent-request-dialog-deny', 'Deny', 'agent.deny', { id: '{agent.dialog.id}' }),
				button('agent-request-cancel', 'Not now', 'agent.close', {}, false, null),
				progress('agent-request-dialog-busy', 'agent.busy', 'Saving your decision')
			], rowCss)
		], { ...stackCss, border: '0', margin: '0', padding: '0', 'min-width': '0' })
	], { width: 'min(520px, calc(100vw - 24px))', 'max-height': 'calc(100dvh - 24px)', 'overflow-y': 'auto', 'box-sizing': 'border-box', margin: 'auto', padding: '20px', border: '1px solid var(--tt-border, #ddd)', 'border-radius': 'var(--tt-radius-lg, 16px)', background: 'var(--tt-surface, #fff)', color: 'var(--tt-ink, #222)' })
], { ...stackCss, gap: '16px' })];

const findBlock = (blocks: WebpageBlock[], id: string): WebpageBlock | null => {
	for (const block of blocks) {
		if (block.id === id) return block;
		const found = block.children ? findBlock(block.children, id) : null;
		if (found) return found;
	}
	return null;
};

const replaceBlock = (blocks: WebpageBlock[], id: string, next: WebpageBlock): WebpageBlock[] => blocks.map(block =>
	block.id === id ? next : block.children ? { ...block, children: replaceBlock(block.children, id, next) } : block);

/** Saved layouts from template 1 hold the radio-button dialog. Swap in the
 * current dialog (its controls and operations changed) and keep every other
 * authored block — page headings, cards and their edits — as it was. */
export const migrateAgentRequestBlocks = (blocks: WebpageBlock[]): WebpageBlock[] => {
	const root = findBlock(blocks, 'agent-requests-root');
	if (root?.props?.['data-tt-agent-requests-version'] === AGENT_REQUESTS_TEMPLATE_VERSION) return blocks;
	const dialog = findBlock(agentRequestBlocks, 'agent-request-dialog')!;
	let next = findBlock(blocks, 'agent-request-dialog') ? replaceBlock(blocks, 'agent-request-dialog', dialog) : blocks;
	if (root) next = replaceBlock(next, 'agent-requests-root', { ...findBlock(next, 'agent-requests-root')!, props: { ...root.props, 'data-tt-agent-requests-version': AGENT_REQUESTS_TEMPLATE_VERSION } });
	if (!findBlock(next, 'agent-request-dialog') && root) {
		const current = findBlock(next, 'agent-requests-root')!;
		next = replaceBlock(next, 'agent-requests-root', { ...current, children: [...(current.children ?? []), dialog] });
	}
	return next;
};
