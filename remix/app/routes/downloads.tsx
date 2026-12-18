import React from 'react';
import { Box, Spinner } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router';

import { PageHeader, PageShell } from '~/components/Layout/PageShell';
import { QuietChip, QuietDisclosure, QuietRow, QuietSection } from '~/components/Quiet';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { quietStyle, quietSx } from '~/theme/quiet';
import type { DownloadAsset, DownloadPlatformId, DownloadProduct, DownloadsCatalog, DownloadVersion } from '~/api/utils/downloads/releases';

// thingtime.com/downloads: every installable Thingtime app, grouped by
// platform, with every published version. The catalog comes from
// GET /api/v1/downloads at runtime, so new releases appear without a deploy.

const CACHE_KEY = 'tt-downloads';
const COMMIT_BASE = 'https://github.com/lopugit/thingtime/commit/';

type Visitor = DownloadPlatformId | null;

export const detectPlatform = (userAgent: string, platform = '', maxTouchPoints = 0): Visitor => {
	const text = `${platform} ${userAgent}`;
	if (/iPhone|iPad|iPod/i.test(text)) return 'ios';
	// iPadOS asks for desktop sites and reports a Mac; a touch screen gives it away.
	if (/Mac/i.test(text)) return maxTouchPoints > 1 ? 'ios' : 'macos';
	if (/Android/i.test(text)) return 'android';
	if (/Win/i.test(text)) return 'windows';
	if (/Linux|X11|CrOS/i.test(text)) return 'linux';
	return null;
};

const visitorPlatform = (): Visitor => {
	if (typeof navigator === 'undefined') return null;
	const hinted = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
	return detectPlatform(navigator.userAgent, hinted || navigator.platform || '', navigator.maxTouchPoints || 0);
};

const formatSize = (bytes: number) =>
	bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const assetLabel = (asset: DownloadAsset) => (asset.kind === 'dmg' ? 'Disk image (.dmg)' : asset.kind === 'zip' ? 'Zip (.zip)' : `.${asset.kind}`);

const describe = (version: DownloadVersion, asset: DownloadAsset) =>
	[formatDate(version.publishedAt), formatSize(asset.size), asset.architecture].filter(Boolean).join(' · ');

const LinkButton = (props: { href: string; weight: 'buttonPrimary' | 'buttonQuiet' | 'buttonPlain'; children: React.ReactNode; internal?: boolean }) =>
	props.internal ? (
		<Box as={RouterLink} to={props.href} sx={quietSx(props.weight, { 'text-decoration': 'none' })}>
			{props.children}
		</Box>
	) : (
		<Box as="a" href={props.href} rel="noopener" sx={quietSx(props.weight, { 'text-decoration': 'none' })}>
			{props.children}
		</Box>
	);

const VersionRow = (props: { version: DownloadVersion; first: boolean }) => {
	const { version } = props;
	return (
		<QuietRow first={props.first} css={{ 'flex-wrap': 'wrap', 'align-items': 'flex-start' }}>
			<span style={quietStyle('rowCopy', { flex: '1 1 220px' })}>
				<span style={quietStyle('rowTitle', { 'font-size': '14px' })}>{version.version}</span>
				<span style={quietStyle('rowHint')}>
					{describe(version, version.assets[0])}
					{version.commit && (
						<>
							{' · built from '}
							<a href={`${COMMIT_BASE}${version.commit}`} rel="noopener" style={{ color: 'var(--tt-link, inherit)', fontFamily: 'var(--tt-font-mono, ui-monospace, monospace)' }}>
								{version.commit.slice(0, 7)}
							</a>
						</>
					)}
				</span>
			</span>
			<span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
				{version.assets.map((asset) => (
					<LinkButton key={asset.url} href={asset.url} weight="buttonPlain">
						{asset.kind === 'dmg' ? '.dmg' : `.${asset.kind}`}
					</LinkButton>
				))}
			</span>
		</QuietRow>
	);
};

const ProductBlock = (props: { product: DownloadProduct; first: boolean }) => {
	const { product } = props;
	const latest = product.versions[0];
	const primary = latest?.assets[0];
	return (
		<div style={quietStyle('section', !props.first && 'rowDivider', { gap: '8px', 'padding-top': props.first ? '4px' : '16px' })} data-testid={`download-${product.id}`}>
			<h3 style={quietStyle('rowTitle', { 'font-size': '17px', 'font-weight': '600' })}>{product.name}</h3>
			<p style={quietStyle('rowHint', { 'font-size': '14px', 'line-height': '20px' })}>{product.summary}</p>
			{product.status === 'available' && latest && primary && (
				<>
					<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', marginTop: '4px' }}>
						{/* One primary button per section: the first app gets it. */}
						<LinkButton href={primary.url} weight={props.first ? 'buttonPrimary' : 'buttonQuiet'}>
							{primary.kind === 'dmg' ? 'Download for Mac' : 'Download'}
						</LinkButton>
						{latest.assets.slice(1).map((asset) => (
							<LinkButton key={asset.url} href={asset.url} weight="buttonQuiet">
								{assetLabel(asset)}
							</LinkButton>
						))}
					</div>
					<p style={quietStyle('rowHint')}>
						Version {latest.version} · {describe(latest, primary)}
					</p>
					{product.requirements && <p style={quietStyle('rowHint')}>{product.requirements}</p>}
					{product.install.length > 0 && (
						<QuietDisclosure first title="How to install">
							<ol style={{ margin: 0, paddingInlineStart: '20px', display: 'grid', gap: '6px', fontSize: '14px', lineHeight: '20px', color: 'var(--tt-ink)' }}>
								{product.install.map((step) => (
									<li key={step}>{step}</li>
								))}
							</ol>
						</QuietDisclosure>
					)}
					<QuietDisclosure title={`All versions (${product.versions.length})`}>
						<div style={{ display: 'grid' }} data-testid={`versions-${product.id}`}>
							{product.versions.map((version, index) => (
								<VersionRow key={version.tag} version={version} first={index === 0} />
							))}
						</div>
					</QuietDisclosure>
				</>
			)}
			{product.status === 'link' && product.link && (
				<div style={{ marginTop: '4px' }}>
					<LinkButton href={product.link.url} weight="buttonQuiet" internal={product.link.url.startsWith('/')}>
						{product.link.label}
					</LinkButton>
				</div>
			)}
			{product.status === 'unavailable' && (
				<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
					<QuietChip>Not available yet</QuietChip>
					<span style={quietStyle('rowHint')}>{product.unavailableReason?.replace(/^Not available yet\.\s*/, '')}</span>
				</div>
			)}
		</div>
	);
};

