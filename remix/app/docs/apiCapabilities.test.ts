import { readFileSync } from 'node:fs';
import { POST_MEDIA_STYLE_REQUIREMENTS } from '../schemas/attachmentPresentation';
import { ACCOUNT_COLLECTION_REQUIREMENTS, SUBSPACE_COLLECTION_REQUIREMENTS } from '../utils/relationalCollectionsCapabilities';

import { THING_BROWSER_PIN_REQUIREMENTS } from '../utils/thingBrowserPins';

import { THING_QUERIES_REQUIREMENTS } from '~/hooks/thingReadBatch';
import { LIBRARY_ARCHIVE_READ_REQUIREMENTS } from '~/schemas/libraryArchive';
import { FOLDER_SEARCH_REQUIREMENTS, usesFolderSearch, PAGE_COLLECTION_REQUIREMENTS, SOURCE_INPUT_REFERENCE_REQUIREMENTS, usesSourceInputReferences } from '../schemas/authoredControls';
import { THING_STORAGE_CLOUD_WRITE_REQUIREMENTS, THING_STORAGE_POLICY_PATH, THING_STORAGE_POLICY_REQUIREMENTS } from '../utils/thingStoragePolicy';
import { THING_METADATA_PATH, THING_METADATA_REQUIREMENTS } from '../utils/thingMetadata';
import { REMOTE_SYNC_HISTORY_REQUIREMENTS } from '~/fileSync/remoteSyncProtocol';
import { isGatewayDataPath } from '../../server/utils/environmentGateway';
import { CONNECTION_ICON_FEATURE, CONNECTION_ICON_PATH, CONNECTION_ICON_VERSION } from '../connections/providerIcons';
import { FILE_SYNC_RESOURCE_REQUIREMENTS } from '~/fileSync/configuration';
import { fileSyncDownloadRequirements } from '~/fileSync/signedDownloadTarget';
import { MOBILE_DEVICE_REQUIREMENTS } from '../devices/platform';
import { SUBSPACE_IMAGE_PRESENTATION_MIN_VERSION, SUBSPACE_MEDIA_REQUIREMENTS } from '../utils/subspaceMediaCapabilities';
import { EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS } from '../schemas/cssDeclarationNames';
import assert from 'node:assert/strict';
import test from 'node:test';

import { BUILDER_FAST_PAGES_NOTE, BUILDER_PITFALLS_NOTE, apiEndpointDocs, apiRouteCapabilityId, createApiCapabilitiesManifest } from './apiDocs';
import { renderApiDocsMarkdown } from './apiDocsMarkdown';
import { builderGuideSections } from './builderGuide';
import { routeModules } from '../../server/routes/api/[...]';
import { MAPS_FEATURE, MAPS_FEATURE_VERSION } from '../schemas/maps';
import { thingtimeCapabilityManifest } from '../api/utils/capabilities/thingtimeCapabilities';
import { capabilitySatisfies } from '../api/utils/capabilities/capabilityContract';
import { VIEW_STATS_REQUIREMENTS } from '../utils/viewReporting';

test('Thing storage placement registers its exact policy and attachment manifest contract', () => {
  const feature = 'api.things-storage-policy';
  const minimum = THING_STORAGE_POLICY_REQUIREMENTS[feature];
  const runtime = thingtimeCapabilityManifest('https://placement.test');
  assert.equal(typeof routeModules['v1/things/storage-policy'], 'function');
  assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features[feature], minimum);
  assert.equal(runtime.origin, 'https://placement.test');
  assert.equal(runtime.features[feature].version, minimum);
  assert.deepEqual(runtime.operations.find(operation => operation.path === THING_STORAGE_POLICY_PATH), { feature, path: THING_STORAGE_POLICY_PATH, methods: ['GET', 'POST'] });
  for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(version, minimum), true);
  for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
});

test('conditional cloud writes negotiate the generic PATCH contract on both manifests', () => {
  const feature = 'api.things', minimum = THING_STORAGE_CLOUD_WRITE_REQUIREMENTS[feature];
  const runtime = thingtimeCapabilityManifest('https://placement.test');
  assert.equal(capabilitySatisfies(createApiCapabilitiesManifest(Object.keys(routeModules)).features[feature], minimum), true);
  assert.equal(capabilitySatisfies(runtime.features[feature].version, minimum), true);
  assert.ok(runtime.operations.some(operation => operation.feature === feature && operation.path === '/api/v1/things' && operation.methods.includes('PATCH')));
  for (const version of ['1.55.0', '1.55.1', '1.56.0']) assert.equal(capabilitySatisfies(version, minimum), true);
  for (const version of [undefined, '1.54.0', '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
});

test('atomic Thing ensure negotiates the supported write and execution routes', () => {
	const source = createApiCapabilitiesManifest(Object.keys(routeModules));
	const runtime = thingtimeCapabilityManifest('https://ensure.test');
	for (const [feature, version, previous, path, method] of [
		['api.things', '1.94.0', '1.55.0', '/api/v1/things', 'POST'],
		['api.things-update', '1.49.0', '1.21.0', '/api/v1/things/update', 'POST'],
		['api.actions-run', '1.57.0', '1.43.0', '/api/v1/actions/run', 'POST']
	]) {
		assert.equal(source.features[feature], version);
		assert.equal(runtime.features[feature].version, version);
		assert.ok(runtime.operations.some(operation => operation.feature === feature && operation.path === path && operation.methods.some(value => value === method)));
		for (const incompatible of [undefined, previous, '2.0.0']) assert.equal(capabilitySatisfies(incompatible, version), false);
		assert.equal(capabilitySatisfies(version, previous), true);
	}
});

test('Thing metadata registers both methods and negotiates its own version', () => {
  const feature = 'api.things-metadata';
  const version = THING_METADATA_REQUIREMENTS[feature];
  const runtime = thingtimeCapabilityManifest('https://metadata.test');
  assert.equal(typeof routeModules['v1/things/metadata'], 'function');
  assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features[feature], version);
  assert.equal(runtime.origin, 'https://metadata.test');
  assert.equal(runtime.features[feature].version, version);
  assert.deepEqual(runtime.operations.find(operation => operation.path === THING_METADATA_PATH), { feature, path: THING_METADATA_PATH, methods: ['GET', 'POST'] });
  for (const compatible of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(compatible, version), true);
  for (const incompatible of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(incompatible, version), false);
});

test('paired file transfer admissions require their independent same-origin contract', () => {
  const feature = 'api.file-sync-transfer-admissions';
  const path = '/api/v1/files/sync-transfer-admissions';
  const origin = 'https://file-transfer.test';
  const manifest = thingtimeCapabilityManifest(origin);
  assert.equal(typeof routeModules['v1/files/sync-transfer-admissions'], 'function');
  assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features[feature], feature === 'api.file-sync-transfer-admissions' ? '1.8.0' : '1.5.1');
  assert.equal(manifest.origin, origin);
  assert.equal(manifest.features[feature].version, feature === 'api.file-sync-transfer-admissions' ? '1.8.0' : '1.5.1');
  assert.deepEqual(manifest.operations.find(operation => operation.path === path), { feature, path, methods: ['POST'] });
  for (const compatible of ['1.2.0', '1.2.1', '1.3.0', '1.3.1']) assert.equal(capabilitySatisfies(compatible, '1.2.0'), true);
  assert.equal(capabilitySatisfies('1.2.0', '1.0.0'), true);
  for (const incompatible of [undefined, '0.9.0', '1.1.0', '2.0.0']) assert.equal(capabilitySatisfies(incompatible, '1.2.0'), false);
  assert.equal(capabilitySatisfies('1.3.0', '1.3.0'), true);
  assert.equal(capabilitySatisfies('1.3.0', '1.2.0'), true);
  assert.equal(capabilitySatisfies('1.2.0', '1.3.0'), false);
  for (const compatible of ['1.5.0', '1.5.1', '1.6.0']) assert.equal(capabilitySatisfies(compatible, '1.5.0'), true);
  for (const incompatible of [undefined, '1.4.0', '2.0.0']) assert.equal(capabilitySatisfies(incompatible, '1.5.0'), false);
});

test('connector protection preferences are registered and negotiated independently', () => {
  const feature = 'api.settings-connector-protections';
  const path = '/api/v1/settings/connector-protections';
  const route = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://connector-settings.test');
  assert.equal(typeof routeModules['v1/settings/connector-protections'], 'function');
  assert.equal(route.features[feature], '1.0.0');
  assert.equal(manifest.origin, 'https://connector-settings.test');
  assert.equal(manifest.features[feature].version, '1.0.0');
  assert.deepEqual(manifest.operations.find(operation => operation.path === path), {
    feature, methods: ['GET', 'POST'], path
  });
  for (const compatible of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(compatible, '1.0.0'), true);
  for (const incompatible of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(incompatible, '1.0.0'), false);
  assert.equal(route.features['api.chatgpt-mcp'], '2.4.0');
  assert.equal(manifest.features['api.chatgpt-mcp'].version, '2.4.0');
});

test('exact Things counts and visible offset windows negotiate the additive contract', () => {
  const required = '1.49.0';
  const runtime = thingtimeCapabilityManifest('https://counts.test');
  assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features['api.things'], '1.94.0');
  assert.equal(runtime.features['api.things'].version, '1.94.0');
  assert.equal(capabilitySatisfies(runtime.features['api.things'].version, required), true);
  assert.equal(runtime.origin, 'https://counts.test');
  assert.ok(runtime.operations.some(operation => operation.feature === 'api.things' && operation.path === '/api/v1/things' && operation.methods.includes('GET')));
  for (const version of ['1.49.0', '1.52.2', '1.56.0']) assert.equal(capabilitySatisfies(version, required), true);

  for (const version of [undefined, '1.48.0', '2.0.0']) assert.equal(capabilitySatisfies(version, required), false);
});

test('editable map uploads and numeric summaries require their deployed contracts', () => {
  const route = createApiCapabilitiesManifest().features;
  const manifest = thingtimeCapabilityManifest('https://planner.test');
  assert.equal(manifest.origin, 'https://planner.test');
  for (const [feature, minimum, previous] of [
    ['api.things', '1.94.0', '1.46.3'],
    ['api.things-update', '1.49.0', '1.15.1'],
    ['api.webpages-resolve', '1.51.0', '1.8.1'],


    ['api.actions-run', '1.57.0', '1.38.0'],
    ['api.things-fork', '1.11.4', '1.7.0']
  ]) {
    assert.equal(route[feature], minimum);
    assert.equal(manifest.features[feature].version, minimum);
    assert.equal(capabilitySatisfies(minimum, minimum), true);
    for (const unsupported of [undefined, previous, '2.0.0']) {
      assert.equal(capabilitySatisfies(unsupported, minimum), false);
    }
  }
});

test('private agent reporting is registered in both manifests with an independent contract', () => {
  assert.equal(typeof routeModules['v1/agents/reporting'], 'function');
  const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://reporting.example');
  assert.equal(legacy.features['api.agent-reporting'], '1.4.0');
  assert.equal(manifest.origin, 'https://reporting.example');
  assert.equal(manifest.features['api.agent-reporting'].version, '1.4.0');
  assert.equal(manifest.features['api.chatgpt-mcp'].version, '2.4.0');

  // 1.2.0 adds the sandboxReads read fence (additive)
  assert.equal(legacy.features['api.tokens'], '1.5.0');
  assert.equal(manifest.features['api.tokens'].version, '1.5.0');
  assert.equal(legacy.features['api.chatgpt-oauth-authorize'], '1.7.1');
  assert.equal(legacy.features['api.chatgpt-oauth-register'], '1.3.0');
  assert.equal(manifest.features['api.chatgpt-oauth-authorize'].version, '1.7.1');
  for (const [id, version, old] of [['agent-reporting', '1.4.0', '1.3.0'], ['chatgpt-mcp', '2.4.0', '2.3.0'], ['chatgpt-oauth-authorize', '1.7.1', '1.7.0'], ['chatgpt-oauth-token', '1.2.0', '1.1.0'], ['chatgpt-oauth-register', '1.3.0', '1.2.0']]) {

    const feature = `api.${id}`;
    assert.equal(legacy.features[feature], version);
    assert.equal(manifest.features[feature].version, version);
    assert(capabilitySatisfies(manifest.features[feature].version, version));
    assert(!capabilitySatisfies(old, version));
    assert(manifest.operations.some(operation => operation.feature === feature && operation.methods.includes('POST')));
  }
  assert.ok(manifest.operations.some(operation => operation.path === '/api/v1/agents/reporting' && operation.feature === 'api.agent-reporting' && operation.methods.includes('POST')));
  for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), true);
  for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
});

