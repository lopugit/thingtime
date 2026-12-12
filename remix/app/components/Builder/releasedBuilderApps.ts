/** Trusted app launchers reference ordinary published Builder Things. A
 * page key selects a capability only for its exact, registered publication. */
export const releasedBuilderApps = [{
	folderId: 'codex-llm-proxy',
	pageId: 'codex-llm-proxy-home',
	pageKey: 'app-codex-llm-proxy',
	publisherId: '6af923e9d2868321ffb930f8',
	origin: 'https://thingtime.com',
	capability: 'node.local-ai-proxy'
}] as const;

export type ReleasedBuilderApp = (typeof releasedBuilderApps)[number];

type PublishedThing = {
	id?: unknown;
	executionHeld?: boolean;
	author?: { id?: string } | null;
	crystal?: { pageKey?: unknown };
	acl?: string[];
};

export function releasedCapabilityForPage(
	page: PublishedThing | null | undefined,
	accountApiOrigin: string | null
): ReleasedBuilderApp['capability'] | undefined {
	return releasedBuilderApps.find(app =>
		app.origin === accountApiOrigin &&
		page?.id === app.pageId &&
		page.author?.id === app.publisherId &&
		page.crystal?.pageKey === app.pageKey &&
		!page.executionHeld &&
		page.acl?.includes('tt:all')
	)?.capability;
}
