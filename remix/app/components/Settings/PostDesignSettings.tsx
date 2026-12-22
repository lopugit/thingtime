import React from 'react';
import { Switch } from '@chakra-ui/react';
import { SettingRow, SettingsSection } from './SettingsSection';
import { usePostDesigns, writePostDesigns } from '~/components/Feed/postWidth';

// Settings → Things → Post designs. Per-browser preference for posts whose
// author drew them with a saved Component (components/Feed/postDesign.ts).
export function PostDesignSettings() {
	const enabled = usePostDesigns();
	return (
		<SettingsSection
			eyebrow="Post designs"
			description="Authors can choose how their posts are drawn. Preference for this browser."
			summary={enabled ? 'Posts use their own designs' : 'Every post uses the standard card'}
		>
			<SettingRow label="Show custom post designs" hint="Turn off to draw every post as the standard card.">
				<Switch aria-label="Show custom post designs" isChecked={enabled} onChange={(event) => writePostDesigns(event.target.checked)} />
			</SettingRow>
		</SettingsSection>
	);
}
