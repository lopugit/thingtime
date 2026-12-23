import React from 'react';
import { createPortal } from 'react-dom';
import { Box, Center, Flex, Text } from '@chakra-ui/react';
import { MoreHorizontal } from 'lucide-react';

import { resolvePreview } from '../ComponentsLibrary/componentTemplate';
import { ComponentInFlowOnly } from '../Builder/NativeComponentControls';
import { renderComponentArgValues, renderComponentScope } from '../Thingtime/renderComponentCore';
import { ComponentDisplay } from '../Thingtime/RenderComponentDisplay';
import { RenderComponentFrame, useRenderComponent } from '../Thingtime/ThingRenderComponent';
import type { PublicPost } from './feedTypes';
import {
	POST_DESIGN_BOX_SX,
	POST_PART_ATTRIBUTE,
	POST_PART_NAMES,
	postDesignScope,
	postThingData,
	withoutLegacyPostParts,
	withoutPostPartFallbacks,
	type PostDesignScope,
	type PostPartName,
	type PostRenderArgs,
	type PostRenderComponent
} from './postDesign';
import { drawnDesignParts } from './postDesignTree';

// Draws a post's design (postDesign.ts) and puts PostCard's native parts into
// its anchors. PostCard draws the author row and the ⋯ menu above it, outside. The parts are portalled from outside the display-only stack:
// they keep PostCard's contexts and stay interactive, while the design's own
// markup never runs anything.

const DesignView = React.memo(function DesignView({ node, scope }: { node: unknown; scope: Record<string, unknown> }) {
	return (
		<RenderComponentFrame>
			<ComponentDisplay node={node} scope={scope} />
		</RenderComponentFrame>
	);
});

/** The box every design is drawn in, live or previewed. */
export const PostDesignBox = React.forwardRef<HTMLDivElement, { design: DrawnDesign }>(function PostDesignBox({ design }, ref) {
	return (
		<Box ref={ref} data-tt-post-design="" data-tt-post-stage="" width="100%" minW={0} sx={POST_DESIGN_BOX_SX}>
			<ComponentInFlowOnly.Provider value={true}>
				<DesignView node={design.node} scope={design.scope} />
			</ComponentInFlowOnly.Provider>
		</Box>
	);
});

type DrawnDesign = { node: unknown; scope: Record<string, unknown>; parts: ReadonlySet<PostPartName> };
export type PostDesign = { status: 'none' | 'loading' | 'unavailable'; drawn: null } | { status: 'ready'; drawn: DrawnDesign };

/** `data` is what any Thing's renderComponent reads (postThingData); the
 * argument values and `post` win over it. */
export const drawPostDesign = (component: Record<string, unknown>, template: unknown, renderArgs: unknown, data: Record<string, unknown>, post: PostDesignScope): DrawnDesign => {
	const scope = { ...renderComponentScope(component, data), ...renderComponentArgValues(component, renderArgs), post };
	const node = resolvePreview(template, scope);
	return { node, scope, parts: drawnDesignParts(node) };
};

/** The post's design for this viewer, or why there is none to draw yet. */
export const usePostDesign = (post: PublicPost, { href, enabled }: { href: string; enabled: boolean }): PostDesign => {
	const { component, loading, executionHeld } = useRenderComponent(enabled ? { renderComponent: post.renderComponent } : null);
	const template = React.useMemo(() => component && withoutPostPartFallbacks(component.render), [component]);
	const drawn = React.useMemo(
		() => (component && !executionHeld ? drawPostDesign(component, template, post.renderArgs, postThingData(post), postDesignScope(post, href)) : null),
		[component, executionHeld, template, post, href]
	);
	if (!enabled) return { status: 'none', drawn: null };
	if (drawn) return { status: 'ready', drawn };
	return { status: loading ? 'loading' : 'unavailable', drawn: null };
};

