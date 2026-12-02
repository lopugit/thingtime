import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node executes this TypeScript test directly and requires the .ts extension.
import { classifyMentionField, findActiveMention, placeMentionDropdown, rankMentionCandidates, replaceActiveMention, type MentionFieldDescriptor } from './mentionInput.ts';
// @ts-ignore see above
import { extractMentionUsernames } from './mentions.ts';

const field = (overrides: Partial<MentionFieldDescriptor> = {}): MentionFieldDescriptor => ({
	tagName: 'TEXTAREA',
	type: '',
	readOnly: false,
	disabled: false,
	isContentEditable: false,
	autocomplete: '',
	inputMode: '',
	role: '',
	ariaAutocomplete: '',
	hasDatalist: false,
	labels: 'Message',
	fontFamily: 'Inter, system-ui, sans-serif',
	optedOut: false,
	...overrides
});

test('the active mention is the word-start @query ending at the caret', () => {
	assert.deepEqual(findActiveMention('@b'), { start: 0, query: 'b' });
	assert.deepEqual(findActiveMention('hey @bo'), { start: 4, query: 'bo' });
	assert.deepEqual(findActiveMention('cc (@rick.dec'), { start: 4, query: 'rick.dec' });
	assert.deepEqual(findActiveMention('line one\n@al'), { start: 9, query: 'al' });
	// a bare `@` waits for one name character
	assert.equal(findActiveMention('hey @'), null);
	// emails, mid-word @, finished mentions and other text never open the dropdown
	for (const text of ['me@example', 'abc@d', 'hey @bob ', 'no mention', '', '#tag@bob']) assert.equal(findActiveMention(text), null, text);
});

test('only the window before the caret is scanned, with identical results in huge fields', () => {
	const long = 'word '.repeat(50_000);
	assert.deepEqual(findActiveMention(`${long}@bo`), { start: long.length, query: 'bo' });
	// a 64-character name right at the window edge still keeps its boundary
	const name = 'a'.repeat(64);
	assert.deepEqual(findActiveMention(`${long}@${name}`), { start: long.length, query: name });
	assert.equal(findActiveMention(`${long.trimEnd()}x@${name}`), null);
	// too long to be a name: never a mention, however much text precedes it
	assert.equal(findActiveMention(`${long}@${'a'.repeat(65)}`), null);
	assert.equal(findActiveMention(`@${'a'.repeat(65)}`), null);
});

test('replacing the typed query inserts @username and one separating space', () => {
	const at = findActiveMention('hi @bo')!;
	const result = replaceActiveMention('hi @bo', at.start, 6, 'bobby')!;
	assert.equal(result.value, 'hi @bobby ');
	assert.equal(result.caret, result.value.length);
	assert.deepEqual(extractMentionUsernames(result.value), ['bobby']);
});

test('replacement keeps the text after the caret and never fuses names', () => {
	// caret inside a longer name (`ping @bo|bxyz now`, caret at index 8):
	// the rest of the name is replaced too
	const value = 'ping @bobxyz now';
	const result = replaceActiveMention(value, 5, 8, 'bob')!;
	assert.equal(result.value, 'ping @bob now');
	assert.equal(result.caret, 'ping @bob '.length);
	// existing whitespace after the caret is reused, not doubled
	const spaced = replaceActiveMention('@al\nnext', 0, 3, 'alice')!;
	assert.equal(spaced.value, '@alice\nnext');
	assert.equal(spaced.caret, '@alice\n'.length);
	// trailing punctuation after the name survives, with no space before it
	const comma = replaceActiveMention('@al, hi', 0, 3, 'alice')!;
	assert.equal(comma.value, '@alice, hi');
	assert.equal(comma.caret, '@alice'.length);
	// a sentence-ending period is not part of the name; an interior dot is
	assert.equal(replaceActiveMention('ask @bo. Next', 4, 7, 'bob')!.value, 'ask @bob. Next');
	assert.equal(replaceActiveMention('@ri.deckard!', 0, 3, 'rick.deckard')!.value, '@rick.deckard!');
	assert.deepEqual(extractMentionUsernames(replaceActiveMention('ask @bo. Next', 4, 7, 'bob')!.value), ['bob']);
});

test('replacement refuses names the grammar cannot carry and stale offsets', () => {
	assert.equal(replaceActiveMention('@al', 0, 3, 'has space'), null);
	assert.equal(replaceActiveMention('@al', 0, 3, 'émile'), null);
	assert.equal(replaceActiveMention('@al', 1, 3, 'alice'), null);
	assert.equal(replaceActiveMention('@al', 0, 9, 'alice'), null);
	assert.equal(replaceActiveMention('', 0, 0, 'alice'), null);
});

