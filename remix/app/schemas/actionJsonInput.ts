import { MAX_STORABLE_NESTING } from './storableLimits.ts';
import { copyBoundedJson } from '../utils/boundedJson.ts';

/** JSON Action inputs remain data, including strings resembling Action refs.
 * Their size is the actionInputBytes tier setting, checked on the whole input;
 * the only bound here is the nesting MongoDB can store. */
export function copyActionJson(value: unknown): unknown {
	return copyBoundedJson(value, { maxBytes: Infinity, maxDepth: MAX_STORABLE_NESTING, maxNodes: Infinity }, 'JSON input');
}

/** Decode JSON text at the form boundary only. APIs and composed Actions carry
 * actual JSON values, so a literal string is never parsed a second time. */
export function parseActionJson(value: unknown): unknown {
	if (typeof value !== 'string') return copyActionJson(value);
	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		throw new Error('Enter valid JSON');
	}
	return copyActionJson(parsed);
}
