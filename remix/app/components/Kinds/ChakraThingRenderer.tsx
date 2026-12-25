import { ComponentChange } from '../Builder/ComponentChange';
import { ComponentMenu } from '../Builder/ComponentMenu';
import { ComponentStyle } from '../Builder/ComponentStyle';
import { isBreakpointName, isInFlowPosition, isOwnStyleKey, isOwnStyleValue, isStyleName } from '../Builder/componentStyleRules';
import { ComponentCollection } from '../Builder/ComponentCollection';
import { ComponentDragSource, ComponentDropTarget } from '../Builder/ComponentDrag';
import { ComponentSelect } from '../Builder/ComponentSelect';
import { ComponentAttachments, ComponentMedia } from '../Builder/ComponentAttachments';
import { ComponentMap } from '../Builder/ComponentMap';
import { ComponentDialog, ComponentForm, ComponentCountdown } from '../Builder/NativeComponentControls';
import { ComponentUpload } from '../Builder/ComponentUpload';
import { ComponentDisplayOnly } from '../Builder/NativeComponentControls';
import { MAP_POINT_ATTRIBUTE, TEMPLATE_ROW_ATTRIBUTE } from '../Builder/componentFormFields';
import { useContentExecutionHeld } from '../Builder/ContentExecutionHold';
import React from 'react';
import { mapRenderMediaProps } from '../Sharing/renderMediaCore';
import { deferredListOf, rowKeyOf, type DeferredList } from '../ComponentsLibrary/componentTemplate';
import { ComponentCarousel } from '../Builder/ComponentCarousel';
import { useFeatureLimits } from '../Builder/featureLimitsContext';
import { DrawBudget } from './drawBudget';
import { ProgressiveRows } from './ProgressiveRows';
import { useSharedMediaUrl } from '../Sharing/SharedMedia';
import {
	Alert,
	AlertDescription,
	AlertIcon,
	AlertTitle,
	AspectRatio,
	Avatar,
	AvatarGroup,
	Badge,
	Box,
	Button,
	Card,
	CardBody,
	CardFooter,
	CardHeader,
	Center,
	Circle,
	Code,
	Container,
	Divider,
	Flex,
	Grid,
	GridItem,
	HStack,
	Heading,
	Image,
	Kbd,
	Link,
	List,
	ListItem,
	OrderedList,
	Progress,
	SimpleGrid,
	Spacer,
	Spinner,
	Square,
	Stack,
	Stat,
	StatArrow,
	StatGroup,
	StatHelpText,
	StatLabel,
	StatNumber,
	Table,
	TableContainer,
	Tag,
	TagLabel,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
	UnorderedList,
	VStack,
	Wrap,
	WrapItem
} from '@chakra-ui/react';

import { applyNoOpener, isEventHandlerProp, isSafeCssText, isSafeUrl } from './safeUrl';

// JSON → Chakra renderer: the serialised-component half of "everything is a
// thing". A node is either a string/number (text) or:
//   { type: 'chakra', chakra: 'Box', props: {…}, rawChildren: ['hi'], children: [node, …] }
// — the same shape the legacy Thingtime chakra templates use, but rendered
// through a sanitising gate (the HtmlThingRenderer treatment): only the
// component allowlist below resolves, event handlers / dangerouslySetInnerHTML
// / element-swapping props never pass through, URL props are checked, and
// string values are screened for css escape hatches. Safe for untrusted JSON.

const LibraryExample = React.lazy(() => import('../IntegrationLibrary/LibraryDemo'));

const ALLOWED_COMPONENTS: Record<string, React.ElementType> = {
	Alert,
	AlertDescription,
	AlertIcon,
	AlertTitle,
	AspectRatio,
	Avatar,
	AvatarGroup,
	Badge,
	Box,
	Button,
	Card,
	CardBody,
	CardFooter,
	CardHeader,
	Center,
	Circle,
	Code,
	Container,
	Divider,
	Flex,
	Grid,
	GridItem,
	HStack,
	Heading,
	Image,
	Kbd,
	Link,
	List,
	ListItem,
	OrderedList,
	Progress,
	SimpleGrid,
	Spacer,
	Spinner,
	Square,
	Stack,
	Stat,
	StatArrow,
	StatGroup,
	StatHelpText,
	StatLabel,
	StatNumber,
	Table,
	TableContainer,
	Tag,
	TagLabel,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
	UnorderedList,
	VStack,
	Wrap,
	WrapItem
};

