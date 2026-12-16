import type { WebpageBlock } from '~/components/Builder/webpageBlocks';

// The navigation logo: the four-square Thingtime mark as an ordinary authored
// SVG document. The <svg> and each <rect> are separate Builder blocks, so the
// owner can recolour, restyle, move or delete any of them (Settings →
// Appearance → Navigation logo). Saved privately per account through
// SettingsDocumentHost under this document key.
export const NAV_LOGO_DOCUMENT_KEY = 'nav-logo';

/** The theme's primary colour; the logo follows it until a square is recoloured. */
export const NAV_LOGO_THEME_FILL = 'var(--tt-accent, hotpink)';

export const NAV_LOGO_SQUARES = [
	{ id: 'nav-logo-top', label: 'Top square', x: 1, y: 0 },
	{ id: 'nav-logo-left', label: 'Left square', x: 0, y: 1 },
	{ id: 'nav-logo-right', label: 'Right square', x: 2, y: 1 },
	{ id: 'nav-logo-bottom', label: 'Bottom square', x: 1, y: 2, opacity: '0.55' }
] as const;

export const navLogoBlocks: WebpageBlock[] = [
	{
		id: 'nav-logo',
		type: 'element',
		tag: 'svg',
		text: '',
		props: { viewBox: '0 0 3 3', role: 'img', 'aria-label': 'Thingtime logo' },
		css: { display: 'block', width: '20px', height: '20px', 'flex-shrink': '0', 'shape-rendering': 'crispEdges' },
		children: NAV_LOGO_SQUARES.map((square) => ({
			id: square.id,
			type: 'element' as const,
			tag: 'rect',
			text: '',
			props: {
				x: String(square.x),
				y: String(square.y),
				width: '1',
				height: '1',
				fill: NAV_LOGO_THEME_FILL,
				...('opacity' in square ? { opacity: square.opacity } : {})
			}
		}))
	}
];

const findBlock = (blocks: WebpageBlock[], id: string): WebpageBlock | undefined => {
	for (const block of blocks) {
		if (block.id === id) return block;
		const nested = block.children ? findBlock(block.children, id) : undefined;
		if (nested) return nested;
	}
	return undefined;
};

/** The fill a square draws with: an authored CSS fill wins over the attribute, as in the browser. */
export const navLogoSquareFill = (blocks: WebpageBlock[], id: string): string | null => {
	const block = findBlock(blocks, id);
	if (!block) return null;
	const fill = block.css?.fill ?? block.props?.fill;
	return typeof fill === 'string' && fill ? fill : NAV_LOGO_THEME_FILL;
};

/** Recolour one square. Every other block, prop and style is kept as authored. */
export const setNavLogoSquareFill = (blocks: WebpageBlock[], id: string, fill: string): WebpageBlock[] =>
	blocks.map((block) => {
		if (block.id === id) {
			const { fill: _cssFill, ...css } = block.css || {};
			return { ...block, props: { ...block.props, fill }, css: Object.keys(css).length ? css : undefined };
		}
		return block.children ? { ...block, children: setNavLogoSquareFill(block.children, id, fill) } : block;
	});
