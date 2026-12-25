import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CHATGPT_MCP_PATH,
  CHATGPT_MCP_METHOD_FEATURES,
  CHATGPT_MCP_TOOL_FEATURES,
  CHATGPT_PLUGIN_FEATURES,
  CHATGPT_PLUGIN_ROUTES,
  applyUpstreamQuery,
  isMcpResourceForOrigin,
  normalizeThingtimeEndpoint,
  normalizeDynamicClientRedirectUri,
  normalizeOAuthClientName,
  mcpConnectionTokenName,
  oauthClientIdentity,
  normalizeRegisteredClientRedirectUri,
  parseChatGptAuthorizationRequest,
  parseCredentialBundle,
  pluginDiscovery,
  renderConnectionPage,
  renderOAuthFinishedScript,
  renderScopedConnectionPage
} from './pluginCore';

const validPkceChallenge = 'A'.repeat(43);
const validState = 'state-which-is-long-enough-to-be-safe';

test('the scoped consent page separates requested access from optional Things and never includes a token field', () => {
  const page = renderScopedConnectionPage('signed-proof', [
    { id: 'things', title: 'Full Things access', description: 'Read and write Things', emoji: '' },
    { id: 'things.read', title: 'Read', description: 'Read Things', emoji: '' },
    { id: 'agents.report', title: 'Private agent reporting', description: 'Report through the private workspace', emoji: '' }
  ], ['agents.report'], { label: 'Claude desktop', verified: true });
  assert.match(page, /Requested permissions[\s\S]*Private agent reporting[\s\S]*Optional access rules/);
  assert.match(page, /Connecting <strong>Claude desktop<\/strong> to Thingtime/);
  // The replacement connection keeps full Things access unless the person
  // unticks it, and the rules are open so that choice is visible.
  assert.match(page, /<details id="advanced" open>/);
  assert.match(page, /name="scope" type="checkbox" data-scope value="things" checked>/);
  assert.match(page, /<label class="scope" data-covered><input name="scope" type="checkbox" data-scope value="things.read" checked disabled>/);
  assert.doesNotMatch(page, /type="password"|name="token"/);
  assert.match(page, /id="connect" type="submit" value="complete" disabled/);
});

test('the main connection page opens its settings with full access and agent reporting ticked', () => {
  const page = renderConnectionPage('signed-request-token', ['https://thingtime.example'], 'https://thingtime.example', [
    { id: 'agents.report', title: 'Private agent reporting', description: 'Report tasks.', emoji: '📋' },
    { id: 'agents.publish', title: 'Publish agent posts and files', description: 'Publish.', emoji: '📎' },
    { id: 'things', title: 'Full things access', description: 'Everything below.', emoji: '🗝️' },
    { id: 'things.read', title: 'Read & scan', description: 'Read.', emoji: '🔍' },
    { id: 'things.delete', title: 'Delete', description: 'Delete.', emoji: '🗑️' }
  ], { label: 'Claude Code', verified: true });
  assert.match(page, /<details id="advanced" open><summary>Advanced connection settings/);
  assert.match(page, /data-scope value="agents.report" checked>/);
  assert.match(page, /data-scope value="agents.publish">/, 'publishing starts unticked');
  assert.match(page, /data-scope value="things" checked>/);
  // Capabilities full access already grants are shown ticked and locked; the
  // disabled inputs are skipped when the token's scopes are collected.
  assert.match(page, /data-covered><input type="checkbox" data-scope value="things.read" checked disabled>/);
  assert.match(page, /data-covered><input type="checkbox" data-scope value="things.delete" checked disabled>/);
  assert.match(page, /\[data-scope\]:checked:not\(:disabled\)/);
  assert.match(page, /including private agent reporting, is selected by default/);
  assert.match(page, /Connecting <strong>Claude Code<\/strong> to Thingtime/);
  // Connect regenerates the token when the ticked rules changed after it was made.
  assert.match(page, /await prepare\(\{replaceTokenId:primary\.dataset\.generatedTokenId\}\)/);
  assert.doesNotMatch(page, /hidden until you open Advanced settings/);

  const unverified = renderConnectionPage('signed-request-token', ['https://thingtime.example'], 'https://thingtime.example', [], { label: 'ChatGPT', verified: false });
  assert.doesNotMatch(unverified, /Connecting <strong>/);
});

