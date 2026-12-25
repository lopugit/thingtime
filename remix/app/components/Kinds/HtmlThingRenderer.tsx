import { PdfDocument, PdfPageCanvas, usePdfElementBinding } from '../Attachments/PdfDocument';
import { ACTION_BATCH_ATTRIBUTE } from '../Actions/actionBatches';
import { MODIFIER_ACTION_INPUTS } from '../Actions/localUiAction';
import LocalMediaPipeline from '../../webPlatform/LocalMediaPipeline';
import { isPngThumbnail } from '../../utils/pngThumbnail';
import { ComponentChange } from '../Builder/ComponentChange';
import { ComponentMenu } from '../Builder/ComponentMenu';
import { ComponentRichText } from '../Builder/ComponentRichText';
import { ComponentSelect } from '../Builder/ComponentSelect';
import { ComponentStyle } from '../Builder/ComponentStyle';
import { ComponentCollection } from '../Builder/ComponentCollection';
import { ComponentDragSource, ComponentDropTarget } from '../Builder/ComponentDrag';
import { Link, useInRouterContext, useLocation } from 'react-router';
import { useRunsForOwner } from '../Builder/pageDelegation';
import { useStableWebpageRuntime } from '../Builder/webpageRuntime';
import { componentPageHref, componentNavigationState } from '../Builder/componentNavigation';
import { isPlainLinkClick } from '~/utils/linkNavigation';
import { ComponentAttachments, ComponentMedia } from '../Builder/ComponentAttachments';
import { ComponentDiscussion } from '../Builder/ComponentDiscussion';
import { ComponentMap } from '../Builder/ComponentMap';
import { ComponentMapbox, type MarkerReads } from '../Builder/Maps/ComponentMapbox';
import { ComponentDialog, ComponentForm, ComponentCountdown, NativeControlsEnabled, ComponentDisplayOnly, ComponentInFlowOnly, BuilderEditing } from '../Builder/NativeComponentControls';
import { ComponentUpload } from '../Builder/ComponentUpload';
import { ComponentEffect } from '../Builder/ComponentEffect';
import { useContentExecutionHeld } from '../Builder/ContentExecutionHold';
import React from 'react';
import { HtmlTemplateField } from './HtmlTemplateField';
import { SELECT_FALLBACK_PROP, shownFieldValue } from './selectValue';
import { TEMPLATE_ROW_ATTRIBUTE } from '../Builder/componentFormFields';
import { HtmlMultipleSelect, HtmlSelectOption } from './HtmlMultipleSelect';
import { mapStyleMediaUrls } from '../Sharing/renderMediaCore';
import { useSharedMediaUrl } from '../Sharing/SharedMedia';
import {
	HTML_ALLOWED_TAGS as ALLOWED_TAGS,
	HTML_VOID_TAGS as VOID_TAGS
} from './htmlRenderPolicy';
import { deferredListOf, mapParts, markerTemplateOf, overlapTemplateOf, rowItemKeyOf, rowKeyOf, type DeferredList, type MarkerTemplate } from '../ComponentsLibrary/componentTemplate';
import { sameDrawing } from '../ComponentsLibrary/templateRows';
import { REORDER_SKIP_TAGS, TemplateReorder } from './TemplateReorder';
import { TemplateSnap } from './TemplateSnap';
import { VirtualRows } from './VirtualRows';
import { keepScroll, keptScrollKey } from './keepScroll';
import { scrollToTarget, targetId, useReveal } from './reveal';
import { ComponentCarousel } from '../Builder/ComponentCarousel';
import { AuthoredParentTag, useFeatureLimits } from '../Builder/featureLimitsContext';
import { DrawBudget } from './drawBudget';
import { PreloadingImage, type ImagePreload } from './PreloadingImage';
import { ProgressiveRows } from './ProgressiveRows';
import { HEAVY, KeepDrawing, drawn } from './KeepDrawing';
import { ComponentDataScope } from '../Builder/ComponentSelect';

import { isInFlowPosition } from '../Builder/componentStyleRules';
import { applyNoOpener, isEventHandlerProp, isSafeCssText, isSafeUrl } from './safeUrl';
import { allowsAuthoredHtmlAttribute, applyRenderMode, authoredHtmlPropValue, type HtmlRenderMode } from './htmlRenderPolicy';
import { LinkPreviewCard } from '../LinkPreview/LinkPreviewCard';
import { NO_SHELL_SLOTS, SHELL_SLOT_CONTENT_ATTRIBUTE, ShellSlotContext, shellSlotContent } from '../Shell/shellContext';



const WebPlatformSurface = React.lazy(() => import('../../webPlatform/WebPlatformSurface'));

const ServiceWorkspace = React.lazy(() => import('../Builder/ServiceWorkspace/ServiceWorkspace'));

// Native workspace controls touch persisted account data. Inert component and
// Thing previews must neither mount their data loader nor offer those controls.
// Interactive shared pages remain available to their authorized staff members.
// Live page surfaces (LiveTemplate for components, the html block view for
// authored markup) provide NativeControlsEnabled; nothing else should.
export function InteractiveWorkspace({ name, children }: { name?: string; children: React.ReactNode }) {
	const interactive = React.useContext(NativeControlsEnabled);
	if (interactive) return <>{children}</>;
	return (
		<div
			role="note"
			style={{
				display: 'grid',
				gap: 4,
				padding: '16px 18px',
				border: '1px dashed var(--tt-border, #ececef)',
				borderRadius: 'var(--tt-radius-md, 12px)',
				color: 'var(--tt-muted, #5a5a66)',
				fontSize: 14,
				lineHeight: 1.45
			}}
		>
			<strong style={{ color: 'var(--tt-ink, #16161a)' }}>🌿 {name || 'Service workspace'}</strong>
			<span>This service workspace runs on the live page. Open the page (View or Visit) to use it — previews keep it inert.</span>
		</div>
	);
}

// JSON → DOM renderer: lets people build their own html/css components as
// plain JSON things (stored in Mongo like any other thing) and render them
// live. A node is either a string (text) or:
//   { tag: 'div', props: { style: {…}, href, src, … }, children: [node, …] }
//
// Because the page is *data*, the same sanitisation gate that protects pasted
// JSON protects rendered pages: only whitelisted tags/props render, styles are
// object-form only, URLs are checked, and event handlers never pass through.

