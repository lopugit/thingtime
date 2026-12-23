import React from 'react';
import { HEAVY, KeepDrawing, drawn } from './KeepDrawing';

// Draw a long list in steps, without a wrapper element: rows stay direct
// children of the authored grid, list or table, so its CSS keeps working.
//
// - The first step draws at once. Every other row then follows through one
//   page-wide queue, a step at a time while the browser is idle, until the whole
//   list is on the page. Rows are never taken away again, so find-in-page,
//   printing, anchors and screen readers see every row.
// - Each step is a transition, so scrolling, typing and taps always go first.
//   Lists near the screen jump the queue; the rest fill in page order.
// - The queue is a runaway guard on time and memory, never on a count: nested
//   repeats can ask for 24^11 rows in a few hundred bytes. Once the page has
//   spent BACKGROUND_BUSY_MS drawing in the background, or the tab is nearly out
//   of memory where the browser reports it, the rest of each list draws as it
//   comes near the screen instead. Rows that take up no room then stop by
//   themselves and offer a button, so a list of nothing never grows forever.

type Placeholder = 'div' | 'li' | 'tr';
const NEAR_SCREEN = '200% 100% 200% 100%';
const VALUES_PER_STEP = 1500;
const MOST_ROWS_PER_STEP = 200;
// Quicker steps grow, slower ones shrink. React yields inside a step, so this is
// not a freeze. Smaller steps cost more than they save: each one repaints the
// page, and waits up to 200 ms for idle while anything on it is animating.
const STEP_TARGET_MS = 120;
const LARGEST_STEP = 2000;
const BACKGROUND_BUSY_MS = 60_000;
const MEMORY_SHARE = 0.8;
// A step that has not landed by then no longer holds up other lists.
const STEP_PATIENCE_MS = 1000;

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

// ── The page-wide queue ────────────────────────────────────────────────────

type Waiting = {
	/** Draw one more step; resolves once it is on the page (or given up on). */
	grow: () => Promise<void>;
	edge: () => Element | null;
	near: boolean;
	/** The queue has stopped: draw the rest near the screen instead. */
	stop: () => void;
};

const idle = (then: () => void) => {
	const win = typeof window === 'undefined' ? null : (window as any);
	if (win?.requestIdleCallback) win.requestIdleCallback(then, { timeout: 200 });
	else if (win?.requestAnimationFrame) win.requestAnimationFrame(() => setTimeout(then, 0));
	else setTimeout(then, 0);
};

const lowOnMemory = (): boolean => {
	const memory = typeof performance === 'undefined' ? null : (performance as any).memory;
	return !!memory?.jsHeapSizeLimit && memory.usedJSHeapSize / memory.jsHeapSizeLimit > MEMORY_SHARE;
};

const before = (a: Element | null, b: Element | null) => !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

/** One queue per page so many lists (and lists inside rows) share the idle time
 * instead of competing for it. Exported for tests. */
export const createRowQueue = (budgetMs = BACKGROUND_BUSY_MS, memoryLow = lowOnMemory) => {
	const waiting = new Set<Waiting>();
	let spent = 0;
	let stopped = false;
	let running = false;
	const next = (): Waiting | null => {
		let best: Waiting | null = null;
		for (const entry of waiting) {
			if (!best || (entry.near && !best.near) || (entry.near === best.near && before(entry.edge(), best.edge()))) best = entry;
		}
		return best;
	};
	const stopAll = () => {
		stopped = true;
		for (const entry of waiting) entry.stop();
		waiting.clear();
	};
	const run = () => {
		if (running || stopped) return;
		running = true;
		idle(async () => {
			const entry = next();
			if (!entry) { running = false; return; }
			if (spent >= budgetMs || memoryLow()) { running = false; stopAll(); return; }
			const started = performance.now();
			await entry.grow();
			spent += performance.now() - started;
			running = false;
			run();
		});
	};
	return {
		add(entry: Waiting) {
			if (stopped) { entry.stop(); return () => {}; }
			waiting.add(entry);
			run();
			return () => { waiting.delete(entry); };
		},
		/** A list near the screen goes to the front. */
		poke: run,
		get stopped() { return stopped; },
		get spent() { return spent; }
	};
};
type RowQueue = ReturnType<typeof createRowQueue>;
let pageQueue: RowQueue | null = null;
const RowQueueContext = React.createContext<RowQueue | null>(null);
/** Pages that render more than once (tests, previews) can give each its own
 * queue; everything else shares one for the tab. */
export const RowQueueProvider = ({ children }: { children: React.ReactNode }) => {
	const [queue] = React.useState(() => createRowQueue());
	return <RowQueueContext.Provider value={queue}>{children}</RowQueueContext.Provider>;
};
const useRowQueue = (): RowQueue => React.useContext(RowQueueContext) ?? (pageQueue ??= createRowQueue());

// ── Rows ───────────────────────────────────────────────────────────────────

type RenderRow = (index: number, patient: boolean) => React.ReactNode;
const Row = React.memo(function Row({ index, render }: { index: number; render: RenderRow }) {
	const [patient, setPatient] = React.useState(false);
	const content = drawn(() => render(index, patient));
	if (content === HEAVY) return <KeepDrawing onContinue={() => setPatient(true)} />;
	return <>{content}</>;
});

