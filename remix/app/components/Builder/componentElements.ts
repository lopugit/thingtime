// Every element inside a saved Component's template is its own editable
// Builder element. In the editor each element node carries its path in the
// stored render tree (data-tt-node), so a click on the drawn element maps back
// to the one node it came from. A node drawn many times (a ttEach row, a
// ttTemplates part used by ttUse) has one path, so one edit changes them all.

export const TEMPLATE_NODE_ATTRIBUTE = 'data-tt-node';
export const ROOT_PATH = '$';

type Node = Record<string, any>;
/** One element selected inside a component block on the page. index is the
 * drawn copy that was clicked, for a node drawn many times. */
export type ComponentElementSelection = { blockId: string; path: string; index: number };
export type TemplateNodeKind = 'root' | 'subcomponent' | 'element';

export const isElementNode = (node: unknown): node is Node =>
	!!node && typeof node === 'object' && !Array.isArray(node) && typeof (node as Node).tag === 'string';

// Built-in tt-* controls keep their own props contract; their children are
// still ordinary elements and get paths.
const stampable = (node: Node) => !node.tag.startsWith('tt-');

const segments = (path: string): string[] =>
	path === ROOT_PATH ? [] : path.slice(ROOT_PATH.length + 1).split('.').map(decodeURIComponent);
const join = (parts: string[]): string => [ROOT_PATH, ...parts.map(encodeURIComponent)].join('.');
const step = (value: any, key: string) => (Array.isArray(value) ? value[Number(key)] : value?.[key]);

/** A copy of the template whose element nodes carry their own path. */
export function stampTemplateNodes(render: unknown): unknown {
	const walk = (node: any, parts: string[]): any => {
		if (!node || typeof node !== 'object') return node;
		if (Array.isArray(node)) return node.map((child, index) => walk(child, [...parts, String(index)]));
		const out: Node = {};
		for (const [key, value] of Object.entries(node)) out[key] = key === 'props' ? value : walk(value, [...parts, key]);
		if (isElementNode(node) && stampable(node)) out.props = { ...node.props, [TEMPLATE_NODE_ATTRIBUTE]: join(parts) };
		return out;
	};
	return walk(render, []);
}

export const nodeAt = (render: unknown, path: string): any => segments(path).reduce(step, render);

/** Replace the node at path without touching the rest of the tree. */
export function updateNodeAt(render: unknown, path: string, update: (node: any) => any): unknown {
	const visit = (value: any, parts: string[]): any => {
		if (!parts.length) return update(value);
		const [key, ...rest] = parts;
		if (Array.isArray(value)) {
			const next = value.slice();
			next[Number(key)] = visit(value[Number(key)], rest);
			return next;
		}
		return { ...value, [key]: visit(value?.[key], rest) };
	};
	return visit(render, segments(path));
}

export const parentPath = (path: string): string | null => {
	const parts = segments(path);
	return parts.length ? join(parts.slice(0, -1)) : null;
};

export const nodeKind = (path: string): TemplateNodeKind => {
	const parts = segments(path);
	if (!parts.length) return 'root';
	return parts.length === 2 && parts[0] === 'ttTemplates' ? 'subcomponent' : 'element';
};

/** Drawn once per list item: a ttEach row or anything inside one. */
export const isRepeated = (path: string) => segments(path).some((part, index, all) => part === 'ttEach' && all[index + 1] === 'node');

// Wrappers (ttIf, ttEach, ttLet, ttUse, ...) and built-in tt-* controls draw no
// element of their own, so they cannot be clicked. They are still nodes of the
// Component: the inspector reaches them through the path and the Inside list.
const WRAPPER_KEYS = ['ttIf', 'ttEach', 'ttLet', 'ttUse', 'ttTemplates', 'ttSlot', 'ttRepeat', 'ttMap', 'ttMerge', 'ttFormat', 'ttCount', 'ttExpr', 'ttArg'];
// Keys whose values are drawn content rather than settings.
const CONTENT_KEYS = new Set(['node', 'then', 'else', 'empty', 'before', 'after', 'children', 'slots', 'fallback', 'ttTemplates']);

