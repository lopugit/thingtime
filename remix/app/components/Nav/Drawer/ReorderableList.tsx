import React from 'react';
import { Box } from '@chakra-ui/react';

// Click-and-hold (then drag) reorderable vertical list.
// Pointer-events based so it works for mouse and touch without extra deps:
// - hold HOLD_MS with the pointer mostly still to arm the drag
// - moving before the hold completes cancels it (so taps/scrolls still work)
// - while dragging, non-active items preview-shift out of the way
// - on release the new id order is committed via onReorder
//
// useHoldReorder is the hold-to-drag mechanics on their own. The drawer's
// lists draw through ReorderableList below; Builder templates (ttReorder,
// Kinds/TemplateReorder.tsx) drive the same hook over their own row elements.

export interface ReorderableEntry {
	id: string;
	node: React.ReactNode;
}

interface ReorderableListProps {
	items: ReorderableEntry[];
	onReorder: (ids: string[]) => void;
	disabled?: boolean;
	// When enabled, a drag can only start from an element marked with
	// data-reorder-handle. Existing drawer lists deliberately keep their
	// click-and-hold-anywhere behaviour.
	handleOnly?: boolean;
	// restrict where a drag may start (e.g. a dedicated handle) so a list of
	// composite entries can nest other ReorderableLists without both arming
	// from the same pointerdown
	shouldStartDrag?: (event: React.PointerEvent) => boolean;
}

export const REORDER_HOLD_MS = 280;
export const REORDER_MOVE_CANCEL_PX = 8;

export interface ReorderRects {
	[id: string]: { top: number; height: number; center: number };
}

export interface ReorderDrag {
	activeId: string;
	delta: number;
	order: string[];
}

/** One press on a row: armed once the hold completes, measured at that moment. */
export interface ReorderSession {
	id: string;
	pointerId: number;
	startX: number;
	startY: number;
	startIds: string[];
	armed: boolean;
	lastDelta: number;
	rects?: ReorderRects;
	gap?: number;
	order?: string[];
	holdTimer?: ReturnType<typeof setTimeout>;
	onPointerMove?: (event: PointerEvent) => void;
	onPointerUp?: (event: PointerEvent) => void;
	onPointerCancel?: () => void;
}

/** The order while the held row sits `delta` px from where it started. */
export const reorderedIds = (startIds: string[], rects: ReorderRects, activeId: string, delta: number): string[] => {
	const activeCenter = rects[activeId].center + delta;
	const others = startIds.filter((id) => id !== activeId);

	let newIndex = 0;
	others.forEach((id) => {
		if (rects[id].center < activeCenter) {
			newIndex += 1;
		}
	});

	const order = [...others];
	order.splice(newIndex, 0, activeId);

	return order;
};

/** How far a row that is not held moves out of the way while dragging (0: stays). */
export const reorderShift = (session: ReorderSession, drag: ReorderDrag, id: string): number => {
	const origIndex = session.startIds.indexOf(id);
	const previewIndex = drag.order.indexOf(id);

	if (origIndex === -1 || previewIndex === -1 || origIndex === previewIndex) {
		return 0;
	}

	const activeHeight = session.rects?.[drag.activeId]?.height || 0;
	return (previewIndex - origIndex) * (activeHeight + (session.gap || 0));
};

/** How far a row moves to sit in its slot of `order` (rows keep their heights). */
export const settledShift = (session: ReorderSession, order: string[], id: string): number => {
	const rects = session.rects;
	const first = rects?.[session.startIds[0]];

	if (!rects || !first || !rects[id]) {
		return 0;
	}

	let top = first.top;
	for (const each of order) {
		if (each === id) {
			return top - rects[id].top;
		}
		top += (rects[each]?.height || 0) + (session.gap || 0);
	}

	return 0;
};

// Swallow the click that follows a drag release, wherever it lands, before any
// handler (a link, a ttAction surface) sees it.
export const swallowNextClick = () => {
	const swallow = (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
	};

	window.addEventListener('click', swallow, { capture: true, once: true });
	setTimeout(() => {
		window.removeEventListener('click', swallow, { capture: true });
	}, 120);
};

