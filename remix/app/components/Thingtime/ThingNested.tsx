import React from 'react';
import { Box, Menu, MenuButton, MenuDivider, MenuGroup, MenuItem, MenuList, Portal } from '@chakra-ui/react';
import { MoreHorizontal, Plus } from 'lucide-react';

import { QuietChevron } from '~/components/Quiet';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import type { ThingtimeSchemaField } from '~/schemas/registry';
import { quietStyle, quietSx } from '~/theme/quiet';
import { BlockErrorBoundary } from '../Builder/BlockErrorBoundary';
import type { ShellCommandHandler, ShellCommandHandlers } from '../Shell/shellCommands';
import { bareInput, editRowSx, iconButton, menuList } from './ThingFields';
import { useRowMenu, useStartFocused, useSteady, type OwnRows } from './OwnRows';
import { nestedMismatch, nestedScope, nestedStepName as nameOf } from './fieldRowsScope';
import {
	NESTED_TYPES, NESTED_TYPE_IDS, addNestedValue, convertNestedValue, duplicateNestedValue, missingNestedFields, moveNestedValue, nestedEmptyValue, nestedFieldWords,
	nestedHintAt, nestedIsContainer, nestedNodeCount, nestedPathKey, nestedRenameProblem, nestedSchemaDefault, nestedSummary, nestedTypeOf, nestedValueAt,
	removeNestedValue, renameNestedKey, setNestedValue, type NestedHint, type NestedPath, type NestedType, type NestedValue
} from './nestedValue';

// The nested layout of the Thingtime primitive: any Thing value drawn as a tree of
// typed fields. Reading mode shows labelled values; edit mode renames fields, picks
// each value's type, edits it with an input for that type, and adds, moves, copies
// and removes fields at any depth. A schema, when there is one, names the expected
// type and choices; it never limits what can be added. Controlled, like the fields
// layout: values stay in React memory and never reach the global Thing store.
// A viewer who saved their own rows (`own`) gets that Component instead of the
// built-in ones: same state, commands and inputs, another layout (OwnRows.tsx).

export type ThingNestedProps = {
	thing: NestedValue;
	schema?: { kind?: string; fields: readonly ThingtimeSchemaField[] };
	edit?: boolean;
	disabled?: boolean;
	/** Nested fields inset under their parent (true) or flush with depth shading (false). Default: the viewer's last choice, on. */
	indent?: boolean;
	/** What a single value at the root is called. */
	label?: string;
	/** The viewer's own saved rows, drawn in place of the built-in ones. */
	own?: OwnRows | null;
	onChange?: (next: NestedValue) => void;
};

const INDENT_CACHE = 'tt-thing-nested-indent';
/** Above this many values the tree opens one level, so a very large Thing mounts a handful of rows. */
const EAGER_NODES = 200;
const DANGER = 'var(--tt-danger, #d6455a)';
const GUIDE = 'var(--tt-border, #e4e4e8)';
/** Each open level adds one more layer of this, so depth reads without an inset. */
const DEPTH_SHADE = 'color-mix(in srgb, var(--tt-ink, #16161a) 4%, transparent)';

// A tree shows many rows at once, so its type is small and thin, like a password
// manager's field list: quiet names, light values, and controls that recede until used.
// Weight 300 draws where the theme font ships it and falls back to regular elsewhere.
const QUIET_TEXT = 'var(--tt-text, #5a5a66)';
const labelSx = quietStyle('fieldLabel', { 'font-size': '10px', 'font-weight': '400', 'line-height': '12px', 'letter-spacing': '0.02em', color: QUIET_TEXT });
const valueSx = quietStyle('fieldValue', { 'font-size': '12px', 'font-weight': '300', 'line-height': '16px' });
const labelInputSx = quietStyle(bareInput, labelSx);
const valueInputSx = quietStyle(bareInput, valueSx);
const hint = quietStyle('rowHint', { 'font-size': '11px', 'font-weight': '300', 'line-height': '16px' });
const caps = quietStyle('sectionLabel', { 'font-size': '11px', 'font-weight': '400', 'line-height': '14px', color: QUIET_TEXT });
const plainSmall = (...extra: Parameters<typeof quietSx>[1][]) => quietSx('buttonPlain', { 'font-size': '11px', 'font-weight': '400', 'min-height': '24px', padding: '0 6px', color: QUIET_TEXT }, ...extra);
// The value type recedes beside its value: the same dropdown, small and without a fill until hovered.
const typeSelectSx = { width: 'auto', flexShrink: 0, alignSelf: 'center', minHeight: '24px', padding: '0 4px', fontSize: '11px', fontWeight: 300, color: QUIET_TEXT, background: 'transparent', gap: '4px', '&::picker-icon': { flex: '0 0 10px', width: '10px', height: '10px' } } as const;
// Even air: the same 10px above the name and below the value, 4px between them.
const ROW_PAD = '10px', ROW_GAP = '4px';
const rowSx = { ...editRowSx, minHeight: '52px', padding: '0 4px 0 12px' };
const smallIcon = { ...iconButton, width: '28px', minWidth: '28px', minHeight: '28px', '& svg': { width: '14px', height: '14px', strokeWidth: 1.5 } };

