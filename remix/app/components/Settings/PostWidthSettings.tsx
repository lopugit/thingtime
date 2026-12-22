import { useFullWidthPosts, writeFullWidthPosts } from '~/components/Feed/postWidth';
import type { SettingsRowsSection } from './settingsRows';

// Settings → Things → Post width. Per-browser preference for posts whose
// author chose "Show full width" (crystal.width, components/Feed/postWidth.ts).
export function usePostWidthRows(): SettingsRowsSection {
	const enabled = useFullWidthPosts();
	return {
		summary: enabled ? 'Full-width posts span the page' : 'Every post stays in the column',
		rows: [
			{
				id: 'fullWidth',
				label: 'Show full-width posts',
				hint: "Turn off to keep every post in the reading column. The post's text, actions and comments always stay in the column.",
				switch: { checked: enabled, onChange: writeFullWidthPosts }
			}
		]
	};
}
