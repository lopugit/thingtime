import { SUPPORT_CAMPAIGN_URL, SUPPORT_EMAIL, SUPPORT_PATH } from '../Support/supportContent';

// Public growth surfaces: a no-account starter, supporter tiers, a partner
// page and a roadmap. Copy here is the contract the pages and tests share.
// Do not put totals, user counts, testimonials or prices in these strings.

export const GROWTH_PATHS = {
	start: '/start',
	pricing: '/pricing',
	partners: '/partners',
	roadmap: '/roadmap'
} as const;

export const STARTER_DRAFT_STORAGE_KEY = 'tt-starter-drafts';

// Session-storage guards for the browser draft only. They are not Thingtime
// product limits; opening the starter in the app leaves this draft behind.
export const STARTER_FIELD_MAX = 4000;
export const STARTER_ROW_MAX = 100;

export type StarterField = {
	key: string;
	label: string;
	placeholder: string;
};

export type StarterTemplate = {
	id: string;
	emoji: string;
	title: string;
	summary: string;
	thingPath: string;
	shareLine: string;
	fields: readonly StarterField[];
	sample: readonly Record<string, string>[];
};

export const STARTER_TEMPLATES = [
	{
		id: 'car-log',
		emoji: '🚗',
		title: 'Car maintenance log',
		summary: 'A record you could hand a buyer: what was done, when, and at what mileage.',
		thingPath: 'Content.starters.carLog',
		shareLine: 'A car’s maintenance history, shared as one thing.',
		fields: [
			{ key: 'date', label: 'Date', placeholder: '2026-03-12' },
			{ key: 'service', label: 'Service', placeholder: 'Oil and filter' },
			{ key: 'odometer', label: 'Odometer', placeholder: '84210' },
			{ key: 'notes', label: 'Notes', placeholder: 'Shop, parts, or what to watch' }
		],
		sample: [
			{ date: '2026-03-12', service: 'Oil and filter', odometer: '84210', notes: 'Independent shop. Next due around 90,000.' },
			{ date: '2025-11-02', service: 'Front tires', odometer: '80140', notes: 'Rotated rears to the front.' },
			{ date: '2025-06-18', service: 'Brake inspection', odometer: '76400', notes: 'Pads still fine. Recheck next winter.' }
		]
	},
	{
		id: 'tool-lending',
		emoji: '🛠️',
		title: 'Tool lending',
		summary: 'Who has the drill, when it should come back, and what is free to borrow.',
		thingPath: 'Content.starters.toolLending',
		shareLine: 'A neighbourhood tool list, with who has what.',
		fields: [
			{ key: 'item', label: 'Item', placeholder: 'Cordless drill' },
			{ key: 'borrower', label: 'With', placeholder: 'Sam' },
			{ key: 'due', label: 'Due', placeholder: 'Sunday' },
			{ key: 'status', label: 'Status', placeholder: 'Out' }
		],
		sample: [
			{ item: 'Cordless drill', borrower: 'Sam', due: 'Sunday', status: 'Out' },
			{ item: 'Ladder', borrower: 'At home', due: '', status: 'Available' },
			{ item: 'Pressure washer', borrower: 'Riley', due: 'Next Friday', status: 'Out' }
		]
	},
	{
		id: 'recipes',
		emoji: '🍝',
		title: 'Recipes',
		summary: 'The meals you actually cook, with who they’re for and how long they take.',
		thingPath: 'Content.starters.recipes',
		shareLine: 'A small recipe box you can share with the people who cook it.',
		fields: [
			{ key: 'name', label: 'Recipe', placeholder: 'Weeknight tomato pasta' },
			{ key: 'serves', label: 'Serves', placeholder: '4' },
			{ key: 'time', label: 'Time', placeholder: '25 min' },
			{ key: 'notes', label: 'Notes', placeholder: 'What you change next time' }
		],
		sample: [
			{ name: 'Weeknight tomato pasta', serves: '4', time: '25 min', notes: 'Finish with the pasta water. No cream.' },
			{ name: 'Sheet-pan chicken', serves: '3', time: '40 min', notes: 'Vegetables on the same tray for the last 20 minutes.' }
		]
	},
	{
		id: 'notes',
		emoji: '📝',
		title: 'Notes',
		summary: 'A few notes with a shape, instead of a document you have to scroll to remember.',
		thingPath: 'Content.starters.notes',
		shareLine: 'Notes kept as things, ready to share or keep private.',
		fields: [
			{ key: 'title', label: 'Title', placeholder: 'Packing list' },
			{ key: 'note', label: 'Note', placeholder: 'What you want to remember' }
		],
		sample: [
			{ title: 'Packing list', note: 'Charger, the blue notebook, and the gift that is still on the table.' },
			{ title: 'Idea to come back to', note: 'A shared log for the car, so the next owner can see it was looked after.' }
		]
	}
] as const satisfies readonly StarterTemplate[];

