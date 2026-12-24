import { setItemMakingRoom } from '~/hooks/localCache';
import { LIVE_SOURCES } from '~/schemas/liveSources';
import {
	appendChild,
	canRearrange,
	applyAttributeEdits, applyCssToStyle, canEditComponent, classText,
	duplicateNode,
	childNodePaths,
	isTemplateNode,
	nodeSettings,
	nodeTrail,
	withNodeSettings,
	isElementNode,
	isRepeated,
	moveNode,
	nodeAt,
	nodeKind,
	nodeLabel,
	nodeText,
	parentElementPath,
	removeNode,
	styleToCss,
	withEditedProps,
	TEMPLATE_NODE_ATTRIBUTE,
	updateNodeAt,
	withNodeText,
	type ComponentElementSelection
} from './componentElements';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { HEIC_IMAGE_ACCEPT } from '../Attachments/heicImage';
import React from 'react';
import { Box, Button, Checkbox, Flex, Input, Select, Switch, Text, Textarea } from '@chakra-ui/react';

import { RichTextModal } from './RichTextModal';
import { SuitePageControls } from './SuitePageControls';
import { ReusableProgramEditors } from './ReusableProgramEditors';

import { useLopu } from '~/components/Lopu/useLopu';
import { ThingAudienceControl } from '~/components/Sharing/ThingAudienceControl';
import { ThingTransferControls } from '~/components/Things/ThingTransferControls';
import { sharePathForThing } from '~/components/Sharing/audienceCore';
import { DRAWER_Z } from '../Nav/Drawer/useDrawer';
import { sanitizeArgSpecs, type ComponentArgSpec } from '../ComponentsLibrary/componentTemplate';
import { argumentError, blockArgumentNames, convertTemplatePart, withArgSpec, withArgValue, withoutArgSpec } from '../ComponentsLibrary/componentArguments';
import { ThingValueField } from '../ComponentsLibrary/ThingValueField';
import { useApi } from '~/hooks/useApi';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { THING_ARGUMENT_REQUIREMENTS, usesThingArguments } from '~/schemas/authoredControls';
import { BorderControl, CornersControl, SegmentedControl, ShadowControl, SidesControl } from './FigmaControls';
import { CssPropertyEditor, HtmlAttributeEditor, HtmlSourceEditor } from '~/components/ElementInspector/ElementInspector';
import { allowsAuthoredHtmlAttribute, authoredHtmlAttributeName, authoredHtmlPropName, BUILDER_EDIT_INERT_PROPS, HTML_ALLOWED_TAGS, HTML_VOID_TAGS } from '~/components/Kinds/htmlRenderPolicy';
import {
	blockLabel,
	blockLayout,
	canAddBlockChildren,
	collectBlockIds,
	findBlock,
	gridColumnsCss,
	gridColumnsOf,
	moveBlockRelative,
	withLayoutCss,
	removeBlock,
	updateBlock,
	type WebpageBlock,
	type WebpageBlockAlign,
	type WebpageContainerDirection,
	type WebpageMediaKind,
	type WebpageTextStyle
} from './webpageBlocks';
import type { UseWebpageDraft } from './useWebpage';

// ——— Figma-style css editing ————————————————————————————————————————————
// Every block carries a free-form `css` record (kebab property → value).
// Dedicated fields below edit well-known properties; the Custom CSS textarea
// edits the whole record. One storage model, many handles.

const TEXT_TAG_OPTIONS = ['', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'div', 'blockquote', 'pre', 'code'];

// The builder's right-side drawer: page settings + the inspector for the
// selected block. Fixed to the right viewport edge (flush top/right/bottom,
// breathing room comes from the canvas padding), sitting at the nav drawer's
// z-band so the two drawers coexist — one per side.

export const BUILDER_DRAWER_WIDTH = 320;

// ——— drag-resizable drawer width ————————————————————————————————————————
// One persisted width shared by every builder surface. The drawer's left
// edge is the drag handle; consumers (canvas padding) subscribe through
// useBuilderDrawerWidth so the page re-flows live while dragging.
const DRAWER_WIDTH_KEY = 'tt-builder-drawer-width';
const DRAWER_MIN_WIDTH = 280;
const DRAWER_MAX_WIDTH = 720;
const DRAWER_WIDTH_EVENT = 'thingtime:builder-drawer-width';

const readBuilderDrawerWidth = (): number => {
	try {
		const raw = Number(window.localStorage.getItem(DRAWER_WIDTH_KEY));
		if (Number.isFinite(raw) && raw >= DRAWER_MIN_WIDTH && raw <= DRAWER_MAX_WIDTH) return Math.round(raw);
	} catch {
		// storage unavailable — default width
	}
	return BUILDER_DRAWER_WIDTH;
};

const setBuilderDrawerWidth = (width: number) => {
	const clamped = Math.round(Math.max(DRAWER_MIN_WIDTH, Math.min(DRAWER_MAX_WIDTH, width)));
	try {
		setItemMakingRoom(window.localStorage, DRAWER_WIDTH_KEY, String(clamped));
	} catch {
		// storage unavailable — width still applies for this session
	}
	try {
		window.dispatchEvent(new CustomEvent(DRAWER_WIDTH_EVENT, { detail: clamped }));
	} catch {
		// non-browser runtimes
	}
};

export const useBuilderDrawerWidth = (): number => {
	const [width, setWidth] = React.useState(() =>
		typeof window === 'undefined' ? BUILDER_DRAWER_WIDTH : readBuilderDrawerWidth()
	);
	React.useEffect(() => {
		const onWidth = (event: Event) => {
			const next = Number((event as CustomEvent).detail);
			if (Number.isFinite(next)) setWidth(next);
		};
		window.addEventListener(DRAWER_WIDTH_EVENT, onWidth);
		return () => window.removeEventListener(DRAWER_WIDTH_EVENT, onWidth);
	}, []);
	return width;
};

// Floating reopen affordance shared by every surface with a collapsible
// builder drawer — closing the drawer must never exit the editing surface.
export const InspectorReopenPill = ({ onClick }: { onClick: () => void }) => (
	<Flex
		as="button"
		aria-label="Open the builder inspector"
		data-testid="builder-drawer-reopen"
		position="fixed"
		// clear of the DevKit bubble bottom-right
		right="84px"
		bottom="14px"
		zIndex={10120}
		alignItems="center"
		columnGap="7px"
		fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
		fontSize="12px"
		fontWeight={700}
		paddingX="12px"
		paddingY="9px"
		borderRadius="var(--tt-radius-pill, 999px)"
		background="var(--tt-card, #ffffff)"
		color="var(--tt-ink, #16161a)"
		boxShadow="var(--tt-shadow-card, 0 1px 2px rgba(0, 0, 0, 0.05))"
		cursor="pointer"
		onClick={onClick}
	>
		🧱 Inspector
	</Flex>
);

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
	<Text
		color="var(--tt-muted, #9a9aa6)"
		fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
		fontSize="10px"
		fontWeight={700}
		letterSpacing="0.12em"
		textTransform="uppercase"
		marginBottom={1}
	>
		{children}
	</Text>
);

const FieldRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
	<Flex flexDirection="column" rowGap={1}>
		<Text color="var(--tt-text, #5a5a66)" fontSize="xs" fontWeight={600}>
			{label}
		</Text>
		{children}
	</Flex>
);

// Side-by-side field pairs that WRAP instead of crushing their controls —
// a select squeezed below its min-content width wraps its own option text
// ("imag/e"). Every child gets a sane flex basis and minimum.
const FieldPair = ({ children }: { children: React.ReactNode }) => (
	<Flex columnGap={2} rowGap={2} flexWrap="wrap" sx={{ '& > *': { flex: '1 1 120px', minWidth: '120px' } }}>
		{children}
	</Flex>
);

const inputStyles = {
	size: 'sm' as const,
	border: 0,
	borderRadius: 'var(--tt-radius-sm, 8px)',
	background: 'var(--tt-surface-alt, #f5f5f7)',
	// placeholders must read as hints, never as real values
	_placeholder: { color: 'var(--tt-text, #5a5a66)' }
};

const ALIGN_OPTIONS: Array<WebpageBlockAlign | ''> = ['', 'start', 'center', 'end', 'stretch'];

// Numeric fields must NEVER rewrite what the user is typing: clamping every
// keystroke turns "3" into the minimum before "300" can exist. The raw draft
// lives here while the field is focused; the clamped value commits on blur
// or Enter.
const ClampedNumberInput = ({
	value,
	min,
	max,
	placeholder,
	onCommit,
	testId
}: {
	value: number | undefined;
	min: number;
	max: number;
	placeholder?: string;
	onCommit: (next: number | undefined) => void;
	testId?: string;
}) => {
	const [draft, setDraft] = React.useState<string | null>(null);
	const commit = (raw: string) => {
		setDraft(null);
		if (raw.trim() === '') {
			onCommit(undefined);
			return;
		}
		const numeric = Number(raw);
		if (!Number.isFinite(numeric)) return;
		onCommit(Math.max(min, Math.min(max, Math.round(numeric))));
	};
	return (
		<Input
			{...inputStyles}
			type="number"
			placeholder={placeholder}
			value={draft ?? (value === undefined ? '' : String(value))}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={(event) => commit(event.target.value)}
			onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
				if (event.key === 'Enter') (event.currentTarget as HTMLInputElement).blur();
			}}
			data-testid={testId}
		/>
	);
};

