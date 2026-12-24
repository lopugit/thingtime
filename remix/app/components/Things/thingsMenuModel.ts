// Right-click menu models for /things — built on the design-system Thing
// Context Menu grammar (contextMenuModel.ts), so the Drive surface gets the
// same drill-down window, keyboard handling, and presentation code as the
// Thingtime tree instead of a second menu implementation.
//
// Two models: one for right-clicking a thing (acts on the selection when the
// target is part of it), one for right-clicking the background (create /
// paste / arrange / select). Every leaf fires a command the page dispatches.

import type {
  ThingContextMenuModel,
  ThingContextSubmenu
} from '~/components/Thingtime/ContextMenu/contextMenuModel';
import { canOfferRecordingHandoff } from '../Lopu/recordingThingHandoff';
import { archiveNounForKinds, buildArchiveMenuSection } from '../Attachments/attachmentArchiveActions';
import { buildThingEntityMenu } from '../Thingtime/ContextMenu/thingEntityMenu';
import { builderThingMenuSections } from '../Thingtime/ContextMenu/builderThingMenu';
import { deviceSyncedFilesHref } from '../Devices/deviceSyncNavigation';
import { deviceSyncPageHref, deviceThingsPageHref } from '../Devices/deviceNavigation';
import { isCopyableApp } from '../Builder/copyApp';
import { thingBrowseHref } from './thingsLocation';
import { thingStorageHref } from './thingStorageNavigation';

import {
  THINGS_GROUP_OPTIONS,
  THINGS_SORT_OPTIONS,
  type ThingsDisplayMode,
  type ThingsGroupBy,
  type ThingsSort,
  type ThingsThing,
  type ThingsView,
  isDuplicable,
  isFolder,
  primaryKindOf
} from './thingsCore';

// "Copy 4 things" when acting on a multi-selection, plain verb otherwise
const countLabel = (verb: string, count: number) => (count > 1 ? `${verb} ${count} things` : verb);

export type ThingsItemMenuArgs = {
  thing: ThingsThing;
  // how many things the action will touch (1 unless the target is inside a
  // bigger selection)
  actCount: number;
  clipboardCount: number;
  ownerId?: string;
  locationSearch?: string;
  builderMode?: boolean;
  dataPlane?: string | null;
  libraryAction?: 'archive' | 'restore';
  allowCreation?: boolean;
  pinState?: { pinned: boolean; disabled?: boolean };
};

