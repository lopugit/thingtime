import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { waitToRetry } from '../../../tests/waitToRetry';

// The saved filter through the real API: it chooses the posts of the feed, it
// never shows a post the viewer cannot open, and nobody else ever reads it.
// Needs a disposable stack in TT_SHARED_TEST_URL.
const base = process.env.TT_SHARED_TEST_URL;
type Json = Record<string, any>;
type Person = { cookie: string; username: string; id: string };

const request = async (path: string, person?: Person, body?: Json): Promise<{ status: number; data: Json }> => {
  for (;;) {
    const response = await fetch(new URL(path, base), {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(person ? { Cookie: person.cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (response.status !== 429) return { status: response.status, data: await response.json() };
    await waitToRetry(response);
  }
};
const signUp = async (): Promise<Person> => {
  const username = `draws${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const response = await fetch(`${base}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email: `${username}@example.invalid`, password: `${randomUUID()}Aa1!` })
  });
  assert.equal(response.ok, true, `sign-up ${response.status}`);
  const cookie = response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  return { cookie, username, id: (await response.json()).user.id };
};

test('a feed algorithm draws only from the posts its filter names', { skip: !base && 'Set TT_SHARED_TEST_URL to a disposable stack' }, async (t) => {
  assert.match(new URL(base!).hostname, /^(127\.0\.0\.1|localhost)$/);
  const owner = await signUp(), other = await signUp();
  const shots = `shots-${randomUUID()}`, garden = `garden-${randomUUID()}`;
  const post = async (person: Person, tags: string[], acl: string[], crystal: Json = {}) => {
    const { status, data } = await request('/api/v1/things', person, { thingtime: ['post'], crystal: { type: 'text', text: 'Made up', ...crystal }, tags, acl });
    assert.equal(status, 200, JSON.stringify(data));
    return data.post.id as string;
  };
  const slug = `f_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const subspace = (await request('/api/v1/subspaces', other, { slug, name: 'Closed', access: 'private' })).data.subspace;
  const mine = await post(owner, [shots], ['tt:user']);
  const mixed = await post(owner, [shots, garden], ['tt:all']);
  const theirs = await post(other, [garden], ['tt:all']);
  const theirPrivate = await post(other, [shots], ['tt:user']);
  const theirClosed = await post(other, [shots], ['tt:all'], { subspaceId: subspace.id });
  const every = [mine, mixed, theirs, theirPrivate, theirClosed];

  const create = async (person: Person, body: Json) => {
    const { status, data } = await request('/api/v1/algorithms', person, { name: 'Made up', ...body });
    assert.equal(status, 200, JSON.stringify(data));
    return data.algorithm as Json;
  };
  const read = async (person: Person, algorithm: string) => {
    const { status, data } = await request(`/api/v1/things/feed?limit=50&algorithm=${algorithm}`, person);
    assert.equal(status, 200, JSON.stringify(data));
    return data;
  };
  const seen = async (person: Person, algorithm: string) => {
    const ids = (await read(person, algorithm)).posts.map((entry: Json) => entry.id);
    return every.filter((id) => ids.includes(id));
  };

  const filtered = await create(owner, { filter: { tags: { include: [shots.toUpperCase()] } } });
  await t.test('include, and a viewer never gains a post', async () => {
    assert.deepEqual(filtered.filter, { tags: { include: [shots] } });
    const page = await read(owner, filtered.id);
    assert.deepEqual(page.posts.map((entry: Json) => entry.id).sort(), [mine, mixed].sort());
    assert.equal(page.filtered, true);
    const named = await create(owner, { filter: { authors: { include: [`@${other.username}`] }, subspaces: { include: [subspace.id] } } });
    assert.deepEqual((await read(owner, named.id)).posts, []);
    assert.deepEqual(await seen(owner, (await create(owner, { filter: { authors: { include: [other.id] } } })).id), [theirs]);
  });
  await t.test('a member’s post in a private subspace shows in both scopes, to members only', async () => {
    const room = (await request('/api/v1/subspaces', other, { slug: `r_${randomUUID().replace(/-/g, '').slice(0, 12)}`, name: 'Room', access: 'private' })).data.subspace;
    const inRoom = await post(other, [shots], ['tt:all'], { subspaceId: room.id });
    const untagged = await post(other, [garden], ['tt:all'], { subspaceId: room.id });
    const feed = async (scope: string, more = '') =>
      (await request(`/api/v1/things/feed?limit=50&algorithm=${filtered.id}&scope=${scope}${more}`, owner)).data.posts.map((entry: Json) => entry.id);
    assert.equal((await feed('all')).includes(inRoom), false, 'not before joining');
    const added = await request('/api/v1/subspaces/members', other, { id: room.id, userId: owner.id, action: 'add' });
    assert.equal(added.status, 200, JSON.stringify(added.data));
    assert.deepEqual((await feed('all')).sort(), [mine, mixed, inRoom].sort());
    assert.deepEqual(await feed('subspaces'), [inRoom]);
    const bySubspace = await create(owner, { filter: { subspaces: { include: [room.id] } } });
    assert.deepEqual((await read(owner, bySubspace.id)).posts.map((entry: Json) => entry.id).sort(), [inRoom, untagged].sort());
    const removed = await request('/api/v1/subspaces/members', other, { id: room.id, userId: owner.id, action: 'remove' });
    assert.equal(removed.status, 200, JSON.stringify(removed.data));
    assert.equal((await feed('all')).includes(inRoom), false, 'not after leaving');
    assert.deepEqual((await read(owner, bySubspace.id)).posts, []);
  });
  await t.test('the active algorithm applies its filter, and Latest does not', async () => {
    assert.equal((await request('/api/v1/algorithms/active', owner, { algorithmId: filtered.id })).status, 200);
    assert.deepEqual((await read(owner, '')).posts.map((entry: Json) => entry.id).sort(), [mine, mixed].sort());
    assert.deepEqual(await seen(owner, 'latest'), [mine, mixed, theirs]);
  });
  await t.test('exclude wins, types and people resolve, and null clears', async () => {
    const update = (filter: unknown) => request('/api/v1/algorithms/update', owner, { id: filtered.id, filter });
    assert.equal((await update({ tags: { include: [shots], exclude: [garden] } })).status, 200);
    assert.deepEqual(await seen(owner, filtered.id), [mine]);
    const people = await update({ authors: { exclude: [`@${other.username}`] } });
    assert.deepEqual(people.data.algorithm.filter, { authors: { exclude: [other.id] } });
    assert.deepEqual(people.data.algorithm.filterAuthors, { [other.id]: `@${other.username}` });
    assert.deepEqual(await seen(owner, filtered.id), [mine, mixed]);
    assert.equal((await update({ types: { exclude: ['text'] } })).status, 200);
    assert.deepEqual(await seen(owner, filtered.id), []);
    assert.equal((await update({ authors: { include: ['@nobody-has-this-name'] } })).status, 400);
    assert.equal((await update({ tags: 'x' })).status, 400);
    assert.equal((await update(null)).data.algorithm.filter, null);
    assert.equal((await request('/api/v1/algorithms/update', other, { id: filtered.id, filter: null })).status, 404);
  });
  await t.test('an algorithm without a filter behaves as before', async () => {
    const plain = await create(owner, {});
    assert.equal(plain.filter, null);
    const page = await read(owner, plain.id);
    assert.deepEqual([page.ranked, page.filtered], [true, false]);
    assert.deepEqual(await seen(owner, plain.id), [mine, mixed, theirs]);
  });
  await t.test('sharing and listing never disclose the filter', async () => {
    const name = `Secret ${randomUUID()}`;
    const secret = await create(owner, { name, filter: { tags: { include: [shots] }, subspaces: { exclude: [subspace.id] } } });
    assert.equal((await request('/api/v1/algorithms/update', owner, { id: secret.id, listed: true })).status, 200);
    const preview = await request(`/api/v1/algorithms/shared?id=${secret.id}`);
    const listed = await request(`/api/v1/algorithms/search?q=${encodeURIComponent(name)}`);
    assert.equal(listed.data.algorithms.length, 1);
    const copy = await create(other, { branchFrom: secret.id });
    for (const answer of [preview.data, listed.data, { ...copy, filter: undefined, filterAuthors: undefined }]) assert.doesNotMatch(JSON.stringify(answer), /filter|shots-/);
    assert.equal(copy.filter, null);
    assert.equal((await read(other, copy.id)).filtered, false);
    assert.equal((await request(`/api/v1/things/feed?algorithm=${secret.id}`, other)).status, 404);
    assert.equal((await request(`/api/v1/things?id=${secret.id}`, other)).data.thing, undefined);
    const own = await create(owner, { branchFrom: secret.id });
    assert.deepEqual(own.filter, secret.filter, 'the owner’s own branch keeps it');
    assert.equal((await create(owner, { branchFrom: secret.id, filter: null })).filter, null);
  });
});
