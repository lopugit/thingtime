import type { WebpageBlock } from './webpageBlocks';

// Edit draws the page as visitors see it, so one block can be drawn many times
// (list rows), once, or not at all (a false branch, a hidden block). These read
// where a block is drawn from the page itself, by `data-block-id`.

const BLOCK = 'data-block-id';

/** Conditions, wraps, transparent lists, text runs, effects and dialogs add no element of their own to the live page. */
export const drawsOwnElement = (block: WebpageBlock): boolean =>
	!block.wrap && block.value === undefined && block.type !== 'condition' && block.tag !== 'tt-effect' && block.tag !== 'tt-dialog' &&
	!(block.type === 'collection' && block.props?.transparent === true);

const holdsElement = (block: WebpageBlock): boolean => drawsOwnElement(block) || !!block.children?.some(holdsElement);

export const blockCopies = (root: ParentNode, id: string): HTMLElement[] =>
	Array.from(root.querySelectorAll<HTMLElement>(`[${BLOCK}="${CSS.escape(id)}"]`));

const visible = (node: Element) => node.getClientRects().length > 0;

/** Every visible element that a block draws: its own, else those of its nearest drawn children. */
export const drawnNodes = (root: ParentNode, block: WebpageBlock): HTMLElement[] =>
	drawsOwnElement(block) ? blockCopies(root, block.id).filter(visible) : (block.children || []).flatMap((child) => drawnNodes(root, child));

/** The drawn element to place the toolbar at: the copy nearest to where the
 * pointer last was, else a copy of the closest ancestor that is drawn. */
export const drawnElement = (root: ParentNode, path: WebpageBlock[], near: Element | null): HTMLElement | null => {
	for (const block of [...path].reverse()) {
		const nodes = drawnNodes(root, block);
		if (!nodes.length) continue;
		if (!near?.isConnected) return nodes[0];
		const at = near.getBoundingClientRect();
		const away = (node: HTMLElement) => {
			if (node === near) return -1;
			const rect = node.getBoundingClientRect();
			return Math.abs(rect.top - at.top) + Math.abs(rect.left - at.left);
		};
		return nodes.reduce((best, node) => (away(node) < away(best) ? node : best));
	}
	return null;
};

export type Box = { left: number; top: number; right: number; bottom: number };

/** The outline of a block with no element of its own: one box around its drawn
 * children for each place that it is drawn in. */
export const operatorBoxes = (root: ParentNode, block: WebpageBlock): Box[] => {
	const groups = new Map<Element | null, Box>();
	for (const node of drawnNodes(root, block)) {
		const { left, top, right, bottom } = node.getBoundingClientRect();
		const box = groups.get(node.parentElement);
		groups.set(node.parentElement, box
			? { left: Math.min(box.left, left), top: Math.min(box.top, top), right: Math.max(box.right, right), bottom: Math.max(box.bottom, bottom) }
			: { left, top, right, bottom });
	}
	return [...groups.values()];
};

/**
 * What Edit has to draw as well, for the last block of `path` to appear: null
 * when it is on the page already, else the ids whose branch, hidden state or
 * closed box gives way. A list on the page is one of them when it has no rows,
 * so that its row template is drawn once, or when the block is in its `empty`,
 * `before` or `after` part.
 */
export const undrawnPath = (root: ParentNode, path: WebpageBlock[]): Set<string> | null => {
	const target = path[path.length - 1];
	if (!target || drawnNodes(root, target).length) return null;
	const drawn = (length: number) => length === 0 || !undrawnPath(root, path.slice(0, length));
	// A text run, or a wrap around nothing but text, leaves no trace of its own.
	if (target.type !== 'condition' && !holdsElement(target) && drawn(path.length - 1)) return null;
	return new Set(path.filter((block, index) => {
		if (block.type !== 'collection' || path[index + 1]?.part) return true;
		return drawn(index) && !(block.children || []).some((child) => !child.part && drawnNodes(root, child).length);
	}).map((block) => block.id));
};
