// Rendered acceptance for the Connections library account additions:
// collapsed AI accounts section with collapsed provider groups, several Claude,
// Grok (xAI key) and Gemini (AI Studio key) accounts saved through the one
// Secure Vault adapter, and named YouTube/ChatGPT/Gemini API grants with chosen
// scopes. Synthetic API routes only; no real provider, vault or credential is used.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(join(root, 'package.json'));
const esbuild = createRequire(require.resolve('tsx'))('esbuild');
const { chromium } = require(process.env.THINGTIME_TEST_PLAYWRIGHT_MODULE || 'playwright');
const work = await mkdtemp(join(tmpdir(), 'thingtime-connections-ai-accounts-'));
const evidence = resolve(process.argv[2] || join(tmpdir(), 'thingtime-connections-ai-accounts-evidence'));
const owner = 'oauth-tab-fixture-owner';
const READONLY = 'https://www.googleapis.com/auth/youtube.readonly';
const UPLOAD = 'https://www.googleapis.com/auth/youtube.upload';
const RETRIEVER = 'https://www.googleapis.com/auth/generative-language.retriever';
const EYEBROW = 'AI accounts · Claude, ChatGPT, Grok and Gemini';
// The vault's official provider endpoints for each saved kind.
const ENDPOINTS = { anthropic: 'https://api.anthropic.com', 'anthropic-api-key': 'https://api.anthropic.com', xai: 'https://api.x.ai/v1', google: 'https://generativelanguage.googleapis.com/v1beta' };
let browser, server;

