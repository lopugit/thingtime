import { activityInterval, clearActivityInterval, activityEvents } from '~/activity/activityManager';
import React from 'react';
import { Box, Menu, MenuButton, MenuDivider, MenuItem, MenuItemOption, MenuList, MenuOptionGroup, Portal } from '@chakra-ui/react';
import { Reorder, useDragControls } from 'framer-motion';
import { ChevronDown, CircleMinus, ExternalLink, Eye, EyeOff, Menu as Handle, Plus } from 'lucide-react';
import { totpCode } from '~/passwords/totp';
import { passwordFieldIsSecret, passwordProperties, passwordPropertyValues, patchPasswordProperty } from '~/passwords/structuredFields';
import { QUIET_STATES, quietStyle, quietSx } from '~/theme/quiet';
import { THING_FIELD_TYPES, shiftThingField, thingFieldSections, thingFieldsShape, type ThingField, type ThingFieldType, type ThingFieldsSchema } from './thingMods';

// The fields layout of the Thingtime primitive: a Thing plus its schema, drawn as
// compact labelled rows. View mode copies and reveals; edit mode renames, retypes,
// reorders, removes and adds fields. Values stay in React memory: nothing here
// reaches the global Thing store, context-menu exports, undo history or a cache.

type Thing = Record<string, any>;
export type ThingFieldsProps = {
  thing: Thing;
  schema: ThingFieldsSchema;
  edit?: boolean;
  disabled?: boolean;
  /** False when values must not leave the page (for example signing material). */
  copyable?: boolean;
  /** Top-level schema fields whose control is shown but cannot be changed. */
  locked?: Record<string, boolean>;
  /** Narrower choices for an enum field than its schema lists. */
  options?: Record<string, readonly string[]>;
  /** Display names for top-level schema fields; the default is the field name in words. */
  labels?: Record<string, string>;
  /** Shown beside the heading, for example the Thing's icon. */
  leading?: React.ReactNode;
  /** A field id to bring into view and show selected, such as one just added by a scan. */
  selectedId?: string | null;
  onChange?: (next: Thing) => void;
};

