import { attachmentFrame, attachmentPresentationProps } from '~/schemas/attachmentPresentation';
import { PdfViewer } from './PdfDocument';
import { isPdfAttachment } from './pdfPresentation';
import { ProgressiveImage } from './ProgressiveImage';
import { VideoPreview } from './VideoPreview';
import { LivePhoto } from './LivePhoto';
import { presentVisualMedia, type PresentedMedia } from './livePhotoPresentation';
import React from 'react';
import { Box, Button, Flex, Grid, Image, Text } from '@chakra-ui/react';
import { Download, File as FileIcon } from 'lucide-react';

import {
	archiveDownloadLabel,
	attachmentContentUrl,
	attachmentDisplayName,
	attachmentMediaSrc,
	attachmentTypeLabel,
	downloadableAttachments,
	formatAttachmentBytes,
	normalizePublicAttachment
} from './attachmentUiCore';
import { useAttachmentArchive } from './useAttachmentArchive';
import type { ArchiveNoun } from './attachmentArchiveActions';
import { MediaLightbox, type GalleryDownloadAll } from './MediaLightbox';
import { galleryDeeplinkPosition, gallerySharePath, withGalleryDeeplink } from './mediaGalleryCore';
import { AudioAttachmentPlayer } from './AudioAttachmentPlayer';
import type { PublicAttachment } from './attachmentTypes';
import type { MediaLayoutSpan, PostMediaLayout } from '~/schemas/registry';

const MUTED = 'var(--tt-muted, #9a9aa6)';
const DANGER = 'var(--tt-danger, #e5484d)';

// Server-tagged NSFW media stays fetchable but renders unrecognizable until
// the viewer opts in: heavy blur + slight transparency under a light red wash,
// a red border, and a centered NSFW badge with a "Show Anyway" reveal. The
// tag comes from the protected moderation stamp — nothing client-side can
// clear it except this per-render reveal click.
const NsfwShield = ({
	name,
	compact,
	onReveal,
	children
}: {
	name: string;
	compact?: boolean;
	onReveal: () => void;
	children: React.ReactNode;
}) => (
	<Box
		position="relative"
		overflow="hidden"
		borderRadius="var(--tt-radius-md, 12px)"
		border={`2px solid ${DANGER}`}
		role="group"
		aria-label={`${name || 'Attachment'} is hidden as NSFW`}
	>
		{/* scale hides the blur's transparent edge bleed inside the crop */}
		<Box filter="blur(64px)" opacity={0.92} transform="scale(1.15)" pointerEvents="none" aria-hidden>
			{children}
		</Box>
		<Flex
			position="absolute"
			inset={0}
			background="rgba(229, 72, 77, 0.22)"
			flexDirection="column"
			alignItems="center"
			justifyContent="center"
			rowGap={compact ? 1.5 : 2.5}
			padding={2}
		>
			<Text
				fontFamily="mono"
				fontSize={compact ? '10px' : '11px'}
				fontWeight={700}
				letterSpacing="0.14em"
				textTransform="uppercase"
				color="#ffffff"
				background={DANGER}
				paddingX={2.5}
				paddingY={1}
				borderRadius="999px"
			>
				NSFW
			</Text>
			<Button
				size={compact ? 'xs' : 'sm'}
				borderRadius="999px"
				background="rgba(255, 255, 255, 0.92)"
				color="var(--tt-ink, #16161a)"
				_hover={{ background: '#ffffff' }}
				onClick={(event) => {
					event.preventDefault();
					event.stopPropagation();
					onReveal();
				}}
			>
				Show Anyway
			</Button>
		</Flex>
	</Box>
);

