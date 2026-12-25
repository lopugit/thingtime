import React from 'react';

import type { ReviewedDocument } from '~/api/utils/things/contentReview';
import { QuietButton, QuietCopy, QuietDisclosure, QuietRegion, QuietRow, QuietSection } from '~/components/Quiet';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';
import { connectionsWithoutRuns, kindTitle, namedActions, NO_REVIEW, plainText, readWaiting, reviewTitle, saidBy, waitText } from '~/utils/contentReview';
import { ReviewLayer } from './ReviewLayer';

// The notice that changed content waits for the person who opened it, and the review
// that shows all of it as text. Approving happens in the review alone and is bound to
// exactly the content that was shown.

const WRAP = { 'flex-wrap': 'wrap' };
const problemOf = (error: any): string => error?.error || error?.message || 'Could not load this review.';

const Names = ({ label, names }: { label: string; names: string[] }) => names.length ? (
	<p style={quietStyle('rowHint', { padding: '4px 0', 'overflow-wrap': 'anywhere' })}>{label}: {plainText(names.join(', '))}</p>
) : null;

const Shown = ({ document, first, open }: { document: ReviewedDocument; first: boolean; open: boolean }) => {
	const { loads, runs } = React.useMemo(() => namedActions(document.content), [document.content]);
	return (
		<QuietDisclosure first={first} defaultOpen={open} title={`${plainText(document.name) || 'Untitled'} · ${kindTitle(document.kind)}`} hint={saidBy(document.savedBy)}>
			<Names label="Runs by itself" names={loads} />
			<Names label="Runs when used" names={runs} />
			{!loads.length && !runs.length && <p style={quietStyle('rowHint', { padding: '4px 0' })}>No Action is named directly.</p>}
			<pre tabIndex={0} aria-label={`All content of ${plainText(document.name) || 'this part'}`} style={quietStyle('rowHint', {
				margin: '8px 0 12px', padding: '12px', 'max-height': '320px', overflow: 'auto', 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere',
				background: 'var(--tt-surface-alt)', color: 'var(--tt-ink)', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)'
			})}>{plainText(JSON.stringify(document.content, null, 2))}</pre>
		</QuietDisclosure>
	);
};

/** Approve answers a press only once this content has been on screen for this long. */
const SHOWN_MS = 700;

const ReviewDialog = ({ documents, lead, pressed, busy, problem, onApprove, onClose }: {
	documents: ReviewedDocument[]; lead: string; pressed: React.RefObject<Element | null>; busy: boolean; problem: string; onApprove: () => void; onClose: () => void;
}) => {
	const connections = connectionsWithoutRuns(documents);
	const [shown, setShown] = React.useState(false);
	React.useEffect(() => { setShown(false); const timer = setTimeout(() => setShown(true), SHOWN_MS); return () => clearTimeout(timer); }, [documents]);
	return (
		<ReviewLayer title={reviewTitle(documents)} pressed={pressed} busy={busy} onClose={onClose} actions={<>
			<QuietButton weight="buttonPlain" disabled={busy} onClick={onClose}>Not now</QuietButton>
			<QuietButton weight="buttonPrimary" disabled={busy || !shown} aria-busy={busy} onClick={onApprove}>Approve</QuietButton>
		</>}>
			<QuietRegion>
				<p style={quietStyle('rowHint')}>{lead}</p>
				<QuietSection>
					{documents.map((document, index) => <Shown key={`${document.id}:${document.hash}`} document={document} first={!index} open={documents.length === 1} />)}
					{connections.length > 0 && <QuietDisclosure title={`Stop being asked about ${connections.map((name) => `“${plainText(name)}”`).join(', ')}`}>
						<p style={quietStyle('rowHint', { 'overflow-wrap': 'anywhere' })}>
							{connections.map((name) => `“${plainText(name)}”`).join(', ')} may not run your Actions, so what it saves waits for you. To change that, make a new connection with “Run actions” in Settings.
							From then on that connection can run your Actions. Its later changes to pages, Components and Actions are used without a review, and buttons in what it saves run without a question.
							Actions that run in the browser still wait.
						</p>
					</QuietDisclosure>}
				</QuietSection>
				{problem && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{problem}</p>}
			</QuietRegion>
		</ReviewLayer>
	);
};

