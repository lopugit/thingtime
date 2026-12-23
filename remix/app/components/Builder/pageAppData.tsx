import React from 'react';
import { AlertDialog, AlertDialogBody, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay, Button, Text } from '@chakra-ui/react';

import type { PageAppData } from '~/api/utils/actions/appDataRun';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { useLopu } from '~/components/Lopu/useLopu';
import { QuietButton, QuietRegion, QuietRow } from '~/components/Quiet';
import { quietStyle } from '~/theme/quiet';
import { pressIsSettled } from './pageDelegation';

// Presses on somebody else's page that use the visitor's own data folder for
// that app. The page is never told how one ended: nothing here writes to the
// page runtime, the pressed control or component state after the press. Only
// Thingtime's own toast says it, from the visitor's own run history.

export type AppDataPress = (inputs: Record<string, unknown>) => void;
export type PageAppDataState = {
	info: PageAppData;
	/** The handler for a control that names one of these Actions. */
	pressFor: (ref: string) => AppDataPress | undefined;
	choose: (agreed: boolean) => Promise<void>;
	asking: { name: string; inputs: Record<string, unknown>; agree: () => Promise<void> } | null;
	dismiss: () => void;
};
export const PageAppDataContext = React.createContext<PageAppDataState | null>(null);

export const appFolderHref = (folderId: string): string => `/things?folder=${encodeURIComponent(folderId)}`;

type Ended = { status?: string; error?: string | null } | null | undefined;
/** What the toast says. `run` is the visitor's own run record, when it could be read. */
export const appDataToast = (name: string, app: string, run: Ended): { title: string; description: string; status: 'success' | 'error' | 'info' } =>
	!run ? { title: `“${name}” was sent`, description: 'Thingtime could not read how it ended. Check your data folder before you press it again.', status: 'info' }
		: run.status === 'ok' ? { title: `“${name}” finished`, description: `Your data for “${app}” is in your own folder.`, status: 'success' }
			: { title: `“${name}” did not finish`, description: run.error || 'It stopped with an error.', status: 'error' };

const post = async (path: string, body: unknown): Promise<{ status: number; ok: boolean; data: any }> => {
	const response = await fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const data = await response.json().catch(() => null);
	return { status: response.status, ok: response.ok && !!data?.ok, data };
};

type Choice = { viewer: string | null; page: string | null; agreed: boolean };

export const usePageAppData = (resolved: PageAppData | null | undefined, pageId: string | null, viewerId: string | null, linkKey?: string): PageAppDataState | null => {
	const lopu = useLopu();
	const lopuRef = React.useRef(lopu);
	lopuRef.current = lopu;
	const scope = `${viewerId}:${pageId}`;
	const scopeRef = React.useRef(scope);
	scopeRef.current = scope;
	const [chosen, setChosen] = React.useState<Choice | null>(null);
	const [asking, setAsking] = React.useState<{ scope: string; ref: string; inputs: Record<string, unknown> } | null>(null);
	// Presses on their way, and the request id of one whose answer was lost.
	const sent = React.useRef(new Map<string, { id: string; pending: boolean }>());
	const agreed = chosen && chosen.viewer === viewerId && chosen.page === pageId ? chosen.agreed : !!resolved?.agreed;
	const agreedRef = React.useRef(agreed);
	agreedRef.current = agreed;

	const choose = React.useCallback(async (next: boolean) => {
		if (!pageId) return;
		await requireThingtimeCapability('api.things-app-consent', '1.1.0');
		const saved = await post('/api/v1/things/app-consent', { root: pageId, purpose: 'app-data', agreed: next, ...(linkKey ? { key: linkKey } : {}) });
		if (!saved.ok) throw new Error(typeof saved.data?.error === 'string' ? saved.data.error : 'Could not save this. Try again.');
		setChosen({ viewer: viewerId, page: pageId, agreed: next });
	}, [pageId, viewerId, linkKey]);

	const run = React.useCallback(async (ref: string, inputs: Record<string, unknown>) => {
		const action = resolved?.actions.find((entry) => entry.refs.includes(ref));
		if (!action || !pageId || !resolved) return;
		const press = JSON.stringify([scope, action.id, inputs]);
		const earlier = sent.current.get(press);
		if (earlier?.pending) return;
		const id = earlier?.id ?? crypto.randomUUID();
		sent.current.set(press, { id, pending: true });
		const show = (toast: ReturnType<typeof appDataToast>, folderId?: string | null) => {
			if (scopeRef.current.split(':')[0] !== String(viewerId)) return;
			lopuRef.current({ ...toast, duration: 8000, ...(folderId ? { link: { label: 'Open your data folder', href: appFolderHref(folderId) } } : {}) });
		};
		try {
			await requireThingtimeCapability('api.actions-run', '1.51.0');
			const answer = await post('/api/v1/actions/run', { action: action.id, inputs, page: pageId, appData: true, requestId: id, ...(linkKey ? { key: linkKey } : {}) });
			if (pressIsSettled(answer.status)) sent.current.delete(press);
			else sent.current.set(press, { id, pending: false });
			if (!answer.ok) {
				// The agreement or the folder is gone: ask again.
				if (answer.data?.reason === 'agree-first') setAsking({ scope, ref, inputs });
				else show({ title: `“${action.name}” did not run`, description: typeof answer.data?.error === 'string' ? answer.data.error : 'Try again.', status: 'error' });
				return;
			}
			await requireThingtimeCapability('api.actions-runs', '1.2.0');
			const response = await fetch(`/api/v1/actions/runs?run=${encodeURIComponent(answer.data.runId)}`, { credentials: 'include' });
			const record = (await response.json().catch(() => null))?.runs?.[0];
			show(appDataToast(action.name, resolved.app, record), record?.folderId ?? resolved.folderId);
		} catch {
			const state = sent.current.get(press);
			if (state) sent.current.set(press, { ...state, pending: false });
			show(appDataToast(action.name, resolved.app, null), resolved.folderId);
		}
	}, [resolved, pageId, viewerId, scope, linkKey]);

	const refs = React.useMemo(() => new Set(resolved?.actions.flatMap((action) => action.refs)), [resolved]);
	const pressFor = React.useCallback((ref: string): AppDataPress | undefined => refs.has(ref)
		? (inputs) => { if (agreedRef.current) void run(ref, inputs); else setAsking({ scope, ref, inputs }); }
		: undefined, [refs, run, scope]);
	const dismiss = React.useCallback(() => setAsking(null), []);

	return React.useMemo(() => {
		if (!resolved) return null;
		const current = asking?.scope === scope ? asking : null;
		return {
			info: { ...resolved, agreed }, pressFor, choose, dismiss,
			asking: current && {
				name: resolved.actions.find((action) => action.refs.includes(current.ref))?.name ?? 'Action', inputs: current.inputs,
				agree: async () => { await choose(true); setAsking(null); await run(current.ref, current.inputs); }
			}
		};
	}, [resolved, agreed, asking, scope, pressFor, choose, dismiss, run]);
};