export const useHoldReorder = (options: {
	/** The element drawn for a row, measured when the hold completes. */
	element: (id: string) => Element | null | undefined;
	/** A drop that changed the order. */
	onDrop: (order: string[], session: ReorderSession) => void;
	disabled?: boolean;
}) => {
	const optionsRef = React.useRef(options);
	optionsRef.current = options;

	const sessionRef = React.useRef<ReorderSession | null>(null);
	const [drag, setDrag] = React.useState<ReorderDrag | null>(null);

	const cleanupSession = React.useCallback(() => {
		const session = sessionRef.current;

		if (!session) {
			return;
		}

		clearTimeout(session.holdTimer);
		window.removeEventListener('pointermove', session.onPointerMove!);
		window.removeEventListener('pointerup', session.onPointerUp!);
		window.removeEventListener('pointercancel', session.onPointerCancel!);

		try {
			document.body.style.userSelect = '';
			document.body.style.cursor = '';
		} catch {
			// nothing
		}

		sessionRef.current = null;
		setDrag(null);
	}, []);

	// unmount safety
	React.useEffect(() => {
		return () => {
			cleanupSession();
		};
	}, [cleanupSession]);

	const armDrag = React.useCallback(
		(session: ReorderSession) => {
			const rects: ReorderRects = {};

			session.startIds.forEach((id: string) => {
				const el = optionsRef.current.element(id);
				if (el) {
					const rect = el.getBoundingClientRect();
					rects[id] = {
						top: rect.top,
						height: rect.height,
						center: rect.top + rect.height / 2
					};
				}
			});

			// if anything failed to measure, bail rather than glitch
			if (session.startIds.some((id: string) => !rects[id])) {
				cleanupSession();
				return;
			}

			let gap = 0;
			if (session.startIds.length >= 2) {
				const first = rects[session.startIds[0]];
				const second = rects[session.startIds[1]];
				gap = Math.max(0, second.top - (first.top + first.height));
			}

			session.rects = rects;
			session.gap = gap;
			session.armed = true;
			session.order = session.startIds;

			try {
				document.body.style.userSelect = 'none';
				document.body.style.cursor = 'grabbing';
			} catch {
				// nothing
			}

			setDrag({
				activeId: session.id,
				delta: session.lastDelta || 0,
				order: session.startIds
			});
		},
		[cleanupSession]
	);

	/** Start a hold on row `id` of `ids` (the list's current order). */
	const start = React.useCallback(
		(event: React.PointerEvent, id: string, ids: string[], canStart?: (event: React.PointerEvent) => boolean): boolean => {
			if (optionsRef.current.disabled || sessionRef.current) {
				return false;
			}

			// primary button / touch only
			if ((event.pointerType === 'mouse' && event.button !== 0) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
				return false;
			}

			if (canStart && !canStart(event)) {
				return false;
			}

			const session: ReorderSession = {
				id,
				pointerId: event.pointerId,
				startX: event.clientX,
				startY: event.clientY,
				startIds: [...ids],
				armed: false,
				lastDelta: 0
			};

			session.onPointerMove = (e: PointerEvent) => {
				if (e.pointerId !== session.pointerId) {
					return;
				}

				const dx = e.clientX - session.startX;
				const dy = e.clientY - session.startY;

				if (!session.armed) {
					// moving before the hold completes = scroll/click intent
					if (Math.hypot(dx, dy) > REORDER_MOVE_CANCEL_PX) {
						cleanupSession();
					}
					return;
				}

				session.lastDelta = dy;
				const order = reorderedIds(session.startIds, session.rects!, session.id, dy);
				session.order = order;

				setDrag({
					activeId: session.id,
					delta: dy,
					order
				});
			};

			session.onPointerUp = (e: PointerEvent) => {
				if (e.pointerId !== session.pointerId) {
					return;
				}

				if (session.armed) {
					const finalOrder: string[] = session.order || session.startIds;
					const changed = finalOrder.some((orderedId: string, index: number) => orderedId !== session.startIds[index]);

					if (changed) {
						optionsRef.current.onDrop(finalOrder, session);
					}

					swallowNextClick();
				}

				cleanupSession();
			};

			session.onPointerCancel = () => {
				cleanupSession();
			};

			session.holdTimer = setTimeout(() => {
				if (sessionRef.current === session) {
					armDrag(session);
				}
			}, REORDER_HOLD_MS);

			sessionRef.current = session;

			window.addEventListener('pointermove', session.onPointerMove);
			window.addEventListener('pointerup', session.onPointerUp);
			window.addEventListener('pointercancel', session.onPointerCancel);

			return true;
		},
		[armDrag, cleanupSession]
	);

	const onDragStartCapture = React.useCallback((event: React.DragEvent) => {
		// Anchors and images can start a native HTML drag, which sends
		// pointercancel and tears down our held-row reorder. Keep the pointer
		// stream while reordering; ordinary/modified link drags stay native.
		if (sessionRef.current?.armed) {
			event.preventDefault();
		}
	}, []);

	// Android Chrome opens the link context menu on long press, which cancels
	// the pointer stream mid-drag.
	const onContextMenuCapture = React.useCallback((event: React.MouseEvent) => {
		if (sessionRef.current) {
			event.preventDefault();
		}
	}, []);

	return { drag, sessionRef, start, onDragStartCapture, onContextMenuCapture };
};