// Runs the shared ending the way a page does, with just enough of a page to
// see what it changes.
const runFinish = (client: Parameters<typeof renderOAuthFinishedScript>[0], redirectUri: string, cancelled = false) => {
  const page = { heading: '', status: '', finished: false, link: null as null | { id?: string; href?: string; textContent?: string } };
  const main = { dataset: new Proxy({}, { set: (_target, key) => { if (key === 'finished') page.finished = true; return true; } }), querySelector: () => ({ set textContent(value: string) { page.heading = value; } }) };
  const document = { querySelector: () => main, createElement: () => ({}) };
  const status = { after: (link: typeof page.link) => { page.link = link; } };
  const setStatus = (message: string) => { page.status = message; };
  new Function('document', 'status', 'setStatus', 'redirectUri', 'cancelled', `${renderOAuthFinishedScript(client)}finish(redirectUri,cancelled)`)(document, status, setStatus, redirectUri, cancelled);
  return page;
};

test('both sign-in pages end in a finished state after the hand-off to the callback', () => {
  const client = { label: 'Example App', verified: true };
  const scoped = renderScopedConnectionPage('signed-proof', [], ['agents.report'], client);
  const main = renderConnectionPage('signed-request-token', ['https://thingtime.example'], 'https://thingtime.example', [], client);
  assert.match(scoped, /window\.location\.assign\(body\.redirectUri\);finish\(body\.redirectUri,intent==='cancel'\)/);
  assert.match(main, /window\.location\.assign\(body\.redirectUri\);finish\(body\.redirectUri\)/);
  for (const page of [scoped, main]) {
    assert.match(page, /id="status" role="status"/);
    // The finished page hides everything that no longer does anything.
    assert.match(page, /\.card\[data-finished\] form>:not\(#status\):not\(#reopen\)\{display:none\}/);
    assert.match(page, /if\(busy\|\|finished\)return/);
  }

  const app = runFinish(client, 'exampleapp://callback?code=made-up&state=made-up');
  assert.equal(app.finished, true);
  assert.equal(app.heading, 'Approved in Thingtime');
  assert.match(app.status, /^Thingtime approved this connection\. Go back to Example App to finish\. You can close this tab/);
  assert.doesNotMatch(app.status, /connected/i, 'the app still has to exchange the code');
  assert.deepEqual(app.link, { id: 'reopen', href: 'exampleapp://callback?code=made-up&state=made-up', textContent: 'Open Example App again' });

  // A web callback has been visited and its code works once: no link.
  for (const address of ['https://app.example/callback?code=made-up', 'http://127.0.0.1:49152/callback?code=made-up']) {
    const web = runFinish(client, address);
    assert.equal(web.heading, 'Approved in Thingtime');
    assert.equal(web.link, null);
  }
  // No address that runs or carries content can become a link.
  for (const address of ['javascript:alert(1)', 'JavaScript://app/%0Aalert(1)', 'data:text/html,made-up', 'vbscript:made-up', 'blob:https://app.example/made-up', 'file:///made-up', 'about:blank', 'not an address', '']) {
    assert.equal(runFinish(client, address).link, null, address);
  }

  const cancelled = runFinish(client, 'exampleapp://callback?error=access_denied', true);
  assert.equal(cancelled.heading, 'Connection cancelled');
  assert.match(cancelled.status, /^Thingtime did not approve this connection\./);

  // An unverified name is never shown, and a name cannot close the script.
  assert.match(runFinish({ label: 'Made-up name', verified: false }, 'exampleapp://callback').status, /Go back to the app to finish/);
  assert.doesNotMatch(renderOAuthFinishedScript({ label: '</script><b>', verified: true }), /</);
  assert.match(runFinish({ label: '</script><b>', verified: true }, 'exampleapp://callback').status, /Go back to <\/script><b> to finish/);

  // The server never accepts such a callback in the first place.
  for (const address of ['javascript:alert(1)', 'data:text/html,made-up', 'exampleapp://callback']) {
    assert.equal(normalizeRegisteredClientRedirectUri(address, 'https://thingtime.example'), null, address);
  }
});

test('MCP connections are named after the app that verifiably made them', () => {
  const identity = (clientId: string, redirectUri: string, clientName?: string) => oauthClientIdentity({ clientId, redirectUri, clientName });
  assert.deepEqual(identity('https://claude.ai/oauth/claude-code-client-metadata', 'http://localhost:51234/callback'), { label: 'Claude Code', verified: true });
  assert.deepEqual(identity('https://chatgpt.com/oauth/codex/client.json', 'http://127.0.0.1:1455/callback'), { label: 'Codex', verified: true });
  assert.deepEqual(identity('https://chatgpt.com/oauth/codex/callback-1/client.json', 'https://chatgpt.com/x'), { label: 'Codex', verified: true });
  assert.deepEqual(identity('signed-dcr-client', 'https://chatgpt.com/connector_platform_oauth_redirect', 'Anything'), { label: 'ChatGPT', verified: true });
  assert.deepEqual(identity('https://chatgpt.com/oauth/client.json', 'https://chatgpt.com/connector_platform_oauth_redirect'), { label: 'ChatGPT', verified: true });
  assert.deepEqual(identity('signed-dcr-client', 'claude://claude.ai/mcp-auth-callback/sdk', 'Claude Code (thingtime)'), { label: 'Claude desktop', verified: true });
  assert.deepEqual(identity('signed-dcr-client', 'https://claude.ai/api/mcp/auth_callback'), { label: 'Claude', verified: true });
  assert.deepEqual(identity('signed-dcr-client', 'https://claude.com/api/mcp/auth_callback'), { label: 'Claude', verified: true });
  // Any other client keeps its registered name only as an unverified hint,
  // even when it claims to be a known app.
  assert.deepEqual(identity('signed-dcr-client', 'http://127.0.0.1:4000/callback', 'Cursor'), { label: 'Cursor', verified: false });
  assert.deepEqual(identity('signed-dcr-client', 'http://127.0.0.1:4000/callback', 'ChatGPT'), { label: 'ChatGPT', verified: false });
  assert.deepEqual(identity('signed-dcr-client', 'http://127.0.0.1:4000/callback'), { label: 'MCP app', verified: false });

  assert.equal(normalizeOAuthClientName('  Cursor\u202E  IDE \n'), 'Cursor IDE');
  assert.equal(normalizeOAuthClientName('---'), null);
  assert.equal(normalizeOAuthClientName(42), null);
  assert.equal([...normalizeOAuthClientName('x'.repeat(200))!].length, 48);

  assert.equal(mcpConnectionTokenName('Claude Code', 'lopu'), 'Thingtime MCP · Claude Code · @lopu');
  const long = mcpConnectionTokenName('A very long registered MCP client name that keeps going', 'a-rather-long-username-here');
  assert.ok(long.length <= 80, long);
  assert.ok(long.endsWith(' · @a-rather-long-username-here'), long);
  assert.ok(long.startsWith('Thingtime MCP · A very long'), long);
});

test('ChatGPT OAuth request is tightly bound to this MCP resource and callback', () => {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: 'https://chatgpt.com/oauth/client.json',
    redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    resource: `https://thingtime.com${CHATGPT_MCP_PATH}`,
    code_challenge: validPkceChallenge,
    code_challenge_method: 'S256',
    state: validState,
    scope: 'thingtime'
  });
  const parsed = parseChatGptAuthorizationRequest(params, 'https://thingtime.com');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.request.resource, `https://thingtime.com${CHATGPT_MCP_PATH}`);
    assert.deepEqual(parsed.request.scope, ['thingtime']);
  }
  assert.equal(isMcpResourceForOrigin(`https://thingtime.com${CHATGPT_MCP_PATH}`, 'https://thingtime.com'), true);
  assert.equal(isMcpResourceForOrigin(`https://other.example${CHATGPT_MCP_PATH}`, 'https://thingtime.com'), false);

  params.set('client_id', 'https://chatgpt.com');
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, true);
  params.set('client_id', 'https://chatgpt.com/oauth/client.json');
  params.set('scope', 'thingtime offline_access thingtime');
  const offlineAccess = parseChatGptAuthorizationRequest(params, 'https://thingtime.com');
  assert.equal(offlineAccess.ok, true);
  if (offlineAccess.ok) assert.deepEqual(offlineAccess.request.scope, ['thingtime', 'offline_access']);
  params.set('scope', 'thingtime unsupported');
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
  params.set('scope', 'thingtime offline_access agents.report');
  const stepUp = parseChatGptAuthorizationRequest(params, 'https://thingtime.com');
  assert.ok(stepUp.ok);
  assert.deepEqual(stepUp.request.scope, ['thingtime', 'offline_access', 'agents.report']);
  params.set('scope', 'thingtime');
  params.set('resource', 'https://attacker.invalid/api/v1/integrations/chatgpt/mcp');
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
  params.set('resource', `https://thingtime.com${CHATGPT_MCP_PATH}`);
  params.set('redirect_uri', 'https://attacker.invalid/callback');
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
});

