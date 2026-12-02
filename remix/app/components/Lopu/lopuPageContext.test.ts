import assert from 'node:assert/strict';
import test from 'node:test';
import { LOPU_PAGE_LIST_MAX_CHARS, lopuPageReference, lopuPageReferences, lopuPagesPromptText } from '~/utils/lopuPageContext';
import { buildLopuContext } from './useLopuChat';
import { createApiCapabilitiesManifest } from '~/docs/apiDocs';
import { thingtimeCapabilityManifest, capabilitySatisfies } from '~/api/utils/capabilities/thingtimeCapabilities';

test('page context strips bearer fragments and unknown query credentials; preserves navigation', () => {
 assert.deepEqual(lopuPageReference({ url: '/things?q=notes&token=secret#bearer', title: 'Notes' }), { url: '/things?q=notes', title: 'Notes' });
 for (const url of ['//evil.test', '/\\evil.test', 'javascript:alert(1)', '/invite#secret', '/oauth/callback?code=secret', '/api/v1/auth']) assert.equal(lopuPageReference({url}), null, url);
 assert.deepEqual(lopuPageReferences([{url:'/feed',title:'Feed'},{url:'/feed',title:'Duplicate'}]), [{url:'/feed',title:'Feed'}]);
 // No fixed ceiling: the count is the account's lopuPagesPerMessage tier allowance (server-enforced).
 assert.equal(lopuPageReferences(Array.from({length:250},(_,i)=>({url:`/p/${i}`}))).length, 250);
});
test('opting out removes route, builder and selected block while keeping explicit page links', () => {
 const context = buildLopuContext({ route:'/builder', selectedBlockId:'block', viewport:'desktop', pages:[{url:'/feed',title:'Feed'}] }, false);
 assert.deepEqual(context, {viewport:'desktop',pages:[{url:'/feed',title:'Feed'}]});
});
test('both API manifests advertise page context and the requirement rejects older servers', () => {
 const legacy = createApiCapabilitiesManifest().features['api.lopu-chats-reply'];
 const discovery = thingtimeCapabilityManifest('https://thingtime.test').features['api.lopu-chats-reply'].version;
 assert.equal(legacy, discovery);
 assert.equal(capabilitySatisfies(legacy, '1.12.0'), true);
 assert.equal(capabilitySatisfies(discovery, '1.12.0'), true);
 for (const version of ['', '1.10.0', '2.0.0']) assert.equal(capabilitySatisfies(version,'1.12.0'),false);
 assert.equal(capabilitySatisfies('1.14.0','1.12.0'),true);
});

test('the page list fits the model context; pages past the budget are counted, never dropped silently', () => {
 assert.equal(lopuPagesPromptText([]), '');
 const few = lopuPagesPromptText([{ url: '/feed', title: 'Feed' }]);
 assert.match(few, /"url":"\/feed"/); assert.doesNotMatch(few, /more attached page/);
 const pages = Array.from({ length: 2000 }, (_, index) => ({ url: `/p/${index}`, title: `Page ${index}` }));
 const text = lopuPagesPromptText(pages);
 const listed = (text.match(/"url":"/g) || []).length;
 assert.ok(listed > 100 && listed < 2000);
 assert.ok(text.length < LOPU_PAGE_LIST_MAX_CHARS + 400);
 assert.match(text, new RegExp(`${2000 - listed} more attached page links are saved with the message`));
});
