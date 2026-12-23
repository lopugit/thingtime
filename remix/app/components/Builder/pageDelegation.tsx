import React from 'react';

import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import type { PageDelegation } from '~/api/utils/actions/delegatedRun';
import { QuietButton, QuietRegion, QuietRow } from '~/components/Quiet';
import { quietStyle } from '~/theme/quiet';

// What a visitor may run on somebody else's page with that owner's authority,
// and whether they agreed that reads may run when the page opens. The server
// decides every run again (api/utils/actions/delegatedRun.ts); this only shows
// it and chooses which requests to send.

export type PageDelegationState = PageDelegation & { choose: (agreed: boolean) => Promise<void> };
export const PageDelegationContext = React.createContext<PageDelegationState | null>(null);

/** True when an automatic source may ask for the owner's rows. */
export const loadsForOwner = (delegation: PageDelegation | null | undefined, ref: string): boolean =>
	!!delegation?.agreed && delegation.actions.some((action) => action.load && action.ready && action.refs.includes(ref));

export const usePageDelegation = (delegation: PageDelegation | null | undefined, pageId: string | null, linkKey?: string): PageDelegationState | null => {
	// The visitor's own choice on this visit wins over an older page response.
	const [chosen, setChosen] = React.useState<{ page: string; agreed: boolean } | null>(null);
	const choose = React.useCallback(async (agreed: boolean) => {
		if (!pageId) return;
		// Stop at once; start only after the server has saved the agreement.
		if (!agreed) setChosen({ page: pageId, agreed });
		await requireThingtimeCapability('api.things-app-consent', '1.0.0');
		const response = await fetch('/api/v1/things/app-consent', {
			method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ root: pageId, purpose: 'page-load', agreed, ...(linkKey ? { key: linkKey } : {}) })
		});
		const data = await response.json().catch(() => null);
		if (!response.ok || !data?.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'Could not save this. Try again.');
		setChosen({ page: pageId, agreed });
	}, [pageId, linkKey]);
	return React.useMemo(() => delegation ? { ...delegation, agreed: chosen?.page === pageId ? chosen.agreed : delegation.agreed, choose } : null, [delegation, chosen, pageId, choose]);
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
	if (!delegation) return null;
	const { owner, agreed, actions, choose } = delegation;
	const loads = actions.some((action) => action.load && action.ready);
	const pressed = actions.filter((action) => action.ready && !action.load).map((action) => action.name);
	const paused = actions.filter((action) => !action.ready).map((action) => action.name);
	const set = async (next: boolean) => {
		setBusy(true);
		setError('');
		try { await choose(next); }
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
						<QuietButton weight="buttonQuiet" disabled={busy} aria-busy={busy} onClick={() => void set(!agreed)}>{agreed ? 'Stop' : 'Agree and load'}</QuietButton>
					</QuietRow>
				)}
				{!!pressed.length && <p style={quietStyle('rowHint', { padding: '8px 0' })}>Runs for @{owner} when you press it: {pressed.join(', ')}. @{owner} sees that you ran it.</p>}
				{!!paused.length && <p style={quietStyle('rowHint', { padding: '8px 0' })}>Paused until @{owner} reviews it: {paused.join(', ')}.</p>}
				{error && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{error}</p>}
			</section>
		</QuietRegion>
	);
};