export const wrapperKey = (node: unknown): string | null =>
	node && typeof node === 'object' && !Array.isArray(node) && typeof (node as Node).tag !== 'string'
		? WRAPPER_KEYS.find((key) => key in (node as Node)) ?? null
		: null;
export const isTemplateNode = (node: unknown) => isElementNode(node) || !!wrapperKey(node);

/** Every element and wrapper above a node, outermost first, node last. */
export function nodeTrail(render: unknown, path: string): string[] {
	const parts = segments(path);
	const trail: string[] = [];
	for (let index = 0; index <= parts.length; index += 1) {
		const candidate = join(parts.slice(0, index));
		if (isTemplateNode(nodeAt(render, candidate))) trail.push(candidate);
	}
	return trail;
}

/** The nearest element or wrapper inside a node, in drawing order. */
export function childNodePaths(render: unknown, path: string): string[] {
	const found: string[] = [];
	const visit = (value: unknown, at: string, top: boolean) => {
		if (Array.isArray(value)) return value.forEach((item, index) => visit(item, `${at}.${index}`, false));
		if (!value || typeof value !== 'object') return;
		if (!top && isTemplateNode(value)) return void found.push(at);
		const key = wrapperKey(value);
		const spec = key && (value as Node)[key] && typeof (value as Node)[key] === 'object' && !Array.isArray((value as Node)[key]) ? (value as Node)[key] : null;
		for (const [name, child] of Object.entries(value as Node)) {
			if (!CONTENT_KEYS.has(name)) continue;
			// ttTemplates and slots map names to nodes: each named part is a child.
			if ((name === 'ttTemplates' || name === 'slots') && child && typeof child === 'object' && !Array.isArray(child))
				for (const [part, body] of Object.entries(child)) visit(body, `${at}.${encodeURIComponent(name)}.${encodeURIComponent(part)}`, false);
			else visit(child, `${at}.${encodeURIComponent(name)}`, false);
		}
		if (spec) for (const [name, child] of Object.entries(spec)) if (CONTENT_KEYS.has(name)) visit(child, `${at}.${encodeURIComponent(key!)}.${encodeURIComponent(name)}`, false);
	};
	visit(nodeAt(render, path), path, true);
	return found;
}

/** A node's own settings: an element's props, or a wrapper's options without its content. */
export function nodeSettings(node: unknown): Record<string, unknown> {
	if (isElementNode(node)) {
		const { [TEMPLATE_NODE_ATTRIBUTE]: _path, ...props } = (node.props || {}) as Node;
		return props;
	}
	const key = wrapperKey(node);
	if (!key) return {};
	const own = (value: Node) => Object.fromEntries(Object.entries(value).filter(([name]) => !CONTENT_KEYS.has(name)));
	const spec = (node as Node)[key];
	return spec && typeof spec === 'object' && !Array.isArray(spec) ? { ...own(node as Node), [key]: own(spec) } : own(node as Node);
}

/** Apply edited settings and keep the node's drawn content. */
export function withNodeSettings(node: Node, settings: Record<string, any>): Node {
	if (isElementNode(node)) return { ...node, props: settings };
	const key = wrapperKey(node);
	if (!key) return node;
	const content = (value: Node) => Object.fromEntries(Object.entries(value).filter(([name]) => CONTENT_KEYS.has(name)));
	if (!(key in settings)) throw new Error(`Keep the ${key} setting; it says what this part does.`);
	const spec = node[key];
	const next: Node = { ...settings, ...content(node) };
	if (spec && typeof spec === 'object' && !Array.isArray(spec)) next[key] = { ...(settings[key] && typeof settings[key] === 'object' ? settings[key] : {}), ...content(spec) };
	return next;
}

