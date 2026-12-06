import assert from 'node:assert/strict';
import { test } from 'node:test';
import { googleServiceAccess } from '../../../connections/googleServiceActions';
import { namedOperationsFor, parseNamedConnectionInput } from '../../../connections/namedAccess';
import { googleServiceRequest, redactServiceResult } from './googleServiceRequests';
const requestId = '00000000-0000-4000-8000-000000000001';
test('operations require their exact provider and explicit permission', () => {
  for (const [operation, spec] of Object.entries(googleServiceAccess)) {
    const input = { requestId, name: 'Selected service', allowedOperations: [operation], requestedScopes: [spec.scope] };
    assert.ok(parseNamedConnectionInput(spec.provider, input));
    assert.equal(parseNamedConnectionInput('google', input), null);
    assert.equal(parseNamedConnectionInput(spec.provider, { ...input, requestedScopes: [] }), null);
    assert.ok(namedOperationsFor(spec.provider).includes(operation as keyof typeof googleServiceAccess));
  }
});
test('fixed endpoints reject paths, URLs, untyped inputs and resource pagination', () => {
  for (const id of ['https://example.test/', '../secrets', 'abc/def', 'abc?alt=media', '', '\n'])
    assert.equal(googleServiceRequest('docs.get-document', { resourceId: id }).ok, false);
  assert.equal(googleServiceRequest('sheets.get-spreadsheet', { resourceId: 5 }).ok, false);
  assert.equal(googleServiceRequest('docs.get-document', { resourceId: 'doc_123-ABC', pageToken: 'cursor' }).ok, false);
  assert.equal(googleServiceRequest('drive.list-files', { resourceId: 'doc' }).ok, false);
  assert.equal(googleServiceRequest('drive.list-files', { pageToken: {} }).ok, false);
  const doc = googleServiceRequest('docs.get-document', { resourceId: 'doc_123-ABC' });
  assert.ok(doc.ok); assert.equal(new URL(doc.url).origin, 'https://docs.googleapis.com');
});
test('opaque multi-page tokens retain exact query encoding without product length limits', () => {
  const token = '  +/&?#=opaque'.repeat(800);
  for (const operation of ['drive.list-files', 'gmail.list-messages', 'calendar.list-calendars', 'contacts.list-contacts'] as const) {
    const request = googleServiceRequest(operation, { pageToken: token });
    assert.ok(request.ok); assert.equal(new URL(request.url).searchParams.get('pageToken'), token);
  }
});
test('complete data retains long values, count, types and cursors while removing credentials', () => {
  const secret = 'synthetic.secret+$[value]';
  const data = { files: Array.from({ length: 550 }, (_, id) => ({ id, description: 'x'.repeat(9000), enabled: true })),
    nextPageToken: 'opaque/+'.repeat(1500), password: 'user-authored-field', token: 'ordinary-user-data', secret: 'ordinary-user-data', nested: { access_token: 'hidden', [secret]: `contains ${secret}`, unrelated: false }, nullable: null };
  const result = redactServiceResult(data, [secret]);
  assert.deepEqual(result.files, data.files); assert.equal(result.nextPageToken, data.nextPageToken);
  assert.equal(result.password, data.password); assert.equal(result.token, data.token); assert.equal(result.secret, data.secret); assert.equal(result.nested.access_token, '[redacted]');
  assert.equal(result.nested['[redacted]'], 'contains [redacted]'); assert.equal(result.nested.unrelated, false); assert.equal(result.nullable, null);
  assert.ok(!JSON.stringify(result).includes(secret));
});
test('YouTube named grants request only the selected YouTube scopes and use fixed read-only endpoints', async () => {
  const { namedAuthorizeScopes, namedProviderPermissions } = await import('../../../connections/namedAccess');
  const readonly = 'https://www.googleapis.com/auth/youtube.readonly';
  const upload = 'https://www.googleapis.com/auth/youtube.upload';
  assert.ok(namedProviderPermissions('youtube-account').some(permission => permission.scope === upload));
  assert.deepEqual(namedOperationsFor('youtube-account'), ['account.identity', 'youtube.my-channel', 'youtube.list-subscriptions', 'youtube.list-playlists']);
  // A grant with different permissions is a separate, valid selection.
  const uploadOnly = parseNamedConnectionInput('youtube-account', { requestId, name: 'Uploads', allowedOperations: ['account.identity'], requestedScopes: [upload] });
  assert.deepEqual(uploadOnly?.requestedScopes, [upload]);
  assert.deepEqual(namedAuthorizeScopes('youtube-account', uploadOnly!.requestedScopes!), ['openid', upload]);
  // A Google-family service card still needs an explicit permission.
  assert.equal(parseNamedConnectionInput('youtube-account', { requestId, name: 'Nothing', allowedOperations: ['account.identity'], requestedScopes: [] }), null);
  assert.equal(parseNamedConnectionInput('youtube-account', { requestId, name: 'Bad', allowedOperations: ['account.identity'], requestedScopes: ['https://www.googleapis.com/auth/drive'] }), null);
  for (const operation of ['youtube.my-channel', 'youtube.list-subscriptions', 'youtube.list-playlists'] as const) {
    const request = googleServiceRequest(operation, {});
    assert.ok(request.ok);
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.equal(url.searchParams.get('mine'), 'true');
    assert.equal(googleServiceAccess[operation].scope, readonly);
    assert.equal(googleServiceRequest(operation, { resourceId: 'UCabc' }).ok, false);
  }
  assert.equal(googleServiceRequest('youtube.my-channel', { pageToken: 'cursor' }).ok, false);
  const next = googleServiceRequest('youtube.list-playlists', { pageToken: 'opaque+/=' });
  assert.ok(next.ok); assert.equal(new URL(next.url).searchParams.get('pageToken'), 'opaque+/=');
});
test('Gemini API named grants use the shared Google client, chosen Gemini scopes and one fixed read-only listing', async () => {
  const { namedAuthorizeScopes, namedProviderPermissions, namedGoogleProvider, namedOperationMinimumVersion } = await import('../../../connections/namedAccess');
  const { serviceGroupFor } = await import('../../../connections/catalog');
  const { connectionProviderById } = await import('./providers');
  const retriever = 'https://www.googleapis.com/auth/generative-language.retriever';
  const cloud = 'https://www.googleapis.com/auth/cloud-platform';
  const provider = connectionProviderById('gemini-account')!;
  assert.equal(provider.oauth?.clientIdEnv, 'GOOGLE_CLIENT_ID', 'Gemini reuses the shared Google app registration');
  assert.equal(provider.accountOnly, true);
  assert.equal(serviceGroupFor(provider).id, 'google');
  assert.ok(namedGoogleProvider('gemini-account'));
  assert.deepEqual(namedProviderPermissions('gemini-account').map(permission => permission.scope), [retriever, cloud]);
  assert.deepEqual(namedOperationsFor('gemini-account'), ['account.identity', 'gemini.list-models']);
  // Separate grants for the same account can choose different scopes.
  const reader = parseNamedConnectionInput('gemini-account', { requestId, name: 'Model reader', allowedOperations: ['account.identity', 'gemini.list-models'] });
  assert.deepEqual(reader?.requestedScopes, [retriever]);
  assert.deepEqual(namedAuthorizeScopes('gemini-account', reader!.requestedScopes!), ['openid', retriever]);
  const broad = parseNamedConnectionInput('gemini-account', { requestId, name: 'Cloud', allowedOperations: ['account.identity'], requestedScopes: [cloud] });
  assert.deepEqual(namedAuthorizeScopes('gemini-account', broad!.requestedScopes!), ['openid', cloud]);
  // An operation needs its exact scope; Google service cards need a permission; no foreign scopes.
  assert.equal(parseNamedConnectionInput('gemini-account', { requestId, name: 'Bad', allowedOperations: ['gemini.list-models'], requestedScopes: [cloud] }), null);
  assert.equal(parseNamedConnectionInput('gemini-account', { requestId, name: 'Nothing', allowedOperations: ['account.identity'], requestedScopes: [] }), null);
  assert.equal(parseNamedConnectionInput('gemini-account', { requestId, name: 'Drive', allowedOperations: ['account.identity'], requestedScopes: ['https://www.googleapis.com/auth/drive'] }), null);
  assert.equal(parseNamedConnectionInput('gemini-account', { requestId, name: 'YouTube', allowedOperations: ['youtube.my-channel'] }), null);
  // The default sign-in requests identity plus the narrow Gemini scope only.
  const authorize = new URL(provider.oauth!.buildAuthorizeUrl({ clientId: 'synthetic-client', redirectUri: 'https://thingtime.test/api/v1/connections/oauth/callback', state: 'state', codeChallenge: 'challenge' }));
  assert.equal(authorize.origin, 'https://accounts.google.com');
  assert.deepEqual(authorize.searchParams.get('scope')!.split(' '), ['openid', 'profile', 'email', retriever]);
  const request = googleServiceRequest('gemini.list-models', {});
  assert.ok(request.ok);
  const url = new URL(request.url);
  assert.equal(url.origin + url.pathname, 'https://generativelanguage.googleapis.com/v1beta/models');
  assert.equal(googleServiceAccess['gemini.list-models'].scope, retriever);
  assert.equal(googleServiceRequest('gemini.list-models', { resourceId: 'gemini-pro' }).ok, false);
  const next = googleServiceRequest('gemini.list-models', { pageToken: 'opaque+/=' });
  assert.ok(next.ok); assert.equal(new URL(next.url).searchParams.get('pageToken'), 'opaque+/=');
  // Clients negotiate the version that introduced each operation.
  assert.equal(namedOperationMinimumVersion('gemini.list-models'), '1.3.0');
  assert.equal(namedOperationMinimumVersion('youtube.my-channel'), '1.2.0');
  assert.equal(namedOperationMinimumVersion('drive.list-files'), '1.1.0');
  assert.equal(namedOperationMinimumVersion('account.identity'), '1.1.0');
});
