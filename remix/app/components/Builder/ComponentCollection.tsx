import { collectionStyles } from '../Collections/collectionStyles';
import React from 'react';
import { COLLECTION_SIZES, type CollectionSize } from '../Collections/collectionWindow';
import { CollectionList } from '../Collections/CollectionList';
import { componentScopeValue, keyedScopeValue, createTemplateResolver, listPlaceholder, listValues, resolveDrawing, resolveTemplate, selectTemplateItems, templateQueryKeys } from '../ComponentsLibrary/componentTemplate';
import { selectsItems } from '../ComponentsLibrary/listSelection';
import { listKeys, listWindow, type ListInfo } from '../ComponentsLibrary/listWindow';
import { itemStateOf } from '../ComponentsLibrary/templateRows';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { HEAVY, KeepDrawing, drawn } from '../Kinds/KeepDrawing';
import { ProgressiveRows } from '../Kinds/ProgressiveRows';
import { exceedsLimit, isUnlimited, type FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import { AuthoredParentTag, useFeatureLimits } from './featureLimitsContext';
import { ComponentDataScope, useDataScope } from './ComponentSelect';
import { useCollectionSource } from './useCollectionSource';
import { ComponentLocalControl, NativeControlsEnabled } from './NativeComponentControls';
import { templateEachRowScope } from './templateBlocks';
import { RowPath, rowPathOf } from './usePersistedItemStates';

// How many collections this one sits inside (the collectionDepth tier setting).
const Nesting = React.createContext(0);
// Expanded lists up to this long draw in one go; longer ones draw as they come
// near the screen.
const ALL_AT_ONCE = 160;
const cut = <T,>(list: T[], limit: FeatureLimits[keyof FeatureLimits]): T[] => (isUnlimited(limit) ? list : list.slice(0, limit));

// The outside values an expanded row reads: every scope entry by identity, and
// only the page-state keys its blocks name (templateQueryKeys), so an
// unrelated filter leaves the row's scope object, and the row, as they were.
const outsideSignature = (scope: Record<string, unknown>, queryKeys: Set<string> | null): unknown[] => {
	const out: unknown[] = [];
	for (const key of Object.keys(scope).sort()) {
		out.push(key);
		const value = scope[key];
		if (key !== 'query' || !queryKeys || !value || typeof value !== 'object') out.push(value);
		else for (const name of queryKeys) out.push(name, (value as Record<string, unknown>)[name]);
	}
	return out;
};
const sameValues = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

// One expanded row. While its scope object is the same one, its blocks are not
// rendered again (only when this collection knows the row's blocks).
// The item key of the expanded row being drawn. Its root element block marks
// the row with it, even under a child template that hides `itemKey`.
export const RowItemKey = React.createContext<string | undefined>(undefined);
const ExpandedRow = React.memo(
	function ExpandedRow({ scope, itemKey, depth, render }: { scope: Record<string, unknown>; itemKey: unknown; depth: number; blocks: unknown; render: (scope: Record<string, unknown>) => React.ReactNode }) {
		const path = rowPathOf(React.useContext(RowPath), itemKey);
		return <Nesting.Provider value={depth + 1}><ComponentDataScope.Provider value={scope}><RowPath.Provider value={path}><RowItemKey.Provider value={typeof scope.itemKey === 'string' ? scope.itemKey : undefined}>{render(scope)}</RowItemKey.Provider></RowPath.Provider></ComponentDataScope.Provider></Nesting.Provider>;
	},
	(before, after) => before.blocks !== undefined && before.blocks === after.blocks && before.scope === after.scope && before.itemKey === after.itemKey && before.depth === after.depth
);

function TemplateRow({ template, scope, resolve }: { template: unknown; scope: Record<string, unknown>; resolve: (template: unknown, scope: Record<string, unknown>) => unknown }) {
	const limits = useFeatureLimits();
	const [patient, setPatient] = React.useState(false);
	const node = drawn(() => (patient ? resolveDrawing(template, scope, { limits, patient }) : resolve(template, scope)));
	return node === HEAVY ? <KeepDrawing onContinue={() => setPatient(true)} /> : <HtmlThingRenderer node={node as any} />;
}
// Every other CollectionList caller reads a couple of named fields, so its
// per-item, per-render search call is cheap. A whole row record is not, and
// this control admits 10,000 of them, so serialise each row at most once.
// Rows arrive as fresh immutable values from a resolved read; the entries go
// away with them.
const rowSearchText = new WeakMap<object, string>();
const searchTextForRow = (item: Record<string, any>): string => {
	const cached = rowSearchText.get(item);
	if (cached !== undefined) return cached;
	const text = JSON.stringify(item, (key, value) => key === 'iconDataUrl' ? undefined : value);
	rowSearchText.set(item, text);
	return text;
};
export function ComponentCollection({
	itemsPath,
	itemsKeyArg,
	itemTemplate,
	label,
	empty,
	className,
	filters,
	hideSearch,
	hideSize,
	hideCount,
	size,
	source,
	filterPath,
	filterValue,
	countStateKey,
	renderItem,
	renderPart,
	transparent,
	maxItems,
	templateEach,
	offset,
	offsetArg,
	maxArg,
	pageArg,
	keyField,
	rowBlocks,
	total,
	totalPath,
	selectedKey,
	itemKey,
	revealSelected,
	where,
	search,
	sort
}: Record<string, unknown>) {
	const scope = useDataScope(),
		depth = React.useContext(Nesting),
		rowPath = React.useContext(RowPath),
		limits = useFeatureLimits(),
		parentTag = React.useContext(AuthoredParentTag);
	const paged = useCollectionSource(source);
	// Expanded keyed rows keep their scope object while nothing they read changes.
	const queryKeys = React.useMemo(() => (rowBlocks === undefined ? null : templateQueryKeys(rowBlocks)), [rowBlocks]);
	const rowScopes = React.useRef(new Map<string, { signature: unknown[]; scope: Record<string, unknown> }>());
	const loaded = paged.bound ? paged.items : typeof itemsPath === 'string' ? keyedScopeValue(scope, itemsPath, itemsKeyArg) : undefined;
	// Live filters narrow and order what is already loaded, without a request.
	const selects = selectsItems({ where, search, sort });
	const data = selects && Array.isArray(loaded) ? selectTemplateItems(loaded, { where, search, sort }, scope) : loaded;
	const [chosenSize, setChosenSize] = React.useState<CollectionSize | undefined>();
	React.useEffect(() => setChosenSize(undefined), [size]);
	const enabled = React.useContext(NativeControlsEnabled);
	const local = React.useContext(ComponentLocalControl);
	const localRef = React.useRef(local);
	localRef.current = local;
	const configuredTotal = typeof totalPath === 'string' ? componentScopeValue(scope, totalPath) : total;
	const sourceTotal = paged.total ?? configuredTotal;
	const exactTotal = typeof sourceTotal === 'number' && Number.isSafeInteger(sourceTotal) && sourceTotal >= 0 && typeof filterPath !== 'string' && !selects ? sourceTotal : undefined;
	const count = exactTotal ?? (Array.isArray(data) ? data.length : 0);
	const selection = (typeof selectedKey === 'string' && selectedKey !== '') || (typeof selectedKey === 'number' && Number.isFinite(selectedKey)) ? selectedKey : undefined;
	const keyPath = typeof itemKey === 'string' ? itemKey : 'id';
	const rowKey = React.useCallback((item: Record<string, unknown>) => componentScopeValue(item, keyPath), [keyPath]);
	const revealed = React.useRef<unknown>(undefined);
	const reveal = React.useCallback((element: HTMLDivElement | null) => {
		if (!element || revealSelected !== true || selection == null || revealed.current === selection) return;
		const target = element.firstElementChild as HTMLElement | null;
		if (target) { revealed.current = selection; target.scrollIntoView({ block: 'nearest' }); }
	}, [selection, revealSelected]);
	React.useEffect(() => { if (selection == null) revealed.current = undefined; }, [selection]);
	React.useEffect(() => {
		if (enabled && typeof countStateKey === 'string') localRef.current?.({ op: 'set', key: countStateKey, value: count });
	}, [enabled, countStateKey, count]);
	const items: Record<string, any>[] = Array.isArray(data) ? data.filter((item) => item && typeof item === 'object' && !Array.isArray(item) &&
		(typeof filterPath !== 'string' || String(componentScopeValue(item, filterPath) ?? '') === String(filterValue ?? ''))) : [];
	const visibleItems = typeof maxItems === 'number' && Number.isInteger(maxItems) && maxItems > 0 ? items.slice(0, maxItems) : items;
	const positions = new Map(items.map((item, index) => [item, index]));
	if (exceedsLimit(limits.collectionDepth, depth + 1)) return <p role="alert">This list is nested deeper than this plan allows.</p>;
	const specs = Array.isArray(filters)
		? cut(filters, limits.collectionFilters).filter((filter) => filter && typeof filter === 'object' && typeof filter.path === 'string' && typeof filter.label === 'string')
		: [];
	// An expanded ttEach keeps the template's window (offset/offsetArg/pageArg
	// with maxItems/maxArg) and keyed rows (keyField, default id).
	const all = templateEach === true ? listValues(data) : null;
	const window = all ? listWindow({ max: maxItems, offset, offsetArg, maxArg, pageArg }, (path) => componentScopeValue(scope, path), all.length, limits.listItems) : null;
	const repeated = all && window ? (window.offset || window.count < all.length ? all.slice(window.offset, window.offset + window.count) : all) : visibleItems;
	const keys = all ? listKeys(repeated, { keyField: keyField === false ? false : typeof keyField === 'string' ? keyField : undefined }) : null;
	const keyedTotal = typeof itemsKeyArg === 'string' ? (Array.isArray(data) ? data.length : data && typeof data === 'object' ? Object.keys(data).length : 0) : undefined;
	if (transparent === true) {
		const resolveRow = createTemplateResolver({ limits, progressive: true });
		const info: ListInfo | undefined = window?.info;
		const outside = outsideSignature(scope, queryKeys);
		const seen = new Set<string>();
		const rowScopeOf = (index: number): Record<string, unknown> => {
			const item = repeated[index];
			if (templateEach !== true) return { ...scope, item, index, collection: { index, count: repeated.length } };
			const key = keys?.[index];
			const itemState = key === undefined ? undefined : itemStateOf(scope, key);
			const build = () => ({
				...templateEachRowScope(scope, item, index, repeated.length, keyedTotal),
				...(info ? { list: info, total: info.total, remaining: info.total - info.endIndex, position: info.offset + index + 1 } : {}),
				...(key === undefined ? {} : { itemKey: key, itemState })
			});
			if (key === undefined) return build();
			seen.add(key);
			const signature = [item, index, repeated.length, keyedTotal, info?.offset, info?.total, info?.page, info?.totalPages, itemState, ...outside];
			const kept = rowScopes.current.get(key);
			if (kept && sameValues(kept.signature, signature)) return kept.scope;
			const next = build();
			rowScopes.current.set(key, { signature, scope: next });
			return next;
		};
		const row = (index: number) => {
			const rowScope = rowScopeOf(index);
			const key = keys?.[index] ?? (templateEach === true ? index : String((repeated[index] as Record<string, unknown>)?.id ?? index));
			const render = typeof renderItem === 'function' ? (renderItem as (scope: Record<string, unknown>) => React.ReactNode) : (scope: Record<string, unknown>) => <TemplateRow template={itemTemplate} scope={scope} resolve={resolveRow} />;
			return <ExpandedRow key={key} scope={rowScope} itemKey={templateEach === true ? keys?.[index] : (repeated[index] as Record<string, unknown>)?.id} depth={depth} blocks={typeof renderItem === 'function' ? rowBlocks : undefined} render={render} />;
		};
		const placeholder = repeated.length > ALL_AT_ONCE ? listPlaceholder(parentTag || 'div') : undefined;
		const rows = placeholder ? <ProgressiveRows count={repeated.length} rowCost={60} placeholder={placeholder} render={row} keyOf={keys ? (index) => keys[index] ?? index : undefined} /> : repeated.map((_, index) => row(index));
		// Rows no longer drawn give up their kept scope.
		if (!placeholder) for (const key of rowScopes.current.keys()) if (!seen.has(key)) rowScopes.current.delete(key);
		// An expanded ttEach draws its before/after/empty blocks as the template
		// does: around the rows of a window with items, with `list` in scope.
		const frame = info ? { ...scope, list: info, total: info.total } : scope;
		const part = (name: string) => (typeof renderPart === 'function' ? (renderPart as (name: string, scope: Record<string, unknown>) => React.ReactNode)(name, frame) : null);
		const body = <>{repeated.length === 0 ? (typeof empty === 'string' ? resolveTemplate(empty, frame) : part('empty')) : null}{rows}</>;
		return info?.total ? <>{part('before')}{body}{part('after')}</> : body;
	}
	return (
		<>
            <style>{collectionStyles}</style>
			{paged.error && <p role="alert">{paged.error}</p>}
			<CollectionList<Record<string, any>>
				loadPage={paged.loadPage}
				pageData={paged.pageData}
				pageLoading={paged.pageLoading}
				pageError={paged.pageError}
				total={exactTotal}
				selectedKey={selection}
				itemKey={rowKey}
				hasMore={paged.hasMore}
				loadMore={paged.loadMore}
				loading={paged.loading}
				quiet={paged.waiting}
				error={paged.error}
				resetKey={JSON.stringify([paged.resetKey, filterPath, filterValue, ...(selects ? [scope.query] : [])])}
				label={typeof label === 'string' ? label : 'Records'}
				items={items}
				searchText={searchTextForRow}
				empty={typeof empty === 'string' ? empty : 'Nothing here yet.'}
				hideSearch={hideSearch === true}
				hideSize={hideSize === true}
				hideCount={hideCount === true}
				onSizeChange={setChosenSize}
				size={chosenSize ?? (
					size === 'all' ? 'all' : size === 'infinite' ? 'infinite' : COLLECTION_SIZES.includes(Number(size) as CollectionSize) ? (Number(size) as CollectionSize) : undefined
				)}
				filters={specs
					.filter((spec) => items.some((item) => componentScopeValue(item, spec.path)))
					.map((spec) => ({
						key: spec.path,
						label: spec.label,
						value: (item) => String(componentScopeValue(item, spec.path) ?? ''),
						...(Array.isArray(spec.options)
							? {
									options: cut(spec.options, limits.collectionFilterChoices)
										.filter(
											(option: unknown): option is { value: string; label: string } =>
												!!option &&
												typeof option === 'object' &&
												typeof (option as any).value === 'string' &&
												typeof (option as any).label === 'string'
										)
										.map((option: { value: string; label: string }) => ({ value: option.value, label: option.label }))
							  }
							: {})
					}))}
			>
				{(visible, pageStart) => {
					const resolveRow = createTemplateResolver({ limits, progressive: true });
					return (
						<div className={typeof className === 'string' ? className : undefined}>
							{visible.map((item, index) => {
								const position = positions.get(item) ?? pageStart + index;
								const rowScope = {
									...scope,
									item,
									index,
									collection: {
										index: position,
										previous: positions.has(item) ? items[position - 1] : visible[index - 1],
										next: positions.has(item) ? items[position + 1] : visible[index + 1],
										afterNext: positions.has(item) ? items[position + 2] : visible[index + 2],
										count: exactTotal ?? items.length
									}
								};
								return (
									<Nesting.Provider key={String(item?.id ?? index)} value={depth + 1}>
										<ComponentDataScope.Provider value={rowScope}><RowPath.Provider value={rowPathOf(rowPath, item?.id)}>
											<div style={{ display: 'contents' }} ref={rowKey(item) === selection ? reveal : undefined} data-tt-collection-selected={rowKey(item) === selection || undefined}>
											{typeof renderItem === 'function' ? renderItem(rowScope) : <TemplateRow template={itemTemplate} scope={rowScope} resolve={resolveRow} />}
											</div>
										</RowPath.Provider></ComponentDataScope.Provider>
									</Nesting.Provider>
								);
							})}
						</div>
					);
				}}
			</CollectionList>
		</>
	);
}
