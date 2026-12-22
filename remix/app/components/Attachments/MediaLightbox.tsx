import { useLopu } from '~/components/Lopu/useLopu';
import { mediaPageLink } from './mediaGalleryCore';
import { ZoomableImage } from './ZoomableImage';
import React from 'react';
import { useSharedMediaUrl } from '../Sharing/SharedMedia';
import { Box, Button, Flex, IconButton, Modal, ModalContent, ModalOverlay, Text } from '@chakra-ui/react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, FolderDown, X } from 'lucide-react';

import {
	attachmentContentUrl,
	attachmentDisplayName,
	attachmentMediaSrc,
	formatAttachmentBytes,
} from './attachmentUiCore';
import type { PublicAttachment } from './attachmentTypes';
import type { PresentedMedia } from './livePhotoPresentation';
import { LivePhoto } from './LivePhoto';

// Click-to-view lightbox for a post's visual attachments. Arrow keys / edge
// buttons move through the gallery, "Open" deeplinks to the media's own
// /media/:id Thing page (comments + reactions live there), and Download uses
// the stable authenticated content URL. Images and videos share navigation.
// When the host passes shareLink, the caption shows the gallery's own link,
// opened at the current image (see gallerySharePath), with "Copy gallery link"
// beside "Copy image link" (the single /media/:id page). "Download all" saves
// every stored file of the gallery: one ZIP when the host has a server archive
// (posts and comments), otherwise each file in turn (chats and messages).

const MUTED = 'rgba(255, 255, 255, 0.72)';

export type GalleryDownloadAll = {
	// stored files in this gallery: audio and documents count, linked media doesn't
	files: number;
	// true when the server sends one ZIP (see useAttachmentArchive)
	zip: boolean;
	run: () => void;
};

export type MediaLightboxProps = {
	attachments: PresentedMedia[];
	index: number;
	isOpen: boolean;
	onClose: () => void;
	// present when the gallery holds two or more stored files
	downloadAll?: GalleryDownloadAll;
	// told the new index whenever the viewer steps to another item
	onIndexChange?: (index: number) => void;
	// the link that reopens this gallery at an index; null falls back to the media page
	shareLink?: (index: number) => string | null;
};