test('maps runtime and both manifests expose the negotiated owner provider contract', () => {
  assert.equal(typeof routeModules['v1/maps'], 'function');
  const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://thingtime.test');
  assert.equal(legacy.features[MAPS_FEATURE], MAPS_FEATURE_VERSION);
  assert.equal(manifest.features[MAPS_FEATURE].version, MAPS_FEATURE_VERSION);
  assert.ok(manifest.operations.some(op => op.path === '/api/v1/maps' && op.feature === MAPS_FEATURE && op.methods.includes('POST')));
  assert.equal(capabilitySatisfies('1.11.1', MAPS_FEATURE_VERSION), true);
  assert.equal(capabilitySatisfies(MAPS_FEATURE_VERSION, '1.2.0'), true);
  for (const version of [undefined, '1.0.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.7.1', '1.7.2', '1.8.0', '1.9.0', '1.10.0', '1.11.0', '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, MAPS_FEATURE_VERSION), false);
});

test('Timeline synchronization is registered and versioned on both capability manifests', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.mongodb-endpoint'], '1.2.1');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.mongodb-endpoint'].version, '1.2.1');
	assert.equal(createApiCapabilitiesManifest().features['api.timeline'], '1.21.2');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.timeline'].version, '1.21.2');
	assert.equal(typeof routeModules['v1/timeline'], 'function');
	for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
});

test('dedicated theme writers advertise durable history on both capability manifests', () => {
	const route = createApiCapabilitiesManifest().features;
	const wellKnown = thingtimeCapabilityManifest('https://thingtime.test').features;
	for (const feature of ['api.themes', 'api.themes-delete']) {
		assert.equal(route[feature], feature === 'api.themes' ? '1.2.0' : '1.1.0');
		assert.equal(wellKnown[feature].version, feature === 'api.themes' ? '1.2.0' : '1.1.0');
		assert.equal(capabilitySatisfies(route[feature], '1.1.0'), true);
		for (const version of [undefined, '1.0.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.1.0'), false);
	}
});

