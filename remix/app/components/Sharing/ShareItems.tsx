import React from 'react';
import { Box, Flex, Spinner } from '@chakra-ui/react';

import type { ShareItem, ShareItemsPage } from '~/api/utils/things/shareItems';
import { AUDIENCE_SHARE_OPTIONS, RUN_SHARE_OPTION } from '~/api/utils/auth/permissions';
import { useLopu } from '~/components/Lopu/useLopu';
import { QuietButton, QuietDisclosure, QuietSection } from '~/components/Quiet';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';
import { Tick, WhoTicks, readShareSources, type ShareSources } from './WhoTicks';
import { audienceText, blockedSubjects, customNotice, includedText, levelTick, ruleText, runTick, saveInParts, setLevel, setRun, shareChanges, type ItemDraft, type ShareChange, type ShareDrafts } from './shareItemsCore';

// "Choose what is included": tick who, then tick what each part of the parent
// gives them. Saved together or not at all (api/utils/things/shareItems.ts).

type Folder = { id: string; name: string };
type Listed = { items: ShareItem[]; nextCursor: string | null };
const PART = 20;
const errorText = (error: any): string => error?.error || error?.message || 'Could not load what is included';

const ItemRow = (props: { item: ShareItem; first: boolean; draft?: ItemDraft; subjects: string[]; nameOf: (subject: string) => string; onDraft: (draft: ItemDraft) => void; onOpen: () => void }) => {
	const { item, first, draft, subjects, nameOf, onDraft, onOpen } = props;
	const nobody = !subjects.length;
	const notice = customNotice(item, draft);
	const audience = audienceText(item), included = includedText(item), blocked = blockedSubjects(item);
	const detail = item.rule ? ruleText(item.rule) : [
		item.kind,
		item.source === 'dependency' && item.usedBy ? `used by “${item.usedBy.name}”` : '',
		item.neededToRender ? 'needed to show the page' : ''
	].filter(Boolean).join(' · ');
	return (
		<Box role="group" aria-label={item.name} style={first ? undefined : quietStyle('rowDivider')} paddingY={3}>
			<Flex align="center" gap={3}>
				<span style={quietStyle('rowCopy')}>
					<span style={quietStyle('rowTitle', { whiteSpace: 'normal', overflowWrap: 'anywhere' })}>{item.rule ? `Through “${item.usedBy?.name}”` : item.name}</span>
					<span style={quietStyle('rowHint')}>{detail}</span>
					{item.reason && <span style={quietStyle('rowHint')}>{item.reason}.</span>}
					{audience && <span style={quietStyle('rowHint')}>{audience}</span>}
					{!!blocked.length && <span style={quietStyle('rowHint')}>Blocked on the Thing itself: {blocked.map(nameOf).join(', ')}.</span>}
				</span>
				{item.kind === 'folder' && item.source === 'folder' && <QuietButton weight="buttonPlain" aria-label={`Open ${item.name}`} onClick={onOpen}>Open</QuietButton>}
			</Flex>
			{item.canShare && (
				<Flex wrap="wrap" columnGap={4}>
					{AUDIENCE_SHARE_OPTIONS.map((option) => {
						const tick = levelTick(item, draft, subjects, option.id);
						return <Tick key={option.id} {...tick} title={tick.why} disabled={tick.locked || nobody} onChange={(on) => onDraft(setLevel(item, draft, subjects, option.id, on))}>{option.label}</Tick>;
					})}
					{item.run && <Tick {...runTick(item, draft, subjects)} disabled={nobody} onChange={(on) => onDraft(setRun(draft, subjects, on))}>{RUN_SHARE_OPTION.label}</Tick>}
				</Flex>
			)}
			{included && <p style={quietStyle('rowHint')}>{included}</p>}
			{item.run && !item.run.ready && (!!item.run.entries.length || Object.values(draft?.run ?? {}).some(Boolean)) && (
				<p style={quietStyle('rowHint')}>Nobody can run it until you choose what runs may do, under “Who can run this” on the Action.</p>
			)}
			{notice && <Box role="status" style={quietStyle('rowHint')}>{notice}</Box>}
		</Box>
	);
};