test('Codex OAuth accepts only the matching ChatGPT CIMD loopback callback', () => {
  const callbackId = 'thingtime_mcp_AbC123';
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: `https://chatgpt.com/oauth/codex/${callbackId}/client.json`,
    redirect_uri: `http://127.0.0.1:49152/callback/${callbackId}`,
    resource: `https://thingtime.com${CHATGPT_MCP_PATH}`,
    code_challenge: validPkceChallenge,
    code_challenge_method: 'S256',
    state: validState,
    scope: 'thingtime offline_access'
  });
  const parsed = parseChatGptAuthorizationRequest(params, 'https://thingtime.com');
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.request.redirectUri, `http://127.0.0.1:49152/callback/${callbackId}`);

  params.set('redirect_uri', 'http://127.0.0.1:49152/callback/attacker');
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
  params.set('redirect_uri', `http://localhost:49152/callback/${callbackId}`);
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
  params.set('redirect_uri', `http://127.0.0.1:49152/callback/${callbackId}?next=https://attacker.invalid`);
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
});

// Codex's shared CIMD and Claude Code's CIMD (https://claude.ai/oauth/claude-code-client-metadata)
// both publish only http://localhost/callback and http://127.0.0.1/callback.
for (const clientId of ['https://chatgpt.com/oauth/codex/client.json', 'https://claude.ai/oauth/claude-code-client-metadata']) {
  test(`the ${clientId} CIMD accepts only its exact issuer-bound loopback callbacks`, () => {
    const origin = 'https://thingtime.com';
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: 'http://127.0.0.1:49152/callback',
      resource: `${origin}${CHATGPT_MCP_PATH}`,
      code_challenge: validPkceChallenge,
      code_challenge_method: 'S256',
      state: validState
    });

    for (const redirectUri of ['http://127.0.0.1:49152/callback', 'http://localhost:49152/callback']) {
      params.set('redirect_uri', redirectUri);
      const parsed = parseChatGptAuthorizationRequest(params, origin);
      assert.equal(parsed.ok, true);
      if (parsed.ok) assert.equal(parsed.request.redirectUri, redirectUri);
    }

    for (const redirectUri of [
      'http://127.0.0.1/callback',
      'http://127.0.0.1:0/callback',
      'http://127.0.0.1:65536/callback',
      'http://127.1:49152/callback',
      'https://127.0.0.1:49152/callback',
      'http://localhost.attacker.invalid:49152/callback',
      'http://localhost:49152/callback/other',
      'http://localhost:49152/other/../callback',
      'http://localhost:49152/callback?next=x',
      'http://localhost:49152/callback#x',
      'http://user@localhost:49152/callback',
      'https://chatgpt.com/connector_platform_oauth_redirect'
    ]) {
      params.set('redirect_uri', redirectUri);
      assert.equal(parseChatGptAuthorizationRequest(params, origin).ok, false, redirectUri);
    }

    for (const redirectUri of ['claude://claude.ai/mcp-auth-callback/sdk', 'https://claude.ai/api/mcp/auth_callback']) {
      params.set('redirect_uri', redirectUri);
      assert.equal(parseChatGptAuthorizationRequest(params, origin).ok, false, `${redirectUri} needs a registration, not a pinned CIMD`);
    }

    params.set('redirect_uri', 'http://127.0.0.1:49152/callback');
    params.set('client_id', `${clientId}?unknown`);
    assert.deepEqual(parseChatGptAuthorizationRequest(params, origin), { ok: false, error: 'Unknown OAuth client' });
  });
}

