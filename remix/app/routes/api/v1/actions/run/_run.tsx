import { json, readJsonBody, tierBodyBudget } from '~/api/http';
import { accountFeatureLimits } from '~/api/utils/subscriptions/accountFeatureLimits';
import { getScopedActor } from '~/api/utils/auth/scopedUser';
import { enforceRateLimit, rateLimitedResponseInit } from '~/api/utils/rateLimit/enforce';
import { runAction } from '~/api/utils/actions/execute';
import { drawnWaits, renderedRunRefusal } from '~/api/utils/actions/renderedRun';
import { runDelegatedAction } from '~/api/utils/actions/delegatedRun';
import { ownAppContext, runAppDataAction } from '~/api/utils/actions/appDataRun';
import { getThingsCollection } from '~/api/utils/mongodb/collections';
import { validRequestId } from '~/api/utils/things/requestReceipt';
import { isCustomMongoEndpointActive } from '~/api/utils/mongodb/endpoint';
import { getThing, isFail, readWebpageActivationCutoff, viewerOf, withFriendIds, withLinkKeys, type Fail, type ThingDoc } from '~/api/utils/things/things';
import { readApproval, type ReviewNeeded } from '~/api/utils/things/contentApproval';
import { askForReview } from '~/api/utils/things/contentReview';
import { resolveSharedComposition } from '~/api/utils/actions/sharedComposition';
import { EXPECTED_ACTOR_HEADER } from '~/api/utils/auth/expectedActor';
import { isSameOriginAttachmentRequest } from '~/api/utils/attachments/attachmentResponses';
import { isPrivateActivationPage, savedPageActivation, webpageActivationKey } from '~/schemas/webpageActivation';
import { EXPECTED_DATA_PLANE_HEADER, isDataPlane } from '~/utils/dataPlane';

// POST /api/v1/actions/run — execute one action thing inside its declared
// capability + budget envelope. Ordinary runs require a user session. Shared
// runs instead authorize a stored root and execute read-only, without private
// author/visitor account authority or persistent run records.

const refused = ({ status, ...answer }: Fail | ReviewNeeded, headers?: Record<string, string>) => json(answer, { status, ...(headers ? { headers } : {}) });

