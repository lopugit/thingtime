import React from 'react';
import { Switch } from '@chakra-ui/react';
import { SettingRow, SettingsSection } from './SettingsSection';
import { useFullWidthPosts, writeFullWidthPosts } from '~/components/Feed/postWidth';

// Settings → Things → Post width. Per-browser preference for posts whose
// author chose "Show full width" (crystal.width, components/Feed/postWidth.ts).
export function PostWidthSettings() {
	const enabled = useFullWidthPosts();
	return (
		<SettingsSection
			eyebrow="Post width"
			description="Authors can let a post span the whole page, so a game or wide media gets all the room. Preference for this browser."
			summary={enabled ? 'Full-width posts span the page' : 'Every post stays in the column'}
		>
			<SettingRow label="Show full-width posts" hint="Turn off to keep every post in the reading column. The post's text, actions and comments always stay in the column.">
				<Switch aria-label="Show full-width posts" isChecked={enabled} onChange={(event) => writeFullWidthPosts(event.target.checked)} />
			</SettingRow>
		</SettingsSection>
	);
}
