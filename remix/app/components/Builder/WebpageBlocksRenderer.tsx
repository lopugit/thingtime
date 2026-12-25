import { isCssPropertyName, isSafeWebpageCssValue, normalizeCssPropertyName } from '~/schemas/cssDeclarationNames';
import { splitCssPriority } from '../ElementInspector/cssDeclarations';
import { useInlineCssDeclarations } from '../ElementInspector/useInlineCssDeclarations';
import { authoredHtmlPropValue } from '../Kinds/htmlRenderPolicy';
import { isOwnStyleValue } from './componentStyleRules';
import { collectionSource, indexCollectionRows } from './collectionSource';
import { PAGE_COLLECTION_REQUIREMENTS } from '~/schemas/authoredControls';
import { useFormatClock } from './useFormatClock';
import { resolveBlockArguments, resolveBlockProps } from './templateBlocks';
import { scrollBehavior, scrollBlock, useReveal } from '../Kinds/reveal';
import { BlockErrorBoundary } from './BlockErrorBoundary';
import { contentSlot } from './contentSlots';
import { ComponentCollection, RowItemKey } from './ComponentCollection';
import { ComponentDataScope, PAGE_QUERY, pageQueryIn, useDataScope } from './ComponentSelect';
import { ComponentInstanceIdentity } from './componentInstanceIdentity';
import { useRuntimeReading, useWebpageRuntime } from './webpageRuntime';
import React from 'react';
import { templateUsesShell, useShellScope } from '../Shell/shellContext';
import { useCanvasShellScope } from '../Shell/shellPageMemory';
import type { ShellScope } from '../Shell/shellScope';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useContentExecutionHeld } from './ContentExecutionHold';
import { createPortal } from 'react-dom';
import { BuilderOverlayHost } from './BuilderOverlayHost';
import { showsStructure } from './seamlessMode';
import { drawnElement } from './liveSelection';
import { blockChromePath, canAddBlockChildren, ownsBlockTarget, blockChromePosition, blockChromeBottomInset, shouldReleaseBlockChromePin, blockChromeSelectionState } from './blockChromePath';
import { componentTextOverrides } from './componentTextOverrides';
import { stampTemplateNodes } from './componentElements';
import { builderPoint, builderRect } from './builderCoordinates';
import { useSharedMediaUrl } from '../Sharing/SharedMedia';
import { mapCssMediaUrls } from '../Sharing/renderMediaCore';
import { Box, Flex, Grid, Text } from '@chakra-ui/react';

import { isExternalHref, isSafeUrl } from '../Kinds/safeUrl';
import { HtmlThingRenderer, HtmlBlockElement, type HtmlThingNode } from '../Kinds/HtmlThingRenderer';
import { ReorderSlot } from '../Kinds/TemplateReorder';
import { TEMPLATE_ROW_ATTRIBUTE } from './componentFormFields';
import { ComponentUploadEnabled } from './ComponentUpload';
import { BuilderEditing, ComponentDialog, NativeControlsEnabled } from './NativeComponentControls';
import { defaultsFromArgs, markerReadsMap, markerScope, templateQueryKeys, sanitizeArgSpecs, resolveDrawnValue, resolveTemplate, resolveLetScope, templateScope } from '../ComponentsLibrary/componentTemplate';
import { type TtActionConfirmHandler, type TtActionUnownedHandler } from '../Actions/useTtActionClicks';
import { LiveTemplate, useKept, useThingSource } from './liveComponent';
import { showsSharedCopyPrompt } from './sourceFailure';
import { SharedSourceCopyPrompt } from './SharedSourceCopyPrompt';
import { htmlToNode } from './htmlToNode';
import { EditorHistory } from '../Editor/editorHistory';
import { RICH_HTML_SX } from './richHtmlStyles';
import { blockLabel, blockLayout, type WebpageBlock } from './webpageBlocks';

const InlineRichTextEditor = React.lazy(() => import('./InlineRichTextEditor').then((module) => ({ default: module.InlineRichTextEditor })));

// Draws a webpage block tree. Component blocks resolve their referenced
// component thing's template through the existing arg DSL and draw ONLY
// through the sanitising allowlist renderers — one renderer instance (and
// therefore one 600-node budget) per block, which is what makes pages safe at
// page scale without touching the component caps. When builder `chrome` is
// present every block gets a hover/select boundary frame, inline "+ add
// block" insert zones appear between siblings, and frames become drag
// sources/targets — the render path itself is identical in both modes, so
// what you edit is exactly what viewers see.

export type ComponentThingLike = {
	executionHeld?: boolean;
	id: string;
	crystal: Record<string, any>;
	author?: { id?: string; username?: string } | null;
	updatedAt?: string;
};

export type ComponentsByRef = Record<string, ComponentThingLike | null>;

// Build the ref → component map from a /api/v1/webpages/resolve response.
export const buildComponentsByRef = (payload: { components?: Array<ComponentThingLike>; refs?: Record<string, string | null> }): ComponentsByRef => {
	const byId = new Map<string, ComponentThingLike>();
	for (const component of payload.components || []) byId.set(component.id, component);
	const out: ComponentsByRef = Object.create(null);
	for (const [ref, id] of Object.entries(payload.refs || {})) {
		out[ref] = (id && byId.get(id)) || null;
	}
	return out;
};

export type BuilderChrome = {
	// Seamless modes keep the live element tree mounted between interactions.
	seamlessMode?: 'edit' | 'view' | 'layout' | 'builder';
	// Edit only: the page element that holds this canvas, and the blocks drawn
	// for now although the live page hides them (liveSelection.ts). Never saved.
	surface?: HTMLElement | null;
	shown?: ReadonlySet<string> | null;
	// Edit only: clicks use the page, so the block toolbar must not cover it.
	interacting?: boolean;
	// Edit only: an app page has no room below its content for another block.
	fillScreen?: boolean;
	hoverId: string | null;
	selectedId: string | null;
	onHover: (id: string | null) => void;
	onSelect: (id: string, element?: HTMLElement) => void;
	// open the inline "+ add new block" menu for (containerId, index)
	onInsert: (containerId: string | null, index: number, anchor: HTMLElement) => void;
	// drag/drop reorder — move block `id` to (containerId, index)
	onMove: (id: string, containerId: string | null, index: number) => void;
	// inline edits (WYSIWYG text, media src) patch the block draft in place
	onUpdate?: (id: string, patch: Partial<WebpageBlock>) => void;
	// right-click (or the chip's ⊞) opens the block context menu at (x, y);
	// wrapOnly jumps straight to the wrap-with drill-down
	onContextMenu?: (id: string, x: number, y: number, wrapOnly?: boolean) => void;
	// OS file drops upload through the attachments API, then land as media
	// blocks at (containerId, index)
	onDropFiles?: (files: File[], containerId: string | null, index: number) => void;
	// files dropped/pasted ONTO a block: media blocks swap src in place,
	// containers take the media inside, others get it inserted right after
	onMediaToBlock?: (blockId: string, files: File[]) => void;
};

const cssStyleMembers = new Set([
 'cssText', 'length', 'parentRule', 'item', 'getPropertyValue', 'getPropertyPriority', 'setProperty', 'removeProperty',
 'getPropertyCSSValue', 'getPropertyShorthand', 'isPropertyImplicit'
]);

// Screen live drafts before saving. Ordinary declarations also appear in
// initial markup. CSSOM handles priority and values that cannot be safely
// interpolated into a serialized style attribute, such as data URLs with ';'.
function useBlockCss(ref: React.RefObject<HTMLElement>, css: Record<string, string> | undefined, mediaUrl: (url: string) => string, editorOnly?: string[]) {
 const declarations: Record<string, string> = Object.create(null);
 const style: Record<string, string> = {};
 for (const [key, source] of Object.entries(css || {})) {
  const name = normalizeCssPropertyName(key);
  if (!isCssPropertyName(name) || typeof source !== 'string' || !isSafeWebpageCssValue(source) || editorOnly?.includes(name)) continue;
  const mapped = mapCssMediaUrls(source, mediaUrl);
  declarations[name] = mapped;
  const { value, priority } = splitCssPriority(mapped);
  if (!value || priority || /[;\\]|\/\*/.test(value)) continue;
  const prop = name.startsWith('--') ? name : name.replace(/^-ms-/, 'ms-').replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());
  if (!cssStyleMembers.has(prop) && !Object.prototype.hasOwnProperty.call(Object.prototype, prop)) style[prop] = value;
 }
 useInlineCssDeclarations(ref, css ? declarations : undefined);
 return Object.keys(style).length ? style as React.CSSProperties : undefined;
}

const DRAG_MIME = 'application/x-tt-block-id';

// Builder chrome must never behave like page text: no long-press selection,
// no iOS callout, no tap highlight, and taps fire immediately.
const CHROME_TOUCH_SX = {
	userSelect: 'none',
	WebkitUserSelect: 'none',
	WebkitTouchCallout: 'none',
	WebkitTapHighlightColor: 'transparent',
	touchAction: 'manipulation'
} as const;

// Touch devices have no hover — every affordance stays visible there.
const useCoarsePointer = (): boolean => {
	const [coarse, setCoarse] = React.useState(() => {
		try {
			return window.matchMedia('(pointer: coarse)').matches;
		} catch {
			return false;
		}
	});
	React.useEffect(() => {
		try {
			const media = window.matchMedia('(pointer: coarse)');
			const onChange = () => setCoarse(media.matches);
			media.addEventListener('change', onChange);
			return () => media.removeEventListener('change', onChange);
		} catch {
			return undefined;
		}
	}, []);
	return coarse;
};

