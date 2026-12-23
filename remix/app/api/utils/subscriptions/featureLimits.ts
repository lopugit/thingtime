// THE feature-limit configuration: every Builder, component, page, Action and
// Builder-API limit is an entry here, resolved from the account's subscription
// tier. There is no other place a product limit may live.
//
// - `null` (UNLIMITED) means unlimited and every check skips it. It is never
//   spelled as a large number.
// - TIER_FEATURE_LIMITS holds the built-in value per tier. An admin can set a
//   different value on a tier revision or on one account without a deploy
//   (Admin → Tiers / the account's subscription); those win over this table.
// - Nothing here is a processing batch size, an identifier format or a
//   credential/abuse control. See docs/tier-feature-limits.md.
//
// Pure and dependency-free: the browser, the server and node:test share it.

export const UNLIMITED = null;
export type LimitValue = number | null;

type FeatureLimitMeta = { group: FeatureLimitGroup; label: string; unit: string };
export const FEATURE_LIMIT_GROUPS = ['Saved components', 'Saved pages', 'Drawing', 'Page and component state', 'Saved Actions', 'Action runs', 'Sharing and copying', 'Drafts and history', 'API requests'] as const;
export type FeatureLimitGroup = (typeof FEATURE_LIMIT_GROUPS)[number];

const in_ = <Field extends string>(group: FeatureLimitGroup, fields: Record<Field, readonly [label: string, unit: string]>) =>
	Object.fromEntries(Object.entries<readonly [string, string]>(fields).map(([field, [label, unit]]) => [field, { group, label, unit }])) as Record<Field, FeatureLimitMeta>;