export const ArgField = ({
	spec,
	value,
	onChange
}: {
	spec: ComponentArgSpec;
	value: string | number | boolean | undefined;
	onChange: (next: string | number | boolean | undefined) => void;
}) => {
	if (spec.type === 'boolean') {
		return (
			<Flex alignItems="center" justifyContent="space-between">
				<Text color="var(--tt-text, #5a5a66)" fontSize="xs" fontWeight={600}>
					{spec.label || spec.name}
				</Text>
				<Switch isChecked={value === true || value === 'true'} onChange={(event) => onChange(event.target.checked)} size="sm" />
			</Flex>
		);
	}
	if (spec.type === 'enum') {
		return (
			<FieldRow label={spec.label || spec.name}>
				<Select {...inputStyles} value={String(value ?? spec.default ?? '')} onChange={(event) => onChange(event.target.value)}>
					{(spec.values || []).map((option) => (
						<option key={option} value={option}>
							{option}
						</option>
					))}
				</Select>
			</FieldRow>
		);
	}
	if (spec.type === 'number') {
		return (
			<FieldRow label={spec.label || spec.name}>
				<Input
					{...inputStyles}
					type="number"
					value={value === undefined ? '' : String(value)}
					onChange={(event) => onChange(event.target.value === '' ? undefined : Number(event.target.value))}
				/>
			</FieldRow>
		);
	}
	if (spec.type === 'text') {
		return (
			<FieldRow label={spec.label || spec.name}>
				<Textarea {...inputStyles} rows={3} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />
			</FieldRow>
		);
	}
	// string / color
	return (
		<FieldRow label={spec.label || spec.name}>
			<Input
				{...inputStyles}
				type={spec.type === 'color' ? 'text' : 'text'}
				placeholder={spec.default !== undefined ? String(spec.default) : undefined}
				value={String(value ?? '')}
				onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
			/>
		</FieldRow>
	);
};

// A labelled input bound to one css property on the block — commits on every
// keystroke (drafts are local, saving is explicit).
const CssField = ({
	label,
	cssKey,
	block,
	onCss,
	placeholder,
	flexBasis
}: {
	label: string;
	cssKey: string;
	block: WebpageBlock;
	onCss: (key: string, value: string) => void;
	placeholder?: string;
	flexBasis?: string;
}) => (
	<Flex flexDirection="column" rowGap={1} flex={flexBasis ? `1 1 ${flexBasis}` : '1 1 45%'} minWidth="80px">
		<Text color="var(--tt-muted, #9a9aa6)" fontSize="10px" fontWeight={600} textTransform="uppercase" letterSpacing="0.06em">
			{label}
		</Text>
		<Input
			{...inputStyles}
			value={block.css?.[cssKey] ?? ''}
			placeholder={placeholder || 'auto'}
			onChange={(event) => onCss(cssKey, event.target.value)}
			data-testid={`css-${cssKey}`}
		/>
	</Flex>
);

// The advanced Editor.js surface for a text block — the shared RichTextModal
// (the block right-click menu opens the same one from the canvas).
const RichTextEditorButton = ({
	block,
	patch
}: {
	block: WebpageBlock;
	patch: (fields: Partial<WebpageBlock>) => void;
}) => {
	const [open, setOpen] = React.useState(false);
	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="rich-text-editor-open" alignSelf="flex-start">
				📝 Rich editor (Editor.js)
			</Button>
			<RichTextModal block={block} isOpen={open} onClose={() => setOpen(false)} onApply={patch} />
		</>
	);
};

const StructuredValue = ({value,onChange,label='Action inputs'}:{value:unknown;onChange:(value:unknown)=>void;label?:string}) => {
 const encoded=value === undefined ? '' : JSON.stringify(value,null,2);
 const [draft,setDraft]=React.useState(encoded),[error,setError]=React.useState('');
 React.useEffect(()=>{setDraft(encoded);setError('');},[encoded]);
 return <><Textarea aria-label={label} value={draft} onChange={e=>{const text=e.target.value;setDraft(text);try { const parsed=text.trim() ? JSON.parse(text) : undefined;onChange(parsed);setError(''); } catch {setError('Enter valid JSON; the saved inputs stay unchanged until it is valid.');}}}/>{error && <Text role="alert" fontSize="xs">{error}</Text>}</>;
};

// Suggested in the tag picker; any other allowed tag can still be typed.
const COMMON_TAGS = ['div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'h1', 'h2', 'h3', 'h4', 'p', 'span', 'a',
	'strong', 'em', 'small', 'blockquote', 'ul', 'ol', 'li', 'img', 'figure', 'figcaption', 'button', 'input', 'label', 'textarea',
	'select', 'form', 'fieldset', 'details', 'summary', 'hr'].filter(tag => HTML_ALLOWED_TAGS.has(tag));

// The tag commits only once it names an allowed element, so a half-typed
// name never renders. The draft stays in the field while the user types.
const ElementTagPicker = ({ tag, onChange }: { tag: string; onChange: (tag: string) => void }) => {
	const listId = React.useId();
	const [draft, setDraft] = React.useState<string | null>(null);
	const typed = (draft ?? tag).trim().toLowerCase();
	return (
		<FieldRow label="Element">
			<Input {...inputStyles} aria-label="Element tag" list={listId} value={draft ?? tag} placeholder="div"
				onChange={event => {
					setDraft(event.target.value);
					const next = event.target.value.trim().toLowerCase();
					if (next && next !== tag && HTML_ALLOWED_TAGS.has(next)) onChange(next);
				}}
				onBlur={() => setDraft(null)} />
			<datalist id={listId}>{COMMON_TAGS.map(option => <option key={option} value={option} />)}</datalist>
			{typed && !HTML_ALLOWED_TAGS.has(typed) ? (
				<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs">“{typed}” is not an allowed element. The block stays a {tag}.</Text>
			) : null}
		</FieldRow>
	);
};

const FLEX_ALIGN = ['', 'flex-start', 'center', 'flex-end', 'stretch', 'baseline'];
const FLEX_JUSTIFY = ['', 'flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'];

// Friendly controls for how an element lays out its children. They only write
// block.css, so the same values stay editable in the CSS list below.
const ElementLayoutControls = ({ block, onCss, onLayout }: {
	block: WebpageBlock;
	onCss: (key: string, value: string) => void;
	onLayout: (kind: WebpageContainerDirection | null) => void;
}) => {
	const layout = blockLayout(block);
	const cssSelect = (label: string, key: string, options: string[]) => {
		const current = block.css?.[key] || '';
		// a value typed in the CSS list stays visible and selected
		const values = options.includes(current) ? options : [...options, current];
		return (
			<FieldRow label={label}>
				<Select {...inputStyles} aria-label={label} value={current} onChange={event => onCss(key, event.target.value)}>
					{values.map(option => <option key={option || 'default'} value={option}>{option || 'default'}</option>)}
				</Select>
			</FieldRow>
		);
	};
	return (
		<Flex flexDirection="column" rowGap={3}>
			<SegmentedControl label="Children layout" testIdPrefix="element-layout" value={layout?.kind || ''} onChange={next => onLayout((next || null) as WebpageContainerDirection | null)}
				options={[
					{ value: '', label: 'none', title: 'No flex or grid layout' },
					{ value: 'column', label: 'column', title: 'Stack children vertically' },
					{ value: 'row', label: 'row', title: 'Place children side by side' },
					{ value: 'grid', label: 'grid', title: 'Place children in grid cells' }
				]} />
			{layout ? <>
				<Flex flexWrap="wrap" gap={2}>
					<CssField label="Gap" cssKey="gap" block={block} onCss={onCss} placeholder="0" />
					{layout.kind === 'grid' ? (
						<Flex flexDirection="column" rowGap={1} flex="1 1 45%" minWidth="80px">
							<Text color="var(--tt-muted, #9a9aa6)" fontSize="10px" fontWeight={600} textTransform="uppercase" letterSpacing="0.06em">Columns</Text>
							<ClampedNumberInput value={gridColumnsOf(block) ?? undefined} min={1} max={Number.MAX_SAFE_INTEGER}
								placeholder={block.css?.['grid-template-columns'] || 'auto'} testId="element-grid-columns"
								onCommit={next => onCss('grid-template-columns', next ? gridColumnsCss(next) : '')} />
						</Flex>
					) : null}
				</Flex>
				{layout.kind !== 'grid' ? (
					<Checkbox size="sm" isChecked={(block.css?.['flex-wrap'] || '').startsWith('wrap')} data-testid="element-layout-wrap"
						onChange={event => onCss('flex-wrap', event.target.checked ? 'wrap' : '')}>
						Wrap onto new lines
					</Checkbox>
				) : null}
				<FieldPair>
					{cssSelect('Align items', 'align-items', FLEX_ALIGN)}
					{cssSelect('Justify content', 'justify-content', FLEX_JUSTIFY)}
				</FieldPair>
			</> : null}
		</Flex>
	);
};

