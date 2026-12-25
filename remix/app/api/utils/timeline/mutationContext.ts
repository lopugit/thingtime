import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

type MutationContext = Readonly<{ actorId: string; source: 'action' | 'ai'; operationId: string; attributedTo?: string }>;
const contexts = new AsyncLocalStorage<MutationContext | null>();

/** Server-only provenance, established by an executor, never by a request
 * header, tool input or authored program. It grants no permission. Nested
 * work by the same actor keeps the initiating source and operation identity;
 * every affected Thing still gets its own immutable event and operation link.
 * `attributedTo` names the person who caused the work when a run uses the
 * authority of `actorId`; History then shows that person as the actor. */
export function withTimelineMutationContext<T>(actorId: string | null, source: MutationContext['source'], work: () => T, attributedTo?: string): T {
	const current = contexts.getStore();
	const context = !actorId ? null : current?.actorId === actorId && !attributedTo ? current
		: Object.freeze({ actorId, source, operationId: randomUUID(), ...(attributedTo ? { attributedTo } : {}) });
	return contexts.run(context, work);
}

/** A writer must supply its authenticated actor. An unrelated account's
 * nested work cannot inherit the initiating operation's attribution. */
export function timelineMutationContext(actorId: string): MutationContext | null {
	const context = contexts.getStore();
	return context?.actorId === actorId ? context : null;
}

const programRequests = new AsyncLocalStorage<true>();

/** A request that a browser Action sends, named by its host (ACTION_REQUEST_HEADER).
 * It only takes something away: the save is not the owner's own. */
export const withProgramRequest = <T>(work: () => T): T => programRequests.run(true, work);
export const writtenByProgram = (): boolean => programRequests.getStore() === true;
