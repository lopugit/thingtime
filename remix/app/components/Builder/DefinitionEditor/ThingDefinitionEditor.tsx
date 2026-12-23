import { BUILDER_THING_KIND, withBuilderThingKind } from '~/schemas/builderThing';
import { useAccountDraft } from '~/drafts/useAccountDraft';
import { DraftSaveStatus } from '~/drafts/DraftPicker';
import React from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { getThingtimeSchema, validateThingtimeCrystal } from '~/schemas/registry';
import { Thingtime } from '~/components/Thingtime/Thingtime';
import { quietStyle, quietSx } from '~/theme/quiet';
import { useTimelineDraft } from '~/timeline/useTimelineDraft';
import { openThingHistory } from '~/components/Timeline/TimelineHost';
import { useTimelineSession } from '~/timeline/TimelineProvider';

// The editor for a saved Thing's data, drawn inline in the Thing data section of
// its /thing page. Fields mode is the nested layout of the Thingtime primitive;
// Source mode is the same data as JSON. Edits save privately as drafts until the
// owner presses Save, and a save never overwrites a newer saved version.

type DefinitionThing = { id: string; author?: { id: string }; thingtime: string[]; crystal: Record<string, any>; updatedAt: string; timelineHeadId?: string };
type Mode = 'fields' | 'source';
const DANGER = 'var(--tt-danger, #d6455a)';
const note = quietStyle('rowHint');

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
   await accountDraft.clear().catch(() => {}); onSaved?.(readback.thing); onClose();
  } catch (failure: any) { if (active.current) setError(failure?.error || failure?.message || 'Could not save'); }
  finally { pending.current = false; if (active.current) setSaving(false); }
 };
 const segment = (value: Mode, label: string, disabled = false) => <Box as="button" type="button" sx={quietSx(mode === value ? 'segmentOn' : 'segment')} aria-pressed={mode === value} disabled={disabled} onClick={() => setMode(value)}>{label}</Box>;
 return <Box display="grid" gap="12px" minW={0} data-thing-data-editor={mode} aria-busy={!thing && !error ? true : undefined}>
  <Flex gap="8px" wrap="wrap" align="center">
   <Flex sx={quietStyle('segmented')} role="group" aria-label="Edit as">{segment('fields', 'Fields', !!parseError || !thing)}{segment('source', 'Source')}</Flex>
   <Box as="button" type="button" sx={quietSx('buttonPlain')} onClick={() => openThingHistory(id, thing?.thingtime)}>History</Box>
   <Box marginLeft="auto"><DraftSaveStatus status={accountDraft.status} error={accountDraft.error} retry={accountDraft.retry} /></Box>
  </Flex>
  {staleDraft ? <Flex role="alert" gap="8px" wrap="wrap" align="center"><Text fontSize="sm">This saved Thing changed since your draft, or its original version is unknown. Your draft is preserved. Open History to compare.</Text><Box as="button" type="button" sx={quietSx('buttonQuiet')} disabled={saving} onClick={() => void selectSavedVersion()}>Use latest saved version</Box></Flex> : null}
  {draft.recoverable.map(event => <Flex key={event.id} gap="8px" wrap="wrap" align="center"><Text fontSize="sm">Unsaved draft · {new Date(event.occurredAt).toLocaleString()}</Text><Box as="button" type="button" sx={quietSx('buttonQuiet')} onClick={() => { const value = event.after?.value as any; if (typeof value?.source === 'string') { if (value.baseUpdatedAt !== thing?.updatedAt) { setError('This Thing changed since the draft. Open History to compare before merging.'); return; } void changeSource(value.source)?.then(() => draft.dismissRecovery(event)).catch(() => {}); } }}>Recover draft</Box><Box as="button" type="button" sx={quietSx('buttonPlain')} onClick={() => void draft.dismissRecovery(event)}>Dismiss</Box></Flex>)}
  {thing ? <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>{mode === 'source' || parseError
   ? <Box as="textarea" aria-label="Thing data source" spellCheck={false} autoCapitalize="off" autoCorrect="off" rows={Math.min(40, Math.max(12, source.split('\n').length + 1))} value={source}
      onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => changeSource(event.target.value)}
      sx={quietSx('field', { display: 'block', width: '100%', height: 'auto', padding: '12px', resize: 'vertical', 'font-family': "var(--tt-font-mono, ui-monospace, Menlo, monospace)", 'font-size': '13px', 'line-height': '1.6', 'white-space': 'pre', 'overflow-wrap': 'normal', 'overflow-x': 'auto' })} />
   : <Thingtime mods={{ layout: 'nested' }} thing={parsed} schema={schema} edit disabled={saving} label="Thing data" onChange={(value: any) => { const text = JSON.stringify(value, null, 2); edited.current = { source: text, value }; changeSource(text); }} />}</fieldset>
   : error ? null : <Text sx={note} role="status">Opening…</Text>}
  {thing ? <Text role="status" sx={draft.error ? { ...note, color: DANGER } : note}>{draft.error || (draft.saving ? 'Saving draft on this device…' : draft.ready ? 'Draft history saves on this device and syncs to your Timeline.' : 'Connecting Timeline…')}</Text> : null}
  {parseError || error ? <Text role="alert" color={DANGER} fontSize="sm" overflowWrap="anywhere">{parseError || error}</Text> : null}
  {/* Save stays in reach at the end of a long definition. */}
  <Flex gap="8px" justify="flex-end" position="sticky" bottom={0} zIndex={1} py="8px" bg="var(--tt-card, #ffffff)">
   <Box as="button" type="button" sx={quietSx('buttonPlain')} disabled={saving} onClick={() => { if (!pending.current) onClose(); }}>Cancel</Box>
   <Box as="button" type="button" sx={quietSx('buttonPrimary')} aria-busy={saving || undefined} disabled={saving || !thing || !!parseError || !parsed || staleDraft} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</Box>
  </Flex>
 </Box>;
}
