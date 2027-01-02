import { chmod, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commanderCapabilityManifest } from './services/httpRoutes.js';
import { LOGIN_REQUIREMENTS } from './services/loginRegistration.js';
import { createCommanderServer, type CommanderServer } from './server.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Commander daemon HTTP trust boundaries', () => {
  it('keeps UI and native API tokens separate and never exposes a native credential in bootstrap state', async () => {
    const temporary = await mkdtemp(path.join(os.tmpdir(), 'commander-daemon-test-'));
    const uiPath = path.join(temporary, 'ui');
    await mkdir(uiPath);
    await writeFile(path.join(uiPath, 'launcher.html'), '<!doctype html><title>Commander test</title>');
    vi.stubEnv('COMMANDER_DATA_DIR', path.join(temporary, 'data'));
    vi.stubEnv('COMMANDER_CACHE_DIR', path.join(temporary, 'cache'));

    let server: CommanderServer | undefined;
    try {
      server = await createCommanderServer({ host: '127.0.0.1', port: 0, uiPath, platform: 'macos' });
      expect(server.token).not.toBe(server.nativeToken);

      const publicShell = await fetch(`${server.url}/launcher.html`);
      expect(publicShell.status).toBe(200);
      expect(await publicShell.text()).toContain('Commander test');
      const capabilities = await fetch(`${server.url}/.well-known/commander-capabilities.json`);
      expect(capabilities.status).toBe(200);
      expect(capabilities.headers.get('cache-control')).toBe('no-store');
      expect(await capabilities.json()).toEqual(commanderCapabilityManifest(server.url));

      const health = await fetch(`${server.url}/healthz`);
      expect(health.status).toBe(200);
      expect(health.headers.get('cache-control')).toBe('no-store');
      expect(await health.json()).toEqual({ ok: true, protocolVersion: 1, pid: process.pid });

      const unauthenticated = await fetch(`${server.url}/api/bootstrap`);
      expect(unauthenticated.status).toBe(401);
      expect(await unauthenticated.json()).toEqual({ error: 'Unauthorized' });

      const wrongSession = await fetch(`${server.url}/api/bootstrap`, {
        headers: { 'x-commander-session': `${server.token}-wrong` },
      });
      expect(wrongSession.status).toBe(401);

      const nativeRouteWithUiToken = await fetch(`${server.url}/api/native/credentials`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({ accountId: 'thing-user-1', token: 'native-only-test-token' }),
      });
      expect(nativeRouteWithUiToken.status).toBe(401);

      const credentialWrite = await fetch(`${server.url}/api/native/credentials`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'x-commander-native': server.nativeToken,
        },
        body: JSON.stringify({ accountId: 'thing-user-1', token: 'native-only-test-token' }),
      });
      expect(credentialWrite.status).toBe(200);
      expect(await credentialWrite.json()).toEqual({ ok: true });

      const uiRouteWithNativeToken = await fetch(`${server.url}/api/bootstrap`, {
        headers: { 'x-commander-native': server.nativeToken },
      });
      expect(uiRouteWithNativeToken.status).toBe(401);

      let nativeRegistered = true;
      const originalFetch = globalThis.fetch;
      const registrationFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/.well-known/thingtime-capabilities.json')
          return Response.json({
            schemaVersion: 1,
            origin: url.origin,
            features: Object.fromEntries(
              Object.entries(LOGIN_REQUIREMENTS).map(([key, version]) => [key, { version }]),
            ),
          });
        if (
          url.pathname === '/api/v1/apps/public' &&
          !nativeRegistered &&
          url.searchParams.get('redirect_uri') === 'com.thingtime.commander://oauth/callback'
        )
          return Response.json(
            { ok: false, error: 'This desktop callback is not registered on the app' },
            { status: 403 },
          );
        if (url.pathname === '/api/v1/apps/public')
          return Response.json({
            ok: true,
            app: { clientId: url.searchParams.get('clientId') },
            origin: url.searchParams.get('redirect_uri'),
          });
        return originalFetch(input, init);
      });
      const login = await fetch(`${server.url}/api/accounts/login`, {
        method: 'POST',
        headers: { 'x-commander-session': server.token },
      });
      expect(login.status).toBe(200);
      const loginBody = (await login.json()) as { authorizeUrl: string };
      expect(new URL(loginBody.authorizeUrl).searchParams.get('redirect_uri')).toBe(
        'com.thingtime.commander://oauth/callback',
      );
      nativeRegistered = false;
      const loopbackLogin = await fetch(`${server.url}/api/accounts/login`, {
        method: 'POST',
        headers: { 'x-commander-session': server.token },
      });
      expect(loopbackLogin.status).toBe(200);
      const loopbackBody = (await loopbackLogin.json()) as { authorizeUrl: string };
      expect(new URL(loopbackBody.authorizeUrl).searchParams.get('redirect_uri')).toBe(
        `${server.url}/oauth/callback`,
      );
      registrationFetch.mockRestore();

      const malformedNativeCallback = await fetch(`${server.url}/api/native/oauth/callback`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-native': server.nativeToken,
        },
        body: JSON.stringify({ callbackUrl: 'com.thingtime.commander://oauth/callback?code=no-state' }),
      });
      expect(malformedNativeCallback.status).toBe(400);
      expect(await malformedNativeCallback.json()).toEqual({
        error: 'Commander rejected an invalid native sign-in callback',
      });

      const bootstrap = await fetch(`${server.url}/api/bootstrap`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(bootstrap.status).toBe(200);
      const bootstrapText = await bootstrap.text();
      expect(bootstrapText).not.toContain('native-only-test-token');
      expect(JSON.parse(bootstrapText)).toMatchObject({
        protocolVersion: 1,
        settings: { version: 1 },
        accounts: [],
        recentSearches: [],
        extensions: [
          {
            id: 'builtin:commander',
            name: 'commander',
            source: 'builtin',
            compatibility: 'native',
            commands: expect.arrayContaining([
              expect.objectContaining({
                name: 'close-commander',
                title: 'Close Commander',
                description: 'Quit the Commander app and stop its background service.',
                keywords: expect.arrayContaining(['exit', 'quit', 'terminate']),
              }),
              expect.objectContaining({
                name: 'close-commander-window',
                title: 'Close Commander Window',
                description: 'Hide the floating Commander window without quitting the app.',
                keywords: expect.arrayContaining(['close window', 'dismiss', 'hide']),
              }),
              expect.objectContaining({
                name: 'open-commander',
                title: 'Open Commander',
                description: 'Open and focus the floating Commander window.',
                keywords: expect.arrayContaining(['open', 'launch', 'show']),
              }),
              expect.objectContaining({
                name: 'index-now',
                title: 'Index Now',
                keywords: expect.arrayContaining(['reindex', 'index everything']),
              }),
              expect.objectContaining({ name: 'index-applications', title: 'Index Apps Now' }),
              expect.objectContaining({ name: 'index-commands', title: 'Index Commands Now' }),
              expect.objectContaining({ name: 'index-files', title: 'Index Files Now' }),
              expect.objectContaining({ name: 'index-directories', title: 'Index Directories Now' }),
            ]),
          },
          {
            id: 'builtin:emoji-symbols',
            name: 'emoji-symbols',
            title: 'Emoji & Symbols',
            source: 'builtin',
            compatibility: 'native',
            commands: [
              {
                name: 'search-emoji-symbols',
                title: 'Search Emoji & Symbols',
                mode: 'view',
                keywords: expect.arrayContaining(['emoji', 'symbol', 'unicode', 'heart']),
              },
            ],
          },
          {
            id: 'builtin:calculator',
            name: 'calculator',
            title: 'Calculator',
            source: 'builtin',
            compatibility: 'native',
            commands: [],
          },
          {
            id: 'builtin:macos-system',
            name: 'macos-system',
            title: 'macOS System',
            source: 'builtin',
            compatibility: 'native',
            commands: expect.arrayContaining([
              expect.objectContaining({
                name: 'open-accessibility-settings',
                title: 'Accessibility Settings',
                mode: 'no-view',
                keywords: expect.arrayContaining(['accessibility', 'assistive access', 'system settings']),
              }),
              expect.objectContaining({
                name: 'open-screen-recording-settings',
                title: 'Screen & System Audio Recording Settings',
              }),
            ]),
          },
        ],
        capabilities: { secureCredentialStore: true, filesystemIndex: false },
      });

      const indexingStatus = await fetch(`${server.url}/api/index/status`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(indexingStatus.status).toBe(200);
      expect(await indexingStatus.json()).toMatchObject({
        available: false,
        running: expect.any(Array),
        databaseSizeBytes: 0,
        commands: { count: expect.any(Number), lastIndexedAtMs: expect.any(Number) },
        automaticRefresh: { applicationsMinutes: 360, filesystemMinutes: 360 },
      });

      const settingsSearch = await fetch(`${server.url}/api/search?q=settings`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(settingsSearch.status).toBe(200);
      const settingsResults = (await settingsSearch.json()) as { hits: unknown[] };
      expect(settingsResults.hits[0]).toMatchObject({
        id: 'builtin:settings',
        title: 'Settings',
        subtitle: 'Commander Settings',
      });

      const displaysSearch = await fetch(`${server.url}/api/search?q=displays`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(displaysSearch.status).toBe(200);
      const displaysResults = (await displaysSearch.json()) as { hits: unknown[] };
      expect(displaysResults.hits[0]).toMatchObject({
        id: 'extension:builtin:macos-system:open-displays-settings',
        title: 'Displays Settings',
        subtitle: 'macOS System',
        kind: 'system',
        extensionId: 'builtin:macos-system',
        commandName: 'open-displays-settings',
      });

      const calculationSearch = await fetch(`${server.url}/api/search?q=${encodeURIComponent('256*2')}`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(calculationSearch.status).toBe(200);
      const calculationResults = (await calculationSearch.json()) as { hits: unknown[] };
      expect(calculationResults.hits[0]).toMatchObject({
        id: 'builtin:calculator:result',
        kind: 'calculator',
        title: '512',
        calculation: {
          expression: '256*2',
          result: '512',
          label: 'Product',
          resultWords: 'Five Hundred Twelve',
        },
        actions: [
          expect.objectContaining({ id: 'copy-result', title: 'Copy Answer' }),
          expect.objectContaining({ id: 'copy-expression', title: 'Copy Expression' }),
        ],
      });

      const streamedCalculation = await fetch(
        `${server.url}/api/search/stream?q=${encodeURIComponent('6*7')}`,
        { headers: { 'x-commander-session': server.token } },
      );
      const calculationEvents = await streamEvents(streamedCalculation);
      expect(calculationEvents[0]).toMatchObject({
        phase: 'catalog',
        complete: false,
        hits: [expect.objectContaining({ kind: 'calculator', title: '42' })],
      });
      const finalCalculationEvent = calculationEvents.at(-1);
      expect(finalCalculationEvent).toMatchObject({ complete: true });
      expect(finalCalculationEvent?.hits[0]).toMatchObject({ kind: 'calculator', title: '42' });

      const extensionSettings = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'builtin:extensions',
          actionId: 'open-settings',
          query: 'extension prefs',
        }),
      });
      expect(extensionSettings.status).toBe(200);
      expect(await extensionSettings.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'settings.open', params: { tab: 'extensions' } },
      });
      expect(
        JSON.parse(await readFile(path.join(temporary, 'data', 'state.json'), 'utf8')).searchPreferences,
      ).toEqual([
        expect.objectContaining({
          query: 'extension prefs',
          itemId: 'builtin:extensions',
          actionId: 'open-settings',
          count: 1,
        }),
      ]);

      const copyCalculation = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'builtin:calculator:result',
          actionId: 'copy-result',
          query: '256*2',
        }),
      });
      expect(copyCalculation.status).toBe(200);
      expect(await copyCalculation.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'clipboard.write', params: { text: '512' } },
        dismissLauncher: true,
      });

      const accountSettings = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({ itemId: 'builtin:accounts', actionId: 'open-settings' }),
      });
      expect(accountSettings.status).toBe(200);
      expect(await accountSettings.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'settings.open', params: { tab: 'account' } },
      });

      const indexingSettings = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({ itemId: 'builtin:indexing', actionId: 'open-settings' }),
      });
      expect(indexingSettings.status).toBe(200);
      expect(await indexingSettings.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'settings.open', params: { tab: 'search' } },
      });

      const activitySearch = await fetch(`${server.url}/api/search?q=commander%20cpu`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(activitySearch.status).toBe(200);
      expect((await activitySearch.json()) as { hits: unknown[] }).toMatchObject({
        hits: expect.arrayContaining([
          expect.objectContaining({
            id: 'builtin:activity',
            title: 'Commander Activity',
          }),
        ]),
      });

      const activitySettings = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({ itemId: 'builtin:activity', actionId: 'open-settings' }),
      });
      expect(activitySettings.status).toBe(200);
      expect(await activitySettings.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'settings.open', params: { tab: 'activity' } },
      });

      const indexSearch = await fetch(`${server.url}/api/search?q=index%20now`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(indexSearch.status).toBe(200);
      expect((await indexSearch.json()) as { hits: unknown[] }).toMatchObject({
        hits: expect.arrayContaining([
          expect.objectContaining({
            id: 'extension:builtin:commander:index-now',
            title: 'Index Now',
          }),
        ]),
      });

      const indexCommands = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'extension:builtin:commander:index-commands',
          actionId: 'run',
        }),
      });
      expect(indexCommands.status).toBe(202);
      expect(await indexCommands.json()).toEqual({
        ok: true,
        notice: 'Indexing commands…',
      });

      const invalidIndexScope = await fetch(`${server.url}/api/index`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({ scope: 'secrets' }),
      });
      expect(invalidIndexScope.status).toBe(400);

      const exitSearch = await fetch(`${server.url}/api/search?q=exit`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(exitSearch.status).toBe(200);
      const exitResults = (await exitSearch.json()) as { hits: Array<{ id: string }> };
      expect(exitResults.hits).toContainEqual(
        expect.objectContaining({
          id: 'extension:builtin:commander:close-commander',
          title: 'Close Commander',
          subtitle: 'Commander',
          extensionId: 'builtin:commander',
          commandName: 'close-commander',
        }),
      );

      const closeCommander = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'extension:builtin:commander:close-commander',
          actionId: 'run',
        }),
      });
      expect(closeCommander.status).toBe(200);
      expect(await closeCommander.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'application.quit' },
      });

      const closeWindow = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'extension:builtin:commander:close-commander-window',
          actionId: 'run',
        }),
      });
      expect(closeWindow.status).toBe(200);
      expect(await closeWindow.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'launcher.hide' },
      });

      const openCommander = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'extension:builtin:commander:open-commander',
          actionId: 'run',
        }),
      });
      expect(openCommander.status).toBe(200);
      expect(await openCommander.json()).toEqual({
        ok: true,
        nativeRequest: { method: 'launcher.show' },
      });

      const emojiSearch = await fetch(`${server.url}/api/search?q=emoji`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(emojiSearch.status).toBe(200);
      const emojiResults = (await emojiSearch.json()) as { hits: Array<{ id: string }> };
      expect(emojiResults.hits[0]).toMatchObject({
        id: 'extension:builtin:emoji-symbols:search-emoji-symbols',
        title: 'Search Emoji & Symbols',
        subtitle: 'Emoji & Symbols',
        extensionId: 'builtin:emoji-symbols',
        commandName: 'search-emoji-symbols',
      });

      const openEmojiPicker = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'extension:builtin:emoji-symbols:search-emoji-symbols',
          actionId: 'run',
        }),
      });
      expect(openEmojiPicker.status).toBe(200);
      expect(await openEmojiPicker.json()).toEqual({
        ok: true,
        view: { id: 'emoji-symbols' },
      });

      const accessibilitySearch = await fetch(`${server.url}/api/search?q=accessibility`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(accessibilitySearch.status).toBe(200);
      const accessibilityResults = (await accessibilitySearch.json()) as {
        hits: Array<{ id: string }>;
      };
      expect(accessibilityResults.hits).toContainEqual(
        expect.objectContaining({
          id: 'extension:builtin:macos-system:open-accessibility-settings',
          title: 'Accessibility Settings',
          subtitle: 'macOS System',
          kind: 'system',
          extensionId: 'builtin:macos-system',
          commandName: 'open-accessibility-settings',
        }),
      );

      const openAccessibilitySettings = await fetch(`${server.url}/api/execute`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          itemId: 'extension:builtin:macos-system:open-accessibility-settings',
          actionId: 'run',
        }),
      });
      expect(openAccessibilitySettings.status).toBe(200);
      expect(await openAccessibilitySettings.json()).toEqual({
        ok: true,
        nativeRequest: {
          method: 'application.open',
          params: {
            path: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility',
          },
        },
      });

      const rememberedSearch = await fetch(`${server.url}/api/history`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-session': server.token,
        },
        body: JSON.stringify({
          query: '1password',
          command: {
            itemId: 'app:1password',
            actionId: 'open',
            title: '1Password',
            subtitle: '/Applications/1Password.app',
            icon: 'application',
            kind: 'application',
            actionTitle: 'Open',
          },
        }),
      });
      expect(rememberedSearch.status).toBe(200);
      expect(await rememberedSearch.json()).toEqual({
        recentSearches: [
          {
            query: '1password',
            commands: [
              {
                itemId: 'app:1password',
                actionId: 'open',
                title: '1Password',
                subtitle: '/Applications/1Password.app',
                icon: 'application',
                kind: 'application',
                actionTitle: 'Open',
              },
            ],
          },
        ],
      });

      const historyBootstrap = await fetch(`${server.url}/api/bootstrap`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(historyBootstrap.status).toBe(200);
      expect(await historyBootstrap.json()).toMatchObject({
        recentSearches: [
          {
            query: '1password',
            commands: [expect.objectContaining({ itemId: 'app:1password', actionId: 'open' })],
          },
        ],
      });

      const resetSearchCache = await fetch(`${server.url}/api/search/cache`, {
        method: 'DELETE',
        headers: { 'x-commander-session': server.token },
      });
      expect(resetSearchCache.status).toBe(200);

      const streamedSearch = await fetch(`${server.url}/api/search/stream?q=settings`, {
        headers: { 'x-commander-session': server.token },
      });
      expect(streamedSearch.status).toBe(200);
      expect(streamedSearch.headers.get('content-type')).toContain('application/x-ndjson');
      const streamedEvents = (await streamedSearch.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { phase: string; complete: boolean; hits: unknown[] });
      expect(streamedEvents).toMatchObject([
        { phase: 'catalog', complete: false, hits: expect.any(Array) },
        { phase: 'complete', complete: true, hits: expect.any(Array) },
      ]);

      await vi.waitFor(async () => {
        const status = await fetch(`${server!.url}/api/search/cache/status`, {
          headers: { 'x-commander-session': server!.token },
        });
        expect(await status.json()).toMatchObject({
          enabled: true,
          entryCount: 1,
          effectiveDirectory: expect.stringContaining('search-results-v1'),
        });
      });
      const cachedSearch = await fetch(`${server.url}/api/search/stream?q=settings`, {
        headers: { 'x-commander-session': server.token },
      });
      const cachedEvents = (await cachedSearch.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { phase: string; cached: boolean });
      expect(cachedEvents[0]).toMatchObject({ phase: 'cache', cached: true });
      expect(cachedEvents.map((event) => event.phase)).toEqual(['cache', 'complete']);

      const clearedCache = await fetch(`${server.url}/api/search/cache`, {
        method: 'DELETE',
        headers: { 'x-commander-session': server.token },
      });
      expect(clearedCache.status).toBe(200);
      expect(await clearedCache.json()).toMatchObject({
        ok: true,
        status: { entryCount: 0, sizeBytes: 0 },
      });

      const missingClaim = await fetch(`${server.url}/api/native/credentials/claim`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-commander-native': server.nativeToken,
        },
        body: JSON.stringify({ accountId: 'thing-user-1' }),
      });
      expect(missingClaim.status).toBe(404);
      expect(await missingClaim.json()).toEqual({ error: 'No pending credential for this account' });
    } finally {
      await server?.close();
      await rm(temporary, { recursive: true, force: true });
    }
  }, 30_000); // Full server lifecycle and full HTTP/security assertions, not a latency test.

  it('does not replay a stale cache frame across a live catalog revision', async () => {
    const temporary = await mkdtemp(path.join(os.tmpdir(), 'commander-stream-cache-test-'));
    const uiPath = path.join(temporary, 'ui');
    const indexerPath = path.join(temporary, 'fake-indexer.mjs');
    await mkdir(uiPath);
    await writeFile(path.join(uiPath, 'launcher.html'), '<!doctype html><title>Commander test</title>');
    await writeFile(indexerPath, fakeIndexerSource(), { mode: 0o700 });
    await chmod(indexerPath, 0o700);
    vi.stubEnv('COMMANDER_DATA_DIR', path.join(temporary, 'data'));
    vi.stubEnv('COMMANDER_CACHE_DIR', path.join(temporary, 'cache'));

    let server: CommanderServer | undefined;
    try {
      server = await createCommanderServer({
        host: '127.0.0.1',
        port: 0,
        uiPath,
        indexerBinary: indexerPath,
        platform: 'macos',
      });
      const headers = { 'x-commander-session': server.token };
      const first = await fetch(`${server.url}/api/search/stream?q=comm`, { headers });
      // Fresh indexes no longer rescan at startup. Explicitly revise the
      // catalogue while the first streamed query is still in flight.
      const refresh = await fetch(`${server.url}/api/index`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ scope: 'commands' }),
      });
      expect(refresh.ok).toBe(true);
      expect((await streamEvents(first)).at(-1)).toMatchObject({
        phase: 'filesystem',
        complete: true,
      });

      const refined = await fetch(`${server.url}/api/search/stream?q=comma`, { headers });
      const refinedEvents = await streamEvents(refined);
      expect(refinedEvents[0]).toMatchObject({ phase: 'catalog', cached: false, complete: false });
      expect(refinedEvents.map((event) => event.phase)).toEqual(['catalog', 'filesystem']);
      expect(refinedEvents.at(-1)?.hits).toEqual(
        expect.arrayContaining([expect.objectContaining({ title: 'Commander-notes.md', kind: 'file' })]),
      );
    } finally {
      await server?.close();
      await rm(temporary, { recursive: true, force: true });
    }
  });
});

