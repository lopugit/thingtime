import { PublicError } from '../errors/safeError';
import { serverScanGuard } from '../serverWorkGuard';
import type { WorkGuard } from '../../../utils/workGuard';
import { defaultsFromArgs, isMapNode, markerScope, sanitizeArgSpecs, visitStoredTemplateActions, iterateStoredTemplateActions, feedComputedActions, StoredReferenceUnsupportedError, type ComputedActions } from '../../../components/ComponentsLibrary/componentTemplate';

// Only executable, persisted references form composition edges. Runtime input
// and arbitrary metadata never grant read authority.
export type CompositionReference = { kind: 'component' | 'action' | 'data' | 'schema'; ref: string; optional?: true; args?: Record<string, unknown>;
	/** Checked when a collaborator saves and followed by a copy with the reader's
	 * own access. It gives a page's visitors nothing. */
	unshared?: true };
const literal = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 128 && !/[{}$\s]/.test(value);

const RUNTIME_NAMES = ['result', 'state', 'error', 'last', 'viewer', 'query', 'installing', 'installAvailable', 'hasSource', 'pending', 'pendingAction', 'page', 'collection', 'item', 'index', 'n', 'count', 'first', '__proto__', 'constructor', 'prototype'];
export const storedComponentScope = (crystal: Record<string, any>, args?: Record<string, unknown>): Record<string, unknown> => {
	const scope: Record<string, unknown> = { ...defaultsFromArgs(sanitizeArgSpecs(crystal.args)), ...crystal.savedArgs, ...args };
	// Runtime source scope overrides these even when an author saved an arg
	// with the same name. Loop locals are bound only by their actual wrapper.
	for (const key of RUNTIME_NAMES) delete scope[key];
	return scope;
};

export const compositionReferences = (kinds: string[], crystal: Record<string, any>, args?: Record<string, unknown>, guard: WorkGuard = serverScanGuard(), computed?: ComputedActions): CompositionReference[] => {
	const refs = new Map<string, CompositionReference>();
	const add = (kind: CompositionReference['kind'], ref: unknown, optional = false, unshared = false) => {
		if (!literal(ref)) return;
		const key = `${kind}:${ref}`;
		const known = refs.get(key);
		refs.set(key, { kind, ref, ...(optional && (!known || known.optional) ? { optional: true as const } : {}), ...(unshared && (!known || known.unshared) ? { unshared: true as const } : {}) });
	};
	const source = (value: any) => add('action', value?.action);
	const template = (value: unknown, scope: Record<string, unknown>) => visitStoredTemplateActions(value, scope, (ref, _node, _raw, found) => add('action', ref, false, found.unshared), guard, computed);
	const render = () => template(crystal.render, kinds.includes('component') ? storedComponentScope(crystal, args) : {});
	if (kinds.includes('webpage')) visitStoredBlocks(crystal.blocks, (block, scope) => {
  if (block.type === 'component' && literal(block.component)) {
   const blockArgs = block.args && typeof block.args === 'object' && !Array.isArray(block.args) ? block.args : undefined;
   refs.set(`component:${block.component}:${JSON.stringify(blockArgs)}`, { kind: 'component', ref: block.component, ...(blockArgs ? {args:blockArgs} : {}) });
   // A binding replaces an argument when the page is drawn, for the save check only.
   if (computed && block.argBindings) refs.set(`component:${block.component}:${JSON.stringify([blockArgs, block.argBindings])}`, { kind: 'component', ref: block.component, args: { ...blockArgs, ...block.argBindings } });
  } else feedComputedActions(computed, block.argBindings);
  feedComputedActions(computed, block.wrap?.ttLet?.bind);
  if (block.wrap?.ttUse !== undefined) feedComputedActions(computed, { default: block.children });
  if (block.type === 'collection') feedComputedActions(computed, { item: [block.props?.itemsPath, block.props?.itemsKeyArg] });
  source(block.source);
  if (block.type === 'collection') source(block.props?.source);
  for (const value of blockTemplates(block)) template(value, scope);
 });
	if (kinds.includes('component')) { source(crystal.source); render(); }
	if (kinds.includes('schema')) render();
	if (kinds.includes('action') && Array.isArray(crystal.steps)) {
		for (const step of crystal.steps) {
			if (step?.op === 'actions.invoke' || step?.op === 'each') add('action', step.action);
			if (['things.get', 'things.update', 'things.delete'].includes(step?.op)) add('data', step.id);
			if (typeof step?.op === 'string' && step.op.startsWith('things.')) add('schema', step.schema);
		}
		for (const capability of crystal.capabilities || []) {
			// A read scope can be a descriptive data.schema label without a
			// physical schema Thing. Copy its definition when one exists.
			if (Array.isArray(capability?.schemas)) capability.schemas.forEach((ref: unknown) => add('schema', ref, true));
		}
	}
	if (kinds.includes('data')) add('schema', crystal.schemaId);
	return [...refs.values()];
};

