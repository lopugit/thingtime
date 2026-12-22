import crypto from 'node:crypto';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const electronDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { createNativeBundleBuildMetadata } = require('./native-bundle-metadata.cjs');
const { inventoryDirectory } = require('../../native-bundles/inventory.cjs');
const { normalizeBuildEndpointConfiguration, normalizeEndpointUrl } = require('../lib/desktop-settings.cjs');
const repoRoot = path.resolve(electronDir, '..');
const remixDir = path.join(repoRoot, 'remix');
const stagedWebDir = path.join(electronDir, 'dist', 'web');
const stagedAiDir = path.join(electronDir, 'dist', 'ai');
const stagedAgentRuntimeDir = path.join(electronDir, 'dist', 'agent-browser-runtime');
const mcpDir = path.join(repoRoot, 'MCP');
const aiBundle = path.join(mcpDir, 'dist-desktop', 'desktop.mjs');
const nodeRuntimeBundle = path.join(mcpDir, 'dist-desktop', 'nodeRuntime.mjs');
const remixOutputDir = path.join(remixDir, '.output');
const desktopReleaseMetadata = {
  baseVersion: process.env.THINGTIME_ELECTRON_BASE_VERSION || null,
  buildNumber: process.env.THINGTIME_ELECTRON_BUILD_NUMBER || null,
  tag: process.env.THINGTIME_ELECTRON_RELEASE_TAG || null,
  version: String(process.env.THINGTIME_ELECTRON_RELEASE_VERSION || '').trim() || null
};

function nativeBundleBuildMetadata() {
  // Inspect the runtime shipped by this shell, rather than the Node process
  // running the build. Native addons compiled for another ABI cannot update it.
  const runtime = spawnSync(require('electron'), ['-p', 'JSON.stringify({platform:process.platform,arch:process.arch,versions:process.versions})'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  });
  if (runtime.status !== 0) throw new Error('Could not inspect the packaged Electron runtime ABI.');
  const inspected = JSON.parse(runtime.stdout.trim());
  return createNativeBundleBuildMetadata({
    inspected,
    packageVersion: require('../package.json').version,
    releaseVersion: process.env.THINGTIME_ELECTRON_RELEASE_VERSION
  });
}

function desktopEndpointMetadata() {
	const configuredOptions = process.env.THINGTIME_DESKTOP_ENDPOINT_OPTIONS_JSON
		? JSON.parse(process.env.THINGTIME_DESKTOP_ENDPOINT_OPTIONS_JSON)
		: [];
	if (!Array.isArray(configuredOptions)) throw new Error('THINGTIME_DESKTOP_ENDPOINT_OPTIONS_JSON must be a JSON array.');
	const options = [...configuredOptions];
	const configuredDefault = process.env.THINGTIME_DESKTOP_DEFAULT_ENDPOINT;
	let defaultId = 'production';
	if (configuredDefault) {
		const url = normalizeEndpointUrl(configuredDefault);
		const existing = options.find((entry) => {
			try {
				return normalizeEndpointUrl(entry?.url) === url;
			} catch {
				return false;
			}
		});
		defaultId = existing?.id || `build-${crypto.createHash('sha256').update(url).digest('hex').slice(0, 12)}`;
		if (!existing) {
			options.unshift({
				id: defaultId,
				label: process.env.THINGTIME_DESKTOP_DEFAULT_ENDPOINT_LABEL || 'This build preview',
				url
			});
		}
	}
	const normalized = normalizeBuildEndpointConfiguration({ desktopEndpoints: { defaultId, options } });
	if (normalized.options.length !== options.length || (options.length && !normalized.options.some((entry) => entry.id === defaultId))) {
		throw new Error('Thingtime desktop endpoint build metadata is invalid.');
	}
	return normalized;
}

const corepackCommand = process.platform === 'win32' ? 'corepack.cmd' : 'corepack';
const pnpmExecPath = process.env.npm_execpath && process.env.npm_execpath.includes('pnpm') ? process.env.npm_execpath : null;
const pnpmRunner = pnpmExecPath
  ? /\.(?:cjs|mjs|js)$/i.test(pnpmExecPath)
    ? { command: process.execPath, args: [pnpmExecPath] }
    : { command: pnpmExecPath, args: [] }
  : { command: corepackCommand, args: ['pnpm'] };
// Node cannot spawn a .cmd shim without a shell. Use npm's actual JS entry on
// Windows so paths/arguments never pass through command interpolation.
const npmRunner = process.platform === 'win32'
  ? { command: process.execPath, args: [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')] }
  : { command: 'npm', args: [] };

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || repoRoot,
    env: {
      ...process.env,
      ...(options.env || {})
    },
    stdio: 'inherit'
  });

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
  }
}

function readGitValue(args) {
  const result = spawnSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  });

  return result.status === 0 ? result.stdout.trim() : null;
}

