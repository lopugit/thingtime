import { ThingFilePreview } from './ThingFilePreview';
import { fileMediaReference } from './fileMediaPresentation';
import React from 'react';
import type { ThingContextMenuModel } from '../Thingtime/ContextMenu/contextMenuModel';
import { ThingPinControls, type ThingPinControl } from './ThingPinControls';
import { ContentExecutionBoundary } from '../Builder/ContentExecutionHold';

import { Box, Button, Checkbox, Flex, Grid, IconButton, Image, Text } from '@chakra-ui/react';
import type { TextProps } from '@chakra-ui/react';
import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { Link } from 'react-router';

import { ChakraThingRenderer, HtmlThingRenderer, RenderThing, isChakraThingNode } from '~/components/Kinds';
import type { ChakraThingNode, HtmlThingNode } from '~/components/Kinds';
import { DeviceCard } from '~/components/Devices/DeviceCard';
import { DeviceListRow } from '~/components/Devices/DeviceListRow';
import type { DeviceRuntimeState } from '~/components/Devices/deviceTypes';
import { CARD_STYLES } from '~/theme/card';
import { ThingActionMenuButton } from '../Thingtime/ContextMenu/ThingActionMenuButton';
import { buildThingsItemMenu } from './thingsMenuModel';
import { thingBrowseHref } from './thingsLocation';
import { browseClickIntent, BROWSE_CONTROLS_SX } from './browseInteraction';
import { RecordingTranscript } from '../Attachments/RecordingTranscript';

import type {
  ThingsDisplayMode,
  ThingsThing} from './thingsCore';
import {
  VISIBILITY_META,
  formatWhen,
  interpolateRenderTree,
  isFolder,
  isAppDataFolder, isBuilderApp,
  primaryKindOf,
  thingDisplayName,
  thingBuilderHref,
  thingIcon
} from './thingsCore';

// What a preview draws: an explicit serialized render template wins, then a
// thingtime post's embedded free-form thing, then the crystal itself (kind
// renderers structurally match post/recipe/link/etc. crystals directly).
const previewSourceOf = (thing: ThingsThing): unknown => {
  const crystal = thing.crystal || {};
  if (crystal.render && typeof crystal.render === 'object' && !Array.isArray(crystal.render)) return crystal.render;
  if (crystal.thing && typeof crystal.thing === 'object' && !Array.isArray(crystal.thing)) return crystal.thing;
  return crystal;
};

// The page looks a data thing's schema render template up per thing (fetched +
// cached there); views just pass it through to the preview box.
export type SchemaRenderLookup = (thing: ThingsThing) => Record<string, unknown> | null;

const RecordingThingTranscript = ({ thing }: { thing: ThingsThing }) =>
  thing.thingtime.includes('attachment') && thing.crystal?.mediaKind === 'audio'
    ? <RecordingTranscript attachmentId={thing.id} compact /> : null;

// A data thing drawn through its schema's render template: {field} tokens
// interpolate the thing's own crystal values, then the tree goes through the
// sanitising allowlist renderers — never a click handler, never raw markup.
// Shared by the /things previews and the universal /thing/:id page so one
// template draws identically on both.
export const SchemaTemplateRender = ({ template, crystal }: { template: Record<string, unknown>; crystal: Record<string, unknown> }) => {
  const node = interpolateRenderTree(template, crystal || {});
  return isChakraThingNode(node) ? <ChakraThingRenderer node={node as ChakraThingNode} /> : <HtmlThingRenderer node={node as HtmlThingNode} />;
};

// Bounded, non-interactive live render of a thing. pointerEvents none keeps
// clicks activating the tile (a link inside a preview must never hijack
// its primary action), and the height clamp keeps arbitrary things from bloating rows.
// A data thing whose schema ships a render template draws through THAT
// template with its own crystal values interpolated ({field} tokens) — always
// via the sanitising allowlist renderers, same as /schemas cards.
const ThingPreviewBox = ({
  thing,
  maxHeight,
  fallback,
  schemaRender
}: {
  thing: ThingsThing;
  maxHeight: string;
  fallback: React.ReactNode;
  schemaRender?: Record<string, unknown> | null;
}) => {
  if (isFolder(thing) || thing.appData || thing.libraryArchivePresentation === 'metadata') return <>{fallback}</>;
  if (fileMediaReference(thing)) return <ThingFilePreview thing={thing} thumbnail fallback={fallback} />;
  let body: React.ReactNode;
  if (schemaRender) {
    body = <SchemaTemplateRender crystal={thing.crystal || {}} template={schemaRender} />;
  } else {
    // component and action things pass WHOLE — the component kind renderer
    // resolves the template against savedArgs/defaults (raw crystal.render
    // would draw unresolved {tokens} and skip the ttAction fold), and the
    // action kind renderer matches on the whole-thing shape (a bare action
    // crystal has no kind/render key, so it would fall through to the
    // native tree instead of the ⚡ card)
    const source =
      thing.thingtime.includes('component') || thing.thingtime.includes('action')
        ? (thing as unknown as Record<string, unknown>)
        : previewSourceOf(thing);
    body = <RenderThing context={{ size: 'compact' }} fallback={fallback} thing={source} />;
  }
  return (
    <Box
      maxHeight={maxHeight}
      overflow="hidden"
      pointerEvents="none"
      position="relative"
      sx={{
        maskImage: 'linear-gradient(to bottom, black 82%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, black 82%, transparent 100%)'
      }}
      width="100%"
    >
      <ContentExecutionBoundary held={thing.executionHeld}>{body}</ContentExecutionBoundary>
    </Box>
  );
};

