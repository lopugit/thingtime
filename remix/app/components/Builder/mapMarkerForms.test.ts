import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clickTtActionForEnter } from '../Actions/useTtActionClicks';
import { captureActionInputs, formFieldsOf, registerComponentFormField } from './componentFormFields';
import { expandedActionGroup } from './PageActionSurface';
import { gatherFormFields } from './webpageRuntime';

// What a button or Enter inside a map marker (or a keyed list row) sends. A
// small stand-in for the DOM: only the calls the form code makes.
type Attributes = Record<string, string>;
class Node {
	parent: Node | null = null;
	children: Node[];
	clicked = 0;
	constructor(readonly tag: string, readonly attributes: Attributes = {}, ...children: Node[]) {
		this.children = children;
		for (const child of children) child.parent = this;
	}
	get tagName() { return this.tag.toUpperCase(); }
	get type() { return this.attributes.type ?? 'text'; }
	get value() { return this.attributes.value ?? ''; }
	get checked() { return 'checked' in this.attributes; }
	get parentElement() { return this.parent; }
	getAttribute(name: string) { return this.attributes[name] ?? null; }
	checkValidity() { return !('required' in this.attributes) || this.value !== ''; }
	click() { this.clicked += 1; }
	matches(selector: string): boolean {
		return selector.split(',').some((part) => {
			const text = part.trim();
			if (text === ':disabled') return 'disabled' in this.attributes;
			if (text.endsWith(':not(:disabled)')) return !('disabled' in this.attributes) && this.matches(text.slice(0, -':not(:disabled)'.length));
			const [, tag, name] = /^([a-z]*)(?:\[([a-z-]+)[^\]]*\])?$/.exec(text)!;
			return (!tag || tag === this.tag) && (!name || name in this.attributes);
		});
	}
	closest(selector: string): Node | null { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null; }
	contains(node: Node | null): boolean { return !!node && (node === this || this.contains(node.parent)); }
	querySelectorAll(selector: string): Node[] { return this.children.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
}
const el = (tag: string, attributes?: Attributes, ...children: Node[]) => new Node(tag, attributes, ...children);
const field = (name: string, value: string, more: Attributes = {}) => el('input', { name, value, ...more });
const button = (action = 'visit') => el('button', { 'data-tt-action': action });
const marker = (...children: Node[]) => el('div', { 'data-tt-map-point': '' }, ...children);
const row = (...children: Node[]) => el('li', { 'data-tt-row': '' }, ...children);
const sent = (control: Node, group: Node, inputs = {}) => captureActionInputs(control as never, group as never, inputs, gatherFormFields, () => true);
const enter = (target: Node, boundary: Node, page = false) => clickTtActionForEnter({ target, currentTarget: boundary, key: 'Enter', nativeEvent: { isComposing: false }, preventDefault: () => {} } as never, page);

test('Enter runs the button of the marker or row the field is in', () => {
	for (const scope of [marker, row]) {
		const buttons = [button(), button()], fields = [field('note', 'a'), field('note', 'b')];
		const component = el('div', {}, ...buttons.map((own, index) => scope(fields[index], own)));
		enter(fields[1], component);
		assert.deepEqual(buttons.map((own) => own.clicked), [0, 1]);
	}
	// Without a button of its own, never another marker's or row's: the group's.
	for (const scope of [marker, row]) {
		const other = button(), save = button('save'), typed = field('note', 'b');
		enter(typed, el('div', {}, scope(other), scope(typed), save));
		assert.deepEqual([other.clicked, save.clicked], [0, 1]);
	}
	// A field beside the map never presses a marker's button.
	const inMarker = button(), save = button('save'), beside = field('q', 'x');
	enter(beside, el('div', {}, beside, marker(inMarker), save));
	assert.deepEqual([inMarker.clicked, save.clicked], [0, 1]);
	// A row without a button inside a marker uses that marker's.
	const outer = button(), inRow = field('note', 'x');
	enter(inRow, el('div', {}, marker(button()), marker(row(inRow), outer)));
	assert.equal(outer.clicked, 1);
	// A field beside a list still presses the first button, as before.
	const rowButton = button(), above = field('q', 'x');
	enter(above, el('div', {}, above, row(rowButton)));
	assert.equal(rowButton.clicked, 1);
});

