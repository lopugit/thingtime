'use strict';

// Web-bundle hot updates. The selected https origin publishes
// /desktop-web-bundle.json (written by the Vite build): every emitted client
// file with its SHA-256. Desktop downloads a newer build in the background,
// verifies each file, and the local renderer server then serves that build's
// shell and assets instead of the bundled ones. Pages pick it up on the next
// reload or navigation; nothing restarts and nothing asks.
//
// Only the client bundle changes. The bundled Nitro server, the preload bridge
// and the native app stay as installed, so a manifest whose desktopContract
// differs from DESKTOP_CONTRACT is ignored until the app itself updates.

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const MANIFEST_PATH = '/desktop-web-bundle.json';
const DESKTOP_CONTRACT = 1;
const SHA256 = /^[a-f0-9]{64}$/;
// Vite output only: index.html plus hashed files under assets/ and a few
// top-level emitted scripts. No traversal, no query strings.
const FILE_PATH = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;

const CONTENT_TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ttf': 'font/ttf',
	'.wasm': 'application/wasm',
	'.map': 'application/json; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8'
};

function contentType(filePath) {
	return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

/** Returns a clean manifest or null. Never throws on remote input. */
function parseManifest(value) {
	if (!value || typeof value !== 'object') return null;
	if (value.schemaVersion !== 1 || value.desktopContract !== DESKTOP_CONTRACT) return null;
	if (typeof value.builtAt !== 'string' || Number.isNaN(Date.parse(value.builtAt))) return null;
	if (!value.files || typeof value.files !== 'object' || Array.isArray(value.files)) return null;
	const files = {};
	for (const [filePath, entry] of Object.entries(value.files)) {
		if (!FILE_PATH.test(filePath) || filePath.split('/').some((part) => part === '.' || part === '..')) return null;
		if (!entry || !SHA256.test(entry.sha256) || !Number.isSafeInteger(entry.size) || entry.size < 0) return null;
		files[filePath] = { sha256: entry.sha256, size: entry.size };
	}
	if (!files['/index.html']) return null;
	return {
		schemaVersion: 1,
		desktopContract: DESKTOP_CONTRACT,
		builtAt: new Date(value.builtAt).toISOString(),
		gitCommit: typeof value.gitCommit === 'string' ? value.gitCommit.slice(0, 64) : null,
		files
	};
}

function isNewer(manifest, baseline) {
	if (!baseline?.builtAt) return true;
	if (manifest.gitCommit && baseline.gitCommit && manifest.gitCommit === baseline.gitCommit) return false;
	// shortcut: build time, not commit ancestry, decides "newer"; a redeploy of an
	// older commit would win until the next main deploy. Compare commit dates if that bites.
	return Date.parse(manifest.builtAt) > Date.parse(baseline.builtAt);
}

async function writeAtomic(file, bytes) {
	const temporary = `${file}.${randomUUID()}.tmp`;
	try {
		await fs.writeFile(temporary, bytes, { mode: 0o600 });
		await fs.rename(temporary, file);
	} finally {
		await fs.rm(temporary, { force: true });
	}
}

/**
 * @param {object} options
 * @param {string} options.storeDir   userData/web-bundle
 * @param {() => string|null} options.origin   selected https origin, or null when updates must not run
 * @param {() => {builtAt?: string, gitCommit?: string}} options.bundled   metadata of the installed web bundle
 * @param {() => boolean} [options.enabled]
 * @param {typeof fetch} [options.fetch]
 */
function createWebBundleUpdater({ storeDir, origin, bundled, enabled = () => true, fetch: fetchImpl = fetch, log = () => {} }) {
	const filesDir = path.join(storeDir, 'files');
	const stateFile = path.join(storeDir, 'active.json');
	let active = null; // { origin, manifest, previous: manifest|null }
	let checking = null;
	let timer = null;

	async function load() {
		try {
			const record = JSON.parse(await fs.readFile(stateFile, 'utf8'));
			const manifest = parseManifest(record?.manifest);
			if (!manifest || typeof record.origin !== 'string' || !isNewer(manifest, bundled())) return;
			for (const entry of Object.values(manifest.files)) await fs.access(path.join(filesDir, entry.sha256));
			active = { origin: record.origin, manifest, previous: parseManifest(record.previous) };
		} catch {
			active = null;
		}
	}

	function current() {
		const selected = origin();
		if (!active || !selected || active.origin !== selected || !enabled()) return null;
		return active.manifest;
	}

	async function download(base, filePath, entry) {
		const target = path.join(filesDir, entry.sha256);
		try {
			await fs.access(target);
			return;
		} catch {}
		const response = await fetchImpl(new URL(filePath, base), { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(60000) });
		if (!response.ok) throw new Error(`${filePath}: HTTP ${response.status}`);
		const bytes = Buffer.from(await response.arrayBuffer());
		const digest = createHash('sha256').update(bytes).digest('hex');
		if (bytes.length !== entry.size || digest !== entry.sha256) throw new Error(`${filePath}: checksum mismatch`);
		await writeAtomic(target, bytes);
	}

	async function collectGarbage() {
		const keep = new Set();
		for (const manifest of [active?.manifest, active?.previous]) {
			for (const entry of Object.values(manifest?.files || {})) keep.add(entry.sha256);
		}
		for (const name of await fs.readdir(filesDir).catch(() => [])) {
			if (!keep.has(name)) await fs.rm(path.join(filesDir, name), { force: true });
		}
	}

	async function runCheck() {
		const base = origin();
		if (!base || !enabled()) return { status: 'disabled' };
		const response = await fetchImpl(new URL(MANIFEST_PATH, base), { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
		if (response.status === 404) return { status: 'unpublished' };
		if (!response.ok) throw new Error(`manifest: HTTP ${response.status}`);
		const manifest = parseManifest(await response.json());
		if (!manifest) return { status: 'incompatible' };
		const baseline = active?.origin === base ? active.manifest : bundled();
		if (!isNewer(manifest, baseline) || !isNewer(manifest, bundled())) return { status: 'current' };
		await fs.mkdir(filesDir, { recursive: true, mode: 0o700 });
		for (const [filePath, entry] of Object.entries(manifest.files)) await download(base, filePath, entry);
		const previous = active?.origin === base ? active.manifest : null;
		await writeAtomic(stateFile, `${JSON.stringify({ origin: base, manifest, previous })}\n`);
		active = { origin: base, manifest, previous };
		await collectGarbage();
		log(`web bundle ${manifest.gitCommit || manifest.builtAt} ready`);
		return { status: 'updated', builtAt: manifest.builtAt, gitCommit: manifest.gitCommit };
	}

	function check() {
		checking ||= runCheck()
			.catch((error) => {
				log(`web bundle check failed: ${error.message}`);
				return { status: 'error', error: error.message };
			})
			.finally(() => { checking = null; });
		return checking;
	}

	/** Serve the active build's shell and assets. Returns false to fall through to Nitro. */
	async function handleRequest(request, response) {
		const manifest = current();
		if (!manifest || !['GET', 'HEAD'].includes(request.method)) return false;
		let pathname;
		try { pathname = new URL(request.url, 'http://127.0.0.1').pathname; } catch { return false; }
		let entry = manifest.files[pathname];
		let isShell = pathname === '/index.html';
		if (!entry) {
			// Document navigations to app routes get the active shell, like the SPA fallback.
			const isDocument = request.headers['sec-fetch-dest'] === 'document' ||
				(!request.headers['sec-fetch-dest'] && String(request.headers.accept || '').includes('text/html'));
			if (!isDocument || pathname.startsWith('/api/') || path.extname(pathname)) return false;
			// Nitro adds X-Frame-Options and a strict CSP to this page; let it serve it.
			if (/^\/credentials\/import\/?$/.test(pathname)) return false;
			entry = manifest.files['/index.html'];
			isShell = true;
		}
		// An older document may still ask for its own lazy chunks; keep the previous build's files.
		let bytes;
		try {
			bytes = await fs.readFile(path.join(filesDir, entry.sha256));
		} catch {
			return false;
		}
		response.writeHead(200, {
			'Content-Type': contentType(isShell ? '/index.html' : pathname),
			'Content-Length': bytes.length,
			'Cache-Control': isShell ? 'no-store' : 'public, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff',
			'X-Thingtime-Web-Bundle': manifest.gitCommit || manifest.builtAt
		});
		response.end(request.method === 'HEAD' ? undefined : bytes);
		return true;
	}

	/** Previous-build assets stay reachable so open pages can still lazy-load. */
	async function handlePreviousAsset(request, response) {
		const previous = active?.previous;
		if (!previous || !current() || !['GET', 'HEAD'].includes(request.method)) return false;
		let pathname;
		try { pathname = new URL(request.url, 'http://127.0.0.1').pathname; } catch { return false; }
		const entry = previous.files[pathname];
		if (!entry || pathname === '/index.html') return false;
		let bytes;
		try { bytes = await fs.readFile(path.join(filesDir, entry.sha256)); } catch { return false; }
		response.writeHead(200, { 'Content-Type': contentType(pathname), 'Content-Length': bytes.length, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
		response.end(request.method === 'HEAD' ? undefined : bytes);
		return true;
	}

	return {
		load,
		check,
		async handle(request, response) {
			return (await handleRequest(request, response)) || (await handlePreviousAsset(request, response));
		},
		/** Identity of the build a fresh document load would get now. */
		buildId() {
			const manifest = current();
			return manifest ? (manifest.gitCommit || manifest.builtAt) : 'bundled';
		},
		status() {
			const manifest = current();
			return manifest ? { active: true, builtAt: manifest.builtAt, gitCommit: manifest.gitCommit } : { active: false };
		},
		start(intervalMs = 15 * 60 * 1000) {
			if (timer) return;
			void check();
			timer = setInterval(() => void check(), intervalMs);
			timer.unref?.();
		},
		stop() {
			if (timer) clearInterval(timer);
			timer = null;
		}
	};
}

module.exports = { createWebBundleUpdater, parseManifest, isNewer, MANIFEST_PATH, DESKTOP_CONTRACT };
