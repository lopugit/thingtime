import React from 'react';
import { Select } from '@chakra-ui/react';
import type { SettingsRowsSection } from './settingsRows';
import { COMMENT_INITIAL_COUNTS, useCommentPreferences, writeCommentPreferences } from '~/components/Feed/commentPreferences';

// Settings → Things → Comments. Per-browser preferences for post
// conversations in feeds and lists (components/Feed/PostCard.tsx). A post's
// own page always opens its comments; 💬 still opens or hides any one post.
export function useCommentRows(): SettingsRowsSection {
	const preferences = useCommentPreferences();
	return {
		summary: preferences.openByDefault ? `Open · ${preferences.initialCount} shown` : 'Closed until you tap 💬',
		rows: [
			{
				id: 'openByDefault',
				label: 'Open comments by default',
				hint: "Show each post's comments and the comment box right away. Turn off to keep posts compact and open comments with 💬.",
				switch: { checked: preferences.openByDefault, onChange: (openByDefault) => writeCommentPreferences({ openByDefault }) }
			},
			{
				id: 'fullEditor',
				label: 'Use the full editor',
				hint: 'Write comments and replies with formatting, photos, files, @mentions and tags. Turn off for a quick one-line box that sends with Enter.',
				switch: { checked: preferences.fullEditor, onChange: (fullEditor) => writeCommentPreferences({ fullEditor }) }
			},
			{
				id: 'initialCount',
				label: 'Comments shown at first',
				hint: 'The latest comments show first. “Show previous comments” reveals five more at a time.',
				control: (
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
				)
			}
		]
	};
}
