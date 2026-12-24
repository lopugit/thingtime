import { patScopeCovers } from '../auth/patScopes';

// Conversations are read in Messages. As Things, a credential reads only the
// chats with Lopu and their messages, and only with `lopu.chat`. The owner's
// own session has no credential.
const CONVERSATION_KINDS = ['chat', 'chat-message', 'chat-member'];
type Credential = { scopes?: readonly string[] } | null | undefined;
const readsLopu = (credential: NonNullable<Credential>) => patScopeCovers([...(credential.scopes ?? [])], 'lopu.chat');
const TURN_ROLES = ['user', 'assistant'];
export const isConversation = (kinds: readonly string[]): boolean => kinds.some((kind) => CONVERSATION_KINDS.includes(kind));

export const credentialMayReadKind = (credential: Credential, kinds: readonly string[], crystal: any): boolean => {
	if (!credential || !isConversation(kinds)) return true;
	return readsLopu(credential) && !kinds.includes('chat-member') && (crystal?.externalSource?.access === 'lopu' || TURN_ROLES.includes(crystal?.lopu?.role));
};

/** The same rule as a query. */
export const credentialKindClause = (credential: Credential): Record<string, unknown> | null => {
	if (!credential) return null;
	if (!readsLopu(credential)) return { thingtime: { $nin: CONVERSATION_KINDS } };
	return { $nor: [{ thingtime: 'chat-member' }, { thingtime: { $in: CONVERSATION_KINDS }, 'crystal.externalSource.access': { $ne: 'lopu' }, 'crystal.lopu.role': { $nin: TURN_ROLES } }] };
};
