import React from 'react';
import { NativeControlsEnabled } from './NativeComponentControls';

// A carousel mounts the slide on show and its neighbours, never the whole set,
// so a card can hold any number of photos. Neighbours load once the carousel has
// been on screen for a moment; everything else waits.

/** Positions of named carousels in one component. They outlive a card that is
 * scrolled away, and let a thumbnail move its card's carousel:
 *   ttAction: '$ui', ttActionInputs: { op: 'slide', carousel: 'photos-{item.id}', to: '{index}' } */
export class CarouselPositions {
	private positions = new Map<string, number>();
	private listeners = new Map<string, Set<() => void>>();
	get = (name: string): number => this.positions.get(name) ?? 0;
	set = (name: string, index: number): void => {
		if (this.get(name) === index) return;
		this.positions.set(name, index);
		this.listeners.get(name)?.forEach((listener) => listener());
	};
	subscribe = (name: string, listener: () => void): (() => void) => {
		if (!this.listeners.has(name)) this.listeners.set(name, new Set());
		this.listeners.get(name)!.add(listener);
		return () => {
			const listeners = this.listeners.get(name);
			listeners?.delete(listener);
			if (!listeners?.size) this.listeners.delete(name);
		};
	};
	/** The `slide` local control. `to` is an index from 0; `by` is a step. */
	move = (input: Record<string, unknown>): void => {
		if (typeof input.carousel !== 'string' || !input.carousel) return;
		const to = input.to === undefined || input.to === '' ? this.get(input.carousel) + Number(input.by ?? 1) : Number(input.to);
		if (Number.isSafeInteger(to)) this.set(input.carousel, to);
	};
}
export const ComponentCarousels = React.createContext<CarouselPositions | null>(null);

/** Slides to mount: the current one, then neighbours outward. */
export const carouselSlides = (count: number, current: number, preload: number, loop: boolean): number[] => {
	const slides = new Set([current]);
	for (let offset = 1; offset <= preload && slides.size < count; offset++) {
		for (const index of [current + offset, current - offset]) {
			if (index >= 0 && index < count) slides.add(index);
			else if (loop) slides.add(((index % count) + count) % count);
		}
	}
	return [...slides];
};

const ON_SCREEN_MS = 250;
const arrow: React.CSSProperties = { position: 'absolute', top: 'calc(50% - 22px)', width: 44, height: 44, display: 'grid', placeItems: 'center', border: 0, borderRadius: '50%', background: 'rgba(0,0,0,.45)', color: 'white', fontSize: 22, lineHeight: 1, cursor: 'pointer' };

export function ComponentCarousel({ count, slide, name, label, preload, loop, arrows, counter, className }: {
	count: number;
	slide: (index: number, neighbour: boolean) => React.ReactNode;
	name?: unknown;
	label?: unknown;
	/** Neighbours to load on each side; 1 unless set. 0 turns preloading off. */
	preload?: unknown;
	loop?: unknown;
	arrows?: unknown;
	counter?: unknown;
	className?: unknown;
}) {
	const enabled = React.useContext(NativeControlsEnabled);
	const inherited = React.useContext(ComponentCarousels);
	const [own] = React.useState(() => new CarouselPositions());
	const key = typeof name === 'string' && name ? name : '';
	const positions = (key && inherited) || own;
	const stored = React.useSyncExternalStore(React.useCallback((listener) => positions.subscribe(key, listener), [positions, key]), () => positions.get(key), () => 0);
	const root = React.useRef<HTMLDivElement>(null);
	const [onScreen, setOnScreen] = React.useState(false);
	const neighbours = preload === undefined || preload === true || preload === 'true' ? 1 : Math.max(0, Math.trunc(Number(preload)) || 0);
	React.useEffect(() => {
		if (!root.current || onScreen || !neighbours || count < 2 || typeof IntersectionObserver === 'undefined') return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const observer = new IntersectionObserver((entries) => {
			clearTimeout(timer);
			if (entries[entries.length - 1].isIntersecting) timer = setTimeout(() => setOnScreen(true), ON_SCREEN_MS);
		});
		observer.observe(root.current);
		return () => { clearTimeout(timer); observer.disconnect(); };
	}, [onScreen, neighbours, count]);
	const touch = React.useRef<{ x: number; y: number } | null>(null);
	if (count < 1) return null;
	const loops = loop !== false && loop !== 'false';
	const current = Math.min(count - 1, Math.max(0, stored));
	const go = (by: number) => {
		const next = current + by;
		positions.set(key, loops ? (next + count) % count : Math.min(count - 1, Math.max(0, next)));
	};
	const control = (by: number, text: string, symbol: string, side: 'left' | 'right') => (
		<button type="button" aria-label={text} disabled={!enabled || (!loops && (by < 0 ? current === 0 : current === count - 1))}
			onClick={(event) => { event.stopPropagation(); go(by); }} style={{ ...arrow, [side]: 8 }}>{symbol}</button>
	);
	return (
		<div ref={root} role="group" aria-roledescription="carousel" aria-label={typeof label === 'string' && label ? label : 'Photos'}
			className={typeof className === 'string' ? className : undefined} data-tt-carousel="" style={{ position: 'relative', touchAction: 'pan-y' }}
			onKeyDown={(event) => {
				if (!enabled || (event.target as Element).closest('input,textarea,select,[contenteditable]') || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
				event.preventDefault();
				go(event.key === 'ArrowLeft' ? -1 : 1);
			}}
			onTouchStart={(event) => { touch.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; }}
			onTouchEnd={(event) => {
				const from = touch.current, to = event.changedTouches[0];
				touch.current = null;
				if (!enabled || count < 2 || !from || !to) return;
				const x = to.clientX - from.x;
				if (Math.abs(x) > 40 && Math.abs(x) > Math.abs(to.clientY - from.y) * 1.5) go(x < 0 ? 1 : -1);
			}}
		>
			{carouselSlides(count, current, onScreen ? neighbours : 0, loops).sort((a, b) => a - b).map((index) => (
				<div key={index} hidden={index !== current} data-tt-slide={index} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${count}`}>{slide(index, index !== current)}</div>
			))}
			{count > 1 && arrows !== false && arrows !== 'false' ? <>{control(-1, 'Previous', '‹', 'left')}{control(1, 'Next', '›', 'right')}</> : null}
			{count > 1 && counter !== false && counter !== 'false' ? <span aria-live="polite" style={{ position: 'absolute', right: 8, bottom: 8, padding: '2px 8px', borderRadius: 999, background: 'rgba(0,0,0,.55)', color: 'white', fontSize: 12 }}>{current + 1} / {count}</span> : null}
		</div>
	);
}