test('prose fields are mention-aware: textareas, text inputs and rich editors', () => {
	assert.equal(classifyMentionField(field()), 'multiline');
	assert.equal(classifyMentionField(field({ tagName: 'INPUT', type: 'text', labels: 'Bio' })), 'singleline');
	assert.equal(classifyMentionField(field({ tagName: 'INPUT', type: '', labels: 'Caption' })), 'singleline');
	assert.equal(classifyMentionField(field({ tagName: 'DIV', isContentEditable: true, labels: '' })), 'rich');
});

test('credential, identifier, search, code and opted-out fields are excluded', () => {
	const excluded: Array<Partial<MentionFieldDescriptor>> = [
		{ disabled: true },
		{ readOnly: true },
		{ optedOut: true },
		{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
		{ fontFamily: '"Courier New"' },
		{ tagName: 'INPUT', type: 'email' },
		{ tagName: 'INPUT', type: 'password' },
		{ tagName: 'INPUT', type: 'search' },
		{ tagName: 'INPUT', type: 'url' },
		{ tagName: 'INPUT', type: 'number' },
		{ tagName: 'INPUT', type: 'text', autocomplete: 'username' },
		{ tagName: 'INPUT', type: 'text', autocomplete: 'section-login email' },
		{ tagName: 'INPUT', type: 'text', inputMode: 'email' },
		{ tagName: 'INPUT', type: 'text', role: 'combobox' },
		{ tagName: 'INPUT', type: 'text', ariaAutocomplete: 'list' },
		{ tagName: 'INPUT', type: 'text', hasDatalist: true },
		{ tagName: 'INPUT', type: 'text', labels: 'Search people' },
		{ tagName: 'INPUT', type: 'text', labels: 'Filter things…' },
		{ tagName: 'SELECT' },
		{ tagName: 'DIV', isContentEditable: false }
	];
	for (const overrides of excluded) assert.equal(classifyMentionField(field(overrides)), null, JSON.stringify(overrides));
	// a search-ish label only excludes single-line inputs; a message textarea
	// whose placeholder mentions searching still gets suggestions
	assert.equal(classifyMentionField(field({ labels: 'Ask Lopu to search for…' })), 'multiline');
});

test('suggestions put people the viewer knows first, dedupe, skip self and unmentionable names', () => {
	const person = (id: string, username: string, displayName: string | null = null) => ({ id, username, displayName, avatarUrl: null });
	const known = [person('f1', 'zoe', 'Bob Zoe'), person('f2', 'bobby', 'Robert'), person('f3', 'carol', 'Carol')];
	const searched = [person('s1', 'bob', 'Bob'), person('f2', 'bobby', 'Robert'), person('me', 'bobself'), person('s2', 'has space'), person('s3', 'robert', 'Bobbie R')];
	const ranked = rankMentionCandidates('Bob', known, searched, 'me', 10).map((candidate) => candidate.username);
	// known username-prefix, known display-word match, then searched by match quality
	assert.deepEqual(ranked, ['bobby', 'zoe', 'bob', 'robert']);
	assert.deepEqual(rankMentionCandidates('bob', known, searched, 'me', 2).map((candidate) => candidate.username), ['bobby', 'zoe']);
	assert.deepEqual(rankMentionCandidates('', known, searched, 'me', 6), []);
	// a server hit on a field we were not sent still shows, after textual matches
	assert.deepEqual(rankMentionCandidates('zz', [], [person('s9', 'quiet')], null, 6).map((candidate) => candidate.username), ['quiet']);
	// known people never match on nothing
	assert.deepEqual(rankMentionCandidates('zz', known, [], null, 6), []);
});

test('the dropdown opens under the caret, flips above near the bottom and clamps horizontally', () => {
	const viewport = { width: 400, height: 800 };
	const dropdown = { width: 260, height: 240 };
	const below = placeMentionDropdown({ left: 20, top: 100, bottom: 120 }, viewport, dropdown);
	assert.deepEqual(below, { left: 20, top: 124, bottom: null, maxHeight: 800 - 120 - 4 - 8 });
	// a composer docked at the bottom: not enough room below → above the caret
	const above = placeMentionDropdown({ left: 300, top: 760, bottom: 780 }, viewport, dropdown);
	assert.equal(above.top, null);
	assert.equal(above.bottom, 800 - 760 + 4);
	assert.equal(above.left, 400 - 260 - 8);
	// never past the left edge either
	assert.equal(placeMentionDropdown({ left: -50, top: 10, bottom: 30 }, viewport, dropdown).left, 8);
});
