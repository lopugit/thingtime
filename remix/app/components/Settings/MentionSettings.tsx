import React from 'react';
import { Select, Switch } from '@chakra-ui/react';
import { SettingRow, SettingsSection } from './SettingsSection';
import { MENTION_RESULT_COUNTS, useMentionPreferences, writeMentionPreferences } from '~/components/Mentions/mentionPreferences';

// Settings → Things → Mentions. Per-browser preferences for the app-wide
// @mention suggestions (components/Mentions/MentionAutocompleteHost.tsx). A
// typed @username always stays a mention either way — these only control the
// people list that helps you type one. Who may notify you is under
// Settings → Notifications → Mentions.
export function MentionSettings() {
	const preferences = useMentionPreferences();
	return (
		<SettingsSection
			eyebrow="Mentions"
			description="Type @ and a name in posts, comments, rich text, messages and other text fields to tag someone. Preferences for this browser."
			summary={!preferences.enabled ? 'Suggestions off' : preferences.singleLineFields ? 'Suggestions everywhere' : 'Suggestions in longer text'}
		>
			<SettingRow label="Suggest people when I type @" hint="Shows a short list of people as you type. ↑ ↓ to move, Enter or Tab to pick, Esc to dismiss.">
				<Switch aria-label="Suggest people when I type @" isChecked={preferences.enabled} onChange={(event) => writeMentionPreferences({ enabled: event.target.checked })} />
			</SettingRow>
			<SettingRow label="Also in one-line fields" hint="Titles, captions, bios and other single-line inputs. Search, email, password and code fields never suggest people.">
				<Switch
					aria-label="Also suggest people in one-line fields"
					isDisabled={!preferences.enabled}
					isChecked={preferences.singleLineFields}
					onChange={(event) => writeMentionPreferences({ singleLineFields: event.target.checked })}
				/>
			</SettingRow>
			<SettingRow label="People to show" hint="People you follow, your friends and recent contacts are listed first.">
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
			</SettingRow>
		</SettingsSection>
	);
}
