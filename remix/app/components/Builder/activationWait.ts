import { MAX_ACTION_TRACE_ENTRIES } from '~/schemas/registry';
import { templateQueryKeys } from '../ComponentsLibrary/componentTemplate';

/** What a page's saved activation sets, for the sources that need it. */
export type ActivationWait = {
	/** The first run on this visit has not ended yet. */
	pending: boolean;
	/** The page-state keys it will set. A key the person chose is not one of them. */
	keys: ReadonlySet<string>;
	/** Actions of the sources that the page lists in `readAfter`. */
	sources: ReadonlySet<string>;
	/** Things that this browser saw a run ensure before the page opened. */
	ensured: ReadonlySet<string>;
};

/** A source as its author wrote it. `bindings` are the block arguments that its
 * inputs can name in turn. */
export type WrittenSource = { inputs?: unknown; bindings?: Record<string, unknown> };

/** The names of the inputs that take their value from a key the activation sets.
 * Null when the source does not depend on the activation. Only what is written
 * counts: an input that reads the whole of `query` names no key. */
export function awaitedInputs(activation: ActivationWait | undefined, action: string | undefined, { inputs, bindings = {} }: WrittenSource): string[] | null {
	if (!activation || !action) return null;
	const names = Object.entries(inputs && typeof inputs === 'object' ? inputs : {}).filter(([, value]) => {
		const text = JSON.stringify(value) ?? '';
		const named = Object.keys(bindings).filter((name) => [`{${name}}`, `{${name}.`, `"${name}"`, `"${name}.`].some((form) => text.includes(form)));
		return [...(templateQueryKeys([value, ...named.map((name) => bindings[name])]) ?? [])].some((key) => activation.keys.has(key));
	}).map(([name]) => name);
	return names.length || activation.sources.has(action) ? names : null;
}

export const withoutInputs = (inputs: Record<string, unknown>, names: readonly string[]): Record<string, unknown> =>
	Object.fromEntries(Object.entries(inputs).filter(([name]) => !names.includes(name)));

const traceOf = (run: unknown) => (run as { trace?: unknown } | null | undefined)?.trace;
/** The Things that a finished run ensured one by one. A batch does not name its own. */
export const ensuredThings = (run: unknown): string[] => {
	const trace = traceOf(run);
	return Array.isArray(trace) ? trace.flatMap((step) => (step?.op === 'things.ensure' && typeof step.target === 'string' ? [step.target] : [])) : [];
};

const READING_STEPS = new Set(['compute', 'fail', 'return', 'things.get', 'things.search']);

/** Whether a finished activation can have changed what the page's sources
 * already read. True whenever the run's trace does not show that every step
 * only read: a full trace may have lost its last steps. A Thing that `ensured`
 * names was there before the sources read, and a new Thing gets a new random id,
 * so the step that answers with it only found it. */
export function activationMayHaveWritten(run: unknown, ensured: ReadonlySet<string> = new Set()): boolean {
	const trace = traceOf(run);
	return !Array.isArray(trace) || trace.length >= MAX_ACTION_TRACE_ENTRIES || trace.some((step) =>
		!(READING_STEPS.has(step?.op) || (step?.op === 'http.request' && step.reads === true) ||
			(step?.op === 'things.ensure' && ensured.has(step.target)) || step?.note === 'skipped' || step?.status === 'skipped'));
}
