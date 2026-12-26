import assert from 'node:assert/strict';
import test from 'node:test';
import { thingtimeNotificationsPageComponent } from './notificationsPageComponent';
import { savedPageAdditions, withSavedPageAdditions } from './savedPageAdditions';

const ROWS = 'shell.notificationsPage.rows';
const walk = (node: unknown, visit: (node: Record<string, any>) => void): void => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node as Record<string, any>);
	for (const value of Object.values(node)) walk(value, visit);
};
// The notifications Component as a copy saved before 25 December 2026 has it.
const oldRender = (): Record<string, any> => {
	const copy = structuredClone(thingtimeNotificationsPageComponent.render) as Record<string, any>;
	walk(copy, (node) => {
		if (node.ttEach?.arg === ROWS) node.ttEach.node = node.ttEach.node.children[0];
	});
	copy.props.rules = copy.props.rules.filter((rule: { selector: string }) => !/ttnt-(entry|turn-off|turned-off)/.test(rule.selector));
	return copy;
};
const component = (id: string, render: unknown) => ({ id, crystal: { name: 'Notifications page', render }, updatedAt: '2026-12-20T00:00:00.000Z' });

test('saved page additions: an old notifications copy gains the link, by Component id, without changing what is saved', () => {
	const old = component('c-old', oldRender()), other = component('c-other', { tag: 'p', children: ['Hello'] });
	const stored = { 'ref-a': old, 'ref-b': old, 'ref-c': other, 'ref-gone': null };
	const before = JSON.stringify(stored);
	const additions = savedPageAdditions('thingtime-notifications', stored);
	assert.deepEqual(Object.keys(additions.renders), ['c-old']);
	assert.equal(additions.added.length, 1);
	assert.match(additions.added[0], /Don’t show again/);
	assert.ok(JSON.stringify(additions.renders['c-old']).includes('notifications.turn-off'));

	const drawn = withSavedPageAdditions(stored, additions.renders);
	assert.equal(JSON.stringify(stored), before, 'the stored Components are not changed');
	assert.equal(drawn['ref-a']?.crystal.render, additions.renders['c-old']);
	assert.equal(drawn['ref-b']?.crystal.render, additions.renders['c-old']);
	assert.equal(drawn['ref-a']?.crystal.name, 'Notifications page');
	assert.equal(drawn['ref-a']?.updatedAt, old.updatedAt, 'the save fence stays that of the stored copy');
	assert.equal(drawn['ref-c'], other);
	assert.equal(drawn['ref-gone'], null);
	// Saved with the addition, it needs nothing more.
	assert.deepEqual(savedPageAdditions('thingtime-notifications', drawn).renders, {});
});

test('saved page additions: nothing for a current copy, another page or a page with no Components', () => {
	const current = { ref: component('c', thingtimeNotificationsPageComponent.render) };
	const none = savedPageAdditions('thingtime-notifications', current);
	assert.deepEqual(none, { renders: {}, added: [] });
	assert.equal(withSavedPageAdditions(current, none.renders), current, 'the same object, so nothing draws again');
	const old = { ref: component('c', oldRender()) };
	for (const key of ['thingtime-settings-notifications', 'someone-elses-page', '', 'constructor', '__proto__', undefined, null, 7]) assert.deepEqual(savedPageAdditions(key, old).renders, {}, String(key));
	assert.deepEqual(savedPageAdditions('thingtime-notifications', {}).renders, {});
	assert.deepEqual(savedPageAdditions('thingtime-notifications', null).renders, {});
	assert.deepEqual(savedPageAdditions('thingtime-notifications', { ref: null, bare: { id: 'c' } }).renders, {});
});
