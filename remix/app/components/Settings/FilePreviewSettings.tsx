import React from 'react';
import { Select, Switch } from '@chakra-ui/react';
import { SettingRow, SettingsSection } from './SettingsSection';
import { useFilePreviewPreferences, writeFilePreviewPreferences } from '~/components/Attachments/filePreviewPreferences';

export function FilePreviewSettings() {
	const preferences = useFilePreviewPreferences();
	return (
		<SettingsSection
			eyebrow="File previews"
			description="Preferences for this browser. Open untyped and encoded files in place instead of only downloading them."
			summary={!preferences.enabled ? 'Off · files download only' : preferences.expandInPosts ? 'On · expanded everywhere' : 'On'}
		>
			<SettingRow
				label="Open files in Thingtime"
				hint="Decode text in any common encoding, Apple documents and property lists, JSON, RTF, Base64 and compressed data, with a hex view for everything else. Decoding happens in this browser; the original file is unchanged."
			>
				<Switch aria-label="Open files in Thingtime" isChecked={preferences.enabled} onChange={(event) => writeFilePreviewPreferences({ enabled: event.target.checked })} />
			</SettingRow>
			<SettingRow label="Expand file previews in posts and messages" hint="When off, files in feeds and chats show a Preview control. Thing pages and quick look always open the file.">
				<Switch
					aria-label="Expand file previews in posts and messages"
					isDisabled={!preferences.enabled}
					isChecked={preferences.expandInPosts}
					onChange={(event) => writeFilePreviewPreferences({ expandInPosts: event.target.checked })}
				/>
			</SettingRow>
			<SettingRow label="Wrap long lines" hint="Also available from the wrap control on each preview.">
				<Switch aria-label="Wrap long lines" isDisabled={!preferences.enabled} isChecked={preferences.wrap} onChange={(event) => writeFilePreviewPreferences({ wrap: event.target.checked })} />
			</SettingRow>
			<SettingRow label="Start previews in" hint="Readable shows decoded text or structure; Hex shows the original bytes.">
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
			</SettingRow>
		</SettingsSection>
	);
}