// Per-item actions the page implements; views only surface them. 'open' is
// single-click / the title link (folders navigate in place, every other kind
// opens its own page — thingsCore.thingLink); 'preview' is the explicit
// quick-look modal. Rename applies to kinds whose crystal carries a name.
export type ThingsItemAction =
  | 'pin' | 'unpin' | 'reorder-pins'
  | 'share-preview'
  | 'url-name'
  | 'copy-app'
  | 'history'
  | 'send-to-lopu'
  | 'open'
  | 'open-builder'
  | 'open-live'
  | 'preview'
  | 'inspect'
  | 'storage-placement'
  | 'paste-into'
  | 'rename'
  | 'edit'
  | 'edit-definition'
  | 'move'
  | 'archive'
  | 'restore'
  | 'share'
  | 'copy'
  | 'download'
  | 'download-archive'
  | 'share-download-link'
  | 'cut'
  | 'duplicate'
  | 'copyLink'
  | 'delete';

export type ThingsItemHandlers = {
  compact?: boolean;
  pinControlFor?: (thing: ThingsThing) => ThingPinControl | undefined;
  itemActions?: (thing: ThingsThing) => React.ReactNode;
  builderMode?: boolean;
  menuZIndex?: number;
  itemHref?: (thing: ThingsThing) => string;
  itemMenuFor?: (thing: ThingsThing) => ThingContextMenuModel;
  locationSearch?: string;
  clipboardCount?: number;
  ownerId?: string;
  selected: Set<string>;
  cutIds: Set<string>;
  isMobile: boolean;
  // Ordinary clicks open; modifier clicks select (range handled by the page).
  onItemClick: (thing: ThingsThing, event: React.MouseEvent) => void;
  onItemOpen: (thing: ThingsThing) => void;
  onItemToggle: (thing: ThingsThing) => void;
  onItemAction: (thing: ThingsThing, action: ThingsItemAction) => void;
  // right-click → the Thing Context Menu at the pointer (page-owned)
  onItemContextMenu: (thing: ThingsThing, event: React.MouseEvent) => void;
  // HTML5 drag-and-drop: dragging a selected thing drags the whole selection;
  // folders (and the tree/breadcrumbs) are drop targets. null = the root,
  // undefined dropTargetId = nothing hovered.
  onItemDragStart: (thing: ThingsThing, event: React.DragEvent) => void;
  onItemDragEnd: () => void;
  dropTargetId: string | null | undefined;
  onFolderDragOver: (folderId: string | null, event: React.DragEvent) => void;
  onFolderDragLeave: (folderId: string | null) => void;
  onFolderDrop: (folderId: string | null, event: React.DragEvent) => void;
};

export type ThingsDevicePresentation = {
	devices?: DeviceRuntimeState[];
	deviceCounts?: Record<string, { commands: number; approvals: number }>;
	selectedDeviceId?: string | null;
	deviceMenuId?: string | null;
	deviceFooter?: (state: DeviceRuntimeState) => React.ReactNode;
	deviceSetup?: React.ReactNode;
  devicePinControlFor?: (state: DeviceRuntimeState) => ThingPinControl | undefined;
	onDeviceSelect?: (deviceId: string) => void;
	onDeviceContextMenu?: (deviceId: string, event: React.MouseEvent) => void;
};

const PIN_DROP_SX = {
  '&[data-pin-drop-target="before"]': { boxShadow: 'inset 0 3px 0 var(--tt-accent, #f472b6)' },
  '&[data-pin-drop-target="after"]': { boxShadow: 'inset 0 -3px 0 var(--tt-accent, #f472b6)' }
};

const pendingCommandCount = (state: DeviceRuntimeState): number =>
	state.commands.filter((command) => ['queued', 'claimed', 'leased', 'running', 'streaming', 'needs-approval'].includes(command.status)).length;