const platformHint = (products: DownloadProduct[], mine: boolean) => {
	const ready = products.filter((product) => product.status !== 'unavailable').length;
	const status = ready ? `${ready} of ${products.length} ready` : 'Not available yet';
	return mine ? `Your device · ${status}` : status;
};

export const DownloadsPage = () => {
	const [catalog, setCatalog] = React.useState<DownloadsCatalog | null>(() => readLocalCache<DownloadsCatalog>(CACHE_KEY));
	const [loading, setLoading] = React.useState(true);
	const [error, setError] = React.useState<string | null>(null);
	const [visitor] = React.useState<Visitor>(visitorPlatform);

	const load = React.useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			const response = await fetch('/api/v1/downloads', { headers: { Accept: 'application/json' } });
			const body = await response.json().catch(() => null);
			if (!response.ok || !body?.ok) throw new Error(body?.error || 'The release list is temporarily unavailable.');
			setCatalog(body);
			writeLocalCache(CACHE_KEY, body);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'The release list is temporarily unavailable.');
		} finally {
			setLoading(false);
		}
	}, []);

	React.useEffect(() => {
		void load();
	}, [load]);

	const platforms = catalog ? [...catalog.platforms].sort((a, b) => Number(b.id === visitor) - Number(a.id === visitor)) : [];

	return (
		<PageShell width={860}>
			<PageHeader
				eyebrow="Downloads"
				title="Get Thingtime"
				subtitle="Every Thingtime app, for every platform. Thingtime also works in any web browser with nothing to install."
				after={
					loading ? (
						<span role="status" aria-live="polite" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--tt-text)' }}>
							<Spinner size="xs" speed="0.8s" />
							<span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Checking for the latest releases</span>
						</span>
					) : null
				}
			/>
			{error && (
				<div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: '14px', color: 'var(--tt-danger)' }}>
					<span>{catalog ? `Showing the last list this device saw. ${error}` : error}</span>
					<Box as="button" type="button" onClick={() => void load()} sx={quietSx('buttonQuiet')}>
						Try again
					</Box>
				</div>
			)}
			<Box minHeight={catalog ? undefined : '60vh'} aria-busy={loading && !catalog}>
				{catalog && (
					<div style={{ display: 'grid', gap: '8px' }}>
						{platforms.map((platform, index) => {
							const products = catalog.products.filter((product) => product.platform === platform.id);
							const mine = platform.id === visitor;
							return (
								<section key={platform.id} id={platform.id} aria-label={platform.label} data-testid={`platform-${platform.id}`}>
									<QuietDisclosure
										first={index === 0}
										title={platform.label}
										hint={platformHint(products, mine)}
										defaultOpen={
											mine ||
											(!visitor && platform.id === 'macos') ||
											// Nothing to install here yet: open the web app section instead.
											(platform.id === 'browser' && !catalog.products.some((product) => product.platform === visitor && product.status !== 'unavailable'))
										}
									>
										{products.map((product, productIndex) => (
											<ProductBlock key={product.id} product={product} first={productIndex === 0} />
										))}
									</QuietDisclosure>
								</section>
							);
						})}
					</div>
				)}
			</Box>
			{catalog && (
				<QuietSection label="Need help?">
					<p style={quietStyle('rowHint', { 'font-size': '14px', 'line-height': '20px' })}>
						On a Mac, Thingtime Recovery is the easiest way in: it installs Thingtime Desktop for you and can put back an earlier version.
						The Mac apps need macOS 14 or later and a Mac with Apple silicon; Intel Macs are not supported yet. Every download comes from
						Thingtime&apos;s public GitHub releases, and each version lists the commit it was built from.{' '}
						<RouterLink to="/support" style={{ color: 'var(--tt-link, inherit)' }}>
							Get support
						</RouterLink>
					</p>
				</QuietSection>
			)}
		</PageShell>
	);
};

export default DownloadsPage;

// Optional shared preview copy. Route discovery works without this override.
export const socialPreview = {
	title: 'Download Thingtime',
	description: 'Thingtime for Mac and every other platform: Thingtime Desktop, Recovery, Commander and Widgets, with every version.',
	pageTitle: 'Downloads'
} as const;
