// What a single-choice <select> shows for a bound value. Setting
// `select.value` to a value no option has (a missing or "" page-state key, a
// preset saved before an option existed) leaves the select blank. Browsers and
// React show the first enabled option on first draw instead, so a bound select
// does the same on every later draw too: after Reset, after loading an older
// preset, and before its options arrive.

type FieldElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const singleSelect = (element: FieldElement): element is HTMLSelectElement =>
	element.tagName === 'SELECT' && !(element as HTMLSelectElement).multiple;

/** The option value a single select shows for `value`: that option when one has
 * it, else the first enabled option (else `value` unchanged). */
export const shownFieldValue = (element: FieldElement, value: string): string => {
	if (!singleSelect(element)) return value;
	const options = Array.from(element.options);
	if (options.some((option) => option.value === value)) return value;
	const first = options.find((option) => !option.disabled);
	return first ? first.value : value;
};
