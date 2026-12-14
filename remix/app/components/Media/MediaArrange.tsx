import React from 'react';
import { Box, Button, Flex, IconButton, Text } from '@chakra-ui/react';
import { ArrowDownUp, CheckCircle2, Circle, File as FileIcon, MoreHorizontal, Trash2 } from 'lucide-react';

import { ThingContextMenu } from '~/components/Thingtime/ContextMenu/ThingContextMenu';
import type { ThingContextMenuModel } from '~/components/Thingtime/ContextMenu/contextMenuModel';
import { useThingContextMenu } from '~/components/Thingtime/ContextMenu/useThingContextMenu';
import { moveSelectionWithinSections, reverseWithinSections, sameOrder, type MediaGroupMove } from './mediaArrangeCore';

const MUTED = 'var(--tt-muted, #9a9aa6)';
const ACCENT = 'var(--tt-accent, #7c5cff)';

// Whole-gallery arranging for the composer's media & files: Reverse order,
// select circles on every tile, one menu (the ⋯ button or a right-click on a
// tile) that moves or deletes the selection as a group, and Delete all.
// Shared by new uploads and a post's existing attachments; each gallery owns
// one instance, so a selection never spans two lists that save separately.

export type MediaArrangeOptions<T> = {
	items: readonly T[];
	idOf: (item: T) => string;
	// 'visual' | 'file' — moves stay inside a section, as the post renders them
	sectionOf: (item: T) => string;
	onOrder: (next: T[]) => void;
	onRemove: (ids: string[]) => void;
	disabled?: boolean;
	// what the items are called in labels ("uploads", "attachments")
	noun?: string;
};

export type MediaArrange = ReturnType<typeof useMediaArrange>;

const MOVES: Array<{ move: MediaGroupMove; label: string; icon: string }> = [
	{ move: 'start', label: 'Move to start', icon: '⏮️' },
	{ move: 'earlier', label: 'Move earlier', icon: '⬅️' },
	{ move: 'later', label: 'Move later', icon: '➡️' },
	{ move: 'end', label: 'Move to end', icon: '⏭️' }
];

