// The `shell.fields` and `shell.nested` template scopes: what a viewer's own
// field rows (schemas/thingtimeApp/fieldRowsComponents.ts) may read. Only the
// editor that draws them fills these (Thingtime/ThingFields.tsx, ThingNested.tsx).
//
// Neither ever holds a saved value: a template gets a field's name, type and
// which controls apply, and the app draws the value in a slot. Keep it so when
// adding a field here; Thingtime/fieldRowsScope.test.ts checks it.

export type ShellFieldRow = {
	id: string;
	label: string;
	// The label, or the type's name while the label is empty.
	name: string;
	type: string;
	typeLabel: string;
	section: string;
	// A hairline above: every row of a section but the first.
	divided: boolean;
	selected: boolean;
	// It has a show/hide button; `revealLabel` is that button's spoken name.
	secret: boolean;
	revealed: boolean;
	revealLabel: string;
	// Reading: its web address can be opened, and what its copy button just said.
	link: boolean;
	copied: string;
	// "Added 22 Dec 2026, 10:00 am", on a scanned verification code.
	added: string;
	// Editing: the label of the button that switches a structured value's editor.
	json: string;
};

export type ShellFieldsScope = {
	reading: boolean;
	editing: boolean;
	disabled: boolean;
	copyable: boolean;
	// The schema's kind, e.g. "password-entry".
	schema: string;
	empty: boolean;
	has: Record<'heading' | 'leading' | 'title' | 'chips' | 'types' | 'details', boolean>;
	// titled: editing, its title can be changed. apart: reading, an untitled section after another. filled: it has rows.
	sections: { id: string; title: string; name: string; titled: boolean; apart: boolean; filled: boolean; rows: ShellFieldRow[] }[];
	// The schema's top-level choices, switches and tags.
	details: { id: string; label: string; type: string }[];
};

export const DEFAULT_SHELL_FIELDS: ShellFieldsScope = Object.freeze({
	reading: false,
	editing: false,
	disabled: false,
	copyable: true,
	schema: '',
	empty: false,
	has: { heading: false, leading: false, title: false, chips: false, types: false, details: false },
	sections: [],
	details: []
}) as ShellFieldsScope;

export type ShellNestedRow = {
	// The row's address as JSON, e.g. ["render","tag"].
	id: string;
	// A field, the button that adds one, the "No fields yet." line, or (flush) the trail above a nested block.
	kind: 'field' | 'add' | 'none' | 'trail';
	// The field's name ("Item 2" in a list), the add button's label or the line itself.
	name: string;
	// "render \u203a props \u203a role".
	path: string;
	// text, number, boolean, thing, list or empty.
	type: string;
	typeLabel: string;
	// What the Thing's schema says about it, '' where it says nothing.
	schemaType: string;
	required: boolean;
	description: string;
	mismatch: string;
	depth: number;
	editing: boolean;
	// It has a parent, so it can be moved, copied and removed; `named`: and renamed.
	child: boolean;
	named: boolean;
	// It holds fields of its own: whether they show, "3 fields", and its button's spoken name.
	group: boolean;
	open: boolean;
	summary: string;
	toggleLabel: string;
	// A hairline above; the first row after a nested block closes.
	divided: boolean;
	after: boolean;
	// One per open parent: a guide line each when inset, a shade each when flush.
	guides: { id: string }[];
	shades: { id: string; first: boolean; last: boolean }[];
};

export type ShellNestedScope = {
	editing: boolean;
	disabled: boolean;
	indent: boolean;
	indentLabel: string;
	// What the whole value is called, e.g. "Thing data".
	label: string;
	// The Thing's schema kind, '' without one.
	schema: string;
	// The last row sits in a nested block, which keeps its gap below.
	closing: boolean;
	has: Record<'toolbar' | 'nested' | 'rootType', boolean>;
	rows: ShellNestedRow[];
};

