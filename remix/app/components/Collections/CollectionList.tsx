import React from 'react';
import { COLLECTION_SIZES, collectionWindow, type CollectionSize } from './collectionWindow';
import { sentinelShouldLoadMore } from '../../hooks/useLoadMoreSentinel';

export type CollectionFilter<T> = { key: string; label: string; value: (item: T) => string; options?: { value: string; label: string }[] };
export function CollectionSizeSelect({
	label,
	value,
	onChange
}: {
	label: string;
	value: CollectionSize;
	onChange: (value: CollectionSize) => void;
}) {
	return (
		<label className="tt-collection-field">
			Show
			<select
				aria-label={`Show ${label}`}
				value={value}
				onChange={(event) => onChange(event.target.value === 'all' ? 'all' : event.target.value === 'infinite' ? 'infinite' : (Number(event.target.value) as CollectionSize))}
			>
				{COLLECTION_SIZES.map((size) => (
					<option key={size} value={size}>
						{size === 'all' ? 'Show all' : size === 'infinite' ? 'Infinite scrolling' : size}
					</option>
				))}
			</select>
		</label>
	);
}

/** One window over the filtered collection, with optional cursor-backed loading. */
export function CollectionList<T>({
	label,
	items,
	searchText,
	filters = [],
	children,
	empty = 'No results.',
	query: externalQuery,
	onQueryChange,
	hideSearch = false,
	size: externalSize,
	onSizeChange,
	hideSize = false,
	hideCount = false,
	hasMore = false,
	loadMore,
	loading = false,
	quiet = false,
	error = '',
	resetKey = '',
	total,
	selectedKey,
	itemKey,
	loadPage,
	pageData,
	pageLoading = false,
	pageError = ''
}: {
	label: string;
	items: T[];
	searchText: (item: T) => string;
	filters?: CollectionFilter<T>[];
	children: (items: T[], start: number) => React.ReactNode;
	empty?: string;
	query?: string;
	onQueryChange?: (query: string) => void;
	hideSearch?: boolean;
	size?: CollectionSize;
	onSizeChange?: (size: CollectionSize) => void;
	hideSize?: boolean;
	hideCount?: boolean;
	hasMore?: boolean;
	loadMore?: () => Promise<unknown>;
	loading?: boolean;
	/** Something else on the page already shows the loading sign. */
	quiet?: boolean;
	error?: string;
	resetKey?: string;
	/** Exact total from the same authorized source/filter, independent of loaded pages. */
	total?: number;
	selectedKey?: string | number;
	itemKey?: (item: T) => unknown;
	loadPage?: (offset: number, limit: number, prefetch?: boolean) => Promise<unknown>;
	pageData?: Record<string, T[]>;
	pageLoading?: boolean;
	pageError?: string;
}) {
	const [localQuery, setLocalQuery] = React.useState('');
	const query = externalQuery ?? localQuery;
	const [selection, setSelection] = React.useState<Record<string, string>>({});
	const [localSize, setLocalSize] = React.useState<CollectionSize>(10);
	const size = externalSize ?? localSize;
	const [page, setPage] = React.useState(1);
	const [visible, setVisible] = React.useState(10);
	const root = React.useRef<HTMLDivElement>(null);
	const sentinel = React.useRef<HTMLDivElement>(null);
	const requesting = React.useRef(false);
	const normalized = query.trim().toLocaleLowerCase();
	const filtered = items.filter(
		(item) =>
			(!normalized || searchText(item).toLocaleLowerCase().includes(normalized)) &&
			filters.every((filter) => !selection[filter.key] || filter.value(item) === selection[filter.key])
	);

	const filtering = !!normalized || Object.values(selection).some(Boolean);
	const filterKey = JSON.stringify(selection);
	const knownTotal = !filtering && Number.isSafeInteger(total) && total! >= 0 ? Math.max(total!, filtered.length) : undefined;
	// A pending cursor page is a valid requested page even before its rows arrive.
	const count = knownTotal ?? (hasMore && size !== 'all' && size !== 'infinite' ? Math.max(filtered.length, page * size) : filtered.length);
	const window = collectionWindow(count, size, page, visible);
	const handledSelection = React.useRef<{ resetKey: string; key: string | number } | null>(null);
	const [, refreshSelection] = React.useReducer((value: number) => value + 1, 0);
	const selectedIndex = itemKey && selectedKey != null ? items.findIndex(item => itemKey(item) === selectedKey) : -1;
	const selectionPending = selectedKey != null && itemKey && selectedIndex < 0 && hasMore;
	const selectionSettled = selectedKey == null || (handledSelection.current?.resetKey === resetKey && handledSelection.current.key === selectedKey && selectedIndex >= 0);
	const useOffset = !!loadPage && (!loading || items.length > 0) && !filtering && selectionSettled && typeof size === 'number' && knownTotal !== undefined;
	const remoteKey = `${window.start}:${window.pageSize}`;
	const remoteRows = useOffset ? pageData?.[remoteKey] ?? (filtered.length >= window.end ? filtered.slice(window.start, window.end) : undefined) : undefined;
	const pageReady = useOffset ? !!remoteRows : !hasMore || window.end <= filtered.length;
	const retained = React.useRef<{ resetKey: string; rows: T[]; start: number; end: number } | undefined>(undefined);
	const loadedWindow = collectionWindow(filtered.length, size, page, visible);
	if (pageReady || !retained.current || retained.current.resetKey !== resetKey) {
		retained.current = remoteRows ? { resetKey, rows: remoteRows, start: window.start, end: window.start + remoteRows.length } : { resetKey, rows: filtered.slice(loadedWindow.start, loadedWindow.end), start: loadedWindow.start, end: loadedWindow.end };
	}
	const displayed = retained.current;
	React.useEffect(() => {
		setPage(1);
		setVisible(10);
	}, [query, filterKey, size, resetKey]);
	React.useEffect(() => {
		if (selectedKey == null) { handledSelection.current = null; return; }
		if (selectedIndex < 0 || (handledSelection.current?.resetKey === resetKey && handledSelection.current.key === selectedKey)) return;
		// Selection addresses the complete collection, so remove local filters that
		// could otherwise hide the requested row. Authored source filters stay intact.
		if (filtering) {
			(onQueryChange || setLocalQuery)('');
			setSelection({});
			return;
		}
		handledSelection.current = { resetKey, key: selectedKey };
		refreshSelection();
		if (size === 'infinite') setVisible(value => Math.max(value, selectedIndex + 1));
		else if (size !== 'all') setPage(Math.floor(selectedIndex / size) + 1);
	}, [selectedKey, selectedIndex, resetKey, size, onQueryChange, filtering]);
	React.useEffect(() => {
		if (useOffset && !remoteRows && !pageLoading && !pageError) void loadPage?.(window.start, window.pageSize);
	}, [useOffset, remoteRows, pageLoading, pageError, loadPage, window.start, window.pageSize]);
	// Once the displayed page is ready, warm the most likely next/previous pages.
	React.useEffect(() => {
		if (!useOffset || !remoteRows || pageLoading || pageError || !loadPage) return;
		const next = window.start + window.pageSize;
		const previous = window.start - window.pageSize;
		const covered = (start: number) => !!pageData?.[`${start}:${window.pageSize}`] || start + Math.min(window.pageSize, (knownTotal ?? 0) - start) <= filtered.length;
		if (next < (knownTotal ?? 0) && !covered(next)) void loadPage(next, window.pageSize, true);
		else if (previous >= 0 && !covered(previous)) void loadPage(previous, window.pageSize, true);
	}, [useOffset, remoteRows, pageLoading, pageError, loadPage, window.start, window.pageSize, knownTotal, pageData, filtered.length]);
	const requestMore = React.useCallback(async () => {
		if (!loadMore || !hasMore || loading || requesting.current) return;
		requesting.current = true;
		try {
			await loadMore();
		} finally {
			requesting.current = false;
		}
	}, [hasMore, loadMore, loading]);
	// Filtering traverses all remaining authorized cursor pages. Empty intermediate
	// pages must not hide a match in older comments/media. A failed page stops here.
	React.useEffect(() => {
		const needed = size === 'infinite' ? visible : page * window.pageSize;
		if (!useOffset && hasMore && !loading && !error && (size === 'all' || filtering || selectionPending || filtered.length < needed)) void requestMore();
	}, [hasMore, loading, error, filtering, filtered.length, size, visible, page, window.pageSize, requestMore, selectionPending, useOffset]);
	const more = window.end < filtered.length || hasMore;
	const goToPage = (next: number) => {
		setPage(next);
		root.current?.scrollIntoView({ block: 'start' });
	};
	const revealMore = React.useCallback(() => setVisible((value) => value + 10), []);
	React.useEffect(() => {
		if (size !== 'infinite' || !more || loading || error || !sentinel.current || typeof IntersectionObserver === 'undefined') return;
		const target = sentinel.current;
		const observer = new IntersectionObserver(
			(entries) => {
				if (sentinelShouldLoadMore(entries, target, 100)) {
					observer.disconnect();
					revealMore();
				}
			},
			{ rootMargin: '100px' }
		);
		observer.observe(target);
		return () => observer.disconnect();
	}, [size, more, loading, error, window.end, revealMore]);
	return (
		<div ref={root} className="tt-collection" aria-busy={loading || pageLoading || !pageReady} role="region" aria-label={`${label} results`}>
			<div className="tt-collection-controls">
				{!hideSearch && (
					<label className="tt-collection-search">
						<span className="tt-collection-sr">Search {label}</span>
						<input
							type="search"
							aria-label={`Search ${label}`}
							placeholder={`Search ${label.toLowerCase()}…`}
							value={query}
							onChange={(event) => {
								(onQueryChange || setLocalQuery)(event.target.value);
								setPage(1);
								setVisible(10);
							}}
						/>
					</label>
				)}
				{filters.map((filter) => {
					const options = filter.options || [...new Set(items.map(filter.value).filter(Boolean))].sort().map((value) => ({ value, label: value }));
					return (
						<label className="tt-collection-field" key={filter.key}>
							{filter.label}
							<select
								aria-label={`${label} ${filter.label}`}
								value={selection[filter.key] || ''}
								onChange={(event) => {
									setSelection((previous) => ({ ...previous, [filter.key]: event.target.value }));
									setPage(1);
									setVisible(10);
								}}
							>
								<option value="">All</option>
								{options.map((option) => (
									<option key={option.value} value={option.value}>
										{option.label}
									</option>
								))}
							</select>
						</label>
					);
				})}
				{!hideSize && (
					<CollectionSizeSelect
						label={label}
						value={size}
						onChange={(next) => {
							(onSizeChange || setLocalSize)(next);
							setPage(1);
							setVisible(10);
						}}
					/>
				)}
				{filtering && (
					<button
						aria-label={`Clear filters for ${label}`}
						onClick={() => {
							(onQueryChange || setLocalQuery)('');
							setSelection({});
							setPage(1);
							setVisible(10);
						}}
					>
						Clear filters
					</button>
				)}
			</div>
			{!hideCount && <div className="tt-collection-count" role="status" aria-live="polite">
				{displayed.rows.length
					? `${displayed.start + 1}–${displayed.end} of ${knownTotal ?? filtered.length}${hasMore && knownTotal === undefined ? '+' : ''} results`
					: loading || hasMore
					? ''
					: '0 results'}
			</div>}
			{displayed.rows.length ? (
				children(displayed.rows, displayed.start)
		) : !(loading || pageLoading || hasMore) ? (
				<p className="tt-collection-empty">{filtering ? 'No results match these filters.' : empty}</p>
			) : null}
			{size === 'infinite' ? (
				<div ref={sentinel} className="tt-collection-more">
					{more ? (
						<button
							disabled={loading}
							onClick={() => {
								if (error) void requestMore();
								else revealMore();
							}}
						>
							Load more
						</button>
					) : (
						filtered.length > 0 && <span>All {filtered.length} results shown</span>
					)}
				</div>
			) : (
				size !== 'all' && (window.pages > 1 || hasMore) && (
					<nav className="tt-collection-pagination" aria-label={`${label} pagination`}>
						<button aria-label={`Previous page of ${label}`} disabled={window.page === 1} onClick={() => goToPage(window.page - 1)}>
							Previous
						</button>
						<label>
							Page{' '}
							<select aria-label={`Page of ${label}`} value={window.page} onChange={(event) => goToPage(Number(event.target.value))}>
								{Array.from({ length: window.pages }, (_, index) => (
									<option key={index} value={index + 1}>
										{index + 1}
									</option>
								))}
							</select>{' '}
							of {window.pages}
							{hasMore && knownTotal === undefined ? '+' : ''}
						</label>
						<button
							aria-label={`Next page of ${label}`}
							disabled={pageLoading || loading || (window.page === window.pages && !hasMore)}
							onClick={() => {
								if (window.page === window.pages && hasMore) {
									goToPage(window.page + 1);
									void requestMore();
								} else goToPage(window.page + 1);
							}}
						>
							Next
						</button>
					</nav>
				)
			)}
			{(loading || pageLoading) && !quiet && <span className="tt-collection-progress" role="status" aria-label={`Loading ${label}`} />}
			{pageError && useOffset && <div role="alert">{pageError} <button disabled={pageLoading} onClick={() => void loadPage?.(window.start, window.pageSize)}>Retry loading {label.toLowerCase()}</button></div>}
			{error && hasMore && (
				<button disabled={loading} onClick={() => void requestMore()}>
					Retry loading {label.toLowerCase()}
				</button>
			)}
		</div>
	);
}
