import { drawsChakraChildren, isChakraThingNode } from '../Kinds/ChakraThingRenderer';
import { HTML_ALLOWED_TAGS, HTML_VOID_TAGS } from '../Kinds/htmlRenderPolicy';
import { POST_PART_ATTRIBUTE, POST_REQUIRED_PARTS, postDesignParts, type PostPartName } from './postDesign';

// Whether a drawn design really shows a part. This follows what the renderers
// draw after their HTML policy, and answers "no" whenever it is not certain:
// the card then draws the part itself, below the design.

const recordOf = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

// Allowed tags that show their children only at times, or never.
const CLOSED_TAGS = new Set(['details', 'dialog', 'select', 'option', 'textarea', 'video', 'audio', 'progress', 'svg']);

const ZERO = /^[+-]?0*\.?0*[a-z%]*(\s*!important)?$/;
const ANY = /./;
const FAINT = new RegExp(`${ZERO.source}|^0?\\.[0-2]|var\\(`);
// zero, or too small to use
const TINY = new RegExp(`${ZERO.source}|^\\d(\\.\\d+)?px|^[0-4](\\.\\d+)?$`);
// far enough to leave the design's box, which clips it
const FAR = /\d{3,}|\d(%|v[a-z]+|r?em)|var\(/;
// Property or prop (no dashes, lower case) → a value that can hide the element.
const HIDING: Record<string, RegExp> = {
	hidden: /^(?!(false|0|undefined|null)$)/,
	hidebelow: ANY,
	hidefrom: ANY,
	display: /none|var\(/,
	visibility: /hidden|collapse|var\(/,
	contentvisibility: /hidden|var\(/,
	opacity: FAINT,
	scale: FAINT,
	zoom: FAINT,
	transform: /\d{3,}|\d(%|v[a-z]+|r?em)|scale[^(]*\(\s*0|matrix|90deg|var\(/,
	translate: FAR,
	filter: /opacity|var\(/,
	mask: ANY,
	maskimage: ANY,
	...Object.fromEntries(['width', 'height', 'maxwidth', 'maxheight', 'w', 'h', 'maxw', 'maxh', 'boxsize', 'fontsize'].map((name) => [name, TINY])),
	...Object.fromEntries(['margin', 'margintop', 'marginleft', 'marginright', 'marginbottom', 'm', 'mt', 'ml', 'mr', 'mb', 'mx', 'my'].map((name) => [name, /-\d{2,}|var\(/])),
	...Object.fromEntries(['top', 'right', 'bottom', 'left', 'inset', 'textindent'].map((name) => [name, FAR])),
	clip: ANY,
	clippath: ANY
};

// Covers a style object, Chakra props with responsive values, sx and tt-style declarations.
const hides = (value: unknown, property = ''): boolean => {
	if (Array.isArray(value)) return value.some((entry) => hides(entry, property));
	const record = recordOf(value);
	if (!record) return property !== '' && HIDING[property].test(String(value).trim().toLowerCase());
	return Object.entries(record).some(([key, entry]) => {
		const name = key.replace(/-/g, '').toLowerCase();
		return hides(entry, Object.prototype.hasOwnProperty.call(HIDING, name) ? name : property);
	});
};

/** Whether the resolved template surely shows an anchor for this part. */
export const postDesignShows = (root: unknown, part: PostPartName): boolean => {
	// the root node picks the renderer for the whole tree
	const chakra = isChakraThingNode(root);
	const visit = (node: unknown): boolean => {
		if (Array.isArray(node)) return node.some(visit);
		const record = recordOf(node);
		if (!record) return false;
		const props = recordOf(record.props) || {};
		const name = chakra ? (typeof record.chakra === 'string' ? record.chakra : 'Box') : String(record.tag || 'div').toLowerCase();
		if (name === (chakra ? 'Style' : 'tt-style')) return !hides([props.rules, props.keyframes]) && visit([record.rawChildren, record.children]);
		if (chakra ? !drawsChakraChildren(name) : name.startsWith('tt-') || HTML_VOID_TAGS.has(name) || CLOSED_TAGS.has(name)) return false;
		// a tag outside the policy becomes a bare span: its attributes are dropped, its children are drawn
		if (chakra || HTML_ALLOWED_TAGS.has(name)) {
			if (hides(chakra ? props : { hidden: props.hidden, style: props.style })) return false;
			if (props[POST_PART_ATTRIBUTE] === part) return true;
		}
		return visit(chakra ? [record.rawChildren, record.children] : record.children);
	};
	return visit(root);
};

/** The parts a drawn design gets from the card. */
export const drawnDesignParts = (node: unknown): ReadonlySet<PostPartName> => {
	const parts = new Set(postDesignParts(node));
	for (const part of POST_REQUIRED_PARTS) if (!postDesignShows(node, part)) parts.delete(part);
	return parts;
};
