import type { PageCollectionBinding } from '~/schemas/pageCollections';
import type { WebpageActivation } from '~/schemas/webpageActivation';
import type { SourceInputValue } from '~/schemas/sourceInputs';

// Client types and pure block-tree operations. The server validates each block;
// pages have no arbitrary block-count or nesting-depth product limit.

export const BUILDER_SAVE_REQUIREMENTS = {
	'api.things': '1.69.1',
	'api.things-update': '1.30.1'
} as const;

export type WebpageBlockType = 'component' | 'container' | 'text' | 'native' | 'media' | 'html' | 'element' | 'collection' | 'condition';
export type WebpageContainerDirection = 'column' | 'row' | 'grid';
export type WebpageTextStyle = 'body' | 'heading' | 'eyebrow';
export type WebpageBlockAlign = 'start' | 'center' | 'end' | 'stretch';
export type WebpageMediaKind = 'image' | 'video' | 'audio';
export const WEBPAGE_BLOCK_PARTS = ['before', 'after', 'empty', 'trigger', 'close', 'overlap'] as const;
export type WebpageBlockPart = (typeof WEBPAGE_BLOCK_PARTS)[number];
export type WebpageBlockWrap =
	| { ttUse: string; props?: Record<string, unknown> }
	| { ttSlot: string; bind?: Record<string, unknown> }
	| { ttLet: { bind: Record<string, unknown>; onError?: string | number } };

export interface WebpageBlockSource {
	action: string;
	// Bind data without creating a local form, click or event boundary.
	passive?: boolean;
	collection?: PageCollectionBinding;
	// Scalar values, string tokens or a ttArg binding with an optional fallback.
	inputs?: Record<string, SourceInputValue>;
	retainOnInputChange?: string[];
	// 'live' subscribes to a capability-negotiated same-origin stream.
	refresh?: 'load' | 'manual' | 'interval' | 'live';
	intervalMs?: number;
	stream?: { path: string; feature: string; minimumVersion: string };
}

export interface WebpageBlock {
	id: string;
	type: WebpageBlockType;
	align?: WebpageBlockAlign;
	maxWidth?: number;
	// Figma-style custom CSS: kebab-case property → value, applied to the
	// block's box (mirrors the server gate's css sanitizer)
	css?: Record<string, string>;
	// component
	component?: string;
	// argument values: any Thing value (componentArguments.ts)
	args?: Record<string, unknown>;
	argBindings?: Record<string, string | number | boolean>;
	// container
	direction?: WebpageContainerDirection;
	gap?: number;
	columns?: number;
	children?: WebpageBlock[];
	// text
	text?: string;
	style?: WebpageTextStyle;
	// text: rendered element override (h1…h6/p/span/…) + rich WYSIWYG HTML
	// (render-side sanitised through the allowlist renderer — never trusted raw)
	tag?: string;
	props?: Record<string, unknown>;
	condition?: Record<string, unknown>;
	format?: Record<string, unknown>;
	// element: a text run drawn bare like a template child — a string, or a
	// ttExpr / ttCount / ttArg value (a span only while editing)
	value?: unknown;
	// a child drawn in its parent's named place: a ttEach's before/after/empty
	// nodes, or a tt-dialog's trigger/close content
	part?: WebpageBlockPart;
	// element: an expanded ttUse / ttSlot / ttLet. Its children draw in that
	// operator's scope and nothing of its own is drawn outside the Builder.
	wrap?: WebpageBlockWrap;
	html?: string;
	// text: optional link target (https / site-relative / mailto: / tel:) —
	// the text renders as an anchor, so a styled text block IS a button
	href?: string;
	// component: a DATA BINDING — the page runtime runs this action (by
	// actionKey, as the viewer, owner-only) on load and after any control on
	// the page runs, and hands the result to the template as `result`
	source?: WebpageBlockSource;
	// media
	src?: string;
	alt?: string;
	media?: WebpageMediaKind;
	// native
	native?: string;
}

export interface WebpageCrystal {
	name: string;
	description?: string;
	pageKey?: string;
	siteRoute?: string;
	version?: number;
	forkOf?: string;
	previewBg?: string;
	/** 'app' fills the screen under the top bar; absent is an ordinary scrolling page. */
	viewport?: 'app';
	activationAction?: WebpageActivation;
	// the behaviour suite (installable app bundle) this page belongs to
	suiteKey?: string;
	blocks: WebpageBlock[];
}

