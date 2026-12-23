import React from 'react';
import { Box, Flex, Spinner } from '@chakra-ui/react';

import type { RunScopeOption, RunScopeReview } from '~/api/utils/actions/delegatedRun';
import { RUN_SHARE_OPTION } from '~/api/utils/auth/permissions';
import { useLopu } from '~/components/Lopu/useLopu';
import { QuietButton, QuietDisclosure, QuietSection } from '~/components/Quiet';
import { Tick, Ticks, WhoTicks, readShareSources, type ShareSources } from '~/components/Sharing/WhoTicks';
import { readCompleteThingAcl } from '~/hooks/thingAclPages';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';
import { RUN_OPERATIONS, draftFromReview, entryChanges, mayLoad, savedFromDraft, scopeFromDraft, tickKey, tickOf, type RunDraft, type RunOperation, type RunTick } from './runAccessCore';

// "Who can run this": the owner ticks people and groups, then exactly what
// their runs may read, create and change. Nothing is ticked for them. The
// server enforces every tick (api/utils/actions/delegatedRun.ts).

type Loaded = { review: RunScopeReview; entries: string[]; revision: string | null; sources: ShareSources };

const OPERATION_TITLE: Record<RunOperation, string> = { read: 'Read', create: 'Create', update: 'Change' };
const errorText = (error: any): string => error?.error || error?.message || 'Could not load who can run this';

const OptionTicks = (props: { operation: RunOperation; option: RunScopeOption; tick: RunTick; onChange: (tick: RunTick) => void }) => {
	const { operation, option, tick, onChange } = props;
	const toggle = (list: string[], value: string, on: boolean) => (on ? [...list, value] : list.filter((entry) => entry !== value));
	return (
		<Box paddingY={2}>
			<Tick checked={tick.on} onChange={(on) => onChange({ ...tick, on })}>{OPERATION_TITLE[operation]} “{option.schema}”</Tick>
			{tick.on && (
				<>
					<Ticks label={operation === 'read' ? 'Fields it may read' : 'Fields it may set'}>
						{option.fields.map((field) => <Tick key={field} checked={tick.fields.includes(field)} onChange={(on) => onChange({ ...tick, fields: toggle(tick.fields, field, on) })}>{field}</Tick>)}
					</Ticks>
					{!!option.folders.length && (
						<Ticks label={operation === 'create' ? 'Folder for new Things. Ticking one unticks the other; none ticked means no folder.' : 'Only in these folders. None ticked means anywhere in your Things.'}>
							{option.folders.map((folder) => (
								<Tick key={folder.id} checked={tick.folders.includes(folder.id)} onChange={(on) => onChange({ ...tick, folders: operation === 'create' ? (on ? [folder.id] : []) : toggle(tick.folders, folder.id, on) })}>{folder.name}</Tick>
							))}
						</Ticks>
					)}
				</>
			)}
		</Box>
	);
};

