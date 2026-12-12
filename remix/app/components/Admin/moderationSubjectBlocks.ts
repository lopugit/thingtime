import type { WebpageBlock } from '../Builder/webpageBlocks';

// Default layout of the moderation review page (/admin/moderation/<thingId>).
// Every heading, line, link and button is its own block so admins can
// rearrange or restyle the page in Builder; values bind to the display scope
// from moderationSubjectCore.moderationReviewScope.

type Props = Record<string, unknown>;
type Css = Record<string, string>;

const MONO = 'var(--tt-font-mono, ui-monospace, Menlo, monospace)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const BORDER = 'var(--tt-border, #e4e4e7)';

const el = (id: string, tag: string, text?: string, props: Props = {}, children?: WebpageBlock[], css: Css = {}): WebpageBlock => ({
	id: `moderation-subject-${id}`,
	type: 'element',
	tag,
	...(text === undefined ? {} : { text }),
	props,
	css: { 'min-width': '0', ...css },
	...(children ? { children } : {})
});

const when = (id: string, arg: string, children: WebpageBlock[]): WebpageBlock => ({
	id: `moderation-subject-${id}`,
	type: 'condition',
	condition: { arg, equals: true },
	children
});

const eyebrow: Css = { 'font-family': MONO, 'font-size': '10px', 'font-weight': '600', 'letter-spacing': '0.08em', 'text-transform': 'uppercase', color: MUTED, margin: '0' };
const card: Css = { display: 'grid', gap: '10px', padding: '16px', border: `1px solid ${BORDER}`, 'border-radius': '12px', background: 'var(--tt-card, #fff)' };
const row: Css = { display: 'flex', 'flex-wrap': 'wrap', gap: '8px', 'align-items': 'center' };
const link: Css = { display: 'inline-flex', 'align-items': 'center', 'min-height': '36px', 'overflow-wrap': 'anywhere', color: 'var(--tt-accent, #5b5bd6)', 'text-decoration': 'underline', 'text-underline-offset': '2px' };
const button: Css = { 'min-height': '36px', padding: '6px 12px', border: `1px solid ${BORDER}`, 'border-radius': '8px', background: 'var(--tt-card, #fff)', color: 'inherit', 'font-size': '13px', 'font-weight': '600', cursor: 'pointer' };
const muted: Css = { color: MUTED, 'font-size': '13px', margin: '0', 'overflow-wrap': 'anywhere' };
const action = (operation: string) => ({ 'data-tt-action': '$transient', 'data-tt-action-inputs': { operation } });

// One related Thing: what it is to the subject, its label (opens its own
// page), who owns it and its moderation state, then the universal Thing page
// and — when it is flagged too — its own review page.
const thingRow = (prefix: string): WebpageBlock =>
	el(`${prefix}-row`, 'article', undefined, {}, [
		el(`${prefix}-relation`, 'p', '{item.relationLabel}', {}, undefined, eyebrow),
		el(`${prefix}-label`, 'a', '{item.label}', { href: '{item.href}' }, undefined, { ...link, 'font-weight': '600', color: 'var(--tt-ink, #16161a)', 'min-height': '28px' }),
		el(`${prefix}-meta`, 'p', '{item.meta}', {}, undefined, muted),
		el(`${prefix}-links`, 'div', undefined, {}, [
			when(`${prefix}-has-page`, 'item.hasPage', [el(`${prefix}-thing`, 'a', 'Thing page', { href: '{item.thingHref}' }, undefined, link)]),
			when(`${prefix}-has-review`, 'item.hasReview', [
				el(`${prefix}-review`, 'a', 'Review its flag', { href: '{item.reviewHref}' }, undefined, { ...link, color: 'var(--tt-danger, #d6455a)' })
			])
		], { ...row, gap: '14px' })
	], { display: 'grid', gap: '4px', padding: '12px', border: `1px solid ${BORDER}`, 'border-radius': '10px' });

const list = (id: string, itemsPath: string, label: string, empty: string, rowBlock: WebpageBlock): WebpageBlock => ({
	id: `moderation-subject-${id}`,
	type: 'collection',
	props: { itemsPath, label, hideSearch: true, hideSize: true, hideCount: true, size: 'all', empty },
	css: { display: 'grid', gap: '8px', 'min-width': '0' },
	children: [rowBlock]
});

export const MODERATION_SUBJECT_BLOCKS: WebpageBlock[] = [
	el('page', 'section', undefined, { 'aria-label': 'Moderation review', 'aria-busy': '{review.busy}' }, [
		el('header', 'div', undefined, {}, [
			el('back', 'a', '← Moderation queue', { href: '/admin/moderation' }, undefined, { ...link, color: 'inherit', 'text-decoration': 'none', 'font-size': '13px' }),
			when('loading', 'review.busy', [el('progress', 'progress', undefined, { 'aria-label': 'Loading moderation review' }, undefined, { width: '120px', height: '6px' })])
		], { ...row, 'justify-content': 'space-between' }),
		el('notice', 'p', '{review.notice}', { role: 'status' }, undefined, { ...muted, color: 'var(--tt-danger, #d6455a)' }),

		when('flag', 'review.hasFlag', [
			el('subject', 'article', undefined, { 'aria-label': 'Flagged Thing' }, [
				el('eyebrow', 'p', '{subject.eyebrow}', {}, undefined, eyebrow),
				el('title', 'h2', '{subject.title}', {}, undefined, { 'font-size': '20px', 'font-weight': '700', margin: '0', 'overflow-wrap': 'anywhere' }),
				el('meta', 'p', '{subject.meta}', {}, undefined, muted),
				el('verdict', 'p', '{subject.verdict}', {}, undefined, { 'font-size': '13px', margin: '0', 'overflow-wrap': 'anywhere' }),
				when('image', 'subject.hasImage', [
					el('preview', 'img', undefined, { src: '{subject.previewUrl}', alt: '{subject.title}', loading: 'lazy' }, undefined, {
						display: 'block',
						'max-width': '100%',
						'max-height': '60vh',
						'object-fit': 'contain',
						'border-radius': '10px',
						background: 'var(--tt-surface-alt, #f5f5f7)'
					})
				]),
				when('has-preview-note', 'subject.hasPreviewNote', [el('preview-note', 'p', '{subject.previewNote}', { role: 'note' }, undefined, { ...muted, padding: '12px', 'border-radius': '10px', background: 'var(--tt-surface-alt, #f5f5f7)' })]),
				when('text', 'subject.hasText', [
					el('body', 'p', '{subject.text}', {}, undefined, { 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere', margin: '0', padding: '12px', 'border-radius': '10px', background: 'var(--tt-surface-alt, #f5f5f7)' })
				]),
				when('has-description', 'subject.hasDescription', [el('description', 'p', '{subject.description}', {}, undefined, { ...muted, 'white-space': 'pre-wrap' })]),
				el('links', 'div', undefined, {}, [
					when('has-page', 'subject.hasPage', [el('page-link', 'a', '{subject.pageLabel}', { href: '{subject.pageHref}' }, undefined, link)]),
					when('has-thing', 'review.hasThing', [el('thing-link', 'a', 'Thing page', { href: '{subject.thingHref}' }, undefined, link)]),
					when('raw', 'subject.hasRaw', [el('raw-link', 'a', 'Raw media', { href: '{subject.rawHref}', target: '_blank', rel: 'noreferrer' }, undefined, link)])
				], { ...row, gap: '14px' }),
				el('access', 'p', 'Thing pages follow normal access: blocked Things and other people’s private Things stay hidden there.', {}, undefined, { ...muted, 'font-size': '12px' })
			], card),
			when('is-gone', 'review.missing', [el('gone', 'p', 'This Thing was deleted after it was flagged. Clear the flag to resolve it.', {}, undefined, muted)]),
			el('actions', 'div', undefined, { 'aria-label': 'Review verdict' }, [
				el('clear', 'button', 'Clear', { type: 'button', disabled: '{review.actionsDisabled}', ...action('clear') }, undefined, button),
				el('nsfw', 'button', 'NSFW', { type: 'button', disabled: '{review.actionsDisabled}', ...action('nsfw') }, undefined, button),
				el('block', 'button', 'Block', { type: 'button', disabled: '{review.actionsDisabled}', ...action('block') }, undefined, { ...button, color: 'var(--tt-danger, #d6455a)', 'border-color': 'rgba(214, 69, 90, 0.4)' })
			], row)
		]),

		el('used-in', 'section', undefined, { 'aria-label': 'Where it’s used' }, [
			el('used-in-heading', 'h3', 'Where it’s used · {usedIn.count}', {}, undefined, { 'font-size': '16px', 'font-weight': '700', margin: '0' }),
			el('used-in-summary', 'p', '{usedIn.summary}', {}, undefined, muted),
			list('used-in-list', 'usedIn.items', 'Where it’s used', '{usedIn.empty}', thingRow('used-in'))
		], card),

		el('related', 'section', undefined, { 'aria-label': 'Related Things' }, [
			el('related-heading', 'h3', 'Related Things · {related.count}', {}, undefined, { 'font-size': '16px', 'font-weight': '700', margin: '0' }),
			el('related-summary', 'p', '{related.summary}', {}, undefined, muted),
			list(
				'related-groups',
				'related.groups',
				'Related groups',
				'{related.empty}',
				el('group', 'div', undefined, {}, [
					el('group-heading', 'h4', '{item.heading}', {}, undefined, { ...eyebrow, 'font-size': '11px' }),
					list('group-items', 'item.items', 'Related Things', '', thingRow('related')),
					el('group-more', 'p', '{item.more}', {}, undefined, muted)
				], { display: 'grid', gap: '8px' })
			)
		], card)
	], { display: 'grid', gap: '16px' })
];
