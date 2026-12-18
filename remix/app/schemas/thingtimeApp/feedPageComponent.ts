// The Thingtime app's home feed (/feed), as a plain Component definition.
//
// In Builder Thingtime (the interface switch in the navigation logo's menu) the
// feed draws this in place of its native layout. The page keeps loading,
// paging, refreshing, optimistic posts and engagement; a viewer's own saved
// page (pageKey `thingtime-feed`) replaces the definition here.
//
// Like the Things library, every part is an ordinary editable block and nothing
// here reaches app state directly:
//   • it reads `shell.feed.*` (the eyebrow, the banners, the scope chip, which
//     posts are loaded, and which parts have something to show);
//   • each control sends a shell command (`$ui` op `command`);
//   • the native parts are slots (`data-user-shell-slot`): the algorithm and
//     filter menus, the location and advanced panels, the composer, memories,
//     the loading cards, the scroll sentinel and each post. Posts repeat one
//     `feed-post` slot per post, keyed by `data-user-shell-key`, and each draws
//     the native PostCard.
//
// The sizes and colours match the native page (Feed/Feed.tsx, Feed/PostList.tsx
// and Chakra's Button) so switching the interface moves nothing.
//
// Keep this module free of heavy imports: the feed loads it in Builder mode.

import { el, pressed, when, type Node, type Rule, type ShellComponentDef } from './navComponents';

export const THINGTIME_FEED_PAGE_KEY = 'feed';

const act = (node: Record<string, unknown>, name: string, inputs: Record<string, unknown> = {}): Record<string, unknown> => ({ ...node, ttAction: '$ui', ttActionInputs: { op: 'command', name, ...inputs } });

/**
 * A native part, shown only when it has something to show. Its label shows in
 * the Builder, where the part itself does not draw, so it stays selectable.
 */
const slot = (part: string, name: string, label: string): Node => when(`shell.feed.has.${part}`, el('div', { className: 'ttf-part', 'data-user-shell-slot': name }, [placeholder(label)]));
const placeholder = (label: string): Node => el('p', { className: 'ttf-placeholder' }, [label]);

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
// theme/rainbow.ts RAINBOW and RAINBOW_TEXT, on the page's own loop.
const RAINBOW = 'var(--tt-gradient-rainbow, linear-gradient(90deg, #47b5e6, #a555e8, #f34a4a, #ffbc48, #58ca70, #47b5e6))';
const RAINBOW_TEXT = 'var(--tt-gradient-rainbow-x, linear-gradient(90deg, #f34a4a, #ffbc48, #58ca70, #47b5e6, #a555e8, #f34a4a))';
const RAINBOW_ANIMATION = 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)';
// Chakra's sm breakpoint (30em).
const SM = 480;