const pendingApprovalCount = (state: DeviceRuntimeState): number => state.approvals.filter((approval) => approval.status === 'pending').length;

const noopDeviceSelect = () => {};


// Prop bags every view spreads on its item rows/tiles: drag source on every
// thing, drop target + highlight on folders. Desktop only — mobile keeps
// tap-to-open and cut/paste.
const dragSourceProps = (thing: ThingsThing, handlers: ThingsItemHandlers) =>
  handlers.isMobile || handlers.pinControlFor?.(thing)?.reordering
    ? {}
    : {
        draggable: true,
        onDragStart: (event: React.DragEvent) => handlers.onItemDragStart(thing, event),
        onDragEnd: () => handlers.onItemDragEnd()
      };

const dropTargetProps = (thing: ThingsThing, handlers: ThingsItemHandlers) =>
  !isFolder(thing) || handlers.isMobile || handlers.pinControlFor?.(thing)?.reordering
    ? {}
    : {
        onDragOver: (event: React.DragEvent) => handlers.onFolderDragOver(thing.id, event),
        onDragLeave: () => handlers.onFolderDragLeave(thing.id),
        onDrop: (event: React.DragEvent) => handlers.onFolderDrop(thing.id, event)
      };

const dropHighlight = (thing: ThingsThing, handlers: ThingsItemHandlers) =>
  handlers.dropTargetId === thing.id
    ? {
        boxShadow: 'inset 0 0 0 2px var(--tt-accent, #f472b6)',
        background: 'var(--tt-accent-soft, rgba(244, 114, 182, 0.14))'
      }
    : {};

// What "Open" opens, named per kind so the menu never promises a preview
// where a page will appear.

// Titles retain real hrefs for keyboard and middle-click navigation. Modifier
// clicks use the same selection path as the surrounding tile or row.
const handleItemClick = (thing: ThingsThing, handlers: ThingsItemHandlers, event: React.MouseEvent, onOpen?: () => void) => {
  if (handlers.pinControlFor?.(thing)?.reordering) { event.preventDefault(); return; }
  const intent = browseClickIntent(event);
  if (intent === 'native') return;
  event.preventDefault();
  if (intent === 'ignore') return;
  if (intent === 'select') handlers.onItemClick(thing, event);
  else if (onOpen) onOpen();
  else handlers.onItemOpen(thing);
};

const TitleLink = ({
  thing,
  handlers,
  onOpen,
  ...textProps
}: {
  thing: ThingsThing;
  handlers: ThingsItemHandlers;
  onOpen?: () => void;
} & TextProps) => thing.libraryArchivePresentation === 'metadata' ? (
  <Text {...textProps}>{thingDisplayName(thing)}</Text>
) : (
  <Text
    as={Link}
    _focusVisible={{ outline: '2px solid var(--tt-accent, #f472b6)', outlineOffset: '2px', borderRadius: '4px' }}
    _hover={{ textDecoration: 'underline' }}
    data-testid="thing-title-link"
    draggable={false}
    onClick={(event: React.MouseEvent) => {
      event.stopPropagation();
      handleItemClick(thing, handlers, event, onOpen);
    }}
    onDoubleClick={(event: React.MouseEvent) => event.stopPropagation()}
    to={handlers.itemHref?.(thing) || (thing.inode ? `/things?files=${encodeURIComponent(thing.inode.deviceId)}&path=${encodeURIComponent(thing.inode.type === 'folder' ? thing.inode.path : thing.inode.path.split('/').slice(0, -1).join('/'))}` : thingBrowseHref(thing, handlers.locationSearch, handlers.ownerId))}
    {...textProps}
  >
    {thingDisplayName(thing)}
  </Text>
);

export const ItemMenu = ({ thing, handlers }: { thing: ThingsThing; handlers: ThingsItemHandlers }) => (
  <Box className="thing-item-controls" data-visible={handlers.pinControlFor?.(thing)?.pinned || undefined} display="inline-flex" alignItems="center" flexShrink={0}>
  <ThingPinControls control={handlers.pinControlFor?.(thing)?.reordering ? undefined : handlers.pinControlFor?.(thing)} />
  <ThingActionMenuButton label={`${thingDisplayName(thing)} actions`} zIndex={handlers.menuZIndex} identity={`${handlers.ownerId}:${thing.id}`}
    model={handlers.itemMenuFor?.(thing) || buildThingsItemMenu({ thing, ownerId: handlers.ownerId, locationSearch: handlers.locationSearch,
      actCount: handlers.selected.has(thing.id) ? Math.max(1, handlers.selected.size) : 1,
      clipboardCount: handlers.clipboardCount || 0 })}
    onAction={({ action }) => handlers.onItemAction(thing, (action.command === 'copy-link' ? 'copyLink' : action.command) as ThingsItemAction)} />
  </Box>
);