/** The stamped element ancestors of a node, outermost first, node last. */
export const elementTrail = (render: unknown, path: string): string[] =>
	nodeTrail(render, path).filter((candidate) => {
		const node = nodeAt(render, candidate);
		return isElementNode(node) && stampable(node);
	});

/** The nearest element or wrapper above this one. */
export const parentElementPath = (render: unknown, path: string): string | null => {
	const trail = nodeTrail(render, path);
	const index = trail.indexOf(path);
	return index > 0 ? trail[index - 1] : trail.length && trail[trail.length - 1] !== path ? trail[trail.length - 1] : null;
};

const WRAPPER_LABELS: Record<string, string> = { ttIf: 'Shown if', ttEach: 'Each item', ttLet: 'Values', ttRepeat: 'Repeat', ttMap: 'Choose by value', ttSlot: 'Slot' };

export const nodeLabel = (node: unknown): string => {
	const key = wrapperKey(node);
	if (key === 'ttUse') return `Use ${String((node as Node).ttUse)}`;
	if (key) return WRAPPER_LABELS[key] || key;
	if (!isElementNode(node)) return 'element';
	const className = node.props?.className ?? node.props?.class;
	const name = typeof className === 'string' ? className.trim().split(/\s+/)[0] : '';
	return name ? `${node.tag}.${name}` : node.tag;
};

/** The node's text when all its children are text, else null. */
export const nodeText = (node: unknown): string | null => {
	if (!isElementNode(node)) return null;
	const children = node.children;
	if (children == null) return '';
	if (typeof children === 'string' || typeof children === 'number') return String(children);
	if (Array.isArray(children) && children.every((child) => typeof child === 'string' || typeof child === 'number')) return children.join('');
	return null;
};

/** Literal text a click can edit in place: no data placeholders. */
export const editableText = (node: unknown): string | null => {
	const text = nodeText(node);
	return text && !/[{}]/.test(text) ? text : null;
};

export const withNodeText = (node: Node, text: string): Node => ({ ...node, children: text ? [text] : [] });

// An element can move, copy or go away only when it sits in a list of
// siblings. The template root and a ttTemplates part cannot.
const siblingSlot = (path: string): { list: string; index: number } | null => {
	const parts = segments(path);
	const last = parts[parts.length - 1];
	if (!parts.length || !/^\d+$/.test(last)) return null;
	return { list: join(parts.slice(0, -1)), index: Number(last) };
};

export const canRearrange = (render: unknown, path: string) => {
	const slot = siblingSlot(path);
	return !!slot && Array.isArray(nodeAt(render, slot.list));
};

const editList = (render: unknown, path: string, edit: (list: any[], index: number) => any[]): unknown => {
	const slot = siblingSlot(path);
	if (!slot || !Array.isArray(nodeAt(render, slot.list))) throw new Error('This element is the top of its template. Select a child or the element around it.');
	return updateNodeAt(render, slot.list, (list: any[]) => edit(list.slice(), slot.index));
};

export const removeNode = (render: unknown, path: string) => editList(render, path, (list, index) => (list.splice(index, 1), list));

export const duplicateNode = (render: unknown, path: string) =>
	editList(render, path, (list, index) => (list.splice(index + 1, 0, structuredClone(list[index])), list));

/** Move one place towards the start (-1) or end (+1); returns the new path. */
export function moveNode(render: unknown, path: string, delta: -1 | 1): { render: unknown; path: string } {
	const slot = siblingSlot(path);
	const list = slot && nodeAt(render, slot.list);
	if (!slot || !Array.isArray(list)) throw new Error('This element cannot move.');
	const target = slot.index + delta;
	if (target < 0 || target >= list.length) return { render, path };
	const next = editList(render, path, (items, index) => {
		[items[index], items[target]] = [items[target], items[index]];
		return items;
	});
	return { render: next, path: `${slot.list}.${target}` };
}

