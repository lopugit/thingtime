// Runs the re-render checker, as an author would, on a synthetic page that
// passes and on one where the map reads the changed key and the notes read
// `query` whole, then on 12 Components that cover each kind of native control.
// Usage: npm run test:builder-rerenders:browser
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const run = (page, ...flags) => {
	const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/check-builder-rerenders.mjs', '--page', `scripts/fixtures/builder-rerenders/${page}.json`, '--json', ...flags], { cwd: root, encoding: 'utf8', env: { ...process.env, INIT_CWD: root } });
	assert.notEqual(status, 2, stderr);
	return { status, ...JSON.parse(stdout) };
};
const change = ['--key', 'bed', '--value', 'north', '--allow', 'garden-controls,list-block'];
const blocks = (report, allowed) => report.rerendered.filter((entry) => entry.allowed === allowed).map(({ block }) => block);

const good = run('good', ...change);
assert.equal(good.status, 0);
assert.deepEqual([blocks(good, true), blocks(good, false)], [['controls-block', 'list-block'], []], 'only the readers of the key redraw; --allow takes a Component or a block id');
assert.deepEqual([good.notDrawn, good.missingActions, good.errors, good.wholeQueryReads], [[], [], [], []], 'every Component was drawn with its data');
assert.deepEqual(good.mutations.hosts, ['list-block'], 'the list is the only Component whose DOM changed');
assert.ok(good.mutations.records >= 80, 'the 80 filtered-out rows leave the page');

const bad = run('bad', ...change);
assert.equal(bad.status, 1);
assert.deepEqual(blocks(bad, false), ['map-block', 'notes-block']);
assert.deepEqual(bad.mutations.hosts, ['list-block', 'map-block'], 'the notes redraw without touching the DOM, which only the Profiler can show');

// Without --allow, the readers themselves are reported too.
assert.equal(run('good', '--key', 'bed').status, 1);

assert.equal(run('good', '--lint-only').status, 0);
const lint = run('bad', '--lint-only');
assert.equal(lint.status, 1);
assert.deepEqual(lint.wholeQueryReads, [{ component: 'garden-notes', path: 'render.children[0]', text: 'State: {query}' }]);
// No Component of the controls page reads `bed`. Two still redraw, because the
// control itself subscribes to the whole page runtime: tt-change
// (ComponentChange) for its setter and tt-mapbox (ComponentMapbox) for the page
// state in its sources and queries. Remove each from --allow once that is fixed.
const subscribers = ['change-block', 'map-block'];
const controls = run('controls', '--key', 'bed', '--value', 'north', '--allow', subscribers.join());
assert.equal(controls.status, 0);
assert.equal(controls.components, 12);
assert.deepEqual([blocks(controls, true), blocks(controls, false)], [subscribers, []], 'a native control stays as drawn when no key its Component reads changes');
assert.deepEqual([controls.notDrawn, controls.missingActions, controls.errors, controls.wholeQueryReads], [[], [], [], []], 'op: "query" in a $ui step is not a read');
assert.equal(controls.mutations.records, 0);

// The Components that read `season` still follow it: ttEach, a tt-collection
// whose path comes from an argument, and tt-effect.
const season = run('controls', '--key', 'season', '--value', 'winter', '--allow', subscribers.join());
assert.deepEqual(blocks(season, false), ['rows-block', 'collection-block', 'effect-block']);
assert.deepEqual(season.mutations.hosts.toSorted(), ['collection-block', 'effect-block', 'rows-block'], 'both lists narrow and the effect ran');

console.log(JSON.stringify({ ok: true, good: good.rerendered.length, bad: bad.rerendered.length, controls: controls.rerendered.length }));
