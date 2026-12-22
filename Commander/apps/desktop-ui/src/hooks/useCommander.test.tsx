// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { SearchHit } from '@commander/protocol';
import { DEFAULT_SETTINGS } from '@commander/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { api } from '../lib/api.js';
import { hideLauncher, nativeRequest } from '../lib/nativeBridge.js';
import { useCommander } from './useCommander.js';

vi.mock('../lib/api.js', () => ({
  api: {
    bootstrap: vi.fn(),
    streamSearch: vi.fn(),
    indexingStatus: vi.fn(),
    addRecentSearch: vi.fn(),
    saveSettings: vi.fn(),
    execute: vi.fn(),
    sideload: vi.fn(),
  },
}));
vi.mock('../lib/nativeBridge.js', () => ({
  beginWindowDrag: vi.fn(),
  hideLauncher: vi.fn(async () => undefined),
  nativeBridgeAvailable: vi.fn(() => true),
  nativeRequest: vi.fn(async () => undefined),
}));

const bootstrap = {
  protocolVersion: 1 as const,
  platform: 'macos' as const,
  settings: DEFAULT_SETTINGS,
  accounts: [],
  extensions: [],
  recentSearches: [{ query: 'settings', commands: [] }],
  capabilities: {
    nativeBridge: true,
    globalHotkey: true,
    secureCredentialStore: true,
    openAtLogin: true,
    sideloadPicker: true,
    filesystemIndex: true,
  },
};