// components that never take children
const CHILDLESS_COMPONENTS = new Set(['Image', 'Divider', 'Spinner', 'Progress', 'StatArrow', 'Spacer', 'AlertIcon']);

/** Whether a node with this component name draws its props and children in place. */
export const drawsChakraChildren = (name: string): boolean => Object.prototype.hasOwnProperty.call(ALLOWED_COMPONENTS, name) && !CHILDLESS_COMPONENTS.has(name);

// props that reach into React/Chakra internals or swap the rendered element,
// and the internal marks of a keyed row and a map marker (never a template's)
const BLOCKED_PROPS = new Set(['as', 'ref', 'key', 'children', 'dangerouslySetInnerHTML', '__css', 'apply', 'theme', TEMPLATE_ROW_ATTRIBUTE, MAP_POINT_ATTRIBUTE]);

const URL_PROPS = new Set(['href', 'src', 'poster', 'fallbackSrc']);

const MAX_PROP_DEPTH = 4;

// Out-of-flow positioning lets untrusted content escape its container and paint
// a full-viewport overlay (clickjacking / phishing / a beacon via background
// url()). Blocking script isn't enough — a positioned Box over the real UI is
// itself the attack. Keep in-flow values (static/relative) so legitimate schema
// cards still lay out; drop fixed/absolute/sticky wherever they appear.
const POSITION_PROPS = new Set(['position', 'pos']);

// scrub blocked position values at any nesting (bare string, responsive object,
// array); returns undefined when nothing safe is left so the prop is dropped
const scrubPositionValue = (value: unknown): unknown => {
	if (Array.isArray(value)) {
		const out = value.map(scrubPositionValue).filter((entry) => entry !== undefined);
		return out.length ? out : undefined;
	}
	if (value && typeof value === 'object') {
		const out = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, scrubPositionValue(entry)]).filter(([, entry]) => entry !== undefined));
		return Object.keys(out).length ? out : undefined;
	}
	return isInFlowPosition(value) ? value : undefined;
};

// Text that a visitor reads or a script gets, never CSS. Chakra turns every other
// prop into a style by its own rules, so every other prop is held to CSS.
const TEXT_PROPS = /^(aria-.+|data-.+|id|className|title|alt|name|value|defaultValue|label|loadingText|summary|abbr|placeholder|lang|role|rel|target|download|type)$/;

// `holds` is what the key above may hold. A selector or a condition holds a block: text
// there would be printed as a declaration with the selector for its name. A `--name`
// holds text: a block there would be printed as an open rule. A breakpoint is either.
const sanitizeValue = (value: unknown, depth: number, css: boolean, holds?: 'block' | 'text'): unknown => {
	if (value === null || typeof value !== 'object') {
		if (holds === 'block') return undefined;
		if (typeof value === 'string') return isSafeCssText(value) && (!css || isOwnStyleValue(value)) ? value : undefined;
		return typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
	}
	if (depth >= MAX_PROP_DEPTH) return undefined;
	if (Array.isArray(value)) {
		const out = value.map((entry) => sanitizeValue(entry, depth + 1, css, holds)).filter((entry) => entry !== undefined);
		return out.length ? out : undefined;
	}
	// responsive values ({ base, md }), sx blocks, pseudo props (_hover)
	const out: Record<string, unknown> = {};
	Object.entries(value as Record<string, unknown>).forEach(([key, entry]) => {
		if (isEventHandlerProp(key) || BLOCKED_PROPS.has(key) || (css && !isOwnStyleKey(key)) || (holds === 'text' && !isBreakpointName(key))) return;
		const below = !css ? undefined : isBreakpointName(key) ? holds : !isStyleName(key) ? 'block' : key.startsWith('--') ? 'text' : undefined;
		let sanitized = sanitizeValue(entry, depth + 1, css, below);
		// nested position (sx / style / pseudo / selector blocks)
		if (POSITION_PROPS.has(key)) sanitized = scrubPositionValue(sanitized);
		if (sanitized !== undefined) out[key] = sanitized;
	});
	return Object.keys(out).length ? out : undefined;
};

