import type { ThingDoc } from './things';

// A page, Component or Action lends its audience to the parts that its own owner
// saved. Once an access token that cannot read everything has added a part or
// changed the audience, the document records which parts that covers. Any other
// part then keeps its own audience, also when a name later finds another Thing.
//
// `sharedPartIds` is the record, and a document without it lends to every part.
// `sharedPartTokens` are the tokens that saved the document: what they create
// themselves counts too, so a new version of their own part keeps working.

type Naming = Pick<ThingDoc, 'sharedPartIds' | 'sharedPartTokens'>;

const recorded = new WeakMap<readonly string[], ReadonlySet<string>>();
export const recordsPart = ({ sharedPartIds: ids }: Naming, id: string): boolean => {
	if (!ids) return true;
	if (!recorded.has(ids)) recorded.set(ids, new Set(ids));
	return recorded.get(ids)!.has(id);
};

/** Whether the readers of a document may read this part of the same owner through it. */
export const lendsAudience = (naming: Naming, part: Pick<ThingDoc, 'shareId' | 'limitedCreator'>): boolean =>
	recordsPart(naming, part.shareId) || (!!part.limitedCreator && !!naming.sharedPartTokens?.includes(part.limitedCreator));

/** The record that a copy gets: the same parts under their new ids. */
export const copiedPartIds = (ids: readonly string[], copies: ReadonlyMap<string, string>): string[] => [...new Set(ids.map((id) => copies.get(id) ?? id))];

export const isPartIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string' && !!id && id.length <= 200);
