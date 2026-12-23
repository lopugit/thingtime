import { timeAgo } from '~/components/Feed/feedTypes';
import type { ShellComponentsCard } from '~/components/Shell/shellScope';
import { thingBuilderHref } from '~/components/Things/thingsCore';
import { getUserDisplayName, getUserIdentityDetail } from '~/utils/userIdentity';
import { COMPONENT_LIBRARY_LABELS, deepLinkKeyFor, isAttributionTag, type ComponentCardSource } from './componentBrowseTypes';
import { defaultsFromArgs, type ComponentArgValues } from './componentTemplate';

/**
 * One card's own state on /components, kept by the page per card key so the
 * native card and the Builder row template (and its native parts) share it,
 * and switching the interface keeps it.
 */
export type ComponentCardUi = {
	// A sibling design the click-through swapped in; null shows the family's own.
	active: ComponentCardSource | null;
	values: ComponentArgValues;
	argsOpen: boolean;
	schemaOpen: boolean;
	versionOpen: boolean;
	versionName: string;
	versionAcl: string[];
	savingVersion: boolean;
	pickerOpen: boolean;
};

/** A card's state before anyone touches it: saved versions reopen with their snapshot. */
export const initialCardUi = (family: ComponentCardSource): ComponentCardUi => ({
	active: null,
	values: { ...defaultsFromArgs(family.args), ...(family.savedArgs || {}) },
	argsOpen: false,
	schemaOpen: false,
	versionOpen: false,
	versionName: '',
	versionAcl: ['tt:user'],
	savingVersion: false,
	pickerOpen: false
});

/**
 * The card's dedicated page: the family's deep-link key, plus ?design= when the
 * click-through swapped in a sibling rendition (by library, or by id when the
 * family holds two renditions of one library — the same rule the page's own
 * design switcher writes). The owner's own card opens in its page editor instead.
 */
export const componentCardHref = (family: ComponentCardSource, active: ComponentCardSource, viewerId?: string | null, suffix = ''): string => {
	const editor = !suffix && thingBuilderHref(active.entry, viewerId);
	if (editor) return editor;
	const base = `/components/${encodeURIComponent(deepLinkKeyFor(family))}${suffix}`;
	if (active.id === family.id) return base;
	const sameLibrary = family.designs.filter((design) => design.library === active.library).length;
	return `${base}?design=${encodeURIComponent(sameLibrary > 1 ? active.id : active.library)}`;
};

const libraryLabel = (library: string): string => COMPONENT_LIBRARY_LABELS[library] || library;

/**
 * One card as plain fields: what the native card shows outside its live parts,
 * so the native card (ComponentsBrowsePage.tsx) and the Builder page's row
 * template (schemas/thingtimeApp/componentsPageComponent.ts) draw the same thing.
 */
export const componentCardFields = (family: ComponentCardSource, ui: ComponentCardUi, viewerId?: string | null): ShellComponentsCard => {
	const source = ui.active ?? family;
	const entry = source.entry;
	const author = entry.author;
	const usage = entry.usageCount || 0;
	return {
		id: family.key,
		title: source.name,
		href: componentCardHref(family, source, viewerId),
		docsHref: componentCardHref(family, source, viewerId, '/docs'),
		library: libraryLabel(source.library),
		origin: source.origin === 'platform' ? '🏛 Platform' : '🌱 Community',
		category: source.category,
		version: source.version !== null && source.version > 1 ? source.version : 0,
		versions: usage,
		author: author ? getUserDisplayName(author) : 'Thingtime',
		authorDetail: author?.temporary ? getUserIdentityDetail(author) : '',
		time: timeAgo(entry.createdAt),
		description: source.description,
		designs: {
			visible: family.designs.length > 1,
			count: family.designs.length,
			items: family.designs.map((design) => ({ card: family.key, id: design.id, label: libraryLabel(design.library), active: design.id === source.id }))
		},
		reactions: Object.entries(entry.reactionCounts || {})
			.filter(([, count]) => count > 0)
			.map(([token, count]) => ({ card: family.key, token, count, mine: entry.viewerReactions.includes(token) })),
		// Attribution ("Made by …") first, with its own chip.
		tags: [...source.tags].sort((a, b) => Number(isAttributionTag(b)) - Number(isAttributionTag(a))).map((tag) => ({ tag, attribution: isAttributionTag(tag) })),
		saved: entry.saved,
		versionOpen: ui.versionOpen
	};
};

/** The card a `components.*` card command names by its key, if it is on the page. */
export const commandCard = <T extends { key: string }>(cards: readonly T[], input: Record<string, unknown>): T | null =>
	typeof input.id === 'string' && input.id ? (cards.find((card) => card.key === input.id) ?? null) : null;