type Mode = 'queue' | 'near' | 'held';

export function ProgressiveRows({ count, rowCost, placeholder = 'div', render, keyOf, initial = 0 }: {
	count: number;
	/** Roughly how many values one row resolves. */
	rowCost: number;
	placeholder?: Placeholder;
	/** Keep this function stable: a new one redraws every row. */
	render: RenderRow;
	/** Each row's identity, so a filtered or re-sorted list keeps row DOM. */
	keyOf?: (index: number) => React.Key;
	/** Rows that are already resolved and draw at once, before any step. */
	initial?: number;
}) {
	const first = Math.max(1, Math.min(MOST_ROWS_PER_STEP, Math.round(VALUES_PER_STEP / Math.max(1, rowCost))));
	const queue = useRowQueue();
	// The number drawn survives a refresh or a filter, so the page never
	// collapses under somebody who has scrolled.
	const [wanted, setWanted] = React.useState(first);
	const [mode, setMode] = React.useState<Mode>(() => (queue.stopped ? 'near' : 'queue'));
	const shown = Math.min(count, Math.max(wanted, initial));
	const more = shown < count;
	const watch = useNearScreen();
	const edge = React.useRef<HTMLElement | null>(null);
	const step = React.useRef(first);
	const landed = React.useRef<{ at: number; target: number; done: () => void } | null>(null);
	const latest = React.useRef({ shown, count });
	latest.current = { shown, count };

	// A queued step is done once React has put it on the page.
	React.useLayoutEffect(() => {
		const pending = landed.current;
		if (!pending || (shown < pending.target && shown < count)) return;
		const took = performance.now() - pending.at;
		step.current = Math.max(1, Math.min(LARGEST_STEP, Math.round(step.current * Math.min(2, Math.max(0.5, STEP_TARGET_MS / Math.max(1, took))))));
		landed.current = null;
		pending.done();
	}, [shown, count]);

	const near = React.useRef(false);
	React.useEffect(() => {
		if (!more || mode !== 'queue') return;
		const entry: Waiting = {
			near: near.current,
			edge: () => edge.current,
			stop: () => setMode('near'),
			grow: () => new Promise<void>((resolve) => {
				const { shown: now, count: total } = latest.current;
				if (now >= total) return resolve();
				let settled = false;
				const done = () => { if (!settled) { settled = true; resolve(); } };
				landed.current = { at: performance.now(), target: Math.min(total, now + step.current), done };
				setTimeout(done, STEP_PATIENCE_MS);
				// A transition lets scrolling and taps go first while rows draw.
				React.startTransition(() => setWanted((value) => Math.max(value, now + step.current)));
			})
		};
		const leave = queue.add(entry);
		const element = edge.current;
		const unwatch = element ? watch(element, (isNear) => { entry.near = near.current = isNear; if (isNear) queue.poke(); }) : () => {};
		return () => { unwatch(); leave(); landed.current?.done(); landed.current = null; };
	}, [queue, watch, more, mode]);

	// Once the queue has stopped, rows draw as the end of the list comes near.
	const last = React.useRef({ at: '', still: 0 });
	React.useEffect(() => {
		const element = edge.current;
		if (!element || !more || mode !== 'near') return;
		// Watching again after each step asks whether the edge is still near.
		return watch(element, (isNear) => {
			if (!isNear) return;
			const box = element.getBoundingClientRect();
			const at = `${Math.round(box.top + window.scrollY)}:${Math.round(box.left + window.scrollX)}`;
			last.current = { at, still: at === last.current.at ? last.current.still + 1 : 0 };
			if (last.current.still >= 3) setMode('held');
			else React.startTransition(() => setWanted(shown + first));
		});
	}, [watch, more, mode, shown, first]);

	React.useEffect(() => {
		if (!more) return;
		const all = () => setWanted(count);
		window.addEventListener('beforeprint', all);
		return () => window.removeEventListener('beforeprint', all);
	}, [more, count]);

	const rows: React.ReactNode[] = [];
	for (let index = 0; index < shown; index++) rows.push(<Row key={keyOf ? keyOf(index) : index} index={index} render={render} />);
	const held = mode === 'held';
	const button = held ? <button type="button" onClick={() => { last.current = { at: '', still: 0 }; setMode('near'); setWanted(shown + first); }}>Show more</button> : null;
	const edgeProps = {
		ref: edge as any, 'data-tt-list-edge': '', ...(held ? {} : { 'aria-hidden': true }),
		style: { gridColumn: '1 / -1', listStyle: 'none', ...(held ? {} : { height: 1, width: 1, margin: '0 -1px -1px 0', padding: 0, border: 0 }) } as React.CSSProperties
	};
	return (
		<>
			{rows}
			{!more ? null : placeholder === 'tr' ? <tr {...edgeProps}><td colSpan={1000} style={{ padding: 0, border: 0 }}>{button}</td></tr> : React.createElement(placeholder, edgeProps, button)}
		</>
	);
}