export type StarterId = (typeof STARTER_TEMPLATES)[number]['id'];
export type StarterRow = Record<string, string>;

export type StarterDraftFile = {
	version: 1;
	lastId: StarterId | null;
	drafts: Partial<Record<StarterId, StarterRow[]>>;
};

const templateIds = new Set<string>(STARTER_TEMPLATES.map((template) => template.id));

export const starterById = (id: string | null | undefined): (typeof STARTER_TEMPLATES)[number] | null =>
	STARTER_TEMPLATES.find((template) => template.id === id) ?? null;

export const sampleRows = (template: StarterTemplate): StarterRow[] =>
	template.sample.map((row) => sanitizeRow(template, row));

const sanitizeRow = (template: StarterTemplate, value: unknown): StarterRow => {
	const source = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const row: StarterRow = {};
	for (const field of template.fields) {
		const raw = source[field.key];
		row[field.key] = typeof raw === 'string' ? raw.slice(0, STARTER_FIELD_MAX) : '';
	}
	return row;
};

export const sanitizeStarterRows = (template: StarterTemplate, value: unknown): StarterRow[] => {
	if (!Array.isArray(value)) return sampleRows(template);
	return value.slice(0, STARTER_ROW_MAX).map((row) => sanitizeRow(template, row));
};

export const emptyStarterRow = (template: StarterTemplate): StarterRow => sanitizeRow(template, {});

export const readStarterDrafts = (raw: string | null): StarterDraftFile => {
	const empty: StarterDraftFile = { version: 1, lastId: null, drafts: {} };
	if (!raw) return empty;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return empty;
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;
	const record = parsed as Record<string, unknown>;
	const drafts: StarterDraftFile['drafts'] = {};
	const source = record.drafts && typeof record.drafts === 'object' && !Array.isArray(record.drafts) ? (record.drafts as Record<string, unknown>) : {};
	for (const template of STARTER_TEMPLATES) {
		if (template.id in source) drafts[template.id] = sanitizeStarterRows(template, source[template.id]);
	}
	const lastId = typeof record.lastId === 'string' && templateIds.has(record.lastId) ? (record.lastId as StarterId) : null;
	return { version: 1, lastId, drafts };
};

export const writeStarterDrafts = (file: StarterDraftFile): string => {
	const drafts: StarterDraftFile['drafts'] = {};
	for (const template of STARTER_TEMPLATES) {
		const rows = file.drafts[template.id];
		if (rows) drafts[template.id] = sanitizeStarterRows(template, rows);
	}
	const lastId = file.lastId && templateIds.has(file.lastId) ? file.lastId : null;
	return JSON.stringify({ version: 1, lastId, drafts } satisfies StarterDraftFile);
};

export const resumeStarterHref = (raw: string | null): string | null => {
	const file = readStarterDrafts(raw);
	const id = file.lastId && file.drafts[file.lastId] ? file.lastId : STARTER_TEMPLATES.find((template) => file.drafts[template.id])?.id;
	return id ? `${GROWTH_PATHS.start}?template=${id}` : null;
};

export const starterThingValue = (template: StarterTemplate, rows: readonly StarterRow[]) => ({
	title: template.title,
	about: template.summary,
	entries: sanitizeStarterRows(template, rows).map((row) => ({ ...row }))
});