/** One notice for everything that waits in one page or Component. */
export function ReviewNotice({ ids, root, asked = 0, dialog = false, onApproved, onClose }: {
	ids: readonly string[];
	/** The page, Component or Action that is open; its kind names what waits. */
	root?: string | null;
	/** Counts the presses that this refused; each one brings the notice into view. */
	asked?: number;
	/** The review opens without a notice, for a surface without room for one. */
	dialog?: boolean;
	/** Everything here is approved now, by this review or before it. */
	onApproved: () => void;
	onClose?: () => void;
}) {
	const api = useApi();
	const latest = React.useRef({ api, onApproved });
	latest.current = { api, onApproved };
	const [documents, setDocuments] = React.useState<ReviewedDocument[] | null>(null);
	const [noReview, setNoReview] = React.useState(false);
	const [problem, setProblem] = React.useState('');
	const [busy, setBusy] = React.useState(false);
	const [open, setOpen] = React.useState(dialog);
	const live = React.useRef(true);
	React.useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
	const wanted = JSON.stringify(ids);
	const load = React.useCallback(async () => {
		const waiting = await readWaiting(latest.current.api.v1.things, JSON.parse(wanted));
		if (!live.current) return;
		if (waiting === 'approved') latest.current.onApproved();
		else if (waiting === 'no-review') setNoReview(true);
		else setDocuments(waiting);
	}, [wanted]);
	const attempt = React.useCallback(async (work: () => Promise<void>) => {
		setBusy(true);
		setProblem('');
		try { await work(); }
		catch (error) { if (live.current) setProblem(problemOf(error)); }
		finally { if (live.current) setBusy(false); }
	}, []);
	React.useEffect(() => { void attempt(load); }, [attempt, load]);
	const notice = React.useRef<HTMLElement>(null), pressed = React.useRef<Element | null>(null);
	React.useEffect(() => {
		if (!asked || !notice.current || !(documents || noReview)) return;
		if (!notice.current.contains(document.activeElement)) pressed.current = document.activeElement;
		notice.current.scrollIntoView({ block: 'nearest' });
		notice.current.focus({ preventScroll: true });
	}, [asked, documents, noReview]);

	const approve = () => attempt(async () => {
		if (!documents) return;
		try { await latest.current.api.v1.things.approve(documents.map(({ id, hash }) => ({ id, hash }))); }
		catch (error: any) {
			// Something changed after it was shown: show it as it is now.
			if (error?.status === 409) await load();
			throw error;
		}
		if (live.current) latest.current.onApproved();
	});
	const waits = waitText(documents?.find(({ id }) => id === root)?.kind);
	const said = [...new Set(documents?.map(({ savedBy }) => saidBy(savedBy)))];
	const close = () => { setOpen(false); if (dialog) onClose?.(); };
	const review = open && documents ? <ReviewDialog documents={documents} lead={waits.review} pressed={pressed} busy={busy} problem={problem} onApprove={() => void approve()} onClose={close} /> : null;
	if (dialog ? documents || (!problem && !noReview) : !documents && !problem && !noReview) return review;
	return (
		<QuietRegion css={{ width: '100%', 'box-sizing': 'border-box' }}>
			<section ref={notice} tabIndex={-1} aria-label={noReview ? 'Controls that do not run' : 'Changes that wait for you'} data-testid="review-notice" style={{ outline: 'none' }}>
				<QuietRow first css={WRAP}>
					<span role="status" style={{ flex: '1 1 220px', minWidth: 0 }}>
						<QuietCopy
							title={noReview ? NO_REVIEW : documents ? reviewTitle(documents) : 'This page has changes that you have not approved'}
							hint={documents ? `${said.length === 1 ? `${said[0]} ` : ''}${waits.notice}` : undefined} />
					</span>
					{documents ? (
						// Approving belongs to the review alone.
						<QuietButton weight="buttonPrimary" disabled={busy} aria-busy={busy} onClick={() => setOpen(true)}>Review</QuietButton>
					) : <>
						{dialog && <QuietButton weight="buttonPlain" onClick={close}>Not now</QuietButton>}
						{!noReview && <QuietButton weight="buttonQuiet" disabled={busy} aria-busy={busy} onClick={() => void attempt(load)}>Retry</QuietButton>}
					</>}
				</QuietRow>
				{problem && !review && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{problem}</p>}
			</section>
			{review}
		</QuietRegion>
	);
}