const ADD_INSIDE: Array<{ label: string; node: Record<string, unknown> }> = [
	{ label: 'Text', node: { tag: 'p', children: ['Text'] } },
	{ label: 'Box', node: { tag: 'div', props: { style: { display: 'flex', gap: '8px' } }, children: [] } },
	{ label: 'Image', node: { tag: 'img', props: { src: '', alt: '' } } },
	{ label: 'Button', node: { tag: 'button', props: { type: 'button' }, children: ['Button'] } },
	{ label: 'Link', node: { tag: 'a', props: { href: '#' }, children: ['Link'] } }
];
const TEMPLATE_PROPS_ELSEWHERE = new Set(['className', 'class', 'style', TEMPLATE_NODE_ATTRIBUTE]);

// Edits one element of a saved Component's own template. The change shows at
// once everywhere the Component is drawn on this page and saves to the
// Component Thing with the page.
const TemplateElementInspector = ({ draft, component, element, onElement }: {
	draft: UseWebpageDraft;
	component: NonNullable<UseWebpageDraft['componentsByRef'][string]>;
	element: ComponentElementSelection;
	onElement?: (next: ComponentElementSelection | null) => void;
}) => {
	const user = useCurrentUser();
	const api = useApi();
	const [error, setError] = React.useState('');
	const lopu = useLopu();
	const [converting, setConverting] = React.useState(false);
	const render = component.crystal?.render;
	const node = nodeAt(render, element.path);
	const editable = !!draft.editComponentRender && canEditComponent(component, user?.id);
	const select = (path: string | null) => onElement?.(path ? { ...element, path, index: 0 } : null);
	const attempt = (edit: () => { render: unknown; path?: string | null }) => {
		if (!editable) return;
		try {
			const next = edit();
			draft.editComponentRender!(component.id, next.render);
			if (next.path !== undefined) select(next.path);
			setError('');
		} catch (problem) {
			setError(problem instanceof Error ? problem.message : 'That change did not apply.');
		}
	};
	const change = (update: (current: Record<string, any>) => Record<string, any>) => attempt(() => ({ render: updateNodeAt(render, element.path, update) }));
	const setProps = (update: (props: Record<string, any>) => Record<string, any>) =>
		change((current) => withEditedProps(current, update));
	if (!isTemplateNode(node))
		return <Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">This element is no longer in the component. Click another one.</Text>;
	const kind = nodeKind(element.path);
	const text = nodeText(node);
	const trail = nodeTrail(render, element.path);
	const inside = childNodePaths(render, element.path);
	// Built-in tt-* controls and wrappers (Shown if, Each item, Values, Use …)
	// draw no element of their own: their settings are edited as data.
	const html = isElementNode(node) && !node.tag.startsWith('tt-');
	const tag = isElementNode(node) ? node.tag : '';
	const attributes: Record<string, string> = Object.create(null);
	if (html) for (const [key, value] of Object.entries(node.props || {}))
		if (!TEMPLATE_PROPS_ELSEWHERE.has(key) && ['string', 'number', 'boolean'].includes(typeof value)) attributes[authoredHtmlAttributeName(key)] = String(value);
	const rearrange = canRearrange(render, element.path);
	// A child template part (deprecated) becomes its own Component: each
	// props.<name> it reads becomes an argument, and every place this
	// component used the part now draws its elements in place.
	const partName = kind === 'subcomponent' ? decodeURIComponent(element.path.split('.').pop() || '') : '';
	const convertPart = async () => {
		setError('');
		let converted: ReturnType<typeof convertTemplatePart>;
		try {
			converted = convertTemplatePart(render, partName);
		} catch (problem) {
			setError(problem instanceof Error ? problem.message : 'This part could not be turned into a Component.');
			return;
		}
		const name = `${component.crystal?.name || 'Component'} · ${partName}`;
		setConverting(true);
		try {
			if (usesThingArguments(converted.component)) await requireThingtimeCapability('api.things', THING_ARGUMENT_REQUIREMENTS['api.things']);
			const resp: any = await api.v1.things.create({ thingtime: ['component'], crystal: { name, render: converted.component.render, ...(converted.component.args.length ? { args: converted.component.args } : {}) }, acl: ['tt:user'] });
			if (!resp?.ok) throw new Error(resp?.error || 'The new Component was not saved.');
			draft.editComponentRender!(component.id, converted.render);
			select(null);
			const args = converted.component.args.map((arg) => arg.name);
			lopu({ status: 'success', title: `Saved “${name}” as its own Component`, description: `${args.length ? `Arguments: ${args.join(', ')}. ` : ''}${converted.uses ? `${converted.uses} place${converted.uses === 1 ? '' : 's'} in this component now draw${converted.uses === 1 ? 's' : ''} its elements directly. ` : ''}Save to keep this component's change.` });
		} catch (problem) {
			setError(problem instanceof Error ? problem.message : 'The new Component was not saved.');
		} finally {
			setConverting(false);
		}
	};
	return (
		<Flex direction="column" gap={3} data-testid="component-element-inspector">
			<Flex as="nav" aria-label="Element path" wrap="wrap" alignItems="center" gap={1}>
				<Button size="xs" variant="ghost" onClick={() => select(null)}>{component.crystal?.name || 'Component'}</Button>
				{trail.map((path) => (
					<React.Fragment key={path}>
						<Text as="span" color="var(--tt-muted, #9a9aa6)" fontSize="xs" aria-hidden>›</Text>
						<Button size="xs" variant={path === element.path ? 'solid' : 'ghost'} aria-current={path === element.path ? 'true' : undefined}
							onClick={() => select(path)}>{nodeLabel(nodeAt(render, path))}</Button>
					</React.Fragment>
				))}
			</Flex>
			<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)" lineHeight="1.6">
				{kind === 'subcomponent' ? 'Subcomponent: every place this component draws it shows your change.' : kind === 'root' ? 'The outer element of this component.' : html ? 'Element of this component.' : 'Part of this component that draws no box of its own; edit its settings below.'}
				{isRepeated(element.path) ? ' It is drawn once for each item, so an edit changes every copy.' : ''}
				{editable ? ' Changes save to the component with Save.' : draft.editComponentRender ? ` This component belongs to @${component.author?.username || 'someone else'}; make your own copy to edit it.` : ' Components cannot be edited from this draft.'}
			</Text>
			<Box as="fieldset" disabled={!editable} minW={0} border={0} p={0}>
				<Flex direction="column" gap={3}>
					{!html ? (
						<FieldRow label="Settings">
							<StructuredValue key={element.path} label="Element settings" value={nodeSettings(node)}
								onChange={(value) => change((current) => withNodeSettings(current, value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {}))} />
						</FieldRow>
					) : <>
					<ElementTagPicker key={element.path} tag={tag} onChange={(next) => change((current) => ({ ...current, tag: next }))} />
					{text !== null && !HTML_VOID_TAGS.has(tag) ? (
						<FieldRow label="Text">
							<Textarea {...inputStyles} aria-label="Element text" value={text} onChange={(event) => change((current) => withNodeText(current, event.target.value))} />
							<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">Words in {'{ }'} show data, such as {'{item.text}'}.</Text>
						</FieldRow>
					) : null}
					<FieldRow label="Class">
						{classText(node.props) === null ? (
							<Text fontSize="xs" color="var(--tt-text, #5a5a66)">Set by a binding, so it is not edited here.</Text>
						) : (
							<Input {...inputStyles} aria-label="Element class" value={classText(node.props) ?? ''}
								onChange={(event) => setProps((props) => ({ ...props, class: undefined, className: event.target.value }))} />
						)}
					</FieldRow>
					<HtmlAttributeEditor
						key={`${element.path}-attributes`}
						tagName={tag}
						primaryAttributes={['title', ...(tag === 'a' ? ['href', 'target', 'rel', 'aria-label'] : []), ...(tag === 'img' ? ['src', 'alt'] : [])]}
						inputLabelPrefix="Element"
						showRestricted
						isAllowed={(name) => name !== 'style' && allowsAuthoredHtmlAttribute(authoredHtmlPropName(name), tag)}
						value={attributes}
						onChange={(next) =>
							setProps((props) => applyAttributeEdits(props, attributes, next, authoredHtmlPropName))
						}
					/>
					<CssPropertyEditor key={`${element.path}-css`} value={styleToCss(node.props?.style)} tagName={tag}
						onChange={(css) => setProps((props) => ({ ...props, style: applyCssToStyle(props.style, css) }))} />
					</>}
					{inside.length ? (
						<FieldRow label="Inside">
							<Flex direction="column" alignItems="stretch" gap={0}>
								{inside.map((path) => (
									<Button key={path} size="sm" variant="ghost" justifyContent="flex-start" fontWeight="normal" onClick={() => select(path)}>
										{nodeLabel(nodeAt(render, path))}
									</Button>
								))}
							</Flex>
						</FieldRow>
					) : null}
					<Flex wrap="wrap" gap={1}>
						<Button size="sm" variant="ghost" isDisabled={!parentElementPath(render, element.path)} onClick={() => select(parentElementPath(render, element.path))}>Select parent</Button>
						<Button size="sm" variant="ghost" isDisabled={!rearrange} onClick={() => attempt(() => moveNode(render, element.path, -1))}>Move up</Button>
						<Button size="sm" variant="ghost" isDisabled={!rearrange} onClick={() => attempt(() => moveNode(render, element.path, 1))}>Move down</Button>
						<Button size="sm" variant="ghost" isDisabled={!rearrange} onClick={() => attempt(() => ({ render: duplicateNode(render, element.path) }))}>Duplicate</Button>
						<Button size="sm" variant="ghost" color="var(--tt-danger, #c53030)" isDisabled={!rearrange}
							onClick={() => attempt(() => ({ render: removeNode(render, element.path), path: parentElementPath(render, element.path) }))}>Delete</Button>
					</Flex>
					{isElementNode(node) && !HTML_VOID_TAGS.has(tag) ? (
						<FieldRow label="Add inside">
							<Flex wrap="wrap" gap={1}>
								{ADD_INSIDE.map((option) => (
									<Button key={option.label} size="sm" variant="ghost" background="var(--tt-surface-alt, #f1f1f4)" onClick={() => attempt(() => appendChild(render, element.path, structuredClone(option.node)))}>{option.label}</Button>
								))}
							</Flex>
						</FieldRow>
					) : null}
				</Flex>
			</Box>
			{partName && editable ? (
				<Flex direction="column" gap={1}>
					<Button size="sm" variant="ghost" background="var(--tt-surface-alt, #f1f1f4)" alignSelf="flex-start" isLoading={converting}
						data-testid="convert-template-part" onClick={convertPart}>Make its own Component</Button>
					<Text fontSize="xs" color="var(--tt-muted, #9a9aa6)" lineHeight="1.6">
						Template parts are retired. This saves the part as a Component whose arguments are the props it reads, and draws it here as ordinary elements.
					</Text>
				</Flex>
			) : null}
			{error ? <Text role="alert" fontSize="xs" color="var(--tt-danger, #c53030)">{error}</Text> : null}
		</Flex>
	);
};

