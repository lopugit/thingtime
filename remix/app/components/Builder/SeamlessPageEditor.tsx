import { setItemMakingRoom } from '~/hooks/localCache';
import { initialPageAudience } from './seamlessMode';
import React from 'react';
import {
	Box,
	Button,
	Flex,
	Input,
	Select,
	Text,
	Popover,
	PopoverTrigger,
	PopoverContent,
	PopoverBody,
	PopoverCloseButton,
	Portal,
	Menu,
	MenuButton,
	MenuList,
	MenuItem,
	MenuDivider,
	MenuOptionGroup,
	MenuItemOption,
	VisuallyHidden
} from '@chakra-ui/react';
import { Link, useNavigate } from 'react-router';
import { createPortal, flushSync } from 'react-dom';

import { escapeDialogBesideBuilder } from '../Kinds/domEffects';
import { useLopu } from '../Lopu/useLopu';
import { drawerWidthCss, useDrawer, useDrawerLiveWidth, useIsMobileViewport, DRAWER_POPUP_Z, LOPU_WINDOW_Z } from '../Nav/Drawer/useDrawer';
import { defaultsFromArgs, sanitizeArgSpecs } from '../ComponentsLibrary/componentTemplate';
import { BuilderDrawer, useBuilderDrawerWidth } from './BuilderDrawer';
import { BuilderThingMenu } from './BuilderThingMenu';
import type { BuilderChrome } from './WebpageBlocksRenderer';
import { useBuilderChrome } from './useBuilderChrome';
import { findBlock, updateBlock, type WebpageBlock } from './webpageBlocks';
import type { UseWebpageDraft } from './useWebpage';
import { componentTextOverrides } from './componentTextOverrides';
import { builderPoint } from './builderCoordinates';
import { VIEWPORT_PRESETS, boundViewportDimension, type BuilderViewportSize } from './BuilderViewport';
import { matchingTextArg, type SeamlessMode } from './seamlessMode';
import { blockChromePath } from './blockChromePath';
import { drawsOwnElement, undrawnPath } from './liveSelection';
import { guardLiveCanvas } from './liveCanvasGuard';
import { useStableWebpageRuntime } from './webpageRuntime';
import { openThingHistory } from '~/components/Timeline/TimelineHost';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { canEditComponent, editableText, elementTrail, isRepeated, nodeAt, nodeKind, nodeLabel, updateNodeAt, withNodeText, type ComponentElementSelection } from './componentElements';
import { ComponentElementChrome, drawnCopies, pickTemplateElement, type SelectionLevel } from './ComponentElementChrome';

const EDITOR_MODES = ['builder', 'edit', 'layout', 'view'] as const;
const PAGE_POPUP_MODIFIERS = [{ name: 'preventOverflow', options: { altAxis: true, tether: false, padding: 12 } }];
const modeLabel = (mode: SeamlessMode) => mode[0].toUpperCase() + mode.slice(1);
const SELECTION_LEVEL_KEY = 'tt-builder-selection-level';
const readSelectionLevel = (): SelectionLevel => {
	try {
		return window.localStorage.getItem(SELECTION_LEVEL_KEY) === 'elements' ? 'elements' : 'components';
	} catch {
		return 'components';
	}
};

// Outlines come from a style sheet, so every drawn copy of a block has one and
// pointing at a row redraws nothing. A block without an element of its own is
// outlined by ComponentElementChrome; a text run, by the block it is in.
const liveOutlineCss = (hoverId: string | null, selectedPath: WebpageBlock[]): string => {
	const rule = (id: string, outline: string) => `[data-testid="seamless-page"] [data-block-id="${CSS.escape(id)}"] { outline: ${outline} !important; outline-offset: -1px !important; }`;
	const target = selectedPath[selectedPath.length - 1];
	const selected = target && (target.children?.length || drawsOwnElement(target)) ? target : [...selectedPath].reverse().find(drawsOwnElement);
	return [
		// A box without a size is drawn while it is selected; otherwise the page looks as it does in View.
		target ? `[data-testid="seamless-page"] [data-tt-empty-box][data-block-id="${CSS.escape(target.id)}"] { min-width: 44px !important; min-height: 44px !important; outline-style: dashed !important; }` : '',
		// Where the browser puts a modal dialog, below the Builder's own controls (openDialog).
		':where(dialog[data-tt-beside-builder]) { position: fixed; inset: 0; margin: auto; height: fit-content; z-index: 1000; }',
		hoverId && hoverId !== target?.id ? rule(hoverId, '1px dashed var(--tt-accent, hotpink)') : '',
		selected && drawsOwnElement(selected) ? rule(selected.id, '2px solid var(--tt-accent, hotpink)') : ''
	].join('\n');
};

const HELP = {
	edit: 'The page shows its live data. Click a block to select it; in a list, every row shares the one you select. Click selected text to edit it, or use + to add blocks. To use the page, for example to open another view, hold Alt (Option) while you click or choose Interact. Nothing you do there is saved, and Actions run only in View. Save publishes your changes.',
	view: 'Use the live page. Forms, links and actions work normally; the inspector stays available.',
	builder: 'Build with sample arguments and no page data runtime. Switch to View to use live data.',
	layout: 'Select blocks, drag their handles, or use + to insert. Page actions pause while arranging.'
};

/**
 * Two sides of one choice in the bar. The bar is centered, so a part that goes
 * would move Deploy under a still pointer: it stays, off, and says why.
 */