test('dynamic OAuth clients are bound to registered loopback or exact ChatGPT callbacks only', () => {
  const redirectUri = 'http://127.0.0.1:49152/callback/thingtime_mcp_AbC123';
  assert.equal(normalizeDynamicClientRedirectUri(redirectUri), redirectUri);
  assert.equal(normalizeRegisteredClientRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect'), 'https://chatgpt.com/connector_platform_oauth_redirect');
  assert.equal(normalizeRegisteredClientRedirectUri('https://chat.openai.com/connector_platform_oauth_redirect'), 'https://chat.openai.com/connector_platform_oauth_redirect');
  assert.equal(normalizeDynamicClientRedirectUri('http://localhost:49152/callback/thingtime_mcp_AbC123'), null);
  assert.equal(normalizeDynamicClientRedirectUri('https://127.0.0.1:49152/callback/thingtime_mcp_AbC123'), null);
  assert.equal(normalizeDynamicClientRedirectUri('http://127.0.0.1:49152/callback/thingtime_mcp_AbC123?next=https://attacker.invalid'), null);
  assert.equal(normalizeRegisteredClientRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect/attacker'), null);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: 'ttdcr_signed-client-id',
    redirect_uri: redirectUri,
    resource: `https://thingtime.com${CHATGPT_MCP_PATH}`,
    code_challenge: validPkceChallenge,
    code_challenge_method: 'S256',
    state: validState,
    scope: 'thingtime'
  });
  const dynamicClient = { clientId: 'ttdcr_signed-client-id', redirectUris: [redirectUri] };
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com', dynamicClient).ok, true);
  params.set('redirect_uri', 'http://127.0.0.1:49152/callback/other');
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com', dynamicClient).ok, false);

  const chatGptRedirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
  params.set('redirect_uri', chatGptRedirectUri);
  const chatGptDynamicClient = { clientId: 'ttdcr-chatgpt-client-id', redirectUris: [chatGptRedirectUri] };
  params.set('client_id', chatGptDynamicClient.clientId);
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com', chatGptDynamicClient).ok, true);
});

