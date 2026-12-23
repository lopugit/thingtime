// The Thingtime app's field rows, as two plain Component definitions: `fields`
// (the labelled rows of a password entry; Thingtime/ThingFields.tsx) and
// `nested` (a Thing's data, at any depth; Thingtime/ThingNested.tsx).
//
// The built-in rows stay the default. Once a viewer has their own saved copy
// (pageKey `thingtime-fields` or `thingtime-nested`), the editor draws that
// instead. It keeps the model, validation, reveal and masking, undo, copying
// and every permission check; the Component decides what a row looks like.
//
// Every part is an ordinary editable block, and no saved value reaches it:
//   • it reads `shell.fields.*` or `shell.nested.*`: each row's label, name,
//     type, schema type, depth and which controls apply, so one `ttIf` can draw
//     a type, a schema or a single field its own way;
//   • each button sends a shell command (`$ui` op `command`) with the row's id;
//   • values, and every input that holds one, are native slots
//     (`data-user-shell-slot`) keyed by `data-user-shell-key`. A value is never
//     in a template scope or an Action input, revealed or not.
//
// Sizes and colours come from the same QUIET recipes as the built-in rows
// (theme/quiet.ts), so the first copy looks the same.
//
// Keep this module free of heavy imports: an editor loads it lazily.

import { QUIET, QUIET_STATES, type QuietCss } from '../../theme/quiet';
import { el, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_FIELDS_PAGE_KEY = 'fields';
export const THINGTIME_NESTED_PAGE_KEY = 'nested';

const TEXT = 'var(--tt-text, #5a5a66)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const DANGER = 'var(--tt-danger, #d6455a)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const FOCUS = { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px' };
// Chakra's sm breakpoint (30em).
const SM = 480;

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });
const is = (arg: string, value: string, then: Node | Node[], otherwise?: Node | Node[]): Node => ({ ttIf: { arg, op: 'eq', value, then, ...(otherwise === undefined ? {} : { else: otherwise }) } });
const flag = (arg: string) => ({ ttIf: { arg, then: true, else: false } });
const either = (arg: string, then: string, otherwise: string) => ({ ttIf: { arg, then, else: otherwise } });
const each = (arg: string, node: Node, keyField = 'id'): Node => ({ ttEach: { arg, keyField, node } });

const svg = (size: number, shapes: Node[], className = 'ttfr-icon', strokeWidth = 2): Node =>
	el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className }, shapes);
const line = (d: string): Node => el('path', { d });
const dot = (cx: number, r = 1): Node => el('circle', { cx, cy: 12, r });
const plus = (size = 16, strokeWidth = 2) => svg(size, [line('M5 12h14'), line('M12 5v14')], 'ttfr-icon', strokeWidth);
const down = () => svg(16, [line('m6 9 6 6 6-6')]);
const eye = () => svg(16, [line('M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0'), dot(12, 3)]);
const eyeOff = () =>
	svg(16, [
		line('M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49'),
		line('M14.084 14.158a3 3 0 0 1-4.242-4.242'),
		line('M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143'),
		line('m2 2 20 20')
	]);

/** A native part. Its label shows in the Builder, where the part itself does not draw, so it stays selectable. */
const slot = (name: string, label: string, key?: string): Node =>
	el('div', { className: 'ttfr-part', 'data-user-shell-slot': name, ...(key ? { 'data-user-shell-key': key } : {}) }, [el('span', { className: 'ttfr-placeholder' }, [label])]);

const rule = (selector: string, ...parts: QuietCss[]): Rule => ({ selector, declarations: Object.assign({}, ...parts) });
const ICON_BUTTON = { ...QUIET.buttonPlain, padding: '0', width: '32px', 'min-width': '32px', 'flex-shrink': '0', color: TEXT };

