/** Trusted form controls register their latest-save boundary; authored attributes
 * alone never provide executable behavior. Registrations die with their nodes. */
type SavedFields = Record<string, unknown>;
type KeepField = (element: Element) => boolean;
type GatherFields = (root: HTMLElement, keep?: KeepField) => SavedFields;
const fields = new WeakMap<HTMLElement, () => Promise<SavedFields | void>>();

export function registerComponentFormField(element: HTMLElement, flush: () => Promise<SavedFields | void>): () => void {
	fields.set(element, flush);
	return () => { if (fields.get(element) === flush) fields.delete(element); };
}

async function flushEach(root: HTMLElement, current: () => boolean, keep: KeepField = () => true): Promise<{ element: HTMLElement; values: SavedFields }[]> {
	const nodes = [...(root.matches('[data-tt-form-field]') ? [root] : []), ...Array.from(root.querySelectorAll<HTMLElement>('[data-tt-form-field]'))].filter(keep);
	const pending = nodes.map(element => ({ element, flush: fields.get(element) })).filter(entry => !!entry.flush);
	if (!current()) throw new Error('The form changed before it could be saved.');
	const saved = await Promise.all(pending.map(async ({ element, flush }) => {
		const values = await flush!();
		if (!current() || !root.contains(element) || fields.get(element) !== flush) throw new Error('The form changed while it was being saved.');
		return { element, values: values || {} };
	}));
	if (!current()) throw new Error('The form changed while it was being saved.');
	return saved;
}

export async function flushComponentFormFields(root: HTMLElement, current: () => boolean = () => true, keep?: KeepField): Promise<SavedFields> {
	return Object.assign({}, ...(await flushEach(root, current, keep)).map(({ values }) => values));
}

/** Freeze ordinary inputs at the original activation; only registered controls
 * may replace their values after their awaited latest-save boundary. Answers
 * one set of fields for the root and one for each scope inside it, all read
 * before the first wait. Each registered control saves once. */
export async function captureComponentFormFields(root: HTMLElement, gather: GatherFields, current: () => boolean, keep?: KeepField, inside: (HTMLElement | null)[] = []): Promise<SavedFields[]> {
	const scopes = [root, ...inside];
	const snapshots = scopes.map((scope) => scope ? gather(scope, keep) : {});
	const saved = await flushEach(root, current, keep);
	return scopes.map((scope, index) => Object.assign({}, snapshots[index], ...saved.filter(({ element }) => scope?.contains(element)).map(({ values }) => values)));
}

/** Marks the element a keyed ttEach row draws as (HtmlThingRenderer). Not an
 * authorable attribute: htmlRenderPolicy never lets a template set it. */
export const TEMPLATE_ROW_ATTRIBUTE = 'data-tt-row';
/** Marks the element a map places for one point (Maps/mapboxOverlay). */
export const MAP_POINT_ATTRIBUTE = 'data-tt-map-point';
const ROW = `[${TEMPLATE_ROW_ATTRIBUTE}]`;
const MARKER = `[${MAP_POINT_ATTRIBUTE}]`;

const scopeInside = (selector: string, control: Element, group: Element): HTMLElement | null => {
	const scope = control.closest<HTMLElement>(selector);
	return scope && scope !== group && group.contains(scope) ? scope : null;
};
/** The keyed list row a control sits in, when that row lies inside the
 * control's form group (a fieldset or the component) rather than around it.
 * Such a row is the control's own form: its fields beat the control's static
 * ttActionInputs, which beat same-named fields elsewhere in the group. So a
 * row's Delete with `{ pname: "{item.n}" }` deletes that row, whatever is
 * typed in a "Save as" box named pname beside the list. */
export const rowFormScope = (control: Element, group: Element): HTMLElement | null => scopeInside(ROW, control, group);

/** Which elements count for a control in a map marker: all but those in other
 * markers. A control outside every marker keeps all of its group. */
export const formFieldsOf = (control: Element): KeepField => {
	const own = control.closest(MARKER);
	return (element) => {
		const marker = own && element.closest(MARKER);
		return !marker || marker.contains(control);
	};
};

/** What a control sends: its static inputs and its group's named fields. The
 * nearer of a row and a marker wins over the other, and both win over the rest
 * of the group. In a row, the static inputs beat fields outside that row. */
export async function captureActionInputs(control: HTMLElement, group: HTMLElement, inputs: SavedFields, gather: GatherFields, current: () => boolean): Promise<SavedFields> {
	const row = rowFormScope(control, group), marker = scopeInside(MARKER, control, group);
	const [fields, markerFields, rowFields] = await captureComponentFormFields(group, gather, current, formFieldsOf(control), [marker, row]);
	if (!row) return { ...inputs, ...fields, ...markerFields };
	return marker && row.contains(marker) ? { ...fields, ...inputs, ...rowFields, ...markerFields } : { ...fields, ...markerFields, ...inputs, ...rowFields };
}

/** The button Enter presses for a field: the first one in the field's own row
 * or marker, then further out in the group. Never one that belongs to another
 * marker, nor to another row when the field is in a row itself. */
export const submitControlFor = (field: Element, group: Element): HTMLButtonElement | null => {
	const row = rowFormScope(field, group);
	const usable = (button: Element) => {
		const marker = button.closest(MARKER), other = button.closest(ROW);
		return (!marker || marker.contains(field)) && (!row || !other || other.contains(field) || row.contains(other));
	};
	const first = (scope: Element) => Array.from(scope.querySelectorAll<HTMLButtonElement>('button[data-tt-action]:not(:disabled)')).find(usable) ?? null;
	const both = `${ROW}, ${MARKER}`;
	for (let scope = field.closest(both); scope && scope !== group && group.contains(scope); scope = scope.parentElement?.closest(both) ?? null) {
		const button = first(scope);
		if (button) return button;
	}
	return first(group);
};
