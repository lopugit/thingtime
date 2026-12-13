// What a single-choice <select> shows for a bound value. Setting
// `select.value` to a value no option has (a missing or "" page-state key, a
// preset saved before an option existed) leaves the select blank. Browsers and
// React show the first enabled option on first draw instead, so a bound select
// does the same on every later draw too: after Reset, after loading an older
// preset, and before its options arrive. An authored `defaultValue` names the
// option to show instead of the first one.

type FieldElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Internal field prop carrying a select's authored `defaultValue` when the
 * select also has a `value`. Never reaches the DOM. */
export const SELECT_FALLBACK_PROP = '__ttSelectFallback';

export const isSingleSelect = (element: FieldElement): element is HTMLSelectElement =>
	element.tagName === 'SELECT' && !(element as HTMLSelectElement).multiple;

/** The option value a single select shows for `value`: that option when one has
 * it, else the `fallback` option (an authored defaultValue) when one has that,
 * else the first enabled option (else `value` unchanged). */
export const shownFieldValue = (element: FieldElement, value: string, fallback?: string): string => {
	if (!isSingleSelect(element)) return value;
	const options = Array.from(element.options);
	if (options.some((option) => option.value === value)) return value;
	if (fallback !== undefined && options.some((option) => option.value === fallback)) return fallback;
	const first = options.find((option) => !option.disabled);
	return first ? first.value : value;
};
