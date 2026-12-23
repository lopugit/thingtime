import { storedComponentScope, visitStoredBlocks, blockTemplates, type CompositionReference } from './sharedCompositionCore';
import { serverScanGuard } from '../serverWorkGuard';
import { visitStoredTemplate, type StoredTemplateAction, type StoredTemplateNode } from '../../../components/ComponentsLibrary/componentTemplate';

// Rewrite executable references, not arbitrary text containing an id. All
// copied ids are allocated before writing, so cycles and forward references
// can be rewritten without ever pointing the fork at the original program.
export const rewriteComposition = (
	kinds: string[],
	original: Record<string, any>,
	map: (kind: CompositionReference['kind'], ref: string) => string,
	contexts: (Record<string, unknown> | undefined)[] = [undefined]
): Record<string, any> => {
	const crystal = JSON.parse(JSON.stringify(original));
	const field = (object: any, name: string, kind: CompositionReference['kind']) => {
		if (object && typeof object[name] === 'string') object[name] = map(kind, object[name]);
	};
	const guard = serverScanGuard();
	// Repeats, contexts and a rewritten key all revisit the same record.
	const rewritten = new WeakMap<object, Set<string>>();
	const once = (record: object, name: string): boolean => {
		const names = rewritten.get(record) ?? new Set<string>();
		rewritten.set(record, names);
		return !names.has(name) && !!names.add(name);
	};
	/** A key written out is replaced where it stands. One made from arguments, or
	 * a ttReorder spec, is rebound through the record's own ttActionRefs. */
	const rebind = ({ action, raw, node, key }: StoredTemplateAction, spec: boolean): void => {
		if (!once(node, `${key} ${raw}`)) return;
		const copied = map('action', action);
		if (copied === action) return;
		once(node, `${key} ${copied}`);
		if (!spec && action === raw && typeof node[key] === 'string' && node[key].trim() === raw) { node[key] = copied; return; }
		const refs: any[] = Array.isArray(node.ttActionRefs) ? node.ttActionRefs : [];
		node.ttActionRefs = [[raw, copied], ...refs.filter((entry) => Array.isArray(entry) && entry[0] !== raw)];
	};
	const specs = new WeakSet<object>();
	const rewrite = (step: StoredTemplateNode | StoredTemplateAction): void => {
		if ('raw' in step) { rebind(step, specs.has(step.node)); return; }
		const { node } = step;
		if (node.ttReorder && typeof node.ttReorder === 'object') specs.add(node.ttReorder);
		if ((String(node.tag).toLowerCase() === 'tt-dialog' || node.chakra === 'Dialog') && node.props && once(node.props, 'closeOnAction')) field(node.props, 'closeOnAction', 'action');
	};
	if (kinds.includes('component') || kinds.includes('schema'))
		for (const args of contexts) visitStoredTemplate(crystal.render, kinds.includes('component') ? storedComponentScope(crystal, args) : {}, rewrite, guard);
	if (kinds.includes('webpage')) visitStoredBlocks(crystal.blocks, (block, scope) => {
		if (block.type === 'component') field(block, 'component', 'component');
		field(block.source, 'action', 'action');
		for (const template of blockTemplates(block)) visitStoredTemplate(template, scope, (step) => {
			if (!('raw' in step) || step.node !== template || step.key !== 'ttAction') { rewrite(step); return; }
			// The block's own Action is stored as attributes, not as template keys.
			const stored = { ttAction: block.props['data-tt-action'], ttActionRefs: block.props['data-tt-action-refs'] };
			rebind({ ...step, node: stored }, false);
			step.node.ttAction = block.props['data-tt-action'] = stored.ttAction;
			if (stored.ttActionRefs) block.props['data-tt-action-refs'] = stored.ttActionRefs;
		}, guard);
	});
	if (kinds.includes('component')) field(crystal.source, 'action', 'action');
	if (kinds.includes('action')) {
		for (const step of crystal.steps || []) {
			if (step.op === 'actions.invoke' || step.op === 'each') field(step, 'action', 'action');
			if (['things.get', 'things.update', 'things.delete'].includes(step.op)) field(step, 'id', 'data');
			if (step.op?.startsWith('things.')) field(step, 'schema', 'schema');
		}
		for (const capability of crystal.capabilities || []) {
			if (Array.isArray(capability.actions)) capability.actions = capability.actions.map((ref: string) => map('action', ref));
			if (Array.isArray(capability.schemas)) capability.schemas = capability.schemas.map((ref: string) => map('schema', ref));
		}
	}
	if (kinds.includes('data')) {
		field(crystal, 'schemaId', 'schema');
		field(crystal, 'schema', 'schema');
	}
	return crystal;
};
