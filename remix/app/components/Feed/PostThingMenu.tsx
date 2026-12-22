import { useWorkspaceUser } from '~/hooks/useWorkspaceUser';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';
import { createPostTemplateSession } from '~/drafts/postTemplateSession';
import { workspaceStorageBinding, workspaceStorageIdentity, subscribeWorkspaceStorage } from '~/local-workspace/storageStatus.client';
import React from 'react';
import { PersistedThingMenu } from '~/components/Thingtime/ContextMenu/PersistedThingMenu';
import type { ThingContextSection } from '~/components/Thingtime/ContextMenu/contextMenuModel';
import { CIRCLE_META, type PublicPost, type PostVisibility } from './feedTypes';
import { ARCHIVE_DOWNLOAD_COMMAND, ARCHIVE_SHARE_COMMAND, buildArchiveMenuSection, type ArchiveNoun } from '~/components/Attachments/attachmentArchiveActions';

export type PostArchiveTarget = { id: string; fileCount: number; noun: ArchiveNoun };

// A post contributes its schema-specific actions to the parent Thing menu.
// Existing writers/moderation dialogs stay the authority for these actions.
type PostThingMenuProps = {
  post: PublicPost; mediaThing?: boolean; isOwner: boolean; canModerate: boolean; canReport: boolean; guestReport: boolean;
  flairs: Array<{ id: string; label: string; emoji?: string | null; modOnly?: boolean }> | null;
  onOpen: () => void; openHref: string;
  // the ZIP this card can offer: its own stored gallery, or (media pages) the
  // parent gallery the media belongs to — null when nothing is downloadable
  archive?: PostArchiveTarget | null;
  handlers: { rename?: (title: string) => void; edit: () => void; delete: () => void; privacy: (value: PostVisibility) => void; report: () => void;
    remove: () => void; moderate: (action: string, extra?: Record<string, unknown>) => void; flair: (id: string | null) => void;
    width?: (next: 'full' | null) => void;
    downloadArchive?: () => void; shareDownloadLink?: () => void };
};

export function PostThingMenu(props: PostThingMenuProps) {
  const { post } = props;
  const accountUser = useCurrentUser(), workspace = useWorkspaceUser();
  const identity = React.useSyncExternalStore(subscribeWorkspaceStorage, workspaceStorageIdentity, () => '');
  // A new root generation retires callbacks even when the account is unchanged.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const binding = React.useMemo(() => workspaceStorageBinding(), [identity]);
  const localOnly = workspace?.localOnly === true && post.author?.localOnly === true && post.author.id === workspace.id;
  const offlineOwner = workspace?.offline === true && post.author?.id === workspace.id;
  const user = localOnly || offlineOwner ? workspace : accountUser;
  const actor = binding && user && (binding.scope.kind === 'anonymous' ? localOnly : binding.scope.ownerId === user.id) ? user.id : null;
  return <PostThingMenuSession key={`${identity}:${actor}:${post.id}`} {...props} actor={actor} binding={binding} localOnly={localOnly} />;
}

function PostThingMenuSession({ post, mediaThing, isOwner, canModerate, canReport, guestReport, flairs, onOpen, handlers, openHref, archive, actor, binding, localOnly }:
  PostThingMenuProps & { actor: string | null; binding: ReturnType<typeof workspaceStorageBinding>; localOnly: boolean }) {
  const lopu = useLopu();
  const [savingTemplate, setSavingTemplate] = React.useState(false);
  const template = React.useRef<ReturnType<typeof createPostTemplateSession> | null>(null);
  React.useEffect(() => {
    if (!actor || !binding) return;
    const session = createPostTemplateSession(actor, post.id, binding.lease);
    template.current = session;
    return () => { session.dispose(); if (template.current === session) template.current = null; };
  }, [actor, binding, post.id]);
  const saveTemplate = async () => {
    const session = template.current;
    if (!session || !session.isCurrent() || savingTemplate) return;
    setSavingTemplate(true);
    try {
      await session.save();
      if (session.isCurrent()) lopu({ title: 'Saved as a reusable template 📋', description: 'Find it under Load drafts & templates when making a post.', status: 'success' });
    } catch (error) { if (session.isCurrent()) lopu({ title: (error as Error).message, status: 'error' }); }
    finally { if (session.isCurrent()) setSavingTemplate(false); }
  };
  const extensions: ThingContextSection[] = [];
  if (actor && !mediaThing && !post.thingtime.includes('comment')) extensions.push({ id: 'templates', actions: [{ id: 'save-template', command: 'save-template', label: savingTemplate ? 'Saving template…' : 'Save as template', icon: '📋', disabled: savingTemplate }] });
  const files = archive && !localOnly ? buildArchiveMenuSection({ fileCount: archive.fileCount, noun: archive.noun }) : null;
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
      else if (command === 'report') handlers.report();
      else if (command === 'remove') handlers.remove();
      else if (command === 'flair') { const flairId = action.payload as string | null; if (canModerate) handlers.moderate('flair', { flairId }); else handlers.flair(flairId); }
      else if (command === 'nsfw' || command === 'spoiler') handlers.moderate(command, { value: !post.subspaceMod?.[command] });
      else if (command && canModerate) handlers.moderate(command);
    }} />;
}
