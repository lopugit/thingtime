import React from 'react';
import { HEAVY, KeepDrawing, drawn } from './KeepDrawing';

// Draw a long list as it is needed, without a wrapper element: rows stay direct
// children of the authored grid, list or table, so its CSS keeps working.
//
// - Rows are added shortly before they scroll into view.
// - A row that is far off screen again gives its DOM back and leaves one
//   same-sized placeholder, so a page's weight follows the screen, not the data.
//   Rows somebody is using (focus, fields, open details, media) are kept.
// - Rows that take up no room stop loading by themselves and offer a button, so
//   a list of nothing can never grow forever in the background.

type Placeholder = 'div' | 'li' | 'tr';
const NEAR_SCREEN = '200% 100% 200% 100%';
const VALUES_PER_STEP = 1500;
const MOST_ROWS_PER_STEP = 200;
const IN_USE = 'input:not([type=hidden]),textarea,select,details[open],dialog[open],video,audio,iframe,canvas,[contenteditable],[data-tt-native-control],[data-tt-native-upload],[data-tt-discussion]';

type Watch = (element: Element, near: (near: boolean) => void) => () => void;
const useNearScreen = (): Watch => {
	const observer = React.useRef<{ io: IntersectionObserver; calls: Map<Element, (near: boolean) => void> } | null>(null);
	React.useEffect(() => () => observer.current?.io.disconnect(), []);
	return React.useCallback((element, near) => {
		if (typeof IntersectionObserver === 'undefined') return () => {};
		if (!observer.current) {
			const calls = new Map<Element, (near: boolean) => void>();
			// scrollMargin (where supported) gives rows inside a scrolling strip
			// the same head start as rows on the page.
			const options = { rootMargin: NEAR_SCREEN, scrollMargin: NEAR_SCREEN } as IntersectionObserverInit;
			observer.current = { calls, io: new IntersectionObserver((entries) => { for (const entry of entries) calls.get(entry.target)?.(entry.isIntersecting); }, options) };
		}
		const { io, calls } = observer.current;
		calls.set(element, near);
		io.observe(element);
		return () => { calls.delete(element); io.unobserve(element); };
	}, []);
};

type Parked = { tag: string; width: number; height: number; style: React.CSSProperties };
const park = (element: HTMLElement): Parked | null => {
	if (element.contains(document.activeElement) || element.matches(IN_USE) || element.querySelector(IN_USE)) return null;
	const box = element.getBoundingClientRect();
	const style = getComputedStyle(element);
	if (!box.height || ['inline', 'contents', 'none'].includes(style.display) || ['absolute', 'fixed'].includes(style.position) || style.float !== 'none') return null;
	const parent = element.parentElement ? getComputedStyle(element.parentElement) : null;
	const fixedWidth = style.display.startsWith('inline') || (!!parent?.display.includes('flex') && parent.flexDirection.startsWith('row'));
	return {
		tag: element.tagName.toLowerCase(), width: box.width, height: box.height,
		style: {
			boxSizing: 'border-box', visibility: 'hidden', height: box.height, marginTop: style.marginTop, marginBottom: style.marginBottom, padding: 0, border: 0, listStyle: 'none',
			...(parent?.display.includes('grid') ? { gridColumn: style.gridColumn, gridRow: style.gridRow } : {}),
			...(fixedWidth ? { flex: '0 0 auto', width: box.width, marginLeft: style.marginLeft, marginRight: style.marginRight } : {}),
			...(style.display.startsWith('inline') ? { display: 'inline-block', verticalAlign: style.verticalAlign } : {})
		}
	};
};

// A row that comes back holds its old height until its pictures are in, so the
// page does not move under somebody scrolling up.
const holdHeight = (element: HTMLElement, before: Parked): (() => void) => {
	const waiting = Array.from(element.querySelectorAll('img')).filter((image) => !image.complete);
	if (!waiting.length || Math.abs(element.getBoundingClientRect().width - before.width) > 1) return () => {};
	const own = element.style.minHeight;
	element.style.minHeight = `${before.height}px`;
	let left = waiting.length;
	const release = () => { element.style.minHeight = own; };
	const one = () => { if (--left === 0) release(); };
	for (const image of waiting) { image.addEventListener('load', one, { once: true }); image.addEventListener('error', one, { once: true }); }
	return release;
};