// Exported so the allowlist itself carries a regression test: every entry is a
// decision about what untrusted markup may hand the browser, and a prop added
// back by habit should fail a test rather than ship.
export { ALLOWED_PROPS } from './htmlRenderPolicy';

const sanitizeStyle = (style: unknown): React.CSSProperties | undefined => {
	if (!style || typeof style !== 'object' || Array.isArray(style)) return undefined;

	const out: Record<string, string | number> = {};
	Object.entries(style as Record<string, unknown>).forEach(([key, value]) => {
		if (typeof value !== 'string' && typeof value !== 'number') return;
		// block css escape hatches (url(javascript:…), expression(), imports)
		if (!isSafeCssText(value)) return;
		out[key] = value as string | number;
	});
	return out;
};

const sanitizeProps = (props: unknown, tag?: string): Record<string, unknown> => {
	if (!props || typeof props !== 'object' || Array.isArray(props)) return {};

	const out: Record<string, unknown> = {};
	const attributes = props as Record<string, unknown>;
	const multiple = tag === 'select' && (attributes.multiple === true ||
		(typeof attributes.multiple === 'string' && authoredHtmlPropValue('multiple', attributes.multiple) === true));
	Object.entries(attributes).forEach(([key, value]) => {
		// no event handlers, no dangerouslySetInnerHTML, whitelist only
		if (isEventHandlerProp(key)) return;
		// Structured Action descriptors use a button-only serializer, separate
		// from the ordinary HTML attribute policy and free-form inspector.
		if (key === MODIFIER_ACTION_INPUTS || key === ACTION_BATCH_ATTRIBUTE) {
			if (tag === 'button' && value && typeof value === 'object' && !Array.isArray(value)) out[key] = JSON.stringify(value);
			return;
		}
		if (!allowsAuthoredHtmlAttribute(key, tag)) return;
		if (key === 'style') {
			const style = sanitizeStyle(value);
			if (style) out.style = style;
			return;
		}
		if (key === 'class') {
			if (typeof value === 'string') out.className = value;
			return;
		}
		if ((key === 'href' || key === 'src' || key === 'poster') && typeof value === 'string') {
			if (!isSafeUrl(value) && !(tag === 'img' && key === 'src' && isPngThumbnail(value))) return;
			out[key] = value;
			return;
		}
		if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
			out[key] = typeof value === 'string' ? authoredHtmlPropValue(key, value) : value;
		} else if (multiple && (key === 'value' || key === 'defaultValue') && Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
			out[key] = value;
		}
	});

	// external links never keep the opener
	applyNoOpener(out);

	return out;
};

// A `$ui` field's bound value. Internal only: never reaches the DOM.
const UI_BOUND = '__ttUiBound';
// A `$ui` checkbox or radio's bound checked state ("true" / "false").
const UI_CHECKED = '__ttUiChecked';
type BoundTag = 'input' | 'textarea' | 'select';
type BoundElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const deferredUiFields = new WeakMap<Element, () => void>();

/** For a `$ui` field that shows its own value while the page catches up (text,
 * select, checkbox, radio): call the result inside the transition that applies
 * the field's change. */
export const deferredUiFieldAck = (element: Element | null): (() => void) | null => (element && deferredUiFields.get(element)) || null;

/** Uncontrolled while the visitor types or picks, so a slow redraw can never
 * hold up or take away a keystroke or a choice. Once the redraw that carries
 * the field's latest change lands, the bound value is the truth again: Clear,
 * a saved profile or a navigation write it back. Before then only a value this
 * field never sent can be somebody else's. */
function HtmlBoundField({ tag, fieldProps, children }: { tag: BoundTag; fieldProps: Record<string, any>; children?: React.ReactNode }) {
	const { [UI_BOUND]: boundValue, [UI_CHECKED]: boundChecked, [SELECT_FALLBACK_PROP]: fallback, ref: forwarded, ...props } = fieldProps;
	const checkedMode = boundChecked !== undefined;
	const bound: string = checkedMode ? String(boundChecked) : boundValue;
	const read = (element: BoundElement) => (checkedMode ? String((element as HTMLInputElement).checked) : element.value);
	const write = (element: BoundElement, value: string) => {
		if (checkedMode) (element as HTMLInputElement).checked = value === 'true';
		else element.value = value;
	};
	const field = React.useRef<BoundElement | null>(null);
	const sent = React.useRef<string[]>([]);
	const latest = React.useRef(0);
	const last = React.useRef<string>(bound);
	const [applied, setApplied] = React.useState(0);
	const setField = React.useCallback((element: BoundElement | null) => {
		if (field.current && field.current !== element) deferredUiFields.delete(field.current);
		field.current = element;
		if (element) deferredUiFields.set(element, () => {
			const change = ++latest.current;
			sent.current.push(checkedMode ? String((element as HTMLInputElement).checked) : element.value);
			if (sent.current.length > 64) sent.current.splice(0, sent.current.length - 64);
			setApplied(change);
		});
		if (typeof forwarded === 'function') forwarded(element);
		else if (forwarded) forwarded.current = element;
	}, [forwarded, checkedMode]);
	React.useLayoutEffect(() => {
		const element = field.current;
		if (!element) return;
		const changed = last.current !== bound;
		last.current = bound;
		const settled = applied === latest.current;
		if (settled) sent.current = [];
		// A select whose bound value no option has shows its defaultValue
		// option, else its first option (selectValue.ts), never a blank.
		const shown = checkedMode ? bound : shownFieldValue(element, bound, fallback);
		if (read(element) === shown) return;
		if (settled || (changed && !sent.current.includes(bound))) {
			write(element, shown);
			sent.current = [];
		}
	});
	return React.createElement(tag, { ...props, ref: setField }, children);
}

// Form fields render UNCONTROLLED: a template's `value` / `checked` becomes
// the field's initial value so people can actually type into it (a React
// `value` without onChange is read-only), and the click wrapper reads the
// live DOM value by `name` when a control fires. `option` keeps `value` —
// that is the option's submit value, not a field state.
const FIELD_TAGS = new Set(['input', 'textarea', 'select']);