export const FEATURE_LIMIT_META = {
	...in_('Saved components', {
		componentStoredNodes: ['Saved values per component', 'values'],
		componentStoredBytes: ['Saved size per component', 'bytes'],
		componentStoredDepth: ['Saved nesting per component', 'levels'],
		definitionNameChars: ['Name length', 'characters'],
		definitionDescriptionChars: ['Description length', 'characters'],
		definitionCategoryChars: ['Category length', 'characters'],
		argumentLabelChars: ['Argument label length', 'characters'],
		argumentDescriptionChars: ['Argument description length', 'characters'],
		argumentDefaultChars: ['Argument default length', 'characters'],
		argumentValueChars: ['Saved argument value length', 'characters'],
		choiceCount: ['Choices per list field', 'choices'],
		choiceChars: ['Choice length', 'characters'],
		schemaFieldDepth: ['Schema field nesting', 'levels'],
		schemaFieldDescriptionChars: ['Schema field description length', 'characters'],
		schemaUnitChars: ['Schema unit length', 'characters'],
		previewBackgroundChars: ['Preview background length', 'characters']
	}),
	...in_('Saved pages', {
		pageBlocks: ['Blocks per page', 'blocks'],
		pageBlockDepth: ['Block nesting per page', 'levels'],
		pageStoredBytes: ['Saved size per page', 'bytes'],
		mediaUrlChars: ['Link and media address length', 'characters'],
		mediaAltChars: ['Image description length', 'characters'],
		extendedBytes: ['Extended data per Thing', 'bytes'],
		sourceRefreshesPerMinute: ['Automatic refreshes per source', 'per minute']
	}),
	...in_('Drawing', {
		renderedValues: ['Drawn values per component', 'values'],
		renderedChars: ['Drawn text per component', 'characters'],
		renderedElements: ['Drawn elements per component', 'elements'],
		renderedDepth: ['Drawn nesting per component', 'levels'],
		listItems: ['Items per list', 'items'],
		repeatItems: ['Repeats per simple repeat', 'items'],
		collectionDepth: ['Nested collections', 'levels'],
		collectionFilters: ['Filters per collection', 'filters'],
		collectionFilterChoices: ['Choices per collection filter', 'choices'],
		selectChoices: ['Choices per record picker', 'choices'],
		mapPoints: ['Points per map', 'points'],
		styleRules: ['Style rules per component', 'rules'],
		styleDeclarations: ['Declarations per style rule', 'declarations'],
		styleTextChars: ['Style selector or value length', 'characters']
	}),
	...in_('Page and component state', {
		stateValues: ['Saved values per component instance', 'values'],
		stateValueChars: ['Saved value length', 'characters'],
		pageStateValues: ['Shared values per page', 'values'],
		sourceInputs: ['Inputs per data source', 'inputs'],
		copyTextChars: ['Copy button text length', 'characters']
	}),
	...in_('Saved Actions', {
		actionSteps: ['Steps per Action', 'steps'],
		actionScopes: ['Entries per Action permission', 'entries'],
		actionValueEntries: ['Entries per Action value', 'entries'],
		actionValueDepth: ['Action value nesting', 'levels'],
		actionTextChars: ['Action text length', 'characters'],
		actionFunctionArgs: ['Arguments per Action function', 'arguments'],
		actionReferenceDepth: ['Action reference path depth', 'levels'],
		actionSearchFields: ['Fields per Action search filter', 'fields']
	}),
	...in_('Action runs', {
		actionTimeMs: ['Time per run', 'milliseconds'],
		actionOperations: ['Operations per run', 'operations'],
		actionCallDepth: ['Nested Actions per run', 'levels'],
		actionChildRuns: ['Child Actions per run', 'runs'],
		actionResultBytes: ['Result size', 'bytes'],
		actionInputBytes: ['Input size', 'bytes'],
		actionInputTextChars: ['Text input length', 'characters'],
		actionSearchResults: ['Results per search step', 'results'],
		actionSearchOffset: ['Search offset', 'results'],
		actionEachItems: ['Items per each step', 'items'],
		actionComputeNodes: ['Calculations per run', 'calculations'],
		actionListItems: ['Items per calculated list', 'items'],
		actionComputedTextChars: ['Calculated text length', 'characters'],
		actionRequestPages: ['Pages per request step', 'pages'],
		actionRequestItems: ['Items per request step', 'items']
	}),
	...in_('Sharing and copying', {
		sharedDependencies: ['Things included in a shared app', 'Things'],
		copiedThings: ['Things per app copy', 'Things'],
		bulkThings: ['Things per bulk change', 'Things'],
		transferThings: ['Things per export or import', 'Things'],
		transferFiles: ['Files and links per export or import', 'files'],
		transferFileBytes: ['File size per export or import', 'bytes']
	}),
	...in_('Drafts and history', {
		draftBytes: ['Size per draft', 'bytes'],
		draftAttachments: ['Files per draft', 'files'],
		draftNameChars: ['Draft name length', 'characters'],
		historyComponentLinks: ['Components kept with each page version', 'components']
	}),
	...in_('API requests', {
		requestBytes: ['Request size', 'bytes'],
		pageViewsPerMinute: ['Page loads', 'per minute'],
		demoReadsPerMinute: ['Demo library reads', 'per minute'],
		componentReadsPerMinute: ['Component library reads', 'per minute'],
		schemaReadsPerMinute: ['Schema library reads', 'per minute'],
		installsPerMinute: ['App installs, copies, imports and exports', 'per minute'],
		actionRunsPerMinute: ['Action runs', 'per minute'],
		actionHistoryReadsPerMinute: ['Action history reads', 'per minute'],
		thingWritesPerMinute: ['Thing saves', 'per minute'],
		serviceThingWritesPerMinute: ['Service account saves', 'per minute'],
		thingSearchesPerMinute: ['Thing searches', 'per minute'],
		draftReadsPerMinute: ['Draft reads', 'per minute'],
		draftWritesPerMinute: ['Draft saves', 'per minute'],
		historyReadsPerMinute: ['Version history reads', 'per minute'],
		historyWritesPerMinute: ['Version history saves', 'per minute'],
		uploadStartsPerMinute: ['Uploads started', 'per minute'],
		uploadPartsPerMinute: ['Upload parts', 'per minute'],
		uploadCompletionsPerMinute: ['Uploads finished', 'per minute'],
		linkedMediaPerMinute: ['Linked media added', 'per minute'],
		mediaEditsPerMinute: ['Media details edited', 'per minute'],
		mediaDeletesPerMinute: ['Media deleted', 'per minute'],
		mediaReadsPerMinute: ['Media files read', 'per minute'],
		embedReadsPerMinute: ['Embed reads', 'per minute'],
		embedWritesPerMinute: ['Embed saves', 'per minute']
	})
};

