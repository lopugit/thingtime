import React from 'react';
import { Select } from '@chakra-ui/react';
import type { SettingsRowsSection } from './settingsRows';
import { MENTION_RESULT_COUNTS, useMentionPreferences, writeMentionPreferences } from '~/components/Mentions/mentionPreferences';

// Settings → Things → Mentions. Per-browser preferences for the app-wide
// @mention suggestions (components/Mentions/MentionAutocompleteHost.tsx). A
// typed @username always stays a mention either way — these only control the
// people list that helps you type one. Who may notify you is under
// Settings → Notifications → Mentions.
export function useMentionRows(): SettingsRowsSection {
	const preferences = useMentionPreferences();
	return {
		summary: !preferences.enabled ? 'Suggestions off' : preferences.singleLineFields ? 'Suggestions everywhere' : 'Suggestions in longer text',
		rows: [
			{
				id: 'enabled',
				label: 'Suggest people when I type @',
				hint: 'Shows a short list of people as you type. ↑ ↓ to move, Enter or Tab to pick, Esc to dismiss.',
				switch: { checked: preferences.enabled, onChange: (enabled) => writeMentionPreferences({ enabled }) }
			},
			{
				id: 'singleLineFields',
				label: 'Also in one-line fields',
				hint: 'Titles, captions, bios and other single-line inputs. Search, email, password and code fields never suggest people.',
				switch: { checked: preferences.singleLineFields, disabled: !preferences.enabled, label: 'Also suggest people in one-line fields', onChange: (singleLineFields) => writeMentionPreferences({ singleLineFields }) }
			},
			{
				id: 'maxResults',
				label: 'People to show',
				hint: 'People you follow, your friends and recent contacts are listed first.',
				control: (
					<Select
						aria-label="People to show"
						size="sm"
						width="96px"
						isDisabled={!preferences.enabled}
						value={String(preferences.maxResults)}
						onChange={(event) => writeMentionPreferences({ maxResults: Number(event.target.value) })}
					>
						{MENTION_RESULT_COUNTS.map((count) => (
							<option key={count} value={count}>
								{count}
							</option>
						))}
					</Select>
				)
			}
		]
	};
}
