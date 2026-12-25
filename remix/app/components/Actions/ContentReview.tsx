import React from 'react';
import { Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay } from '@chakra-ui/react';

import type { ReviewedDocument } from '~/api/utils/things/contentReview';
import { QuietButton, QuietCopy, QuietDisclosure, QuietRegion, QuietRow, QuietSection } from '~/components/Quiet';
import { TRANSFER_DIALOG_Z } from '~/components/Things/transferLayers';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';
import { connectionsWithoutRuns, kindTitle, namedActions, reviewTitle, saidBy } from '~/utils/contentReview';

// The notice that changed content waits for the person who opened it, and the review
// that shows all of it. Approving is bound to exactly the content that was shown.

const WRAP = { 'flex-wrap': 'wrap' };
const problemOf = (error: any): string => error?.error || error?.message || 'Could not load this review.';

const Names = ({ label, names }: { label: string; names: string[] }) => names.length ? (
	<p style={quietStyle('rowHint', { padding: '4px 0', 'overflow-wrap': 'anywhere' })}>{label}: {names.join(', ')}</p>
) : null;

const Shown = ({ document, first, open }: { document: ReviewedDocument; first: boolean; open: boolean }) => {
	const { loads, runs } = React.useMemo(() => namedActions(document.content), [document.content]);
	return (
		<QuietDisclosure first={first} defaultOpen={open} title={`${document.name || 'Untitled'} · ${kindTitle(document.kind)}`} hint={saidBy(document.savedBy)}>
			<Names label="Runs by itself" names={loads} />
			<Names label="Runs when used" names={runs} />
			{!loads.length && !runs.length && <p style={quietStyle('rowHint', { padding: '4px 0' })}>No Action is named directly.</p>}
			<pre tabIndex={0} aria-label={`All content of ${document.name || 'this part'}`} style={quietStyle('rowHint', {
				margin: '8px 0 12px', padding: '12px', 'max-height': '320px', overflow: 'auto', 'white-space': 'pre-wrap', 'overflow-wrap': 'anywhere',
				background: 'var(--tt-surface-alt)', color: 'var(--tt-ink)', 'border-radius': 'var(--tt-radius-sm, 8px)', 'font-family': 'var(--tt-font-mono, ui-monospace, monospace)'
			})}>{JSON.stringify(document.content, null, 2)}</pre>
		</QuietDisclosure>
	);
};

export const ReviewDialog = ({ documents, busy, problem, onApprove, onClose }: {
	documents: ReviewedDocument[]; busy: boolean; problem: string; onApprove: () => void; onClose: () => void;
}) => {
	const connections = connectionsWithoutRuns(documents);
	return (
		<Modal isOpen onClose={onClose} size="lg" scrollBehavior="inside" closeOnEsc={!busy} closeOnOverlayClick={!busy}>
			<ModalOverlay zIndex={TRANSFER_DIALOG_Z - 1} />
			<ModalContent data-testid="content-review" containerProps={{ zIndex: TRANSFER_DIALOG_Z }} width="calc(100% - 32px)" marginX={0} maxHeight="calc(100dvh - 48px)"
				background="var(--tt-card, #ffffff)" color="var(--tt-ink, #16161a)" borderRadius="var(--tt-radius-lg, 16px)">
				<ModalHeader fontSize="16px" paddingInline="16px" paddingInlineEnd="48px" overflowWrap="anywhere">{reviewTitle(documents)}</ModalHeader>
				<ModalCloseButton isDisabled={busy} aria-label="Close" />
				<ModalBody padding={0}>
					<QuietRegion>
						<p style={quietStyle('rowHint')}>Its Actions run as you, so they wait until you approve this content. Approve only what you know.</p>
						<QuietSection>
							{documents.map((document, index) => <Shown key={`${document.id}:${document.hash}`} document={document} first={!index} open={documents.length === 1} />)}
						</QuietSection>
						{connections.length > 0 && (
							<QuietSection label="Or stop being asked">
								<p style={quietStyle('rowHint', { 'overflow-wrap': 'anywhere' })}>
									{connections.map((name) => `“${name}”`).join(', ')} may not run your Actions, so what it saves waits for you. To change that, make a new connection with “Run actions” in Settings.
									From then on that connection can run your Actions. Its later changes to pages, Components and Actions are used without a review, and buttons in what it saves run without a question.
									Actions that run in the browser still wait.
								</p>
							</QuietSection>
						)}
						{problem && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{problem}</p>}
					</QuietRegion>
				</ModalBody>
				<ModalFooter gap="8px" padding="12px 16px">
					<QuietButton weight="buttonPlain" disabled={busy} onClick={onClose}>Not now</QuietButton>
					<QuietButton weight="buttonPrimary" disabled={busy} aria-busy={busy} onClick={onApprove}>Approve</QuietButton>
				</ModalFooter>
			</ModalContent>
		</Modal>
	);
};

