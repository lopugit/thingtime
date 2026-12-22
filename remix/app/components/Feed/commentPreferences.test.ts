import assert from 'node:assert/strict';
import test from 'node:test';
import {
	COMMENT_INITIAL_COUNTS,
	COMMENT_PREFERENCES_KEY,
	DEFAULT_COMMENT_PREFERENCES,
	commentsStartOpen,
	normalizeCommentPreferences,
	readCommentPreferences,
	writeCommentPreferences
} from './commentPreferences';

const memoryStorage = (initial: Record<string, string> = {}) => {
	const values = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => (values.has(key) ? values.get(key)! : null),
		setItem: (key: string, value: string) => void values.set(key, value),
		values
	};
};

test('comments open by default, showing the existing first page of five', () => {
	assert.deepEqual(DEFAULT_COMMENT_PREFERENCES, { openByDefault: true, initialCount: 5, fullEditor: true });
	assert.deepEqual(readCommentPreferences(memoryStorage()), DEFAULT_COMMENT_PREFERENCES, 'a fresh browser opens comments');
	assert.equal(commentsStartOpen({ preferences: DEFAULT_COMMENT_PREFERENCES }), true, 'a feed card opens its conversation without a click');
});

test('turning the preference off keeps feed cards closed, but conversation pages and expand-all still open', () => {
	const closed = { ...DEFAULT_COMMENT_PREFERENCES, openByDefault: false };
	assert.equal(commentsStartOpen({ preferences: closed }), false);
	assert.equal(commentsStartOpen({ preferences: closed, conversationPage: true }), true, '/post/:id, /media/:id and Thing discussions always open');
	assert.equal(commentsStartOpen({ preferences: closed, expandAll: true }), true, 'the subspace "expand all comments" view still opens');
});

test('normalizing keeps only known values and falls back per field', () => {
	assert.deepEqual(normalizeCommentPreferences({ openByDefault: false, initialCount: 3, fullEditor: false }), { openByDefault: false, initialCount: 3, fullEditor: false });
	assert.deepEqual(normalizeCommentPreferences({ openByDefault: 'false', initialCount: 7, fullEditor: 'false' }), DEFAULT_COMMENT_PREFERENCES, 'strings and unlisted counts are rejected');
	assert.deepEqual(normalizeCommentPreferences({ initialCount: '10' }), { openByDefault: true, initialCount: 10, fullEditor: true }, 'a stored numeric string is a listed count');
	for (const value of [null, undefined, [], 'open', 42]) assert.deepEqual(normalizeCommentPreferences(value), DEFAULT_COMMENT_PREFERENCES);
	for (const count of COMMENT_INITIAL_COUNTS) assert.equal(normalizeCommentPreferences({ initialCount: count }).initialCount, count);
});

test('a write round-trips through storage and survives corrupt or blocked storage', () => {
	const storage = memoryStorage();
	assert.deepEqual(writeCommentPreferences({ openByDefault: false }, storage), { openByDefault: false, initialCount: 5, fullEditor: true });
	assert.deepEqual(writeCommentPreferences({ initialCount: 2, fullEditor: false }, storage), { openByDefault: false, initialCount: 2, fullEditor: false }, 'a patch keeps the other field');
	assert.deepEqual(JSON.parse(storage.values.get(COMMENT_PREFERENCES_KEY)!), { openByDefault: false, initialCount: 2, fullEditor: false });
	assert.deepEqual(readCommentPreferences(storage), { openByDefault: false, initialCount: 2, fullEditor: false });

	assert.deepEqual(readCommentPreferences(memoryStorage({ [COMMENT_PREFERENCES_KEY]: '{' })), DEFAULT_COMMENT_PREFERENCES, 'corrupt JSON falls back to open');

	const blocked = {
		getItem: () => {
			throw new Error('blocked');
		},
		setItem: () => {
			throw new Error('blocked');
		}
	};
	writeCommentPreferences({ openByDefault: false, initialCount: 3 }, blocked);
	assert.deepEqual(readCommentPreferences(blocked), { openByDefault: false, initialCount: 3, fullEditor: true }, 'this tab keeps the choice in memory when storage is unavailable');
});
