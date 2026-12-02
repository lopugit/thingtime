import React from 'react';
import { Box, Button, Flex, Image, Portal, Spinner, Text } from '@chakra-ui/react';

import { MENTION_POPUP_Z } from '~/components/Nav/Drawer/useDrawer';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import {
	classifyMentionField,
	findActiveMention,
	placeMentionDropdown,
	rankMentionCandidates,
	replaceActiveMention,
	type MentionCandidate,
	type MentionFieldDescriptor,
	type MentionFieldKind
} from '~/utils/mentionInput';
import { readMentionPreferences, useMentionPreferences } from './mentionPreferences';

// App-wide @mention autocomplete. Mounted ONCE in root.tsx, it watches the
// focused field of the whole document — so every prose input gets people
// suggestions without per-surface wiring: post and comment composers (Editor.js),
// Builder rich text, Thing text fields, messenger and Lopu composers, bios,
// captions and any field added later. Typing `@` + a name character at a word
// start opens a small people list; ↑/↓ move, Enter/Tab pick, Escape dismisses,
// and a click picks too. Picking replaces the typed `@partial` with
// `@username` at the caret.
//
// Which fields participate is decided by ~/utils/mentionInput
// classifyMentionField (credential/identifier/search/code fields and anything
// inside [data-tt-mentions="off"] are excluded). Detection uses the shared
// in-progress grammar from ~/utils/mentions, the same module the server parses
// notifications with and every renderer linkifies with, so the list can only
// offer what will actually tokenize once the text is saved.
//
// Insertion by field kind:
//  - textarea / input: select the typed range and insertText, which keeps the
//    browser undo stack and fires a native input event that React and other
//    frameworks observe as ordinary typing; if the browser refuses, the range
//    is replaced with setRangeText and an input event is dispatched instead;
//  - contenteditable (Editor.js blocks, Builder rich text): the caret's own
//    Text node is edited with replaceData (the caret never leaves the node, so
//    it never jumps), then a bubbling input event hands the mutation to the
//    editor's raw-input listener (LongTextEditor snapshots and saves on it).
//
// Suggestions: people the viewer knows (friends, follows, recent contacts —
// one /groups/audience-sources read, cached for the account) match instantly;
// the public people search fills in after a short debounce. Results are cached
// per query, so retyping or backspacing repaints immediately.

