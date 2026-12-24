import React from 'react';
import { createPortal } from 'react-dom';

import { operatorBoxes } from './liveSelection';
import type { WebpageBlock } from './webpageBlocks';
import { TEMPLATE_NODE_ATTRIBUTE, type ComponentElementSelection } from './componentElements';

// What a click or hover picks on the canvas. Components: the whole component
// block, then its elements once that component is selected. Elements: the
// innermost element straight away.
export type SelectionLevel = 'components' | 'elements';

/** Every drawn copy of one template node of one block: ttEach rows inside the
 * Component draw many, and so does a list row that holds the block. */
export const drawnCopies = (root: ParentNode, blockId: string, path: string): HTMLElement[] =>
	Array.from(root.querySelectorAll<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"] [${TEMPLATE_NODE_ATTRIBUTE}="${CSS.escape(path)}"]`)).filter(
		(node) => node.closest<HTMLElement>('[data-block-id]')?.dataset.blockId === blockId
	);

/** The template element a pointer at target picks, or null when it picks the block. */
export const pickTemplateElement = (target: Element, level: SelectionLevel, selectedBlockId: string | null) => {
	const node = target.closest<HTMLElement>(`[${TEMPLATE_NODE_ATTRIBUTE}]`);
	const frame = target.closest<HTMLElement>('[data-block-id]');
	if (!node || !frame || node.closest('[data-block-id]') !== frame) return null;
	const blockId = frame.dataset.blockId || '';
	if (level !== 'elements' && selectedBlockId !== blockId) return null;
	return { blockId, path: node.getAttribute(TEMPLATE_NODE_ATTRIBUTE) || '', node };
};

type Outline = { left: number; top: number; width: number; height: number; tone: 'selected' | 'copy' | 'hover' };

/** Outlines for the hovered and selected elements inside components, drawn
 * over the page without taking clicks or changing its layout. */
export function ComponentElementChrome({
	surface,
	enabled,
	level,
	selectedBlockId,
	element,
	label,
	selectedBlock
}: {
	surface: React.RefObject<HTMLElement | null>;
	enabled: boolean;
	level: SelectionLevel;
	selectedBlockId: string | null;
	element: ComponentElementSelection | null;
	label: string;
	// A selected block with no element of its own on the page, outlined around what it draws.
	selectedBlock: WebpageBlock | null;
}) {
	const [hover, setHover] = React.useState<{ blockId: string; path: string } | null>(null);
	const [view, setView] = React.useState<{ frame: DOMRect; outlines: Outline[]; chip: Outline | null } | null>(null);
	const page = surface.current;

	React.useEffect(() => {
		if (!enabled || !page) return;
		const move = (event: PointerEvent) => {
			const hit = event.target instanceof page.ownerDocument.defaultView!.Element ? pickTemplateElement(event.target, level, selectedBlockId) : null;
			setHover((current) => (hit ? (current?.blockId === hit.blockId && current.path === hit.path ? current : { blockId: hit.blockId, path: hit.path }) : null));
		};
		const leave = () => setHover(null);
		page.addEventListener('pointermove', move, { passive: true });
		page.addEventListener('pointerleave', leave);
		return () => {
			page.removeEventListener('pointermove', move);
			page.removeEventListener('pointerleave', leave);
			setHover(null);
		};
	}, [enabled, page, level, selectedBlockId]);

	// Follow the drawn elements through scrolling, resizing and live data.
	React.useEffect(() => {
		if (!enabled || !page || (!hover && !element && !selectedBlock)) {
			setView(null);
			return;
		}
		let frameId = 0;
		let last = '';
		const tick = () => {
			const doc = page.ownerDocument;
			const box = (node: HTMLElement, tone: Outline['tone']): Outline => {
				const rect = node.getBoundingClientRect();
				return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, tone };
			};
			const outlines: Outline[] = [];
			let chip: Outline | null = null;
			if (element) {
				const copies = drawnCopies(doc, element.blockId, element.path);
				const primary = copies[element.index] || copies[0];
				for (const copy of copies) outlines.push(box(copy, copy === primary ? 'selected' : 'copy'));
				if (primary) chip = box(primary, 'selected');
			}
			if (hover && !(element && hover.blockId === element.blockId && hover.path === element.path))
				for (const copy of drawnCopies(doc, hover.blockId, hover.path)) outlines.push(box(copy, 'hover'));
			if (selectedBlock) for (const { left, top, right, bottom } of operatorBoxes(page, selectedBlock)) outlines.push({ left, top, width: right - left, height: bottom - top, tone: 'selected' });
			const frame = page.getBoundingClientRect();
			const key = JSON.stringify([frame, outlines, chip]);
			if (key !== last) {
				last = key;
				setView({ frame, outlines, chip });
			}
			frameId = doc.defaultView!.requestAnimationFrame(tick);
		};
		tick();
		return () => page.ownerDocument.defaultView!.cancelAnimationFrame(frameId);
	}, [enabled, page, hover, element, selectedBlock]);

	if (!view || !page) return null;
	const accent = 'var(--tt-accent, hotpink)';
	return createPortal(
		<div
			aria-hidden
			data-testid="component-element-chrome"
			style={{ position: 'fixed', left: view.frame.left, top: view.frame.top, width: view.frame.width, height: view.frame.height, overflow: 'hidden', pointerEvents: 'none', zIndex: 10050 }}
		>
			{view.outlines.map((outline, index) => (
				<div
					key={index}
					data-tone={outline.tone}
					style={{
						position: 'absolute',
						left: outline.left - view.frame.left,
						top: outline.top - view.frame.top,
						width: outline.width,
						height: outline.height,
						boxSizing: 'border-box',
						borderRadius: 4,
						border: outline.tone === 'selected' ? `2px solid ${accent}` : outline.tone === 'copy' ? `1px solid ${accent}` : `1px dashed ${accent}`,
						opacity: outline.tone === 'copy' ? 0.45 : 1
					}}
				/>
			))}
			{view.chip && label ? (
				<div
					data-testid="component-element-chip"
					style={{
						position: 'absolute',
						left: Math.max(0, view.chip.left - view.frame.left),
						top: Math.max(0, view.chip.top - view.frame.top - 22),
						maxWidth: '80%',
						overflow: 'hidden',
						textOverflow: 'ellipsis',
						whiteSpace: 'nowrap',
						padding: '2px 8px',
						borderRadius: 999,
						background: accent,
						color: '#fff',
						font: '600 11px/18px var(--tt-font-body, system-ui, sans-serif)'
					}}
				>
					{label}
				</div>
			) : null}
		</div>,
		page.ownerDocument.body
	);
}
