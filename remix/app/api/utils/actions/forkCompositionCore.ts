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

// Step fields that are fixed vocabulary, name fields of saved rows, belong to
// rewriteComposition above, or name what a copy never holds, like a Vault entry.
const FIXED_STEP_FIELDS = new Set(['op', 'method', 'path', 'feature', 'minimumVersion', 'pagination', 'provider', 'credentialId', 'scope', 'sort', 'matchFields', 'action', 'schema', 'onError']);
// Their own keys are field names of saved rows, and a copy leaves rows alone.
const ROW_FIELDS = new Set(['where', 'match', 'values']);
// Ids Thingtime makes are long and hold a digit. An id chosen by hand can be a
// word such as "save", so on its own it never counts inside a longer text.
const GENERATED_ID = /^(?=.*\d)[\w-]{20,}$/;

/** A new Thing's id. An Action may use an id as an object key, and its keys start with a letter. */
export const copiedThingId = (uuid: string): string => uuid.replace(/^\d/, (digit) => 'abcdef'[Number(digit) % 6]);

/** Point the values in a copied Action's steps at the Things copied with it.
 * `ids` holds only those Things, by exact id: an Action key or a schema name is
 * an ordinary word here, and any other id stays as written. An id counts when it
 * is the whole string, a path segment or query value, or a generated id with no
 * id character on either side. */
export const rewriteCopiedActionIds = (crystal: Record<string, any>, ids: ReadonlyMap<string, string>): Record<string, any> => {
	const generated = (id: string): string => (GENERATED_ID.test(id) && ids.get(id)) || id;
	// An imported theme, algorithm or emoji can have an id that is no valid key.
	const objectKey = (id: string): string => (/^\d/.test(generated(id)) ? id : generated(id));
	// A percent escape is matched first, so its hex digits never join an id.
	const text = (value: string): string => ids.get(value) ?? value.replace(/%[0-9a-f]{2}|[\w-]+/gi, (token, at: number) => {
		const inUrl = at > 0 && '/='.includes(value[at - 1]) && '/?&#'.includes(value.charAt(at + token.length));
		return inUrl ? ids.get(token) ?? token : generated(token);
	});
	const walk = (value: any, rowFields = false): any => {
		if (typeof value === 'string') return text(value);
		if (Array.isArray(value)) return value.map((entry) => walk(entry));
		if (!value || typeof value !== 'object') return value;
		// The first entry of an expression is its function, never a value.
		if (Array.isArray(value.ttExpr) && Object.keys(value).length === 1) return { ttExpr: [value.ttExpr[0], ...walk(value.ttExpr.slice(1))] };
		return Object.fromEntries(Object.entries(value).map(([key, entry]) => [rowFields ? key : objectKey(key), walk(entry)]));
	};
	// A path is literal and has to stay equal to its declared endpoint, so both
	// follow one rule. A word in a path is part of the route.
	const path = (value: string): string => value.replace(/[\w-]+/g, generated);
	return {
		...crystal,
		...(crystal.inputs && { inputs: crystal.inputs.map((input: any) => ({
			...input,
			...(input.default !== undefined && { default: walk(input.default) }),
			...(input.values && { values: walk(input.values) })
		})) }),
		...(crystal.capabilities && { capabilities: crystal.capabilities.map((entry: any) => (entry.endpoints ? { ...entry, endpoints: entry.endpoints.map(path) } : entry)) }),
		steps: (crystal.steps || []).map((step: any) => Object.fromEntries(Object.entries(step).map(([field, value]) => [field,
			field === 'path' ? path(value as string) : FIXED_STEP_FIELDS.has(field) ? value : walk(value, ROW_FIELDS.has(field))])))
	};
};
