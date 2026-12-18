import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { confirmedChatGPTScopes, verifyChatGPTIdentity, chatgptIdentityProvider } from './chatgptIdentity';
import { connectionProviderById } from './providers';
import { namedAuthorizeScopes, namedOperationsFor, parseNamedConnectionInput } from '../../../connections/namedAccess';

const requestId = '00000000-0000-4000-8000-000000000002';

test('ChatGPT identity verifies signatures, issuer, audience, nonce and expiry before trusting a subject', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'fixture' }] });
  const mint = (claims = {}) =>
    new SignJWT({ nonce: 'attempt', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
      .setIssuer('https://auth.openai.com')
      .setAudience('oaiapp_test')
      .setSubject('account-one')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  const token = await mint();
  assert.equal((await verifyChatGPTIdentity(token, 'oaiapp_test', 'attempt', keys)).sub, 'account-one');
  await assert.rejects(verifyChatGPTIdentity(token, 'oaiapp_other', 'attempt', keys));
  await assert.rejects(verifyChatGPTIdentity(token, 'oaiapp_test', 'other-attempt', keys));
  await assert.rejects(verifyChatGPTIdentity(token.slice(0, -8) + 'AAAAAAAA', 'oaiapp_test', 'attempt', keys));
  const expired = await new SignJWT({ nonce: 'attempt' })
    .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
    .setIssuer('https://auth.openai.com')
    .setAudience('oaiapp_test')
    .setSubject('account-one')
    .setIssuedAt(1)
    .setExpirationTime(2)
    .sign(privateKey);
  await assert.rejects(verifyChatGPTIdentity(expired, 'oaiapp_test', 'attempt', keys));
  const wrongIssuer = await new SignJWT({ nonce: 'attempt' })
    .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
    .setIssuer('https://example.test')
    .setAudience('oaiapp_test')
    .setSubject('account-one')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
  await assert.rejects(verifyChatGPTIdentity(wrongIssuer, 'oaiapp_test', 'attempt', keys));
});

test('ChatGPT hosted authorization requests only identity scopes with PKCE and a nonce', () => {
  const build = (requestedScopes?: string[]) => new URL(chatgptIdentityProvider.oauth!.buildAuthorizeUrl({
    clientId: 'oaiapp_test', redirectUri: 'https://example.test/callback', state: 'state', nonce: 'nonce', codeChallenge: 'challenge', requestedScopes
  }));
  const url = build();
  assert.equal(url.origin, 'https://auth.openai.com');
  assert.equal(url.pathname, '/api/accounts/authorize');
  assert.equal(url.searchParams.get('scope'), 'openid profile email');
  assert.equal(url.searchParams.get('nonce'), 'nonce');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.has('client_secret'), false);
  // Named grants request exactly the selected identity claims, never plan or API scopes.
  assert.equal(build(['openid', 'email']).searchParams.get('scope'), 'openid email');
  assert.equal(build(['openid']).searchParams.get('scope'), 'openid');
  assert.equal(build(['openid', 'chatgpt.tokens.use.direct', 'profile']).searchParams.get('scope'), 'openid profile');
});

test('ChatGPT confirmed scopes come from the provider response or verified claims, never from the request', () => {
  assert.deepEqual(confirmedChatGPTScopes('openid email', { sub: 'a', name: 'Ada' }), ['openid', 'email']);
  assert.deepEqual(confirmedChatGPTScopes(undefined, { sub: 'a' }), ['openid']);
  assert.deepEqual(confirmedChatGPTScopes(undefined, { sub: 'a', name: 'Ada', email: 'ada@example.test' }), ['openid', 'profile', 'email']);
  assert.deepEqual(confirmedChatGPTScopes(undefined, { sub: 'a', email: '' }), ['openid']);
});

test('ChatGPT is a registered account-only provider with independent named identity grants', () => {
  const provider = connectionProviderById('chatgpt');
  assert.equal(provider, chatgptIdentityProvider);
  assert.equal(provider?.accountOnly, true);
  assert.equal(provider?.oauth?.clientIdEnv, 'CHATGPT_OAUTH_CLIENT_ID');
  assert.deepEqual(namedOperationsFor('chatgpt'), ['account.identity']);
  const intent = parseNamedConnectionInput('chatgpt', { requestId, name: 'Work ChatGPT', allowedOperations: ['account.identity'], requestedScopes: ['email'] });
  assert.deepEqual(intent?.requestedScopes, ['email']);
  assert.deepEqual(namedAuthorizeScopes('chatgpt', intent!.requestedScopes!), ['openid', 'email']);
  // Identity-only selections stay valid; unknown or plan scopes are refused.
  assert.ok(parseNamedConnectionInput('chatgpt', { requestId, name: 'Identity only', allowedOperations: ['account.identity'], requestedScopes: [] }));
  assert.equal(parseNamedConnectionInput('chatgpt', { requestId, name: 'Plan', allowedOperations: ['account.identity'], requestedScopes: ['chatgpt.tokens.use.direct'] }), null);
  assert.equal(parseNamedConnectionInput('chatgpt', { requestId, name: 'Drive', allowedOperations: ['drive.list-files'] }), null);
});
