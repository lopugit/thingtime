import React from 'react';
import { Switch } from '@chakra-ui/react';
import { SettingRow, SettingsSection } from './SettingsSection';
import { useLinkPreviewPreferences, writeLinkPreviewPreferences } from '~/components/LinkPreview/linkPreviewPreferences';

export function LinkPreviewSettings() {
	const preferences = useLinkPreviewPreferences();
	const summary = [preferences.autoAdd ? 'Auto-add on' : 'Auto-add off', preferences.inlinePlayers ? 'players on' : 'cards only'].join(' · ');
	return (
		<SettingsSection
			eyebrow="Link previews"
			description="Preferences for this browser. Links in posts, comments and rich text show a preview card, and video links play right in Thingtime."
			summary={summary}
		>
			<SettingRow
				label="Add a preview when I type or paste a link"
				hint="Adds a Link preview block under the paragraph. Delete the block to keep just the link — it will not come back. Pasting a link on its own line always becomes a preview."
			>
				<Switch aria-label="Add a preview when I type or paste a link" isChecked={preferences.autoAdd} onChange={(event) => writeLinkPreviewPreferences({ autoAdd: event.target.checked })} />
			</SettingRow>
			<SettingRow
				label="Play videos and audio inline"
				hint="YouTube, Vimeo, TikTok, Instagram, Spotify and more load only after you press play. When off, they show as link cards that open the site."
			>
				<Switch aria-label="Play videos and audio inline" isChecked={preferences.inlinePlayers} onChange={(event) => writeLinkPreviewPreferences({ inlinePlayers: event.target.checked })} />
			</SettingRow>
			<SettingRow label="Show players for video links written in text" hint="Adds a player under a post when its text mentions a video link that has no preview block.">
				<Switch
					aria-label="Show players for video links written in text"
					isDisabled={!preferences.inlinePlayers}
					isChecked={preferences.playersForTextLinks}
					onChange={(event) => writeLinkPreviewPreferences({ playersForTextLinks: event.target.checked })}
				/>
			</SettingRow>
		</SettingsSection>
	);
}
