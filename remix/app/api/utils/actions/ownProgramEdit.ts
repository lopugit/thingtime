import type { PublicUser } from '../auth/users';
import { isSameOriginAttachmentRequest } from '../attachments/attachmentResponses';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import type { UpdatedAction } from '../things/things';
import { keepRunsAfterOwnEdit } from './delegatedRun';

/** What a first-party route passes to updateThing so an owner's own edit of an
 * Action may keep other people's runs on. Undefined for everybody else: apps,
 * tokens, Characters, temporary accounts and other websites always pause them. */
export const ownProgramEdit = (request: Request, actor: { kind: string }, user: PublicUser): ((edit: UpdatedAction) => Promise<void>) | undefined =>
	actor.kind === 'user' && user.accountKind === 'user' && !user.temporary && !user.isCharacter && isSameOriginAttachmentRequest(request) && !isCustomMongoEndpointActive()
		? (edit) => keepRunsAfterOwnEdit({ id: user.id, username: user.username }, edit)
		: undefined;