// An authored `defaultValue` is a proxy for `value`, for people used to
// React's prop: a field with no `value` starts with it. A single select that
// also has a `value` shows the defaultValue option whenever no option matches
// the value (a missing or "" page-state key, an older preset), instead of its
// first option. On text fields an empty `value` is real text, so there the
// defaultValue only stands in for a missing `value`. `defaultChecked` does the
// same for `checked`: it applies when there is no `checked` (a binding to an
// unset page-state key leaves it out); an unticked `$ui` checkbox stores false.
const fieldProps = (tag: string, props: Record<string, unknown>): Record<string, unknown> => {
	if (!FIELD_TAGS.has(tag)) return props;
	const out: Record<string, unknown> = { ...props };
	if ('defaultChecked' in out) {
		const authoredChecked = out.defaultChecked;
		delete out.defaultChecked;
		if (tag === 'input' && !('checked' in out)) out.checked = authoredChecked;
	}
	const authoredDefault = out.defaultValue;
	const hasDefault = 'defaultValue' in out;
	delete out.defaultValue;
	if (hasDefault && !('value' in out)) out.value = authoredDefault;
	const fallback = hasDefault && tag === 'select' && out.multiple !== true && 'value' in out && (typeof authoredDefault === 'string' || typeof authoredDefault === 'number')
		? { [SELECT_FALLBACK_PROP]: String(authoredDefault) }
		: {};
	if (tag === 'select' && out.multiple === true) {
		// A typed array is an authored default. String query bindings stay
		// authoritative and can explicitly clear an edited filter.
		if (Array.isArray(out.value)) {
			out.defaultValue = out.value;
			delete out.value;
		}
		return out;
	}
	// Local bindings follow LiveTemplate's bounded instance state. Typed text
	// shows at once and the page redraws in the background; another control
	// changing or resetting the value still updates the field.
	if (out.type === 'file') { delete out.value; delete out.defaultValue; return out; }
	if (out['data-tt-action'] === '$ui' && (tag === 'textarea' || tag === 'select' || (tag === 'input' && !('checked' in out) && out.type !== 'checkbox' && out.type !== 'radio'))) {
		const { value, ...rest } = out;
		const bound = value === undefined || value === null ? '' : String(value);
		return { ...rest, defaultValue: bound, [UI_BOUND]: bound, ...fallback };
	}
	// A $ui checkbox or radio shows its own tick at once too; the page change
	// behind it runs as a transition (LiveTemplate / PageActionSurface).
	if (out['data-tt-action'] === '$ui' && tag === 'input' && (out.type === 'checkbox' || out.type === 'radio')) {
		const { checked, ...rest } = out;
		const on = checked === true || checked === 'true' || checked === 'checked';
		return { ...rest, defaultChecked: on, [UI_CHECKED]: on };
	}
 if (out['data-tt-action'] === '$ui' || (out['data-tt-action'] === '$transient' && ('value' in out || 'checked' in out))) {
  return { ...out, ...('checked' in out ? { checked: out.checked === true || out.checked === 'true' || out.checked === 'checked' } : { value: out.value ?? '' }), onChange: () => {} };
 }
	if ('value' in out) {
		out.defaultValue = out.value;
		delete out.value;
	}
	if ('checked' in out) {
		out.defaultChecked = out.checked === true || out.checked === 'true' || out.checked === 'checked';
		delete out.checked;
	}
	return { ...out, ...fallback };
};

export type HtmlThingNode =
	| string
	| number
	| {
			tag?: string;
			props?: Record<string, unknown>;
			children?: HtmlThingNode[] | HtmlThingNode;
	  };

const REORDER_PROPS = ['data-tt-reorder', 'data-tt-reorder-inputs', 'data-tt-reorder-handle'];

type RenderState = {
	displayOnly?: boolean;
	inFlowOnly?: boolean;
	budget: DrawBudget;
	// false once a finite tier limit on drawn elements or levels is reached
	take: (depth: number) => boolean;
	mediaUrl: (url: string) => string;
	// Controls on a shared page that run with its owner's authority.
	runsFor?: ReadonlyMap<string, string>;
	// Inside a carousel slide that is next up: load now, after what is visible.
	neighbour?: boolean;
	// A windowed row's root element, so its slot can watch and measure it.
	rootRef?: (element: Element | null) => void;
	// Live and interactive: data-tt-reveal may scroll.
	live?: boolean;
	// In the Builder canvas while editing.
	editing?: boolean;
	// Inside a live ttReorder list: keyed rows carry their item key (TemplateReorder).
	reorderRows?: boolean;
};

// `preload` on an image: how many neighbours, or which addresses, to load next.
const imagePreload = (value: unknown, mediaUrl: (url: string) => string): ImagePreload | undefined => {
	if (value === true || value === 'true') return 1;
	if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) return Math.max(0, Math.trunc(Number(value)) || 0) || undefined;
	const urls = (Array.isArray(value) ? value : [value]).filter((url): url is string => typeof url === 'string' && url !== '' && url !== 'false' && isSafeUrl(url)).map(mediaUrl);
	return urls.length ? urls : undefined;
};

/** `#section` on this page: scroll to it smoothly and keep the address
 * shareable, without a router navigation (which would not scroll). */