export const SUPPORTER_TIERS = [
	{
		id: 'use',
		title: 'Use Thingtime',
		priceLabel: 'Free while in beta',
		copy: 'Make things, try the starter, and use the web app. iOS, Raycast and the REST API are part of the same product.',
		action: { label: 'Try a starter', href: GROWTH_PATHS.start, external: false }
	},
	{
		id: 'contribute',
		title: 'Contribute',
		priceLabel: 'You choose the amount on GoFundMe',
		copy: 'An optional one-off or monthly contribution toward hosting, storage, AI usage and development. GoFundMe handles the payment and adds a donor fee for monthly giving.',
		action: { label: 'Contribute on GoFundMe', href: SUPPORT_CAMPAIGN_URL, external: true }
	},
	{
		id: 'setup',
		title: 'Get hands-on help',
		priceLabel: 'Quoted before any work',
		copy: 'Paid help setting up Thingtime or building a workflow. Scope, availability and price are agreed in writing first. Nothing on this page is an offer you can accept by paying.',
		action: { label: 'Request a setup quote', href: `${SUPPORT_PATH}?inquiry=setup`, external: false }
	},
	{
		id: 'sponsor',
		title: 'Sponsor',
		priceLabel: 'Agreed separately',
		copy: 'A business can support Thingtime with funding, infrastructure or service credits. Recognition and terms are discussed before anyone commits.',
		action: { label: 'Discuss sponsorship', href: `${SUPPORT_PATH}?inquiry=sponsorship`, external: false }
	},
	{
		id: 'partner',
		title: 'Partner or invest',
		priceLabel: 'A conversation, not a checkout',
		copy: 'There is no public round, valuation or investment instrument on this page. If you want to talk about backing the project, write to us and we will reply as we can.',
		action: { label: 'Start a conversation', href: `${SUPPORT_PATH}?inquiry=partner`, external: false }
	}
] as const;

export const TRACTION_PLACEHOLDERS = [
	{ label: 'Accounts created', value: '[fill in]' },
	{ label: 'Things saved', value: '[fill in]' },
	{ label: 'Public links shared', value: '[fill in]' },
	{ label: 'Monthly infrastructure cost', value: '[fill in]' }
] as const;

export const ROADMAP = {
	now: [
		{ title: 'Web, iOS, Raycast and the API', copy: 'One product across the surfaces that already ship in this repository.' },
		{ title: 'Things you can edit and share', copy: 'Posts, pages, files and ordinary things, with audiences you choose.' },
		{ title: 'A starter you can try first', copy: 'Car log, tool lending, recipes and notes, in this browser, before an account.' },
		{ title: 'A public way to support the work', copy: 'GoFundMe contributions, setup quotes and sponsorship enquiries. Contributions do not purchase services.' }
	],
	next: [
		{ title: 'Save a starter into an account', copy: 'The browser draft is a first step. The intended follow-up is one action that keeps those entries as your things.' },
		{ title: 'Clearer public pages', copy: 'Shared pages already carry link previews. The next pass is a stronger first impression for someone who has never seen Thingtime.' },
		{ title: 'Founder-supplied traction', copy: 'The partner page reserves space for real counts. They stay marked to fill in until the founder replaces them.' }
	],
	later: [
		{ title: 'Supporter recognition', copy: 'A way to thank people who contribute or sponsor, without selling access to the product.' },
		{ title: 'More starters from real use', copy: 'New templates should come from things people actually keep, not from a longer guessed list.' }
	]
} as const;

export const PUBLIC_CHANGELOG = [
	{ title: 'Support page', copy: 'A public page for GoFundMe contributions, setup quotes and sponsorship, with the contribution terms written on the page.' },
	{ title: 'Share previews', copy: 'Public posts, profiles, media and pages can render a link preview from the thing itself.' },
	{ title: 'Try, pricing, partners, roadmap', copy: 'A no-account starter, an honest tier page, a partner page with empty traction slots, and this roadmap.' }
] as const;

export const GROWTH_LINKS = [
	{ href: GROWTH_PATHS.start, label: 'Try a starter' },
	{ href: GROWTH_PATHS.pricing, label: 'Pricing' },
	{ href: GROWTH_PATHS.partners, label: 'Partners' },
	{ href: GROWTH_PATHS.roadmap, label: 'Roadmap' },
	{ href: SUPPORT_PATH, label: 'Support' }
] as const;

export const CONTRIBUTION_TERMS =
	'Contributions support the project; they do not purchase AI credits or paid services.';

export const PARTNER_EMAIL = SUPPORT_EMAIL;

const dollarAmount = /\$\s?\d/;

export const growthCopyBlobs = (): string[] => {
	const blobs: string[] = [CONTRIBUTION_TERMS, PARTNER_EMAIL];
	const walk = (value: unknown) => {
		if (typeof value === 'string') blobs.push(value);
		else if (Array.isArray(value)) value.forEach(walk);
		else if (value && typeof value === 'object') Object.values(value).forEach(walk);
	};
	walk(STARTER_TEMPLATES);
	walk(SUPPORTER_TIERS);
	walk(TRACTION_PLACEHOLDERS);
	walk(ROADMAP);
	walk(PUBLIC_CHANGELOG);
	walk(GROWTH_LINKS);
	return blobs;
};

export const growthCopyHasInventedMoney = () => growthCopyBlobs().some((blob) => dollarAmount.test(blob));
