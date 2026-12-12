import type { WebpageBlock } from '~/components/Builder/webpageBlocks';

const stack = { display: 'grid', gap: '12px', 'min-width': '0' };
const row = { display: 'flex', gap: '8px', 'align-items': 'center', 'flex-wrap': 'wrap', 'min-width': '0' };
const control = { padding: '7px 10px', border: '1px solid var(--tt-border, #ccc)', 'border-radius': '8px', color: 'inherit', 'background-color': 'var(--tt-surface, transparent)', 'max-width': '100%', font: 'inherit' };
const card = { ...stack, padding: '12px', border: control.border, 'border-radius': '10px' };

const element = (id: string, tag: string, text?: string, props?: Record<string, unknown>, children?: WebpageBlock[], css?: Record<string, string>): WebpageBlock =>
	({ id, type: 'element', tag, ...(text ? { text } : {}), ...(props ? { props } : {}), ...(children ? { children } : {}), ...(css ? { css } : {}) });
const text = (id: string, value: string, tag = 'p') => element(id, tag, value, undefined, undefined, { margin: '0', 'overflow-wrap': 'anywhere' });
const group = (id: string, children: WebpageBlock[], css = stack) => element(id, 'div', undefined, undefined, children, css);
const bind = (operation: string, inputs: Record<string, string> = {}) =>
	({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation, ...inputs } });
const button = (id: string, label: string, operation: string, inputs?: Record<string, string>, disabled = '{proxy.busy}') =>
	element(id, 'button', label, { type: 'button', disabled, ...bind(operation, inputs) }, undefined, control);
const show = (id: string, arg: string, children: WebpageBlock[], negate = false): WebpageBlock =>
	({ id, type: 'condition', condition: { arg, negate }, children });
const repeat = (id: string, itemsPath: string, children: WebpageBlock[]): WebpageBlock =>
	({ id, type: 'collection', props: { itemsPath, size: 'all', transparent: true }, children });
const option = (id: string, label: string, value: string) => element(id, 'option', label, { value });
const field = (id: string, label: string, value: string, operation: string, inputs?: Record<string, string>, choices?: WebpageBlock[]) =>
	element(id, 'label', undefined, undefined, [
		text(id + '-label', label, 'span'),
		element(id + '-value', choices ? 'select' : 'input', undefined,
			{ 'aria-label': label, value, disabled: '{proxy.busy}', ...bind(operation, inputs) }, choices, control)
	], stack);

