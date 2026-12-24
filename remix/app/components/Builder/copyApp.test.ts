import assert from 'node:assert/strict';
import test from 'node:test';
import { THING_ACTIONS } from '~/schemas/thingActions';
import { buildThingEntityMenu } from '../Thingtime/ContextMenu/thingEntityMenu';
import { buildThingsItemMenu } from '../Things/thingsMenuModel';
import { CopyAppError, activationText, appPartsText, copyApp, isCopyableApp, parseCopyAppTarget, previewAppCopy } from './copyApp';

const boundary = (over: Partial<{ current: () => boolean; signal: AbortSignal }> = {}) => ({ actorId: 'actor', current: () => true, signal: new AbortController().signal, ...over });
const ports = (answer: (body: any, init: RequestInit) => Response | Promise<Response>) => {
	const calls: string[] = [];
	return { calls, requireCapability: async (feature: string, version: string) => void calls.push(`${feature}:${version}`),
		fetch: (async (path, init) => { calls.push(String(path)); return answer(JSON.parse(String(init?.body)), init!); }) as typeof fetch };
};

test('the preview and the copy name the app scope, the link key and the account', async () => {
	const preview = ports((body, init) => {
		assert.deepEqual(body, { id: 'page', key: 'link', scope: 'app', preview: true });
		assert.equal(new Headers(init.headers).get('X-Thingtime-Expected-Actor'), 'actor');
		return Response.json({ ok: true, name: 'Rounds', parts: { webpage: 2 }, rowsLeft: 1, leftOut: 2, activations: [] });
	});
	assert.deepEqual(await previewAppCopy({ id: 'page', key: 'link' }, boundary(), preview), { name: 'Rounds', parts: { webpage: 2 }, rowsLeft: 1, leftOut: 2, activations: [] });
	assert.deepEqual(preview.calls, ['api.things-fork:1.11.0', 'api.actions-run:1.7.0', '/api/v1/things/fork']);
	const copy = ports((body) => {
		assert.deepEqual(body, { id: 'page', scope: 'app', activation: false });
		return Response.json({ ok: true, id: 'folder', pageId: 'copied' });
	});
	assert.equal(await copyApp({ id: 'page' }, false, boundary(), copy), '/p/copied');
	assert.equal(await copyApp({ id: 'page' }, true, boundary(), ports((body) => { assert.equal(body.activation, true); return Response.json({ ok: true, id: 'folder' }); })), '/builder?app=folder');
});

test('a refusal keeps every line that says what is missing', async () => {
	const refused = ['2 Actions in this app are not shared with you.'];
	await assert.rejects(previewAppCopy({ id: 'page' }, boundary(), ports(() => Response.json({ ok: false, error: 'You cannot copy this app yet.', refused }, { status: 403 }))),
		(error: unknown) => error instanceof CopyAppError && error.message === 'You cannot copy this app yet.' && error.refused[0] === refused[0]);
});

test('an unanswered copy is never reported as failed or repeated', async () => {
	const lost = ports(() => { throw new TypeError('network'); });
	await assert.rejects(copyApp({ id: 'page' }, false, boundary(), lost), /before the copy was confirmed/);
	assert.equal(lost.calls.filter((call) => call.startsWith('/')).length, 1);
	await assert.rejects(copyApp({ id: 'page' }, false, boundary(), ports(() => Response.json({ ok: true, id: '//elsewhere' }))), /before the copy was confirmed/);
	await assert.rejects(previewAppCopy({ id: 'page' }, boundary(), lost), /try again/);
});

test('another account or a closed dialog stops the request and hides its answer', async () => {
	let current = true;
	const late = ports(() => { current = false; return Response.json({ ok: true, id: 'folder' }); });
	assert.equal(await copyApp({ id: 'page' }, false, boundary({ current: () => current }), late), null);
	const closed = ports(() => assert.fail('no request'));
	assert.equal(await copyApp({ id: 'page' }, false, boundary({ signal: AbortSignal.abort() }), closed), null);
	assert.deepEqual(closed.calls, []);
});

test('the action belongs to pages and app folders on every shared Thing menu', () => {
	const app = { id: 'app', thingtime: ['folder'], folderId: null, crystal: { builderApp: true, name: 'Rounds' }, author: { id: 'owner' } } as any;
	const page = { id: 'page', thingtime: ['webpage'], crystal: {}, author: { id: 'owner' } } as any;
	assert.equal(isCopyableApp(app), true);
	assert.equal(isCopyableApp(page), true);
	for (const other of [{ ...app, folderId: 'app' }, { ...app, crystal: {} }, { ...page, thingtime: ['component'] }, null]) assert.equal(isCopyableApp(other), false);
	const commands = (thing: any, over = {}) => buildThingsItemMenu({ thing, ownerId: 'reader', actCount: 1, clipboardCount: 0, ...over }).sections;
	const clipboard = commands(app).find((section) => section.id === 'clipboard')!;
	assert.deepEqual(clipboard.actions.at(-1), THING_ACTIONS['copy-app']);
	assert.ok(clipboard.actions.some((action) => action.command === 'duplicate'), 'it sits beside the existing copy actions');
	assert.ok(commands(page).flatMap((section) => section.actions).some((action) => action.command === 'copy-app'));
	assert.ok(!commands(app, { actCount: 2 }).flatMap((section) => section.actions).some((action) => action.command === 'copy-app'));
	assert.deepEqual(buildThingEntityMenu({ 'copy-app': true }).sections, [{ id: 'clipboard', label: 'Clipboard', actions: [THING_ACTIONS['copy-app']] }]);
});

test('the dialog reads as sentences and ignores malformed requests', () => {
	assert.equal(appPartsText({ webpage: 2, component: 1, action: 5 }), '2 pages, 1 Component and 5 Actions');
	assert.equal(appPartsText({ webpage: 1 }), '1 page');
	assert.equal(activationText({ page: 'Board', action: 'Roll over', cadence: 'day' }), 'Roll over, once a day when you open Board');
	assert.equal(activationText({ page: 'Board', action: 'Refresh', cadence: 'open' }), 'Refresh, each time you open Board');
	assert.deepEqual(parseCopyAppTarget({ id: 'page', key: '' }), { id: 'page' });
	for (const bad of [null, {}, { id: '' }, { id: '../x' }]) assert.equal(parseCopyAppTarget(bad), null);
});
