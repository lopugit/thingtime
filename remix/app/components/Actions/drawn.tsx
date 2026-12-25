import React from 'react';
import { useLocation } from 'react-router';

import { QuietButton, QuietCopy, QuietRegion, QuietRow } from '~/components/Quiet';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { reviewRefusal, stillWaiting, type DrawnDocuments } from '~/utils/contentReview';
import type { loadWebpageClient } from '~/components/Builder/useWebpage';
import { pageDialogOpen } from '~/components/Kinds/topLayer';
import { ReviewNotice } from './ContentReview';

// Every run that starts from drawn content names what was drawn: the page, Component
// or data, with the statements that came with the same read. The server compares them
// with what this person approved (api/utils/actions/renderedRun.ts). When it refuses,
// this reads the page again once, asks for a review if something still waits, and
// never repeats a press.

export type Drawn = {
	/** The page, the Component on its own, or the data that a schema draws. */
	root: string | null;
	/** From the read that brought the content on screen. Absent: read before the first run. */
	documents?: DrawnDocuments;
	/** For content without `documents`: its version, so that a newer one is noticed. */
	updatedAt?: string;
	/** A page of Thingtime's own that its code draws, such as a demo. */
	code?: boolean;
	/** What is on screen is not what is saved, and somebody else put it there: nothing runs. */
	needsSave?: boolean;
	/** Reads content and statements again, together. */
	refresh?: () => void;
	/** `slot`: DrawnNotice shows the notice. `dialog`: no room for one, so the review opens. */
	notice?: 'slot' | 'dialog';
};
export type DrawnRun = (args: { action: string; inputs: Record<string, unknown>; page?: string | null; press?: boolean }) => Promise<any>;
type Waiting = { ids: string[] | null; asked: number;
	/** The press came from a dialog of the page, which covers the notice: the review opens. */
	covered: boolean };
type Outcome = keyof typeof OUTCOMES;
type DrawnValue = {
	run: DrawnRun;
	/** Handles a refusal of a run that this did not send, such as the page's own at opening. */
	refused: (ids: string[], press?: boolean) => Promise<Outcome>;
	/** Changes when what waited no longer does. */
	cleared: number;
};

const NOT_SAVED = 'Actions run from a saved page or Component. Save this one, then try again.';
const OUTCOMES = {
	waits: 'This did not run. See the notice on this page.',
	updated: 'This page was updated. Try again.',
	changed: 'This page was changed after you opened it. Reload it, then try again.'
};
const refusal = (outcome: Outcome) => Object.assign(new Error(OUTCOMES[outcome]), { status: 409, reason: 'review_needed' });
// One automatic new read in this time. A second refusal asks the person to reload.
const REREAD_MS = 30_000;

const noRun: DrawnRun = async () => { throw new Error(NOT_SAVED); };
const DrawnContext = React.createContext<DrawnValue>({ run: noRun, refused: async () => 'changed', cleared: 0 });
const DrawnNoticeContext = React.createContext<React.ReactNode>(null);
export const useDrawn = (): DrawnValue => React.useContext(DrawnContext);
export const DrawnNotice = () => <>{React.useContext(DrawnNoticeContext)}</>;

