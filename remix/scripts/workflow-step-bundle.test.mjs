// Builds the workflow steps bundle exactly as `nitro dev` does (workflow/nitro's
// LocalBuilder with `dev: true`) and loads it with Node's native ESM loader, the
// way the dev step route does. Run without tsx: its loader hooks would accept
// JSON imports that plain Node rejects and hide the bug this guards.
import assert from 'node:assert/strict';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const remixDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflowDir = realpathSync(join(remixDir, 'node_modules/workflow'));
const nitroEntry = createRequire(join(workflowDir, 'dist/nitro.js')).resolve('@workflow/nitro');
const esbuildEntry = createRequire(createRequire(nitroEntry).resolve('@workflow/builders')).resolve('esbuild');
// Inside remix/node_modules so the bundle's external package imports resolve as in dev.
const buildDir = join(remixDir, 'node_modules/.cache/workflow-step-bundle-test');
const RUN_LOPU_PART = 'step//./app/api/utils/lopu/continuationSteps.server//runLopuPart';

after(async () => {
	// Dev mode keeps esbuild watch contexts open; stop the service so the run exits.
	await (await import(pathToFileURL(esbuildEntry).href)).stop();
	rmSync(buildDir, { recursive: true, force: true });
});

test('the dev workflow steps bundle inlines JSON and loads natively with runLopuPart registered', async () => {
	rmSync(buildDir, { recursive: true, force: true });
	const { LocalBuilder } = await import(pathToFileURL(join(dirname(nitroEntry), 'builders.js')).href);
	await new LocalBuilder({ options: { buildDir, rootDir: remixDir, dev: true, workflow: { dirs: ['.'] } } }).build();

	const stepsPath = join(buildDir, 'workflow/steps.mjs');
	const externalJson = readFileSync(stepsPath, 'utf8').match(/^import [^;\n]*from\s*["'][^"']+\.json["']/gm) ?? [];
	assert.deepEqual(externalJson, [], 'JSON imports must be inlined, not left for the native loader');

	const steps = await import(pathToFileURL(stepsPath).href);
	assert.equal(typeof steps.POST, 'function');
	const { getStepFunction } = await import(pathToFileURL(join(workflowDir, 'dist/internal/private.js')).href);
	assert.equal(typeof getStepFunction(RUN_LOPU_PART), 'function');
});
