import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, request as requestHTTP } from 'node:http';
import { request as requestHTTPS } from 'node:https';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { buildAdvertisedCodexModels, loadCodexModelCatalog, normalizeModelId } from './codexModels.js';
import { runCodexCompletion, shutdownCodexChildren } from './codexExec.js';
import { chatCompletionResponse, normalizeMessages } from './openaiCompat.js';
import { normalizeRoutingConfig } from './proxyConfig.js';
import { createJobQueue } from './queue.js';
import { resolveRequestRouting } from './requestRouting.js';

const defaultPort = 4769;
const manifestPath = '/.well-known/thingtime-capabilities.json';
const healthPath = '/api/health';
const routes = [
	{ method: 'GET', path: manifestPath, feature: 'api.local-ai-proxy-capabilities' },
	{ method: 'GET', path: healthPath, feature: 'api.local-ai-proxy-health' },
	...['/accounts/:scope', '/accounts/:scope/profiles/:profile'].flatMap(base => [
		{ method: 'GET', path: base + '/v1/models', feature: 'api.local-ai-proxy-models', version: '1.0.1' },
		{ method: 'POST', path: base + '/v1/chat/completions', feature: 'api.local-ai-proxy-chat-completions', version: '1.0.1' }
	])
];
const minutes = 60_000;
const day = 1440 * minutes;
const activitiesPerPage = 25;
const activityFile = /^\d{13}-[a-f0-9-]{36}\.json$/u;
function usageProjection(usage) {
	const counters = ['prompt_tokens', 'completion_tokens', 'total_tokens'];
	return Object.fromEntries(counters.filter(key => Number.isSafeInteger(usage?.[key]) && usage[key] >= 0)
		.map(key => [key, usage[key]]));
}

const targets = new Set(['codex', 'compatible']);

function failure(status, message) {
	return Object.assign(new Error(message), { statusCode: status });
}

function record(value) {
	return value && typeof value === 'object' && !Array.isArray(value);
}

function upstreamEndpoint(value, listenerPort) {
	if (typeof value !== 'string' || !/^https?:\/\/(?:127\.0\.0\.1|\[::1\]):[0-9]+(?:\/|$)/u.test(value)) {
		throw failure(400, 'Enter an OpenAI-compatible loopback URL with an explicit port.');
	}
	const url = URL.parse(value);
	if (!url || url.username || url.password || url.search || url.hash ||
		!/^\/(?:[a-zA-Z0-9_-]+\/)*v1\/?$/u.test(url.pathname)) {
		throw failure(400, 'Use a loopback API base ending in /v1 on a different port.');
	}
	const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
	if (port < 1 || port === listenerPort) throw failure(400, 'Use a loopback API base on a different port.');
	return `${url.protocol}//${url.hostname}:${port}${url.pathname.replace(/\/$/, '')}`;
}

function profile(value, port, isDefault = false) {
	if (!record(value) || typeof value.name !== 'string' || !value.name.trim() ||
		!targets.has(value.target) || (!isDefault && (typeof value.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value.id)))) {
		throw failure(400, 'Enter a name and a lowercase endpoint ID using letters, digits, and single hyphens.');
	}
	return {
		id: isDefault ? null : value.id,
		name: value.name.trim(),
		target: value.target,
		endpoint: value.target === 'compatible' ? upstreamEndpoint(value.endpoint, port) : null,
		...normalizeRoutingConfig(value, { allowUnavailableModels: true })
	};
}

const defaultProfile = (port) => profile({ name: 'Default', target: 'codex', modelWaterfall: ['codex-default'] }, port, true);
const scopeId = (origin, ownerId) => createHash('sha256').update(JSON.stringify([origin, ownerId])).digest('hex');

async function privateJson(file) {
	const stat = await lstat(file);
	if (!stat.isFile() || (stat.mode & 0o077)) throw new Error('Local proxy storage permissions are invalid.');
	return JSON.parse(await readFile(file, 'utf8'));
}

async function writePrivateJson(file, value) {
	const temporary = file + '.' + randomUUID();
	try {
		await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
		await rename(temporary, file);
	} finally {
		await rm(temporary, { force: true });
	}
}