try {
  await mkdir(evidence, { recursive: true });
  await esbuild.build({
    entryPoints: [join(root, 'scripts/connections-oauth-tab.browser.tsx')], bundle: true, format: 'esm',
    nodePaths: process.env.THINGTIME_TEST_NODE_MODULES ? [process.env.THINGTIME_TEST_NODE_MODULES] : [],
    platform: 'browser', target: 'esnext', outfile: join(work, 'fixture.js'), tsconfig: join(root, 'tsconfig.json'),
    define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.wasm': 'file' }, logLevel: 'error'
  });
  const script = await readFile(join(work, 'fixture.js'));
  server = createServer((request, response) => {
    if (request.url === '/fixture.js') response.writeHead(200, { 'Content-Type': 'application/javascript' }).end(script);
    else response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/fixture.js"></script>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, chromiumSandbox: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });

  for (const [label, width, height] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
    const pageErrors = [], vaultWrites = [], namedBegins = [];
    let vaultEntries = [], vaultReads = 0, planReads = 0, releaseFirstRead;
    const firstRead = new Promise(done => { releaseFirstRead = done; });
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)));
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      const json = payload => route.fulfill({ json: payload });
      if (url.origin !== origin) return route.abort();
      if (url.pathname.endsWith('thingtime-capabilities.json') || url.pathname === '/api/v1/capabilities') {
        const features = {
          'api.connections': '2.3.0', 'api.connections-providers': '2.0.0', 'api.connections-filters': '2.0.0', 'api.connections-unlink': '2.1.0',
          'api.connections-oauth-begin': '2.2.0', 'api.connections-oauth-callback': '2.2.0', 'api.connections-named': '1.3.0',
          'api.connections-provider-icon': '1.0.0', 'api.lopu-vault': '1.3.0', 'api.ai-chatgpt-plan': '1.2.0',
          'api.mongodb-endpoint': '1.1.0', 'api.webpages-resolve': '1.6.0', 'api.actions-run': '1.7.0', 'api.things': '1.36.0'
        };
        if (url.pathname === '/api/v1/capabilities') return json({ ok: true, schemaVersion: 1, features });
        return json({ schemaVersion: 1, origin, features: Object.fromEntries(Object.entries(features).map(([id, version]) => [id, { version }])) });
      }
      if (url.pathname === '/connection-provider-fallback.svg' || url.pathname === '/api/v1/connections/provider-icon')
        return route.fulfill({ path: join(root, 'public/connection-provider-fallback.svg'), contentType: 'image/svg+xml' });
      if (url.pathname === '/api/v1/connections/providers') return json({ providers: [
        { id: 'chatgpt', name: 'ChatGPT account', icon: '✳️', auth: 'oauth2', configured: true, contentVisibility: 'personal', about: 'Save a ChatGPT identity', fields: [] },
        { id: 'google', name: 'Google account', icon: 'g', auth: 'oauth2', configured: true, contentVisibility: 'personal', about: 'Link a Google account', fields: [] },
        { id: 'youtube-account', name: 'YouTube account', icon: '▶️', auth: 'oauth2', configured: true, contentVisibility: 'personal', about: 'Link YouTube', fields: [] },
        { id: 'gemini-account', name: 'Gemini API', icon: '✨', auth: 'oauth2', configured: true, contentVisibility: 'personal', about: 'Sign in with Google to save Gemini API authorizations.', fields: [] }
      ] });
      if (url.pathname === '/api/v1/connections') return json({ connections: [] });
      if (url.pathname === '/api/v1/connections/filters') return json({ filters: [] });
      if (url.pathname === '/api/v1/connections/oauth/begin') {
        const body = route.request().postDataJSON();
        assert.equal(body.expectedOwnerId, owner);
        namedBegins.push({ provider: body.provider, ...body.named });
        return route.fulfill({ status: 503, json: { ok: false, error: 'Fixture stops before provider navigation.' } });
      }
      if (url.pathname === '/api/v1/lopu/vault') {
        if (route.request().method() === 'GET') {
          vaultReads++;
          // Hold the first read so the cold-start state can be observed.
          if (vaultReads === 1) await firstRead;
          return json({ ok: true, vaultConfigured: true, groups: [], providerTemplates: [], entries: vaultEntries });
        }
        const body = route.request().postDataJSON();
        vaultWrites.push(body);
        if (body.action === 'save-provider') {
          assert.ok(Object.hasOwn(ENDPOINTS, body.provider), body.provider);
          assert.equal(body.endpoint, ENDPOINTS[body.provider]);
          assert.equal('model' in body, false, 'template kinds run on the catalog default model');
          const entry = { id: 'vault-' + vaultWrites.length, kind: 'provider', name: body.name, provider: body.provider, endpoint: body.endpoint, groupId: null };
          vaultEntries = [...vaultEntries, entry];
          return json({ ok: true, entry });
        }
        if (body.action === 'delete') { vaultEntries = vaultEntries.filter(entry => entry.id !== body.id); return json({ ok: true }); }
        return route.fulfill({ status: 400, json: { ok: false, error: 'Unknown vault action.' } });
      }
      if (url.pathname === '/api/v1/ai/chatgpt-plan') { planReads++; return json({ ok: true, available: false, accounts: [], attempts: [] }); }
      if (url.pathname === '/api/v1/webpages/resolve') return route.fulfill({ status: 404 });
      if (url.pathname.startsWith('/api/')) return json({ ok: true });
      return route.continue();
    });

    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    try {
      await page.goto(origin + '/connections');
      const section = page.locator('#ai-accounts > details');
      await section.getByText(EYEBROW, { exact: true }).waitFor();
      assert.equal(await section.evaluate(node => node.open), false, 'AI accounts start collapsed');
      await page.waitForTimeout(300);
      assert.equal(vaultReads + planReads, 0, 'Collapsed AI accounts must not fetch account data');
      await page.screenshot({ path: join(evidence, label + '-ai-collapsed.png'), fullPage: true });

      await section.getByText(EYEBROW, { exact: true }).click();
      const group = id => page.locator(`#ai-accounts-${id} > details`);
      for (const id of ['claude', 'chatgpt', 'grok', 'gemini']) assert.equal(await group(id).evaluate(node => node.open), false, `${id} group starts collapsed`);
      const openGroup = async (id, name) => {
        await group(id).locator('summary').getByText(name, { exact: true }).click();
        assert.equal(await group(id).evaluate(node => node.open), true);
      };

      // Cold start: one inline status, no empty-state flash, then the known list.
      await openGroup('claude', 'Claude');
      const claude = page.locator('[data-settings-document="connections-claude-accounts"]');
      await claude.getByRole('status', { name: 'Updating Claude accounts' }).waitFor();
      assert.equal(await claude.getByText('No accounts saved yet.', { exact: true }).count(), 0, 'No empty state before the list is known');
      assert.equal(vaultReads, 1, 'Groups share one vault read');
      releaseFirstRead();
      const codeCard = claude.getByRole('article').filter({ hasText: 'Claude Code (Claude plan)' });
      const consoleCard = claude.getByRole('article').filter({ hasText: 'Claude API (Console key)' });
      await codeCard.getByText('No accounts saved yet.', { exact: true }).waitFor();
      await claude.getByRole('status').waitFor({ state: 'detached' });
      await group('grok').locator('summary').getByText('No accounts saved', { exact: true }).waitFor();
      assert.equal(planReads, 0, 'ChatGPT plan mounts only when its group opens');

      const cards = (locator, name) => locator.screenshot({ path: join(evidence, `${label}-${name}.png`), style: '.chakra-toast, .lopuToast { visibility: hidden !important; }' });
      const add = async (card, name, token) => {
        await card.getByRole('button', { name: '+ Add account', exact: true }).click();
        await card.getByRole('textbox', { name: 'Account name', exact: true }).fill(name);
        await card.getByLabel(/OAuth token|API key/).fill(token);
        await card.getByRole('button', { name: 'Save account', exact: true }).click();
      };
      // A Console key pasted into the Claude Code card is refused before any write.
      await add(codeCard, 'Wrong kind', 'sk-ant-api03-synthetic');
      await claude.getByRole('alert').filter({ hasText: 'Claude Code OAuth token (sk-ant-oat' }).waitFor();
      assert.equal(vaultWrites.length, 0);
      await codeCard.getByRole('button', { name: 'Cancel', exact: true }).click();

      await add(codeCard, 'Personal Max', 'sk-ant-oat01-synthetic-one');
      await codeCard.getByText('Personal Max', { exact: true }).waitFor();
      assert.equal(await codeCard.getByLabel(/OAuth token/).count(), 0, 'Saving closes the form and clears the secret field');
      await add(codeCard, 'Work Max', 'sk-ant-oat01-synthetic-two');
      await codeCard.getByText('Work Max', { exact: true }).waitFor();
      await add(consoleCard, 'Billing key', 'sk-ant-api03-synthetic');
      await consoleCard.getByText('Billing key', { exact: true }).waitFor();
      await page.screenshot({ path: join(evidence, label + '-ai-claude-accounts.png'), fullPage: true });
      await codeCard.locator('[data-block-id="claude-account-row"]').filter({ hasText: 'Work Max' }).getByRole('button', { name: 'Remove', exact: true }).click();
      await codeCard.getByText('Work Max', { exact: true }).waitFor({ state: 'detached' });
      await codeCard.getByText('Personal Max', { exact: true }).waitFor();
      await group('claude').locator('summary').getByText('2 accounts saved', { exact: true }).waitFor();

      // Grok: several xAI keys; a credential for another provider is refused first.
      await openGroup('grok', 'Grok');
      const grok = page.locator('[data-settings-document="connections-grok-accounts"]');
      const xaiCard = grok.getByRole('article').filter({ hasText: 'Grok API (xAI key)' });
      await xaiCard.getByText('No accounts saved yet.', { exact: true }).waitFor();
      const writesBeforeGrok = vaultWrites.length;
      await add(xaiCard, 'Wrong provider', 'sk-ant-api03-synthetic');
      await grok.getByRole('alert').filter({ hasText: 'Add it under Claude instead.' }).waitFor();
      assert.equal(vaultWrites.length, writesBeforeGrok);
      await xaiCard.getByRole('button', { name: 'Cancel', exact: true }).click();
      await add(xaiCard, 'Team Alpha', 'xai-synthetic-alpha');
      await xaiCard.getByText('Team Alpha', { exact: true }).waitFor();
      await add(xaiCard, 'Team Beta', 'xai-synthetic-beta');
      await xaiCard.getByText('Team Beta', { exact: true }).waitFor();
      await group('grok').locator('summary').getByText('2 accounts saved', { exact: true }).waitFor();
      await grok.getByRole('link', { name: 'Open the xAI Console' }).count().then(count => assert.equal(count, 0, 'Guide link appears only in the open form'));
      await page.screenshot({ path: join(evidence, label + '-ai-grok-accounts.png'), fullPage: true });
      await cards(group('grok'), 'cards-grok');

      // Gemini: an OAuth access token is not an API key; a Studio key saves.
      await openGroup('gemini', 'Gemini');
      const gemini = page.locator('[data-settings-document="connections-gemini-accounts"]');
      const studioCard = gemini.getByRole('article').filter({ hasText: 'Gemini API (AI Studio key)' });
      await studioCard.getByRole('button', { name: '+ Add account', exact: true }).click();
      const guide = studioCard.getByRole('link', { name: 'Open Google AI Studio API keys' });
      assert.equal(await guide.getAttribute('href'), 'https://aistudio.google.com/apikey');
      assert.equal(await guide.getAttribute('rel'), 'noopener noreferrer');
      await page.screenshot({ path: join(evidence, label + '-ai-gemini-form.png'), fullPage: true });
      await cards(group('gemini'), 'cards-gemini-form');
      await studioCard.getByRole('button', { name: 'Cancel', exact: true }).click();
      const writesBeforeGemini = vaultWrites.length;
      await add(studioCard, 'OAuth token', 'ya29.synthetic-access-token');
      await gemini.getByRole('alert').filter({ hasText: 'Named auth connections' }).waitFor();
      assert.equal(vaultWrites.length, writesBeforeGemini);
      await studioCard.getByRole('button', { name: 'Cancel', exact: true }).click();
      await add(studioCard, 'Studio project', 'AIzaSynthetic-gemini');
      await studioCard.getByText('Studio project', { exact: true }).waitFor();
      await group('gemini').locator('summary').getByText('1 account saved', { exact: true }).waitFor();

      assert.deepEqual(vaultWrites.filter(write => write.action === 'save-provider').map(write => [write.provider, write.name, write.endpoint]), [
        ['anthropic', 'Personal Max', ENDPOINTS.anthropic], ['anthropic', 'Work Max', ENDPOINTS.anthropic], ['anthropic-api-key', 'Billing key', ENDPOINTS['anthropic-api-key']],
        ['xai', 'Team Alpha', ENDPOINTS.xai], ['xai', 'Team Beta', ENDPOINTS.xai], ['google', 'Studio project', ENDPOINTS.google]]);
      const html = await page.content();
      for (const secret of ['sk-ant-oat01-synthetic', 'xai-synthetic', 'AIzaSynthetic', 'ya29.synthetic']) assert.ok(!html.includes(secret), `Secrets never render back into the page (${secret})`);
      // Each group's card lists only its own kinds.
      assert.equal(await grok.getByText('Studio project', { exact: true }).count(), 0);
      assert.equal(await gemini.getByText('Team Alpha', { exact: true }).count(), 0);
      await page.screenshot({ path: join(evidence, label + '-ai-gemini-accounts.png'), fullPage: true });

      await cards(section, 'cards-ai-section');
      await openGroup('chatgpt', 'ChatGPT plan');
      await page.locator('[data-settings-document="chatgpt-plan"]').waitFor();
      await waitFor(() => planReads >= 1, 'ChatGPT plan reads its accounts once opened');

      // Named grants: YouTube with chosen scopes, a ChatGPT identity with email only, then Gemini API.
      const namedHost = page.locator('[data-settings-document="named-auth-connections"]');
      await namedHost.getByRole('button', { name: 'Add named connection' }).click();
      await namedHost.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('youtube-account');
      await namedHost.getByRole('textbox', { name: 'Connection name' }).fill('Channel uploads');
      await namedHost.getByRole('checkbox', { name: 'Manage your YouTube videos', exact: true }).check();
      await namedHost.getByRole('checkbox', { name: 'Read my YouTube channel', exact: true }).check();
      assert.ok(await namedHost.getByRole('checkbox', { name: 'View your YouTube account', exact: true }).isChecked(), 'An allowed read adds its required scope');
      await page.screenshot({ path: join(evidence, label + '-named-youtube-form.png'), fullPage: true });
      await namedHost.getByRole('button', { name: 'Continue to sign in' }).click();
      await expectBegins(namedBegins, 1);
      assert.equal(namedBegins[0].provider, 'youtube-account');
      assert.deepEqual([...namedBegins[0].requestedScopes].sort(), [READONLY, UPLOAD].sort());
      assert.deepEqual([...namedBegins[0].allowedOperations].sort(), ['account.identity', 'youtube.my-channel']);

      await namedHost.getByRole('button', { name: 'Add named connection' }).click();
      await namedHost.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('chatgpt');
      await namedHost.getByRole('textbox', { name: 'Connection name' }).fill('Work ChatGPT');
      await namedHost.getByRole('checkbox', { name: 'Email address', exact: true }).check();
      await namedHost.getByRole('button', { name: 'Continue to sign in' }).click();
      await expectBegins(namedBegins, 2);
      assert.equal(namedBegins[1].provider, 'chatgpt');
      assert.deepEqual(namedBegins[1].requestedScopes, ['email']);
      assert.deepEqual(namedBegins[1].allowedOperations, ['account.identity']);

      await namedHost.getByRole('button', { name: 'Add named connection' }).click();
      await namedHost.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('gemini-account');
      await namedHost.getByRole('textbox', { name: 'Connection name' }).fill('Gemini models');
      const cloud = namedHost.getByRole('checkbox', { name: /cloud-platform/ });
      assert.equal(await cloud.isChecked(), false, 'The broad Cloud scope is never preselected');
      await namedHost.getByRole('checkbox', { name: 'List Gemini models', exact: true }).check();
      assert.ok(await namedHost.getByRole('checkbox', { name: /generative-language\.retriever/ }).isChecked(), 'Listing models adds the Gemini scope');
      await page.screenshot({ path: join(evidence, label + '-named-gemini-form.png'), fullPage: true });
      await cards(namedHost, 'cards-named-gemini-form');
      await namedHost.getByRole('button', { name: 'Continue to sign in' }).click();
      await expectBegins(namedBegins, 3);
      assert.equal(namedBegins[2].provider, 'gemini-account');
      assert.deepEqual(namedBegins[2].requestedScopes, [RETRIEVER]);
      assert.deepEqual([...namedBegins[2].allowedOperations].sort(), ['account.identity', 'gemini.list-models']);

      const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `No horizontal overflow (${overflow}px)`);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.screenshot({ path: join(evidence, label + '-bottom.png'), fullPage: false });
      assert.deepEqual(pageErrors, []);
      await writeFile(join(evidence, label + '-result.json'), JSON.stringify({ viewport: { width, height }, vaultReads, vaultWrites: vaultWrites.map(({ token, ...rest }) => rest), namedBegins }, null, 2));
      console.log(`PASS ${label}: collapsed AI accounts and groups, shared cold-start read, Claude/Grok/Gemini vault accounts, foreign-credential refusal, removal, YouTube/ChatGPT/Gemini named grants with chosen scopes`);
    } catch (error) {
      releaseFirstRead();
      await page.screenshot({ path: join(evidence, label + '-failure.png'), fullPage: true }).catch(() => {});
      await writeFile(join(evidence, label + '-failure.json'), JSON.stringify({ pageErrors, text: await page.locator('body').innerText().catch(() => '') }, null, 2));
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server?.close();
  await rm(work, { recursive: true, force: true });
}

async function waitFor(condition, message) {
  for (let attempt = 0; attempt < 100 && !condition(); attempt++) await new Promise(done => setTimeout(done, 50));
  assert.ok(condition(), message);
}

async function expectBegins(list, count) {
  for (let attempt = 0; attempt < 100 && list.length < count; attempt++) await new Promise(done => setTimeout(done, 50));
  assert.equal(list.length, count);
}
