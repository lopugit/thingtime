'use strict';

const crypto = require('node:crypto');
// Plain fs: Electron's fs treats app.asar as a folder and cannot delete it.
const fs = process.versions.electron ? require('original-fs') : require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { cacheInstalledBundle, cacheReleaseArchive, getCachedBundles, removeCachedBundle, selectCacheableAsset } = require('./release-cache.cjs');

// Only the main release lane publishes this exact tag shape. PR builds carry
// `-pr.N.<branch>` and unsigned builds `.unsigned`, so neither can match.
const MAIN_RELEASE_TAG = /^electron-v(\d+\.\d+\.\d+\+build\.(\d+)\.g([0-9a-f]{12}))$/u;
const FULL_SHA = /^[0-9a-f]{40}$/u;
const TEAM_ID = /^[A-Z0-9]{10}$/u;
const STATE_FORMAT = 1;
const STATE_FILE = 'auto-update.json';
const RESULT_FILE = 'auto-update-result.json';
const PRODUCTION_BRANCH = 'main';
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 60 * 1000;
const MAX_APPLY_ATTEMPTS = 3;

function mainRelease(raw) {
	if (!raw || typeof raw !== 'object' || raw.draft === true || raw.prerelease === true) return null;
	const match = typeof raw.tag_name === 'string' ? raw.tag_name.match(MAIN_RELEASE_TAG) : null;
	const commit = typeof raw.target_commitish === 'string' ? raw.target_commitish.toLowerCase() : '';
	if (!match || !FULL_SHA.test(commit) || !commit.startsWith(match[3])) return null;
	const asset = selectCacheableAsset(raw.assets);
	if (!asset?.downloadUrl || !asset.name || !Number.isSafeInteger(asset.size)) return null;
	return {
		asset,
		branch: PRODUCTION_BRANCH,
		buildNumber: Number(match[2]),
		commit,
		id: String(raw.id ?? raw.tag_name),
		name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : raw.tag_name,
		publishedAt: typeof raw.published_at === 'string' ? raw.published_at : null,
		pullRequestNumber: null,
		releaseUrl: typeof raw.html_url === 'string' ? raw.html_url : null,
		tag: raw.tag_name,
		version: match[1]
	};
}

function newestMainRelease(rawReleases) {
	return (Array.isArray(rawReleases) ? rawReleases : [rawReleases])
		.map(mainRelease)
		.filter(Boolean)
		.sort((left, right) => right.buildNumber - left.buildNumber)[0] || null;
}

function readBundleIdentity(appPath) {
	try {
		const metadata = JSON.parse(fs.readFileSync(path.join(appPath, 'Contents', 'Resources', 'web', 'metadata.json'), 'utf8'));
		return {
			builtAt: typeof metadata.builtAt === 'string' ? metadata.builtAt : null,
			commit: typeof metadata.gitCommit === 'string' && FULL_SHA.test(metadata.gitCommit) ? metadata.gitCommit : null,
			tag: typeof metadata.desktopRelease?.tag === 'string' ? metadata.desktopRelease.tag : null
		};
	} catch {
		return null;
	}
}

