// Whole-gallery and group reordering for the media/file galleries. Every
// operation runs inside each section (media grid, file list) separately and
// writes the result back into that section's own slots, so a mixed upload
// list never swaps an image with a file and every section reads exactly as
// it will render on the post.

export type MediaGroupMove = 'start' | 'earlier' | 'later' | 'end';

// Apply `permute` to each section's items (in current order) and put the
// results back into the same array positions that section occupied.
export const permuteWithinSections = <T>(items: readonly T[], sectionOf: (item: T) => string, permute: (section: T[]) => T[]): T[] => {
	const slots = new Map<string, number[]>();
	items.forEach((item, index) => {
		const key = sectionOf(item);
		const list = slots.get(key);
		if (list) list.push(index);
		else slots.set(key, [index]);
	});
	const next = [...items];
	for (const indexes of slots.values()) {
		const permuted = permute(indexes.map((index) => items[index]));
		indexes.forEach((slot, position) => {
			next[slot] = permuted[position];
		});
	}
	return next;
};

// Move every selected item as a group, keeping the selected items' relative
// order. earlier/later shift each run of selected items one place past its
// unselected neighbour; start/end gather the whole selection at that edge.
export const moveSelectedItems = <T>(items: readonly T[], isSelected: (item: T) => boolean, move: MediaGroupMove): T[] => {
	if (move === 'start' || move === 'end') {
		const selected = items.filter(isSelected);
		const rest = items.filter((item) => !isSelected(item));
		return move === 'start' ? [...selected, ...rest] : [...rest, ...selected];
	}
	const next = [...items];
	if (move === 'earlier') {
		for (let index = 1; index < next.length; index += 1) {
			if (isSelected(next[index]) && !isSelected(next[index - 1])) [next[index - 1], next[index]] = [next[index], next[index - 1]];
		}
	} else {
		for (let index = next.length - 2; index >= 0; index -= 1) {
			if (isSelected(next[index]) && !isSelected(next[index + 1])) [next[index], next[index + 1]] = [next[index + 1], next[index]];
		}
	}
	return next;
};

export const reverseWithinSections = <T>(items: readonly T[], sectionOf: (item: T) => string): T[] =>
	permuteWithinSections(items, sectionOf, (section) => section.reverse());

export const moveSelectionWithinSections = <T>(
	items: readonly T[],
	sectionOf: (item: T) => string,
	isSelected: (item: T) => boolean,
	move: MediaGroupMove
): T[] => permuteWithinSections(items, sectionOf, (section) => moveSelectedItems(section, isSelected, move));

export const sameOrder = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((item, index) => item === b[index]);