const sanitizeProps = (props: unknown): Record<string, unknown> => {
	if (!props || typeof props !== 'object' || Array.isArray(props)) return {};

	const out: Record<string, unknown> = {};
	Object.entries(props as Record<string, unknown>).forEach(([key, value]) => {
		// no event handlers, no internals, no element swapping
		if (isEventHandlerProp(key) || BLOCKED_PROPS.has(key) || key in Object.prototype) return;
		if (URL_PROPS.has(key)) {
			if (typeof value === 'string' && isSafeUrl(value)) out[key] = value;
			return;
		}
		// a string here is a whole stylesheet to Chakra
		if (key === 'css' && typeof value === 'string') return;
		let sanitized = sanitizeValue(value, 0, !TEXT_PROPS.test(key));
		// top-level position (and its `pos` shorthand)
		if (POSITION_PROPS.has(key)) sanitized = scrubPositionValue(sanitized);
		if (sanitized !== undefined) out[key] = sanitized;
	});

	// external links never keep the opener
	applyNoOpener(out);

	return out;
};

export type ChakraThingNode =
	| string
	| number
	| {
			type?: string;
			chakra?: string;
			props?: Record<string, unknown>;
			rawChildren?: ChakraThingNode[] | ChakraThingNode;
			children?: ChakraThingNode[] | ChakraThingNode;
	  };

export const isChakraThingNode = (value: unknown): value is ChakraThingNode =>
	!!value &&
	typeof value === 'object' &&
	!Array.isArray(value) &&
	(typeof (value as { chakra?: unknown }).chakra === 'string' || (value as { type?: unknown }).type === 'chakra');

type RenderState = { displayOnly?: boolean; budget: DrawBudget; take: (depth: number) => boolean; mediaUrl: (url: string) => string; neighbour?: boolean };