type RenderRow = (index: number, patient: boolean) => React.ReactNode;
const Row = React.memo(function Row({ index, render, watch }: { index: number; render: RenderRow; watch: Watch }) {
	const [parked, setParked] = React.useState<Parked | null>(null);
	const [patient, setPatient] = React.useState(false);
	const previous = React.useRef<Parked | null>(null);
	const release = React.useRef<(() => void) | null>(null);
	if (parked) previous.current = parked;
	const attach = React.useCallback((element: HTMLElement | null) => {
		if (!element) return;
		if (previous.current && !element.hasAttribute('data-tt-parked-row')) {
			release.current = holdHeight(element, previous.current);
			previous.current = null;
		}
		return watch(element, (near) => {
			const next = near ? null : element.hasAttribute('data-tt-parked-row') ? undefined : park(element);
			if (next !== undefined) React.startTransition(() => setParked(next));
		});
	}, [watch]);
	// New content has its own height.
	React.useEffect(() => () => { release.current?.(); release.current = null; }, [render]);
	if (parked) {
		const props = { ref: attach as any, 'aria-hidden': true, 'data-tt-parked-row': '', style: parked.style };
		return parked.tag === 'tr' ? <tr {...props}><td colSpan={1000} style={{ padding: 0, border: 0 }} /></tr> : React.createElement(parked.tag, props);
	}
	const content = drawn(() => render(index, patient));
	if (content === HEAVY) return <KeepDrawing onContinue={() => setPatient(true)} />;
	const nodes = Array.isArray(content) ? content : [content];
	const only = nodes.length === 1 ? nodes[0] : null;
	return <>{React.isValidElement(only) && typeof only.type === 'string' ? React.cloneElement(only as React.ReactElement<any>, { ref: attach }) : content}</>;
});

export function ProgressiveRows({ count, rowCost, placeholder = 'div', render }: {
	count: number;
	/** Roughly how many values one row resolves. */
	rowCost: number;
	placeholder?: Placeholder;
	/** Keep this function stable: a new one redraws every row. */
	render: RenderRow;
}) {
	const step = Math.max(1, Math.min(MOST_ROWS_PER_STEP, Math.round(VALUES_PER_STEP / Math.max(1, rowCost))));
	// The number drawn survives a refresh or a filter, so the page never
	// collapses under somebody who has scrolled.
	const [wanted, setWanted] = React.useState(step);
	const [paused, setPaused] = React.useState(false);
	const shown = Math.min(count, wanted);
	const more = shown < count;
	const watch = useNearScreen();
	const edge = React.useRef<HTMLElement | null>(null);
	const last = React.useRef({ at: '', still: 0 });
	React.useEffect(() => {
		const element = edge.current;
		if (!element || !more || paused) return;
		// Watching again after each step asks whether the edge is still near.
		return watch(element, (near) => {
			if (!near) return;
			const box = element.getBoundingClientRect();
			const at = `${Math.round(box.top + window.scrollY)}:${Math.round(box.left + window.scrollX)}`;
			last.current = { at, still: at === last.current.at ? last.current.still + 1 : 0 };
			if (last.current.still >= 3) setPaused(true);
			// A transition lets scrolling and taps go first while rows draw.
			else React.startTransition(() => setWanted(shown + step));
		});
	}, [watch, more, paused, shown, step]);
	React.useEffect(() => {
		if (!more) return;
		const all = () => setWanted(count);
		window.addEventListener('beforeprint', all);
		return () => window.removeEventListener('beforeprint', all);
	}, [more, count]);
	const rows: React.ReactNode[] = [];
	for (let index = 0; index < shown; index++) rows.push(<Row key={index} index={index} render={render} watch={watch} />);
	const button = paused ? <button type="button" onClick={() => { last.current = { at: '', still: 0 }; setPaused(false); setWanted(shown + step); }}>Show more</button> : null;
	const edgeProps = {
		ref: edge as any, 'data-tt-list-edge': '', ...(paused ? {} : { 'aria-hidden': true }),
		style: { gridColumn: '1 / -1', listStyle: 'none', ...(paused ? {} : { height: 1, width: 1, margin: '0 -1px -1px 0', padding: 0, border: 0 }) } as React.CSSProperties
	};
	return (
		<>
			{rows}
			{!more ? null : placeholder === 'tr' ? <tr {...edgeProps}><td colSpan={1000} style={{ padding: 0, border: 0 }}>{button}</td></tr> : React.createElement(placeholder, edgeProps, button)}
		</>
	);
}
