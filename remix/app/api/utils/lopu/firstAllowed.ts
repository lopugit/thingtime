/** The first `limit` rows of a cursor that `allowed` keeps. */
export const firstAllowed = async <T>(cursor: AsyncIterable<T>, limit: number, allowed: (rows: T[]) => Promise<T[]>): Promise<T[]> => {
	const found: T[] = [];
	let batch: T[] = [];
	for await (const row of cursor) {
		batch.push(row);
		if (batch.length < 100) continue;
		found.push(...(await allowed(batch)));
		batch = [];
		if (found.length >= limit) break;
	}
	return [...found, ...(await allowed(batch))].slice(0, limit);
};