type Tree = {
	edit: boolean;
	disabled: boolean;
	indent: boolean;
	/** What the whole value is called. */
	label: string;
	fields?: readonly ThingtimeSchemaField[];
	focusKey: string;
	isOpen: (key: string, depth: number) => boolean;
	toggle: (key: string, depth: number) => void;
	act: (patch: (root: NestedValue) => NestedValue) => void;
	add: (parent: NestedPath, value: NestedValue, name?: string) => void;
	rename: (path: NestedPath, to: string) => void;
	/** Why a field cannot take this name, read from the newest value so a row need not redraw when a sibling changes. */
	problem: (path: NestedPath, to: string) => string;
};
const TreeContext = React.createContext<Tree | null>(null);
const useTree = () => React.useContext(TreeContext)!;

const display = (value: NestedValue) => value === null ? '—' : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);

/** A field name commits when the owner leaves it, so a half-typed name never collides with a sibling. */
function NameInput({ name, path, disabled, autoFocus, onCommit }: { name: string; path: NestedPath; disabled: boolean; autoFocus: boolean; onCommit: (next: string) => void }) {
	const [draft, setDraft] = React.useState(name);
	const ref = useStartFocused<HTMLInputElement>(autoFocus);
	React.useEffect(() => setDraft(name), [name]);
	const problem = useTree().problem(path, draft.trim());
	return <>
		<Box as="input" ref={ref} sx={labelInputSx} value={draft} placeholder="field name" disabled={disabled} autoFocus={autoFocus} autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore
			aria-label={`Name of ${name}`} aria-invalid={problem ? true : undefined}
			onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)}
			onBlur={() => { const next = draft.trim(); if (problem) setDraft(name); else if (next !== name) onCommit(next); }}
			onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { setDraft(name); } }} />
		{problem && <Box as="span" role="alert" sx={{ ...hint, color: DANGER }}>{problem}</Box>}
	</>;
}

/** The input for one atomic value, chosen by its type and the schema's hint. */
function ValueInput({ value, type, label, hint: schema, disabled, onChange }: { value: NestedValue; type: NestedType; label: string; hint: NestedHint | null; disabled: boolean; onChange: (next: NestedValue) => void }) {
	// Text that is not a number yet ("-", "1e") stays here until it is one.
	const [draft, setDraft] = React.useState<string | null>(null);
	const common = { disabled, autoComplete: 'off', spellCheck: false, 'data-1p-ignore': true, 'aria-label': `${label} value` };
	if (type === 'empty') return <Box as="span" sx={{ ...valueSx, color: QUIET_TEXT }}>No value</Box>;
	if (type === 'boolean') return <Box as="label" display="flex" alignItems="center" gap="8px" sx={quietStyle(valueSx, { cursor: disabled ? 'default' : 'pointer' })}>
		<input type="checkbox" checked={value === true} disabled={disabled} aria-label={`${label} value`} onChange={event => onChange(event.target.checked)} />
		{value === true ? 'Yes' : 'No'}
	</Box>;
	if (type === 'number') return <Box as="input" inputMode="decimal" sx={valueInputSx} {...common} value={draft ?? String(value)} aria-invalid={draft !== null && !Number.isFinite(Number(draft)) ? true : undefined}
		onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
			const text = event.target.value, parsed = Number(text);
			setDraft(text);
			if (text.trim() !== '' && Number.isFinite(parsed)) onChange(parsed);
		}}
		onBlur={() => setDraft(null)} />;
	const text = String(value);
	if (schema?.values?.length) return <Box as="select" width="100%" maxWidth="320px" marginTop="2px" {...common} value={text} onChange={(event: React.ChangeEvent<HTMLSelectElement>) => onChange(event.target.value)}>
		{!schema.values.includes(text) && <option value={text}>{text || 'Choose…'}</option>}
		{schema.values.map(option => <option key={option} value={option}>{option}</option>)}
	</Box>;
	// Long text grows with its content where the browser can size a field to it; elsewhere it scrolls inside its lines.
	return <Box as="textarea" rows={Math.min(12, Math.max(1, text.split('\n').length))} sx={quietStyle(valueInputSx, { 'white-space': 'pre-wrap', 'field-sizing': 'content', 'max-height': '40vh' })} {...common} value={text}
		placeholder={schema?.date ? 'date, e.g. 2026-12-22T10:00:00Z' : 'text'} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)} />;
}