// An empty container (or an empty page) renders a tall, unmistakable
// dropwell instead of a slim line — the whole well is tappable and droppable,
// and it can never visually collide with sibling zones outside the container.
const DropWell = ({
	containerId,
	index = 0,
	chrome,
	label,
	compact,
	trailing,
	testIdPrefix
}: {
	containerId: string | null;
	// insert position (grids append via a trailing add-tile cell)
	index?: number;
	chrome: BuilderChrome;
	label?: string;
	// grid add-tile: sized like a modest cell, not a hero well
	compact?: boolean;
	// the root's trailing well: clear air between it and the last block
	trailing?: boolean;
	testIdPrefix?: string;
}) => {
	const [active, setActive] = React.useState(false);
	return (
		<Flex
			as="button"
			type="button"
			aria-label={label || "Add a block"}
			className="ttDropWell"
			data-testid={`dropwell-${testIdPrefix ? `${testIdPrefix}-` : ''}${containerId ?? 'root'}${index ? `-${index}` : ''}`}
			flexDirection="column"
			alignItems="center"
			justifyContent="center"
			rowGap="6px"
			width="100%"
			minHeight={compact ? '56px' : '96px'}
			marginY={compact ? 0 : '6px'}
			marginTop={trailing ? '28px' : undefined}
			border="2px dashed"
			borderColor={active ? 'var(--tt-accent, hotpink)' : 'var(--tt-border, #ececef)'}
			borderRadius="var(--tt-radius-lg, 16px)"
			background={active ? 'var(--tt-accent-tint, #fff5fa)' : 'var(--tt-surface, #fafafb)'}
			cursor="pointer"
			transition="border-color 0.12s ease, background 0.12s ease"
			sx={CHROME_TOUCH_SX}
			_hover={{ borderColor: 'var(--tt-accent, hotpink)', background: 'var(--tt-accent-tint, #fff5fa)' }}
			onClick={(event: React.MouseEvent<HTMLElement>) => {
				event.preventDefault();
				event.stopPropagation();
				chrome.onInsert(containerId, index, event.currentTarget as HTMLElement);
			}}
			onDragOver={(event) => {
				if (event.dataTransfer.types.includes(DRAG_MIME) || event.dataTransfer.types.includes('Files')) {
					event.preventDefault();
					event.dataTransfer.dropEffect = event.dataTransfer.types.includes(DRAG_MIME) ? 'move' : 'copy';
					setActive(true);
				}
			}}
			onDragLeave={() => setActive(false)}
			onDrop={(event) => {
				const id = event.dataTransfer.getData(DRAG_MIME);
				setActive(false);
				if (id) {
					event.preventDefault();
					event.stopPropagation();
					chrome.onMove(id, containerId, index);
					return;
				}
				const files = Array.from(event.dataTransfer.files || []);
				if (files.length && chrome.onDropFiles) {
					event.preventDefault();
					event.stopPropagation();
					chrome.onDropFiles(files, containerId, index);
				}
			}}
		>
			<Box as="span" fontSize="20px" lineHeight="1" pointerEvents="none">
				＋
			</Box>
			<Box
				as="span"
				pointerEvents="none"
				fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
				fontSize="12px"
				fontWeight={700}
				letterSpacing="0.04em"
				color="var(--tt-accent, hotpink)"
			>
				{label || 'Add a block'}
			</Box>
		</Flex>
	);
};

// Insert affordances as pure OVERLAYS on block edges: they participate in no
// layout, so edit mode is geometrically IDENTICAL to view mode (true
// WYSIWYG). A strip covers the seam before/after a block on its parent's
// axis; hovering (or dragging over) reveals the accent line + pill, clicking
// opens the insert menu at that position, dropping moves blocks / uploads
// files there. Adjacent blocks' strips overlap on the same seam and resolve
// to the same index, so whichever wins the event does the same thing.
const EdgeInsertStrip = ({
	side,
	containerId,
	index,
	chrome,
	testIdPrefix
}: {
	side: 'top' | 'bottom' | 'left' | 'right';
	containerId: string | null;
	index: number;
	chrome: BuilderChrome;
	testIdPrefix?: string;
}) => {
	const [active, setActive] = React.useState(false);
	const coarse = useCoarsePointer();
	const vertical = side === 'left' || side === 'right';
	// fingers need bigger seams than mouse pointers (WCAG 2.5.8 / HIG):
	// coarse pointers get a 28px hit band centred on the same seam line
	const thickness = coarse ? '28px' : '16px';
	const offset = coarse ? '-14px' : '-8px';
	const vThickness = coarse ? '28px' : '18px';
	const vOffset = chrome.seamlessMode ? '0px' : coarse ? '-14px' : '-9px';
	const rect =
		side === 'top'
			? { top: offset, left: 0, right: 0, height: thickness }
			: side === 'bottom'
			? { bottom: offset, left: 0, right: 0, height: thickness }
			: side === 'left'
			? { left: vOffset, top: 0, bottom: 0, width: vThickness }
			: { right: vOffset, top: 0, bottom: 0, width: vThickness };
	return (
		<Flex
			as="button"
			type="button"
			aria-label="Add a block here"
			className="ttInsertZone"
			data-testid={`insert-${testIdPrefix ? `${testIdPrefix}-` : ''}${containerId ?? 'root'}-${index}${
				side === 'top' || side === 'left' ? '' : `-${side}`
			}`}
			position="absolute"
			{...rect}
			zIndex={6}
			alignItems="center"
			justifyContent="center"
			opacity={active ? 1 : coarse ? 0.45 : 0}
			_hover={{ opacity: 1 }}
			_focusVisible={{ opacity: 1, outline: '2px solid var(--tt-accent, hotpink)' }}
			transition="opacity 0.1s ease"
			cursor="copy"
			sx={CHROME_TOUCH_SX}
			onClick={(event: React.MouseEvent<HTMLElement>) => {
				event.preventDefault();
				event.stopPropagation();
				chrome.onInsert(containerId, index, event.currentTarget as HTMLElement);
			}}
			onMouseEnter={() => setActive(true)}
			onMouseLeave={() => setActive(false)}
			onDragOver={(event) => {
				if (event.dataTransfer.types.includes(DRAG_MIME) || event.dataTransfer.types.includes('Files')) {
					event.preventDefault();
					event.stopPropagation();
					event.dataTransfer.dropEffect = event.dataTransfer.types.includes(DRAG_MIME) ? 'move' : 'copy';
					setActive(true);
				}
			}}
			onDragLeave={() => setActive(false)}
			onDrop={(event) => {
				setActive(false);
				if (event.defaultPrevented) return;
				const id = event.dataTransfer.getData(DRAG_MIME);
				if (id) {
					event.preventDefault();
					event.stopPropagation();
					chrome.onMove(id, containerId, index);
					return;
				}
				const files = Array.from(event.dataTransfer.files || []);
				if (files.length && chrome.onDropFiles) {
					event.preventDefault();
					event.stopPropagation();
					chrome.onDropFiles(files, containerId, index);
				}
			}}
		>
			<Box
				position="absolute"
				{...(vertical ? { top: '2px', bottom: '2px', left: '50%', width: '2px' } : { left: '2px', right: '2px', top: '50%', height: '2px' })}
				background="var(--tt-accent, hotpink)"
				opacity={0.55}
				borderRadius="1px"
				pointerEvents="none"
			/>
			<Box
				as="span"
				position="relative"
				pointerEvents="none"
				fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
				fontSize="11px"
				fontWeight={700}
				lineHeight="1"
				paddingX="6px"
				paddingY="5px"
				borderRadius="var(--tt-radius-pill, 999px)"
				border="1px solid var(--tt-accent, hotpink)"
				background="var(--tt-card, #ffffff)"
				color="var(--tt-accent, hotpink)"
				boxShadow="var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))"
			>
				+
			</Box>
		</Flex>
	);
};

const alignSelfOf = (block: WebpageBlock): string | undefined =>
	block.align === 'center'
		? 'center'
		: block.align === 'end'
		? 'flex-end'
		: block.align === 'start'
		? 'flex-start'
		: block.align === 'stretch'
		? 'stretch'
		: undefined;

// Align must be VISIBLE: a 100%-wide box centers to nothing, and grid cells
// place on the inline axis with justify-self, not align-self. An aligned
// block therefore shrinks to fit-content (unless stretching) and gets the
// right placement prop for its parent's layout model. Rows keep flex sizing —
// there align works on the cross axis.
const selfPlacement = (block: WebpageBlock, parentDirection: ParentDirection) => {
	const align = block.align;
	const inRow = parentDirection === 'row';
	// fit-content ONLY when no maxWidth: blocks that pair align with a
	// maxWidth were already visibly aligned the old way (100% width capped +
	// auto margins) — shrinking those would re-layout saved pages
	const fit = !inRow && !!align && align !== 'stretch' && !block.maxWidth;
	return {
		width: inRow ? 'auto' : fit ? 'fit-content' : '100%',
		flex: inRow ? '1 1 0%' : undefined,
		minWidth: inRow ? 0 : undefined,
		maxWidth: block.maxWidth ? `${block.maxWidth}px` : fit ? '100%' : undefined,
		alignSelf: alignSelfOf(block),
		justifySelf:
			parentDirection === 'grid' && align
				? align === 'center'
					? 'center'
					: align === 'end'
					? 'end'
					: align === 'stretch'
					? 'stretch'
					: 'start'
				: undefined,
		marginX: block.align === 'center' ? 'auto' : undefined
	} as const;
};

type ParentDirection = 'column' | 'row' | 'grid';

