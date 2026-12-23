/** Trusted form controls register their latest-save boundary; authored attributes
 * alone never provide executable behavior. Registrations die with their nodes. */
type SavedFields = Record<string, unknown>;
const fields = new WeakMap<HTMLElement, () => Promise<SavedFields | void>>();

export function registerComponentFormField(element: HTMLElement, flush: () => Promise<SavedFields | void>): () => void {
	fields.set(element, flush);
	return () => { if (fields.get(element) === flush) fields.delete(element); };
}

export async function flushComponentFormFields(root: HTMLElement, current: () => boolean = () => true): Promise<SavedFields> {
	const nodes = [...(root.matches('[data-tt-form-field]') ? [root] : []), ...Array.from(root.querySelectorAll<HTMLElement>('[data-tt-form-field]'))];
	const pending = nodes.map(element => ({ element, flush: fields.get(element) })).filter(entry => !!entry.flush);
	if (!current()) throw new Error('The form changed before it could be saved.');
	const saved = await Promise.all(pending.map(async ({ element, flush }) => {
		const values = await flush!();
		if (!current() || !root.contains(element) || fields.get(element) !== flush) throw new Error('The form changed while it was being saved.');
		return values || {};
	}));
	if (!current()) throw new Error('The form changed while it was being saved.');
	return Object.assign({}, ...saved);
}

/** Freeze ordinary inputs at the original activation; only registered controls
 * may replace their values after their awaited latest-save boundary. */
export async function captureComponentFormFields(root: HTMLElement, gather: (node: HTMLElement) => Record<string, unknown>, current: () => boolean): Promise<Record<string, unknown>> {
	const snapshot = gather(root);
	const saved = await flushComponentFormFields(root, current);
	return { ...snapshot, ...saved };
}

/** Marks the element a keyed ttEach row draws as (HtmlThingRenderer). Not an
 * authorable attribute: htmlRenderPolicy never lets a template set it. */
export const TEMPLATE_ROW_ATTRIBUTE = 'data-tt-row';

/** The keyed list row a control sits in, when that row lies inside the
 * control's form group (a fieldset or the component) rather than around it.
 * Such a row is the control's own form: its fields beat the control's static
 * ttActionInputs, which beat same-named fields elsewhere in the group. So a
 * row's Delete with `{ pname: "{item.n}" }` deletes that row, whatever is
 * typed in a "Save as" box named pname beside the list. A map marker (the
 * data-tt-map-point element the map places) is its own form the same way. */
export const rowFormScope = (control: HTMLElement, group: HTMLElement): HTMLElement | null => {
	const row = control.closest<HTMLElement>(`[${TEMPLATE_ROW_ATTRIBUTE}], [data-tt-map-point]`);
	return row && row !== group && group.contains(row) ? row : null;
};
