import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { EXPECTED_ACTOR_HEADER } from '~/api/utils/auth/expectedActor';
import { isBuilderApp, type ThingsThing } from '../Things/thingsCore';

// "Copy this app": one request copies every page, Component, Action and schema
// of an app and none of its saved rows (POST /api/v1/things/fork, scope "app").
// Any surface asks for it with openCopyApp; CopyAppHost shows the one dialog.

export type CopyAppTarget = { id: string; key?: string };
export const OPEN_COPY_APP = 'thingtime:copy-app';
export const openCopyApp = (target: CopyAppTarget) => window.dispatchEvent(new CustomEvent(OPEN_COPY_APP, { detail: target }));

const THING_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const parseCopyAppTarget = (value: unknown): CopyAppTarget | null => {
	const { id, key } = (value || {}) as Record<string, unknown>;
	if (typeof id !== 'string' || !THING_ID.test(id)) return null;
	return { id, ...(typeof key === 'string' && key ? { key } : {}) };
};

/** A page, or the folder of an app. A menu hint: the server decides. */
export const isCopyableApp = (thing: (Pick<ThingsThing, 'thingtime'> & Partial<Pick<ThingsThing, 'crystal' | 'folderId'>>) | null | undefined): boolean =>
	!!thing && (thing.thingtime.includes('webpage') || isBuilderApp({ crystal: {}, folderId: null, ...thing }));

export type AppPreview = {
	name: string;
	parts: Partial<Record<string, number>>;
	/** Data Things that an Action names by id and that stay with their owner. */
	rowsLeft: number;
	/** Parts that are shared only by link and that nothing in the copy names. */
	leftOut: number;
	activations: { page: string; action: string; cadence: 'open' | 'day' }[];
};

/** The server's reason, with one line for every part that is missing. */
export class CopyAppError extends Error {
	constructor(message: string, public readonly refused: string[] = []) {
		super(message);
		this.name = 'CopyAppError';
	}
}

type Boundary = { actorId: string; current: () => boolean; signal: AbortSignal };
type Ports = { requireCapability: (feature: string, version: string) => Promise<unknown>; fetch: typeof fetch };
const browser: Ports = { requireCapability: requireThingtimeCapability, fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) };

const UNCONFIRMED = 'The connection ended before the copy was confirmed. Look for a new app in your Things before you try again.';

// Null when the account or the dialog changed: nobody is waiting for the answer.
const send = async (target: CopyAppTarget, options: { preview?: true; activation?: boolean }, boundary: Boundary, ports: Ports): Promise<any | null> => {
	const current = () => !boundary.signal.aborted && boundary.current();
	if (!current()) return null;
	await ports.requireCapability('api.things-fork', '1.11.0');
	await ports.requireCapability('api.actions-run', '1.7.0'); // shared expected-actor request fence
	if (!current()) return null;
	let response: Response;
	let data: any;
	try {
		response = await ports.fetch('/api/v1/things/fork', {
			method: 'POST',
			credentials: 'same-origin',
			redirect: 'error',
			headers: { 'Content-Type': 'application/json', [EXPECTED_ACTOR_HEADER]: boundary.actorId },
			body: JSON.stringify({ id: target.id, ...(target.key ? { key: target.key } : {}), scope: 'app', ...options }),
			// A little longer than the host lets a request run, so the server's own answer comes first.
			signal: AbortSignal.any([boundary.signal, AbortSignal.timeout(310_000)])
		});
		data = await response.json();
	} catch (error) {
		if (!current()) return null;
		throw options.preview ? new CopyAppError('Could not read this app. Check your connection and try again.') : new CopyAppError(UNCONFIRMED);
	}
	if (!current()) return null;
	if (!response.ok || !data?.ok)
		throw new CopyAppError(
			typeof data?.error === 'string' ? data.error : 'Could not copy this app',
			Array.isArray(data?.refused) ? data.refused.filter((line: unknown) => typeof line === 'string') : []
		);
	return data;
};

export const previewAppCopy = async (target: CopyAppTarget, boundary: Boundary, ports: Ports = browser): Promise<AppPreview | null> => {
	const data = await send(target, { preview: true }, boundary, ports);
	return data && { name: String(data.name || 'App'), parts: data.parts || {}, rowsLeft: Number(data.rowsLeft) || 0, leftOut: Number(data.leftOut) || 0, activations: Array.isArray(data.activations) ? data.activations : [] };
};

/** Copies the app and answers with the address of the copy. */
export const copyApp = async (target: CopyAppTarget, activation: boolean, boundary: Boundary, ports: Ports = browser): Promise<string | null> => {
	const data = await send(target, { activation }, boundary, ports);
	if (!data) return null;
	if (typeof data.pageId === 'string' && THING_ID.test(data.pageId)) return `/p/${encodeURIComponent(data.pageId)}`;
	if (typeof data.id === 'string' && THING_ID.test(data.id)) return `/builder?app=${encodeURIComponent(data.id)}`;
	throw new CopyAppError(UNCONFIRMED);
};

const PART_NAMES: [string, string, string][] = [
	['webpage', 'page', 'pages'],
	['component', 'Component', 'Components'],
	['action', 'Action', 'Actions'],
	['schema', 'schema', 'schemas']
];

/** "2 pages, 1 Component and 5 Actions" */
export const appPartsText = (parts: AppPreview['parts']): string =>
	PART_NAMES.flatMap(([kind, one, many]) => (parts[kind] ? [`${parts[kind]} ${parts[kind] === 1 ? one : many}`] : []))
		.join(', ')
		.replace(/, ([^,]*)$/, ' and $1');

export const activationText = ({ page, action, cadence }: AppPreview['activations'][number]): string =>
	`${action}, ${cadence === 'day' ? 'once a day when you open' : 'each time you open'} ${page}`;