describe('useCommander launcher sessions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.bootstrap).mockResolvedValue(bootstrap);
    vi.mocked(api.streamSearch).mockImplementation(async (_query, onEvent) => {
      onEvent({
        type: 'results',
        phase: 'complete',
        hits: [],
        complete: true,
        cached: false,
      });
    });
    vi.mocked(api.indexingStatus).mockResolvedValue({
      available: true,
      running: [],
      totalRecords: 0,
      databaseSizeBytes: 0,
      kinds: [],
      commands: { count: 0 },
      automaticRefresh: { applicationsMinutes: 5, filesystemMinutes: 360 },
      customTimeoutMs: null,
      resourceLimits: DEFAULT_SETTINGS.indexing.resourceLimits,
      timing: { samples: 0 },
      timeoutAttempts: [],
    });
    vi.mocked(api.addRecentSearch).mockImplementation(async (query, command) => ({
      recentSearches: [
        { query, commands: command ? [command] : [] },
        { query: 'settings', commands: [] },
      ],
    }));
    vi.mocked(api.execute).mockResolvedValue({ ok: true });
  });

  afterEach(cleanup);

  it('opens with the search another app asked for', async () => {
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());

    act(() => {
      window.dispatchEvent(new CustomEvent('commander:launcher-opened'));
      window.dispatchEvent(new CustomEvent('commander:search', { detail: '/Users/me/Notes.txt' }));
    });
    expect(result.current.query).toBe('/Users/me/Notes.txt');

    act(() => window.dispatchEvent(new CustomEvent('commander:search', { detail: 42 })));
    expect(result.current.query).toBe('/Users/me/Notes.txt');
  });

  it('saves the previous query, clears it, and shows history when the launcher reopens', async () => {
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());

    act(() => result.current.setQuery('1password'));
    act(() => window.dispatchEvent(new CustomEvent('commander:launcher-opened')));

    expect(result.current.query).toBe('');
    expect(result.current.selectedIndex).toBe(0);
    expect(result.current.actionsOpen).toBe(false);
    await waitFor(() => expect(api.addRecentSearch).toHaveBeenCalledWith('1password', undefined));
    expect(result.current.recentSearches).toEqual([
      { query: '1password', commands: [] },
      { query: 'settings', commands: [] },
    ]);
  });

  it('clears prior-query rows immediately while the next search is pending', async () => {
    const staleHit: SearchHit = {
      id: 'builtin:settings',
      title: 'Commander Settings',
      kind: 'builtin',
      keywords: ['settings'],
      favourite: true,
      actions: [{ id: 'open-settings', title: 'Open Settings' }],
      score: 100,
      matchedRanges: [],
    };
    vi.mocked(api.streamSearch).mockImplementation(async (query, onEvent) => {
      if (!query) {
        onEvent({
          type: 'results',
          phase: 'complete',
          hits: [staleHit],
          complete: true,
          cached: false,
        });
        return;
      }
      await new Promise<void>(() => undefined);
    });
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.hits).toEqual([staleHit]));

    act(() => result.current.setQuery('emoji'));

    expect(result.current.hits).toEqual([]);
    expect(result.current.selectedIndex).toBe(0);
    expect(result.current.searchPending).toBe(true);
    expect(result.current.resultsStale).toBe(true);
  });

  it('keeps an identical cached result frame mounted when the live filesystem frame completes', async () => {
    const originalHit: SearchHit = {
      id: 'builtin:settings',
      title: 'Commander Settings',
      kind: 'builtin',
      keywords: ['settings'],
      favourite: true,
      actions: [{ id: 'open-settings', title: 'Open Settings' }],
      score: 100,
      matchedRanges: [],
    };
    const cachedHit: SearchHit = {
      id: 'file:/tmp/Commander-notes.md',
      title: 'Commander-notes.md',
      subtitle: '/tmp/Commander-notes.md',
      path: '/tmp/Commander-notes.md',
      kind: 'file',
      keywords: ['commander'],
      favourite: false,
      actions: [{ id: 'open', title: 'Open' }],
      score: 200,
      matchedRanges: [],
    };
    let releaseLiveResults: (() => void) | undefined;
    vi.mocked(api.streamSearch).mockImplementation(async (query, onEvent) => {
      if (!query) {
        onEvent({
          type: 'results',
          phase: 'complete',
          hits: [originalHit],
          complete: true,
          cached: false,
        });
        return;
      }
      onEvent({
        type: 'results',
        phase: 'cache',
        hits: [cachedHit],
        complete: false,
        cached: true,
      });
      await new Promise<void>((resolve) => {
        releaseLiveResults = resolve;
      });
      onEvent({
        type: 'results',
        phase: 'filesystem',
        hits: [{ ...cachedHit, matchedRanges: [] }],
        complete: true,
        cached: false,
      });
    });
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.hits).toEqual([originalHit]));

    act(() => result.current.setQuery('commander'));
    await waitFor(() => expect(result.current.hits).toEqual([cachedHit]));
    const cachedFrame = result.current.hits;
    await act(async () => releaseLiveResults?.());
    await waitFor(() => expect(result.current.searchPending).toBe(false));

    expect(result.current.hits).toBe(cachedFrame);
  });

  it('runs a native action and hides the launcher through the shared command executor', async () => {
    vi.mocked(api.execute).mockResolvedValueOnce({
      ok: true,
      nativeRequest: { method: 'application.open', params: { path: '/Applications/Notes.app' } },
    });
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());

    await act(() => result.current.executeCommand('app:/Applications/Notes.app', 'open'));

    expect(api.execute).toHaveBeenCalledWith('app:/Applications/Notes.app', 'open', '');
    expect(nativeRequest).toHaveBeenCalledWith('application.open', {
      path: '/Applications/Notes.app',
    });
    expect(hideLauncher).toHaveBeenCalledOnce();
  });

  it('dismisses after an automatic calculator copy action requests launcher dismissal', async () => {
    vi.mocked(api.execute).mockResolvedValueOnce({
      ok: true,
      nativeRequest: { method: 'clipboard.write', params: { text: '512' } },
      dismissLauncher: true,
    });
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());

    await act(() => result.current.executeCommand('builtin:calculator:result', 'copy-result', '256*2'));

    expect(nativeRequest).toHaveBeenCalledWith('clipboard.write', { text: '512' });
    expect(hideLauncher).toHaveBeenCalledOnce();
  });

  it('opens an enabled local emoji shortcut while HTTP is stalled and ignores its late view reply', async () => {
    const itemId = 'extension:builtin:emoji-symbols:search-emoji-symbols';
    vi.mocked(api.bootstrap).mockResolvedValueOnce({
      ...bootstrap,
      extensions: [{ id: 'builtin:emoji-symbols', name: 'emoji-symbols', title: 'Emoji & Symbols', description: '', version: '1.0.0', source: 'builtin', enabled: true, compatibility: 'native', commands: [{ name: 'search-emoji-symbols', title: 'Search Emoji & Symbols', mode: 'view', disabled: false, keywords: [] }] }],
    });
    let complete!: (value: { ok: true; view: { id: 'emoji-symbols' } }) => void;
    vi.mocked(api.execute).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());
    act(() => window.dispatchEvent(new CustomEvent('commander:command-hotkey', { detail: itemId })));
    expect(result.current.activeView).toBe('emoji-symbols');
    act(() => result.current.setActiveView(null));
    await act(async () => complete({ ok: true, view: { id: 'emoji-symbols' } }));
    expect(result.current.activeView).toBeNull();
    expect(hideLauncher).not.toHaveBeenCalled();
  });

  it('starts a fresh emoji search when the same launcher opens the picker again', async () => {
    const itemId = 'extension:builtin:emoji-symbols:search-emoji-symbols';
    const title = 'Search Emoji & Symbols';
    vi.mocked(api.bootstrap).mockResolvedValueOnce({
      ...bootstrap,
      extensions: [
        {
          id: 'builtin:emoji-symbols',
          name: 'emoji-symbols',
          title: 'Emoji & Symbols',
          description: '',
          version: '1.0.0',
          source: 'builtin',
          enabled: true,
          compatibility: 'native',
          commands: [{ name: 'search-emoji-symbols', title, mode: 'view', disabled: false, keywords: [] }],
        },
      ],
    });
    vi.mocked(api.streamSearch).mockImplementation(async (query, onEvent) => {
      onEvent({
        type: 'results',
        phase: 'complete',
        hits:
          query === 'emoji'
            ? [
                {
                  id: itemId,
                  title,
                  kind: 'extension',
                  keywords: [],
                  favourite: false,
                  actions: [{ id: 'run', title }],
                  score: 1,
                  matchedRanges: [],
                },
              ]
            : [],
        complete: true,
        cached: false,
      });
    });

    render(<App />);
    const launcherSearch = { name: 'Search apps, commands, files and folders' };
    const emojiSearch = { name: 'Search emoji and symbols' };
    const launcherInput = await screen.findByRole('textbox', launcherSearch);
    fireEvent.change(launcherInput, { target: { value: 'emoji' } });
    await screen.findByRole('option', { name: /Search Emoji & Symbols/ });
    fireEvent.keyDown(launcherInput, { key: 'Enter' });

    // The picker is a lazy chunk. Its first load can pass the default 1 s
    // wait when every workspace runs its tests at once.
    const firstInput = await screen.findByRole('textbox', emojiSearch, { timeout: 10_000 });
    fireEvent.change(firstInput, { target: { value: 'red heart' } });
    expect(await screen.findByRole('option', { name: /^red heart,/i })).toBeVisible();
    expect(firstInput).toHaveValue('red heart');
    fireEvent.change(screen.getByRole('combobox', { name: 'Default skin tone' }), { target: { value: '3' } });

    // Native hide keeps the renderer mounted. Its next presentation can
    // deliver both events before React commits an intermediate launcher view.
    act(() => {
      window.dispatchEvent(new CustomEvent('commander:launcher-opened'));
      window.dispatchEvent(new CustomEvent('commander:command-hotkey', { detail: itemId }));
    });

    const reopenedInput = await screen.findByRole('textbox', emojiSearch);
    expect(reopenedInput).toHaveValue('');
    expect(reopenedInput).toHaveFocus();
    expect(screen.getByRole('option', { name: /^grinning face,/i })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Default skin tone' })).toHaveValue('3');
    fireEvent.change(reopenedInput, { target: { value: 'blue heart' } });
    expect(await screen.findByRole('option', { name: /^blue heart,/i })).toBeVisible();

    fireEvent.keyDown(reopenedInput, { key: 'Escape' });
    const normalInput = await screen.findByRole('textbox', launcherSearch);
    expect(normalInput).toHaveValue('');
    fireEvent.change(normalInput, { target: { value: 'emoji' } });
    const command = await screen.findByRole('option', { name: /Search Emoji & Symbols/, selected: true });
    await waitFor(() => expect(command).toHaveAttribute('aria-disabled', 'false'));
    // Exercise the result row's normal open action once this search is ready.
    fireEvent.doubleClick(command);
    expect(await screen.findByRole('textbox', emojiSearch)).toHaveValue('');
  });

  it('does not locally open a disabled emoji extension while HTTP is stalled', async () => {
    vi.mocked(api.bootstrap).mockResolvedValueOnce({
      ...bootstrap,
      extensions: [{ id: 'builtin:emoji-symbols', name: 'emoji-symbols', title: 'Emoji & Symbols', description: '', version: '1.0.0', source: 'builtin', enabled: false, compatibility: 'native', commands: [{ name: 'search-emoji-symbols', title: 'Search Emoji & Symbols', mode: 'view', disabled: false, keywords: [] }] }],
    });
    vi.mocked(api.execute).mockImplementationOnce(() => new Promise(() => undefined));
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());
    act(() => window.dispatchEvent(new CustomEvent('commander:command-hotkey', { detail: 'extension:builtin:emoji-symbols:search-emoji-symbols' })));
    expect(result.current.activeView).toBeNull();
  });

  it('executes a registered command hotkey event and opens its Commander view', async () => {
    const itemId = 'extension:builtin:emoji-symbols:search-emoji-symbols';
    vi.mocked(api.execute).mockResolvedValueOnce({
      ok: true,
      view: { id: 'emoji-symbols' },
    });
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());

    act(() => window.dispatchEvent(new CustomEvent('commander:command-hotkey', { detail: itemId })));

    await waitFor(() => expect(api.execute).toHaveBeenCalledWith(itemId, 'run', ''));
    await waitFor(() => expect(result.current.activeView).toBe('emoji-symbols'));
    expect(hideLauncher).not.toHaveBeenCalled();
  });

  it('ignores a delayed view response after the launcher opens a new session', async () => {
    let complete!: (value: { ok: true; view: { id: 'emoji-symbols' } }) => void;
    vi.mocked(api.execute).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const { result } = renderHook(() => useCommander());
    await waitFor(() => expect(result.current.bootstrap).not.toBeNull());

    act(() => {
      window.dispatchEvent(
        new CustomEvent('commander:command-hotkey', { detail: 'extension:builtin:emoji-symbols:search-emoji-symbols' }),
      );
      window.dispatchEvent(new CustomEvent('commander:launcher-opened'));
    });

    await act(async () => complete({ ok: true, view: { id: 'emoji-symbols' } }));
    expect(result.current.activeView).toBeNull();
  });
});