const BlockFrame = ({
	block,
	chrome,
	locked,
	parentDirection = 'column',
	containerId = null,
	indexInParent = 0,
	testIdPrefix,
	children
}: {
	block: WebpageBlock;
	chrome?: BuilderChrome | null;
	locked?: boolean;
	parentDirection?: ParentDirection;
	// where this block lives — powers the overlay insert strips and grid-cell
	// drop targets without any layout participation
	containerId?: string | null;
	indexInParent?: number;
	testIdPrefix?: string;
	children: React.ReactNode;
}) => {
	const live = chrome?.seamlessMode === 'view';
	const layout = !!chrome && chrome.seamlessMode !== 'view';
	const hovered = !live && chrome?.hoverId === block.id;
	const mediaUrl = useSharedMediaUrl();
	const selected = !live && chrome?.selectedId === block.id;
	const [dropTarget, setDropTarget] = React.useState(false);
	const frameRef = React.useRef<HTMLDivElement>(null);
	const style = useBlockCss(frameRef, block.css, mediaUrl);
	const register = React.useContext(BlockChromeElements);
	React.useLayoutEffect(() => register?.(block.id, frameRef.current), [register, block.id, layout]);

	const tone = locked ? 'var(--tt-muted, #9a9aa6)' : 'var(--tt-accent, hotpink)';
	// EVERY frame is a file-drop target (media blocks swap their src, others
	// receive the upload via onMediaToBlock) — otherwise the browser opens the
	// dropped file. Grid cells additionally accept block drags (insert-before),
	// since grids have no between-cell zones. Innermost frame wins via
	// stopPropagation.
	const acceptsBlockDrag = parentDirection === 'grid';
	// locked frames (live native app screens) keep their hands off drops —
	// the app inside owns them (e.g. the post composer's own file drop zone);
	// unclaimed drops there fall through to the window guard
	const dropProps =
		locked || !layout
			? {}
			: {
					onDragOver: (event: React.DragEvent) => {
						if (event.defaultPrevented) return;
						const hasFiles = event.dataTransfer.types.includes('Files');
						const hasBlock = acceptsBlockDrag && event.dataTransfer.types.includes(DRAG_MIME);
						if (hasFiles || hasBlock) {
							event.preventDefault();
							event.stopPropagation();
							event.dataTransfer.dropEffect = hasBlock ? 'move' : 'copy';
							setDropTarget(true);
						}
					},
					onDragLeave: () => setDropTarget(false),
					onDrop: (event: React.DragEvent) => {
						setDropTarget(false);
						// a nested handler (composer drop zone, an inner frame) already
						// claimed this drop
						if (event.defaultPrevented) return;
						const id = event.dataTransfer.getData(DRAG_MIME);
						if (id && id !== block.id && acceptsBlockDrag) {
							event.preventDefault();
							event.stopPropagation();
							chrome.onMove(id, containerId, indexInParent);
							return;
						}
						const files = Array.from(event.dataTransfer.files || []);
						if (files.length && chrome.onMediaToBlock) {
							event.preventDefault();
							event.stopPropagation();
							chrome.onMediaToBlock(block.id, files);
						}
					}
			  };
	// Edit has View's box: the editor outlines it from outside, and only a file
	// dropped on it is this frame's own.
	if (!chrome || live || chrome.seamlessMode === 'edit')
		return (
			<Box ref={frameRef} data-block-id={block.id} {...selfPlacement(block, parentDirection)} style={dropTarget ? { ...style, outline: `2px dashed ${tone}` } : style} {...(live ? {} : dropProps)}>
				{null}
				{children}
				{null}
				{null}
			</Box>
		);
	return (
		<Box
			{...dropProps}
			ref={frameRef}
			className="ttBlockFrame"
			zIndex={selected ? 10 : undefined}
			data-block-id={block.id}
			position="relative"
			{...selfPlacement(block, parentDirection)}
			style={style}
			onContextMenu={
				layout && chrome.onContextMenu && !locked
					? (event: React.MouseEvent) => {
							const target = event.target as HTMLElement;
							// native context menus stay native inside editors/inputs
							if (target.closest?.('.codex-editor, input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
							if (target.closest?.('[data-block-id]') !== event.currentTarget) return;
							event.preventDefault();
							event.stopPropagation();
							chrome.onSelect(block.id, event.currentTarget as HTMLElement);
							const point = builderPoint(event.currentTarget, event.clientX, event.clientY);
							chrome.onContextMenu?.(block.id, point.x, point.y);
					  }
					: undefined
			}
			// selection chrome draws on an overlay pseudo-element so the content
			// box itself carries NO edit-only border-radius — a block background
			// must have identical (square) corners in edit and view mode
			_after={{
				content: '""',
				position: 'absolute',
				inset: chrome.seamlessMode ? '0px' : '-4px',
				borderRadius: 'var(--tt-radius-xs, 6px)',
				border: dropTarget ? `2px dashed ${tone}` : selected ? `2px solid ${tone}` : hovered ? `1px dashed ${tone}` : '1px dashed transparent',
				pointerEvents: 'none',
				zIndex: 5
			}}
			cursor="pointer"
			onFocus={(event) => {
				if (!ownsBlockTarget(event.target, event.currentTarget)) return;
				event.stopPropagation();
				chrome.onHover(block.id);
			}}
			onMouseEnter={(event) => {
				// React dispatches ancestor enter handlers before descendants. Only
				// the actual target boundary may claim hover after layout re-entry.
				if (!ownsBlockTarget(event.target, event.currentTarget)) return;
				event.stopPropagation();
				chrome.onHover(block.id);
			}}
			onMouseLeave={(event) => {
				if ((event.relatedTarget as Element | null)?.closest?.('.ttBlockChip')) return;
				chrome.onHover(null);
			}}
			onMouseOver={(event) => {
				// nested frames: the innermost hovered frame wins the highlight
				event.stopPropagation();
				if (chrome.hoverId !== block.id) chrome.onHover(block.id);
			}}
			onClickCapture={(event) => {
				// Inline editing is delegated by SeamlessPageEditor before this frame.
				if (!showsStructure(chrome.seamlessMode)) return;
				// chrome controls nested inside this frame (insert zones, dropwells)
				// own their clicks — capturing them would select the container
				// instead of opening the menu
				const target = event.target as HTMLElement;
				// React portals bubble through their owner frame. A modal's close,
				// history or style controls must receive their own clicks.
				if (!event.currentTarget.contains(target)) return;
				if (
					target.closest?.(
						'.ttInsertZone, .ttDropWell, .ttChipAction, .ttInlineRichTextEditor, .codex-editor, .ce-toolbar, .ce-popover, .ce-inline-toolbar, .ttArgEditPopover, .ttBlockContextMenu'
					)
				)
					return;
				// nested frames: capture runs OUTERMOST-first, so an ancestor frame
				// sees the click before the frame that was actually clicked. Only
				// the innermost frame containing the click may handle it — anyone
				// else lets the event keep capturing down.
				const innermost = target.closest?.('[data-block-id]');
				if (innermost && innermost !== event.currentTarget) return;
				event.preventDefault();
				event.stopPropagation();
				chrome.onSelect(block.id, event.currentTarget as HTMLElement);
			}}
		>

			{children}
			{/* overlay insert strips on the parent-axis seams — zero layout
			    impact, so the edit canvas is pixel-identical to view mode */}
			{layout && (hovered || (!chrome.hoverId && selected)) && (
				<EdgeInsertStrip
					side={parentDirection === 'column' ? 'top' : 'left'}
					containerId={containerId}
					index={indexInParent}
					chrome={chrome}
					testIdPrefix={testIdPrefix}
				/>
			)}
			{layout && (hovered || (!chrome.hoverId && selected)) && (
				<EdgeInsertStrip
					side={parentDirection === 'column' ? 'bottom' : 'right'}
					containerId={containerId}
					index={indexInParent + 1}
					chrome={chrome}
					testIdPrefix={testIdPrefix}
				/>
			)}
		</Box>
	);
};

// Native app tags an html block may carry (see HtmlThingRenderer.renderNode).
// Exported so the editor hint and its regression test agree on the list.
export const NATIVE_APP_TAGS = ['tt-service-workspace'] as const;
export const hasNativeApp = (html: string): boolean => NATIVE_APP_TAGS.some((tag) => new RegExp(`<${tag}(?=[\\s>/])`, 'i').test(html));

// Sanitised rich markup, parsed once per html string and drawn with a real
// document typography scale (Chakra's reset would otherwise render headings
// at body size — the "Editor.js heading doesn't render" bug).
const RichHtmlView = React.memo(function RichHtmlView({
	html,
	as,
	typo,
	fallback,
	sx
}: {
	html: string;
	as?: string;
	typo?: Record<string, unknown>;
	fallback?: React.ReactNode;
	sx?: Record<string, unknown>;
}) {
	const node = React.useMemo(() => htmlToNode(html), [html]);
	if (!node) return <>{fallback ?? null}</>;
	return (
		<Box as={(as || 'div') as any} {...(typo as any)} sx={sx || RICH_HTML_SX}>
			<HtmlThingRenderer node={node} />
		</Box>
	);
});

// Inspector typography must actually WIN inside rich markup: the document
// scale (RICH_HTML_SX) sets explicit sizes on p/h1-h6, so a block-level
// font-size on the wrapper would otherwise never reach them.
const TYPO_CSS_KEYS: Record<string, string> = {
	'font-size': 'fontSize',
	'line-height': 'lineHeight',
	'letter-spacing': 'letterSpacing',
	'font-weight': 'fontWeight',
	'font-family': 'fontFamily',
	color: 'color',
	'text-align': 'textAlign',
	'text-transform': 'textTransform',
	'font-style': 'fontStyle',
	'text-decoration': 'textDecoration',
	// Main's `*` pre-wrap rule lands on the text element itself, so a
	// white-space set on the block frame never reached it — pill labels
	// wrapped mid-word inside flex rows
	'white-space': 'whiteSpace'
};

export const typographyFromCss = (css?: Record<string, string>): Record<string, unknown> | null => {
	if (!css) return null;
	const out: Record<string, unknown> = {};
	for (const [cssKey, prop] of Object.entries(TYPO_CSS_KEYS)) {
		const value = css[cssKey];
		// Chakra writes these into a stylesheet, unlike the rest of the block's CSS.
		if (!value || !isSafeWebpageCssValue(value) || !isOwnStyleValue(value)) continue;
		// Main's `.root *` pre-wrap rule ties a text element's own class on
		// specificity and is injected later, so an author's white-space only
		// holds when it is marked important
		out[prop] = prop === 'whiteSpace' && !/!important/.test(value) ? `${value} !important` : value;
	}
	return Object.keys(out).length ? out : null;
};

// Split once at module scope so BlockView hands the SAME typo object to the
// memoised RichHtmlView on every render (a fresh rest-spread per render was
// silently defeating that memo for every text block).
const TEXT_STYLES: Record<string, Record<string, unknown>> = {
	heading: {
		as: 'h2',
		fontFamily: 'var(--tt-font-heading, system-ui, sans-serif)',
		fontSize: '2xl',
		fontWeight: 800,
		letterSpacing: '-0.02em',
		color: 'var(--tt-ink, #16161a)'
	},
	eyebrow: {
		fontFamily: 'var(--tt-font-mono, ui-monospace, monospace)',
		fontSize: '11px',
		fontWeight: 700,
		letterSpacing: '0.14em',
		textTransform: 'uppercase',
		color: 'var(--tt-muted, #9a9aa6)'
	},
	body: {
		fontFamily: 'var(--tt-font-body, system-ui, sans-serif)',
		fontSize: 'md',
		lineHeight: '1.65',
		color: 'var(--tt-text, #5a5a66)'
	}
};

const TEXT_STYLE_AS: Record<string, string | undefined> = {};
const TEXT_STYLE_TYPO: Record<string, Record<string, unknown>> = {};
for (const [key, style] of Object.entries(TEXT_STYLES)) {
	const { as, ...typo } = style as Record<string, unknown> & { as?: string };
	TEXT_STYLE_AS[key] = as;
	TEXT_STYLE_TYPO[key] = typo;
}

// A SOURCE-BOUND block: the shared live-component data binding
// (liveComponent.tsx useThingSource) keyed by the block id. Kept as a thin
// alias so the block view and every dedicated thing page fetch, cache, and
// gate on exactly the same code.
const useBlockSource = (block: WebpageBlock, argValues: Record<string, unknown>, interactive: boolean, executionHeld = false): { scope: Record<string, unknown> } => {
	const collection = block.source?.collection;
	const cursorPages = collection && block.source ? collectionSource({ ...collection, action: block.source.action }) : null;
	return useThingSource({ source: block.source, cacheId: block.id, argValues, interactive, executionHeld,
		written: { inputs: block.source?.inputs, bindings: block.argBindings },
		cursorPages: cursorPages ?? undefined, collectionMinimum: collection ? PAGE_COLLECTION_REQUIREMENTS['api.webpages-resolve'] : undefined });
};

const ComponentBlockView = ({
	block,
	component,
	interactive,
	chrome,
	confirm,
	onUnowned
}: {
	block: WebpageBlock;
	component: ComponentThingLike | null;
	interactive: boolean;
	chrome?: BuilderChrome | null;
	confirm?: TtActionConfirmHandler;
	onUnowned?: TtActionUnownedHandler;
}) => {
	const held = useContentExecutionHeld(component?.executionHeld);
	interactive = interactive && !held;
	const crystal = component?.crystal;
	const inheritedScope = useDataScope();
	const markerInstance = React.useContext(ComponentInstanceIdentity);
	const specs = React.useMemo(() => sanitizeArgSpecs(crystal?.args), [crystal?.args]);
	const boundArgs = resolveBlockArguments(block, inheritedScope, !!markerInstance);
	const valuesKey = JSON.stringify({ s: crystal?.savedArgs, b: boundArgs });
	const argValues = React.useMemo(
		() => ({
			...defaultsFromArgs(specs),
			...(crystal?.savedArgs && typeof crystal.savedArgs === 'object' ? crystal.savedArgs : {}),
			...boundArgs
		}),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- valuesKey is the serialised form of savedArgs+block.args
		[specs, valuesKey]
	);
	const source = useBlockSource({ ...block, source: block.source ?? crystal?.source }, argValues, interactive, held);
	const runtime = useWebpageRuntime();
	// A template that mentions the state draws its own message for it.
	const templateHandlesState = React.useMemo(() => JSON.stringify(crystal?.render ?? null).includes('not-installed'), [crystal?.render]);
	const copyPrompt = showsSharedCopyPrompt({
		state: source.scope.state,
		sharedPage: !!runtime.sharedRun,
		canCopy: !!runtime.install,
		pageId: runtime.pageId,
		editing: !!chrome,
		templateHandlesState
	});
	const resolved = React.useMemo(() => {
		if (!crystal?.render) return null;
		// Builder modes mark each template element with its path, so it can be
		// selected and edited in place inside the Component.
		const editing = !!chrome?.seamlessMode && chrome.seamlessMode !== 'view';
		const authored = componentTextOverrides(editing ? stampTemplateNodes(crystal.render) : crystal.render, block.args, chrome?.seamlessMode === 'edit');
		return authored.render;
	}, [crystal?.render, block.args, chrome?.seamlessMode]);

	// Inline text editing INSIDE components: double-click a piece of rendered
	// text and, when it matches a string/text arg's current value verbatim, a
	// small in-place editor patches that arg — every text a component shows
	// stays clickable-editable, not just text blocks.
	const [argEdit, setArgEdit] = React.useState<{ name: string; value: string; left: number; top: number; width: number } | null>(null);
	const commitArgEdit = React.useCallback(() => {
		setArgEdit((current) => {
			if (current && chrome?.onUpdate) {
				const args = { ...(block.args || {}) };
				args[current.name] = current.value;
				chrome.onUpdate(block.id, { args });
			}
			return null;
		});
	}, [block.args, block.id, chrome]);
	const handleDoubleClick =
		chrome && !chrome.seamlessMode
			? (event: React.MouseEvent) => {
					const target = event.target as HTMLElement;
					const text = (target.textContent || '').trim();
					if (!text || text.length > 400) return;
					const spec = specs.find(
						(candidate) =>
							(candidate.type === 'string' || candidate.type === 'text' || !candidate.type) && String(argValues[candidate.name] ?? '').trim() === text
					);
					if (!spec) return;
					event.preventDefault();
					event.stopPropagation();
					const rect = target.getBoundingClientRect();
					setArgEdit({
						name: spec.name,
						value: String(argValues[spec.name] ?? ''),
						left: Math.min(rect.left, Math.max(8, window.innerWidth - 260)),
						top: rect.bottom + 6,
						width: Math.max(220, Math.min(420, rect.width))
					});
			  }
			: undefined;

	if (!component || !crystal?.render) {
		// live viewers see nothing — the "not found" card is edit chrome
		if (!chrome) return null;
		return (
			<Flex
				alignItems="center"
				columnGap={2}
				border="1px dashed var(--tt-border, #ececef)"
				borderRadius="var(--tt-radius-md, 12px)"
				padding={4}
				color="var(--tt-muted, #9a9aa6)"
				fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
				fontSize="12px"
			>
				🧩 {block.component || 'component'} — not found or not visible to you
			</Flex>
		);
	}

	return (
		<LiveTemplate
			argumentKey={JSON.stringify(Object.keys(block.argBindings || {}).map(name => [name, boundArgs[name]]))}
			stateId={markerInstance ? null : `block:${block.id}`}
			suiteStateId={`component:${component.id}`}
			executionHeld={held}
			render={resolved}
			scope={{ ...(markerInstance ? inheritedScope : {}), ...argValues, ...source.scope, ...(inheritedScope.page ? { page: inheritedScope.page } : {}) }}
			interactive={interactive && (!chrome || !showsStructure(chrome.seamlessMode))}
			onUnowned={onUnowned}
			confirm={confirm}
			onDoubleClickCapture={handleDoubleClick}
		>
			{copyPrompt ? <SharedSourceCopyPrompt /> : null}
			{argEdit ? (
				<Box
					className="ttArgEditPopover"
					position="fixed"
					left={`${argEdit.left}px`}
					top={`${argEdit.top}px`}
					width={`${argEdit.width}px`}
					zIndex={10200}
					padding="6px"
					borderRadius="var(--tt-radius-md, 12px)"
					background="var(--tt-card, #ffffff)"
					boxShadow="var(--tt-shadow-popover, 0 12px 32px rgba(0, 0, 0, 0.12))"
				>
					<Box
						as="input"
						// eslint-disable-next-line jsx-a11y/no-autofocus -- the popover exists to type into
						autoFocus
						width="100%"
						fontSize="13px"
						padding="6px 8px"
						border="0"
						borderRadius="var(--tt-radius-sm, 8px)"
						background="var(--tt-surface-alt, #f5f5f7)"
						_focusVisible={{ outline: '2px solid var(--tt-accent, hotpink)', outlineOffset: '2px' }}
						data-testid="component-arg-inline-input"
						value={argEdit.value}
						onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
							setArgEdit((current) => (current ? { ...current, value: event.target.value } : current))
						}
						onKeyDown={(event: React.KeyboardEvent) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								commitArgEdit();
							}
							if (event.key === 'Escape') {
								event.preventDefault();
								setArgEdit(null);
							}
						}}
						onBlur={commitArgEdit}
						onClick={(event: React.MouseEvent) => event.stopPropagation()}
					/>
				</Box>
			) : null}
		</LiveTemplate>
	);
};

