import { BROWSER_ACTION_LEGACY_LIMITS, usesAppDataFolder } from './browserActions';
// Cursor pagination is authored data, shared by every browser request program.
// Paths address response data only; they never select an API destination.
export type ActionRequestPagination = {
	cursorParam: string;
	cursorPath: string;
	itemsPath: string;
	itemKey?: string;
	// The author's own bounds; absent = the account's subscription tier.
	maxPages?: number;
	maxItems?: number;
};
const path = (value: unknown): value is string =>
	typeof value === 'string' &&
	value.length <= 160 &&
	value.split('.').length <= 8 &&
	value.split('.').every((key) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && !['__proto__', 'prototype', 'constructor'].includes(key));
export function parseActionRequestPagination(raw: unknown): ActionRequestPagination | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const spec = raw as Record<string, unknown>;
	if (Object.keys(spec).some((key) => !['cursorParam', 'cursorPath', 'itemsPath', 'itemKey', 'maxPages', 'maxItems'].includes(key))) return null;
	if (
		!path(spec.cursorParam) ||
		spec.cursorParam.includes('.') ||
		!path(spec.cursorPath) ||
		!path(spec.itemsPath) ||
		spec.cursorPath === spec.itemsPath ||
		spec.cursorPath.startsWith(spec.itemsPath + '.') ||
		spec.itemsPath.startsWith(spec.cursorPath + '.')
	)
		return null;
	if (spec.itemKey !== undefined && !path(spec.itemKey)) return null;
	const bound = (value: unknown) => value === undefined || (Number.isSafeInteger(value) && Number(value) >= 1);
	if (!bound(spec.maxPages) || !bound(spec.maxItems)) return null;
	return {
		cursorParam: spec.cursorParam,
		cursorPath: spec.cursorPath,
		itemsPath: spec.itemsPath,
		...(spec.itemKey === undefined ? {} : { itemKey: spec.itemKey as string }),
		...(spec.maxPages === undefined ? {} : { maxPages: Number(spec.maxPages) }),
		...(spec.maxItems === undefined ? {} : { maxItems: Number(spec.maxItems) })
	};
}
const containsExpression = (value: unknown, names: string[], depth = 0): boolean => {
	if (!value || typeof value !== 'object' || depth > 64) return false;
	if (!Array.isArray(value) && Array.isArray((value as any).ttExpr) && names.includes((value as any).ttExpr[0])) return true;
	return Object.values(value).some((entry) => containsExpression(entry, names, depth + 1));
};
export const browserActionMinimumVersion = (program: Record<string, unknown>): '1.7.0' | '1.8.0' | '1.9.0' | '1.11.0' | '1.40.0' | '1.51.0' | '1.53.0' | '1.57.0' =>
	Array.isArray(program.steps) && program.steps.some((step) => step?.onError !== undefined)
		? '1.57.0'
		: containsExpression(program.steps, ['ranges'])
		? '1.53.0'
		: usesAppDataFolder(program.steps)
		? '1.51.0'
		: containsExpression(program.steps, ['encodeURIComponent'])
		? '1.40.0'
		: containsExpression(program.steps, ['indexBy', 'groupBy'])
		? '1.11.0'
		: program.expressionLimits !== undefined || (Array.isArray(program.steps) && program.steps.some((step) => step?.op === 'each'))
		? '1.9.0'
		: (Array.isArray(program.steps) && program.steps.some((step) => step?.pagination !== undefined)) ||
		  Object.entries(BROWSER_ACTION_LEGACY_LIMITS).some(
				([key, limit]) => Number((program.limits as Record<string, unknown> | undefined)?.[key]) > limit
		  )
		? '1.8.0'
		: '1.7.0';