// Both Components share the row vocabulary; each draws with its own copy, so
// changing one never changes the other.
const SHARED_RULES: Rule[] = [
	rule('.ttfr-part', { display: 'contents' }),
	rule('.ttfr-placeholder', { color: MUTED, 'font-size': '13px' }),
	rule('.ttfr-icon', { display: 'block', 'flex-shrink': '0' }),
	rule('.ttfr-divided', QUIET.rowDivider),
	rule('.ttfr-label', { display: 'inline' }, QUIET.fieldLabel),
	rule('.ttfr-hint', QUIET.rowHint),
	rule('.ttfr-danger', { color: DANGER }),

	rule('.ttfr-icon-button', ICON_BUTTON),
	rule('.ttfr-icon-button:hover:not(:disabled)', { background: WASH }),
	rule('.ttfr-menu', { 'justify-content': 'flex-start' }),
	rule('.ttfr-remove', { color: DANGER }),
	rule('.ttfr-plain', QUIET.buttonPlain, { 'font-size': '13px' }),
	rule('.ttfr-plain:hover:not(:disabled)', { background: WASH }),
	rule('.ttfr-add', QUIET.buttonPlain, { width: '100%', 'justify-content': 'space-between', padding: '0 12px', color: QUIET.fieldLabel.color, 'font-weight': '500' }),
	rule('.ttfr-add:hover:not(:disabled)', { background: WASH }),
	rule('.ttfr-add-label', { display: 'flex', 'align-items': 'center', gap: '8px' }),
	rule('.ttfr-icon-button:focus-visible, .ttfr-plain:focus-visible, .ttfr-add:focus-visible', FOCUS),
	rule('.ttfr-icon-button:disabled, .ttfr-plain:disabled, .ttfr-add:disabled', { opacity: '0.5', cursor: 'default' }),

	// Editing: a group is one wash, and the row lights up rather than the input inside it.
	rule('.ttfr-rows', QUIET.fieldRows),
	rule('.ttfr-row', { display: 'flex', 'align-items': 'center', gap: '4px', 'min-width': '0', 'min-height': '48px', padding: '0 4px 0 2px', 'border-radius': 'var(--tt-radius-sm, 8px)' }),
	rule('.ttfr-row:focus-within', { background: CARD, outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '-2px' }),
	rule('.ttfr-copy', { display: 'grid', flex: '1 1 0', 'min-width': '0', padding: '5px 0' })
];

const button = (className: string, label: string, command: string, inputs: Record<string, unknown>, children: Node[], attrs: Record<string, unknown> = {}): Record<string, unknown> =>
	act(el('button', { type: 'button', className, 'aria-label': label, title: label, ...attrs }, children), command, inputs);
const addButton = (page: 'fields' | 'nested', inputs: Record<string, unknown>, children: Node[]): Node =>
	act(el('button', { type: 'button', className: 'ttfr-add', 'aria-haspopup': 'menu', disabled: flag(`shell.${page}.disabled`) }, children), `${page}.add`, inputs);

// ── labelled rows ───────────────────────────────────────────────────────────

