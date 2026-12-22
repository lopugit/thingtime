import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { PROFILE_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, PROFILE_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { THINGTIME_PROFILE_SECTIONS, profilePageBlocks, thingtimeProfileStatusComponent } from './profilePageComponent';

// What a person can do on the native profile (Profile/ProfilePage.tsx) outside
// its native parts. The Builder page must offer the same set.
const NATIVE_COMMANDS = ['profile.edit', 'profile.logout', 'profile.resend', 'profile.share', 'profile.theme', 'profile.filters.toggle', 'profile.go'];

// The page is one Component per section; every check below covers each of them.
const roots = THINGTIME_PROFILE_SECTIONS.map((definition) => definition.render as Record<string, any>);
const rules = roots.flatMap((root) => root.props.rules as { selector: string; declarations: Record<string, string> }[]);

const walk = (node: unknown, visit: (node: Record<string, any>) => void): void => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node as Record<string, any>);
	for (const value of Object.values(node)) walk(value, visit);
};

const textOf = (node: unknown): string => {
	if (typeof node === 'string') return node;
	if (Array.isArray(node)) return node.map(textOf).join('');
	if (node && typeof node === 'object') return textOf((node as Record<string, any>).children);
	return '';
};

test('profile page: one Component block per section, in order, each centred in the column', () => {
	assert.deepEqual(
		THINGTIME_PROFILE_SECTIONS.map((definition) => definition.key),
		['profile-status', 'profile-header', 'profile-activity', 'profile-composer', 'profile-posts']
	);
	const blocks = profilePageBlocks((name) => `p-${name}`, thingtimeComponentKey);
	assert.deepEqual(blocks.map((block) => block.id), ['p-status', 'p-header', 'p-activity', 'p-composer', 'p-posts']);
	assert.deepEqual(blocks.map((block) => block.component), THINGTIME_PROFILE_SECTIONS.map((definition) => `app-thingtime-${definition.key}`));
	assert.ok(blocks.every((block) => block.type === 'component'));
	// A page block is top level, so a block added between two sections spans the page; each section centres itself.
	for (const root of roots) {
		assert.match(root.children[0].props.className, /^ttp-section /);
		assert.ok(root.props.rules.some((rule: { selector: string; declarations: Record<string, string> }) => rule.selector === '.ttp-section' && rule.declarations['margin-inline'] === 'auto' && rule.declarations['max-width']));
	}
});

test('profile page: each root is one tt-style and every rule compiles in full', () => {
	for (const root of roots) assert.equal(root.tag, 'tt-style');
	for (const rule of rules) {
		const css = componentStyleRules([rule], 'scope');
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native and draws inside the template's DOM, so a rule that
// reached it (a bare descendant or tag selector) would restyle the native panels.
test('profile page: no rule reaches into native slot content', () => {
	for (const rule of rules)
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.tt[pn]-[a-z-]+/, `${rule.selector} can match native content`);
});

test('profile page: offers every native command, each on a named control', () => {
	const commands = new Set<string>();
	const destinations = new Set<string>();
	walk(roots, (node) => {
		if (node.ttAction !== '$ui') return;
		assert.equal(node.ttActionInputs.op, 'command');
		assert.ok(['a', 'button'].includes(node.tag), `${node.tag} cannot carry a command`);
		// A link keeps a real href, so opening it in a new tab still works.
		if (node.tag === 'a') assert.ok(node.props.href);
		assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
		commands.add(node.ttActionInputs.name);
		if (node.ttActionInputs.name === 'profile.go') destinations.add(node.ttActionInputs.to);
	});
	assert.deepEqual([...commands].sort(), [...NATIVE_COMMANDS].sort());
	assert.deepEqual([...destinations].sort(), ['feed', 'login', 'register', 'settings']);
	for (const name of commands) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), `${name} is not a shell command`);
});

test('profile page: every native part is a slot shown only when it has content', () => {
	const slots: string[] = [];
	walk(roots, (node) => {
		if (node.props?.['data-user-shell-slot']) slots.push(node.props['data-user-shell-slot']);
	});
	assert.deepEqual([...slots].sort(), [...PROFILE_PAGE_SLOT_NAMES].sort());
	for (const name of PROFILE_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	// One `has` flag per part, and every slot sits under its flag.
	assert.equal(PROFILE_PAGE_PARTS.length, PROFILE_PAGE_SLOT_NAMES.length);
	const json = JSON.stringify(roots);
	for (const part of PROFILE_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.profile.has.${part}"`), `${part} is always shown`);
});

test('profile page: each page state has its own branch and the profile parts show only when ready', () => {
	const json = JSON.stringify(roots);
	for (const state of ['anonymous', 'missing', 'loading', 'ready']) assert.ok(json.includes(`"arg":"shell.profile.${state}"`), `${state} has no branch`);
	// The states section holds no native part; every other section draws only inside its ready branch.
	assert.ok(!JSON.stringify(thingtimeProfileStatusComponent.render).includes('data-user-shell-slot'));
	for (const definition of THINGTIME_PROFILE_SECTIONS.filter((entry) => entry !== thingtimeProfileStatusComponent)) {
		const children = (definition.render as Record<string, any>).children[0].children;
		assert.equal(children.length, 1, `${definition.key} draws outside the ready branch`);
		assert.equal(children[0].ttIf.arg, 'shell.profile.ready');
	}
});

test('profile page: every shell value it reads has a default outside the app', () => {
	const paths = new Set<string>();
	walk(roots, (node) => {
		for (const wrapper of ['ttIf', 'ttEach']) if (typeof node[wrapper]?.arg === 'string') paths.add(node[wrapper].arg);
	});
	for (const match of JSON.stringify(roots).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length > 15);
	for (const path of shellPaths) {
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
	}
});

test('profile page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const saved = roots
		.map((root) => {
			const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
			assert.equal(blocks.length, 1);
			const checked = sanitizeWebpageBlocks(blocks);
			assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
			return JSON.stringify(checked);
		})
		.join('');
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of PROFILE_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
});

test('profile page: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(roots.map((root) => root.children), (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children', 'viewBox', 'd', 'x', 'y', 'rx', 'ry', 'width', 'height', 'fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'title'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	for (const { selector } of rules)
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
