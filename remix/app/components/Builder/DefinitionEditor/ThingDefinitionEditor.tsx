import { BUILDER_THING_KIND, withBuilderThingKind } from '~/schemas/builderThing';
import { useAccountDraft } from '~/drafts/useAccountDraft';
import { DraftSaveStatus } from '~/drafts/DraftPicker';
import React from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';
import { X } from 'lucide-react';
import { timeAgo } from '~/components/Feed/feedTypes';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { getThingtimeSchema, validateThingtimeCrystal } from '~/schemas/registry';
import { Thingtime } from '~/components/Thingtime/Thingtime';
import { quietStyle, quietSx } from '~/theme/quiet';
import { useTimelineDraft } from '~/timeline/useTimelineDraft';
import { openThingHistory } from '~/components/Timeline/TimelineHost';
import { useTimelineSession } from '~/timeline/TimelineProvider';
import type { ReviewedDocument } from '~/api/utils/things/contentReview';
import { saidBy } from '~/utils/contentReview';
import { ReviewNotice } from '~/components/Actions/ContentReview';

// The editor for a saved Thing's data, drawn inline in the Thing data section of
// its /thing page. Fields mode is the nested layout of the Thingtime primitive;
// Source mode is the same data as JSON. Edits save privately as drafts until the
// owner presses Save, and a save never overwrites a newer saved version.

type DefinitionThing = { id: string; author?: { id: string }; thingtime: string[]; crystal: Record<string, any>; updatedAt: string; timelineHeadId?: string };
type Mode = 'fields' | 'source';
const DANGER = 'var(--tt-danger, #d6455a)';
const note = quietStyle('rowHint', { 'font-size': '11px', 'font-weight': '300', 'line-height': '14px' });
// An unsaved draft is one slim line: a lit dot, how long ago, and two small actions.
const draftLine = { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, minHeight: '24px', paddingLeft: '4px', fontSize: '11px', fontWeight: 300, lineHeight: '14px', color: 'var(--tt-text, #5a5a66)' } as const;
const draftDot = (lit: boolean) => ({ width: '5px', height: '5px', flexShrink: 0, borderRadius: '50%', background: lit ? 'var(--tt-accent, hotpink)' : 'color-mix(in srgb, var(--tt-text, #5a5a66) 35%, transparent)', boxShadow: lit ? '0 0 0 3px color-mix(in srgb, var(--tt-accent, hotpink) 22%, transparent)' : undefined });
const draftAction = (...extra: Parameters<typeof quietSx>[1][]) => quietSx('buttonPlain', { 'min-height': '24px', padding: '0 6px', 'font-size': '11px', 'font-weight': '400', color: 'var(--tt-text, #5a5a66)' }, ...extra);

/** The schema that names a Thing's expected fields: its first content kind's. */
export const thingDataSchema = (thingtime: readonly string[] | undefined) => {
 const kind = (thingtime || []).find(entry => entry !== BUILDER_THING_KIND);
 return kind ? getThingtimeSchema(kind) ?? undefined : undefined;
};