/** Page settings saved beside the blocks. An absent key keeps the saved value; viewport null clears it. */
export type WebpageSaveOptions = { name?: string; acl?: string[]; viewport?: 'app' | null };

export const MAX_BLOCKS = Number.POSITIVE_INFINITY;
export const MAX_BLOCK_DEPTH = Number.POSITIVE_INFINITY;

// A tree address: the block id path from the root list to the block.
export type BlockPath = string[];

let idCounter = 0;
export const newBlockId = (prefix: string, existing: Set<string>): string => {
	// deterministic-enough ids: prefix + counter, skipping taken ids
	for (;;) {
		idCounter += 1;
		const id = `${prefix}-${idCounter.toString(36)}`;
		if (!existing.has(id)) return id;
	}
};

export const collectBlockIds = (blocks: WebpageBlock[], into: Set<string> = new Set()): Set<string> => {
	for (const block of blocks) {
		into.add(block.id);
		if (block.children) collectBlockIds(block.children, into);
	}
	return into;
};

export const countBlocks = (blocks: WebpageBlock[]): number =>
	blocks.reduce((sum, block) => sum + 1 + (block.children ? countBlocks(block.children) : 0), 0);

export const findBlock = (blocks: WebpageBlock[], id: string): WebpageBlock | null => {
	for (const block of blocks) {
		if (block.id === id) return block;
		if (block.children) {
			const hit = findBlock(block.children, id);
			if (hit) return hit;
		}
	}
	return null;
};

// Parent list containing `id`, or null when id is not in the tree. Root list
// is represented by parentId null.
export const findParentId = (blocks: WebpageBlock[], id: string, parentId: string | null = null): string | null | undefined => {
	for (const block of blocks) {
		if (block.id === id) return parentId;
		if (block.children) {
			const hit = findParentId(block.children, id, block.id);
			if (hit !== undefined) return hit;
		}
	}
	return undefined;
};

export type BlockLayoutKind = WebpageContainerDirection;
export interface BlockLayout {
	kind: BlockLayoutKind;
	// a `*-reverse` flex direction: visual order runs against list order
	reverse: boolean;
}

/** How a block lays out its children: a legacy container's direction, or a
 * flex/grid element read from its css (CSS flex defaults to a row). Every
 * caller that picks drop sides, child placement or relative insertion asks
 * this one helper, so saved containers and layout divs behave the same. */
export const blockLayout = (block: WebpageBlock | null | undefined): BlockLayout | null => {
	if (!block) return null;
	if (block.type === 'container') return { kind: block.direction || 'column', reverse: false };
	if (block.type !== 'element') return null;
	const display = block.css?.display?.trim().toLowerCase();
	if (display === 'grid' || display === 'inline-grid') return { kind: 'grid', reverse: false };
	if (display !== 'flex' && display !== 'inline-flex') return null;
	const direction = (block.css?.['flex-direction'] || 'row').trim().toLowerCase();
	return { kind: direction.startsWith('column') ? 'column' : 'row', reverse: direction.endsWith('-reverse') };
};

const LAYOUT_CSS_KEYS = ['display', 'flex-direction', 'flex-wrap', 'grid-template-columns'];

/** The css a Column, Row or Grid preset gives a plain div. */
export const layoutCss = (kind: BlockLayoutKind): Record<string, string> =>
	kind === 'grid'
		? { display: 'grid', 'grid-template-columns': gridColumnsCss(2), gap: '16px', 'min-width': '0' }
		: { display: 'flex', 'flex-direction': kind, ...(kind === 'row' ? { 'flex-wrap': 'wrap' } : {}), gap: '16px', 'min-width': '0' };

export const gridColumnsCss = (columns: number): string => `repeat(${Math.max(1, Math.round(columns))}, minmax(0, 1fr))`;