export const buildThingsItemMenu = ({ thing, actCount, clipboardCount, ownerId, locationSearch, builderMode, dataPlane, libraryAction, allowCreation = true, pinState }: ThingsItemMenuArgs): ThingContextMenuModel => {
  const pinActions = pinState ? { [pinState.pinned ? 'unpin' : 'pin']: { disabled: pinState.disabled }, 'reorder-pins': { disabled: pinState.disabled } } : {};
  if (thing.id.startsWith('timeline-folder-')) return buildThingEntityMenu({ ...pinActions, open: { href: thingBrowseHref(thing, locationSearch, ownerId) }, 'copy-link': true });
  if (thing.libraryArchivePresentation === 'metadata') return buildThingEntityMenu(
    { ...pinActions, ...(libraryAction ? { [libraryAction]: { label: countLabel(libraryAction === 'archive' ? 'Archive' : 'Restore', actCount), hint: 'Private library placement; content stays in its original conversation or audience' } } : {}) },
    [], actCount === 1 ? thing.id : undefined);
  const folder = isFolder(thing);
  const archive = thing.thingtime.length === 1 && thing.thingtime[0] === 'chat-archive';
  const bulkHint = actCount > 1 ? `Applies to ${actCount} selected Things` : undefined;
  // "Download all files" (one ZIP) + its share link: folders enumerate server-side,
  // so the count is unknown here; the page probes the manifest before saving.
  const archiveNoun = archive ? null : archiveNounForKinds(thing.thingtime);
  const files = archiveNoun ? buildArchiveMenuSection({ fileCount: null, noun: archiveNoun, bulk: actCount > 1 }) : null;
  return buildThingEntityMenu({
    ...pinActions,
    'storage-placement': actCount === 1 && !!ownerId && thing.author?.id === ownerId && { href: thingStorageHref(thing.id, { archive, dataPlane, fromThings: true }) },
    history: actCount === 1 && !!ownerId && thing.author?.id === ownerId,
    open: { href: thingBrowseHref(thing, locationSearch, ownerId) }, inspect: !archive && { href: `/thing/${encodeURIComponent(thing.id)}?from=things` }, 'copy-link': true, 'share-preview': actCount === 1,
    'url-name': !archive && actCount === 1 && !!ownerId && thing.author?.id === ownerId,
    'copy-app': allowCreation && actCount === 1 && isCopyableApp(thing),
    rename: actCount === 1 && (!ownerId || thing.author?.id === ownerId),
    share: !archive && { hint: bulkHint || (folder ? 'Audience for the folder — optionally everything inside' : undefined) },
    delete: !!ownerId && thing.author?.id === ownerId && { hint: bulkHint, kbd: '⌫' },
    ...(libraryAction ? { [libraryAction]: { label: countLabel(libraryAction === 'archive' ? 'Archive' : 'Restore', actCount), hint: bulkHint } } : {}),
    'send-to-lopu': actCount === 1 && canOfferRecordingHandoff(thing, ownerId)
  }, [
    ...builderThingMenuSections(thing, ownerId, actCount),
    ...(builderMode && thing.thingtime.includes('component') && actCount === 1 && thing.author?.id === ownerId
      ? [{ id: 'builder-definition', actions: [{ id: 'edit-definition', command: 'edit-definition', label: 'Edit definition', icon: '✏️', lucide: 'pencil' }] }]
      : []),
    ...(!folder && !archive ? [{ id: 'preview', actions: [{ id: 'preview', command: 'preview', label: 'Preview', icon: '👀', lucide: 'eye' }] }] : []),
    ...(files ? [files] : []),
    { id: 'organise', label: 'Organise', actions: [
      { id: 'move', command: 'move', label: `${countLabel('Move', actCount)} to…`, icon: '📁', lucide: 'folder-input' },
    ] },
    { id: 'clipboard', label: 'Clipboard', actions: [
      { id: 'copy', command: 'copy', label: countLabel('Copy', actCount), icon: '📋', lucide: 'copy', kbd: '⌘C',
        hint: folder ? 'Folders copy everything inside' : undefined },
      ...(allowCreation && !archive && isDuplicable(thing) ? [{ id: 'duplicate', command: 'duplicate', label: countLabel('Duplicate', actCount), icon: '🐑', lucide: 'copy-plus',
        hint: folder ? 'Duplicates the folder and everything inside' : undefined }] : []),
      { id: 'cut', command: 'cut', label: countLabel('Cut', actCount), icon: '✂️', lucide: 'scissors', kbd: '⌘X' },
      { id: 'download', command: 'download', label: `${countLabel('Download', actCount)}…`, icon: '📥', lucide: 'download' },
      // portable paste: the OS clipboard may hold a Thingtime transfer even when
      // this tab's clipboard is empty, so the entry stays enabled
      ...(folder && allowCreation ? [{ id: 'paste-into', command: 'paste-into', label: `Paste ${clipboardCount || ''} into folder`.replace('  ', ' '),
        icon: '📥', lucide: 'clipboard-paste', hint: 'Paste portable content from your clipboard' }] : [])
    ] }
  ], actCount === 1 ? thing.id : undefined);
};

export const buildThingsDeviceMenu = ({ deviceId, pinState, canDelete }: {
  deviceId: string;
  pinState?: { pinned: boolean };
  canDelete: boolean;
}): ThingContextMenuModel => buildThingEntityMenu({
  ...(pinState ? { [pinState.pinned ? 'unpin' : 'pin']: true, 'reorder-pins': true } : {}),
  delete: canDelete && { hint: 'Remove this device and revoke its Thingtime access' }
}, [{
  id: 'device-navigation',
  actions: [
    { id: 'open-device-page', label: 'Open device page', icon: '⚙️', lucide: 'maximize', href: deviceThingsPageHref(deviceId) },
    { id: 'open-device-settings', label: 'Quick view', icon: '⚙️', lucide: 'settings', command: 'inspect-device' },
    { id: 'open-device-sync', label: 'Folders & sync configs', icon: '🗂️', lucide: 'folder', href: deviceSyncPageHref(deviceId) },
    { id: 'show-device-folder', label: 'Show Folder', icon: '🗂️', lucide: 'folder', command: 'show-device-folder' },
    { id: 'open-device-files', label: 'Open synced files', icon: '🗂️', lucide: 'folder', href: deviceSyncedFilesHref(deviceId) }
  ]
}]);

export type ThingsBackgroundMenuArgs = {
  reorderPins?: boolean;
  libraryNavigation?: boolean;
  allowNewPage: boolean;
  allowCreation?: boolean;
  clipboardCount: number;
  itemCount: number;
  sort: ThingsSort;
  groupBy: ThingsGroupBy;
  view: ThingsView;
  displayMode: ThingsDisplayMode;
};

const sortSubmenu = (sort: ThingsSort): ThingContextSubmenu => ({
  title: 'Sort by',
  sections: [
    {
      id: 'sort-options',
      label: 'Order',
      actions: THINGS_SORT_OPTIONS.map((option) => ({
        id: `sort-${option.id}`,
        command: 'set-sort',
        payload: { sort: option.id },
        label: option.label,
        icon: option.icon,
        lucide: option.lucide,
        selected: sort === option.id
      }))
    }
  ]
});

