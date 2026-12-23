import React from 'react';
import { Box, Checkbox, Flex, Input, Spinner } from '@chakra-ui/react';

import type { RunScopeOption, RunScopeReview } from '~/api/utils/actions/delegatedRun';
import { RUN_SHARE_OPTION } from '~/api/utils/auth/permissions';
import { useLopu } from '~/components/Lopu/useLopu';
import { QuietButton, QuietDisclosure, QuietSection } from '~/components/Quiet';
import { readCompleteThingAcl } from '~/hooks/thingAclPages';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';
import { RUN_OPERATIONS, draftFromReview, entryChanges, mayLoad, savedFromDraft, scopeFromDraft, tickKey, tickOf, type RunDraft, type RunOperation, type RunTick } from './runAccessCore';

// "Who can run this": the owner ticks people and groups, then exactly what
// their runs may read, create and change. Nothing is ticked for them. The
// server enforces every tick (api/utils/actions/delegatedRun.ts).

type Person = { username: string; displayName?: string | null };
type Group = { id: string; name: string; memberCount?: number };
type Loaded = { review: RunScopeReview; entries: string[]; revision: string | null; people: Person[]; groups: Group[] };

const OPERATION_TITLE: Record<RunOperation, string> = { read: 'Read', create: 'Create', update: 'Change' };
const errorText = (error: any): string => error?.error || error?.message || 'Could not load who can run this';

const Tick = (props: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; children: React.ReactNode }) => (
	<Checkbox size="sm" minHeight="32px" isChecked={props.checked} isDisabled={props.disabled} onChange={(event) => props.onChange(event.target.checked)} sx={{ '.chakra-checkbox__label': { overflowWrap: 'anywhere' } }}>
		{props.children}
	</Checkbox>
);

const Ticks = (props: { label: string; children: React.ReactNode }) => (
	<Box role="group" aria-label={props.label} marginTop={2}>
		<span style={quietStyle('rowHint')}>{props.label}</span>
		<Flex wrap="wrap" columnGap={4}>{props.children}</Flex>
	</Box>
);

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
	const [draft, setDraft] = React.useState<RunDraft>({ ticks: {}, other: [], load: false });
	const [chosen, setChosen] = React.useState<ReadonlySet<string>>(new Set());
	const [found, setFound] = React.useState<Person[]>([]);
	const [query, setQuery] = React.useState('');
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
			const people = new Map<string, Person>();
			for (const person of [...(sources?.friends || []), ...(sources?.recents || []), ...(sources?.connections || [])] as Person[])
				if (person?.username) people.set(person.username.toLowerCase(), person);
			setLoaded({ review, entries: acl.entries, revision: acl.revision, people: [...people.values()], groups: sources?.groups || [] });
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

	React.useEffect(() => {
		const q = query.trim();
		if (q.length < 2) return setFound([]);
		let current = true;
		const timer = setTimeout(() => {
			apiRef.current.v1.profile.search({ q, limit: 8 }).then((response: any) => current && setFound(response?.users || [])).catch(() => {});
		}, 250);
		return () => { current = false; clearTimeout(timer); };
	}, [query]);

	if (!loaded) return error
		? <Flex align="center" gap={3} role="alert"><span style={quietStyle('rowHint')}>{error}</span><QuietButton weight="buttonQuiet" onClick={() => void load()}>Try again</QuietButton></Flex>
		: <Spinner size="sm" label="Loading who can run this" />;

	const { review } = loaded;
	const choose = (entry: string, on: boolean) => setChosen((previous) => { const next = new Set(previous); if (on) next.add(entry); else next.delete(entry); return next; });
	const wanted = query.trim().toLowerCase();
	const suggestions = new Map<string, Person>();
	// Everyone chosen stays visible, so nobody keeps access out of sight.
	for (const entry of new Set([...loaded.entries, ...chosen])) if (entry.startsWith('tt:user/')) suggestions.set(entry.slice(8), { username: entry.slice(8) });
	const matching = wanted ? [...loaded.people.filter((person) => `${person.username} ${person.displayName || ''}`.toLowerCase().includes(wanted)), ...found] : loaded.people.slice(0, 8);
	for (const person of matching) suggestions.set(person.username.toLowerCase(), person);
	const groups = new Map(loaded.groups.map((group) => [group.id, group]));
	for (const entry of loaded.entries) if (entry.startsWith('tt:group/') && !groups.has(entry.slice(9))) groups.set(entry.slice(9), { id: entry.slice(9), name: 'Deleted group' });

	const save = async () => {
		setBusy(true);
		setError('');
		try {
			const v1 = apiRef.current.v1;
			const { load: onLoad, ...scope } = savedFromDraft(review.options, draft);
			const saved = review.scope;
			const changed = !saved || !review.current || saved.load !== onLoad || JSON.stringify(scope) !== JSON.stringify({ read: saved.read, create: saved.create, update: saved.update });
			// The scope goes first, so nobody can ever run it before it is approved.
			if (!review.reason && changed) await v1.actions.runScope.save({ action: actionId, program: review.program, expectedRevision: saved?.revision ?? null, scope, load: onLoad });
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
			<QuietSection css={{ marginTop: '20px' }} label={`${RUN_SHARE_OPTION.label}: people and groups`}>
				<Input aria-label="Find people" placeholder="Find people by name or @username" size="sm" value={query} onChange={(event) => setQuery(event.target.value)} />
				<Ticks label="People">
					{[...suggestions].map(([key, person]) => (
						<Tick key={key} checked={chosen.has(`tt:user/${key}`)} disabled={!!review.reason && !chosen.has(`tt:user/${key}`)} onChange={(on) => choose(`tt:user/${key}`, on)}>
							{person.displayName ? `${person.displayName} (@${person.username})` : `@${person.username}`}
						</Tick>
					))}
					{!suggestions.size && <span style={quietStyle('rowHint')}>{wanted ? 'Nobody found' : 'Search to find people'}</span>}
				</Ticks>
				{!!groups.size && (
					<Ticks label="Groups. Everyone in the group can run it while they are a member.">
						{[...groups.values()].map((group) => <Tick key={group.id} checked={chosen.has(`tt:group/${group.id}`)} disabled={!!review.reason && !chosen.has(`tt:group/${group.id}`)} onChange={(on) => choose(`tt:group/${group.id}`, on)}>{group.name}</Tick>)}
					</Ticks>
				)}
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