function authorized(header, key) {
	const expected = Buffer.from('Bearer ' + key);
	const actual = Buffer.from(header || '');
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export class LocalAIProxy {
	constructor({ root = join(homedir(), 'Library', 'Application Support', 'Thingtime Node', 'Local AI Proxy'), port = defaultPort,
		loadCatalog = loadCodexModelCatalog, completeCodex = runCodexCompletion,
		legacyConfig = join(homedir(), '.codex-llm-proxy', 'config.json') } = {}) {
		this.root = root;
		this.port = port;
		this.loadCatalog = loadCatalog;
		this.completeCodex = completeCodex;
		this.legacyConfig = legacyConfig;
		this.queue = createJobQueue({ concurrency: 4, maxPending: 32 });
		this.server = null;
		this.connecting = null;
		this.writes = Promise.resolve();
		this.configurations = new Map();
		this.active = new Map();
		this.lastPruned = new Map();
	}

	async getConfiguration(id) {
		const directory = join(this.root, id);
		try {
			const state = await privateJson(join(directory, 'config.json'));
			if (state.version !== 1 || !/^[a-f0-9]{64}$/u.test(state.key)) throw new Error('Local proxy configuration is invalid.');
			return state;
		} catch (error) {
			if (error.code !== 'ENOENT') throw error;
			return { version: 1, revision: null, key: null, enabled: false,
				defaultProfile: defaultProfile(this.port), profiles: [], retentionDays: 7 };
		}
	}

	serialize(task) {
		const result = this.writes.then(task);
		this.writes = result.catch(() => {});
		return result;
	}

	async persist(id, state) {
		const directory = join(this.root, id);
		await mkdir(directory, { recursive: true, mode: 0o700 });
		await writePrivateJson(join(directory, 'config.json'), state);
		this.configurations.set(id, state);
		return state;
	}

	async start() {
		if (this.server) return;
		this.connecting ??= new Promise((resolve, reject) => {
			const server = createServer((request, response) => this.handle(request, response));
			server.once('error', reject);
			server.listen(this.port, '127.0.0.1', () => {
				server.removeListener('error', reject);
				this.server = server;
				this.port = server.address().port;
				resolve();
			});
		}).finally(() => { this.connecting = null; });
		return this.connecting;
	}

	async restore() {
		const entries = await readdir(this.root).catch(error => {
			if (error.code !== 'ENOENT') throw error;
			return [];
		});
		for (const id of entries.filter(value => /^[a-f0-9]{64}$/u.test(value))) {
			try {
				const state = await this.getConfiguration(id);
				if (state.enabled) this.configurations.set(id, state);
			} catch {
				// A damaged account configuration never prevents other Node features.
			}
		}
		if (this.configurations.size) await this.start();
	}

	async close() {
		this.server?.closeAllConnections();
		if (this.server) await new Promise(resolve => this.server.close(resolve));
		await shutdownCodexChildren();
	}

	snapshot(id, state) {
		const { key, ...visible } = state;
		return {
			...visible,
			available: Boolean(this.server),
			base: `http://127.0.0.1:${this.port}/accounts/${id}`
		};
	}

	async manage({ origin, ownerId, operation, input }) {
		if (typeof ownerId !== 'string' || !ownerId || !['https:', 'http:'].includes(URL.parse(origin)?.protocol) ||
			URL.parse(origin)?.origin !== origin || !record(input)) throw failure(400, 'Account scope is invalid.');
		const id = scopeId(origin, ownerId);
		if (operation === 'manifest') return { features: { 'node.local-ai-proxy': '1.0.1' } };
		if (operation === 'catalog') return buildAdvertisedCodexModels((await this.loadCatalog()).models).data;
		if (operation === 'discover') {
			const base = upstreamEndpoint(input.endpoint, this.port);
			const reply = await this.upstream(base, 'models', null, AbortSignal.timeout(15_000));
			if (!Array.isArray(reply.data)) throw failure(502, 'The local app did not return a model list.');
			return reply.data.filter(item => typeof item?.id === 'string').map(item => ({ id: item.id }));
		}
		if (operation === 'activity') return this.activity(id, input);
		if (operation === 'clear-activity') return this.clearActivity(id);
		return this.serialize(async () => {
			const state = await this.getConfiguration(id);
			if (operation === 'status') return this.snapshot(id, state);
			if (operation === 'key') {
				if (!state.enabled || !this.server) throw failure(409, 'Enable your local endpoints first.');
				return { key: state.key };
			}
			if (input.revision !== state.revision) throw failure(409, 'These settings changed. Reload your profiles and try again.');
			let next = { ...state, key: state.key ?? randomBytes(32).toString('hex'), revision: randomUUID() };
			switch (operation) {
				case 'save': {
					if (!Array.isArray(input.profiles) || !Number.isSafeInteger(input.retentionDays) || input.retentionDays < 0)
						throw failure(400, 'Enter valid profiles and activity retention.');
					const profiles = input.profiles.map(value => profile(value, this.port));
					if (new Set(profiles.map(value => value.id)).size !== profiles.length)
						throw failure(400, 'Endpoint IDs must be unique.');
					next = { ...next, defaultProfile: profile(input.defaultProfile, this.port, true), profiles, retentionDays: input.retentionDays };
					break;
				}
				case 'enable':
					await this.start().catch(() => { throw failure(409, 'The local proxy port is already in use, or could not be opened.'); });
					next.enabled = true;
					break;
				case 'disable':
					next.enabled = false;
					break;
				case 'rotate-key':
					next.key = randomBytes(32).toString('hex');
					break;
				case 'legacy': {
					if (state.profiles.length || JSON.stringify(state.defaultProfile) !== JSON.stringify(defaultProfile(this.port)))
						throw failure(409, 'Import is available before customizing your profiles.');
					const legacy = await privateJson(this.legacyConfig).catch(() => { throw failure(404, 'The standalone proxy configuration could not be read.'); });
					next.defaultProfile = profile({ ...legacy, name: 'Default', target: 'codex' }, this.port, true);
					next.profiles = (legacy.profiles || []).map(value => profile({ ...value, target: 'codex' }, this.port));
					break;
				}
				default: throw failure(404, 'Unknown local proxy operation.');
			}
			const saved = await this.persist(id, next);
			if (operation === 'disable' || operation === 'rotate-key') {
				for (const activity of this.active.values()) if (activity.scope === id) activity.cancelled.abort();
			}
			return this.snapshot(id, saved);
		});
	}

	async upstream(base, route, body, signal) {
		const endpoint = new URL(upstreamEndpoint(base, this.port));
		const secure = endpoint.protocol === 'https:';
		const request = secure ? requestHTTPS : requestHTTP;
		const port = Number(endpoint.port || (secure ? 443 : 80));
		const operationPath = route === 'models' ? '/models' : '/chat/completions';
		const encoded = body ? JSON.stringify(body) : null;
		let response;
		try {
			response = await new Promise((resolve, reject) => {
				// Pin the socket address independently of stored endpoint text.
				// Direct requests resolve no domain, use no proxy and follow no redirects.
				const connection = request({
					hostname: endpoint.hostname === '[::1]' ? '::1' : '127.0.0.1',
					port,
					path: endpoint.pathname + operationPath,
					method: encoded ? 'POST' : 'GET',
					agent: false,
					headers: {
						Accept: 'application/json',
						...(encoded ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(encoded) } : {})
					},
					signal
				}, resolve);
				connection.once('error', reject);
				connection.end(encoded);
			});
		} catch {
			if (signal.aborted) throw signal.reason;
			throw failure(502, 'The local app could not be reached.');
		}
		const status = response.statusCode;
		if (status >= 300 && status < 400) {
			response.destroy();
			throw failure(502, 'The local app returned a redirect.');
		}
		const payload = await new Response(Readable.toWeb(response)).json().catch(() => null);
		if (signal.aborted) throw signal.reason;
		if (status < 200 || status >= 300) {
			const missingModel = [400, 404].includes(status) && payload?.error?.code === 'model_not_found';
			throw Object.assign(failure(502, missingModel ? 'The local app did not recognize the selected model.' : 'The local app declined the request.'), { missingModel });
		}
		if (!record(payload)) throw failure(502, 'The local app returned an invalid response.');
		return payload;
	}

	async clearActivity(id) {
		const directory = join(this.root, id, 'activity');
		const files = await readdir(directory).catch(error => {
			if (error.code !== 'ENOENT') throw error;
			return [];
		});
		for (const name of files.filter(name => activityFile.test(name))) await rm(join(directory, name), { force: true });
		return { cleared: true };
	}

	async pruneActivity(id, retentionDays) {
		if (!retentionDays) return;
		const now = Date.now();
		if (now - (this.lastPruned.get(id) ?? 0) < 60 * minutes) return;
		this.lastPruned.set(id, now);
		const directory = join(this.root, id, 'activity');
		const floor = now - retentionDays * day;
		for (const name of await readdir(directory)) {
			if (activityFile.test(name) && Number(name.slice(0, 13)) < floor) await rm(join(directory, name), { force: true });
		}
	}

	async activity(id, { page = 0, filter = '', period = 'all' }) {
		if (!Number.isSafeInteger(page) || page < 0 || typeof filter !== 'string' || !['all', 'day', 'week', 'month'].includes(period)) throw failure(400, 'Activity query is invalid.');
		const state = await this.getConfiguration(id);
		const directory = join(this.root, id, 'activity');
		const files = await readdir(directory).catch(error => {
			if (error.code !== 'ENOENT') throw error;
			return [];
		});
		const floor = state.retentionDays === 0 ? 0 : Date.now() - state.retentionDays * day;
		const matches = new Map([...this.active.values()].filter(entry => entry.scope === id).map(entry => [entry.record.id, entry.record]));
		for (const name of files.filter(value => activityFile.test(value))) {
			const file = join(directory, name);
			if (Number(name.slice(0, 13)) < floor) {
				await rm(file, { force: true });
				continue;
			}
			const entry = await privateJson(file).catch(() => null);
			if (entry) matches.set(entry.id, entry);
		}
		const needle = filter.trim().toLowerCase();
		const rangeFloor = period === 'all' ? 0 : Date.now() - ({ day: 1, week: 7, month: 30 }[period] * day);
		const filtered = [...matches.values()].filter(entry => entry.startedAt >= rangeFloor &&
			[entry.id, entry.profile, entry.model, entry.operation, entry.status]
				.some(value => String(value ?? '').toLowerCase().includes(needle)));
		const totalTokens = filtered.reduce((sum, entry) => sum + (entry.usage?.total_tokens ?? 0), 0);
		const meteredCalls = filtered.filter(entry => entry.usage?.total_tokens != null).length;
		filtered.sort((a, b) => b.startedAt - a.startedAt);
		return { entries: filtered.slice(page * activitiesPerPage, (page + 1) * activitiesPerPage),
			more: filtered.length > (page + 1) * activitiesPerPage, calls: filtered.length, totalTokens, meteredCalls };
	}

	async handle(request, response) {
		const send = (status, body) => {
			if (response.destroyed) return;
			response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
			response.end(JSON.stringify(body));
		};
		let entry;
		let scope;
		if (request.headers.host !== `127.0.0.1:${this.port}` || request.headers.origin || request.headers['sec-fetch-site'])
			return send(403, { error: { message: 'Access requires a local API client.' } });
		try {
			const base = `http://127.0.0.1:${this.port}`;
			const pathname = new URL(request.url, base).pathname;
			if (pathname === manifestPath && request.method === 'GET') {
				return send(200, { schemaVersion: 1, origin: base,
					features: Object.fromEntries(routes.map(route => [route.feature, { version: route.version ?? '1.0.0' }])), routes });
			}
			if (pathname === healthPath && request.method === 'GET') return send(200, { ok: true });
			const match = /^\/accounts\/([a-f0-9]{64})(?:\/profiles\/([a-z0-9-]+))?\/v1\/(models|chat\/completions)$/u.exec(pathname);
			const operation = match?.[3];
			if (!match || request.method !== (operation === 'models' ? 'GET' : 'POST')) throw failure(404, 'Unknown local endpoint.');
			scope = match[1];
			const state = this.configurations.get(scope);
			if (!state?.enabled || !authorized(request.headers.authorization, state.key)) throw failure(401, 'A valid local API key is required.');
			const fixedId = match[2];
			const selected = fixedId ? state.profiles.find(candidate => candidate.id === fixedId) : state.defaultProfile;
			if (!selected) throw failure(404, 'Unknown endpoint profile.');
			entry = { id: randomUUID(), profile: fixedId || 'default', operation, model: selected.modelWaterfall[0],
				startedAt: Date.now(), status: 'queued', attempts: [] };
			const cancelled = new AbortController();
			this.active.set(entry.id, { scope, record: entry, cancelled });
			response.once('close', () => cancelled.abort());
			const signal = AbortSignal.any([cancelled.signal, AbortSignal.timeout(10 * minutes)]);
			let result;
			if (operation === 'models') {
				const advertised = selected.target === 'codex'
					? buildAdvertisedCodexModels((await this.loadCatalog()).models).data
					: (await this.upstream(selected.endpoint, 'models', null, signal)).data;
				if (!Array.isArray(advertised)) throw failure(502, 'The local app did not return a model list.');
				const models = new Map(advertised.filter(item => typeof item?.id === 'string').map(item => [item.id, item]));
				for (const id of selected.modelWaterfall) if (!models.has(id)) models.set(id, { id, object: 'model', owned_by: 'local' });
				result = { object: 'list', data: [...models.values()].map(model => ({
					id: model.id, object: 'model', owned_by: 'local', display_name: model.display_name,
					reasoning_efforts: model.reasoning_efforts, default_reasoning_effort: model.default_reasoning_effort, speed_modes: model.speed_modes,
					configured: selected.modelWaterfall.includes(model.id), primary: model.id === selected.modelWaterfall[0]
				})) };
			} else {
				if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
					throw failure(415, 'Send an application/json request.');
				let body;
				try {
					body = await new Response(Readable.toWeb(request)).json();
				} catch { throw failure(400, 'Send a valid chat-completions JSON body.'); }
				if (!Array.isArray(body?.messages) || !body.messages.every(record) || body.stream)
					throw failure(400, 'Send a messages array with streaming disabled.');
				result = await this.queue.enqueue(async () => {
					signal.throwIfAborted();
					entry.status = 'running';
					entry.startedRunningAt = Date.now();
					if (selected.target === 'compatible') {
						const savedRouting = fixedId || body.model == null || body.model === 'codex-default';
						const waterfall = savedRouting ? selected.modelWaterfall : [body.model];
						for (const [index, model] of waterfall.entries()) {
							if (typeof model !== 'string') throw failure(400, 'Choose a model ID.');
							try { normalizeModelId(model); } catch { throw failure(400, 'Choose a valid model ID.'); }
							entry.model = model;
							const attempt = { model, state: 'running', startedAt: Date.now() };
							entry.attempts.push(attempt);
							const settings = selected.modelWaterfallSettings[index];
							try {
								const reply = await this.upstream(selected.endpoint, operation, { ...body, model, stream: false,
									...(fixedId ? { reasoning: undefined, reasoning_effort: settings?.reasoningEffort || undefined,
										speed_mode: settings?.speedMode === 'fast' ? 'fast' : undefined }
										: savedRouting ? { reasoning_effort: body.reasoning_effort ?? (settings?.reasoningEffort || undefined),
											speed_mode: body.speed_mode ?? (settings?.speedMode === 'fast' ? 'fast' : undefined) } : {}) }, signal);
								attempt.state = 'success';
								return reply;
							} catch (error) {
								attempt.state = 'error';
								if (!error.missingModel || index + 1 === waterfall.length) throw error;
							} finally {
								attempt.durationMs = Date.now() - attempt.startedAt;
							}
						}
					}
					const routing = fixedId ? selected : await resolveRequestRouting(body, selected, undefined, this.loadCatalog);
					const completion = await this.completeCodex({
						...routing, messages: normalizeMessages(body.messages), signal,
						wantsJson: ['json_object', 'json_schema'].includes(body.response_format?.type),
						maxCompletionTokens: body.max_completion_tokens ?? body.max_tokens ?? null, temperature: body.temperature ?? null,
						onAttempt: attempt => { entry.attempts[attempt.index] = attempt; }
					});
					entry.model = completion.model;
					return chatCompletionResponse(completion);
				}, { signal });
			}
			entry.status = 'succeeded';
			entry.usage = usageProjection(result?.usage);
			send(200, result);
		} catch (error) {
			if (entry) entry.status = 'failed';
			const timedOut = error.name === 'TimeoutError' || error.code === 'CODEX_EXEC_TIMEOUT';
			const status = error.statusCode || (timedOut ? 504 : error.code === 'CODEX_QUEUE_SATURATED' ? 503 : 502);
			send(status, { error: { message: error.statusCode ? error.message : 'The local completion could not be completed.' } });
		} finally {
			if (entry) {
				entry.finishedAt = Date.now();
				const directory = join(this.root, scope, 'activity');
				try {
					await mkdir(directory, { recursive: true, mode: 0o700 });
					await writePrivateJson(join(directory, `${entry.startedAt}-${entry.id}.json`), entry);
					await this.pruneActivity(scope, this.configurations.get(scope)?.retentionDays);
				} catch {
					// Activity storage failure does not change an inference result.
				}
				this.active.delete(entry.id);
			}
		}
	}
}