// Regression: the Claude desktop app registers `claude://…/sdk` through DCR
// because its CIMD lists only loopback callbacks. Rejecting it left the
// thingtime MCP stuck on "Reconnect" with no way to sign in.
test('dynamic OAuth clients accept the exact Claude desktop and hosted connector callbacks only', () => {
  const claudeRedirectUris = [
    'claude://claude.ai/mcp-auth-callback/sdk',
    'https://claude.ai/api/mcp/auth_callback',
    'https://claude.com/api/mcp/auth_callback'
  ];
  for (const redirectUri of claudeRedirectUris) assert.equal(normalizeRegisteredClientRedirectUri(redirectUri), redirectUri);
  for (const redirectUri of [
    'claude://claude.ai/mcp-auth-callback/sdk/',
    'claude://claude.ai/mcp-auth-callback/sdk/other',
    'claude://claude.ai/mcp-auth-callback/sdk?next=x',
    'claude://claude.ai/mcp-auth-callback/sdk#x',
    'claude://attacker.invalid/mcp-auth-callback/sdk',
    'claude://user@claude.ai/mcp-auth-callback/sdk',
    'CLAUDE://claude.ai/mcp-auth-callback/sdk',
    'claudex://claude.ai/mcp-auth-callback/sdk',
    'http://claude.ai/api/mcp/auth_callback',
    'https://claude.ai/api/mcp/auth_callback/attacker',
    'https://claude.ai.attacker.invalid/api/mcp/auth_callback',
    'https://attacker.invalid/api/mcp/auth_callback'
  ]) {
    assert.equal(normalizeRegisteredClientRedirectUri(redirectUri), null, redirectUri);
  }

  const desktopRedirectUri = claudeRedirectUris[0];
  const dynamicClient = { clientId: 'ttdcr-claude-desktop-client-id', redirectUris: [desktopRedirectUri] };
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: dynamicClient.clientId,
    redirect_uri: desktopRedirectUri,
    resource: `https://thingtime.com${CHATGPT_MCP_PATH}`,
    code_challenge: validPkceChallenge,
    code_challenge_method: 'S256',
    state: validState,
    scope: 'thingtime offline_access',
    prompt: 'consent'
  });
  const parsed = parseChatGptAuthorizationRequest(params, 'https://thingtime.com', dynamicClient);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.request.redirectUri, desktopRedirectUri);
  // The registration binds the callback: another Claude callback is refused.
  params.set('redirect_uri', claudeRedirectUris[1]);
  assert.deepEqual(parseChatGptAuthorizationRequest(params, 'https://thingtime.com', dynamicClient), { ok: false, error: 'redirect_uri is not registered for this OAuth client' });
  // Without a registration the custom scheme is never trusted.
  params.set('redirect_uri', desktopRedirectUri);
  assert.equal(parseChatGptAuthorizationRequest(params, 'https://thingtime.com').ok, false);
});

