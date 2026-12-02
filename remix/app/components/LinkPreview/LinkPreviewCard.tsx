import React from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';

import { normalizePreviewUrl, parseMediaEmbed, previewUrlHost, type MediaEmbed } from '~/utils/linkPreview/mediaProviders';
import { sanitizeLinkPreviewMeta, type LinkPreviewMeta } from './linkPreviewMeta';
import { useLinkPreviewPreferences } from './linkPreviewPreferences';

// One read-only presentation for links everywhere rich text renders: posts,
// comments, Things, Builder rich-text fields and `tt-link-preview` elements.
//   - known media links (YouTube, Vimeo, …) → a click-to-play player: nothing
//     third-party loads until the viewer presses play;
//   - direct image/video/audio links → native media elements;
//   - everything else → a link card (image, title, description, site).
// The player URL is always rebuilt from the link (mediaProviders.ts); stored
// metadata only ever supplies text and https image URLs.

export const IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox';
export const IFRAME_ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write; web-share';

const cardShell = {
	background: 'var(--tt-surface, #fafafb)',
	border: '1px solid var(--tt-border-light, #f0f0f2)',
	borderRadius: 'var(--tt-radius-md, 12px)',
	overflow: 'hidden',
	minWidth: 0,
	maxWidth: '100%'
} as const;

const safeImage = (value: unknown): string | undefined => (typeof value === 'string' && /^https:\/\//i.test(value) ? value : undefined);

const Favicon = ({ src }: { src?: string }) => {
	const [failed, setFailed] = React.useState(false);
	if (!src || failed) return null;
	return <Box as="img" src={src} alt="" width="14px" height="14px" borderRadius="3px" flexShrink={0} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
};

const SiteLine = ({ meta, host, provider }: { meta: Partial<LinkPreviewMeta>; host: string; provider?: string }) => (
	<Flex alignItems="center" columnGap={1.5} minWidth={0}>
		<Favicon src={safeImage(meta.favicon)} />
		<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" noOfLines={1}>
			{[meta.siteName || provider || host, meta.author].filter(Boolean).join(' · ')}
		</Text>
	</Flex>
);

/** A link card: large image on top for wide images, a side thumbnail otherwise. */
export const LinkCard = ({ href, meta }: { href: string; meta: Partial<LinkPreviewMeta> }) => {
	const [imageFailed, setImageFailed] = React.useState(false);
	const image = imageFailed ? undefined : safeImage(meta.image);
	const wide = Boolean(image && meta.imageWidth && meta.imageHeight && meta.imageWidth / meta.imageHeight >= 1.4);
	const host = previewUrlHost(href);
	const text = (
		<Box flex="1" minWidth={0} paddingX={3.5} paddingY={3}>
			<SiteLine meta={meta} host={host} />
			<Text color="var(--tt-ink, #16161a)" fontSize="sm" fontWeight={750} lineHeight="1.35" marginTop={1} noOfLines={2}>
				{meta.title || host || href}
			</Text>
			{meta.description ? (
				<Text color="var(--tt-text, #5a5a66)" fontSize="xs" lineHeight="1.45" marginTop={1} noOfLines={wide ? 2 : 3}>
					{meta.description}
				</Text>
			) : null}
		</Box>
	);
	return (
		<Box
			as="a"
			href={href}
			target="_blank"
			rel="noopener noreferrer nofollow ugc"
			display="block"
			className="tt-link-preview"
			data-tt-link-preview="card"
			{...cardShell}
			_hover={{ textDecoration: 'none', borderColor: 'var(--tt-border, #ececef)' }}
		>
			{wide && image ? (
				<>
					<Box as="img" src={image} alt={meta.imageAlt || ''} display="block" width="100%" maxHeight="320px" objectFit="cover" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
					{text}
				</>
			) : (
				<Flex alignItems="stretch" minWidth={0}>
					{text}
					{image ? (
						<Box as="img" src={image} alt={meta.imageAlt || ''} width={{ base: '96px', sm: '128px' }} flexShrink={0} objectFit="cover" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
					) : null}
				</Flex>
			)}
		</Box>
	);
};

const PlayGlyph = () => (
	<Box as="svg" viewBox="0 0 24 24" width="22px" height="22px" aria-hidden fill="currentColor" marginLeft="2px">
		<path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5Z" />
	</Box>
);

const playerHeight = (media: MediaEmbed, measured: number | null) => measured ?? media.height;

// Instagram and X report their rendered height via postMessage. Accept only
// messages from the exact player window and origin, and clamp the value.
const readReportedHeight = (data: unknown): number | null => {
	let value: unknown = data;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return null;
		}
	}
	if (!value || typeof value !== 'object') return null;
	const record = value as Record<string, any>;
	const height =
		record.type === 'MEASURE'
			? record.details?.height
			: record['twttr.embed']?.method === 'twttr.private.resize'
			? record['twttr.embed']?.params?.[0]?.height
			: undefined;
	const number = typeof height === 'number' ? height : typeof height === 'string' ? Number.parseFloat(height) : Number.NaN;
	return Number.isFinite(number) ? Math.max(120, Math.min(4000, Math.round(number))) : null;
};

