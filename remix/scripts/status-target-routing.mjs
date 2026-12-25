// The status panel asks the health routes about another Thingtime origin with
// `?targetOrigin=`. The server refuses every origin it does not know with a 400
// (app/api/utils/health/statusTarget.ts), but each refusal costs a function
// call. On Thingtime's own hosts the CDN gives the same 400 for those origins.
//
// The pattern only has to accept everything the server accepts: what it lets
// through is still checked there. Other hosts, such as a fork's own domain,
// skip this route, because the server also accepts the host it runs on.
// Vercel compares the whole query value; `%3A` and `%2F` cover a raw one.
const colon = '(?::|%3[Aa])';
const slash = '(?:/|%2[Ff])';
export const KNOWN_STATUS_TARGET = `^(?:(?:https?${colon}${slash}${slash})?(?:(?:[A-Za-z0-9-]+\\.)*(?:thingtime\\.com|vercel\\.app)(?:${colon}443)?|(?:localhost|127\\.0\\.0\\.1)${colon}(?:9999|10000))${slash}?)?$`;

export const unknownStatusTargetRoute = {
	src: '^/api/v1/health/(?:frontend|nitro|mongodb|vercel)$',
	has: [
		{ type: 'host', value: '^(?:.+\\.)?(?:thingtime\\.com|vercel\\.app)$' },
		{ type: 'query', key: 'targetOrigin' }
	],
	missing: [{ type: 'query', key: 'targetOrigin', value: KNOWN_STATUS_TARGET }],
	headers: { 'Cache-Control': 'no-store' },
	status: 400
};
