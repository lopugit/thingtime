import { answersFirst, givesWay, type NameHolder } from '../things/nameOrder';

/** A stored reference is an id or a name. A Thing found by its id answers first
 * only when it belongs to `ownerId`, whose names count, and does not give way
 * (things/nameOrder.ts), or when it belongs to Thingtime. Any other Thing answers
 * by its id after the name has been looked for. */
export const idComesFirst = (doc: Pick<NameHolder, 'limitedCreator' | 'appId' | 'givesWay'> & { ownerId?: string | null }, ownerId: string | null | undefined): boolean =>
	doc.ownerId === 'system' || (!!ownerId && doc.ownerId === ownerId && !givesWay(doc));

// Component keys are author-local names, not viewer-local names. A shared
// composition must keep its author's bindings even when its reader owns a
// different component with the same key.
export type ComponentCandidate = NameHolder & {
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
	const holds = (doc: T) => !!compositionOwnerId && doc.ownerId === compositionOwnerId && doc.crystal?.componentKey === ref;
	const named = docs.filter(holds).sort(answersFirst('component'))[0];
	// A name keeps its meaning for a reader who may not use the Component that
	// holds it: the reference is then missing.
	const holders = found.filter((doc) => holds(doc) || (doc.ownerId === 'system' && doc.shareId === `component-${ref}`));
	if (named && !(givesWay(named) && holders.some((doc) => !givesWay(doc)))) return named;
	return (holders.length ? null : exact) || null;
};
