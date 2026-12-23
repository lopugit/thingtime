import React from 'react';
import { Box, Checkbox, Flex, Input } from '@chakra-ui/react';

import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';

// Tick people, groups and roles. Shared by every quiet share screen.

export type SharePerson = { username: string; displayName?: string | null };
export type ShareGroup = { id: string; name: string; description?: string; memberCount?: number };
export type ShareSources = { people: SharePerson[]; groups: ShareGroup[] };

export const readShareSources = (sources: any): ShareSources => {
	const people = new Map<string, SharePerson>();
	for (const person of [...(sources?.friends || []), ...(sources?.recents || []), ...(sources?.connections || [])] as SharePerson[])
		if (person?.username) people.set(person.username.toLowerCase(), person);
	return { people: [...people.values()], groups: sources?.groups || [] };
};

export const Tick = (props: { checked: boolean; mixed?: boolean; onChange: (checked: boolean) => void; disabled?: boolean; title?: string; label?: string; children: React.ReactNode }) => (
	<Checkbox size="sm" minHeight="32px" isChecked={props.checked} isIndeterminate={props.mixed} isDisabled={props.disabled} title={props.title} aria-label={props.label} onChange={(event) => props.onChange(event.target.checked)} sx={{ '.chakra-checkbox__label': { overflowWrap: 'anywhere' } }}>
		{props.children}
	</Checkbox>
);

export const Ticks = (props: { label: string; children: React.ReactNode }) => (
	<Box role="group" aria-label={props.label} marginTop={2}>
		<span style={quietStyle('rowHint')}>{props.label}</span>
		<Flex wrap="wrap" columnGap={4}>{props.children}</Flex>
	</Box>
);

export const WhoTicks = (props: {
	sources: ShareSources;
	/** tt:user/<username> and tt:group/<id>. */
	chosen: ReadonlySet<string>;
	/** Already granted: always listed, so nobody keeps access out of sight. */
	granted?: readonly string[];
	onChange: (entry: string, on: boolean) => void;
	/** Only unticking is possible. */
	removeOnly?: boolean;
	groupsHint?: string;
}) => {
	const { sources, chosen, granted = [], onChange, removeOnly } = props;
	const api = useApi();
	const apiRef = React.useRef(api);
	apiRef.current = api;
	const [found, setFound] = React.useState<SharePerson[]>([]);
	const [query, setQuery] = React.useState('');
	React.useEffect(() => {
		const q = query.trim();
		if (q.length < 2) return setFound([]);
		let current = true;
		const timer = setTimeout(() => {
			apiRef.current.v1.profile.search({ q, limit: 8 }).then((response: any) => current && setFound(response?.users || [])).catch(() => {});
		}, 250);
		return () => { current = false; clearTimeout(timer); };
	}, [query]);

	const wanted = query.trim().toLowerCase();
	const suggestions = new Map<string, SharePerson>();
	for (const entry of new Set([...granted, ...chosen])) if (entry.startsWith('tt:user/')) suggestions.set(entry.slice(8), { username: entry.slice(8) });
	const matching = wanted ? [...sources.people.filter((person) => `${person.username} ${person.displayName || ''}`.toLowerCase().includes(wanted)), ...found] : sources.people.slice(0, 8);
	for (const person of matching) suggestions.set(person.username.toLowerCase(), person);
	const groups = new Map(sources.groups.map((group) => [group.id, group]));
	for (const entry of granted) if (entry.startsWith('tt:group/') && !groups.has(entry.slice(9))) groups.set(entry.slice(9), { id: entry.slice(9), name: 'Deleted group' });
	const tick = (entry: string, label: React.ReactNode, title?: string) => (
		<Tick key={entry} checked={chosen.has(entry)} disabled={removeOnly && !chosen.has(entry)} title={title} onChange={(on) => onChange(entry, on)}>{label}</Tick>
	);
	return (
		<>
			<Input aria-label="Find people" placeholder="Find people by name or @username" size="sm" value={query} onChange={(event) => setQuery(event.target.value)} />
			<Ticks label="People">
				{[...suggestions].map(([key, person]) => tick(`tt:user/${key}`, person.displayName ? `${person.displayName} (@${person.username})` : `@${person.username}`))}
				{!suggestions.size && <span style={quietStyle('rowHint')}>{wanted ? 'Nobody found' : 'Search to find people'}</span>}
			</Ticks>
			{!!groups.size && (
				<Ticks label={`Groups and roles. ${props.groupsHint ?? 'Everyone in the group has this while they are a member.'}`}>
					{[...groups.values()].map((group) => tick(`tt:group/${group.id}`, group.description ? <>{group.name} <span style={quietStyle('rowHint')}>{group.description}</span></> : group.name))}
				</Ticks>
			)}
		</>
	);
};