// Record the source before any build step can touch tracked files. The stable
// app installer only accepts a clean tree at freshly fetched origin/main
// (electron/lib/separate-apps.cjs). Untracked files are not counted.
const sourceRecord = {
  gitBranch: readGitValue(['rev-parse', '--abbrev-ref', 'HEAD']),
  gitCommit: readGitValue(['rev-parse', 'HEAD']),
  gitDirty: (() => {
    const status = readGitValue(['status', '--porcelain', '--untracked-files=no']);
    return status === null ? null : status.length > 0;
  })()
};

function runRemixScript(script, options = {}) {
  run(pnpmRunner.command, [...pnpmRunner.args, '--dir', remixDir, 'run', script], options);
}

// Fail before expensive builds when this checkout has no executable shell ABI.
const nativeBundle = nativeBundleBuildMetadata();

// Mail and database staging resolve packages from Remix before its build runs.
// Repair fresh-worktree dependency links through the shared preflight first.
run(process.execPath, [path.join(remixDir, 'scripts/ensure-dependencies.js')]);

// MCP has its own npm lockfile and is not part of the Remix pnpm workspace.
// Install it from that lockfile before the expensive web build, including in a
// fresh worktree where MCP/node_modules is intentionally absent.
run(npmRunner.command, [...npmRunner.args, 'ci', '--prefix', mcpDir, '--no-audit', '--no-fund']);
run(process.execPath, [path.join(electronDir, 'scripts/build-mail.mjs')]);
run(process.execPath, [path.join(electronDir, 'scripts/build-database.mjs')]);

await rm(stagedWebDir, { force: true, recursive: true });
await rm(stagedAiDir, { force: true, recursive: true });
await rm(remixOutputDir, { force: true, recursive: true });

runRemixScript('ensure-bcrypt');
// The desktop build needs pinned Mapbox assets and branch metadata, not the
// local-development .env writer (a Bash script unavailable on native Windows).
run(process.execPath, [path.join(remixDir, 'scripts/ensure-mapbox-assets.mjs')]);
process.env.THINGTIME_BRANCH_NAME ||= readGitValue(['branch', '--show-current']) || 'unknown';
runRemixScript('build:client');
runRemixScript('sync:nitro-template');
runRemixScript('build:server', {
  env: {
    NITRO_PRESET: 'node_middleware'
  }
});

if (process.platform === 'win32') {
  const fromRemix = createRequire(path.join(remixDir, 'package.json'));
  const resvgManifest = fromRemix.resolve('@resvg/resvg-js/package.json');
  const fromResvg = createRequire(resvgManifest);
  const binding = `@resvg/resvg-js-win32-${process.arch}-msvc`;
  const modules = path.join(remixOutputDir, 'server', 'node_modules');
  const packages = [['@resvg/resvg-js', resvgManifest], [binding, fromResvg.resolve(`${binding}/package.json`)]];
  for (const [name, manifest] of packages) {
    await cp(path.dirname(manifest), path.join(modules, name), { dereference: true, recursive: true });
  }
}

run(pnpmRunner.command, [...pnpmRunner.args, '--dir', mcpDir, 'run', 'build:desktop']);

await mkdir(stagedWebDir, { recursive: true });
await cp(remixOutputDir, path.join(stagedWebDir, '.output'), {
  filter: (source) => path.basename(source) !== '.DS_Store',
  dereference: true,
  recursive: true
});
await mkdir(stagedAiDir, { recursive: true });
await cp(aiBundle, path.join(stagedAiDir, 'ai-connectors.mjs'));
await cp(nodeRuntimeBundle, path.join(stagedAiDir, 'thingtime-node-runtime.mjs'));

// extraResources excludes its source from app.asar. Stage a separate copy so
// the native adapter keeps its shared driver and resolves Puppeteer in asar.
await rm(stagedAgentRuntimeDir, { force: true, recursive: true });
await mkdir(stagedAgentRuntimeDir, { recursive: true });
const agentRuntimeSource = path.join(electronDir, 'lib', 'agent-browsers', 'runtime');
for (const entry of await readdir(agentRuntimeSource, { withFileTypes: true })) {
  if (entry.isFile() && /^(?:Dockerfile|\.dockerignore|[^/]+\.(?:json|mjs|cjs))$/.test(entry.name)) {
    await cp(path.join(agentRuntimeSource, entry.name), path.join(stagedAgentRuntimeDir, entry.name));
  }
}

await writeFile(
  path.join(stagedWebDir, 'metadata.json'),
  `${JSON.stringify(
    {
      builtAt: new Date().toISOString(),
			desktopEndpoints: desktopEndpointMetadata(),
      desktopRelease: desktopReleaseMetadata.version ? desktopReleaseMetadata : null,
      gitBranch: readGitValue(['rev-parse', '--abbrev-ref', 'HEAD']),
      gitCommit: readGitValue(['rev-parse', 'HEAD']),
      nitroPreset: 'node_middleware',
      nativeBundle
    },
    null,
    2
  )}\n`
);

// Keep inventory outside its own payload to avoid an unsigned recursive entry.
await writeFile(path.join(electronDir, 'dist', 'web-integrity.json'), `${JSON.stringify(await inventoryDirectory(stagedWebDir), null, 2)}\n`);

console.log(`Electron web bundle staged at ${path.relative(repoRoot, stagedWebDir)}`);