const CARD = 'var(--tt-card, #ffffff)';
const MASK = '••••••••••';
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ').replace(/^./, letter => letter.toUpperCase());
const spaced = (code: string) => code.length > 3 ? `${code.slice(0, Math.ceil(code.length / 2))} • ${code.slice(Math.ceil(code.length / 2))}` : code;
const webUrl = (value: string) => { try { const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`); return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : ''; } catch { return ''; } };

// `font` comes first so the recipe's own size and weight still apply after it.
export const bareInput = { font: 'inherit', width: '100%', 'min-width': '0', margin: '0', padding: '0', border: '0', outline: '0', background: 'transparent', resize: 'none', display: 'block' } as const;
export const labelInputSx = quietStyle(bareInput, 'fieldLabel');
export const valueInputSx = quietStyle(bareInput, 'fieldValue');
const sectionCaps = quietStyle('sectionLabel', { 'font-size': '11px', 'font-weight': '700', 'line-height': '16px', 'letter-spacing': '0.05em', 'text-transform': 'uppercase', margin: '16px 0 2px' });
export const iconButton = quietSx('buttonPlain', { padding: '0', width: '32px', 'min-width': '32px', 'flex-shrink': '0', color: 'var(--tt-text, #5a5a66)' });
// One row of a group in edit mode: the row lights up, not the input inside it.
export const editRowSx = { display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, minHeight: '48px', padding: '0 4px 0 2px', borderRadius: 'var(--tt-radius-sm, 8px)', '&:focus-within': { background: CARD, outline: '2px solid var(--tt-accent, hotpink)', outlineOffset: '-2px' } };
const rowCopy = { display: 'grid', flex: '1 1 0', minWidth: 0, padding: '5px 0', cursor: 'text' };
export const hint = quietStyle('rowHint');
/** The row just added from outside (a scanned QR code) keeps the field-group selection glow until the entry closes. */
const selectedSx = { '&[data-tt-selected="true"]': { ...QUIET_STATES.fieldGroup?.selected, 'border-radius': 'var(--tt-radius-sm, 8px)' } };
const added = (field: ThingField) => field.addedAt ? `Added ${new Date(field.addedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : '';
const chip = quietStyle('chip');
export const menuList = { minWidth: '200px', maxHeight: 'min(60vh, 420px)', overflowY: 'auto', fontSize: '14px', zIndex: 'popover' } as const;

function useOneTimeCode(secret: string | undefined) {
  const [state, setState] = React.useState<{ code: string; remaining: number } | 'invalid' | null>(null);
  React.useEffect(() => {
    setState(null);
    if (!secret) return;
    let active = true;
    const update = () => totpCode(secret).then(result => { if (active) setState(result); }, () => { if (active) setState('invalid'); });
    void update();
    const timer = activityInterval('timer:components/Thingtime/ThingFields:1', 'Live Thing fields', update, 1000, { local: true });
    return () => { active = false; clearActivityInterval(timer); };
  }, [secret]);
  return state;
}

/** What a field is, worked out once per row so view and edit agree. */
function describe(field: ThingField, revealed: boolean, raw: boolean) {
  const properties = passwordProperties(field);
  const structured = Boolean(properties && !raw);
  const secret = passwordFieldIsSecret(field) || Boolean(properties?.some(property => property.secret)) || Boolean(field.structured && (!properties || raw));
  const masked = secret && !revealed;
  return { properties, structured, secret, masked, multiline: !structured && !masked && Boolean(field.multiline || THING_FIELD_TYPES[field.type]?.multiline) };
}

function TypeMenu({ types, onPick }: { types: ThingFieldType[]; onPick: (type: ThingFieldType) => void }) {
  const main = types.filter(type => !THING_FIELD_TYPES[type].more), more = types.filter(type => THING_FIELD_TYPES[type].more);
  const item = (type: ThingFieldType) => <MenuItem key={type} onClick={() => onPick(type)}>{THING_FIELD_TYPES[type].label}</MenuItem>;
  return <>{main.map(item)}{main.length > 0 && more.length > 0 && <MenuDivider />}{more.map(item)}</>;
}

function FieldView({ field, revealed, selected, copyable, copied, onCopy, onReveal }: { field: ThingField; revealed: boolean; selected: boolean; copyable: boolean; copied: string; onCopy: () => void; onReveal: () => void }) {
  const { properties, structured, secret, masked } = describe(field, revealed, false);
  const code = useOneTimeCode(field.type === 'totp' ? field.value : undefined);
  const link = field.type === 'url' ? webUrl(field.value) : '';
  let value: React.ReactNode = field.value;
  if (field.type === 'totp') value = code === 'invalid' ? 'This verification code setup is not valid' : code ? <>{spaced(code.code)} <Box as="span" sx={{ ...chip, marginLeft: '6px' }}>{code.remaining}s</Box></> : '—';
  else if (structured) {
    const values = passwordPropertyValues(field);
    value = <Box display="grid" gridTemplateColumns={field.type === 'address' ? '1fr' : 'max-content 1fr'} columnGap="12px">{properties!.map(property => {
      const source = values.get(property.path)!, text = typeof source.value === 'boolean' ? (source.value ? 'Yes' : 'No') : source.value;
      if (text === '') return null;
      return <React.Fragment key={property.path}>{(field.type !== 'address' || property.secret) && <Box as="span" sx={hint}>{source.label}</Box>}<span>{property.secret && !revealed ? MASK : text}</span></React.Fragment>;
    })}</Box>;
  } else if (masked) value = MASK;
  const copy = <>
    <Box as="span" sx={quietStyle('fieldLabel')}>{field.label}</Box>
    <Box as="span" sx={quietStyle('fieldValue', { 'white-space': 'pre-wrap' }, link ? { color: 'var(--tt-link, #2f8fd6)' } : false, masked && !structured ? { 'letter-spacing': '0.08em' } : false)}>{value}</Box>
    {field.addedAt && <Box as="span" sx={{ ...hint, 'font-weight': '700' }}>{added(field)}</Box>}
  </>;
  const body = { display: 'grid', flex: '1 1 0', width: 'auto', gap: '0', padding: '5px 8px', 'margin-inline': '-8px 0', 'min-height': '48px', 'align-content': 'center', position: 'relative' } as const;
  return <Box sx={{ ...quietStyle('row', { padding: '0', gap: '4px' }), ...selectedSx }} data-thing-field={field.id} data-tt-selected={selected ? 'true' : undefined}>
    {copyable
      ? <Box as="button" type="button" sx={quietSx('rowAction', body)} aria-label={`Copy ${field.label}`} title="Copy" onClick={onCopy}>
        {copy}{copied && <Box as="span" aria-hidden sx={{ ...chip, position: 'absolute', top: '6px', right: '8px' }}>{copied}</Box>}
      </Box>
      : <Box sx={quietStyle('row', body, { 'margin-inline': '0', padding: '5px 0' })}>{copy}</Box>}
    {link && <Box as="a" href={link} target="_blank" rel="noopener noreferrer" sx={iconButton} aria-label={`Open ${field.label}`} title="Open"><ExternalLink size={16} aria-hidden /></Box>}
    {secret && field.type !== 'totp' && <Box as="button" type="button" sx={iconButton} aria-label={`${revealed ? 'Hide' : 'Show'} ${field.label}`} aria-pressed={revealed} onClick={onReveal}>{revealed ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</Box>}
  </Box>;
}

function FieldEdit({ field, selected, divided, first, last, types, disabled, revealed, raw, autoFocus, onPatch, onShift, onRemove, onReveal, onRaw }: {
  field: ThingField; selected: boolean; divided: boolean; first: boolean; last: boolean; types: ThingFieldType[]; disabled: boolean; revealed: boolean; raw: boolean; autoFocus: boolean;
  onPatch: (next: ThingField) => void; onShift: (delta: -1 | 1) => void; onRemove: () => void; onReveal: () => void; onRaw: () => void;
}) {
  const controls = useDragControls(), dragged = React.useRef(false), valueRef = React.useRef<any>(null);
  const { properties, structured, secret, masked, multiline } = describe(field, revealed, raw);
  const code = useOneTimeCode(field.type === 'totp' && field.value ? field.value : undefined);
  // Text that does not fit a property's original type stays here, flagged invalid, until it does.
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const name = field.label || THING_FIELD_TYPES[field.type].label;
  const common = { value: field.value, disabled, autoComplete: 'off', spellCheck: false, 'aria-label': name, 'data-1p-ignore': true, 'data-lpignore': 'true',
    placeholder: THING_FIELD_TYPES[field.type].label.toLowerCase(), sx: quietStyle(valueInputSx, structured ? false : { 'white-space': 'pre-wrap' }),
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onPatch({ ...field, value: event.target.value }) };
  const values = structured ? passwordPropertyValues(field) : null;
  const patchProperty = (path: string, input: string | boolean, control: HTMLInputElement | HTMLTextAreaElement) => {
    try {
      const next = patchPasswordProperty(field, path, input);
      control.setCustomValidity(''); setDrafts(({ [path]: _settled, ...rest }) => rest); onPatch(next);
    } catch { control.setCustomValidity('Enter a value with the original property type.'); setDrafts(previous => ({ ...previous, [path]: String(input) })); }
  };
  return <Reorder.Item as="div" value={field.id} dragListener={false} dragControls={controls} onDragStart={() => { dragged.current = true; }} style={{ position: 'relative', ...(divided ? quietStyle('rowDivider') : {}) }}>
    <Box sx={{ ...editRowSx, ...selectedSx }} data-thing-field={field.id} data-tt-selected={selected ? 'true' : undefined}>
      <Menu isLazy placement="bottom-start">
        <MenuButton type="button" disabled={disabled} aria-label={`Move or change ${name}`} title="Drag to reorder, or open for more" sx={{ ...iconButton, cursor: 'grab', touchAction: 'none' }}
          onPointerDown={(event: React.PointerEvent) => { dragged.current = false; if (!disabled) controls.start(event); }}
          onClickCapture={(event: React.MouseEvent) => { if (dragged.current) { event.preventDefault(); event.stopPropagation(); dragged.current = false; } }}>
          <Handle size={16} aria-hidden />
        </MenuButton>
        <Portal><MenuList sx={menuList}>
          <MenuItem isDisabled={first} onClick={() => onShift(-1)}>Move up</MenuItem>
          <MenuItem isDisabled={last} onClick={() => onShift(1)}>Move down</MenuItem>
          <MenuDivider />
          <MenuOptionGroup title="Field type" type="radio" value={field.type} onChange={value => onPatch({ ...field, type: value as ThingFieldType })}>
            {types.map(type => <MenuItemOption key={type} value={type}>{THING_FIELD_TYPES[type].label}</MenuItemOption>)}
          </MenuOptionGroup>
        </MenuList></Portal>
      </Menu>
      <Box sx={rowCopy} onMouseDown={(event: React.MouseEvent) => { if (event.target === event.currentTarget) { event.preventDefault(); valueRef.current?.focus(); } }}>
        <Box as="input" sx={labelInputSx} value={field.label} required placeholder="label" disabled={disabled} autoFocus={autoFocus} autoComplete="off" spellCheck={false} data-1p-ignore
          aria-label={field.label ? `Label for ${field.label}` : 'Field label'} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onPatch({ ...field, label: event.target.value })} />
        {structured ? properties!.map(property => {
          const source = values!.get(property.path)!, id = `${field.id}:${property.path}`, hidden = property.secret && !revealed;
          const props = { 'aria-label': `Property: ${source.label}`, disabled, autoComplete: 'off', spellCheck: false, 'data-1p-ignore': true, readOnly: ['null', 'object', 'array'].includes(property.kind) };
          return <Box key={id} as="label" display="grid" gridTemplateColumns="minmax(88px, 30%) 1fr" columnGap="8px" alignItems="baseline">
            <Box as="span" sx={hint}>{source.label}</Box>
            {property.kind === 'boolean' && !property.secret
              ? <input type="checkbox" {...props} style={{ width: 20, height: 20, margin: '2px 0', justifySelf: 'start' }} checked={source.value === true} onChange={event => patchProperty(property.path, event.target.checked, event.target)} />
              : property.multiline && !hidden
                ? <Box as="textarea" rows={Math.min(12, Math.max(2, String(source.value).split('\n').length))} {...props} sx={valueInputSx} value={drafts[property.path] ?? String(source.value)} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => patchProperty(property.path, event.target.value, event.target)} />
                : <Box as="input" type={hidden ? 'password' : 'text'} inputMode={property.kind === 'number' ? 'decimal' : 'text'} required={property.kind === 'number'} {...props} sx={valueInputSx} value={drafts[property.path] ?? String(source.value)} onChange={(event: React.ChangeEvent<HTMLInputElement>) => patchProperty(property.path, event.target.value, event.target)} />}
          </Box>;
        }) : multiline
          ? <Box as="textarea" ref={valueRef} rows={Math.min(12, Math.max(2, field.value.split('\n').length))} {...common} />
          : <Box as="input" ref={valueRef} type={masked ? 'password' : 'text'} inputMode={THING_FIELD_TYPES[field.type].inputMode || 'text'} {...common} />}
        {field.type === 'totp' && field.value && <Box as="span" sx={hint} aria-live="off">{code === 'invalid' ? 'Enter a valid TOTP secret or setup link' : code ? `${spaced(code.code)} · ${code.remaining}s` : '—'}</Box>}
        {field.addedAt && <Box as="span" sx={{ ...hint, 'font-weight': '700' }}>{added(field)}</Box>}
        {properties && <Box as="button" type="button" disabled={disabled} onClick={onRaw} sx={quietSx('buttonPlain', { 'justify-self': 'start', 'font-size': '13px', 'margin-left': '-8px' })}>{structured ? 'Edit JSON' : 'Edit individual properties'}</Box>}
      </Box>
      {secret && <Box as="button" type="button" sx={iconButton} aria-label={`${revealed ? 'Hide' : 'Show'} ${name}`} aria-pressed={revealed} onClick={onReveal}>{revealed ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</Box>}
      <Box as="button" type="button" disabled={disabled} sx={{ ...iconButton, color: 'var(--tt-danger, #d6455a)' }} aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><CircleMinus size={18} aria-hidden /></Box>
    </Box>
  </Reorder.Item>;
}

/** A section title commits when the owner leaves it, so clearing it to retype never merges two sections mid-word. */
function SectionTitle({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (next: string) => void }) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  return <Box sx={{ ...editRowSx, minHeight: '36px', padding: '0 12px' }}>
    <Box as="input" sx={quietStyle(bareInput, 'sectionLabel', { 'font-weight': '700', 'font-size': '12px' })} value={draft} placeholder="Section title (optional)" aria-label="Section title" disabled={disabled} autoComplete="off" data-1p-ignore
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)} onBlur={() => { if (draft.trim() !== value) onCommit(draft.trim()); }}
      onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  </Box>;
}

export function ThingFields({ thing, schema, edit = false, disabled = false, copyable = true, locked, options, labels, leading, selectedId, onChange }: ThingFieldsProps) {
  const shape = React.useMemo(() => thingFieldsShape(schema), [schema]);
  const listName = shape.list?.name, types = shape.list?.types || [];
  const fields: ThingField[] = listName && Array.isArray(thing[listName]) ? thing[listName] : [];
  const [revealed, setRevealed] = React.useState<Record<string, boolean>>({});
  const [raw, setRaw] = React.useState<Record<string, boolean>>({});
  const [copied, setCopied] = React.useState<{ id: string; message: string } | null>(null);
  const [focusId, setFocusId] = React.useState('');
  const latest = React.useRef(thing); latest.current = thing;
  const copyEpoch = React.useRef(0);
  const mask = React.useCallback(() => { copyEpoch.current++; setRevealed({}); setCopied(null); }, []);
  React.useEffect(() => {
    const events = activityEvents(window, 'events:components/Thingtime/ThingFields', 'ThingFields');
    for (const name of ['blur', 'thingtime:hide-vault-values', 'thingtime:mask-vault-values']) events.addEventListener(name, mask);
    return () => { copyEpoch.current++; for (const name of ['blur', 'thingtime:hide-vault-values', 'thingtime:mask-vault-values']) events.removeEventListener(name, mask); };
  }, [mask]);
  // Leaving edit mode hides what was revealed while editing.
  React.useEffect(() => { mask(); setRaw({}); setFocusId(''); }, [edit, mask]);
  React.useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(null), 2000); return () => clearTimeout(timer); }, [copied]);
  // A field added from outside (a scanned QR code) is brought to the centre once, in whichever mode is showing.
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!selectedId) return;
    const row = [...(rootRef.current?.querySelectorAll('[data-thing-field]') || [])].find(node => node.getAttribute('data-thing-field') === selectedId);
    row?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [selectedId, edit]);

  const change = (patch: (current: Thing) => Thing) => { if (!edit || disabled || !onChange) return; const next = patch(latest.current); latest.current = next; onChange(next); };
  const changeList = (patch: (current: ThingField[]) => ThingField[]) => { if (listName) change(current => ({ ...current, [listName]: patch(Array.isArray(current[listName]) ? current[listName] : []) })); };
  const copy = async (field: ThingField) => {
    const attempt = ++copyEpoch.current, current = () => attempt === copyEpoch.current;
    try {
      const properties = passwordProperties(field);
      const value = field.type === 'totp' ? (await totpCode(field.value)).code
        : properties ? [...passwordPropertyValues(field).values()].map(source => String(source.value)).filter(Boolean).join('\n') : field.value;
      if (!current()) return;
      await navigator.clipboard.writeText(value);
      if (current()) setCopied({ id: field.id, message: 'Copied' });
    } catch { if (current()) setCopied({ id: field.id, message: 'Could not copy' }); }
  };
  const addField = (at: number, type: ThingFieldType, section: string) => {
    const id = crypto.randomUUID();
    changeList(current => [...current.slice(0, at), { id, label: '', type, value: '', ...(section ? { section } : {}), ...(type === 'structured' ? { structured: true } : {}), ...(type === 'totp' ? { addedAt: new Date().toISOString() } : {}) }, ...current.slice(at)]);
    setFocusId(id);
  };
  const addSection = () => {
    const taken = new Set(fields.map(field => field.section || ''));
    let section = 'Section', count = 1;
    while (taken.has(section)) section = `Section ${++count}`;
    addField(fields.length, 'text', section);
  };
  const label = (name: string) => labels?.[name] || words(name);
  const title = shape.title ? String(thing[shape.title] ?? '') : '';
  const groups = thingFieldSections(fields);
  const root = { ref: rootRef, className: 'thing thing-mod-fields', 'data-thing-fields': edit ? 'edit' : 'view', display: 'grid', minWidth: 0,
    onKeyDown: (event: React.KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && ['z', 'y'].includes(event.key.toLowerCase())) event.stopPropagation(); } };
  const heading = { margin: '0', 'font-size': '20px', 'font-weight': '700', 'line-height': '28px' };

  if (!edit) {
    const shown = groups.map(group => ({ ...group, fields: group.fields.filter(field => field.value.trim() !== '') })).filter(group => group.fields.length);
    const chips = shape.scalars.flatMap(scalar => {
      const value = thing[scalar.name];
      if (scalar.type === 'boolean') return value === true ? [label(scalar.name)] : [];
      if (scalar.type === 'string[]') return Array.isArray(value) ? value.filter((tag: unknown) => typeof tag === 'string' && tag.trim()) as string[] : [];
      return typeof value === 'string' && value ? [value.replace(/-/g, ' ')] : [];
    });
    return <Box {...root}>
      {(shape.title || leading) && <Box display="flex" alignItems="center" gap="12px" minWidth={0} marginBottom="8px">
        {leading}
        <Box display="grid" gap="4px" minWidth={0}>
          {shape.title && <Box as="h3" sx={quietStyle('fieldValue', heading)}>{title}</Box>}
          {chips.length > 0 && <Box display="flex" flexWrap="wrap" gap="4px">{chips.map((text, index) => <Box as="span" key={`${index}:${text}`} sx={quietStyle('chip', { 'white-space': 'normal', 'overflow-wrap': 'anywhere' })}>{text}</Box>)}</Box>}
        </Box>
      </Box>}
      {shown.map((group, at) => <Box as="section" key={group.fields[0].id} sx={quietStyle('section', { gap: '0' }, at && !group.section ? { 'margin-top': '16px' } : false)} aria-label={group.section || undefined}>
        {group.section && <Box as="h4" sx={sectionCaps}>{group.section}</Box>}
        {group.fields.map((field, index) => <Box key={field.id} sx={index ? quietStyle('rowDivider') : undefined}>
          <FieldView field={field} revealed={!!revealed[field.id]} selected={field.id === selectedId} copyable={copyable} copied={copied?.id === field.id ? copied.message : ''} onCopy={() => { void copy(field); }} onReveal={() => setRevealed(previous => ({ ...previous, [field.id]: !previous[field.id] }))} />
        </Box>)}
      </Box>)}
      {!shown.length && <Box as="p" sx={hint}>No saved values yet.</Box>}
      <Box role="status" aria-live="polite" position="absolute" width="1px" height="1px" overflow="hidden" sx={{ clipPath: 'inset(50%)' }}>{copied?.message || ''}</Box>
    </Box>;
  }

  const scalarRow = { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '48px', padding: '0 12px', minWidth: 0 };
  return <Box {...root} gap="12px">
    {(shape.title || leading) && <Box display="flex" alignItems="center" gap="12px" minWidth={0}>
      {leading}
      {shape.title && <Box as="input" sx={quietSx('field', heading)} value={title} required placeholder={label(shape.title)} aria-label={label(shape.title)} disabled={disabled} autoComplete="off" spellCheck={false} data-1p-ignore
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => change(current => ({ ...current, [shape.title!]: event.target.value }))} />}
    </Box>}
    {(groups.length ? groups : [{ section: '', start: 0, fields: [] as ThingField[] }]).map((group, at) => {
      const end = group.start + group.fields.length;
      return <Box as="section" key={group.fields[0]?.id || 'empty'} sx={quietStyle('fieldRows')} aria-label={group.section || 'Fields'}>
        {(group.section || at > 0) && <SectionTitle value={group.section} disabled={disabled} onCommit={next => changeList(current => current.map((field, index) => {
          if (index < group.start || index >= end) return field;
          const { section: _section, ...rest } = field;
          return next ? { ...rest, section: next } : rest;
        }))} />}
        <Reorder.Group as="div" axis="y" values={group.fields.map(field => field.id)} onReorder={(ids: string[]) => changeList(current => {
          const byId = new Map(current.map(field => [field.id, field])), next = [...current];
          ids.forEach((id, offset) => { const field = byId.get(id); if (field) next[group.start + offset] = field; });
          return next;
        })}>
          {group.fields.map((field, offset) => {
            const index = group.start + offset;
            return <FieldEdit key={field.id} field={field} selected={field.id === selectedId} divided={offset > 0} first={index === 0} last={index === fields.length - 1} types={types} disabled={disabled} revealed={!!revealed[field.id]} raw={!!raw[field.id]} autoFocus={field.id === focusId}
              onPatch={next => changeList(current => current.map(item => item.id === field.id ? next : item))}
              onShift={delta => changeList(current => shiftThingField(current, current.findIndex(item => item.id === field.id), delta))}
              onRemove={() => changeList(current => current.filter(item => item.id !== field.id))}
              onReveal={() => setRevealed(previous => ({ ...previous, [field.id]: !previous[field.id] }))}
              onRaw={() => setRaw(previous => ({ ...previous, [field.id]: !previous[field.id] }))} />;
          })}
        </Reorder.Group>
        {types.length > 0 && <Box sx={group.fields.length ? quietStyle('rowDivider') : undefined}><Menu isLazy placement="bottom-start">
          <MenuButton type="button" disabled={disabled} sx={quietSx('buttonPlain', { width: '100%', 'justify-content': 'space-between', padding: '0 12px', color: quietStyle('fieldLabel').color, 'font-weight': '500' })}>
            <Box as="span" display="flex" alignItems="center" justifyContent="space-between" gap="8px" width="100%"><Box as="span" display="flex" alignItems="center" gap="8px"><Plus size={16} aria-hidden />add another field</Box><ChevronDown size={16} aria-hidden /></Box>
          </MenuButton>
          <Portal><MenuList sx={menuList}><TypeMenu types={types} onPick={type => addField(end, type, group.section)} /></MenuList></Portal>
        </Menu></Box>}
      </Box>;
    })}
    {types.length > 0 && <Box as="button" type="button" disabled={disabled} onClick={addSection} sx={quietSx('buttonPlain', { 'justify-self': 'start', 'font-size': '13px' })}><Plus size={16} aria-hidden />add another section</Box>}
    {shape.scalars.length > 0 && <Box as="section" sx={quietStyle('fieldRows')} aria-label="Details">
      {shape.scalars.map(scalar => {
        const off = disabled || !!locked?.[scalar.name], value = thing[scalar.name];
        if (scalar.type === 'boolean') return <Box as="label" key={scalar.name} sx={{ ...scalarRow, justifyContent: 'space-between', cursor: off ? 'default' : 'pointer' }}>
          <Box as="span" sx={quietStyle('fieldValue')}>{label(scalar.name)}</Box>
          <input type="checkbox" style={{ width: 20, height: 20, margin: 0 }} checked={value === true} disabled={off} onChange={event => change(current => ({ ...current, [scalar.name]: event.target.checked }))} />
        </Box>;
        const body = scalar.type === 'enum'
          ? <Box as="select" sx={quietStyle(valueInputSx, { cursor: 'pointer' })} value={typeof value === 'string' ? value : ''} disabled={off} aria-label={label(scalar.name)} onChange={(event: React.ChangeEvent<HTMLSelectElement>) => change(current => ({ ...current, [scalar.name]: event.target.value }))}>
            {(options?.[scalar.name] || scalar.values || []).map(option => <option key={option} value={option}>{option.replace(/-/g, ' ')}</option>)}
          </Box>
          : <Box as="textarea" sx={valueInputSx} rows={Math.max(1, Array.isArray(value) ? value.length : 1)} value={Array.isArray(value) ? value.join('\n') : ''} disabled={off} placeholder="one per line" aria-label={label(scalar.name)} autoComplete="off" spellCheck={false}
            onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => change(current => ({ ...current, [scalar.name]: event.target.value.split('\n') }))} />;
        return <Box as="label" key={scalar.name} sx={{ ...editRowSx, padding: '5px 12px', display: 'grid', gap: 0, alignItems: 'stretch' }}>
          <Box as="span" sx={quietStyle('fieldLabel')}>{label(scalar.name)}</Box>{body}
        </Box>;
      })}
    </Box>}
  </Box>;
}
