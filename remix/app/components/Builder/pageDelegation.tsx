import React from 'react';

import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import type { PageDelegation } from '~/api/utils/actions/delegatedRun';
import { ReviewLayer, useShown } from '~/components/Actions/ReviewLayer';
import { QuietButton, QuietRegion, QuietRow } from '~/components/Quiet';
import { quietStyle } from '~/theme/quiet';

// What a visitor may run on somebody else's page with that owner's authority,
// and whether they agreed that reads may run when the page opens. The server
// decides every run again (api/utils/actions/delegatedRun.ts); this only shows
// it and chooses which requests to send.

/** A press that was sent, but whose result nobody knows. */
export type UnknownPress = { name: string; sendAgain: () => void };
export type PageDelegationState = PageDelegation & { choose: (agreed: boolean) => Promise<void>; unknown?: UnknownPress | null };
export const PageDelegationContext = React.createContext<PageDelegationState | null>(null);

/** True when an automatic source may ask for the owner's rows. */
export const loadsForOwner = (delegation: PageDelegation | null | undefined, ref: string): boolean =>
	!!delegation?.agreed && delegation.actions.some((action) => action.load && action.ready && action.refs.includes(ref));

/** False while a press may still be running or may have worked: pressing again
 * must then send the same request id, so it cannot do the work twice. */
export const pressIsSettled = (status: number, reason?: unknown): boolean => status < 500 && reason !== 'result-unknown';

type Choice = { viewer: string | null; page: string | null; agreed: boolean };
/** A choice made on this visit counts for that account and page only. */
export const agreedNow = (delegation: PageDelegation, chosen: Choice | null, viewer: string | null, page: string | null): boolean =>
	chosen && chosen.viewer === viewer && chosen.page === page ? chosen.agreed : delegation.agreed;

export const usePageDelegation = (delegation: PageDelegation | null | undefined, pageId: string | null, viewerId: string | null, linkKey?: string): PageDelegationState | null => {
	// The visitor's own choice on this visit wins over an older page response.
	const [chosen, setChosen] = React.useState<Choice | null>(null);
	React.useEffect(() => setChosen(null), [viewerId]);
	const choose = React.useCallback(async (agreed: boolean) => {
		if (!pageId) return;
		// Stop at once; start only after the server has saved the agreement.
		if (!agreed) setChosen({ viewer: viewerId, page: pageId, agreed });
		await requireThingtimeCapability('api.things-app-consent', '1.0.0');
		const response = await fetch('/api/v1/things/app-consent', {
			method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ root: pageId, purpose: 'page-load', agreed, ...(linkKey ? { key: linkKey } : {}) })
		});
		const data = await response.json().catch(() => null);
		if (!response.ok || !data?.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Could not save this. Try again.');
		setChosen({ viewer: viewerId, page: pageId, agreed });
	}, [pageId, viewerId, linkKey]);
	return React.useMemo(() => delegation ? { ...delegation, agreed: agreedNow(delegation, chosen, viewerId, pageId), choose } : null, [delegation, chosen, viewerId, pageId, choose]);
};

/** Controls that run for the page's owner, by the name the control uses. */
export const useRunsForOwner = (): ReadonlyMap<string, string> | undefined => {
	const delegation = React.useContext(PageDelegationContext);
	const key = delegation ? JSON.stringify([delegation.owner, delegation.actions.filter((action) => action.ready).flatMap((action) => action.refs)]) : '';
	return React.useMemo(() => {
		if (!key) return undefined;
		const [owner, refs] = JSON.parse(key) as [string, string[]];
		return new Map(refs.map((ref) => [ref, `Runs for @${owner}`]));
	}, [key]);
};

export const PageDelegationNotice = () => {
	const delegation = React.useContext(PageDelegationContext);
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	// An object for each time it is asked, so that each one has to be on screen first.
	const [asking, setAsking] = React.useState<object | null>(null);
	const shown = useShown(asking);
	if (!delegation) return null;
	const { owner, agreed, actions, choose, unknown } = delegation;
	const loads = actions.some((action) => action.load && action.ready);
	const pressed = actions.filter((action) => action.ready && !action.load).map((action) => action.name);
	const paused = actions.filter((action) => !action.ready).map((action) => action.name);
	const set = async (next: boolean) => {
		setBusy(true);
		setError('');
		try { await choose(next); setAsking(null); }
		catch (failure: any) { setError(failure?.message || 'Could not save this. Try again.'); }
		finally { setBusy(false); }
	};
	return (
		<QuietRegion css={{ width: '100%', 'box-sizing': 'border-box' }}>
			<section aria-label={`What runs for @${owner}`}>
				{loads && (
					<QuietRow first>
						<span style={quietStyle('rowCopy')}>
							<span style={quietStyle('rowTitle')}>{agreed ? `Showing rows @${owner} shared with you` : `@${owner} shared rows with you`}</span>
							<span style={quietStyle('rowHint')}>{agreed ? `@${owner} can see that you open this.` : `To load them when this app opens, agree once. @${owner} will see that you opened this.`}</span>
						</span>
						<QuietButton weight="buttonQuiet" disabled={busy} aria-busy={busy} onClick={() => (agreed ? void set(false) : setAsking({}))}>{agreed ? 'Stop' : 'Load them'}</QuietButton>
					</QuietRow>
				)}
				{unknown && (
					<QuietRow first={!loads}>
						<span role="status" style={quietStyle('rowCopy')}>
							<span style={quietStyle('rowTitle')}>“{unknown.name}” was sent, but its result is not known</span>
							<span style={quietStyle('rowHint')}>Check whether it worked first. Sending it again can do it twice.</span>
						</span>
						<QuietButton weight="buttonQuiet" onClick={unknown.sendAgain}>Let me send it again</QuietButton>
					</QuietRow>
				)}
				{!!pressed.length && <p style={quietStyle('rowHint', { padding: '8px 0' })}>Runs for @{owner} when you press it: {pressed.join(', ')}. @{owner} sees that you ran it.</p>}
				{!!paused.length && <p style={quietStyle('rowHint', { padding: '8px 0' })}>Paused until @{owner} reviews it: {paused.join(', ')}.</p>}
				{error && !asking && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{error}</p>}
			</section>
			{asking && !agreed && (
				<ReviewLayer testId="page-load-consent" title={`Load what @${owner} shared with you?`} busy={busy} onClose={() => setAsking(null)} actions={<>
					<QuietButton weight="buttonPlain" disabled={busy} onClick={() => setAsking(null)}>Not now</QuietButton>
					<QuietButton weight="buttonPrimary" disabled={busy || !shown} aria-busy={busy} onClick={() => void set(true)}>Agree and load</QuietButton>
				</>}>
					<QuietRegion>
						<p style={quietStyle('rowHint')}>This app then loads the rows each time you open it. @{owner} will see that you opened it. You can stop at any time.</p>
						{error && <p role="alert" style={quietStyle('rowHint', { 'margin-top': '12px', color: 'var(--tt-danger)' })}>{error}</p>}
					</QuietRegion>
				</ReviewLayer>
			)}
		</QuietRegion>
	);
};