export const action = async ({ request }: { request: Request }) => {
	const actor = await getScopedActor(request, 'actions.run');
	const user = actor?.user;
	const limit = await enforceRateLimit(request, 'actions.run', user ? `user:${user.id}` : null);
	if (!limit.allowed) {
		return json({ ok: false, error: 'Actions are running very fast — take a breather ⚡' }, rateLimitedResponseInit(limit));
	}
	const body = await readJsonBody(request, tierBodyBudget(await accountFeatureLimits(user)));
	const sharedRoot = body?.sharedRoot;
	if (sharedRoot !== undefined && (typeof sharedRoot !== 'string' || !sharedRoot || sharedRoot.length > 128)) {
		return json({ ok: false, error: 'sharedRoot must be a Thing id' }, { status: 400 });
	}
	// Ask for a run with the Action owner's authority (delegatedRun.ts). Only a
	// signed-in account the owner chose gets one, and only when it asks.
	const delegated = body?.delegated;
	if (delegated !== undefined && typeof delegated !== 'boolean') return json({ ok: false, error: 'delegated must be true or false' }, { status: 400 });
	// The page opened by itself: no one pressed anything. Such a run needs the
	// owner's page-load approval and the visitor's agreement for this app.
	const load = body?.load;
	if (load !== undefined && (typeof load !== 'boolean' || (load && (!delegated || !sharedRoot)))) return json({ ok: false, error: 'load must be true or false, with delegated and sharedRoot' }, { status: 400 });
	// The opened page. The server works out its app, and the runner's own data
	// folder for that app, from the stored page; no folder can be sent.
	const page = body?.page, appData = body?.appData;
	if (page !== undefined && (typeof page !== 'string' || !page || page.length > 128)) return json({ ok: false, error: 'page must be a page id' }, { status: 400 });
	if (appData !== undefined && (typeof appData !== 'boolean' || (appData && (!page || sharedRoot !== undefined || delegated || body?.source === 'activation' || body?.execution !== undefined))))
		return json({ ok: false, error: 'appData must be true or false, with page and without sharedRoot, delegated, activation or browser execution' }, { status: 400 });
	const requestId = body?.requestId;
	if (requestId !== undefined && (!(delegated || appData) || !validRequestId(requestId))) return json({ ok: false, error: 'requestId must be 1 to 128 characters, with delegated or appData' }, { status: 400 });
	if (delegated && body?.source === 'activation') return json({ ok: false, error: 'Page activation cannot run an Action for someone else' }, { status: 400 });
	if (!user && (!sharedRoot || delegated)) return json({ ok: false, error: 'Sign in to run actions' }, { status: 401 });
	if (delegated && actor?.kind !== 'account') return json({ ok: false, error: 'Running another person’s Action requires your full account session' }, { status: 403 });
	if (body?.source === 'activation') {
		const headers = { 'Cache-Control': 'private, no-store' };
		const refuse = (status: number, error: string, reason?: string) => json({ ok: false, error, ...(reason ? { reason } : {}) }, { status, headers });
		if (sharedRoot !== undefined || actor?.kind !== 'account' || !user || user.accountKind !== 'user' || user.temporary || user.isCharacter ||
			request.headers.get(EXPECTED_ACTOR_HEADER) !== user.id || !isSameOriginAttachmentRequest(request))
			return refuse(403, 'Page activation requires your full owning account');
		if (!isDataPlane(request.headers.get(EXPECTED_DATA_PLANE_HEADER))) return refuse(400, 'Page activation requires the expected database');
		if (typeof body.activationPageId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.activationPageId) ||
			typeof body.activationPageRevision !== 'string' || typeof body.activationOnceKey !== 'string' ||
			body.inputs !== undefined || body.key !== undefined)
			return refuse(400, 'Invalid page activation request');
		const viewer = viewerOf(user);
		const getBinding = async () => {
			const page = await getThing(viewer, body.activationPageId);
			return isFail(page) ? null : savedPageActivation(page.thing, { userId: user.id, pageId: body.activationPageId, action: body.action, revision: body.activationPageRevision });
		};
		const saved = await getBinding();
		if (!saved) return refuse(409, 'The saved page activation is no longer available. Reopen the page.');
		// Nothing has run yet, so the caller may read the page again and ask once more.
		if (saved.changed) return refuse(409, 'The page was saved after it was opened. Reopen the page.', 'activation-page-changed');
		const { binding } = saved;
		// Read after the page itself, and compared with it before each step.
		const drawn = await (await getThingsCollection()).findOne({ shareId: body.activationPageId, ownerId: user.id } as any) as unknown as ThingDoc | null;
		if (!drawn || !(await readApproval(await getThingsCollection(), drawn, user.id)).approved) return refused(await askForReview(viewer!, drawnWaits(body.activationPageId, [body.activationPageId])), headers);
		const cutoffSource = typeof binding.cutoffTime === 'object' ? binding.cutoffTime : null;
		const schedule = cutoffSource ? await readWebpageActivationCutoff(viewer, cutoffSource) : null;
		if ((cutoffSource && !schedule) || schedule?.revision !== body.activationScheduleRevision)
			return refuse(409, 'The saved activation schedule changed or is unavailable.', 'activation-schedule-changed');
		const cutoffTime = typeof binding.cutoffTime === 'string' ? binding.cutoffTime : schedule?.cutoffTime;
		const onceKey = webpageActivationKey({ ...binding, cutoffTime });
		if (onceKey !== body.activationOnceKey) return refuse(409, 'The activation date changed. Reopen the page.');
		const getActionRevision = async () => {
			const result = await getThing(viewer, binding.action);
			if (isFail(result) || result.thing.id !== binding.action || result.thing.author?.id !== user.id ||
				!result.thing.thingtime.includes('action') || !isPrivateActivationPage(result.thing.acl) || result.thing.executionHeld)
				return null;
			return result.thing.updatedAt;
		};
		const actionRevision = await getActionRevision();
		if (!actionRevision) return refuse(403, 'Page activation requires your exact private Action');
		request.signal.throwIfAborted();
		const inputs = { ...binding.inputs, ...(binding.dayInput ? { [binding.dayInput]: onceKey } : {}) };
		let scheduleChangedDuringRun = false;
		const result = await runAction(viewer, { action: binding.action, inputs, source: 'activation', execution: body.execution, executionVersion: body.executionVersion }, undefined, {
			// The same folder as a control pressed on this saved page: the
			// request cannot name another page here.
			app: ownAppContext(viewerOf(user)!, body.activationPageId),
			firstPartyActorId: user.id, activation: { actionRevision, dayInput: binding.dayInput }, assertAuthorized: async () => {
				request.signal.throwIfAborted();
				const [currentBinding, currentActionRevision, currentSchedule] = await Promise.all([
					getBinding(), getActionRevision(), cutoffSource ? readWebpageActivationCutoff(viewer, cutoffSource) : null
				]);
				request.signal.throwIfAborted();
				if (currentSchedule?.revision !== schedule?.revision || currentSchedule?.cutoffTime !== schedule?.cutoffTime) {
					scheduleChangedDuringRun = true;
					throw new Error('The saved activation schedule changed while the Action was running');
				}
				if (!currentBinding || currentBinding.changed || currentActionRevision !== actionRevision) throw new Error('The saved page activation changed before the Action finished');
			}
		});
		return isFail(result) ? refused(result, headers) : json({
			...result, ...(scheduleChangedDuringRun ? { reason: 'activation-schedule-changed' } : {})
		}, { headers });
	}
	// An access token or connected app runs Actions with its own limits: its pat
	// context rides the viewer so its permissions, onlyCreatedThings, sandboxReads
	// and the audience fence apply to the run. Without one it never runs as the owner.
	const pat = actor && actor.kind !== 'account' ? actor.pat : null;
	if (actor && actor.kind !== 'account' && !pat) return json({ ok: false, error: 'This token cannot run Actions' }, { status: 403 });
	const viewer = await withFriendIds(withLinkKeys(user ? viewerOf(user, pat) : null, [typeof body?.key === 'string' ? body.key : '']));
	const shared = sharedRoot ? await resolveSharedComposition(viewer, sharedRoot, { contentRoot: true }) : undefined;
	if (isFail(shared)) return json({ ok: false, error: shared.error }, { status: shared.status });
	if (delegated && user) {
		// On a shared page the control names an Action by ID or key; only the
		// exact Action that the page includes is considered. Without a grant the
		// page keeps its ordinary read-only shared run below.
		const actionId = shared ? shared.actions.get(String(body?.action ?? '').trim())?.shareId : typeof body?.action === 'string' ? body.action.trim() : '';
		const ordinary = user.accountKind === 'user' && !user.temporary && !user.isCharacter && !isCustomMongoEndpointActive();
		if (!ordinary && !shared) return json({ ok: false, error: 'Running another person’s Action requires your full account session' }, { status: 403 });
		if (ordinary && actionId) {
			const perAction = await enforceRateLimit(request, 'actions.run', `user:${user.id}:action:${actionId}`);
			if (!perAction.allowed) return json({ ok: false, error: 'This Action is running very fast — take a breather ⚡' }, rateLimitedResponseInit(perAction));
			const run = await runDelegatedAction({ id: user.id, username: user.username }, { action: actionId, inputs: body?.inputs, requestId, ...(shared ? { page: { root: shared.root, viewer: viewer! } } : {}), ...(load && shared ? { loadedBy: shared.root } : {}) });
			if (run.ok === false) {
				if (run.granted || !shared) return json({ ok: false, error: run.error, ...(run.reason ? { reason: run.reason } : {}) }, { status: run.status });
			} else return json(run, { headers: { 'Cache-Control': 'private, no-store' } });
		} else if (!shared) return json({ ok: false, error: 'Which action? Pass its id' }, { status: 400 });
	}
	const fullAccount = !!user && actor?.kind === 'account' && user.accountKind === 'user' && !user.temporary && !user.isCharacter;
	if (appData && user) {
		if (!fullAccount || !isSameOriginAttachmentRequest(request)) return json({ ok: false, error: 'Using an app data folder requires your full account on Thingtime' }, { status: 403 });
		const own = await (await getThingsCollection()).findOne({ shareId: page, ownerId: user.id } as any, { projection: { _id: 1 } });
		if (!own) {
			const actionId = typeof body?.action === 'string' ? body.action.trim() : '';
			const perAction = await enforceRateLimit(request, 'actions.run', `user:${user.id}:action:${actionId.slice(0, 128)}`);
			if (!perAction.allowed) return json({ ok: false, error: 'This Action is running very fast — take a breather ⚡' }, rateLimitedResponseInit(perAction));
			const run = await runAppDataAction(viewer!, { page, action: actionId, inputs: body?.inputs, requestId });
			return run.ok === false ? json({ ok: false, error: run.error, ...(run.reason ? { reason: run.reason } : {}) }, { status: run.status }) : json(run, { headers: { 'Cache-Control': 'private, no-store' } });
		}
	}
	// A run of the viewer's own Action from drawn content uses only what they approved.
	const waits = user && !shared ? await renderedRunRefusal(viewer!, body ?? {}) : null;
	if (waits) return refused('review' in waits ? await askForReview(viewer!, waits as ReviewNeeded) : waits);
	const app = fullAccount && page && !shared ? { ...ownAppContext(viewerOf(user)!, page), required: !!appData } : undefined;
	const result = await runAction(user ? viewerOf(user, pat) : null, { action: body?.action, inputs: body?.inputs, source: body?.source, execution: body?.execution, executionVersion: body?.executionVersion }, shared, { firstPartyActorId: actor?.kind === 'account' ? user?.id : undefined, app });
	if (result.ok === false) return refused(result);
	return json(result, { headers: { 'Cache-Control': 'private, no-store' } });
};