const KNOWN_HINTS = new Set(['string', 'text', 'number', 'boolean', 'enum', 'color']);

// Names a new argument, refusing names that clash or cannot be read as {name}.
const AddArgument = ({ taken, onAdd, testId }: { taken: string[]; onAdd: (name: string) => void; testId: string }) => {
	const [name, setName] = React.useState('');
	const problem = name ? argumentError(name, taken) : null;
	const add = () => {
		if (!name || problem) return;
		onAdd(name);
		setName('');
	};
	return (
		<Flex direction="column" gap={1}>
			<Flex gap={2}>
				<Input {...inputStyles} placeholder="New argument name" aria-label="New argument name" data-testid={`${testId}-name`} value={name}
					onChange={(event) => setName(event.target.value.trim())}
					onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), add())} />
				<Button size="sm" variant="ghost" background="var(--tt-surface-alt, #f1f1f4)" flexShrink={0} isDisabled={!name || !!problem} onClick={add} data-testid={`${testId}-add`}>
					Add argument
				</Button>
			</Flex>
			{problem ? <Text fontSize="xs" color="var(--tt-text, #5a5a66)">{problem}</Text> : null}
		</Flex>
	);
};

// The arguments a Component takes, and this block's value for each. The
// Component's owner can name new ones and remove them here; each value is
// any Thing value.
const ComponentArgumentsSection = ({ draft, block, component, specs, patch }: {
	draft: UseWebpageDraft;
	block: WebpageBlock;
	component: NonNullable<UseWebpageDraft['componentsByRef'][string]>;
	specs: ComponentArgSpec[];
	patch: (fields: Partial<WebpageBlock>) => void;
}) => {
	const user = useCurrentUser();
	const canDefine = !!draft.editComponentArgs && canEditComponent(component, user?.id);
	const saved = (component.crystal?.savedArgs || {}) as Record<string, unknown>;
	const own = (name: string) => Object.prototype.hasOwnProperty.call(block.args || {}, name);
	const valueOf = (spec: ComponentArgSpec) => (own(spec.name) ? block.args![spec.name] : saved[spec.name] ?? spec.default ?? '');
	const setValue = (name: string, value: unknown) => patch({ args: withArgValue(block.args, name, value) });
	const define = (next: ComponentArgSpec[]) => draft.editComponentArgs!(component.id, next);
	return (
		<Flex flexDirection="column" rowGap={3} data-testid="component-arguments">
			<Eyebrow>Arguments</Eyebrow>
			<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
				{specs.length ? 'Values this block gives the component. The component shows each one where it reads {name}.' : 'This component takes no arguments yet.'}
				{canDefine ? ' Arguments you add or remove save to the component with Save.' : ''}
			</Text>
			{specs.map((spec) => {
				const bound = Object.prototype.hasOwnProperty.call(block.argBindings || {}, spec.name);
				const title = spec.label || spec.name;
				return (
					<Flex key={spec.name} direction="column" gap={1} data-testid={`component-argument-${spec.name}`}>
						{spec.type && KNOWN_HINTS.has(spec.type) && !bound ? (
							<ArgField spec={spec} value={valueOf(spec) as string | number | boolean | undefined} onChange={(next) => setValue(spec.name, next)} />
						) : !bound ? (
							<ThingValueField label={`{${spec.name}}${spec.label ? ` · ${spec.label}` : ''}`} path={spec.name} value={valueOf(spec)} onChange={(next) => setValue(spec.name, next)} />
						) : (
							<FieldRow label={title}>
								<Input {...inputStyles} aria-label={`Parent data binding for ${title}`}
									placeholder="{item.id}" value={String(block.argBindings?.[spec.name] ?? '')}
									onChange={(event) => patch({ argBindings: { ...block.argBindings, [spec.name]: event.target.value } })} />
							</FieldRow>
						)}
						<Flex wrap="wrap" gap={1} alignItems="center">
							<Checkbox size="sm" minHeight="32px" isChecked={bound}
								onChange={(event) => {
									const argBindings = { ...block.argBindings };
									if (event.target.checked) argBindings[spec.name] = '';
									else delete argBindings[spec.name];
									patch({ argBindings });
								}}
							>Use parent data</Checkbox>
							{own(spec.name) ? <Button size="sm" variant="ghost" onClick={() => setValue(spec.name, undefined)}>Use component's value</Button> : null}
							{canDefine ? <Button size="sm" variant="ghost" color="var(--tt-danger, #c53030)" onClick={() => define(withoutArgSpec(specs, spec.name))}>Remove argument</Button> : null}
						</Flex>
					</Flex>
				);
			})}
			{canDefine ? <AddArgument testId="component-argument" taken={specs.map((spec) => spec.name)} onAdd={(name) => define(withArgSpec(specs, name))} /> : null}
		</Flex>
	);
};

// Arguments on an element, text or container block: named values the block
// and everything inside it read as {name}.
const BlockArgumentsSection = ({ block, patch }: { block: WebpageBlock; patch: (fields: Partial<WebpageBlock>) => void }) => {
	const names = blockArgumentNames(block.args);
	return (
		<Flex flexDirection="column" rowGap={3} data-testid="block-arguments">
			<Eyebrow>Arguments</Eyebrow>
			<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
				Values this block and everything inside it can show as {'{name}'} or read as a path such as {'{person.name}'}.
			</Text>
			{names.map((name) => (
				<ThingValueField key={name} label={`{${name}}`} path={name} value={block.args![name]} testId={`block-argument-${name}`}
					onChange={(next) => patch({ args: withArgValue(block.args, name, next) })}
					onRemove={() => patch({ args: withArgValue(block.args, name, undefined) })} />
			))}
			<AddArgument testId="block-argument" taken={names} onAdd={(name) => patch({ args: withArgValue(block.args, name, '') })} />
		</Flex>
	);
};

const BlockInspector = ({
	draft,
	block,
	onDeselect,
	onUploadToBlock,
	element,
	onElement,
 allowDataSources = true
}: {
	element?: ComponentElementSelection | null;
	onElement?: (next: ComponentElementSelection | null) => void;
	allowDataSources?: boolean;
	draft: UseWebpageDraft;
	block: WebpageBlock;
	onDeselect: () => void;
	// wired to the builder chrome's uploader — the inspector's Upload button
	// sends files AT this block (media blocks swap src in place)
	onUploadToBlock?: (blockId: string, files: File[]) => void;
}) => {
	const uploadInputRef = React.useRef<HTMLInputElement | null>(null);
	const patch = (fields: Partial<WebpageBlock>) => draft.setBlocks(updateBlock(draft.blocks, block.id, fields));
	const setCss = (key: string, value: string) => {
		const css = { ...(block.css || {}) };
		if (!value.trim()) delete css[key];
		else css[key] = value;
		patch({ css: Object.keys(css).length ? css : undefined });
	};
	const [mediaUrlEditor, setMediaUrlEditor] = React.useState<string | null>(null);
	const isMediaElement = block.type === 'element' && ['img', 'video', 'audio'].includes(block.tag || '');
 const canEditAttribute = (name: string) => name !== 'style' && name !== 'data-tt-action-inputs' &&
  (name !== 'src' || !isMediaElement) && allowsAuthoredHtmlAttribute(authoredHtmlPropName(name), block.tag);
 const storedAttributeNames: Record<string, string> = Object.create(null);
 const elementAttributeValues: Record<string, string> = Object.create(null);
 if (block.type === 'element') for (const [key, value] of Object.entries(block.props || {})) {
  const name = authoredHtmlAttributeName(key);
  if (canEditAttribute(name) && ['string', 'number', 'boolean'].includes(typeof value)) {
   elementAttributeValues[name] = String(value);
   storedAttributeNames[name] = key;
  }
 }

	const component = block.type === 'component' ? draft.componentsByRef[block.component || ''] : null;
	const specs = React.useMemo(() => sanitizeArgSpecs(component?.crystal?.args), [component?.crystal?.args]);
	const ownBlockIds = React.useMemo(() => collectBlockIds([block]), [block]);

	return (
		<Flex flexDirection="column" rowGap={3}>
			<Flex alignItems="center" justifyContent="space-between" columnGap={2}>
				<Eyebrow>Selected block · {blockLabel(block, component?.crystal?.name)}</Eyebrow>
				<Flex columnGap={1} flexShrink={0}>
					{([-1, 1] as const).map((delta) => (
						<Box
							key={delta}
							as="button"
							aria-label={delta === -1 ? 'Move block up' : 'Move block down'}
							data-testid={delta === -1 ? 'builder-move-up' : 'builder-move-down'}
							color="var(--tt-muted, #9a9aa6)"
							fontSize="13px"
							lineHeight="1"
							paddingX="5px"
							paddingY="3px"
							borderRadius="var(--tt-radius-xs, 6px)"
							background="var(--tt-surface-alt, #f5f5f7)"
							cursor="pointer"
							_hover={{ color: 'var(--tt-ink, #16161a)', background: 'var(--tt-surface-hover, #ececee)' }}
							onClick={() => draft.setBlocks(moveBlockRelative(draft.blocks, block.id, delta))}
						>
							{delta === -1 ? '↑' : '↓'}
						</Box>
					))}
				</Flex>
				{block.type !== 'native' ? (
					<Box
						as="button"
						aria-label="Delete block"
						data-testid="builder-delete-block"
						color="var(--tt-danger, #d6455a)"
						fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
						fontSize="11px"
						fontWeight={700}
						cursor="pointer"
						_hover={{ textDecoration: 'underline' }}
						onClick={() => {
							draft.setBlocks(removeBlock(draft.blocks, block.id));
							onDeselect();
						}}
					>
						delete
					</Box>
				) : null}
			</Flex>

			{block.type === 'native' ? (
				<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
					🔒 This is the built-in {block.native} screen. It can be moved between your blocks but not deleted — reset the page to
					discard your customisations.
				</Text>
			) : null}


   {['element', 'collection', 'condition'].includes(block.type) ? <>
    {block.type === 'element' ? <>
     <ElementTagPicker key={block.id} tag={block.tag || 'div'} onChange={tag => patch({ tag })} />
     {block.value === undefined ? <FieldRow label="Text"><Textarea {...inputStyles} aria-label="Block text" value={block.text || ''} onChange={e => patch({ text: e.target.value })} /></FieldRow>
      // A text run expanded from a Component: plain text, or one ttExpr / ttCount / ttArg.
      : typeof block.value === 'string' ? <FieldRow label="Value"><Textarea {...inputStyles} aria-label="Block value" value={block.value} onChange={e => patch({ value: e.target.value })} /></FieldRow>
      : <FieldRow label="Value"><StructuredValue key={`${block.id}-value`} label="Block value" value={block.value} onChange={value => value !== undefined && patch({ value })} /></FieldRow>}
     {block.wrap ? <FieldRow label={'ttUse' in block.wrap ? 'Child template use' : 'ttSlot' in block.wrap ? 'Slot' : 'Named values'}>
      <StructuredValue key={`${block.id}-wrap`} label="Block wrap" value={block.wrap} onChange={value => value && typeof value === 'object' && patch({ wrap: value as typeof block.wrap })} />
     </FieldRow> : null}
     {block.tag?.startsWith('tt-') ? ['name', 'placeholder', 'defaultValue', 'href', 'src', 'alt', 'title', 'type', 'data-tt-action'].map(key => <FieldRow key={key} label={key}>
      <Input {...inputStyles} aria-label={`Element ${key}`} value={String(block.props?.[key] ?? '')} onChange={event => patch({ props: { ...block.props, [key]: event.target.value } })} />
     </FieldRow>) : <HtmlAttributeEditor
      key={block.id}
      tagName={block.tag || 'div'}
      primaryAttributes={[
       'title',
       ...(['input', 'button', 'select', 'textarea'].includes(block.tag || '') ? ['name'] : []),
       ...(['input', 'textarea'].includes(block.tag || '') ? ['placeholder', 'value'] : []),
       ...(block.tag === 'select' ? ['value'] : []),
       ...(['input', 'textarea', 'select'].includes(block.tag || '') ? ['defaultvalue'] : []),
       ...(block.tag === 'input' && ['checkbox', 'radio'].includes(String(block.props?.type || '')) ? ['checked', 'defaultchecked'] : []),
       ...(['input', 'button'].includes(block.tag || '') ? ['type'] : []),
       ...(block.tag === 'a' ? ['href', 'target', 'rel', 'aria-label'] : []),
       ...(block.tag === 'img' ? ['alt'] : []),
       'data-tt-action'
      ]}
      inputLabelPrefix="Element"
      showRestricted
      isAllowed={canEditAttribute}
      note={name => BUILDER_EDIT_INERT_PROPS.includes(authoredHtmlPropName(name)) ? 'Off while you edit here. It applies in View and on the live page.' : undefined}
      value={elementAttributeValues}
      onChange={next => {
       const props = { ...block.props };
       for (const name of Object.keys(elementAttributeValues)) if (!Object.prototype.hasOwnProperty.call(next, name)) delete props[storedAttributeNames[name]];
       for (const [name, value] of Object.entries(next)) {
        if (Object.prototype.hasOwnProperty.call(elementAttributeValues, name) && elementAttributeValues[name] === value) continue;
        const key = storedAttributeNames[name] || authoredHtmlPropName(name);
        if (props[key] != null && typeof props[key] === 'object') continue;
        props[key] = value;
       }
       patch({ props });
      }}
     />}
     <FieldRow label="Action inputs"><StructuredValue key={block.id} value={block.props?.['data-tt-action-inputs']} onChange={value=>patch({props:{...block.props,'data-tt-action-inputs':value}})} /></FieldRow>
    </> : null}
    {isMediaElement ? <>
     <FieldRow label="Upload media">
      <Button size="sm" isDisabled={!onUploadToBlock} onClick={() => uploadInputRef.current?.click()}>Upload file</Button>
      <input ref={uploadInputRef} type="file" accept={block.tag === 'img' ? `image/*,${HEIC_IMAGE_ACCEPT}` : `${block.tag}/*`} style={{display:'none'}} onChange={event => { const files=Array.from(event.target.files || []); if(files.length) onUploadToBlock?.(block.id,files); event.target.value=''; }} />
     </FieldRow>
     <Button type="button" size="sm" alignSelf="start" variant="ghost" aria-expanded={mediaUrlEditor === block.id}
      onClick={() => setMediaUrlEditor(mediaUrlEditor === block.id ? null : block.id)}>
      {mediaUrlEditor === block.id ? 'Hide URL option' : 'Use URL instead'}
     </Button>
     {mediaUrlEditor === block.id ? <FieldRow label="Image or media URL">
      <Input {...inputStyles} aria-label="Element src" value={String(block.props?.src ?? '')} onChange={e => patch({ props: { ...block.props, src: e.target.value } })} />
     </FieldRow> : null}
    </> : null}
    {block.type === 'element' && block.format ? <>
     <FieldRow label="Formatted value path"><Input {...inputStyles} value={String(block.format.arg || '')} onChange={e => patch({ format: { ...block.format, arg: e.target.value } })} /></FieldRow>
     <FieldRow label="Format"><Input {...inputStyles} value={String(block.format.kind || '')} onChange={e => patch({ format: { ...block.format, kind: e.target.value } })} /></FieldRow>
    </> : null}
    {block.type === 'collection' ? <>
     {['itemsPath', 'label', 'empty', 'filterPath', 'filterValue', 'totalPath', 'selectedKey', 'itemKey', 'countStateKey'].map(key => <FieldRow key={key} label={key}>
      <Input {...inputStyles} aria-label={`Collection ${key}`} value={String(block.props?.[key] ?? '')} onChange={e => patch({ props: { ...block.props, [key]: e.target.value } })} />
     </FieldRow>)}
     <FieldRow label="Collection source"><StructuredValue key={`${block.id}-collection-source`} value={block.props?.source} onChange={value => patch({ props: { ...block.props, source: value } })} /></FieldRow>
     <FieldRow label="Reveal selected"><Select {...inputStyles} aria-label="Reveal selected" value={block.props?.revealSelected === true ? 'yes' : 'no'} onChange={e => patch({ props: { ...block.props, revealSelected: e.target.value === 'yes' } })}><option value="no">No</option><option value="yes">Yes</option></Select></FieldRow>
     <FieldRow label="Default page size"><Select {...inputStyles} aria-label="Default page size" value={String(block.props?.size ?? 'all')} onChange={e => patch({ props: { ...block.props, size: ['all','infinite'].includes(e.target.value) ? e.target.value : Number(e.target.value) } })}>
      <option value="all">Show all</option><option value="5">5</option><option value="10">10</option><option value="15">15</option><option value="20">20</option><option value="infinite">Infinite scrolling</option>
     </Select></FieldRow>
     <Text fontSize="xs">Child blocks are the editable template for every result.</Text>
    </> : null}
    {block.type === 'condition' ? <>
     <FieldRow label="Value path"><Input {...inputStyles} aria-label="Condition path" value={String(block.condition?.arg || '')} onChange={e => patch({ condition: { ...block.condition, arg: e.target.value } })} /></FieldRow>
     <FieldRow label="Equals">{typeof block.condition?.equals === 'boolean' ?
      <Select {...inputStyles} aria-label="Condition equals" value={String(block.condition.equals)} onChange={e=>patch({condition:{...block.condition,equals:e.target.value==='true'}})}><option value="true">true</option><option value="false">false</option></Select> :
      <Input {...inputStyles} aria-label="Condition equals" type={typeof block.condition?.equals==='number' ? 'number' : 'text'} placeholder={block.condition?.equals===null ? 'null' : 'Truthy when blank'} value={String(block.condition?.equals ?? '')} onChange={e => patch({ condition: { ...block.condition, equals: e.target.value === '' ? undefined : typeof block.condition?.equals==='number' ? Number(e.target.value) : e.target.value } })} />}</FieldRow>
    </> : null}
   </> : null}
   {allowDataSources ? block.source ? <>
    <FieldRow label="Data Action"><Input {...inputStyles} value={block.source.action} onChange={e=>patch({source:{...block.source!,action:e.target.value}})} /></FieldRow>
    <FieldRow label="Refresh"><Select {...inputStyles} value={block.source.refresh || 'load'} onChange={e=>patch({source:{...block.source!,refresh:e.target.value as 'load'|'manual'|'interval'|'live',...(e.target.value==='live'&&!block.source!.stream?{stream:LIVE_SOURCES[0]}:{})}})}><option value="load">After actions</option><option value="manual">On page load</option><option value="interval">Timed refresh</option><option value="live">Live updates</option></Select></FieldRow>
    {block.source.refresh === 'interval' ? <FieldRow label="Refresh interval (ms)"><Input {...inputStyles} type="number" value={block.source.intervalMs || 15000} onChange={e=>patch({source:{...block.source!,intervalMs:Number(e.target.value)}})} /></FieldRow> : null}
   </> : <Button size="sm" onClick={()=>patch({source:{action:'',refresh:'load'}})}>Bind data Action</Button> : null}
			{block.type === 'text' ? (
				<>
					{block.html ? (
						<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
							✍️ Click this block on the canvas to edit inline with the full Editor.js editor (headings, lists, tables…) — or open the advanced editor below.
						</Text>
					) : (
						<FieldRow label="Text">
							<Textarea {...inputStyles} aria-label="Block text" rows={4} value={block.text || ''} onChange={(event) => patch({ text: event.target.value })} />
						</FieldRow>
					)}
					<RichTextEditorButton block={block} patch={patch} />
					<FieldPair>
						<FieldRow label="Style">
							<Select {...inputStyles} value={block.style || 'body'} onChange={(event) => patch({ style: event.target.value as WebpageTextStyle })}>
								<option value="body">body</option>
								<option value="heading">heading</option>
								<option value="eyebrow">eyebrow</option>
							</Select>
						</FieldRow>
						<FieldRow label="Tag">
							<Select {...inputStyles} value={block.tag || ''} onChange={(event) => patch({ tag: event.target.value || undefined })}>
								{TEXT_TAG_OPTIONS.map((tag) => (
									<option key={tag || 'auto'} value={tag}>
										{tag || 'auto'}
									</option>
								))}
							</Select>
						</FieldRow>
					</FieldPair>
					<FieldRow label="Link (https, /path, mailto:, tel:) — makes this text a button">
						<Input
							{...inputStyles}
							value={block.href || ''}
							placeholder="/register"
							onChange={(event) => patch({ href: event.target.value || undefined })}
							data-testid="text-block-href"
						/>
					</FieldRow>
					<Flex flexWrap="wrap" gap={2}>
						<CssField label="Font size" cssKey="font-size" block={block} onCss={setCss} placeholder="16px" />
						<CssField label="Weight" cssKey="font-weight" block={block} onCss={setCss} placeholder="400" />
						<CssField label="Line height" cssKey="line-height" block={block} onCss={setCss} placeholder="1.65" />
						<CssField label="Letter spacing" cssKey="letter-spacing" block={block} onCss={setCss} placeholder="0" />
						<CssField label="Color" cssKey="color" block={block} onCss={setCss} placeholder="#16161a" />
						<CssField label="Font family" cssKey="font-family" block={block} onCss={setCss} placeholder="inherit" />
					</Flex>
					<SegmentedControl
						label="Text align"
						value={block.css?.['text-align'] || ''}
						onChange={(next) => setCss('text-align', next)}
						testIdPrefix="text-align"
						options={[
							{ value: 'left', label: '⇤', title: 'Align left' },
							{ value: 'center', label: '↔', title: 'Align center' },
							{ value: 'right', label: '⇥', title: 'Align right' },
							{ value: 'justify', label: '☰', title: 'Justify' }
						]}
					/>
				</>
			) : null}

			{block.type === 'media' ? (
				<>
					<FieldRow label="Media">
						<Flex columnGap={2} alignItems="center">
							<Button
								size="sm"
								flexShrink={0}
								onClick={() => uploadInputRef.current?.click()}
								isDisabled={!onUploadToBlock}
								data-testid="media-upload-button"
							>
								⬆️ Upload file
							</Button>
							<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.4">
								or paste (⌘/Ctrl+V), drop a file on the block, or set a URL below
							</Text>
						</Flex>
						<Box
							as="input"
							type="file"
							accept={`image/*,video/*,audio/*,${HEIC_IMAGE_ACCEPT}`}
							display="none"
							ref={uploadInputRef}
							data-testid="media-upload-input"
							onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
								const files = Array.from(event.target.files || []);
								if (files.length && onUploadToBlock) onUploadToBlock(block.id, files);
								event.target.value = '';
							}}
						/>
					</FieldRow>
					<FieldRow label="…or media URL (https or /path)">
						<Input
							{...inputStyles}
							value={block.src || ''}
							placeholder="https://…/image.png"
							onChange={(event) => patch({ src: event.target.value.trim() })}
							data-testid="media-src-input"
						/>
					</FieldRow>
					<FieldPair>
						<FieldRow label="Kind">
							<Select {...inputStyles} value={block.media || 'image'} onChange={(event) => patch({ media: event.target.value as WebpageMediaKind })}>
								<option value="image">image</option>
								<option value="video">video</option>
								<option value="audio">audio</option>
							</Select>
						</FieldRow>
						<FieldRow label="Alt text">
							<Input {...inputStyles} value={block.alt || ''} onChange={(event) => patch({ alt: event.target.value || undefined })} />
						</FieldRow>
					</FieldPair>
				</>
			) : null}

			{block.type === 'html' ? (
				<HtmlSourceEditor key={block.id} label="HTML source (sanitized before rendering)"
					value={block.html || ''} onChange={html => patch({ html })} />
			) : null}

			{block.type === 'element' && canAddBlockChildren(block) ? (
				<ElementLayoutControls block={block} onCss={setCss} onLayout={kind => patch({ css: withLayoutCss(block.css, kind) })} />
			) : null}

			{block.type === 'container' ? (
				<>
					<FieldRow label="Direction">
						<Select
							{...inputStyles}
							value={block.direction || 'column'}
							onChange={(event) => patch({ direction: event.target.value as WebpageContainerDirection })}
						>
							<option value="column">column</option>
							<option value="row">row</option>
							<option value="grid">grid</option>
						</Select>
					</FieldRow>
					<FieldRow label="Gap">
						<ClampedNumberInput value={block.gap ?? 4} min={0} max={12} onCommit={(next) => patch({ gap: next ?? 4 })} testId="container-gap" />
					</FieldRow>
					{block.direction === 'grid' ? (
						<FieldRow label="Columns">
							<ClampedNumberInput value={block.columns ?? 2} min={1} max={6} onCommit={(next) => patch({ columns: next ?? 2 })} testId="container-columns" />
						</FieldRow>
					) : null}
				</>
			) : null}

			{block.type === 'component' ? (
				<>
     {component && element?.blockId === block.id ? (
      <TemplateElementInspector draft={draft} component={component} element={element} onElement={onElement} />
     ) : component?.crystal?.render ? (
      <Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
       Click inside this component to select one of its elements and edit it here.
      </Text>
     ) : null}

					<Text color="var(--tt-muted, #9a9aa6)" fontFamily="var(--tt-font-mono, ui-monospace, monospace)" fontSize="10px">
						🧩 {block.component}
					</Text>
					{component ? <ComponentArgumentsSection draft={draft} block={block} component={component} specs={specs} patch={patch} /> : null}
				</>
			) : null}

			{block.type !== 'component' && block.type !== 'native' ? <BlockArgumentsSection block={block} patch={patch} /> : null}

			<ReusableProgramEditors blockIds={ownBlockIds} />

			{block.type !== 'native' ? (
				<>
					<Box borderTop="1px solid" borderColor="var(--tt-border-light, #f0f0f2)" paddingTop={3}>
						<Eyebrow>Layout</Eyebrow>
						<Flex flexDirection="column" rowGap={3}>
							<FieldPair>
								<FieldRow label="Align">
									<Select
										{...inputStyles}
										value={block.align || ''}
										onChange={(event) => patch({ align: (event.target.value || undefined) as WebpageBlockAlign | undefined })}
									>
										{ALIGN_OPTIONS.map((option) => (
											<option key={option || 'auto'} value={option}>
												{option || 'auto'}
											</option>
										))}
									</Select>
								</FieldRow>
								<FieldRow label="Max width (px)">
									<ClampedNumberInput
										value={block.maxWidth}
										min={120}
										max={1680}
										placeholder="auto"
										onCommit={(next) => patch({ maxWidth: next })}
										testId="block-max-width"
									/>
								</FieldRow>
							</FieldPair>
							<Flex flexWrap="wrap" gap={2}>
								<CssField label="Width" cssKey="width" block={block} onCss={setCss} />
								<CssField label="Height" cssKey="height" block={block} onCss={setCss} />
								<CssField label="Min width" cssKey="min-width" block={block} onCss={setCss} />
								<CssField label="Min height" cssKey="min-height" block={block} onCss={setCss} />
							</Flex>
							<SidesControl key={`${block.id}-padding`} label="Padding" value={block.css?.padding} onChange={(next) => setCss('padding', next)} testIdPrefix="padding" />
							<SidesControl key={`${block.id}-margin`} label="Margin" value={block.css?.margin} onChange={(next) => setCss('margin', next)} testIdPrefix="margin" />
						</Flex>
					</Box>
					<Box borderTop="1px solid" borderColor="var(--tt-border-light, #f0f0f2)" paddingTop={3}>
						<Eyebrow>Appearance</Eyebrow>
						<Flex flexDirection="column" rowGap={3}>
							<Flex flexWrap="wrap" gap={2}>
								<CssField label="Background" cssKey="background" block={block} onCss={setCss} placeholder="transparent" />
								<CssField label="Opacity" cssKey="opacity" block={block} onCss={setCss} placeholder="1" />
							</Flex>
							<CornersControl
								key={`${block.id}-radius`}
								label="Corner radius"
								value={block.css?.['border-radius']}
								onChange={(next) => setCss('border-radius', next)}
								testIdPrefix="radius"
							/>
							<BorderControl value={block.css?.border} onChange={(next) => setCss('border', next)} testIdPrefix="border" />
							<ShadowControl value={block.css?.['box-shadow']} onChange={(next) => setCss('box-shadow', next)} testIdPrefix="shadow" />
						</Flex>
					</Box>
					<Box borderTop="1px solid" borderColor="var(--tt-border-light, #f0f0f2)" paddingTop={3}>
						<CssPropertyEditor key={block.id} value={block.css} tagName={block.tag} onChange={css => patch({ css: Object.keys(css).length ? css : undefined })} />
					</Box>
				</>
			) : null}
		</Flex>
	);
};

