/** A stored reference is an id or a name. A Thing found by its id answers first
 * only when it belongs to `ownerId`, whose names count, or to Thingtime. Any
 * other Thing answers by its id after the name has been looked for. */
export const idComesFirst = (doc: { ownerId?: string | null }, ownerId: string | null | undefined): boolean =>
	doc.ownerId === 'system' || (!!ownerId && doc.ownerId === ownerId);

// Component keys are author-local names, not viewer-local names. A shared
// composition must keep its author's bindings even when its reader owns a
// different component with the same key.
export type ComponentCandidate = {
	shareId: string;
	ownerId: string;
	crystal?: Record<string, any>;
};

export const selectComponent = <T extends ComponentCandidate>(
	ref: string,
	docs: T[],
	compositionOwnerId: string | null,
	// Everything found, also what this reader may not use.
	found: T[] = docs
): T | null => {
	const exact = docs.find((doc) => doc.shareId === ref);
	if (exact && idComesFirst(exact, compositionOwnerId)) return exact;
	const seeded = docs.find((doc) => doc.ownerId === 'system' && doc.shareId === `component-${ref}`);
	if (seeded) return seeded;
	const named = docs
		.filter((doc) => !!compositionOwnerId && doc.ownerId === compositionOwnerId && doc.crystal?.componentKey === ref)
		.reduce<T | null>((latest, doc) => {
			const version = Number(doc.crystal?.version) || 0;
			return !latest || version > (Number(latest.crystal?.version) || 0) ? doc : latest;
		}, null);
	// A name keeps its meaning for a reader who may not use the Component that
	// holds it: the reference is then missing.
	const held = found.some((doc) => (doc.ownerId === 'system' && doc.shareId === `component-${ref}`) || (!!compositionOwnerId && doc.ownerId === compositionOwnerId && doc.crystal?.componentKey === ref));
	return named || (held ? null : exact) || null;
};