export const ReorderableList = (props: ReorderableListProps) => {
	const { items, onReorder, disabled, handleOnly, shouldStartDrag } = props;
	const shouldStartDragRef = React.useRef(shouldStartDrag);
	shouldStartDragRef.current = shouldStartDrag;

	const ids = React.useMemo(() => items.map((item) => item.id), [items]);
	const idsRef = React.useRef(ids);
	idsRef.current = ids;

	const itemRefs = React.useRef(new Map<string, HTMLDivElement>());
	const touchMoveCleanups = React.useRef(new Map<string, () => void>());
	const itemRefCallbacks = React.useRef(new Map<string, (el: HTMLDivElement | null) => void>());

	// holds the just-committed order until the parent's ordering prop catches
	// up (onReorder lands via the setThingtime queue a render later) so the
	// drop never paints one frame in the old order
	const [pendingOrder, setPendingOrder] = React.useState<string[] | null>(null);

	const onReorderRef = React.useRef(onReorder);
	onReorderRef.current = onReorder;

	React.useEffect(() => {
		if (!pendingOrder) {
			return;
		}

		const sameSet = ids.length === pendingOrder.length && ids.every((id) => pendingOrder.includes(id));
		const caughtUp = sameSet && ids.every((id, index) => id === pendingOrder[index]);

		// clear once the parent matches — or diverges (items changed under us)
		if (caughtUp || !sameSet) {
			setPendingOrder(null);
		}
	}, [ids, pendingOrder]);

	const {
		drag,
		sessionRef,
		start,
		onDragStartCapture: onItemDragStartCapture,
		onContextMenuCapture: onItemContextMenuCapture
	} = useHoldReorder({
		element: (id) => itemRefs.current.get(id),
		disabled,
		onDrop: (finalOrder) => {
			setPendingOrder(finalOrder);
			onReorderRef.current?.(finalOrder);
		}
	});

	const onItemPointerDown = (event: React.PointerEvent, id: string) =>
		start(event, id, idsRef.current, (e) => {
			if (handleOnly) {
				const target = e.target instanceof Element ? e.target : null;
				if (!target?.closest('[data-reorder-handle]')) {
					return false;
				}
			}

			return !shouldStartDragRef.current || shouldStartDragRef.current(e);
		});

	// iOS decides whether a touch may scroll when the touch starts, so a
	// touchmove listener added after pointerdown is too late: the drawer
	// scrolled and sent pointercancel instead of moving the held row. Each row
	// keeps a non-passive listener that blocks scrolling only while armed.
	const setItemRef = React.useCallback((id: string, el: HTMLDivElement | null) => {
		touchMoveCleanups.current.get(id)?.();
		touchMoveCleanups.current.delete(id);

		if (!el) {
			itemRefs.current.delete(id);
			return;
		}

		itemRefs.current.set(id, el);
		const onTouchMove = (e: TouchEvent) => {
			if (sessionRef.current?.armed) {
				e.preventDefault();
			}
		};
		el.addEventListener('touchmove', onTouchMove, { passive: false });
		touchMoveCleanups.current.set(id, () => el.removeEventListener('touchmove', onTouchMove));
	}, [sessionRef]);

	// stable per-id ref so re-renders during a drag don't re-bind listeners
	const itemRef = (id: string) => {
		let callback = itemRefCallbacks.current.get(id);
		if (!callback) {
			callback = (el: HTMLDivElement | null) => setItemRef(id, el);
			itemRefCallbacks.current.set(id, callback);
		}
		return callback;
	};

	// Touch long-press on a link starts iOS's own link drag (the floating URL
	// preview) or callout and cancels our pointer stream. Long-press means
	// reorder on touch, so turn those off there; desktop keeps native link drag.
	const touchSx = React.useMemo(() => {
		const noNativeHold = {
			WebkitUserDrag: 'none',
			WebkitTouchCallout: 'none',
			userSelect: 'none',
			WebkitUserSelect: 'none'
		};

		return {
			touchAction: 'pan-y',
			...(disabled
				? {}
				: {
						'@media (pointer: coarse)': handleOnly
							? { '& [data-reorder-handle], & [data-reorder-handle] *': noNativeHold }
							: { ...noNativeHold, '& a, & img': noNativeHold }
					})
		};
	}, [disabled, handleOnly]);

	const session = sessionRef.current;

	const renderItems = React.useMemo(() => {
		if (!pendingOrder) {
			return items;
		}

		return [...items].sort((a, b) => pendingOrder.indexOf(a.id) - pendingOrder.indexOf(b.id));
	}, [items, pendingOrder]);

	return (
		<>
			{renderItems.map((item) => {
				const isActive = drag?.activeId === item.id;

				let transform;
				let transition;

				if (drag && session?.armed) {
					if (isActive) {
						transform = `translateY(${drag.delta}px) scale(1.02)`;
						transition = 'none';
					} else {
						const shift = reorderShift(session, drag, item.id);

						if (shift) {
							transform = `translateY(${shift}px)`;
						}

						transition = 'transform 0.16s ease-out';
					}
				}

				return (
					<Box
						key={item.id}
						ref={itemRef(item.id)}
						position="relative"
						zIndex={isActive ? 1 : undefined}
						sx={touchSx}
						borderRadius="var(--tt-radius-sm, 8px)"
						transform={transform}
						transition={transition}
						boxShadow={isActive ? 'var(--tt-shadow-popover, 0 16px 40px -12px rgba(20, 20, 40, 0.3))' : undefined}
						opacity={isActive ? 0.95 : undefined}
						background={isActive ? 'var(--tt-card, #ffffff)' : undefined}
						cursor={isActive ? 'grabbing' : undefined}
						onDragStartCapture={onItemDragStartCapture}
						onContextMenuCapture={onItemContextMenuCapture}
						onPointerDown={(e) => onItemPointerDown(e, item.id)}
					>
						{item.node}
					</Box>
				);
			})}
		</>
	);
};
