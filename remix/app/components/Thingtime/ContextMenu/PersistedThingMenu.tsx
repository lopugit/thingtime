import { isCopyableApp, openCopyApp } from '~/components/Builder/copyApp';
import { openSharePreview } from '~/components/Sharing/sharePreviewLink';
import { RenameDialog } from '~/components/Things/ThingsDialogs';
import { openThingHistory } from '~/components/Timeline/TimelineHost';
import { thingRenameCrystal, isManagedLibraryThing, type ThingsThing } from '~/components/Things/thingsCore';
import { useSharedAccess, useSharedThingPath } from '~/components/Sharing/SharedMedia';
import React from 'react';
import { useNavigate, useParams } from 'react-router';
import { useNavThingEditAction } from '~/components/Nav/navPageActions';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { thingStorageHref } from '../../Things/thingStorageNavigation';
import { useLopu } from '~/components/Lopu/useLopu';
import { canOfferRecordingHandoff, sendRecordingThingToLopu, type RecordingThingIdentity } from '~/components/Lopu/recordingThingHandoff';
import type { ThingActionId } from '~/schemas/thingActions';
import type { ThingContextMenuAction } from './ThingContextMenu';
import type { ThingContextSection, ThingContextAction } from './contextMenuModel';
import { buildThingEntityMenu } from './thingEntityMenu';
import { ThingActionMenuButton } from './ThingActionMenuButton';
import { builderThingMenuSections } from './builderThingMenu';
import { thingLink, thingBuilderHref, thingLiveHref } from '../../Things/thingsCore';
import { thingEntityLink } from './thingEntityLink';
import { sharePathForThing, type ResolvedAudience } from '../../Sharing/audienceCore';
import { openUrlNames } from '../../Sharing/urlNames.client';