test('Thingtime endpoint and encrypted-bundle parsing fail closed', () => {
  assert.equal(normalizeThingtimeEndpoint('https://thingtime.com'), 'https://thingtime.com');
  assert.equal(normalizeThingtimeEndpoint('https://thingtime.com/api/v1'), null);
  assert.equal(normalizeThingtimeEndpoint('https://attacker.invalid'), null);
  assert.equal(normalizeThingtimeEndpoint('http://thingtime.com'), null);

  const token = 'a'.repeat(40);
  const valid = parseCredentialBundle({
    version: 1,
    defaultConnectionId: 'personal',
    connections: [
      {
        id: 'personal',
        label: 'Personal',
        endpoint: 'https://thingtime.com',
        token,
        user: { id: 'user-1', username: 'lopu', displayName: 'Lopu' },
        scopes: ['things.read'],
        connectedAt: '2026-08-25T00:00:00.000Z'
      }
    ]
  });
  assert.ok(valid);
  assert.equal(parseCredentialBundle({ ...valid, connections: [{ ...valid!.connections[0], endpoint: 'https://attacker.invalid' }] }), null);
});

test('omitted tool filters stay omitted upstream instead of becoming the string "null"', () => {
  // The argument readers in plugin.ts return null for an absent tool argument.
  // A guard that only drops undefined would send thingtime=null&folder=null,
  // making an unfiltered list_thingtime_things filter on a kind named "null"
  // and an empty search_thingtime_things search for that word.
  const listed = applyUpstreamQuery(new URL('/api/v1/things', 'https://thingtime.com'), {
    thingtime: null,
    folder: null,
    limit: undefined
  });
  assert.equal(listed.toString(), 'https://thingtime.com/api/v1/things');
  assert.equal(listed.searchParams.has('thingtime'), false);
  assert.equal(listed.searchParams.has('folder'), false);

  const searched = applyUpstreamQuery(new URL('/api/v1/things/search', 'https://thingtime.com'), {
    q: null,
    thingtime: '',
    limit: 25
  });
  assert.equal(searched.searchParams.has('q'), false);
  assert.equal(searched.searchParams.has('thingtime'), false);
  assert.equal(searched.searchParams.get('limit'), '25');

  // Supplied filters still ride through, including a literal "null" the user
  // genuinely asked for and values that need escaping.
  const supplied = applyUpstreamQuery(new URL('/api/v1/things', 'https://thingtime.com'), {
    thingtime: 'null',
    folder: 'a b&c',
    limit: 1
  });
  assert.equal(supplied.searchParams.get('thingtime'), 'null');
  assert.equal(supplied.searchParams.get('folder'), 'a b&c');
  assert.equal(supplied.searchParams.get('limit'), '1');
});

