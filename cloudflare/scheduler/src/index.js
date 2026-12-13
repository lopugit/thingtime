// thingtime.com due-work scheduler. See README.md.
//
// Thingtime keeps deferred work (reminders, recordings, storage repair) as
// durable rows that say when they are due, and runs it on events. This Worker
// covers the one case events cannot: work due later, when nobody is using the
// site. It holds a single Durable Object alarm for the earliest due time and
// calls Thingtime back then; an hourly cron sweep is the backstop.
//
// Requests in both directions are HMAC-signed with the shared scheduled-job
// secret over a domain-separated message, the exact origin and path, and a
// fresh timestamp (±60 s):
//
//   Thingtime → scheduler  POST /__scheduler/wake {at}
//     thingtime-wakeup-v1 \n POST \n <origin> \n /__scheduler/wake \n <timestamp> \n <at>
//   scheduler → Thingtime  GET /api/v1/automation/due-work
//     thingtime-scheduled-job-v1 \n GET \n <origin> \n /api/v1/automation/due-work \n <timestamp>

export const WAKE_PATH = '/__scheduler/wake';
export const HEALTH_PATH = '/__scheduler/health';
export const DUE_WORK_PATH = '/api/v1/automation/due-work';
export const WAKE_DOMAIN = 'thingtime-wakeup-v1';
export const JOB_DOMAIN = 'thingtime-scheduled-job-v1';
export const SKEW_MS = 60_000;
/** Shortest gap between two runs, whatever anyone asks for. */
export const MIN_GAP_MS = 30_000;
/** Reminders can be a year out; refuse anything beyond that. */
export const MAX_AHEAD_MS = 400 * 24 * 60 * 60_000;
/** One Vercel run is budgeted at 45 s; allow for a cold start. */
export const CALL_TIMEOUT_MS = 90_000;
const MAX_WAKE_BODY = 1024;
const OBJECT_NAME = 'due-work';
const INTERNAL = 'https://scheduler.internal';

const encoder = new TextEncoder();

