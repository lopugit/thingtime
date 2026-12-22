import React from 'react';
import { Box, Portal } from '@chakra-ui/react';

import { ThingContextMenu } from '../Thingtime/ContextMenu/ThingContextMenu';
import { createLongPress, hasBlockMenuItems, isMenuKey, keyboardMenuPoint, type BlockMenuSpec, type MenuPoint } from './blockMenuCore';

type OpenMenu = { spec: BlockMenuSpec; at: MenuPoint; trigger: HTMLElement | null; keyboard: boolean };

/**
 * Opens `resolve(target)`'s menu on right-click, touch long-press, the
 * context-menu key or Shift+F10. Spread `triggerProps` on the element that
 * holds the targets and render `menu`. A target with no menu keeps the
 * browser's own. A keyboard-opened menu takes focus and gives it back on close.
 */
export const useBlockMenu = (resolve: (target: Element) => BlockMenuSpec | null) => {
	const [open, setOpen] = React.useState<OpenMenu | null>(null);
	const resolveRef = React.useRef(resolve);
	resolveRef.current = resolve;

	const show = React.useCallback((target: EventTarget | null, at: MenuPoint, keyboard: boolean) => {
		if (!(target instanceof Element)) return false;
		const spec = resolveRef.current(target);
		if (!hasBlockMenuItems(spec)) return false;
		setOpen({ spec, at, trigger: target instanceof HTMLElement ? target : null, keyboard });
		return true;
	}, []);
	const press = React.useMemo(() => createLongPress<EventTarget | null>((at, target) => show(target, at, false)), [show]);
	React.useEffect(() => () => press.end(), [press]);

	const triggerProps = React.useMemo(
		() => ({
			onContextMenu: (event: React.MouseEvent) => {
				// A long-press already opened it; Android also fires contextmenu then.
				if (press.fired) {
					event.preventDefault();
					return;
				}
				if (show(event.target, { x: event.clientX, y: event.clientY }, false)) {
					event.preventDefault();
					press.claim();
				}
			},
			onPointerDown: (event: React.PointerEvent) => {
				// Only a target with a menu waits for a long-press; others keep their own touch behaviour.
				const hasMenu = event.target instanceof Element && hasBlockMenuItems(resolveRef.current(event.target));
				press.down({ x: event.clientX, y: event.clientY }, hasMenu ? event.pointerType : 'mouse', event.target);
			},
			onPointerMove: (event: React.PointerEvent) => press.move({ x: event.clientX, y: event.clientY }),
			onPointerUp: () => press.end(),
			onPointerCancel: () => press.end(),
			onClickCapture: (event: React.MouseEvent) => {
				if (!press.fired) return;
				event.preventDefault();
				event.stopPropagation();
				press.consume();
			},
			onDragStartCapture: (event: React.DragEvent) => {
				if (press.pressing) event.preventDefault();
			},
			onKeyDown: (event: React.KeyboardEvent) => {
				if (!isMenuKey(event) || !(event.target instanceof HTMLElement)) return;
				if (show(event.target, keyboardMenuPoint(event.target.getBoundingClientRect()), true)) event.preventDefault();
			}
		}),
		[press, show]
	);

	const openRef = React.useRef(open);
	openRef.current = open;
	const close = React.useCallback(() => {
		const current = openRef.current;
		setOpen(null);
		if (current?.keyboard) current.trigger?.focus();
	}, []);

	const menu = !open ? null : 'model' in open.spec ? (
		<ThingContextMenu
			model={open.spec.model}
			open
			presentation="context"
			position={open.at}
			meta={{ path: open.spec.title }}
			autoFocus={open.keyboard}
			onAction={open.spec.onAction}
			onClose={close}
		/>
	) : (
		<NativeMenu at={open.at} onClose={close}>
			{open.spec.node}
		</NativeMenu>
	);
	return { triggerProps, menu };
};

/** A native part drawn where the menu opened; a click outside or Escape closes it. */
const NativeMenu = ({ at, onClose, children }: { at: MenuPoint; onClose: () => void; children: React.ReactNode }) => {
	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [onClose]);
	return (
		<Portal>
			<Box position="fixed" inset={0} zIndex={10259} onClick={onClose} onContextMenu={(event) => event.preventDefault()} />
			<Box
				position="fixed"
				left={`${Math.max(8, Math.min(at.x, window.innerWidth - 240))}px`}
				top={`${at.y}px`}
				zIndex={10260}
				background="var(--tt-card, #ffffff)"
				borderRadius="var(--tt-radius-md, 10px)"
				boxShadow="var(--tt-shadow-popover, 0 8px 30px rgba(0,0,0,0.12))"
				padding={1}
			>
				{children}
			</Box>
		</Portal>
	);
};
