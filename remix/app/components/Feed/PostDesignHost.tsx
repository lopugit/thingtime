import React from 'react';
import { createPortal } from 'react-dom';
import { Box, Text } from '@chakra-ui/react';

import { resolvePreview } from '../ComponentsLibrary/componentTemplate';
import { renderComponentArgValues } from '../Thingtime/renderComponentCore';
import { DisplayOnlyComponent, useRenderComponent } from '../Thingtime/ThingRenderComponent';
import type { PublicPost } from './feedTypes';
import {
	POST_LIMIT_SX,
	POST_PART_ATTRIBUTE,
	POST_PART_NAMES,
	postDesignParts,
	postDesignScope,
	withoutPostPartFallbacks,
	type PostDesignScope,
	type PostPartName,
	type PostRenderArgs,
	type PostRenderComponent
} from './postDesign';

// Draws a post's design (postDesign.ts) and puts PostCard's native parts into
// its anchors. The parts are portalled from outside the display-only stack:
// they keep PostCard's contexts and stay interactive, while the design's own
// markup never runs anything.

const DesignView = React.memo(DisplayOnlyComponent);

type DrawnDesign = { node: unknown; scope: Record<string, unknown>; parts: ReadonlySet<PostPartName> };
export type PostDesign = { status: 'none' | 'loading' | 'unavailable'; drawn: null } | { status: 'ready'; drawn: DrawnDesign };

const drawDesign = (component: Record<string, unknown>, template: unknown, renderArgs: unknown, post: PostDesignScope): DrawnDesign => {
	const scope = { ...renderComponentArgValues(component, renderArgs), post };
	const node = resolvePreview(template, scope);
	return { node, scope, parts: postDesignParts(node) };
};

/** The post's design for this viewer, or why there is none to draw yet. */
export const usePostDesign = (post: PublicPost, { href, enabled }: { href: string; enabled: boolean }): PostDesign => {
	const { component, loading, executionHeld } = useRenderComponent(enabled ? { renderComponent: post.renderComponent } : null);
	const template = React.useMemo(() => component && withoutPostPartFallbacks(component.render), [component]);
	const drawn = React.useMemo(
		() => (component && !executionHeld ? drawDesign(component, template, post.renderArgs, postDesignScope(post, href)) : null),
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
	const [anchors, setAnchors] = React.useState<Anchors>({});
	React.useLayoutEffect(() => {
		const box = boxRef.current;
		if (!box) return;
		const collect = () => {
			const next = collectAnchors(box);
			setAnchors((previous) => (POST_PART_NAMES.every((name) => previous[name] === next[name]) ? previous : next));
		};
		collect();
		const observer = new MutationObserver(collect);
		observer.observe(box, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [design]);
	return (
		<>
			<Box ref={boxRef} data-tt-post-design="" data-tt-post-stage="" width="100%" minW={0} sx={POST_LIMIT_SX}>
				<DesignView node={design.node} scope={design.scope} />
			</Box>
			{POST_PART_NAMES.map((name) => {
				const anchor = design.parts.has(name) ? anchors[name] : undefined;
				return anchor && parts[name] ? createPortal(parts[name], anchor, name) : null;
			})}
		</>
	);
}

/** A design on its own: no native parts, so each anchor shows its fallback. */
export function PostDesignPreview({ renderComponent, renderArgs, post }: { renderComponent: PostRenderComponent; renderArgs?: PostRenderArgs | null; post: PostDesignScope }) {
	const { component, loading, executionHeld } = useRenderComponent({ renderComponent });
	const drawn = React.useMemo(() => (component && !executionHeld ? drawDesign(component, component.render, renderArgs, post) : null), [component, executionHeld, renderArgs, post]);
	if (!drawn)
		return (
			<Text role="status" fontSize="sm" color="var(--tt-text, #5a5a66)">
				{loading ? 'Opening design…' : 'This design is unavailable.'}
			</Text>
		);
	return (
		<Box width="100%" minW={0} sx={POST_LIMIT_SX}>
			<DesignView node={drawn.node} scope={drawn.scope} />
		</Box>
	);
}
