// Client-safe rules for the names people give to a Thing's address, shared by
// the server module (`urlNames.ts`), the routes and the "URL name" control.
// Keep this file free of server imports: the browser bundle loads it.
import { COMPONENT_KEY_PATTERN, MAX_URL_PART_CHARS } from '../../../schemas/registry';

export const URL_NAMES_FEATURE = 'api.thing-url-names';
export const URL_NAMES_VERSION = '1.0.0';
export const URL_NAMES_PATH = '/api/v1/things/url-names';

export type PublicUrlName = { name: string; primary: boolean; setAt: string };
export type UrlNameHolder = { id: string; title: string | null };

export const URL_NAME_FORMAT_ERROR = 'Use lowercase letters, numbers and single dashes, like my-page';
export const URL_NAME_IS_ID_ERROR = 'This looks like the id of a Thing. Choose a name with words in it';

// A canonical uuid, a Mongo ObjectId and a uuid without dashes all fit the slug
// pattern, and each of them is an id form that already opens a Thing.
const ID_FORMS = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{24}|[0-9a-f]{32})$/;

/** Why this is not a usable name, or null when it is one. Its length is limited
 * only by what one link can carry, as for page keys. */
export const urlNameProblem = (name: string): string | null =>
	!COMPONENT_KEY_PATTERN.test(name) ? URL_NAME_FORMAT_ERROR
	: name.length > MAX_URL_PART_CHARS ? 'This name is longer than one link can carry'
	: ID_FORMS.test(name) ? URL_NAME_IS_ID_ERROR
	: null;

/** The typed text as a name: trimmed and lowercase. */
export const normalizeUrlName = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');

/** `<username>/<name>` as its two parts, or null for an id or a bare name. */
export const parseOwnedUrlName = (reference: string): { username: string; name: string } | null => {
	const parts = reference.split('/');
	return parts.length === 2 && parts[0] && !urlNameProblem(parts[1]) ? { username: parts[0].toLowerCase(), name: parts[1] } : null;
};

/** What a Thing's address names: `/p/<id>`, `/thing/<username>/<name>` and so on.
 * The one parser for these paths; `reference` is what the read APIs take as id. */
export const parseThingAddress = (path: string): { base: 'p' | 't' | 'thing' | 'post' | 'media'; reference: string } | null => {
	const found = /^\/(p|t|thing|post|media)\/([^/?#]+)(?:\/([^/?#]+))?\/?$/.exec(path);
	// Only the name routes have a second part.
	if (!found || (found[3] && ['post', 'media'].includes(found[1]))) return null;
	try {
		return { base: found[1] as 'p', reference: found.slice(2, 4).filter(Boolean).map(decodeURIComponent).join('/') };
	} catch {
		return null;
	}
};

/** The route segment(s) of a page: `/p/:id`, or `/p/:username/:name`. */
export const thingReferenceOf = (params: Readonly<Record<string, string | undefined>>): string | undefined =>
	params.id ?? (params.username && params.name ? `${params.username}/${params.name}` : undefined);

/** Every reference that opens one Thing for its owner; the first is the address to show. */
export const addressReferences = (id: string, name?: string, username?: string | null): string[] =>
	name && username ? [`${username}/${name}`, name, id] : [id];

/** Every reader has one page for names: a webpage opens live, any other Thing on
 * its own page. */
export const urlNameBase = (thingtime: readonly string[]): '/p' | '/thing' => (thingtime.includes('webpage') ? '/p' : '/thing');

export const urlNamePath = (thingtime: readonly string[], name: string, username?: string | null): string =>
	[urlNameBase(thingtime), ...(username ? [encodeURIComponent(username)] : []), encodeURIComponent(name)].join('/');
