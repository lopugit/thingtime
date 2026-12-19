import assert from 'node:assert/strict';
import test from 'node:test';

import { createApiCapabilitiesManifest } from '../../../docs/apiDocs';
import { routeModules } from '../../../../server/routes/api/[...]';
import { capabilitySatisfies } from '../capabilities/capabilityContract';
import { thingtimeCapabilityManifest } from '../capabilities/thingtimeCapabilities';
import {
	DOWNLOAD_PLATFORMS,
	buildDownloadsCatalog,
	fetchAllReleases,
	getDownloadsCatalog,
	resetDownloadsCatalogCache,
	type GithubRelease
} from './releases';

const sha = (digit: string) => digit.repeat(40);
const asset = (tag: string, name: string, size = 10) => ({
	name,
	size,
	browser_download_url: `https://github.com/lopugit/thingtime/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`
});
const release = (tag: string, publishedAt: string, names: string[], extra: Partial<GithubRelease> = {}): GithubRelease => ({
	tag_name: tag,
	html_url: `https://github.com/lopugit/thingtime/releases/tag/${encodeURIComponent(tag)}`,
	published_at: publishedAt,
	target_commitish: sha('a'),
	draft: false,
	prerelease: false,
	assets: names.map((name) => asset(tag, name)),
	...extra
});

const RELEASES: GithubRelease[] = [
	release('electron-v0.1.2+build.147.gd33604bf389f', '2026-12-18T03:16:07Z', [
		'Thingtime-Electron-App-Release-0.1.2+build.147.gd33604bf389f-macos-arm64-1.zip',
		'Thingtime-Electron-App-Release-0.1.2+build.147.gd33604bf389f-macos-arm64-0.dmg',
		'Thingtime-Recovery-App-Release-0.1.2+build.147.gd33604bf389f-macos-arm64.zip'
	]),
	release('electron-v0.1.0+build.13.gef3b2f785159', '2026-09-09T10:29:42Z', ['Thingtime-Electron-App-Release-0.1.0+build.13-macos-arm64.zip'], {
		target_commitish: 'main',
		body: 'Commit: `' + sha('b') + '`'
	}),
	release('electron-v0.1.0-pr.1026.x', '2026-10-18T07:53:27Z', ['Thingtime-Electron-App-Release-pr-macos-arm64.zip'], { prerelease: true }),
	release('commander-v0.1.0+build.36.ga6af653eca70', '2026-12-12T19:51:19Z', [
		'Commander-App-Release-0.1.0+build.36.ga6af653eca70-macos-arm64.zip',
		'SHA256SUMS.txt',
		'Thingtime-Recovery-App-Release-0.1.0+build.36.ga6af653eca70-macos-arm64.zip'
	]),
	release('widgets-v1.0.0+build.47.g47387c2d3bb9', '2026-11-12T02:13:13Z', ['Thingtime-Widgets-App-Release-1.0.0+build.47-macos-arm64.zip'])
];

const product = (id: string) => buildDownloadsCatalog(RELEASES).products.find((entry) => entry.id === id)!;

test('desktop lists published versions newest first, disk image first, without pre-releases', () => {
	const desktop = product('thingtime-desktop');
	assert.equal(desktop.status, 'available');
	assert.deepEqual(desktop.versions.map((version) => version.version), ['0.1.2+build.147.gd33604bf389f', '0.1.0+build.13.gef3b2f785159']);
	const latest = desktop.versions[0];
	assert.deepEqual(latest.assets.map((entry) => entry.kind), ['dmg', 'zip']);
	assert.equal(latest.assets[0].architecture, 'Apple silicon');
	assert.ok(latest.assets.every((entry) => entry.url.startsWith('https://github.com/lopugit/thingtime/releases/download/')));
	assert.equal(latest.commit, sha('a'));
	// A branch name is not a commit; the release notes carry the real one.
	assert.equal(desktop.versions[1].commit, sha('b'));
});

