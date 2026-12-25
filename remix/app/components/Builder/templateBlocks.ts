import { parseTransientBinding, TRANSIENT_BLOCK_ACTION } from './transientBlockActions';
import { componentScopeValue, defaultsFromArgs, isReorderSpec, isSnapSpec, listValues, mapParts, resolveTemplate, sanitizeArgSpecs, slotsOf, templateDefinitions, templatesBody, TEMPLATE_NAME, withoutDataSources } from '../ComponentsLibrary/componentTemplate';
import { listLength } from '../ComponentsLibrary/listSelection';
import { DEFAULT_FEATURE_LIMITS, type FeatureLimits } from '../../api/utils/subscriptions/featureLimits';
import type { WebpageBlock, WebpageBlockPart } from './webpageBlocks';

const isPlainObject = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Expand authored HTML templates, preserving bindings rather than a rendered snapshot.
 * Unsupported executable/template operators fail explicitly: never flatten away behaviour.
 * ttUse is inlined at each use inside a `wrap` block (props + page context
 * scope), its ttSlots as `wrap` blocks drawn in the caller's scope. */
type TemplateEntry = { node: unknown; registry: Map<string, TemplateEntry>; used: { value: boolean } };
type Expansion = { registry: Map<string, TemplateEntry>; active: string[]; slots?: { slots: Record<string, unknown>; caller: Expansion } };
const VALUE_OPERATORS = ['ttExpr', 'ttCount', 'ttArg'];
const scalar = (value: unknown): value is string | number => typeof value === 'string' || typeof value === 'number';

