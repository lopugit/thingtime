import React from 'react';
import { Select } from '@chakra-ui/react';
import { SettingRowsSection } from './SettingsSection';
import type { SettingsRowsSection } from './settingsRows';
import { useFilePreviewPreferences, writeFilePreviewPreferences } from '~/components/Attachments/filePreviewPreferences';

// Settings → Appearance → File previews (per-browser preferences).
export function useFilePreviewRows(): SettingsRowsSection {
	const preferences = useFilePreviewPreferences();
	return {
		summary: !preferences.enabled ? 'Off · files download only' : preferences.expandInPosts ? 'On · expanded everywhere' : 'On',
		rows: [
			{
				id: 'enabled',
				label: 'Open files in Thingtime',
				hint: 'Decode text in any common encoding, Apple documents and property lists, JSON, RTF, Base64 and compressed data, with a hex view for everything else. Decoding happens in this browser; the original file is unchanged.',
				switch: { checked: preferences.enabled, onChange: (enabled) => writeFilePreviewPreferences({ enabled }) }
			},
			{
				id: 'expandInPosts',
				label: 'Expand file previews in posts and messages',
				hint: 'When off, files in feeds and chats show a Preview control. Thing pages and quick look always open the file.',
				switch: { checked: preferences.expandInPosts, disabled: !preferences.enabled, onChange: (expandInPosts) => writeFilePreviewPreferences({ expandInPosts }) }
			},
			{
				id: 'wrap',
				label: 'Wrap long lines',
				hint: 'Also available from the wrap control on each preview.',
				switch: { checked: preferences.wrap, disabled: !preferences.enabled, onChange: (wrap) => writeFilePreviewPreferences({ wrap }) }
			},
			{
				id: 'startView',
				label: 'Start previews in',
				hint: 'Readable shows decoded text or structure; Hex shows the original bytes.',
				control: (
					<Select
						aria-label="Start previews in"
						size="sm"
						width="140px"
						isDisabled={!preferences.enabled}
						value={preferences.startView}
						onChange={(event) => writeFilePreviewPreferences({ startView: event.target.value === 'hex' ? 'hex' : 'readable' })}
					>
						<option value="readable">Readable</option>
						<option value="hex">Hex</option>
					</Select>
				)
			}
		]
	};
}

/** The section on its own (scripts/encoded-file.browser.fixture.tsx). */
export function FilePreviewSettings() {
	const section = useFilePreviewRows();
	return <SettingRowsSection id="filePreviews" section={section} />;
}
