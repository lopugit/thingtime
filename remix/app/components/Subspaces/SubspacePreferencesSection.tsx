import React from 'react';
import { Select } from '@chakra-ui/react';

import type { SettingsRowsSection } from '~/components/Settings/settingsRows';
import { SUBSPACE_SORTS, type SubspaceFeedSort } from './subspaceTypes';
import { useSubspacePrefs } from './useSubspacePrefs';

// Settings → Subspaces: the feature's user-facing knobs. Per-browser (sync
// localCache tier, tt-subspace-prefs) so they gate first paint without a
// server round-trip; every mounted card repaints live through the hook.

export const useSubspacePreferenceRows = (): SettingsRowsSection => {
	const [prefs, setPrefs] = useSubspacePrefs();
	return {
		rows: [
			{
				id: 'showVotes',
				label: 'Show up/down vote pills on posts',
				hint: 'Hides the ▲ score ▼ control everywhere; votes still count.',
				switch: { checked: prefs.showVotes, onChange: (showVotes) => setPrefs({ showVotes }) }
			},
			{
				id: 'showVotesOnComments',
				label: '…and on comments',
				hint: "Compact pills beside each comment's react button.",
				switch: {
					checked: prefs.showVotes && prefs.showVotesOnComments,
					disabled: !prefs.showVotes,
					label: 'Show up/down vote pills on comments',
					onChange: (showVotesOnComments) => setPrefs({ showVotesOnComments })
				}
			},
			{
				id: 'defaultSort',
				label: 'Default subspace sort',
				hint: "The sort a subspace opens on when the link doesn't say.",
				control: (
					<Select size="sm" width="170px" borderRadius="var(--tt-radius-sm, 8px)" value={prefs.defaultSort} onChange={(event) => setPrefs({ defaultSort: event.target.value as SubspaceFeedSort })} aria-label="Default subspace sort">
						{SUBSPACE_SORTS.map((sort) => (
							<option key={sort.id} value={sort.id}>
								{sort.emoji} {sort.label}
							</option>
						))}
					</Select>
				)
			}
		]
	};
};