const hmacHex = async (secret, message) => {
	const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

const sameText = (a, b) => {
	if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
	let difference = 0;
	for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
	return difference === 0;
};

export const signJob = async (secret, origin, path, timestamp) =>
	'sha256=' + (await hmacHex(secret, [JOB_DOMAIN, 'GET', origin, path, timestamp].join('\n')));

export const signWake = async (secret, origin, timestamp, at) =>
	'sha256=' + (await hmacHex(secret, [WAKE_DOMAIN, 'POST', origin, WAKE_PATH, timestamp, at].join('\n')));

export const verifyWake = async ({ secret, origin, timestamp, at, signature, now }) => {
	const instant = Date.parse(timestamp || '');
	if (!secret || !signature || !Number.isFinite(instant) || Math.abs(now - instant) > SKEW_MS) return false;
	return sameText(await signWake(secret, origin, timestamp, at), signature);
};

const secretOf = (env) => (typeof env.THINGTIME_CI_ROUTER_SECRET === 'string' ? env.THINGTIME_CI_ROUTER_SECRET.trim() : '');

const json = (body, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * Call Thingtime's due-work endpoint. Returns the next due time (ms) and the
 * kind ids it reported; throws on any refusal so an alarm is retried.
 */
export const callDueWork = async (env, trigger, now = Date.now()) => {
	const secret = secretOf(env);
	if (!secret) throw new Error('THINGTIME_CI_ROUTER_SECRET is not set');
	const timestamp = new Date(now).toISOString();
	const headers = {
		accept: 'application/json',
		'x-thingtime-schedule-time': timestamp,
		'x-thingtime-ci-signature': await signJob(secret, env.ORIGIN, DUE_WORK_PATH, timestamp)
	};
	if (trigger === 'sweep') headers['x-thingtime-due-work'] = 'sweep';
	const response = await fetch(env.ORIGIN + DUE_WORK_PATH, { method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
	if (!response.ok) {
		await response.body?.cancel();
		throw new Error(`due-work ${trigger} returned HTTP ${response.status}`);
	}
	const body = await response.json();
	if (!body || body.ok !== true) throw new Error(`due-work ${trigger} did not succeed`);
	const next = typeof body.nextDueAt === 'string' ? Date.parse(body.nextDueAt) : Number.NaN;
	return {
		nextDueAt: Number.isFinite(next) ? next : null,
		ran: body.ran && typeof body.ran === 'object' ? Object.keys(body.ran).length : 0,
		failed: Array.isArray(body.failed) ? body.failed.length : 0
	};
};

/**
 * The single wake-up. Storage holds `lastRunAt` and a counts-only `lastRun`
 * summary; the alarm itself is the schedule.
 */
export class DueWorkAlarm {
	constructor(state, env) {
		this.state = state;
		this.env = env;
		this.now = () => Date.now();
	}

	/** Arm for `at`, never later than an alarm already set, never sooner than the minimum gap. */
	async arm(at) {
		const now = this.now();
		const lastRunAt = (await this.state.storage.get('lastRunAt')) ?? 0;
		const target = Math.max(Math.floor(at), now, lastRunAt + MIN_GAP_MS);
		const current = await this.state.storage.getAlarm();
		// Cloudflare reports no alarm while the alarm handler runs; a past value
		// is one that is already being delivered.
		if (current === null || current === undefined || current <= now || target < current) {
			await this.state.storage.setAlarm(target);
			return target;
		}
		return current;
	}

	async run(trigger) {
		const startedAt = this.now();
		await this.state.storage.put('lastRunAt', startedAt);
		const result = await callDueWork(this.env, trigger, startedAt);
		await this.state.storage.put('lastRun', { trigger, at: new Date(startedAt).toISOString(), ran: result.ran, failed: result.failed, nextDueAt: result.nextDueAt });
		const alarmAt = result.nextDueAt === null ? await this.state.storage.getAlarm() : await this.arm(result.nextDueAt);
		return { ...result, alarmAt: alarmAt ?? null };
	}

	// A throw here makes Cloudflare retry the alarm with backoff.
	async alarm() {
		await this.run('alarm');
	}

	async fetch(request) {
		const url = new URL(request.url);
		if (request.method === 'POST' && url.pathname === '/arm') {
			const { at } = await request.json();
			if (!Number.isFinite(at)) return json({ ok: false, error: 'Invalid time.' }, 400);
			return json({ ok: true, alarmAt: await this.arm(at) });
		}
		if (request.method === 'POST' && url.pathname === '/sweep') return json({ ok: true, ...(await this.run('sweep')) });
		return json({ ok: false, error: 'Not found.' }, 404);
	}
}

const scheduler = (env) => env.DUE_WORK.get(env.DUE_WORK.idFromName(OBJECT_NAME));

const readWakeBody = async (request) => {
	const text = await request.text();
	if (text.length > MAX_WAKE_BODY) return null;
	try {
		const body = JSON.parse(text);
		return body && typeof body.at === 'string' ? body.at : null;
	} catch {
		return null;
	}
};

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		if (url.pathname === HEALTH_PATH) {
			// Configuration only: the schedule itself says when work exists.
			return json({ ok: true, service: 'thingtime-scheduler', version: env.SCHEDULER_VERSION ?? null, configured: Boolean(secretOf(env) && env.ORIGIN) });
		}
		if (url.pathname !== WAKE_PATH) return json({ ok: false, error: 'Not found.' }, 404);
		if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405);
		const secret = secretOf(env);
		if (!secret || !env.ORIGIN) return json({ ok: false, error: 'Scheduler is not configured.' }, 503);
		const now = Date.now();
		const timestamp = request.headers.get('x-thingtime-schedule-time') || '';
		const signature = request.headers.get('x-thingtime-ci-signature');
		const at = await readWakeBody(request);
		if (url.search || at === null || !(await verifyWake({ secret, origin: env.ORIGIN, timestamp, at, signature, now })))
			return json({ ok: false, error: 'Unauthorized.' }, 401);
		const atMs = Date.parse(at);
		if (!Number.isFinite(atMs) || atMs > now + MAX_AHEAD_MS) return json({ ok: false, error: 'Invalid time.' }, 400);
		const response = await scheduler(env).fetch(INTERNAL + '/arm', { method: 'POST', body: JSON.stringify({ at: atMs }) });
		if (!response.ok) return json({ ok: false, error: 'Could not arm.' }, 502);
		const { alarmAt } = await response.json();
		return json({ ok: true, alarmAt: new Date(alarmAt).toISOString() }, 202);
	},

	// The hourly backup: finds anything a lost write never announced and re-arms.
	async scheduled(_controller, env, ctx) {
		if (!secretOf(env) || !env.ORIGIN) return;
		ctx.waitUntil(
			scheduler(env)
				.fetch(INTERNAL + '/sweep', { method: 'POST' })
				.then(async (response) => {
					await response.body?.cancel();
					if (!response.ok) throw new Error(`sweep failed with HTTP ${response.status}`);
				})
		);
	}
};