// Server-tagged NSFW media stays fetchable but renders unrecognizable until
// the viewer opts in: heavy blur + slight transparency under a light red wash,
// a red border, and a centered NSFW badge with a "Show Anyway" reveal. The
// tag comes from the protected moderation stamp — nothing client-side can
// clear it except this per-render reveal click.
const NsfwShield = ({
	name,
	compact,
	fill,
	onReveal,
	children
}: {
	name: string;
	compact?: boolean;
	// fill: the parent tile already owns the box (the aspect-ratio rows/grid
	// layouts absolutely position their image), so the shield and its blurred
	// child stretch to that box instead of flowing at the child's natural height.
	fill?: boolean;
	onReveal: () => void;
	children: React.ReactNode;
}) => (
	<Box
		position={fill ? 'absolute' : 'relative'}
		inset={fill ? 0 : undefined}
		overflow="hidden"
		borderRadius="var(--tt-radius-md, 12px)"
		border={`2px solid ${DANGER}`}
		role="group"
		aria-label={`${name || 'Attachment'} is hidden as NSFW`}
	>
		{/* scale hides the blur's transparent edge bleed inside the crop */}
		<Box
			filter="blur(64px)"
			opacity={0.92}
			transform="scale(1.15)"
			pointerEvents="none"
			aria-hidden
			position={fill ? 'absolute' : undefined}
			inset={fill ? 0 : undefined}
		>
			{children}
		</Box>
		<Flex
			position="absolute"
			inset={0}
			background="rgba(229, 72, 77, 0.22)"
			flexDirection="column"
			alignItems="center"
			justifyContent="center"
			rowGap={compact ? 1.5 : 2.5}
			padding={2}
		>
			<Text
				fontFamily="mono"
				fontSize={compact ? '10px' : '11px'}
				fontWeight={700}
				letterSpacing="0.14em"
				textTransform="uppercase"
				color="#ffffff"
				background={DANGER}
				paddingX={2.5}
				paddingY={1}
				borderRadius="999px"
			>
				NSFW
			</Text>
			<Button
				size={compact ? 'xs' : 'sm'}
				borderRadius="999px"
				background="rgba(255, 255, 255, 0.92)"
				color="var(--tt-ink, #16161a)"
				_hover={{ background: '#ffffff' }}
				onClick={(event) => {
					event.preventDefault();
					event.stopPropagation();
					onReveal();
				}}
			>
				Show Anyway
			</Button>
		</Flex>
	</Box>
);

// Images and videos share one ordered gallery and lightbox. Audio and files
// retain their dedicated players/download rows. Layout never changes gallery order.

// One media popup at a time. The same Thing can render twice on a page (its own
// card and inside a share), and both copies would otherwise answer one deeplink.
let openGalleryOwner: object | null = null;

