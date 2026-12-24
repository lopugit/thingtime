import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { URL_NAMES_FEATURE, URL_NAMES_PATH, URL_NAMES_VERSION, type PublicUrlName, type UrlNameHolder } from '~/api/utils/things/urlNameRules';

// The browser side of URL names (api/utils/things/urlNames.ts). Any surface asks
// for the one dialog with openUrlNames; UrlNamesHost shows it.

export type UrlNamesTarget = { id: string; thingtime: readonly string[]; acl?: readonly string[] };
export const OPEN_URL_NAMES = 'thingtime:url-names';
export const openUrlNames = ({ id, thingtime, acl }: UrlNamesTarget) => window.dispatchEvent(new CustomEvent(OPEN_URL_NAMES, { detail: { id, thingtime, acl } }));

/** A name of the Thing `id` was set, moved or freed; `urlName` is its primary one now. */
export type UrlNamesChange = { id: string; urlName?: string };
export const URL_NAMES_CHANGED = 'thingtime:url-names-changed';

export class UrlNameError extends Error {
	constructor(message: string, public readonly heldBy?: UrlNameHolder) {
		super(message);
		this.name = 'UrlNameError';
	}
}

export type UrlNamesPage = { names: PublicUrlName[]; nextCursor: string | null };

const send = async (init: RequestInit & { query?: string }): Promise<UrlNamesPage> => {
	const { query = '', ...request } = init;
	let response: Response;
	let data: any;
	try {
		await requireThingtimeCapability(URL_NAMES_FEATURE, URL_NAMES_VERSION);
		response = await fetch(`${URL_NAMES_PATH}${query}`, { credentials: 'same-origin', cache: 'no-store', ...request });
		data = await response.json();
	} catch (error) {
		if (request.signal?.aborted) throw error;
		throw new UrlNameError('Could not reach URL names. Check your connection and try again.');
	}
	if (!response.ok || !data?.ok || !Array.isArray(data.names))
		throw new UrlNameError(typeof data?.error === 'string' ? data.error : 'Could not change the URL name', data?.heldBy);
	return { names: data.names, nextCursor: data.nextCursor ?? null };
};
const change = async (id: string, body: Record<string, string>): Promise<UrlNamesPage> => {
	const page = await send({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	window.dispatchEvent(new CustomEvent<UrlNamesChange>(URL_NAMES_CHANGED, { detail: { id, urlName: page.names[0]?.name } }));
	return page;
};

export const listUrlNames = (id: string, signal?: AbortSignal, cursor?: string) => send({ query: `?${new URLSearchParams({ id, ...(cursor ? { cursor } : {}) })}`, signal });
export const setUrlName = (id: string, name: string, from?: string) => change(id, { operation: 'set', id, name, ...(from ? { from } : {}) });
export const releaseUrlName = (id: string, name: string) => change(id, { operation: 'release', name });

/** The id behind a reference from a pasted link: `<username>/<name>` is read, an
 * id stays as it is. Null when the name opens nothing for this person. */
export const thingIdOf = async (reference: string): Promise<string | null> => {
	if (!reference.includes('/')) return reference;
	const response = await fetch(`/api/v1/things?${new URLSearchParams({ id: reference })}`, { credentials: 'same-origin', cache: 'no-store' });
	return response.ok ? ((await response.json()).thing?.id ?? null) : null;
};
