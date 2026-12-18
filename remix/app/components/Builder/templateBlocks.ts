import { parseTransientBinding, TRANSIENT_BLOCK_ACTION } from './transientBlockActions';
import { componentScopeValue, defaultsFromArgs, isReorderSpec, listValues, resolveTemplate, sanitizeArgSpecs } from '../ComponentsLibrary/componentTemplate';
import { listLength } from '../ComponentsLibrary/listSelection';
import { DEFAULT_FEATURE_LIMITS, type FeatureLimits } from '../../api/utils/subscriptions/featureLimits';
import type { WebpageBlock } from './webpageBlocks';

/** Expand authored HTML templates, preserving bindings rather than a rendered snapshot.
 * Unsupported executable/template operators fail explicitly: never flatten away behaviour. */
export function templateToBlocks(template: unknown, id: (kind: string) => string): WebpageBlock[] {
 const visit = (node: any): WebpageBlock[] => {
  if (node == null) return [];
  if (Array.isArray(node)) return node.flatMap(visit);
  if (typeof node === 'string' || typeof node === 'number') return [{ id: id('text'), type: 'element', tag: 'span', text: String(node) }];
  if (typeof node !== 'object') throw new Error('Unsupported template value');
  if (node.ttTemplate) return visit(node.ttTemplate);
  if (node.ttIf) {
   const { then, else: otherwise, ...condition } = node.ttIf;
   return [{ id: id('condition'), type: 'condition', condition, children: visit(then) },
    ...(otherwise === undefined ? [] : [{ id: id('otherwise'), type: 'condition' as const, condition: { ...condition, negate: true }, children: visit(otherwise) }])];
  }
  if (node.ttEach) {
   const { arg, node: row, empty, max, keyArg, where, search, sort, before, after, key, keyField, offset, offsetArg, maxArg, pageArg, virtualize } = node.ttEach;
   if (typeof arg !== 'string' || row === undefined) throw new Error('This repeated template cannot be expanded into blocks.');
   if (empty !== undefined && typeof empty !== 'string') throw new Error('This repeated template has an empty branch that cannot yet be expanded into editable blocks.');
   if (before !== undefined || after !== undefined) throw new Error('This repeated template has before/after nodes that cannot yet be expanded into editable blocks; put the pager in its own block.');
   // Keys and windows carry over: the expanded collection draws the same page
   // of the same keyed rows (virtualize applies to component templates only).
   const field = keyField !== undefined ? keyField : key;
   const carried = { keyField: field, offset, offsetArg, maxArg, pageArg, virtualize };
   return [{ id: id('collection'), type: 'collection', props: { itemsPath: arg, ...(typeof keyArg === 'string' ? { itemsKeyArg: keyArg } : {}), transparent: true, templateEach: true, ...(empty === undefined ? {} : { empty }), ...(max === undefined ? {} : { maxItems: max }), ...(where === undefined ? {} : { where }), ...(search === undefined ? {} : { search }), ...(sort === undefined ? {} : { sort }),
    ...Object.fromEntries(Object.entries(carried).filter(([, value]) => value !== undefined)) }, children: visit(row) }];
  }
  if (node.ttFormat) return [{ id: id('value'), type: 'element', tag: 'span', format: node.ttFormat }];
  if (!node.tag || Object.keys(node).some(key => key.startsWith('tt') && !['ttAction', 'ttActionInputs', 'ttReorder'].includes(key))) throw new Error('This template operator cannot yet be expanded into blocks.');
  if (node.ttReorder !== undefined && !isReorderSpec(node.ttReorder)) throw new Error('This ttReorder needs { action, inputs?, handle? } before it can be expanded into blocks.');
  const { itemTemplate, ...props } = node.props || {};
  if (node.ttAction) props['data-tt-action'] = node.ttAction;
  if (node.ttActionInputs !== undefined) props['data-tt-action-inputs'] = node.ttActionInputs;
  // Kept whole, unresolved, like ttActionInputs; resolveBlockProps turns it into the live props.
  if (node.ttReorder !== undefined) props['data-tt-reorder'] = node.ttReorder;
  if (node.tag === 'tt-collection') return [{ id: id('collection'), type: 'collection', props, children: visit(itemTemplate) }];
  // These are existing guarded Builder primitives. Keep the intrinsic node as
  // an editable boundary and expand its authored children independently.
  if (node.tag.startsWith('tt-') && !['tt-media-pipeline', 'tt-mapbox', 'tt-form', 'tt-select', 'tt-style', 'tt-change', 'tt-upload', 'tt-menu', 'tt-rich-text'].includes(node.tag))
   throw new Error(`The ${node.tag} control cannot yet be expanded into blocks.`);
  const children = Array.isArray(node.children) ? node.children : node.children == null ? [] : [node.children];
  const textOnly = children.every((child: unknown) => typeof child === 'string' || typeof child === 'number');
  return [{ id: id(node.tag), type: 'element', tag: node.tag, props,
   ...(textOnly ? { text: children.join('') } : { children: children.flatMap(visit) }) }];
 };
 return visit(template);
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
 const args = markerInstance ? resolveTemplate(block.args || {}, scope) as Record<string, unknown> : block.args || {};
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
 return resolved;
}
