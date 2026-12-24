import assert from 'node:assert/strict';
import test from 'node:test';
import { feedFilterClauses, parseFeedFilter } from './feedFilter';

const parsed = (value: unknown) => {
  const result = parseFeedFilter(value);
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.ok ? result.filter : null;
};

test('no rules is no filter and adds nothing to the feed query', () => {
  for (const empty of [undefined, null, {}, { tags: {} }, { tags: null }, { tags: { include: [] }, types: { exclude: [] } }]) {
    assert.equal(parsed(empty), null);
  }
  assert.deepEqual(feedFilterClauses(null), []);
  assert.deepEqual(feedFilterClauses(undefined), []);
});

test('tags use their stored spelling, duplicates merge and long lists stay whole', () => {
  assert.deepEqual(parsed({ tags: { include: [' Agent-Screenshots ', 'agent-screenshots', 'cafe\u0301'] } }), {
    tags: { include: ['agent-screenshots', 'café'] }
  });
  const many = Array.from({ length: 5000 }, (_, index) => `tag${index}`);
  assert.deepEqual(parsed({ tags: { exclude: many } }), { tags: { exclude: many } });
});

test('a rule that cannot hold is refused, never dropped', () => {
  for (const bad of [
    'tags',
    [],
    { circles: { include: ['public'] } },
    { tags: ['garden'] },
    { tags: { only: ['garden'] } },
    { tags: { include: 'garden' } },
    { tags: { include: ['  '] } },
    { authors: { include: [{ $ne: null }] } },
    { types: { include: ['video'] } },
    { tags: { include: ['Garden'], exclude: ['garden'] } }
  ]) {
    const result = parseFeedFilter(bad);
    assert.equal(result.ok, false, JSON.stringify(bad));
    if (result.ok === false) assert.equal(result.status, 400);
  }
});

test('every field becomes its own clause, so each one only narrows', () => {
  assert.deepEqual(
    feedFilterClauses(
      parsed({
        tags: { include: ['a', 'b'], exclude: ['c'] },
        authors: { include: ['one'], exclude: ['two'] },
        types: { include: ['image'], exclude: ['text'] },
        subspaces: { include: ['s1'], exclude: ['s2'] }
      })
    ),
    [
      { tags: { $in: ['a', 'b'] } },
      { tags: { $nin: ['c'] } },
      { ownerId: { $in: ['one'] } },
      { ownerId: { $nin: ['two'] } },
      { 'crystal.subspaceId': { $in: ['s1'] } },
      { 'crystal.subspaceId': { $nin: ['s2'] } },
      { $or: [{ 'crystal.type': { $in: ['image'] } }, { type: { $in: ['image'] } }] },
      { 'crystal.type': { $nin: ['text'] }, type: { $nin: ['text'] } }
    ]
  );
});