const groupSubmenu = (groupBy: ThingsGroupBy): ThingContextSubmenu => ({
  title: 'Group by',
  sections: [
    {
      id: 'group-options',
      label: 'Grouping',
      actions: THINGS_GROUP_OPTIONS.map((option) => ({
        id: `group-${option.id}`,
        command: 'set-group',
        payload: { groupBy: option.id },
        label: option.label,
        icon: option.icon,
        lucide: option.lucide,
        selected: groupBy === option.id
      }))
    }
  ]
});

const viewSubmenu = (view: ThingsView, displayMode: ThingsDisplayMode, allowColumns: boolean): ThingContextSubmenu => ({
  title: 'View',
  sections: [
    {
      id: 'view-options',
      label: 'Layout',
      actions: [
        { id: 'view-grid', command: 'set-view', payload: { view: 'grid' }, label: 'Grid', icon: '🔲', lucide: 'layout-grid', selected: view === 'grid' },
        { id: 'view-list', command: 'set-view', payload: { view: 'list' }, label: 'List', icon: '📃', lucide: 'rows-3', selected: view === 'list' },
        ...(allowColumns ? [{ id: 'view-columns', command: 'set-view', payload: { view: 'columns' }, label: 'Columns', icon: '🪜', lucide: 'columns-3', selected: view === 'columns' }] : [])
      ]
    },
    {
      id: 'display-options',
      label: 'Show',
      actions: [
        { id: 'display-name', command: 'set-display', payload: { displayMode: 'name' }, label: 'Names', icon: '🏷️', lucide: 'tag', selected: displayMode === 'name' },
        { id: 'display-preview', command: 'set-display', payload: { displayMode: 'preview' }, label: 'Previews', icon: '👀', lucide: 'eye', selected: displayMode === 'preview' }
      ]
    }
  ]
});

export const buildThingsBackgroundMenu = ({
  allowCreation = true,
  reorderPins = false,
  libraryNavigation = false,
  allowNewPage,
  clipboardCount,
  itemCount,
  sort,
  groupBy,
  view,
  displayMode
}: ThingsBackgroundMenuArgs): ThingContextMenuModel => ({
  sections: [
    ...(allowCreation ? [{
      id: 'create',
      actions: [
        // Paste leads: a long press on empty space opens this menu to paste.
        {
          id: 'paste',
          command: 'paste',
          label: clipboardCount ? `Paste ${clipboardCount} here` : 'Paste',
          icon: '📥',
          lucide: 'clipboard-paste',
          kbd: '⌘V',
          hint: 'Paste Things, photos, files or text from your clipboard'
        },
        ...(allowNewPage ? [{ id: 'new-page', command: 'new-page', label: 'New page', icon: '📄', lucide: 'file' }] : []),
        { id: 'new-folder', command: 'new-folder', label: 'New folder…', icon: '📁', lucide: 'folder-plus' },
        { id: 'upload', command: 'upload', label: 'Attachments, files and folders…', icon: '📎', lucide: 'image', hint: 'Upload photos, media, files or a folder here' },
        { id: 'import', command: 'import', label: 'Import…', icon: '📥', lucide: 'upload' }
      ]
    }] : []),
    ...(libraryNavigation ? [{ id: 'library', label: 'Library', actions: [
      { id: 'lidar-scans', label: 'LiDAR scans', icon: '📐', lucide: 'scan', href: '/things?lidar=1' },
      { id: 'unfiled-files', label: 'Unfiled files', icon: '📁', lucide: 'folder', href: '/things?unfiled=attachments' }
    ] }] : []),
    {
      id: 'arrange',
      label: 'Arrange',
      actions: [
        ...(reorderPins ? [{ id: 'reorder-pins', command: 'reorder-pins', label: 'Reorder pins', icon: '📌', lucide: 'pin' }] : []),
        { id: 'sort-by', label: 'Sort by…', icon: '🔃', lucide: 'arrow-up-down', submenu: sortSubmenu(sort) },
        { id: 'group-by', label: 'Group by…', icon: '🗂️', lucide: 'layers', submenu: groupSubmenu(groupBy) },
        { id: 'view', label: 'View…', icon: '👁️', lucide: 'panels-top-left', submenu: viewSubmenu(view, displayMode, allowCreation) }
      ]
    },
    {
      id: 'select',
      actions: [
        {
          id: 'select-all',
          command: 'select-all',
          label: 'Select all',
          icon: '✅',
          lucide: 'square-check-big',
          kbd: '⌘A',
          disabled: !itemCount
        }
      ]
    }
  ]
});