/** Click-to-play player for a known media link. */
export const MediaPlayer = ({ href, media, meta }: { href: string; media: MediaEmbed; meta: Partial<LinkPreviewMeta> }) => {
	const [playing, setPlaying] = React.useState(false);
	const [measured, setMeasured] = React.useState<number | null>(null);
	const [thumbFailed, setThumbFailed] = React.useState(false);
	const frame = React.useRef<HTMLIFrameElement | null>(null);
	const title = meta.title || `${media.providerName} ${media.kind === 'audio' ? 'audio' : media.kind === 'post' ? 'post' : 'video'}`;
	const thumbnail = thumbFailed ? undefined : safeImage(meta.image) ?? media.thumbnail;
	const vertical = !media.height && media.aspectRatio < 1;

	React.useEffect(() => {
		if (!playing || !media.resizes) return;
		const origin = new URL(media.embedUrl).origin;
		const onMessage = (event: MessageEvent) => {
			if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
			const height = readReportedHeight(event.data);
			if (height) setMeasured(height);
		};
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	}, [playing, media.embedUrl, media.resizes]);

	const openLink = (
		<Box as="a" href={href} target="_blank" rel="noopener noreferrer nofollow ugc" color="var(--tt-link, #2f8fd6)" fontSize="xs" fontWeight={700} flexShrink={0}>
			Open on {media.providerName} ↗
		</Box>
	);

	if (playing) {
		const height = playerHeight(media, measured);
		return (
			<Box className="tt-link-preview" data-tt-link-preview="player" data-provider={media.provider} maxWidth={vertical ? '340px' : '100%'} width="100%">
				<Box {...cardShell} background="#000" position="relative" style={height ? { height } : { aspectRatio: String(media.aspectRatio) }}>
					<Box
						as="iframe"
						ref={frame as any}
						src={media.embedUrl}
						title={title}
						allow={IFRAME_ALLOW}
						allowFullScreen
						sandbox={IFRAME_SANDBOX}
						referrerPolicy="strict-origin-when-cross-origin"
						position="absolute"
						inset={0}
						width="100%"
						height="100%"
						border={0}
						background={media.kind === 'video' ? '#000' : 'transparent'}
					/>
				</Box>
				<Flex alignItems="center" columnGap={2} justifyContent="space-between" marginTop={1.5} minWidth={0}>
					<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" noOfLines={1}>
						{title}
					</Text>
					{openLink}
				</Flex>
			</Box>
		);
	}

	// Audio and social posts: a compact card with a play/show control.
	if (media.kind !== 'video') {
		return (
			<Flex className="tt-link-preview" data-tt-link-preview="facade" data-provider={media.provider} alignItems="center" columnGap={3} padding={3} {...cardShell}>
				{thumbnail ? (
					<Box as="img" src={thumbnail} alt="" width="64px" height="64px" borderRadius="var(--tt-radius-sm, 9px)" objectFit="cover" flexShrink={0} loading="lazy" referrerPolicy="no-referrer" onError={() => setThumbFailed(true)} />
				) : null}
				<Box flex="1" minWidth={0}>
					<SiteLine meta={meta} host={previewUrlHost(href)} provider={media.providerName} />
					<Text color="var(--tt-ink, #16161a)" fontSize="sm" fontWeight={750} lineHeight="1.35" marginTop={0.5} noOfLines={2}>
						{meta.title || title}
					</Text>
					{meta.description ? (
						<Text color="var(--tt-text, #5a5a66)" fontSize="xs" lineHeight="1.45" marginTop={0.5} noOfLines={2}>
							{meta.description}
						</Text>
					) : null}
					<Flex alignItems="center" columnGap={3} marginTop={2} flexWrap="wrap" rowGap={1}>
						<Box
							as="button"
							type="button"
							onClick={() => setPlaying(true)}
							aria-label={`${media.kind === 'audio' ? 'Play' : 'Show'} ${meta.title || title} from ${media.providerName}`}
							background="var(--tt-ink, #16161a)"
							color="var(--tt-surface, #fff)"
							borderRadius="999px"
							fontSize="xs"
							fontWeight={700}
							paddingX={3}
							paddingY={1}
							_hover={{ opacity: 0.85 }}
						>
							{media.kind === 'audio' ? '▶ Play here' : 'Show post here'}
						</Box>
						{openLink}
					</Flex>
				</Box>
			</Flex>
		);
	}

	return (
		<Box className="tt-link-preview" data-tt-link-preview="facade" data-provider={media.provider} maxWidth={vertical ? '340px' : '100%'} width="100%">
			<Box
				as="button"
				type="button"
				onClick={() => setPlaying(true)}
				aria-label={`Play ${title} from ${media.providerName}`}
				display="block"
				position="relative"
				width="100%"
				padding={0}
				textAlign="left"
				cursor="pointer"
				{...cardShell}
				background="#101014"
				style={{ aspectRatio: String(vertical ? media.aspectRatio : 16 / 9) }}
				sx={{ '&:hover .tt-link-preview-play, &:focus-visible .tt-link-preview-play': { transform: 'translate(-50%, -50%) scale(1.08)' } }}
			>
				{thumbnail ? (
					<Box as="img" src={thumbnail} alt="" position="absolute" inset={0} width="100%" height="100%" objectFit="cover" loading="lazy" referrerPolicy="no-referrer" onError={() => setThumbFailed(true)} />
				) : null}
				<Box position="absolute" inset={0} background="linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,0.72) 100%)" />
				<Flex
					className="tt-link-preview-play"
					position="absolute"
					top="50%"
					left="50%"
					transform="translate(-50%, -50%)"
					transition="transform 120ms ease"
					alignItems="center"
					justifyContent="center"
					width="56px"
					height="56px"
					borderRadius="999px"
					background="rgba(0,0,0,0.62)"
					color="#fff"
					boxShadow="0 4px 18px rgba(0,0,0,0.35)"
					sx={{ '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}
				>
					<PlayGlyph />
				</Flex>
				<Box position="absolute" left={3} right={3} bottom={2.5} color="#fff">
					<Text fontSize="xs" fontWeight={700} opacity={0.85} noOfLines={1}>
						{[meta.siteName || media.providerName, meta.author].filter(Boolean).join(' · ')}
					</Text>
					<Text fontSize="sm" fontWeight={750} lineHeight="1.3" noOfLines={2}>
						{meta.title || title}
					</Text>
				</Box>
			</Box>
		</Box>
	);
};

/** Native player/viewer for a direct image, video or audio file link. */
const DirectMedia = ({ href, meta }: { href: string; meta: Partial<LinkPreviewMeta> }) => {
	if (!/^https:\/\//i.test(href)) return <LinkCard href={href} meta={meta} />;
	if (meta.kind === 'image')
		return (
			<Box as="a" href={href} target="_blank" rel="noopener noreferrer nofollow ugc" display="block" className="tt-link-preview" data-tt-link-preview="image">
				<Box as="img" src={href} alt={meta.imageAlt || meta.title || ''} maxWidth="100%" borderRadius="var(--tt-radius-md, 12px)" loading="lazy" referrerPolicy="no-referrer" />
			</Box>
		);
	return (
		<Box className="tt-link-preview" data-tt-link-preview={meta.kind} {...cardShell} background={meta.kind === 'video' ? '#000' : cardShell.background} padding={meta.kind === 'audio' ? 2 : 0}>
			{meta.kind === 'video' ? (
				<Box as="video" src={href} controls preload="metadata" playsInline display="block" width="100%" maxHeight="70vh" />
			) : (
				<Box as="audio" src={href} controls preload="metadata" width="100%" />
			)}
		</Box>
	);
};

export type LinkPreviewCardProps = {
	url: unknown;
	meta?: unknown;
};

/** The read-only preview for one link (null when the link is not http(s)). */
export const LinkPreviewCard = ({ url, meta: rawMeta }: LinkPreviewCardProps) => {
	const preferences = useLinkPreviewPreferences();
	const href = normalizePreviewUrl(url);
	const meta = React.useMemo(() => sanitizeLinkPreviewMeta(rawMeta), [rawMeta]);
	const parentHost = typeof window === 'undefined' ? undefined : window.location.hostname;
	const media = href ? parseMediaEmbed(href, { parentHost }) ?? parseMediaEmbed(meta.canonicalUrl, { parentHost }) : null;
	if (!href) return null;
	if (media && preferences.inlinePlayers) return <MediaPlayer href={href} media={media} meta={meta} />;
	if (!media && (meta.kind === 'image' || ((meta.kind === 'video' || meta.kind === 'audio') && meta.mediaType))) return <DirectMedia href={href} meta={meta} />;
	return <LinkCard href={href} meta={{ ...meta, siteName: meta.siteName || media?.providerName }} />;
};
