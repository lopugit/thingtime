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

/** The stamped element ancestors of a node, outermost first, node last. */
export function elementTrail(render: unknown, path: string): string[] {
	const parts = segments(path);
	const trail: string[] = [];
	for (let index = 0; index <= parts.length; index += 1) {
		const candidate = join(parts.slice(0, index));
		const node = nodeAt(render, candidate);
		if (isElementNode(node) && stampable(node)) trail.push(candidate);
	}
	return trail;
}

/** The nearest element above this one, skipping ttEach/ttIf wrappers. */
export const parentElementPath = (render: unknown, path: string): string | null => {
	const trail = elementTrail(render, path);
	return trail.length > 1 ? trail[trail.length - 2] : null;
};

export const nodeLabel = (node: unknown): string => {
	if (!isElementNode(node)) return 'element';
	const name = String(node.props?.className ?? node.props?.class ?? '').trim().split(/\s+/)[0];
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
export const styleToCss = (style: unknown): Record<string, string> =>
	style && typeof style === 'object' && !Array.isArray(style)
		? Object.fromEntries(
				Object.entries(style as Record<string, unknown>)
					.filter(([, value]) => typeof value === 'string' || typeof value === 'number')
					.map(([key, value]) => [key.startsWith('--') ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), String(value)])
		  )
		: {};

export const cssToStyle = (css: Record<string, string>): Record<string, string> =>
	Object.fromEntries(Object.entries(css).map(([key, value]) => [key.startsWith('--') ? key : key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), value]));
