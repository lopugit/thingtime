import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SETTINGS_PAGE_ITEMS, SETTINGS_PAGE_SLOT_NAMES, SETTINGS_SIGN_IN_TABS, settingsHairlines, settingsSlotName } from '../../components/Settings/settingsPageItems';
import { SETTINGS_TABS } from '../../components/Settings/settingsTabs';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_SETTINGS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { settingsPageKey, thingtimeSettingsPageComponents } from './settingsPageComponents';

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

const pages = SETTINGS_TABS.map(({ id, label }) => ({ id, label, root: thingtimeSettingsPageComponents[id].render as Record<string, any> }));

test('Settings pages: one per category, each a tt-style root whose every rule compiles in full', () => {
	assert.deepEqual(Object.keys(thingtimeSettingsPageComponents).sort(), SETTINGS_TABS.map(({ id }) => id).sort());
	assert.equal(thingtimeComponentKey(settingsPageKey('security')), 'app-thingtime-settings-security');
	for (const { root } of pages) {
		assert.equal(root.tag, 'tt-style');
		for (const rule of root.props.rules) {
			const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
			assert.ok(css, `rule dropped: ${rule.selector}`);
			const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
			const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
			assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
		}
	}
});

// Slot content is native (each section's controls) and draws inside the
// template's DOM, so a rule that reached it would restyle the native controls.
test('Settings pages: no rule reaches into native slot content', () => {
	for (const rule of pages[0].root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttsp-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Settings pages: each category is a link that switches category, and signed-out pages offer Log in', () => {
	for (const { id, root } of pages) {
		const commands: string[] = [];
		walk(root, (node) => {
			if (node.ttAction !== '$ui') return;
			assert.equal(node.ttActionInputs.op, 'command');
			assert.ok((SHELL_COMMANDS as readonly string[]).includes(node.ttActionInputs.name), `${node.ttActionInputs.name} is not a shell command`);
			assert.ok(textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
			commands.push(node.ttActionInputs.name);
		});
		assert.deepEqual(commands, ['settings.tab', ...(SETTINGS_SIGN_IN_TABS.has(id) ? ['settings.login'] : [])]);
		const each: Record<string, any>[] = [];
		walk(root, (node) => {
			if (node.ttEach) each.push(node.ttEach);
		});
		assert.equal(each.length, 1);
		assert.equal(each[0].arg, 'shell.settings.tabs');
		assert.equal(each[0].keyField, 'id');
		// A real link, so a modified click opens the category in a new tab; its own category is the current one.
		assert.equal(each[0].node.tag, 'a');
		assert.equal(each[0].node.props.href, '{item.href}');
		assert.deepEqual(each[0].node.ttActionInputs, { op: 'command', name: 'settings.tab', id: '{item.id}' });
		assert.deepEqual(each[0].node.props['aria-current'], { ttIf: { arg: 'item.id', equals: id, then: 'page' } });
	}
});

test('Settings pages: every section is a slot under its own flag, in the native order, labelled for the editor', () => {
	for (const { id, label, root } of pages) {
		const slots: string[] = [];
		walk(root, (node) => {
			const name = node.props?.['data-user-shell-slot'];
			if (!name) return;
			slots.push(name);
			assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
		});
		assert.deepEqual(slots, SETTINGS_PAGE_ITEMS[id].map((item) => settingsSlotName(item.id)));
		const json = JSON.stringify(root);
		for (const item of SETTINGS_PAGE_ITEMS[id]) {
			assert.ok(json.includes(`"arg":"shell.settings.has.${item.id}"`), `${item.id} is always shown`);
			if ('eyebrow' in item) assert.ok(json.includes(JSON.stringify(item.eyebrow)), `${item.id} lost its title`);
			if ('anchor' in item && item.anchor) assert.ok(json.includes(`"id":"${item.anchor}"`), `#${item.anchor} deep links lost their target`);
		}
		assert.ok(json.includes(`"aria-label":"${label} settings"`));
	}
	for (const name of SETTINGS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
});

test('Settings items: ids are unique across categories, and the deep-link anchors match the links that point at them', () => {
	const ids = Object.values(SETTINGS_PAGE_ITEMS).flat().map((item) => item.id);
	assert.equal(new Set(ids).size, ids.length);
	assert.equal(new Set(SETTINGS_PAGE_SLOT_NAMES).size, SETTINGS_PAGE_SLOT_NAMES.length);
	const anchors = Object.values(SETTINGS_PAGE_ITEMS).flat().flatMap((item) => ('anchor' in item && item.anchor ? [item.anchor] : []));
	// Lopu/LopuCreditsPanel.tsx LOPU_CREDITS_ANCHOR_ID, the drawer's Lopu rows (#lopu, #secure-vault).
	assert.deepEqual(anchors.sort(), ['lopu', 'lopu-credits', 'secure-vault']);
});

test('Settings hairlines: only between two adjacent shown sections, as the native list draws them', () => {
	const all = Object.fromEntries(Object.values(SETTINGS_PAGE_ITEMS).flat().map((item) => [item.id, true]));
	// Account: Account, Invitations, then the anchored credits (wrapped, so no line either side), then Plan.
	assert.deepEqual(settingsHairlines('account', all), { account: false, invitations: true, lopuCredits: false, plan: false });
	// Signed out: Account and Plan become neighbours.
	assert.deepEqual(settingsHairlines('account', { ...all, invitations: false, lopuCredits: false }), { account: false, plan: true });
	// Connections: the confirmations part is its own box, so neither side gets a line.
	assert.deepEqual(settingsHairlines('connections', all), { apps: false, protections: false, deployments: false });
	assert.deepEqual(settingsHairlines('connections', { ...all, protections: false }), { apps: false, deployments: true });
	// A hidden part (no desktop app) draws no line at all.
	assert.equal(settingsHairlines('things', { ...all, desktop: false }).desktop, undefined);
});

test('Settings pages: every shell value they read has a default outside the app, and the editor example shows every part', () => {
	for (const { root } of pages) {
		const paths = new Set<string>();
		walk(root, (node) => {
			for (const wrapper of ['ttIf', 'ttEach']) if (typeof node[wrapper]?.arg === 'string') paths.add(node[wrapper].arg);
		});
		for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
		for (const path of [...paths].filter((entry) => entry.startsWith('shell.'))) {
			const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
			assert.notEqual(value, undefined, `${path} has no default`);
			// Lines depend on what shows; everything else is on the editor's canvas to select.
			if (path.startsWith('shell.settings.line.')) continue;
			const example = path.split('.').slice(2).reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_SETTINGS);
			assert.ok(Array.isArray(example) ? example.length : example, `${path} is empty on the editor canvas`);
		}
	}
});

test('Settings pages: expand into editable blocks that pass the page gate and keep their slots and commands', () => {
	for (const { id, root } of pages) {
		let index = 0;
		const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
		assert.equal(blocks.length, 1);
		const checked = sanitizeWebpageBlocks(blocks);
		assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
		const saved = JSON.stringify(checked);
		assert.ok(saved.includes('settings.tab'), `${id}: the category links lost their command`);
		assert.ok(saved.includes('shell.settings.tabs'), `${id}: the categories lost their list`);
		for (const item of SETTINGS_PAGE_ITEMS[id]) assert.ok(saved.includes(`"data-user-shell-slot":"${settingsSlotName(item.id)}"`), `${id}: ${item.id} slot lost`);
	}
});

test('Settings pages: every attribute they write and every selector they rely on survives the render policy', () => {
	for (const { root } of pages) {
		walk(root.props.children, (node) => {
			if (typeof node.tag !== 'string' || !node.props) return;
			for (const name of Object.keys(node.props)) {
				if (['className', 'style', 'children', 'title'].includes(name)) continue;
				assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
			}
		});
	}
	for (const { selector } of pages[0].root.props.rules as { selector: string }[])
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