const RULES: Rule[] = [
	// The page: full height, one centred column, 680px from sm.
	{ selector: '.ttf-shell', declarations: { display: 'flex', 'justify-content': 'center', width: '100%', 'min-height': '100vh', background: 'var(--tt-surface, #fafafb)', 'padding-top': 'calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px))', 'padding-bottom': '64px' } },
	{ selector: '.ttf-column', declarations: { display: 'flex', 'flex-direction': 'column', gap: '16px', width: '100%', 'max-width': '100%', 'min-width': '0', 'box-sizing': 'border-box', 'padding-top': '16px', 'padding-inline': '16px' } },
	{ selector: '.ttf-column', minWidth: SM, declarations: { width: '680px', 'padding-top': '24px' } },
	{ selector: '.ttf-part', declarations: { display: 'contents' } },
	{ selector: '.ttf-placeholder', declarations: { margin: '0', padding: '6px 10px', 'border-radius': '8px', border: '1px dashed var(--tt-border, #ececef)', color: MUTED, 'font-size': '12px' } },

	// The header.
	{ selector: '.ttf-header', declarations: { display: 'flex', 'flex-direction': 'column', gap: '4px' } },
	{ selector: '.ttf-eyebrow', declarations: { margin: '0', color: MUTED, 'font-family': 'var(--chakra-fonts-mono, monospace)', 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase' } },
	{ selector: '.ttf-title', declarations: { margin: '0', 'font-family': 'var(--chakra-fonts-heading, inherit)', 'font-size': '24px', 'font-weight': '700', 'letter-spacing': '-0.02em', background: RAINBOW_TEXT, 'background-size': 'calc(100px + 200%)', '-webkit-background-clip': 'text', 'background-clip': 'text', '-webkit-text-fill-color': 'transparent', animation: RAINBOW_ANIMATION } },

	// Chakra Button, size sm (Providers/Chakra/Components/Button.tsx).
	{ selector: '.ttf-button', declarations: { display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', position: 'relative', height: '32px', 'min-width': '32px', padding: '0 12px', 'border-width': '0', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'inherit', 'font-size': '14px', 'font-weight': '600', 'line-height': '1.2', 'white-space': 'nowrap', 'vertical-align': 'middle', 'text-decoration': 'none', 'user-select': 'none', cursor: 'pointer', outline: 'none', transition: 'background-color .2s, color .2s, opacity .2s, box-shadow .2s' } },
	{ selector: '.ttf-button:focus-visible', declarations: { outline: '2px solid var(--tt-accent, hotpink)', 'outline-offset': '2px', 'box-shadow': 'none' } },
	{ selector: '.ttf-button[aria-disabled="true"]', declarations: { opacity: '0.4', cursor: 'not-allowed' } },
	// solid: ink fill.
	{ selector: '.ttf-solid', declarations: { background: INK, color: CARD } },
	// Chakra merges its own solid hover (bg ttInk.600, the theme's text colour)
	// with the theme's dimming, so native hover and press both show TEXT;
	// a disabled (busy) button keeps the ink fill.
	{ selector: '.ttf-solid:hover', declarations: { background: TEXT, opacity: '0.85' } },
	{ selector: '.ttf-solid:active', declarations: { background: TEXT, opacity: '0.75' } },
	{ selector: '.ttf-solid[aria-disabled="true"]', declarations: { background: INK, opacity: '0.4' } },
	// ghost: text only.
	{ selector: '.ttf-ghost', declarations: { background: 'transparent', color: MUTED } },
	{ selector: '.ttf-ghost:hover', declarations: { background: WASH } },
	{ selector: '.ttf-ghost:active', declarations: { background: WASH_HOVER } },
	// outline: a wash, no border.
	{ selector: '.ttf-quiet', declarations: { 'border-style': 'solid', 'border-color': 'currentColor', background: WASH, color: TEXT } },
	{ selector: '.ttf-quiet:hover', declarations: { background: WASH } },
	{ selector: '.ttf-quiet:active', declarations: { background: WASH_HOVER } },
	// Chakra Spinner, size xs.
	{ selector: '.ttf-spinner', declarations: { display: 'inline-block', width: '12px', height: '12px', 'margin-right': '8px', 'border-width': '2px', 'border-style': 'solid', 'border-color': 'currentColor', 'border-bottom-color': 'transparent', 'border-left-color': 'transparent', 'border-radius': '99999px', animation: 'spin 0.45s linear infinite' } },

	// A shared feed brain: a rainbow-edged card.
	{ selector: '.ttf-shared', declarations: { padding: '1.5px', 'border-radius': 'var(--tt-radius-md, 12px)', background: RAINBOW, 'background-size': 'calc(100px + 200%)', animation: RAINBOW_ANIMATION } },
	{ selector: '.ttf-shared-body', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '12px', 'row-gap': '8px', padding: '12px', 'border-radius': 'calc(var(--tt-radius-md, 12px) - 1.5px)', background: CARD } },
	{ selector: '.ttf-shared-text', declarations: { margin: '0', color: TEXT, 'font-size': '14px' } },
	{ selector: '.ttf-shared-actions', declarations: { display: 'flex', 'column-gap': '8px', 'margin-left': 'auto' } },

	// A tag feed's banner.
	{ selector: '.ttf-tag', declarations: { display: 'flex', 'align-items': 'center', 'column-gap': '8px', padding: '8px 12px', 'border-radius': 'var(--tt-radius-pill, 999px)', background: WASH } },
	{ selector: '.ttf-tag-text', declarations: { margin: '0', color: TEXT, 'font-size': '14px' } },
	{ selector: '.ttf-tag-name', declarations: { color: INK, 'font-family': 'var(--chakra-fonts-mono, monospace)', 'font-weight': '700' } },
	{ selector: '.ttf-tag-clear', declarations: { 'margin-left': 'auto', padding: '0', border: '0', background: 'transparent', color: MUTED, 'font-family': 'inherit', 'font-size': '13px', 'font-weight': '600', cursor: 'pointer' } },
	{ selector: '.ttf-tag-clear:hover', declarations: { color: INK } },

	// The algorithm menu, the 🪐 My subspaces chip and the filters.
	{ selector: '.ttf-controls', declarations: { display: 'flex', 'align-items': 'center', 'flex-wrap': 'wrap', 'column-gap': '8px', 'row-gap': '8px' } },
	{ selector: '.ttf-chip', declarations: { background: WASH, color: MUTED } },
	{ selector: '.ttf-chip[aria-pressed="true"]', declarations: { background: WASH_HOVER, color: INK } },
	{ selector: '.ttf-chip:hover', declarations: { background: WASH, color: INK } },
	{ selector: '.ttf-chip:active', declarations: { background: WASH_HOVER } },
	{ selector: '.ttf-filters', declarations: { 'margin-left': 'auto' } },

	// The posts, then loading cards, the empty message, the scroll sentinel and Load more.
	{ selector: '.ttf-posts', declarations: { display: 'flex', 'flex-direction': 'column', gap: '16px', width: '100%' } },
	{ selector: '.ttf-post-example', declarations: { margin: '0', padding: '20px', 'border-radius': 'var(--tt-radius-lg, 16px)', background: CARD, 'box-shadow': 'var(--tt-shadow-card, 0px 1px 2px rgba(22, 22, 26, 0.05))', color: MUTED, 'font-size': '14px' } },
	{ selector: '.ttf-empty', declarations: { display: 'flex', 'flex-direction': 'column', 'align-items': 'center', 'justify-content': 'center', gap: '8px', padding: '64px 0', border: '1px dashed var(--tt-border, #ececef)', 'border-radius': 'var(--tt-radius-lg, 16px)' } },
	{ selector: '.ttf-empty-icon', declarations: { margin: '0', 'font-size': '30px' } },
	{ selector: '.ttf-empty-text', declarations: { margin: '0', padding: '0 24px', color: MUTED, 'font-size': '14px', 'text-align': 'center', 'white-space': 'normal' } },
	{ selector: '.ttf-more', declarations: { display: 'flex', 'align-items': 'center', 'justify-content': 'center' } },

	{ selector: '.ttf-button, .ttf-title, .ttf-shared, .ttf-spinner', reducedMotion: true, declarations: { animation: 'none', transition: 'none' } }
];

const header = (): Node =>
	el('div', { className: 'ttf-header' }, [el('p', { className: 'ttf-eyebrow' }, ['{shell.feed.eyebrow}']), el('h1', { className: 'ttf-title' }, ['Feed 📰'])]);

const sharedBrain = (): Node =>
	when(
		'shell.feed.shared.visible',
		el('div', { className: 'ttf-shared' }, [
			el('div', { className: 'ttf-shared-body' }, [
				el('p', { className: 'ttf-shared-text' }, ['{shell.feed.shared.intro} ', el('strong', {}, ['{shell.feed.shared.name}']), '{shell.feed.shared.trained}']),
				el('div', { className: 'ttf-shared-actions' }, [
					when(
						'shell.feed.shared.busy',
						el('button', { type: 'button', className: 'ttf-button ttf-solid', 'aria-disabled': 'true', 'aria-busy': 'true' }, [el('span', { className: 'ttf-spinner', 'aria-hidden': 'true' }), 'Branch a copy 🌿']),
						act(el('button', { type: 'button', className: 'ttf-button ttf-solid' }, ['Branch a copy 🌿']), 'feed.shared.branch')
					),
					act(el('button', { type: 'button', className: 'ttf-button ttf-ghost' }, ['Dismiss']), 'feed.shared.dismiss')
				])
			])
		])
	);

const tagFeed = (): Node =>
	when(
		'shell.feed.tag.visible',
		el('div', { className: 'ttf-tag' }, [
			el('p', { className: 'ttf-tag-text' }, ['{shell.feed.tag.intro} ', el('span', { className: 'ttf-tag-name' }, ['{shell.feed.tag.tag}'])]),
			act(el('button', { type: 'button', className: 'ttf-tag-clear', title: 'Back to the full feed' }, ['Clear ✕']), 'feed.tag.clear')
		])
	);

const controls = (): Node =>
	el('div', { className: 'ttf-controls' }, [
		slot('algorithm', 'feed-algorithm', 'Algorithm menu'),
		act(
			el(
				'button',
				{
					type: 'button',
					className: 'ttf-button ttf-quiet ttf-chip',
					'aria-pressed': pressed('shell.feed.scope.on'),
					'aria-disabled': pressed('shell.feed.scope.disabled'),
					title: '{shell.feed.scope.title}'
				},
				['🪐 My subspaces']
			),
			'feed.scope.toggle'
		),
		el('div', { className: 'ttf-filters' }, [slot('filters', 'feed-filters', 'Filters')])
	]);

const posts = (): Node =>
	el('div', { className: 'ttf-posts' }, [
		{
			ttEach: {
				arg: 'shell.feed.posts',
				keyField: 'id',
				node: el('div', { className: 'ttf-post', 'data-user-shell-slot': 'feed-post', 'data-user-shell-key': '{item.id}' }, [el('p', { className: 'ttf-post-example' }, ['📰 A post'])])
			}
		},
		slot('loading', 'feed-loading', 'Loading posts'),
		when('shell.feed.empty.visible', el('div', { className: 'ttf-empty' }, [el('p', { className: 'ttf-empty-icon' }, ['🪐']), el('p', { className: 'ttf-empty-text' }, ['{shell.feed.empty.text}'])])),
		// Loads the next page as it scrolls into view; keep it after the posts.
		el('div', { className: 'ttf-part', 'data-user-shell-slot': 'feed-sentinel' }),
		when('shell.feed.more', el('div', { className: 'ttf-more' }, [act(el('button', { type: 'button', className: 'ttf-button ttf-quiet' }, ['Load more ⬇️']), 'feed.more')]))
	]);

export const thingtimeFeedPageComponent: ShellComponentDef = {
	key: THINGTIME_FEED_PAGE_KEY,
	name: 'Feed page',
	description: 'The Thingtime home feed: the header, banners, controls and messages, with the menus, panels, composer, memories and each post in place.',
	args: [],
	render: el('tt-style', { rules: RULES }, [
		el('div', { className: 'ttf-shell' }, [
			el('div', { className: 'ttf-column' }, [
				header(),
				sharedBrain(),
				tagFeed(),
				controls(),
				slot('local', 'feed-local', 'Location'),
				slot('advanced', 'feed-advanced', 'Advanced search'),
				slot('composer', 'feed-composer', 'Composer'),
				slot('memories', 'feed-memories', 'Memories'),
				posts()
			])
		])
	])
};