// The address bar mirrors the open popup so a reload or a copied address
// reopens it. replaceState keeps this off React Router: a router navigation
// would rerun the root loader on every image step.
const replaceAddress = (next: string) => {
	if (next === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
	// Safari throws past ~100 history writes in 30 seconds; the address is a convenience
	try { window.history.replaceState(window.history.state, '', next); } catch { /* keep the old address */ }
};

// Chunk visual media into row sizes per the pattern, repeating the last row size
export const mediaLayoutRows = (count: number, pattern: number[]): number[] => {
	const rows: number[] = [];
	let remaining = count;
	let index = 0;
	while (remaining > 0) {
		const size = Math.max(1, pattern[Math.min(index, pattern.length - 1)] || 1);
		rows.push(Math.min(size, remaining));
		remaining -= Math.min(size, remaining);
		index += 1;
	}
	return rows;
};

// hero rows get a cinematic ratio; pairs a gentle landscape; 3+ go square
export const rowAspectRatio = (size: number): string => (size === 1 ? '16 / 9' : size === 2 ? '4 / 3' : '1 / 1');

const spanFor = (layout: PostMediaLayout, id: string): MediaLayoutSpan => layout.spans?.[id] || 'normal';
export const spanColumns = (span: MediaLayoutSpan, columns: number): number => (span === 'wide' || span === 'big' ? Math.min(2, columns) : 1);
export const spanRows = (span: MediaLayoutSpan): number => (span === 'tall' || span === 'big' ? 2 : 1);
export const spanAspect = (span: MediaLayoutSpan, columns: number): string => {
	const cols = spanColumns(span, columns);
	const rows = spanRows(span);
	return `${cols} / ${rows}`;
};

// The owner's own moderation-pending media renders with this badge instead of
// silently vanishing while analysis runs (other viewers don't receive it).
const PendingBadge = () => (
	<Text
		fontFamily="mono"
		fontSize="9px"
		fontWeight={700}
		letterSpacing="0.1em"
		textTransform="uppercase"
		color="var(--tt-ink, #16161a)"
		background="rgba(255, 214, 102, 0.95)"
		paddingX={1.5}
		paddingY="1px"
		borderRadius="999px"
		flexShrink={0}
	>
		Checking…
	</Text>
);

// Linked (external URL) rows open the original URL — the HTML download
// attribute is ignored cross-origin, so they open in a new tab instead.
const AttachmentFileRow = ({ attachment, compact }: { attachment: PublicAttachment; compact?: boolean }) => {
	const mediaUrl = useSharedMediaUrl();
	return (
	<Flex
		as="a"
		href={mediaUrl(attachment.url || attachmentContentUrl(attachment.id, true)) || undefined}
		{...(attachment.url ? { target: '_blank', rel: 'noopener noreferrer' } : { download: attachment.name })}
		alignItems="center"
		columnGap={2.5}
		minHeight="48px"
		paddingX={3}
		paddingY={2}
		borderRadius="var(--tt-radius-md, 12px)"
		background="var(--tt-surface, #fafafb)"
		_hover={{ background: 'var(--tt-surface-alt, #f5f5f7)', textDecoration: 'none' }}
		minWidth={0}
	>
		<Flex
			alignItems="center"
			justifyContent="center"
			boxSize="32px"
			borderRadius="8px"
			background="var(--tt-card, #ffffff)"
			color={MUTED}
			flexShrink={0}
		>
			<FileIcon size={15} aria-hidden />
		</Flex>
		<Box flex="1" minWidth={0}>
			<Text
				fontSize={compact ? 'xs' : 'sm'}
				fontWeight={650}
				color="var(--tt-ink, #16161a)"
				noOfLines={1}
				title={attachment.title || attachmentDisplayName(attachment)}
			>
				{attachment.title || attachmentDisplayName(attachment)}
			</Text>
			<Text fontSize="10px" color={MUTED} noOfLines={1}>
				{attachment.url ? 'Linked' : formatAttachmentBytes(attachment.size)} · {attachmentTypeLabel(attachment)}
			</Text>
		</Box>
		{attachment.pending ? <PendingBadge /> : null}
		<Download size={15} color="var(--tt-link, #2f8fd6)" aria-label={`Download ${attachmentDisplayName(attachment)}`} />
	</Flex>
);
};

// Stored files open an in-place, text-only decoded preview (plain text in any
// encoding, Apple archives and property lists, JSON, RTF, compressed data or
// hex). Feeds and chats start collapsed unless the viewer chose otherwise in
// Settings; single-file surfaces (Things quick look, Thing and media pages)
// provide FilePreviewModeContext "open". Linked files keep their external row.
const AttachmentFileItem = ({ attachment, compact, contentVersion }: { attachment: PublicAttachment; compact?: boolean; contentVersion?: string }) => {
	const mediaUrl = useSharedMediaUrl();
	const preferences = useFilePreviewPreferences();
	const mode = React.useContext(FilePreviewModeContext);
	const [choice, setChoice] = React.useState<boolean | null>(null);
	const previewId = React.useId();
	if (attachment.url || !preferences.enabled) return <AttachmentFileRow attachment={attachment} compact={compact} />;
	// Flagged files never decode on their own; the viewer opens them explicitly.
	const open = choice ?? (!attachment.nsfw && (mode === 'open' || preferences.expandInPosts));
	const name = attachment.title || attachmentDisplayName(attachment);
	return (
		<Box borderRadius="var(--tt-radius-md, 12px)" background="var(--tt-surface, #fafafb)" minWidth={0} overflow="hidden">
			<Flex alignItems="center" minHeight="48px" minWidth={0}>
				<Flex
					as="button"
					type="button"
					aria-expanded={open}
					aria-controls={previewId}
					onClick={(event: React.MouseEvent) => {
						event.stopPropagation();
						setChoice(!open);
					}}
					flex="1"
					alignItems="center"
					columnGap={2.5}
					minWidth={0}
					minHeight="48px"
					paddingLeft={3}
					paddingRight={1}
					paddingY={2}
					textAlign="left"
					_hover={{ background: 'var(--tt-surface-alt, #f5f5f7)' }}
					aria-label={`${open ? 'Hide' : 'Show'} preview of ${name}`}
				>
					<Flex alignItems="center" justifyContent="center" boxSize="32px" borderRadius="8px" background="var(--tt-card, #ffffff)" color={MUTED} flexShrink={0}>
						<FileIcon size={15} aria-hidden />
					</Flex>
					<Box flex="1" minWidth={0}>
						<Text fontSize={compact ? 'xs' : 'sm'} fontWeight={650} color="var(--tt-ink, #16161a)" noOfLines={1} title={name}>
							{name}
						</Text>
						<Text fontSize="10px" color={MUTED} noOfLines={1}>
							{formatAttachmentBytes(attachment.size)} · {attachmentTypeLabel(attachment)} · {open ? 'Hide preview' : 'Preview'}
						</Text>
					</Box>
					{attachment.pending ? <PendingBadge /> : null}
					<QuietChevron open={open} />
				</Flex>
				<Flex
					as="a"
					href={mediaUrl(attachmentContentUrl(attachment.id, true))}
					download={attachment.name}
					alignItems="center"
					justifyContent="center"
					boxSize="44px"
					marginRight={1}
					flexShrink={0}
					borderRadius="10px"
					color="var(--tt-link, #2f8fd6)"
					_hover={{ background: 'var(--tt-surface-alt, #f5f5f7)' }}
					aria-label={`Download ${attachmentDisplayName(attachment)}`}
					title={`Download ${attachmentDisplayName(attachment)}`}
					onClick={(event: React.MouseEvent) => event.stopPropagation()}
				>
					<Download size={15} aria-hidden />
				</Flex>
			</Flex>
			<Box id={previewId} hidden={!open} paddingX={2} paddingBottom={2}>
				{open ? <EncodedFilePreview attachment={attachment} version={contentVersion} maxHeight={compact ? '320px' : mode === 'open' ? '70vh' : '480px'} /> : null}
			</Box>
		</Box>
	);
};

type PostAttachmentsProps = {
	contentVersion?: string;
	attachments?: PublicAttachment[];
	mediaLayout?: PostMediaLayout | null;
	compact?: boolean;
	ariaLabel?: string;
	// the owning post/comment: enables "Download all" (one ZIP of every stored file)
	postId?: string;
	// the post/comment whose gallery this is: enables ?gallery=<id>&image=<n>
	// deeplinks that open the popup at an image (see mediaGalleryCore)
	galleryId?: string;
	// what the owning Thing is called in toasts and tooltips
	archiveNoun?: Extract<ArchiveNoun, 'post' | 'comment'>;
	// false keeps "Download all" in the media popup only, not as a row under
	// the gallery (feed posts keep theirs in the ⋯ menu)
	inlineDownloadAll?: boolean;
};

const PostAttachmentsGallery = ({
	contentVersion,
	attachments,
	mediaLayout,
	compact,
	ariaLabel = 'Attachments',
	postId,
	galleryId,
	archiveNoun = 'post',
	inlineDownloadAll = true,
	onDownloadAll
}: PostAttachmentsProps & {
	// supplied only by galleries that can offer an archive (see PostAttachments)
	onDownloadAll?: (noun: ArchiveNoun) => void;
}) => {
	// Per-render reveal consent; navigating away re-shields.
	const [revealedIds, setRevealedIds] = React.useState<ReadonlySet<string>>(new Set());
	const reveal = React.useCallback((id: string) => {
		setRevealedIds((current) => {
			const next = new Set(current);
			next.add(id);
			return next;
		});
	}, []);
	const normalized = (attachments || []).flatMap((attachment) => {
		const value = normalizePublicAttachment(attachment);
		return value ? [value] : [];
	});
	const [lightbox, setLightbox] = React.useState<{ open: boolean; index: number }>({ open: false, index: 0 });
	const owner = React.useRef({}).current;
	const deeplinkChecked = React.useRef(false);

	const visualMedia = presentVisualMedia(normalized);
	const audio = normalized.filter((attachment) => attachment.mediaKind === 'audio');
	const files = normalized.filter((attachment) => attachment.mediaKind === 'file');
	// "Download all" only earns its row once there are two or more stored files;
	// a lone file already has its own download control. Linked media has no bytes.
	const stored = downloadableAttachments(normalized);
	const storedBytes = stored.reduce((sum, attachment) => sum + (Number.isFinite(attachment.size) ? attachment.size : 0), 0);
	const downloadAll = inlineDownloadAll && postId && stored.length > 1 && onDownloadAll ? () => onDownloadAll(archiveNoun) : undefined;
	// The server ZIP covers posts and comments only (it refuses messages), so
	// other galleries save each stored file through the same content link the
	// popup's own Download button uses, spaced so browsers keep every one.
	const saveEachFile = () => stored.forEach((attachment, position) => window.setTimeout(() => {
		const link = document.createElement('a');
		link.href = mediaUrl(attachmentContentUrl(attachment.id, true));
		link.download = attachment.name;
		document.body.append(link);
		link.click();
		link.remove();
	}, position * 400));
	const lightboxDownloadAll: GalleryDownloadAll | undefined = stored.length < 2 ? undefined
		: onDownloadAll ? { files: stored.length, zip: true, run: () => onDownloadAll('gallery') }
		: { files: stored.length, zip: false, run: saveEachFile };

	const layout: PostMediaLayout = mediaLayout && visualMedia.length > 1 ? mediaLayout : { ...mediaLayout, mode: 'masonry' };

	// Still-shielded media is withheld from the lightbox too. The modal renders
	// media unblurred and steps through them with arrow keys, so leaving them in
	// would walk a viewer onto media they never consented to see. Attachment
	// order is otherwise untouched; revealing restores its original position.
	const lightboxMedia = visualMedia.filter(({ attachment, motion }) => !([attachment, motion].some((item) => item?.nsfw === true && !revealedIds.has(item.id))));

	// Deeplinks count positions over every image and video in attachment order,
	// so a link names the same item whichever media the viewer has revealed.
	const positionOf = (index: number) => visualMedia.findIndex((entry) => entry.attachment.id === lightboxMedia[index]?.attachment.id);
	const writeDeeplink = (index: number | null) => {
		const position = index === null ? null : positionOf(index);
		if (galleryId && position !== -1) replaceAddress(withGalleryDeeplink(window.location.href, galleryId, position));
	};
	const openLightbox = (index: number) => {
		openGalleryOwner = owner;
		setLightbox({ open: true, index });
		writeDeeplink(index);
	};
	const closeLightbox = () => {
		if (openGalleryOwner === owner) openGalleryOwner = null;
		setLightbox((state) => ({ ...state, open: false }));
		writeDeeplink(null);
	};
	React.useEffect(() => () => { if (openGalleryOwner === owner) openGalleryOwner = null; }, [owner]);

	// Open once from a deeplink when this gallery mounts (or its media first
	// arrives). Media the viewer has not revealed stays shielded: a link never
	// opens NSFW media unblurred.
	const visualKey = visualMedia.map((entry) => entry.attachment.id).join(' ');
	React.useEffect(() => {
		if (!galleryId || !visualKey || deeplinkChecked.current) return;
		deeplinkChecked.current = true;
		const position = galleryDeeplinkPosition(window.location.href, galleryId);
		const id = position === null ? undefined : visualMedia[position]?.attachment.id;
		const index = id ? lightboxMedia.findIndex((entry) => entry.attachment.id === id) : -1;
		if (index >= 0 && !openGalleryOwner) openLightbox(index);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- runs once; visualKey stands in for the media lists
	}, [galleryId, visualKey]);

	if (!normalized.length) return null;

	const tile = ({ attachment, motion }: PresentedMedia, index: number, tileSx: Record<string, unknown>, layoutRatio?: string) => {
		const override = layout.mediaStyles?.[attachment.id];
		const style = layout.mediaDefaults || override ? { ...layout.mediaDefaults, ...override } : undefined;
		const ratio = attachmentFrame(style, layoutRatio);
		const fill = !!ratio;
		const styled = style ? attachmentPresentationProps(style, fill) : {};
		// Server-tagged NSFW media stays shielded until this render's consent
		// click. A shielded tile is deliberately inert rather than a zoom button:
		// the lightbox renders the image unblurred, so it must not be reachable
		// before the viewer opts in. Revealing turns it back into a normal tile.
		const shielded = [attachment, motion].some((item) => item?.nsfw === true && !revealedIds.has(item.id));
		const image = attachment.mediaKind === 'video' ? (
			<VideoPreview src={mediaUrl(attachmentMediaSrc(attachment))} label={attachment.title || attachmentDisplayName(attachment)}
				width="100%" display="block" objectFit="cover" pointerEvents="none"
				{...(fill ? { height: '100%', position: 'absolute' as const, inset: 0 } : { aspectRatio: '4 / 3', maxHeight: compact ? '360px' : '640px' })}
				background="var(--tt-ink, #16161a)" {...(style && !fill ? { aspectRatio: 'auto', maxHeight: 'none' } : {})} {...styled} />
		) : (
			<ProgressiveImage
				src={mediaUrl(attachmentMediaSrc(attachment))}
				alt={attachment.title || attachmentDisplayName(attachment) || `Post image ${index + 1}`}
				retryControl={false}
				loading="lazy"
				width="100%"
				display="block"
				// fill mode: the tile's aspect-ratio owns the box, the image covers it
				{...(fill ? { height: '100%', position: 'absolute' as const, inset: 0 } : { maxHeight: compact ? '360px' : '640px' })}
				objectFit="cover"
				background="var(--tt-surface-alt, #f5f5f7)"
				transition="transform 120ms ease"
				{...(!style ? { _hover: { transform: 'scale(1.015)' } } : !fill ? { maxHeight: 'none' } : {})}
				{...styled}
			/>
		);
		const interactiveProps = shielded || motion
			? {}
			: {
				as: 'button' as const,
				type: 'button' as const,
				'aria-label': `View ${attachment.title || attachmentDisplayName(attachment)}`,
				onClick: () => openLightbox(Math.max(0, lightboxMedia.findIndex((item) => item.attachment.id === attachment.id)))
			};
		return (
			<Box
				key={attachment.id}
				{...interactiveProps}
				display="block"
				width="100%"
				position="relative"
				borderRadius="var(--tt-radius-md, 12px)"
				overflow="hidden"
				cursor={shielded ? 'default' : 'zoom-in'}
				aspectRatio={ratio}
				alignSelf="start"
				sx={tileSx}
			>
				{shielded ? (
					<NsfwShield
						name={attachment.title || attachmentDisplayName(attachment)}
						compact={compact}
						fill={fill}
						onReveal={() => { reveal(attachment.id); if (motion) reveal(motion.id); }}
					>
						{image}
					</NsfwShield>
				) : motion ? (
					<LivePhoto stillSrc={mediaUrl(attachmentMediaSrc(attachment))} motionSrc={mediaUrl(attachmentMediaSrc(motion))}
						label={attachment.title || attachmentDisplayName(attachment)} compact={compact} fill={fill} presentation={style}
						onOpen={() => openLightbox(Math.max(0, lightboxMedia.findIndex((item) => item.attachment.id === attachment.id)))} />
				) : (
					image
				)}
				{attachment.mediaKind === 'video' && !shielded && (
					<Flex position="absolute" inset={0} align="center" justify="center" pointerEvents="none">
						<Flex boxSize="48px" borderRadius="full" background="rgba(0,0,0,0.55)" color="white" align="center" justify="center">
							<Play size={24} fill="currentColor" aria-hidden />
						</Flex>
					</Flex>
				)}

				{attachment.pending ? (
					<Box position="absolute" top={1.5} left={1.5}>
						<PendingBadge />
					</Box>
				) : null}
				{attachment.title && !shielded ? (
					<Box
						position="absolute"
						left={0}
						right={0}
						bottom={0}
						paddingX={2.5}
						paddingY={1.5}
						background="linear-gradient(transparent, rgba(10, 10, 14, 0.62))"
						textAlign="left"
					>
						<Text fontSize="11px" fontWeight={650} color="white" noOfLines={1}>
							{attachment.title}
						</Text>
					</Box>
				) : null}
			</Box>
		);
	};

	// rows mode: pre-compute each image's (row, index) placement in attachment order
	const rowChunks: { entry: PresentedMedia; index: number }[][] = [];
	if (layout.mode === 'rows' && visualMedia.length) {
		let cursor = 0;
		for (const size of mediaLayoutRows(visualMedia.length, layout.pattern || [1])) {
			const start = cursor;
			rowChunks.push(visualMedia.slice(start, start + size).map((entry, offset) => ({ entry, index: start + offset })));
			cursor = start + size;
		}
	}
	const gridColumns = Math.max(1, Math.min(layout.columns || 3, visualMedia.length));

	return (
		<Flex flexDirection="column" rowGap={compact ? 2 : 3} aria-label={ariaLabel}>
			{images.length > 0 && (
				<Grid templateColumns={images.length === 1 ? '1fr' : 'repeat(2, minmax(0, 1fr))'} gap={1.5}>
					{images.map((attachment, index) => {
						const image = (
							<Image
								key={attachment.id}
								src={attachmentContentUrl(attachment.id)}
								alt={attachment.name || `Post image ${index + 1}`}
								loading="lazy"
								referrerPolicy="no-referrer"
								width="100%"
								height={images.length === 1 ? 'auto' : compact ? '140px' : ['160px', '220px']}
								maxHeight={compact ? '320px' : '520px'}
								objectFit="cover"
								borderRadius="var(--tt-radius-md, 12px)"
								background="var(--tt-surface-alt, #f5f5f7)"
							/>
						);
						return attachment.nsfw && !revealedIds.has(attachment.id) ? (
							<NsfwShield key={attachment.id} name={attachment.name} compact={compact} onReveal={() => reveal(attachment.id)}>
								{image}
							</NsfwShield>
						) : (
							image
						);
					})}
				</Grid>
			)}

			{videos.map((attachment) => {
				const video = <AttachmentVideo key={attachment.id} attachment={attachment} compact={compact} />;
				return attachment.nsfw && !revealedIds.has(attachment.id) ? (
					<NsfwShield key={attachment.id} name={attachment.name} compact={compact} onReveal={() => reveal(attachment.id)}>
						{video}
					</NsfwShield>
				) : (
					video
				);
			})}

			{files.length > 0 && (
				<Flex flexDirection="column" rowGap={1.5}>
					{files.map((attachment) => (
						isPdfAttachment(attachment) ? (
							// The name row keeps a PDF identifiable, tappable and its
							// download link copyable even before the viewer loads.
							<Flex key={attachment.id} direction="column" rowGap={1} minWidth={0}>
								<AttachmentFileRow attachment={attachment} compact={compact} />
								<PdfViewer attachment={attachment} version={contentVersion} />
							</Flex>
						) : <AttachmentFileItem key={attachment.id} attachment={attachment} compact={compact} contentVersion={contentVersion} />
					))}
				</Flex>
			)}

			{downloadAll ? (
				<Flex>
					<Button
						size="xs"
						variant="outline"
						leftIcon={<FolderDown size={13} aria-hidden />}
						title={`Every stored file in this ${archiveNoun} as one ZIP`}
						onClick={(event) => {
							event.preventDefault();
							event.stopPropagation();
							downloadAll();
						}}
					>
						{archiveDownloadLabel(stored.length, storedBytes)}
					</Button>
				</Flex>
			) : null}

			<MediaLightbox
				attachments={lightboxMedia}
				index={lightbox.index}
				isOpen={lightbox.open}
				onClose={closeLightbox}
				downloadAll={lightboxDownloadAll}
				onIndexChange={writeDeeplink}
				shareLink={galleryId ? (index) => {
					const position = positionOf(index);
					return position < 0 ? null : gallerySharePath(window.location.href, galleryId, position);
				} : undefined}
			/>
		</Flex>
	);
};

// Only a gallery that can offer "Download all" (a post/comment with two or more
// stored files) mounts the archive hook and the API client behind it; every
// other card, comment row, chat and message row renders the plain gallery.
const PostAttachmentsWithArchive = (props: PostAttachmentsProps & { postId: string }) => {
	const archive = useAttachmentArchive();
	const onDownloadAll = React.useCallback((noun: ArchiveNoun) => void archive.download(props.postId, noun), [archive, props.postId]);
	return <PostAttachmentsGallery {...props} onDownloadAll={onDownloadAll} />;
};

const PostAttachmentsBody = (props: PostAttachmentsProps) =>
	props.postId && downloadableAttachments(props.attachments).length > 1 ? <PostAttachmentsWithArchive {...props} postId={props.postId} /> : <PostAttachmentsGallery {...props} />;

// Owners can share hidden post media with the same parent key; visitors inherit
// the already-presented page context. Never send that key to an external URL.
export const PostAttachments = (props: PostAttachmentsProps & { linkKey?: string }) =>
	props.linkKey ? <SharedMediaProvider linkKey={props.linkKey}><PostAttachmentsBody {...props} /></SharedMediaProvider> : <PostAttachmentsBody {...props} />;
