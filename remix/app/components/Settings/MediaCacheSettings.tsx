import { activityInterval, clearActivityInterval } from '~/activity/activityManager';
import React from 'react';
import { Button, Text } from '@chakra-ui/react';
import { SettingRowsSection } from './SettingsSection';
import type { SettingsRowsSection } from './settingsRows';
import { mediaCacheMessage, mediaPreferences, setMediaPreferences, type MediaCacheStatus } from '~/utils/mediaCache.client';

// Settings → Appearance → Media & downloads (per-browser preferences).
export function useMediaCacheRows(): SettingsRowsSection {
	const [preferences, setPreferences] = React.useState(mediaPreferences);
	const update = (key: 'cache' | 'previews', value: boolean) => {
		const next = { ...preferences, [key]: value };
		setPreferences(next);
		setMediaPreferences(next);
	};
	return {
		rows: [
			{
				id: 'cache',
				label: 'Remember loaded media',
				hint: 'Up to 128 MiB per storage backend for 7 days. Images, audio, videos and files up to 16 MiB each; larger files keep native streaming. Protected files always recheck access.',
				switch: { checked: preferences.cache, onChange: (value) => update('cache', value) }
			},
			{
				id: 'previews',
				label: 'Progressive image previews',
				hint: 'Show small previews while sharper images load. Applies when you next open media; original files stay available to download.',
				switch: { checked: preferences.previews, onChange: (value) => update('previews', value) }
			},
			{ id: 'status', node: <MediaCacheStatusRow /> }
		]
	};
}

/** The section on its own (tests/media-cache.tsx). */
export function MediaCacheSettings() {
	const section = useMediaCacheRows();
	return <SettingRowsSection id="mediaCache" section={section} />;
}

// The cache's size and Clear; it polls only while it shows.
function MediaCacheStatusRow() {
	const [status, setStatus] = React.useState<MediaCacheStatus | null>(null);
	const [clearing, setClearing] = React.useState(false);
	React.useEffect(() => {
		const refresh = () => mediaCacheMessage('tt-media-status').then(setStatus);
		refresh();
		const timer = activityInterval('timer:components/Settings/MediaCacheSettings:1', 'Media Cache Settings', refresh, 3000, { local: true });
		return () => clearActivityInterval(timer);
	}, []);
	return (
		<>
			<Text fontSize="xs" color="var(--tt-muted)">
				{status
					? `${(status.bytes / 1024 / 1024).toFixed(1)} MiB · ${status.entries} files · ${status.backend}`
					: 'Using browser caching until persistent media caching is available.'}
			</Text>
			<Button
				size="sm"
				variant="outline"
				isLoading={clearing}
				onClick={async () => {
					setClearing(true);
					try {
						setStatus(await mediaCacheMessage('tt-media-clear'));
					} finally {
						setClearing(false);
					}
				}}
			>
				Clear media cache
			</Button>
		</>
	);
}
