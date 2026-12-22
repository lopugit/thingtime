import React from 'react';

// Infinite scroll sentinels load the next page within this many pixels of the viewport.
export const LOAD_MORE_MARGIN_PX = 600;

// An IntersectionObserver entry can be a frame old. A Builder page portals its
// rows in after the sentinel has mounted, so the first entry can say "in view"
// for a sentinel those rows have already pushed far down, and the page would
// fetch its second page on open. Load more only when the entry intersects and
// the sentinel's live position is still within the margin of the viewport.
export const shouldLoadMore = (
  observed: readonly { isIntersecting: boolean }[],
  sentinelTop: number,
  viewportHeight: number,
  marginPx: number = LOAD_MORE_MARGIN_PX
): boolean => observed.some((entry) => entry.isIntersecting) && sentinelTop < viewportHeight + marginPx;

// The sentinel and Load more can both fire before React re-renders with
// `loading` set, so each would fetch the same next page. Claim the page by
// marking the live state loading; returns the cursor to fetch, or null.
export const claimNextPage = (state: { nextCursor: string | null; loading: boolean }): string | null => {
  if (!state.nextCursor || state.loading) return null;
  state.loading = true;
  return state.nextCursor;
};

/** True when an observer callback for `sentinel` should load more. */
export const sentinelShouldLoadMore = (observed: readonly { isIntersecting: boolean }[], sentinel: Element, marginPx: number = LOAD_MORE_MARGIN_PX): boolean =>
  shouldLoadMore(observed, sentinel.getBoundingClientRect().top, window.innerHeight, marginPx);

// Infinite scroll: calls onLoadMore when the returned ref's element comes
// within 600px of the viewport, unless a page is loading, there is no next
// page or the list is inactive. The Builder feed (Feed.tsx) draws its sentinel
// in a slot, so the observer starts whenever the element mounts.
export const useLoadMoreSentinel = ({ loading, hasMore, active = true, onLoadMore }: { loading: boolean; hasMore: boolean; active?: boolean; onLoadMore: () => void }) => {
  const [sentinel, setSentinel] = React.useState<HTMLDivElement | null>(null);

  // refs so the observer callback always sees fresh state without re-wiring
  const loadMoreRef = React.useRef(onLoadMore);
  loadMoreRef.current = onLoadMore;
  const stateRef = React.useRef({ loading, hasMore, active });
  stateRef.current = { loading, hasMore, active };

  React.useEffect(() => {
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!sentinelShouldLoadMore(entries, sentinel)) return;
        if (!stateRef.current.active || stateRef.current.loading || !stateRef.current.hasMore) return;
        loadMoreRef.current();
      },
      { rootMargin: `${LOAD_MORE_MARGIN_PX}px 0px` }
    );

    observer.observe(sentinel);

    return () => observer.disconnect();
  }, [sentinel]);

  return setSentinel;
};
