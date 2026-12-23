/** Built-in field rows beside a saved copy of the default Component; synthetic data, no API.
 * ?rows=native|own|saved|custom  ?layout=fields|nested  ?edit  ?case=…  ?theme=Midnight */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ChakraWrapper } from '../app/Providers/Chakra/ChakraWrapper';
import ShellPageHost from '../app/components/Shell/ShellPageHost';
import { defaultFieldsDocument, defaultNestedDocument } from '../app/components/Shell/shellNavDocument';
import { ThingFields } from '../app/components/Thingtime/ThingFields';
import { ThingNested } from '../app/components/Thingtime/ThingNested';
import { Thingtime } from '../app/components/Thingtime/Thingtime';
import { PASSWORD_ENTRY_KIND } from '../app/passwords/model';
import { getThingtimeSchema } from '../app/schemas/registry';
import { getBuiltinTheme, themeToCssVars } from '../app/theme/tokens';

const query = new URLSearchParams(location.search), nested = query.get('layout') === 'nested', rows = query.get('rows') || 'native', which = query.get('case') || '';
if (query.get('theme')) {
	for (const [name, value] of Object.entries(themeToCssVars(getBuiltinTheme(query.get('theme')!)))) document.documentElement.style.setProperty(name, value);
	document.documentElement.dataset.theme = query.get('theme')!;
}

const entry = {
	title: 'Example account', passwordType: 'login', favorite: true, archived: false, tags: ['work', 'shared'],
	fields: [
		{ id: 'user', label: 'username', type: 'text', value: 'person@example.com' },
		{ id: 'pass', label: 'password', type: 'password', value: 'SECRET-correct-horse' },
		{ id: 'site', label: 'website', type: 'url', value: 'https://example.com/login' },
		{ id: 'code', label: 'one-time code', type: 'totp', value: 'JBSWY3DPEHPK3PXP', addedAt: '2026-12-22T00:00:00.000Z' },
		{ id: 'note', label: 'notes', type: 'notes', value: 'First line\nSecond line' },
		{ id: 'home', label: 'address', type: 'address', value: JSON.stringify({ street: '1 Example Street', city: 'Sydney', country: 'Australia' }), structured: true, section: 'Where' },
		{ id: 'pin', label: 'pin', type: 'password', value: 'SECRET-1234', section: 'Where' }
	]
};
const thing: any = which === 'large' ? Object.fromEntries(Array.from({ length: 130 }, (_, index) => [`row${index}`, { name: `Name ${index}`, size: index }]))
	: which === 'scalar' ? 'SECRET-single value'
		: { name: 'SECRET-name', columns: 3, shared: true, note: null, render: { tag: 'section', props: { role: 'region', deep: { a: 1 } } }, items: ['one', { two: 2 }], empty: {}, last: 'end' };
const nestedSchema = { kind: 'component', fields: [
	{ name: 'name', type: 'string', required: true, description: 'What people see.' }, { name: 'columns', type: 'string' }, { name: 'render', type: 'object' }, { name: 'mode', type: 'enum', values: ['list', 'grid'] }
] } as any;

const own = nested ? defaultNestedDocument() : defaultFieldsDocument();
const saved: any = { ...own, pageId: 'saved-page' };
if (rows === 'custom') {
	// What a person can do in the Builder: draw one type, one schema field and one named field differently.
	const node = nested
		? { tag: 'div', props: { style: { display: 'grid', gap: 8 } }, children: [{ ttEach: { arg: 'shell.nested.rows', keyField: 'id', node: { ttIf: { arg: 'item.kind', op: 'eq', value: 'field', then: { tag: 'article', props: { style: { background: 'var(--tt-surface-alt)', padding: 12, borderRadius: 8 }, 'data-user-card': '{item.type}' }, children: [{ tag: 'strong', children: ['{item.path}'] }, { tag: 'div', props: { 'data-user-shell-slot': 'nested-value', 'data-user-shell-key': '{item.id}' }, children: ['value'] }] }, else: '' } } } }] }
		: { tag: 'div', children: [{ ttEach: { arg: 'shell.fields.sections', node: { tag: 'div', children: [{ ttEach: { arg: 'item.rows', node: { ttIf: { arg: 'item.type', op: 'eq', value: 'password', then: { tag: 'article', props: { 'data-user-card': '{item.id}' }, children: ['Secret: {item.label} ', { tag: 'span', props: { 'data-user-shell-slot': 'fields-value', 'data-user-shell-key': '{item.id}' }, children: ['value'] }] }, else: { tag: 'p', children: ['{item.label}'] } } } } }] } } }] };
	const [ref, component] = Object.entries(saved.componentsByRef)[0] as any;
	saved.componentsByRef = { [ref]: { ...component, crystal: { ...component.crystal, render: node } } };
}
const fixture = ((window as any).fieldRows = { value: nested ? thing : entry, clipboard: '', saved: rows === 'saved' ? saved : null, scope: null as unknown });
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { fixture.clipboard = text; } } });

const passwordSchema = getThingtimeSchema(PASSWORD_ENTRY_KIND)!;
function App() {
	const [value, setValue] = React.useState<any>(fixture.value);
	const onChange = (next: any) => { fixture.value = next; setValue(next); };
	const shared = { thing: value, edit: query.has('edit'), disabled: query.has('disabled'), onChange };
	const mine = rows === 'native' ? null : { document: saved, Host: ShellPageHost };
	const indent = query.has('flush') ? false : true;
	if (rows === 'saved') return <Thingtime mods={nested ? { layout: 'nested', indent } : { layout: 'fields' }} schema={nested ? nestedSchema : passwordSchema} label="Thing data" {...shared} />;
	return nested ? <ThingNested {...shared} own={mine} schema={nestedSchema} label="Thing data" indent={indent} />
		: <ThingFields {...shared} own={mine} schema={passwordSchema} selectedId={query.get('selected')} labels={{ passwordType: 'Type', favorite: 'Favourite' }} leading={<span style={{ width: 40, height: 40, background: 'teal', borderRadius: 8 }} />} />;
}
const router = createMemoryRouter([{ id: 'root', path: '/', element: <ChakraWrapper><main id="rows" style={{ padding: 16, maxWidth: 720, margin: '0 auto', background: 'var(--tt-card, #fff)' }}><App /></main></ChakraWrapper> }]);
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