const BORDER = '1px solid var(--tt-border, #ececef)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const INK = 'var(--tt-ink, #16161a)';
const DROPDOWN_WIDTH = 264;
const ROW_HEIGHT = 46;
const SEARCH_DEBOUNCE_MS = 160;
const KNOWN_PEOPLE_TTL_MS = 5 * 60_000;
const SEARCH_CACHE_LIMIT = 80;
const LISTBOX_ID = 'tt-mention-listbox';
const optionId = (index: number) => `tt-mention-option-${index}`;
const NO_PEOPLE: MentionCandidate[] = [];

type TextField = HTMLInputElement | HTMLTextAreaElement;

type MentionSession =
	| { kind: 'text'; fieldKind: MentionFieldKind; field: TextField; start: number; caret: number; query: string }
	| { kind: 'rich'; fieldKind: MentionFieldKind; field: HTMLElement; node: globalThis.Text; start: number; caret: number; query: string };

const CODE_EDITOR_SELECTOR = '[data-tt-mentions="off"], .monaco-editor, .cm-editor, .npm__react-simple-code-editor__textarea, pre, code';

const isTextField = (element: Element): element is TextField => element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;

const describeMentionField = (element: HTMLElement): MentionFieldDescriptor => {
	const text = isTextField(element) ? element : null;
	const attr = (name: string) => (element.getAttribute(name) || '').trim();
	let fontFamily = '';
	try {
		fontFamily = window.getComputedStyle(element).fontFamily || '';
	} catch {
		// detached element: classify on attributes alone
	}
	return {
		tagName: element.tagName,
		type: element instanceof HTMLInputElement ? (attr('type') || '').toLowerCase() : '',
		readOnly: !!text?.readOnly || attr('aria-readonly') === 'true',
		disabled: !!text?.disabled || attr('aria-disabled') === 'true',
		isContentEditable: element.isContentEditable,
		autocomplete: attr('autocomplete'),
		inputMode: attr('inputmode').toLowerCase(),
		role: attr('role').toLowerCase(),
		ariaAutocomplete: attr('aria-autocomplete').toLowerCase(),
		hasDatalist: element instanceof HTMLInputElement && !!element.list,
		labels: [attr('placeholder'), attr('aria-label'), attr('name'), element.id].filter(Boolean).join(' '),
		fontFamily,
		optedOut: !!element.closest(CODE_EDITOR_SELECTOR)
	};
};

// Field classification is cached per element; focusin refreshes it so a field
// that toggled readOnly/disabled is re-read the next time it gains focus.
const fieldKinds = new WeakMap<HTMLElement, MentionFieldKind | null>();
const fieldKindOf = (element: HTMLElement, refresh = false): MentionFieldKind | null => {
	if (!refresh && fieldKinds.has(element)) return fieldKinds.get(element) ?? null;
	const kind = classifyMentionField(describeMentionField(element));
	fieldKinds.set(element, kind);
	return kind;
};

// The focused field's in-progress mention, or null.
const readMentionSession = (refresh = false): MentionSession | null => {
	const preferences = readMentionPreferences();
	if (!preferences.enabled) return null;
	const active = document.activeElement;
	if (!(active instanceof HTMLElement)) return null;
	const fieldKind = fieldKindOf(active, refresh);
	if (!fieldKind || (fieldKind === 'singleline' && !preferences.singleLineFields)) return null;

	if (isTextField(active)) {
		const caret = active.selectionStart;
		if (caret === null || caret !== active.selectionEnd) return null;
		const found = findActiveMention(active.value.slice(0, caret));
		return found ? { kind: 'text', fieldKind, field: active, start: found.start, caret, query: found.query } : null;
	}

	// contenteditable: node-local by design. A caret at the start of a Text node
	// that follows inline formatting can in principle miss its true word-start
	// context, but a false dropdown there is harmless — every consumer re-parses
	// the SAVED text with the shared grammar.
	const selection = window.getSelection();
	if (!selection || !selection.isCollapsed || selection.rangeCount === 0) return null;
	const range = selection.getRangeAt(0);
	const node = range.startContainer;
	if (node.nodeType !== Node.TEXT_NODE || !active.contains(node)) return null;
	const parent = node.parentElement;
	if (parent && parent !== active && parent.closest(CODE_EDITOR_SELECTOR) && active.contains(parent.closest(CODE_EDITOR_SELECTOR))) return null;
	const caret = range.startOffset;
	const found = findActiveMention((node as globalThis.Text).data.slice(0, caret));
	return found ? { kind: 'rich', fieldKind, field: active, node: node as globalThis.Text, start: found.start, caret, query: found.query } : null;
};

const sameSession = (a: MentionSession | null, b: MentionSession | null) =>
	!!a && !!b && a.field === b.field && a.start === b.start && a.query === b.query && a.caret === b.caret && (a.kind !== 'rich' || (b.kind === 'rich' && a.node === b.node));

const MIRROR_PROPERTIES = [
	'direction',
	'boxSizing',
	'width',
	'overflowX',
	'overflowY',
	'borderTopWidth',
	'borderRightWidth',
	'borderBottomWidth',
	'borderLeftWidth',
	'borderStyle',
	'paddingTop',
	'paddingRight',
	'paddingBottom',
	'paddingLeft',
	'fontStyle',
	'fontVariant',
	'fontWeight',
	'fontStretch',
	'fontSize',
	'lineHeight',
	'fontFamily',
	'textAlign',
	'textTransform',
	'textIndent',
	'letterSpacing',
	'wordSpacing',
	'tabSize'
] as const;

// Viewport rect of value.slice(start, end) inside a textarea/input, measured
// with an off-screen mirror that copies the field's text layout. Single-line
// inputs anchor to the input's own top/bottom so the list never covers it.
const textFieldRangeRect = (field: TextField, start: number, end: number): { left: number; top: number; bottom: number } => {
	const fieldRect = field.getBoundingClientRect();
	const style = window.getComputedStyle(field);
	const singleLine = field instanceof HTMLInputElement;
	const mirror = document.createElement('div');
	const mirrorStyle = mirror.style as unknown as Record<string, string>;
	for (const property of MIRROR_PROPERTIES) mirrorStyle[property] = (style as unknown as Record<string, string>)[property];
	mirror.style.position = 'absolute';
	mirror.style.visibility = 'hidden';
	mirror.style.top = '0';
	mirror.style.left = '-99999px';
	mirror.style.overflow = 'hidden';
	mirror.style.whiteSpace = singleLine ? 'pre' : 'pre-wrap';
	mirror.style.overflowWrap = singleLine ? 'normal' : 'break-word';
	mirror.textContent = field.value.slice(0, start);
	const marker = document.createElement('span');
	marker.textContent = field.value.slice(start, Math.max(end, start + 1)) || '@';
	mirror.appendChild(marker);
	document.body.appendChild(mirror);
	try {
		const borderLeft = parseFloat(style.borderLeftWidth) || 0;
		const borderTop = parseFloat(style.borderTopWidth) || 0;
		const left = fieldRect.left + borderLeft + marker.offsetLeft - field.scrollLeft;
		if (singleLine) return { left, top: fieldRect.top, bottom: fieldRect.bottom };
		const top = fieldRect.top + borderTop + marker.offsetTop - field.scrollTop;
		const lineHeight = marker.offsetHeight || parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3 || 18;
		// a caret scrolled out of a tall textarea still anchors at its visible edge
		const clampedTop = Math.max(fieldRect.top, Math.min(top, fieldRect.bottom - lineHeight));
		return { left: Math.max(fieldRect.left, Math.min(left, fieldRect.right - 8)), top: clampedTop, bottom: clampedTop + lineHeight };
	} finally {
		mirror.remove();
	}
};

const sessionRect = (session: MentionSession): { left: number; top: number; bottom: number } | null => {
	try {
		if (session.kind === 'text') return textFieldRangeRect(session.field, session.start, session.caret);
		const range = document.createRange();
		range.setStart(session.node, session.start);
		range.setEnd(session.node, Math.min(session.caret, session.node.length));
		const rect = range.getBoundingClientRect();
		if (!rect.width && !rect.height) {
			const fieldRect = session.field.getBoundingClientRect();
			return { left: fieldRect.left, top: fieldRect.top, bottom: fieldRect.bottom };
		}
		return { left: rect.left, top: rect.top, bottom: rect.bottom };
	} catch {
		return null;
	}
};

// Replace the session's typed `@partial` with `@username` (see the header).
const insertMention = (session: MentionSession, username: string): boolean => {
	if (session.kind === 'text') {
		const { field } = session;
		if (!field.isConnected) return false;
		const replacement = replaceActiveMention(field.value, session.start, session.caret, username);
		if (!replacement) return false;
		field.focus({ preventScroll: true });
		field.setSelectionRange(replacement.start, replacement.end);
		let inserted = false;
		try {
			inserted = document.execCommand('insertText', false, replacement.inserted);
		} catch {
			inserted = false;
		}
		if (!inserted || field.value !== replacement.value) {
			if (field.value.slice(replacement.start, replacement.start + replacement.inserted.length) !== replacement.inserted) {
				field.setRangeText(replacement.inserted, replacement.start, replacement.end, 'end');
				field.dispatchEvent(new Event('input', { bubbles: true }));
			}
		}
		field.setSelectionRange(replacement.caret, replacement.caret);
		return true;
	}

	const { node } = session;
	if (!node.isConnected) return false;
	const replacement = replaceActiveMention(node.data, session.start, Math.min(session.caret, node.length), username);
	if (!replacement) return false;
	node.replaceData(replacement.start, replacement.end - replacement.start, replacement.inserted);
	const selection = window.getSelection();
	if (selection) {
		const range = document.createRange();
		range.setStart(node, Math.min(replacement.caret, node.length));
		range.collapse(true);
		selection.removeAllRanges();
		selection.addRange(range);
	}
	(node.parentElement || session.field).dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: replacement.inserted }));
	return true;
};

