import { timeAgo } from '~/components/Feed/feedTypes';
import type { ShellSchemasCard } from '~/components/Shell/shellScope';
import { getThingtimeSchema } from '~/schemas/registry';
import type { SchemaThingField } from '~/schemas/registry';
import { describeSchemaField, flattenSchemaFieldsForDisplay } from '~/schemas/tools';
import { getUserDisplayName, getUserIdentityDetail } from '~/utils/userIdentity';
import { schemaDetailPath, searchableSchemaSource, type SchemaCardSource } from './schemaBrowseTypes';

/**
 * One card's own state on /schemas, kept by the page per card key so the
 * native card and the Builder row template (and its native parts) share it,
 * and switching the interface keeps it.
 */
export type SchemaCardUi = {
	// Every field chip shows, not only the first COLLAPSED_FIELD_CHIPS.
	fieldsOpen: boolean;
	// The "+ react" emoji picker is open.
	pickerOpen: boolean;
};

/** A card nobody has touched: one shared object, so untouched cards keep the same state. */
export const INITIAL_SCHEMA_CARD_UI: SchemaCardUi = Object.freeze({ fieldsOpen: false, pickerOpen: false });

// How many field chips a closed card shows before "+N more".
export const COLLAPSED_FIELD_CHIPS = 8;

// the root Thing schema's system-stamped fields (shareId, ownerId, createdAt…)
// — every card shows these under "thingtime adds", sourced from one place
export const systemThingFields = () =>
	((getThingtimeSchema('thing')?.fields || []) as unknown as SchemaThingField[]).filter((field) => (field as { system?: boolean }).system);

// One list shared by every card, so the Builder template copies it once.
let stampedFields: ShellSchemasCard['adds'] | null = null;
const sharedAdds = () => (stampedFields ??= systemThingFields().map((field) => ({ name: field.name, type: describeSchemaField(field) })));

/**
 * One card as plain fields: what the native card shows outside its live parts,
 * so the native card (SchemasBrowsePage.tsx) and the Builder page's row
 * template (schemas/thingtimeApp/schemasPageComponent.ts) draw the same thing.
 */
export const schemaCardFields = (source: SchemaCardSource, ui: SchemaCardUi): ShellSchemasCard => {
	const entry = source.entry;
	const registry = source.registry;
	const isRoot = registry?.kind === 'root';
	// the thingtime ids a thing of this kind actually carries — community
	// schemas describe data crystals, share rides ["post","share"], etc.
	const appliedIds = isRoot ? [] : registry ? registry.appliedThingtime || [registry.id] : ['data'];
	const inherits = isRoot ? [] : ['thing', ...appliedIds.filter((id) => id !== registry?.id)];
	const crystalFieldNames = registry ? appliedIds.flatMap((id) => (getThingtimeSchema(id)?.fields || []).map((field) => field.name)) : ['schema', ...source.fields.map((field) => field.name)];
	const flat = flattenSchemaFieldsForDisplay(source.fields);
	const shown = ui.fieldsOpen ? flat : flat.slice(0, COLLAPSED_FIELD_CHIPS);
	return {
		id: source.key,
		title: source.name,
		href: schemaDetailPath(source),
		origin: source.origin === 'builtin' ? '🏛 Platform' : '🌱 Community',
		platform: source.origin === 'builtin',
		uses: entry?.usageCount || 0,
		forked: !!source.forkOf,
		// Platform schemas have no byline; a community schema with no author is "anon".
		author: entry ? (entry.author ? getUserDisplayName(entry.author) : 'anon') : '',
		authorDetail: entry?.author?.temporary ? getUserIdentityDetail(entry.author) : '',
		time: entry ? timeAgo(entry.createdAt) : '',
		description: source.description,
		inherits: inherits.map((id) => {
			const schema = getThingtimeSchema(id);
			return { id, title: schema?.title || id, summary: schema?.summary || '' };
		}),
		fields: shown.map(({ path, field }) => ({
			path,
			type: describeSchemaField(field),
			required: !!field.required,
			system: !!(field as { system?: boolean }).system,
			description: field.description || ''
		})),
		fieldsMore: {
			visible: flat.length > COLLAPSED_FIELD_CHIPS,
			label: ui.fieldsOpen ? 'show less' : `+${flat.length - COLLAPSED_FIELD_CHIPS} more`
		},
		creatable: !isRoot,
		create: {
			via: registry?.createdVia || '',
			thingtime: appliedIds.map((id) => `"${id}"`).join(', '),
			target: !!registry?.requiresTarget,
			crystal: crystalFieldNames.length ? crystalFieldNames.join(', ') : '…'
		},
		adds: isRoot ? [] : sharedAdds(),
		community: !!entry,
		searchable: searchableSchemaSource(source),
		docsHref: source.origin === 'builtin' ? `/docs/schemas#schema-${source.id}` : ''
	};
};

/** The card a `schemas.*` card command names by its key, if it is on the page. */
export const commandCard = <T extends { key: string }>(cards: readonly T[], input: Record<string, unknown>): T | null =>
	typeof input.id === 'string' && input.id ? (cards.find((card) => card.key === input.id) ?? null) : null;
