import React from 'react';

import { TransientBlockHost, type TransientBlockActions } from '~/components/Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '~/components/Builder/WebpageBlocksRenderer';
import { drawerLayoutBlocks } from '~/components/Nav/Drawer/drawerLayoutBlocks';
import type { DrawerLayoutConfig } from '~/components/Nav/Drawer/drawerLayoutConfig';
import { useDrawerLayoutSync } from '~/components/Nav/Drawer/DrawerLayoutSyncHost';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { SettingsDocumentHost } from './SettingsDocumentHost';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const layoutSummary = (config: DrawerLayoutConfig) => {
	const { settings } = config;
	const parts = [
		plural(Object.keys(settings.ordering).length, 'reordered menu'),
		plural(settings.customItems.length, 'custom item'),
		`opens ${settings.direction}`,
		`${settings.width}px wide`
	];
	return parts.join(' · ');
};

const relativeTime = (at: number | null) => {
	if (!at) return '';
	const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
	if (seconds < 45) return 'just now';
	const minutes = Math.round(seconds / 60);
	return minutes < 60 ? `${plural(minutes, 'minute')} ago` : new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

/** Settings → Drawer layouts: switch, save, rename and delete synced layouts. */
export function DrawerLayoutSettings({ open = true }: { open?: boolean }) {
	const user = useCurrentUser();
	const dataPlane = useDataPlane();
	const layouts = useDrawerLayoutSync();
	const scopeKey = `${typeof window === 'undefined' ? '' : window.location.origin}:${user?.id || 'anonymous'}:${dataPlane || 'unavailable'}`;
	const [renamingId, setRenamingId] = React.useState<string | null>(null);
	const [confirmingId, setConfirmingId] = React.useState<string | null>(null);
	const [working, setWorking] = React.useState(false);
	const [actionError, setActionError] = React.useState('');
	const [generation, setGeneration] = React.useState(0);
	const blocks = React.useMemo(() => drawerLayoutBlocks(), []);

	// Opening the section lists the account's layouts and re-reads the one
	// this device follows — both user-initiated, never on a timer.
	const sync = layouts?.sync;
	React.useEffect(() => {
		if (!open || !sync) return;
		void sync.list().catch(() => {});
		void sync.pull().catch(() => {});
	}, [open, sync]);

	const state = layouts?.state;
	const run = React.useCallback(
		async (work: () => Promise<unknown>, after?: () => void) => {
			if (working) return;
			setWorking(true);
			setActionError('');
			try {
				await work();
				after?.();
			} catch (error) {
				setActionError(error instanceof Error ? error.message : 'That did not work. Please try again.');
			} finally {
				setWorking(false);
			}
		},
		[working]
	);

	const actions: TransientBlockActions = {
		'layouts.sync': () => run(async () => {
			await sync?.pull();
			await sync?.list();
		}),
		'layouts.use': ({ inputs }) => run(async () => sync?.switchTo(String(inputs.id))),
		'layouts.rename': ({ inputs }) => {
			setConfirmingId(null);
			setRenamingId(String(inputs.id));
			setGeneration((value) => value + 1);
		},
		'layouts.rename-cancel': () => setRenamingId(null),
		'layouts.rename-save': (invocation) =>
			run(
				async () => sync?.rename(String(invocation.inputs.id), String(invocation.readField('drawer-layout-rename') ?? '')),
				() => setRenamingId(null)
			),
		'layouts.delete': ({ inputs }) => {
			setRenamingId(null);
			setConfirmingId(String(inputs.id));
		},
		'layouts.delete-cancel': () => setConfirmingId(null),
		'layouts.delete-confirm': ({ inputs }) => run(async () => sync?.remove(String(inputs.id)), () => setConfirmingId(null)),
		'layouts.save-new': (invocation) =>
			run(
				async () => {
					const typed = String(invocation.readField('drawer-layout-new-name') ?? '').trim();
					const count = (state?.configs?.length ?? 0) + 1;
					await sync?.saveAsNew(typed || `Layout ${count}`);
				},
				() => setGeneration((value) => value + 1)
			)
	};

	const configs = state?.configs ?? [];
	const activeId = state?.activeId ?? null;
	const ordered = [...configs].sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : a.name.localeCompare(b.name)));
	const status = !state
		? ''
		: state.status === 'syncing'
			? 'Syncing…'
			: state.status === 'error'
				? 'Not synced — your drawer keeps working on this device.'
				: state.activeName
					? `This device uses “${state.activeName}”${state.lastSyncedAt ? ` · synced ${relativeTime(state.lastSyncedAt)}` : ''}`
					: 'Getting your layout ready…';

	const scope = {
		layouts: {
			guest: !layouts,
			signedIn: !!layouts,
			busy: working || state?.status === 'syncing',
			status,
			error: actionError || (state?.status === 'error' ? state.error || '' : ''),
			loading: !!layouts && state?.configs === null,
			items: ordered.map((config) => {
				const renaming = config.id === renamingId;
				const confirming = config.id === confirmingId;
				return {
					id: config.id,
					name: config.name,
					summary: layoutSummary(config),
					active: config.id === activeId,
					inactive: config.id !== activeId,
					renaming,
					confirming,
					idle: !renaming && !confirming
				};
			})
		}
	};

	return (
		<SettingsDocumentHost documentKey="drawer-layouts" title="Drawer layouts" showLayoutControls defaultDocument={blocks} scopeKey={scopeKey} persistence={user?.id && !user.temporary && dataPlane ? 'account' : 'device'} layoutEditingDisabled={working}>
			{({ blocks: authored, chrome, editing }) => (
				<TransientBlockHost key={generation} scopeKey={scopeKey} enabled={!editing} scope={scope} actions={actions}>
					<WebpageBlocksRenderer blocks={authored} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
				</TransientBlockHost>
			)}
		</SettingsDocumentHost>
	);
}
