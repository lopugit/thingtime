import { OWNER_EDIT_HEADER, usedPartsHash, type UsedPart } from '~/utils/ownerEdit';
import type { PublicUser } from '../auth/users';
import { isSameOriginAttachmentRequest } from '../attachments/attachmentResponses';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import type { UpdatedAction } from '../things/things';
import { writtenByProgram } from '../timeline/mutationContext';
import { keepRunsAfterOwnEdit } from './delegatedRun';

const OWNER_SAVED = /^[0-9a-f]{64}$/;
const isOwnersOwn = (request: Request, actor: { kind: string }, user: PublicUser): boolean =>
	actor.kind === 'user' && user.accountKind === 'user' && !user.temporary && !user.isCharacter && isSameOriginAttachmentRequest(request) && !isCustomMongoEndpointActive();

/** The hash that the comment editor sends with the text that its owner saves. */
export const ownerSaved = (request: Request, actor: { kind: string }, user: PublicUser): string | undefined => {
	const hash = request.headers.get(OWNER_EDIT_HEADER);
	return hash && OWNER_SAVED.test(hash) && isOwnersOwn(request, actor, user) ? hash : undefined;
};

/** Whether a person makes this decision on their own screen: a full session of
 * Thingtime itself, and no program, with the hash of exactly what they decide. */
export const ownDecision = async (request: Request, user: PublicUser, decided: readonly UsedPart[]): Promise<boolean> =>
	!writtenByProgram() && isOwnersOwn(request, { kind: 'user' }, user) && request.headers.get(OWNER_EDIT_HEADER) === (await usedPartsHash(decided));

/** What a first-party route passes to updateThing so an owner's own edit of an
 * Action may keep other people's runs on. Undefined for everybody else: apps,
 * tokens, Characters, temporary accounts and other websites always pause them. */
export const ownProgramEdit = (request: Request, actor: { kind: string }, user: PublicUser): ((edit: UpdatedAction) => Promise<void>) | undefined =>
	isOwnersOwn(request, actor, user)
		? (edit) => keepRunsAfterOwnEdit({ id: user.id, username: user.username }, edit)
		: undefined;
