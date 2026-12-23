import React from 'react';
import { Box, Flex, Select } from '@chakra-ui/react';

import { useLopu } from '~/components/Lopu/useLopu';
import { QuietButton, QuietDisclosure } from '~/components/Quiet';
import { useApi } from '~/hooks/useApi';
import { quietStyle } from '~/theme/quiet';
import { Tick, Ticks, type ShareGroup } from './WhoTicks';

// Put whole groups inside a group or role. Changes the saved group itself, so
// it has its own Save, separate from the audience being picked around it.

type NestingGroup = ShareGroup & { memberGroups?: { id: string; name: string }[] };

/** " + 2 groups" beside a people count, so a role that holds only groups does not look empty. */
export const plusGroups = (group: { memberGroups?: readonly unknown[] }) => {
	const count = group.memberGroups?.length;
	return count ? ` + ${count === 1 ? '1 group' : `${count} groups`}` : '';
};

export const GroupsInGroup = (props: { groups: readonly NestingGroup[]; onSaved: (groups: any[]) => void }) => {
	const { groups, onSaved } = props;
	const api = useApi();
	const lopu = useLopu();
	const [groupId, setGroupId] = React.useState('');
	const [draft, setDraft] = React.useState<ReadonlySet<string> | null>(null);
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	const group = groups.find((entry) => entry.id === groupId);
	const saved = new Set((group?.memberGroups || []).map((entry) => entry.id));
	const ticked = draft ?? saved;
	const added = [...ticked].filter((id) => !saved.has(id)), removed = [...saved].filter((id) => !ticked.has(id));

	const save = async () => {
		if (!group) return;
		setBusy(true);
		setError('');
		try {
			await api.v1.groups.updateMembers({ id: group.id, addMemberGroupIds: added, removeMemberGroupIds: removed });
			const current = await api.v1.groups.list();
			if (current?.groups) onSaved(current.groups);
			setDraft(null);
			lopu({ title: `“${group.name}” updated`, status: 'success' });
		} catch (failure: any) {
			// The ticks stay. Saving the same change again adds nothing twice.
			setError(failure?.error || failure?.message || 'Could not save the group');
		} finally {
			setBusy(false);
		}
	};

	if (groups.length < 2) return null;
	return (
		<QuietDisclosure first title="Groups inside a group" hint="Count everyone in one group as members of another">
			<Select aria-label="Group or role to change" value={group ? groupId : ''} isDisabled={busy} onChange={(event) => { setGroupId(event.target.value); setDraft(null); setError(''); }}>
				<option value="">Choose a group or role</option>
				{groups.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
			</Select>
			{group && (
				<Box>
					<Ticks label={`Groups and roles inside “${group.name}”. Everyone in a ticked group gets everything “${group.name}” is given, now and later, except shared password vaults.`}>
						{groups.filter((entry) => entry.id !== group.id).map((entry) => (
							<Tick key={entry.id} checked={ticked.has(entry.id)} disabled={busy} onChange={(on) => { const next = new Set(ticked); if (on) next.add(entry.id); else next.delete(entry.id); setDraft(next); }}>
								{entry.name}{typeof entry.memberCount === 'number' && <> <span style={quietStyle('rowHint')}>{entry.memberCount === 1 ? '1 person' : `${entry.memberCount} people`}{plusGroups(entry)}</span></>}
							</Tick>
						))}
					</Ticks>
					{error && <Box role="alert" color="var(--tt-danger)" marginTop={2}>{error}</Box>}
					<Flex marginTop={3}>
						<QuietButton weight="buttonQuiet" disabled={busy || !(added.length || removed.length)} aria-busy={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save group'}</QuietButton>
					</Flex>
				</Box>
			)}
		</QuietDisclosure>
	);
};