export const ItemSelection = ({ thing, handlers }: { thing: ThingsThing; handlers: ThingsItemHandlers }) => (
  <Box className="thing-item-controls" data-visible={handlers.selected.has(thing.id) || undefined}
    display="inline-flex" flexShrink={0} onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    <Checkbox aria-label={`Select ${thingDisplayName(thing)}`} colorScheme="pink" isChecked={handlers.selected.has(thing.id)}
      onChange={() => handlers.onItemToggle(thing)} size="sm" />
  </Box>
);

const DeviceControls = ({ state, selected, menuOpen, onSelect, onContextMenu, pinControl }: {
  state: DeviceRuntimeState; selected: boolean; menuOpen: boolean; onSelect?: (id: string) => void;
  onContextMenu?: (id: string, event: React.MouseEvent) => void;
  pinControl?: ThingPinControl;
}) => (
  <Flex className="thing-item-controls" data-visible={selected || menuOpen || pinControl?.pinned || undefined} position="absolute" right={2} top={2} alignItems="center" gap={2}
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    <ThingPinControls control={pinControl?.reordering ? undefined : pinControl} />
    {!pinControl?.reordering && <Checkbox aria-label={`Select ${state.summary?.name || 'device'}`} colorScheme="pink" isChecked={selected} onChange={() => onSelect?.(state.deviceId)} size="sm" />}
    {onContextMenu && !pinControl?.reordering && <IconButton aria-label={`${state.summary?.name || 'Device'} actions`} aria-haspopup="menu" aria-expanded={menuOpen} icon={<MoreHorizontal size={16} />}
      size="xs" variant="ghost" onClick={event => onContextMenu(state.deviceId, event)} />}
  </Flex>
);

const selectionStyles = (selected: boolean) =>
  selected
    ? {
        background: 'var(--tt-accent-soft, rgba(244, 114, 182, 0.08))'
      }
    : {};

const KindChip = ({ thing }: { thing: ThingsThing }) => (
	<Text color="var(--tt-muted, #9a9aa6)" fontFamily="var(--tt-font-mono, monospace)" fontSize="10px" textTransform="uppercase">
    {isBuilderApp(thing) ? 'app' : isAppDataFolder(thing) ? 'app data' : primaryKindOf(thing)}
  </Text>
);

const ThingIconDisplay = ({ thing, size = 34 }: { thing: ThingsThing; size?: number }) =>
  !thing.appData && isBuilderApp(thing) && typeof thing.crystal.iconUrl === 'string' && thing.crystal.iconUrl
    ? <Image alt="" src={thing.crystal.iconUrl} boxSize={`${size}px`} borderRadius="8px" objectFit="cover" />
    : <Text fontSize={`${size}px`} lineHeight="1.1">{thingIcon(thing)}</Text>;

const VisibilityChip = ({ thing }: { thing: ThingsThing }) => {
  const meta = VISIBILITY_META[thing.visibility] || VISIBILITY_META.private;
  return (
    <Text color="var(--tt-muted, #9a9aa6)" fontSize="11px" title={meta.label} whiteSpace="nowrap">
      {meta.icon} {meta.label}
    </Text>
  );
};

// ---------------------------------------------------------------------------
// Grid view — Drive-style tiles ('name') that become a gallery in 'preview'.