/** Append a child element; returns the new child's path. */
export function appendChild(render: unknown, path: string, child: Node): { render: unknown; path: string } {
	const node = nodeAt(render, path);
	if (!isElementNode(node)) throw new Error('Only an element can hold other elements.');
	const children = node.children == null ? [] : Array.isArray(node.children) ? node.children : [node.children];
	return {
		render: updateNodeAt(render, path, (current: Node) => ({ ...current, children: [...children, child] })),
		path: `${path}.children.${children.length}`
	};
}

// Template styles are React style objects; the CSS editor speaks CSS names.
const cssName = (key: string) => (key.startsWith('--') ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
export const styleToCss = (style: unknown): Record<string, string> =>
	style && typeof style === 'object' && !Array.isArray(style)
		? Object.fromEntries(
				Object.entries(style as Record<string, unknown>)
					.filter(([, value]) => typeof value === 'string' || typeof value === 'number')
					.map(([key, value]) => [cssName(key), String(value)])
		  )
		: {};

export const cssToStyle = (css: Record<string, string>): Record<string, string> =>
	Object.fromEntries(Object.entries(css).map(([key, value]) => [key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), value]));

// The CSS editor shows only plain values. Write back just the keys it changed:
// untouched values keep their type (a number stays a number) and bound or
// nested values it never showed stay in place.
export const applyCssToStyle = (style: unknown, css: Record<string, string>): Record<string, unknown> | undefined => {
	const original = style && typeof style === 'object' && !Array.isArray(style) ? (style as Record<string, unknown>) : {};
	const shown = styleToCss(original);
	const next: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(original)) {
		const name = cssName(key);
		if (!(name in shown)) next[key] = value;
		else if (name in css) next[key] = css[name] === shown[name] ? value : css[name];
	}
	for (const [name, value] of Object.entries(css)) if (!(name in shown)) Object.assign(next, cssToStyle({ [name]: value }));
	return Object.keys(next).length ? next : undefined;
};

// Props after an inspector edit. Only `undefined` and an empty class are
// dropped: `value=""` and `alt=""` mean something and must survive.
export const withEditedProps = <T extends { props?: Record<string, any> }>(node: T, update: (props: Record<string, any>) => Record<string, any>): T => {
	const props = Object.fromEntries(Object.entries(update({ ...node.props })).filter(([name, value]) => value !== undefined && !(name === 'className' && value === '')));
	const { props: _old, ...rest } = node;
	return (Object.keys(props).length ? { ...rest, props } : rest) as T;
};

// A Component is edited in place only by its author. Platform Components
// have no author, so they take the per-page override path instead.
export const canEditComponent = (component: { author?: { id?: string } | null } | null | undefined, userId: string | null | undefined) =>
	!!userId && component?.author?.id === userId;

// The class as text, or null when it is bound to an expression or a list:
// the Class field then stays locked so typing cannot replace the binding.
export const classText = (props: Record<string, any> | undefined): string | null => {
	const value = props?.className ?? props?.class;
	return value === undefined || value === null ? '' : typeof value === 'string' ? value : null;
};

// Writes only what changed in the attribute editor: `shown` is what the
// editor displayed (every value as text), `next` what it now holds. An
// untouched number stays a number, and an untouched binding stays a binding.
export const applyAttributeEdits = (
	props: Record<string, any>,
	shown: Record<string, string>,
	next: Record<string, string>,
	propName: (attribute: string) => string
) => {
	const result = { ...props };
	for (const name of Object.keys(shown)) if (!Object.prototype.hasOwnProperty.call(next, name)) delete result[propName(name)];
	for (const [name, value] of Object.entries(next)) {
		if (Object.prototype.hasOwnProperty.call(shown, name) && shown[name] === value) continue;
		const key = propName(name);
		if (result[key] != null && typeof result[key] === 'object') continue;
		result[key] = value;
	}
	return result;
};