function BarSwitch({ label, testId, editing, off, options }: {
	label: string; testId: string; editing: boolean; off: string;
	options: { name: string; title: string; chosen: boolean; choose: () => void }[];
}) {
	const reason = React.useId();
	return (
		<Flex role="group" aria-label={label} gap="3px" data-testid={testId} className={editing ? undefined : 'ttBuilderEditOnly'}>
			{options.map(({ name, title, chosen, choose }) => (
				<Button key={name} size="sm" aria-pressed={chosen} variant={chosen && !off ? 'solid' : 'ghost'} title={off || title}
					isDisabled={!!off} aria-disabled={!!off || undefined} aria-describedby={off ? reason : undefined}
					_disabled={{ opacity: 1, color: 'var(--tt-muted, #777)', cursor: 'not-allowed' }} onClick={choose}>
					{name}
				</Button>
			))}
			{off ? <VisuallyHidden id={reason}>{off}</VisuallyHidden> : null}
		</Flex>
	);
}

// Loaded only when an owner opens the editor. All editing modes share the same
// renderer under /p/'s runtime, preserving form state and source subscriptions.
export default function SeamlessPageEditor({
	draft,
	mode,
	onMode,
	surface,
	surfaceDocument,
	onChrome,
	viewport,
	onViewport,
	fillScreen,
	onFillScreen
}: {
	draft: UseWebpageDraft;
	viewport: BuilderViewportSize;
	onViewport: (size: BuilderViewportSize) => void;
	surface: React.RefObject<HTMLDivElement | null>;
	surfaceDocument: Document | null;
	onChrome: (chrome: BuilderChrome | null) => void;
	mode: SeamlessMode;
	onMode: (mode: SeamlessMode) => void;
	// the page's "Fill the screen" setting; a host without it keeps the saved value
	fillScreen?: boolean;
	onFillScreen?: (next: boolean) => void;
}) {
	const drawerWidth = useBuilderDrawerWidth();
	const [drawerOpen, setDrawerOpen] = React.useState(() => window.innerWidth >= 768);
	const inspectBlock = React.useCallback(() => setDrawerOpen(true), []);
	const builder = useBuilderChrome(draft, { enabled: mode !== 'view' && !draft.branch?.locked, onInspect: inspectBlock });
	const chromeRef = React.useRef(builder.chrome);
	chromeRef.current = builder.chrome;
	// The element selected inside a component block, and whether clicks pick
	// whole components first or elements straight away.
	const [element, setElement] = React.useState<ComponentElementSelection | null>(null);
	const [selectionLevel, setSelectionLevelState] = React.useState<SelectionLevel>(readSelectionLevel);
	const setSelectionLevel = (level: SelectionLevel) => {
		setSelectionLevelState(level);
		try {
			setItemMakingRoom(window.localStorage, SELECTION_LEVEL_KEY, level);
		} catch {
			// private browsing keeps the choice for this visit
		}
	};
	const elementRef = React.useRef(element);
	elementRef.current = element;
	const levelRef = React.useRef(selectionLevel);
	levelRef.current = selectionLevel;
	const user = useCurrentUser();
	const userRef = React.useRef(user);
	userRef.current = user;
	// An element belongs to its selected component block.
	if (element && builder.selectedId !== element.blockId) setElement(null);
	// Whether clicks in Edit select blocks or use the page.
	const [interact, setInteract] = React.useState(false);
	const { edit } = useStableWebpageRuntime();
	React.useLayoutEffect(() => {
		if (!edit) return;
		const { interacting } = edit;
		interacting.current = mode === 'edit' && interact;
		return () => { interacting.current = false; };
	}, [edit, mode, interact]);
	// Blocks that Edit draws for now although the live page hides them. Chosen
	// in the Blocks list or the block path, never saved, gone with the selection.
	const [shown, setShown] = React.useState<ReadonlySet<string> | null>(null);
	if (shown && (mode !== 'edit' || !builder.selectedId)) setShown(null);
	const modeRef = React.useRef(mode);
	modeRef.current = mode;
	const reveal = React.useCallback((id: string) => {
		if (modeRef.current !== 'edit' || !surface.current) return;
		const hiding = undrawnPath(surface.current, blockChromePath(current.current.draft.blocks, id));
		if (hiding) setShown((before) => (before && [...hiding].every((entry) => before.has(entry)) ? before : hiding));
	}, [surface]);
	// A list in a branch that was just drawn may turn out to have no rows.
	React.useEffect(() => {
		const id = builder.selectedId;
		if (!shown || !id) return;
		const timer = window.setTimeout(() => reveal(id), 800);
		return () => window.clearTimeout(timer);
	}, [shown, builder.selectedId, reveal]);
	const callbacks = React.useMemo(
		() => ({
			onHover: (...args) => chromeRef.current.onHover(...args),
			onSelect: (id, ...args) => {
				chromeRef.current.onSelect(id, ...args);
				reveal(id);
			},
			onInsert: (...args) => chromeRef.current.onInsert(...args),
			onMove: (...args) => chromeRef.current.onMove(...args),
			onUpdate: (...args) => chromeRef.current.onUpdate?.(...args),
			onContextMenu: (...args) => chromeRef.current.onContextMenu?.(...args),
			onDropFiles: (...args) => chromeRef.current.onDropFiles?.(...args),
			onMediaToBlock: (...args) => chromeRef.current.onMediaToBlock?.(...args)
		}) satisfies Partial<BuilderChrome>,
		[reveal]
	);
	const { hoverId, selectedId } = builder.chrome;
	const chrome = React.useMemo<BuilderChrome>(
		() => ({ ...callbacks, seamlessMode: mode, hoverId, selectedId, surface: surface.current, shown, fillScreen, interacting: mode === 'edit' && interact }),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- surfaceDocument changes with surface.current
		[callbacks, mode, hoverId, selectedId, surfaceDocument, shown, fillScreen, interact]
	);
	const [pageName, setPageName] = React.useState(draft.resolved?.page?.crystal?.name || 'Untitled page');
	const [acl, setAcl] = React.useState<string[]>(() => initialPageAudience(draft.resolved?.source, draft.resolved?.page?.acl));
	const [preset, setPreset] = React.useState('full');
	const [running, setRunning] = React.useState(false);
	const [historyError, setHistoryError] = React.useState('');
 const displayedName = draft.branch ? draft.resolved?.page?.crystal.name || '' : pageName;
 const displayedAcl = draft.branch ? draft.resolved?.page?.acl || ['tt:user'] : acl;
 const changeName = (name: string) => draft.branch ? draft.branch.updateMetadata({ name }) : setPageName(name);
 const changeAcl = (acl: string[]) => draft.branch ? draft.branch.updateMetadata({ acl }) : setAcl(acl);
	const saving = !!draft.history?.saving && !draft.history.error && !(historyError && historyError !== draft.branch?.notice);
	const [openControl, setOpenControl] = React.useState<'mode' | 'viewport' | null>(null);
	React.useLayoutEffect(() => {
		onChrome(chrome);
	}, [chrome, onChrome]);
	React.useLayoutEffect(() => () => onChrome(null), [onChrome]);
	const current = React.useRef({ draft, chrome });
	current.current = { draft, chrome };
	const toolbar = React.useRef<HTMLDivElement>(null);
	const controlsLayer = React.useRef<HTMLDivElement>(null);
	// Use the same containing viewport as navigation. Lopu resizes this host
	// for every split direction, including top/bottom; body portals escape it.
	const pageHost = document.getElementById('lopuPageViewport') || document.body;
	const drawer = useDrawer();
	const { width: navDrawerWidth, resizing: navDrawerResizing } = useDrawerLiveWidth();
	const mobileViewport = useIsMobileViewport();
	const navInset = drawer.open && !mobileViewport ? drawerWidthCss(navDrawerWidth) : '0px';
	React.useLayoutEffect(() => {
		const node = toolbar.current;
		if (!node) return;
		const root = document.documentElement;
		const previous = root.style.getPropertyValue('--tt-builder-toolbar-clearance');
		const observer = new ResizeObserver(() =>
			root.style.setProperty('--tt-builder-toolbar-clearance', `${Math.ceil(node.getBoundingClientRect().height) + 40}px`)
		);
		observer.observe(node);
		return () => {
			observer.disconnect();
			if (previous) root.style.setProperty('--tt-builder-toolbar-clearance', previous);
			else root.style.removeProperty('--tt-builder-toolbar-clearance');
		};
	}, [pageHost]);
	const finishEdit = React.useRef<(() => void) | null>(null);
	// The page element whose text is being typed over.
	const typing = React.useRef<HTMLElement | null>(null);
	const [inlineEditing, setInlineEditing] = React.useState(false);
	const lopu = useLopu();
	const notify = React.useRef(lopu);
	notify.current = lopu;
	const interactRef = React.useRef(interact);
	interactRef.current = interact;
	const navigate = useNavigate();

	const selectedPath = React.useMemo(() => (mode === 'edit' ? blockChromePath(draft.blocks, selectedId) : []), [mode, draft.blocks, selectedId]);

	// The component and template behind the selected element.
	const elementBlock = element ? findBlock(draft.blocks, element.blockId) : null;
	const elementComponent = elementBlock?.type === 'component' ? draft.componentsByRef[elementBlock.component || ''] : null;
	const elementRender = elementComponent?.crystal?.render;
	const elementChip = element && elementComponent
		? `${nodeKind(element.path) === 'subcomponent' ? 'Subcomponent' : nodeKind(element.path) === 'root' ? 'Component root' : 'Element'} · ${nodeLabel(nodeAt(elementRender, element.path))}${isRepeated(element.path) ? ' · each item' : ''}`
		: '';
	// Escape steps out: element → its parent element → the component → nothing.
	React.useEffect(() => {
		const page = surface.current;
		if (!page || mode !== 'edit' || !element) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || (event.target as HTMLElement | null)?.isContentEditable) return;
			const target = event.target as HTMLElement | null;
			if (target?.closest?.('input, textarea, select, [role="dialog"], [role="menu"]')) return;
			event.preventDefault();
			event.stopPropagation();
			// Esc walks visible elements only, so the outline always follows.
			const above = elementTrail(elementRender, element.path).filter((path) => path !== element.path);
			const parent = above[above.length - 1] ?? null;
			setElement(parent ? { ...element, path: parent, index: 0 } : null);
		};
		const owner = page.ownerDocument;
		owner.addEventListener('keydown', onKey, true);
		return () => owner.removeEventListener('keydown', onKey, true);
	}, [mode, element, elementRender, surface]);

	// Escape clears the selection first (useBuilderChrome), then closes a dialog of the page.
	React.useEffect(() => {
		const page = surface.current;
		if (!page || mode !== 'edit' || selectedId) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape' && !event.defaultPrevented && !typing.current && escapeDialogBesideBuilder(page)) event.preventDefault();
		};
		const views = new Set([window, page.ownerDocument.defaultView!]);
		for (const view of views) view.addEventListener('keydown', onKey);
		return () => { for (const view of views) view.removeEventListener('keydown', onKey); };
	}, [mode, selectedId, surface, surfaceDocument]);

	React.useEffect(() => {
		const page = surface.current;
		if (!page || mode !== 'edit') return;
		const onClick = (event: MouseEvent) => {
			const owner = page.ownerDocument;
			const view = owner.defaultView!;
			const target = event.target && (event.target as Node).nodeType === 1 ? (event.target as HTMLElement) : null;
			if (!target) return;
			finishEdit.current?.();
			// A menu of the controls closes on a click in the page.
			setOpenControl(null);
			const frame = target.closest<HTMLElement>('[data-block-id]');
			const id = frame?.dataset.blockId;
			if (!frame || !id) return;
			const { draft: latest, chrome: controls } = current.current;
			if (latest.branch?.locked) return;
			const block = findBlock(latest.blocks, id);
			if (!block) return;
			let editTarget = target;
			// The authored text, when what is drawn came from its {tokens}.
			let authored: string | null = null;
			let commit: ((value: string) => void) | null = null;
			const blockEdit = (patch: (value: string) => Partial<WebpageBlock>) => (value: string) => {
				const active = current.current.draft;
				active.setBlocks(updateBlock(active.blocks, id, patch(value)));
			};
			if (block.type === 'component') {
				// First click selects the component; a click inside the selected
				// component (or any click at the Elements level) picks the element
				// under the pointer; a click on the selected element edits its text.
				const picked = pickTemplateElement(target, levelRef.current, controls.selectedId);
				controls.onSelect(id, frame);
				if (!picked) {
					setElement(null);
					return;
				}
				const previous = elementRef.current;
				const again = previous?.blockId === id && previous.path === picked.path;
				const index = drawnCopies(page, id, picked.path).indexOf(picked.node);
				setElement({ blockId: id, path: picked.path, index: Math.max(0, index) });
				if (!again) return;
				const component = latest.componentsByRef[block.component || ''];
				const text = editableText(nodeAt(component?.crystal?.render, picked.path));
				if (component && text !== null && latest.editComponentRender && canEditComponent(component, userRef.current?.id) && picked.node.textContent === text) {
					editTarget = picked.node;
					commit = (value) => {
						const active = current.current.draft;
						const latestComponent = active.componentsByRef[block.component || ''];
						if (latestComponent) active.editComponentRender?.(latestComponent.id, updateNodeAt(latestComponent.crystal?.render, picked.path, (node) => withNodeText(node, value)));
					};
				} else {
					// Wording on a component this page cannot change stays per page:
					// a label override or a matching text arg on this block.
					const specs = sanitizeArgSpecs(component?.crystal?.args);
					const values = { ...defaultsFromArgs(specs), ...component?.crystal?.savedArgs, ...block.args };
					const original = target.textContent || '';
					const labelKey = target.getAttribute('data-tt-label-key');
					const literal = componentTextOverrides(component?.crystal?.render, block.args).labels.find(
						(label) => label.key === labelKey && label.text === original
					);
					const arg = literal?.key || matchingTextArg(specs, values, original);
					if (arg) commit = blockEdit((value) => ({ args: { ...findBlock(current.current.draft.blocks, id)?.args, [arg]: value } }));
				}
			} else {
				const again = controls.selectedId === id;
				controls.onSelect(id, frame);
				setElement(null);
				const original = target.textContent || '';
				// Typing changes the block, so every row that draws it, never the
				// data of the row that was clicked: {tokens} show while typing.
				const literal = block.text && block.value === undefined && !block.format && !block.children?.length ? block.text : null;
				if (literal && (block.type === 'element' ? again && target === frame : block.type === 'text' && !block.html && target !== frame) && (original === literal || literal.includes('{'))) {
					if (original !== literal) authored = literal;
					commit = blockEdit((value) => ({ text: value }));
				}
				else if ((block.type === 'text' || block.type === 'html') && block.html) {
					const document = new DOMParser().parseFromString(block.html, 'text/html');
					const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
					const matches: Node[] = [];
					while (walker.nextNode()) if (walker.currentNode.textContent === original) matches.push(walker.currentNode);
					if (matches.length === 1)
						commit = blockEdit((value) => {
							matches[0].textContent = value;
							return { html: document.body.innerHTML };
						});
				}
			}
			if (!commit) return;
			const commitEdit = commit;
			((target: HTMLElement) => {
			// Keep native controls and data-bound values intact. Editable text
			// must map unambiguously to authored text or a declared string arg.
			if (target.closest('input, textarea, select, video, audio') || target.children.length) return;
			if (!(target.textContent || '').trim()) return;
			const originalNodes = Array.from(target.childNodes, (node) => ({ node, value: node.nodeValue }));
			if (authored !== null) target.textContent = authored;
			const original = target.textContent || '';
			const previousEditable = target.getAttribute('contenteditable');
			const previousLabel = target.getAttribute('aria-label');
			const previousOutline = target.style.outline;
			setInlineEditing(true);
			typing.current = target;
			target.contentEditable = 'plaintext-only';
			target.setAttribute('aria-label', 'Edit text');
			target.style.outline = '1px dashed var(--tt-accent, hotpink)';
			let finished = false;
			const finish = (cancel = false) => {
				if (finished) return;
				finished = true; setInlineEditing(false); typing.current = null;
				const value = target.textContent || '';
				// Restore React's last committed DOM before asking it to apply the
				// new draft. The browser owns only the active editing interval.
				// Drawn data may have changed meanwhile, in the nodes set aside.
				if (authored === null) for (const entry of originalNodes) entry.node.nodeValue = entry.value;
				target.replaceChildren(...originalNodes.map((entry) => entry.node));
				if (previousEditable === null) target.removeAttribute('contenteditable');
				else target.setAttribute('contenteditable', previousEditable);
				if (previousLabel === null) target.removeAttribute('aria-label');
				else target.setAttribute('aria-label', previousLabel);
				target.style.outline = previousOutline;
				target.removeEventListener('blur', blur);
				target.removeEventListener('keydown', keydown);
				target.removeEventListener('paste', paste);
				finishEdit.current = null;
				if (!cancel && value !== original) commitEdit(value);
			};
			const blur = () => finish();
			const keydown = (key: KeyboardEvent) => {
				if (key.isComposing) return;
				if (key.key === ' ' && target.tagName === 'BUTTON') {
					key.preventDefault();
					key.stopPropagation();
					const selection = view.getSelection();
					if (selection?.rangeCount) {
						const range = selection.getRangeAt(0);
						range.deleteContents();
						const space = owner.createTextNode(' ');
						range.insertNode(space);
						range.setStartAfter(space);
						range.collapse(true);
						selection.removeAllRanges();
						selection.addRange(range);
					}
				}

				if (key.key === 'Escape') {
					key.preventDefault();
					key.stopPropagation();
					finish(true);
					target.blur();
				}
				if (key.key === 'Enter' && !key.shiftKey) {
					key.preventDefault();
					finish();
					target.blur();
				}
			};
			const paste = (pasteEvent: ClipboardEvent) => {
				pasteEvent.preventDefault();
				const selection = view.getSelection();
				if (!selection?.rangeCount) return;
				const range = selection.getRangeAt(0);
				if (!target.contains(range.commonAncestorContainer)) return;
				range.deleteContents();
				const text = owner.createTextNode(pasteEvent.clipboardData?.getData('text/plain') || '');
				range.insertNode(text);
				range.setStartAfter(text);
				range.collapse(true);
				selection.removeAllRanges();
				selection.addRange(range);
			};
			finishEdit.current = () => finish();
			target.addEventListener('blur', blur);
			target.addEventListener('keydown', keydown);
			target.addEventListener('paste', paste);
			target.focus();
			const selection = view.getSelection();
			const range = owner.createRange();
			range.selectNodeContents(target);
			selection?.removeAllRanges();
			selection?.addRange(range);
			})(editTarget);
		};
		const release = guardLiveCanvas(page, {
			onClick,
			interacting: () => interactRef.current,
			typing: () => typing.current,
			native: (id) => findBlock(current.current.draft.blocks, id)?.type === 'native',
			onHover: (id) => current.current.chrome.onHover(id),
			onContextMenu: (id, frame, x, y) => {
				current.current.chrome.onSelect(id, frame);
				const point = builderPoint(frame, x, y);
				current.current.chrome.onContextMenu?.(id, point.x, point.y);
			},
			onLeave: () => notify.current({ title: 'Links that leave this page open in View.', status: 'info' })
		});
		return () => {
			finishEdit.current?.();
			release();
		};
	}, [mode, surface, surfaceDocument]);

	const changeMode = (next: SeamlessMode) => {
		finishEdit.current?.();
		setInteract(false);
		onMode(next);
	};
	const run = async (standalone = false) => {
		if (running || current.current.draft.branch) return;
		flushSync(() => finishEdit.current?.());
		setRunning(true);
		const result = await current.current.draft.save({ name: pageName, acl, ...(onFillScreen ? { viewport: fillScreen ? 'app' as const : null } : {}) });
		if (!result.ok) {
			setRunning(false);
			lopu({ title: result.error || 'Save failed. Your draft is still here.', status: 'error' });
			return;
		}
		// A fresh navigation unloads all editor handlers and unsaved DOM. Visit
		// reads the persisted page with exactly the public runtime and ACLs.
		const url = new URL(window.location.href);
		url.pathname = `/${standalone ? 't' : 'p'}/${encodeURIComponent(result.id || draft.resolved!.page!.id)}`;
		url.searchParams.delete('page');
		if (standalone) url.searchParams.delete('mode');
		else url.searchParams.set('mode', 'visit');
		window.location.assign(url.href);
	};

 const saveBranch = async () => {
  if (running) return;
  flushSync(() => finishEdit.current?.()); setRunning(true); setHistoryError('');
  const result = await current.current.draft.save(); setRunning(false);
  if (!result.ok) setHistoryError(result.error || 'Your branch draft is preserved.');
 };

	const presentation = viewport?.presentation === 'container' ? 'container' : 'viewport';
	const changeViewport = (id: string, kind = presentation) => {
		finishEdit.current?.();
		setPreset(id);
		const device = VIEWPORT_PRESETS.find((item) => item.id === id);
		onViewport(
			id === 'full' && kind === 'viewport'
				? null
				: {
						width: device ? device.width : viewport?.width || 390,
						height: device ? device.height : viewport?.height || 844,
						presentation: kind as 'container' | 'viewport'
				  }
		);
	};
	const previewControls = (
		<Popover
			isOpen={openControl === 'viewport'}
			onOpen={() => setOpenControl('viewport')}
			onClose={() => setOpenControl(null)}
			placement="top"
			boundary={controlsLayer.current || undefined}
			modifiers={PAGE_POPUP_MODIFIERS}
			isLazy
		>
			<PopoverTrigger>
				<Button size="sm" variant="ghost" aria-label="Viewport controls" title="Viewport and container preview">
					{presentation === 'container' ? 'Container' : preset === 'full' ? 'Full width' : 'Viewport'}{' '}
					<Box as="span" marginLeft={2} color="var(--tt-muted, #777)">
						⌄
					</Box>
				</Button>
			</PopoverTrigger>
			<Portal containerRef={controlsLayer}>
				<PopoverContent
					zIndex={DRAWER_POPUP_Z}
					pointerEvents="auto"
					width="min(340px, calc(100cqw - 24px))"
					maxHeight="calc(100cqh - 24px)"
					overflowY="auto"
					borderRadius="16px"
					background="var(--tt-card, #fff)"
					boxShadow="var(--tt-shadow-popover, 0 8px 40px #0002)"
					border="0"
				>
					<PopoverCloseButton aria-label="Close viewport controls" />
					<PopoverBody padding={4}>
						<Text fontSize="sm" fontWeight={600} marginBottom={3}>
							Page preview
						</Text>
						<Flex
							role="group"
							aria-label="Preview presentation"
							gap={1}
							padding={1}
							background="var(--tt-surface, #f5f5f7)"
							borderRadius="10px"
							marginBottom={3}
						>
							{(['viewport', 'container'] as const).map((kind) => (
								<Button
									key={kind}
									flex={1}
									size="sm"
									variant={presentation === kind ? 'solid' : 'ghost'}
									aria-pressed={presentation === kind}
									onClick={() => changeViewport(preset, kind)}
								>
									{kind === 'viewport' ? 'Viewport' : 'Container'}
								</Button>
							))}
						</Flex>
						<Select
							aria-label="Preview size"
							value={preset}
							onChange={(event) => changeViewport(event.target.value)}
							height="38px"
							border="0"
							background="var(--tt-surface-alt, #f5f5f7)"
							borderRadius="var(--tt-radius-sm, 8px)"
							fontSize="sm"
						>
							{VIEWPORT_PRESETS.map((item) => (
								<option key={item.id} value={item.id}>
									{item.label}
								</option>
							))}
							<option value="custom">Custom dimensions</option>
						</Select>
						{preset === 'custom' && (
							<Flex gap={3} marginTop={3}>
								{(['width', 'height'] as const).map((dimension) => (
									<Box key={dimension} flex={1} minWidth={0}>
										<Text as="label" htmlFor={`preview-${dimension}`} fontSize="xs" color="var(--tt-muted, #777)">
											{dimension === 'width'
												? presentation === 'container'
													? 'Max width'
													: 'Width'
												: presentation === 'container'
												? 'Min height'
												: 'Height'}
										</Text>
										<Input
											id={`preview-${dimension}`}
											aria-label={`Preview ${dimension}`}
											type="number"
											min={240}
											max={3840}
											size="sm"
											borderRadius="8px"
											defaultValue={viewport?.[dimension] || (dimension === 'width' ? 390 : 844)}
											onBlur={(event) => {
												const value = boundViewportDimension(Number(event.target.value), dimension === 'width' ? 390 : 844);
												event.target.value = String(value);
												onViewport({ width: viewport?.width || 390, height: viewport?.height || 844, presentation, [dimension]: value });
											}}
										/>
									</Box>
								))}
							</Flex>
						)}
						<Text fontSize="xs" color="var(--tt-muted, #777)" marginTop={3}>
							{presentation === 'container'
								? 'A centered container that grows with your content. Height is a minimum; media queries use the browser window.'
								: 'Device sizes preview real media queries. Full width uses the live page.'}
						</Text>
					</PopoverBody>
				</PopoverContent>
			</Portal>
		</Popover>
	);

	return (
		<>
			<style>{`
        [class~="tt.devKit"] { display: none !important; }
        .lopuLauncher { top: auto !important; bottom: calc(var(--tt-builder-toolbar-clearance, 160px) + env(safe-area-inset-bottom, 0px)) !important; }
        html[data-lopu-sheet="open"] [data-testid="builder-controls-layer"] { visibility: hidden; }
        html[data-lopu-docked] #lopuPageViewport:not([data-lopu-split]) [data-testid="builder-controls-layer"] { z-index: ${LOPU_WINDOW_Z - 1}; }
        .ttBuilderCompactModes { display: none; }
        @container builder-controls (max-width: 940px) {
          .ttBuilderWideModes { display: none; }
          .ttBuilderCompactModes { display: inline-flex; }
          .ttBuilderControlsDivider { display: none; }
          /* Visit and Deploy are in the mode menu here, so the rows of Edit may go. */
          .ttBuilderEditOnly { display: none; }
        }
        @container builder-controls (max-width: 560px) {
          .ttBuilderPageLinks { flex-basis: 100%; }
          [data-testid="builder-mode-toolbar"] button,
          [data-testid="builder-mode-toolbar"] a { padding-inline: 10px; font-size: 13px; }
        }
        [data-testid="builder-controls-layer"] button,
        [data-testid="builder-controls-layer"] a { white-space: nowrap; }
        /* An app page is laid out beside the Inspector when a phone's width is left for it. */
        ${drawerOpen ? `@media (min-width: ${drawerWidth + 360}px) { .ttAppCanvas { padding-right: ${drawerWidth}px; } }` : ''}
        #lopuPageViewport .ttBuilderDrawer { max-width: calc(100% - 24px); }
      `}</style>

			{createPortal(
				<>
					{running && <Box position="fixed" inset={0} zIndex={10200} cursor="wait" aria-label="Saving page" />}
					<Box
						ref={controlsLayer}
						data-testid="builder-controls-layer"
						position="fixed"
						top={0}
						bottom={0}
						left={drawer.direction === 'left' ? navInset : 0}
						right={drawer.direction === 'right' ? navInset : 0}
						transition={drawer.loading || navDrawerResizing ? 'none' : 'left 0.28s ease-out, right 0.28s ease-out'}
						pointerEvents="none"
						zIndex={openControl ? DRAWER_POPUP_Z : 10100}
						sx={{ containerType: 'size', containerName: 'builder-controls' }}
					>
						<Flex
							ref={toolbar}
							data-testid="builder-mode-toolbar"
							role="toolbar"
							aria-label="Page controls"
							position="absolute"
							pointerEvents="auto"
							bottom="max(12px, env(safe-area-inset-bottom))"
							left="50%"
							transform="translateX(-50%)"
							width="max-content"
							maxWidth="calc(100% - 24px)"
							padding="8px"
							gap="3px"
							background="var(--tt-card, #fff)"
							border="0"
							borderRadius="20px"
							boxShadow="var(--tt-shadow-popover, 0 4px 24px #0002)"
							flexWrap="wrap"
							justifyContent="center"
						>
							<Flex className="ttBuilderPageLinks" alignItems="center" justifyContent="center" flexWrap="wrap" maxWidth="100%" gap={1}>
                                {draft.resolved?.page?.id ? <Button size="sm" variant="ghost" onClick={() => openThingHistory(draft.resolved!.page!.id)}>History</Button> : null}
                                {draft.history?.recoverable.length ? <Popover placement="top" isLazy><PopoverTrigger><Button size="sm" variant="outline">Drafts ({draft.history.recoverable.length})</Button></PopoverTrigger><Portal containerRef={controlsLayer}><PopoverContent pointerEvents="auto" maxW="calc(100vw - 32px)" zIndex={DRAWER_POPUP_Z}><PopoverCloseButton /><PopoverBody pt={8} maxH="min(400px, 65dvh)" overflow="auto"><Text fontWeight="600" mb={2}>Unsaved drafts on this device</Text>{draft.history.recoverable.map(event => <Box key={event.id} mb={3}><Text fontSize="xs" mb={1}>{new Date(event.occurredAt).toLocaleString()}</Text><Flex gap={2}><Button size="xs" onClick={() => { setHistoryError(''); void draft.history!.recover(event).catch(error => setHistoryError(error.message)); }}>Recover draft</Button><Button size="xs" variant="ghost" onClick={() => void draft.history!.dismiss(event).catch(error => setHistoryError(error.message))}>Dismiss</Button></Flex></Box>)}</PopoverBody></PopoverContent></Portal></Popover> : null}
                                {draft.resolved?.page?.id ? <BuilderThingMenu id={draft.resolved.page.id}
                                disabledReason={draft.branch ? 'This editor saves to a branch. Use History to review or merge it before changing published settings.' : draft.dirty || !!onFillScreen && fillScreen !== (draft.resolved.page.crystal?.viewport === 'app') || pageName !== draft.resolved.page.crystal?.name || JSON.stringify(acl) !== JSON.stringify(draft.resolved.page.acl) ? 'Save your page before changing settings or transferring its saved content.' : undefined}
                                onChanged={draft.refresh} onMetadataChanged={thing => { setPageName(thing.crystal?.name || 'Untitled page'); setAcl(thing.acl); }} /> : null}
								<Button as={Link} to="/builder" size="sm" variant="ghost">
									← My pages
								</Button>
							</Flex>
							{draft.history?.error || (historyError && historyError !== draft.branch?.notice) ? <Text role="alert" flexBasis="100%" fontSize="xs" color="red.600" px={2} whiteSpace="normal" maxW="600px">{draft.history?.error || historyError}</Text> : null}
                            {draft.branch ? <Flex gap={2} align="center" wrap="wrap" maxW="100%"><Text fontSize="sm" fontWeight="600" overflowWrap="anywhere">{draft.branch.name}</Text><Button size="sm" onMouseDown={event => event.preventDefault()} onClick={() => draft.branch?.locked ? openThingHistory(draft.resolved!.page!.id) : void saveBranch()} isLoading={running} isDisabled={!draft.branch.locked && !draft.dirty && !inlineEditing}>{draft.branch.locked ? 'Review in History' : 'Save to branch'}</Button>{draft.branch.notice ? <Text role="status" fontSize="xs" maxW="360px" whiteSpace="normal">{draft.branch.notice}</Text> : null}</Flex> : null}
							{previewControls}
							<Box
								className="ttBuilderControlsDivider"
								alignSelf="center"
								width="1px"
								height="24px"
								background="var(--tt-border, #ddd)"
								marginX={1}
								display={['none', 'block']}
							/>
							<Flex className="ttBuilderWideModes" gap="3px">
								{EDITOR_MODES.map((item) => (
									<Button
										key={item}
										size="sm"
										aria-pressed={mode === item}
										variant={mode === item ? 'solid' : 'ghost'}
										onClick={() => changeMode(item)}
									>
										{modeLabel(item)}
									</Button>
								))}
								{!draft.branch ? <><Button size="sm" variant="ghost" onClick={() => run()} isLoading={running} title="Save any changes and open the page without builder UI">
									Visit ↗
								</Button>
								<Button size="sm" variant="ghost" onClick={() => run(true)} isDisabled={running} title="Save any changes and open without Thingtime navigation">
									Deploy ↗
								</Button></> : null}
							</Flex>
							<Menu
								isOpen={openControl === 'mode'}
								onOpen={() => setOpenControl('mode')}
								onClose={() => setOpenControl(null)}
								placement="top"
								boundary={controlsLayer.current || undefined}
								modifiers={PAGE_POPUP_MODIFIERS}
								isLazy
							>
								<MenuButton as={Button} className="ttBuilderCompactModes" size="sm" isLoading={running} aria-label={`Page mode: ${modeLabel(mode)}`}>
									{modeLabel(mode)}{' '}
									<Box as="span" marginLeft={2} aria-hidden>
										⌃
									</Box>
								</MenuButton>
								<Portal containerRef={controlsLayer}>
									<MenuList
										zIndex={DRAWER_POPUP_Z}
										pointerEvents="auto"
										minWidth="0"
										width="min(220px, calc(100cqw - 24px))"
										maxHeight="calc(100cqh - 24px)"
										overflowY="auto"
										borderRadius="14px"
									>
										<MenuOptionGroup value={mode} type="radio" title="Page mode">
											{EDITOR_MODES.map((item) => (
												<MenuItemOption key={item} value={item} onClick={() => changeMode(item)}>
													{modeLabel(item)}
												</MenuItemOption>
											))}
										</MenuOptionGroup>
										{!draft.branch ? <><MenuDivider />
										<MenuItem onClick={() => run()} isDisabled={running}>
											Visit ↗
										</MenuItem>
										<MenuItem onClick={() => run(true)} isDisabled={running}>
											Deploy ↗
										</MenuItem></> : null}
									</MenuList>
								</Portal>
							</Menu>
							<BarSwitch label="Clicks in the page" testId="builder-interaction" editing={mode === 'edit'} off={mode === 'edit' ? '' : 'Works in Edit.'}
								options={([false, true] as const).map((uses) => ({
									name: uses ? 'Interact' : 'Select',
									title: uses ? 'Clicks and typing use the live page. Nothing is saved, and Actions run only in View.' : 'Clicks select blocks. Hold Alt (Option) to use the page for one click.',
									chosen: interact === uses,
									choose: () => { finishEdit.current?.(); setInteract(uses); }
								}))} />
							<BarSwitch label="Clicks select" testId="builder-selection-level" editing={mode === 'edit'} off={mode !== 'edit' ? 'Works in Edit.' : interact ? 'Works with Select.' : ''}
								options={(['components', 'elements'] as const).map((level) => ({
									name: level === 'components' ? 'Components' : 'Elements',
									title: level === 'components' ? 'Click selects a whole component. Click inside the selected component to pick an element.' : 'Click selects the element under the pointer, inside any component.',
									chosen: selectionLevel === level,
									choose: () => setSelectionLevel(level)
								}))} />
							<Button size="sm" variant="outline" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(!drawerOpen)}>
								Inspector
							</Button>
							{/* What comes and goes floats above the bar, so it moves nothing in it. */}
							{saving || (mode === 'edit' && shown) ? (
								<Flex position="absolute" bottom="calc(100% + 4px)" left="50%" transform="translateX(-50%)" alignItems="center" background="var(--tt-card, #fff)" borderRadius="12px" boxShadow="var(--tt-shadow-popover, 0 4px 24px #0002)">
									{saving ? <Text role="status" fontSize="xs" color="var(--tt-muted, #777)" px={2} py={1} whiteSpace="nowrap">Saving draft…</Text> : null}
									{mode === 'edit' && shown ? (
										<Button size="sm" variant="ghost" data-testid="builder-back-to-live" title="The selected block is hidden on the live page. It is shown here until you go back." onClick={() => { setShown(null); builder.deselect(); }}>
											Back to live
										</Button>
									) : null}
								</Flex>
							) : null}
						</Flex>
					</Box>
					{drawerOpen && (
						<BuilderDrawer
							hideTransfer={mode === 'view' || !!draft.branch}
							onSaved={(id) => {
								if (id !== draft.resolved?.page?.id) navigate(`/builder?page=${encodeURIComponent(id)}`);
							}}
							title="Seamless builder"
							draft={draft}
							anyDirty={draft.branch ? draft.dirty || inlineEditing : undefined}
							onSaveAll={draft.branch ? async () => { flushSync(() => finishEdit.current?.()); return current.current.draft.save(); } : undefined}
							selectedId={builder.selectedId}
							onDeselect={builder.deselect}
       onSelectBlock={id=>chrome.onSelect(id)}
							onClose={() => setDrawerOpen(false)}
							mode="page"
							pageName={displayedName}
							onPageName={changeName}
							audienceAcl={displayedAcl}
							onAudienceAcl={changeAcl}
							fillScreen={fillScreen}
							onFillScreen={onFillScreen}
							onUploadToBlock={builder.uploadToBlock}
							element={mode === 'edit' ? element : null}
							onElement={setElement}
							helpText={draft.branch ? 'Edit this branch and save to your account. Published content stays unchanged. Recorded component definitions are used when available; live data and actions are paused.' : HELP[mode]}
							footerSpace="var(--tt-builder-toolbar-clearance, 160px)"
						/>
					)}
					{mode !== 'view' ? builder.insertMenu : null}
				</>,
				pageHost
			)}
			<ComponentElementChrome surface={surface} enabled={mode === 'edit'} level={selectionLevel} selectedBlockId={builder.selectedId}
				element={mode === 'edit' ? element : null} label={interact ? '' : elementChip}
				selectedBlock={selectedPath.length && !drawsOwnElement(selectedPath[selectedPath.length - 1]) ? selectedPath[selectedPath.length - 1] : null} />
			{mode === 'edit' && surfaceDocument ? createPortal(<style>{liveOutlineCss(hoverId, selectedPath)}</style>, surfaceDocument.head) : null}
		</>
	);
}