export const BuilderDrawer = (props: {
 onSelectBlock?: (id: string) => void;
 allowedBlockTypes?: readonly WebpageBlock['type'][];
 allowDataSources?: boolean;
	helpText?: string;
	hideTransfer?: boolean;
	footerSpace?: string;
	title: string;
	draft: UseWebpageDraft;
	selectedId: string | null;
	onDeselect: () => void;
	onClose: () => void;
	// standalone pages can publish + get a /p/ link; site pages stay personal
	mode: 'page' | 'site';
	pageName: string;
	onPageName: (next: string) => void;
	audienceAcl: string[];
	onAudienceAcl: (next: string[]) => void;
	// the page's "Fill the screen" setting; hosts that never draw one omit it
	fillScreen?: boolean;
	onFillScreen?: (next: boolean) => void;
	onSaved?: (id: string) => void;
	// dual-region site editing (page + global drafts share one drawer):
	// onSaveAll saves every dirty draft, anyDirty drives the Save state, and
	// regionLabel names the region the selected block lives in
	onSaveAll?: () => Promise<{ ok: boolean; error?: string }>;
	anyDirty?: boolean;
	regionLabel?: string;
	// upload files at the selected block (media blocks swap src in place) —
	// powers the inspector's ⬆️ Upload button
	onUploadToBlock?: (blockId: string, files: File[]) => void;
	// the element selected inside a component block, if any
	element?: ComponentElementSelection | null;
	onElement?: (next: ComponentElementSelection | null) => void;
}) => {
	const {
		title,
		draft,
		selectedId,
		onDeselect,
		onClose,
		mode,
		pageName,
		onPageName,
		audienceAcl,
		onAudienceAcl,
		fillScreen,
		onFillScreen,
		onSaved,
		onSaveAll,
		anyDirty,
		regionLabel,
		onUploadToBlock
	} = props;
	const lopu = useLopu();
	const drawerWidth = useBuilderDrawerWidth();
	const [saving, setSaving] = React.useState(false);
	// name/visibility edits live here (not in the block draft), so they mark
	// the page saveable on their own
	const [metaDirty, setMetaDirty] = React.useState(false);
	// Compared with the saved page, so closing the drawer cannot lose the change.
	const savedFillScreen = draft.resolved?.page?.crystal?.viewport === 'app';
	const fillScreenDirty = !!onFillScreen && !!fillScreen !== savedFillScreen;
	const selected = selectedId ? findBlock(draft.blocks, selectedId) : null;
	const source = draft.resolved?.source || null;
	const pageId = draft.resolved?.page?.id || null;
	const pageLink = pageId
		? sharePathForThing({
				id: pageId,
				thingtime: ['webpage'],
				acl: audienceAcl,
				linkKey: draft.resolved?.page?.linkKey
		  })
		: null;

	const handleSave = async () => {
		setSaving(true);
		// A save that rejects must still clear the spinner and show its error.
		const result = await (onSaveAll ? onSaveAll() : draft.save({ name: pageName, ...(mode === 'page' ? { acl: audienceAcl } : {}), ...(onFillScreen ? { viewport: fillScreen ? 'app' as const : null } : {}) }))
			.catch((err: any) => ({ ok: false as const, error: err?.error || err?.message || 'Save failed' }))
			.finally(() => setSaving(false));
		if (result.ok) {
			setMetaDirty(false);
			lopu({ title: draft.branch ? 'Branch changes saved on this device' : mode === 'site' ? 'Your page is saved — this is your Thingtime now 🧱✨' : 'Page saved ✨', status: 'success' });
			// Only the single-page draft.save() reports an id; onSaveAll settles
			// several drafts at once and has no single page to hand back, so the
			// id is read off the narrowed result instead of the union.
			const savedId = 'id' in result && typeof result.id === 'string' ? result.id : undefined;
			if (savedId && onSaved) onSaved(savedId);
		} else {
			lopu({ title: result.error || 'Save didn’t stick — try again 🌈', status: 'error' });
		}
	};

	const copyPageLink = async () => {
		if (!pageLink) return;
		const url = `${window.location.origin}${pageLink}`;
		try {
			await navigator.clipboard.writeText(url);
			lopu({
				title: 'Page link copied 🔗',
				description: url,
				status: 'success',
				duration: 6000
			});
		} catch {
			lopu({ title: 'Couldn’t copy the page link', description: url, status: 'error' });
		}
	};

	const handleReset = async () => {
		const result = await draft.resetToDefault();
		if (result.ok) {
			lopu({ title: 'Back to the default page 🌱', status: 'success' });
			onDeselect();
		} else {
			lopu({ title: result.error || 'Reset failed', status: 'error' });
		}
	};

	return (
		<Flex
			className="ttBuilderDrawer"
			data-testid="builder-drawer"
			position="fixed"
			top={0}
			right={0}
			bottom={0}
			width={[`min(${drawerWidth}px, calc(100vw - 56px))`, `${drawerWidth}px`]}
			zIndex={DRAWER_Z}
			flexDirection="column"
			background="var(--tt-card, #ffffff)"
			boxShadow="var(--tt-shadow-panel, -8px 0 24px rgba(0, 0, 0, 0.06))"
			paddingTop="calc(var(--thingtime-safe-area-top, 0px) + 12px)"
		>
			{/* left-edge drag handle — anchored to the drawer shell (the CONTENT
			    scrolls, not the shell, so the handle is always reachable) */}
			<Box
				position="absolute"
				left={0}
				top={0}
				bottom={0}
				width="7px"
				cursor="col-resize"
				zIndex={2}
				data-testid="builder-drawer-resize"
				sx={{ touchAction: 'none', userSelect: 'none' }}
				_hover={{ background: 'var(--tt-accent, hotpink)', opacity: 0.35 }}
				onPointerDown={(event: React.PointerEvent<HTMLElement>) => {
					event.preventDefault();
					try {
						(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
					} catch {
						// pointer capture unsupported — move events still flow while over the handle
					}
				}}
				onPointerMove={(event: React.PointerEvent) => {
					if ((event.buttons & 1) === 0) return;
					setBuilderDrawerWidth(window.innerWidth - event.clientX);
				}}
			/>
			<Flex alignItems="center" justifyContent="space-between" paddingX={4} paddingBottom={3} borderBottom="1px solid" borderColor="var(--tt-border-light, #f0f0f2)">
				<Text color="var(--tt-ink, #16161a)" fontFamily="heading" fontSize="sm" fontWeight={800}>
					{title}
				</Text>
				<Box
					as="button"
					aria-label="Close builder"
					data-testid="builder-close"
					color="var(--tt-muted, #9a9aa6)"
					fontSize="16px"
					cursor="pointer"
					_hover={{ color: 'var(--tt-ink, #16161a)' }}
					onClick={onClose}
				>
					✕
				</Box>
			</Flex>

			<Flex flexDirection="column" rowGap={4} padding={4} flex="1" minHeight={0} overflowY="auto" paddingBottom={props.footerSpace}>
				{props.onSelectBlock ? <FieldRow label="Blocks"><Select aria-label="Select block" value={props.selectedId || ''} onChange={e=>props.onSelectBlock?.(e.target.value)}>
     <option value="">Select a block…</option>
     {(() => { const rows:React.ReactNode[]=[]; const queue=draft.blocks.map(block=>({block,depth:0})).reverse(); while(queue.length) { const {block,depth}=queue.pop()!; rows.push(<option key={block.id} value={block.id}>{'· '.repeat(depth)}{blockLabel(block, block.type==='component' ? draft.componentsByRef[block.component || '']?.crystal?.name : undefined)}</option>); if(block.children) for(const child of [...block.children].reverse()) queue.push({block:child,depth:depth+1}); } return rows; })()}
    </Select></FieldRow> : null}
    {props.helpText ? <Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">{props.helpText}</Text> : null}
				{selected ? (
					<>
						{regionLabel ? (
							<Text
								color="var(--tt-muted, #9a9aa6)"
								fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
								fontSize="10px"
								fontWeight={700}
								letterSpacing="0.1em"
								textTransform="uppercase"
								marginBottom={-2}
							>
								{regionLabel}
							</Text>
						) : null}
						<Box as="fieldset" disabled={!!draft.branch?.locked} minW={0} border={0} p={0}><BlockInspector key={JSON.stringify([draft.editorScope, draft.resolved?.page?.id, draft.branch?.id, selected.id])} allowDataSources={props.allowDataSources} draft={draft} block={selected} onDeselect={onDeselect} onUploadToBlock={onUploadToBlock} element={props.element} onElement={props.onElement} /></Box>
					</>
				) : !props.helpText ? (
					<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.7">
						Hover blocks to see their boundaries, click one to edit it, drag the ⠿ chip to move it, and use the inline
						<Box as="span" color="var(--tt-accent, hotpink)" fontWeight={700}>
							{' '}
							+ add block{' '}
						</Box>
						lines to build. 🌈
					</Text>
				) : null}

				<Box borderTop="1px solid" borderColor="var(--tt-border-light, #f0f0f2)" paddingTop={3}>
					<Eyebrow>{mode === 'site' ? 'Site page' : 'Page'}</Eyebrow>
					<Flex flexDirection="column" rowGap={2}>
						<FieldRow label="Name">
							<Input
								{...inputStyles}
								value={pageName}
								onChange={(event) => {
									onPageName(event.target.value);
									setMetaDirty(true);
								}}
								isDisabled={draft.branch?.locked}
                                data-testid="builder-page-name"
							/>
						</FieldRow>
						{mode === 'page' ? (
							<ThingAudienceControl
								acl={audienceAcl}
								onChange={(next) => {
									onAudienceAcl(next);
									setMetaDirty(true);
								}}
								testId="builder-page-audience"
							/>
						) : (
							<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
								{source === 'user'
									? 'This is your personalised version of this page — only you see it.'
									: 'Saving forks this page into your Things — only you see your version.'}
							</Text>
						)}
						{onFillScreen ? (
							<Box>
								<Checkbox size="sm" isChecked={!!fillScreen} isDisabled={draft.branch?.locked} aria-describedby="builder-fill-screen-help" data-testid="builder-fill-screen"
									onChange={(event) => onFillScreen(event.target.checked)}>
									Fill the screen (app page)
								</Checkbox>
								<Text id="builder-fill-screen-help" color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.6">
									Hides the footer and stops the page itself scrolling. Give the blocks that need it their own scrolling.
								</Text>
							</Box>
						) : null}
						{mode === 'page' && pageId && source === 'user' && !draft.branch ? (
							<Flex alignItems="center" gap={2} minWidth={0}>
								<Box
									as="a"
									href={pageLink || `/p/${pageId}`}
									color="var(--tt-link, #2f8fd6)"
									fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
									fontSize="11px"
									noOfLines={1}
									textDecoration="underline"
								>
									{pageLink || `/p/${pageId}`}
								</Box>
								<Button
									isDisabled={!pageLink}
									onClick={copyPageLink}
									size="xs"
									variant="outline"
								>
									🔗 Copy link
								</Button>
							</Flex>
						) : null}
						{mode === 'page' && !pageId ? (
							<Text color="var(--tt-faint, #b6b6c0)" fontSize="11px">
								Save this page to create its link.
							</Text>
						) : null}
					</Flex>
				</Box>

				{mode === 'page' && !draft.branch ? <SuitePageControls draft={draft} /> : null}
				{!props.hideTransfer && !draft.branch && <ThingTransferControls id={pageId} linkKey={draft.resolved?.page?.linkKey}
					disabledReason={!pageId || source !== 'user' || draft.dirty || metaDirty || fillScreenDirty || anyDirty ? 'Save this page before copying or downloading its saved content.' : undefined} />}
				<Flex columnGap={2}>
					<Button
						size="sm"
						onClick={handleSave}
						onMouseDown={draft.branch ? event => event.preventDefault() : undefined}
						isLoading={saving}
						isDisabled={!!draft.branch?.locked || (anyDirty !== undefined ? !anyDirty && !metaDirty && !fillScreenDirty : !draft.dirty && !metaDirty && !fillScreenDirty && !draft.repaired?.length && source === 'user')}
						data-testid="builder-save"
						flex={1}
					>
						{draft.branch ? 'Save to branch' : source === 'user' ? 'Save' : mode === 'site' ? 'Save my version' : 'Save page'}
					</Button>
					{draft.dirty || fillScreenDirty ? (
						<Button size="sm" variant="outline" onClick={() => {
							if (draft.dirty) draft.discardDraft();
							if (fillScreenDirty) onFillScreen?.(savedFillScreen);
						}} isDisabled={draft.branch?.locked} data-testid="builder-discard">
							Discard
						</Button>
					) : null}
				</Flex>
				{mode === 'site' && source === 'user' ? (
					<Box
						as="button"
						alignSelf="flex-start"
						color="var(--tt-danger, #d6455a)"
						fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
						fontSize="11px"
						fontWeight={700}
						cursor="pointer"
						_hover={{ textDecoration: 'underline' }}
						onClick={handleReset}
						data-testid="builder-reset-default"
					>
						reset to default page
					</Box>
				) : null}
			</Flex>
		</Flex>
	);
};