/** One text per Action key that only drawing the page settles, with every stored
 * value it can take: another text means another control or another value. */
export const computedActionKeys = ({ keys, feeds }: ComputedActions, guard: WorkGuard = serverScanGuard()): Set<string> => {
	const found = new Set<string>();
	for (const { text, scope } of keys) {
		// An argument without a value draws no control.
		const unset = /^\{(\w+)\}$/.exec(text)?.[1];
		if (unset && Object.prototype.hasOwnProperty.call(scope, unset) && scope[unset] === undefined && !feeds.has(unset) && !RUNTIME_NAMES.includes(unset)) continue;
		const seen = new Set<string>(), pending = [text], all: string[] = [];
		while (pending.length) {
			const part = pending.pop()!;
			guard.step();
			all.push(part);
			for (const word of part.match(/[^\s.,:{}[\]"\\]+/g) ?? []) {
				if (seen.has(word)) continue;
				seen.add(word);
				guard.step();
				const saved = Object.prototype.hasOwnProperty.call(scope, word) ? scope[word] : undefined;
				for (const value of [...(saved === undefined ? [] : [saved]), ...(feeds.get(word) ?? [])]) pending.push(`${word}=${JSON.stringify(value)}`);
			}
		}
		found.add([all[0], ...[...new Set(all.slice(1))].sort()].join('\n'));
	}
	return found;
};

export const sharedOperationAllowed = (op: string): boolean =>
	['return', 'compute', 'fail', 'things.get', 'things.search', 'actions.invoke', 'each'].includes(op);

/** Iterative stored-block traversal shares the same scope boundaries as the renderer.
 * Runtime rows/results never create persistent grants. Cycles are invalid input. */
export function visitStoredBlocks(nodes: unknown, visit: (block: Record<string, any>, scope: Record<string, unknown>) => void): void {
 const pending = Array.isArray(nodes) ? nodes.map(block => ({block, frame:{ scope:{} as Record<string,unknown>, callers: [] as Record<string,unknown>[] }})).reverse() : [];
 const seen = new WeakSet<object>();
 while (pending.length) {
  const {block,frame:parent} = pending.pop()!;
  if (!block || typeof block !== 'object') continue;
  if (seen.has(block)) throw new PublicError('Cyclic or repeated block reference');
  seen.add(block);
  const scope = block.source || (block.args && block.type !== 'component') ? storedComponentScope({},block.args) : parent.scope;
  visit(block,scope);
  const frame = wrappedChildFrame(block, scope, parent.callers);
  if (Array.isArray(block.children)) for (const child of [...block.children].reverse()) pending.push({block:child,frame});
 }
}

/** The stored scope an expanded ttUse / ttSlot / ttLet block gives its
 * children, as discovery sees the template operator: a template body has its
 * props and slot values unbound (its references must be literal), slot
 * content is visited in the caller's scope, ttLet names are unbound. Inside a
 * map marker the point's names are unbound too: an argument called `point` is
 * not what the marker reads. */
export function wrappedChildFrame(block: Record<string, any>, scope: Record<string, unknown>, callers: Record<string, unknown>[]): { scope: Record<string, unknown>; callers: Record<string, unknown>[] } {
 const wrap = block.type === 'element' && block.wrap && typeof block.wrap === 'object' ? block.wrap : undefined;
 if (!wrap) return isMapNode(block) ? { scope: markerScope(scope), callers: callers.map(caller => markerScope(caller)) } : { scope, callers };
 if ('ttUse' in wrap) return { scope: { props: undefined, slot: undefined }, callers: [...callers, scope] };
 if ('ttSlot' in wrap) return { scope: { ...(callers[callers.length - 1] ?? scope), slot: undefined }, callers: callers.slice(0, -1) };
 const names = wrap.ttLet?.bind && typeof wrap.ttLet.bind === 'object' ? Object.keys(wrap.ttLet.bind) : [];
 return { scope: { ...scope, ...Object.fromEntries(names.map(name => [name, undefined])) }, callers };
}
// An element block keeps its ttReorder spec ({ action, inputs, handle, ttActionRefs }) whole in data-tt-reorder.
export const blockActionTemplate = (block: Record<string,any>) => ({tag:block.tag,props:block.props,ttAction:block.props?.['data-tt-action'],ttActionRefs:block.props?.['data-tt-action-refs'],ttReorder:block.props?.['data-tt-reorder']});
/** Everything a page block resolves as a template: its element, what an expanded
 * ttUse or ttSlot hands on, and what a computed value draws when it fails. */
export const blockTemplates = (block: Record<string, any>): Record<string, any>[] => {
	if (block.type !== 'element') return [{ props: block.props }];
	const { wrap, value } = block;
	return [
		blockActionTemplate(block),
		...(wrap?.ttUse !== undefined ? [{ ttUse: wrap.ttUse, props: wrap.props }] : []),
		...(wrap?.ttSlot !== undefined ? [{ ttSlot: wrap.ttSlot, bind: wrap.bind }] : []),
		// ttTemplate: a position visitors are given nothing from.
		...(value?.ttExpr !== undefined ? [{ ttTemplate: value.onError }] : [])
	];
};

export function* iterateStoredBlocks(nodes: unknown, signal?: AbortSignal): Generator<{ block: Record<string, any>; scope: Record<string, unknown> } | null> {
	const stack: { items: Iterator<any>; scope: Record<string, unknown>; callers: Record<string, unknown>[]; owner?: object }[] = [];
	if (Array.isArray(nodes)) stack.push({ items: nodes.values(), scope: {}, callers: [] });
	const active = new WeakSet<object>();
	while (stack.length) {
		signal?.throwIfAborted();
		const frame = stack[stack.length - 1], next = frame.items.next();
		if (next.done) { stack.pop(); if (frame.owner) active.delete(frame.owner); continue; }
		yield null;
		const block = next.value;
		if (!block || typeof block !== 'object') continue;
		if (active.has(block)) throw new StoredReferenceUnsupportedError('Cyclic stored block tree');
		const scope = block.source || (block.args && block.type !== 'component') ? storedComponentScope({}, block.args) : frame.scope;
		yield { block, scope };
		if (Array.isArray(block.children)) { active.add(block); stack.push({ items: block.children.values(), ...wrappedChildFrame(block, scope, frame.callers), owner: block }); }
	}
}

/** Streaming sibling of compositionReferences for worker capture/recovery.
 * Same executable positions and lookup vocabulary; no renderer count/depth
 * policy, whole-graph Map or runtime input. Consumers deduplicate on disk. */
export function* iterateStoredCompositionReferences(kinds: string[], crystal: Record<string, any>, options: { args?: Record<string, unknown>; signal?: AbortSignal } = {}): Generator<CompositionReference | null> {
	const ref = function* (kind: CompositionReference['kind'], value: unknown, optional = false): Generator<CompositionReference> {
		if (value == null) return;
		if (!literal(value)) throw new StoredReferenceUnsupportedError('Non-literal stored composition reference', typeof value === 'string' ? value : undefined);
		yield { kind, ref: value, ...(optional ? { optional: true as const } : {}) };
	};
	const render = function* (value: unknown, scope: Record<string, unknown>): Generator<CompositionReference | null> {
		for (const step of iterateStoredTemplateActions(value, scope, options.signal)) yield step ? { kind: 'action', ref: step.action, ...(step.unshared ? { unshared: true as const } : {}) } : null;
	};
	if (kinds.includes('webpage')) for (const step of iterateStoredBlocks(crystal.blocks, options.signal)) {
		if (!step) { yield null; continue; }
		const { block, scope } = step;
		if (block.type === 'component') {
			for (const reference of ref('component', block.component)) yield { ...reference, ...(block.args && typeof block.args === 'object' && !Array.isArray(block.args) ? { args: block.args } : {}) };
		}
		yield* ref('action', block.source?.action);
		if (block.type === 'collection') yield* ref('action', block.props?.source?.action);
		for (const template of blockTemplates(block)) yield* render(template, scope);
	}
	if (kinds.includes('component')) { yield* ref('action', crystal.source?.action); yield* render(crystal.render, storedComponentScope(crystal, options.args)); }
	if (kinds.includes('schema')) yield* render(crystal.render, {});
	if (kinds.includes('action')) {
		for (const step of crystal.steps ?? []) {
			options.signal?.throwIfAborted(); yield null;
			if (step?.op === 'actions.invoke' || step?.op === 'each') yield* ref('action', step.action);
			if (['things.get', 'things.update', 'things.delete'].includes(step?.op)) yield* ref('data', step.id);
			if (typeof step?.op === 'string' && step.op.startsWith('things.')) yield* ref('schema', step.schema);
		}
		for (const capability of crystal.capabilities ?? []) {
			if (Array.isArray(capability?.schemas)) for (const schema of capability.schemas) yield* ref('schema', schema, true);
		}
	}
	if (kinds.includes('data')) yield* ref('schema', crystal.schemaId);
}
