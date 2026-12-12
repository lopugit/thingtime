import React from 'react';

// Windowed rows for `ttEach: { virtualize: true }`. Rows near the screen are
// mounted; the rest are a single empty element of the row's last measured
// height (or `estimate`), so a grid keeps its cells, a table its rows and the
// scrollbar its length. There is no wrapper element: rows stay direct children
// of the authored grid, list or table.
//
// Opt-in, because the browser cannot find-in-page, print or jump to an anchor
// inside a row that is not mounted. Printing mounts every row first.

type Placeholder = 'div' | 'li' | 'tr';
export type RenderVirtualRow = (index: number, rootRef: (element: Element | null) => void) => React.ReactNode;

type Watch = (element: Element, call: (intersecting: boolean) => void) => () => void;

const useObserver = (margin: number): Watch => {
	const observer = React.useRef<{ io: IntersectionObserver; calls: Map<Element, (intersecting: boolean) => void> } | null>(null);
	React.useEffect(() => () => observer.current?.io.disconnect(), []);
	return React.useCallback((element, call) => {
		if (typeof IntersectionObserver === 'undefined') return () => {};
		if (!observer.current) {
			const calls = new Map<Element, (intersecting: boolean) => void>();
			const options = { rootMargin: `${margin}px 0px ${margin}px 0px`, scrollMargin: `${margin}px 0px ${margin}px 0px` } as IntersectionObserverInit;
			observer.current = { calls, io: new IntersectionObserver((entries) => { for (const entry of entries) calls.get(entry.target)?.(entry.isIntersecting); }, options) };
		}
		const { io, calls } = observer.current;
		calls.set(element, call);
		io.observe(element);
		return () => { calls.delete(element); io.unobserve(element); };
	}, [margin]);
};

const Slot = React.memo(function Slot({ index, initial, estimate, placeholder, near, far, all, render }: {
	index: number;
	initial: boolean;
	estimate: number;
	placeholder: Placeholder;
	near: Watch;
	far: Watch;
	all: boolean;
	render: RenderVirtualRow;
}) {
	const [mounted, setMounted] = React.useState(initial);
	const [element, setElement] = React.useState<Element | null>(null);
	const height = React.useRef<number | null>(null);
	const show = mounted || all;
	// The mounted row's root, or the placeholder, is what the observers watch.
	const rootRef = React.useCallback((node: Element | null) => setElement(node), []);
	React.useEffect(() => {
		if (!element) return;
		if (!show) return near(element, (intersecting) => { if (intersecting) setMounted(true); });
		// Unmount only well past the mount distance, so a row at the edge does
		// not flicker in and out as its real height replaces the estimate.
		return far(element, (intersecting) => {
			if (intersecting || all) return;
			const box = element.getBoundingClientRect();
			if (box.height > 0) height.current = box.height;
			setMounted(false);
		});
	}, [element, show, near, far, all]);
	if (show) return <>{render(index, rootRef)}</>;
	const style: React.CSSProperties = { height: height.current ?? estimate, listStyle: 'none', margin: 0, padding: 0, border: 0 };
	const props = { ref: rootRef, 'data-tt-virtual-row': index, 'aria-hidden': true, style };
	return placeholder === 'tr' ? <tr {...props}><td colSpan={1000} style={{ padding: 0, border: 0 }} /></tr> : React.createElement(placeholder, props);
});

export function VirtualRows({ count, keyOf, placeholder = 'div', estimate, overscan, render }: {
	count: number;
	keyOf: (index: number) => React.Key;
	placeholder?: Placeholder;
	/** Height in px a row takes before it has been measured. */
	estimate: number;
	/** How far beyond the screen, in px, rows are mounted. */
	overscan: number;
	/** Keep this function stable: a new one redraws every mounted row. */
	render: RenderVirtualRow;
}) {
	const near = useObserver(overscan);
	const far = useObserver(overscan * 2 + 400);
	const [all, setAll] = React.useState(false);
	React.useEffect(() => {
		const before = () => setAll(true);
		const after = () => setAll(false);
		window.addEventListener('beforeprint', before);
		window.addEventListener('afterprint', after);
		return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
	}, []);
	// Rows that fit on the first screens mount at once, so nothing pops in.
	const [first] = React.useState(() => Math.max(4, Math.ceil(((typeof window === 'undefined' ? 900 : window.innerHeight) + overscan) / Math.max(40, estimate))));
	const slots: React.ReactNode[] = [];
	for (let index = 0; index < count; index++)
		slots.push(<Slot key={keyOf(index)} index={index} initial={index < first} estimate={estimate} placeholder={placeholder} near={near} far={far} all={all} render={render} />);
	return <>{slots}</>;
}
