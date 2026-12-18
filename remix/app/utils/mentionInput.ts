// Field-agnostic @mention typing helpers for the app-wide autocomplete
// (components/Mentions/MentionAutocompleteHost.tsx). Everything here is pure —
// string maths and a plain field descriptor — so the same rules can be tested
// without a DOM and shared by every editable surface: textareas, single-line
// inputs and contenteditable editors (Editor.js blocks, Builder rich text).
//
// The grammar is NOT redefined here: detection uses the shared in-progress
// pattern from ~/utils/mentions (the module the server parses notifications
// with and the renderers linkify with), so the dropdown can only ever offer
// what would actually tokenize once the text is saved.

import { ACTIVE_MENTION_QUERY_PATTERN, isMentionableUsername } from './mentions';

export type ActiveMentionQuery = {
	// index of the `@` in the text the caller passed
	start: number;
	// the typed name so far, without the `@`
	query: string;
};

// The in-progress mention ending exactly at the caret, given the text BEFORE
// the caret. Same word-start rule as the saved grammar, so `a@b` (an email)
// and mid-word `@`s never open the dropdown.
// A boundary character + `@` + at most 64 name characters: nothing further
// back can be part of the mention being typed, so a huge field costs the same
// per keystroke as a short one. (The `^` alternative can only match at the
// tail's start when the tail IS the whole text — a 64-character query puts the
// `@` at tail index 1 at the earliest, its boundary character at index 0.)
const ACTIVE_MENTION_WINDOW = 66;

export const findActiveMention = (textBeforeCaret: string): ActiveMentionQuery | null => {
	if (!textBeforeCaret) return null;
	const tail = textBeforeCaret.length > ACTIVE_MENTION_WINDOW ? textBeforeCaret.slice(-ACTIVE_MENTION_WINDOW) : textBeforeCaret;
	if (!tail.includes('@')) return null;
	const match = tail.match(ACTIVE_MENTION_QUERY_PATTERN);
	if (!match) return null;
	return { start: textBeforeCaret.length - match[2].length - 1, query: match[2] };
};

export type MentionReplacement = {
	// the full new field value
	value: string;
	// caret offset after the inserted mention (and its trailing space)
	caret: number;
	// the exact text that replaced value.slice(start, end)
	inserted: string;
	start: number;
	end: number;
};

const NAME_CHAR = /[A-Za-z0-9_-]/;

// Replace the typed `@partial` (value.slice(start, caret)) with `@username`.
// At the end of the text one separating space follows so the author can keep
// typing; existing whitespace or punctuation after the name is kept as is
// (`@al|, hi` → `@alice, hi`). When the caret sits inside a longer name (the
// author went back to fix `@bo|b`), the rest of that name is replaced too, so
// the result never fuses into `@bobbyb`; a dot is only part of the name when
// another name character follows it, exactly like the saved grammar, so a
// sentence-ending period survives. Returns null for a username the shared
// grammar could never tokenize back out of the text.
export const replaceActiveMention = (value: string, start: number, caret: number, username: string): MentionReplacement | null => {
	if (!isMentionableUsername(username)) return null;
	if (start < 0 || start >= value.length || value[start] !== '@' || caret < start + 1 || caret > value.length) return null;
	let end = caret;
	while (end < value.length && (NAME_CHAR.test(value[end]) || (value[end] === '.' && NAME_CHAR.test(value[end + 1] || '')))) end += 1;
	const atEnd = end >= value.length;
	const followedBySpace = !atEnd && /\s/.test(value[end]);
	const inserted = `@${username}${atEnd ? ' ' : ''}`;
	const next = value.slice(0, start) + inserted + value.slice(end);
	return { value: next, caret: start + inserted.length + (followedBySpace ? 1 : 0), inserted, start, end };
};

export type MentionFieldKind = 'multiline' | 'singleline' | 'rich';

// Everything the eligibility rule needs about an element, read once by the
// host from the live DOM (see describeMentionField there).
export type MentionFieldDescriptor = {
	tagName: string;
	// input type attribute (lowercased); '' when absent
	type: string;
	readOnly: boolean;
	disabled: boolean;
	isContentEditable: boolean;
	// autocomplete / inputmode / role / aria-autocomplete / list attributes
	autocomplete: string;
	inputMode: string;
	role: string;
	ariaAutocomplete: string;
	hasDatalist: boolean;
	// placeholder + aria-label + name + id, for the search-box heuristic
	labels: string;
	// computed font-family — monospaced fields are code, not prose
	fontFamily: string;
	// an ancestor (or the field) opts out with data-tt-mentions="off", or sits
	// inside a code editor (Monaco, CodeMirror, react-simple-code-editor)
	optedOut: boolean;
};