/** What can be added to a Thing or List: the schema's own fields first, then any type. */
function AddMenuItems({ parentKey, value }: { parentKey: string; value: NestedValue[] | { [key: string]: NestedValue } }) {
	const tree = useTree(), list = Array.isArray(value);
	const path = React.useMemo(() => JSON.parse(parentKey) as NestedPath, [parentKey]);
	const scope = React.useMemo(() => path.length ? nestedHintAt(tree.fields, path) : null, [tree.fields, path]);
	const known = list ? [] : missingNestedFields(path.length ? scope?.children : tree.fields, value);
	// A list whose schema names its items starts each new item in that shape.
	const item = list ? nestedHintAt(tree.fields, [...path, value.length]) : null;
	return <>
		{known.length > 0 && <MenuGroup title="From the schema">
			{known.map(field => <MenuItem key={field.name} onClick={() => tree.add(path, nestedSchemaDefault(field), field.name)}>{field.name}<Box as="span" sx={{ ...hint, marginLeft: 'auto', paddingLeft: '12px' }}>{field.type}{field.required ? ' · required' : ''}</Box></MenuItem>)}
		</MenuGroup>}
		{known.length > 0 && <MenuDivider />}
		{item && <MenuItem onClick={() => tree.add(path, nestedEmptyValue(item.type))}>{NESTED_TYPES[item.type].label}<Box as="span" sx={{ ...hint, marginLeft: 'auto', paddingLeft: '12px' }}>from the schema</Box></MenuItem>}
		{item && <MenuDivider />}
		{NESTED_TYPE_IDS.map(type => <MenuItem key={type} onClick={() => tree.add(path, nestedEmptyValue(type))}>{NESTED_TYPES[type].label}<Box as="span" sx={{ ...hint, marginLeft: 'auto', paddingLeft: '12px' }}>{NESTED_TYPES[type].hint}</Box></MenuItem>)}
	</>;
}

function AddRow({ parentKey, value, divided }: { parentKey: string; value: NestedValue[] | { [key: string]: NestedValue }; divided: boolean }) {
	const tree = useTree();
	const list = Array.isArray(value);
	return <Box sx={divided ? quietStyle('rowDivider') : undefined}><Menu isLazy placement="bottom-start">
		<MenuButton type="button" disabled={tree.disabled} sx={quietSx('buttonPlain', { width: '100%', 'justify-content': 'flex-start', padding: '0 12px', color: QUIET_TEXT, 'font-size': '11px', 'font-weight': '300', 'min-height': '40px' })}>
			<Box as="span" display="flex" alignItems="center" gap="6px"><Plus size={12} strokeWidth={1.5} aria-hidden />{list ? 'Add item' : 'Add field'}</Box>
		</MenuButton>
		<Portal><MenuList sx={menuList}>
			<AddMenuItems parentKey={parentKey} value={value} />
		</MenuList></Portal>
	</Menu></Box>;
}