export const localAIProxyBlocks: WebpageBlock[] = [
	element('local-ai-endpoints', 'details', undefined, undefined, [
		element('local-ai-endpoints-summary', 'summary', 'Local AI endpoints', undefined, undefined, { cursor: 'pointer', 'font-weight': '700' }),
		group('local-ai-content', [
			show('local-ai-start', 'proxy.supported', [
				text('local-ai-description', 'Create OpenAI-compatible endpoints for Codex and apps on this Mac that provide a local OpenAI-compatible API. Use the URL and API key with a local client.'),
				show('local-ai-needs-load', 'proxy.ready', [button('local-ai-load', 'Load local endpoints', 'load')], true),
				show('local-ai-busy', 'proxy.busy', [element('local-ai-busy-status', 'progress', undefined, { 'aria-label': 'Updating local AI endpoints' })]),
				show('local-ai-error', 'proxy.error', [element('local-ai-error-text', 'p', '{proxy.error}', { role: 'alert' })]),
				show('local-ai-loaded', 'proxy.ready', [
					group('local-ai-controls', [
						show('local-ai-active', 'proxy.enabled', [
							button('local-ai-disable', 'Disable endpoints', 'disable'),
							button('local-ai-key', 'Copy API key', 'key'),
							button('local-ai-rotate', 'Replace API key', 'rotate-key')
						]),
						show('local-ai-inactive', 'proxy.enabled', [button('local-ai-enable', 'Enable endpoints', 'enable')], true),
						button('local-ai-import', 'Import Codex profiles', 'legacy'),
						button('local-ai-add-profile', 'New profile', 'new'),
						button('local-ai-refresh', 'Reload saved profiles', 'load')
					], row),
					show('local-ai-notice', 'proxy.notice', [element('local-ai-notice-label', 'p', '{proxy.notice}', { role: 'status' })]),
					field('local-ai-filter', 'Search profiles', '{proxy.filter}', 'filter'),
					repeat('local-ai-profiles', 'proxy.profiles', [group('local-ai-profile-card', [
						text('local-ai-name', '{item.name}', 'strong'),
						text('local-ai-url', '{item.url}', 'code'),
						text('local-ai-waterfall', '{item.summary}'),
						group('local-ai-profile-actions', [
							button('local-ai-edit', 'Edit', 'edit', { index: '{item.index}' }),
							button('local-ai-duplicate', 'Duplicate', 'duplicate', { index: '{item.index}' }),
							show('local-ai-delete-available', 'item.custom', [button('local-ai-remove', 'Remove', 'remove', { index: '{item.index}' })])
						], row)
					], card)]),
					show('local-ai-editing', 'proxy.editing', [group('local-ai-profile-editor', [
						text('local-ai-edit-heading', 'Edit endpoint profile', 'h4'),
						field('local-ai-edit-name', 'Profile name', '{proxy.editor.name}', 'profile-field', { field: 'name' }),
						show('local-ai-id-editable', 'proxy.editor.custom', [field('local-ai-edit-id', 'Endpoint ID', '{proxy.editor.id}', 'profile-field', { field: 'id' })]),
						field('local-ai-edit-target', 'AI runtime', '{proxy.editor.target}', 'profile-field', { field: 'target' }, [
							option('local-ai-target-codex', 'Codex CLI', 'codex'),
							option('local-ai-target-compatible', 'Local OpenAI-compatible app', 'compatible')
						]),
						show('local-ai-target-url', 'proxy.editor.compatible', [
							field('local-ai-edit-upstream', 'Local API base URL', '{proxy.editor.endpoint}', 'profile-field', { field: 'endpoint' }),
							text('local-ai-upstream-help', 'Use an explicit loopback address, port, and /v1 path. The upstream app must accept local requests without an API key.')
						]),
						text('local-ai-waterfall-heading', 'Model order', 'h5'),
						button('local-ai-discover', 'Discover models', 'discover'),
						repeat('local-ai-edit-rows', 'proxy.editor.rows', [group('local-ai-edit-row', [
							field('local-ai-edit-model', 'Model ID', '{item.model}', 'model-field', { index: '{item.index}', field: 'model' }),
							show('local-ai-model-options', 'proxy.hasModels', [
								field('local-ai-choose-model', 'Discovered model', '{item.model}', 'model-field', { index: '{item.index}', field: 'model' }, [
									option('local-ai-model-placeholder', 'Choose a discovered model', ''),
									repeat('local-ai-model-list', 'proxy.models', [option('local-ai-model-option', '{item.label}', '{item.id}')])
								])
							]),
							field('local-ai-effort', 'Reasoning effort', '{item.reasoningEffort}', 'model-field', { index: '{item.index}', field: 'reasoningEffort' }, [
								option('local-ai-effort-default', 'Model default', ''),
								repeat('local-ai-effort-list', 'item.efforts', [option('local-ai-effort-option', '{item.label}', '{item.id}')])
							]),
							field('local-ai-speed', 'Speed', '{item.speedMode}', 'model-field', { index: '{item.index}', field: 'speedMode' }, [
								option('local-ai-speed-normal', 'Normal', 'normal'),
								show('local-ai-speed-available', 'item.canUseFast', [option('local-ai-speed-fast', 'Fast', 'fast')])
							]),
							group('local-ai-row-actions', [
								button('local-ai-model-earlier', 'Move up', 'move', { index: '{item.index}', offset: '-1' }),
								button('local-ai-model-later', 'Move down', 'move', { index: '{item.index}', offset: '1' }),
								button('local-ai-model-remove', 'Remove model', 'remove-model', { index: '{item.index}' })
							], row)
						], card)]),
						group('local-ai-editor-actions', [
							button('local-ai-add-model', 'Add fallback model', 'add-model'),
							button('local-ai-apply-profile', 'Apply profile', 'apply'),
							button('local-ai-cancel-editor', 'Cancel', 'cancel')
						], row)
					], card)]),
					field('local-ai-retention', 'Keep activity for this many days (0 keeps all)', '{proxy.retentionDays}', 'retention'),
					show('local-ai-unsaved', 'proxy.dirty', [button('local-ai-save', 'Save profile changes', 'save'), button('local-ai-discard', 'Discard changes', 'discard')]),
					element('local-ai-activity', 'details', undefined, undefined, [
						element('local-ai-activity-summary', 'summary', 'Activity and usage'),
						group('local-ai-activity-controls', [
							field('local-ai-activity-filter', 'Filter activity', '{proxy.activityFilter}', 'activity-filter'),
							field('local-ai-activity-period', 'Time range', '{proxy.period}', 'activity-period', undefined, [
								option('local-ai-period-all', 'All activity', 'all'), option('local-ai-period-day', 'Past day', 'day'),
								option('local-ai-period-week', 'Past week', 'week'), option('local-ai-period-month', 'Past 30 days', 'month')
							]),
							button('local-ai-view-activity', 'Refresh activity', 'activity'),
							button('local-ai-clear-activity', 'Clear saved activity', 'clear-activity'),
							show('local-ai-previous-page', 'proxy.previousPage', [button('local-ai-back', 'Previous page', 'page', { offset: '-1' })]),
							show('local-ai-next-page', 'proxy.nextPage', [button('local-ai-next', 'Next page', 'page', { offset: '1' })])
						], row),
						show('local-ai-usage-window', 'proxy.usageSummary', [text('local-ai-usage-summary', '{proxy.usageSummary}')]),
						repeat('local-ai-activity-list', 'proxy.activity', [
							element('local-ai-activity-record', 'details', undefined, undefined, [
								element('local-ai-activity-label', 'summary', '{item.summary}'),
								text('local-ai-activity-time', '{item.timing}'),
								text('local-ai-activity-usage', '{item.usage}'),
								repeat('local-ai-attempts', 'item.attempts', [text('local-ai-attempt-status', '{item.summary}')])
							], card)
						])
					], stack)
				])
			]),
			show('local-ai-browser', 'proxy.supported', [text('local-ai-browser-hint', 'Open Thingtime on your Mac and sign in to manage local AI endpoints.')], true)
		])
	], stack)
];