export const MediaLightbox = ({ attachments, index, isOpen, onClose, downloadAll, onIndexChange, shareLink }: MediaLightboxProps) => {
	const mediaUrl = useSharedMediaUrl();
	const lopu = useLopu();
	const [videoFailed, setVideoFailed] = React.useState(false);
	const [current, setCurrent] = React.useState(index);
	React.useEffect(() => {
		if (isOpen) setCurrent(index);
	}, [isOpen, index]);

	const count = attachments.length;
	const shown = Math.min(Math.max(current, 0), Math.max(count - 1, 0));
	const entry = attachments[shown];
	const attachment = entry?.attachment;

	React.useEffect(() => setVideoFailed(false), [attachment?.id, isOpen]);

	const step = React.useCallback(
		(delta: number) => {
			if (count < 2) return;
			const next = (shown + delta + count) % count;
			setCurrent(next);
			onIndexChange?.(next);
		},
		[count, shown, onIndexChange]
	);

	React.useEffect(() => {
		if (!isOpen) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') { onClose(); return; }
			if (event.target instanceof HTMLElement && event.target.closest('video, input, textarea, [contenteditable=true]')) return;
			if (event.key === 'ArrowLeft') step(-1);
			if (event.key === 'ArrowRight') step(1);
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [isOpen, step, onClose]);

	if (!attachment) return null;

	const pageLink = mediaPageLink(attachment.id, mediaUrl(attachmentContentUrl(attachment.id)));
	const galleryLink = shareLink?.(shown) || null;
	const shownLink = galleryLink || pageLink;
	const noun = attachment.mediaKind === 'video' ? 'video' : 'image';
	const copy = async (link: string, copied: string, fallback: string) => {
		try { await navigator.clipboard.writeText(new URL(link, window.location.origin).href); lopu({ title: copied, status: 'success' }); }
		catch { lopu({ title: `Could not copy the link. ${fallback}`, status: 'error' }); }
	};
	return (
		<Modal isOpen={isOpen} onClose={onClose} size="full" motionPreset="none" autoFocus={false} allowPinchZoom>
			<ModalOverlay background="rgba(10, 10, 14, 0.92)" />
			<ModalContent background="transparent" boxShadow="none" margin={0} height="100dvh" borderRadius={0} onClick={onClose}>
				<Flex
					flexDirection="column"
					height="100%"
					// The persistent navigation sits above Chakra's full-screen modal.
					// Keep the filename, download, and close controls below it.
					paddingTop="calc(var(--thingtime-safe-area-top, 0px) + var(--tt-nav-clearance, 54px) + 8px)"
				>
					{/* top bar */}
					<Flex alignItems="center" columnGap={1} paddingX={3} paddingY={2} onClick={(event) => event.stopPropagation()}>
						<Text
							as={Link}
							to={pageLink}
							fontSize="xs"
							color={MUTED}
							noOfLines={1}
							minWidth={0}
							flex="1"
							title={`Open ${attachmentDisplayName(attachment)} as a Thing`}
							textDecoration="underline"
							textUnderlineOffset="2px"
							_hover={{ color: 'white' }}
						>
							{attachmentDisplayName(attachment)}
							{count > 1 ? ` · ${shown + 1} of ${count}` : ''}
						</Text>
						<IconButton
							as={Link}
							to={pageLink}
							aria-label="Open this media's own page"
							title="Open media page — comments, reactions and details"
							icon={<ExternalLink size={16} />}
							size="sm"
							variant="ghost"
							color={MUTED}
							_hover={{ color: 'white', background: 'rgba(255,255,255,0.12)' }}
							borderRadius="999px"
						/>
						<IconButton
							as="a"
							href={mediaUrl(attachment.url || attachmentContentUrl(attachment.id, true)) || undefined}
							// cross-origin ignores the download attribute — linked media opens
							// the original URL in a new tab instead
							{...(attachment.url ? { target: '_blank', rel: 'noopener noreferrer' } : { download: attachment.name })}
							aria-label={`Download ${attachmentDisplayName(attachment)}`}
							title="Download"
							icon={<Download size={16} />}
							size="sm"
							variant="ghost"
							color={MUTED}
							_hover={{ color: 'white', background: 'rgba(255,255,255,0.12)' }}
							borderRadius="999px"
						/>
						{entry.motion ? <IconButton
							as="a"
							href={mediaUrl(attachmentContentUrl(entry.motion.id, true))}
							download={entry.motion.name}
							aria-label={`Download Live Photo motion ${attachmentDisplayName(entry.motion)}`}
							title="Download Live Photo motion"
							icon={<Download size={16} />}
							size="sm" variant="ghost" color={MUTED}
							_hover={{ color: 'white', background: 'rgba(255,255,255,0.12)' }}
							borderRadius="999px"
						/> : null}
						<IconButton
							aria-label="Close media popup"
							title="Close"
							icon={<X size={18} />}
							size="sm"
							variant="ghost"
							color={MUTED}
							_hover={{ color: 'white', background: 'rgba(255,255,255,0.12)' }}
							borderRadius="999px"
							onClick={onClose}
						/>
					</Flex>

					{/* stage */}
					<Flex flex="1" minHeight={0} alignItems="center" justifyContent="center" position="relative" paddingX={count > 1 ? [12, 14] : [2, 12]}>
						{count > 1 && (
							<IconButton
								aria-label="Previous media"
								icon={<ChevronLeft size={22} />}
								position="absolute"
								zIndex={1}
								left={[1, 3]}
								size="md"
								variant="ghost"
								color={MUTED}
								_hover={{ color: 'white', background: 'rgba(255,255,255,0.12)' }}
								borderRadius="999px"
								onClick={(event) => {
									event.stopPropagation();
									step(-1);
								}}
							/>
						)}
						{entry.motion ? (
							<LivePhoto key={`${attachment.id}:${isOpen}`} stillSrc={mediaUrl(attachmentMediaSrc(attachment))}
								motionSrc={mediaUrl(attachmentMediaSrc(entry.motion))}
								label={attachment.title || attachmentDisplayName(attachment)} lightbox />
						) : attachment.mediaKind === 'video' ? (
							videoFailed ? <Text color="white" textAlign="center">This browser cannot play this video. Use Download to open the original file.</Text> :
							<Box as="video" key={attachment.id} src={mediaUrl(attachmentMediaSrc(attachment))}
								aria-label={attachment.title || attachmentDisplayName(attachment)} controls playsInline preload="metadata"
								width="100%" height="100%" maxWidth="100%" maxHeight="100%" objectFit="contain"
								onError={() => setVideoFailed(true)} onClick={(event: React.MouseEvent) => event.stopPropagation()} />
						) : (
						<ZoomableImage
							key={`${attachment.id}:${isOpen}`}
							src={mediaUrl(attachmentMediaSrc(attachment))}
							alt={attachment.title || attachmentDisplayName(attachment)}
						/>
						)}
						{count > 1 && (
							<IconButton
								aria-label="Next media"
								icon={<ChevronRight size={22} />}
								position="absolute"
								right={[1, 3]}
								size="md"
								variant="ghost"
								color={MUTED}
								_hover={{ color: 'white', background: 'rgba(255,255,255,0.12)' }}
								borderRadius="999px"
								onClick={(event) => {
									event.stopPropagation();
									step(1);
								}}
							/>
						)}
					</Flex>

					{/* caption */}
					<Flex
						flexDirection="column"
						rowGap={0.5}
						paddingX={4}
						paddingY={3}
						maxWidth="720px"
						width="100%"
						marginX="auto"
						onClick={(event) => event.stopPropagation()}
					>
						<Flex columnGap={2} rowGap={1.5} align="center" minWidth={0} flexWrap="wrap">
							<Text as={Link} to={shownLink} color={MUTED} fontSize="xs" noOfLines={1} flex="1 1 180px" minWidth={0} textDecoration="underline">
								{typeof window === 'undefined' ? shownLink : `${window.location.origin}${shownLink}`}
							</Text>
							<Flex gap={2} flexWrap="wrap">
								{galleryLink ? (
									<Button size="xs" leftIcon={<Copy size={12} />} title={`Copy a link that opens this gallery at this ${noun}`}
										onClick={() => copy(galleryLink, 'Gallery link copied', 'Select the link text and copy it.')}>Copy gallery link</Button>
								) : null}
								<Button size="xs" leftIcon={<Copy size={12} />} title={`Copy the link to this ${noun}'s own page`}
									onClick={() => copy(pageLink, `${noun === 'video' ? 'Video' : 'Image'} link copied`, `Open the ${noun}'s page with the button at the top and copy its address.`)}>Copy {noun} link</Button>
								{downloadAll ? (
									<Button size="xs" leftIcon={<FolderDown size={12} />}
										title={downloadAll.zip ? 'Download every stored file as one ZIP' : `Download all ${downloadAll.files} files one by one`}
										onClick={() => {
											downloadAll.run();
											// browsers ask once before a page saves several files in a row
											if (!downloadAll.zip) lopu({ title: `Saving ${downloadAll.files} files`, description: 'If your browser asks, allow this site to download multiple files.', status: 'info' });
										}}>Download all</Button>
								) : null}
							</Flex>
						</Flex>

						{attachment.description ? (
							<Text fontSize="sm" color="white" whiteSpace="pre-wrap" noOfLines={4}>
								{attachment.description}
							</Text>
						) : null}
						<Text fontSize="11px" color={MUTED}>
							{attachmentDisplayName(attachment)} · {attachment.url ? 'Linked' : formatAttachmentBytes(attachment.size)}
						</Text>
					</Flex>
				</Flex>
			</ModalContent>
		</Modal>
	);
};
