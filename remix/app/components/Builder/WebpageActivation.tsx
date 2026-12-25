import React from 'react';
import { Button, Flex, Spinner, Text } from '@chakra-ui/react';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { ThingtimeApiError } from '~/hooks/apiFailure';
import { useApi } from '~/hooks/useApi';
import { useDataPlane } from '~/hooks/useDataPlane';
import { HOST_RUN_MS } from '~/utils/workGuard';
import {
	nextWebpageActivationBoundary, webpageActivationKey, webpageActivationQuery,
	WEBPAGE_ACTIVATION_REQUIREMENTS, type ResolvedWebpageActivation as ActivationBinding
} from '~/schemas/webpageActivation';
import { useDrawn } from '../Actions/drawn';
import { reviewRefusal } from '~/utils/contentReview';
import { activationMayHaveWritten } from './activationWait';
import { loadWebpageClient } from './useWebpage';
import { useWebpageRuntime } from './webpageRuntime';

type State = { identity: object; binding: string; key: string; phase: 'running' | 'error' | 'done'; attempts: number; scheduleChanged?: boolean; waits?: boolean; revision?: string; rereading?: boolean };

/** The result of a page's activation while the Builder has the page open. Saving
 * the page and going through Layout or Builder do not open it again. */
export type ActivationSession = { current: { page: string; key: string; query: ReturnType<typeof webpageActivationQuery> } | null };

export function RefreshWebpageActivationSchedule({ refresh }: { refresh: () => void }) {
	const { last } = useWebpageRuntime();
	const refreshed = React.useRef<typeof last>(null);
	React.useEffect(() => {
		if (!last?.ok || refreshed.current === last) return;
		refreshed.current = last;
		refresh();
	}, [last, refresh]);
	React.useEffect(() => {
		const visible = () => { if (document.visibilityState !== 'hidden') refresh(); };
		const restored = (event: PageTransitionEvent) => { if (event.persisted) visible(); };
		document.addEventListener('visibilitychange', visible);
		window.addEventListener('pageshow', restored);
		return () => {
			document.removeEventListener('visibilitychange', visible);
			window.removeEventListener('pageshow', restored);
		};
	}, [refresh]);
	return null;
}