export type WebpageBlocksRendererProps = {
  // Host-registered authorized data adapters inside ordinary editable elements.
  // Authored blocks can only select a name from this explicit local map.
  contentSlots?: Record<string, (context: { scope: Record<string, unknown>; editing: boolean }) => React.ReactNode>;
  // Inert addresses for caller-supplied draft crops; no behavior or authority.
  draftAddresses?: boolean;
	// Keep the live DOM mounted as editor overlays appear or change modes.
	seamless?: boolean;
	blocks: WebpageBlock[];
	componentsByRef: ComponentsByRef;
	// wire ttAction clicks (owner-viewing surfaces only — the PreviewModal
	// trust rule: interactive for the page owner, inert for everyone else)
	interactive?: boolean;
	// what to do when a delegated click names an action the viewer does not
	// own (demo surfaces install the suite, then re-run); see useTtActionClicks
	onTtActionUnowned?: TtActionUnownedHandler;
	confirm?: TtActionConfirmHandler;
	// how native blocks render (site pages pass the app screen; the app layout
	// passes its regions; builders pass a placeholder; /p/ pages omit → native
	// blocks render nothing). `children` is the native block's own child blocks,
	// drawn: a frame native (the app layout's page frame) wraps them.
	renderNative?: (key: string, block: WebpageBlock, children?: React.ReactNode) => React.ReactNode;
	chrome?: BuilderChrome | null;
	// full-bleed surfaces (the in-place site editor): root-level non-native
	// blocks center at this readable width while native screens span full
	insetNonNative?: number;
	// distinguishes co-mounted renderers' zone test ids (e.g. 'global'/'page')
	testIdPrefix?: string;
	// view-mode compositions inside page-owned shells: render the block list
	// WITHOUT the root column Flex so the shell's own layout (centering, gap)
	// applies to sections exactly as it does on the route render
	bare?: boolean;
};

const SourceBlock = (props: WebpageBlocksRendererProps & { block: WebpageBlock }) => {
 const inheritedScope = useDataScope();
 const markerInstance = React.useContext(ComponentInstanceIdentity);
 const args = resolveBlockArguments(props.block, inheritedScope);
 const source = useBlockSource(props.block, args, !!props.interactive);
 const scope = { ...args, ...source.scope };
 // A plain text block draws its {tokens} from its own arguments; while it is
 // being typed in on the canvas it keeps the authored text.
 const typing = !!props.chrome && !props.chrome.seamlessMode && props.chrome.selectedId === props.block.id;
 const text = props.block.type === 'text' && !props.block.html && typeof props.block.text === 'string' && props.block.text.includes('{') && !typing
  ? resolveTemplate(props.block.text, { ...inheritedScope, ...scope }) : props.block.text;
 const block = { ...props.block, text: typeof text === 'string' ? text : props.block.text, source: undefined, args: undefined, argBindings: undefined };
 const binding = props.block.source?.collection;
 const data = React.useMemo(() => binding && Array.isArray(source.scope.result) ? indexCollectionRows(source.scope.result, binding.groupBy) : undefined, [binding, source.scope.result]);
 const parentPage = inheritedScope.page as { collections?: Record<string, unknown> } | undefined;
 const collections = React.useMemo(() => binding ? { ...parentPage?.collections, [binding.as]: data } : undefined, [binding, data, parentPage?.collections]);
 // What this block shares with its children stays the same object while only
 // page state changes: they read that apart (useDataScope).
 const pageScope = React.useContext(ComponentDataScope);
 const page = React.useMemo(() => collections ? { page: { ...parentPage, collections } } : {}, [parentPage, collections]);
 const { query, ...sourceScope } = source.scope;
 const shared = useKept({ ...pageScope, ...args, ...sourceScope, ...(PAGE_QUERY in pageScope ? {} : { query }), ...page });
 if (props.block.source?.passive === true) return (
  <ComponentDataScope.Provider value={shared}>
   <BlockView {...props} block={block} />
  </ComponentDataScope.Provider>
 );
 return <LiveTemplate render={{ tag: 'span' }} scope={scope} stateId={markerInstance ? null : `block:${props.block.id}`}
  argumentKey={JSON.stringify(Object.keys(props.block.argBindings || {}).map(name => [name, args[name]]))}
  interactive={!!props.interactive && (!props.chrome || !showsStructure(props.chrome.seamlessMode))}
  confirm={props.confirm} onUnowned={props.onTtActionUnowned}>
  <BlockView {...props} block={block} />
 </LiveTemplate>;
};

/** Authored DOM elements are the selection boundary themselves. No wrapper div
 * breaks a summary, a grid, or a row. Repeated rows share one editable template. */
