import React from 'react';
import { NativeControlsEnabled, ComponentLocalControl } from './NativeComponentControls';
import { componentScopeValue } from '../ComponentsLibrary/componentTemplate';
import { DEFAULT_FEATURE_LIMITS, exceedsLimit, type LimitValue } from '../../api/utils/subscriptions/featureLimits';
import { useFeatureLimits } from './featureLimitsContext';

// Native controls can page a reference into already-authorized source data
// without expanding thousands of option nodes in the template resolver.
export const ComponentDataScope = React.createContext<Record<string, unknown>>({});
// Page blocks get their page state apart from the rest of their scope, which
// then stays the same object. React marks every reader of a context below a
// changed provider, also a reader that a nearer provider shields, so one
// changing page scope would redraw the native controls of every Component.
// A map marker's scope holds the page state it reads here instead of `true`,
// so its blocks follow those keys and no others.
export const PAGE_QUERY = Symbol('page query');
export const PageQueryScope = React.createContext<unknown>(undefined);
/** The page state a map marker's scope holds, if this is one. */
export const pageQueryIn = (scope: Record<string | symbol, unknown>): Record<string, string> | undefined =>
	(scope[PAGE_QUERY] && typeof scope[PAGE_QUERY] === 'object' ? (scope[PAGE_QUERY] as Record<string, string>) : undefined);
/** The scope around this block, with the page state when a page provides it. */
export const useDataScope = (): Record<string, unknown> => {
	const scope = React.useContext(ComponentDataScope);
	const paged = PAGE_QUERY in scope;
	const own = pageQueryIn(scope);
	const query = own ?? (paged ? React.use(PageQueryScope) : undefined);
	return React.useMemo(() => {
		if (!paged) return scope;
		const whole: Record<string | symbol, unknown> = { ...scope, query };
		delete whole[PAGE_QUERY];
		return whole;
	}, [scope, paged, query]);
};
export function selectionPatch(fills: unknown, item: unknown): Record<string, string | number | boolean> {
	const values: Record<string, string | number | boolean> = {};
	if (!Array.isArray(fills) || !item || typeof item !== 'object' || Array.isArray(item)) return values;
	for (const fill of fills) {
		if (!fill || typeof fill !== 'object' || typeof fill.key !== 'string' || typeof fill.path !== 'string') continue;
		if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(fill.key) || ['__proto__', 'constructor', 'prototype'].includes(fill.key)) continue;
		if (fill.whenEmpty === true && fill.current !== undefined && fill.current !== null && fill.current !== '') continue;
		const value = componentScopeValue(item as Record<string, unknown>, fill.path);
		if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean')
			values[fill.key] = value;
	}
	return values;
}
export function selectionOptions(data: unknown, valuePath = 'id', labelPath = 'title', limit: LimitValue = DEFAULT_FEATURE_LIMITS.selectChoices) {
	if (!Array.isArray(data)) return [];
	if (exceedsLimit(limit, data.length)) throw new Error(`Filter or page the source to at most ${limit} choices.`);
	const seen = new Set<string>();
	return data.flatMap((item) => {
		if (!item || typeof item !== 'object') return [];
		const id = componentScopeValue(item, valuePath),
			title = componentScopeValue(item, labelPath);
		if ((typeof id !== 'string' && typeof id !== 'number') || seen.has(String(id))) return [];
		seen.add(String(id));
		return [{ value: String(id), label: typeof title === 'string' || typeof title === 'number' ? String(title) : String(id) }];
	});
}
const choiceFieldStyle: React.CSSProperties = { width: '100%', minWidth: 0, minHeight: 36, padding: '7px 12px', boxSizing: 'border-box', border: 0, borderRadius: 'var(--tt-radius-sm, 8px)', background: 'var(--tt-surface-alt, #f5f5f7)', color: 'var(--tt-ink, #16161a)', font: 'inherit' };

