import assert from 'node:assert/strict';
import test from 'node:test';
import { readShowUserBadges, USER_BADGES_PREFERENCE_KEY, writeShowUserBadges } from './userBadgePreferences';

test('badges show by default, and the choice is remembered in this browser', () => {
	const values = new Map<string, string>();
	const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
	assert.equal(readShowUserBadges(storage), true);
	writeShowUserBadges(false, storage);
	assert.equal(values.get(USER_BADGES_PREFERENCE_KEY), 'off');
	assert.equal(readShowUserBadges(storage), false);
	writeShowUserBadges(true, storage);
	assert.equal(readShowUserBadges(storage), true);
});

test('with storage unavailable the tab still keeps the choice', () => {
	writeShowUserBadges(false, null);
	assert.equal(readShowUserBadges(null), false);
	writeShowUserBadges(true, null);
	assert.equal(readShowUserBadges(null), true);
});
