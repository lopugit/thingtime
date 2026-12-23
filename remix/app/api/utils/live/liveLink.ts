import { waitUntil } from '@vercel/functions';
import { signPurposeToken } from '../auth/jwt';
import { readAutomationSwitches } from '../automation/automationSwitchesStore';
import { getDeploymentDataEnvironment } from '../deployment/dataEnvironment';
import { LIVE_SWITCH } from '../../../automation/automationSwitches';

// The live link (cloudflare/live): devices and open pages hold an idle socket
// on Cloudflare and are nudged when there is something to read, so nothing
// polls Vercel. A nudge never carries content and never grants access; whoever
// gets one makes an ordinary authorized request. Losing a nudge only delays the
// receiver until its next event, so sending one can never fail a request.

/** `commands` reaches one device; every other topic reaches the owner's open pages. */
export type LiveTopic = 'commands' | 'revoked' | 'device';
export type LiveConnection = { role: 'viewer' } | { role: 'device'; deviceId: string };

/**
 * The Worker only serves the production data authority. Previews and forks have
 * no live link. THINGTIME_LIVE_ORIGIN points local development at `wrangler dev`.
 */
export const liveOrigin = (env: Record<string, string | undefined> = process.env): string | null => {
	const local = env.THINGTIME_LIVE_ORIGIN?.trim();
	if (local && env.NODE_ENV !== 'production') return local.replace(/\/$/, '');
	const data = getDeploymentDataEnvironment(env);
	return data?.kind === 'production' && data.authorityOrigin ? data.authorityOrigin : null;
};

const activeOrigin = async () => {
	const origin = liveOrigin();
	return origin && (await readAutomationSwitches()).switches[LIVE_SWITCH] ? origin : null;
};

/** A one-minute ticket for one socket, or null while the live link is off. */
export const createLiveTicket = async (owner: string, connection: LiveConnection) => {
	const origin = await activeOrigin();
	if (!origin) return null;
	return { url: `${origin.replace(/^http/, 'ws')}/__live/connect`, protocol: 'thingtime-live.v1', ticket: await signPurposeToken('live-connect', { owner, ...connection }, '60s') };
};

const sendNudge = async (origin: string, owner: string, topic: LiveTopic, deviceId?: string) => {
	const response = await fetch(`${origin}/__live/notify`, {
		method: 'POST',
		redirect: 'error',
		signal: AbortSignal.timeout(3_000),
		headers: { Authorization: `Bearer ${await signPurposeToken('live-notify', { owner, topic, ...(deviceId ? { deviceId } : {}) }, '60s')}` }
	});
	await response.body?.cancel();
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
};

/**
 * Tell a device or the owner's open pages that there is something to read.
 * `revoked` without a device closes every socket the account holds.
 */
export const nudgeLive = (owner: string, topic: LiveTopic, deviceId?: string): void => {
	if (!liveOrigin()) return;
	waitUntil(
		(async () => {
			const origin = await activeOrigin();
			if (!origin) return;
			await sendNudge(origin, owner, topic, deviceId).catch(() => sendNudge(origin, owner, topic, deviceId));
		})().catch((error) => console.warn('[live] nudge failed', topic, error instanceof Error ? error.message : 'unknown'))
	);
};

const pagesToTell = new WeakMap<object, Set<string>>();

/**
 * Tell open pages about a device once this transaction has ended, because a
 * page reads at once and must not read the state from before the commit. An
 * aborted transaction costs one needless read.
 */
export const nudgeLiveAfter = (session: any, owner: string, deviceId: string): void => {
	if (!liveOrigin()) return;
	if (typeof session?.once !== 'function') return nudgeLive(owner, 'device', deviceId);
	const told = pagesToTell.get(session) ?? new Set<string>();
	pagesToTell.set(session, told);
	const key = `${owner}:${deviceId}`;
	if (told.has(key)) return;
	told.add(key);
	session.once('ended', () => nudgeLive(owner, 'device', deviceId));
};