test('Recovery is collected from every release family that ships it', () => {
	const recovery = product('thingtime-recovery');
	assert.deepEqual(recovery.versions.map((version) => version.tag.split('-v')[0]), ['electron', 'commander']);
	assert.ok(recovery.versions.every((version) => version.assets.length === 1 && version.assets[0].name.startsWith('Thingtime-Recovery-')));
});

test('checksum files and other apps are not offered as downloads', () => {
	const commander = product('commander');
	assert.deepEqual(commander.versions[0].assets.map((entry) => entry.name), ['Commander-App-Release-0.1.0+build.36.ga6af653eca70-macos-arm64.zip']);
	assert.equal(product('thingtime-widgets').versions.length, 1);
});

test('products without a public build stay listed with a reason and no link', () => {
	const catalog = buildDownloadsCatalog([]);
	assert.deepEqual(catalog.platforms.map((platform) => platform.id), DOWNLOAD_PLATFORMS.map((platform) => platform.id));
	for (const platform of DOWNLOAD_PLATFORMS) assert.ok(catalog.products.some((entry) => entry.platform === platform.id), platform.id);
	for (const entry of catalog.products) {
		if (entry.status === 'unavailable') {
			assert.ok(entry.unavailableReason, entry.id);
			assert.equal(entry.link, null, entry.id);
			assert.equal(entry.versions.length, 0, entry.id);
		}
	}
	assert.equal(catalog.products.find((entry) => entry.id === 'thingtime-desktop')!.status, 'unavailable');
	assert.equal(catalog.products.find((entry) => entry.id === 'thingtime-ios')!.status, 'unavailable');
	assert.equal(catalog.products.find((entry) => entry.id === 'thingtime-api')!.status, 'link');
});

test('asset links outside github.com are dropped', () => {
	const tag = 'commander-v9';
	const catalog = buildDownloadsCatalog([
		release(tag, '2026-12-01T00:00:00Z', [], {
			assets: [{ name: 'Commander-App-Release-9-macos-arm64.zip', size: 1, browser_download_url: 'https://evil.example/x.zip' }]
		})
	]);
	assert.equal(catalog.products.find((entry) => entry.id === 'commander')!.status, 'unavailable');
});

test('fetchAllReleases follows pages until a short page', async () => {
	const pages: number[] = [];
	const fetcher = (async (url: string) => {
		const page = Number(new URL(url).searchParams.get('page'));
		pages.push(page);
		return new Response(JSON.stringify(Array.from({ length: page === 1 ? 100 : 3 }, () => ({}))));
	}) as unknown as typeof fetch;
	assert.equal((await fetchAllReleases(fetcher)).length, 103);
	assert.deepEqual(pages, [1, 2]);
});

test('the cached catalog is served stale when GitHub fails, and 503 has nothing to serve', async () => {
	resetDownloadsCatalogCache();
	const failing = (async () => new Response('rate limited', { status: 403 })) as unknown as typeof fetch;
	await assert.rejects(getDownloadsCatalog(failing));
	const ok = (async () => new Response(JSON.stringify(RELEASES))) as unknown as typeof fetch;
	const fresh = await getDownloadsCatalog(ok);
	assert.equal(fresh.stale, false);
	const later = await getDownloadsCatalog(failing, Date.now() + 10 * 60 * 1000);
	assert.equal(later.stale, true);
	assert.equal(later.catalog.products.find((entry) => entry.id === 'thingtime-desktop')!.versions.length, 2);
	resetDownloadsCatalogCache();
});

test('the downloads route is registered and negotiable on both capability manifests', () => {
	assert.equal(typeof routeModules['v1/downloads'], 'function');
	assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features['api.downloads'], '1.0.0');
	const runtime = thingtimeCapabilityManifest('https://downloads.test');
	assert.equal(runtime.features['api.downloads'].version, '1.0.0');
	assert.deepEqual(
		runtime.operations.filter((operation) => operation.feature === 'api.downloads').map((operation) => operation.path).sort(),
		['/api/v1/downloads', '/api/v1/downloads-docs']
	);
	for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(runtime.features['api.downloads'].version, '1.0.0') && capabilitySatisfies(version, '1.0.0'), true);
	for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
});
