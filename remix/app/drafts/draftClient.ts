import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { EXPECTED_ACTOR_HEADER } from '~/api/utils/auth/expectedActor';
import type { AccountDraft, DraftSummary } from './draftCore';
export class DraftRequestError extends Error {
	constructor(public status: number, message: string) {
		super(message);
	}
}
export async function draftRequest<T = { ok: true; draft: AccountDraft }>(
	actor: string,
	input?: Record<string, unknown>,
	query?: Record<string, string>
): Promise<T> {
	await requireThingtimeCapability('api.drafts', '1.1.0');
	const response = await fetch(`/api/v1/drafts${query ? `?${new URLSearchParams(query)}` : ''}`, {
		credentials: 'include',
		method: input ? 'POST' : 'GET',
		headers: { 'Content-Type': 'application/json', [EXPECTED_ACTOR_HEADER]: actor, 'X-Thingtime-Character': actor },
		...(input ? { body: JSON.stringify({ ...input, expectedActor: actor }) } : {}),
		signal: AbortSignal.timeout(['instantiate', 'from-post', 'recover'].includes(String(input?.operation)) ? 120_000 : 20_000)
	});
	// The hosting platform answers a request it will not accept with its own
	// page, not JSON: say what happened instead of failing to parse it.
	const data = await response.json().catch(() => null);
	if (!response.ok || !data?.ok)
		throw new DraftRequestError(
			response.status,
			data?.error ||
				(response.status === 413
					? 'This draft is larger than the server accepts in one request. Your local edits are retained.'
					: 'Draft saving failed')
		);
	return data;
}
export const listAccountDrafts = (actor: string, query: Record<string, string> = {}) =>
	draftRequest<{ drafts: DraftSummary[]; nextCursor: string | null }>(actor, undefined, query);
