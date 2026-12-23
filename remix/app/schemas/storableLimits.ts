/** Existing Thing storage validation guard. The selected backend remains the
 * authority for its concrete format constraints. Shared to avoid client drift. */
export const MAX_STORABLE_NESTING = 179;

/** Why MongoDB would refuse this crystal for its nesting, or null when it fits.
 * The crystal is level 1; each object or array inside it adds one. Takes a JSON
 * tree, and is iterative so a deep one cannot exhaust the call stack. */
export const storableNestingError = (crystal: unknown): string | null => {
	type Level = { value: unknown; depth: number; key: string; parent: Level | null };
	const stack: Level[] = [{ value: crystal, depth: 1, key: '', parent: null }];
	let deepest = 0;
	let firstTooDeep: Level | null = null;
	while (stack.length) {
		const level = stack.pop()!;
		if (!level.value || typeof level.value !== 'object') continue;
		deepest = Math.max(deepest, level.depth);
		if (level.depth > MAX_STORABLE_NESTING) firstTooDeep ??= level;
		const isList = Array.isArray(level.value);
		// Reversed, so the stack visits values in document order.
		for (const [key, value] of Object.entries(level.value).reverse()) {
			stack.push({ value, depth: level.depth + 1, key: isList ? `[${key}]` : `.${key}`, parent: level });
		}
	}
	if (!firstTooDeep) return null;
	const segments: string[] = [];
	for (let level: Level = firstTooDeep; level.parent; level = level.parent) segments.unshift(level.key);
	return `MongoDB can store at most ${MAX_STORABLE_NESTING} nested levels per crystal; this one has ${deepest} (${segments.slice(0, 6).join('').slice(1)}…)`;
};
