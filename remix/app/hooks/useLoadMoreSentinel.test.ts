import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node executes this TypeScript test directly and requires the .ts extension.
import { LOAD_MORE_MARGIN_PX, claimNextPage, shouldLoadMore } from './useLoadMoreSentinel.ts';

// Before this check every sentinel loaded more whenever an entry said it
// intersected, which is what fetched page two on open.
const intersectingOnly = (observed: { isIntersecting: boolean }[]) => observed.some((entry) => entry.isIntersecting);

test('a stale "in view" entry does not load more once rows have pushed the sentinel down', () => {
  // Measured on a Builder page: the first entry still placed the sentinel at
  // 398 px, but the portalled rows had already moved it to 16116 px.
  const stale = [{ isIntersecting: true }];
  assert.equal(intersectingOnly(stale), true, 'the old rule loads page two here');
  assert.equal(shouldLoadMore(stale, 16116, 900), false);
});

test('a sentinel that is really near still loads more', () => {
  assert.equal(shouldLoadMore([{ isIntersecting: true }], 398, 900), true);
  assert.equal(shouldLoadMore([{ isIntersecting: true }], 900 + LOAD_MORE_MARGIN_PX - 1, 900), true);
  assert.equal(shouldLoadMore([{ isIntersecting: true }], -40, 900), true);
  assert.equal(shouldLoadMore([{ isIntersecting: false }, { isIntersecting: true }], 398, 900), true);
});

test('nothing loads when no entry intersects', () => {
  assert.equal(shouldLoadMore([{ isIntersecting: false }], 398, 900), false);
  assert.equal(shouldLoadMore([], 398, 900), false);
});

test('a list can use its own margin', () => {
  assert.equal(shouldLoadMore([{ isIntersecting: true }], 990, 900, 100), true);
  assert.equal(shouldLoadMore([{ isIntersecting: true }], 1100, 900, 100), false);
});

test('the sentinel and Load more firing together claim the next page once', () => {
  const state = { nextCursor: 'page-2', loading: false };
  assert.equal(claimNextPage(state), 'page-2');
  assert.equal(claimNextPage(state), null);
  assert.equal(state.loading, true);
  assert.equal(claimNextPage({ nextCursor: null, loading: false }), null);
  assert.equal(claimNextPage({ nextCursor: 'page-2', loading: true }), null);
});
