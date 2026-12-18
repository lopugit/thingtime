import React from 'react';

import { TransientBlockHost, type TransientBlockActions } from '~/components/Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '~/components/Builder/WebpageBlocksRenderer';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { getElectronBridge } from '~/utils/electronBridge';

import { localAIProxyBlocks } from './localAIProxyBlocks';
import { SettingsDocumentHost } from './SettingsDocumentHost';

type Row = { model: string; reasoningEffort: string; speedMode: string };
type Profile = { id: string | null; name: string; target: 'codex' | 'compatible'; endpoint: string | null;
	modelWaterfall: string[]; modelWaterfallSettings: { reasoningEffort: string | null; speedMode: string }[] };
type Snapshot = { base: string; revision: string | null; enabled: boolean; defaultProfile: Profile; profiles: Profile[]; retentionDays: number };
type Model = { id: string; display_name?: string; reasoning_efforts?: string[]; speed_modes?: string[] };
type Activity = { id: string; profile: string; operation: string; model: string; status: string; startedAt: number;
	startedRunningAt?: number; finishedAt?: number; usage?: Record<string, number>;
	attempts: { model: string; state: string; durationMs?: number; reasoningEffort?: string; speedMode?: string }[] };
type Editor = Omit<Profile, 'modelWaterfall' | 'modelWaterfallSettings'> & { index: number; rows: Row[] };

const blankRow = (): Row => ({ model: '', reasoningEffort: '', speedMode: 'normal' });
const controls = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';

function toDraft(profile: Profile, index: number): Editor {
	return { id: profile.id, name: profile.name, target: profile.target, endpoint: profile.endpoint, index,
		rows: profile.modelWaterfall.map((model, row) => ({
			model, reasoningEffort: profile.modelWaterfallSettings[row]?.reasoningEffort ?? '',
			speedMode: profile.modelWaterfallSettings[row]?.speedMode ?? 'normal'
		})) };
}

export function LocalAIProxySettings() {
	return <LocalAIProxyCapability enabled />;
}

export function LocalAIProxyCapability({ children, enabled }: { children?: React.ReactNode; enabled: boolean }) {
	const user = useCurrentUser();
	const dataPlane = useDataPlane();
	const bridge = getElectronBridge();
	const ownerId = user?.accountKind === 'user' && !user.temporary ? user.id : '';
	const scope = `${typeof window === 'undefined' ? '' : window.location.origin}:${dataPlane ?? ''}:${ownerId}`;
	return <ProxyScope key={scope} scope={scope} ownerId={ownerId} bridge={bridge?.platform === 'darwin' ? bridge.localAIProxy : undefined} enabled={enabled}>{children}</ProxyScope>;
}