/** Said wherever a person lets an app keep data: the author's templates draw what is typed on the page. */
export const appDataAuthorNotice = (by: string): string =>
	`This app is made by ${by ? `@${by}` : 'another person'}. What you enter in it is shown by their app and could be sent to them.`;

/** The one-time question, and the way to take the answer back. */
export const PageAppDataNotice = () => {
	const state = React.useContext(PageAppDataContext);
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	const cancelRef = React.useRef<HTMLButtonElement | null>(null);
	const asked = !!state?.asking;
	React.useEffect(() => setError(''), [asked]);
	if (!state) return null;
	const { info, asking, choose, dismiss } = state;
	const save = async (work: () => Promise<void>) => {
		setBusy(true);
		setError('');
		try { await work(); }
		catch (failure: any) { setError(failure?.message || 'Could not save this. Try again.'); }
		finally { setBusy(false); }
	};
	return (
		<>
			{info.agreed && (
				<QuietRegion css={{ width: '100%', 'box-sizing': 'border-box' }}>
					<section aria-label={`Your data for ${info.app}`}>
						<QuietRow first>
							<span style={quietStyle('rowCopy')}>
								<span style={quietStyle('rowTitle')}>“{info.app}” saves in your own data folder</span>
								<span style={quietStyle('rowHint')}>Only you can open it. {appDataAuthorNotice(info.by)} After you stop, the folder and everything in it stay yours.</span>
							</span>
							<QuietButton weight="buttonQuiet" disabled={busy} aria-busy={busy} onClick={() => void save(() => choose(false))}>Stop</QuietButton>
						</QuietRow>
						{error && !asking && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{error}</p>}
					</section>
				</QuietRegion>
			)}
			<AlertDialog isOpen={!!asking} leastDestructiveRef={cancelRef} onClose={dismiss} isCentered>
				<AlertDialogOverlay>
					<AlertDialogContent marginX={4} background="var(--tt-card, #ffffff)" borderRadius="var(--tt-radius-lg, 16px)" data-testid="app-data-consent">
						<AlertDialogHeader fontSize="md">Let “{info.app}” save in your account?</AlertDialogHeader>
						<AlertDialogBody fontSize="sm">
							<Text>Thingtime makes one private folder in your Things for this app. “{asking?.name}” and this app’s other buttons can add, read and change Things in that folder, and nowhere else.</Text>
							<Text marginTop={3}>{appDataAuthorNotice(info.by)}</Text>
							<Text marginTop={3}>Only you can open the folder. What you save counts towards your storage. You can stop at any time.</Text>
							{error && <Text role="alert" marginTop={3} color="var(--tt-danger)">{error}</Text>}
						</AlertDialogBody>
						<AlertDialogFooter columnGap={2}>
							<Button ref={cancelRef} variant="ghost" onClick={dismiss}>Not now</Button>
							<Button isLoading={busy} onClick={() => asking && void save(asking.agree)} data-testid="app-data-agree">Agree and run</Button>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialogOverlay>
			</AlertDialog>
		</>
	);
};