function Children({ value, pathKey, depth }: { value: NestedValue[] | { [key: string]: NestedValue }; pathKey: string; depth: number }) {
	const tree = useTree();
	const entries: [string | number, NestedValue][] = Array.isArray(value) ? value.map((item, index) => [index, item]) : Object.entries(value);
	return <>
		{entries.map(([name, child], index) => <Box key={name} sx={index ? quietStyle('rowDivider') : undefined}>
			<Node value={child} parentKey={pathKey} name={name} position={index} siblings={entries.length} depth={depth} />
		</Box>)}
		{tree.edit ? <AddRow parentKey={pathKey} value={value} divided={entries.length > 0} />
			: !entries.length && <Box as="p" sx={{ ...hint, padding: '8px 0' }}>{Array.isArray(value) ? 'No items yet.' : 'No fields yet.'}</Box>}
	</>;
}

/** The open body of a nested Thing or List: inset behind a guide line, or flush with one more layer of depth shading. */
function NestedBlock({ path, children }: { path: NestedPath; children: React.ReactNode }) {
	const { indent, edit } = useTree();
	const sx = indent
		? { marginLeft: edit ? '12px' : '4px', paddingLeft: edit ? 0 : '12px', borderLeft: `1px solid ${GUIDE}`, marginBottom: '4px' }
		: { background: DEPTH_SHADE, borderRadius: 'var(--tt-radius-sm, 8px)', marginInline: edit ? 0 : '-8px', paddingInline: edit ? 0 : '8px', marginBottom: edit ? 0 : '8px' };
	return <Box role="group" aria-label={path.map(nameOf).join(' › ')} data-thing-nested-block={indent ? 'indent' : 'flush'} sx={sx}>
		{/* Without an inset, the trail says where these fields live. */}
		{!indent && <Box as="p" sx={{ ...caps, padding: edit ? '8px 12px 0' : '8px 0 0' }}>{path.map(nameOf).join(' › ')}</Box>}
		{children}
	</Box>;
}

const ReadValue = ({ value }: { value: NestedValue }) => <Box as="span" sx={quietStyle(valueSx, { 'white-space': 'pre-wrap' }, value === null ? { color: QUIET_TEXT } : false)}>{display(value)}</Box>;

function TypeSelect({ value, path, schema }: { value: NestedValue; path: NestedPath; schema: NestedHint | null }) {
	const tree = useTree(), type = nestedTypeOf(value);
	return <Box as="select" sx={typeSelectSx} aria-invalid={!!nestedMismatch(schema, value) || undefined} value={type} disabled={tree.disabled} aria-label={`Value type of ${nameOf(path[path.length - 1])}`}
		title={schema ? `Schema type: ${schema.schemaType}${schema.required ? ' (required)' : ''}` : 'Value type'}
		onChange={(event: React.ChangeEvent<HTMLSelectElement>) => { const next = event.target.value as NestedType; tree.act(root => setNestedValue(root, path, convertNestedValue(nestedValueAt(root, path) ?? null, next))); }}>
		{NESTED_TYPE_IDS.map(id => <option key={id} value={id}>{NESTED_TYPES[id].label}</option>)}
	</Box>;
}

function NodeMenuItems({ path, position, siblings }: { path: NestedPath; position: number; siblings: number }) {
	const tree = useTree();
	return <>
		<MenuItem isDisabled={position === 0} onClick={() => tree.act(root => moveNestedValue(root, path, -1))}>Move up</MenuItem>
		<MenuItem isDisabled={position === siblings - 1} onClick={() => tree.act(root => moveNestedValue(root, path, 1))}>Move down</MenuItem>
		<MenuItem onClick={() => tree.act(root => duplicateNestedValue(root, path))}>Duplicate</MenuItem>
		<MenuDivider />
		<MenuItem color={DANGER} onClick={() => tree.act(root => removeNestedValue(root, path))}>Remove</MenuItem>
	</>;
}

/** One native part of a viewer's own row, by the row's id. Memoised: typing in one row leaves the others alone. */
const RowPart = React.memo(function RowPart({ part, id, value }: { part: 'name' | 'value' | 'type'; id: string; value: NestedValue }) {
	const tree = useTree();
	const path = React.useMemo(() => JSON.parse(id) as NestedPath, [id]);
	const schema = React.useMemo(() => nestedHintAt(tree.fields, path), [tree.fields, path]);
	const step = path[path.length - 1];
	if (part === 'type') return path.length ? <TypeSelect value={value} path={path} schema={schema} /> : null;
	if (part === 'name') return typeof step === 'string' ? <NameInput name={step} path={path} disabled={tree.disabled} autoFocus={tree.focusKey === id} onCommit={next => tree.rename(path, next)} /> : null;
	// A nested Thing or List has rows of its own; its value slot says how much is in it.
	if (nestedIsContainer(value)) return <Box as="span" sx={hint}>{nestedSummary(value)}</Box>;
	if (!tree.edit) return <ReadValue value={value} />;
	return <ValueInput value={value} type={nestedTypeOf(value)} label={path.length ? nameOf(step) : tree.label} hint={schema} disabled={tree.disabled} onChange={next => tree.act(root => setNestedValue(root, path, next))} />;
});

