export type SeamlessMode = 'edit' | 'view' | 'layout' | 'builder';
export const isSeamlessMode = (value: unknown): value is SeamlessMode =>
	value === 'edit' || value === 'view' || value === 'layout' || value === 'builder';

// Never guess between two template arguments with the same displayed value.
export const matchingTextArg = (specs: Array<{ name: string; type?: string }>, values: Record<string, unknown>, text: string): string | null => {
	const matches = specs.filter((spec) => (!spec.type || spec.type === 'string' || spec.type === 'text') && String(values[spec.name] ?? '') === text);
	return matches.length === 1 ? matches[0].name : null;
};

export const usesPageRuntime = (mode: unknown): boolean => mode !== 'builder';

// Layout, Builder and the classic canvas draw the page's parts: every branch,
// one list template, hidden blocks. Edit and View draw what a visitor sees.
export const showsStructure = (mode: SeamlessMode | undefined): boolean => mode !== 'edit' && mode !== 'view';

/** Set on the page runtime while Edit draws the live page: page state stays in
 * memory, and no Action or link runs from a click. `interacting` is true while
 * the page, not the selection, takes the person's input. */
export type PageEditSession = { interacting: { current: boolean } };
export const NOT_RUN_IN_EDIT = { title: 'Not run in Edit. Use View to run it.', status: 'info' as const };

// Route controls must not become data inputs or refetch otherwise identical pages.
export const pageRuntimeSearch = (pathname: string, search: string): string => {
	const params = new URLSearchParams(search);
	if (pathname === '/builder' || /^\/(p|t)\//.test(pathname)) {
		if (isSeamlessMode(params.get('mode')) || ['run', 'visit', 'container'].includes(params.get('mode') || '')) params.delete('mode');
		if (pathname === '/builder') params.delete('page');
	}
	return params.toString();
};

// A shared/system template starts a new owner-private copy. Editing an owned
// page retains its chosen audience. The user can explicitly share the copy.
export const initialPageAudience = (source: 'user' | 'system' | null | undefined, acl?: string[]): string[] =>
	source === 'user' && acl?.length ? acl : ['tt:user'];