async function streamEvents(response: Response): Promise<StreamEvent[]> {
  expect(response.status).toBe(200);
  return (await response.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as StreamEvent);
}

interface StreamEvent {
  phase: string;
  cached: boolean;
  complete: boolean;
  hits: Array<{ title: string; kind: string }>;
}

function fakeIndexerSource(): string {
  return `#!/usr/bin/env node
import { createInterface } from 'node:readline';
const now = Date.now();
const status = {
  schemaVersion: 3,
  totalRecords: 2,
  databaseSizeBytes: 1024,
  kinds: ['application', 'file', 'directory'].map((kind) => ({
    kind,
    count: kind === 'directory' ? 0 : 1,
    lastIndexedAtMs: now,
    lastDurationMs: 1,
  })),
};
const application = {
  path: '/Applications/Fixture.app',
  name: 'Fixture.app',
  parent: '/Applications',
  kind: 'application',
  score: 100,
};
const file = {
  path: '/tmp/Commander-notes.md',
  name: 'Commander-notes.md',
  parent: '/tmp',
  kind: 'file',
  score: 100,
};
createInterface({ input: process.stdin }).on('line', (line) => {
  const request = JSON.parse(line);
  const reply = (result) => process.stdout.write(JSON.stringify({ id: request.id, ok: true, result }) + '\\n');
  if (request.operation === 'status') return reply(status);
  if (request.operation === 'lookup') return reply(null);
  if (request.operation === 'index') {
    return reply({
      startedAtMs: now,
      completedAtMs: now,
      durationMs: 0,
      indexed: 0,
      skipped: 0,
      errors: 0,
      sources: [],
      status,
      resources: {
        effective: {
          logicalCpuCount: 1,
          workerThreads: 1,
          maxOpenDirectories: 1,
          maxCpuPercent: 100,
          maxMemoryMiB: 128,
          channelCapacity: 1,
          sqliteCacheKib: 1024,
        },
        cpuTimeMs: 0,
        averageCpuPercent: 0,
        peakMemoryBytes: 0,
        throttledMs: 0,
        memoryChecks: 0,
      },
    });
  }
  const query = request.request?.query ?? '';
  const records = query ? [file] : [application];
  // Hold the first search open: the catalog refresh must land while it is in flight, even on a busy Mac.
  setTimeout(() => reply({ records }), query === 'comm' ? 2000 : query ? 200 : 0);
});
`;
}

