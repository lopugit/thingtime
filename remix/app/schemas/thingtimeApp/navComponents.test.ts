import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { sanitizeWebpageBlocks } from '../registry';
import { THINGTIME_NAV_VARIANTS, thingtimeComponentKey, thingtimeNavComponents } from './navComponents';

// What the classic navigation offers. Every Builder navigation must offer the
// same set, on some control at some width, so switching style loses nothing.
const CLASSIC_COMMANDS = ['drawer.toggle', 'page-menu.toggle', 'history.back', 'history.forward', 'page.reload', 'home.open', 'search.open', 'lopu.toggle', 'notifications.toggle', 'edit.toggle', 'editor.toggle'];

const walk = (node: unknown, visit: (node: Record<string, any>) => void): void => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node as Record<string, any>);
	for (const value of Object.values(node)) walk(value, visit);
};

for (const variant of THINGTIME_NAV_VARIANTS) {
	const component = thingtimeNavComponents[variant];
	const root = component.render as Record<string, any>;

	test(`${variant}: the root is one container tt-style and every rule compiles in full`, () => {
		assert.equal(component.key, `nav-${variant}`);
		assert.equal(thingtimeComponentKey(component.key), `app-thingtime-nav-${variant}`);
		assert.equal(root.tag, 'tt-style');
		assert.equal(root.props.container, true);
		for (const rule of root.props.rules) {
			const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
			assert.ok(css, `rule dropped: ${rule.selector}`);
			// A refused declaration is dropped silently, so count what survived.
			const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
			const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
			assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
		}
		assert.ok(componentStyleRules(root.props.rules, 'scope', undefined, root.props.keyframes).includes('@keyframes tt-scope-slide') || variant === 'orbit');
	});

	test(`${variant}: its looping animations never repaint the page`, () => {
		for (const [name, frames] of Object.entries(root.props.keyframes as Record<string, Record<string, Record<string, string>>>))
			for (const declarations of Object.values(frames)) for (const property of Object.keys(declarations)) assert.ok(['transform', 'opacity'].includes(property), `${name} animates ${property}`);
	});

	test(`${variant}: offers every classic navigation command and marks its insets`, () => {
		const commands = new Set<string>();
		const insets = new Set<string>();
		walk(root, (node) => {
			if (node.ttAction === '$ui') {
				assert.equal(node.ttActionInputs.op, 'command');
				assert.equal(node.tag, 'button');
				assert.ok(node.props['aria-label'], 'a command control needs an accessible name');
				commands.add(node.ttActionInputs.name);
			}
			if (node.props?.['data-user-shell-inset']) insets.add(node.props['data-user-shell-inset']);
		});
		assert.deepEqual([...commands].sort(), [...CLASSIC_COMMANDS].sort());
		assert.ok(insets.has('top'));
		assert.equal(insets.has('bottom'), variant === 'orbit');
		// The profile link and Login both come from the shell scope.
		assert.ok(JSON.stringify(root).includes('{shell.account.href}'));
	});

	test(`${variant}: the logo is a shell slot with the four-square mark as its fallback`, () => {
		const slots: Record<string, any>[] = [];
		walk(root, (node) => { if (node.props?.['data-user-shell-slot']) slots.push(node); });
		assert.equal(slots.length, 1);
		assert.equal(slots[0].props['data-user-shell-slot'], 'logo');
		assert.equal(slots[0].children.length, 1);
		assert.equal(slots[0].children[0].tag, 'svg');
		assert.equal(slots[0].children[0].children.length, 4);
		// The slot keeps its attribute when the Component is expanded into blocks.
		let index = 0;
		const checked = sanitizeWebpageBlocks(templateToBlocks(root, (kind) => `${kind}-${++index}`));
		assert.ok(JSON.stringify(checked).includes('"data-user-shell-slot":"logo"'));
	});

	test(`${variant}: expands into editable blocks that pass the page gate`, () => {
		let index = 0;
		const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
		assert.equal(blocks.length, 1);
		const checked = sanitizeWebpageBlocks(blocks);
		assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
		// Behaviour survives expansion: the controls keep their shell commands.
		assert.ok(JSON.stringify(blocks).includes('"data-tt-action":"$ui"'));
	});
}
