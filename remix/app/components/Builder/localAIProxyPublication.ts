import { localAIProxyBlocks } from '~/components/Settings/localAIProxyBlocks';
import type { WebpageBlock } from './webpageBlocks';
import { releasedBuilderApps } from './releasedBuilderApps';

const [publication] = releasedBuilderApps;
const title = 'Codex LLM Proxy';
const [settings] = localAIProxyBlocks;
const [summary, ...controls] = settings.children ?? [];

export const localAIProxyPublicBlocks: WebpageBlock[] = [
	{
		id: 'codex-llm-proxy-shell',
		type: 'element',
		tag: 'main',
		css: { 'max-width': '920px', width: '100%', 'min-width': '0', margin: '0 auto', padding: '24px 16px', 'box-sizing': 'border-box' },
		children: [
			{ id: 'codex-llm-proxy-title', type: 'element', tag: 'h1', text: title },
			...(summary ? controls : [])
		]
	}
];

/** Publication input for the official owner. Both records are standard Things.
 * Existing authoring/update and sharing tools continue to own their revision and ACL. */
export const localAIProxyPublication = {
	publisherId: publication.publisherId,
	folder: {
		shareId: publication.folderId,
		thingtime: ['folder', 'builder-thing'],
		crystal: { name: title, builderApp: true, metadata: { installByDefault: true, entryPointThingId: publication.pageId } },
		acl: ['tt:all']
	},
	page: {
		shareId: publication.pageId,
		thingtime: ['webpage', 'builder-thing'],
		folderId: publication.folderId,
		crystal: {
			name: title,
			pageKey: publication.pageKey,
			description: 'Manage local AI model endpoints, fallback profiles, and activity from Thingtime.',
			blocks: localAIProxyPublicBlocks
		},
		acl: ['tt:all']
	}
};