/** One notice for everything that waits in one page or Component. */
export function ReviewNotice({ ids, asked = 0, dialog = false, onApproved, onClose }: {
	ids: readonly string[];
	/** Counts the presses that this refused; each one brings the notice into view. */
	asked?: number;
	/** For a surface without room for a notice: only the review opens. */
	dialog?: boolean;
	/** Everything here is approved now, by this review or before it. */
	onApproved: () => void;
	onClose?: () => void;
}) {
	const api = useApi();
	const latest = React.useRef({ api, onApproved });
	latest.current = { api, onApproved };
	const [documents, setDocuments] = React.useState<ReviewedDocument[] | null>(null);
	const [problem, setProblem] = React.useState('');
	const [busy, setBusy] = React.useState(false);
	const [open, setOpen] = React.useState(dialog);
	const live = React.useRef(true);
	React.useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
	const wanted = JSON.stringify(ids);
	const load = React.useCallback(async () => {
		const { documents: read, missing } = await latest.current.api.v1.things.review(JSON.parse(wanted));
		if (!live.current) return;
		const waiting = read.filter((document) => !document.approved);
		if (!waiting.length && !missing) { latest.current.onApproved(); return; }
		if (!waiting.length) throw new Error('A part of this page is no longer available to you. Reload the page.');
		setDocuments(waiting);
	}, [wanted]);
	const attempt = React.useCallback(async (work: () => Promise<void>) => {
		setBusy(true);
		setProblem('');
		try { await work(); }
		catch (error) { if (live.current) setProblem(problemOf(error)); }
		finally { if (live.current) setBusy(false); }
	}, []);
	React.useEffect(() => { void attempt(load); }, [attempt, load]);
	const notice = React.useRef<HTMLElement>(null);
	React.useEffect(() => { if (asked && documents) { notice.current?.scrollIntoView({ block: 'nearest' }); notice.current?.focus({ preventScroll: true }); } }, [asked, documents]);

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
	const close = () => { setOpen(false); if (dialog) onClose?.(); };
	const review = open && documents ? <ReviewDialog documents={documents} busy={busy} problem={problem} onApprove={() => void approve()} onClose={close} /> : null;
	if (dialog || (!documents && !problem)) return review;
	return (
		<QuietRegion css={{ width: '100%', 'box-sizing': 'border-box' }}>
			<section ref={notice} tabIndex={-1} aria-label="Changes that wait for you" data-testid="review-notice" style={{ outline: 'none' }}>
				<QuietRow first css={WRAP}>
					<span role="status" style={{ flex: '1 1 220px', minWidth: 0 }}>
						<QuietCopy
							title={documents ? reviewTitle(documents) : 'This page has changes that you have not approved'}
							hint={documents ? `${[...new Set(documents.map(({ savedBy }) => saidBy(savedBy)))].join(' ')} Its Actions wait until you approve it.` : undefined} />
					</span>
					{documents ? (
						<span style={{ display: 'flex', gap: '8px' }}>
							<QuietButton weight="buttonQuiet" disabled={busy} onClick={() => setOpen(true)}>Review</QuietButton>
							<QuietButton weight="buttonPrimary" disabled={busy} aria-busy={busy} onClick={() => void approve()}>Approve</QuietButton>
						</span>
					) : <QuietButton weight="buttonQuiet" disabled={busy} aria-busy={busy} onClick={() => void attempt(load)}>Retry</QuietButton>}
				</QuietRow>
				{problem && !review && <p role="alert" style={quietStyle('rowHint', { color: 'var(--tt-danger)' })}>{problem}</p>}
			</section>
			{review}
		</QuietRegion>
	);
}
