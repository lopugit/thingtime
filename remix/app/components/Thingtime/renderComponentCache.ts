// Saved render Components read in this tab, shared by every card that names the
// same one. Kept for one viewer and API origin at a time.
export type LoadedRenderComponent = { component: Record<string, unknown> | null; executionHeld: boolean };

let owner = '';
let reads = new Map<string, { read: Promise<LoadedRenderComponent>; at: number; settled?: LoadedRenderComponent }>();

/** The finished read, if this viewer has one: a card then paints it at once. */
export const loadedRenderComponent = (viewer: string, id: string | null): LoadedRenderComponent | null =>
	(viewer === owner && id !== null && reads.get(id)?.settled) || null;

/** One read per viewer and Component. Another viewer drops every earlier read;
 * a refused or failed read is not kept, so the next card asks again. `since`
 * is the time of the focus event that asks for a refresh: every card passes the
 * same one, so the first card reads again and the others share that read. */
export const readRenderComponent = (viewer: string, id: string, load: () => Promise<LoadedRenderComponent>, since = 0): Promise<LoadedRenderComponent> => {
	if (viewer !== owner) {
		owner = viewer;
		reads = new Map();
	}
	const known = reads.get(id);
	if (known && known.at >= since) return known.read;
	const own = reads;
	const entry: { read: Promise<LoadedRenderComponent>; at: number; settled?: LoadedRenderComponent } = {
		at: Math.max(since, performance.now()),
		read: load().then(
			(result) => (entry.settled = result),
			(error) => {
				// A refused or failed refresh must not retain an old private renderer.
				if (own.get(id) === entry) own.delete(id);
				throw error;
			}
		)
	};
	own.set(id, entry);
	return entry.read;
};