export function templateToBlocks(template: unknown, id: (kind: string) => string): WebpageBlock[] {
 const inPart = (blocks: WebpageBlock[], part: WebpageBlockPart) => blocks.map(block => ({ ...block, part }));
 const childBlocks = (children: unknown[], at: Expansion): WebpageBlock[] =>
  children.flatMap((child): WebpageBlock[] => scalar(child) ? [{ id: id('text'), type: 'element', tag: 'span', value: child }] : visit(child, at));
 const visit = (node: any, at: Expansion): WebpageBlock[] => {
  if (node == null) return [];
  if (Array.isArray(node)) return node.flatMap(child => visit(child, at));
  if (scalar(node)) return [{ id: id('text'), type: 'element', tag: 'span', text: String(node) }];
  if (typeof node !== 'object') throw new Error('Unsupported template value');
  if (node.ttTemplate) return visit(node.ttTemplate, at);
  if (node.ttTemplates !== undefined) {
   const registry = new Map(at.registry);
   const entries = templateDefinitions(node.ttTemplates).map(([name, body]) => {
    const entry: TemplateEntry = { node: body, registry, used: { value: false } };
    registry.set(name, entry);
    return [name, entry] as const;
   });
   const blocks = visit(templatesBody(node), { ...at, registry });
   const unused = entries.find(([, entry]) => !entry.used.value);
   if (unused) throw new Error(`The template "${unused[0]}" is never used; remove it or use it before expanding into blocks.`);
   return blocks;
  }
  if (node.ttUse !== undefined) {
   const name = typeof node.ttUse === 'string' ? node.ttUse : '';
   const entry = TEMPLATE_NAME.test(name) ? at.registry.get(name) : undefined;
   if (!entry) return node.fallback === undefined ? [] : visit(node.fallback, at);
   if (at.active.includes(name)) throw new Error(`The template "${name}" uses itself, so it cannot be expanded into blocks.`);
   if (node.props !== undefined && !isPlainObject(node.props)) throw new Error(`The props of the template use "${name}" must be an object to expand into blocks.`);
   entry.used.value = true;
   return [{ id: id('use'), type: 'element', tag: 'div', wrap: { ttUse: name, ...(node.props === undefined ? {} : { props: node.props }) },
    children: visit(entry.node, { registry: entry.registry, active: [...at.active, name], slots: { slots: slotsOf(node), caller: at } }) }];
  }
  if (node.ttSlot !== undefined) {
   const name = typeof node.ttSlot === 'string' && node.ttSlot ? node.ttSlot : 'default';
   const content = at.slots && Object.prototype.hasOwnProperty.call(at.slots.slots, name) ? at.slots.slots[name] : undefined;
   if (!at.slots || content === undefined || !TEMPLATE_NAME.test(name)) return node.fallback === undefined ? [] : visit(node.fallback, at);
   if (node.bind !== undefined && !isPlainObject(node.bind)) throw new Error(`The bind of the slot "${name}" must be an object to expand into blocks.`);
   return [{ id: id('slot'), type: 'element', tag: 'div', wrap: { ttSlot: name, ...(node.bind === undefined ? {} : { bind: node.bind }) },
    children: visit(content, at.slots.caller) }];
  }
  if (node.ttLet !== undefined) {
   const { bind, node: body, onError, ...rest } = isPlainObject(node.ttLet) ? node.ttLet : {} as Record<string, any>;
   if (!isPlainObject(bind) || Object.keys(rest).length || (onError !== undefined && !scalar(onError)))
    throw new Error('This ttLet cannot yet be expanded into blocks: it needs { bind, node } and a text onError.');
   return [{ id: id('let'), type: 'element', tag: 'div', wrap: { ttLet: { bind, ...(onError === undefined ? {} : { onError }) } }, children: visit(body, at) }];
  }
  if (VALUE_OPERATORS.some(key => key in node)) {
   if ('ttExpr' in node && node.onError !== undefined && !scalar(node.onError)) throw new Error('This ttExpr draws an element on error, which cannot yet be expanded into blocks.');
   return [{ id: id('value'), type: 'element', tag: 'span', value: node }];
  }
  if (node.ttIf) {
   const { then, else: otherwise, ...condition } = node.ttIf;
   return [{ id: id('condition'), type: 'condition', condition, children: visit(then, at) },
    ...(otherwise === undefined ? [] : [{ id: id('otherwise'), type: 'condition' as const, condition: { ...condition, negate: true }, children: visit(otherwise, at) }])];
  }
  if (node.ttEach) {
   const { arg, node: row, empty, max, keyArg, where, search, sort, before, after, key, keyField, offset, offsetArg, maxArg, pageArg, virtualize } = node.ttEach;
   if (typeof arg !== 'string' || row === undefined) throw new Error('This repeated template cannot be expanded into blocks.');
   // Keys and windows carry over: the expanded collection draws the same page
   // of the same keyed rows (virtualize applies to component templates only).
   // before/after/empty nodes become child blocks drawn in their own place.
   const field = keyField !== undefined ? keyField : key;
   const carried = { keyField: field, offset, offsetArg, maxArg, pageArg, virtualize };
   const emptyText = typeof empty === 'string';
   return [{ id: id('collection'), type: 'collection', props: { itemsPath: arg, ...(typeof keyArg === 'string' ? { itemsKeyArg: keyArg } : {}), transparent: true, templateEach: true, ...(emptyText ? { empty } : {}), ...(max === undefined ? {} : { maxItems: max }), ...(where === undefined ? {} : { where }), ...(search === undefined ? {} : { search }), ...(sort === undefined ? {} : { sort }),
    ...Object.fromEntries(Object.entries(carried).filter(([, value]) => value !== undefined)) },
    children: [...visit(row, at), ...inPart(visit(before, at), 'before'), ...inPart(visit(after, at), 'after'), ...(emptyText ? [] : inPart(visit(empty, at), 'empty'))] }];
  }
  if (node.ttFormat) return [{ id: id('value'), type: 'element', tag: 'span', format: node.ttFormat }];
  if (!node.tag || Object.keys(node).some(key => key.startsWith('tt') && !['ttAction', 'ttActionInputs', 'ttReorder', 'ttSnap'].includes(key))) throw new Error('This template operator cannot yet be expanded into blocks.');
  if (node.ttReorder !== undefined && !isReorderSpec(node.ttReorder)) throw new Error('This ttReorder needs { action, inputs?, handle? } before it can be expanded into blocks.');
  if (node.ttSnap !== undefined && !isSnapSpec(node.ttSnap)) throw new Error('This ttSnap needs { edge, at, handle?, disabled?, stops } with $ui steps in each run before it can be expanded into blocks.');
  const { itemTemplate, ...props } = node.props || {};
  if (node.ttAction) props['data-tt-action'] = node.ttAction;
  if (node.ttActionInputs !== undefined) props['data-tt-action-inputs'] = node.ttActionInputs;
  // Kept whole, unresolved, like ttActionInputs; resolveBlockProps turns it into the live props.
  if (node.ttReorder !== undefined) props['data-tt-reorder'] = node.ttReorder;
  if (node.ttSnap !== undefined) props['data-tt-snap'] = node.ttSnap;
  if (node.tag === 'tt-collection') return [{ id: id('collection'), type: 'collection', props, children: visit(itemTemplate, at) }];
  // These are existing guarded Builder primitives. Keep the intrinsic node as
  // an editable boundary and expand its authored children independently.
  if (node.tag.startsWith('tt-') && !['tt-media-pipeline', 'tt-mapbox', 'tt-form', 'tt-select', 'tt-style', 'tt-change', 'tt-upload', 'tt-menu', 'tt-rich-text', 'tt-effect', 'tt-dialog'].includes(node.tag))
   throw new Error(`The ${node.tag} control cannot yet be expanded into blocks.`);
  // A dialog's trigger and close content are its own editable child blocks.
  const parts: WebpageBlock[] = [];
  if (node.tag === 'tt-dialog') for (const [prop, part] of [['triggerContent', 'trigger'], ['closeContent', 'close']] as const) {
   if (props[prop] === undefined || scalar(props[prop])) continue;
   parts.push(...inPart(visit(props[prop], at), part));
   delete props[prop];
  }
  let children = Array.isArray(node.children) ? node.children : node.children == null ? [] : [node.children];
  // So is the marker a map draws for several that would overlap.
  if (node.tag === 'tt-mapbox') {
   const overlap = mapParts(children).overlap as unknown[] | undefined;
   if (overlap) { parts.push(...inPart(visit(overlap, at), 'overlap')); children = children.filter((child: unknown) => !overlap.includes(child)); }
  }
  // A map's text child is its marker, so it stays a child block.
  const textOnly = !parts.length && children.every(scalar) && !(node.tag === 'tt-mapbox' && children.length);
  return [{ id: id(node.tag), type: 'element', tag: node.tag, props,
   ...(textOnly ? { text: children.join('') } : { children: [...parts, ...childBlocks(children, at)] }) }];
 };
 return visit(template, { registry: new Map(), active: [] });
}

