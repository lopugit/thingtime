import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';
import { draftRequest } from '~/drafts/draftClient';
import React from 'react';
import { PersistedThingMenu } from '~/components/Thingtime/ContextMenu/PersistedThingMenu';
import type { ThingContextSection } from '~/components/Thingtime/ContextMenu/contextMenuModel';
import { CIRCLE_META, type PublicPost, type PostVisibility } from './feedTypes';
import { ARCHIVE_DOWNLOAD_COMMAND, ARCHIVE_SHARE_COMMAND, buildArchiveMenuSection, type ArchiveNoun } from '~/components/Attachments/attachmentArchiveActions';

export type PostArchiveTarget = { id: string; fileCount: number; noun: ArchiveNoun };

// A post contributes its schema-specific actions to the parent Thing menu.
// Existing writers/moderation dialogs stay the authority for these actions.
export function PostThingMenu({ post, mediaThing, isOwner, canModerate, canReport, guestReport, flairs, onOpen, handlers, openHref, archive }: {
  post: PublicPost; mediaThing?: boolean; isOwner: boolean; canModerate: boolean; canReport: boolean; guestReport: boolean;
  flairs: Array<{ id: string; label: string; emoji?: string | null; modOnly?: boolean }> | null;
  onOpen: () => void; openHref: string;
  // the ZIP this card can offer: its own stored gallery, or (media pages) the
  // parent gallery the media belongs to — null when nothing is downloadable
  archive?: PostArchiveTarget | null;
  handlers: { rename?: (title: string) => void; edit: () => void; delete: () => void; privacy: (value: PostVisibility) => void; report: () => void;
    remove: () => void; moderate: (action: string, extra?: Record<string, unknown>) => void; flair: (id: string | null) => void;
    width?: (next: 'full' | null) => void;
    design?: () => void;
    designView?: { shown: boolean; toggle: () => void };
    downloadArchive?: () => void; shareDownloadLink?: () => void };
}) {
  const user = useCurrentUser(), lopu = useLopu();
  const [savingTemplate, setSavingTemplate] = React.useState(false);
  const templateId = React.useRef<string | null>(null);
  const saveTemplate = async () => {
    if (!user || savingTemplate) return;
    setSavingTemplate(true);
    templateId.current ||= crypto.randomUUID();
    try {
      await draftRequest(user.id, { operation: 'from-post', postId: post.id, id: templateId.current });
      lopu({ title: 'Saved as a reusable template 📋', description: 'Find it under Load drafts & templates when making a post.', status: 'success' });
      templateId.current = null;
    } catch (error) { lopu({ title: (error as Error).message, status: 'error' }); }
    finally { setSavingTemplate(false); }
  };
  const extensions: ThingContextSection[] = [];
  if (user && !mediaThing && !post.thingtime.includes('comment')) extensions.push({ id: 'templates', actions: [{ id: 'save-template', command: 'save-template', label: savingTemplate ? 'Saving template…' : 'Save as template', icon: '📋', disabled: savingTemplate }] });
  // Owner choice: span the page's content area so an interactive Thing or wide
  // media gets the whole window (crystal.width, see Feed/postWidth.ts).
  // Appearance… opens the design picker (PostDesignDialog), which also has it.
  if (isOwner && (handlers.width || handlers.design) && !mediaThing && !post.thingtime.includes('comment')) extensions.push({ id: 'width', actions: [
    ...(handlers.width ? [{ id: 'width', command: 'width', label: post.width === 'full' ? 'Show at column width' : 'Show full width', icon: '↔️' }] : []),
    ...(handlers.design ? [{ id: 'design', command: 'design', label: 'Appearance…', icon: '🎨' }] : [])
  ] });
  // Every viewer: this card only, until it is unmounted.
  if (handlers.designView) extensions.push({ id: 'design-view', actions: [{ id: 'design-view', command: 'design-view', label: handlers.designView.shown ? 'Show standard card' : 'Show the design', icon: '🃏' }] });
  const files = archive ? buildArchiveMenuSection({ fileCount: archive.fileCount, noun: archive.noun }) : null;
  if (files) extensions.push(files);
  const privacy: ThingContextSection = { id: 'privacy', label: 'Privacy', actions: (Object.keys(CIRCLE_META) as PostVisibility[]).map(value => ({
    id: `privacy-${value}`, command: 'privacy', payload: value, label: CIRCLE_META[value].label, icon: CIRCLE_META[value].emoji, selected: post.visibility === value
  })) };
  if (canReport || guestReport) extensions.push({ id: 'report', actions: [{ id: 'report', command: 'report', label: 'Report to moderators', icon: '🚩' }] });
  if (!mediaThing && post.subspace && (isOwner || canModerate)) {
    if (canModerate) extensions.push({ id: 'moderation', label: 'Moderation', actions: [
      { id: post.subspaceMod?.removed ? 'approve' : 'remove', command: post.subspaceMod?.removed ? 'approve' : 'remove', label: post.subspaceMod?.removed ? 'Approve' : 'Remove', icon: '🧹' },
      { id: 'pin', command: post.subspaceMod?.pinned ? 'unpin' : 'pin', label: post.subspaceMod?.pinned ? 'Unpin' : 'Pin', icon: '📌' },
      { id: 'lock', command: post.subspaceMod?.locked ? 'unlock' : 'lock', label: post.subspaceMod?.locked ? 'Unlock comments' : 'Lock comments', icon: '🔒' },
      { id: 'nsfw', command: 'nsfw', label: post.subspaceMod?.nsfw ? 'Unmark 18+' : 'Mark 18+', icon: '🔞' },
      { id: 'spoiler', command: 'spoiler', label: post.subspaceMod?.spoiler ? 'Unmark spoiler' : 'Mark spoiler', icon: '⚠️' }
    ] });
    extensions.push({ id: 'flair', actions: [{ id: 'flair', label: 'Flair', icon: '🏷️', submenu: { sections: [{ id: 'flair-options', actions: [
      { id: 'no-flair', command: 'flair', payload: null, label: 'No flair', icon: '🏷️', selected: !post.flair?.id },
      ...(flairs || []).filter(flair => canModerate || !flair.modOnly).map(flair => ({ id: flair.id, command: 'flair', payload: flair.id, label: flair.label, icon: flair.emoji || '🏷️', selected: post.flair?.id === flair.id })),
      ...(flairs === null ? [{ id: 'loading', label: 'Loading flairs…', icon: '🏷️', disabled: true }] : [])
    ] }] } }] });
  }
  return <PersistedThingMenu id={post.id} initialThing={post} label={mediaThing ? 'Media options' : post.thingtime.includes('comment') ? 'Comment actions' : 'Post options'} openHref={openHref}
    onOpen={onOpen} onRenamed={handlers.rename} extensions={extensions} capabilities={{ edit: isOwner && !mediaThing, delete: isOwner && !mediaThing,
      share: isOwner && !mediaThing && !post.thingtime.includes('comment') ? { submenu: { title: 'Share / permissions', sections: [privacy] } } : false }}
    onAction={({ action }) => {
      const command = action.command;
      if (command === 'save-template') { void saveTemplate(); }
      else if (command === 'edit') handlers.edit();
      else if (command === 'delete') handlers.delete();
      else if (command === ARCHIVE_DOWNLOAD_COMMAND) handlers.downloadArchive?.();
      else if (command === ARCHIVE_SHARE_COMMAND) handlers.shareDownloadLink?.();
      else if (command === 'privacy') handlers.privacy(action.payload as PostVisibility);
      else if (command === 'width') handlers.width?.(post.width === 'full' ? null : 'full');
      else if (command === 'design') handlers.design?.();
      else if (command === 'design-view') handlers.designView?.toggle();
      else if (command === 'report') handlers.report();
      else if (command === 'remove') handlers.remove();
      else if (command === 'flair') { const flairId = action.payload as string | null; if (canModerate) handlers.moderate('flair', { flairId }); else handlers.flair(flairId); }
      else if (command === 'nsfw' || command === 'spoiler') handlers.moderate(command, { value: !post.subspaceMod?.[command] });
      else if (command && canModerate) handlers.moderate(command);
    }} />;
}
