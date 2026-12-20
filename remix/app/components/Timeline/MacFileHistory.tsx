import React from 'react';
import { Checkbox, Spinner } from '@chakra-ui/react';
import { QuietButton, QuietCopy, QuietDisclosure, QuietRow } from '../Quiet';
import { quietStyle } from '~/theme/quiet';
import { getElectronBridge, type DesktopFileHistoryEntry } from '~/utils/electronBridge';
import { macFileHistoryRow, macFileHistoryUnavailable, macFileSourceEntry } from './macFileHistoryText';
import type { TimelineSource } from '../../timeline/sources';

// Processing page size only: Show more reads the rest of the history.
const PAGE = 50;
// A long run of ignored rows can leave a page short; read on this many times.
const FILL_CALLS = 20;

/**
 * Commander's record of every file it saw added, changed or removed on this
 * Mac, newest first. Read locally through the desktop bridge and never
 * uploaded. Hidden outside the Mac app.
 */
/** Commander's file history as a read-only Timeline source, in the Mac app only. */
export function macFileTimelineSource(): TimelineSource | null {
	const bridge = getElectronBridge();
	const request = bridge?.fileHistoryVersion === '1.0.0' ? bridge.fileHistoryRequest : undefined;
	if (!request) return null;
	return {
		id: 'mac-files',
		label: 'Files on this Mac',
		read: async (before, limit) => {
			const page = await request({ version: '1.0.0', limit, ...(before ? { before } : {}) });
			if ('reason' in page) return { unavailable: macFileHistoryUnavailable(page.reason) };
			return { entries: page.entries.map(macFileSourceEntry), next: page.next };
		}
	};
}

export function MacFileHistory() {
	const bridge = getElectronBridge();
	const request = bridge?.fileHistoryVersion === '1.0.0' ? bridge.fileHistoryRequest : undefined;
	const [entries, setEntries] = React.useState<DesktopFileHistoryEntry[]>([]);
	const [next, setNext] = React.useState<number | null>(null);
	const [loading, setLoading] = React.useState(false);
	const [notice, setNotice] = React.useState<{ text: string; retry: boolean } | null>(null);
	const [includeIgnored, setIncludeIgnored] = React.useState(false);
	const started = React.useRef(false);
	const alive = React.useRef(true);
	const generation = React.useRef(0);
	React.useEffect(() => () => void (alive.current = false), []);

	const read = React.useCallback(
		async (before: number | undefined, include: boolean) => {
			if (!request) return;
			const run = ++generation.current;
			const current = () => alive.current && run === generation.current;
			setLoading(true);
			try {
				const found: DesktopFileHistoryEntry[] = [];
				let cursor = before;
				let more: number | null = null;
				for (let call = 0; call < FILL_CALLS; call++) {
					const page = await request({
						version: '1.0.0',
						limit: PAGE - found.length,
						includeIgnored: include,
						...(cursor ? { before: cursor } : {})
					});
					if (!current()) return;
					if ('reason' in page) {
						setNotice({ text: macFileHistoryUnavailable(page.reason), retry: false });
						return;
					}
					found.push(...page.entries);
					more = page.next;
					if (more === null || found.length >= PAGE) break;
					cursor = more;
				}
				setEntries((shown) => (before ? [...shown, ...found] : found));
				setNext(more);
				setNotice(null);
			} catch {
				if (current()) setNotice({ text: 'Could not read file history from Commander.', retry: true });
			} finally {
				if (current()) setLoading(false);
			}
		},
		[request]
	);

	if (!request) return null;
	return (
		<QuietDisclosure
			first
			title="Files on this Mac"
			hint="When Commander saw each file added, changed or removed, following Commander's ignore rules. Read on this Mac and never uploaded."
			onToggle={(open) => {
				if (open && !started.current) {
					started.current = true;
					void read(undefined, includeIgnored);
				}
			}}
		>
			<Checkbox
				size="sm"
				isChecked={includeIgnored}
				onChange={(event) => {
					const include = event.target.checked;
					setIncludeIgnored(include);
					setEntries([]);
					setNext(null);
					void read(undefined, include);
				}}
			>
				Include files Commander's ignore rules skip
			</Checkbox>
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
						<QuietButton weight="buttonQuiet" disabled={loading} onClick={() => void read(entries.length ? (next ?? undefined) : undefined, includeIgnored)}>
							Try again
						</QuietButton>
					) : null}
				</div>
			) : null}
			<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
				{next !== null && !notice ? (
					<QuietButton weight="buttonQuiet" disabled={loading} onClick={() => void read(next, includeIgnored)}>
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
