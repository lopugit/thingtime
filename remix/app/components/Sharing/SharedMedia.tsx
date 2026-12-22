import { useCharacterScope } from '../Characters/CharacterScope';
import { characterAttachmentUrl } from './sharedMediaCore';
import React from 'react';
import { useCharacterScope } from '../Characters/CharacterScope';
import { characterMediaUrl } from '../Characters/characterMedia';
import { useLocalMediaUrl } from '~/local-workspace/media.client';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { sharedAttachmentUrl, sharedThingPath } from './sharedMediaCore';

const SharedMediaContext = React.createContext<(url: string) => string>((url) => url);
const SharedLinkContext = React.createContext<{ linkKey?: string; sharedRoot?: string }>({});
export const useSharedAccess = () => {
  const { linkKey, sharedRoot } = React.useContext(SharedLinkContext);
  return { key: linkKey, sharedRoot };
};
export const useSharedThingPath = () => {
  const context = React.useContext(SharedLinkContext);
  return (url: string) => sharedThingPath(url, context.linkKey, context.sharedRoot);
};
export const useSharedMediaUrl = () => {
  const { linkKey, sharedRoot } = React.useContext(SharedLinkContext);
  // Shared content cannot borrow the viewer's device bytes, even for a
  // syntactically valid local ID. Its media keeps the normal server gate.
  const character = useCharacterScope(), sharedUrl = React.useContext(SharedMediaContext);
  return useLocalMediaUrl(url => characterMediaUrl(sharedUrl(url), character?.id) || '', !linkKey && !sharedRoot);
};
export const SharedMediaProvider = ({ linkKey, sharedRoot, children, inheritContext = true }: { linkKey?: string; sharedRoot?: string; children: React.ReactNode; inheritContext?: boolean }) => {
	const parent = React.useContext(SharedLinkContext);
	const character = useCharacterScope();
	linkKey = linkKey || (inheritContext ? parent.linkKey : undefined);
	sharedRoot = sharedRoot || (inheritContext ? parent.sharedRoot : undefined);
	const contextKey = JSON.stringify([linkKey || '', sharedRoot || '']);
	const [readyKey, setReadyKey] = React.useState<string>();
	const [failure, setFailure] = React.useState<string>();
	React.useEffect(() => {
		if (!linkKey && !sharedRoot) return;
		let cancelled = false;
		setFailure(undefined);
		void requireThingtimeCapability('api.attachment-content', sharedRoot ? '1.17.1' : '1.1.1').then(() => {
			if (!cancelled) setReadyKey(contextKey);
		}).catch(() => { if (!cancelled) setFailure(contextKey); });
		return () => { cancelled = true; };
	}, [linkKey, sharedRoot, contextKey]);
	const mediaUrl = React.useCallback((url: string) => {
		const authorized = sharedAttachmentUrl(url, linkKey, sharedRoot);
		return authorized !== url && readyKey !== contextKey ? '' : characterAttachmentUrl(authorized, character?.id);
	}, [linkKey, sharedRoot, readyKey, contextKey, character?.id]);
	return <SharedLinkContext.Provider value={{ linkKey, sharedRoot }}><SharedMediaContext.Provider value={mediaUrl}>{children}{(linkKey || sharedRoot) && failure === contextKey ? <p role="alert">Shared media requires a newer server. Please refresh after the update.</p> : null}</SharedMediaContext.Provider></SharedLinkContext.Provider>;
};