/** The same ttEach list/object-entry conversion, author "max" and tier limit
 * as the canonical template resolver; ordinary collections keep their own rules. */
export function templateEachRows(raw: unknown, maximum: unknown, limits: FeatureLimits = DEFAULT_FEATURE_LIMITS): unknown[] {
 const list = listValues(raw);
 const count = listLength(list.length, maximum, limits.listItems);
 return count < list.length ? list.slice(0, count) : list;
}

export function templateEachRowScope(scope: Record<string, unknown>, item: unknown, index: number, count: number, total?: number): Record<string, unknown> {
 return { ...scope, item, index, n: index + 1, count, first: index === 0, last: index === count - 1, collection: { index, count }, ...(total === undefined ? {} : { total, remaining: total - count }) };
}

/** Build the JSON-only replacement for an expanded Component block. Timeline
 * draft events reject undefined values, even on optional metadata keys. */
export function expandedComponentBlock(entry: WebpageBlock, componentCrystal: Record<string, any> | undefined, children: WebpageBlock[]): WebpageBlock {
 const source = entry.source || componentCrystal?.source;
 const args = { ...defaultsFromArgs(sanitizeArgSpecs(componentCrystal?.args)), ...componentCrystal?.savedArgs, ...entry.args };
 return {
  id: entry.id, type: 'container', direction: 'column', gap: 0,
  ...(entry.css ? { css: entry.css } : {}),
  ...(source ? { source } : {}),
  args: Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined)) as WebpageBlock['args'],
  ...(entry.argBindings ? { argBindings: entry.argBindings } : {}),
  children
 };
}

/** Instance bindings read parent data once; literal/default arguments stay data. */
export function resolveBlockArguments(block: WebpageBlock, scope: Record<string, unknown>, markerInstance = false): Record<string, unknown> {
 // A map marker fills tokens in text values; a Thing or list value stays as stored.
 const args = Object.fromEntries(Object.entries(block.args || {}).map(([key, value]) => [key, markerInstance && typeof value === 'string' ? resolveTemplate(value, scope) : value]));
 const resolved = resolveBlockProps(block.argBindings || {}, scope);
 const bindings = Object.fromEntries(Object.entries(resolved).map(([key, value]) => [key,
  typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ? value : '']));
 return { ...args, ...bindings };
}

/** DOM properties preserve scalar types for exact bindings; interpolated text stays text. */
export function resolveBlockProps(props: Record<string, unknown>, scope: Record<string, unknown>): Record<string, unknown> {
 const resolved = resolveTemplate(props, scope) as Record<string, unknown>;
 if (props['data-tt-action-refs']) {
  const node = resolveTemplate({ tag:'button', ttAction:props['data-tt-action'], ttActionRefs:props['data-tt-action-refs'] },scope) as any;
  resolved['data-tt-action'] = node?.props?.['data-tt-action'];
  delete resolved['data-tt-action-refs'];
 }
 for (const [key, value] of Object.entries(props)) {
  if (typeof value !== 'string' || (key === 'data-tt-action' && props['data-tt-action-refs'])) continue;
  const match = value.match(/^\{([^{}]+)\}$/);
  if (match) resolved[key] = componentScopeValue(scope, match[1]);
 }
 // Compatibility for saved intrinsic layouts authored before action inputs
 // became structured props. Parse only the closed transient scalar envelope;
 // other Action strings retain their normal binding semantics.
 if (props['data-tt-action'] === TRANSIENT_BLOCK_ACTION && typeof props['data-tt-action-inputs'] === 'string') {
  const legacy = parseTransientBinding(props['data-tt-action-inputs']);
  if (legacy) resolved['data-tt-action-inputs'] = resolveTemplate({ operation: legacy.operation, ...legacy.inputs }, scope);
 }
 // A stored ttReorder spec resolves exactly as on a template node. Only the spec
 // counts (copies rebind its Action through its refs): a bare string is inert.
 if (props['data-tt-reorder'] !== undefined) {
  const live = (resolveTemplate({ tag: 'div', ttReorder: props['data-tt-reorder'] }, scope) as any)?.props || {};
  for (const key of ['data-tt-reorder', 'data-tt-reorder-inputs', 'data-tt-reorder-handle']) {
   if (live[key] === undefined) delete resolved[key];
   else resolved[key] = live[key];
  }
 }
 if (props['data-tt-snap'] !== undefined) {
  const live = (resolveTemplate({ tag: 'div', ttSnap: props['data-tt-snap'] }, scope) as any)?.props?.['data-tt-snap'];
  if (live === undefined) delete resolved['data-tt-snap'];
  else resolved['data-tt-snap'] = live;
 }
 // An Action source or row template must be written on the block, not read from data.
 return withoutDataSources(resolved);
}