function ProxyScope({ scope, ownerId, bridge, children, enabled }: {
	scope: string;
	ownerId: string;
	children?: React.ReactNode;
	enabled: boolean;
	bridge: NonNullable<ReturnType<typeof getElectronBridge>>['localAIProxy'];
}) {
	const [snapshot, setSnapshot] = React.useState<Snapshot | null>(null);
	const [profiles, setProfiles] = React.useState<Profile[]>([]);
	const [editor, setEditor] = React.useState<Editor | null>(null);
	const [models, setModels] = React.useState<Model[]>([]);
	const [retention, setRetention] = React.useState('7');
	const [filter, setFilter] = React.useState('');
	const [activityFilter, setActivityFilter] = React.useState('');
	const [period, setPeriod] = React.useState('all');
	const [usageSummary, setUsageSummary] = React.useState('');
	const [activity, setActivity] = React.useState<Activity[]>([]);
	const [page, setPage] = React.useState(0);
	const [more, setMore] = React.useState(false);
	const [dirty, setDirty] = React.useState(false);
	const [busy, setBusy] = React.useState(false);
	const [error, setError] = React.useState('');
	const [notice, setNotice] = React.useState('');
	const working = React.useRef(false);
	const compatible = React.useRef(false);

	const run = async (signal: AbortSignal, action: () => Promise<void>) => {
		if (!bridge || !ownerId || !enabled || signal.aborted || working.current) return;
		working.current = true;
		setBusy(true);
		setError('');
		setNotice('');
		try {
			if (!compatible.current) {
				const manifest = await bridge({ ownerId, operation: 'manifest', input: {} }) as { features?: Record<string, string> };
				signal.throwIfAborted();
				if (!/^1\.\d+\.\d+$/u.test(manifest.features?.['node.local-ai-proxy'] ?? ''))
					throw new Error('Update Thingtime Node to manage local AI endpoints.');
				compatible.current = true;
			}
			await action();
		} catch (cause) {
			if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Local AI endpoints are unavailable.');
		} finally {
			working.current = false;
			if (!signal.aborted) setBusy(false);
		}
	};

	const request = async <T,>(signal: AbortSignal, operation: string, input: Record<string, unknown> = {}) => {
		signal.throwIfAborted();
		const result = await bridge!({ ownerId, operation, input });
		signal.throwIfAborted();
		return result as T & { cancelled?: boolean };
	};

	const applySnapshot = (value: Snapshot) => {
		setSnapshot(value);
		setProfiles([value.defaultProfile, ...value.profiles]);
		setRetention(String(value.retentionDays));
		setEditor(null);
		setModels([]);
		setDirty(false);
	};

	const mutate = (signal: AbortSignal, operation: string, input: Record<string, unknown> = {}) => run(signal, async () => {
		if (!snapshot) return;
		const value = await request<Snapshot>(signal, operation, { revision: snapshot.revision, ...input });
		if (value.cancelled) return;
		if (operation === 'save' || operation === 'legacy') applySnapshot(value);
		else setSnapshot(value);
		setNotice(operation === 'save' ? 'Profiles saved.' : operation === 'legacy' ? 'Codex profiles imported.' : 'Local AI endpoint settings updated.');
	});

	const refreshActivity = (signal: AbortSignal, nextPage: number) => run(signal, async () => {
		const result = await request<{ entries: Activity[]; more: boolean; calls: number; meteredCalls: number; totalTokens: number }>(
			signal, 'activity', { page: nextPage, filter: activityFilter, period }
		);
		setActivity(result.entries);
		setPage(nextPage);
		setMore(result.more);
		setUsageSummary(`${result.calls} requests · ${result.meteredCalls ? `${result.totalTokens.toLocaleString()} tokens reported for ${result.meteredCalls} requests` : 'Token usage unavailable'}`);
	});

	const actions: TransientBlockActions = {
		load: ({ signal }) => run(signal, async () => {
			if (dirty || editor) {
				setError('Save or discard your current changes before reloading.');
				return;
			}
			applySnapshot(await request<Snapshot>(signal, 'status'));
		}),
		enable: ({ signal }) => mutate(signal, 'enable'),
		disable: ({ signal }) => mutate(signal, 'disable'),
		legacy: ({ signal }) => dirty || editor ? setError('Save or discard your changes before importing profiles.') : mutate(signal, 'legacy'),
		'rotate-key': ({ signal }) => mutate(signal, 'rotate-key'),
		key: ({ signal }) => run(signal, async () => {
			const result = await request<{ copied?: boolean }>(signal, 'key');
			if (result.copied) setNotice('API key copied.');
		}),
		filter: ({ value }) => setFilter(String(value ?? '')),
		retention: ({ value }) => { setRetention(String(value ?? '')); setDirty(true); },
		new: () => { setModels([]); setEditor({ id: '', name: '', target: 'codex', endpoint: null, index: profiles.length, rows: [blankRow()] }); },
		edit: ({ inputs }) => {
			const index = Number(inputs.index);
			if (profiles[index]) { setModels([]); setEditor(toDraft(profiles[index], index)); }
		},
		duplicate: ({ inputs }) => {
			const source = profiles[Number(inputs.index)];
			if (source) {
				setModels([]);
				setEditor({ ...toDraft(source, profiles.length), id: '', name: source.name + ' copy' });
			}
		},
		remove: ({ inputs }) => {
			const index = Number(inputs.index);
			if (index > 0 && profiles[index]) { setProfiles(profiles.filter((_, i) => i !== index)); setEditor(null); setDirty(true); }
		},
		'profile-field': ({ inputs, value }) => {
			if (!editor || typeof value !== 'string') return;
			if (inputs.field === 'name' || (inputs.field === 'id' && editor.index > 0)) {
				setEditor({ ...editor, [inputs.field]: value });
			} else if (inputs.field === 'endpoint') {
				setModels([]);
				setEditor({ ...editor, endpoint: value });
			} else if (inputs.field === 'target' && (value === 'codex' || value === 'compatible')) {
				setModels([]);
				setEditor({ ...editor, target: value, rows: [blankRow()] });
			}
		},
		discover: ({ signal }) => run(signal, async () => {
			if (!editor) return;
			const catalog = await request<Model[]>(signal, editor.target === 'codex' ? 'catalog' : 'discover', { endpoint: editor.endpoint });
			setModels(catalog);
			setNotice(catalog.length ? `${catalog.length} models found.` : 'The runtime returned an empty model list.');
		}),
		'model-field': ({ inputs, value }) => {
			if (!editor || typeof value !== 'string') return;
			const field = inputs.field;
			if (field !== 'model' && field !== 'reasoningEffort' && field !== 'speedMode') return;
			const index = Number(inputs.index);
			setEditor({ ...editor, rows: editor.rows.map((row, i) => i !== index ? row : field === 'model'
				? { ...blankRow(), model: value } : { ...row, [field]: value }) });
		},
		'add-model': () => { if (editor) setEditor({ ...editor, rows: [...editor.rows, blankRow()] }); },
		'remove-model': ({ inputs }) => {
			if (editor && editor.rows.length > 1) setEditor({ ...editor, rows: editor.rows.filter((_, i) => i !== Number(inputs.index)) });
		},
		move: ({ inputs }) => {
			if (!editor) return;
			const index = Number(inputs.index), target = index + Number(inputs.offset);
			if (![index, target].every(i => Number.isInteger(i) && i >= 0 && i < editor.rows.length)) return;
			const rows = [...editor.rows];
			[rows[index], rows[target]] = [rows[target], rows[index]];
			setEditor({ ...editor, rows });
		},
		cancel: () => { setEditor(null); setModels([]); setError(''); },
		apply: () => {
			if (!editor) return;
			const { index, id, name, target, endpoint, rows } = editor;
			if (!name.trim() || (index > 0 && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(id ?? '')) ||
				profiles.some((profile, i) => i !== index && id !== null && id === profile.id) || rows.some(row => !row.model.trim()) ||
				(target === 'compatible' && !endpoint?.trim())) {
				setError('Add a name, a unique endpoint ID for custom profiles, and a model in every row. Compatible profiles need a local API base URL.');
				return;
			}
			const updated = [...profiles];
			updated[index] = { id, name: name.trim(), target, endpoint, modelWaterfall: rows.map(row => row.model.trim()),
				modelWaterfallSettings: rows.map(row => ({ reasoningEffort: row.reasoningEffort || null, speedMode: row.speedMode })) };
			setProfiles(updated);
			setEditor(null);
			setModels([]);
			setDirty(true);
			setError('');
		},
		save: ({ signal }) => {
			if (editor) return setError('Apply or cancel the open profile editor first.');
			if (!/^\d+$/u.test(retention) || !Number.isSafeInteger(Number(retention))) return setError('Enter a whole number of retention days.');
			return mutate(signal, 'save', { defaultProfile: profiles[0], profiles: profiles.slice(1), retentionDays: Number(retention) });
		},
		discard: () => { if (snapshot) { applySnapshot(snapshot); setError(''); } },
		'activity-period': ({ value }) => setPeriod(String(value ?? 'all')),
		'clear-activity': ({ signal }) => run(signal, async () => {
			const result = await request<{ cleared?: boolean }>(signal, 'clear-activity');
			if (!result.cleared) return;
			setActivity([]);
			setPage(0);
			setMore(false);
			setUsageSummary('');
			setNotice('Saved local activity cleared.');
		}),
		'activity-filter': ({ value }) => { setActivityFilter(String(value ?? '')); },
		activity: ({ signal }) => refreshActivity(signal, 0),
		page: ({ signal, inputs }) => refreshActivity(signal, Math.max(0, page + Number(inputs.offset)))
	};

	const view = {
		supported: Boolean(bridge && ownerId), ready: Boolean(snapshot), enabled: snapshot?.enabled, busy, error, notice, dirty, filter,
		profiles: profiles.map((profile, index) => ({
			index, custom: index > 0, name: profile.name,
			url: snapshot ? `${snapshot.base}${profile.id ? '/profiles/' + profile.id : ''}/v1` : '',
			summary: profile.modelWaterfall.join(' → ')
		})).filter(item => (item.name + ' ' + item.summary + ' ' + item.url).toLowerCase().includes(filter.toLowerCase())),
		editing: !!editor, hasModels: models.length > 0,
		editor: editor && { ...editor, custom: editor.index > 0, compatible: editor.target === 'compatible',
			rows: editor.rows.map((row, index) => {
				const model = models.find(candidate => candidate.id === row.model);
				const efforts = [...new Set([...(model?.reasoning_efforts ?? controls), ...(row.reasoningEffort ? [row.reasoningEffort] : [])])];
				return { ...row, index, efforts: efforts.map(id => ({ id, label: id })),
					canUseFast: row.speedMode === 'fast' || !model?.speed_modes || model.speed_modes.includes('fast') };
			}) },
		models: models.map(model => ({ id: model.id, label: model.display_name || model.id })),
		retentionDays: retention, activityFilter, period, usageSummary, nextPage: more, previousPage: page > 0,
		activity: activity.map(entry => ({
			summary: [entry.profile, entry.model, entry.operation, entry.status].join(' · '),
			timing: [new Date(entry.startedAt).toLocaleString(),
				entry.startedRunningAt ? `Queue ${seconds(entry.startedRunningAt - entry.startedAt)}` : '',
				entry.finishedAt ? `Total ${seconds(entry.finishedAt - entry.startedAt)}` : ''].filter(Boolean).join(' · '),
			usage: entry.usage?.total_tokens != null ? `${entry.usage.total_tokens.toLocaleString()} tokens reported by runtime` : 'Token usage unavailable',
			attempts: entry.attempts.map(attempt => ({ summary: [attempt.model, attempt.reasoningEffort, attempt.speedMode, attempt.state,
				attempt.durationMs !== undefined ? seconds(attempt.durationMs) : ''].filter(Boolean).join(' · ') }))
		}))
	};

	if (children !== undefined) {
		return <TransientBlockHost scopeKey={scope} scope={{ proxy: view }} actions={actions} enabled={enabled}>
			{children}
		</TransientBlockHost>;
	}
	return <SettingsDocumentHost documentKey="local-ai-endpoints" defaultDocument={localAIProxyBlocks} scopeKey={scope} title="Local AI endpoints layout">
		{({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={scope} scope={{ proxy: view }} actions={actions} enabled={!editing}>
			<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
		</TransientBlockHost>}
	</SettingsDocumentHost>;
}