const RunAccessForm = ({ actionId }: { actionId: string }) => {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const lopu = useLopu();
	const [loaded, setLoaded] = React.useState<Loaded | null>(null);
	const [draft, setDraft] = React.useState<RunDraft>({ ticks: {}, other: [], load: false, keep: false });
	const [chosen, setChosen] = React.useState<ReadonlySet<string>>(new Set());
	const [error, setError] = React.useState('');
	const [busy, setBusy] = React.useState(false);

	const load = React.useCallback(async (signal?: AbortSignal) => {
		setError('');
		try {
			const v1 = apiRef.current.v1;
			const [review, acl, sources] = await Promise.all([
				v1.actions.runScope.get({ action: actionId }, { signal }) as Promise<RunScopeReview>,
				readCompleteThingAcl((args, options) => v1.things.acl.list({ ...args, family: 'run' }, options), actionId, { signal }),
				v1.groups.audienceSources() as Promise<any>
			]);
			if (signal?.aborted) return;
			setLoaded({ review, entries: acl.entries, revision: acl.revision, sources: readShareSources(sources) });
			setDraft(draftFromReview(review));
			setChosen(new Set(acl.entries));
		} catch (failure) {
			if (!signal?.aborted) setError(errorText(failure));
		}
	}, [actionId]);
	React.useEffect(() => {
		const controller = new AbortController();
		setLoaded(null);
		void load(controller.signal);
		return () => controller.abort();
	}, [load]);

	if (!loaded) return error
		? <Flex align="center" gap={3} role="alert"><span style={quietStyle('rowHint')}>{error}</span><QuietButton weight="buttonQuiet" onClick={() => void load()}>Try again</QuietButton></Flex>
		: <Spinner size="sm" label="Loading who can run this" />;

	const { review } = loaded;
	const choose = (entry: string, on: boolean) => setChosen((previous) => { const next = new Set(previous); if (on) next.add(entry); else next.delete(entry); return next; });
	const save = async () => {
		setBusy(true);
		setError('');
		try {
			const v1 = apiRef.current.v1;
			const { load: onLoad, keep, ...scope } = savedFromDraft(review.options, draft);
			const saved = review.scope;
			const changed = !saved || !review.current || saved.load !== onLoad || saved.keep !== keep || JSON.stringify(scope) !== JSON.stringify({ read: saved.read, create: saved.create, update: saved.update });
			// The scope goes first, so nobody can ever run it before it is approved.
			if (!review.reason && changed) await v1.actions.runScope.save({ action: actionId, program: review.program, expectedRevision: saved?.revision ?? null, scope, load: onLoad, keep });
			const { add, remove } = entryChanges(loaded.entries, chosen);
			let revision = loaded.revision;
			// Removals first: a failure part way leaves fewer people with access.
			if (remove.length) revision = ((await v1.things.acl.remove({ id: actionId, family: 'run', entries: remove, expectedAclRevision: revision })) as any)?.aclRevision ?? null;
			if (add.length) await v1.things.acl.add({ id: actionId, family: 'run', entries: add, expectedAclRevision: revision });
			await load();
			lopu({ title: chosen.size ? 'Run access saved ⚡' : 'Only you can run this', status: 'success' });
		} catch (failure) {
			// Part of it may have been saved: show what the server has now.
			await load();
			setError(errorText(failure));
		} finally {
			setBusy(false);
		}
	};

	const loadable = mayLoad(scopeFromDraft(review.options, draft));
	const nothing = RUN_OPERATIONS.every((operation) => !review.options[operation].length) && !draft.other.length;
	return (
		<Box>
			<p style={quietStyle('rowHint')}>
				People you tick run this Action with your access, limited to what you tick below. You can see what they send and that they ran it. It does not let them open or edit your Things.
			</p>
			{review.reason ? <Box role="status" marginTop={3}>{review.reason}. You can still take access away.</Box>
				: review.scope && !review.current ? <Box role="status" marginTop={3}>This Action changed, so nobody else can run it now. Check the ticks and save to turn it back on.</Box> : null}
			<QuietSection css={{ marginTop: '20px' }} label={`${RUN_SHARE_OPTION.label}: people, groups and roles`}>
				<WhoTicks sources={loaded.sources} chosen={chosen} granted={loaded.entries} removeOnly={!!review.reason} onChange={choose} groupsHint="Everyone in the group can run it while they are a member." />
			</QuietSection>
			{!review.reason && (
				<QuietSection css={{ marginTop: '20px' }} label="What their runs may do">
					{RUN_OPERATIONS.flatMap((operation) => review.options[operation].map((option) => (
						<OptionTicks key={tickKey(operation, option.schemaId)} operation={operation} option={option} tick={tickOf(draft, operation, option.schemaId)}
							onChange={(tick) => setDraft((previous) => ({ ...previous, ticks: { ...previous.ticks, [tickKey(operation, option.schemaId)]: tick } }))} />
					)))}
					{draft.other.map((entry, index) => (
						<Box key={index} paddingY={1}>
							<Tick checked={entry.on} onChange={(on) => setDraft((previous) => ({ ...previous, other: previous.other.map((other, position) => (position === index ? { ...other, on } : other)) }))}>
								{OPERATION_TITLE[entry.operation]}: saved rule {JSON.stringify(entry.rule)}
							</Tick>
						</Box>
					))}
					{nothing && !review.undeclared.length && <span style={quietStyle('rowHint')}>This Action does not read, create or change any Things.</span>}
					{!!review.undeclared.length && (
						<p style={quietStyle('rowHint')}>
							This Action does not say which kind of Things it will {review.undeclared.map((operation) => OPERATION_TITLE[operation].toLowerCase()).join(' or ')}. Add schemas to its capabilities to tick them here.
						</p>
					)}
				</QuietSection>
			)}
			{!review.reason && loadable && (
				<QuietSection css={{ marginTop: '20px' }} label="When a shared page opens">
					<Tick checked={draft.load} onChange={(load) => setDraft((previous) => ({ ...previous, load }))}>May load when the page opens</Tick>
					<p style={quietStyle('rowHint')}>
						Without this, it runs only when someone presses a control. With it, people you ticked are asked once per app, and told you will see that they opened the page. It still returns only the fields ticked above.
					</p>
				</QuietSection>
			)}
			{!review.reason && (
				<QuietSection css={{ marginTop: '20px' }} label="When you edit this Action">
					<Tick checked={draft.keep} onChange={(keep) => setDraft((previous) => ({ ...previous, keep }))}>Keep access after my own edits when the new program still fits the approved scope</Tick>
					<p style={quietStyle('rowHint')}>Without this, every edit pauses other people’s runs until you save here again. An edit by anyone or anything else always does.</p>
				</QuietSection>
			)}
			{error && <Box role="alert" color="var(--tt-danger)" marginTop={3}>{error}</Box>}
			<Box marginTop={4}>
				<QuietButton weight="buttonPrimary" disabled={busy} aria-busy={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save run access'}</QuietButton>
			</Box>
		</Box>
	);
};

/** Mount only for the owner of one Action. Loads when it is first opened. */
export const RunAccess = ({ actionId, first }: { actionId: string; first?: boolean }) => {
	const [open, setOpen] = React.useState(false);
	const [opened, setOpened] = React.useState(false);
	return (
		<QuietDisclosure first={first} title="Who can run this" hint="Let people run it with your access" open={open} onToggle={(next) => { setOpen(next); if (next) setOpened(true); }}>
			{opened && <RunAccessForm key={actionId} actionId={actionId} />}
		</QuietDisclosure>
	);
};
