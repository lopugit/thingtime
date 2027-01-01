// The hosts that are Thingtime. This list is the only place that decides it:
// never test a host with `endsWith('.thingtime.com')` or a wildcard, because
// people run their own servers under USER_DOMAIN (api/utils/domains).
// Pure: the browser and the server share it.

/** People on a paid plan own names under this domain. None of them is Thingtime. */
export const USER_DOMAIN = 'u.thingtime.com';

const THINGTIME_HOSTS: readonly string[] = [
	'thingtime.com',
	'www.thingtime.com',
	'dev.thingtime.com',
	'staging.thingtime.com',
	'master.previews.thingtime.com',
	'master.previews.dev.thingtime.com'
];
// The controller names a pull request's preview by its number.
const PULL_REQUEST_PREVIEW = /^pr-[1-9]\d{0,9}\.previews\.(?:dev\.)?thingtime\.com$/;

const normalized = (host: string) => host.toLowerCase().replace(/\.$/, '');

/** A Thingtime deployment. */
export const isThingtimeHost = (host: string): boolean => {
	const name = normalized(host);
	return THINGTIME_HOSTS.includes(name) || PULL_REQUEST_PREVIEW.test(name);
};

/** A name under thingtime.com that is not a Thingtime deployment, such as a user's server. */
export const isForeignSubdomain = (host: string): boolean => normalized(host).endsWith('.thingtime.com') && !isThingtimeHost(host);
