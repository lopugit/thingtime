import { defaultContainerBlock, newBlockId, type WebpageBlock } from './webpageBlocks';

// Fundamental HTML elements the Builder palette can add. Every preset is only a
// starting point: it makes an ordinary `element` block, so its tag, attributes
// and css stay editable afterwards. Column, Row and Grid are divs whose css
// carries the layout.

export type ElementPresetGroup = 'Layout' | 'Text' | 'Media' | 'Forms';

export interface ElementPreset {
	key: string;
	label: string;
	icon: string;
	group: ElementPresetGroup;
	// the tag the preset starts with, shown as a hint and searched
	tag: string;
	keywords?: string;
	make: (existing: Set<string>) => WebpageBlock;
}

const element = (prefix: string, existing: Set<string>, tag: string, fields: Partial<WebpageBlock> = {}): WebpageBlock => ({
	id: newBlockId(prefix, existing),
	type: 'element',
	tag,
	...fields
});

// An empty box keeps `children: []` so the canvas draws a drop well inside it.
const box = (key: string, label: string, icon: string, tag: string, keywords: string, css?: Record<string, string>): ElementPreset => ({
	key, label, icon, group: 'Layout', tag, keywords,
	make: existing => element(key, existing, tag, { ...(css ? { css } : {}), children: [] })
});

export const ELEMENT_PRESETS: readonly ElementPreset[] = [
	box('div', 'Div', '▢', 'div', 'box block container'),
	{ key: 'column', label: 'Column', icon: '⬇️', group: 'Layout', tag: 'div', keywords: 'stack vertical flex', make: existing => defaultContainerBlock(existing, 'column') },
	{ key: 'row', label: 'Row', icon: '➡️', group: 'Layout', tag: 'div', keywords: 'side by side horizontal flex', make: existing => defaultContainerBlock(existing, 'row') },
	{ key: 'grid', label: 'Grid', icon: '🔲', group: 'Layout', tag: 'div', keywords: 'cells columns', make: existing => defaultContainerBlock(existing, 'grid') },
	box('section', 'Section', '▤', 'section', 'region area'),
	box('header', 'Header', '⎺', 'header', 'top banner'),
	box('nav', 'Nav', '☰', 'nav', 'navigation menu links', { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '16px' }),
	box('footer', 'Footer', '⎽', 'footer', 'bottom'),
	{ key: 'h2', label: 'Heading', icon: 'H', group: 'Text', tag: 'h2', keywords: 'title h2', make: existing => element('heading', existing, 'h2', { text: 'Heading' }) },
	{ key: 'paragraph', label: 'Paragraph', icon: '¶', group: 'Text', tag: 'p', keywords: 'text body', make: existing => element('paragraph', existing, 'p', { text: 'Write a paragraph.' }) },
	{ key: 'span', label: 'Span', icon: 'T', group: 'Text', tag: 'span', keywords: 'text inline', make: existing => element('span', existing, 'span', { text: 'Text' }) },
	{ key: 'link', label: 'Link', icon: '🔗', group: 'Text', tag: 'a', keywords: 'anchor href url', make: existing => element('link', existing, 'a', { text: 'Link', props: { href: '/' } }) },
	{
		key: 'ul', label: 'List', icon: '•', group: 'Text', tag: 'ul', keywords: 'bullets items ul li',
		make: existing => element('list', existing, 'ul', {
			children: [element('item', existing, 'li', { text: 'First item' }), element('item', existing, 'li', { text: 'Second item' })]
		})
	},
	{
		key: 'image', label: 'Image', icon: '🖼', group: 'Media', tag: 'img', keywords: 'picture photo img',
		// sized so the empty image is visible until a file or URL is set
		make: existing => element('image', existing, 'img', {
			props: { alt: 'Describe the image' },
			css: { width: '100%', 'min-height': '120px', 'object-fit': 'cover', background: 'var(--tt-surface-alt, #f5f5f7)', 'border-radius': '12px' }
		})
	},
	{ key: 'button', label: 'Button', icon: '↗', group: 'Forms', tag: 'button', keywords: 'action click', make: existing => element('button', existing, 'button', { text: 'Button', props: { type: 'button' } }) },
	{ key: 'input', label: 'Input', icon: '⌨', group: 'Forms', tag: 'input', keywords: 'field text box', make: existing => element('input', existing, 'input', { props: { name: 'value', placeholder: 'Enter a value' } }) },
	{ key: 'label', label: 'Label', icon: 'Aa', group: 'Forms', tag: 'label', keywords: 'field caption', make: existing => element('label', existing, 'label', { text: 'Label' }) }
];

export const ELEMENT_PRESET_GROUPS: readonly ElementPresetGroup[] = ['Layout', 'Text', 'Media', 'Forms'];

/** Case-insensitive match on label, tag, group and keywords. */
export const matchesPreset = (preset: { label: string; tag: string; group: string; keywords?: string }, query: string): boolean => {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const haystack = `${preset.label} ${preset.tag} ${preset.group} ${preset.keywords || ''}`.toLowerCase();
	return words.every(word => haystack.includes(word));
};
