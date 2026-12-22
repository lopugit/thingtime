// Reads Commander's file record history, newest first, for the History page.
// It runs Commander's own indexer in read-only `--reader` mode against
// Commander's index on this Mac: paths and metadata only, never file contents,
// and nothing leaves the device.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const FILE_HISTORY_VERSION = '1.0.0';
const COMMANDER_BUNDLE_ID = 'com.thingtime.Commander';
const DEFAULT_LIMIT = 100;
// Processing page size, not a history limit: later pages read the rest.
const MAX_LIMIT = 500;
const NEWEST = Number.MAX_SAFE_INTEGER;

async function bundleIdentifier(bundle) {
	try {
		const { stdout } = await promisify(execFile)(
			'/usr/bin/plutil',
			['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')],
			{ encoding: 'utf8', timeout: 3000 }
		);
		return stdout.trim();
	} catch {
		return null;
	}
}

function parseFileHistoryRequest(request) {
	if (!request || typeof request !== 'object' || request.version !== FILE_HISTORY_VERSION) throw new Error('Unsupported file history request.');
	const { before = null, limit = DEFAULT_LIMIT, path: filePath = null, under = null, includeIgnored = false } = request;
	if (before !== null && !(Number.isSafeInteger(before) && before > 0)) throw new Error('Invalid file history cursor.');
	if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new Error('Invalid file history page size.');
	if (filePath !== null && (typeof filePath !== 'string' || !filePath.startsWith('/') || filePath.includes('\0'))) throw new Error('Invalid file history path.');
	if (under !== null && (typeof under !== 'string' || !under.startsWith('/') || under.includes('\0') || filePath !== null)) throw new Error('Invalid file history folder.');
	if (typeof includeIgnored !== 'boolean') throw new Error('Invalid file history option.');
	return { before: before ?? NEWEST, limit, path: filePath, under, includeIgnored };
}

class CommanderFileHistory {
	constructor({ home = os.homedir(), identify = bundleIdentifier, spawnProcess = spawn, timeoutMs = 15_000 } = {}) {
		this.home = home;
		this.identify = identify;
		this.spawnProcess = spawnProcess;
		this.timeoutMs = timeoutMs;
		this.applications = [path.join(home, 'Applications', 'Commander.app'), '/Applications/Commander.app'];
		this.database = path.join(home, 'Library', 'Application Support', 'Commander', 'filesystem-index.sqlite3');
	}

	/** Commander's indexer binary, or null when Commander is not installed. */
	async locate() {
		for (const bundle of this.applications) {
			if ((await this.identify(bundle)) !== COMMANDER_BUNDLE_ID) continue;
			const binary = path.join(bundle, 'Contents', 'Resources', 'commander-indexer');
			try {
				await fs.access(binary, fs.constants.X_OK);
				return binary;
			} catch {}
		}
		return null;
	}

	async request(raw) {
		const request = parseFileHistoryRequest(raw);
		const binary = await this.locate();
		if (!binary) return { version: FILE_HISTORY_VERSION, available: false, reason: 'commander-missing' };
		// The reader would create an empty index; Commander has not indexed yet.
		try {
			await fs.access(this.database);
		} catch {
			return { version: FILE_HISTORY_VERSION, available: false, reason: 'not-indexed' };
		}
		const result = await this.#read(binary, request);
		// Commander builds before newest-first paging ignore `before`.
		if (result.order !== 'newest') return { version: FILE_HISTORY_VERSION, available: false, reason: 'commander-outdated' };
		// `under` is echoed only by indexers that apply it; older ones return every path.
		if (request.under !== null && result.under !== request.under) return { version: FILE_HISTORY_VERSION, available: false, reason: 'commander-outdated' };
		return { version: FILE_HISTORY_VERSION, available: true, entries: result.entries, next: result.next ?? null };
	}

	#read(binary, { before, limit, path: filePath, under, includeIgnored }) {
		return new Promise((resolve, reject) => {
			const child = this.spawnProcess(binary, ['serve', '--reader', '--database', this.database], { stdio: ['pipe', 'pipe', 'ignore'] });
			let buffered = '';
			let settled = false;
			const finish = (error, value) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				child.stdin.end();
				if (error) child.kill('SIGKILL');
				error ? reject(error) : resolve(value);
			};
			const timer = setTimeout(() => finish(new Error('Reading Commander file history timed out.')), this.timeoutMs);
			child.on('error', (error) => finish(error));
			child.stdin.on('error', () => {}); // An early exit is reported by 'exit'.
			child.on('exit', () => finish(new Error('Commander file history reader exited early.')));
			child.stdout.setEncoding('utf8');
			child.stdout.on('data', (chunk) => {
				buffered += chunk;
				let newline;
				while ((newline = buffered.indexOf('\n')) >= 0) {
					const line = buffered.slice(0, newline);
					buffered = buffered.slice(newline + 1);
					let message;
					try {
						message = JSON.parse(line);
					} catch {
						continue;
					}
					if (message.id !== 'file-history' || message.event) continue;
					if (!message.ok) return finish(new Error(message.error?.message || 'Commander could not read file history.'));
					return finish(null, message.result);
				}
			});
			child.stdin.write(JSON.stringify({ id: 'file-history', operation: 'history', before, limit, path: filePath, ...(under ? { under } : {}), includeIgnored }) + '\n');
		});
	}
}

module.exports = { CommanderFileHistory, FILE_HISTORY_VERSION, parseFileHistoryRequest };