/** The column count of a `repeat(N, …)` grid template, or null for any other value. */
export const gridColumnsOf = (block: WebpageBlock): number | null => {
	const match = /^\s*repeat\(\s*(\d+)\s*,/.exec(block.css?.['grid-template-columns'] || '');
	return match ? Number(match[1]) : null;
};

/** Switch an element's layout (or clear it with null) without touching
 * unrelated declarations; an existing gap or min-width is kept. */
export const withLayoutCss = (css: Record<string, string> | undefined, kind: BlockLayoutKind | null): Record<string, string> | undefined => {
	const next = { ...(css || {}) };
	for (const key of LAYOUT_CSS_KEYS) delete next[key];
	if (kind) for (const [key, value] of Object.entries(layoutCss(kind))) if (!(key in next)) next[key] = value;
	return Object.keys(next).length ? next : undefined;
};

/** Ordinary child insertion must not create invisible content inside DOM
 * leaves or controls with a specialised option/value grammar. */
export const canAddBlockChildren = (block: WebpageBlock): boolean =>
	['container', 'collection', 'condition'].includes(block.type) ||
	// a frame native (it holds child blocks, as the app layout's page frame does)
	(block.type === 'native' && Array.isArray(block.children)) ||
	(block.type === 'element' && !['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'select', 'option', 'textarea'].includes((block.tag || 'div').toLowerCase()) && block.props?.transparent !== true);

const mapTree = (blocks: WebpageBlock[], fn: (list: WebpageBlock[], parentId: string | null) => WebpageBlock[]): WebpageBlock[] => {
	const walk = (list: WebpageBlock[], parentId: string | null): WebpageBlock[] =>
		fn(list, parentId).map((block) =>
			block.children ? { ...block, children: walk(block.children, block.id) } : block
		);
	return walk(blocks, null);
};

// Insert `block` into the list identified by containerId (null = root) at
// `index`. Returns a NEW tree (structural sharing elsewhere).
export const insertBlock = (
	blocks: WebpageBlock[],
	containerId: string | null,
	index: number,
	block: WebpageBlock
): WebpageBlock[] => {
	const insert = (list: WebpageBlock[]) => {
		const next = [...list];
		next.splice(Math.max(0, Math.min(index, next.length)), 0, block);
		return next;
	};
	if (containerId === null) return insert(blocks);
	const target = findBlock(blocks, containerId);
	if (!target || !canAddBlockChildren(target)) return blocks;
	const visit = (list: WebpageBlock[]): WebpageBlock[] => list.map(entry => entry.id === containerId
		? { ...entry, children: insert(entry.children || []) }
		: entry.children ? { ...entry, children: visit(entry.children) } : entry);
	return visit(blocks);
};

export type BlockInsertDirection = 'above' | 'below' | 'left' | 'right';

/** Insert on a visual axis without changing the layout of unrelated siblings.
 * A matching flex parent already supplies that axis. Otherwise a small local
 * layout div gives the selected block and its new neighbour the requested relation.
 * Resolve the target at commit time so an open picker never uses stale indices. */
export const insertBlockRelative = (
	blocks: WebpageBlock[],
	targetId: string,
	direction: BlockInsertDirection,
	block: WebpageBlock
): WebpageBlock[] => {
	const target = findBlock(blocks, targetId);
	const parentId = findParentId(blocks, targetId);
	const existing = collectBlockIds(blocks);
	const incomingIds = collectBlockIds([block]);
	if (!target || parentId === undefined || [...incomingIds].some(id => existing.has(id))) return blocks;
	const horizontal = direction === 'left' || direction === 'right';
	const desired = horizontal ? 'row' : 'column';
	const before = direction === 'above' || direction === 'left';
	const parent = parentId === null ? null : findBlock(blocks, parentId);
	// Both direct siblings and local wrappers change this parent's children.
	// Preserve specialised DOM grammars instead of bypassing insertBlock's guard.
	if (parentId !== null && (!parent || !canAddBlockChildren(parent))) return blocks;
	const layout = blockLayout(parent);
	const compatible = parentId === null ? !horizontal : layout?.kind === desired;
	if (compatible) {
		const siblings = parent ? parent.children || [] : blocks;
		const index = siblings.findIndex((sibling) => sibling.id === targetId);
		return insertBlock(blocks, parentId, index + (before !== !!layout?.reverse ? 0 : 1), block);
	}
	collectBlockIds([block], existing);
	// The wrapper takes the target's slot, so it also takes its width cap and alignment.
	const wrapper: WebpageBlock = {
		...defaultContainerBlock(existing, desired),
		css: {
			...layoutCss(desired),
			...(horizontal ? { width: '100%' } : {}),
			...(target.maxWidth !== undefined ? { 'max-width': `${target.maxWidth}px` } : {}),
			...(target.align ? { 'align-self': target.align === 'start' ? 'flex-start' : target.align === 'end' ? 'flex-end' : target.align } : {})
		},
		children: before ? [block, target] : [target, block]
	};
	const replace = (list: WebpageBlock[]): WebpageBlock[] => list.map((entry) => entry.id === targetId ? wrapper :
		entry.children ? { ...entry, children: replace(entry.children) } : entry);
	return replace(blocks);
};

export const removeBlock = (blocks: WebpageBlock[], id: string): WebpageBlock[] =>
	mapTree(blocks, (list) => list.filter((block) => block.id !== id));

export const updateBlock = (blocks: WebpageBlock[], id: string, patch: Partial<WebpageBlock>): WebpageBlock[] =>
	mapTree(blocks, (list) => list.map((block) => (block.id === id ? { ...block, ...patch, id: block.id, type: block.type } : block)));

// Move a block to (containerId, index). Refuses moves into the block's own
// subtree (would orphan it). Index is interpreted against the RENDERED list
// (the one still containing the moving block) — that is what every drop
// caller computes from seam positions — so a same-container downward move
// compensates for the removal happening first.
export const moveBlock = (
	blocks: WebpageBlock[],
	id: string,
	containerId: string | null,
	index: number
): WebpageBlock[] => {
	const moving = findBlock(blocks, id);
	if (!moving) return blocks;
	if (containerId) {
		if (containerId === id) return blocks;
		if (moving.children && findBlock(moving.children, containerId)) return blocks;
		const target = findBlock(blocks, containerId);
		if (!target || !canAddBlockChildren(target)) return blocks;
	}
	const sourceParent = findParentId(blocks, id, null);
	let insertIndex = index;
	if (sourceParent !== undefined && sourceParent === containerId) {
		const siblings = sourceParent === null ? blocks : findBlock(blocks, sourceParent)?.children || [];
		const sourceIndex = siblings.findIndex((block) => block.id === id);
		if (sourceIndex !== -1 && sourceIndex < index) insertIndex = index - 1;
	}
	const without = removeBlock(blocks, id);
	return insertBlock(without, containerId, insertIndex, moving);
};

// Wrap a block IN PLACE inside a new layout div (Figma's "wrap in frame"):
// the wrapper takes the block's slot, the block becomes its only child.
// The div's css supplies the requested layout axis without changing the target.

export const wrapBlock = (
	blocks: WebpageBlock[],
	id: string,
	direction: WebpageContainerDirection
): WebpageBlock[] => {
	const target = findBlock(blocks, id);
	if (!target) return blocks;
	const wrapper: WebpageBlock = { ...defaultContainerBlock(collectBlockIds(blocks), direction), children: [target] };
	const walk = (list: WebpageBlock[]): WebpageBlock[] =>
		list.map((block) => {
			if (block.id === id) return wrapper;
			return block.children ? { ...block, children: walk(block.children) } : block;
		});
	return walk(blocks);
};

// Deep-clone a block with fresh ids and insert the copy right after the
// original.
export const duplicateBlock = (blocks: WebpageBlock[], id: string): WebpageBlock[] => {
	const target = findBlock(blocks, id);
	if (!target) return blocks;
	if (countBlocks(blocks) + countBlocks([target]) > MAX_BLOCKS) return blocks;
	const existing = collectBlockIds(blocks);
	const clone = (block: WebpageBlock): WebpageBlock => {
		// keep clone ids well under the server's 40-char id cap. The trailing
		// `-` strip matters: slicing can land on a separator, and the resulting
		// `prefix--1` fails the server gate's lowercase-dashed id pattern, so
		// duplicating a long-id block would be rejected at save.
		const prefix = (block.id.replace(/-[a-z0-9]+$/, '') || block.type).slice(0, 24).replace(/-+$/, '') || block.type;
		const next: WebpageBlock = { ...block, id: newBlockId(prefix, existing) };
		existing.add(next.id);
		if (block.children) next.children = block.children.map(clone);
		return next;
	};
	const copy = clone(target);
	const parentId = findParentId(blocks, id);
	const siblings = parentId === null ? blocks : findBlock(blocks, parentId as string)?.children || [];
	const index = siblings.findIndex((sibling) => sibling.id === id);
	return insertBlock(blocks, (parentId as string | null) ?? null, index + 1, copy);
};

// Move a block one step up/down within its parent list — the deterministic
// (keyboard/inspector) twin of drag/drop.
export const moveBlockRelative = (blocks: WebpageBlock[], id: string, delta: -1 | 1): WebpageBlock[] => {
	const parentId = findParentId(blocks, id);
	if (parentId === undefined) return blocks;
	const siblings = parentId === null ? blocks : findBlock(blocks, parentId)?.children || [];
	const index = siblings.findIndex((block) => block.id === id);
	const nextIndex = index + delta;
	if (index === -1 || nextIndex < 0 || nextIndex >= siblings.length) return blocks;
	// moveBlock speaks rendered-seam indices: to END UP at nextIndex when
	// stepping down, aim at the seam BELOW the sibling being passed
	return moveBlock(blocks, id, parentId, delta > 0 ? nextIndex + 1 : nextIndex);
};

export const defaultTextBlock = (existing: Set<string>): WebpageBlock => ({
	id: newBlockId('text', existing),
	type: 'text',
	text: 'Write something lovely ✨',
	style: 'body'
});

/** New structure is a plain div: Column, Row and Grid are css presets on it.
 * Saved `container` blocks still render, edit and save unchanged. */
export const defaultContainerBlock = (existing: Set<string>, direction: WebpageContainerDirection = 'column'): WebpageBlock => ({
	id: newBlockId(direction, existing),
	type: 'element',
	tag: 'div',
	css: layoutCss(direction),
	children: []
});

export const componentBlockFor = (componentRef: string, existing: Set<string>): WebpageBlock => ({
	id: newBlockId('block', existing),
	type: 'component',
	component: componentRef
});

export const defaultMediaBlock = (existing: Set<string>, src = '', media: WebpageMediaKind = 'image'): WebpageBlock => ({
	id: newBlockId('media', existing),
	type: 'media',
	media,
	src
});

export const defaultHtmlBlock = (existing: Set<string>): WebpageBlock => ({
	id: newBlockId('html', existing),
	type: 'html',
	html: '<div style="padding: 16px; border: 1px dashed #ececef; border-radius: 12px;">\n  <strong>Custom HTML</strong> — edit me in the inspector 🛠️\n</div>'
});

// Human label for the boundary chip / tree rows. Pass the saved Component's
// name when the caller has it: the reference alone can be a bare id.
export const blockLabel = (block: WebpageBlock, componentName?: string): string => {
	if (block.type === 'element') {
		const prop = (name: string): string => (typeof block.props?.[name] === 'string' ? (block.props[name] as string) : '');
		const firstClass = (prop('className') || prop('class')).split(/\s+/)[0];
		return `${block.tag || 'element'} · ${block.text || prop('aria-label') || prop('alt') || prop('name') || firstClass || blockLayout(block)?.kind || ''}`.slice(0, 70);
	}
	if (block.type === 'collection') return `List · ${block.props?.label || 'Records'}`;
	if (block.type === 'condition') return `${block.condition?.negate ? 'Otherwise' : 'When'} ${block.condition?.arg || ''}`;
	if (block.type === 'component') return componentName || block.component || 'component';
	if (block.type === 'container') return `${block.direction || 'column'}${block.type === 'container' && block.direction === 'grid' && block.columns ? ` ×${block.columns}` : ''}`;
	if (block.type === 'text') return block.style === 'heading' ? 'heading' : block.style === 'eyebrow' ? 'eyebrow' : 'text';
	if (block.type === 'media') return block.media || 'media';
	if (block.type === 'html') return 'html';
	return `native · ${block.native || '?'}`;
};

export function requiresEditableBlockContract(blocks: WebpageBlock[]): boolean {
 const pending = [...blocks];
 while (pending.length) {
  const block = pending.pop()!;
  if (['element','collection','condition'].includes(block.type) || (block.source && block.type !== 'component')) return true;
  if (block.children) pending.push(...block.children);
 }
 return false;
}

/** New intrinsic element boundaries accepted by the saved Webpage writer. */
export function requiresEditableIntrinsicContract(
 blocks: WebpageBlock[],
 tags: readonly string[] = ['tt-form', 'tt-select', 'tt-style', 'tt-change', 'tt-mapbox', 'tt-upload', 'tt-menu', 'tt-rich-text']
): boolean {
 const pending = [...blocks];
 while (pending.length) {
  const block = pending.pop()!;
  if (block.type === 'element' && tags.includes(block.tag || '')) return true;
  if (block.children) pending.push(...block.children);
 }
 return false;
}