const toCandidate = (entry: any): MentionCandidate | null =>
	entry && typeof entry.username === 'string' && entry.id
		? {
				id: String(entry.id),
				username: entry.username,
				displayName: typeof entry.displayName === 'string' ? entry.displayName : null,
				avatarUrl: typeof entry.avatarUrl === 'string' ? entry.avatarUrl : null
			}
		: null;

const MentionAvatar = ({ candidate }: { candidate: MentionCandidate }) => {
	const [failed, setFailed] = React.useState(false);
	const initial = (candidate.displayName || candidate.username).trim().charAt(0).toUpperCase() || '?';
	return (
		<Flex
			flexShrink={0}
			width="26px"
			height="26px"
			borderRadius="999px"
			overflow="hidden"
			alignItems="center"
			justifyContent="center"
			background="var(--tt-accent, #a855f7)"
			color="white"
			fontSize="11px"
			fontWeight={700}
		>
			{candidate.avatarUrl && !failed ? (
				<Image src={candidate.avatarUrl} alt="" width="100%" height="100%" objectFit="cover" onError={() => setFailed(true)} />
			) : (
				initial
			)}
		</Flex>
	);
};

// ARIA wiring on the focused field while the list is open, restored on close
// so the field's own attributes are never left behind.
const ARIA_KEYS = ['aria-controls', 'aria-activedescendant', 'aria-haspopup'] as const;
const applyFieldAria = (field: HTMLElement, activeIndex: number | null): (() => void) => {
	const previous = ARIA_KEYS.map((key) => [key, field.getAttribute(key)] as const);
	field.setAttribute('aria-controls', LISTBOX_ID);
	field.setAttribute('aria-haspopup', 'listbox');
	if (activeIndex === null) field.removeAttribute('aria-activedescendant');
	else field.setAttribute('aria-activedescendant', optionId(activeIndex));
	return () => {
		for (const [key, value] of previous) {
			if (value === null) field.removeAttribute(key);
			else field.setAttribute(key, value);
		}
	};
};