// Elements that read as boxes: while editing, an empty one keeps its drop well
// even after a save drops its empty children list.
const EMPTY_BOX_TAGS = new Set(['div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'ul', 'ol', 'figure', 'fieldset']);
// The scope an expanded ttUse was drawn from, for its ttSlot content, and the
// caller frame around it (slot content that forwards an outer slot).
type TemplateCaller = { scope: Record<string, unknown>; outer: TemplateCaller | null };
const TemplateCallerScope = React.createContext<TemplateCaller | null>(null);
// Slot content drawn inside a map marker reads that marker's own point.
const callerInMarker = (caller: TemplateCaller | null, point: Record<string, unknown>): TemplateCaller | null =>
 caller && { scope: markerScope(caller.scope, point), outer: callerInMarker(caller.outer, point) };
const MarkerCaller = ({ children }: { children: React.ReactNode }) => {
 const point = React.useContext(ComponentDataScope);
 const caller = React.useContext(TemplateCallerScope);
 return <TemplateCallerScope.Provider value={React.useMemo(() => callerInMarker(caller, 'markerGroup' in point ? point : {}), [caller, point])}>{children}</TemplateCallerScope.Provider>;
};
// A text run draws its value the way a template child draws: text bare, a
// node through the template renderer, a list as its entries.
const drawValue = (value: unknown): React.ReactNode => {
 if (typeof value === 'string' || typeof value === 'number') return value;
 if (Array.isArray(value)) return value.map((entry, index) => <React.Fragment key={index}>{drawValue(entry)}</React.Fragment>);
 return value && typeof value === 'object' ? <HtmlThingRenderer node={value as HtmlThingNode} /> : null;
};
const valueLabel = (value: unknown): string => typeof value === 'string' || typeof value === 'number' ? String(value)
 : value && typeof value === 'object' ? Object.keys(value).find(key => key.startsWith('tt')) || '' : '';
const wrapLabel = (wrap: NonNullable<WebpageBlock['wrap']>): string => 'ttUse' in wrap ? `Template ${wrap.ttUse}` : 'ttSlot' in wrap ? `Slot ${wrap.ttSlot}` : `Let ${Object.keys(wrap.ttLet.bind || {}).join(', ')}`;
// Blocks that Edit draws for now although the live page does not.
const NOTHING_SHOWN: ReadonlySet<string> = new Set();
const ShownBlocks = React.createContext(NOTHING_SHOWN);
// After a list that cannot show the chosen block in a row: the part it is in, or the row template once.
const ShownListPart = ({ blocks, draw, children }: { blocks: WebpageBlock[]; draw: (part: string) => React.ReactNode; children: React.ReactNode }) => {
 const shown = React.useContext(ShownBlocks);
 const part = blocks.find(child => child.part && shown.has(child.id))?.part;
 return <>{part ? draw(part) : children}</>;
};
const AuthoredBlock = (props: WebpageBlocksRendererProps & { block: WebpageBlock }) => {
 const held = useContentExecutionHeld();
 const { block, chrome } = props;
 const register = React.useContext(BlockChromeElements);
 const authoredRef = React.useRef<HTMLElement>(null);
 const mediaUrl = useSharedMediaUrl();
 React.useLayoutEffect(() => register?.(block.id, authoredRef.current), [register, block.id, block.tag, block.type, chrome?.seamlessMode]);
 const scope = useDataScope();
 const caller = React.useContext(TemplateCallerScope);
 const rowItemKey = React.useContext(RowItemKey);
 // Only a condition and a child template read page state apart from the scope.
 const markerQuery = pageQueryIn(React.useContext(ComponentDataScope));
 const runtime = useRuntimeReading(!markerQuery && (block.type === 'condition' || (!!block.wrap && 'ttUse' in block.wrap)));
 const pageQuery = markerQuery ?? runtime.query;
 const formatNow = useFormatClock(block.format, scope);
  // Layout and Builder draw the page's parts. Edit draws what View draws.
  const editing = !!chrome && showsStructure(chrome.seamlessMode);
  const liveEdit = chrome?.seamlessMode === 'edit';
  const shown = React.useContext(ShownBlocks).has(block.id);
  // Parts (ttEach before/after/empty, tt-dialog trigger/close, a map's overlap) draw in their
  // own place on the page; in Layout and Builder they show inline with the rest.
  const isMap = block.tag === 'tt-mapbox';
  const placed = !editing && (isMap ? !!block.children?.some(child => child.part === 'overlap') : (block.type === 'collection' || (block.tag === 'tt-dialog' && !shown)) && !!block.children?.some(child => child.part));
  // A map draws only its overlap part apart; any other child belongs to each marker.
  const listed = React.useMemo(() => placed ? block.children!.filter(child => isMap ? child.part !== 'overlap' : !child.part) : block.children, [placed, isMap, block.children]);
 const attributes = resolveBlockProps(block.props || {}, scope) as Record<string, any>;
 if (block.tag === 'tt-mapbox') attributes.pointsSource = block.props?.pointsSource;
 const reorderSlot = React.useContext(ReorderSlot);
 const reveal = attributes['data-tt-reveal'];
 React.useLayoutEffect(() => {
  // An authored target can reveal itself when its bound selection changes.
  // No global selector, navigation, polling or focus theft is involved.
  const selected = (typeof reveal === 'string' && reveal !== '') || (typeof reveal === 'number' && Number.isFinite(reveal)) || reveal === true;
  if (!editing && props.interactive && selected) {
   const behavior = attributes['data-tt-reveal-behavior'];
   authoredRef.current?.scrollIntoView({ ...(behavior === undefined ? {} : { behavior: scrollBehavior(behavior) }), block: scrollBlock(attributes['data-tt-reveal-block'], 'nearest'), inline: 'nearest' });
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reveal again only when the bound value (or page) changes
 }, [editing, props.interactive, reveal, runtime.identity]);
 if (attributes['data-tt-action-inputs'] && typeof attributes['data-tt-action-inputs'] === 'object') attributes['data-tt-action-inputs'] = JSON.stringify(attributes['data-tt-action-inputs']);
 const selected = chrome?.selectedId === block.id;
 const hovered = chrome?.hoverId === block.id;
 const hidden = attributes.hidden === true || (typeof attributes.hidden === 'string' && authoredHtmlPropValue('hidden', attributes.hidden) !== false);
 const unhide = shown && (hidden || /\bnone\b/.test(String(block.css?.display ?? '')));
 const style = useBlockCss(authoredRef, block.css, mediaUrl, unhide ? ['display'] : editing
  ? [...(hidden ? ['display', 'min-height'] : []), ...(selected || hovered ? ['outline', 'outline-offset'] : [])]
  : undefined);

 // Identity of what an expanded row draws: its blocks and the renderer options
 // they are drawn with. Unchanged, a row whose scope is unchanged is skipped.
 const rowBlocks = React.useMemo(() => ({ blocks: listed }),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- any renderer option change redraws the rows
  [listed, props.interactive, props.confirm, props.onTtActionUnowned, props.contentSlots, props.renderNative, props.componentsByRef, chrome]);
 const blockChildren = attributes.transparent === true || block.tag === 'select'
  ? (listed || []).map(child => <BlockView {...props} key={child.id} block={child} />)
  : <BlockList {...props} blocks={listed || []} containerId={block.id} parentDirection={blockLayout(block)?.kind ?? 'column'} />;
 const drawPart = (part: string, partScope?: Record<string, unknown>): React.ReactNode => {
  const blocks = placed ? block.children!.filter(child => child.part === part) : [];
  if (!blocks.length) return null;
  const drawn = blocks.map(child => <BlockView {...props} key={child.id} block={child} />);
  return partScope ? <ComponentDataScope.Provider value={partScope}>{drawn}</ComponentDataScope.Provider> : drawn;
 };
 // A live ttReorder list's keyed rows say which item they draw (TemplateReorder):
 // the list's collection hands "row" to each row's root element block.
 const reorderable = !editing && !liveEdit && !!props.interactive && !held && block.type === 'element' && !!attributes['data-tt-reorder'];
 const childSlot = reorderable ? 'list' : block.type === 'collection' ? (reorderSlot === 'list' ? 'row' : attributes.templateEach === true ? 'keyed' : null)
  : block.type === 'condition' || block.wrap ? reorderSlot : null;
 const children = childSlot === reorderSlot ? blockChildren : <ReorderSlot.Provider value={childSlot}>{blockChildren}</ReorderSlot.Provider>;
 // The same for what a map draws per point, with the page state those blocks
 // name. A Component among them follows page state by itself.
 // eslint-disable-next-line react-hooks/exhaustive-deps -- rowBlocks stands for the blocks and how they are drawn
 const marker = React.useMemo(() => (block.tag === 'tt-mapbox' ? <>{children}</> : null), [rowBlocks, block.tag, childSlot === reorderSlot]);
 // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
 const overlap = React.useMemo(() => (block.tag === 'tt-mapbox' ? drawPart('overlap') : null), [rowBlocks, block.tag, placed]);
 const markerReads = React.useMemo(() => (block.tag === 'tt-mapbox' ? {
  map: markerReadsMap(block.children, ref => { const crystal = props.componentsByRef[ref]?.crystal; return crystal && [crystal.render, crystal.args, crystal.savedArgs]; }),
  query: templateQueryKeys(block.children)
 } : undefined), [block.tag, block.children, props.componentsByRef]);
 const rowKey = (reorderSlot === 'row' || reorderSlot === 'keyed') && block.type === 'element' && !block.wrap && block.value === undefined && rowItemKey !== undefined ? (reorderSlot === 'row' ? rowItemKey : '') : undefined;
 const isEmpty = !block.children?.length && !block.text && !block.format && attributes.transparent !== true && EMPTY_BOX_TAGS.has(block.tag || 'div');
 const emptyBox = editing && isEmpty && !block.children;
 // Marks a box that has no size, which Edit draws while it is selected (liveOutlineCss).
 React.useLayoutEffect(() => {
  const node = authoredRef.current;
  if (!liveEdit || !isEmpty || !node) return;
  const { width, height } = node.getBoundingClientRect();
  if (!node.childNodes.length && (width < 1 || height < 1)) node.setAttribute('data-tt-empty-box', '');
  return () => node.removeAttribute('data-tt-empty-box');
 }, [liveEdit, isEmpty, block]);
 const editorProps: Record<string, any> = {
  ref: authoredRef,
  'data-block-id': block.id,
  ...(rowKey === undefined ? {} : { [TEMPLATE_ROW_ATTRIBUTE]: rowKey }),
  style: { ...style, ...(editing && (selected || hovered) ? { outline: '2px solid var(--tt-accent, hotpink)', outlineOffset: '2px' } : {}) },
  ...(unhide ? { hidden: false } : {}),
  ...(editing ? {
   ...(hidden ? { hidden:false, style:{ ...style, display:'block', minHeight:44, ...(selected || hovered ? { outline:'2px solid var(--tt-accent, hotpink)', outlineOffset:'2px' } : {}) } } : {}),
   onFocus: (event: React.FocusEvent<HTMLElement>) => { if (!ownsBlockTarget(event.target, event.currentTarget)) return; event.stopPropagation(); chrome.onHover(block.id); },
   onMouseLeave: (event: React.MouseEvent<HTMLElement>) => { if (!(event.relatedTarget as Element | null)?.closest?.('.ttBlockChip')) chrome.onHover(null); },
   onMouseOver: (event: React.MouseEvent<HTMLElement>) => { event.stopPropagation(); chrome.onHover(block.id); },
   onClick: (event: React.MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest('[data-block-id]') !== event.currentTarget) return;
    event.preventDefault(); event.stopPropagation(); chrome.onSelect(block.id, event.currentTarget);
   },
   onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest('[data-block-id]') !== event.currentTarget) return;
    event.preventDefault(); event.stopPropagation(); chrome.onSelect(block.id, event.currentTarget);
    const point = builderPoint(event.currentTarget, event.clientX, event.clientY);
    chrome.onContextMenu?.(block.id, point.x, point.y);
   }
  } : {})
 };
 if (block.wrap) {
  // An expanded ttUse sees its props and page context only; its slot content
  // draws in the caller's scope again; a ttLet adds its derived names.
  const wrap = block.wrap;
  let inner: Record<string, unknown> | undefined = scope;
  let frame = caller;
  if ('ttUse' in wrap) {
   inner = templateScope(runtime.pageId ? { ...scope, query: pageQuery } : scope, wrap.props === undefined ? {} : resolveDrawnValue(wrap.props, scope));
   frame = { scope, outer: caller };
  } else if ('ttSlot' in wrap) {
   inner = caller ? (wrap.bind === undefined ? caller.scope : { ...caller.scope, slot: resolveDrawnValue(wrap.bind, scope) }) : undefined;
   frame = caller?.outer ?? null;
  } else inner = resolveLetScope(wrap.ttLet, scope);
  const drawn = inner ? <TemplateCallerScope.Provider value={frame}><ComponentDataScope.Provider value={inner}>{children}</ComponentDataScope.Provider></TemplateCallerScope.Provider>
   : 'ttLet' in wrap && wrap.ttLet.onError !== undefined ? wrap.ttLet.onError : null;
  if (!editing) return <>{drawn}</>;
  return <div {...editorProps} style={{ ...editorProps.style, padding: '4px', border: '1px dashed var(--tt-border, #ddd)' }}>
   <small style={{ color: 'var(--tt-muted)' }}>{wrapLabel(wrap)}</small>{drawn}
  </div>;
 }
 if (block.value !== undefined && !editing) return <>{drawValue(resolveDrawnValue(block.value, scope))}</>;
 if (block.type === 'condition') {
  // Page conditions see the selected page runtime's bounded URL query. Keep
  // inherited Component data intact; an inert Builder/preview runtime must not
  // replace a nested Component's own query scope with an empty object.
  const conditionScope = runtime.pageId ? { ...scope, query: pageQuery } : scope;
  const matches = resolveTemplate({ ttIf: { ...block.condition, then: 'yes', else: 'no' } }, conditionScope) === 'yes';
  if (!editing) return matches === !!block.condition?.negate && !shown ? null : <>{children}</>;
  return <div {...editorProps} style={{ ...editorProps.style, padding: '4px', border: '1px dashed var(--tt-border, #ddd)' }}>
   <small style={{ color: 'var(--tt-muted)' }}>{block.condition?.negate ? 'Otherwise' : 'When'} {String(block.condition?.arg || '')}</small>{children}
  </div>;
 }
 // Expanded Component collections still own their saved source binding. The
 // collection loader requires this same live-control context as a Component;
 // without it the live page silently renders an empty catalogue.
 const collection = block.type === 'collection' && !editing
  ? <NativeControlsEnabled.Provider value={!!props.interactive}><ComponentCollection {...attributes} rowBlocks={rowBlocks} renderItem={() => children} {...(placed ? { renderPart: drawPart } : {})} />{shown ? <ShownListPart blocks={block.children || []} draw={drawPart}>{children}</ShownListPart> : null}</NativeControlsEnabled.Provider>
  : null;
 if (block.type === 'collection' && attributes.transparent === true && !editing) return collection;
 if (block.type === 'collection') return <div {...editorProps}>
  {editing ? <><small>List template · {String(attributes.label || 'Records')}</small>{children}</> :
   collection}
 </div>;
 if (block.tag === 'tt-dialog' && !editing && !shown) {
  const content = (part: string, prop: string) => drawPart(part) ?? (typeof attributes[prop] === 'string' || typeof attributes[prop] === 'number' ? attributes[prop] : undefined);
  return <NativeControlsEnabled.Provider value={!held && !!props.interactive}>
   <ComponentDialog {...attributes} triggerContent={content('trigger', 'triggerContent')} closeContent={content('close', 'closeContent')}>{children}</ComponentDialog>
  </NativeControlsEnabled.Provider>;
 }
 const slot = contentSlot(props.contentSlots, attributes['data-tt-content-slot']);
 // Slot content from outside the marker may read anything, so it follows everything.
 const text = block.value !== undefined ? (valueLabel(resolveTemplate(block.value, scope)) || valueLabel(block.value)) : block.format ? resolveTemplate({ ttFormat: block.format }, { ...scope, clock: { now: formatNow } }) : resolveTemplate(block.text || '', scope);
 const element = <HtmlBlockElement tag={block.tag || 'div'} attributes={{ ...attributes, ...((editing || shown) && ['details', 'dialog'].includes(block.tag || '') ? { open: true } : {}) }} editorProps={editorProps}
  mode={editing ? 'edit' : props.interactive && !held ? 'live' : 'static'}
  markerContent={block.tag === 'tt-mapbox' && listed?.length ? (caller ? <MarkerCaller>{children}</MarkerCaller> : marker) : undefined}
  overlapContent={overlap ? (caller ? <MarkerCaller>{overlap}</MarkerCaller> : overlap) : undefined}
  markerReads={caller ? undefined : markerReads}>
  {typeof text === 'string' || typeof text === 'number' ? ((editing || shown) && !text && block.text ? block.text : text) : null}{block.children || emptyBox ? children : null}{slot ? slot({ scope, editing }) : null}
 </HtmlBlockElement>;
 if (block.tag === 'tt-upload') return <ComponentUploadEnabled.Provider value={!!props.interactive && !editing && !liveEdit && runtime.source === 'user' && !runtime.sharedRun}>{element}</ComponentUploadEnabled.Provider>;
 return block.tag === 'tt-media-pipeline' || block.tag === 'tt-mapbox' || block.tag === 'tt-form' || block.tag === 'tt-change' || block.tag === 'tt-select' || block.tag === 'tt-menu' || block.tag === 'tt-rich-text' || block.tag === 'tt-effect'
  ? <NativeControlsEnabled.Provider value={!held && (block.tag === 'tt-form' ? editing || props.interactive !== false : ['tt-mapbox', 'tt-change', 'tt-select', 'tt-effect'].includes(block.tag || '') ? !!props.interactive && !editing : props.interactive !== false && !editing)}>{element}</NativeControlsEnabled.Provider>
  : element;
};

