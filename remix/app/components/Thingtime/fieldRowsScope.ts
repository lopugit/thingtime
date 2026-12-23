// What a viewer's own field rows are told about a Thing: pure functions from the
// editor's state to the `shell.fields` and `shell.nested` template scopes
// (Shell/shellFieldRowsScope.ts). A saved value is never part of either.
import { passwordFieldIsSecret, passwordProperties } from '~/passwords/structuredFields';
import type { ThingtimeSchemaField } from '~/schemas/registry';
import type { ShellFieldRow, ShellFieldsScope, ShellNestedRow, ShellNestedScope } from '../Shell/shellFieldRowsScope';
import { NESTED_TYPES, nestedHintAt, nestedIsContainer, nestedPathKey, nestedSummary, nestedTypeOf, type NestedHint, type NestedPath, type NestedValue } from './nestedValue';
import { THING_FIELD_TYPES, type ThingField, type ThingFieldsShape } from './thingMods';

/** The web address a field opens, or '' when it holds none. */
export const webUrl = (value: string) => { try { const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`); return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : ''; } catch { return ''; } };
export const addedNote = (field: ThingField) => field.addedAt ? `Added ${new Date(field.addedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : '';

/** What a field is, worked out once per row so view, edit and a viewer's own rows agree. */
export function describeField(field: ThingField, revealed: boolean, raw: boolean) {
	const properties = passwordProperties(field);
	const structured = Boolean(properties && !raw);
	const secret = passwordFieldIsSecret(field) || Boolean(properties?.some(property => property.secret)) || Boolean(field.structured && (!properties || raw));
	const masked = secret && !revealed;
	return { properties, structured, secret, masked, multiline: !structured && !masked && Boolean(field.multiline || THING_FIELD_TYPES[field.type]?.multiline) };
}

type FieldsState = {
	groups: readonly { section: string; fields: readonly ThingField[] }[];
	shape: ThingFieldsShape;
	schema: string;
	edit: boolean;
	disabled: boolean;
	copyable: boolean;
	leading: boolean;
	chips: boolean;
	label: (name: string) => string;
	revealed: Readonly<Record<string, boolean>>;
	raw: Readonly<Record<string, boolean>>;
	copied: { id: string; message: string } | null;
	selectedId?: string | null;
};

export function fieldsScope({ groups, shape, schema, edit, disabled, copyable, leading, chips, label, revealed, raw, copied, selectedId }: FieldsState): ShellFieldsScope {
	const row = (field: ThingField, index: number): ShellFieldRow => {
		const shown = !!revealed[field.id], { properties, structured, secret } = describeField(field, shown, edit && !!raw[field.id]);
		const name = field.label || THING_FIELD_TYPES[field.type]?.label || field.type;
		// Reading, a verification code shows its code; editing hides the secret behind it.
		const hides = secret && (edit || field.type !== 'totp');
		return {
			id: field.id, label: field.label, name, type: field.type, typeLabel: THING_FIELD_TYPES[field.type]?.label || field.type, section: field.section || '',
			divided: index > 0, selected: field.id === selectedId, secret: hides, revealed: shown, revealLabel: hides ? `${shown ? 'Hide' : 'Show'} ${name}` : '',
			link: !edit && field.type === 'url' && webUrl(field.value) !== '', copied: !edit && copied?.id === field.id ? copied.message : '', added: addedNote(field),
			json: edit && properties ? (structured ? 'Edit JSON' : 'Edit individual properties') : ''
		};
	};
	const types = !!shape.list?.types.length;
	return {
		reading: !edit, editing: edit, disabled, copyable, schema, empty: !groups.length,
		has: { heading: !!shape.title || leading, leading, title: !!shape.title, chips: !edit && chips, types: edit && types, details: edit && shape.scalars.length > 0 },
		// An entry with no fields yet still shows one group to add them to.
		sections: (groups.length || !edit ? groups : [{ section: '', fields: [] }]).map((group, at) => ({
			id: String(at), title: group.section, name: group.section || 'Fields', titled: edit && (!!group.section || at > 0), apart: !edit && at > 0 && !group.section,
			filled: group.fields.length > 0, rows: group.fields.map(row)
		})),
		details: edit ? shape.scalars.map(scalar => ({ id: scalar.name, label: label(scalar.name), type: scalar.type })) : []
	};
}

export const nestedStepName = (step: string | number) => typeof step === 'number' ? `Item ${step + 1}` : step;
const trail = (path: NestedPath) => path.map(nestedStepName).join(' › ');

/** Why a value does not match its schema, or ''. An open `object` or `record` in a schema holds a Thing or a List. */
export function nestedMismatch(schema: NestedHint | null, value: unknown): string {
	const type = nestedTypeOf(value);
	const wrong = !!schema && type !== 'empty' && type !== schema.type && !(nestedIsContainer(value) && ['object', 'record'].includes(schema.schemaType));
	return wrong ? `The schema expects ${NESTED_TYPES[schema.type].label.toLowerCase()} here.` : '';
}

type NestedState = {
	value: NestedValue;
	fields?: readonly ThingtimeSchemaField[];
	schema: string;
	label: string;
	edit: boolean;
	disabled: boolean;
	indent: boolean;
	isOpen: (key: string, depth: number) => boolean;
};

/** The open part of the tree as one flat list of rows, in the order they are drawn. */
export function nestedScope({ value: root, fields, schema, label, edit, disabled, indent, isOpen }: NestedState): ShellNestedScope {
	const rows: ShellNestedRow[] = [];
	// Set when a nested block closes; the next row drawn keeps the gap below it.
	let after = false;
	const push = (row: Partial<ShellNestedRow> & Pick<ShellNestedRow, 'id' | 'kind' | 'name'>, depth: number) => {
		const levels = Array.from({ length: depth }, (_, at) => ({ id: String(at) }));
		rows.push({
			path: '', type: '', typeLabel: '', schemaType: '', required: false, description: '', mismatch: '', depth, editing: edit, child: false, named: false,
			group: false, open: false, summary: '', toggleLabel: '', divided: false, after, ...row,
			guides: indent ? levels : [], shades: indent ? [] : levels.map(level => ({ ...level, first: false, last: false }))
		});
		after = false;
	};
	const shadeEdge = (row: ShellNestedRow | undefined, level: number, edge: 'first' | 'last') => { const shade = row?.shades[level]; if (shade) shade[edge] = true; };
	const children = (value: NestedValue, path: NestedPath, depth: number) => {
		const key = nestedPathKey(path), list = Array.isArray(value);
		const entries: [string | number, NestedValue][] = list ? value.map((item, index) => [index, item]) : Object.entries(value as { [key: string]: NestedValue });
		entries.forEach(([step, child], index) => node(child, [...path, step], depth, index > 0));
		if (edit) push({ id: `${key}+`, kind: 'add', name: list ? 'Add item' : 'Add field', path: trail(path), divided: entries.length > 0 }, depth);
		else if (!entries.length) push({ id: `${key}-`, kind: 'none', name: list ? 'No items yet.' : 'No fields yet.', path: trail(path) }, depth);
	};
	const node = (value: NestedValue, path: NestedPath, depth: number, divided: boolean) => {
		const id = nestedPathKey(path), hint = nestedHintAt(fields, path), type = nestedTypeOf(value), step = path[path.length - 1], name = nestedStepName(step);
		const group = nestedIsContainer(value), open = group && isOpen(id, depth);
		push({
			id, kind: 'field', name, path: trail(path), type, typeLabel: NESTED_TYPES[type].label, schemaType: hint?.schemaType || '', required: !!hint?.required, description: hint?.description || '',
			mismatch: nestedMismatch(hint, value), child: true, named: typeof step === 'string', group, open, summary: group ? nestedSummary(value) : '', toggleLabel: group ? `${open ? 'Collapse' : 'Expand'} ${name}` : '', divided
		}, depth);
		if (!open) return;
		const start = rows.length;
		// Without an inset, the trail says where these fields live.
		if (!indent) push({ id: `${id}>`, kind: 'trail', name, path: trail(path) }, depth + 1);
		children(value, path, depth + 1);
		shadeEdge(rows[start], depth, 'first');
		shadeEdge(rows[rows.length - 1], depth, 'last');
		after = true;
	};
	if (nestedIsContainer(root)) children(root, [], 0);
	else { const type = nestedTypeOf(root); push({ id: '[]', kind: 'field', name: label, path: label, type, typeLabel: NESTED_TYPES[type].label }, 0); }
	const nested = nestedIsContainer(root) && Object.values(root).some(nestedIsContainer), rootType = edit && !nestedIsContainer(root);
	return { editing: edit, disabled, indent, indentLabel: indent ? 'on' : 'off', label, schema, closing: after, has: { toolbar: nested || rootType, nested, rootType }, rows };
}
