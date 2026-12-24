import assert from 'node:assert/strict';
import { test } from 'node:test';
import { componentPageHref } from '~/components/Builder/componentNavigation';
import { sharePathForThing } from '~/components/Sharing/audienceCore';
import { buildThingsItemMenu } from '~/components/Things/thingsMenuModel';
import type { ThingsThing } from '~/components/Things/thingsCore';
import { MAX_URL_PART_CHARS, PROTECTED_THINGTIME } from '~/schemas/registry';
import { socialMetaFromPreview } from '../meta/socialMeta';
import { socialPreviewFromPublicWebpage } from '../meta/socialPreview';
import { createUrlNamesHandler } from '~/routes/api/v1/things/url-names/_url-names';
import { urlNameDocument } from './urlNameRows';
import { addressReferences, normalizeUrlName, parseOwnedUrlName, parseThingAddress, thingReferenceOf, urlNamePath, urlNameProblem } from './urlNameRules';

const ID = '7f1b1c52-3d0e-4d2e-9d5c-0d6f3e2a1b4c';

test('a name is a slug that no id form can be', () => {
	for (const name of ['route-planner', 'a', '2026', 'x'.repeat(MAX_URL_PART_CHARS)]) assert.equal(urlNameProblem(name), null, name.slice(0, 20));
	for (const name of ['', 'Route', 'a b', 'a--b', '-a', 'a_b', 'a/b', 'a.b', '$a', ID, 'a'.repeat(24), '0'.repeat(32), 'x'.repeat(MAX_URL_PART_CHARS + 1)]) assert.ok(urlNameProblem(name), name.slice(0, 40));
	assert.equal(normalizeUrlName('  Route-Planner '), 'route-planner');
	assert.equal(normalizeUrlName({ $ne: null }), '');
});

test('references and addresses', () => {
	assert.deepEqual(parseOwnedUrlName('Ada/route-planner'), { username: 'ada', name: 'route-planner' });
	for (const reference of ['route-planner', '/a', 'ada/', 'ada/b/c', `ada/${ID}`, ID]) assert.equal(parseOwnedUrlName(reference), null, reference);
	assert.equal(thingReferenceOf({ id: ID }), ID);
	assert.equal(thingReferenceOf({ username: 'ada', name: 'route-planner' }), 'ada/route-planner');
	assert.equal(thingReferenceOf({}), undefined);
	assert.equal(urlNamePath(['webpage'], 'route-planner'), '/p/route-planner');
	assert.equal(urlNamePath(['data'], 'notes', 'ada'), '/thing/ada/notes');
});

test('a path is read as one address, with or without a username', () => {
	assert.deepEqual(parseThingAddress(`/thing/${ID}`), { base: 'thing', reference: ID });
	assert.deepEqual(parseThingAddress('/p/ada/route-planner/'), { base: 'p', reference: 'ada/route-planner' });
	assert.deepEqual(parseThingAddress('/thing/ada%2Froute-planner'), { base: 'thing', reference: 'ada/route-planner' });
	for (const path of ['/p/', '/p', '/post/ada/note', '/p/a/b/c', '/profile/ada', '/x/p/ada', '/thing/%E0%A4%A']) assert.equal(parseThingAddress(path), null, path);
});

test('the owner sees the address that opens for everybody', () => {
	assert.deepEqual(addressReferences(ID, 'route-planner', 'ada'), ['ada/route-planner', 'route-planner', ID]);
	assert.deepEqual(addressReferences(ID, undefined, 'ada'), [ID]);
});

test('a shared link uses the full name, except for a Thing that opens by its exact link', () => {
	const page = { id: ID, thingtime: ['webpage'], urlName: 'route-planner', author: { username: 'ada' } };
	assert.equal(sharePathForThing({ ...page, acl: ['tt:all'] }), '/p/ada/route-planner');
	assert.equal(sharePathForThing({ ...page, acl: ['tt:hidden'] }), `/p/${ID}`);
	assert.equal(sharePathForThing({ ...page, urlName: undefined, acl: ['tt:all'] }), `/p/${ID}`);
});

test('the canonical address of a public page is its full name, from any address', () => {
	const result = (urlName?: string) => ({ ok: true, page: { id: ID, thingtime: ['webpage'], acl: ['tt:all'], crystal: { name: 'Route planner', blocks: [] }, author: { id: 'ada', username: 'ada' }, urlName } }) as unknown as Parameters<typeof socialPreviewFromPublicWebpage>[1];
	const canonical = (path: string, urlName?: string) => {
		const meta = socialMetaFromPreview('https://thingtime.test', socialPreviewFromPublicWebpage(path, result(urlName)));
		assert.equal(meta.tags.find((tag) => tag.key === 'og:url')?.content, meta.canonical);
		return meta.canonical;
	};
	assert.equal(canonical(`/p/${ID}`, 'route-planner'), 'https://thingtime.test/p/ada/route-planner');
	assert.equal(canonical('/p/route-planner', 'route-planner'), 'https://thingtime.test/p/ada/route-planner');
	assert.equal(canonical(`/p/${ID}`), `https://thingtime.test/p/${ID}`);
});

test('local navigation keeps the name in the address', () => {
	for (const pathname of ['/p/route-planner', '/p/ada/route-planner', `/p/${ID}`]) {
		assert.equal(componentPageHref(ID, { pathname, search: '' }, `/p/${ID}?tab=map`), `${pathname}?tab=map`);
		assert.equal(componentPageHref(ID, { pathname, search: '' }, '?tab=map'), `${pathname}?tab=map`);
		assert.equal(componentPageHref(ID, { pathname, search: '' }, '/p/another'), '/p/another');
	}
});

test('the owner of one Thing gets the action', () => {
	const thing = { id: ID, thingtime: ['webpage'], author: { id: 'ada', username: 'ada' }, crystal: {}, acl: ['tt:user'], tags: [] } as unknown as ThingsThing;
	const offered = (ownerId: string, actCount = 1) => buildThingsItemMenu({ thing, actCount, clipboardCount: 0, ownerId, locationSearch: '' } as Parameters<typeof buildThingsItemMenu>[0]).sections.some((section) => section.actions.some((action) => action.command === 'url-name'));
	assert.deepEqual([offered('ada'), offered('ada', 2), offered('bob')], [true, false, false]);
});

test('the stored row is protected and holds its key at the root only', () => {
	assert.ok((PROTECTED_THINGTIME as readonly string[]).includes('url-name'));
	const row = urlNameDocument({ ownerId: 'ada', name: 'route-planner', targetId: ID, now: new Date(0) });
	assert.equal(row.uniqueKeys.length, 1);
	assert.deepEqual([row.acl, row.targetId, row.storageClass, row.crystal], [['tt:user'], ID, 'control', { name: 'route-planner', setAt: '1970-01-01T00:00:00.000Z' }]);
});

test('apps and other origins cannot manage names', async () => {
	const refuse = async () => assert.fail('must not run');
	const handler = (actor: unknown) => createUrlNamesHandler({ resolveActor: async () => actor, enforceRateLimit: async () => ({ allowed: true }), listUrlNames: refuse, setUrlName: refuse, releaseUrlName: refuse } as never);
	const post = (headers: Record<string, string> = {}) => new Request('https://thingtime.test/api/v1/things/url-names', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}' });
	assert.equal((await handler({ kind: 'app' })({ request: post() })).status, 403);
	assert.equal((await handler({ kind: 'anonymous' })({ request: post() })).status, 401);
	assert.equal((await handler({ kind: 'anonymous' })({ request: post({ Origin: 'https://other.test' }) })).status, 403);
});
