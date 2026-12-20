import React from 'react';
import { Spinner } from '@chakra-ui/react';
import { QuietButton, QuietCopy, QuietDisclosure, QuietRow } from '../Quiet';
import { quietStyle } from '~/theme/quiet';
import { getElectronBridge, type DesktopFileHistoryEntry } from '~/utils/electronBridge';
import { macFileHistoryRow, macFileHistoryUnavailable } from './macFileHistoryText';

// Processing page size only: Show more reads the rest of the history.
const PAGE = 50;

/**
 * Commander's record of every file it saw added, changed or removed on this
 * Mac, newest first. Read locally through the desktop bridge and never
 * uploaded. Hidden outside the Mac app.
 */
export function MacFileHistory() {
	const bridge = getElectronBridge();
	const request = bridge?.fileHistoryVersion === '1.0.0' ? bridge.fileHistoryRequest : undefined;
	const [entries, setEntries] = React.useState<DesktopFileHistoryEntry[]>([]);
	const [next, setNext] = React.useState<number | null>(null);
	const [loading, setLoading] = React.useState(false);
	const [notice, setNotice] = React.useState<{ text: string; retry: boolean } | null>(null);
	const started = React.useRef(false);
	const alive = React.useRef(true);
	React.useEffect(() => () => void (alive.current = false), []);

	const read = React.useCallback(
		async (before?: number) => {
			if (!request) return;
			setLoading(true);
			try {
				const page = await request({ version: '1.0.0', limit: PAGE, ...(before ? { before } : {}) });
				if (!alive.current) return;
				if ('reason' in page) {
					setNotice({ text: macFileHistoryUnavailable(page.reason), retry: false });
					return;
				}
				setEntries((current) => (before ? [...current, ...page.entries] : page.entries));
				setNext(page.next);
				setNotice(null);
			} catch {
				if (alive.current) setNotice({ text: 'Could not read file history from Commander.', retry: true });
			} finally {
				if (alive.current) setLoading(false);
			}
		},
		[request]
	);

	if (!request) return null;
	return (
		<QuietDisclosure
			first
			title="Files on this Mac"
			hint="When Commander saw each file added, changed or removed. Read on this Mac and never uploaded."
			onToggle={(open) => {
				if (open && !started.current) {
					started.current = true;
					void read();
				}
			}}
		>
			<div aria-busy={loading}>
				{entries.map((entry, index) => {
					const row = macFileHistoryRow(entry);
					return (
						<QuietRow key={entry.id} first={index === 0}>
							<QuietCopy title={row.title} hint={row.hint} />
						</QuietRow>
					);
				})}
				{!loading && !notice && started.current && entries.length === 0 ? (
					<p style={quietStyle('rowHint')}>No file changes recorded yet.</p>
				) : null}
			</div>
			{notice ? (
				<div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
					<p role={notice.retry ? 'alert' : undefined} style={quietStyle('rowHint')}>
						{notice.text}
					</p>
					{notice.retry ? (
						<QuietButton weight="buttonQuiet" disabled={loading} onClick={() => void read(entries.length ? (next ?? undefined) : undefined)}>
							Try again
						</QuietButton>
					) : null}
				</div>
			) : null}
			<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
				{next !== null && !notice ? (
					<QuietButton weight="buttonQuiet" disabled={loading} onClick={() => void read(next)}>
						Show more
					</QuietButton>
				) : null}
				{loading ? (
					<Spinner size="sm" role="status" aria-label="Loading file history" sx={{ '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />
				) : null}
			</div>
		</QuietDisclosure>
	);
}