export const MentionAutocompleteHost = () => {
	const user = useCurrentUser();
	if (!user?.id) return null;
	return <MentionAutocomplete key={user.id} selfId={user.id} />;
};

const MentionAutocomplete = ({ selfId }: { selfId: string }) => {
	const api = useApi();
	const preferences = useMentionPreferences();
	const [session, setSession] = React.useState<MentionSession | null>(null);
	const [anchor, setAnchor] = React.useState<{ left: number; top: number; bottom: number } | null>(null);
	const [searched, setSearched] = React.useState<{ query: string; people: MentionCandidate[] } | null>(null);
	const [known, setKnown] = React.useState<MentionCandidate[]>([]);
	const [loading, setLoading] = React.useState(false);
	const [failed, setFailed] = React.useState(false);
	const [retry, setRetry] = React.useState(0);
	const [highlight, setHighlight] = React.useState(0);

	const sessionRef = React.useRef(session);
	sessionRef.current = session;
	const dismissedRef = React.useRef<{ field: HTMLElement; start: number } | null>(null);
	const searchRef = React.useRef(api.v1.profile.search);
	searchRef.current = api.v1.profile.search;
	const audienceRef = React.useRef(api.v1.groups.audienceSources);
	audienceRef.current = api.v1.groups.audienceSources;
	const searchCache = React.useRef(new Map<string, MentionCandidate[]>());
	const knownLoadedAt = React.useRef(0);

	const query = session?.query.toLowerCase() || '';
	const cached = query ? searchCache.current.get(query) : undefined;
	// stale-while-revalidate: the latest finished search keeps showing (filtered
	// by the new query in rankMentionCandidates) until the next one lands
	const searchPeople = cached || (searched && query.startsWith(searched.query) ? searched.people : NO_PEOPLE);
	const results = React.useMemo(
		() => (session ? rankMentionCandidates(session.query, known, searchPeople, selfId, preferences.maxResults) : []),
		[session, known, searchPeople, selfId, preferences.maxResults]
	);
	const resultsRef = React.useRef(results);
	resultsRef.current = results;
	const highlightRef = React.useRef(highlight);
	highlightRef.current = Math.min(highlight, Math.max(0, results.length - 1));
	const open = !!session && !!anchor && (results.length > 0 || failed);
	const openRef = React.useRef(open);
	openRef.current = open;

	const close = React.useCallback(() => {
		setSession(null);
		setAnchor(null);
		setHighlight(0);
		setFailed(false);
	}, []);

	const detect = React.useCallback(
		(refresh = false) => {
			const next = readMentionSession(refresh);
			const dismissed = dismissedRef.current;
			if (next && dismissed && dismissed.field === next.field && dismissed.start === next.start) {
				if (sessionRef.current) close();
				return;
			}
			if (dismissed && (!next || dismissed.field !== next.field || dismissed.start !== next.start)) dismissedRef.current = null;
			if (!next) {
				if (sessionRef.current) close();
				return;
			}
			if (sameSession(sessionRef.current, next)) return;
			if (sessionRef.current?.query !== next.query) setHighlight(0);
			setSession(next);
			setAnchor(sessionRect(next));
		},
		[close]
	);

	const pick = React.useCallback(
		(candidate: MentionCandidate) => {
			const current = sessionRef.current;
			close();
			if (!current) return;
			// a picked name followed by punctuation (`@alice|, hi`) still reads as
			// an in-progress mention — keep that one closed until a new @ starts
			dismissedRef.current = { field: current.field, start: current.start };
			insertMention(current, candidate.username);
		},
		[close]
	);
	const pickRef = React.useRef(pick);
	pickRef.current = pick;

	// Document-level listeners: one set for the whole app. keydown binds in the
	// CAPTURE phase so an open list owns arrows/Enter/Tab/Escape before the
	// field's own handlers (Enter would otherwise send a chat message or split
	// an Editor.js block).
	React.useEffect(() => {
		const onInput = () => detect();
		const onSelection = () => detect();
		const onFocusIn = () => detect(true);
		const onFocusOut = () => {
			window.setTimeout(() => {
				const current = sessionRef.current;
				if (current && document.activeElement !== current.field) close();
			}, 0);
		};
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'Tab') return;
			if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && openRef.current) return;
			detect();
		};
		const onKeyDown = (event: KeyboardEvent) => {
			const current = sessionRef.current;
			if (!current || !openRef.current || event.isComposing) return;
			if (event.target !== current.field && !current.field.contains(event.target as Node)) return;
			const count = resultsRef.current.length;
			if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
				const delta = event.key === 'ArrowDown' ? 1 : -1;
				setHighlight((index) => (Math.min(index, count - 1) + delta + count) % count);
			} else if ((event.key === 'Enter' || event.key === 'Tab') && count && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
				const candidate = resultsRef.current[highlightRef.current];
				if (!candidate) return;
				pickRef.current(candidate);
			} else if (event.key === 'Escape') {
				dismissedRef.current = { field: current.field, start: current.start };
				close();
			} else {
				return;
			}
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		const onPointerDown = (event: PointerEvent) => {
			const current = sessionRef.current;
			if (!current) return;
			const target = event.target as Node | null;
			if (target && document.getElementById(LISTBOX_ID)?.contains(target)) return;
			if (target && current.field.contains(target)) return;
			close();
		};
		const onReposition = () => {
			const current = sessionRef.current;
			if (current) setAnchor(sessionRect(current));
		};
		document.addEventListener('input', onInput, true);
		document.addEventListener('selectionchange', onSelection);
		document.addEventListener('focusin', onFocusIn);
		document.addEventListener('focusout', onFocusOut);
		document.addEventListener('keyup', onKeyUp, true);
		document.addEventListener('keydown', onKeyDown, true);
		document.addEventListener('pointerdown', onPointerDown, true);
		window.addEventListener('scroll', onReposition, true);
		window.addEventListener('resize', onReposition);
		return () => {
			document.removeEventListener('input', onInput, true);
			document.removeEventListener('selectionchange', onSelection);
			document.removeEventListener('focusin', onFocusIn);
			document.removeEventListener('focusout', onFocusOut);
			document.removeEventListener('keyup', onKeyUp, true);
			document.removeEventListener('keydown', onKeyDown, true);
			document.removeEventListener('pointerdown', onPointerDown, true);
			window.removeEventListener('scroll', onReposition, true);
			window.removeEventListener('resize', onReposition);
		};
	}, [detect, close]);

	// a preference flip (here or in another tab) re-evaluates the focused field
	React.useEffect(() => {
		detect(true);
	}, [preferences, detect]);

	// the viewer's own people — loaded once per account on first use
	const active = !!session;
	React.useEffect(() => {
		if (!active || Date.now() - knownLoadedAt.current < KNOWN_PEOPLE_TTL_MS) return;
		knownLoadedAt.current = Date.now();
		let cancelled = false;
		audienceRef
			.current()
			.then((resp: any) => {
				if (cancelled || !resp?.ok) return;
				const people: MentionCandidate[] = [];
				const seen = new Set<string>();
				for (const entry of [...(resp.friends || []), ...(resp.connections || []), ...(resp.recents || [])]) {
					const candidate = toCandidate(entry);
					if (!candidate || seen.has(candidate.id) || entry?.temporary) continue;
					seen.add(candidate.id);
					people.push(candidate);
				}
				setKnown(people);
			})
			.catch(() => {
				// public search still works without the viewer's own people
				knownLoadedAt.current = 0;
			});
		return () => {
			cancelled = true;
		};
	}, [active]);

	// debounced people search for the typed query (cached per query)
	React.useEffect(() => {
		if (!query) {
			setLoading(false);
			return;
		}
		if (searchCache.current.has(query)) {
			setLoading(false);
			setFailed(false);
			return;
		}
		let cancelled = false;
		setLoading(true);
		const timer = window.setTimeout(() => {
			searchRef
				.current({ q: query, limit: 10 })
				.then((resp: any) => {
					if (cancelled) return;
					if (resp?.ok === false) throw new Error('search unavailable');
					const people = (Array.isArray(resp?.users) ? resp.users : []).map(toCandidate).filter(Boolean) as MentionCandidate[];
					searchCache.current.set(query, people);
					if (searchCache.current.size > SEARCH_CACHE_LIMIT) searchCache.current.delete(searchCache.current.keys().next().value as string);
					setSearched({ query, people });
					setFailed(false);
					setLoading(false);
				})
				.catch(() => {
					if (cancelled) return;
					setFailed(true);
					setLoading(false);
				});
		}, SEARCH_DEBOUNCE_MS);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [query, retry]);

	// Keep the list glued to the caret while it is open: fields move without
	// scroll/resize events (a composer expanding its toolbar, a drawer sliding,
	// an editor reflowing). Each frame does one cheap read — the caret Range for
	// rich text, or the field's rect plus the offset the mirror measured at
	// detection for textareas/inputs — and only re-renders on a real move.
	React.useEffect(() => {
		if (!open) return;
		let frame = 0;
		let measured: { field: HTMLElement; left: number; top: number; scrollLeft: number; scrollTop: number; anchor: { left: number; top: number; bottom: number } } | null = null;
		const tick = () => {
			const current = sessionRef.current;
			if (current) {
				let next: { left: number; top: number; bottom: number } | null;
				if (current.kind === 'rich') {
					next = sessionRect(current);
				} else {
					const fieldRect = current.field.getBoundingClientRect();
					const { scrollLeft, scrollTop } = current.field;
					if (!measured || measured.field !== current.field || measured.scrollLeft !== scrollLeft || measured.scrollTop !== scrollTop) {
						const anchorRect = sessionRect(current);
						measured = anchorRect ? { field: current.field, left: fieldRect.left, top: fieldRect.top, scrollLeft, scrollTop, anchor: anchorRect } : null;
					}
					next = measured
						? {
								left: measured.anchor.left + fieldRect.left - measured.left,
								top: measured.anchor.top + fieldRect.top - measured.top,
								bottom: measured.anchor.bottom + fieldRect.top - measured.top
							}
						: null;
				}
				if (next) {
					const moved = next;
					setAnchor((previous) =>
						previous && Math.abs(previous.left - moved.left) < 0.5 && Math.abs(previous.top - moved.top) < 0.5 && Math.abs(previous.bottom - moved.bottom) < 0.5
							? previous
							: moved
					);
				}
			}
			frame = window.requestAnimationFrame(tick);
		};
		frame = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(frame);
		// a new session (new caret/query) re-measures the text-field offset
	}, [open, session]);

	// ARIA on the focused field while the list is open
	const activeIndex = open && results.length ? Math.min(highlight, results.length - 1) : null;
	React.useEffect(() => {
		if (!open || !session) return;
		return applyFieldAria(session.field, activeIndex);
	}, [open, session, activeIndex]);

	if (!open || !session || !anchor) return null;

	const rows = Math.max(1, results.length);
	const placement = placeMentionDropdown(anchor, { width: window.innerWidth, height: window.innerHeight }, { width: DROPDOWN_WIDTH, height: rows * ROW_HEIGHT + 34 });

	return (
		<Portal>
			<Box
				id={LISTBOX_ID}
				data-tt-mentions="off"
				position="fixed"
				left={`${placement.left}px`}
				top={placement.top === null ? undefined : `${placement.top}px`}
				bottom={placement.bottom === null ? undefined : `${placement.bottom}px`}
				maxHeight={`${Math.max(ROW_HEIGHT + 34, placement.maxHeight)}px`}
				overflowY="auto"
				width={`${DROPDOWN_WIDTH}px`}
				zIndex={MENTION_POPUP_Z}
				background="var(--tt-card, #ffffff)"
				border={BORDER}
				borderRadius="var(--tt-radius-md, 12px)"
				boxShadow="var(--tt-shadow-popover, 0 12px 40px rgba(22, 22, 26, 0.14))"
				paddingY={1}
				role="listbox"
				aria-label="Mention someone"
				aria-busy={loading || undefined}
				// keep focus (and the caret) in the field for clicks inside the list
				onMouseDown={(event) => event.preventDefault()}
			>
				<Flex alignItems="center" justifyContent="space-between" paddingX={2.5} paddingTop={1} paddingBottom={0.5} minHeight="22px">
					<Text fontSize="11px" fontWeight={600} color={MUTED} letterSpacing="0.02em">
						Mention someone
					</Text>
					{loading ? <Spinner size="xs" color={MUTED} thickness="1.5px" speed="0.8s" label="Searching people" /> : null}
				</Flex>
				{results.map((candidate, index) => (
					<Flex
						key={candidate.id}
						id={optionId(index)}
						as="button"
						type="button"
						role="option"
						aria-selected={index === activeIndex}
						tabIndex={-1}
						width="100%"
						textAlign="left"
						alignItems="center"
						columnGap={2}
						paddingX={2.5}
						paddingY={1.5}
						background={index === activeIndex ? 'var(--tt-surface-alt, #f5f5f7)' : 'transparent'}
						_hover={{ background: 'var(--tt-surface-hover, #ececee)' }}
						onClick={() => pick(candidate)}
						onMouseEnter={() => setHighlight(index)}
					>
						<MentionAvatar candidate={candidate} />
						<Box minWidth={0}>
							<Text fontSize="sm" color={INK} noOfLines={1}>
								@{candidate.username}
							</Text>
							{candidate.displayName ? (
								<Text fontSize="xs" color={MUTED} noOfLines={1}>
									{candidate.displayName}
								</Text>
							) : null}
						</Box>
					</Flex>
				))}
				{failed && !results.length ? (
					<Flex alignItems="center" justifyContent="space-between" columnGap={2} paddingX={2.5} paddingY={1.5} role="status">
						<Text fontSize="xs" color={MUTED}>
							Couldn’t search people
						</Text>
						<Button size="xs" variant="ghost" onClick={() => setRetry((value) => value + 1)}>
							Retry
						</Button>
					</Flex>
				) : null}
			</Box>
		</Portal>
	);
};