const FIELDS_RULES: Rule[] = [
	...SHARED_RULES,
	rule('.ttfr-caps', QUIET.sectionLabel, { 'font-size': '11px', 'font-weight': '700', 'line-height': '16px', 'letter-spacing': '0.05em', 'text-transform': 'uppercase' }),
	rule('.ttfr-read', { display: 'grid', 'min-width': '0' }),
	rule('.ttfr-edit', { display: 'grid', gap: '12px', 'min-width': '0' }),
	rule('.ttfr-head', { display: 'flex', 'align-items': 'center', gap: '12px', 'min-width': '0' }),
	rule('.ttfr-read > .ttfr-head', { 'margin-bottom': '8px' }),
	rule('.ttfr-head-copy', { display: 'grid', gap: '4px', 'min-width': '0' }),
	rule('.ttfr-section', QUIET.section, { gap: '0' }),
	rule('.ttfr-apart', { 'margin-top': '16px' }),
	rule('.ttfr-section-title', { margin: '16px 0 2px' }),
	// Reading: the whole row copies its value.
	rule('.ttfr-read-row', QUIET.row, { padding: '0', gap: '4px' }),
	rule('.ttfr-value', { display: 'grid', flex: '1 1 0', gap: '0', 'min-width': '0', 'min-height': '48px', margin: '0', padding: '5px 0', 'align-content': 'center', position: 'relative', 'box-sizing': 'border-box' }),
	rule('.ttfr-copy-button', { ...QUIET.rowAction, display: 'grid', flex: '1 1 0', width: 'auto', gap: '0', padding: '5px 8px', 'margin-inline': '-8px 0', 'align-content': 'center', position: 'relative' }),
	rule('.ttfr-copy-button:hover:not(:disabled)', { background: WASH }),
	rule('.ttfr-copy-button:focus-visible', FOCUS),
	// Takes no height, so saying "Copied" never moves the row.
	rule('.ttfr-copied', { display: 'flex', height: '0', 'align-items': 'flex-start', 'justify-content': 'flex-end' }),
	rule('.ttfr-copied-chip', QUIET.chip, { position: 'relative', top: '1px' }),
	rule('.ttfr-added', { 'font-weight': '700' }),
	// A field just added from outside, such as a scanned code.
	rule('.ttfr-pick[data-tt-selected="true"]', QUIET_STATES.fieldGroup?.selected || {}, { 'border-radius': 'var(--tt-radius-sm, 8px)' }),
	rule('.ttfr-handle', { cursor: 'grab', 'touch-action': 'none' }),
	rule('.ttfr-row .ttfr-copy', { cursor: 'text' }),
	rule('.ttfr-json', { 'justify-self': 'start', 'margin-left': '-8px' }),
	rule('.ttfr-new-section', { 'justify-self': 'start' }),
	rule('.ttfr-switch', { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px', 'min-width': '0', 'min-height': '48px', padding: '0 12px', cursor: 'pointer' }),
	rule('.ttfr-switch-label', QUIET.fieldValue),
	rule('.ttfr-detail', { display: 'grid', 'min-width': '0', 'min-height': '48px', padding: '5px 12px', 'border-radius': 'var(--tt-radius-sm, 8px)' }),
	rule('.ttfr-detail:focus-within', { background: CARD, outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '-2px' })
];

const heading = (copy: Node[]): Node => when('shell.fields.has.heading', el('div', { className: 'ttfr-head' }, [when('shell.fields.has.leading', slot('fields-leading', 'Icon')), ...copy]));
const reveal = (): Node =>
	when(
		'item.secret',
		button('ttfr-icon-button', '{item.revealLabel}', 'fields.reveal', { id: '{item.id}' }, [when('item.revealed', eyeOff(), eye())], { 'aria-pressed': pressed('item.revealed') })
	);
const addedNote = (): Node => when('item.added', el('span', { className: 'ttfr-hint ttfr-added' }, ['{item.added}']));

const readRow = (): Node => {
	const copy = [el('span', { className: 'ttfr-label' }, ['{item.label}']), slot('fields-value', 'Its value', '{item.id}'), addedNote()];
	return el('div', { className: either('item.divided', 'ttfr-divided', ''), 'data-user-field': '{item.id}' }, [
		el('div', { className: 'ttfr-read-row ttfr-pick', 'data-tt-selected': pressed('item.selected') }, [
			when(
				'shell.fields.copyable',
				button('ttfr-copy-button', 'Copy {item.label}', 'fields.copy', { id: '{item.id}' }, [when('item.copied', el('span', { className: 'ttfr-copied', 'aria-hidden': 'true' }, [el('span', { className: 'ttfr-copied-chip' }, ['{item.copied}'])])), ...copy], { title: 'Copy' }),
				el('div', { className: 'ttfr-value' }, copy)
			),
			when('item.link', slot('fields-open', 'Open', '{item.id}')),
			reveal()
		])
	]);
};

const reading = (): Node =>
	el('div', { className: 'ttfr-read' }, [
		heading([el('div', { className: 'ttfr-head-copy' }, [when('shell.fields.has.title', slot('fields-title', 'The title')), when('shell.fields.has.chips', slot('fields-chips', 'Its choices and tags'))])]),
		each(
			'shell.fields.sections',
			el('section', { className: either('item.apart', 'ttfr-section ttfr-apart', 'ttfr-section'), 'aria-label': '{item.title}' }, [
				when('item.title', el('h4', { className: 'ttfr-caps ttfr-section-title' }, ['{item.title}'])),
				each('item.rows', readRow())
			])
		),
		when('shell.fields.empty', el('p', { className: 'ttfr-hint' }, ['No saved values yet.']))
	]);

const editRow = (): Node =>
	el('div', { className: either('item.divided', 'ttfr-divided', ''), 'data-user-field': '{item.id}' }, [
		el('div', { className: 'ttfr-row ttfr-pick', 'data-tt-selected': pressed('item.selected') }, [
			button('ttfr-icon-button ttfr-menu ttfr-handle', 'Move or change {item.name}', 'fields.menu', { id: '{item.id}' }, [svg(16, [line('M4 5h16'), line('M4 12h16'), line('M4 19h16')])], {
				title: 'Drag to reorder, or open for more',
				'aria-haspopup': 'menu',
				disabled: flag('shell.fields.disabled')
			}),
			el('div', { className: 'ttfr-copy', 'data-user-field-copy': 'true' }, [
				slot('fields-label', '{item.label}', '{item.id}'),
				slot('fields-input', 'Its value', '{item.id}'),
				addedNote(),
				when('item.json', act(el('button', { type: 'button', className: 'ttfr-plain ttfr-json', disabled: flag('shell.fields.disabled') }, ['{item.json}']), 'fields.json', { id: '{item.id}' }))
			]),
			reveal(),
			button('ttfr-icon-button ttfr-remove', 'Remove {item.name}', 'fields.remove', { id: '{item.id}' }, [svg(18, [dot(12, 10), line('M8 12h8')])], { title: 'Remove', disabled: flag('shell.fields.disabled') })
		])
	]);

const editing = (): Node =>
	el('div', { className: 'ttfr-edit' }, [
		heading([when('shell.fields.has.title', slot('fields-title', 'The title'))]),
		each(
			'shell.fields.sections',
			el('section', { className: 'ttfr-rows', 'aria-label': '{item.name}' }, [
				when('item.titled', slot('fields-section', '{item.title}', '{item.id}')),
				{
					...el('div', { className: 'ttfr-list' }, [each('item.rows', editRow())]),
					ttReorder: { action: '$ui', inputs: { op: 'command', name: 'fields.reorder', section: '{item.id}' }, handle: '.ttfr-handle' }
				},
				when('shell.fields.has.types', el('div', { className: either('item.filled', 'ttfr-divided', '') }, [addButton('fields', { section: '{item.id}' }, [el('span', { className: 'ttfr-add-label' }, [plus(), 'add another field']), down()])]))
			])
		),
		when(
			'shell.fields.has.types',
			act(el('button', { type: 'button', className: 'ttfr-plain ttfr-new-section', disabled: flag('shell.fields.disabled') }, [plus(), 'add another section']), 'fields.add-section')
		),
		when(
			'shell.fields.has.details',
			el('section', { className: 'ttfr-rows', 'aria-label': 'Details' }, [
				each(
					'shell.fields.details',
					is(
						'item.type',
						'boolean',
						el('label', { className: 'ttfr-switch' }, [el('span', { className: 'ttfr-switch-label' }, ['{item.label}']), slot('fields-detail', 'Its switch', '{item.id}')]),
						el('label', { className: 'ttfr-detail' }, [el('span', { className: 'ttfr-label' }, ['{item.label}']), slot('fields-detail', 'Its choice', '{item.id}')])
					)
				)
			])
		)
	]);

export const thingtimeFieldsComponent: ShellComponentDef = {
	key: THINGTIME_FIELDS_PAGE_KEY,
	name: 'Field rows',
	description: 'The labelled rows of a password entry, reading and editing: heading, sections, rows and buttons, with each value and input kept in the app.',
	args: [],
	render: el('tt-style', { rules: FIELDS_RULES }, [el('div', { className: 'ttfr-page' }, [when('shell.fields.reading', reading()), when('shell.fields.editing', editing())])])
};

// ── nested rows ─────────────────────────────────────────────────────────────

// A tree shows many rows at once, so its type is small and thin and its controls recede.
const NESTED_VALUE = { ...QUIET.fieldValue, 'font-size': '12px', 'font-weight': '300', 'line-height': '16px' };
const NESTED_RULES: Rule[] = [
	...SHARED_RULES,
	rule('.ttfr-label', { 'font-size': '10px', 'font-weight': '400', 'line-height': '12px', 'letter-spacing': '0.02em', color: TEXT }),
	rule('.ttfr-hint', { 'font-size': '11px', 'font-weight': '300', 'line-height': '16px' }),
	rule('.ttfr-caps', QUIET.sectionLabel, { 'font-size': '11px', 'font-weight': '400', 'line-height': '14px', color: TEXT }),
	rule('.ttfr-plain', { 'font-size': '11px', 'font-weight': '400', 'min-height': '24px', padding: '0 6px', color: TEXT }),
	rule('.ttfr-icon-button', { width: '28px', 'min-width': '28px', 'min-height': '28px' }),
	rule('.ttfr-add', { 'justify-content': 'flex-start', 'font-size': '11px', 'font-weight': '300', 'min-height': '40px', color: TEXT }),
	rule('.ttfr-add-label', { gap: '6px' }),
	// Even air: the same 10px above the name and below the value, 4px between them.
	rule('.ttfr-copy', { gap: '4px', padding: '10px 0' }),
	rule('.ttfr-tree', { display: 'grid', gap: '8px', 'min-width': '0' }),
	rule('.ttfr-toolbar', { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '4px' }),
	rule('.ttfr-toolbar .ttfr-on', { background: WASH }),
	rule('.ttfr-data', { 'min-width': '0' }),
	// One line of the tree: its guides (or depth shades), then the row.
	rule('.ttfr-line', { display: 'flex', 'min-width': '0' }),
	// Flush: the shades and the row share one cell, the row on top.
	rule('.ttfr-flush .ttfr-line', { display: 'grid', 'grid-template-columns': 'minmax(0, 1fr)' }),
	rule('.ttfr-flush .ttfr-shade, .ttfr-flush .ttfr-cell', { 'grid-area': '1 / 1' }),
	rule('.ttfr-cell', { flex: '1 1 0', 'min-width': '0', position: 'relative' }),
	rule('.ttfr-guide', { 'flex-shrink': '0', width: '13px', 'margin-left': '4px', 'box-sizing': 'border-box', 'border-left': '1px solid var(--tt-border, #e4e4e8)' }),
	rule('.ttfr-rows .ttfr-guide', { width: '1px', 'margin-left': '12px' }),
	rule('.ttfr-shade', { margin: '0 -8px', background: 'color-mix(in srgb, var(--tt-ink, #16161a) 4%, transparent)' }),
	rule('.ttfr-rows .ttfr-shade', { margin: '0' }),
	rule('.ttfr-shade-first', { 'border-top-left-radius': 'var(--tt-radius-sm, 8px)', 'border-top-right-radius': 'var(--tt-radius-sm, 8px)' }),
	rule('.ttfr-shade-last', { 'border-bottom-left-radius': 'var(--tt-radius-sm, 8px)', 'border-bottom-right-radius': 'var(--tt-radius-sm, 8px)' }),
	// The first row after a nested block closes.
	rule('.ttfr-after', { 'margin-top': '4px' }),
	rule('.ttfr-flush .ttfr-after', { 'margin-top': '8px' }),
	rule('.ttfr-flush.ttfr-rows .ttfr-after', { 'margin-top': '0' }),
	// Reading, a nested block that ends the list keeps the gap below it.
	rule('.ttfr-closing', { height: '4px' }),
	rule('.ttfr-flush .ttfr-closing', { height: '8px' }),
	rule('.ttfr-trail', { padding: '8px 0 0' }),
	rule('.ttfr-rows .ttfr-trail', { padding: '8px 12px 0' }),
	rule('.ttfr-note', { padding: '8px 0' }),
	rule('.ttfr-leaf', QUIET.row, { display: 'grid', gap: '4px', 'min-height': '52px', padding: '10px 0', 'align-content': 'center' }),
	rule('.ttfr-group', QUIET.disclosure),
	rule('.ttfr-group:hover:not(:disabled)', { background: WASH }),
	rule('.ttfr-group:focus-visible', FOCUS),
	rule('.ttfr-group-copy', QUIET.rowCopy, { gap: '4px' }),
	rule('.ttfr-group-name', NESTED_VALUE, { 'font-weight': '400' }),
	rule('.ttfr-chevron', QUIET.chevron),
	rule('.ttfr-chevron-open', QUIET.chevronOpen),
	rule('.ttfr-rows .ttfr-row', { 'min-height': '52px', padding: '0 4px 0 12px' }),
	// Wider than a phone, a value row keeps the chevron's place so the type pickers line up.
	rule('.ttfr-gap', { display: 'none', width: '28px', 'flex-shrink': '0' }),
	{ ...rule('.ttfr-gap', { display: 'block' }), minWidth: SM }
];

const chevron = (strokeWidth = 2): Node => svg(24, [line('m9 18 6-6-6-6')], 'ttfr-chevron', strokeWidth);
const chevronOpen = (strokeWidth = 2): Node => svg(24, [line('m9 18 6-6-6-6')], 'ttfr-chevron ttfr-chevron-open', strokeWidth);

const readLeaf = (): Node => el('div', { className: 'ttfr-leaf' }, [el('span', { className: 'ttfr-label' }, ['{item.name}']), slot('nested-value', 'Its value', '{item.id}')]);
const readGroup = (): Node =>
	act(
		el('button', { type: 'button', className: 'ttfr-group', 'aria-expanded': pressed('item.open') }, [
			el('span', { className: 'ttfr-group-copy' }, [el('span', { className: 'ttfr-group-name' }, ['{item.name}']), el('span', { className: 'ttfr-hint' }, ['{item.typeLabel}', ' · ', '{item.summary}'])]),
			when('item.open', chevronOpen(), chevron())
		]),
		'nested.toggle',
		{ id: '{item.id}' }
	);
const editNested = (): Node =>
	el('div', { className: 'ttfr-row' }, [
		el('div', { className: 'ttfr-copy' }, [
			when('item.named', slot('nested-name', '{item.name}', '{item.id}'), el('span', { className: 'ttfr-label' }, ['{item.name}'])),
			when('item.group', el('span', { className: 'ttfr-hint' }, ['{item.summary}']), slot('nested-value', 'Its value', '{item.id}')),
			when('item.description', el('span', { className: 'ttfr-hint' }, ['{item.description}'])),
			when('item.mismatch', el('span', { className: 'ttfr-hint ttfr-danger' }, ['{item.mismatch}']))
		]),
		when('item.child', [
			slot('nested-type', '{item.typeLabel}', '{item.id}'),
			button('ttfr-icon-button ttfr-menu', 'More for {item.name}', 'nested.menu', { id: '{item.id}' }, [svg(14, [dot(12), dot(19), dot(5)], 'ttfr-icon', 1.5)], { title: 'Move, copy or remove', 'aria-haspopup': 'menu', disabled: flag('shell.nested.disabled') }),
			when(
				'item.group',
				button('ttfr-icon-button', '{item.toggleLabel}', 'nested.toggle', { id: '{item.id}' }, [when('item.open', chevronOpen(1.5), chevron(1.5))], { 'aria-expanded': pressed('item.open') }),
				el('span', { className: 'ttfr-gap', 'aria-hidden': 'true' })
			)
		])
	]);

const nestedLine = (): Node =>
	el('div', { className: 'ttfr-line', role: 'group', 'aria-label': '{item.path}', 'data-user-field': '{item.id}' }, [
		each('item.guides', el('span', { className: 'ttfr-guide', 'aria-hidden': 'true' })),
		each('item.shades', el('span', { className: { ttIf: { arg: 'item.first', then: 'ttfr-shade ttfr-shade-first', else: either('item.last', 'ttfr-shade ttfr-shade-last', 'ttfr-shade') } }, 'aria-hidden': 'true' })),
		el('div', { className: { ttIf: { arg: 'item.after', then: either('item.divided', 'ttfr-cell ttfr-divided ttfr-after', 'ttfr-cell ttfr-after'), else: either('item.divided', 'ttfr-cell ttfr-divided', 'ttfr-cell') } } }, [
			is('item.kind', 'trail', el('p', { className: 'ttfr-caps ttfr-trail' }, ['{item.path}'])),
			is('item.kind', 'none', el('p', { className: 'ttfr-hint ttfr-note' }, ['{item.name}'])),
			is('item.kind', 'add', addButton('nested', { id: '{item.id}' }, [el('span', { className: 'ttfr-add-label' }, [plus(12, 1.5), '{item.name}'])])),
			is('item.kind', 'field', when('item.editing', editNested(), when('item.group', readGroup(), readLeaf())))
		])
	]);

const listClass = { ttIf: { arg: 'shell.nested.editing', then: either('shell.nested.indent', 'ttfr-data ttfr-rows', 'ttfr-data ttfr-rows ttfr-flush'), else: either('shell.nested.indent', 'ttfr-data', 'ttfr-data ttfr-flush') } };
const tool = (label: Node[], command: string, attrs: Record<string, unknown> = {}): Node => act(el('button', { type: 'button', className: 'ttfr-plain', ...attrs }, label), command);

export const thingtimeNestedComponent: ShellComponentDef = {
	key: THINGTIME_NESTED_PAGE_KEY,
	name: 'Thing data rows',
	description: "A Thing's data as nested rows, reading and editing: the toolbar, each field's name, type and buttons at any depth, with each value and input kept in the app.",
	args: [],
	render: el('tt-style', { rules: NESTED_RULES }, [
		el('div', { className: 'ttfr-tree' }, [
			when(
				'shell.nested.has.toolbar',
				el('div', { className: 'ttfr-toolbar', role: 'toolbar', 'aria-label': 'Field layout' }, [
					when('shell.nested.has.nested', [
						tool(['Indent ', '{shell.nested.indentLabel}'], 'nested.indent', { className: either('shell.nested.indent', 'ttfr-plain ttfr-on', 'ttfr-plain'), 'aria-pressed': pressed('shell.nested.indent'), title: 'Inset nested fields under their parent' }),
						tool(['Expand all'], 'nested.expand'),
						tool(['Collapse all'], 'nested.collapse')
					]),
					when('shell.nested.has.rootType', slot('nested-root-type', 'This value is a …'))
				])
			),
			el('div', { className: listClass, role: 'group', 'aria-label': '{shell.nested.label}' }, [each('shell.nested.rows', nestedLine()), when('shell.nested.closing', el('div', { className: 'ttfr-closing', 'aria-hidden': 'true' }))])
		])
	])
};

/** Both, in the order the app suite installs them. */
export const thingtimeFieldRowsComponents = [thingtimeFieldsComponent, thingtimeNestedComponent];
