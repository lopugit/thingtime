import assert from 'node:assert/strict';
import test from 'node:test';

import { clearRetiredSharedCookie, otherHintOrigins } from '../auth/accountHints';
import { deriveWebAuthnParams } from '../auth/passkeys';
import { resolveStatusTarget } from '../health/statusTarget';
import { withoutSiblingSiteCookies } from './siblingSiteRequests';

const sent = (headers: Record<string, string>) =>
	withoutSiblingSiteCookies(new Request('https://thingtime.com/api/v1/things', { method: 'POST', body: '{}', headers: { Cookie: 'tt_auth=x', Authorization: 'Bearer t', ...headers } }));

test('a request from a page on a name that is not Thingtime runs without the visitor’s cookies', async () => {
	for (const headers of [{ Origin: 'https://ada.u.thingtime.com' }, { Origin: 'https://u.thingtime.com' }, { Origin: 'https://unlisted.thingtime.com' }, { Origin: 'null', 'Sec-Fetch-Site': 'same-site' }]) {
		const request = sent(headers);
		assert.equal(request.headers.get('Cookie'), null);
		assert.equal(request.headers.get('Authorization'), 'Bearer t');
		assert.equal(await request.text(), '{}');
	}
});

test('every other request keeps them', () => {
	for (const headers of [{}, { Origin: 'https://thingtime.com' }, { Origin: 'https://dev.thingtime.com' }, { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'nonsense' }]) {
		assert.equal(sent(headers as Record<string, string>).headers.get('Cookie'), 'tt_auth=x');
	}
});

test('a deployment on an unlisted name still serves its own pages', () => {
	const own = new Request('https://unlisted.thingtime.com/api/v1/things', { headers: { Cookie: 'tt_auth=x', Origin: 'https://unlisted.thingtime.com' } });
	assert.equal(withoutSiblingSiteCookies(own).headers.get('Cookie'), 'tt_auth=x');
});

test('it copies the server\u2019s request facade, which the Request constructor refuses', () => {
	const real = new Request('https://thingtime.com/api/v1/things', { headers: { Cookie: 'tt_auth=x', Origin: 'https://ada.u.thingtime.com' } });
	const facade = Object.create(Request.prototype, {
		url: { value: real.url }, method: { value: 'GET' }, headers: { value: real.headers }, body: { value: null }, signal: { value: real.signal }
	}) as Request;
	assert.equal(withoutSiblingSiteCookies(facade).headers.get('Cookie'), null);
});

test('only a Thingtime host uses the shared passkey identity', () => {
	const rpID = (host: string) => deriveWebAuthnParams(new Request(`https://${host}/login`)).rpID;
	assert.equal(rpID('dev.thingtime.com'), 'thingtime.com');
	assert.equal(rpID('pr-7.previews.dev.thingtime.com'), 'thingtime.com');
	assert.equal(rpID('ada.u.thingtime.com'), 'ada.u.thingtime.com');
});

test('the status panel never calls a user\u2019s server', () => {
	const target = (origin: string) => resolveStatusTarget(new Request(`https://thingtime.com/api/v1/health/nitro?targetOrigin=${encodeURIComponent(origin)}`));
	assert.doesNotThrow(() => target('https://dev.thingtime.com'));
	assert.throws(() => target('https://ada.u.thingtime.com'));
});

test('account suggestions ask built-in origins only, and the old shared cookie is removed', async () => {
	const at = (host: string, cookie = 'tt_hints=x') => new Request(`https://${host}/`, { headers: { Cookie: cookie } });
	assert.deepEqual(otherHintOrigins(at('thingtime.com')), []);
	assert.deepEqual(otherHintOrigins(at('dev.thingtime.com')), ['https://thingtime.com']);
	assert.deepEqual(otherHintOrigins(at('pr-7.previews.dev.thingtime.com')), ['https://thingtime.com', 'https://dev.thingtime.com']);
	assert.deepEqual(otherHintOrigins(at('ada.u.thingtime.com')), []);
	assert.match((await clearRetiredSharedCookie(at('thingtime.com'))) ?? '', /^tt_hints=;.*Max-Age=0.*Domain=thingtime\.com|^tt_hints=;.*Domain=thingtime\.com.*Max-Age=0/);
	assert.equal(await clearRetiredSharedCookie(at('thingtime.com', 'tt_auth=x')), null);
});