type MenuThing = RecordingThingIdentity & { author?: { id: string; username?: string } | null; linkKey?: string; urlName?: string; audience?: ResolvedAudience };
export function PersistedThingMenu({ id, initialThing, label, extensions = [], capabilities = {}, onAction, onOpen, openHref, onChanged, onRenamed, handoffDisabled = false }: {
  id: string; initialThing?: MenuThing; label?: string; openHref?: string;
  extensions?: ThingContextSection[];
  capabilities?: Partial<Record<ThingActionId, boolean | Partial<ThingContextAction>>>;
  onAction?: (event: ThingContextMenuAction) => void;
  onOpen?: () => void; onChanged?: () => void; onRenamed?: (title: string) => void; handoffDisabled?: boolean;
}) {
  const api = useApi();
  const sharedAccess = useSharedAccess();
  const sharedPath = useSharedThingPath();
  const user = useCurrentUser();
  const dataPlane = useDataPlane();
  const navigate = useNavigate();
  const params = useParams();
  const lopu = useLopu();
  const identity = `${user?.id || ''}:${id}`;
  const currentIdentity = React.useRef(identity);
  const owner = React.useRef(user?.id);
  currentIdentity.current = identity;
  owner.current = user?.id;
  React.useEffect(() => {
    currentIdentity.current = identity;
    return () => { currentIdentity.current = ''; };
  }, [identity]);
  const [resolved, setResolved] = React.useState<{ identity: string; thing: MenuThing } | null>(null);
  const busy = React.useRef(false);
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const fetched = resolved?.identity === identity ? resolved.thing : undefined;
  // Live card projections win over an earlier menu read (e.g. privacy changed).
  const thing = initialThing ? { ...fetched, ...initialThing } : fetched;
  const storageHref = thingStorageHref(id, { archive: thing?.thingtime?.includes('chat-archive'), dataPlane, key: sharedAccess.key });
  const inspectHref = sharedPath(`/thing/${encodeURIComponent(id)}`);
  const href = (thing && thingBuilderHref(thing, user?.id)) || openHref || inspectHref;
  const permalink = openHref || (thing ? sharedPath(thingLink(thing)) : inspectHref);
  // A chosen URL name is the link to hand out; a Thing shared by its link keeps its id.
  const shareHref = thing?.urlName ? sharePathForThing({ ...thing, id, thingtime: thing.thingtime || [] }) : permalink;
  // Only fetch the opened Thing. No per-card queries during list rendering.
  const resolve = async () => {
    onOpen?.();
    try {
      const result = await api.v1.things.get({ id, ...sharedAccess });
      const next = result?.thing || result?.things?.[0];
      if (currentIdentity.current === identity && next?.id === id) setResolved({ identity, thing: next });
    } catch { /* Keep last-known presentation; all writes reauthorize server-side. */ }
  };
  const send = async () => {
    if (!thing || !user?.id || busy.current || handoffDisabled) return;
    busy.current = true;
    setSending(true);
    try {
      const sent = await sendRecordingThingToLopu(thing, user.id, {
        origin: window.location.origin, activeOwner: () => currentIdentity.current === identity ? owner.current : undefined,
        confirm: message => window.confirm(message), fetch: window.fetch.bind(window)
      });
      if (currentIdentity.current !== identity) return;
      if (sent) { lopu({ title: 'Queued for Lopu', description: 'Follow progress in Recording activity.', status: 'success' }); onChanged?.(); }
    } catch (error) {
      if (currentIdentity.current === identity) lopu({ title: 'Could not send to Lopu', description: error instanceof Error ? error.message : 'Check Recording activity before retrying.', status: 'error' });
    } finally { busy.current = false; setSending(false); }
  };
  const builderNavigation = builderThingMenuSections(thing, user?.id).map(section => ({ ...section,
    actions: section.actions.map(action => action.command === 'open-live' && action.href ? { ...action, href: sharedPath(action.href) } : action)
  }));
  const model = id.startsWith('timeline-folder-') ? buildThingEntityMenu({ open: { href }, 'copy-link': true }) : buildThingEntityMenu({ history: !!user?.id && thing?.author?.id === user.id, rename: !!thing && thing.author?.id === user?.id, open: { href }, inspect: { href: inspectHref }, 'copy-link': true, 'share-preview': true, 'url-name': !!user?.id && !user.temporary && thing?.author?.id === user.id, 'copy-app': isCopyableApp(thing), ...capabilities,
    'send-to-lopu': !!thing && canOfferRecordingHandoff(thing, user?.id) ? { disabled: sending || handoffDisabled } : false,
    'storage-placement': !!user?.id && !user.temporary && thing?.author?.id === user.id && { href: storageHref }
  }, [...builderNavigation, ...extensions], id);
  const onMenuAction = (event: ThingContextMenuAction) => {
    switch (event.action.command) {
      case 'open': navigate(href); break;
      case 'open-builder': { const target = thing && thingBuilderHref(thing, user?.id); if (target) navigate(target); break; }
      case 'open-live': { const target = thing && thingLiveHref(thing); if (target) navigate(sharedPath(target)); break; }
      case 'inspect': navigate(inspectHref); break;
      case 'storage-placement': navigate(storageHref); break;
      case 'history': openThingHistory(id, thing?.thingtime); break;
      case 'share-preview': openSharePreview(thingEntityLink(shareHref, window.location.origin, thing, user?.id, sharedAccess.key).href); break;
      case 'url-name': if (thing) openUrlNames({ id, thingtime: thing.thingtime || [], acl: thing.audience?.acl || thing.acl }); break;
      case 'copy-app': openCopyApp({ id, key: sharedAccess.key || thing?.linkKey }); break;
      case 'copy-link': {
        const url = thingEntityLink(shareHref, window.location.origin, thing, user?.id, sharedAccess.key);
        void navigator.clipboard.writeText(url.href).then(() => lopu({ title: 'Link copied',
          description: url.searchParams.has('key') ? 'Anyone holding this exact hidden link can view the Thing. Share it deliberately.' : undefined, status: 'success' }))
          .catch(() => lopu({ title: 'Could not copy link', status: 'error' }));
        break;
      }
      case 'send-to-lopu': void send(); break;
      case 'rename': setRenameOpen(true); break;
      default: onAction?.(event);
    }
  };
  // The Thing this page shows (a route param) offers this menu's edit in the
  // navigation logo's page menu too; list rows and embeds never match.
  useNavThingEditAction(Object.values(params).some(value => value === id || (!!value && value === thing?.urlName)) ? model : null, onMenuAction);
  return <><ThingActionMenuButton identity={identity} label={label} model={model} onOpen={() => void resolve()}
    onAction={onMenuAction} />
    <RenameDialog thing={renameOpen && thing ? thing as ThingsThing : null} onClose={() => setRenameOpen(false)} onRename={async (target, title) => {
      try {
        const { requireThingtimeCapability } = await import('~/api/utils/capabilities/requireCapability.client');
        await requireThingtimeCapability('api.things', '1.27.0');
        const response = isManagedLibraryThing(target)
          ? await api.v1.things.renameLibrary({ id, displayTitle: title, expectedUpdatedAt: target.updatedAt })
          : target.thingtime.includes('attachment')
          ? await api.v1.attachments.annotate({ id, title })
          : await api.v1.things.update({ id, crystal: thingRenameCrystal(target, title) });
        if (response?.ok === false) throw new Error(response.error || 'Rename failed.');
        if (currentIdentity.current !== identity) return false;
        setResolved({ identity, thing: { ...target, crystal: { ...target.crystal, ...thingRenameCrystal(target, title) } } });
        lopu({ title: 'Renamed', status: 'success' }); onRenamed?.(title); onChanged?.();
        window.dispatchEvent(new Event('thingtime:root-data-refresh'));
        return true;
      } catch (error) {
        if (currentIdentity.current === identity) lopu({ title: 'Could not rename', description: error instanceof Error ? error.message : 'Please try again.', status: 'error' });
        return false;
      }
    }} />
  </>;
}