type Anchors = Partial<Record<PostPartName, Element>>;
const ANCHOR_SELECTOR = POST_PART_NAMES.map((name) => `[${POST_PART_ATTRIBUTE}="${name}"]`).join(',');

const collectAnchors = (root: Element): Anchors => {
	const anchors: Anchors = {};
	for (const element of root.querySelectorAll(ANCHOR_SELECTOR)) {
		// An attached Thing drawn inside a part may carry the attribute too.
		const outer = element.parentElement?.closest(ANCHOR_SELECTOR);
		if (outer && root.contains(outer)) continue;
		anchors[element.getAttribute(POST_PART_ATTRIBUTE) as PostPartName] ??= element;
	}
	return anchors;
};

export function PostDesignHost({ design, parts }: { design: DrawnDesign; parts: Partial<Record<PostPartName, React.ReactNode>> }) {
	const boxRef = React.useRef<HTMLDivElement | null>(null);
	const [anchors, setAnchors] = React.useState<Anchors | null>(null);
	React.useLayoutEffect(() => {
		const box = boxRef.current;
		if (!box) return;
		const collect = () => {
			const next = collectAnchors(box);
			setAnchors((previous) => (previous && POST_PART_NAMES.every((name) => previous[name] === next[name]) ? previous : next));
		};
		collect();
		const observer = new MutationObserver(collect);
		observer.observe(box, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [design]);
	return (
		<>
			<PostDesignBox ref={boxRef} design={design} />
			{POST_PART_NAMES.map((name) => {
				const anchor = design.parts.has(name) ? anchors?.[name] : undefined;
				return anchor && parts[name] ? createPortal(parts[name], anchor, name) : null;
			})}
			{/* placed in the template, but the renderer drew no anchor for it */}
			{anchors && design.parts.has('actions') && !anchors.actions && parts.actions}
		</>
	);
}

// The card's author row, still: a preview's links and menu lead nowhere.
const PreviewAuthorRow = ({ post }: { post: PostDesignScope }) => (
	<Flex alignItems="center" columnGap={3} data-testid="post-design-preview-author">
		<Center
			flexShrink={0}
			boxSize="36px"
			borderRadius="999px"
			overflow="hidden"
			background="var(--tt-surface-alt, #f5f5f7)"
			color="var(--tt-ink, #16161a)"
			fontSize="sm"
			fontWeight={700}
			aria-hidden="true"
		>
			{post.author.avatar ? <Box as="img" src={post.author.avatar} alt="" boxSize="100%" objectFit="cover" /> : post.author.initial}
		</Center>
		<Text as="span" minWidth={0} flex="1" fontSize="xs" color="var(--tt-muted, #8a8a94)" overflowWrap="anywhere">
			<Text as="span" fontSize="sm" fontWeight={700} color="var(--tt-ink, #16161a)">
				{post.author.name}
			</Text>{' '}
			{[post.author.handle, post.time].filter(Boolean).join(' · ')}
		</Text>
		<MoreHorizontal size={16} aria-hidden="true" />
	</Flex>
);

/** A design under the card's author row, with no other native parts: each anchor shows its fallback. */
export function PostDesignPreview({ renderComponent, renderArgs, post }: { renderComponent: PostRenderComponent; renderArgs?: PostRenderArgs | null; post: PostDesignScope }) {
	const { component, loading, executionHeld } = useRenderComponent({ renderComponent });
	const drawn = React.useMemo(() => (component && !executionHeld ? drawPostDesign(component, withoutLegacyPostParts(component.render), renderArgs, postThingData(post), post) : null), [component, executionHeld, renderArgs, post]);
	if (!drawn)
		return (
			<Text role="status" fontSize="sm" color="var(--tt-text, #5a5a66)">
				{loading ? 'Opening design…' : 'This design is unavailable.'}
			</Text>
		);
	return (
		<Flex direction="column" rowGap={3} minWidth={0}>
			<PreviewAuthorRow post={post} />
			<PostDesignBox design={drawn} />
		</Flex>
	);
}
