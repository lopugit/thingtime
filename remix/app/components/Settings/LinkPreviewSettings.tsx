import { useLinkPreviewPreferences, writeLinkPreviewPreferences } from '~/components/LinkPreview/linkPreviewPreferences';
import type { SettingsRowsSection } from './settingsRows';

// Settings → Appearance → Link previews (per-browser preferences).
export function useLinkPreviewRows(): SettingsRowsSection {
	const preferences = useLinkPreviewPreferences();
	return {
		summary: [preferences.autoAdd ? 'Auto-add on' : 'Auto-add off', preferences.inlinePlayers ? 'players on' : 'cards only'].join(' · '),
		rows: [
			{
				id: 'autoAdd',
				label: 'Add a preview when I type or paste a link',
				hint: 'Adds a Link preview block under the paragraph. Delete the block to keep just the link — it will not come back. Pasting a link on its own line always becomes a preview.',
				switch: { checked: preferences.autoAdd, onChange: (autoAdd) => writeLinkPreviewPreferences({ autoAdd }) }
			},
			{
				id: 'inlinePlayers',
				label: 'Play videos and audio inline',
				hint: 'YouTube, Vimeo, TikTok, Instagram, Spotify and more load only after you press play. When off, they show as link cards that open the site.',
				switch: { checked: preferences.inlinePlayers, onChange: (inlinePlayers) => writeLinkPreviewPreferences({ inlinePlayers }) }
			},
			{
				id: 'playersForTextLinks',
				label: 'Show players for video links written in text',
				hint: 'Adds a player under a post when its text mentions a video link that has no preview block.',
				switch: { checked: preferences.playersForTextLinks, disabled: !preferences.inlinePlayers, onChange: (playersForTextLinks) => writeLinkPreviewPreferences({ playersForTextLinks }) }
			}
		]
	};
}