it('finds app menu items sent by the native host, chooses them, and never saves them to the search cache', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'commander-menus-test-'));
  vi.stubEnv('COMMANDER_DATA_DIR', path.join(temporary, 'data'));
  vi.stubEnv('COMMANDER_CACHE_DIR', path.join(temporary, 'cache'));
  let server: CommanderServer | undefined;
  try {
    server = await createCommanderServer({
      host: '127.0.0.1',
      port: 0,
      uiPath: temporary,
      platform: 'linux',
    });
    const { url, token, nativeToken } = server;
    const call = async (method: string, route: string, body?: unknown, header = 'x-commander-session') =>
      fetch(`${url}${route}`, {
        method,
        headers: {
          'content-type': 'application/json',
          [header]: header === 'x-commander-native' ? nativeToken : token,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const route = '/api/native/application-menus';
    const notes = {
      pid: 4242,
      name: 'Notes',
      bundlePath: '/System/Applications/Notes.app',
      menus: [['File', 'Zebra Folder']],
    };
    expect((await call('PUT', route, notes)).status).toBe(401);
    expect((await call('PUT', route, { ...notes, menus: ['File'] }, 'x-commander-native')).status).toBe(400);
    expect((await call('PUT', route, notes, 'x-commander-native')).status).toBe(200);

    const find = async () => {
      const response = await call('GET', '/api/search?q=zebra%20folder');
      return ((await response.json()) as { hits: { id: string; title: string }[] }).hits;
    };
    const [hit] = await find();
    expect(hit).toMatchObject({ title: 'Zebra Folder', subtitle: 'Notes › File' });
    const choice = { itemId: hit!.id, actionId: 'run', query: 'zebra' };
    expect(await (await call('POST', '/api/execute', choice)).json()).toEqual({
      ok: true,
      nativeRequest: {
        method: 'application.chooseMenuItem',
        params: { pid: 4242, bundlePath: notes.bundlePath, menuPath: ['File', 'Zebra Folder'] },
      },
    });
    await call('GET', '/api/search/cache/status');
    for (const file of await readdir(path.join(temporary, 'cache'), { recursive: true, withFileTypes: true }))
      if (file.isFile())
        expect(await readFile(path.join(file.parentPath, file.name), 'utf8')).not.toContain('Zebra Folder');

    const { settings } = (await (await call('GET', '/api/bootstrap')).json()) as { settings: object };
    await call('PUT', '/api/settings', { ...settings, searchApplicationMenus: false });
    expect(await (await call('GET', route, undefined, 'x-commander-native')).json()).toEqual({
      enabled: false,
    });
    await call('PUT', route, notes, 'x-commander-native');
    expect((await find()).map(({ title }) => title)).not.toContain('Zebra Folder');
    expect((await call('POST', '/api/execute', choice)).status).toBe(409);
  } finally {
    await server?.close();
    await rm(temporary, { recursive: true, force: true });
  }
}, 30_000);
