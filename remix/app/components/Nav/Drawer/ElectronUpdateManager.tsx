import React from 'react';
import { Box } from '@chakra-ui/react';

import { useLopu } from '../../Lopu/useLopu';
import { QuietButton, QuietChip, QuietCopy, QuietRow, QuietSection } from '~/components/Quiet';
import { quietStyle, quietSx } from '~/theme/quiet';
import {
	getElectronBridge,
	type ThingtimeDesktopCachedBundle,
	type ThingtimeDesktopRelease,
	type ThingtimeDesktopReleaseCatalog,
	type ThingtimeDesktopSeparateApp
} from '~/utils/electronBridge';

const releaseSearchText = (release: ThingtimeDesktopRelease) =>
	[release.branch, release.commit, release.name, release.tag, release.version, release.pullRequestNumber ? `pr ${release.pullRequestNumber}` : '']
		.filter(Boolean)
		.join(' ')
		.toLocaleLowerCase();

const releaseLabel = (release: ThingtimeDesktopRelease | ThingtimeDesktopCachedBundle) => release.version || release.tag || release.name || 'Unknown Thingtime release';

const sourceHint = (source: { branch?: string | null; commit?: string | null; pullRequestNumber?: number | null }) =>
	[source.pullRequestNumber ? `PR #${source.pullRequestNumber}` : null, source.branch, source.commit?.slice(0, 12)].filter(Boolean).join(' · ');

const actions = { display: 'flex', 'flex-wrap': 'wrap', gap: '4px', 'justify-content': 'flex-end' } as const;