export const ThingsGridView = ({
  leading,
  singleColumn = false,
  items,
  handlers,
  displayMode,
	schemaRenderFor,
	devices = [],
	deviceCounts = {},
	selectedDeviceId = null,
	deviceMenuId = null,
	onDeviceSelect,
	onDeviceContextMenu,
	deviceFooter,
	deviceSetup,
  devicePinControlFor
}: {
  singleColumn?: boolean;
  items: ThingsThing[];
  handlers: ThingsItemHandlers;
  displayMode: ThingsDisplayMode;
  schemaRenderFor?: SchemaRenderLookup;
  /** Rendered as the first tile, before devices and items (the add card). */
  leading?: React.ReactNode;
} & ThingsDevicePresentation) => (
	<Grid gap={3} templateColumns={singleColumn ? 'minmax(0, 1fr)' : `repeat(auto-fill, minmax(min(100%, ${displayMode === 'preview' ? '230px' : handlers.compact ? '110px' : '150px'}), 1fr))`}>
		{leading}
		{devices.map((state) =>
			state.summary ? (
				<Box key={`device:${state.deviceId}`} minWidth={0} data-pin-id={devicePinControlFor?.(state)?.pinned ? state.deviceId : undefined} sx={PIN_DROP_SX}>
					<DeviceCard
					device={state.summary}
					controls={<DeviceControls pinControl={devicePinControlFor?.(state)} state={state} menuOpen={deviceMenuId === state.deviceId} selected={selectedDeviceId === state.deviceId} onSelect={onDeviceSelect} onContextMenu={onDeviceContextMenu} />}
					onSelect={onDeviceSelect || noopDeviceSelect}
					onContextMenu={onDeviceContextMenu}
					pendingApprovalCount={deviceCounts[state.deviceId]?.approvals ?? pendingApprovalCount(state)}
					pendingCommandCount={deviceCounts[state.deviceId]?.commands ?? pendingCommandCount(state)}
					selected={selectedDeviceId === state.deviceId}
					snapshot={state.snapshot}
				/>
					{devicePinControlFor?.(state)?.reordering && <Flex justifyContent="center" paddingY={1}><ThingPinControls control={devicePinControlFor(state)} /></Flex>}
          {deviceFooter?.(state)}
				</Box>
			) : null
		)}
    {deviceSetup}
    {items.map((thing) => {
      const selected = handlers.selected.has(thing.id);
      const iconBlock = <ThingIconDisplay thing={thing} />;
      const thumbnail = !thing.appData && fileMediaReference(thing) ? <ThingFilePreview thing={thing} thumbnail fallback={iconBlock} /> : iconBlock;
      return (
        <Flex
          key={thing.id}
          {...CARD_STYLES}
          {...selectionStyles(selected)}
          {...dragSourceProps(thing, handlers)}
          {...dropTargetProps(thing, handlers)}
          {...dropHighlight(thing, handlers)}
          alignItems="center"
          cursor="pointer"
          data-thing-id={thing.id}
          data-pin-id={handlers.pinControlFor?.(thing)?.pinned ? thing.id : undefined}
          direction="column"
          gap={1}
          onClick={(event) => handleItemClick(thing, handlers, event)}
          onContextMenu={(event) => handlers.onItemContextMenu(thing, event)}
          opacity={handlers.cutIds.has(thing.id) ? 0.45 : 1}
          padding={3}
          position="relative"
          role="group"
          sx={{ ...PIN_DROP_SX, ...BROWSE_CONTROLS_SX, paddingTop: '44px', '@media (hover: none), (pointer: coarse)': {
            ...BROWSE_CONTROLS_SX['@media (hover: none), (pointer: coarse)'], paddingTop: '56px'
          } }}
          transition="box-shadow 120ms ease, background 120ms ease"
          userSelect="none"
        >
          <Box position="absolute" left={2} top={2}>
            <ItemSelection handlers={handlers} thing={thing} />
          </Box>
          <Box position="absolute" right={1} top={1}>
            <ItemMenu handlers={handlers} thing={thing} />
          </Box>
          {displayMode === 'preview' ? (
            <Box width="100%">
							<ThingPreviewBox fallback={iconBlock} maxHeight="150px" schemaRender={schemaRenderFor?.(thing) || null} thing={thing} />
            </Box>
          ) : (
            thumbnail
          )}
          <TitleLink fontSize="13px" fontWeight={600} handlers={handlers} noOfLines={2} textAlign="center" thing={thing} wordBreak="break-word" />
          {isBuilderApp(thing) && typeof thing.crystal.description === 'string' && thing.crystal.description ?
            <Text color="var(--tt-muted, #9a9aa6)" fontSize="12px" noOfLines={2} textAlign="center">{thing.crystal.description}</Text> : null}
          <Flex alignItems="center" gap={2}>
            <KindChip thing={thing} />
            <Text color="var(--tt-faint, #b6b6c0)" fontSize="10px">
              {formatWhen(thing.updatedAt)}
            </Text>
          </Flex>
          {handlers.builderMode && isBuilderApp(thing) && <Flex gap={2} wrap="wrap" justifyContent="center" onClick={event => event.stopPropagation()}>
            <Button as={Link} to={thingBuilderHref(thing, handlers.ownerId) || `/builder?folder=${encodeURIComponent(thing.id)}&kind=all`} size="sm" variant="outline">Browse</Button>
            {thing.author?.id === handlers.ownerId && <Button size="sm" variant="ghost" onClick={() => handlers.onItemAction(thing, 'edit')}>Edit app</Button>}
          </Flex>}
          <RecordingThingTranscript thing={thing} />
          {handlers.pinControlFor?.(thing)?.reordering && <ThingPinControls control={handlers.pinControlFor(thing)} />}
          {handlers.itemActions && <Box width="100%" onClick={event => event.stopPropagation()}>{handlers.itemActions(thing)}</Box>}
        </Flex>
      );
    })}
  </Grid>
);

// ---------------------------------------------------------------------------
// List view — the columns layout (name, kind, audience, tags, updated).

