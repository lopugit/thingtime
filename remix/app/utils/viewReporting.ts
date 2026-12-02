// View-reporting privacy preference (Settings → Profile → Privacy). Shared by
// the server (views.ts, users.ts) and the client (settings dropdown, view
// tracker) so both sides agree on the closed set of modes.
//
//   standard  — the default ("private views" OFF): your views count and post
//               authors can see that you viewed and how many times
//   anonymous — your views still count, but authors only ever see an
//               anonymous viewer; new views are stored under a per-post
//               hash with no account id, and switching also anonymises the
//               views you already reported
//   none      — your views are not reported or counted at all
//
// Absent or unknown stored values mean `standard`, so existing accounts keep
// their current behaviour until they choose otherwise.

// Client requirement map: the author viewer list and the preference write
// each negotiate their own feature on the selected origin.
export const VIEW_STATS_REQUIREMENTS = {
	'api.things-views': '1.1.0',
	'api.users-profile': '1.3.0'
} as const;

export const VIEW_REPORTING_MODES = ['standard', 'anonymous', 'none'] as const;
export type ViewReportingMode = (typeof VIEW_REPORTING_MODES)[number];
export const DEFAULT_VIEW_REPORTING: ViewReportingMode = 'standard';

export const isViewReportingMode = (value: unknown): value is ViewReportingMode =>
	typeof value === 'string' && (VIEW_REPORTING_MODES as readonly string[]).includes(value);

export const normalizeViewReporting = (value: unknown): ViewReportingMode =>
	isViewReportingMode(value) ? value : DEFAULT_VIEW_REPORTING;

// Modes whose identity must never be shown to post authors.
export const viewReportingHidesIdentity = (mode: ViewReportingMode): boolean => mode !== 'standard';

export const VIEW_REPORTING_OPTIONS: ReadonlyArray<{ value: ViewReportingMode; label: string; summary: string; description: string }> = [
	{
		value: 'standard',
		label: 'Off — show my name',
		summary: 'Views shown with your name',
		description: 'Your views count, and authors can see that you viewed their posts and how many times.'
	},
	{
		value: 'anonymous',
		label: 'Report anonymously',
		summary: 'Views reported anonymously',
		description: 'Your views still count, but authors only see an anonymous viewer. Views you already reported become anonymous too.'
	},
	{
		value: 'none',
		label: "Don't report my views",
		summary: 'Views not reported',
		description: 'Your views are not counted. Views you already reported stay in the totals but become anonymous.'
	}
];

export const viewReportingOption = (mode: ViewReportingMode) =>
	VIEW_REPORTING_OPTIONS.find((option) => option.value === mode) || VIEW_REPORTING_OPTIONS[0];
