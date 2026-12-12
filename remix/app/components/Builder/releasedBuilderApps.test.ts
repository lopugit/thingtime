import assert from 'node:assert/strict';
import test from 'node:test';
import { validateThingtimeCrystal } from '~/schemas/registry';
import { localAIProxyPublication } from './localAIProxyPublication';
import { releasedBuilderApps, releasedCapabilityForPage } from './releasedBuilderApps';

const [release] = releasedBuilderApps;
const page = {
	id: release.pageId,
	author: { id: release.publisherId },
	crystal: localAIProxyPublication.page.crystal,
	acl: ['tt:all']
};

test('the official publication admits a Node capability only on its account authority', () => {
	assert.equal(releasedCapabilityForPage(page, release.origin), release.capability);
	assert.equal(releasedCapabilityForPage(page, 'https://preview.example'), undefined);
	assert.equal(releasedCapabilityForPage({ ...page, author: { id: 'different-owner' } }, release.origin), undefined);
	assert.equal(releasedCapabilityForPage({ ...page, id: 'copied-page' }, release.origin), undefined);
	assert.equal(releasedCapabilityForPage({ ...page, executionHeld: true }, release.origin), undefined);
	assert.equal(releasedCapabilityForPage({ ...page, acl: ['tt:user'] }, release.origin), undefined);
	assert.equal(releasedCapabilityForPage({ ...page, crystal: { pageKey: 'unbound' } }, release.origin), undefined);
});

test('the folder and individually editable page survive canonical Thing validation', () => {
	const folder = validateThingtimeCrystal(localAIProxyPublication.folder.thingtime, localAIProxyPublication.folder.crystal);
	assert.equal(folder.ok, true);
	const saved = validateThingtimeCrystal(localAIProxyPublication.page.thingtime, page.crystal);
	assert.equal(saved.ok, true, saved.ok ? undefined : saved.error);
	if (!folder.ok || !saved.ok) return;
	assert.deepEqual(folder.crystal.metadata, { entryPointThingId: release.pageId, installByDefault: true });
	const encoded = JSON.stringify(saved.crystal.blocks);
	for (const block of ['local-ai-load', 'local-ai-import', 'local-ai-key', 'local-ai-rotate', 'local-ai-model-field', 'local-ai-activity']) {
		assert.match(encoded, new RegExp(block === 'local-ai-model-field' ? 'reasoningEffort' : block));
	}
	assert.match(encoded, /data-tt-action-inputs/);
	assert.match(encoded, /\$transient/);
});
