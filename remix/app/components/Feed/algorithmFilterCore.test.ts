import assert from 'node:assert/strict';
import test from 'node:test';
import { filterFieldEntries, filterFieldSummary, hasFilterRules, toggleFilterEntry } from './algorithmFilterCore';

test('ticking Hide unticks Show, and unticking both leaves no rule', () => {
  const shown = toggleFilterEntry({}, 'tags', 'include', 'garden', true);
  assert.deepEqual(shown.tags, { include: ['garden'], exclude: [] });
  const hidden = toggleFilterEntry(shown, 'tags', 'exclude', 'garden', true);
  assert.deepEqual(hidden.tags, { include: [], exclude: ['garden'] });
  assert.equal(hasFilterRules(hidden), true);
  const none = toggleFilterEntry(hidden, 'tags', 'exclude', 'garden', false);
  assert.equal(hasFilterRules(none), false);
  assert.deepEqual(filterFieldEntries(none, 'tags'), []);
  assert.deepEqual(shown.tags, { include: ['garden'], exclude: [] }, 'an edit never changes the saved filter in place');
});

test('a folded list says what it does', () => {
  const label = (entry: string) => `#${entry}`;
  assert.equal(filterFieldSummary({}, 'tags', label), 'Any');
  assert.equal(filterFieldSummary({ tags: { include: ['a', 'b'], exclude: ['c'] } }, 'tags', label), 'Show #a, #b · Hide #c');
});