export type FeatureLimitField = keyof typeof FEATURE_LIMIT_META;
export const FEATURE_LIMIT_FIELDS = Object.keys(FEATURE_LIMIT_META) as FeatureLimitField[];
export type FeatureLimits = Record<FeatureLimitField, LimitValue>;

/** Every feature explicitly set to one value. */
export const everyFeatureLimit = (value: LimitValue): FeatureLimits =>
	Object.fromEntries(FEATURE_LIMIT_FIELDS.map((field) => [field, value])) as FeatureLimits;

// ── The tier table ─────────────────────────────────────────────────────────
// To limit a feature on a tier, add it after the spread:
//   free: { ...everyFeatureLimit(UNLIMITED), listItems: 500 }
export const TIER_FEATURE_LIMITS = {
	free: { ...everyFeatureLimit(UNLIMITED) },
	plus: { ...everyFeatureLimit(UNLIMITED) },
	pro: { ...everyFeatureLimit(UNLIMITED) },
	payg: { ...everyFeatureLimit(UNLIMITED) }
} satisfies Record<string, FeatureLimits>;

export type BuiltInTierId = keyof typeof TIER_FEATURE_LIMITS;

// Content with no signed-in account behind it (a visitor, a seeded system page)
// uses the default tier's entries. A custom tier inherits them too.
export const builtInFeatureLimits = (tierId: string): FeatureLimits =>
	Object.prototype.hasOwnProperty.call(TIER_FEATURE_LIMITS, tierId) ? TIER_FEATURE_LIMITS[tierId as BuiltInTierId] : TIER_FEATURE_LIMITS.free;

export const isLimitValue = (value: unknown): value is LimitValue => value === UNLIMITED || (Number.isSafeInteger(value) && Number(value) >= 0);

/** The account's limits: a saved tier-revision or account value wins, anything
 * it does not mention uses the built-in tier entry. A malformed saved value is
 * treated as 0, so a corrupt entitlement never grants access. */
export const resolveFeatureLimits = (tierId: string, saved: Partial<Record<string, unknown>> = {}): FeatureLimits => {
	const base = builtInFeatureLimits(tierId);
	return Object.fromEntries(
		FEATURE_LIMIT_FIELDS.map((field) => {
			const value = saved[field];
			return [field, value === undefined ? base[field] : isLimitValue(value) ? value : 0];
		})
	) as FeatureLimits;
};

export const DEFAULT_FEATURE_LIMITS: FeatureLimits = resolveFeatureLimits('free');

// ── Enforcement helpers ────────────────────────────────────────────────────

export const isUnlimited = (limit: LimitValue | undefined): limit is null | undefined => limit === UNLIMITED || limit === undefined;

/** The one comparison every check uses. Unlimited is skipped, never compared. */
export const exceedsLimit = (limit: LimitValue | undefined, amount: number): boolean => !isUnlimited(limit) && amount > limit;

/** The smaller of a limit and an author's own setting; both may be unlimited. */
export const tighterLimit = (...limits: (LimitValue | undefined)[]): LimitValue => {
	const finite = limits.filter((limit): limit is number => !isUnlimited(limit));
	return finite.length ? Math.min(...finite) : UNLIMITED;
};

/** `list` cut to a limit. Unlimited returns the same list. */
export const withinLimit = <T>(list: T[], limit: LimitValue | undefined): T[] => (exceedsLimit(limit, list.length) ? list.slice(0, limit as number) : list);

export const FEATURE_LIMIT_CODE = 'FEATURE_LIMIT';
export const featureLimitLabel = (field: FeatureLimitField, limit: LimitValue): string =>
	isUnlimited(limit) ? 'Unlimited' : `${limit.toLocaleString('en')} ${FEATURE_LIMIT_META[field].unit}`;
