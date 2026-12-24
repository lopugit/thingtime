import React from 'react';
import { Box, Input, Spinner } from '@chakra-ui/react';

import { normalizeUrlName, urlNamePath, urlNameProblem, type PublicUrlName } from '~/api/utils/things/urlNameRules';
import { quietStatusText, quietStyle } from '~/theme/quiet';
import { useLopu } from '../Lopu/useLopu';
import { QuietButton, QuietCopy, QuietRow } from '../Quiet';
import { sharePathForThing } from './audienceCore';
import { listUrlNames, releaseUrlName, setUrlName, UrlNameError, type UrlNamesPage, type UrlNamesTarget } from './urlNames.client';

// Save and Copy are one width, so the two fields line up.
const BESIDE_FIELD = { 'min-width': '64px' };

const showEnd = (field: HTMLInputElement | null) => {
	if (field) field.scrollLeft = field.scrollWidth;
};

/** The one control for the names in a Thing's address, for its owner: the URL
 * names dialog and Builder page settings both show it. `primary` when Save is
 * the main button of its region. */
export function UrlNameControl({ thing, username, primary = false, inputRef }: { inputRef?: React.Ref<HTMLInputElement>; thing: UrlNamesTarget; username: string; primary?: boolean }) {
	const lopu = useLopu();
	const [names, setNames] = React.useState<PublicUrlName[] | null>(null);
	const [cursor, setCursor] = React.useState<string | null>(null);
	const [draft, setDraft] = React.useState('');
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState<UrlNameError | null>(null);
	const [releasing, setReleasing] = React.useState<string | null>(null);
	const [attempt, setAttempt] = React.useState(0);
	const field = React.useId();
	const active = React.useRef(true);
	React.useEffect(() => {
		active.current = true;
		return () => { active.current = false; };
	}, []);
	const show = (next: UrlNamesPage) => {
		setNames(next.names);
		setCursor(next.nextCursor);
		setDraft(next.names[0]?.name ?? '');
	};
	React.useEffect(() => {
		const controller = new AbortController();
		setError(null);
		listUrlNames(thing.id, controller.signal).then(
			(next) => { if (!controller.signal.aborted) show(next); },
			(failure) => { if (!controller.signal.aborted) setError(failure instanceof UrlNameError ? failure : new UrlNameError('Could not load the URL names')); }
		);
		return () => controller.abort();
	}, [thing.id, attempt]);

	const byLinkOnly = !!thing.acl?.includes('tt:hidden');
	const name = normalizeUrlName(draft);
	const saved = names?.[0]?.name;
	const problem = name ? urlNameProblem(name) : null;
	const origin = typeof window === 'undefined' ? '' : window.location.origin;
	// What Copy hands out: a Thing shared by its link opens for other people by that link only.
	const address = origin + (saved && !byLinkOnly ? urlNamePath(thing.thingtime, saved, username) : sharePathForThing({ ...thing, id: thing.id }));
	const preview = name && !problem ? origin + urlNamePath(thing.thingtime, name, username) : null;

	const run = async (operation: () => Promise<UrlNamesPage>, done?: string) => {
		if (busy) return;
		setBusy(true);
		setError(null);
		try {
			const next = await operation();
			if (!active.current) return;
			show(next);
			setReleasing(null);
			if (done) lopu({ title: done, status: 'success' });
		} catch (failure) {
			if (active.current) setError(failure instanceof UrlNameError ? failure : new UrlNameError('Could not change the URL name'));
		} finally {
			if (active.current) setBusy(false);
		}
	};
	const save = (from?: string) => run(() => setUrlName(thing.id, name, from), from ? 'URL name moved' : 'URL name saved');
	const copy = () => navigator.clipboard.writeText(address).then(
		() => lopu({ title: 'Link copied', status: 'success' }),
		() => lopu({ title: 'Could not copy link', status: 'error' })
	);
	const message = problem ?? error?.message;

	return (
		<Box display="grid" gap="8px" minWidth={0} aria-busy={busy || (!names && !error)} data-testid="url-name-control">
			<form
				style={{ display: 'grid', gap: '8px', minWidth: 0 }}
				onSubmit={(event) => {
					event.preventDefault();
					if (names && name && !problem && name !== saved) void save();
				}}
			>
				<Box display="flex" alignItems="center" gap="8px">
					<label htmlFor={field} style={quietStyle('sectionLabel')}>URL name</label>
					{!names && !error ? <Spinner size="xs" speed="0.8s" label="Loading the URL names" /> : null}
				</Box>
				<Box display="flex" gap="8px" minWidth={0} alignItems="center">
					<Input
						id={field}
						value={draft}
						onChange={(event) => { setDraft(event.target.value); setError(null); }}
						placeholder="route-planner"
						autoCapitalize="none"
						autoComplete="off"
						autoCorrect="off"
						spellCheck={false}
						isReadOnly={!names || busy}
						ref={inputRef}
						aria-invalid={!!message}
						aria-describedby={`${field}-help`}
						flex="1 1 0"
						minWidth={0}
					/>
					<QuietButton type="submit" weight={primary ? 'buttonPrimary' : 'buttonQuiet'} disabled={!names || busy || !name || !!problem || name === saved} css={BESIDE_FIELD}>Save</QuietButton>
				</Box>
			</form>
			<Box id={`${field}-help`} display="grid" gap="4px">
				{message ? <p role="alert" style={{ ...quietStyle('rowHint'), color: quietStatusText('--tt-danger') }}>{message}</p> : null}
				{error?.heldBy ? (
					<Box display="flex" flexWrap="wrap" alignItems="center" gap="8px">
						<span style={quietStyle('rowHint')}>It opens {error.heldBy.title ? `“${error.heldBy.title}”` : 'another Thing'} now.</span>
						<QuietButton weight="buttonQuiet" disabled={busy} onClick={() => void save(error.heldBy!.id)}>Move it here</QuietButton>
					</Box>
				) : null}
				{!names && error ? <Box><QuietButton weight="buttonQuiet" onClick={() => setAttempt((value) => value + 1)}>Try again</QuietButton></Box> : null}
				{preview && name !== saved ? <p style={quietStyle('rowHint')}>{preview}</p> : null}
				<p style={quietStyle('rowHint')}>
					{byLinkOnly ? 'The name works for you. Other people still need the exact link below.' : 'A name does not share anything: it opens for people who can already see this.'}
				</p>
			</Box>
			<Box display="flex" gap="8px" minWidth={0} alignItems="center">
				{/* A long address scrolls inside its field, which shows its end: the name. */}
				<Input
					ref={showEnd}
					value={address}
					isReadOnly
					onFocus={(event) => event.target.select()}
					onBlur={({ target }) => requestAnimationFrame(() => showEnd(target))}
					aria-label="Full address"
					flex="1 1 0"
					minWidth={0}
				/>
				<QuietButton weight="buttonQuiet" onClick={() => void copy()} aria-label="Copy link" css={BESIDE_FIELD}>Copy</QuietButton>
			</Box>
			{names?.map((row, index) => (
				<QuietRow key={row.name} first={index === 0} css={{ 'flex-wrap': 'wrap' }}>
					<QuietCopy title={releasing === row.name ? `Release ${row.name}?` : row.name} hint={releasing === row.name ? 'Links with this name stop working.' : row.primary ? 'Used in links' : 'Also opens this'} />
					{releasing === row.name ? (
						<>
							<QuietButton weight="buttonPlain" disabled={busy} onClick={() => setReleasing(null)}>Keep</QuietButton>
							<QuietButton weight="buttonDanger" disabled={busy} onClick={() => void run(() => releaseUrlName(thing.id, row.name), 'URL name released')} aria-label={`Release ${row.name} now`}>Release</QuietButton>
						</>
					) : (
						<>
							{row.primary ? null : <QuietButton weight="buttonPlain" disabled={busy} onClick={() => void run(() => setUrlName(thing.id, row.name), 'Links now use this name')}>Use in links</QuietButton>}
							<QuietButton weight="buttonPlainDanger" disabled={busy} onClick={() => setReleasing(row.name)} aria-label={`Release ${row.name}`}>Release</QuietButton>
						</>
					)}
				</QuietRow>
			))}
			{cursor ? <Box><QuietButton weight="buttonQuiet" disabled={busy} onClick={() => void run(async () => {
				const more = await listUrlNames(thing.id, undefined, cursor);
				return { ...more, names: [...names!, ...more.names] };
			})}>Show more names</QuietButton></Box> : null}
		</Box>
	);
}
