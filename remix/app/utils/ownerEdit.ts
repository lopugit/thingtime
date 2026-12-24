/** Sent by the comment editor with the text that the person saves, and by the
 * recordings page with the parts that the person uses. Its value is a hash of
 * exactly that; it is no permission. */
export const OWNER_EDIT_HEADER = 'X-Thingtime-Owner-Edit';

/** The hash of a text as Thingtime saves it, the same in the browser and on the server. */
export const savedTextHash = async (text: string): Promise<string> =>
	Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.trim()))), (byte) => byte.toString(16).padStart(2, '0')).join('');

export type UsedPart = { id: string; hash: string };
export const usedPartsHash = (parts: readonly UsedPart[]): Promise<string> => savedTextHash(parts.map(({ id, hash }) => `${id}:${hash}`).join('\n'));

/** The requests that use these parts: a hundred parts fit in the body that the route reads. */
export const usedPartsRequests = (parts: readonly UsedPart[]): UsedPart[][] =>
	Array.from({ length: Math.ceil(parts.length / 100) }, (_, index) => parts.slice(index * 100, (index + 1) * 100));
