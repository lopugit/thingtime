export function sourceFailure(error: unknown, shared = false) {
	const failure = error as { error?: string; message?: string; status?: number; errorStatus?: number } | null;
	const message = failure?.error || failure?.message || 'The source action failed';
	const unowned = /no action you own matches/i.test(message) ||
		(shared && message === 'Browser flows require your own Action and a first-party session');
	const httpStatus = Number(failure?.errorStatus ?? failure?.status);
	return {
		status: unowned ? 'not-installed' as const : 'error' as const,
		error: unowned ? null : message,
		clear: unowned || [401, 403, 404].includes(httpStatus) || message === 'The active account changed. Run the action again.'
	};
}

// A live Component on a page the viewer does not own, whose source only runs
// with its owner's Actions, offers the viewer a private copy (the page's own
// copy dialog, runtime.install). Seeded suites keep their Install path, edit
// surfaces stay quiet, and a template that draws its own 'not-installed'
// state keeps that instead of a second message.
// The runtime's source is 'system' for ANY page the viewer does not own
// (resolveWebpage), so it cannot tell a seeded suite page apart. Seeded pages
// are exactly the reserved `webpage-` ids (WEBPAGE_RESERVED_ID_PREFIX in
// api/utils/things/things.ts; user creates refuse it), as LiveWebpage's
// isSeeded also decides.
export function showsSharedCopyPrompt(input: {
	state: unknown;
	sharedPage: boolean;
	canCopy: boolean;
	pageId: string | null;
	editing: boolean;
	templateHandlesState: boolean;
}) {
	const seeded = !!input.pageId?.startsWith('webpage-');
	return input.state === 'not-installed' && input.sharedPage && input.canCopy && !seeded && !input.editing && !input.templateHandlesState;
}
