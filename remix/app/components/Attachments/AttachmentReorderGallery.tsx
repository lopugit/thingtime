import { attachmentPresentationProps } from '~/schemas/attachmentPresentation';
import { AttachmentPresentationContext } from './AttachmentPresentationControls';
import { useCharacterScope } from '~/components/Characters/CharacterScope';
import { characterMediaUrl } from '~/components/Characters/characterMedia';
import React from 'react';
import { Box, Flex, IconButton, Text } from '@chakra-ui/react';
import { GripVertical, Trash2 } from 'lucide-react';

import { MediaGalleryGrid, MediaGalleryTile } from '~/components/Media/MediaGallery';
import { MediaArrangeBar, MediaSelectFileIcon, MediaSelectToggle, mediaSelectedRing, useMediaArrange } from '~/components/Media/MediaArrange';
import { AttachmentAnnotatePopover } from './AttachmentAnnotatePopover';
import { movedToTargetPosition, nudgeTargetId, useMediaReorder, type MediaReorderNudge } from '~/components/Media/useMediaReorder';
import { attachmentDisplayName, attachmentMediaSrc, formatAttachmentBytes } from './attachmentUiCore';
import type { PublicAttachment } from './attachmentTypes';
import { VideoPreview } from './VideoPreview';

const MUTED = 'var(--tt-muted, #9a9aa6)';

// Edit-mode "Media & files": the post's EXISTING attachments as reorderable
// tiles. Attachments bind atomically at create time, so an edit can only
// re-sequence them — no add/remove here, and nothing uploads from this panel.
// Saving sends the ordered ids; the server re-stamps each bound attachment's
// display position (a pure permutation, verified against live state).

export type AttachmentReorderGalleryProps = {
	attachments: PublicAttachment[];
	onChange: (next: PublicAttachment[]) => void;
	disabled?: boolean;
	ariaLabel?: string;
	// optional per-tile extra control (e.g. the grid-layout size badge) rendered
	// on visual tiles, bottom-left (grip top-left, pencil top-right)
	tileExtras?: (attachment: PublicAttachment) => React.ReactNode;
	embedded?: boolean;
	onRemove?: (attachment: PublicAttachment) => void;
};

const isVisual = (attachment: PublicAttachment) => attachment.mediaKind === 'image' || attachment.mediaKind === 'video';
const attachmentId = (attachment: PublicAttachment) => attachment.id;
const attachmentSection = (attachment: PublicAttachment) => (isVisual(attachment) ? 'visual' : 'file');

const gripLabel = (name: string, position: number, count: number) =>
	`Reorder ${name} — position ${position} of ${count}. Drag, or use arrow keys to move.`;

const AttachmentPreview = ({ attachment }: { attachment: PublicAttachment }) => {
  const actor = useCharacterScope();
	const { mediaDefaults, mediaStyles } = React.useContext(AttachmentPresentationContext);
	const id = attachment.id;
	const frame = attachmentPresentationProps({ ...mediaDefaults, ...(id ? mediaStyles?.[id] : undefined) }, true);
	if (attachment.mediaKind === 'image') {
		return (
			<Box
				as="img"
				src={characterMediaUrl(attachmentMediaSrc(attachment), actor?.id)}
				alt=""
				loading="lazy"
				referrerPolicy="no-referrer"
				{...frame}
				background="var(--tt-surface-alt, #f5f5f7)"
			/>
		);
	}
	return (
		<VideoPreview
			src={characterMediaUrl(attachmentMediaSrc(attachment), actor?.id)}
			label={`Preview of ${attachmentDisplayName(attachment)}`}
			{...frame}
			background="var(--tt-ink, #16161a)"
		/>
	);
};

