import { parseOwnedUrlName, parseThingAddress } from '~/api/utils/things/urlNameRules';

/** The Thing ID, or `<username>/<name>`, of a recording that somebody pasted. */
export const parseRecordingReference = (value: string, origin: string) => {
	const id = value.trim();
	if (/^[A-Za-z0-9_-]{1,160}$/.test(id)) return id;
	const url = new URL(id);
	const address = parseThingAddress(url.pathname);
	if (url.origin !== origin || url.username || url.password || !address || !['thing', 'post'].includes(address.base))
		throw new Error('Choose a recording link from this Thingtime domain or paste its Thing ID.');
	if (!/^[A-Za-z0-9_-]{1,160}$/.test(address.reference) && !parseOwnedUrlName(address.reference)) throw new Error('Choose a valid recording Thing ID.');
	return address.reference;
};
