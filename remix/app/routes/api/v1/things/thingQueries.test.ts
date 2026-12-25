import assert from 'node:assert/strict';
import test from 'node:test';
import { thingQueries } from './thingQueries';

const ask = (queries: unknown, extra = '') => new Request(`https://x.test/api/v1/things?queries=${encodeURIComponent(typeof queries === 'string' ? queries : JSON.stringify(queries))}${extra}`, { headers: { Authorization: 'Bearer t', Cookie: 'c=1' } });
const id = (request: Request) => new URL(request.url).searchParams.get('id');

test('each read is an ordinary request with the same credentials, answered in order', async () => {
	const seen: string[] = [];
	const response = await thingQueries(ask([{ id: 'a', key: 'k&1' }, { id: 'no' }, { id: 'broken' }, { id: 'fault' }]), async ({ request }) => {
		seen.push([new URL(request.url).search, request.headers.get('Authorization'), request.headers.get('Cookie')].join(' '));
		if (id(request) === 'broken') throw new Error('database');
		if (id(request) === 'fault') return Response.json({}, { status: 503 });
		return Response.json({ id: id(request) }, { status: id(request) === 'no' ? 404 : 200, headers: { 'Access-Control-Allow-Origin': 'https://app.test' } });
	});
	assert.deepEqual(seen, ['?id=a&key=k%261 Bearer t c=1', '?id=no Bearer t c=1', '?id=broken Bearer t c=1', '?id=fault Bearer t c=1']);
	assert.deepEqual(await response.json(), { ok: true, results: [{ status: 200, body: { id: 'a' } }, { status: 404, body: { id: 'no' } }, null, null] });
	assert.deepEqual(['Cache-Control', 'Vary', 'Access-Control-Allow-Origin'].map(name => response.headers.get(name)), ['private, no-store', 'Cookie, Authorization', 'https://app.test']);
});
test('a mixed, nested, empty or malformed batch is refused before any read', async () => {
	const read = async () => assert.fail('no read');
	for (const request of [ask([{ id: 'a' }], '&id=b'), ask([{ id: 'a' }], '&queries=[]'), ask([{ queries: '[]' }]), ask([]), ask({}), ask('nope'), ask(['a']), ask([null]), ask([{ id: 1 }])])
		assert.equal((await thingQueries(request, read)).status, 400);
});
test('a full answer leaves the rest for single reads and never drops one that is large by itself', async () => {
	const body = 'x'.repeat(1_400_000);
	const answer = await (await thingQueries(ask(Array.from({ length: 30 }, (_, index) => ({ id: String(index) }))), async () => Response.json({ body }))).json();
	const read = answer.results.filter(Boolean).length;
	assert.ok(read === 2, String(read));
	const large = await (await thingQueries(ask([{ id: 'a' }]), async () => Response.json({ body: 'x'.repeat(4_000_000) }))).json();
	assert.equal(large.results[0].status, 200);
});