test('the connection page escapes every HTML-significant character it interpolates', () => {
  const page = renderConnectionPage(
    'tok"><script>alert(1)</script>',
    ['https://thingtime.com'],
    'https://thingtime.com',
    [{ id: 'things', title: 'Full things access', description: 'Read/write', emoji: '🗝️' }]
  );
  // The request token lands in a double-quoted attribute: an unescaped quote
  // would close it and an unescaped angle bracket would open a real element.
  assert.equal(page.includes('<script>alert(1)</script>'), false);
  assert.equal(page.includes('tok"><script>'), false);
  assert.ok(page.includes('tok&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;'));
  // The page's own trusted markup and inline bootstrap must survive intact.
  assert.ok(page.includes('<option value="https://thingtime.com" selected>https://thingtime.com</option>'));
  assert.ok(page.includes("document.getElementById('add')"));
});

test('capability discovery is origin scoped and every registered route has a semantic feature', () => {
  const discovery = pluginDiscovery('https://thingtime.com');
  assert.equal(discovery.protectedResource.resource, `https://thingtime.com${CHATGPT_MCP_PATH}`);
  assert.equal(discovery.authorizationServer.issuer, 'https://thingtime.com');
  assert.deepEqual(discovery.authorizationServer.grant_types_supported, ['authorization_code', 'refresh_token']);
  assert.deepEqual(discovery.protectedResource.scopes_supported, ['thingtime', 'offline_access']);
  assert.deepEqual(discovery.authorizationServer.scopes_supported, ['thingtime', 'offline_access', 'agents.report', 'agents.publish', 'notifications.send']);
  assert.equal(discovery.authorizationServer.client_id_metadata_document_supported, true);
  assert.equal(discovery.authorizationServer.registration_endpoint, 'https://thingtime.com/api/v1/integrations/chatgpt/oauth/register');
  assert.deepEqual(discovery.capabilityManifest.features, CHATGPT_PLUGIN_FEATURES);
  assert.equal(discovery.capabilityManifest.features['chatgpt.ui'], '1.1.1');
  for (const route of CHATGPT_PLUGIN_ROUTES) {
    assert.ok(route.feature in CHATGPT_PLUGIN_FEATURES, `${route.method} ${route.path} lacks a known capability feature`);
  }
  assert.deepEqual(
    discovery.capabilityManifest.operations,
    [
      ...Object.entries(CHATGPT_MCP_TOOL_FEATURES).map(([name, feature]) => ({ transport: 'mcp-tool', name, feature })),
      ...Object.entries(CHATGPT_MCP_METHOD_FEATURES).map(([name, feature]) => ({ transport: 'mcp-method', name, feature }))
    ]
  );
  for (const operation of discovery.capabilityManifest.operations) {
    assert.ok(operation.feature in CHATGPT_PLUGIN_FEATURES, `${operation.name} lacks a known capability feature`);
  }
});