export const ThingsListView = ({
  leading,
  items,
  handlers,
  onToggleAll,
  allSelected,
  hideHeader = false,
  displayMode,
	schemaRenderFor,
	devices = [],
	deviceCounts = {},
	selectedDeviceId = null,
	deviceMenuId = null,
	onDeviceSelect,
	onDeviceContextMenu,
	deviceFooter,
	deviceSetup,
  devicePinControlFor
}: {
  items: ThingsThing[];
  handlers: ThingsItemHandlers;
  onToggleAll: () => void;
  allSelected: boolean;
  hideHeader?: boolean;
  displayMode: ThingsDisplayMode;
  schemaRenderFor?: SchemaRenderLookup;
  /** Rendered above the list (the add card). */
  leading?: React.ReactNode;
} & ThingsDevicePresentation) => (
	<Flex direction="column" gap={(devices.length && items.length) || leading ? 3 : 0}>
		{leading}
		{devices.length ? (
			<Box {...CARD_STYLES} overflow="hidden" padding={0}>
				{devices.map((state) =>
					state.summary ? (
						<Box key={`device:${state.deviceId}`} minWidth={0} data-pin-id={devicePinControlFor?.(state)?.pinned ? state.deviceId : undefined} sx={PIN_DROP_SX}>
							<DeviceListRow
							device={state.summary}
							controls={<DeviceControls pinControl={devicePinControlFor?.(state)} state={state} menuOpen={deviceMenuId === state.deviceId} selected={selectedDeviceId === state.deviceId} onSelect={onDeviceSelect} onContextMenu={onDeviceContextMenu} />}
							onSelect={onDeviceSelect || noopDeviceSelect}
					onContextMenu={onDeviceContextMenu}
							pendingApprovalCount={deviceCounts[state.deviceId]?.approvals ?? pendingApprovalCount(state)}
							pendingCommandCount={deviceCounts[state.deviceId]?.commands ?? pendingCommandCount(state)}
							selected={selectedDeviceId === state.deviceId}
							snapshot={state.snapshot}
						/>
							{devicePinControlFor?.(state)?.reordering && <Flex justifyContent="center" paddingY={1}><ThingPinControls control={devicePinControlFor(state)} /></Flex>}
          {deviceFooter?.(state)}
						</Box>
					) : null
				)}
			</Box>
		) : null}
		{deviceSetup}
		{items.length ? (
  <Box {...CARD_STYLES} overflow="hidden">
    {!hideHeader && <Flex
      alignItems="center"
      borderBottom="1px solid var(--tt-border-light, #f0f0f2)"
      color="var(--tt-muted, #9a9aa6)"
      fontFamily="var(--tt-font-mono, monospace)"
      fontSize="10px"
      gap={3}
      paddingX={3}
      paddingY={2}
      textTransform="uppercase"
    >
      <Checkbox
        colorScheme="pink"
        isChecked={allSelected && items.length > 0}
        isIndeterminate={!allSelected && handlers.selected.size > 0}
        onChange={onToggleAll}
        size="sm"
      />
      <Text flex="1">Name</Text>
      <Text display={handlers.compact ? 'none' : ['none', 'block']} width="70px">
        Kind
      </Text>
      <Text display={handlers.compact ? 'none' : ['none', 'block']} width="90px">
        Audience
      </Text>
      <Text display={handlers.compact ? 'none' : ['none', null, 'block']} flex="0.7">
        Tags
      </Text>
      <Text display={handlers.compact ? 'none' : undefined} textAlign="right" width="72px">
        Updated
      </Text>
      <Box width="24px" />
    </Flex>}
    {items.map((thing) => {
      const selected = handlers.selected.has(thing.id);
      return (
        <Flex
          key={thing.id}
          background={selected ? 'var(--tt-accent-soft, rgba(244, 114, 182, 0.08))' : 'transparent'}
          {...dragSourceProps(thing, handlers)}
          {...dropTargetProps(thing, handlers)}
          {...dropHighlight(thing, handlers)}
          borderBottom="1px solid var(--tt-border-light, #f0f0f2)"
          cursor="pointer"
          data-thing-id={thing.id}
          data-pin-id={handlers.pinControlFor?.(thing)?.pinned ? thing.id : undefined}
          direction="column"
          onClick={(event) => handleItemClick(thing, handlers, event)}
          onContextMenu={(event) => handlers.onItemContextMenu(thing, event)}
          opacity={handlers.cutIds.has(thing.id) ? 0.45 : 1}
          paddingX={3}
          paddingY={2}
          sx={{ ...PIN_DROP_SX, ...BROWSE_CONTROLS_SX, '&:last-of-type': { borderBottom: 'none' } }}
          userSelect="none"
        >
        <Flex alignItems="center" gap={3}>
          <ItemSelection handlers={handlers} thing={thing} />
          <Flex alignItems="center" flex="1" gap={2} minWidth={0}>
            <ThingIconDisplay thing={thing} size={16} />
            <TitleLink fontSize="13px" fontWeight={500} handlers={handlers} noOfLines={1} thing={thing} wordBreak="break-all" />
            {isFolder(thing) && <ChevronRight color="var(--tt-faint, #b6b6c0)" size={13} />}
          </Flex>
          <Box display={handlers.compact ? 'none' : ['none', 'block']} width="70px">
            <KindChip thing={thing} />
          </Box>
          <Box display={handlers.compact ? 'none' : ['none', 'block']} width="90px">
            <VisibilityChip thing={thing} />
          </Box>
          <Flex display={handlers.compact ? 'none' : ['none', null, 'flex']} flex="0.7" gap={1} minWidth={0} overflow="hidden">
            {thing.tags.slice(0, 3).map((tag) => (
              <Text
                key={tag}
                background="var(--tt-surface-alt, #f5f5f7)"
                borderRadius="999px"
                color="var(--tt-text, #26262b)"
                fontSize="10px"
                paddingX={2}
                whiteSpace="nowrap"
              >
                #{tag}
              </Text>
            ))}
          </Flex>
          <Text display={handlers.compact ? 'none' : undefined} color="var(--tt-faint, #b6b6c0)" fontSize="11px" textAlign="right" whiteSpace="nowrap" width="72px">
            {formatWhen(thing.updatedAt)}
          </Text>
          <ItemMenu handlers={handlers} thing={thing} />
        </Flex>
        {displayMode === 'preview' && !isFolder(thing) && (
          <Box marginLeft="44px" marginTop={2}>
									<ThingPreviewBox fallback={null} maxHeight="120px" schemaRender={schemaRenderFor?.(thing) || null} thing={thing} />
          </Box>
        )}
        <RecordingThingTranscript thing={thing} />
        {handlers.pinControlFor?.(thing)?.reordering && <ThingPinControls control={handlers.pinControlFor(thing)} />}
          {handlers.itemActions && <Box width="100%" onClick={event => event.stopPropagation()}>{handlers.itemActions(thing)}</Box>}
        </Flex>
      );
    })}
  </Box>
		) : null}
	</Flex>
);

