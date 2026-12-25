import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

mock.module('../../api/utils/capabilities/requireCapability.client.ts', { namedExports: { requireThingtimeCapability: async () => {} } });
const stored = new Map<string, unknown>();
mock.module('../../hooks/localCache.ts', { namedExports: { readLocalCache: (key: string) => stored.get(key) ?? null, writeLocalCache: (key: string, value: unknown) => void stored.set(key, value) } });
(globalThis as any).window = Object.assign(new EventTarget(), { location: { origin: 'https://example.test' } });

const { isNoticeMuted, refreshNotificationMutes, turnOnNotices } = await import('./notificationMutes.client');

const row = { id: 'one', surface: 'notification', type: 'comment', subType: null, actorId: null, label: null, actorName: null, createdAt: '2026-12-25T00:00:00.000Z' };
const comment = { surface: 'notification', type: 'comment', subType: null, actorId: null } as const;
const reply = (body: unknown) => new Response(JSON.stringify({ ok: true, ...(body as object) }));

for (const which of [['one'], 'all'] as const) {
	test(`a list read during the delete does not bring the rows back (${which})`, async () => {
		let finish = () => {};
		(globalThis as any).fetch = async (_url: string, init: RequestInit) => {
			if (init.method !== 'DELETE') return reply({ mutes: [row], nextCursor: null });
			await new Promise<void>((resolve) => (finish = resolve));
			return reply({ removed: 1 });
		};
		await refreshNotificationMutes('ana');
		assert.equal(isNoticeMuted('ana', comment), true);

		const turnedOn = turnOnNotices('ana', which === 'all' ? 'all' : [...which]);
		assert.equal(isNoticeMuted('ana', comment), false, 'off the screen at once');
		await refreshNotificationMutes('ana');
		finish();
		await turnedOn;
		assert.equal(isNoticeMuted('ana', comment), false);
	});
}
