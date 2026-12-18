import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { FEED_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_FEED, FEED_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeFeedPageComponent } from './feedPageComponent';

// What a person can do on the native feed (Feed/Feed.tsx) outside its native
// parts. The Builder page must offer the same set.
const NATIVE_COMMANDS = ['feed.shared.branch', 'feed.shared.dismiss', 'feed.tag.clear', 'feed.scope.toggle', 'feed.more'];
// Drawn on every feed whatever the viewer has: the scroll sentinel and the posts.
const ALWAYS = ['feed-sentinel', 'feed-post'];

const root = thingtimeFeedPageComponent.render as Record<string, any>;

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

test('Feed page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeFeedPageComponent.key), 'app-thingtime-feed');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the post cards) and draws inside the template's DOM,
// so a rule that reached it would restyle the native views.
test('Feed page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttf-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Feed page: offers every native command, each on a named control', () => {
	const commands = new Set<string>();
	walk(root, (node) => {
		if (node.ttAction !== '$ui') return;
		assert.equal(node.ttActionInputs.op, 'command');
		assert.equal(node.tag, 'button', `${node.tag} cannot carry a command`);
		assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
		// The commands take no input: each names one of the feed's own controls.
		assert.deepEqual(Object.keys(node.ttActionInputs).sort(), ['name', 'op']);
		commands.add(node.ttActionInputs.name);
	});
	assert.deepEqual([...commands].sort(), [...NATIVE_COMMANDS].sort());
	for (const name of commands) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), `${name} is not a shell command`);
});

test('Feed page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		if (name !== 'feed-sentinel') assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	assert.deepEqual([...slots].sort(), [...FEED_PAGE_SLOT_NAMES].sort());
	for (const name of FEED_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	// One `has` flag per optional part, and every optional slot sits under its flag.
	assert.equal(FEED_PAGE_PARTS.length, FEED_PAGE_SLOT_NAMES.length - ALWAYS.length);
	const json = JSON.stringify(root);
	for (const part of FEED_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.feed.has.${part}"`), `${part} is always shown`);
});

test('Feed page: each post is one repeated slot over shell.feed.posts, keyed by the post id, before the loading cards and Load more', () => {
	const each: Record<string, any>[] = [];
	walk(root, (node) => {
		if (node.ttEach) each.push(node.ttEach);
	});
	assert.deepEqual(
		each.map((entry) => entry.arg),
		['shell.feed.posts']
	);
	assert.equal(each[0].keyField, 'id');
	assert.equal(each[0].node.props['data-user-shell-slot'], 'feed-post');
	assert.equal(each[0].node.props['data-user-shell-key'], '{item.id}');
	// The posts, then loading cards, the empty message, the sentinel and Load more, in one column.
	const list = JSON.stringify(root);
	const order = ['"arg":"shell.feed.posts"', 'shell.feed.has.loading', 'shell.feed.empty.visible', '"data-user-shell-slot":"feed-sentinel"', '"arg":"shell.feed.more"'].map((marker) => list.indexOf(marker));
	assert.ok(order.every((index) => index > 0));
	assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('Feed page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	const choices = new Set<string>();
	walk(root, (node) => {
		for (const wrapper of ['ttIf', 'ttEach']) if (typeof node[wrapper]?.arg === 'string') paths.add(node[wrapper].arg);
		for (const attribute of ['aria-pressed', 'aria-disabled']) if (typeof node.props?.[attribute]?.ttIf?.arg === 'string') choices.add(node.props[attribute].ttIf.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length > 12);
	for (const path of shellPaths) {
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		// Every message, control and native part is on the editor's canvas to
		// select, except the transient busy state and the pressed/disabled looks.
		if (choices.has(path) || path === 'shell.feed.shared.busy') continue;
		const example = path.split('.').slice(2).reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_FEED);
		assert.ok(Array.isArray(example) ? example.length : example, `${path} is empty on the editor canvas`);
	}
});

test('Feed page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of FEED_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-shell-key":"{item.id}"'), 'the post slot lost its key');
	assert.ok(saved.includes('shell.feed.posts'), 'the posts lost their list');
});

test('Feed page: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(root.props.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children', 'title'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	for (const { selector } of root.props.rules as { selector: string }[])
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