test('a marker button never sends a field typed in another marker', async () => {
	const visit = button();
	const others = () => marker(field('note', 'theirs'), field('size', 'large', { type: 'radio', checked: '' }));
	const component = el('div', {}, others(), marker(visit), others());
	assert.deepEqual(await sent(visit, component, { stop: 'one' }), { stop: 'one' });
	const disabled = button();
	assert.deepEqual(await sent(disabled, el('div', {}, marker(field('note', 'mine', { disabled: '' }), disabled), others())), {});
	// A keyed row inside the marker reads its own marker, not the last one.
	const inRow = button();
	assert.deepEqual(await sent(inRow, el('div', {}, marker(field('note', 'mine'), row(field('qty', '2'), inRow)), others())), { note: 'mine', qty: '2' });
});

test('field precedence for a marker button, a row button and a button outside both', async () => {
	// The selection beside the map beats an empty static input, as before markers were forms.
	const pick = button();
	const page = el('fieldset', {}, el('select', { name: 'routeId', value: 'coast' }), field('note', 'outside'), marker(field('note', 'own'), pick), marker(field('note', 'theirs')));
	assert.deepEqual(await sent(pick, page, { routeId: '', note: '' }), { routeId: 'coast', note: 'own' });
	// In a row the static inputs beat every field outside that row.
	const remove = button();
	const rows = el('div', {}, field('pname', 'typed'), field('note', 'typed'), row(field('note', 'row'), remove), row(field('note', 'next')));
	assert.deepEqual(await sent(remove, rows, { pname: 'one', note: 'static' }), { pname: 'one', note: 'row' });
	const inBoth = button();
	assert.deepEqual(await sent(inBoth, el('div', {}, field('a', 'group'), field('b', 'group'), marker(field('b', 'marker'), field('c', 'marker'), row(field('c', 'row'), inBoth))), { a: 'static', b: 'static', c: 'static' }), { a: 'static', b: 'static', c: 'row' });
	// A map inside a list row: the marker is nearer than the row.
	const nearer = button();
	assert.deepEqual(await sent(nearer, el('div', {}, row(field('note', 'row'), marker(field('note', 'marker'), nearer), marker(field('note', 'theirs')))), { note: 'static' }), { note: 'marker' });
	// A button outside every marker still reads the whole group.
	const save = button();
	assert.deepEqual(await sent(save, el('div', {}, marker(field('note', 'typed')), save), { note: '' }), { note: 'typed' });
});

for (const [name, scope] of Object.entries({ 'a map marker': marker, 'a keyed list row': row })) test(`a button in ${name} sends what its fields held at the press, not what is typed while the group saves`, async () => {
	const press = button(), note = field('note', 'at the press'), rich = el('div', { 'data-tt-form-field': '' });
	let finish!: () => void;
	const unregister = registerComponentFormField(rich as never, () => new Promise((resolve) => { finish = () => resolve({ story: 'saved' }); }));
	const pending = sent(press, el('div', {}, rich, scope(note, press)), { stop: 'one' });
	note.attributes.value = 'typed later';
	finish();
	assert.deepEqual(await pending, { stop: 'one', story: 'saved', note: 'at the press' });
	unregister();
});

test('a required field in another marker does not count for this one', () => {
	const go = button(), theirs = field('note', '', { required: '' }), mine = field('name', '', { required: '' }), outside = field('q', '', { required: '' });
	const component = el('div', {}, outside, marker(theirs), marker(mine, go));
	const invalid = component.querySelectorAll('input, select, textarea').filter((node) => formFieldsOf(go as never)(node as never) && !node.checkValidity());
	assert.deepEqual(invalid, [outside, mine]);
});

test('a marker is a form on a page without a fieldset, as it is in a Component', async () => {
	const visit = button(), typed = field('note', 'mine');
	const page = el('main', {}, field('note', 'outside'), marker(field('note', 'theirs'), button()), marker(typed, visit));
	const group = expandedActionGroup(visit as never, page as never) as unknown as Node;
	assert.deepEqual(await sent(visit, group, { stop: 'two' }), { stop: 'two', note: 'mine' });
	assert.deepEqual(await sent(visit, page, { stop: 'two' }), { stop: 'two', note: 'mine' });
	enter(typed, page, true);
	assert.equal(visit.clicked, 1);
	// Elsewhere on a page a button without a fieldset still gathers nothing.
	const plain = button();
	assert.equal(expandedActionGroup(plain as never, el('main', {}, field('note', 'x'), plain) as never), plain);
});