export function ComponentSelect({
	name,
	optionsPath,
	valuePath,
	labelPath,
	value,
	title,
	required,
	stateKey,
	compact,
	filterPath,
	filterValue,
	clear,
	fills,
	stateScope
}: {
	name?: unknown;
	optionsPath?: unknown;
	valuePath?: unknown;
	labelPath?: unknown;
	value?: unknown;
	title?: unknown;
	required?: unknown;
	stateKey?: unknown;
	compact?: unknown;
	filterPath?: unknown;
	filterValue?: unknown;
	clear?: unknown;
	fills?: unknown;
	/** 'page' shares the choice with every component as {query.<stateKey>}. */
	stateScope?: unknown;
}) {
	const enabled = React.useContext(NativeControlsEnabled),
		scope = useDataScope();
	const onLocal = React.useContext(ComponentLocalControl);
	const limits = useFeatureLimits();
	const [selected, setSelected] = React.useState(typeof value === 'string' ? value : '');
	const [query, setQuery] = React.useState(''),
		[page, setPage] = React.useState(0);
	const field = typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name) ? name : undefined;
	const local = typeof stateKey === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(stateKey) ? stateKey : '';
	const selection = local ? (typeof value === 'string' ? value : '') : selected;
	const path = (input: unknown, fallback: string) => (typeof input === 'string' && /^[A-Za-z_][A-Za-z0-9_.-]{0,159}$/.test(input) ? input : fallback);
	const data = componentScopeValue(scope, path(optionsPath, ''));
	let options: ReturnType<typeof selectionOptions> = [],
		error = '';
	try {
		const filtered =
			typeof filterPath === 'string' && filterValue !== undefined && Array.isArray(data)
				? data.filter((item) => componentScopeValue(item, path(filterPath, '')) === filterValue)
				: data;
		options = selectionOptions(filtered, path(valuePath, 'id'), path(labelPath, 'title'), limits.selectChoices);
	} catch (failure) {
		error = (failure as Error).message;
	}
	const matches = options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()));
	const current = Math.min(page, Math.max(0, Math.ceil(matches.length / 20) - 1));
	const visible = matches.slice(current * 20, current * 20 + 20);
	const chosen = options.find((option) => option.value === selection);
	const label = typeof title === 'string' ? title.slice(0, 120) : 'Choose a record';
	const change = (event: React.ChangeEvent<HTMLSelectElement>) => {
		const next = event.target.value;
		setSelected(next);
		if (!enabled || !next || !Array.isArray(data)) return;
		const item = data.find((entry) => String(componentScopeValue(entry, path(valuePath, 'id'))) === next);
		const values = selectionPatch(fills, item);
		if (Object.keys(values).length) onLocal?.({ op: 'patch', values });
	};
	// A compact select has nowhere to show `error`, so an over-large source must
	// fall through to the full control rather than render an empty, silent list.
	if (compact === true && !error && options.length <= 160)
		return (
			<select
                style={choiceFieldStyle}
				name={field}
				aria-label={label}
				required={required === true}
				value={selection}
				data-tt-action={local ? '$ui' : undefined}
				data-tt-action-inputs={local ? JSON.stringify({ op: 'set', key: local, ...(stateScope === 'page' ? { scope: 'page' } : {}), ...(Array.isArray(clear) ? { clear } : {}) }) : undefined}
				onChange={change}
				disabled={!enabled}
			>
				<option value="">Choose…</option>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		);
	return (
		<div data-tt-native-control style={{ display: 'grid', gap: 8, minWidth: 0 }}>
			<input
				type="search"
				aria-label={`Search ${label}`}
				value={query}
				onChange={(event) => {
					setQuery(event.target.value);
					setPage(0);
				}}
				disabled={!enabled}
				placeholder={`Search ${label.toLowerCase()}`}
				style={choiceFieldStyle}
			/>
			<select
				name={field}
				aria-label={label}
				required={required === true}
				value={selection}
				data-tt-action={local ? '$ui' : undefined}
				data-tt-action-inputs={local ? JSON.stringify({ op: 'set', key: local, ...(stateScope === 'page' ? { scope: 'page' } : {}), ...(Array.isArray(clear) ? { clear } : {}) }) : undefined}
				onChange={change}
				disabled={!enabled}
				style={choiceFieldStyle}
			>
				<option value="">Choose…</option>
				{selection && !visible.some((option) => option.value === selection) ? (
					<option value={selection}>{chosen?.label || selection} (selected)</option>
				) : null}
				{visible.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
			{chosen ? <p style={{ margin: 0, overflowWrap: 'anywhere' }}>{chosen.label}</p> : null}
			{matches.length > 20 ? <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
				<button type="button" disabled={!enabled || current === 0} onClick={() => setPage(current - 1)}>
					Previous choices
				</button>
				<span>
					{matches.length} choices · page {current + 1}
				</span>
				<button type="button" disabled={!enabled || (current + 1) * 20 >= matches.length} onClick={() => setPage(current + 1)}>
					More choices
				</button>
			</div> : null}
			{error ? <p role="alert">{error}</p> : null}
		</div>
	);
}
