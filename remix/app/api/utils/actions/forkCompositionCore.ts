import { storedComponentScope, visitStoredBlocks, blockActionTemplate, type CompositionReference } from './sharedCompositionCore';
import { visitStoredMapSourceActions, visitStoredTemplateActions } from '../../../components/ComponentsLibrary/componentTemplate';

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
	if (kinds.includes('component') || kinds.includes('schema')) {
		for (const args of contexts)
			visitStoredTemplateActions(crystal.render, kinds.includes('component') ? storedComponentScope(crystal, args) : {}, (action, node, raw) => {
				if (action === raw && typeof node.ttAction === 'string' && !node.ttAction.includes('{')) return;
				const copied = map('action', action);
				if (copied === action) return;
				const refs = Array.isArray(node.ttActionRefs) ? node.ttActionRefs : [];
				node.ttActionRefs = [[raw, copied], ...refs.filter((entry) => Array.isArray(entry) && entry[0] !== raw)];
			});
	}
	const field = (object: any, name: string, kind: CompositionReference['kind']) => {
		if (object && typeof object[name] === 'string') object[name] = map(kind, object[name]);
	};
	const mapSources = (props: unknown) => visitStoredMapSourceActions(props, (action, source) => {
		source.action = map('action', action);
	});
	const render = (node: any): void => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			node.forEach((child) => render(child));
			return;
		}
		if (typeof node.ttAction === 'string' && !/[{}$]/.test(node.ttAction)) field(node, 'ttAction', 'action');
		if (node.tag === 'tt-dialog' || node.chakra === 'Dialog') field(node.props, 'closeOnAction', 'action');
		if (node.tag === 'tt-mapbox') mapSources(node.props);
		if (node.tag === 'tt-collection' || node.chakra === 'Collection') {
			field(node.props?.source, 'action', 'action');
			const row = node.props?.itemTemplate;
			render(row && typeof row === 'object' && 'ttTemplate' in row ? row.ttTemplate : row);
		}
		render(node.children);
		render(node.rawChildren);
		render(node.ttMerge);
		if (node.ttTemplates && typeof node.ttTemplates === 'object' && !Array.isArray(node.ttTemplates)) {
			Object.values(node.ttTemplates).forEach((body) => render(body));
			render(node.node);
		}
		if (node.ttUse !== undefined || node.ttSlot !== undefined) render(node.fallback);
		if (node.ttUse !== undefined && node.slots && typeof node.slots === 'object' && !Array.isArray(node.slots)) Object.values(node.slots).forEach((content) => render(content));
		for (const part of [node.ttIf?.then, node.ttIf?.else, node.ttRepeat?.node, node.ttEach?.node, node.ttEach?.empty, node.ttEach?.before, node.ttEach?.after, node.ttMap?.default, node.ttLet?.node, node.ttLet?.onError, node.onError])
			render(part);
		if (node.ttMap?.values && typeof node.ttMap.values === 'object') Object.values(node.ttMap.values).forEach((child) => render(child));
	};
	if (kinds.includes('webpage')) visitStoredBlocks(crystal.blocks, (block, scope) => {
		if (block.type === 'component') field(block, 'component', 'component');
		field(block.source, 'action', 'action');
		if (block.type === 'collection') field(block.props?.source, 'action', 'action');
		if (block.type !== 'element') return;
		const template = blockActionTemplate(block);
		visitStoredTemplateActions(template, scope, (action, node, raw) => {
			if (node !== template && node !== template.ttReorder) return; // Literal map sources are rewritten in their own fields.
			const copied = map('action', action);
			if (copied === action) return;
			if (node === template.ttReorder) {
				// The stored spec carries its own refs, as a template's ttReorder does.
				const refs = Array.isArray(node.ttActionRefs) ? node.ttActionRefs : [];
				node.ttActionRefs = [[raw, copied], ...refs.filter((entry: any) => Array.isArray(entry) && entry[0] !== raw)];
				return;
			}
			if (typeof block.props['data-tt-action'] === 'string' && !/[{}$]/.test(block.props['data-tt-action'])) {
				block.props['data-tt-action'] = copied;
			} else {
				const refs = Array.isArray(block.props['data-tt-action-refs']) ? block.props['data-tt-action-refs'] : [];
				block.props['data-tt-action-refs'] = [[raw, copied], ...refs.filter((entry: any) => Array.isArray(entry) && entry[0] !== raw)];
			}
		});
		if (block.tag === 'tt-mapbox') mapSources(block.props);
		if (block.tag === 'tt-dialog') field(block.props, 'closeOnAction', 'action');
	});
	if (kinds.includes('component')) {
		render(crystal.render);
		field(crystal.source, 'action', 'action');
	}
	if (kinds.includes('schema')) render(crystal.render);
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
