// Saved render Components read in this tab, shared by every card that names the
// same one. Kept for one viewer and API origin at a time.
export type LoadedRenderComponent = { component: Record<string, unknown> | null; executionHeld: boolean };

let owner = '';
let reads = new Map<string, { read: Promise<LoadedRenderComponent>; settled?: LoadedRenderComponent }>();

/** The finished read, if this viewer has one: a card then paints it at once. */
export const loadedRenderComponent = (viewer: string, id: string | null): LoadedRenderComponent | null =>
	(viewer === owner && id !== null && reads.get(id)?.settled) || null;

/** One read per viewer and Component. Another viewer drops every earlier read;
 * a refused or failed read is not kept, so the next card asks again. */
export const readRenderComponent = (viewer: string, id: string, load: () => Promise<LoadedRenderComponent>): Promise<LoadedRenderComponent> => {
	if (viewer !== owner) {
		owner = viewer;
		reads = new Map();
	}
	const known = reads.get(id);
	if (known) return known.read;
	const own = reads;
	const entry: { read: Promise<LoadedRenderComponent>; settled?: LoadedRenderComponent } = {
		read: load().then(
			(result) => (entry.settled = result),
			(error) => {
				own.delete(id);
				throw error;
			}
		)
	};
	own.set(id, entry);
	return entry.read;
};
