// Every persisted schema inherits these Thing actions. A presentation may add
// schema-specific controls, but must not redefine the base labels or verbs.
// These are UI hints, never authorization: the Things API checks each write.
export const THING_ACTIONS = {
  open: { id: 'open', command: 'open', label: 'Open Thing', icon: '🔎', lucide: 'external-link' },
  inspect: { id: 'inspect', command: 'inspect', label: 'View Thing data', icon: '💎', lucide: 'braces' },
  'storage-placement': { id: 'storage-placement', command: 'storage-placement', label: 'Storage settings', icon: '💾', lucide: 'hard-drive' },
  history: { id: 'history', command: 'history', label: 'History', icon: '🕰️', lucide: 'clock' },
  // Pausing stops CLIENT draft capture for one Thing on the viewer's devices (the
  // Builder page and definition editors); canonical server revisions keep recording.
  'pause-history': { id: 'pause-history', command: 'pause-history', label: 'Pause draft history', icon: '⏸️', lucide: 'pause' },
  'resume-history': { id: 'resume-history', command: 'resume-history', label: 'Resume draft history', icon: '▶️', lucide: 'play' },
  'copy-link': { id: 'copy-link', command: 'copy-link', label: 'Copy link', icon: '🔗', lucide: 'link' },
  download: { id: 'download', command: 'download', label: 'Download…', icon: '📥', lucide: 'download' },
  'share-preview': { id: 'share-preview', command: 'share-preview', label: 'Share link & customise preview', icon: '🖼️', lucide: 'image' },
  rename: { id: 'rename', command: 'rename', label: 'Rename', icon: '✏️', lucide: 'text-cursor-input' },
  edit: { id: 'edit', command: 'edit', label: 'Edit', icon: '✏️', lucide: 'pen-line' },
  share: { id: 'share', command: 'share', label: 'Share / permissions', icon: '🌐', lucide: 'share-2' },
  pin: { id: 'pin', command: 'pin', label: 'Pin', icon: '📌', lucide: 'pin', hint: 'Keep at the top of this parent path' },
  unpin: { id: 'unpin', command: 'unpin', label: 'Unpin', icon: '📌', lucide: 'pin-off', hint: 'Remove the pin from this parent path' },
  'reorder-pins': { id: 'reorder-pins', command: 'reorder-pins', label: 'Reorder pins', icon: '↕️', lucide: 'grip-vertical', hint: 'Arrange pinned Things in this parent path' },
  archive: { id: 'archive', command: 'archive', label: 'Archive', icon: '📦', lucide: 'package', hint: 'Hide in your Things library' },
  restore: { id: 'restore', command: 'restore', label: 'Restore', icon: '↩️', lucide: 'package-open', hint: 'Show in your Things library' },
  delete: { id: 'delete', command: 'delete', label: 'Delete', icon: '🗑️', lucide: 'trash-2', danger: true },
  'send-to-lopu': { id: 'send-to-lopu', command: 'send-to-lopu', label: 'Send to Lopu', icon: '🦄', lucide: 'send' }
} as const;

export type ThingActionId = keyof typeof THING_ACTIONS;
export const THING_ACTIONS_PATH = '/api/v1/things/actions';
export const THING_ACTIONS_REQUIREMENTS = { 'api.things-actions': '1.1.0' } as const;

export type ThingActionRequest = { id: string; action: 'send-to-lopu' | 'archive' | 'restore' };
export const parseThingActionRequest = (input: unknown): ThingActionRequest => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Choose a Thing action.');
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => key !== 'id' && key !== 'action') ||
      typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(value.id) || (typeof value.action !== 'string' || !['send-to-lopu', 'archive', 'restore'].includes(value.action)))
    throw new TypeError('Choose a supported Thing action and exact Thing ID.');
  return { id: value.id, action: value.action as ThingActionRequest['action'] };
};
