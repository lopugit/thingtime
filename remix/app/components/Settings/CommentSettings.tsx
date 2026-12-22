import React from 'react';
import { Select, Switch } from '@chakra-ui/react';
import { SettingRow, SettingsSection } from './SettingsSection';
import { COMMENT_INITIAL_COUNTS, useCommentPreferences, writeCommentPreferences } from '~/components/Feed/commentPreferences';

// Settings → Things → Comments. Per-browser preferences for post
// conversations (components/Feed/PostCard.tsx). A post's own page always opens
// its comments; 💬 still opens or hides any one post.
export function CommentSettings() {
	const preferences = useCommentPreferences();
	return (
		<SettingsSection
			eyebrow="Comments"
			description="How post conversations appear in your feed, profiles, subspaces and search. Preferences for this browser."
			summary={preferences.openByDefault ? `Open · ${preferences.initialCount} shown` : 'Closed until you tap 💬'}
		>
			<SettingRow label="Open comments by default" hint="Show each post's comments and the comment box right away. Turn off to keep posts compact and open comments with 💬.">
				<Switch
					aria-label="Open comments by default"
					isChecked={preferences.openByDefault}
					onChange={(event) => writeCommentPreferences({ openByDefault: event.target.checked })}
				/>
			</SettingRow>
			<SettingRow label="Use the full editor" hint="Write comments and replies with formatting, photos, files, @mentions and tags. Turn off for a quick one-line box that sends with Enter.">
				<Switch
					aria-label="Use the full editor for comments"
					isChecked={preferences.fullEditor}
					onChange={(event) => writeCommentPreferences({ fullEditor: event.target.checked })}
				/>
			</SettingRow>
			<SettingRow label="Comments shown at first" hint="The latest comments show first. “Show previous comments” reveals five more at a time.">
				<Select
					aria-label="Comments shown at first"
					size="sm"
					width="96px"
					value={String(preferences.initialCount)}
					onChange={(event) => writeCommentPreferences({ initialCount: Number(event.target.value) })}
				>
					{COMMENT_INITIAL_COUNTS.map((count) => (
						<option key={count} value={count}>
							{count}
						</option>
					))}
				</Select>
			</SettingRow>
		</SettingsSection>
	);
}
