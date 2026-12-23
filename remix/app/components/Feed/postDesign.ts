import { getUserDisplayName, getUserIdentityDetail } from '~/utils/userIdentity';
import { authorLinkTarget, timeAgo, type PublicPost } from './feedTypes';

// Post designs. A post's author can choose how the post is drawn on every
// timeline: the standard card, or any saved Component ("design") bound to the
// post's data. The native card stays the host: it always draws its own author
// row and ⋯ menu outside the design, so a design can never hide Report or show
// another author. The design replaces the title and body, and its part anchors
// are filled with the native parts (text, media, attached Things, actions).
//
// Stored on the post crystal (common presentation metadata, any Thing):
//   renderComponent  { id }                      a saved Component, read through its own ACL
//                    { name, args, render }      a copy kept in the post, so every viewer of
//                                                the post sees the design
//   renderArgs       { <argument name>: value }  the author's values for the Component's args
// Stored on the post crystal (posts and comments only):
//   width            'full'                      the card spans the page's content area (postWidth.ts)
//   thingFrame       'bare'                      attached Things are drawn with no surface, no
//                                                padding and no title row
//
// A design is display-only: its source and Actions never run for a viewer.
// Template scope: the post's stored data at the top level ({title}, {text}), as
// for any Thing's renderComponent, then the Component's argument defaults, its
// saved arguments and the post's renderArgs, plus `post` (PostDesignScope below).

/** On an authored element: the native card draws this part inside it. The
 * element's own children are the fallback (Builder canvas, previews). */
export const POST_PART_ATTRIBUTE = 'data-user-post-part';

export const POST_PART_NAMES = [
	'title', // the headline, when the post has one
	'text', // text and rich text
	'media', // photos, gallery and file attachments
	'things', // attached Things
	'tags', // tag chips
	'body', // the whole native body: text, media, Things, listing, tags
	'actions' // reactions, comment, share, save and views
] as const;
export type PostPartName = (typeof POST_PART_NAMES)[number];

// Old names of the author row's parts. That row is always native and outside
// the design, so an anchor with one of these names is emptied and hidden.
export const POST_LEGACY_PART_NAMES = ['header', 'avatar', 'menu'] as const;

// Parts every post must keep reachable. When a design does not show the anchor
// (postDesignTree.ts), the native card draws the part below the design.
export const POST_REQUIRED_PARTS = ['actions'] as const satisfies readonly PostPartName[];

export type PostThingFrame = 'bare' | null;

export type PostRenderComponent = { id: string } | (Record<string, unknown> & { render: unknown });
export type PostRenderArgs = Record<string, unknown>;

/** What a post carries about its presentation (PublicPost fields). */
export type PostPresentation = {
	renderComponent?: PostRenderComponent | null;
	renderArgs?: PostRenderArgs | null;
	width?: 'full' | null;
	thingFrame?: PostThingFrame;
};

// PR #1707 (Component arguments) holds api.things 1.81.0 and
// api.things-update 1.41.0.
export const POST_DESIGN_REQUIREMENTS = {
	'api.things': '1.82.0',
	'api.things-update': '1.42.0'
} as const;

// A designed or full-width post never takes more than the window: the design
// box and the full-width stage are capped at these sizes and scroll inside.
export const POST_MAX_WIDTH = '100vw';
export const POST_MAX_HEIGHT = '100dvh';
export const POST_LIMIT_SX = {
	maxWidth: `min(100%, ${POST_MAX_WIDTH})`,
	maxHeight: '100vh',
	[`@supports (height: ${POST_MAX_HEIGHT})`]: { maxHeight: POST_MAX_HEIGHT },
	overflow: 'auto'
} as const;

// The design's own box. Layout and paint containment make it the containing
// block of every descendant and clip them to it; isolation keeps their z-index
// inside. Nothing a design draws can cover the page around it.
export const POST_DESIGN_BOX_SX = { ...POST_LIMIT_SX, position: 'relative', isolation: 'isolate', contain: 'layout paint' } as const;

/** The data a design template binds to as `post`. Text only: native parts
 * (rich text, media, attached Things) come through the part anchors. */
export type PostDesignScope = {
	id: string;
	href: string;
	type: string;
	title: string;
	text: string;
	createdAt: string;
	time: string; // short relative label, as the native card shows it
	tags: string[];
	isShare: boolean;
	isComment: boolean;
	hasMedia: boolean;
	hasThings: boolean;
	author: { name: string; username: string; handle: string; href: string; avatar: string; initial: string };
	counts: { reactions: number; comments: number; shares: number; views: number };
};

const recordOf = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

/** Whether a template has an anchor for one of these parts. Static: an anchor
 * inside a condition counts as placed. */
export const postDesignPlaces = (render: unknown, parts: readonly string[]): boolean => {
	const visit = (node: unknown): boolean => {
		if (Array.isArray(node)) return node.some(visit);
		const record = recordOf(node);
		if (!record) return false;
		const part = recordOf(record.props)?.[POST_PART_ATTRIBUTE];
		if (typeof part === 'string' && parts.includes(part)) return true;
		return Object.values(record).some(visit);
	};
	return visit(render);
};