export const useMediaArrange = <T,>(options: MediaArrangeOptions<T>) => {
	const { items, idOf, disabled } = options;
	const latest = React.useRef(options);
	latest.current = options;
	const [picked, setPicked] = React.useState<ReadonlySet<string>>(() => new Set());
	const [confirmingAll, setConfirmingAll] = React.useState(false);
	const menu = useThingContextMenu();
	const { openAtPointer, openPopover, closeMenu } = menu;

	// a selection only ever names items still in the list (removed or
	// cancelled uploads drop out on their own)
	const selected = new Set(items.map(idOf).filter((id) => picked.has(id)));

	const toggle = React.useCallback((id: string) => {
		setPicked((current) => {
			const next = new Set(current);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}, []);

	// Right-click a tile: an unselected tile becomes the whole selection, a
	// selected one keeps the group, then the menu opens at the pointer.
	const openTileMenu = React.useCallback(
		(id: string, event: React.MouseEvent<HTMLElement>) => {
			// portalled popovers (the pencil editor) bubble through React to the
			// tile; leave their native menu alone
			if (latest.current.disabled || !event.currentTarget.contains(event.target as Node)) return;
			setPicked((current) => (current.has(id) ? current : new Set([id])));
			setConfirmingAll(false);
			openAtPointer(event);
		},
		[openAtPointer]
	);

	const reorderWith = (permute: (list: readonly T[]) => T[]) => {
		const current = latest.current.items;
		const next = permute(current);
		if (!sameOrder(next, current)) latest.current.onOrder(next);
	};
	const reverse = () => reorderWith((list) => reverseWithinSections(list, latest.current.sectionOf));
	const move = (direction: MediaGroupMove) =>
		reorderWith((list) => moveSelectionWithinSections(list, latest.current.sectionOf, (item) => selected.has(idOf(item)), direction));
	const remove = (ids: string[]) => {
		if (!ids.length) return;
		latest.current.onRemove(ids);
		setPicked(new Set());
		setConfirmingAll(false);
	};

	const count = items.length;
	const noun = options.noun ?? 'items';
	const model: ThingContextMenuModel = {
		sections: [
			...(selected.size
				? [
						{
							id: 'move',
							label: `Move ${selected.size} selected`,
							actions: MOVES.map(({ move: direction, label, icon }) => ({ id: direction, command: 'move', payload: direction, label, icon }))
						}
				  ]
				: []),
			{
				id: 'arrange',
				label: selected.size ? 'All' : undefined,
				actions: [
					{ id: 'reverse', command: 'reverse', label: 'Reverse order', icon: '🔃', lucide: 'chevrons-up-down', disabled: count < 2 },
					selected.size === count
						? { id: 'clear', command: 'clear', label: 'Clear selection', icon: '✖️', lucide: 'x' }
						: { id: 'select-all', command: 'select-all', label: `Select all ${count}`, icon: '☑️', lucide: 'list-checks' }
				]
			},
			{
				id: 'delete',
				actions: [
					...(selected.size
						? [
								{
									id: 'delete-selected',
									label: `Delete ${selected.size} selected…`,
									icon: '🗑️',
									lucide: 'trash-2',
									danger: true,
									submenu: {
										title: `Delete ${selected.size} ${selected.size === 1 ? 'item' : noun}?`,
										sections: [
											{
												id: 'confirm',
												actions: [{ id: 'confirm-selected', command: 'delete-selected', label: `Delete ${selected.size}`, icon: '🗑️', lucide: 'trash-2', danger: true }]
											}
										]
									}
								}
						  ]
						: []),
					{
						id: 'delete-all',
						label: `Delete all ${count}…`,
						icon: '🗑️',
						lucide: 'trash-2',
						danger: true,
						submenu: {
							title: `Delete all ${count} ${noun}?`,
							sections: [
								{ id: 'confirm', actions: [{ id: 'confirm-all', command: 'delete-all', label: `Delete all ${count}`, icon: '🗑️', lucide: 'trash-2', danger: true }] }
							]
						}
					}
				]
			}
		]
	};

	const onAction = ({ action }: { action: { command?: string; payload?: unknown } }) => {
		if (action.command === 'move') move(action.payload as MediaGroupMove);
		else if (action.command === 'reverse') reverse();
		else if (action.command === 'select-all') setPicked(new Set(items.map(idOf)));
		else if (action.command === 'clear') setPicked(new Set());
		else if (action.command === 'delete-selected') remove([...selected]);
		else if (action.command === 'delete-all') remove(items.map(idOf));
	};

	return {
		count,
		noun,
		disabled: !!disabled,
		selected,
		toggle,
		openTileMenu,
		reverse,
		clear: () => setPicked(new Set()),
		selectAll: () => setPicked(new Set(items.map(idOf))),
		confirmingAll,
		setConfirmingAll,
		deleteAll: () => remove(items.map(idOf)),
		openMenu: () => {
			setConfirmingAll(false);
			openPopover();
		},
		closeMenu,
		menuProps: menu.menuProps,
		model,
		onAction
	};
};

// The select circle on a gallery tile: top-left, with the ⠿ grip stacked
// below it so three 44px controls never share one row on a narrow tile.
export const MediaSelectToggle = (props: {
	label: string;
	selected: boolean;
	disabled?: boolean;
	onToggle: () => void;
	position?: React.ComponentProps<typeof IconButton>['position'];
	top?: React.ComponentProps<typeof IconButton>['top'];
	left?: React.ComponentProps<typeof IconButton>['left'];
}) => (
	<IconButton
		aria-label={`Select ${props.label}`}
		aria-pressed={props.selected}
		title={props.selected ? 'Selected' : 'Select'}
		icon={props.selected ? <CheckCircle2 size={18} fill={ACCENT} color="#ffffff" /> : <Circle size={18} />}
		size="sm"
		minWidth="44px"
		height="44px"
		position={props.position}
		top={props.top}
		left={props.left}
		variant="solid"
		background="rgba(255, 255, 255, 0.9)"
		color={MUTED}
		borderRadius="999px"
		isDisabled={props.disabled}
		onClick={props.onToggle}
	/>
);

// A file row's 48px icon doubles as its select control (a corner circle
// fills when selected), so narrow rows gain no extra 44px button.
export const MediaSelectFileIcon = (props: { label: string; selected?: boolean; disabled?: boolean; onToggle?: () => void }) => {
	const selectable = !!props.onToggle;
	return (
		<Flex
			as={selectable ? 'button' : undefined}
			{...(selectable
				? {
						type: 'button',
						'aria-label': `Select ${props.label}`,
						'aria-pressed': !!props.selected,
						title: props.selected ? 'Selected' : 'Select',
						disabled: props.disabled,
						onClick: props.onToggle,
						cursor: props.disabled ? 'default' : 'pointer',
						_focusVisible: { outline: `2px solid ${ACCENT}`, outlineOffset: '2px' }
				  }
				: {})}
			position="relative"
			alignItems="center"
			justifyContent="center"
			boxSize="48px"
			borderRadius="var(--tt-radius-sm, 9px)"
			background="var(--tt-surface-alt, #f5f5f7)"
			color={MUTED}
			flexShrink={0}
		>
			<FileIcon size={20} aria-hidden />
			{selectable ? (
				<Box position="absolute" top="2px" left="2px" display="flex" aria-hidden>
					{props.selected ? <CheckCircle2 size={14} fill={ACCENT} color="#ffffff" /> : <Circle size={14} />}
				</Box>
			) : null}
		</Flex>
	);
};

// Ring for a selected file row (gallery tiles take MediaGalleryTile's `selected`).
export const mediaSelectedRing = (selected: boolean) => (selected ? `0 0 0 2px ${ACCENT}` : undefined);

// Toolbar above a gallery: Reverse order · Select all/Clear · ⋯ menu · Delete all.
export const MediaArrangeBar = ({ arrange }: { arrange: MediaArrange }) => {
	const { count, noun, selected, disabled } = arrange;
	if (count < 2) return null;
	return (
		<Flex alignItems="center" columnGap={2} rowGap={2} flexWrap="wrap" paddingBottom={2}>
			<Button type="button" size="sm" minHeight="44px" variant="outline" leftIcon={<ArrowDownUp size={14} />} isDisabled={disabled} onClick={arrange.reverse}>
				Reverse order
			</Button>
			<Button
				type="button"
				size="sm"
				minHeight="44px"
				variant="ghost"
				isDisabled={disabled}
				onClick={selected.size === count ? arrange.clear : arrange.selectAll}
			>
				{selected.size === count ? 'Clear selection' : 'Select all'}
			</Button>
			{selected.size ? (
				<Text fontSize="12px" color={MUTED} role="status">
					{selected.size} selected
				</Text>
			) : null}
			<Box display="inline-flex" position="relative">
				<IconButton
					aria-label={selected.size ? `Move or delete ${selected.size} selected` : `Arrange ${noun}`}
					aria-haspopup="menu"
					aria-expanded={arrange.menuProps.open}
					title={selected.size ? 'Move or delete the selection' : 'Arrange'}
					icon={<MoreHorizontal size={16} />}
					size="sm"
					minWidth="44px"
					height="44px"
					variant="outline"
					borderRadius="999px"
					isDisabled={disabled}
					onClick={() => (arrange.menuProps.open ? arrange.closeMenu() : arrange.openMenu())}
				/>
				<ThingContextMenu
					{...arrange.menuProps}
					onSurfaceMouseLeave={undefined}
					meta={{ path: selected.size ? `${selected.size} of ${count} selected` : `${count} ${noun}` }}
					model={arrange.model}
					onAction={arrange.onAction}
				/>
			</Box>
			<Flex marginLeft="auto" columnGap={1} alignItems="center">
				{arrange.confirmingAll ? (
					<>
						<Button type="button" size="sm" minHeight="44px" variant="ghost" onClick={() => arrange.setConfirmingAll(false)}>
							Cancel
						</Button>
						<Button
							type="button"
							size="sm"
							minHeight="44px"
							colorScheme="red"
							leftIcon={<Trash2 size={14} />}
							isDisabled={disabled}
							onClick={arrange.deleteAll}
						>
							Delete all {count}
						</Button>
					</>
				) : (
					<Button
						type="button"
						size="sm"
						minHeight="44px"
						variant="ghost"
						colorScheme="red"
						leftIcon={<Trash2 size={14} />}
						isDisabled={disabled}
						onClick={() => arrange.setConfirmingAll(true)}
					>
						Delete all
					</Button>
				)}
			</Flex>
		</Flex>
	);
};
