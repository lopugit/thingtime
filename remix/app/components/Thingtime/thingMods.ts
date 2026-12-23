// Data-only, bounded presentation mods. Values never select executable code.
import type { FieldType, PasswordField } from '~/passwords/model';
import type { ThingtimeSchemaField } from '~/schemas/registry';

export type ThingFieldType = FieldType;
/** One entry of a schema's ordered field list: a labelled, typed value the owner can add, rename, reorder and remove. */
export type ThingField = PasswordField;
/** `layout: 'fields'` selects the controlled, schema-driven renderer instead of the JSON tree.
 * `layout: 'nested'` selects the controlled nested editor: any Thing value, at any depth, with a
 * type chosen per value. `indent` insets nested fields under their parent (default: the viewer's choice). */
export type ThingMods = { layout: 'fields' } | { layout: 'nested'; indent?: boolean };
export type ThingFieldsSchema = { kind?: string; fields: readonly ThingtimeSchemaField[] };

/** How each field type is offered and edited. Key order is the order of the "add another field" menu;
 * `more` types sit below its divider. Whether a type is concealed comes from `passwordFieldIsSecret`. */
export const THING_FIELD_TYPES: Record<ThingFieldType, { label: string; multiline?: boolean; inputMode?: 'email' | 'url' | 'tel' | 'numeric'; more?: boolean }> = {
  text: { label: 'Text' },
  url: { label: 'URL', inputMode: 'url' },
  email: { label: 'Email', inputMode: 'email' },
  address: { label: 'Address', multiline: true },
  date: { label: 'Date' },
  totp: { label: 'One-Time Password' },
  password: { label: 'Password' },
  phone: { label: 'Phone', inputMode: 'tel' },
  notes: { label: 'Notes', multiline: true },
  'month-year': { label: 'Month and year', more: true },
  'credit-card-number': { label: 'Card number', inputMode: 'numeric', more: true },
  'credit-card-type': { label: 'Card type', more: true },
  gender: { label: 'Gender', more: true },
  menu: { label: 'Menu', more: true },
  reference: { label: 'Reference', more: true },
  'ssh-key': { label: 'SSH key', multiline: true, more: true },
  structured: { label: 'Structured data (JSON)', multiline: true, more: true }
};

export type ThingFieldsShape = {
  /** The required text field shown as the heading. */
  title?: string;
  /** The ordered field list and the types its schema allows, in menu order. */
  list?: { name: string; types: ThingFieldType[] };
  /** Remaining top-level choices, switches and tag lists. */
  scalars: ThingtimeSchemaField[];
};

/** Reads what the fields layout draws from a schema. A schema fits when it has an ordered
 * list of `{ label, type, value }` entries; nested objects and open records are left to the host. */
export function thingFieldsShape(schema: ThingFieldsSchema | undefined): ThingFieldsShape {
  const fields = schema?.fields || [];
  const names = (field: ThingtimeSchemaField) => new Set((field.children || []).map(child => child.name));
  const listField = fields.find(field => field.type === 'array' && ['label', 'type', 'value'].every(name => names(field).has(name)));
  const allowed = listField?.children?.find(child => child.name === 'type')?.values;
  const title = fields.find(field => field.type === 'string' && field.required && !field.system && (field.name === 'title' || field.name === 'name'))?.name;
  return {
    ...(title ? { title } : {}),
    ...(listField ? { list: { name: listField.name, types: (Object.keys(THING_FIELD_TYPES) as ThingFieldType[]).filter(type => !allowed || allowed.includes(type)) } } : {}),
    scalars: fields.filter(field => !field.system && field.name !== title && ['enum', 'boolean', 'string[]'].includes(field.type))
  };
}

/** Consecutive fields with the same section form one group, in list order. */
export function thingFieldSections<T extends { section?: string }>(fields: readonly T[]): { section: string; start: number; fields: T[] }[] {
  const groups: { section: string; start: number; fields: T[] }[] = [];
  fields.forEach((field, index) => {
    const section = field.section || '', last = groups[groups.length - 1];
    if (last && last.section === section) last.fields.push(field); else groups.push({ section, start: index, fields: [field] });
  });
  return groups;
}

export function moveThingField<T>(fields: readonly T[], index: number, delta: number): T[] {
  const next = [...fields], target = index + delta;
  if (!Number.isInteger(index) || !Number.isInteger(delta) || index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Move one step up or down. Stepping past the edge of a section joins the neighbouring
 * section instead of swapping, so a section is never split in two. */
export function shiftThingField<T extends { section?: string }>(fields: readonly T[], index: number, delta: -1 | 1): T[] {
  const current = fields[index], neighbour = fields[index + delta];
  if (!current || !neighbour) return [...fields];
  if ((current.section || '') === (neighbour.section || '')) return moveThingField(fields, index, delta);
  const { section: _section, ...rest } = current;
  return fields.map((field, at) => at === index ? { ...rest, ...(neighbour.section ? { section: neighbour.section } : {}) } as T : field);
}