export const AttachmentReorderGallery = (props: AttachmentReorderGalleryProps) => {
	const { attachments, onChange, disabled, ariaLabel = 'Reorder attachments', tileExtras, embedded = false, onRemove } = props;

	const attachmentsRef = React.useRef(attachments);
	attachmentsRef.current = attachments;

	const visual = attachments.filter(isVisual);
	const files = attachments.filter((attachment) => !isVisual(attachment));

	const handleMove = React.useCallback(
		(sourceId: string, targetId: string) => {
			const next = movedToTargetPosition(attachmentsRef.current, (attachment) => attachment.id, sourceId, targetId);
			if (next) onChange(next);
		},
		[onChange]
	);
	const handleNudge = React.useCallback(
		(sourceId: string, nudge: MediaReorderNudge) => {
			const current = attachmentsRef.current;
			const source = current.find((attachment) => attachment.id === sourceId);
			if (!source) return;
			const sectionIds = current
				.filter((attachment) =>
					source.mediaKind === 'image' || source.mediaKind === 'video'
						? attachment.mediaKind === 'image' || attachment.mediaKind === 'video'
						: attachment.mediaKind !== 'image' && attachment.mediaKind !== 'video'
				)
				.map((attachment) => attachment.id);
			const targetId = nudgeTargetId(sectionIds, sourceId, nudge);
			if (targetId) handleMove(sourceId, targetId);
		},
		[handleMove]
	);
	const { draggingId, dropTargetId, tileProps, gripProps } = useMediaReorder({ disabled, onMove: handleMove, onNudge: handleNudge });
	// Reverse order and group moves send the whole new order through onChange;
	// group delete reuses the per-tile remove, one attachment at a time.
	const arrange = useMediaArrange({
		items: attachments,
		idOf: attachmentId,
		sectionOf: attachmentSection,
		onOrder: onChange,
		onRemove: (ids) => {
			if (!onRemove) return;
			for (const attachment of attachmentsRef.current) if (ids.includes(attachment.id)) onRemove(attachment);
		},
		disabled: disabled || !onRemove,
		noun: 'attachments'
	});

	// annotate saves are already persisted server-side by the popover — this
	// only reflects the new title/description in the edit panel's local list
	// (id order is untouched, so it never reads as an order change)
	const handleAnnotated = React.useCallback(
		(next: PublicAttachment) => {
			onChange(attachmentsRef.current.map((attachment) => (attachment.id === next.id ? next : attachment)));
		},
		[onChange]
	);

	if (!attachments.length) return null;

	const reorderable = attachments.length > 1 && !disabled;
	// Delete selected/all reuse onRemove, so selecting needs it too.
	const selectable = reorderable && !!onRemove;

	return (
		<Flex flexDirection="column" rowGap={2} role="group" aria-label={ariaLabel}>
			{!embedded ? (
			<Flex alignItems="center" columnGap={2} rowGap={1} flexWrap="wrap">
				<Text fontFamily="mono" fontSize="10px" fontWeight={600} letterSpacing="0.08em" textTransform="uppercase" color={MUTED}>
					Media & files 📎
				</Text>
				<Text fontSize="11px" color={MUTED} marginLeft="auto" whiteSpace="normal">
					{reorderable ? 'Drag the ⠿ handle to set the order' : 'Attached to this post'}
				</Text>
			</Flex>
			) : null}

			<Box
				border={embedded ? undefined : '1px dashed var(--tt-border, #d8d8df)'}
				borderRadius={embedded ? undefined : 'var(--tt-radius-md, 12px)'}
				background={embedded ? undefined : 'var(--tt-surface, #fafafb)'}
				padding={embedded ? 0 : 3}
			>
				{selectable ? <MediaArrangeBar arrange={arrange} /> : null}
				{visual.length > 0 ? (
					<MediaGalleryGrid ariaLabel="Attached media">
						{visual.map((attachment, index) => (
							<MediaGalleryTile
								key={attachment.id}
								ariaLabel={attachmentDisplayName(attachment)}
								dragging={draggingId === attachment.id}
								dropTarget={dropTargetId === attachment.id}
								selected={arrange.selected.has(attachment.id)}
								containerProps={{
									...tileProps(attachment.id, 'edit-visual'),
									...(selectable ? { onContextMenu: (event: React.MouseEvent<HTMLElement>) => arrange.openTileMenu(attachment.id, event) } : {})
								}}
								preview={<AttachmentPreview attachment={attachment} />}
								action={
									<>
										{selectable ? (
											<MediaSelectToggle
												label={attachmentDisplayName(attachment)}
												selected={arrange.selected.has(attachment.id)}
												disabled={disabled}
												onToggle={() => arrange.toggle(attachment.id)}
												position="absolute"
												top={1}
												left={1}
											/>
										) : null}
										{reorderable && visual.length > 1 ? (
											<IconButton
											aria-label={gripLabel(attachmentDisplayName(attachment), index + 1, visual.length)}
												title="Drag to reorder"
												icon={<GripVertical size={14} />}
												size="sm"
												minWidth="44px"
												height="44px"
												position="absolute"
												top={selectable ? '52px' : 1}
												left={1}
												variant="solid"
												background="rgba(255, 255, 255, 0.9)"
												color={MUTED}
												borderRadius="999px"
												cursor={draggingId === attachment.id ? 'grabbing' : 'grab'}
												{...gripProps(attachment.id, 'edit-visual')}
											/>
										) : null}
										<AttachmentAnnotatePopover
											attachment={attachment}
											disabled={disabled}
											onApply={handleAnnotated}
											triggerProps={{
												minWidth: '44px',
												height: '44px',
												position: 'absolute',
												top: 1,
												right: 1,
												variant: 'solid',
												background: 'rgba(255, 255, 255, 0.9)'
											}}
										/>
										{onRemove ? (
											<IconButton
												aria-label={`Delete ${attachmentDisplayName(attachment)}`}
												title="Delete media"
												icon={<Trash2 size={14} />}
												size="sm"
												minWidth="44px"
												height="44px"
												position="absolute"
												bottom={1}
												right={1}
												variant="solid"
												background="rgba(255,255,255,0.9)"
												color="var(--tt-danger, #e5484d)"
												borderRadius="999px"
												isDisabled={disabled}
												onClick={() => onRemove(attachment)}
											/>
										) : null}
										{tileExtras ? (
											<Box position="absolute" bottom={1} left={1}>
												{tileExtras(attachment)}
											</Box>
										) : null}
									</>
								}
							>
								<Text fontSize="sm" fontWeight={650} color="var(--tt-ink, #16161a)" noOfLines={1} title={attachmentDisplayName(attachment)}>
									{attachmentDisplayName(attachment)}
								</Text>
								<Text fontSize="10px" color={MUTED} whiteSpace="normal">
									{attachment.url ? 'Linked' : formatAttachmentBytes(attachment.size)}
								</Text>
							</MediaGalleryTile>
						))}
					</MediaGalleryGrid>
				) : null}

				{files.length > 0 ? (
					<Flex flexDirection="column" rowGap={2} paddingTop={visual.length > 0 ? 2 : 0}>
						{files.map((attachment, index) => (
							<Box
								key={attachment.id}
								padding={2}
								borderRadius="var(--tt-radius-md, 12px)"
								background="var(--tt-card, #ffffff)"
								minWidth={0}
								opacity={draggingId === attachment.id ? 0.55 : undefined}
								outline={dropTargetId === attachment.id ? '2px solid var(--tt-accent, #7c5cff)' : undefined}
								outlineOffset={dropTargetId === attachment.id ? '1px' : undefined}
								boxShadow={mediaSelectedRing(arrange.selected.has(attachment.id))}
								{...tileProps(attachment.id, 'edit-file')}
								onContextMenu={selectable ? (event: React.MouseEvent<HTMLElement>) => arrange.openTileMenu(attachment.id, event) : undefined}
							>
								<Flex alignItems="center" columnGap={3} minWidth={0}>
									{reorderable && files.length > 1 ? (
										<IconButton
										aria-label={gripLabel(attachmentDisplayName(attachment), index + 1, files.length)}
											title="Drag to reorder"
											icon={<GripVertical size={14} />}
											size="sm"
											minWidth="44px"
											height="44px"
											variant="ghost"
											color={MUTED}
											borderRadius="999px"
											flexShrink={0}
											cursor={draggingId === attachment.id ? 'grabbing' : 'grab'}
											{...gripProps(attachment.id, 'edit-file')}
										/>
									) : null}
									<MediaSelectFileIcon
										label={attachmentDisplayName(attachment)}
										selected={arrange.selected.has(attachment.id)}
										disabled={disabled}
										onToggle={selectable ? () => arrange.toggle(attachment.id) : undefined}
									/>
									<Box flex="1" minWidth={0}>
										<Text fontSize="sm" fontWeight={650} color="var(--tt-ink, #16161a)" noOfLines={1} title={attachmentDisplayName(attachment)}>
											{attachmentDisplayName(attachment)}
										</Text>
										<Text fontSize="11px" color={MUTED} whiteSpace="normal">
											{attachment.url ? 'Linked' : formatAttachmentBytes(attachment.size)} · {attachment.contentType || 'File'}
										</Text>
									</Box>
									<AttachmentAnnotatePopover
										attachment={attachment}
										disabled={disabled}
										onApply={handleAnnotated}
										triggerProps={{ minWidth: '44px', height: '44px', flexShrink: 0 }}
									/>
									{onRemove ? (
										<IconButton
											aria-label={`Delete ${attachmentDisplayName(attachment)}`}
											title="Delete file"
											icon={<Trash2 size={14} />}
											size="sm"
											minWidth="44px"
											height="44px"
											variant="ghost"
											color="var(--tt-danger, #e5484d)"
											borderRadius="999px"
											isDisabled={disabled}
											onClick={() => onRemove(attachment)}
										/>
									) : null}
								</Flex>
							</Box>
						))}
					</Flex>
				) : null}
			</Box>
		</Flex>
	);
};
