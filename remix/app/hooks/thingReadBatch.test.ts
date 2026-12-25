import assert from 'node:assert/strict';
import test from 'node:test';
import { readThingsTogether } from './thingReadBatch';

type Query = Record<string, string>;
const yes = async () => {}, no = async () => { throw new Error('older server'); };
const signal = () => new AbortController().signal;
/** A server that records every request; `answer` decides what one read gets. */
const server = (answer: (query: Query) => { status: number; body: unknown } | null, batch?: (queries: Query[]) => Response | Promise<Response>) => {
	const sent: { queries: Query[] | null; query: Query; headers: Headers; signal?: AbortSignal | null }[] = [];
	const transport = (async (url: string, init: RequestInit) => {
		const query = Object.fromEntries(new URL(url, 'https://x.test').searchParams);
		const queries = query.queries ? (JSON.parse(query.queries) as Query[]) : null;
		sent.push({ queries, query, headers: new Headers(init.headers), signal: init.signal });
		if (queries) return batch ? batch(queries) : Response.json({ ok: true, results: queries.map(answer) });
		const one = answer(query) ?? { status: 200, body: { alone: query.id } };
		return Response.json(one.body, { status: one.status });
	}) as typeof fetch;
	return { sent, read: (query: Query, headers: Record<string, string> = { actor: 'a' }, abort = signal(), requireCapability: any = yes) => readThingsTogether({ query, headers, signal: abort, transport, requireCapability }) };
};
const thing = (query: Query) => ({ status: 200, body: { id: query.id } });

test('reads of one moment share one request, equal reads are asked once, and a later read is new', async () => {
	const { sent, read } = server(thing);
	const answers = await Promise.all(['1', '2', '1'].map(id => read({ id })));
	assert.deepEqual(await Promise.all(answers.map(answer => answer.json())), [{ id: '1' }, { id: '2' }, { id: '1' }]);
	assert.deepEqual(sent.map(request => request.queries), [[{ id: '1' }, { id: '2' }]]);
	await read({ id: '1' });
	assert.deepEqual([sent.length, sent[1].query], [2, { id: '1' }], 'nothing is kept, and a lone read is an ordinary request');
});
test('another account, database or origin never shares a request; a link key stays with its own read', async () => {
	const { sent, read } = server(thing);
	await Promise.all([read({ id: '1' }), read({ id: '2', key: 'k' }), read({ id: '1' }, { actor: 'b' }), read({ id: '2' }, { actor: 'b' }), read({ id: '3' }, { actor: 'a', plane: 'x' })]);
	assert.deepEqual(sent.map(request => [request.headers.get('actor'), request.headers.get('plane'), request.queries ?? request.query]).sort(), [
		['a', null, [{ id: '1' }, { id: '2', key: 'k' }]], ['a', 'x', { id: '3' }], ['b', null, [{ id: '1' }, { id: '2' }]]].sort());
});
test('a refused Thing fails alone, with the status and text of a single read', async () => {
	const { sent, read } = server(query => query.id === 'secret' ? { status: 403, body: { ok: false, error: 'No' } } : thing(query));
	const [open, refused] = await Promise.all([read({ id: '1' }), read({ id: 'secret' })]);
	assert.deepEqual([open.status, refused.status, await refused.json()], [200, 403, { ok: false, error: 'No' }]);
	assert.equal(sent.length, 1);
});
test('a failed, broken or partly answered batch, and an older server, ask one by one', async () => {
	for (const batch of [() => Response.json({}, { status: 500 }), () => new Response('<html>'), () => { throw new TypeError('offline'); }, () => Response.json({ ok: true, things: [] })]) {
		const { sent, read } = server(thing, batch);
		assert.deepEqual(await Promise.all((await Promise.all([read({ id: '1' }), read({ id: '2' })])).map(answer => answer.json())), [{ id: '1' }, { id: '2' }]);
		assert.equal(sent.length, 3);
	}
	const partly = server(query => query.id === '2' ? null : thing(query));
	assert.deepEqual(await (await Promise.all([partly.read({ id: '1' }), partly.read({ id: '2' })]))[1].json(), { alone: '2' });
	assert.equal(partly.sent.length, 2);
	const older = server(thing);
	await Promise.all(['1', '2'].map(id => older.read({ id }, { actor: 'a' }, signal(), no)));
	assert.deepEqual(older.sent.map(request => request.queries), [null, null]);
});
test('cancelling one caller leaves the others; cancelling all stops the request', async () => {
	let release = () => {};
	const { sent, read } = server(thing, async queries => { await new Promise<void>(resolve => { release = resolve; }); return Response.json({ ok: true, results: queries.map(thing) }); });
	const first = new AbortController(), second = new AbortController();
	const one = read({ id: '1' }, undefined, first.signal), two = read({ id: '2' }, undefined, second.signal);
	while (!sent.length) await new Promise(resolve => setTimeout(resolve, 5));
	first.abort(new Error('left the page'));
	await assert.rejects(one, /left the page/);
	assert.equal(sent[0].signal!.aborted, false);
	release();
	assert.deepEqual(await (await two).json(), { id: '2' });
	const both = new AbortController();
	const gone = [read({ id: '1' }, undefined, both.signal), read({ id: '2' }, undefined, both.signal)];
	while (sent.length < 2) await new Promise(resolve => setTimeout(resolve, 5));
	both.abort();
	for (const read of await Promise.allSettled(gone)) assert.equal(read.status, 'rejected');
	assert.equal(sent[1].signal!.aborted, true);
	release();
	assert.equal(sent.length, 2, 'no read is sent again for a caller that left');
	await assert.rejects(read({ id: '1' }, undefined, AbortSignal.abort(new Error('before'))), /before/);
});
test('a large set is split over several requests, each with a short address, and nothing is dropped', async () => {
	const { sent, read } = server(thing);
	const ids = Array.from({ length: 500 }, (_, index) => `thing-${index}-${'x'.repeat(40)}`);
	const answers = await Promise.all(ids.map(async id => (await (await read({ id })).json()).id));
	assert.deepEqual(answers, ids);
	assert.ok(sent.length > 1 && sent.length < 20, String(sent.length));
	assert.ok(sent.every(request => encodeURIComponent(JSON.stringify(request.queries)).length < 6000));
});
