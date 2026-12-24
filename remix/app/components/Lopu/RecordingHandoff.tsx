import React from 'react';
import { Box, Spinner, Text } from '@chakra-ui/react';
import { Link } from 'react-router';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { MODEL_INPUT_FULL, SEND_AGAIN_REASONS, TRANSCRIPT_CHANGED, TRANSCRIPT_HEADING } from '~/api/utils/lopu/recordingsCore';
import { QuietButton, QuietChevron } from '~/components/Quiet';
import { quietStyle, quietSx } from '~/theme/quiet';
import { OWNER_EDIT_HEADER, usedPartsHash, type UsedPart } from '~/utils/ownerEdit';
import { RECORDING_TRANSCRIPT_REQUIREMENTS } from './recordingsCapabilities';

type Job = { id: string; postId: string; handoffStatus: string | null; handoffReason?: string | null; handoffChatId: string | null };
type Part = UsedPart & { part: number; text: string | null };
type Transcript = { total: number; parts: Part[]; next: number | null; changed: number[]; missing: number[] };

const STATES: Record<string, string> = {
	queued: 'Waiting to go to Lopu.',
	started: 'Lopu is working on this recording.',
	sent: 'Sent to Lopu.',
	cancelled: 'Not sent. The recording or its settings changed.'
};
const REASONS: Record<string, string> = {
	'turn-limit': 'Lopu has too many chats running for your account right now. Send again in a few minutes.',
	'no-credits': 'Your Lopu credits are used up. Add credits, then send again.',
	'not-verified': 'Lopu is not open for your account yet. Send again once it is.',
	'chat-limit': 'You have as many Lopu chats as one account can hold. Delete an older one, then send again.',
	[MODEL_INPUT_FULL]: 'This transcript is longer than the model can read. Open the conversation, choose a model that reads more, and ask Lopu to go on.'
};
const UNFINISHED = 'Lopu did not finish. Open the conversation to see how far it got.';

const listed = (parts: number[], total: number, one: string, many: string) =>
	parts.length ? (parts.length === 1 ? `Part ${parts[0]} of ${total} ${one}` : `Parts ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)} of ${total} ${many}`) : null;

const request = async (path: string, init?: RequestInit) => {
	await requireThingtimeCapability('api.lopu-recordings', RECORDING_TRANSCRIPT_REQUIREMENTS['api.lopu-recordings']);
	const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init });
	const data = await response.json();
	if (!response.ok || data.ok !== true) throw new Error(data.error || 'The transcript could not be loaded.');
	return data;
};

/** A changed part shows all of the text that is sent, exactly. Any other long part opens on a press. */
export const TranscriptPart = ({ part, text, changed, first }: { part: number; text: string | null; changed: boolean; first?: boolean }) => {
	const [open, setOpen] = React.useState(false);
	const state = text === null ? 'Gone' : changed ? 'Changed' : null, shown = state ? text : text!.replace(TRANSCRIPT_HEADING, ''), folds = !state && shown!.length > 120;
	const copy = <Box as="span" display="block" flex="1" minW={0} textAlign="left">
		<Text as="span" display="block" fontSize="xs" fontWeight={state ? 'semibold' : 'normal'} color="var(--tt-ink)">{[`Part ${part}`, state].filter(Boolean).join(' · ')}</Text>
		{shown && <Text as="span" display={folds && !open ? '-webkit-box' : 'block'} fontSize="sm" fontWeight="normal" color="var(--tt-text)" whiteSpace="pre-wrap" overflowWrap="anywhere" noOfLines={folds && !open ? 3 : undefined}>{shown}</Text>}
	</Box>;
	return <div style={first ? undefined : quietStyle('rowDivider')}>
		{folds ? <Box as="button" type="button" aria-expanded={open} sx={{ ...quietSx('disclosure'), alignItems: 'flex-start' }} onClick={() => setOpen(!open)}>{copy}<QuietChevron open={open} /></Box> : <div style={quietStyle('row')}>{copy}</div>}
	</div>;
};