// ---------------------------------------------------------------------------
// Columns view — Finder-style Miller columns. Each column lists one folder;
// opening a folder in column N reveals its children in column N+1.

export const ThingsColumnsView = ({
  path,
  itemsFor,
  handlersForFolder,
  pinnedForFolder,
  hasPinnedForFolder,
  activeFolderAt,
  onOpenFolderAt,
  onNewFolder,
  handlers,
  displayMode,
	schemaRenderFor,
	devices = [],
	deviceCounts = {},
	selectedDeviceId = null,
	deviceMenuId = null,
	onDeviceSelect,
	onDeviceContextMenu,
	deviceFooter,
	deviceSetup,
  devicePinControlFor,
  leading
}: {
  // folder ids by depth; index 0 is always null (the root)
  path: (string | null)[];
  itemsFor: (folderId: string | null) => ThingsThing[] | undefined;
  handlersForFolder?: (folderId: string | null) => ThingsItemHandlers;
  pinnedForFolder?: (folderId: string | null) => React.ReactNode;
  hasPinnedForFolder?: (folderId: string | null) => boolean;
  activeFolderAt: (depth: number) => string | null;
  onOpenFolderAt: (depth: number, folderId: string) => void;
  handlers: ThingsItemHandlers;
  onNewFolder?: (parentId: string | null) => void;
  displayMode: ThingsDisplayMode;
  schemaRenderFor?: SchemaRenderLookup;
  /** Rendered first in the root column, before devices and items (the add card). */
  leading?: React.ReactNode;
} & ThingsDevicePresentation) => (
	<Flex {...CARD_STYLES} alignItems="stretch" minHeight="320px" overflowX="auto" padding={0} sx={{ WebkitOverflowScrolling: 'touch' }}>
    {path.map((folderId, depth) => {
      const items = itemsFor(folderId);
      const columnHandlers = handlersForFolder?.(folderId) || handlers;
      const nextActive = activeFolderAt(depth);
      return (
        <Flex
          key={`${depth}-${folderId || 'root'}`}
          data-pin-parent={folderId || ''}
          borderRight="1px solid var(--tt-border-light, #f0f0f2)"
          direction="column"
          flexShrink={0}
          maxHeight="60vh"
          overflowY="auto"
          paddingY={1}
          sx={{ '&:last-of-type': { borderRight: 'none' } }}
          width={['85vw', '260px']}
        >
					{depth === 0 && leading ? <Box paddingX={2} paddingY={1}>{leading}</Box> : null}
					{depth === 0
						? devices.map((state) =>
								state.summary ? (
									<Box key={`device:${state.deviceId}`} minWidth={0} data-pin-id={devicePinControlFor?.(state)?.pinned ? state.deviceId : undefined} sx={PIN_DROP_SX}>
										<DeviceListRow
										device={state.summary}
										controls={<DeviceControls pinControl={devicePinControlFor?.(state)} state={state} menuOpen={deviceMenuId === state.deviceId} selected={selectedDeviceId === state.deviceId} onSelect={onDeviceSelect} onContextMenu={onDeviceContextMenu} />}
										onSelect={onDeviceSelect || noopDeviceSelect}
					onContextMenu={onDeviceContextMenu}
										pendingApprovalCount={deviceCounts[state.deviceId]?.approvals ?? pendingApprovalCount(state)}
										pendingCommandCount={deviceCounts[state.deviceId]?.commands ?? pendingCommandCount(state)}
										selected={selectedDeviceId === state.deviceId}
										snapshot={state.snapshot}
									/>
										{devicePinControlFor?.(state)?.reordering && <Flex justifyContent="center" paddingY={1}><ThingPinControls control={devicePinControlFor(state)} /></Flex>}
          {deviceFooter?.(state)}
									</Box>
								) : null
						  )
						: null}
          {depth === 0 ? deviceSetup : null}
          {pinnedForFolder?.(folderId)}
          {(items || []).map((thing) => {
            const selected = columnHandlers.selected.has(thing.id);
            const folder = isFolder(thing);
            const isOpenPath = folder && nextActive === thing.id;
            return (
              <Flex
                key={thing.id}
								background={isOpenPath ? 'var(--tt-surface, #fafafb)' : selected ? 'var(--tt-accent-soft, rgba(244, 114, 182, 0.08))' : 'transparent'}
                {...dragSourceProps(thing, columnHandlers)}
                {...dropTargetProps(thing, columnHandlers)}
                {...dropHighlight(thing, columnHandlers)}
                cursor="pointer"
                data-thing-id={thing.id}
          data-pin-id={columnHandlers.pinControlFor?.(thing)?.pinned ? thing.id : undefined}
                direction="column"
                onClick={(event) => handleItemClick(thing, columnHandlers, event, folder && !thingBuilderHref(thing, columnHandlers.ownerId) ? () => onOpenFolderAt(depth, thing.id) : undefined)}
                sx={{ ...PIN_DROP_SX, ...BROWSE_CONTROLS_SX }}
                onContextMenu={(event) => columnHandlers.onItemContextMenu(thing, event)}
                opacity={columnHandlers.cutIds.has(thing.id) ? 0.45 : 1}
                paddingX={3}
                paddingY="6px"
                userSelect="none"
              >
                <Flex alignItems="center" gap={2}>
                  <ItemSelection handlers={columnHandlers} thing={thing} />
                  <ThingIconDisplay thing={thing} size={14} />
                  <TitleLink
                    flex="1"
                    fontSize="13px"
                    handlers={columnHandlers}
                    noOfLines={1}
                    onOpen={folder && !thingBuilderHref(thing, columnHandlers.ownerId) ? () => onOpenFolderAt(depth, thing.id) : undefined}
                    thing={thing}
                    wordBreak="break-all"
                  />
                  <ItemMenu handlers={columnHandlers} thing={thing} />
                  {folder && <ChevronRight color="var(--tt-faint, #b6b6c0)" size={13} />}
                </Flex>
                {displayMode === 'preview' && !folder && (
                  <Box marginLeft="24px" marginTop={1}>
										<ThingPreviewBox fallback={null} maxHeight="90px" schemaRender={schemaRenderFor?.(thing) || null} thing={thing} />
                  </Box>
                )}
                <RecordingThingTranscript thing={thing} />
                {columnHandlers.pinControlFor?.(thing)?.reordering && <ThingPinControls control={columnHandlers.pinControlFor(thing)} />}
          {columnHandlers.itemActions && <Box width="100%" onClick={event => event.stopPropagation()}>{columnHandlers.itemActions(thing)}</Box>}
              </Flex>
            );
          })}
					{items && !items.length && !hasPinnedForFolder?.(folderId) && !(depth === 0 && devices.length) && (
            <Text color="var(--tt-faint, #b6b6c0)" fontSize="12px" paddingX={3} paddingY={2}>
              Empty ✨
            </Text>
          )}
          {!items && (
            <Text color="var(--tt-faint, #b6b6c0)" fontSize="12px" paddingX={3} paddingY={2}>
              Loading…
            </Text>
          )}
          {onNewFolder && <Button size="sm" variant="ghost" flexShrink={0} justifyContent="flex-start" mx={2} mt={1} onClick={() => onNewFolder(folderId)}>New folder +</Button>}
        </Flex>
      );
    })}
  </Flex>
);