const BlockView = (
	props: WebpageBlocksRendererProps & {
		block: WebpageBlock;
		isRoot?: boolean;
		parentDirection?: ParentDirection;
		containerId?: string | null;
		indexInParent?: number;
	}
) => {
	const {
		block,
		componentsByRef,
		interactive,
		renderNative,
		chrome,
		insetNonNative,
		isRoot,
		parentDirection = 'column',
		containerId = null,
		indexInParent = 0
	} = props;
	const mediaUrl = useSharedMediaUrl();

	const plainRef = React.useRef<HTMLDivElement>(null);
	const style = useBlockCss(plainRef, block.css, mediaUrl);
	// A component block can be an #id link target and reveal itself when its
	// data-tt-reveal binding changes, like an element block.
	const blockScope = useDataScope();
	const anchorProps = block.type === 'component' && block.props ? block.props : undefined;
	const revealed = anchorProps && anchorProps['data-tt-reveal'] !== undefined ? resolveBlockProps({ reveal: anchorProps['data-tt-reveal'] }, blockScope).reveal : undefined;
	useReveal(plainRef, revealed, !chrome && !props.seamless && !!interactive, { behavior: anchorProps?.['data-tt-reveal-behavior'], block: anchorProps?.['data-tt-reveal-block'] });

	// Inspector typography (font-size, color, …) must reach the text itself,
	// not just the wrapper — explicit sizes in the typo presets and the rich
	// document scale would otherwise always win over block.css.
	const [textHistory] = React.useState(() => new EditorHistory());
	const cssTypo = React.useMemo(() => typographyFromCss(block.css), [block.css]);
	const styleTypo = TEXT_STYLE_TYPO[block.style || 'body'] || TEXT_STYLE_TYPO.body;
	const mergedTypo = React.useMemo(() => (cssTypo ? { ...styleTypo, ...cssTypo } : styleTypo), [cssTypo, styleTypo]);
	const richSx = React.useMemo(
		() =>
			cssTypo
				? {
						...RICH_HTML_SX,
						'& :is(p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th)': cssTypo
				  }
				: undefined,
		[cssTypo]
	);

	if ((block.source || block.args || block.argBindings) && block.type !== 'component') return <SourceBlock {...props} />;
	if (['element', 'collection', 'condition'].includes(block.type)) return <AuthoredBlock {...props} />;
	let body: React.ReactNode = null;
	if (block.type === 'text') {
		const typo = mergedTypo;
		const asTag = block.tag || TEXT_STYLE_AS[block.style || 'body'] || 'p';
		if (chrome && !chrome.seamlessMode && chrome.selectedId === block.id && chrome.onUpdate) {
			// selected text edits IN PLACE with the FULL Editor.js editor —
			// headings, lists, quotes, tables, inline formatting, right there on
			// the canvas (the drawer's modal remains the "advanced" surface)
			body = (
				<React.Suspense fallback={null}>
					<InlineRichTextEditor
						history={textHistory}
						html={block.html}
						text={block.text}
						typography={typo}
						onChange={(patch) => chrome.onUpdate?.(block.id, patch)}
					/>
				</React.Suspense>
			);
		} else if (block.html) {
			// rich text renders as a styled flow container (never inside a <p> —
			// pasted markup may hold block elements)
			body = <RichHtmlView html={block.html} as={block.tag || 'div'} typo={styleTypo} sx={richSx} fallback={block.text} />;
		} else {
			body = (
				<Text as={asTag as any} {...(typo as any)}>
					{block.text}
				</Text>
			);
		}
		// a linked text block is an anchor around the styled text: same
		// protocol screen as every other untrusted URL, external targets drop
		// the opener, and the edit canvas never navigates on click
		const href = typeof block.href === 'string' && isSafeUrl(block.href) ? mediaUrl(block.href) : null;
		if (href && !(chrome && !chrome.seamlessMode && chrome.selectedId === block.id)) {
			// external = leaves this origin, decided on the RESOLVED url rather
			// than a scheme prefix: a stored `/\host` href (written before the
			// gate refused the backslash form) resolves off-site, and it must
			// still get the new tab + dropped opener every other off-site link
			// gets instead of silently replacing the viewer's tab.
			const external = isExternalHref(href);
			body = (
				<Box
					as="a"
					href={href}
					{...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
					display="block"
					width="100%"
					color="inherit"
					textDecoration="none"
					_hover={{ textDecoration: 'none', opacity: 0.92 }}
					onClick={chrome && showsStructure(chrome.seamlessMode) ? (event: React.MouseEvent) => event.preventDefault() : undefined}
					data-testid="text-block-link"
				>
					{body}
				</Box>
			);
		}
	} else if (block.type === 'media') {
		const src = mediaUrl(block.src || '');
		if (!src) {
			// the placeholder is edit chrome — a live viewer sees nothing
			body = !chrome ? null : (
				<Flex
					alignItems="center"
					justifyContent="center"
					columnGap={2}
					border="1px dashed var(--tt-border, #ececef)"
					borderRadius="var(--tt-radius-md, 12px)"
					padding={6}
					color="var(--tt-muted, #9a9aa6)"
					fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
					fontSize="12px"
				>
					🖼 {block.media || 'media'} — drop a file here, paste (⌘/Ctrl+V), or upload / set a URL in the inspector
				</Flex>
			);
		} else if (block.media === 'video') {
			body = <Box as="video" src={src} controls maxWidth="100%" borderRadius="var(--tt-radius-md, 12px)" />;
		} else if (block.media === 'audio') {
			body = <Box as="audio" src={src} controls width="100%" />;
		} else {
			body = <Box as="img" src={src} alt={block.alt || ''} maxWidth="100%" borderRadius="var(--tt-radius-md, 12px)" />;
		}
	} else if (block.type === 'html') {
		// Authored markup may carry a native app tag (the service workspace).
		// Those apps read NativeControlsEnabled, which only LiveTemplate used to
		// provide — so an html block showed the inert placeholder on every
		// surface, the live /p/ page included. Native apps are live for exactly
		// the viewers whose page runtime is live (`interactive`), in every
		// runtime mode: the seamless editor keeps the real app visible while
		// arranging blocks (its edit click gate still selects the block rather
		// than driving the app), View and the live page run it. Inert surfaces
		// (classic canvas, previews, Builder mode) keep the placeholder.
		body = block.html ? (
			<NativeControlsEnabled.Provider value={!!interactive}>
				{interactive && chrome && chrome.seamlessMode !== 'view' && hasNativeApp(block.html) ? (
					<Text
						as="p"
						fontSize="12px"
						lineHeight="1.4"
						color="var(--tt-muted, #9a9aa6)"
						marginBottom={2}
						data-testid={`native-app-hint-${block.id}`}
					>
						🌿 Live app preview — switch to View, or open the page, to use it.
					</Text>
				) : null}
				<RichHtmlView html={block.html} sx={richSx} />
			</NativeControlsEnabled.Provider>
		) : !chrome ? null : (
			<Flex
				alignItems="center"
				columnGap={2}
				border="1px dashed var(--tt-border, #ececef)"
				borderRadius="var(--tt-radius-md, 12px)"
				padding={4}
				color="var(--tt-muted, #9a9aa6)"
				fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
				fontSize="12px"
			>
				{'</>'} empty html block — write markup in the inspector
			</Flex>
		);
	} else if (block.type === 'component') {
		body = (
			<ComponentBlockView
				block={block}
				component={componentsByRef[block.component || ''] ?? null}
				interactive={!!interactive}
				chrome={chrome}
				onUnowned={props.onTtActionUnowned}
				confirm={props.confirm}
			/>
		);
	} else if (block.type === 'native') {
		const nativeChildren = block.children?.length ? <BlockList {...props} blocks={block.children} containerId={block.id} parentDirection="column" /> : undefined;
		body = renderNative ? renderNative(block.native || '', block, nativeChildren) : null;
		if (!body && chrome) {
			body = (
				<>
				<Flex
					alignItems="center"
					columnGap={2}
					border="1px dashed var(--tt-border, #ececef)"
					borderRadius="var(--tt-radius-md, 12px)"
					padding={6}
					justifyContent="center"
					color="var(--tt-muted, #9a9aa6)"
					fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
					fontSize="12px"
				>
					🖥 native screen · {block.native} (Thingtime draws it here)
				</Flex>
				{nativeChildren ? <Flex flexDirection="column" rowGap={2} paddingLeft={4} marginTop={2}>{nativeChildren}</Flex> : null}
				</>
			);
		}
	} else if (block.type === 'container') {
		const children = <BlockList {...props} blocks={block.children || []} containerId={block.id} parentDirection={block.direction || 'column'} />;
		if (block.direction === 'grid') {
			// the authored column count is the desktop layout; phones fold a grid
			// to one column and small tablets to at most two, so a 3–4 column
			// section never squeezes its cells to a few characters wide
			const columns = block.columns || 2;
			const cols = (count: number) => `repeat(${Math.max(1, count)}, minmax(0, 1fr))`;
			body = (
				<Grid
					templateColumns={columns > 1 ? { base: cols(1), sm: cols(Math.min(columns, 2)), md: cols(columns) } : cols(1)}
					gap={block.gap ?? 4}
					width="100%"
				>
					{children}
				</Grid>
			);
		} else {
			body = (
				<Flex
					flexDirection={block.direction === 'row' ? 'row' : 'column'}
					flexWrap={block.direction === 'row' ? 'wrap' : undefined}
					alignItems={block.align === 'center' ? 'center' : undefined}
					justifyContent={block.direction === 'row' && block.align === 'center' ? 'center' : undefined}
					gap={block.gap ?? 4}
					width="100%"
				>
					{children}
				</Flex>
			);
		}
	}

	// full-bleed surfaces: root-level authored blocks center at a readable
	// width while the native screen keeps the whole viewport
	if (insetNonNative && isRoot && block.type !== 'native') {
		body = (
			<Box width="100%" maxWidth={`${insetNonNative}px`} marginX="auto" paddingX={4}>
				{body}
			</Box>
		);
	}

	if (!chrome && !props.seamless) {
		// native sections render BARE in view mode — a full-width wrapper would
		// defeat page-owned shells that center their children (e.g. /welcome)
		if (block.type === 'native') return <>{body}</>;
		return (
			<Box ref={plainRef} id={typeof anchorProps?.id === 'string' ? anchorProps.id : undefined} data-draft-block={props.draftAddresses ? block.id : undefined} {...selfPlacement(block, parentDirection)} style={style}>
				{body}
			</Box>
		);
	}
	return (
		<BlockFrame
			block={block}
			chrome={chrome}
			locked={block.type === 'native'}
			parentDirection={parentDirection}
			containerId={containerId}
			indexInParent={indexInParent}
			testIdPrefix={props.testIdPrefix}
		>
			{body}
		</BlockFrame>
	);
};

const BlockList = (props: WebpageBlocksRendererProps & { containerId: string | null; parentDirection?: ParentDirection }) => {
	const { blocks, chrome, containerId, parentDirection = 'column' } = props;
	const isRoot = containerId === null;
	const showLayout = !!chrome && chrome.seamlessMode !== 'view';
	const structure = !!chrome && showsStructure(chrome.seamlessMode);
	// an empty list renders one tall dropwell (never a slim line that could
	// collide with sibling zones); the end of the root list keeps its zone
	// visible so a page always invites another block
	if (blocks.length === 0 && chrome && (structure || (showLayout && isRoot))) {
		const well = (
			<DropWell
				containerId={containerId}
				chrome={chrome}
				label={isRoot ? 'Add your first block' : 'Add a block inside'}
				testIdPrefix={props.testIdPrefix}
			/>
		);
		// in a grid the well must span every column, not sit in cell 1
		return parentDirection === 'grid' ? <Box gridColumn="1 / -1">{well}</Box> : well;
	}
	// TRUE WYSIWYG: blocks render exactly as view mode lays them out — insert
	// affordances live on each frame as overlay edge strips (BlockFrame), so
	// no chrome element ever participates in layout. Only the root keeps a
	// trailing "+ add block" line BELOW the content (it shifts nothing above).
	return (
		<>
			{blocks.map((block, index) => (
				<BlockErrorBoundary key={block.id} name={block.id} resetKey={block}>
					<BlockView
						{...props}
						block={block}
						isRoot={isRoot}
						parentDirection={parentDirection}
						containerId={containerId}
						indexInParent={index}
					/>
				</BlockErrorBoundary>
			))}
			{isRoot && chrome && showLayout && !(chrome.fillScreen && !structure) ? (
				<DropWell containerId={null} index={blocks.length} chrome={chrome} label="Add a block" trailing testIdPrefix={props.testIdPrefix} />
			) : null}
		</>
	);
};

// One shared toolbar owns the entire ancestor path. A portal keeps it clear of
// zero-padding ancestors, authored overflow and native element content rules.
const BlockChromeElements = React.createContext<((id: string, element: HTMLElement | null) => (() => void)) | null>(null);

const BlockChromeOverlay = ({ blocks, chrome, elements, componentsByRef }: { blocks: WebpageBlock[]; chrome: BuilderChrome; elements: Map<string, HTMLElement>; componentsByRef: ComponentsByRef }) => {
 // A Component block is named by its Component, not by the id or key that points to it.
 const label = (item: WebpageBlock) => blockLabel(item, item.type === 'component' ? componentsByRef[item.component || '']?.crystal?.name : undefined);
 const overlayHost = React.useContext(BuilderOverlayHost);
 const [pinned, setPinned] = React.useState<{ id: string; x: number; y: number; left: number; top: number } | null>(null);
 const acknowledgedPin = React.useRef<string | null>(null);
 const activeId = pinned?.id || chrome.hoverId || chrome.selectedId;
 const path = blockChromePath(blocks, activeId);
 const active = path[path.length - 1];
 const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null);
 // Edit can draw a block many times or not at all, so the toolbar goes to the
 // copy the pointer or the focus was last in.
 const surface = chrome.seamlessMode === 'edit' ? chrome.surface : null;
 const [near, setNear] = React.useState<Element | null>(null);
 React.useEffect(() => {
  if (!surface) return;
  const follow = (event: Event) => { const frame = (event.target as Element | null)?.closest?.('[data-block-id]'); if (frame) setNear(frame); };
  surface.addEventListener('pointerover', follow, { passive: true });
  surface.addEventListener('focusin', follow);
  return () => { surface.removeEventListener('pointerover', follow); surface.removeEventListener('focusin', follow); };
 }, [surface]);
 const shown = chrome.shown;
 const elementOf = React.useCallback((id: string) => surface ? drawnElement(surface, blockChromePath(blocks, id), near) : elements.get(id) ?? null,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` changes what is drawn
  [surface, blocks, near, elements, shown]);
 const toolbarRef = React.useRef<HTMLDivElement>(null);
 const [maxHeight, setMaxHeight] = React.useState<number>();
 const mounted = !!position;
 // Selecting a breadcrumb moves the toolbar. Ignore incidental mouseover on
 // the canvas newly exposed underneath it until the user actually moves there.
 React.useEffect(() => {
  if (!pinned) return;
  const element = elementOf(pinned.id);
  const selection = blockChromeSelectionState(pinned.id, chrome.selectedId, acknowledgedPin.current);
  if (!element || selection === 'changed' || chrome.seamlessMode === 'view') { setPinned(null); return; }
  if (selection === 'acknowledged') acknowledgedPin.current = pinned.id;
  const owner = element.ownerDocument;
  const release = (event: PointerEvent) => {
   const insideChrome = !!(event.target as Element | null)?.closest?.('.ttBlockChip');
   if (shouldReleaseBlockChromePin(pinned, { x: event.clientX, y: event.clientY }, insideChrome, event.type === 'pointerdown')) setPinned(null);
  };
  owner.addEventListener('pointermove', release, true);
  owner.addEventListener('pointerdown', release, true);
  return () => { owner.removeEventListener('pointermove', release, true); owner.removeEventListener('pointerdown', release, true); };
 }, [pinned, elementOf, chrome.selectedId, chrome.seamlessMode]);
 React.useLayoutEffect(() => {
  const element = activeId ? elementOf(activeId) : null;
  if (!element) { setPosition(null); return; }
  const owner = element.ownerDocument;
  const view = owner.defaultView;
  let host = owner;
  while (host.defaultView?.frameElement) host = host.defaultView.frameElement.ownerDocument;
  const hostView = host.defaultView;
  const pageControls = host.querySelector<HTMLElement>('[data-testid="builder-mode-toolbar"]');
  const place = () => {
   const rect = element.getBoundingClientRect();
   const measured = toolbarRef.current?.getBoundingClientRect();
   const toolbar = measured || { width: 160, height: 36 };
   const clearance = parseFloat(view?.getComputedStyle(owner.documentElement).getPropertyValue('--tt-nav-clearance') || '') || 0;
   const viewport = { width: view?.innerWidth || owner.documentElement.clientWidth, height: view?.innerHeight || owner.documentElement.clientHeight };
   const hostClearance = parseFloat(hostView?.getComputedStyle(host.documentElement).getPropertyValue('--tt-builder-toolbar-clearance') || '') || 0;
   const origin = builderPoint(element, 0, 0);
   const scaleY = builderPoint(element, 0, 1).y - origin.y;
   const hostBottom = Math.min((hostView?.innerHeight || viewport.height) - hostClearance, pageControls?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY);
   const bottomClearance = blockChromeBottomInset(viewport.height, hostBottom, origin.y, scaleY);
   setMaxHeight(Math.max(0, viewport.height - clearance - bottomClearance - 16));
   const next = blockChromePosition({ frame: pinned ? { left: pinned.left - 6, top: pinned.top + toolbar.height - 2, bottom: pinned.top } : rect, toolbar, viewport, clearance, bottomClearance });
   setPosition(previous => previous?.left === next.left && previous.top === next.top ? previous : next);
  };
  place();
  owner.addEventListener('scroll', place, true);
  view?.addEventListener('resize', place);
  if (host !== owner) { host.addEventListener('scroll', place, true); hostView?.addEventListener('resize', place); }
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
  observer?.observe(element);
  if (toolbarRef.current) observer?.observe(toolbarRef.current);
  if (pageControls) observer?.observe(pageControls);
  return () => { owner.removeEventListener('scroll', place, true); view?.removeEventListener('resize', place); if (host !== owner) { host.removeEventListener('scroll', place, true); hostView?.removeEventListener('resize', place); } observer?.disconnect(); };
 }, [activeId, elementOf, blocks, mounted, pinned, chrome.seamlessMode]);
 if (!active || !position || chrome.seamlessMode === 'view') return null;
 const element = elementOf(active.id);
 if (!element) return null;
 const select = (id: string, event: React.MouseEvent) => { const target = elementOf(id) ?? undefined; acknowledgedPin.current = null; setPinned({ id, x: event.clientX, y: event.clientY, ...position }); chrome.onSelect(id, target); chrome.onHover(id); };
 return createPortal(<Flex ref={toolbarRef} className="ttBlockChip" role="toolbar" aria-label="Block path and insertion" position="fixed"
  left={`${position.left}px`} top={`${position.top}px`} zIndex="dropdown" width="max-content" maxWidth="calc(100vw - 16px)" maxHeight={maxHeight === undefined ? "calc(100dvh - 32px - var(--tt-nav-clearance, 0px) - var(--tt-builder-toolbar-clearance, 0px))" : `${maxHeight}px`} overflowY="auto" flexWrap="wrap" alignItems="center" gap="2px"
  padding="4px" borderRadius="var(--tt-radius-md, 12px)" background="var(--tt-card, #fff)" color="var(--tt-accent, hotpink)"
  border="1px solid var(--tt-accent, hotpink)" boxShadow="var(--tt-shadow-card, 0 1px 2px rgba(0,0,0,.05))"
  fontFamily="var(--tt-font-mono, ui-monospace, monospace)" fontSize="11px" sx={{ ...CHROME_TOUCH_SX, '@media (pointer: coarse)': { '& button': { minHeight: '44px', minWidth: '44px' } } }}
  onMouseOver={event => event.stopPropagation()} onMouseEnter={() => chrome.onHover(active.id)} onPointerDown={event => event.stopPropagation()}>
  {path.map((item, index) => <React.Fragment key={item.id}>
   {index > 0 && <Box as="span" aria-hidden="true">/</Box>}
   <Box as="button" type="button" className="ttChipAction" padding="6px" minHeight="32px" borderRadius="6px"
    _hover={{ background: 'var(--tt-accent-tint, #fff5fa)' }} _focusVisible={{ outline: '2px solid currentColor' }}
    draggable={item.id === active.id && item.type !== 'native'}
    onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData(DRAG_MIME, item.id); event.dataTransfer.effectAllowed = 'move'; }}
    title={item.id === active.id && item.type !== 'native' ? 'Drag to move this block' : undefined}
    maxWidth="100%" overflowWrap="anywhere" textAlign="left" aria-label={`Select ${label(item)}`} aria-pressed={chrome.selectedId === item.id} data-testid={`breadcrumb-${item.id}`}
    onClick={event => { event.preventDefault(); event.stopPropagation(); select(item.id, event); }}>{label(item)}</Box>
  </React.Fragment>)}
  {active.type !== 'native' && <Box as="button" type="button" className="ttChipAction" padding="6px" minHeight="32px"
   aria-label="Add a block after this block" title="Add a block after this block" data-testid={`inline-add-${active.id}`}
   onClick={event => { event.preventDefault(); event.stopPropagation(); const siblings = path.length > 1 ? path[path.length - 2].children || [] : blocks; chrome.onInsert(path.length > 1 ? path[path.length - 2].id : null, siblings.findIndex(item => item.id === active.id) + 1, event.currentTarget); }}>+</Box>}
  {canAddBlockChildren(active) && <Box as="button" type="button" className="ttChipAction" padding="6px 8px" minHeight="32px"
   background="var(--tt-accent, hotpink)" color="var(--tt-accent-contrast, white)" borderRadius="6px" whiteSpace="nowrap"
   _focusVisible={{ outline: '2px solid var(--tt-accent, hotpink)', outlineOffset: '2px' }} data-testid={`add-child-${active.id}`}
   onClick={event => { event.preventDefault(); event.stopPropagation(); chrome.onInsert(active.id, active.children?.length || 0, event.currentTarget); }}>+ Add a block</Box>}
  {active.type !== 'native' && chrome.onContextMenu && <Box as="button" type="button" className="ttChipAction" padding="6px" minHeight="32px"
   aria-label="Wrap this block" title="Wrap with a block (row / column / grid)" data-testid={`wrap-block-${active.id}`}
   onClick={event => { event.stopPropagation(); select(active.id, event); const rect = builderRect(event.currentTarget); chrome.onContextMenu?.(active.id, rect.left, rect.bottom + 6, true); }}>⊞</Box>}
  {active.type !== 'native' && chrome.onContextMenu && <Box as="button" type="button" className="ttChipAction" padding="6px" minHeight="32px"
   aria-label="Block menu" data-testid={`menu-block-${active.id}`} onClick={event => { event.stopPropagation(); select(active.id, event); const rect = builderRect(event.currentTarget); chrome.onContextMenu?.(active.id, rect.left, rect.bottom + 6); }}>⋯</Box>}
 </Flex>, overlayHost?.current || element.ownerDocument.body);
};

// While editing, page blocks that read `shell` see the same example (or, with
// "Show my data" on, remembered) Thing page, profile and Things page as a Component's
// template does, in place of the empty defaults outside those pages.
const CanvasShellScope = ({ blocks, children }: { blocks: unknown; children: React.ReactNode }) => {
 const inherited = React.useContext(ComponentDataScope);
 const outer = inherited.shell as ShellScope | undefined;
 const uses = React.useMemo(() => templateUsesShell(blocks), [blocks]);
 const live = useShellScope(uses && !outer);
 const shell = useCanvasShellScope(outer || live, uses, useCurrentUser()?.id);
 return uses && shell !== outer ? <ComponentDataScope.Provider value={{ ...inherited, shell }}>{children}</ComponentDataScope.Provider> : <>{children}</>;
};

export const WebpageBlocksRenderer = (props: WebpageBlocksRendererProps) => {
 const held = useContentExecutionHeld();
 const outerEditing = React.useContext(BuilderEditing);
 const elements = React.useMemo(() => new Map<string, HTMLElement>(), []);
 const register = React.useCallback((id: string, element: HTMLElement | null) => {
  if (element) elements.set(id, element);
  return () => { if (elements.get(id) === element) elements.delete(id); };
 }, [elements]);
 // Edit outlines blocks from outside the page, so hovering or selecting there
 // must not redraw it: what the blocks get stays the same object.
 const { chrome } = props;
 const edit = chrome?.seamlessMode === 'edit';
 const drawnChrome = React.useMemo<BuilderChrome | null | undefined>(() => (edit ? { ...chrome!, hoverId: null, selectedId: null, shown: null } : chrome),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- in Edit only its callbacks count
  edit ? [chrome!.fillScreen, chrome!.onHover, chrome!.onSelect, chrome!.onInsert, chrome!.onMove, chrome!.onUpdate, chrome!.onContextMenu, chrome!.onDropFiles, chrome!.onMediaToBlock] : [chrome, null, null, null, null, null, null, null, null]);
 const list = useKept({ ...props, chrome: drawnChrome });
 const content = React.useMemo(() => <BlockList {...list} interactive={!!list.interactive && !held} renderNative={held ? undefined : list.renderNative} containerId={null} />, [list, held]);
 const drawn = props.bare ? content : <Flex flexDirection="column" width="100%" rowGap={4}>{content}</Flex>;
 const editing = outerEditing || (!!props.chrome && props.chrome.seamlessMode !== 'view');
 return <BlockChromeElements.Provider value={register}>
  {/* Always mounted, so switching Edit and View does not remount the page. */}
  <ShownBlocks.Provider value={(edit && chrome?.shown) || NOTHING_SHOWN}><BuilderEditing.Provider value={editing}>{editing ? <CanvasShellScope blocks={props.blocks}>{drawn}</CanvasShellScope> : drawn}</BuilderEditing.Provider></ShownBlocks.Provider>
  {props.chrome && !props.chrome.interacting && <BlockChromeOverlay blocks={props.blocks} chrome={props.chrome} elements={elements} componentsByRef={props.componentsByRef} />}
 </BlockChromeElements.Provider>;
};