/** renderArgs as stored: a plain record, or null. */
export const postRenderArgsOf = (value: unknown): PostRenderArgs | null => {
	const record = recordOf(value);
	return record && Object.keys(record).length ? record : null;
};

const POST_PART_SET: ReadonlySet<unknown> = new Set(POST_PART_NAMES);
const POST_LEGACY_PART_SET: ReadonlySet<unknown> = new Set(POST_LEGACY_PART_NAMES);

const mapPartAnchors = (template: unknown, keepFallbacks: boolean): unknown => {
	if (Array.isArray(template)) return template.map((entry) => mapPartAnchors(entry, keepFallbacks));
	const record = recordOf(template);
	if (!record) return template;
	const part = recordOf(record.props)?.[POST_PART_ATTRIBUTE];
	// only `hidden` is kept, so the anchor's own size and padding collapse too
	if (POST_LEGACY_PART_SET.has(part)) return { ...record, props: { hidden: true }, children: [], rawChildren: [] };
	if (!keepFallbacks && POST_PART_SET.has(part)) return { ...record, children: [], rawChildren: [] };
	return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, mapPartAnchors(value, keepFallbacks)]));
};

/** The template with every part anchor emptied, so a live card never shows an
 * anchor's fallback children beside, or instead of, the native part. */
export const withoutPostPartFallbacks = (template: unknown): unknown => mapPartAnchors(template, false);

/** The template for a preview: fallbacks stay, the old author-row anchors go. */
export const withoutLegacyPostParts = (template: unknown): unknown => mapPartAnchors(template, true);

const POST_COMPOSITE_PARTS: Partial<Record<PostPartName, readonly PostPartName[]>> = {
	body: ['text', 'media', 'things', 'tags']
};

/** The parts a design places. `body` already holds its pieces, so a piece
 * placed beside it stays empty: nothing mounts twice. */
export const postDesignParts = (node: unknown): ReadonlySet<PostPartName> => {
	const parts = new Set(POST_PART_NAMES.filter((name) => postDesignPlaces(node, [name])));
	for (const [whole, pieces] of Object.entries(POST_COMPOSITE_PARTS)) {
		if (parts.has(whole as PostPartName)) pieces.forEach((piece) => parts.delete(piece));
	}
	return parts;
};

// The stored post fields a render Component reads at the top level. Named one by
// one: a design can load remote images, so what only this viewer has (their
// reactions, a link key, the audience) must not become a binding.
const POST_DATA_FIELDS = ['type', 'title', 'text', 'richText', 'images', 'listing', 'thing', 'mediaLayout'] as const;

/** The post's data as a Thing's renderComponent reads it. Unset fields are absent, as in the stored crystal. */
export const postThingData = (post: Partial<Record<(typeof POST_DATA_FIELDS)[number], unknown>>): Record<string, unknown> =>
	Object.fromEntries(POST_DATA_FIELDS.filter((field) => post[field] !== undefined && post[field] !== null).map((field) => [field, post[field]]));

/** `href` is the card's own permalink (it carries a shared link's access). */
export const postDesignScope = (post: PublicPost, href: string): PostDesignScope => {
	const name = post.author ? getUserDisplayName(post.author) : 'Anonymous 👻';
	return {
		id: post.id,
		href,
		type: post.type,
		title: post.title || '',
		text: post.text || '',
		createdAt: post.createdAt,
		time: timeAgo(post.createdAt),
		tags: post.tags || [],
		isShare: post.isShare,
		isComment: !!post.thingtime?.includes('comment'),
		hasMedia: !!(post.images?.length || post.attachments?.length),
		// a share's Thing is the original it shares
		hasThings: post.isShare || (post.type === 'thingtime' && !!post.thing),
		author: {
			name,
			username: post.author?.username || '',
			handle: post.author ? getUserIdentityDetail(post.author) : '',
			href: authorLinkTarget(post.author)?.href || '',
			avatar: post.author?.avatarUrl || '',
			initial: post.author ? name.trim().charAt(0).toUpperCase() : '?'
		},
		counts: {
			reactions: Object.values(post.reactionCounts || {}).reduce((sum, count) => sum + Math.max(0, count), 0),
			comments: post.commentCount || 0,
			shares: post.shareCount || 0,
			views: post.viewCount || 0
		}
	};
};

/** Stand-in post for the Builder canvas and design previews. */
export const EXAMPLE_POST_DESIGN_SCOPE: PostDesignScope = {
	id: 'example-post',
	href: '/feed',
	type: 'text',
	title: 'A walk by the river',
	text: 'The light was perfect this morning, so I took the long way home.',
	createdAt: '2026-01-01T09:00:00.000Z',
	time: '2h',
	tags: ['morning', 'river'],
	isShare: false,
	isComment: false,
	hasMedia: true,
	hasThings: true,
	author: { name: 'Ada Example', username: 'ada', handle: '@ada', href: '/profile/ada', avatar: '', initial: 'A' },
	counts: { reactions: 12, comments: 3, shares: 1, views: 240 }
};