function teamIdentifier(appPath, run = spawnSync) {
	const result = run('/usr/bin/codesign', ['--display', '--verbose=2', appPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	const team = `${result.stdout || ''}\n${result.stderr || ''}`.match(/^TeamIdentifier=(\S+)$/mu)?.[1] || '';
	return !result.error && result.status === 0 && TEAM_ID.test(team) ? team : null;
}

// compareStatus(base, head) returns GitHub's compare status: `behind` means
// head is an ancestor of base. Both directions below keep the response tiny on
// the expected path because the merge base equals head.
async function releaseIsNewer(installed, release, compareStatus) {
	if (!installed || installed.tag === release.tag || installed.commit === release.commit) return false;
	const installedMain = installed.tag?.match(MAIN_RELEASE_TAG);
	if (installedMain) return release.buildNumber > Number(installedMain[2]);
	if (installed.commit) {
		const status = await compareStatus(release.commit, installed.commit).catch(() => null);
		if (status === 'behind') return true;
		if (status === 'ahead' || status === 'identical') return false;
	}
	// A diverged or unpublished local build is replaced only by a main release
	// published after it was built.
	const published = Date.parse(release.publishedAt || '');
	const built = Date.parse(installed.builtAt || '');
	return Number.isFinite(published) && Number.isFinite(built) && published > built;
}

class AppAutoUpdater {
	constructor(options) {
		this.options = { checkIntervalMs: CHECK_INTERVAL_MS, firstCheckDelayMs: FIRST_CHECK_DELAY_MS, readTeam: teamIdentifier, ...options };
		this.status = { lastCheckedAt: null, lastError: null, latest: null, state: 'idle' };
		this.running = null;
		this.timers = [];
	}

	statePath() {
		return path.join(this.options.cacheRoot(), STATE_FILE);
	}

	readState() {
		try {
			const parsed = JSON.parse(fs.readFileSync(this.statePath(), 'utf8'));
			if (parsed?.format === STATE_FORMAT) return { owned: Array.isArray(parsed.owned) ? parsed.owned : [], staged: parsed.staged || null };
		} catch {
			// Missing or unreadable state only means nothing is staged.
		}
		return { owned: [], staged: null };
	}

	writeState(state) {
		const destination = this.statePath();
		const temporary = `${destination}.${process.pid}.${crypto.randomUUID()}`;
		fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
		fs.writeFileSync(temporary, `${JSON.stringify({ ...state, format: STATE_FORMAT }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
		fs.renameSync(temporary, destination);
	}

	stagedEntry(state = this.readState()) {
		if (!state.staged?.key) return null;
		return getCachedBundles(this.options.cacheRoot()).find((entry) => entry.key === state.staged.key) || null;
	}

	snapshot() {
		const staged = this.options.targetApp() ? this.readState().staged : null;
		return {
			...this.status,
			enabled: this.options.enabled(),
			staged: staged ? { tag: staged.tag, version: staged.version } : null,
			supported: Boolean(this.options.targetApp())
		};
	}

	start() {
		if (!this.options.targetApp()) return;
		const run = () => void this.check().catch(() => {});
		this.timers.push(setTimeout(run, this.options.firstCheckDelayMs), setInterval(run, this.options.checkIntervalMs));
	}

	stop() {
		for (const timer of this.timers) clearTimeout(timer);
		this.timers = [];
	}

	check() {
		this.running ||= this.runCheck().finally(() => {
			this.running = null;
			this.options.onChange?.(this.snapshot());
		});
		return this.running;
	}

	async runCheck() {
		const targetApp = this.options.targetApp();
		if (!targetApp) return this.setStatus('unsupported');
		if (!this.options.enabled()) return this.setStatus('disabled');
		this.status.lastCheckedAt = new Date().toISOString();
		this.status.lastError = null;
		this.setStatus('checking');
		try {
			this.sweepAbandonedDownloads();
			const state = this.readState();
			const installed = readBundleIdentity(targetApp);
			this.reconcileResult(state, installed);
			const release = await this.latestMainRelease();
			this.status.latest = release ? { tag: release.tag, version: release.version } : null;
			if (!release) return this.setStatus('current');
			if (state.staged?.tag === release.tag && this.stagedEntry(state)) {
				return this.setStatus(state.staged.attempts >= MAX_APPLY_ATTEMPTS ? 'failed' : 'staged');
			}
			if (!(await releaseIsNewer(installed, release, (base, head) => this.compareStatus(base, head)))) return this.setStatus('current');
			const onMain = await this.compareStatus(PRODUCTION_BRANCH, release.commit);
			if (onMain !== 'behind' && onMain !== 'identical') throw new Error(`${release.tag} is not on ${PRODUCTION_BRANCH}; it was not downloaded.`);
			const team = this.options.readTeam(targetApp);
			if (!team) throw new Error('The installed Thingtime app has no Developer ID team to match updates against.');
			this.setStatus('downloading');
			const entry = await this.download(release, team, state);
			this.setStatus('verifying');
			await this.cacheRecoveryCopy(targetApp, installed, state);
			state.staged = {
				attempts: 0,
				commit: release.commit,
				installedCommit: installed?.commit || null,
				key: entry.key,
				stagedAt: new Date().toISOString(),
				tag: release.tag,
				team,
				version: release.version
			};
			this.writeState(state);
			this.options.log?.(`Staged Thingtime ${release.version}; it installs when Thingtime quits.`);
			return this.setStatus('staged');
		} catch (error) {
			this.status.lastError = error instanceof Error ? error.message : String(error);
			this.options.log?.(`Thingtime auto-update failed: ${this.status.lastError}`);
			return this.setStatus('error');
		}
	}

	setStatus(state) {
		this.status.state = state;
		return this.snapshot();
	}

	// A quit during a download or extraction leaves its temporary files behind.
	sweepAbandonedDownloads() {
		const cacheRoot = this.options.cacheRoot();
		const cutoff = Date.now() - 6 * 60 * 60 * 1000;
		const candidates = [];
		try {
			for (const name of fs.readdirSync(path.join(cacheRoot, 'downloads'))) candidates.push(path.join(cacheRoot, 'downloads', name));
		} catch {
			// No downloads directory yet.
		}
		try {
			for (const name of fs.readdirSync(cacheRoot)) if (name.startsWith('.extract-')) candidates.push(path.join(cacheRoot, name));
		} catch {
			// No cache yet.
		}
		for (const candidate of candidates) {
			try {
				if (fs.lstatSync(candidate).mtimeMs < cutoff) fs.rmSync(candidate, { force: true, recursive: true });
			} catch {
				// Another process removed it first.
			}
		}
	}

	reconcileResult(state, installed) {
		const resultPath = path.join(this.options.cacheRoot(), RESULT_FILE);
		let result = null;
		try {
			result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
			fs.rmSync(resultPath, { force: true });
		} catch {
			// No helper result is waiting.
		}
		if (result && result.ok !== true && typeof result.error === 'string') this.status.lastError = `The last update did not install: ${result.error}`;
		if (state.staged && installed?.commit === state.staged.commit) {
			state.staged = null;
			this.writeState(state);
		}
	}

	async latestMainRelease() {
		const latest = await this.options.fetchJson(`${this.options.repoApi}/releases/latest`).catch(() => null);
		return mainRelease(latest) || newestMainRelease(await this.options.fetchJson(`${this.options.repoApi}/releases?per_page=100`));
	}

	async compareStatus(base, head) {
		const value = await this.options.fetchJson(`${this.options.repoApi}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`);
		return typeof value?.status === 'string' ? value.status : null;
	}

	async verifyCandidate(appPath, release, team) {
		await this.options.verifyApp(appPath);
		if (this.options.readTeam(appPath) !== team) throw new Error(`${release.tag} is not signed by the installed app's Developer ID team.`);
		const identity = readBundleIdentity(appPath);
		if (identity?.tag !== release.tag || identity.commit !== release.commit) throw new Error(`${release.tag} does not contain the build its release names.`);
	}

	async download(release, team, state) {
		const cacheRoot = this.options.cacheRoot();
		this.prune(state, 'release');
		const downloads = path.join(cacheRoot, 'downloads');
		fs.mkdirSync(downloads, { recursive: true, mode: 0o700 });
		const archivePath = path.join(downloads, `${crypto.randomUUID()}-${release.asset.name.replace(/[^\w.\-+]+/gu, '-')}`);
		try {
			await this.options.downloadFile(release.asset.downloadUrl, archivePath, { expectedBytes: release.asset.size, maximumBytes: this.options.maxArchiveBytes });
			const entry = await cacheReleaseArchive({ archivePath, cacheRoot, release, verifyApp: (appPath) => this.verifyCandidate(appPath, release, team) });
			if (entry.alreadyCached) await this.verifyCandidate(entry.appPath, release, team);
			else state.owned.push({ key: entry.key, kind: 'release' });
			this.writeState(state);
			return entry;
		} finally {
			fs.rmSync(archivePath, { force: true });
		}
	}

	// A copy of the app being replaced, for Settings → versions & recovery.
	// Local builds are not notarized, so this is best effort.
	async cacheRecoveryCopy(targetApp, installed, state) {
		const label = installed?.tag?.replace(/^electron-v/u, '') || installed?.commit?.slice(0, 12);
		if (!label) return;
		const release = { name: `Thingtime ${label} (before automatic update)`, tag: `installed-${label}`, version: label };
		try {
			const entry = await cacheInstalledBundle({ cacheRoot: this.options.cacheRoot(), release, sourceApp: targetApp, verifyApp: this.options.verifyApp });
			if (entry.alreadyCached) return;
			this.prune(state, 'recovery');
			state.owned.push({ key: entry.key, kind: 'recovery' });
			this.writeState(state);
		} catch {
			// Local builds are not notarized and a full cache is the person's
			// choice; neither blocks the update.
		}
	}

	// Removes only bundles this updater created, never one the person cached.
	// A new release replaces the staged one.
	prune(state, kind) {
		state.owned = state.owned.filter((entry) => {
			if (entry?.kind !== kind) return true;
			try {
				removeCachedBundle({ cacheRoot: this.options.cacheRoot(), key: entry.key });
			} catch {
				// Already removed in the release browser.
			}
			return false;
		});
		if (kind === 'release') state.staged = null;
	}

	// Called synchronously while Thingtime quits. Returns true when the
	// detached installer was started.
	applyOnQuit({ relaunch = false } = {}) {
		const targetApp = this.options.targetApp();
		if (!targetApp || !this.options.enabled()) return false;
		const state = this.readState();
		const entry = this.stagedEntry(state);
		if (!entry || state.staged.attempts >= MAX_APPLY_ATTEMPTS) return false;
		if ((readBundleIdentity(targetApp)?.commit || null) !== state.staged.installedCommit) {
			// Someone installed another version since this one was staged.
			state.staged = null;
			this.writeState(state);
			return false;
		}
		state.staged.attempts += 1;
		this.writeState(state);
		this.options.spawnInstaller(entry, {
			expectedTeam: state.staged.team,
			relaunch,
			resultPath: path.join(this.options.cacheRoot(), RESULT_FILE),
			targetDir: path.dirname(targetApp)
		});
		return true;
	}
}

module.exports = {
	AppAutoUpdater,
	MAIN_RELEASE_TAG,
	MAX_APPLY_ATTEMPTS,
	mainRelease,
	newestMainRelease,
	readBundleIdentity,
	releaseIsNewer,
	teamIdentifier
};
