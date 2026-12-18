// The built-in revision of an installed suite page: a short hash of the page's
// built-in content and of the Components its blocks reference. The server
// install and the Builder compute it from the same code, so an installed copy
// that remembers the revision it was made from (its app's
// metadata.builtinRevisions) can tell when the built-in page has changed since.

type MaterializedPart = { key: string; crystal: Record<string, unknown> };
type SuiteBundleParts = { pages: MaterializedPart[]; components: MaterializedPart[] };

const collectComponentRefs = (blocks: unknown, out: Set<string>): Set<string> => {
	if (!Array.isArray(blocks)) return out;
	for (const block of blocks) {
		if (!block || typeof block !== 'object') continue;
		const { type, component, children } = block as { type?: unknown; component?: unknown; children?: unknown };
		if (type === 'component' && typeof component === 'string') out.add(component);
		collectComponentRefs(children, out);
	}
	return out;
};

/** The suite Components (by part key) a page's built-in blocks reference. */
export const suitePageComponentKeys = (bundle: SuiteBundleParts, pageKey: string): string[] => {
	const page = bundle.pages.find((entry) => entry.key === pageKey);
	if (!page) return [];
	const refs = collectComponentRefs(page.crystal.blocks, new Set());
	return bundle.components.filter((component) => refs.has(component.crystal.componentKey as string)).map((component) => component.key);
};

// FNV-1a, 32 bits: a change detector, not a security boundary.
const fnv1a = (text: string): string => {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
};

/** The page's built-in revision, or null when the suite has no such page. */
export const suitePageRevision = (bundle: SuiteBundleParts, pageKey: string): string | null => {
	const page = bundle.pages.find((entry) => entry.key === pageKey);
	if (!page) return null;
	const keys = new Set(suitePageComponentKeys(bundle, pageKey));
	const text = JSON.stringify({ page: page.crystal, components: bundle.components.filter((component) => keys.has(component.key)).map((component) => component.crystal) });
	return `${text.length.toString(36)}-${fnv1a(text)}`;
};