export const followHashLink = (event: React.MouseEvent<HTMLAnchorElement>, href: string): void => {
	if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	if (href === '#' || href === '#top') {
		event.preventDefault();
		scrollToTarget('top', { origin: event.currentTarget });
		return;
	}
	if (!targetId(href) || !scrollToTarget(href, { origin: event.currentTarget })) return;
	event.preventDefault();
	try {
		window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${href}`);
	} catch {}
};

function ComponentLink({ href, children, ...props }: Record<string, any>) {
	const inRouter = useInRouterContext();
	if (typeof href === 'string' && href.startsWith('#') && !props.download)
		return <a {...props} href={href} onClick={(event: React.MouseEvent<HTMLAnchorElement>) => followHashLink(event, href)}>{children}</a>;
	if (inRouter && typeof href === 'string' && /^(?:\/(?!\/)|[?#])/.test(href) && !href.startsWith('/api/') && !props.download)
		return <RoutedComponentLink {...props} href={href}>{children}</RoutedComponentLink>;
	return (
		<a {...props} href={href}>
			{children}
		</a>
	);
}

function RoutedComponentLink({ href, children, ...props }: Record<string, any>) {
	const location = useLocation();
	const { pageId, visit } = useStableWebpageRuntime();
	const to = componentPageHref(pageId, location, href);
	// The Builder's Edit mode keeps a query of this page in memory (webpageRuntime.tsx).
	const follow = visit && ((event: React.MouseEvent<HTMLAnchorElement>) => {
		props.onClick?.(event);
		const target = new URL(to, window.location.origin + location.pathname);
		if (!isPlainLinkClick(event) || target.pathname !== location.pathname) return;
		event.preventDefault();
		visit(Object.fromEntries([...target.searchParams].filter(([key]) => !['page', 'mode', 'key'].includes(key))));
	});
	return <Link {...props} {...(follow ? { onClick: follow } : {})} to={to} state={componentNavigationState(pageId, location, to)}>{children}</Link>;
}

// data-user-shell-slot="<name>": the app shell's content for that slot replaces
// the authored children, which stay the fallback. While editing in the Builder
// the authored children show, so they stay selectable and editable. The content
// draws under no slots (it cannot hold itself) inside a wrapper page form
// gathering skips (the viewer's own fields never become a page's Action input).
// A slot may draw from the element's own rendered attributes (the icon slot's data-user-icon).
function ShellSlot({ name, element, children }: { name: string; element: Record<string, unknown>; children: React.ReactNode }) {
	const slots = React.useContext(ShellSlotContext);
	const editing = React.useContext(BuilderEditing);
	const content = editing ? undefined : shellSlotContent(slots, name, element);
	if (content === undefined || content === null) return <>{children}</>;
	return (
		<ShellSlotContext.Provider value={NO_SHELL_SLOTS}>
			<span {...{ [SHELL_SLOT_CONTENT_ATTRIBUTE]: '' }} style={{ display: 'contents' }}>{content}</span>
		</ShellSlotContext.Provider>
	);
}
const slotted = (props: Record<string, unknown>, children: React.ReactNode): React.ReactNode =>
	typeof props['data-user-shell-slot'] === 'string' ? <ShellSlot name={props['data-user-shell-slot']} element={props}>{children}</ShellSlot> : children;

const renderNode = (node: HtmlThingNode, key: React.Key, depth: number, state: RenderState): React.ReactNode => {
	if (!state.take(depth)) return null;

	if (typeof node === 'string' || typeof node === 'number') {
		return node;
	}

	if (!node || typeof node !== 'object' || Array.isArray(node)) return null;

	// A windowed row's root element takes its slot's ref; nothing inside it does.
	const rootRef = state.rootRef;
	if (rootRef) state = { ...state, rootRef: undefined };
	const tag = String(node.tag || 'div').toLowerCase();
	if (tag === 'tt-media-pipeline') return <LocalMediaPipeline key={key} pipeline={node.props?.pipeline}>{renderChildren(node.children, depth + 1, state)}</LocalMediaPipeline>;
	if (tag === 'tt-web-platform' && state.displayOnly) return <p key={key}>Web Platform programs are available on the interactive page.</p>;
	if (tag === 'tt-web-platform') return <React.Suspense key={key} fallback={<p>Web Platform program</p>}><WebPlatformSurface program={node.props?.program} name={node.props?.name} /></React.Suspense>;
	if (tag === 'tt-service-workspace') {
		const name = typeof node.props?.name === 'string' ? node.props.name : undefined;
		return (
			<InteractiveWorkspace key={key} name={name}>
				<React.Suspense fallback={<div aria-busy="true">Opening workspace…</div>}>
					<ServiceWorkspace rootId={node.props?.rootId ?? node.props?.rootid} name={name} />
				</React.Suspense>
			</InteractiveWorkspace>
		);
	}
	if (tag === 'tt-carousel') return <HtmlCarousel key={key} node={node} depth={depth} state={state} />;
	if (tag === 'tt-attachments') return <ComponentAttachments key={key} {...node.props} />;
	if (tag === 'tt-discussion') return <ComponentDiscussion key={key} {...node.props} />;
	if (tag === 'tt-collection') return <ComponentCollection key={key} {...node.props} />;
	if (tag === 'tt-change') return <ComponentChange key={key} {...node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentChange>;
	if (tag === 'tt-menu') return <ComponentMenu key={key} {...node.props} triggerContent={node.props?.triggerContent === undefined ? undefined : renderChildren(node.props.triggerContent, depth + 1, state)}>{renderChildren(node.children, depth + 1, state)}</ComponentMenu>;
	if (tag === 'tt-drag') return <ComponentDragSource key={key} {...node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentDragSource>;
	if (tag === 'tt-drop') return <ComponentDropTarget key={key} {...node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentDropTarget>;
	if (tag === 'tt-style')
		return (
			<ComponentStyle key={key} rules={node.props?.rules} keyframes={node.props?.keyframes} container={node.props?.container}>
				{renderChildren(node.children, depth + 1, state)}
			</ComponentStyle>
		);
	if (tag === 'tt-pdf') return <PdfDocument key={key} {...node.props}>{node.children}</PdfDocument>;
	if (tag === 'tt-pdf-page') return <PdfPageCanvas key={key} />;
	if (tag === 'tt-media') return <ComponentMedia key={key} {...node.props} />;
	if (tag === 'tt-link-preview')
		return (
			<LinkPreviewCard
				key={key}
				url={node.props?.href}
				meta={{ title: node.props?.title, image: node.props?.src, description: textContentOf(node.children) || undefined }}
			/>
		);
	if (tag === 'tt-select') return <ComponentSelect key={key} {...node.props} />;
	if (tag === 'tt-rich-text') return <ComponentRichText key={key} {...node.props} />;
	if (tag === 'tt-map') return <ComponentMap key={key} {...node.props} />;
	if (tag === 'tt-mapbox') return <HtmlMapbox key={key} node={node} depth={depth + 1} state={state} />;
	if (tag === 'tt-form')
		return (
			<ComponentForm
				key={key}
				identityName={node.props?.identityName}
				identity={node.props?.identity}
				revisionName={node.props?.revisionName}
				revision={node.props?.revision}
				resetKey={node.props?.resetKey}
				completion={node.props?.completion}
				completionState={node.props?.completionState}
				disabled={node.props?.disabled}
			>
				{renderChildren(node.children, depth + 1, state)}
			</ComponentForm>
		);
	if (tag === 'tt-countdown') return <ComponentCountdown key={key} value={node.props?.value} />;
	if (tag === 'tt-effect') return <ComponentEffect key={key} props={node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentEffect>;
	if (tag === 'tt-dialog')
		return (
			<ComponentDialog key={key} {...node.props} triggerContent={node.props?.triggerContent === undefined ? undefined : renderChildren(node.props.triggerContent, depth + 1, state)} closeContent={node.props?.closeContent === undefined ? undefined : renderChildren(node.props.closeContent, depth + 1, state)}>
				{renderChildren(node.children, depth + 1, state)}
			</ComponentDialog>
		);
	if (tag === 'tt-upload')
		return (
			<ComponentUpload
				key={key}
				name={node.props?.name}
				imageOnly={node.props?.imageOnly}
				disabled={node.props?.disabled}
				title={node.props?.title}
				value={node.props?.value}
				attachmentId={node.props?.attachmentId}
			/>
		);
	if (!ALLOWED_TAGS.has(tag)) {
		// unknown tag: render children in a plain span so content still shows
		return <span key={key}>{renderChildren(node.children, depth + 1, state)}</span>;
	}

	const authored = node.props && typeof node.props === 'object' ? node.props : undefined;
	const reveal = authored && Object.prototype.hasOwnProperty.call(authored, 'data-tt-reveal') ? authored['data-tt-reveal'] : undefined;
	const props = fieldProps(tag, sanitizeProps(node.props, tag));
	// A keyed ttEach row's element is that row's form scope (useTtActionClicks);
	// in a live ttReorder list it also names the row's item.
	if (rowKeyOf(node) !== undefined) props[TEMPLATE_ROW_ATTRIBUTE] = (state.reorderRows && rowItemKeyOf(node)) || '';
	if (state.displayOnly) { delete props['data-tt-action']; delete props['data-tt-action-inputs']; delete props[MODIFIER_ACTION_INPUTS]; delete props[ACTION_BATCH_ATTRIBUTE]; for (const name of REORDER_PROPS) delete props[name]; delete props['data-tt-snap']; }
	const runsFor = state.runsFor?.get(String(props['data-tt-action'] ?? ''));
	if (runsFor) { props['aria-description'] = runsFor; props.title ??= runsFor; }
	applyRenderMode(props, state.editing ? 'edit' : state.live && !state.displayOnly ? 'live' : 'static');
	if (state.inFlowOnly && props.style && !isInFlowPosition((props.style as React.CSSProperties).position ?? 'static')) delete (props.style as React.CSSProperties).position;
	if (props.style) props.style = mapStyleMediaUrls(props.style, state.mediaUrl);
	for (const field of ['src', 'poster', 'href']) if (typeof props[field] === 'string') props[field] = state.mediaUrl(props[field]);
	if (tag === 'option') return <HtmlSelectOption key={key} props={props}>{renderChildren(node.children, depth + 1, state)}</HtmlSelectOption>;
	if (tag === 'select' && props.multiple) return <HtmlMultipleSelect key={key} props={props}>{renderChildren(node.children, depth + 1, state)}</HtmlMultipleSelect>;

	if (UI_BOUND in props || UI_CHECKED in props)
		return <HtmlBoundField key={key} tag={tag as BoundTag} fieldProps={props}>{tag === 'select' ? renderChildren(node.children, depth + 1, state) : undefined}</HtmlBoundField>;
	if (tag === 'textarea') {
		// React forbids textarea children whenever a value/defaultValue exists,
		// even an empty array. Legacy text children become an initial value.
		if (!('value' in props) && !('defaultValue' in props)) {
			const children = Array.isArray(node.children) ? node.children : [node.children];
			props.defaultValue = children.filter((value) => typeof value === 'string' || typeof value === 'number').join('');
		}
		return <HtmlTemplateField key={key} tag={tag} fieldProps={props} />;
	}
	if (FIELD_TAGS.has(tag) && props['data-tt-action'] !== '$ui') {
		return <HtmlTemplateField key={key} tag={tag as 'input' | 'select'} fieldProps={props}>{tag === 'input' ? undefined : renderChildren(node.children, depth + 1, state)}</HtmlTemplateField>;
	}
	if (tag === 'a')
		return (
			<ComponentLink key={key} {...props}>
				{slotted(props, renderChildren(node.children, depth + 1, state))}
			</ComponentLink>
		);
	if (tag === 'img') {
		const preload = imagePreload(node.props?.preload, state.mediaUrl);
		delete props.preload;
		if (state.neighbour) Object.assign(props, { loading: 'eager', fetchPriority: 'low' });
		if (preload) return <PreloadingImage key={key} {...props} preload={preload} />;
	}
	const draw = (): React.ReactElement<any> => {
		if (props['data-tt-reorder'] && state.live && !state.displayOnly && !state.editing && !VOID_TAGS.has(tag) && !REORDER_SKIP_TAGS.has(tag))
			return (
				<TemplateReorder key={key} tag={tag} props={props} rootRef={rootRef}>
					{slotted(props, renderChildren(node.children, depth + 1, { ...state, reorderRows: true }))}
				</TemplateReorder>
			);
		if (props['data-tt-snap'] && state.live && !state.displayOnly && !state.editing && !VOID_TAGS.has(tag))
			return (
				<TemplateSnap key={key} tag={tag} props={props} rootRef={rootRef}>
					{slotted(props, renderChildren(node.children, depth + 1, state))}
				</TemplateSnap>
			);
		if (reveal !== undefined && !VOID_TAGS.has(tag))
			return (
				<RevealElement key={key} tag={tag} props={props} reveal={reveal} behavior={authored?.['data-tt-reveal-behavior']} block={authored?.['data-tt-reveal-block']} live={!!state.live && !state.displayOnly} rootRef={rootRef}>
					{slotted(props, renderChildren(node.children, depth + 1, state))}
				</RevealElement>
			);
		if (VOID_TAGS.has(tag)) {
			return React.createElement(tag, { ...props, key, ...(rootRef ? { ref: rootRef } : {}) });
		}

		return React.createElement(tag, { ...props, key, ...(rootRef ? { ref: rootRef } : {}) }, slotted(props, renderChildren(node.children, depth + 1, state)));
	};
	const kept = state.live && !state.displayOnly && !state.editing && !VOID_TAGS.has(tag) && props['data-tt-keep-scroll'];
	// Drawn here, not inside KeptScroll: the draw budget counts each element once, in order.
	const drawn = draw();
	return kept ? <KeptScroll key={key} name={kept} outer={rootRef}>{drawn}</KeptScroll> : drawn;
};

/** data-tt-keep-scroll on a live element: a ref that remembers its scroll position
 * and puts it back (Kinds/keepScroll.ts). The element's own ref still gets it. */
const useKeptScroll = (name: unknown, outer?: React.Ref<any>): ((element: Element | null) => void) | undefined => {
	const { pageId, viewer } = useStableWebpageRuntime();
	const key = pageId && typeof name === 'string' && name ? keptScrollKey(viewer.id, pageId, name) : null;
	const stop = React.useRef<(() => void) | undefined>(undefined);
	const ref = React.useCallback((element: Element | null) => {
		stop.current?.();
		stop.current = element && key ? keepScroll(element, key) : undefined;
		if (typeof outer === 'function') outer(element);
		else if (outer) outer.current = element;
	}, [key, outer]);
	return key ? ref : undefined;
};
function KeptScroll({ name, outer, children }: { name: unknown; outer?: (element: Element | null) => void; children: React.ReactElement<any> }) {
	const ref = useKeptScroll(name, outer);
	// An element takes `ref`; TemplateReorder, TemplateSnap and RevealElement pass `rootRef` on to theirs.
	return ref ? React.cloneElement(children, typeof children.type === 'string' ? { ref } : { rootRef: ref }) : children;
}

/** data-tt-reveal on a template node: scroll it into view when its bound value
 * changes to a selected id, number or true (the same rule as Builder blocks). */
function RevealElement({ tag, props, reveal, behavior, block, live, rootRef, children }: {
	tag: string; props: Record<string, unknown>; reveal: unknown; behavior?: unknown; block?: unknown; live: boolean;
	rootRef?: (element: Element | null) => void; children: React.ReactNode;
}) {
	const element = React.useRef<Element | null>(null);
	const setElement = React.useCallback((node: Element | null) => { element.current = node; rootRef?.(node); }, [rootRef]);
	useReveal(element, reveal, live, { behavior, block });
	return React.createElement(tag, { ...props, ref: setElement }, children);
}

// One keyed row of a ttEach. React keeps its DOM when the list around it
// changes, and skips it entirely while the resolver hands back the same node
// (templateRows.ts): an unchanged card is not rendered again.
type DrawnPart = { node: HtmlThingNode | HtmlThingNode[]; depth: number; state: RenderState };
const sameDrawnPart = (before: DrawnPart, after: DrawnPart) =>
		before.node === after.node && before.depth === after.depth && before.state.budget.unlimited && after.state.budget.unlimited &&
		before.state.displayOnly === after.state.displayOnly && before.state.inFlowOnly === after.state.inFlowOnly && before.state.mediaUrl === after.state.mediaUrl && before.state.runsFor === after.state.runsFor &&
		before.state.neighbour === after.state.neighbour && before.state.rootRef === after.state.rootRef && before.state.live === after.state.live &&
		before.state.editing === after.state.editing && before.state.reorderRows === after.state.reorderRows;
const KeyedRow = React.memo(function KeyedRow({ node, depth, state }: DrawnPart) {
	return <>{renderNode(node as HtmlThingNode, 0, depth, state)}</>;
}, sameDrawnPart);
// What one map marker drew, skipped in the same way.
const MarkerNodes = React.memo(function MarkerNodes({ node, depth, state }: DrawnPart) {
	return <>{renderChildren(node, depth, state)}</>;
}, sameDrawnPart);

// Plain text of authored children (a tt-link-preview's description).
const textContentOf = (children: HtmlThingNode[] | HtmlThingNode | undefined, depth = 0): string => {
	if (children === undefined || children === null || depth > 8) return '';
	const list = Array.isArray(children) ? children : [children];
	return list
		.map((child) => (typeof child === 'string' || typeof child === 'number' ? String(child) : child && typeof child === 'object' && !Array.isArray(child) ? textContentOf(child.children, depth + 1) : ''))
		.join('')
		.trim();
};

const renderChildren = (children: HtmlThingNode[] | HtmlThingNode | undefined, depth: number, state: RenderState): React.ReactNode => {
	if (children === undefined || children === null) return null;
	const list = Array.isArray(children) ? children : [children];
	let rest = 0;
	// A windowed row hands its ref to its first element only.
	let pendingRef = !!state.rootRef;
	const plain = state.rootRef ? { ...state, rootRef: undefined } : state;
	return list.map((child, idx) => {
		const deferred = deferredListOf(child);
		// Its place among the children moves as a filter changes the list, so a
		// steady key keeps the rows somebody has already scrolled to.
		if (deferred) return <DeferredRows key={`rest-${rest++}`} list={deferred} depth={depth} state={plain} />;
		let own = plain;
		if (pendingRef && child && typeof child === 'object') {
			own = state;
			pendingRef = false;
		}
		const rowKey = rowKeyOf(child);
		// Keyed rows: the item's identity is the React key, so a filtered or
		// re-sorted list moves DOM instead of rewriting it.
		return rowKey === undefined ? renderNode(child, idx, depth, own) : <KeyedRow key={`k${rowKey}`} node={child} depth={depth} state={own} />;
	});
};

const renderDeferredRow = (list: DeferredList, index: number, depth: number, state: RenderState, patient = false, rootRef?: (element: Element | null) => void): React.ReactNode => {
	const row = list.row(index, patient);
	return renderChildren(row as HtmlThingNode, depth, { ...state, take: state.budget.part(`${list.id}:${index}`), ...(rootRef ? { rootRef } : {}) });
};

function DeferredRows({ list, depth, state }: { list: DeferredList; depth: number; state: RenderState }) {
	const render = React.useCallback((index: number, patient: boolean) => renderDeferredRow(list, index, depth, state, patient), [list, depth, state]);
	const keys = list.keys;
	const keyOf = React.useMemo(() => (keys ? (index: number) => keys[index] ?? index : undefined), [keys]);
	const windowed = React.useCallback((index: number, rootRef: (element: Element | null) => void) => renderDeferredRow(list, index, depth, state, true, rootRef), [list, depth, state]);
	if (list.virtual) return <VirtualRows count={list.count} keyOf={keyOf ?? ((index) => index)} placeholder={list.placeholder} estimate={list.virtual.estimate} overscan={list.virtual.overscan} render={windowed} />;
	return <ProgressiveRows count={list.count} rowCost={list.rowCost} placeholder={list.placeholder} render={render} keyOf={keyOf} initial={list.ready?.length} />;
}

// The children of a tt-mapbox are its marker. The map draws this once per point,
// with that point in ComponentDataScope. No children: the map's default pins.
// Children with part "overlap" draw in the marker that stands for several.
function HtmlMapbox({ node, depth, state }: { node: Exclude<HtmlThingNode, string | number>; depth: number; state: RenderState }) {
	const template = markerTemplateOf(node.children);
	const overlap = overlapTemplateOf(node.children);
	const [held, setHeld] = React.useState<MarkerTemplate | null>(null);
	const [patient, setPatient] = React.useState(false);
	// Kept while only `held` changes, so showing the control draws no marker again.
	const map = React.useMemo(() => {
		const parts: ReturnType<typeof mapParts> = template || overlap ? { marker: undefined, overlap: undefined } : mapParts(node.children);
		const content = (own: MarkerTemplate | null, children: unknown) => own
			? <MarkerContent template={own} depth={depth} state={state} patient={patient} onHeld={setHeld} />
			: children === undefined || children === null || (Array.isArray(children) && !children.length) ? undefined : <>{renderChildren(children as HtmlThingNode[], depth, state)}</>;
		return <ComponentMapbox {...node.props} markerContent={content(template, parts.marker)} overlapContent={content(overlap, parts.overlap)}
			markerReads={template || overlap ? { map: !!template?.readsMap || !!overlap?.readsMap } : undefined} />;
	}, [node, template, overlap, depth, state, patient]);
	return <>{map}{held && (held === template || held === overlap) && !patient ? <KeepDrawing onContinue={() => setPatient(true)} /> : null}</>;
}

// The markers of one map share one time allowance. Those that do not fit wait
// for the one "Keep drawing" beside the map. A marker that
// is worked out again and gives what it already shows is not drawn again.
function MarkerContent({ template, depth, state, patient, onHeld }: { template: MarkerTemplate; depth: number; state: RenderState; patient: boolean; onHeld: (template: MarkerTemplate) => void }) {
	const id = React.useId();
	const point = React.useContext(ComponentDataScope);
	const shown = React.useRef<unknown>(undefined);
	const content = drawn(() => template.draw('markerGroup' in point ? point : {}, id, patient));
	const heavy = content === HEAVY;
	if (!heavy && !sameDrawing(shown.current, content)) shown.current = content;
	React.useLayoutEffect(() => { if (heavy) onHeld(template); }, [heavy, template, onHeld]);
	React.useEffect(() => () => template.release(id), [template, id]);
	return heavy ? null : <MarkerNodes node={shown.current as HtmlThingNode[]} depth={depth} state={{ ...state, take: state.budget.part(`marker:${id}`) }} />;
}

// Each child is a slide. A repeated list stays unresolved until a slide shows.
function HtmlCarousel({ node, depth, state }: { node: Exclude<HtmlThingNode, string | number>; depth: number; state: RenderState }) {
	const children = (Array.isArray(node.children) ? node.children : [node.children]).filter((child) => child && typeof child === 'object');
	const lists = children.map(deferredListOf);
	const count = lists.reduce((total, list) => total + (list ? list.count : 1), 0);
	const { name, label, preload, loop, arrows, counter, className } = node.props || {};
	return (
		<ComponentCarousel count={count} name={name} label={label} preload={preload} loop={loop} arrows={arrows} counter={counter} className={className ?? node.props?.class}
			slide={(index, neighbour) => {
				const slideState = { ...state, neighbour };
				let at = index;
				for (let child = 0; child < children.length; child++) {
					const list = lists[child];
					if (at < (list ? list.count : 1)) return list ? renderDeferredRow(list, at, depth + 1, slideState, true) : renderNode(children[child], 0, depth + 1, slideState);
					at -= list ? list.count : 1;
				}
				return null;
			}} />
	);
}

export const HtmlThingRenderer = React.memo(function HtmlThingRenderer({ node }: { node: HtmlThingNode }) {
	const held = useContentExecutionHeld();
	const displayOnly = React.useContext(ComponentDisplayOnly) || held;
	const inFlowOnly = React.useContext(ComponentInFlowOnly);
	const live = React.useContext(NativeControlsEnabled);
	const editing = React.useContext(BuilderEditing);
	const mediaUrl = useSharedMediaUrl();
	const limits = useFeatureLimits();
	const runsFor = useRunsForOwner();
	return React.useMemo(() => {
		const budget = new DrawBudget(limits);
		return <>{renderNode(node, 0, 0, { budget, take: budget.part(''), mediaUrl, runsFor, displayOnly, inFlowOnly, live, editing })}</>;
	}, [node, displayOnly, inFlowOnly, mediaUrl, limits, runsFor, live, editing]);
});

// Authored images may keep a local fallback while a source loads or fails.
// The fallback is a static same-origin asset: it does not carry user data or
// expand the shared-media dependency graph to a second arbitrary source URL.
function HtmlBlockImage({ elementProps, fallback }: { elementProps: Record<string, any>; fallback: string }) {
 const [ready, setReady] = React.useState(false);
 const [failed, setFailed] = React.useState(false);
 const src = !failed && typeof elementProps.src === 'string' ? elementProps.src : undefined;
 return <img {...elementProps} src={src || fallback} alt={typeof elementProps.alt === 'string' ? elementProps.alt : ''} referrerPolicy="no-referrer"
  loading={elementProps.loading === 'eager' ? 'eager' : 'lazy'}
  decoding={elementProps.decoding === 'sync' || elementProps.decoding === 'auto' ? elementProps.decoding : 'async'}
  style={{ ...elementProps.style, ...(!ready && src && { background: `center / contain no-repeat url("${fallback}")`, color: 'transparent' }) }}
  onLoad={() => setReady(true)} onError={() => setFailed(true)} />;
}

/** Individual Builder elements share the exact HTML allowlist and URL policy. */
export function HtmlBlockElement({ tag, attributes, editorProps, children, markerContent, overlapContent, markerReads, mode }: {
 tag: string; attributes?: Record<string, unknown>; editorProps?: Record<string, any>; children?: React.ReactNode; markerContent?: React.ReactNode; overlapContent?: React.ReactNode; markerReads?: MarkerReads;
 // Defaults to static: autoFocus and autoPlay need a caller that knows the page is live.
 mode?: HtmlRenderMode;
}) {
 const editing = React.useContext(BuilderEditing);
 const mediaUrl = useSharedMediaUrl();
 const pdfBinding = usePdfElementBinding(attributes, children);
 attributes = pdfBinding.attributes; children = pdfBinding.children;
 const keptScroll = useKeptScroll(mode === 'live' && !editing && attributes?.['data-tt-keep-scroll'], editorProps?.ref);
 if (children) children = <AuthoredParentTag.Provider value={tag}>{children}</AuthoredParentTag.Provider>;
 if (tag === 'tt-pdf') return <div {...editorProps}>{editorProps?.onClick ? children : <PdfDocument {...attributes} renderedChildren={children} />}</div>;
 if (tag === 'tt-pdf-page') return <div {...editorProps}><PdfPageCanvas /></div>;
 if (tag === 'tt-media-pipeline') return <LocalMediaPipeline pipeline={attributes?.pipeline} editorProps={editorProps}>{children}</LocalMediaPipeline>;
 if (tag === 'tt-mapbox') return <div {...editorProps}><ComponentMapbox {...attributes} markerContent={markerContent} overlapContent={overlapContent} markerReads={markerReads} /></div>;
 if (tag === 'tt-upload') return <div {...editorProps}><ComponentUpload {...attributes} /></div>;
 // The style scope is the block's own box, as a template tt-style draws one box.
 if (tag === 'tt-style') return <ComponentStyle rules={attributes?.rules} keyframes={attributes?.keyframes} container={attributes?.container} boxProps={editorProps}>{children}</ComponentStyle>;
 // An effect draws nothing of its own on the page; while editing it is a box to select.
 if (tag === 'tt-effect') return editorProps?.onClick ? <div {...editorProps}>{children}</div> : <ComponentEffect props={attributes}>{children}</ComponentEffect>;
 if (tag === 'tt-form') return <div {...editorProps}><ComponentForm {...attributes}>{children}</ComponentForm></div>;
 if (tag === 'tt-select') return <div {...editorProps}><ComponentSelect {...attributes} /></div>;
 if (tag === 'tt-rich-text') return <div {...editorProps}><ComponentRichText {...attributes} /></div>;
 if (tag === 'tt-menu') return <div {...editorProps}><ComponentMenu {...attributes}>{children}</ComponentMenu></div>;
 if (tag === 'tt-change') return <span {...editorProps}><ComponentChange {...attributes}>{children}</ComponentChange></span>;
 const safeTag = ALLOWED_TAGS.has(tag) && !tag.startsWith('tt-') ? tag : 'div';
 const props = applyRenderMode(fieldProps(safeTag, sanitizeProps(attributes, safeTag)), editing ? 'edit' : mode ?? 'static');
 if (props.style) props.style = mapStyleMediaUrls(props.style, mediaUrl);
 for (const key of ['src', 'poster', 'href']) if (typeof props[key] === 'string') props[key] = mediaUrl(props[key]);
 const merged = { ...props, ...editorProps, style: { ...(props.style as React.CSSProperties), ...editorProps?.style }, ...(keptScroll && { ref: keptScroll }) };
 if (safeTag === 'option') return <HtmlSelectOption props={merged}>{children}</HtmlSelectOption>;
 if (safeTag === 'select' && props.multiple) return <HtmlMultipleSelect props={merged} editing={!!editorProps?.onClick}>{children}</HtmlMultipleSelect>;
 if (UI_BOUND in merged || UI_CHECKED in merged) return <HtmlBoundField tag={safeTag as BoundTag} fieldProps={merged}>{safeTag === 'select' ? children : undefined}</HtmlBoundField>;
 if (FIELD_TAGS.has(safeTag)) return <HtmlTemplateField tag={safeTag as 'input' | 'textarea' | 'select'} fieldProps={merged}>{safeTag === 'select' ? children : undefined}</HtmlTemplateField>;
 if (safeTag === 'a') return <ComponentLink {...merged}>{slotted(props, children)}</ComponentLink>;
 if (merged['data-tt-reorder'] && mode === 'live' && !editing && !VOID_TAGS.has(safeTag) && !REORDER_SKIP_TAGS.has(safeTag))
  return <TemplateReorder tag={safeTag} props={merged}>{slotted(props, children)}</TemplateReorder>;
 if (merged['data-tt-snap'] && mode === 'live' && !editing && !VOID_TAGS.has(safeTag))
  return <TemplateSnap tag={safeTag} props={merged}>{slotted(props, children)}</TemplateSnap>;
 const fallback = attributes?.['data-tt-image-fallback'];
 if (safeTag === 'img' && typeof fallback === 'string' && /^\/[a-zA-Z0-9_/-]+\.(?:png|svg|webp)$/.test(fallback) && !fallback.startsWith('//')) {
  return <HtmlBlockImage key={String(props.src ?? '')} elementProps={merged} fallback={fallback} />;
 }
 return React.createElement(safeTag, merged, VOID_TAGS.has(safeTag) ? undefined : slotted(props, children));
}