test('JSON Action inputs and draft-saving suites negotiate both origin manifests', () => {
	const route = createApiCapabilitiesManifest().features;
	const wellKnown = thingtimeCapabilityManifest('https://thingtime.test').features;
	for (const [feature, minimum, previous] of [
		['api.things', '1.38.0', '1.32.0'], ['api.things-update', '1.12.0', '1.9.0'],
		['api.actions-run', '1.57.0', '1.35.0'], ['api.webpages-suites-install', '1.8.1', '1.4.0']
	]) {
		assert.equal(route[feature], feature === 'api.things' ? '1.94.0' : feature === 'api.things-update' ? '1.49.0' : feature === 'api.webpages-resolve' ? '1.51.0' : minimum);
		assert.equal(wellKnown[feature].version, feature === 'api.things' ? '1.94.0' : feature === 'api.things-update' ? '1.49.0' : feature === 'api.webpages-resolve' ? '1.51.0' : minimum);



		assert.equal(capabilitySatisfies(route[feature], minimum), true);
		for (const version of [undefined, previous, '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
	}
});

test('external avatar export requires the bounded-download contract on both manifests', () => {
  assert.equal(createApiCapabilitiesManifest().features['api.things-export'], '1.21.0');
  assert.equal(thingtimeCapabilityManifest('https://archive.test').features['api.things-export'].version, '1.21.0');
  for (const version of [undefined, '1.13.0', '1.13.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.14.0'), false);
  for (const version of ['1.14.0', '1.14.1', '1.15.0']) assert.equal(capabilitySatisfies(version, '1.14.0'), true);
});

test('emoji transfer, library and move capabilities reject pre-support origins', () => {
  const manifest = thingtimeCapabilityManifest('https://thingtime.test');
  for (const [feature, version] of [['api.things-export', '1.21.0'], ['api.things-import', '1.18.0'], ['api.things', '1.38.0'], ['api.things-bulk', '1.13.1']]) {

    assert.equal(manifest.features[feature].version, feature === 'api.things' ? '1.94.0' : version);


    assert.equal(capabilitySatisfies(version, version), true);
    assert.equal(capabilitySatisfies('1.0.0', version), false);
    assert.equal(capabilitySatisfies('2.0.0', version), false);
    assert.equal(capabilitySatisfies(undefined, version), false);
  }
});

test('archive root moves negotiate the additive bulk contract on both manifests', () => {
  assert.equal(createApiCapabilitiesManifest().features['api.things-bulk'], '1.13.1');
  assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.things-bulk'].version, '1.13.1');
  for (const version of [undefined, '1.3.0', '1.3.1', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.4.0'), false);
  for (const version of ['1.5.0', '1.5.1', '1.6.0']) assert.equal(capabilitySatisfies(version, '1.5.0'), true);
});

test('archive library and folder export reject origins without complete archive traversal', () => {
  const manifest = thingtimeCapabilityManifest('https://thingtime.test');
  for (const [feature, required, previous] of [['api.things', '1.38.0', '1.13.1'], ['api.things-export', '1.21.0', '1.9.0']]) {

    assert.equal(manifest.features[feature].version, feature === 'api.things' ? '1.94.0' : required);
    for (const version of [undefined, previous, '2.0.0']) assert.equal(capabilitySatisfies(version, required), false);
    assert.equal(capabilitySatisfies(required, required), true);
  }
  assert.equal(createApiCapabilitiesManifest().features['api.things'], '1.94.0');
  assert.equal(createApiCapabilitiesManifest().features['api.things-export'], '1.21.0');



});

test('archive re-export is advertised by both manifests and rejects incomplete older implementations', () => {
  assert.equal(createApiCapabilitiesManifest().features['api.things-export'], '1.21.0');
  assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.things-export'].version, '1.21.0');
  for (const version of [undefined, '1.8.0', '1.8.1', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.9.0'), false);
  for (const version of ['1.9.0', '1.9.1', '1.10.0']) assert.equal(capabilitySatisfies(version, '1.9.0'), true);
});

test('live-chat shared emoji export requires the additive contract on both manifests', () => {
  assert.equal(createApiCapabilitiesManifest().features['api.things-export'], '1.21.0');
  assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.things-export'].version, '1.21.0');
  for (const version of [undefined, '1.10.0', '1.11.0', '1.11.1', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.12.0'), false);
  for (const version of ['1.12.0', '1.12.1', '1.14.0']) assert.equal(capabilitySatisfies(version, '1.12.0'), true);
});

test('shared dependency reads negotiate the additive Things contract on both manifests', () => {
	// Preserve the newer archive contracts on top of the recording and Widgets additions.
	assert.equal(createApiCapabilitiesManifest().features['api.things'], '1.94.0');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.things'].version, '1.94.0');


	assert.equal(capabilitySatisfies('1.8.2', '1.7.5'), true);
	assert.equal(capabilitySatisfies('1.8.1', '1.8.2'), false);
	assert.equal(capabilitySatisfies('1.8.3', '1.8.2'), true);
	assert.equal(createApiCapabilitiesManifest().features['api.things-update'], '1.49.0');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.things-update'].version, '1.49.0');

	assert.equal(capabilitySatisfies('1.7.1', '1.7.0'), true);
	assert.equal(capabilitySatisfies('1.7.0', '1.7.1'), false);
	assert.equal(capabilitySatisfies('1.6.0', '1.5.1'), true);
	for (const unsupported of ['', '1.5.1', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.6.0'), false);
});

test('standalone Thing copying negotiates the additive copy contract on both manifests', () => {
	const version = createApiCapabilitiesManifest().features['api.things-fork'];
	assert.equal(version, '1.11.4');
	for (const older of ['1.9.3', '1.10.0']) assert.equal(capabilitySatisfies(older, '1.11.0'), false, 'an older origin cannot copy a whole app, or opens too much through a folder link');

	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.things-fork'].version, version);
	assert.equal(capabilitySatisfies(version, '1.0.0'), true);
	for (const unsupported of ['', '1.0.0', '1.1.0', '1.1.1', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.2.0'), false);
	for (const unsupported of ['', '1.2.1', '1.3.0', '1.3.1', '1.3.2', '1.3.3', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.4.0'), false);
	assert.equal(capabilitySatisfies('1.4.1', '1.5.0'), false);
	assert.equal(capabilitySatisfies('1.5.1', '1.5.0'), true);
});

test('Data Thing controls negotiate the shared-content action contract', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.actions-run'], '1.57.0');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.actions-run'].version, '1.57.0');

	for (const unsupported of ['', '1.1.0', '1.2.0', '1.2.1', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.3.0'), false);
	assert.equal(capabilitySatisfies('1.3.1', '1.3.0'), true);
});

test('poll votes publish the shared-identity correction', () => {
	const route = createApiCapabilitiesManifest().features;
	const manifest = thingtimeCapabilityManifest('https://thingtime.test');
	assert.equal(route['api.things-vote'], '1.3.0');
	assert.equal(manifest.features['api.things-vote'].version, '1.3.0');
	assert.equal(capabilitySatisfies(route['api.things-vote'], '1.3.0'), true);
	assert.equal(capabilitySatisfies('1.0.0', '1.0.1'), false);
	assert.equal(capabilitySatisfies('2.0.0', '1.0.1'), false);
	assert.equal(capabilitySatisfies('', '1.0.1'), false);
	assert.ok(manifest.operations.some(operation => operation.feature === 'api.things-vote' && operation.path === '/api/v1/things/vote' && operation.methods.includes('POST')));
});

test('verified vault reveal is explicit on both manifests with compatible client requirements', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.vault-reveal'], '1.1.0');
	const manifest = thingtimeCapabilityManifest('https://thingtime.test');
	assert.equal(manifest.features['api.vault-reveal'].version, '1.1.0');
	assert.ok(manifest.operations.some(operation => operation.feature === 'api.vault-reveal' && operation.path === '/api/v1/vault/reveal' && operation.methods.includes('POST')));
	assert.equal(capabilitySatisfies('1.1.0', '1.0.0'), true);
	assert.equal(capabilitySatisfies('2.0.0', '1.0.0'), false);
	assert.equal(capabilitySatisfies('', '1.0.0'), false);
});

test('relationship consolidation publishes compatible additive migrations on both manifests', () => {
	const route = createApiCapabilitiesManifest().features;
	const wellKnown = thingtimeCapabilityManifest('https://thingtime.test').features;
	assert.equal(route['api.admin-migrations'], '1.5.0');
	assert.equal(route['api.admin-migrations-run'], '1.7.0');
	assert.equal(wellKnown['api.admin-migrations'].version, '1.5.0');
	assert.equal(wellKnown['api.admin-migrations-run'].version, '1.7.0');
	assert.equal(route['api.embed-things'], '1.0.1');
	assert.equal(wellKnown['api.embed-things'].version, '1.0.1');
	// Existing clients retain their compatible minimum; a client requiring the
	// repaired census can reject an older origin without guessing from routes.
	assert.equal(capabilitySatisfies(route['api.admin-migrations'], '1.1.0'), true);
	assert.equal(capabilitySatisfies('1.1.0', '1.1.1'), false);
	assert.equal(capabilitySatisfies('2.0.0', '1.1.1'), false);
	assert.equal(capabilitySatisfies('', '1.1.1'), false);
});

test('capabilities advertise every documented semantic contract', () => {
	const manifest = createApiCapabilitiesManifest();

	for (const doc of apiEndpointDocs) {
		assert.equal(manifest.features[`api.${doc.id}`], doc.contractVersion, doc.endpoint);
	}
});

test('both capability manifests advertise the bounded upload v2 contract', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.network-probe-upload'], '2.1.0');
	const manifest = thingtimeCapabilityManifest('https://thingtime.test');
	assert.equal(manifest.features['api.network-probe-upload'].version, '2.1.0');
	for (const feature of ['api.network-probe-ping', 'api.network-probe-download']) {
		assert.equal(manifest.features[feature].version, '1.1.0');
		assert.equal(createApiCapabilitiesManifest().features[feature], '1.1.0');
	}
	// 1.2.0: optional tier item-count allowances (Lopu files/Things/pages per message, recalled files, reminder links)
	for (const feature of ['api.tiers', 'api.admin-tiers', 'api.admin-subscriptions']) {
		// 1.3.0: Builder, component, page, Action and API feature limits
		assert.equal(manifest.features[feature].version, '1.3.0');
		assert.equal(createApiCapabilitiesManifest().features[feature], '1.3.0');
		assert.equal(capabilitySatisfies(manifest.features[feature].version, '1.1.0'), true, `${feature} stays compatible with speed-test clients`);
	}
	assert.equal(createApiCapabilitiesManifest().features['api.admin-migrations-run'], '1.7.0');
	assert.ok(manifest.operations.some((operation) => operation.feature === 'api.network-probe-upload' && operation.path === '/api/v1/network-probe/upload' && operation.methods.includes('POST')));
});

test('capabilities advertise every executable API route, including undocumented routes', () => {
	const routeKeys = [...Object.keys(routeModules), 'v1/capabilities'];
	const manifest = createApiCapabilitiesManifest(routeKeys);

	for (const routeKey of routeKeys) {
		assert.match(manifest.features[apiRouteCapabilityId(routeKey)] || '', /^\d+\.\d+\.\d+$/, routeKey);
	}
});

test('account-hint privacy contracts publish their patch-level capability updates', () => {
	const manifest = createApiCapabilitiesManifest();

	assert.equal(manifest.features['api.auth-account-hints'], '1.0.1');
	assert.equal(manifest.features['api.auth-account-hints-resolve'], '1.0.1');
});

test('capabilities publish the native Apple notification device contract', () => {
	const manifest = createApiCapabilitiesManifest();

	assert.equal(manifest.features['api.notifications-devices'], '1.4.0');
	assert.equal(manifest.features['api.notifications-list'], '1.13.0');
	assert.equal(manifest.features['api.watch-pairing'], '1.2.0');
	assert.equal(manifest.features['api.watch-sync'], '1.1.0');
	assert.equal(manifest.features['api.watch-things'], '1.1.0');
	assert.equal(manifest.features['api.devices'], '1.17.0');
	assert.equal(manifest.features['api.devices-node-state'], '1.15.2');
	assert.equal(manifest.features['api.attachment-uploads'], '1.12.0');
	assert.equal(manifest.features['api.attachment-upload-parts'], '1.3.0');
	assert.equal(manifest.features['api.attachment-upload-complete'], '1.9.0');
});

test('notification contracts publish the history filters and the system family as compatible minors', () => {
	const manifest = createApiCapabilitiesManifest();

	// Preserve both subspace notifications and private recording reminders.
	assert.equal(manifest.features['api.notifications-list'], '1.13.0');
	assert.equal(manifest.features['api.notifications-settings'], '1.12.0');
	assert.equal(manifest.features['api.things-vote'], '1.3.0');
});

test('capabilities publish the non-secret data authority used by a bundle', () => {
	const manifest = createApiCapabilitiesManifest([], {
		schemaVersion: 1,
		id: 'development',
		kind: 'development',
		federationId: 'development',
		authorityOrigin: 'https://dev.thingtime.com'
	});
	assert.equal(manifest.features['api.capabilities'], '1.3.0');
	assert.deepEqual(manifest.dataEnvironment, {
		schemaVersion: 1,
		id: 'development',
		kind: 'development',
		federationId: 'development',
		authorityOrigin: 'https://dev.thingtime.com'
	});
});

test('the storage census and ciControl workbench allowlist publish their minor capability updates', () => {
	const manifest = createApiCapabilitiesManifest();
	assert.equal(manifest.features['api.admin-migrations'], '1.5.0');
	assert.equal(manifest.features['api.mongodb-raw-results'], '1.1.1');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.mongodb-raw-results'].version, '1.0.1');
});

test('Console diagnostic correction publishes a compatible reply patch on both manifests', () => {
 const endpoint = apiEndpointDocs.find(entry => entry.id === 'lopu-chats-reply');
 assert.match(endpoint?.detail || '', /Version 1\.23\.2.*fixed safe diagnostics/);
 for (const version of [createApiCapabilitiesManifest().features['api.lopu-chats-reply'], thingtimeCapabilityManifest('https://thingtime.test').features['api.lopu-chats-reply'].version]) {
  assert.equal(version, '1.30.1'); assert.equal(capabilitySatisfies(version, '1.23.1'), true);
  assert.equal(capabilitySatisfies('1.23.1', '1.23.2'), false); assert.equal(capabilitySatisfies('2.0.0', '1.23.2'), false);
 }
});

test('packaged Claude Workflow replies publish a compatible runtime correction', () => {
  const endpoint = apiEndpointDocs.find((entry) => entry.id === 'lopu-chats-reply');
  assert.match(endpoint?.detail || '', /Version 1\.14\.2.*Claude runtime availability/);
  for (const version of [createApiCapabilitiesManifest().features['api.lopu-chats-reply'], thingtimeCapabilityManifest('https://thingtime.test').features['api.lopu-chats-reply'].version]) {
    assert.equal(version, '1.30.1');
    for (const minimum of ['1.14.0', '1.14.1', '1.14.2', '1.15.0']) assert.equal(capabilitySatisfies(version, minimum), true);
  }
  for (const unsupported of [undefined, '1.14.1', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.15.0'), false);
});

test('reasoning-preserving native GPT-5.6 Sol replies publish a compatible patch', () => {
  const endpoint = apiEndpointDocs.find((entry) => entry.id === 'lopu-chats-reply');
  assert.match(endpoint?.detail || '', /Version 1\.14\.1.*Responses transport/);
  for (const version of [createApiCapabilitiesManifest().features['api.lopu-chats-reply'], thingtimeCapabilityManifest('https://thingtime.test').features['api.lopu-chats-reply'].version]) {
    assert.equal(version, '1.30.1');
    assert.equal(capabilitySatisfies(version, '1.14.0'), true);
    assert.equal(capabilitySatisfies(version, '1.14.1'), true);
  }
  for (const unsupported of [undefined, '1.14.0', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.14.1'), false);
});

test('the Lopu family publishes its minor capability updates (own providers, verified keys)', () => {
	const manifest = createApiCapabilitiesManifest();
	// 1.3.0: vaultProviders[].realtimeModels + the kind-default model for a row saved without one;
	// 1.4.0: models[].pricing (list price per million tokens, verified-access design note §2)
	assert.equal(manifest.features['api.ai-models'], '1.10.0');
	assert.equal(manifest.features['api.admin-ai-models'], '1.4.0');
	assert.equal(manifest.features['api.settings-lopu-chat-defaults'], '1.1.0');
	// 1.1.1 / 1.0.1: the chat write buckets fail closed on a limiter outage;
	// 1.2.0 (create): the verified-access gate (403 LOPU_UNVERIFIED / 402 LOPU_NO_CREDITS, guests 403)
	// 1.8.0: POST { direct: true } opens the fixed 1:1 Lopu chat
	assert.equal(manifest.features['api.lopu-chats'], '1.9.1');
	assert.equal(manifest.features['api.lopu-chats-update'], '1.7.1');
	assert.equal(manifest.features['api.lopu-chats-delete'], '1.2.1');
	// 1.2.0: server-verified confirmations (confirmations[] in, confirm event +
	// tool_result.needsConfirmation out) and the JSON-only fence (415);
	// 1.3.0: the verified-access gate + billing / usage / costMicros / balanceMicros on meta, done and the persisted turn;
	// 1.4.0: the in-flight cap — a billed turn holds one of at most three slots on the account, past which
	// the request is refused 429 LOPU_TURN_IN_FLIGHT (+ Retry-After) before anything is persisted
	// 1.24.0: no ten-item ceiling on attachmentIds/thingIds
	// 1.26.0: Claude subscription turns stream thinking, early tool starts and exact input prefixes
	// 1.27.0: an `accepted` event leads the stream once the user turn is saved
	assert.equal(manifest.features['api.lopu-chats-reply'], '1.30.1');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.lopu-chats-reply'].version, '1.30.1');
	// background tasks 1.4.0: request bodies up to 1 MiB
	assert.equal(manifest.features['api.lopu-background-tasks'], '1.4.0');
	assert.equal(capabilitySatisfies('1.6.2', '1.6.1'), true);
	for (const unsupported of ['', '1.6.1', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.6.2'), false);
	// 1.1.0: optional provider `model` + templates with catalog models / more kinds (vault);
	// optional per-turn model, effort, speed (voice turn) — on top of the 1.0.1 fences;
	// 1.2.0 (voice reply): the gate on conversation turns + billing/usage/costMicros on done
	assert.equal(manifest.features['api.lopu-vault'], '1.3.0');
	assert.equal(manifest.features['api.lopu-voice-reply'], '1.6.2');
	// direct voice (§6.1): the ephemeral realtime credential; 1.1.0: the gate + a usage row per session
	assert.equal(manifest.features['api.lopu-voice-session'], '1.3.1');
});

test('the Lopu verified-access and credits family publishes its contracts', () => {
	const manifest = createApiCapabilitiesManifest();
	for (const feature of [
		'api.admin-users-lopu-access',
		'api.settings-lopu-access',
		'api.lopu-account',
		'api.lopu-account-history',
		'api.lopu-account-topup-request',
		'api.admin-lopu-accounts',
		'api.admin-lopu-credits'
	]) {
		// history 1.1.0: usage rows may carry surface model-check (additive)
		assert.equal(manifest.features[feature], feature === 'api.lopu-account-history' ? '1.1.0' : '1.0.0', feature);
	}
});

test('persistent attachment content and resized previews advertise their additive contract', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.attachment-content'], '1.20.1');
	assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.attachment-content'].version, '1.20.1');
	for (const unsupported of ['', '1.1.1', '1.2.1', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.6.1'), false);
	assert.equal(capabilitySatisfies('1.6.1', '1.6.1'), true);
	assert.equal(capabilitySatisfies('1.6.2', '1.6.1'), true);
});

test('shared audience-boundary corrections reject pre-fix and incompatible origins', () => {
	const manifest = thingtimeCapabilityManifest('https://thingtime.test');
	for (const [name, required, previous] of [
		['things', '1.18.0', '1.15.0'], ['things-update', '1.2.6', '1.2.5'],
		['actions-run', '1.3.1', '1.3.0'], ['things-fork', '1.4.0', '1.3.3'], ['attachment-content', '1.7.1', '1.6.4']
	]) {
		assert.equal(capabilitySatisfies(manifest.features[`api.${name}`].version, required), true);
		assert.equal(capabilitySatisfies(required, required), true);
		for (const version of ['', previous, '2.0.0']) assert.equal(capabilitySatisfies(version, required), false);
	}
});

test('admin preview dispatch publishes its protected-controller contract version', () => {
	const manifest = createApiCapabilitiesManifest();
	assert.equal(manifest.features['api.admin-ci-previews'], '2.0.0');
});

test('storage-aware health and the corrected email environment gate publish their contract updates', () => {
	const manifest = createApiCapabilitiesManifest();
	assert.equal(manifest.features['api.health-nitro'], '1.5.0');
	assert.equal(manifest.features['api.lopu-recordings-run'], '1.9.0');
	assert.equal(manifest.features['api.email-config'], '1.0.1');
});

test('pooled MongoDB diagnostics publish compatible patches in both manifests', () => {
	const legacy = createApiCapabilitiesManifest(), manifest = thingtimeCapabilityManifest('https://thingtime.test');
	for (const [feature, version] of [
		['api.health-mongodb', '1.0.4'],
		['api.mongodb-status', '1.0.1'],
		['api.mongodb-status-data', '1.0.1']
	] as const) {
		assert.equal(legacy.features[feature], version);
		assert.equal(manifest.features[feature].version, version);
		assert.equal(capabilitySatisfies(version, '1.0.0'), true);
		assert.equal(capabilitySatisfies('1.0.0', version), false);
		assert.equal(capabilitySatisfies('2.0.0', version), false);
		assert.equal(capabilitySatisfies(undefined, version), false);
	}
	assert.equal(capabilitySatisfies('1.0.2', '1.0.1'), true);
	assert.equal(capabilitySatisfies('1.0.1', '1.0.2'), false);
});

test('subspace lifecycle + notification type additions publish their contract versions', () => {
	const manifest = createApiCapabilitiesManifest();
	// S1 review fixes: guarded transfer writes (409 on a race — patch), and a
	// delete that keeps private/removed posts author-only, holds the slug and
	// answers { privatePosts } (additive → minor)
	// S3 review: transfer's newOwner row carries userFlair (1.1.0, additive)
	// S4: the returned subspace carries removalReasons (1.2.0, additive)
	assert.equal(manifest.features['api.subspaces-transfer'], '1.4.0');
	assert.equal(manifest.features['api.subspaces-delete'], '1.3.0');
	// S4 review: subspace-post-removed / subspace-ban rows carry the subspace's
	// mod team as their actor (1.2.0, additive)
	assert.equal(manifest.features['api.notifications-list'], '1.13.0');
	assert.equal(manifest.features['api.notifications-settings'], '1.12.0');
});

test('subspace join requests + posting-approval requests publish their contract versions', () => {
	const manifest = createApiCapabilitiesManifest();
	// S2: private join → pending request (join), leave cancels it, list/detail
	// carry viewer.pending/approvalRequested (+ mods' queue counts), members
	// grew pending=1 / approvalRequests=1 + accept / deny / request-approval
	// (S3 review: join / leave answer the subspace block with the user-flair
	// settings + viewer.userFlair — both 1.2.0, additive; S4: + removalReasons,
	// both 1.3.0)
	assert.equal(manifest.features['api.subspaces-leave'], '1.4.0');
	// S2 review: join re-requests start clean + deduped mod bells + own rate
	// key (1.1.1), decisions on a withdrawn request answer 409 / pending-row
	// walls / remove revokes approval (members 1.2.1), an access change
	// resolves the queues (update 1.1.0)
	assert.equal(manifest.features['api.subspaces-join'], '1.5.0');
});

test('subspace user flairs publish their contract versions', () => {
	const manifest = createApiCapabilitiesManifest();
	// S3: the subspace projection carries userFlairs / userFlairSelfAssign /
	// allowCustomUserFlair + viewer.userFlair (list + get 1.2.0), update takes
	// the three settings (1.2.0), members rows carry userFlair + the userFlair
	// action (1.2.1 → 1.3.0), the subspace feed's posts wear authorFlair
	// (1.1.0), and every post/comment projection carries authorFlair (things,
	// things-comment, things-feed, things-user contract 1.1.0 → 1.2.0)
	// (S4 moved list / get / update on to 1.3.0 — see the removal-reasons test;
	// S6 moved list on to 1.4.0 — sort=new|members|active)
	assert.equal(manifest.features['api.subspaces'], '1.8.0');
	// (S5 moved get on to 1.4.0 — openReportCount for moderators)
	assert.equal(manifest.features['api.subspaces-get'], '1.8.0');
	assert.equal(manifest.features['api.subspaces-update'], '1.7.0');
	// S3 review: kick / ban strip the flair, demotion strips a mod-only pick,
	// mods may dress the owner (members 1.3.1, corrections); moderate's
	// re-projected post carries authorFlair (1.1.0, additive) — S4 moved both
	// on (members 1.4.0, moderate 1.2.0, feed 1.2.0)
	// (S4 review moved members on to 1.4.1 — mod-team ban bell — and moderate
	// to 1.3.0 — ruleIndex, idempotent remove, mod-team bell headline)
	assert.equal(manifest.features['api.subspaces-members'], '1.5.0');
	// (S5 moved moderate on to 1.4.0 — remove / approve settle open reports —
	// and feed to 1.3.0 — moderators' posts carry subspaceMod.reportCount)
	assert.equal(manifest.features['api.subspaces-moderate'], '1.5.0');
	assert.equal(manifest.features['api.subspaces-feed'], '1.5.0');
	// (S5 moved the shared post projection's contract on to 1.3.0 —
	// subspaceMod.reportCount for the post's moderators; S6 moved the feed on
	// to 1.4.0 — scope=all|subspaces)
	for (const feature of ['api.things-comment', 'api.things-user']) {
		assert.equal(manifest.features[feature], feature === 'api.things-comment' ? '1.15.0' : '1.10.0', feature);
	}
	// (S7 moved the single read on to 1.4.0 — commentSort=top|new|old; the
	// shared projection's other three ids are untouched)
	assert.equal(manifest.features['api.things'], '1.94.0');


	assert.equal(manifest.features['api.things-feed'], '1.13.0');
});

test('subspace removal reasons + moderation modals publish their contract versions', () => {
	const manifest = createApiCapabilitiesManifest();
	// S4: the subspace projection carries removalReasons — the canned
	// { id, title, message } list (list / get / update / join / leave 1.3.0,
	// feed + transfer 1.2.0, all additive); moderate remove takes reasonId and
	// notifies the author (1.2.0, additive); ban takes a private mod-log note
	// (members 1.4.0, additive)
	for (const feature of ['api.subspaces-join', 'api.subspaces-leave']) {
		assert.equal(manifest.features[feature], feature === 'api.subspaces-join' ? '1.5.0' : '1.4.0', feature);
	}
	assert.equal(manifest.features['api.subspaces'], '1.8.0'); // S6: sort=new|members|active; S6 review: anon=1 + rate key + private activity fenced
	assert.equal(manifest.features['api.subspaces-get'], '1.8.0'); // S5: openReportCount
	assert.equal(manifest.features['api.subspaces-feed'], '1.5.0'); // S5: subspaceMod.reportCount
	assert.equal(manifest.features['api.subspaces-transfer'], '1.4.0');
	// S4 review: moderate remove takes ruleIndex (a cited rule composed and
	// bounded server-side), is a no-op on an already-removed post, and the
	// author's bell comes from the mod team with the reason's headline (1.3.0,
	// additive); the ban / unban bell comes from the mod team too (members
	// 1.4.1, correction)
	assert.equal(manifest.features['api.subspaces-moderate'], '1.5.0'); // S5: settles open reports
	assert.equal(manifest.features['api.subspaces-members'], '1.5.0');
});

test('subspace reports publish their contract versions', () => {
	const manifest = createApiCapabilitiesManifest();
	// S5: POST /subspaces/report (any visible viewer flags a post / comment to
	// the mods) and GET+POST /subspaces/reports (the grouped Reports queue +
	// dismiss) are new contracts; the subspace detail carries openReportCount
	// for moderators (get 1.4.0), moderate remove / approve settle the post's
	// open reports (1.4.0), and every post projection carries
	// subspaceMod.reportCount for the post's moderators (things family 1.3.0,
	// subspaces-feed 1.3.0) — all additive. S5 review: report 1.0.1 (a removed
	// post → 409, a repeat after a move re-files in the new subspace, a deleted
	// comment takes its rows) and reports 1.0.1 (dismiss without a slug follows
	// the open rows' own targetId) — compatible corrections
	assert.equal(manifest.features['api.subspaces-report'], '1.0.1');
	assert.equal(manifest.features['api.subspaces-reports'], '1.0.1');
	assert.equal(manifest.features['api.subspaces-get'], '1.8.0');
	assert.equal(manifest.features['api.subspaces-moderate'], '1.5.0');
	assert.equal(manifest.features['api.subspaces-feed'], '1.5.0');
	for (const feature of ['api.things-comment', 'api.things-user']) {
		assert.equal(manifest.features[feature], feature === 'api.things-comment' ? '1.15.0' : '1.10.0', feature);
	}
	// (S7 moved the single read on to 1.4.0 — commentSort=top|new|old; the
	// shared projection's other three ids are untouched)
	assert.equal(manifest.features['api.things'], '1.94.0');


	assert.equal(manifest.features['api.things-feed'], '1.13.0'); // S6: scope
});

test('subspace discovery publishes its contract versions', () => {
	const manifest = createApiCapabilitiesManifest();
	// S6: the directory takes sort=new|members|active (members / active are
	// ranked in memory over the newest 200 matching subspaces and paged by
	// offset; rows under active carry recentPostCount; the response echoes
	// sort; an unknown sort → 400) — list 1.3.0 → 1.4.0, additive. The home
	// feed takes scope=all|subspaces (only the viewer's ACTIVE subspaces —
	// empty for guests / non-members — with every other fence intact; the
	// response echoes scope; an unknown scope → 400) — feed 1.3.0 → 1.4.0,
	// additive. The rest of the family is untouched. S6 review: list takes
	// anon=1 (the edge-cacheable logged-out view, additive), is rate-limited
	// (subspaces.list, 120/min) and fences a private subspace's activity to
	// its ACTIVE members (compatible corrections) — 1.4.0 → 1.5.0.
	assert.equal(manifest.features['api.subspaces'], '1.8.0');
	assert.equal(manifest.features['api.things-feed'], '1.13.0');
	for (const feature of ['api.things-comment', 'api.things-user']) {
		assert.equal(manifest.features[feature], feature === 'api.things-comment' ? '1.15.0' : '1.10.0', feature);
	}
	// (S7 moved the single read on to 1.4.0 — commentSort=top|new|old; the
	// shared projection's other three ids are untouched)
	assert.equal(manifest.features['api.things'], '1.94.0');


	assert.equal(manifest.features['api.subspaces-feed'], '1.5.0');
	assert.equal(manifest.features['api.subspaces-get'], '1.8.0');
});

test('marketing publishing publishes its public read and admin write contracts', () => {
	const manifest = createApiCapabilitiesManifest(Object.keys(routeModules));
	assert.equal(manifest.features['api.marketing-publications'], '1.1.0');
	assert.equal(manifest.features['api.admin-marketing-publications'], '1.1.0');
	assert.match(manifest.features[apiRouteCapabilityId('v1/marketing/publications')] || '', /^\d+\.\d+\.\d+$/);
	assert.match(manifest.features[apiRouteCapabilityId('v1/admin/marketing/publications')] || '', /^\d+\.\d+\.\d+$/);
});

test('run chat advertises both origin-scoped contracts and rejects incompatible responders', () => {
  const manifest = thingtimeCapabilityManifest('https://thingtime.test');
  for (const [feature, path] of [['api.admin-ci-stack-chat', '/api/v1/admin/ci/stacks/chat'], ['api.integrations-ci-chat', '/api/v1/integrations/ci/chat']]) {
    assert.equal(createApiCapabilitiesManifest().features[feature], '1.0.0');
    assert.equal(manifest.features[feature].version, '1.0.0');
    assert.ok(manifest.operations.some(row => row.feature === feature && row.path === path && row.methods.includes('POST')));
  }
  assert.equal(capabilitySatisfies('1.1.0', '1.0.0'), true);
  for (const version of ['', '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
});

test('agent testing and task installation negotiate their additive contracts', () => {
  const legacy = createApiCapabilitiesManifest(), manifest = thingtimeCapabilityManifest('https://thingtime.test');
  for (const [feature, minimum, previous] of [
    ['api.health-nitro', '1.5.0', '1.2.0'],
    ['api.lopu-recordings-run', '1.9.0', '1.5.0'],
    ['api.webpages-suites-install', '1.8.1', '1.4.0']
  ]) {
    assert.equal(legacy.features[feature], minimum);
    assert.equal(manifest.features[feature].version, minimum);
    assert.equal(capabilitySatisfies(previous, minimum), false);
    assert.equal(capabilitySatisfies('2.0.0', minimum), false);
    assert.equal(capabilitySatisfies(undefined, minimum), false);
    assert.equal(capabilitySatisfies(minimum, minimum), true);
  }
});

test('subspace image clients negotiate both origin manifests and reject pre-upload contracts', () => {
  const legacy = createApiCapabilitiesManifest();
  const manifest = thingtimeCapabilityManifest('https://thingtime.test');
  for (const [feature, minimum] of Object.entries(SUBSPACE_MEDIA_REQUIREMENTS)) {
    assert.equal(capabilitySatisfies(legacy.features[feature], minimum), true);
    assert.equal(capabilitySatisfies(manifest.features[feature].version, minimum), true);
    assert.equal(capabilitySatisfies(minimum, minimum), true);
    assert.equal(capabilitySatisfies('1.8.0', minimum), true);
    assert.equal(capabilitySatisfies('1.3.0', minimum), false);
    assert.equal(capabilitySatisfies('2.0.0', minimum), false);
  }
});

test('subspace rename requires the post-media additive contract', () => {
  const version = createApiCapabilitiesManifest().features['api.subspaces-update'];
  assert.equal(capabilitySatisfies(version, '1.5.0'), true);
  for (const unsupported of [undefined, '1.3.0', '1.4.0', '1.4.9', '2.0.0']) assert.equal(capabilitySatisfies(unsupported, '1.5.0'), false);
  for (const supported of ['1.5.0', '1.5.1', '1.6.0']) assert.equal(capabilitySatisfies(supported, '1.5.0'), true);
});

test('subspace image edits require the compatible presentation contract on the selected origin', () => {
  const feature = 'api.subspaces-update';
  const minimum = SUBSPACE_IMAGE_PRESENTATION_MIN_VERSION;
  assert.equal(capabilitySatisfies(createApiCapabilitiesManifest().features[feature], minimum), true);
  assert.equal(capabilitySatisfies(thingtimeCapabilityManifest('https://subspaces.test').features[feature].version, minimum), true);
  for (const version of [undefined, '1.5.9', '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
  for (const version of ['1.6.0', '1.6.1', '1.7.0']) assert.equal(capabilitySatisfies(version, minimum), true);
});

 test('AI workflow orders negotiate current published provider effort choices', () => {
  const feature = 'api.settings-pr-conflict-auto-resolver-model-waterfall';
  assert.equal(createApiCapabilitiesManifest().features[feature], '1.2.0');
  assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features[feature].version, '1.2.0');
  for (const version of [undefined, '1.0.0', '1.1.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.2.0'), false);
  for (const version of ['1.2.0', '1.2.1', '1.3.0']) assert.equal(capabilitySatisfies(version, '1.2.0'), true);
});

test('background AI requires compatible operation and task contracts on both manifests', () => {
 const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
 const discovery = thingtimeCapabilityManifest('https://background.test');
 for (const [feature, required] of Object.entries({ 'api.lopu-background-tasks': '1.4.0', 'api.lopu-chats-reply': '1.30.1', 'api.lopu-voice-reply': '1.6.2', 'api.lopu-musing': '1.1.0', 'api.ai-complete': '1.3.0' })) {
  assert.equal(legacy.features[feature], required);
  assert.equal(discovery.features[feature].version, required);
  assert.equal(capabilitySatisfies(required, required), true);
  for (const invalid of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(invalid, required), false);
 }
 assert.ok(routeModules['v1/lopu/tasks']);
});


test('Lopu continuation clients reject origins without checkpoint and renewable-task contracts', () => {
 for (const [feature, minimum, old] of [['api.lopu-chats-reply', '1.11.0', '1.10.0'], ['api.lopu-background-tasks', '1.1.0', '1.0.0']]) {
  const version = thingtimeCapabilityManifest('https://continuation.test').features[feature].version;
  assert.equal(capabilitySatisfies(version, minimum), true);
  for (const unavailable of [old, '', '2.0.0']) assert.equal(capabilitySatisfies(unavailable, minimum), false);
 }
});

 test('builder SDK contracts reject missing, older and incompatible action origins', () => {
 const manifest = thingtimeCapabilityManifest('https://thingtime.test');
 for (const [feature, required, previous] of [['api.actions-run', '1.7.0', '1.6.0'], ['api.things', '1.39.1', '1.20.0'], ['api.things-update', '1.6.0', '1.3.0']]) {

  assert.equal(capabilitySatisfies(manifest.features[feature].version, required), true);
  assert.equal(capabilitySatisfies(previous, required), false);
  assert.equal(capabilitySatisfies('2.0.0', required), false);
  assert.equal(capabilitySatisfies('', required), false);
 }
});

test('uncapped post attachments and profile grants negotiate their own feature contracts', () => {
  const features = thingtimeCapabilityManifest('https://thingtime.test').features;
  for (const [feature, version, previous] of [['api.things', '1.38.0', '1.18.0'], ['api.things-user', '1.6.0', '1.5.0']]) {
    assert.equal(capabilitySatisfies(features[feature].version, version), true);
    for (const old of [undefined, previous, '2.0.0']) assert.equal(capabilitySatisfies(old, version), false);
    assert.equal(capabilitySatisfies(version, version), true);
    assert.equal(capabilitySatisfies('1.99.0', version), true);
  }
});

test('download-all archives are advertised by both manifests and routed as an executable endpoint', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.attachment-archive'], '1.1.1');
	const discovery = thingtimeCapabilityManifest('https://archive.test');
	assert.equal(discovery.features['api.attachment-archive'].version, '1.1.1');
	assert.ok(discovery.operations.some((operation) => operation.feature === 'api.attachment-archive' && operation.path === '/api/v1/attachments/archive' && operation.methods.includes('GET')));
	assert.ok(routeModules['v1/attachments/archive']);
	assert.match(createApiCapabilitiesManifest(Object.keys(routeModules)).features[apiRouteCapabilityId('v1/attachments/archive')] || '', /^\d+\.\d+\.\d+$/);
	for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
	for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), true);
});

test('filesystem clients negotiate all additive file contracts on both origin manifests', async () => {
  const { FILESYSTEM_REQUIREMENTS } = await import('../components/Things/filesystemClient');
  const route = createApiCapabilitiesManifest().features;
  const wellKnown = thingtimeCapabilityManifest('https://files.test').features;
  for (const [feature, required] of Object.entries(FILESYSTEM_REQUIREMENTS)) {
    assert.equal(capabilitySatisfies(route[feature], required), true, `${feature}: ${route[feature]} needs ${required}`);
    assert.equal(capabilitySatisfies(wellKnown[feature].version, required), true);
    assert.equal(capabilitySatisfies('0.9.0', required), false);
    assert.equal(capabilitySatisfies('2.0.0', required), false);
    assert.equal(capabilitySatisfies('1.99.0', required), true);
    assert.equal(capabilitySatisfies(undefined, required), false);
  }
});

test('the local development object-storage route is advertised and registered like every executable endpoint', () => {
	assert.equal(createApiCapabilitiesManifest().features['api.attachment-local-object'], '1.1.0');
	const discovery = thingtimeCapabilityManifest('https://local.test');
	assert.equal(discovery.features['api.attachment-local-object'].version, '1.1.0');
	assert.ok(discovery.operations.some((operation) => operation.feature === 'api.attachment-local-object' && operation.path === '/api/v1/attachments/local-object' && operation.methods.includes('PUT')));
	assert.ok(routeModules['v1/attachments/local-object']);
});

test('native aggregate chat activities have origin-scoped capability coverage', () => {
  assert.ok(routeModules['v1/lopu/live-activity']);
  assert.equal(createApiCapabilitiesManifest().features['api.lopu-live-activity'], '1.0.0');
  assert.equal(thingtimeCapabilityManifest('https://activity.test').features['api.lopu-live-activity'].version, '1.0.0');
  for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
  for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), true);
});

test('service workspace clients negotiate the native builder contract', () => {
 const manifest = createApiCapabilitiesManifest();
 assert.equal(manifest.features['api.builder-workspaces'], '1.1.1');
 assert.equal(manifest.features['api.webpages-resolve'], '1.51.0');

 for (const actual of [undefined, '1.0.0', '2.0.0']) assert.equal(capabilitySatisfies(actual, '1.0.1'), false);
 for (const actual of ['1.0.1', '1.0.2', '1.1.0']) assert.equal(capabilitySatisfies(actual, '1.0.1'), true);
});

test('comment media readers require the attachment metadata projection', () => {
 const version = createApiCapabilitiesManifest().features['api.things'];
 assert.equal(capabilitySatisfies(version, '1.25.0'), true);
 for (const actual of [undefined, '1.24.0', '2.0.0']) assert.equal(capabilitySatisfies(actual, '1.25.0'), false);
});

test('cursor discussion clients require the additive 1.27 contract while media keeps 1.24 compatibility', () => {
  const source = createApiCapabilitiesManifest();
  const origin = thingtimeCapabilityManifest('https://discussion.test');
  assert.equal(source.features['api.things'], '1.94.0');
  assert.equal(origin.features['api.things'].version, '1.94.0');


  for (const old of [undefined, '1.24.0', '1.25.0', '1.26.0', '2.0.0']) assert.equal(capabilitySatisfies(old, '1.27.0'), false);
  for (const current of ['1.27.0', '1.27.1', '1.29.0']) assert.equal(capabilitySatisfies(current, '1.27.0'), true);
  assert.equal(capabilitySatisfies('1.24.0', '1.24.0'), true, 'the prior gallery contract remains independently compatible');
});


test('CSSOM clients require the asynchronous stylesheet receiver contract', () => {
  const version = createApiCapabilitiesManifest().features['api.actions-run'];
  assert.equal(capabilitySatisfies(version, '1.28.0'), true);
  assert.equal(thingtimeCapabilityManifest('https://cssom.test').features['api.actions-run'].version, version);
  for (const prior of [undefined, '1.26.0', '1.27.0', '1.27.9', '2.0.0']) assert.equal(capabilitySatisfies(prior, '1.28.0'), false);
});

test('Layout clients require the scoped layout and listener contract', () => {
 const version = createApiCapabilitiesManifest().features['api.actions-run'];
 assert.equal(capabilitySatisfies(version, '1.29.0'), true);
 for (const prior of [undefined, '1.28.0', '1.28.9', '2.0.0']) assert.equal(capabilitySatisfies(prior, '1.29.0'), false);
});


test('observer catalogue programs require the additive actions-run 1.30 contract', () => {
 for (const version of ['1.30.1', '1.30.1', '1.31.0']) assert.equal(capabilitySatisfies(version, '1.30.1'), true);
 for (const version of [undefined, '1.29.0', '1.29.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.30.1'), false);
});


test('range programs require the additive owned-boundary contract', () => {
 for (const version of ['1.31.0', '1.31.1', '1.32.0']) assert.equal(capabilitySatisfies(version, '1.31.0'), true);
 for (const version of [undefined, '1.30.1', '1.30.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.31.0'), false);
});

 test('browser AppID assertions require the additive password-provider contract on both manifests', () => {
  for (const version of [createApiCapabilitiesManifest().features['api.passwords'], thingtimeCapabilityManifest('https://appid.test').features['api.passwords'].version]) assert.equal(capabilitySatisfies(version, '1.9.1'), true);
  for (const version of [undefined, '1.8.0', '1.8.1', '1.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.9.1'), false);
});

test('password manager registers its live route and version on both discovery manifests', () => {
  const doc = apiEndpointDocs.find(doc => doc.id === 'passwords');
  assert.equal(doc?.featureVersion, '1.13.0');
  assert.deepEqual(doc?.methods, ['GET', 'POST']);
  assert.equal(createApiCapabilitiesManifest().features['api.passwords'], '1.13.0');
  assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.passwords'].version, '1.13.0');
  for (const version of ['1.8.0', '1.8.1', '1.9.1']) assert.equal(capabilitySatisfies(version, '1.8.0'), true);
  for (const version of [undefined, '1.7.1', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.8.0'), false);
  for (const version of ['1.7.0', '1.7.1', '1.8.0']) assert.equal(capabilitySatisfies(version, '1.7.0'), true);
  for (const version of [undefined, '1.6.1', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.7.0'), false);
  assert.equal(typeof routeModules['v1/passwords'], 'function');
  for (const version of ['1.5.0', '1.5.1', '1.6.0']) assert.equal(capabilitySatisfies(version, '1.5.0'), true);
  for (const version of [undefined, '1.4.0', '1.4.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.5.0'), false);
  for (const version of ['1.6.0', '1.6.1', '1.7.0']) assert.equal(capabilitySatisfies(version, '1.6.0'), true);
  for (const version of [undefined, '1.5.0', '1.5.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.6.0'), false);
  for (const version of ['1.6.1', '1.6.2', '1.7.0']) assert.equal(capabilitySatisfies(version, '1.6.1'), true);
  for (const version of [undefined, '1.6.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.6.1'), false);
  assert.match(doc?.detail || '', /website-icon/);
  assert.match(doc?.detail || '', /verification-settings/);
  assert.match(doc?.detail || '', /reuseRecentDeviceVerification/);
 });

test('mobile pairing requirements are advertised by both manifests and reject desktop-only claims', () => {
 const route = createApiCapabilitiesManifest().features;
 const manifest = thingtimeCapabilityManifest('https://thingtime.test').features;
 for (const [feature, minimum] of Object.entries(MOBILE_DEVICE_REQUIREMENTS)) {
  assert.equal(capabilitySatisfies(route[feature], minimum), true, feature);
  assert.equal(capabilitySatisfies(manifest[feature].version, minimum), true, feature);
 }
 assert.equal(route['api.devices-pairing-claim'], '1.3.0');
 assert.equal(manifest['api.devices-pairing-claim'].version, '1.3.0');
 for (const version of [undefined, '1.0.0', '1.1.0', '2.0.0']) assert.equal(capabilitySatisfies(version, MOBILE_DEVICE_REQUIREMENTS['api.devices-pairing-claim']), false);
  for (const version of ['1.7.0', '1.7.1', '1.8.0']) assert.equal(capabilitySatisfies(version, '1.7.0'), true);
  for (const version of [undefined, '1.6.1', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.7.0'), false);
});


test('backup retention advertises owner-only holds and deferred cleanup together', () => {
	const legacy = createApiCapabilitiesManifest(), manifest = thingtimeCapabilityManifest('https://thingtime.test');
	for (const [id, version] of [['attachment-content', '1.20.1'], ['attachment-upload-abort', '1.3.0'], ['attachment-delete', '1.3.0'], ['attachment-cleanup', '1.5.0']]) {
		assert.equal(legacy.features['api.' + id], version);
		assert.equal(manifest.features['api.' + id].version, version);
	}
	assert.deepEqual(manifest.operations.find(v => v.path === '/api/v1/attachments/content')?.methods, ['GET', 'POST']);
	for (const v of [undefined, '1.14.0', '2.0.0']) assert.equal(capabilitySatisfies(v, '1.15.0'), false);
	for (const v of ['1.15.0', '1.16.0', '1.17.0']) assert.equal(capabilitySatisfies(v, '1.15.0'), true);
});

test('Gmail OAuth and its one-use callback are advertised on both manifests and registered', () => {
	const legacy = createApiCapabilitiesManifest().features;
	const manifest = thingtimeCapabilityManifest('https://thingtime.test').features;
	assert.equal(legacy['api.mail'], '1.3.0');
	assert.equal(manifest['api.mail'].version, '1.3.0');
	assert.equal(legacy['api.mail-google-callback'], '1.0.0');
	assert.equal(manifest['api.mail-google-callback'].version, '1.0.0');
	assert.equal(typeof routeModules['v1/mail/google/callback'], 'function');
});

 test('password title search requires the additive 1.2 contract', () => {
  for (const version of ['1.2.0', '1.2.1', '1.3.0']) assert.equal(capabilitySatisfies(version, '1.2.0'), true);
  for (const version of [undefined, '1.1.0', '1.1.9', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.2.0'), false);
 });
 test('incident cleanup is versioned on both origin manifests and rejects older or breaking servers', () => {
  for (const [id, version] of [['api.admin-migrations', '1.5.0'], ['api.admin-migrations-run', '1.7.0']]) {
    assert.equal(createApiCapabilitiesManifest().features[id], version);
    assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features[id].version, version);
  }
  for (const version of [undefined, '1.3.0', '1.4.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.4.1'), false);
  for (const version of ['1.4.1', '1.4.2', '1.5.0']) assert.equal(capabilitySatisfies(version, '1.4.1'), true);
});


test('local ChatGPT plan capabilities cover both manifests and reject unsupported origins', () => {
  for (const [feature, version] of Object.entries({ 'api.ai-chatgpt-plan': '1.2.0', 'api.ai-models': '1.10.0', 'api.lopu-chats': '1.9.1', 'api.lopu-chats-update': '1.7.1', 'api.lopu-chats-reply': '1.30.1', 'api.lopu-chats-device-turns': '1.0.0' })) {
    assert.equal(createApiCapabilitiesManifest().features[feature], version);
    assert.equal(thingtimeCapabilityManifest('https://local.test').features[feature].version, version);
    assert.equal(capabilitySatisfies(undefined, version), false);
    assert.equal(capabilitySatisfies('2.0.0', version), false);
    assert.equal(capabilitySatisfies(version, version), true);
  }
});


test('live overview and saved source contracts exist on both origin manifests', () => {
  const route = createApiCapabilitiesManifest().features;
  const origin = thingtimeCapabilityManifest('https://thingtime.test').features;
  for (const [feature, minimum] of [['api.agent-overview', '2.3.0'], ['api.things', '1.38.0'], ['api.things-update', '1.13.0'], ['api.webpages-resolve', '1.18.0']]) {
    assert.equal(route[feature], feature === 'api.things' ? '1.94.0' : feature === 'api.things-update' ? '1.49.0' : feature === 'api.webpages-resolve' ? '1.51.0' : '2.6.0');
    assert.equal(origin[feature].version, feature === 'api.things' ? '1.94.0' : feature === 'api.things-update' ? '1.49.0' : feature === 'api.webpages-resolve' ? '1.51.0' : '2.6.0');



    assert.equal(capabilitySatisfies(route[feature], minimum), true);
    for (const absent of [undefined, '0.0.0', feature === 'api.agent-overview' ? '3.0.0' : '2.0.0']) assert.equal(capabilitySatisfies(absent, minimum), false);
  }
  assert.equal(capabilitySatisfies(route['api.agent-overview'], '2.0.0'), true);
  assert.equal(capabilitySatisfies('2.0.0', '2.1.0'), false);
  assert.equal(capabilitySatisfies('2.1.0', '2.2.0'), false);
  assert.equal(capabilitySatisfies('1.36.0', '1.37.0'), false);
  assert.equal(typeof routeModules['v1/agent-overview'], 'function');
});

test('saving a search in one folder needs a server that keeps the folder', () => {
  const search = (step: object) => ({ steps: [{ op: 'things.search', ...step }] });
  for (const folderId of ['folder', '$app.dataFolderId', { ttConcat: ['a'] }]) assert.equal(usesFolderSearch(search({ folderId })), true);
  for (const crystal of [search({}), search({ folderId: '' }), search({ folderId: null }), { steps: [{ op: 'things.ensure', folderId: 'folder' }] }, { note: { op: 'things.search', folderId: 'x' } }, null, undefined])
    assert.equal(usesFolderSearch(crystal), false, JSON.stringify(crystal));
  const route = createApiCapabilitiesManifest().features;
  const origin = thingtimeCapabilityManifest('https://thingtime.test').features;
  for (const [feature, minimum, older] of [...Object.entries(FOLDER_SEARCH_REQUIREMENTS).map(([feature, minimum]) => [feature, minimum, feature === 'api.things' ? '1.84.2' : '1.44.2']), ['api.actions-run', '1.52.0', '1.51.0']]) {
    assert.equal(capabilitySatisfies(route[feature], minimum), true, feature);
    assert.equal(capabilitySatisfies(origin[feature].version, minimum), true, feature);
    for (const version of [older, undefined, '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false, `${feature} ${version}`);
  }
});

test('saved source input references negotiate only the additive write and resolve contracts', () => {
  const source = { action: 'read-items', inputs: { selected: { ttArg: 'query.selected', fallback: 'defaultSelection' } } };
  assert.equal(usesSourceInputReferences({ blocks: [{ source }] }), true);
  assert.equal(usesSourceInputReferences({ source: { ...source, inputs: { selected: '{query.selected}' } } }), false);
  assert.equal(usesSourceInputReferences({ ttArg: 'query.selected' }), false);
  const prior = { ...PAGE_COLLECTION_REQUIREMENTS, 'api.things': '1.59.0' } as const;
  const route = createApiCapabilitiesManifest().features;
  const origin = thingtimeCapabilityManifest('https://thingtime.test').features;
  for (const [feature, minimum] of Object.entries(SOURCE_INPUT_REFERENCE_REQUIREMENTS)) {
    const current = EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS[feature as keyof typeof EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS];
    assert.equal(capabilitySatisfies(route[feature], current), true);
    assert.equal(capabilitySatisfies(origin[feature].version, current), true);
    assert.equal(capabilitySatisfies(route[feature], minimum), true);
    assert.equal(capabilitySatisfies(prior[feature as keyof typeof prior], minimum), false);
    assert.equal(capabilitySatisfies(route[feature], prior[feature as keyof typeof prior]), true);
    assert.equal(capabilitySatisfies('2.0.0', minimum), false);
  }
});

 test('subspace view clients negotiate linked messaging and embedded Thing placements', () => {
  const source = createApiCapabilitiesManifest();
  const origin = thingtimeCapabilityManifest('https://subspaces.test');
  for (const [feature, minimum] of [['api.subspaces-get', '1.6.0'], ['api.subspaces-embeds', '1.0.0']]) {
    assert.equal(capabilitySatisfies(source.features[feature], minimum), true);
    assert.equal(capabilitySatisfies(origin.features[feature].version, minimum), true);
    assert.equal(capabilitySatisfies(undefined, minimum), false);
    assert.equal(capabilitySatisfies('2.0.0', minimum), false);
    assert.equal(capabilitySatisfies(minimum, minimum), true);
    assert.equal(capabilitySatisfies('1.99.0', minimum), true);
  }
  assert.equal(capabilitySatisfies('1.5.1', '1.6.0'), false);
 });

test('resource limits and CPU downloads negotiate only their semantic dependencies on both manifests', () => {
 const requirements = { ...FILE_SYNC_RESOURCE_REQUIREMENTS, ...fileSyncDownloadRequirements({ mode: 'two-way', resourceLimits: { cpuPercent: 20 } }) };
 assert.deepEqual(fileSyncDownloadRequirements({ mode: 'backup', resourceLimits: { cpuPercent: 20 } }), {});
 assert.deepEqual(fileSyncDownloadRequirements({ mode: 'download', resourceLimits: { downloadBytesPerSecond: 1000 } }), {});
 const route = createApiCapabilitiesManifest().features, origin = thingtimeCapabilityManifest('https://sync.test').features;
 for (const [feature, minimum] of Object.entries(requirements)) {
  assert.equal(capabilitySatisfies(route[feature], minimum), true); assert.equal(capabilitySatisfies(origin[feature].version, minimum), true);
  for (const version of [undefined, '0.0.0', '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
 }
 assert.equal(capabilitySatisfies('1.38.0', FILE_SYNC_RESOURCE_REQUIREMENTS['api.things']), false);
 assert.equal(capabilitySatisfies('1.1.0', FILE_SYNC_RESOURCE_REQUIREMENTS['api.file-sync-batches']), false);
 assert.equal(capabilitySatisfies('1.16.0', requirements['api.attachment-content']), false);
 assert.equal(capabilitySatisfies('1.18.0', requirements['api.attachment-content']), true);
});


test('anonymous public social metadata is executable and registered in both manifests', () => {
	assert.equal(typeof routeModules['v1/social-previews'], 'function');
	assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features['api.social-previews'], '1.2.0');
	const manifest = thingtimeCapabilityManifest('https://thingtime.example');
	assert.equal(manifest.features['api.social-previews'].version, '1.2.0');
	assert.ok(manifest.operations.some((operation) => operation.path === '/api/v1/social-previews' && operation.feature === 'api.social-previews' && operation.methods.includes('GET')));
	for (const version of ['1.2.0', '1.2.1', '1.3.0']) assert.equal(capabilitySatisfies(version, '1.2.0'), true);
	for (const version of [undefined, '1.1.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.2.0'), false);
});


test('Builder provenance corrections negotiate every affected shared-content contract on both manifests', () => {
	const route = createApiCapabilitiesManifest().features;
	const wellKnown = thingtimeCapabilityManifest('https://builder-marker.test').features;
	for (const [feature, required, previous] of [
		['api.attachment-content', '1.20.1', '1.17.0'], ['api.things', '1.94.0', '1.49.0'],
		['api.actions-run', '1.57.0', '1.40.0'], ['api.things-fork', '1.11.4', '1.8.0'],
		['api.things-export', '1.21.0', '1.15.0']

	]) {
		assert.equal(route[feature], required);
		assert.equal(wellKnown[feature].version, required);
		assert.equal(capabilitySatisfies(required, required), true);
		assert.equal(capabilitySatisfies(previous, required), false);
		assert.equal(capabilitySatisfies('2.0.0', required), false);
	}
});

test('remote folder sync control is registered on both capability manifests', () => {
  assert.equal(createApiCapabilitiesManifest().features['api.devices-sync-control'], '1.6.0');
  assert.equal(thingtimeCapabilityManifest('https://thingtime.test').features['api.devices-sync-control'].version, '1.6.0');
  for (const version of [undefined, '1.0.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.1.0'), false);
  for (const version of ['1.1.0', '1.1.1', '1.2.0']) assert.equal(capabilitySatisfies(version, '1.1.0'), true);
  const history = REMOTE_SYNC_HISTORY_REQUIREMENTS['api.devices-sync-control'];
  for (const version of [undefined, '1.3.0', '2.0.0']) assert.equal(capabilitySatisfies(version, history), false);
  for (const version of ['1.4.0', '1.4.1', '1.5.0']) assert.equal(capabilitySatisfies(version, history), true);
  for (const version of [undefined, '1.5.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.6.0'), false);
  for (const version of ['1.6.0', '1.6.1']) assert.equal(capabilitySatisfies(version, '1.6.0'), true);
  assert.equal(typeof routeModules['v1/devices/sync-control'], 'function');
});

 test('preview retention routes and both manifests share explicit independent contracts', () => {
  const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://thingtime.test');
  for (const [route, feature, version] of [['admin/ci/preview-retention', 'admin-ci-preview-retention', '1.0.1'], ['integrations/ci/preview-retention', 'integration-ci-preview-retention', '1.0.0']]) {
    assert.equal(typeof routeModules[`v1/${route}`], 'function');
    assert.equal(legacy.features[`api.${feature}`], version);
    assert.equal(manifest.features[`api.${feature}`].version, version);
    assert.ok(manifest.operations.some(op => op.path === `/api/v1/${route}` && op.methods.includes('POST')));
    assert.equal(capabilitySatisfies('1.1.0', '1.0.0'), true);
    for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
  }

});


test('private MongoDB connection inventory is registered with matching independently versioned manifests', () => {
  assert.equal(typeof routeModules['v1/admin/mongodb/connections'], 'function');
  const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://mongo-inventory.example');
  assert.equal(legacy.features['api.admin-mongodb-connections'], '1.1.0');
  assert.equal(manifest.features['api.admin-mongodb-connections'].version, '1.1.0');
  assert.ok(manifest.operations.some(operation => operation.path === '/api/v1/admin/mongodb/connections' && operation.feature === 'api.admin-mongodb-connections' && operation.methods.includes('GET')));
  for (const version of ['1.1.0', '1.1.1', '1.2.0']) assert.equal(capabilitySatisfies(version, '1.1.0'), true);
  for (const version of [undefined, '1.0.0', '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.1.0'), false);
});


test('owner-private connections publish their breaking vault contract on both manifests and all active routes', () => {
  const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://connections.example');
  const versions = { connections: '2.3.0', 'connections-providers': '2.0.0', 'connections-unlink': '2.1.0',
    'connections-feed': '2.0.2', 'connections-filters': '2.0.0', 'connections-oauth-begin': '2.3.0',
    'connections-oauth-callback': '2.3.0', 'connections-named': '1.3.0', 'connections-diagnostics': '1.0.1' };
  for (const [id, version] of Object.entries(versions)) {
    const doc = apiEndpointDocs.find(doc => doc.id === id)!;
    assert.equal(legacy.features[`api.${id}`], version);
    assert.equal(manifest.features[`api.${id}`].version, version);
    assert.equal(doc.contractVersion, version);
    assert.equal(typeof routeModules[doc.endpoint.replace('/api/', '')], 'function');
    assert.ok(manifest.operations.some(op => op.feature === `api.${id}` && op.path === doc.endpoint));
  }
  for (const feature of ['api.connections-oauth-begin', 'api.connections-oauth-callback']) {
    assert.equal(capabilitySatisfies(manifest.features[feature].version, '2.3.0'), true);
    assert.equal(capabilitySatisfies('2.2.0', '2.3.0'), false);
  }
  assert.ok(manifest.operations.some(op => op.feature === 'api.connections-oauth-callback' && op.methods.includes('POST')));
  for (const version of ['2.0.0', '2.0.1', '2.1.0']) assert.equal(capabilitySatisfies(version, '2.0.0'), true);
  for (const version of [undefined, '1.0.0', '3.0.0']) assert.equal(capabilitySatisfies(version, '2.0.0'), false);
});

test('named connection clients require the additive management contracts', () => {
  assert.equal(capabilitySatisfies('2.0.0', '2.1.0'), false);
  assert.equal(capabilitySatisfies('2.1.0', '2.1.0'), true);
  assert.equal(capabilitySatisfies('2.2.0', '2.1.0'), true);
  assert.equal(capabilitySatisfies('3.0.0', '2.1.0'), false);
});


test('provider icons negotiate their own public route without changing OAuth contracts', () => {
  const legacy = createApiCapabilitiesManifest(Object.keys(routeModules));
  const manifest = thingtimeCapabilityManifest('https://connections.example');
  assert.equal(typeof routeModules['v1/connections/provider-icon'], 'function');
  assert.equal(isGatewayDataPath(CONNECTION_ICON_PATH), false);
  assert.equal(isGatewayDataPath('/api/v1/connections'), true);
  assert.equal(legacy.features[CONNECTION_ICON_FEATURE], CONNECTION_ICON_VERSION);
  assert.equal(manifest.features[CONNECTION_ICON_FEATURE].version, CONNECTION_ICON_VERSION);
  assert.ok(manifest.operations.some(operation => operation.feature === CONNECTION_ICON_FEATURE && operation.path === CONNECTION_ICON_PATH && operation.methods.includes('GET')));
  assert.equal(capabilitySatisfies('1.1.0', CONNECTION_ICON_VERSION), true);
  assert.equal(capabilitySatisfies(undefined, CONNECTION_ICON_VERSION), false);
  assert.equal(capabilitySatisfies('2.0.0', CONNECTION_ICON_VERSION), false);
});


test('incoming share message contracts advertise uncapped content consistently', () => {
 const required = { 'api.chats-messages': '1.11.0', 'api.chats-messages-edit': '1.4.0' };
 const route = createApiCapabilitiesManifest(Object.keys(routeModules));
 const runtime = thingtimeCapabilityManifest('https://incoming-share.test');
 for (const [feature, version] of Object.entries(required)) {
  assert.equal(route.features[feature], version);
  assert.equal(runtime.features[feature].version, version);
  assert.equal(capabilitySatisfies(version, version), true);
  assert.equal(capabilitySatisfies('1.0.0', version), false);
  assert.equal(capabilitySatisfies('2.0.0', version), false);
  assert.equal(capabilitySatisfies(undefined, version), false);
 }
});

test('private backup control permission patches negotiate both manifests without breaking older compatible clients', () => {
 const docs=createApiCapabilitiesManifest().features, runtime=thingtimeCapabilityManifest('https://backup-control.test').features;
 for(const [feature,current,prior] of [['api.things','1.94.0','1.52.0'],['api.things-export','1.21.0','1.16.0'],['api.things-bulk','1.13.1','1.7.1']]){

  assert.equal(docs[feature],current);assert.equal(runtime[feature].version,current);
  assert.equal(capabilitySatisfies(current,prior),true);
  assert.equal(capabilitySatisfies(prior,current),false);
  assert.equal(capabilitySatisfies('2.0.0',current),false);
 }
});

test('owner library archive negotiates every changed route in both manifests', () => {
  const docs = createApiCapabilitiesManifest(), runtime = thingtimeCapabilityManifest('https://archive.test');
  for (const [feature, minimum, prior] of [
    ['api.things', '1.59.0', '1.58.0'], ['api.things-search', '1.5.0', '1.4.0'], ['api.things-bulk', '1.13.1', '1.7.2']
  ]) {
    const current = feature === 'api.things' ? '1.94.0' : feature === 'api.things-search' ? '1.9.1' : minimum;

    assert.equal(docs.features[feature], current);
    assert.equal(runtime.features[feature].version, current);
    assert.equal(capabilitySatisfies(prior, minimum), false);
    assert.equal(capabilitySatisfies(undefined, minimum), false);
    assert.equal(capabilitySatisfies('2.0.0', minimum), false);
    assert.equal(capabilitySatisfies(current, minimum), true);
  }
});

test('expanded authoring requires a Things contract newer than the source-input reference release', () => {
  const docs = createApiCapabilitiesManifest(), runtime = thingtimeCapabilityManifest('https://authoring.test');
  const previous = SOURCE_INPUT_REFERENCE_REQUIREMENTS;
  for (const [feature, minimum] of Object.entries(EXPANDED_WEBPAGE_AUTHORING_REQUIREMENTS)) {
    assert.equal(capabilitySatisfies(docs.features[feature], minimum), true);
    assert.equal(capabilitySatisfies(runtime.features[feature].version, minimum), true);
    assert.equal(capabilitySatisfies(previous[feature as keyof typeof previous], minimum), false);
    assert.equal(capabilitySatisfies('2.0.0', minimum), false);
  }
});

test('Console API-key mode is independently negotiated on both origin manifests', () => {
 const required = { 'api.lopu-vault': '1.3.0', 'api.ai-models': '1.10.0', 'api.lopu-chats-reply': '1.23.2', 'api.lopu-voice-reply': '1.6.0', 'api.ai-complete': '1.3.0' };
 const legacy = { 'api.lopu-vault': '1.2.0', 'api.ai-models': '1.8.0', 'api.lopu-chats-reply': '1.22.0', 'api.lopu-voice-reply': '1.4.0', 'api.ai-complete': '1.2.0' };
 for (const [feature, minimum] of Object.entries(required)) {
  for (const version of [createApiCapabilitiesManifest().features[feature], thingtimeCapabilityManifest('https://thingtime.test').features[feature].version]) assert.equal(capabilitySatisfies(version, minimum), true);
  assert.equal(capabilitySatisfies(legacy[feature], minimum), false);
  assert.equal(capabilitySatisfies('2.0.0', minimum), false);
  assert.equal(capabilitySatisfies(undefined, minimum), false);
 }
});


test('Google service clients require the additive named-action and consent contracts', () => {
  const manifest = thingtimeCapabilityManifest('https://connections.example');
  for (const [feature, version, previous] of [
    ['api.connections', '2.3.0', '2.2.0'],
    ['api.connections-named', '1.1.0', '1.0.0'],
    ['api.connections-named', '1.2.0', '1.1.0'],
    ['api.connections-named', '1.3.0', '1.2.0'],
    ['api.connections-oauth-begin', '2.2.0', '2.1.0'],
    ['api.connections-oauth-callback', '2.2.0', '2.1.0']
  ]) {
    assert.equal(capabilitySatisfies(manifest.features[feature].version, version), true);
    assert.equal(capabilitySatisfies(previous, version), false);
    assert.equal(capabilitySatisfies('3.0.0', version), false);
    assert.equal(capabilitySatisfies(undefined, version), false);
  }
});

test('global Thing archive actions negotiate metadata discovery and placement together', () => {
  const docs = createApiCapabilitiesManifest(), runtime = thingtimeCapabilityManifest('https://archive.test');
  for (const [feature, version] of [['api.things-actions', '1.1.0'], ['api.things', '1.94.0'], ['api.things-search', '1.9.1'], ['api.things-bulk', '1.13.1']]) {

    assert.equal(docs.features[feature], version); assert.equal(runtime.features[feature].version, version);
    assert.equal(capabilitySatisfies(version, version), true);
  }
  const operation = runtime.operations.find(item => item.path === '/api/v1/things/actions');
  assert.ok(operation?.methods.includes('GET')); assert.ok(operation?.methods.includes('POST'));
  assert.equal(typeof routeModules['v1/things/actions'], 'function');
  for (const old of [undefined, '1.0.0', '2.0.0']) assert.equal(capabilitySatisfies(old, '1.1.0'), false);
});


test('Archive extended reads reject the deployed Component-only 1.62 contract', () => {
  assert.deepEqual(LIBRARY_ARCHIVE_READ_REQUIREMENTS, { 'api.things': '1.63.0' });
  const current = createApiCapabilitiesManifest().features['api.things'];
  const runtime = thingtimeCapabilityManifest('https://archive.test').features['api.things'].version;
  for (const version of [current, runtime]) assert.equal(capabilitySatisfies(version, LIBRARY_ARCHIVE_READ_REQUIREMENTS['api.things']), true);
  for (const version of [undefined, '1.62.0', '1.62.99', '2.0.0']) assert.equal(capabilitySatisfies(version, LIBRARY_ARCHIVE_READ_REQUIREMENTS['api.things']), false);
});


test('private device diagnostics cover both generated manifests and executable routes', () => {
  const source = createApiCapabilitiesManifest(Object.keys(routeModules));
  const runtime = thingtimeCapabilityManifest('https://diagnostics.test');
  for (const [feature, path, methods] of [
    ['api.devices-diagnostics', '/api/v1/devices/diagnostics', ['GET', 'POST']],
    ['api.devices-node-diagnostics', '/api/v1/devices/node/diagnostics', ['POST']]
  ] as const) {
    assert.equal(source.features[feature], '1.0.0');
    assert.equal(runtime.features[feature].version, '1.0.0');
    assert.deepEqual(runtime.operations.find(operation => operation.path === path)?.methods, methods);
    assert.ok(routeModules[path.slice('/api/'.length)]);
  }
});

test('account and subspace collection clients negotiate uncapped semantics on both manifests', () => {
  const source = createApiCapabilitiesManifest();
  const runtime = thingtimeCapabilityManifest('https://collections.test');
  for (const [feature, minimum] of [...Object.entries(ACCOUNT_COLLECTION_REQUIREMENTS), ...Object.values(SUBSPACE_COLLECTION_REQUIREMENTS).map(({feature, minimum}) => [feature, minimum])]) {
    assert.equal(capabilitySatisfies(source.features[feature], minimum), true);
    assert.equal(runtime.features[feature]?.version, source.features[feature]);
    for (const incompatible of [undefined, '1.0.0', '2.0.0']) {
      assert.equal(capabilitySatisfies(incompatible, minimum), false);
    }
    const [major, minor] = minimum.split('.').map(Number);
    assert.equal(capabilitySatisfies(`${major}.${minor}.1`, minimum), true);
  }
});

test('private path pins register both manifests and reject missing or incompatible client capabilities', () => {
  const feature = 'api.things-pins', minimum = THING_BROWSER_PIN_REQUIREMENTS['api.things-pins'];
  const runtime = thingtimeCapabilityManifest('https://pins.test');
  assert.equal(typeof routeModules['v1/things/pins'], 'function');
  assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features[feature], minimum);
  assert.equal(runtime.features[feature].version, minimum);
  assert.deepEqual(runtime.operations.find(operation => operation.path === '/api/v1/things/pins'), { feature, path: '/api/v1/things/pins', methods: ['GET', 'POST'] });
  for (const version of [undefined, '0.9.9', '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
  for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert.equal(capabilitySatisfies(version, minimum), true);
});


test('post view stats: the author viewer list and view-reporting preference negotiate both manifests', () => {
  const source = createApiCapabilitiesManifest(Object.keys(routeModules));
  const runtime = thingtimeCapabilityManifest('https://views.test');
  assert.equal(typeof routeModules['v1/things/views'], 'function');
  for (const [feature, minimum] of Object.entries(VIEW_STATS_REQUIREMENTS)) {
    assert.equal(source.features[feature], feature === 'api.users-profile' ? '1.4.1' : minimum);
    assert.equal(runtime.features[feature]?.version, feature === 'api.users-profile' ? '1.4.1' : minimum);
    for (const version of [undefined, '1.0.0', '2.0.0']) assert.equal(capabilitySatisfies(version, minimum), false);
    assert.equal(capabilitySatisfies(minimum.replace(/\.0$/, '.1'), minimum), true);
  }
  assert.deepEqual(runtime.operations.find((operation) => operation.path === '/api/v1/things/views'), {
    feature: 'api.things-views',
    path: '/api/v1/things/views',
    methods: ['GET', 'POST']
  });
  // the owner-only projection advertises the private preference
  assert.equal(source.features['api.auth-me'], '1.5.0');
});

test('health protection diagnostics use compatible corrective versions on both manifests', () => {
  const docs = createApiCapabilitiesManifest(Object.keys(routeModules));
  const runtime = thingtimeCapabilityManifest('https://health.test');
  for (const [feature, version] of Object.entries({ 'api.health-frontend': '1.0.2', 'api.health-mongodb': '1.0.4', 'api.health-nitro': '1.5.0', 'api.health-vercel': '1.0.2' })) {
    assert.equal(docs.features[feature], version);
    assert.equal(runtime.features[feature].version, version);

  }
});


test('private platform reporting registers scheduled lifecycle and chosen Character contracts', () => {
  const source = createApiCapabilitiesManifest(Object.keys(routeModules));
  const runtime = thingtimeCapabilityManifest('https://reporting.example');
  const versions = {
    'api.admin-job-schedules': '1.0.0', 'api.admin-platform-reporting': '1.0.0', 'api.auth-characters': '1.4.0',
    'api.auth-invites-expire': '1.2.0', 'api.lopu-recordings-run': '1.9.0',
    'api.attachment-cleanup': '1.5.0', 'api.moderation-sweep': '1.3.0',
    'api.peers-sync': '1.2.0', 'api.notifications-email-weekly-summary': '1.2.0',
    'api.ai-models-sync': '1.4.0', 'api.backup-dispatch': '1.2.1',
    'api.devices-observations-cleanup': '1.2.0', 'api.groups': '1.4.0'
  };
  for (const [feature, version] of Object.entries(versions)) {
    assert.equal(source.features[feature], version, feature);
    assert.equal(runtime.features[feature]?.version, version, feature);
  }
  assert.equal(typeof routeModules['v1/admin/platform-reporting'], 'function');
  assert.deepEqual(runtime.operations.find(operation => operation.path === '/api/v1/admin/platform-reporting'), {
    feature: 'api.admin-platform-reporting', path: '/api/v1/admin/platform-reporting', methods: ['GET', 'POST']
  });
  for (const version of ['1.0.0', '1.0.1', '1.1.0']) assert(capabilitySatisfies(version, '1.0.0'));
  for (const version of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(version, '1.0.0'), false);
  assert.equal(capabilitySatisfies('1.2.0', '1.3.0'), false);
  assert.equal(capabilitySatisfies('1.3.0', '1.3.0'), true);
});


test('post media styling negotiates the create, edit and comment routes', () => {
	const source = createApiCapabilitiesManifest();
	const runtime = thingtimeCapabilityManifest('https://media.test');
	for (const [feature, required] of Object.entries(POST_MEDIA_STYLE_REQUIREMENTS)) {
		assert.equal(source.features[feature], runtime.features[feature].version);
		assert.equal(capabilitySatisfies(runtime.features[feature].version, required), true);
		for (const old of [undefined, '1.14.0', '2.0.0']) assert.equal(capabilitySatisfies(old, required), false);
	}
});

test('every Builder authoring endpoint carries the fast-pages guidance', () => {
  for (const id of ['things', 'things-update', 'webpages-resolve', 'components-browse', 'actions-run', 'webpages-demos', 'webpages-suites-install', 'builder-workspaces']) {
    const doc = apiEndpointDocs.find((entry) => entry.id === id);
    assert.ok(doc, id);
    assert.ok(doc.notes?.includes(BUILDER_FAST_PAGES_NOTE), `${id} links the fast-pages guidance`);
  }
  for (const phrase of ['{query.key}', 'retainOnInputChange', 'where/search/sort', 'docs/builder-performance.md']) assert.ok(BUILDER_FAST_PAGES_NOTE.includes(phrase), phrase);
  assert.ok(renderApiDocsMarkdown().includes(`**Building Builder pages:** ${BUILDER_FAST_PAGES_NOTE}`));
  assert.ok(renderApiDocsMarkdown().includes(`**Builder pitfalls & best practices:** ${BUILDER_PITFALLS_NOTE}`));
  assert.ok(builderGuideSections.some((section) => section.id === 'fast-pages'), '/docs/builder/fast-pages exists');
});

test('event-driven due work publishes its run contract and the legacy run route delegates to it', () => {
  const source = createApiCapabilitiesManifest(Object.keys(routeModules));
  const runtime = thingtimeCapabilityManifest('https://due-work.example');
  for (const [feature, version] of Object.entries({ 'api.automation-due-work': '1.1.0', 'api.lopu-recordings-run': '1.9.0', 'api.health-nitro': '1.5.0' })) {
    assert.equal(source.features[feature], version, feature);
    assert.equal(runtime.features[feature]?.version, version, feature);
  }
  assert.ok(Object.keys(routeModules).includes('v1/automation/due-work'), 'registered in the Nitro import map');
  const operation = runtime.operations.find((row: { feature: string }) => row.feature === 'api.automation-due-work');
  assert.ok(operation, 'runtime operation');
  assert.deepEqual([...operation.methods].sort(), ['GET', 'POST']);
});

test('device deletion negotiates the additive disconnect contract on both manifests', () => {
  const feature = 'api.devices-disconnect';
  const minimum = '1.1.0';
  assert.equal(createApiCapabilitiesManifest(Object.keys(routeModules)).features[feature], minimum);
  assert.equal(thingtimeCapabilityManifest('https://device-delete.test').features[feature].version, minimum);
  const client = readFileSync(new URL('../hooks/useApi.tsx', import.meta.url), 'utf8');
  assert.match(client, /requireThingtimeCapability\('api\.devices-disconnect', '1\.1\.0'/);
});

test('user badges publish one contract for reads, assignment and visibility', () => {
  const feature = 'api.user-badges';
  const source = createApiCapabilitiesManifest(Object.keys(routeModules));
  const runtime = thingtimeCapabilityManifest('https://badges.test');
  assert.ok(Object.keys(routeModules).includes('v1/users/badges'), 'registered in the Nitro import map');
  assert.equal(source.features[feature], '1.1.0');
  assert.equal(runtime.features[feature].version, '1.1.0');
  for (const minimum of ['1.0.0', '1.1.0']) assert.equal(capabilitySatisfies(runtime.features[feature].version, minimum), true);
  assert.equal(capabilitySatisfies('1.0.0', '1.1.0'), false, 'an older server has no candidate list');
  for (const old of [undefined, '0.9.0', '2.0.0']) assert.equal(capabilitySatisfies(old, '1.0.0'), false);
  const operation = runtime.operations.find((row: { feature: string }) => row.feature === feature);
  assert.equal(operation?.path, '/api/v1/users/badges');
  assert.deepEqual([...operation!.methods].sort(), ['GET', 'POST']);
});

test('api.things 1.93.0 names the batched read, and an older server is refused it', () => {
  const minimum = THING_QUERIES_REQUIREMENTS['api.things'];
  for (const version of [createApiCapabilitiesManifest().features['api.things'], thingtimeCapabilityManifest('https://thingtime.test').features['api.things'].version])
    assert.equal(capabilitySatisfies(version, minimum), true);
  for (const version of ['1.91.0', '1.92.0', '2.0.0', undefined]) assert.equal(capabilitySatisfies(version as string, minimum), false);
});
