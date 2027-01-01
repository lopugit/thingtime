import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { isForeignSubdomain, isThingtimeHost } from './thingtimeHosts';

test('only listed hosts are Thingtime', () => {
	for (const host of ['thingtime.com', 'www.thingtime.com', 'dev.thingtime.com', 'THINGTIME.com.', 'master.previews.thingtime.com', 'pr-12.previews.dev.thingtime.com', 'pr-12.previews.thingtime.com']) {
		assert.deepEqual([isThingtimeHost(host), isForeignSubdomain(host)], [true, false], host);
	}
	for (const host of ['u.thingtime.com', 'ada.u.thingtime.com', 'api.ada.u.thingtime.com', 'Ada.U.Thingtime.com.', 'new.thingtime.com', 'pr-1.previews.dev.ada.u.thingtime.com', 'x.pr-1.previews.dev.thingtime.com', 'pr-0.previews.dev.thingtime.com']) {
		assert.deepEqual([isThingtimeHost(host), isForeignSubdomain(host)], [false, true], host);
	}
	for (const host of ['evilthingtime.com', 'thingtime.com.evil.test', 'dev.thingtime.com.evil.test', '']) {
		assert.deepEqual([isThingtimeHost(host), isForeignSubdomain(host)], [false, false], host);
	}
});

test('no other file decides by suffix or wildcard whether a host is Thingtime', () => {
	// Environment labels only; they grant nothing.
	const labelsOnly = ['app/components/Account/accountHintOrigin.ts'];
	const suffixCheck = /endsWith\([^)]*thingtime\.com|\)\*thingtime\\\.com|domain: '\.thingtime\.com/;
	const root = new URL('../../', import.meta.url);
	const found = ['app', 'server'].flatMap((folder) =>
		readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' })
			.map((name) => `${folder}/${name}`)
			.filter((name) => /\.(?:ts|tsx|mjs)$/.test(name) && !/\.(?:test|integration\.test)\.tsx?$/.test(name))
			.filter((name) => name !== 'app/utils/thingtimeHosts.ts' && !labelsOnly.includes(name))
			.filter((name) => suffixCheck.test(readFileSync(new URL(name, root), 'utf8')))
	);
	assert.deepEqual(found, []);
});