const PROSE_INPUT_TYPES = new Set(['', 'text']);
// Browser autofill tokens that mean "this field holds a credential/identifier",
// where an @ is never a mention.
const IDENTIFIER_AUTOCOMPLETE = /\b(username|email|current-password|new-password|one-time-code|tel|url|impp|cc-[a-z-]+)\b/;
const MONOSPACE_FONT = /mono|courier|consolas|menlo|monaco|code|fixed/i;
const SEARCH_LABEL = /\bsearch\b|\bfilter\b|\bfind\b/i;

// Which kind of mention-aware field this is, or null when @-suggestions do not
// belong there. Excluded: anything disabled/read-only, credential and
// identifier inputs, inputs with their own suggestion list (combobox, datalist,
// aria-autocomplete), search/filter boxes, monospaced code fields and explicit
// opt-outs. Everything else that accepts prose is mention-aware, so new fields
// get @-suggestions without per-surface wiring.
export const classifyMentionField = (field: MentionFieldDescriptor): MentionFieldKind | null => {
	if (field.optedOut || field.disabled || field.readOnly) return null;
	if (MONOSPACE_FONT.test(field.fontFamily)) return null;
	const tag = field.tagName.toLowerCase();
	if (tag !== 'textarea' && tag !== 'input' && !field.isContentEditable) return null;
	if (field.role === 'combobox' || field.role === 'searchbox') return null;
	if (field.ariaAutocomplete && field.ariaAutocomplete !== 'none') return null;
	if (IDENTIFIER_AUTOCOMPLETE.test(field.autocomplete.toLowerCase())) return null;
	if (field.inputMode && field.inputMode !== 'text') return null;
	if (tag === 'textarea') return 'multiline';
	if (tag === 'input') {
		if (!PROSE_INPUT_TYPES.has(field.type) || field.hasDatalist || SEARCH_LABEL.test(field.labels)) return null;
		return 'singleline';
	}
	return 'rich';
};

export type MentionCandidate = {
	id: string;
	username: string;
	displayName: string | null;
	avatarUrl: string | null;
};

const candidateMatchRank = (candidate: MentionCandidate, query: string): number => {
	const username = candidate.username.toLowerCase();
	const display = (candidate.displayName || '').toLowerCase();
	if (username.startsWith(query)) return 0;
	if (display.startsWith(query) || display.split(/\s+/).some((word) => word.startsWith(query))) return 1;
	if (username.includes(query) || display.includes(query)) return 2;
	return -1;
};

// One ordered suggestion list from the viewer's own people (friends, follows,
// recent contacts — available instantly from cache) and the server's people
// search (arrives after a debounce). People the viewer knows lead, then
// better textual matches; duplicates collapse by id, the viewer is never
// offered, and only names the grammar can carry are listed.
export const rankMentionCandidates = (
	rawQuery: string,
	known: readonly MentionCandidate[],
	searched: readonly MentionCandidate[],
	selfId: string | null,
	max: number
): MentionCandidate[] => {
	const query = rawQuery.trim().toLowerCase();
	if (!query || max <= 0) return [];
	const scored: Array<{ candidate: MentionCandidate; score: number; order: number }> = [];
	const seen = new Set<string>();
	const consider = (candidate: MentionCandidate, knownPerson: boolean, order: number, trustServerMatch: boolean) => {
		if (!candidate?.id || seen.has(candidate.id) || candidate.id === selfId || !isMentionableUsername(candidate.username)) return;
		let rank = candidateMatchRank(candidate, query);
		// the server also matches on fields it does not return to us; keep its
		// hits, ranked after every visible textual match
		if (rank < 0 && trustServerMatch) rank = 3;
		if (rank < 0) return;
		seen.add(candidate.id);
		scored.push({ candidate, score: (knownPerson ? 0 : 10) + rank, order });
	};
	known.forEach((candidate, index) => consider(candidate, true, index, false));
	const knownIds = new Set(known.map((candidate) => candidate.id));
	searched.forEach((candidate, index) => consider(candidate, knownIds.has(candidate.id), known.length + index, true));
	return scored
		.sort((a, b) => a.score - b.score || a.order - b.order)
		.slice(0, max)
		.map((entry) => entry.candidate);
};

// Dropdown placement: under the caret when it fits, otherwise above it (a
// composer docked at the bottom of the screen), clamped horizontally into the
// viewport. `caret` is the viewport rect of the typed `@query`.
export type MentionDropdownPlacement = { left: number; top: number | null; bottom: number | null; maxHeight: number };

export const placeMentionDropdown = (
	caret: { left: number; top: number; bottom: number },
	viewport: { width: number; height: number },
	dropdown: { width: number; height: number },
	gap = 4,
	margin = 8
): MentionDropdownPlacement => {
	const left = Math.max(margin, Math.min(caret.left, viewport.width - dropdown.width - margin));
	const below = viewport.height - caret.bottom - gap - margin;
	const above = caret.top - gap - margin;
	if (below >= dropdown.height || below >= above) {
		return { left, top: caret.bottom + gap, bottom: null, maxHeight: Math.max(0, below) };
	}
	return { left, top: null, bottom: viewport.height - caret.top + gap, maxHeight: Math.max(0, above) };
};
