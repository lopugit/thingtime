import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

import { fetchThreadInto, forgetCachedThreads, getCachedThread, setCachedThread } from '../components/Feed/threadCache';
import type { PostComment } from '../components/Feed/feedTypes';
import { removeRetiredLocalCaches } from './localCache';
import { clearSignedInCaches } from './signedInCaches';

let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  (globalThis as any).window = {
    localStorage: {
      get length() { return stored.size; },
      key: (index: number) => [...stored.keys()][index] ?? null,
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key)
    }
  };
  forgetCachedThreads();
});

const reply = (id: string) => ({ id, text: id, tags: [] }) as unknown as PostComment;
const saved = () => new Promise((resolve) => setTimeout(resolve, 300));

test('a cached thread belongs to the viewer who read it', async () => {
  setCachedThread('a', 'thread', [reply('for-a')]);
  assert.equal(getCachedThread('b', 'thread'), null);
  assert.equal(getCachedThread(undefined, 'thread'), null);
  setCachedThread('b', 'thread', [reply('for-b')]);
  await saved();
  forgetCachedThreads(); // a reload reads the stored copies
  assert.deepEqual(getCachedThread('a', 'thread')?.map((entry) => entry.id), ['for-a']);
  assert.deepEqual(getCachedThread('b', 'thread')?.map((entry) => entry.id), ['for-b']);
});

test('two viewers never share one thread request', async () => {
  let calls = 0;
  const api = { v1: { things: { get: async () => ({ post: { comments: [reply(`call-${++calls}`)] } }) } } };
  const [a, b] = await Promise.all([fetchThreadInto(api, 'a', 'thread'), fetchThreadInto(api, 'b', 'thread')]);
  assert.equal(calls, 2);
  assert.notDeepEqual(a, b);
});

test('logout deletes what the account read and keeps choices and drafts', async () => {
  setCachedThread('a', 'thread', [reply('one')]);
  const gone = ['tt-threads:a', 'tt-connections-posts:a:all', 'tt-thing-v2-a', 'tt-thing-old', 'tt-saved-a', 'tt-notif-history-a',
    'tt-page-source:a', 'tt-component-family-a', 'tt-schema-things-a', 'tt-user-badges:a', 'tt-messenger-msgs:a:1', 'tt-explore-a',
    'tt-activity-a', 'tt-quickswitch-a', 'tt-onthisday-a', 'tt-passkeys:a', 'tt-sign-in-aliases:a', 'tt-domains:a', 'tt-lopu-chats-a'];
  const kept = ['tt-thing-data-view', 'tt-thing-nested-indent', 'tt-theme-vars', 'tt-things-v2-a', 'tt-account-draft:o:a', 'tt-account-hints'];
  for (const key of [...gone, ...kept]) stored.set(key, '{}');
  clearSignedInCaches();
  assert.deepEqual([...stored.keys()], kept);
  assert.equal(getCachedThread('a', 'thread'), null);
  await saved(); // the write that was still queued
  assert.deepEqual([...stored.keys()], kept);
});

test('the start-up step removes the copies that no account owned', () => {
  for (const key of ['tt-thread-cache', 'tt-connections-feed:all', 'tt-threads:a', 'tt-connections-posts:a:all']) stored.set(key, '{}');
  removeRetiredLocalCaches();
  assert.deepEqual([...stored.keys()], ['tt-threads:a', 'tt-connections-posts:a:all']);
});
