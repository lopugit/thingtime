import type { FeatureLimitsWire } from '../api/utils/subscriptions/featureLimits';

export const APP_DATA_FOLDER_REF = '$app.dataFolderId';

/** True when a program reads $app.dataFolderId anywhere, so the runtime has to find the folder first. */
export const usesAppDataFolder = (value: unknown): boolean =>
	value === APP_DATA_FOLDER_REF || (!!value && typeof value === 'object' && Object.values(value).some(usesAppDataFolder));

// API requests are ordinary configurable Action steps, not app-specific commands.
// Credentials and caller identity remain outside the saved program.
export const BROWSER_ACTION_OPS = ['http.request', 'compute', 'fail', 'return', 'actions.invoke', 'each'] as const;
export const ACTION_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const isActionHttpPath = (value: unknown): value is string =>
	typeof value === 'string' && /^\/api\/v1\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value) && value.length <= 240;
export const actionHttpEndpoint = (method: unknown, path: unknown): string | null =>
	typeof method === 'string' && (ACTION_HTTP_METHODS as readonly string[]).includes(method) && isActionHttpPath(path) ? `${method} ${path}` : null;
/** Requests known to change nothing. A GET alone does not say so: every route also
 * answers GET `<route>-get`, which can carry a write, and some GET routes run jobs. */
const READ_ENDPOINTS: readonly unknown[] = ['GET /api/v1/things', 'GET /api/v1/things/search'];
export const isReadRequest = (method: unknown, path: unknown): boolean => READ_ENDPOINTS.includes(actionHttpEndpoint(method, path));
/** The host puts this on each request that an Action sends. A step cannot set or
 * remove a header. */
export const ACTION_REQUEST_HEADER = 'X-Thingtime-Action-Request';
/** Routes whose POST is a decision that a person makes for themselves. */
const OWN_DECISIONS: readonly unknown[] = ['/api/v1/things/review', '/api/v1/actions/run-scope'];
/** Why an Action may not send this request, or null. Trusting what an app wrote and
 * approving content are a person's own decisions, so no program makes them. */
export const refusedActionRequest = (path: unknown, body: unknown, method: unknown = 'POST'): string | null =>
	path === '/api/v1/things/bulk' && (body as { op?: unknown } | null | undefined)?.op === 'trust' ? 'An Action cannot trust a Thing that an app wrote. Its owner does that' :
	OWN_DECISIONS.includes(path) && method !== 'GET' ? 'An Action cannot approve something for a person. They do that on Thingtime' : null;
export const isActionHttpEndpoint = (value: unknown): value is string => {
	if (typeof value !== 'string') return false;
	const [method, path, extra] = value.split(' ');
	return !extra && actionHttpEndpoint(method, path) === value;
};

/** From this version of api.actions-run a client names what was drawn in each run
 * that starts from a page or a Component. */
export const RENDERED_RUN_VERSION = '1.55.0';

export type PreparedBrowserAction = {
	ok: true;
	status: 'prepared';
	execution: 'browser';
	actionId: string;
	viewer: { id: string; username?: string | null };
	program: Record<string, any>;
	inputs: Record<string, unknown>;
	featureLimits?: FeatureLimitsWire;
	/** The runner's own folder for the app it was started from ($app.dataFolderId). */
	app?: { dataFolderId: string };
};

// What the first browser protocol could run. A saved knob above these needs a
// client that speaks 1.8.
export const BROWSER_ACTION_LEGACY_LIMITS = { timeoutMs: 10_000, maxResultBytes: 256 * 1024 } as const;

// An author may bound the calculations of their own browser Action. Anything
// they leave out uses the account's subscription tier.
export type BrowserExpressionLimits = { nodes?: number; listItems?: number };
export function parseBrowserExpressionLimits(value: unknown): BrowserExpressionLimits | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const input = value as Record<string, unknown>;
	if (Object.keys(input).some((key) => !(key === 'nodes' || key === 'listItems'))) return null;
	const result: BrowserExpressionLimits = {};
	for (const key of ['nodes', 'listItems'] as const) {
		const amount = input[key];
		if (amount === undefined) continue;
		if (!Number.isSafeInteger(amount) || Number(amount) < 1) return null;
		result[key] = Number(amount);
	}
	return result;
}