const ShareItemsForm = ({ root }: { root: Folder }) => {
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const lopu = useLopu();
	const [sources, setSources] = React.useState<ShareSources | null>(null);
	const [lists, setLists] = React.useState<Record<string, Listed>>({});
	const [path, setPath] = React.useState<Folder[]>([root]);
	const [chosen, setChosen] = React.useState<ReadonlySet<string>>(new Set());
	const [drafts, setDrafts] = React.useState<ShareDrafts>({});
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	const [inParts, setInParts] = React.useState(false);
	const attempt = React.useRef<{ body: string; id: string } | null>(null);
	const alive = React.useRef(true);
	React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
	const here = path[path.length - 1];

	const load = React.useCallback(async (id: string, cursor?: string) => {
		setError('');
		setBusy(true);
		try {
			const page = await apiRef.current.v1.things.shareItems.list({ root: id, ...(cursor ? { cursor } : {}) }) as ShareItemsPage;
			if (alive.current) setLists((previous) => ({ ...previous, [id]: { items: [...(cursor ? previous[id]?.items ?? [] : []), ...page.items], nextCursor: page.nextCursor } }));
		} catch (failure) {
			if (alive.current) setError(errorText(failure));
		} finally {
			if (alive.current) setBusy(false);
		}
	}, []);
	const loadSources = React.useCallback(() => apiRef.current.v1.groups.audienceSources()
		.then((response: any) => { if (alive.current) setSources(readShareSources(response)); }, (failure: any) => { if (alive.current) setError(errorText(failure)); }), []);
	React.useEffect(() => { void loadSources(); void load(root.id); }, [root.id, load, loadSources]);

	const items = React.useMemo(() => new Map(Object.values(lists).flatMap((list) => list.items).map((item) => [item.id, item])), [lists]);
	const granted = React.useMemo(() => {
		const people = new Set<string>();
		for (const item of items.values()) for (const entry of [...(item.audience?.entries ?? []), ...(item.run?.entries ?? [])]) {
			const subject = /^tt:(?:user|group)\/[^/]+/.exec(entry)?.[0];
			if (subject) people.add(subject);
		}
		return [...people];
	}, [items]);
	const list = lists[here.id];
	if (!list || !sources) return error
		? <Flex align="center" gap={3} role="alert"><span style={quietStyle('rowHint')}>{error}</span><QuietButton weight="buttonQuiet" onClick={() => { void loadSources(); void load(here.id); }}>Try again</QuietButton></Flex>
		: <Spinner size="sm" label="Loading what is included" />;

	const changes = shareChanges(items, drafts);
	const subjects = [...chosen];
	const nameOf = (subject: string) => subject.startsWith('tt:user/') ? `@${subject.slice('tt:user/'.length)}`
		: `“${sources.groups.find((group) => group.id === subject.slice('tt:group/'.length))?.name ?? 'Deleted group'}”`;
	const send = async (part: ShareChange[]) => {
		const body = JSON.stringify(part);
		// The same changes keep their id, so trying again after a lost answer is safe.
		if (attempt.current?.body !== body) attempt.current = { body, id: crypto.randomUUID() };
		await apiRef.current.v1.things.shareItems.apply({ root: root.id, requestId: attempt.current.id, changes: part });
	};
	const save = async (parts: boolean) => {
		setBusy(true);
		setError('');
		const outcome = await saveInParts(changes, parts ? PART : changes.length, send);
		const failure = outcome.failure as any, partly = !!failure && outcome.saved > 0;
		if (!failure) {
			setInParts(false);
			lopu({ title: 'Sharing saved', status: 'success' });
		} else {
			setError(partly ? `${outcome.saved} of ${changes.length} saved; the rest were not.` : errorText(failure));
			setInParts(parts || !!failure.tooLarge || failure.status === 413);
			// Show what the server has now. Ticks stay, compared with the fresh list.
			if (failure.status !== 409 && !parts) return setBusy(false);
		}
		// Fresh revisions for every list that was opened.
		try {
			for (const id of Object.keys(lists)) {
				let cursor: string | undefined;
				const fresh: ShareItem[] = [];
				let next: string | null = null;
				do {
					const page = await apiRef.current.v1.things.shareItems.list({ root: id, ...(cursor ? { cursor } : {}) }) as ShareItemsPage;
					fresh.push(...page.items);
					next = page.nextCursor;
					cursor = next ?? undefined;
				} while (cursor && fresh.length < lists[id].items.length);
				if (!alive.current) return;
				setLists((previous) => ({ ...previous, [id]: { items: fresh, nextCursor: next } }));
			}
			// Only now, so a saved tick never flickers back to its old state.
			if (!failure) setDrafts({});
		} catch (reloading) {
			if (alive.current && !partly) setError(errorText(reloading));
		} finally {
			if (alive.current) setBusy(false);
		}
	};

	return (
		<Box>
			<p style={quietStyle('rowHint')}>Tick who, then tick what each part gives them. Nothing changes until you save.</p>
			<QuietSection css={{ marginTop: '20px' }} label="Who">
				<WhoTicks sources={sources} chosen={chosen} granted={granted} onChange={(entry, on) => setChosen((previous) => { const next = new Set(previous); if (on) next.add(entry); else next.delete(entry); return next; })} />
			</QuietSection>
			<QuietSection css={{ marginTop: '20px' }} label={path.length > 1 ? `Inside “${here.name}”` : 'What is included'}>
				{path.length > 1 && <QuietButton weight="buttonPlain" onClick={() => setPath((previous) => previous.slice(0, -1))}>Back to “{path[path.length - 2].name}”</QuietButton>}
				{!subjects.length && !!list.items.length && <p style={quietStyle('rowHint')}>Tick a person, group or role above to change these.</p>}
				{!list.items.length && <p style={quietStyle('rowHint')}>Nothing else comes with this.</p>}
				{list.items.map((item, index) => (
					<ItemRow key={item.id} item={item} first={!index} draft={drafts[item.id]} subjects={subjects} nameOf={nameOf}
						onDraft={(draft) => setDrafts((previous) => ({ ...previous, [item.id]: draft }))}
						onOpen={() => { setPath((previous) => [...previous, { id: item.id, name: item.name }]); if (!lists[item.id]) void load(item.id); }} />
				))}
				{list.nextCursor && <QuietButton weight="buttonPlain" disabled={busy} onClick={() => void load(here.id, list.nextCursor!)}>Show more</QuietButton>}
				{list.items.some((item) => item.source === 'folder') && <p style={quietStyle('rowHint')}>Sharing a page also includes what that page uses, even when it is not ticked here. A page kept somewhere else can include these too.</p>}
			</QuietSection>
			{error && <Box role="alert" color="var(--tt-danger)" marginTop={3}>{error}</Box>}
			<Flex marginTop={4} gap={3} align="center" wrap="wrap">
				<QuietButton weight="buttonQuiet" disabled={busy || !changes.length} aria-busy={busy} onClick={() => void save(false)}>
					{changes.length ? `Save ${changes.length} ${changes.length === 1 ? 'part' : 'parts'}` : 'Save parts'}
				</QuietButton>
				{inParts && <QuietButton weight="buttonQuiet" disabled={busy} onClick={() => void save(true)}>{error.includes('the rest were not') ? 'Save the rest' : `Save ${PART} at a time`}</QuietButton>}
			</Flex>
		</Box>
	);
};

/** Mount only for the owner of the parent. Loads when it is first opened. */
export const ShareItems = ({ root, first }: { root: Folder; first?: boolean }) => {
	const [open, setOpen] = React.useState(false);
	const [opened, setOpened] = React.useState(false);
	return (
		<QuietDisclosure first={first} title="Choose what is included" hint="Share the parts of this with people, groups and roles" open={open} onToggle={(next) => { setOpen(next); if (next) setOpened(true); }}>
			{opened && <ShareItemsForm key={root.id} root={root} />}
		</QuietDisclosure>
	);
};
