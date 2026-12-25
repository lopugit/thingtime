import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

const app = join(import.meta.dirname, '../..');
const sources = readdirSync(app, { recursive: true, withFileTypes: true })
	.filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
	.map((entry) => relative(app, join(entry.parentPath, entry.name)))
	.filter((file) => !/^(api|routes\/api|docs|schemas)\//.test(file));

// Each sender of a run, and what it names. A control, a source or a list uses
// `useDrawn().run`; a new sender either does the same or gets a line here.
const SENDERS: Record<string, string> = {
	'components/Actions/drawn.tsx': 'what was drawn, with its statements',
	'components/Actions/browserActionHost.ts': 'the Action that calls this one',
	'components/Actions/ActionDetailPage.tsx': 'nothing: the person runs the Action itself',
	'components/Builder/WebpageActivation.tsx': 'the page that opens, which the server checks',
	'components/Builder/webpageRuntime.tsx': 'the page of another person',
	'components/Builder/pageAppData.tsx': 'the page of another person',
	'hooks/useApi.tsx': 'the transport of all of these'
};

test('every sender of a run is known', () => {
	const senders = sources.filter((file) => {
		const text = readFileSync(join(app, file), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '');
		return /\bactions\s*\.run\s*\(/.test(text) || /['"`]\/api\/v1\/actions\/run['"`]/.test(text);
	});
	assert.deepEqual(senders.sort(), Object.keys(SENDERS).sort());
});