const renderNode = (node: ChakraThingNode, key: React.Key, depth: number, state: RenderState): React.ReactNode => {
	if (!state.take(depth)) return null;

	if (typeof node === 'string' || typeof node === 'number') {
		return node;
	}

	if (!node || typeof node !== 'object' || Array.isArray(node)) return null;

	const name = typeof node.chakra === 'string' ? node.chakra : 'Box';
	if (name === 'IntegrationExample' && state.displayOnly) return <Text key={key}>Integration examples are available on the interactive page.</Text>;
	if (name === 'IntegrationExample')
		return (
			<React.Suspense key={key} fallback={<Text>Integration example</Text>}>
				<LibraryExample exampleId={node.props?.exampleId} inputJson={node.props?.inputJson} />
			</React.Suspense>
		);
	if (name === 'Carousel') return <ChakraCarousel key={key} node={node} depth={depth} state={state} />;
	if (name === 'Collection') return <ComponentCollection key={key} {...node.props} />;
	if (name === 'Menu') return <ComponentMenu key={key} {...node.props} triggerContent={node.props?.triggerContent === undefined ? undefined : renderChildren(node.props.triggerContent, depth + 1, state)}>{renderChildren(node.children, depth + 1, state)}</ComponentMenu>;
	if (name === 'Change') return <ComponentChange key={key} {...node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentChange>;
	if (name === 'DragSource') return <ComponentDragSource key={key} {...node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentDragSource>;
	if (name === 'DropTarget') return <ComponentDropTarget key={key} {...node.props}>{renderChildren(node.children, depth + 1, state)}</ComponentDropTarget>;
	if (name === 'Style')
		return (
			<ComponentStyle key={key} rules={node.props?.rules} keyframes={node.props?.keyframes} container={node.props?.container}>
				{renderChildren(node.children, depth + 1, state)}
			</ComponentStyle>
		);
	if (name === 'SelectRecords') return <ComponentSelect key={key} {...node.props} />;
	if (name === 'Map') return <ComponentMap key={key} {...node.props} />;
	if (name === 'Attachments') return <ComponentAttachments key={key} {...node.props} />;
	if (name === 'Media') return <ComponentMedia key={key} {...node.props} />;
	if (name === 'Countdown') return <ComponentCountdown key={key} value={node.props?.value} />;
	if (name === 'Dialog') return <ComponentDialog key={key} {...node.props} triggerContent={node.props?.triggerContent === undefined ? undefined : renderChildren(node.props.triggerContent, depth + 1, state)} closeContent={node.props?.closeContent === undefined ? undefined : renderChildren(node.props.closeContent, depth + 1, state)}>{renderChildren(node.children, depth + 1, state)}</ComponentDialog>;
	if (name === 'Form') {
		return (
			<ComponentForm key={key} {...node.props}>
				{renderChildren(node.children, depth + 1, state)}
			</ComponentForm>
		);
	}
	if (name === 'Upload')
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
	const Component = ALLOWED_COMPONENTS[name];
	if (!Component) {
		// unknown component: render children in a plain span so content shows
		return (
			<span key={key}>
				{renderChildren(node.rawChildren, depth + 1, state)}
				{renderChildren(node.children, depth + 1, state)}
			</span>
		);
	}

	const props = mapRenderMediaProps(sanitizeProps(node.props), state.mediaUrl);
	// A keyed ttEach row's element is that row's form scope (useTtActionClicks),
	// as in HtmlThingRenderer: its buttons never send a field typed elsewhere.
	if (rowKeyOf(node) !== undefined) props[TEMPLATE_ROW_ATTRIBUTE] = '';
	if (state.displayOnly) { delete props['data-tt-action']; delete props['data-tt-action-inputs']; }
	for (const field of URL_PROPS) if (typeof props[field] === 'string') props[field] = state.mediaUrl(props[field]);

	if (name === 'Image' && state.neighbour) props.loading = 'eager';
	if (CHILDLESS_COMPONENTS.has(name)) {
		return <Component {...props} key={key} />;
	}

	return (
		<Component {...props} key={key}>
			{renderChildren(node.rawChildren, depth + 1, state)}
			{renderChildren(node.children, depth + 1, state)}
		</Component>
	);
};

const renderChildren = (children: ChakraThingNode[] | ChakraThingNode | undefined, depth: number, state: RenderState): React.ReactNode => {
	if (children === undefined || children === null) return null;
	const list = Array.isArray(children) ? children : [children];
	let rest = 0;
	return list.map((child, idx) => {
		const deferred = deferredListOf(child);
		if (deferred) return <DeferredRows key={`rest-${rest++}`} list={deferred} depth={depth} state={state} />;
		// Keyed ttEach rows keep their identity (see HtmlThingRenderer KeyedRow).
		const rowKey = rowKeyOf(child);
		return rowKey === undefined ? renderNode(child, idx, depth, state) : <KeyedRow key={`k${rowKey}`} node={child} depth={depth} state={state} />;
	});
};

const KeyedRow = React.memo(
	function KeyedRow({ node, depth, state }: { node: ChakraThingNode; depth: number; state: RenderState }) {
		return <>{renderNode(node, 0, depth, state)}</>;
	},
	(before, after) => before.node === after.node && before.depth === after.depth && before.state.budget.unlimited && after.state.budget.unlimited &&
		before.state.displayOnly === after.state.displayOnly && before.state.mediaUrl === after.state.mediaUrl
);

// The same progressive rows and carousel as HtmlThingRenderer.
const renderDeferredRow = (list: DeferredList, index: number, depth: number, state: RenderState, patient = false): React.ReactNode =>
	renderChildren(list.row(index, patient) as ChakraThingNode, depth, { ...state, take: state.budget.part(`${list.id}:${index}`) });

function DeferredRows({ list, depth, state }: { list: DeferredList; depth: number; state: RenderState }) {
	const render = React.useCallback((index: number, patient: boolean) => renderDeferredRow(list, index, depth, state, patient), [list, depth, state]);
	const keys = list.keys;
	const keyOf = React.useMemo(() => (keys ? (index: number) => keys[index] ?? index : undefined), [keys]);
	return <ProgressiveRows count={list.count} rowCost={list.rowCost} placeholder={list.placeholder} render={render} keyOf={keyOf} initial={list.ready?.length} />;
}

function ChakraCarousel({ node, depth, state }: { node: Exclude<ChakraThingNode, string | number>; depth: number; state: RenderState }) {
	const children = [node.rawChildren, node.children].flat().filter((child) => child && typeof child === 'object');
	const lists = children.map(deferredListOf);
	const count = lists.reduce((total, list) => total + (list ? list.count : 1), 0);
	const { name, label, preload, loop, arrows, counter, className } = node.props || {};
	return (
		<ComponentCarousel count={count} name={name} label={label} preload={preload} loop={loop} arrows={arrows} counter={counter} className={className}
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

export const ChakraThingRenderer = React.memo(function ChakraThingRenderer({ node }: { node: ChakraThingNode }) {
	const held = useContentExecutionHeld();
	const displayOnly = React.useContext(ComponentDisplayOnly) || held;
	const mediaUrl = useSharedMediaUrl();
	const limits = useFeatureLimits();
	return React.useMemo(() => {
		const budget = new DrawBudget(limits);
		return <>{renderNode(node, 0, 0, { budget, take: budget.part(''), mediaUrl, displayOnly })}</>;
	}, [node, displayOnly, mediaUrl, limits]);
});