export function DrawnContent({ root, documents, updatedAt, code, needsSave, refresh, reload, notice, children }: Drawn & {
	/** Loads the paused sources again. */
	reload?: () => void;
	children: React.ReactNode;
}) {
	const api = useApi();
	const viewerId = useCurrentUser()?.id ?? null;
	const { search } = useLocation();
	const [waiting, setWaiting] = React.useState<Waiting | null>(null);
	const [cleared, setCleared] = React.useState(0);
	const latest = React.useRef({ api, root, documents, updatedAt, code, needsSave, refresh, reload, waiting });
	latest.current = { api, root, documents, updatedAt, code, needsSave, refresh, reload, waiting };
	const identity = `${viewerId}:${root}`;
	// Belongs to one viewer and root. `read` holds the statements of content that came without them.
	const own = React.useRef<{ identity: string; read?: Promise<DrawnDocuments>; checking?: Promise<Outcome>; rereadAt: number; stale: boolean }>({ identity, rereadAt: 0, stale: false });
	if (own.current.identity !== identity) own.current = { identity, rereadAt: 0, stale: false };
	const invited = React.useRef('');
	React.useEffect(() => { invited.current = ''; setWaiting(null); }, [identity]);

	const show = React.useCallback((ids: string[] | null, press = false) => {
		const covered = press && pageDialogOpen();
		setWaiting((before) => ({ ids, asked: (before?.asked ?? 0) + 1, covered }));
	}, []);
	const readFirst = React.useCallback((): Promise<DrawnDocuments> => {
		const mine = own.current, { api, root, updatedAt, code } = latest.current;
		return (mine.read ??= readDrawn(api, root!, {}, { updatedAt, code }).then((read) => {
			if (!read) throw new Error(OUTCOMES.changed);
			if (!Object.keys(read).length) throw new Error(NOT_SAVED);
			return read;
		}).catch((error) => { mine.read = undefined; throw error; }));
	}, []);

	/** What is on screen and its statements are read again; then the sources load again. */
	const readAgain = React.useCallback(() => {
		const { refresh, reload } = latest.current;
		if (refresh) { own.current.stale = true; refresh(); }
		else { own.current.read = undefined; setCleared((count) => count + 1); reload?.(); }
	}, []);

	const refused = React.useCallback((ids: string[], press?: boolean): Promise<Outcome> => {
		const mine = own.current;
		return (mine.checking ??= (async () => {
			const { api, root, documents } = latest.current;
			const fresh = await readDrawn(api, root!, documents ?? {});
			if (own.current !== mine) return 'changed';
			const pending = stillWaiting(ids, fresh ?? {});
			if (pending.length) { show(pending, press); return 'waits'; }
			if (Date.now() - mine.rereadAt < REREAD_MS) { show(null); return 'changed'; }
			mine.rereadAt = Date.now();
			readAgain();
			return 'updated';
		})().finally(() => { mine.checking = undefined; }));
	}, [show, readAgain]);

	const run = React.useCallback<DrawnRun>(async ({ action, inputs, page, press }) => {
		const { root, documents, needsSave, waiting, refresh } = latest.current;
		if (!root || needsSave) throw new Error(NOT_SAVED);
		// A source does not ask again while the person decides; a press may, because they may have approved elsewhere.
		if (waiting && !press) throw refusal('waits');
		const drawn = { root, documents: documents ?? (refresh ? {} : await readFirst()) };
		let answer: any, failed = false;
		try { answer = await latest.current.api.v1.actions.run({ action, inputs, source: 'component', page, drawn }); }
		catch (error) { answer = error; failed = true; }
		const ids = reviewRefusal(answer);
		if (ids) throw refusal(await refused(ids, press));
		if (failed) throw answer;
		return answer;
	}, [readFirst, refused]);

	// New content is on screen, with its own statements, or what was on screen is saved now.
	const shown = React.useRef({ documents, needsSave });
	React.useEffect(() => {
		const before = shown.current, saved = !!before.needsSave && !needsSave;
		shown.current = { documents, needsSave };
		if (before.documents === documents && !saved) return;
		const { waiting, reload } = latest.current, settled = waiting && (!waiting.ids || waiting.ids.every((id) => documents?.[id]));
		if (settled) setWaiting(null);
		if (settled || saved || own.current.stale) { own.current.stale = false; setCleared((count) => count + 1); reload?.(); }
	}, [documents, needsSave]);

	// A saved notification opens the page here with ?review=1.
	React.useEffect(() => {
		if (!viewerId || !root || !documents || invited.current === identity || new URLSearchParams(search).get('review') !== '1') return;
		invited.current = identity;
		const ids = Object.keys(documents).filter((id) => documents[id] === null);
		if (ids.length) show(ids);
	}, [identity, viewerId, root, documents, search, show]);

	const approved = () => {
		const { waiting, documents, reload } = latest.current;
		setWaiting(null);
		// Only what the page does not hold, such as an Action, waited: the content on screen is right.
		if (documents && waiting?.ids?.every((id) => !(id in documents) && id !== root)) { setCleared((count) => count + 1); reload?.(); }
		else { own.current.rereadAt = 0; readAgain(); }
	};

	const shownNotice = !waiting ? null : waiting.ids ? (
		<ReviewNotice key={`${waiting.ids.join()}:${waiting.covered}`} ids={waiting.ids} root={root} asked={waiting.asked} dialog={waiting.covered || notice === 'dialog'} onApproved={approved} onClose={() => setWaiting(null)} />
	) : (
		<QuietRegion css={{ width: '100%', 'box-sizing': 'border-box' }}>
			<QuietRow first css={{ 'flex-wrap': 'wrap' }}>
				<span role="status" style={{ flex: '1 1 220px', minWidth: 0 }}><QuietCopy title="This page was changed after you opened it" hint="Its Actions wait until you reload it." /></span>
				<QuietButton weight="buttonPrimary" onClick={() => window.location.reload()}>Reload</QuietButton>
			</QuietRow>
		</QuietRegion>
	);
	const value = React.useMemo<DrawnValue>(() => ({ run, refused, cleared }), [run, refused, cleared]);
	return (
		<DrawnContext.Provider value={value}>
			<DrawnNoticeContext.Provider value={notice === 'slot' ? shownNotice : null}>
				{notice === 'slot' ? null : shownNotice}
				{children}
			</DrawnNoticeContext.Provider>
		</DrawnContext.Provider>
	);
}

/** What is on screen: the version that was read, or a page that Thingtime's own code draws. */
type OnScreen = { updatedAt?: string; code?: boolean };

/** The statements of the content as it is saved now: of a page with all that it draws, else
 * of each part that is known. With `shown` they are for that content: null when it is not,
 * or may not be, what was read. */
export const readDrawn = async (api: ReturnType<typeof useApi>, root: string, known: DrawnDocuments, shown?: OnScreen, loadPage?: typeof loadWebpageClient): Promise<DrawnDocuments | null> => {
	const page = await (loadPage ?? (await import('~/components/Builder/useWebpage')).loadWebpageClient)({ kind: 'id', id: root });
	if (page.status === 'error') throw new Error('Could not read this page again.');
	const read = page.status === 'ready' && page.data.page?.id === root ? page.data : null;
	const drawn: DrawnDocuments = { ...read?.drawn };
	const same = (updatedAt?: string) => !shown || (!!shown.updatedAt && shown.updatedAt === updatedAt);
	if (shown?.code) return read?.source === 'system' ? drawn : null;
	// The version of a page says nothing about the parts that it draws.
	if (read && (!same(read.page!.updatedAt) || (shown && Object.keys(drawn).some((id) => id !== root)))) return null;
	// A part that was added here and is not saved in the page yet, or a root that is no page.
	const rest = [...new Set([...Object.keys(known), ...(Object.keys(drawn).length ? [] : [root])])].filter((id) => !(id in drawn));
	for (const response of await Promise.all(rest.map((id) => api.v1.things.get({ id }).catch(() => null)))) {
		if (response?.thing?.id === root && !same(response.thing.updatedAt)) return null;
		Object.assign(drawn, response?.drawn?.documents);
	}
	return drawn;
};