export const featureLimitRefusal = (field: FeatureLimitField, limit: number, amount?: number): string =>
	`Your plan allows ${featureLimitLabel(field, limit)} (${FEATURE_LIMIT_META[field].label.toLowerCase()}); this has ${amount === undefined ? 'more' : amount.toLocaleString('en')}.`;

export type FeatureMeasurements = Partial<Record<FeatureLimitField, () => number>>;

/** First exceeded limit, or null. Measurements are functions so an unlimited
 * feature is not even measured. */
export const checkFeatureLimits = (limits: FeatureLimits, measurements: FeatureMeasurements): { field: FeatureLimitField; error: string } | null => {
	for (const [field, measure] of Object.entries(measurements) as [FeatureLimitField, () => number][]) {
		const limit = limits[field];
		if (isUnlimited(limit)) continue;
		const amount = measure();
		if (exceedsLimit(limit, amount)) return { field, error: featureLimitRefusal(field, limit, amount) };
	}
	return null;
};

// ── Wire form ──────────────────────────────────────────────────────────────
// Pages carry their owner's limits to the browser. 'unlimited' is the explicit
// compact form of "every feature is unlimited".
export type FeatureLimitsWire = 'unlimited' | FeatureLimits;
export const featureLimitsToWire = (limits: FeatureLimits): FeatureLimitsWire => (FEATURE_LIMIT_FIELDS.every((field) => isUnlimited(limits[field])) ? 'unlimited' : limits);
const UNLIMITED_FEATURES = everyFeatureLimit(UNLIMITED);
export const featureLimitsFromWire = (wire: unknown): FeatureLimits =>
	wire === 'unlimited' ? UNLIMITED_FEATURES : wire && typeof wire === 'object' && !Array.isArray(wire) ? resolveFeatureLimits('free', wire as Record<string, unknown>) : DEFAULT_FEATURE_LIMITS;

// ── Rate limits ────────────────────────────────────────────────────────────
// Endpoint rules whose allowance is a tier setting. The rule keeps supplying
// the window; the tier supplies the count. Sign-in, messaging, posting,
// provider-spend and admin rules are deliberately absent: they protect other
// people and are not limits on components or pages.
export const TIER_RATE_LIMITS: Record<string, FeatureLimitField> = {
	'webpages.resolve': 'pageViewsPerMinute',
	'webpages.demos': 'demoReadsPerMinute',
	'webpages.install': 'installsPerMinute',
	'components.browse': 'componentReadsPerMinute',
	'schemas.browse': 'schemaReadsPerMinute',
	'actions.run': 'actionRunsPerMinute',
	'actions.runs': 'actionHistoryReadsPerMinute',
	'things.write': 'thingWritesPerMinute',
	'things.write.service': 'serviceThingWritesPerMinute',
	'things.search': 'thingSearchesPerMinute',
	'drafts.read': 'draftReadsPerMinute',
	'drafts.write': 'draftWritesPerMinute',
	'timeline.read': 'historyReadsPerMinute',
	'timeline.write': 'historyWritesPerMinute',
	'attachments.start': 'uploadStartsPerMinute',
	'attachments.parts': 'uploadPartsPerMinute',
	'files.upload': 'uploadPartsPerMinute',
	'attachments.complete': 'uploadCompletionsPerMinute',
	'attachments.link': 'linkedMediaPerMinute',
	'attachments.annotate': 'mediaEditsPerMinute',
	'attachments.delete': 'mediaDeletesPerMinute',
	'attachments.read': 'mediaReadsPerMinute',
	'embed.read': 'embedReadsPerMinute',
	'embed.write': 'embedWritesPerMinute'
};

// What opening somebody's published page needs. Signed-out visitors use the
// default tier for these; their other requests keep the per-address rule.
export const VISITOR_TIER_RATE_LIMITS: ReadonlySet<string> = new Set(['webpages.resolve', 'actions.run', 'attachments.read']);