const Node = React.memo(function Node({ value, parentKey, name, position, siblings, depth }: {
	value: NestedValue; parentKey: string; name: string | number; position: number; siblings: number; depth: number;
}) {
	const tree = useTree();
	const path = React.useMemo<NestedPath>(() => [...(JSON.parse(parentKey) as NestedPath), name], [parentKey, name]);
	const pathKey = nestedPathKey(path);
	const schema = React.useMemo(() => nestedHintAt(tree.fields, path), [tree.fields, path]);
	const type = nestedTypeOf(value), container = nestedIsContainer(value), inList = typeof name === 'number';
	const label = nameOf(name), open = container && tree.isOpen(pathKey, depth);
	const body = open ? <NestedBlock path={path}><Children value={value as NestedValue[]} pathKey={pathKey} depth={depth + 1} /></NestedBlock> : null;

	if (!tree.edit) {
		if (!container) return <Box sx={quietStyle('row', { display: 'grid', gap: ROW_GAP, 'min-height': '52px', padding: `${ROW_PAD} 0`, 'align-content': 'center' })} data-thing-nested-row={type}>
			<Box as="span" sx={labelSx}>{label}</Box>
			<ReadValue value={value} />
		</Box>;
		return <>
			<Box as="button" type="button" sx={quietSx('disclosure')} aria-expanded={open} data-thing-nested-row={type} onClick={() => tree.toggle(pathKey, depth)}>
				<Box as="span" sx={quietStyle('rowCopy', { gap: ROW_GAP })}>
					<Box as="span" sx={quietStyle(valueSx, { 'font-weight': '400' })}>{label}</Box>
					<Box as="span" sx={hint}>{NESTED_TYPES[type].label} · {nestedSummary(value)}</Box>
				</Box>
				<QuietChevron open={open} />
			</Box>
			{body}
		</>;
	}

	const mismatch = nestedMismatch(schema, value);
	return <>
		<Box sx={rowSx} data-thing-nested-row={type}>
			<Box display="grid" flex="1 1 0" minWidth={0} gap={ROW_GAP} padding={`${ROW_PAD} 0`}>
				{inList ? <Box as="span" sx={labelSx}>{label}</Box>
					: <NameInput name={name} path={path} disabled={tree.disabled} autoFocus={tree.focusKey === pathKey} onCommit={next => tree.rename(path, next)} />}
				{container ? <Box as="span" sx={hint}>{nestedSummary(value)}</Box>
					: <ValueInput value={value} type={type} label={label} hint={schema} disabled={tree.disabled} onChange={next => tree.act(root => setNestedValue(root, path, next))} />}
				{schema?.description && <Box as="span" sx={hint}>{schema.description}</Box>}
				{mismatch && <Box as="span" sx={{ ...hint, color: DANGER }}>{mismatch}</Box>}
			</Box>
			<TypeSelect value={value} path={path} schema={schema} />
			<Menu isLazy placement="bottom-end">
				<MenuButton type="button" disabled={tree.disabled} aria-label={`More for ${label}`} title="Move, copy or remove" sx={smallIcon}><MoreHorizontal size={14} strokeWidth={1.5} aria-hidden /></MenuButton>
				<Portal><MenuList sx={menuList}>
					<NodeMenuItems path={path} position={position} siblings={siblings} />
				</MenuList></Portal>
			</Menu>
			{/* Wider than a phone, a value row keeps the chevron's place so the type pickers line up. */}
			{container ? <Box as="button" type="button" sx={smallIcon} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`} onClick={() => tree.toggle(pathKey, depth)}><QuietChevron open={open} /></Box>
				: <Box aria-hidden display={{ base: 'none', sm: 'block' }} width="28px" flexShrink={0} />}
		</Box>
		{body}
	</>;
});

export function ThingNested({ thing, schema, edit = false, disabled = false, indent: indentProp, label = 'Value', own, onChange }: ThingNestedProps) {
	const [indent, setIndent] = React.useState(() => indentProp ?? (readLocalCache<boolean>(INDENT_CACHE) ?? true));
	React.useEffect(() => { if (indentProp !== undefined) setIndent(indentProp); }, [indentProp]);
	const [openDepth] = React.useState(() => nestedNodeCount(thing, EAGER_NODES) >= EAGER_NODES ? 0 : 1);
	const [open, setOpen] = React.useState<{ all: boolean | null; keys: Record<string, boolean> }>({ all: null, keys: {} });
	const [focusKey, setFocusKey] = React.useState('');
	React.useEffect(() => { if (!edit) setFocusKey(''); }, [edit]);
	const latest = React.useRef(thing); latest.current = thing;
	const live = React.useRef({ edit, disabled, onChange }); live.current = { edit, disabled, onChange };

	const act = React.useCallback((patch: (root: NestedValue) => NestedValue) => {
		const { edit: editing, disabled: off, onChange: emit } = live.current;
		if (!editing || off || !emit) return;
		const next = patch(latest.current);
		if (next === latest.current) return;
		latest.current = next; emit(next);
	}, []);
	const add = React.useCallback((parent: NestedPath, value: NestedValue, name?: string) => act(root => {
		const added = addNestedValue(root, parent, value, name);
		if (added.path) { const key = nestedPathKey(added.path); setFocusKey(key); setOpen(current => ({ ...current, keys: { ...current.keys, [nestedPathKey(parent)]: true, [key]: true } })); }
		return added.root;
	}), [act]);
	// A renamed field keeps its open rows: their addresses move with it.
	const rename = React.useCallback((path: NestedPath, to: string) => act(root => {
		const next = renameNestedKey(root, path, to);
		if (next !== root) {
			const from = nestedPathKey(path).slice(0, -1), target = nestedPathKey([...path.slice(0, -1), to]).slice(0, -1);
			setOpen(current => ({ ...current, keys: Object.fromEntries(Object.entries(current.keys).map(([key, value]) => [key.startsWith(from) ? target + key.slice(from.length) : key, value])) }));
		}
		return next;
	}), [act]);
	const problem = React.useCallback((path: NestedPath, to: string) => nestedRenameProblem(nestedValueAt(latest.current, path.slice(0, -1)), String(path[path.length - 1]), to), []);
	const isOpen = React.useCallback((key: string, depth: number) => open.keys[key] ?? open.all ?? depth < openDepth, [open, openDepth]);
	const toggle = React.useCallback((key: string, depth: number) => setOpen(current => ({ ...current, keys: { ...current.keys, [key]: !(current.keys[key] ?? current.all ?? depth < openDepth) } })), [openDepth]);
	const tree = React.useMemo<Tree>(() => ({ edit, disabled, indent, label, fields: schema?.fields, focusKey, isOpen, toggle, act, add, rename, problem }),
		[edit, disabled, indent, label, schema?.fields, focusKey, isOpen, toggle, act, add, rename, problem]);

	const container = nestedIsContainer(thing);
	const type = nestedTypeOf(thing);
	const nested = container && Object.values(thing).some(nestedIsContainer);
	const toggleIndent = () => { writeLocalCache(INDENT_CACHE, !indent); setIndent(!indent); };
	const openAll = (all: boolean) => setOpen({ all, keys: {} });
	const rootType = <Box as="label" display="flex" alignItems="center" gap="6px" sx={hint}>
		This value is a
		<Box as="select" sx={typeSelectSx} value={type} disabled={disabled} aria-label={`Value type of ${label}`}
			onChange={(event: React.ChangeEvent<HTMLSelectElement>) => act(root => convertNestedValue(root, event.target.value as NestedType))}>
			{NESTED_TYPE_IDS.map(id => <option key={id} value={id}>{NESTED_TYPES[id].label}</option>)}
		</Box>
	</Box>;
	const native = <>
		{(nested || (edit && !container)) && <Box display="flex" flexWrap="wrap" alignItems="center" gap="4px" role="toolbar" aria-label="Field layout">
			{nested && <>
				<Box as="button" type="button" sx={plainSmall(indent ? { background: 'var(--tt-surface-alt, #f5f5f7)' } : false)} aria-pressed={indent} title="Inset nested fields under their parent"
					onClick={toggleIndent}>Indent {indent ? 'on' : 'off'}</Box>
				<Box as="button" type="button" sx={plainSmall()} onClick={() => openAll(true)}>Expand all</Box>
				<Box as="button" type="button" sx={plainSmall()} onClick={() => openAll(false)}>Collapse all</Box>
			</>}
			{edit && !container && rootType}
		</Box>}
		<Box sx={edit ? quietStyle('fieldRows') : quietStyle('section', { gap: '0' })} role="group" aria-label={label}>
			{container ? <Children value={thing} pathKey="[]" depth={0} />
				: edit ? <Box sx={rowSx}><Box display="grid" flex="1 1 0" minWidth={0} gap={ROW_GAP} padding={`${ROW_PAD} 0`}>
					<Box as="span" sx={labelSx}>{label}</Box>
					<ValueInput value={thing} type={type} label={label} hint={null} disabled={disabled} onChange={next => act(() => next)} />
				</Box></Box>
					: <Box sx={quietStyle('row', { display: 'grid', gap: ROW_GAP, 'min-height': '52px', padding: `${ROW_PAD} 0` })}>
						<Box as="span" sx={labelSx}>{label}</Box>
						<ReadValue value={thing} />
					</Box>}
		</Box>
	</>;

	const scope = useSteady(own ? nestedScope({ value: thing, fields: schema?.fields, schema: schema?.kind || '', label, edit, disabled, indent, isOpen }) : null);
	const rowMenu = useRowMenu(menuList);
	const pathOf = (id: unknown): NestedPath | null => { try { const path = JSON.parse(String(id)); return Array.isArray(path) && nestedValueAt(thing, path) !== undefined ? path : null; } catch { return null; } };
	const onRow = (run: (path: NestedPath, origin: Element | null) => void): ShellCommandHandler => ({ input, origin }) => { const path = pathOf(input.id); if (path) run(path, origin); };
	const onDraft = (handler: ShellCommandHandler): ShellCommandHandler => context => { if (edit && !disabled) handler(context); };
	const handlers: ShellCommandHandlers = {
		'nested.indent': toggleIndent,
		'nested.expand': () => openAll(true),
		'nested.collapse': () => openAll(false),
		'nested.toggle': onRow(path => toggle(nestedPathKey(path), path.length - 1)),
		'nested.menu': onDraft(onRow((path, origin) => {
			if (!path.length) return;
			const siblings = Object.keys(nestedValueAt(thing, path.slice(0, -1)) as object);
			rowMenu.show(origin, <NodeMenuItems path={path} position={siblings.indexOf(String(path[path.length - 1]))} siblings={siblings.length} />, true);
		})),
		// The add row's id is its parent's, with a "+".
		'nested.add': onDraft(({ input, origin }) => {
			const path = pathOf(String(input.id).replace(/\+$/, '')), parent = path && nestedValueAt(thing, path);
			if (path && nestedIsContainer(parent)) rowMenu.show(origin, <AddMenuItems parentKey={nestedPathKey(path)} value={parent} />);
		})
	};
	const part = (name: 'name' | 'value' | 'type') => (id: string) => { const path = pathOf(id); return path ? <RowPart part={name} id={id} value={nestedValueAt(thing, path)!} /> : null; };
	return <TreeContext.Provider value={tree}>
		<Box className="thing thing-mod-nested" data-thing-nested={edit ? 'edit' : 'view'} display="grid" gap="8px" minWidth={0}
			onKeyDown={(event: React.KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && ['z', 'y'].includes(event.key.toLowerCase())) event.stopPropagation(); }}>
			{own && scope ? <BlockErrorBoundary name="Thing data rows" resetKey={own.document} fallback={native}>
				<own.Host page="nested" own={own.document} scope={{ nested: scope }} handlers={handlers} parts={{ 'nested-root-type': edit && !container ? rootType : null }}
					keyedParts={{ 'nested-name': part('name'), 'nested-value': part('value'), 'nested-type': part('type') }} />
				{rowMenu.element}
			</BlockErrorBoundary> : native}
		</Box>
	</TreeContext.Provider>;
}

export { nestedFieldWords };