export function ThingDefinitionEditor(props: { id: string; onClose: () => void; onSaved?: (thing: DefinitionThing) => void; initialMode?: Mode }) {
 const user = useCurrentUser();
 const timeline = useTimelineSession();
 return <Editor key={`${timeline.identity}:${user?.id || ''}:${props.id}`} {...props} actor={user?.id} />;
}
function Editor({ id, actor, onClose, onSaved, initialMode = 'fields' }: React.ComponentProps<typeof ThingDefinitionEditor> & { actor?: string }) {
 const api = useApi();
 const apiRef = React.useRef(api); apiRef.current = api;
 const [thing, setThing] = React.useState<DefinitionThing | null>(null);
 const [source, setSource] = React.useState('');
 const [draftBase, setDraftBase] = React.useState<string | null>(null);
 const [mode, setMode] = React.useState<Mode>(initialMode);
 // An own Action that waits for approval. A save leaves it waiting, so its review opens afterwards.
 const [waits, setWaits] = React.useState<ReviewedDocument | null>(null);
 const [reviewing, setReviewing] = React.useState(false);
 const [olderDrafts, setOlderDrafts] = React.useState(false);
 const [error, setError] = React.useState('');
 const [saving, setSaving] = React.useState(false);
 const active = React.useRef(true);
 const pending = React.useRef(false);
 const restored = React.useRef(false);
 const accountDraft = useAccountDraft({ actor, surface: 'definition', context: `definition:${id}`,
  onRestore: saved => { const value = JSON.parse(saved.snapshot); if (typeof value.source === 'string') { restored.current = true; setDraftBase(typeof value.baseUpdatedAt === 'string' ? value.baseUpdatedAt : null); setSource(value.source); } }
 });
 const captureDraft = accountDraft.capture;
 React.useEffect(() => {
  if (thing && !saving) captureDraft({ name: String(thing.crystal?.name || 'Thing definition').slice(0, 160), surface: 'definition', context: `definition:${id}`,
    snapshot: JSON.stringify({ source, baseUpdatedAt: draftBase }), attachmentIds: [] }, true);
 }, [source, draftBase, thing, saving, captureDraft, id]);
 const draft = useTimelineDraft(thing?.author?.id === actor ? id : null, 'definition-source', thing?.timelineHeadId ?? null);
 const sourceSnapshot = (value: string) => ({ source: value, baseUpdatedAt: draftBase, thingtime: thing?.thingtime ?? [] });
 const changeSource = (next: string) => {
  if (pending.current) return;
  const persisted = draft.record(sourceSnapshot(source), sourceSnapshot(next), 'Edit definition');
  void persisted.catch(() => {});
  setSource(next); setError('');
  return persisted;
 };
 React.useEffect(() => {
  active.current = true;
  let cancelled = false;
  void apiRef.current.v1.things.get({ id }).then((response: any) => {
   if (cancelled) return;
   if (!response?.ok || response.thing?.id !== id) throw new Error(response?.error || 'Could not open this Thing');
   if (!actor || response.thing.author?.id !== actor) throw new Error('Save a private copy before editing this Thing.');
   // Kinds written only by their own endpoints (apps, app data) say so before any typing.
   const writable = validateThingtimeCrystal(response.thing.thingtime, response.thing.crystal);
   if (writable.ok === false && writable.status === 403) throw new Error(`${writable.error}. Edit it on its own page.`);
   if (response.thing.thingtime.includes('action')) void apiRef.current.v1.things.review([id]).then(({ documents: [read] }) => {
    if (!cancelled && read && !read.approved) setWaits(read);
   }).catch(() => {});
   setThing(response.thing); if (!restored.current) { setDraftBase(response.thing.updatedAt); setSource(JSON.stringify(response.thing.crystal, null, 2)); }
  }).catch((failure: Error) => { if (!cancelled) setError(failure.message); });
  return () => { cancelled = true; active.current = false; };
 }, [id, actor]);
 // The fields editor hands back the value it built, so its untouched rows keep
 // their identity (and skip their redraw) instead of being reparsed from text.
 const edited = React.useRef<{ source: string; value: any } | null>(null);
 const { parsed, parseError } = React.useMemo(() => {
  try { return { parsed: !source ? null : edited.current?.source === source ? edited.current.value : JSON.parse(source), parseError: '' }; }
  catch { return { parsed: null, parseError: 'The source contains invalid JSON.' }; }
 }, [source]);
 const schema = React.useMemo(() => thingDataSchema(thing?.thingtime), [thing?.thingtime]);
 const staleDraft = !!thing && restored.current && draftBase !== thing.updatedAt;
 const selectSavedVersion = async () => {
  if (pending.current || !thing) return;
  pending.current = true; setSaving(true);
  try {
   await draft.record({ source: JSON.stringify(thing.crystal, null, 2), baseUpdatedAt: thing.updatedAt, thingtime: thing.thingtime }, sourceSnapshot(source), 'Preserve recovered definition');
   await draft.flush();
   if (!active.current) return;
   await accountDraft.clear();
   if (!active.current) return;
   restored.current = false; setDraftBase(thing.updatedAt); setSource(JSON.stringify(thing.crystal, null, 2)); setError('');
  } catch (failure: any) { if (active.current) setError(failure?.message || 'Could not release this draft'); }
  finally { pending.current = false; if (active.current) setSaving(false); }
 };
 const save = async () => {
  if (pending.current || !thing || !parsed || parseError || staleDraft) return;
  const checked = validateThingtimeCrystal(thing.thingtime, parsed);
  if (checked.ok === false) { setError(checked.error); return; }
  pending.current = true; setSaving(true); setError('');
  try {
   await accountDraft.flush();
   const draftEventId = await draft.flush();
   if (!active.current) return;
   const response = await apiRef.current.v1.things.update({ id, thingtime: withBuilderThingKind(thing.thingtime, thing.crystal), crystal: parsed, replaceCrystal: true, expectedUpdatedAt: draftBase, expectedActor: actor });
   if (!response?.ok) throw new Error(response?.error || 'Could not save the definition');
   await draft.release(draftEventId);
   const readback = await apiRef.current.v1.things.get({ id });
   if (!readback?.ok || readback.thing?.id !== id || readback.thing.author?.id !== actor) throw new Error('Saved, but readback failed. Reopen the definition to check it.');
   if (!active.current) return;
   await accountDraft.clear().catch(() => {}); onSaved?.(readback.thing);
   if (waits) setReviewing(true); else onClose();
  } catch (failure: any) { if (active.current) setError(failure?.error || failure?.message || 'Could not save'); }
  finally { pending.current = false; if (active.current) setSaving(false); }
 };
 // Newest first: the lit line is the draft most likely wanted; older ones stay one tap away.
 const recoverable = [...draft.recoverable].sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
 const segment = (value: Mode, label: string, disabled = false) => <Box as="button" type="button" sx={quietSx(mode === value ? 'segmentOn' : 'segment')} aria-pressed={mode === value} disabled={disabled} onClick={() => setMode(value)}>{label}</Box>;
 if (reviewing) return <ReviewNotice ids={[id]} root={id} dialog onApproved={onClose} onClose={onClose} />;
 return <Box display="grid" gap="12px" minW={0} data-thing-data-editor={mode} aria-busy={!thing && !error ? true : undefined}>
  <Flex gap="8px" wrap="wrap" align="center">
   <Flex sx={quietStyle('segmented')} role="group" aria-label="Edit as">{segment('fields', 'Fields', !!parseError || !thing)}{segment('source', 'Source')}</Flex>
   <Box as="button" type="button" sx={quietSx('buttonPlain')} onClick={() => openThingHistory(id, thing?.thingtime)}>History</Box>
   <Flex marginLeft="auto" gap="8px" align="center" wrap="wrap" justify="flex-end">
    <Box as="button" type="button" sx={quietSx('buttonPlain')} disabled={saving} onClick={() => { if (!pending.current) onClose(); }}>Cancel</Box>
    <Box as="button" type="button" sx={quietSx('buttonPrimary')} aria-busy={saving || undefined} disabled={saving || !thing || !!parseError || !parsed || staleDraft} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Box>
   </Flex>
  </Flex>
  {waits ? <Text role="status" fontSize="sm">This Action changed and waits for your approval. {saidBy(waits.savedBy)} You can review it after you save.</Text> : null}
  {staleDraft ? <Flex role="alert" gap="8px" wrap="wrap" align="center"><Text fontSize="sm">This saved Thing changed since your draft, or its original version is unknown. Your draft is preserved. Open History to compare.</Text><Box as="button" type="button" sx={quietSx('buttonQuiet')} disabled={saving} onClick={() => void selectSavedVersion()}>Use latest saved version</Box></Flex> : null}
  {recoverable.length ? <Box display="grid" role="group" aria-label="Unsaved drafts">
   {(olderDrafts ? recoverable : recoverable.slice(0, 1)).map((event, index) => <Box key={event.id} sx={draftLine}>
    <Box as="span" aria-hidden sx={draftDot(index === 0)} />
    <Box as="span" minWidth={0} title={new Date(event.occurredAt).toLocaleString()}>Unsaved draft · {timeAgo(event.occurredAt)}</Box>
    <Box as="button" type="button" sx={draftAction({ color: 'var(--tt-ink, #16161a)', 'margin-left': 'auto' })} onClick={() => { const value = event.after?.value as any; if (typeof value?.source === 'string') { if (value.baseUpdatedAt !== thing?.updatedAt) { setError('This Thing changed since the draft. Open History to compare before merging.'); return; } void changeSource(value.source)?.then(() => draft.dismissRecovery(event)).catch(() => {}); } }}>Restore</Box>
    <Box as="button" type="button" sx={draftAction({ padding: '0', width: '24px' })} aria-label="Dismiss this draft" title="Dismiss" onClick={() => void draft.dismissRecovery(event)}><X size={11} strokeWidth={1.5} aria-hidden /></Box>
   </Box>)}
   {recoverable.length > 1 ? <Box as="button" type="button" sx={draftAction({ 'justify-self': 'start', 'margin-left': '12px' })} aria-expanded={olderDrafts} onClick={() => setOlderDrafts(!olderDrafts)}>{olderDrafts ? 'Hide older drafts' : `${recoverable.length - 1} older`}</Box> : null}
  </Box> : null}
  {thing ? <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>{mode === 'source' || parseError
   ? <Box as="textarea" aria-label="Thing data source" spellCheck={false} autoCapitalize="off" autoCorrect="off" rows={Math.min(40, Math.max(12, source.split('\n').length + 1))} value={source}
      onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => changeSource(event.target.value)}
      sx={quietSx('field', { display: 'block', width: '100%', height: 'auto', padding: '12px', resize: 'vertical', 'font-family': "var(--tt-font-mono, ui-monospace, Menlo, monospace)", 'font-size': '13px', 'line-height': '1.6', 'white-space': 'pre', 'overflow-wrap': 'normal', 'overflow-x': 'auto' })} />
   : <Thingtime mods={{ layout: 'nested' }} thing={parsed} schema={schema} edit disabled={saving} label="Thing data" onChange={(value: any) => { const text = JSON.stringify(value, null, 2); edited.current = { source: text, value }; changeSource(text); }} />}</fieldset>
   : error ? null : <Text sx={note} role="status">Opening…</Text>}
  {thing ? <Flex gap="8px" wrap="wrap" align="center" minHeight="16px">
   <DraftSaveStatus status={accountDraft.status} error={accountDraft.error} retry={accountDraft.retry} />
   {draft.error || draft.saving || !draft.ready ? <Text role="status" sx={draft.error ? { ...note, color: DANGER } : note}>{draft.error || (draft.saving ? 'Saving on this device…' : 'Connecting Timeline…')}</Text> : null}
  </Flex> : null}
  {parseError || error ? <Text role="alert" color={DANGER} fontSize="sm" overflowWrap="anywhere">{parseError || error}</Text> : null}
 </Box>;
}