export function WebpageActivation({ binding, revision, scheduleRevision, refreshPage, landedReads, refreshSchedule, session }: {
	binding: ActivationBinding; revision: string; scheduleRevision?: string; refreshPage: () => void; landedReads?: number; refreshSchedule?: () => void; session?: ActivationSession
}) {
	const runtime = useWebpageRuntime();
	const dataPlane = useDataPlane();
	const api = useApi();
	const bindingKey = JSON.stringify([binding, session ? null : revision, scheduleRevision]);
	const [visibleState, setVisibleState] = React.useState<State | null>(null);
	const runState = React.useRef<State | null>(null);
	const attempted = React.useRef<{ identity: object; binding: string; keys: Set<string> } | null>(null);
	// The opening that already had its one automatic new run.
	const recovered = React.useRef<object | null>(null);
	const { refused, cleared } = useDrawn();
	const current = React.useRef({ runtime, binding, bindingKey, api, revision, refused });
	current.current = { runtime, binding, bindingKey, api, revision, refused };
	const retry = React.useRef<(() => void) | undefined>(undefined);
	const rearm = React.useRef<(() => void) | undefined>(undefined);
	// The identity whose first run was already due; that one alone can leave
	// sources as they are, because they were read just before it.
	const opened = React.useRef<object | null>(null);
	const { identity, pageId, settleActivation, edit } = runtime;
	// Another mode of the Builder starts new page state without opening the page
	// again, so the last result is applied once more.
	const sessionPage = JSON.stringify([pageId, runtime.viewer.id, dataPlane, bindingKey]);
	const done = () => (session?.current?.page === sessionPage ? session.current : null);
	React.useEffect(() => {
		const last = done();
		if (last?.key === webpageActivationKey(binding)) current.current.runtime.applyActivationQuery(last.query);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of mode
	}, [edit, identity]);

	React.useEffect(() => {
		if (!pageId || !dataPlane || !runtime.viewer.signedIn || runtime.sharedRun) return;
		if (attempted.current?.identity !== identity || attempted.current.binding !== bindingKey)
			attempted.current = { identity, binding: bindingKey, keys: new Set(done() ? [done()!.key] : []) };
		const attemptedKeys = attempted.current.keys;
		const interrupted = runState.current;
		if (interrupted?.identity === identity && interrupted.binding === bindingKey && interrupted.phase === 'error')
			setVisibleState(interrupted);
		const controller = new AbortController();
		const origin = window.location.origin;
		let timer = 0;
		const stillCurrent = () => !controller.signal.aborted && current.current.runtime.identity === identity &&
			current.current.bindingKey === bindingKey && window.location.origin === origin;
		const begin = (manual = false, reconciled = false, opening = false) => {
			if (!stillCurrent() || document.visibilityState === 'hidden') return;
			const { binding, revision, api, runtime } = current.current;
			const key = webpageActivationKey(binding);
			const stored = runState.current;
			const before = stored?.identity === identity && stored.binding === bindingKey && stored.key === key ? stored : null;
			// StrictMode, focus, read refresh and an older completion cannot
			// create another run. The only same-key retry is explicit.
			if (manual ? !before || before.phase !== 'error' || before.attempts >= 2 : attemptedKeys.has(key)) return;
			if (stored?.identity === identity && stored.binding === bindingKey && stored.phase === 'running') return;
			if (manual && before && refreshSchedule && !reconciled) {
				const checking: State = { ...before, phase: 'running' };
				runState.current = checking;
				setVisibleState(checking);
				const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
				void loadWebpageClient({ kind: 'id', id: pageId }, signal).then(fresh => {
					if (!stillCurrent() || runState.current !== checking) return;
					const sameSchedule = fresh.status === 'ready' && fresh.data.page?.id === pageId &&
						fresh.data.page.updatedAt === revision && fresh.data.activationSchedule?.revision === scheduleRevision &&
						fresh.data.activationSchedule?.cutoffTime === binding.cutoffTime;
					const next = { ...before, attempts: sameSchedule && !before.scheduleChanged ? before.attempts : before.attempts + 1 };
					runState.current = next;
					setVisibleState(next);
					if (sameSchedule && !before.scheduleChanged) {
						if (webpageActivationKey(binding) === key) begin(true, true);
						else schedule();
					} else if (!sameSchedule && fresh.status !== 'error') refreshSchedule();
				});
				return;
			}
			const state: State = { identity, binding: bindingKey, key, revision, phase: 'running', attempts: (before?.attempts ?? 0) + 1 };
			attemptedKeys.add(key);
			runState.current = state;
			setVisibleState(state);
			const active = () => stillCurrent() && runState.current === state;
			const finish = (phase: State['phase'], scheduleChanged = false, waits = false) => {
				if (!active()) return;
				const next = { ...state, phase, scheduleChanged, waits, rereading: false };
				runState.current = next;
				setVisibleState(next);
				settleActivation();
			};
			void (async () => {
				try {
					const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(HOST_RUN_MS + 20_000)]);
					// The wait of the page's sources ends with the timeout even if a step does not stop for it.
					signal.addEventListener('abort', () => {
						if (state.rereading) finish('error');
						else if (active()) settleActivation();
					}, { once: true });
					for (const [feature, version] of Object.entries(WEBPAGE_ACTIVATION_REQUIREMENTS)) {
						await requireThingtimeCapability(feature, version, origin, { fetch, currentOrigin: () => window.location.origin, signal });
						if (!active()) return;
					}
					const result = await api.v1.actions.run({
						source: 'activation', action: binding.action, activationPageId: pageId,
						activationPageRevision: revision, activationScheduleRevision: scheduleRevision, activationOnceKey: key
					}, { signal });
					if (!active()) return;
					if (result?.status !== 'ok') {
						finish('error', result?.reason === 'activation-schedule-changed');
						return;
					}
					if (webpageActivationKey(binding) === key) {
						// This captured setter cannot affect a different navigation
						// generation; it also ignores manually selected query keys.
						// Only a change between Edit and View keeps the result.
						const query = webpageActivationQuery(binding, result.result);
						if (session) session.current = { page: sessionPage, key, query };
						(current.current.runtime.edit === runtime.edit ? runtime : current.current.runtime).applyActivationQuery(query);
						// Refresh reads once after the activation; they cannot re-arm it.
						// A first run that changed no data leaves the rest as they are:
						// a source whose inputs changed, or that waited, reads anyway.
						if (!opening || (!binding.readAfter && activationMayHaveWritten(result))) current.current.runtime.refresh();
					}
					finish('done');
				} catch (error) {
					// Nothing ran. The review of the page starts it (the effect on `cleared`).
					const waits = reviewRefusal(error);
					if (waits) {
						if (!active()) return;
						finish('error', false, true);
						void current.current.refused(waits).catch(() => {});
						return;
					}
					const scheduleChanged = error instanceof ThingtimeApiError && error.status === 409 && error.reason === 'activation-schedule-changed';
					const recover = active() && recovered.current !== identity;
					if (recover && error instanceof ThingtimeApiError && error.status === 409 && error.reason === 'activation-page-changed') {
						// Nothing ran. The new revision starts the one new run; until the
						// page is read, this run counts as running and its status stays.
						recovered.current = identity;
						state.rereading = true;
						refreshPage();
						return;
					}
					finish('error', scheduleChanged);
					if (recover && scheduleChanged && refreshSchedule) {
						recovered.current = identity;
						// The server refused the stale revision before executing. A
						// newly resolved revision can arm a run with current inputs.
						refreshSchedule();
					}
				} finally {
					if (stillCurrent() && webpageActivationKey(binding) !== key) schedule();
				}
			})();
		};
		const schedule = () => {
			window.clearTimeout(timer);
			if (!stillCurrent()) return;
			const opening = opened.current !== identity;
			opened.current = identity;
			begin(false, false, opening);
			// Nothing started (a hidden tab), so there is nothing to wait for.
			if (runState.current?.identity !== identity || runState.current.phase !== 'running') settleActivation();
			const time = Date.now();
			const next = nextWebpageActivationBoundary(current.current.binding, time);
			if (next !== null) timer = window.setTimeout(schedule, Math.max(1000, next - time + 50));
		};
		// Wait one task so a discarded StrictMode mount can't launch a write.
		timer = window.setTimeout(schedule, 0);
		rearm.current = schedule;
		retry.current = () => { recovered.current = null; begin(true); };
		document.addEventListener('visibilitychange', schedule);
		window.addEventListener('pageshow', schedule);
		return () => {
			controller.abort();
			window.clearTimeout(timer);
			document.removeEventListener('visibilitychange', schedule);
			window.removeEventListener('pageshow', schedule);
			retry.current = undefined;
			rearm.current = undefined;
			const pending = runState.current;
			if (pending?.identity === identity && pending.binding === bindingKey && pending.phase === 'running' && !pending.rereading) {
				// An interrupted call may have committed. Never automatically
				// replay it in this opening; a retry uses the same civil key.
				runState.current = { ...pending, phase: 'error' };
				settleActivation();
			}
		};
	}, [identity, pageId, bindingKey, scheduleRevision, refreshPage, refreshSchedule, dataPlane, runtime.viewer.signedIn, runtime.sharedRun, settleActivation]);

	// The page was read again. In the Builder a new revision does not open the page
	// again, so the refused run, which ran nothing, starts from here. Without a new
	// revision the read failed, or a draft with unsaved edits kept its own.
	React.useEffect(() => {
		const waiting = runState.current;
		if (!waiting?.rereading || waiting.identity !== identity || waiting.binding !== bindingKey) return;
		if (waiting.revision !== revision) {
			attempted.current?.keys.delete(waiting.key);
			runState.current = null;
			rearm.current?.();
			return;
		}
		const next: State = { ...waiting, phase: 'error', rereading: false };
		runState.current = next;
		setVisibleState(next);
		settleActivation();
	}, [landedReads, revision, identity, bindingKey, settleActivation]);

	const clearedBefore = React.useRef(cleared);
	React.useEffect(() => {
		if (clearedBefore.current === cleared) return;
		clearedBefore.current = cleared;
		const waiting = runState.current;
		if (!waiting?.waits || waiting.identity !== identity) return;
		attempted.current?.keys.delete(waiting.key);
		runState.current = null;
		setVisibleState(null);
		rearm.current?.();
	}, [cleared, identity]);

	const state = visibleState?.identity === identity && (visibleState.binding === bindingKey || visibleState.rereading) ? visibleState : null;
	if (!state || state.phase === 'done' || state.waits) return null;
	// Over the page, without a height of its own: the page does not move when the run starts or ends.
	if (state.phase === 'running') return (
		<Flex position="relative" zIndex={1} height={0} flexShrink={0} justify="center" pointerEvents="none">
			<Flex as="span" role="status" aria-label="Preparing this page" position="absolute" top="4px" p="4px" borderRadius="full" bg="var(--tt-surface, #fafafb)">
				<Spinner size="xs" aria-hidden sx={{ '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />
			</Flex>
		</Flex>
	);
	return (
		<Flex align="center" gap={2} px={3} py={1} wrap="wrap">
			<Text role="status" fontSize="sm">{state.scheduleChanged ? 'The page schedule changed. Refresh it to continue.' : 'Couldn’t run the page setup.'}</Text>
			{state.attempts < 2 && <Button size="xs" variant="ghost" onClick={() => retry.current?.()}>Retry</Button>}
		</Flex>
	);
}
