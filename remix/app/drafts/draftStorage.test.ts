import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { useAccountDraft } from './useAccountDraft';

// The real composer hook, captured from one render: a draft is stored on the
// device at once, before any network save.
test('a draft saves in a store that a cache filled', () => {
	const quota = 50_000;
	const items = new Map<string, string>();
	const used = () => [...items].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
	const localStorage = {
		get length() { return items.size; },
		key: (index: number) => [...items.keys()][index] ?? null,
		getItem: (key: string) => items.get(key) ?? null,
		removeItem: (key: string) => void items.delete(key),
		setItem: (key: string, value: string) => {
			const old = items.has(key) ? key.length + items.get(key)!.length : 0;
			if (used() - old + key.length + value.length > quota) throw Object.assign(new Error('full'), { name: 'QuotaExceededError', code: 22 });
			items.set(key, value);
		}
	};
	(globalThis as any).window = { localStorage };
	const other = 'tt-account-draft::synthetic:post:reply:1';
	items.set(other, '{"kept":true}');
	const cache = 'tt-admin-ci-control-v1:synthetic';
	items.set(cache, 'x'.repeat(quota - used() - cache.length));

	let draft!: ReturnType<typeof useAccountDraft>;
	const Composer = () => {
		draft = useAccountDraft({ actor: 'synthetic', context: 'post:new:', surface: 'post', onRestore: () => {} });
		return null;
	};
	renderToString(React.createElement(Composer));
	draft.capture({ name: 'n', context: 'post:new:', surface: 'post', snapshot: '{"text":"typed words"}', attachmentIds: [] }, true, true);

	assert.match(items.get('tt-account-draft::synthetic:post:new:') ?? '', /typed words/);
	assert.equal(items.has(cache), false);
	assert.equal(items.get(other), '{"kept":true}');
});