const ChangedTranscript = ({ job, busy, onSend, onUsed }: { job: Job; busy: boolean; onSend: () => void; onUsed: () => void }) => {
	const [transcript, setTranscript] = React.useState<Transcript | null>(null);
	const [working, setWorking] = React.useState(false);
	const [error, setError] = React.useState<string | null>(null);
	const open = React.useRef(true);
	const read = React.useCallback(async (shown: Transcript | null) => {
		const { transcript: page }: { transcript: Transcript } = await request(`/api/v1/lopu/recordings?transcriptJobId=${encodeURIComponent(job.id)}&from=${shown?.next ?? 0}`);
		if (open.current) setTranscript(shown ? { ...page, parts: [...shown.parts, ...page.parts] } : page);
	}, [job.id]);
	const run = React.useCallback(async (work: () => Promise<void>) => {
		setWorking(true);
		setError(null);
		try { await work(); } catch (failure) { if (open.current) setError(failure instanceof Error ? failure.message : 'The transcript could not be loaded.'); }
		if (open.current) setWorking(false);
	}, []);
	React.useEffect(() => {
		open.current = true;
		void run(() => read(null));
		return () => { open.current = false; };
	}, [read, run]);

	const use = (current: Transcript) => run(async () => {
		const differs = new Set([...current.changed, ...current.missing]), parts = current.parts.filter(({ part }) => differs.has(part)).map(({ id, hash }) => ({ id, hash }));
		try {
			// One request holds a hundred parts; the recording goes to Lopu after the last.
			for (let from = 0; from < parts.length; from += 100) {
				const batch = parts.slice(from, from + 100);
				await request('/api/v1/lopu/recordings', { method: 'POST', headers: { 'Content-Type': 'application/json', [OWNER_EDIT_HEADER]: await usedPartsHash(batch) }, body: JSON.stringify({ op: 'use-transcript', id: job.id, parts: batch }) });
			}
		} catch (failure) {
			await read(null).catch(() => {});
			throw failure;
		}
		if (open.current) onUsed();
	});

	if (!transcript) return <Text fontSize="sm" mt={2} role="status">{error ?? <><Spinner size="xs" mr={2} aria-hidden />Checking the transcript</>}{error && <QuietButton weight="buttonQuiet" onClick={() => void run(() => read(null))}>Try again</QuietButton>}</Text>;
	const { total, parts, next, changed, missing } = transcript, differs = new Set(changed), empty = missing.length === total;
	const summary = [listed(changed, total, 'changed outside your session.', 'changed outside your session.'), listed(missing, total, 'is gone.', 'are gone.')].filter(Boolean).join(' ');
	return <Box mt={2} minW={0} aria-busy={working}>
		<Text fontSize="sm" role="status">{empty ? 'Nothing is left of this transcript, so it was not sent.' : summary ? `Not sent. ${summary}` : 'The transcript is as you saved it. Send it again.'}</Text>
		<Box mt={3}>
			{parts.map((part, index) => <TranscriptPart key={part.id} first={index === 0} {...part} changed={differs.has(part.part)} />)}
		</Box>
		{next !== null && <QuietButton weight="buttonPlain" disabled={working} onClick={() => void run(() => read(transcript))}>Show more</QuietButton>}
		{error && <Text fontSize="sm" mt={2} role="alert">{error}</Text>}
		{!empty && <Box my={2}>
			<QuietButton weight="buttonQuiet" disabled={busy || working || next !== null} onClick={() => summary ? void use(transcript) : onSend()}>{summary ? 'Use this text' : 'Send again'}</QuietButton>
			{working && <Spinner size="xs" ml={3} aria-label="Working" />}
			{next !== null && <Text fontSize="xs" mt={2}>Show the rest of the transcript to use it.</Text>}
		</Box>}
	</Box>;
};

export const canSendRecordingAgain = ({ handoffStatus, handoffReason }: Pick<Job, 'handoffStatus' | 'handoffReason'>) =>
	!handoffStatus || (handoffStatus === 'needs-attention' && (SEND_AGAIN_REASONS as readonly unknown[]).includes(handoffReason));

/** Where a recording is on its way to Lopu, and what its owner can do about it. */
export const RecordingHandoff = ({ job, busy, onSend, onUsed }: { job: Job; busy: boolean; onSend: () => void; onUsed: () => void }) => {
	if (!job.handoffStatus) return null;
	const stopped = job.handoffStatus === 'needs-attention';
	const link = job.handoffChatId && <Link to={`/lopu/${encodeURIComponent(job.handoffChatId)}`}>Open conversation →</Link>;
	if (stopped && job.handoffReason === TRANSCRIPT_CHANGED) return <ChangedTranscript key={job.id} job={job} busy={busy} onSend={onSend} onUsed={onUsed} />;
	const again = stopped && canSendRecordingAgain(job);
	return <>
		<Text fontSize="sm" mt={2} role="status">{stopped ? REASONS[job.handoffReason ?? ''] ?? UNFINISHED : STATES[job.handoffStatus] ?? job.handoffStatus} {!again && link}</Text>
		{again && <Box my={2}><QuietButton weight="buttonQuiet" disabled={busy} onClick={onSend}>Send again</QuietButton></Box>}
	</>;
};