export const DEFAULT_SHELL_NESTED: ShellNestedScope = Object.freeze({
	editing: false,
	disabled: false,
	indent: true,
	indentLabel: 'on',
	label: '',
	schema: '',
	closing: false,
	has: { toolbar: false, nested: false, rootType: false },
	rows: []
}) as ShellNestedScope;

const field = (id: string, label: string, type: string, typeLabel: string, extra: Partial<ShellFieldRow> = {}): ShellFieldRow => ({
	id, label, name: label, type, typeLabel, section: '', divided: false, selected: false, secret: false, revealed: false, revealLabel: '', link: false, copied: '', added: '', json: '', ...extra
});

// What the Builder canvas shows while the page is being edited: reading and
// editing at once, with one of each kind of row.
export const EXAMPLE_SHELL_FIELDS: ShellFieldsScope = Object.freeze({
	reading: true,
	editing: true,
	disabled: false,
	copyable: true,
	schema: 'password-entry',
	empty: false,
	has: { heading: true, leading: true, title: true, chips: true, types: true, details: true },
	sections: [
		{
			id: '0', title: '', name: 'Fields', titled: false, apart: false, filled: true,
			rows: [
				field('username', 'username', 'text', 'Text', { copied: 'Copied' }),
				field('password', 'password', 'password', 'Password', { divided: true, secret: true, revealLabel: 'Show password' }),
				field('website', 'website', 'url', 'URL', { divided: true, link: true }),
				field('code', 'one-time code', 'totp', 'One-Time Password', { divided: true, added: 'Added 22 Dec 2026, 10:00 am' })
			]
		},
		{ id: '1', title: 'Recovery', name: 'Recovery', titled: true, apart: false, filled: true, rows: [field('address', 'address', 'address', 'Address', { section: 'Recovery', json: 'Edit JSON' })] }
	],
	details: [{ id: 'passwordType', label: 'Type', type: 'enum' }, { id: 'favorite', label: 'Favourite', type: 'boolean' }]
}) as ShellFieldsScope;

const nested = (path: string[], type: string, typeLabel: string, extra: Partial<ShellNestedRow> = {}): ShellNestedRow => ({
	id: JSON.stringify(path), kind: 'field', name: path[path.length - 1], path: path.join(' \u203a '), type, typeLabel, schemaType: '', required: false, description: '', mismatch: '', depth: path.length - 1,
	editing: true, child: true, named: true, group: false, open: false, summary: '', toggleLabel: '', divided: false, after: false, guides: path.slice(1).map((_, at) => ({ id: String(at) })), shades: [], ...extra
});
const holder = { group: true, open: true, summary: '1 field', toggleLabel: 'Collapse render' };

export const EXAMPLE_SHELL_NESTED: ShellNestedScope = Object.freeze({
	editing: true,
	disabled: false,
	indent: true,
	indentLabel: 'on',
	label: 'Thing data',
	schema: 'component',
	closing: false,
	has: { toolbar: true, nested: true, rootType: true },
	rows: [
		nested(['name'], 'text', 'Text', { schemaType: 'string', required: true, description: 'What the schema says about this field.' }),
		nested(['columns'], 'text', 'Text', { divided: true, schemaType: 'number', mismatch: 'The schema expects number here.' }),
		nested(['render'], 'thing', 'Thing', { ...holder, divided: true }),
		nested(['render', 'tag'], 'text', 'Text'),
		{ ...nested(['render', 'add'], '', ''), id: '["render"]+', kind: 'add', name: 'add field', divided: true, editing: true },
		// Reading rows, and the lines a flush or empty Thing shows.
		nested(['title'], 'text', 'Text', { editing: false, divided: true, after: true }),
		nested(['args'], 'list', 'List', { ...holder, summary: '2 items', editing: false, divided: true }),
		{ ...nested(['args', 'trail'], '', ''), id: '["args"]>', kind: 'trail', path: 'args' },
		{ ...nested(['args', 'none'], '', ''), id: '["args"]-', kind: 'none', name: 'No items yet.' }
	]
}) as ShellNestedScope;
