import { collectionStyles } from '../Collections/collectionStyles';
import React from 'react';
import { COLLECTION_SIZES, type CollectionSize } from '../Collections/collectionWindow';
import { CollectionList } from '../Collections/CollectionList';
import { componentScopeValue, keyedScopeValue, createTemplateResolver, listPlaceholder, resolveDrawing, resolveTemplate, selectTemplateItems } from '../ComponentsLibrary/componentTemplate';
import { selectsItems } from '../ComponentsLibrary/listSelection';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { HEAVY, KeepDrawing, drawn } from '../Kinds/KeepDrawing';
import { ProgressiveRows } from '../Kinds/ProgressiveRows';
import { exceedsLimit, isUnlimited, type FeatureLimits } from '~/api/utils/subscriptions/featureLimits';
import { AuthoredParentTag, useFeatureLimits } from './featureLimitsContext';
import { ComponentDataScope } from './ComponentSelect';
import { useCollectionSource } from './useCollectionSource';
import { ComponentLocalControl, NativeControlsEnabled } from './NativeComponentControls';
import { templateEachRows, templateEachRowScope } from './templateBlocks';

// How many collections this one sits inside (the collectionDepth tier setting).
const Nesting = React.createContext(0);
// Expanded lists up to this long draw in one go; longer ones draw as they come
// near the screen.
const ALL_AT_ONCE = 160;
const cut = <T,>(list: T[], limit: FeatureLimits[keyof FeatureLimits]): T[] => (isUnlimited(limit) ? list : list.slice(0, limit));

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
	transparent,
	maxItems,
	templateEach,
	total,
	totalPath,
	selectedKey,
	itemKey,
	revealSelected,
	where,
	search,
	sort
}: Record<string, unknown>) {
	const scope = React.useContext(ComponentDataScope),
		depth = React.useContext(Nesting),
		limits = useFeatureLimits(),
		parentTag = React.useContext(AuthoredParentTag);
	const paged = useCollectionSource(source);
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
 const repeated = templateEach === true ? templateEachRows(data, maxItems, limits) : visibleItems;
 const keyedTotal = typeof itemsKeyArg === 'string' ? (Array.isArray(data) ? data.length : data && typeof data === 'object' ? Object.keys(data).length : 0) : undefined;
 if (transparent === true) {
  const resolveRow = createTemplateResolver({ limits, progressive: true });
  const row = (index: number) => {
   const item = repeated[index];
   const rowScope = templateEach === true ? templateEachRowScope(scope, item, index, repeated.length, keyedTotal) : { ...scope, item, index, collection: { index, count: repeated.length } };
   return <Nesting.Provider key={templateEach === true ? index : String((item as Record<string, unknown>).id ?? index)} value={depth + 1}><ComponentDataScope.Provider value={rowScope}>
    {typeof renderItem === 'function' ? renderItem(rowScope) : <TemplateRow template={itemTemplate} scope={rowScope} resolve={resolveRow} />}
   </ComponentDataScope.Provider></Nesting.Provider>;
  };
  const placeholder = repeated.length > ALL_AT_ONCE ? listPlaceholder(parentTag || 'div') : undefined;
  return <>{repeated.length === 0 && typeof empty === 'string' ? resolveTemplate(empty, scope) : null}
   {placeholder ? <ProgressiveRows count={repeated.length} rowCost={60} placeholder={placeholder} render={row} /> : repeated.map((_, index) => row(index))}</>;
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
										<ComponentDataScope.Provider value={rowScope}>
											<div style={{ display: 'contents' }} ref={rowKey(item) === selection ? reveal : undefined} data-tt-collection-selected={rowKey(item) === selection || undefined}>
											{typeof renderItem === 'function' ? renderItem(rowScope) : <TemplateRow template={itemTemplate} scope={rowScope} resolve={resolveRow} />}
											</div>
										</ComponentDataScope.Provider>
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