export const ElectronUpdateManager = () => {
	const lopu = useLopu();
	const bridge = getElectronBridge();
	const [catalog, setCatalog] = React.useState<ThingtimeDesktopReleaseCatalog | null>(null);
	const [separateApps, setSeparateApps] = React.useState<ThingtimeDesktopSeparateApp[] | null>(null);
	const [insideSeparateApp, setInsideSeparateApp] = React.useState<{ name: string; slug: string } | null>(null);
	const [filter, setFilter] = React.useState('');
	const [loading, setLoading] = React.useState(false);
	const [busyKey, setBusyKey] = React.useState<string | null>(null);

	const refreshSeparateApps = React.useCallback(async () => {
		const next = await getElectronBridge()?.listSeparateApps?.();
		if (next) setSeparateApps(next);
	}, []);

	const refresh = React.useCallback(async (quiet = false) => {
		const current = getElectronBridge();
		if (!current?.listUpdateCatalog) {
			if (!quiet) lopu({ title: 'Release browser unavailable', description: 'This Thingtime build predates the recovery updater.', status: 'info', duration: 6000 });
			return;
		}
		setLoading(true);
		try {
			const next = await current.listUpdateCatalog();
			setCatalog(next);
			await refreshSeparateApps().catch(() => undefined);
			if (!quiet) {
				lopu(next.catalogError
					? { title: 'Cached recovery is available', description: next.catalogError, status: 'info', duration: 6000 }
					: { title: 'Release catalog refreshed', description: `${next.releases.length} GitHub releases available.`, status: 'success', duration: 4000 });
			}
		} catch (error) {
			lopu({ title: 'Could not fetch GitHub releases', description: error instanceof Error ? error.message : 'Thingtime could not reach the release catalog.', status: 'error', duration: 7000 });
		} finally {
			setLoading(false);
		}
	}, [lopu, refreshSeparateApps]);

	React.useEffect(() => {
		void refresh(true);
		void getElectronBridge()?.getInfo?.().then((info) => setInsideSeparateApp(info.separateApp || null)).catch(() => undefined);
	}, [refresh]);

	const runAction = React.useCallback(async (key: string, action: () => Promise<void>) => {
		setBusyKey(key);
		try {
			await action();
		} catch (error) {
			lopu({ title: 'Thingtime update action failed', description: error instanceof Error ? error.message : 'The update action could not be completed.', status: 'error', duration: 8000 });
		} finally {
			setBusyKey(null);
		}
	}, [lopu]);

	const cacheRelease = React.useCallback((release: ThingtimeDesktopRelease) => {
		void runAction(`cache:${release.id}`, async () => {
			const result = await getElectronBridge()?.cacheReleaseBundle?.({ releaseId: release.id });
			if (!result) throw new Error('This Thingtime build cannot cache releases.');
			setCatalog(result.catalog);
			lopu({ title: 'Verified recovery bundle cached', description: `${releaseLabel(release)} is ready to launch or install.`, status: 'success', duration: 6000 });
		});
	}, [lopu, runAction]);

	const installBundle = React.useCallback((bundle: ThingtimeDesktopCachedBundle) => {
		void runAction(`install:${bundle.key}`, async () => {
			const result = await getElectronBridge()?.installCachedRelease?.({ key: bundle.key });
			if (!result) throw new Error('This Thingtime build cannot install cached releases.');
			lopu({ title: 'Switching Thingtime version', description: result.message, status: 'info', duration: 7000 });
		});
	}, [lopu, runAction]);

	const installSeparate = React.useCallback((bundle: ThingtimeDesktopCachedBundle) => {
		void runAction(`separate:${bundle.key}`, async () => {
			const result = await getElectronBridge()?.installSeparateApp?.({ key: bundle.key });
			if (!result) throw new Error('This Thingtime build cannot install separate apps.');
			setSeparateApps(result.separateApps);
			lopu({ title: 'Separate app installed', description: result.message, status: 'success', duration: 7000 });
		});
	}, [lopu, runAction]);

	const launchBundle = React.useCallback((bundle: ThingtimeDesktopCachedBundle) => {
		void runAction(`launch:${bundle.key}`, async () => {
			const result = await getElectronBridge()?.launchCachedRelease?.({ key: bundle.key });
			if (!result) throw new Error('This Thingtime build cannot launch cached releases.');
			lopu({ title: 'Launching recovery bundle', description: result.message, status: 'info', duration: 7000 });
		});
	}, [lopu, runAction]);

	const removeBundle = React.useCallback((bundle: ThingtimeDesktopCachedBundle) => {
		void runAction(`remove:${bundle.key}`, async () => {
			const next = await getElectronBridge()?.removeCachedRelease?.({ key: bundle.key });
			if (!next) throw new Error('This Thingtime build cannot remove cached releases.');
			setCatalog(next);
		});
	}, [runAction]);

	const launchSeparate = React.useCallback((entry: ThingtimeDesktopSeparateApp) => {
		void runAction(`separate-launch:${entry.slug}`, async () => {
			const next = await getElectronBridge()?.launchSeparateApp?.({ slug: entry.slug });
			if (!next) throw new Error('This Thingtime build cannot launch separate apps.');
			setSeparateApps(next);
		});
	}, [runAction]);

	const removeSeparate = React.useCallback((entry: ThingtimeDesktopSeparateApp) => {
		void runAction(`separate-remove:${entry.slug}`, async () => {
			const result = await getElectronBridge()?.removeSeparateApp?.({ slug: entry.slug });
			if (!result) throw new Error('This Thingtime build cannot remove separate apps.');
			setSeparateApps(result.separateApps);
			if (!result.cancelled) lopu({ title: 'Separate app removed', description: `${entry.name} and its data were removed.`, status: 'success', duration: 5000 });
		});
	}, [lopu, runAction]);

	const revealCache = React.useCallback(() => {
		void runAction('reveal-cache', async () => {
			const result = await getElectronBridge()?.revealUpdateCache?.();
			if (!result) throw new Error('This Thingtime build cannot reveal its recovery cache.');
		});
	}, [runAction]);

	const canSeparate = Boolean(bridge?.installSeparateApp);
	const normalizedFilter = filter.trim().toLocaleLowerCase();
	const releases = (catalog?.releases || []).filter((release) => !normalizedFilter || releaseSearchText(release).includes(normalizedFilter));

	const bundleActions = (bundle: ThingtimeDesktopCachedBundle) => {
		const fromMain = bundle.isMainRelease === true;
		// Inside a separate app, Install updates that app only, so any bundle that supports separate apps may go there.
		const canInstall = insideSeparateApp ? bundle.separateAppSupported === true : fromMain;
		return (
			<div style={actions}>
				<QuietButton weight="buttonPlain" onClick={() => launchBundle(bundle)} disabled={busyKey !== null}>
					{busyKey === `launch:${bundle.key}` ? 'Launching…' : 'Launch'}
				</QuietButton>
				{canInstall && (
					<QuietButton weight="buttonQuiet" onClick={() => installBundle(bundle)} disabled={busyKey !== null}>
						{busyKey === `install:${bundle.key}` ? 'Installing…' : insideSeparateApp ? 'Install here' : 'Install'}
					</QuietButton>
				)}
				{!insideSeparateApp && !fromMain && canSeparate && bundle.separateAppSupported && (
					<QuietButton weight="buttonQuiet" onClick={() => installSeparate(bundle)} disabled={busyKey !== null}>
						{busyKey === `separate:${bundle.key}` ? 'Installing…' : 'Install as separate app'}
					</QuietButton>
				)}
				<QuietButton weight="buttonPlainDanger" onClick={() => removeBundle(bundle)} disabled={busyKey !== null}>
					Remove
				</QuietButton>
			</div>
		);
	};

	const bundleHint = (bundle: ThingtimeDesktopCachedBundle) => {
		const source = sourceHint(bundle);
		if (bundle.isMainRelease) return [source, 'main release'].filter(Boolean).join(' · ');
		const note = bundle.separateAppSupported
			? 'Not from main, so it never replaces the stable app. Install it as a separate app to run it beside the stable app.'
			: 'Not from main, and built before separate apps, so it can only be launched.';
		return [source, note].filter(Boolean).join(' · ');
	};

	return (
		<Box display="grid" gap="24px" minWidth={0} paddingTop={2}>
			<QuietSection>
				<QuietRow first>
					<QuietCopy
						title="Thingtime versions & recovery"
						hint={
							insideSeparateApp
								? `This is ${insideSeparateApp.name}, a separate app with its own data. Installing here updates only this app; the stable Thingtime.app is never touched.`
								: 'Cache verified signed bundles from GitHub. Only main releases can replace this app; other builds install as separate apps beside it.'
						}
					/>
					<div style={actions}>
						<QuietButton weight="buttonQuiet" onClick={() => void refresh()} disabled={loading}>
							{loading ? 'Refreshing…' : 'Refresh releases'}
						</QuietButton>
						<QuietButton weight="buttonPlain" onClick={revealCache} disabled={busyKey !== null}>
							Reveal cache
						</QuietButton>
					</div>
				</QuietRow>
				{catalog && (
					<p style={quietStyle('rowHint')}>
						Current: {catalog.currentVersion || 'unknown'} · {catalog.releases.length} release{catalog.releases.length === 1 ? '' : 's'} · {catalog.cachedBundles.length} verified bundle{catalog.cachedBundles.length === 1 ? '' : 's'} cached
					</p>
				)}
				{catalog?.truncated && (
					<p style={quietStyle('rowHint')}>
						Release pagination stopped safely because GitHub returned a looping next-page link. Refresh before relying on this catalog.
					</p>
				)}
				{catalog?.catalogError && <p style={quietStyle('rowHint')}>{catalog.catalogError}</p>}
			</QuietSection>

			{separateApps && separateApps.length > 0 && (
				<QuietSection label="Separate apps">
					{separateApps.map((entry, index) => (
						<QuietRow key={entry.slug} first={index === 0}>
							<QuietCopy
								title={entry.name}
								hint={[sourceHint(entry.source || {}) || entry.source?.releaseVersion, `port ${entry.ports.rendererPort}`, entry.appExists ? null : 'app missing'].filter(Boolean).join(' · ')}
							/>
							<div style={actions}>
								{entry.running && <QuietChip>Running</QuietChip>}
								<QuietButton weight="buttonQuiet" onClick={() => launchSeparate(entry)} disabled={busyKey !== null || !entry.appExists || insideSeparateApp?.slug === entry.slug}>
									Open
								</QuietButton>
								<QuietButton weight="buttonPlainDanger" onClick={() => removeSeparate(entry)} disabled={busyKey !== null || entry.running}>
									Remove
								</QuietButton>
							</div>
						</QuietRow>
					))}
				</QuietSection>
			)}

			{catalog?.cachedBundles.length ? (
				<QuietSection label="Cached bundles">
					{catalog.cachedBundles.map((bundle, index) => (
						<QuietRow key={bundle.key} first={index === 0}>
							<QuietCopy title={releaseLabel(bundle)} hint={bundleHint(bundle)} />
							{bundleActions(bundle)}
						</QuietRow>
					))}
				</QuietSection>
			) : null}

			<QuietSection label="GitHub releases">
				<Box
					as="input"
					type="search"
					value={filter}
					onChange={(event: React.ChangeEvent<HTMLInputElement>) => setFilter(event.target.value)}
					placeholder="Search version, PR, branch, or commit"
					aria-label="Search Thingtime releases"
					sx={quietSx('field')}
				/>
				<Box maxHeight="360px" overflowY="auto" minWidth={0}>
					{releases.map((release, index) => (
						<QuietRow key={release.id} first={index === 0}>
							<QuietCopy
								title={`${releaseLabel(release)}${release.isCurrent ? ' · current' : ''}`}
								hint={[sourceHint(release), release.isMainRelease ? 'main' : 'not from main', release.publishedAt ? new Date(release.publishedAt).toLocaleDateString() : null].filter(Boolean).join(' · ')}
							/>
							{release.asset ? (
								<QuietButton weight="buttonQuiet" onClick={() => cacheRelease(release)} disabled={busyKey !== null}>
									{busyKey === `cache:${release.id}` ? 'Caching…' : 'Cache'}
								</QuietButton>
							) : (
								<span style={quietStyle('rowHint')}>No signed macOS ZIP</span>
							)}
						</QuietRow>
					))}
					{catalog && releases.length === 0 && <p style={quietStyle('rowHint')}>No releases match that filter.</p>}
				</Box>
			</QuietSection>
		</Box>
	);
};
