import { patScopeCovers } from '../auth/patScopes';
import { findUserById } from '../auth/users';
import { getSessionsCollection, getThingsCollection, withMongoTransaction } from '../mongodb/collections';
import { emitSystemNotification } from '../notifications/notifications';
import { readTimelineEntries } from '../timeline/repository';
import { approvalContent, approvalHash, approvalKind, approveContent, copyWaits, firstQuestion, isBuiltIn, readApprovals, readSavedBy, type ReviewNeeded, type SavedLast } from './contentApproval';
import { fail, getThing, isFail, type Fail, type PublicThing, type ThingDoc, type Viewer } from './things';

// What waits for a person's approval, who saved it last, and the approval itself.
// contentApproval.ts holds the rows.

/** Documents that one request names. A larger review takes several requests. */
export const REVIEW_BATCH = 200;

type Person = NonNullable<Viewer>;
type Read = { thing: PublicThing; doc: ThingDoc; own: boolean };

const connection = async (ownerId: string, tokenId: string): Promise<SavedLast> => {
	const session = await (await getSessionsCollection()).findOne({ jti: tokenId, userId: ownerId } as any) as any;
	const meta = session?.meta ?? {};
	if (session?.purpose === 'pat') return { by: 'connection', ...(typeof meta.name === 'string' && meta.name ? { name: meta.name } : {}), runsActions: patScopeCovers(meta.scopes ?? [], 'actions.run') };
	return typeof meta.clientId === 'string' ? app(meta.clientId) : { by: 'connection' };
};
const app = async (clientId: string): Promise<SavedLast> => {
	const found = await (await getThingsCollection()).findOne({ thingtime: 'app', 'crystal.clientId': clientId } as any, { projection: { 'crystal.name': 1 } }) as any;
	return { by: 'connection', ...(typeof found?.crystal?.name === 'string' && found.crystal.name ? { name: found.crystal.name } : {}) };
};
const person = async (id: string): Promise<SavedLast> => { const username = (await findUserById(id))?.username; return { by: 'person', ...(username ? { name: username } : {}) }; };

/** Who saved this document last, for the person who reviews it. Only their own
 * connections are named: of another account they learn the account alone. */
const savedLast = async (doc: ThingDoc, approverId: string): Promise<SavedLast> => {
	if (doc.ownerId !== approverId) return person(doc.ownerId);
	const things = await getThingsCollection(), saved = await readSavedBy(things, doc.shareId, approverId);
	// The row may be older than this record. History then names the account, not the credential.
	const actorId = saved?.actorId ?? (doc.timelineHeadId ? (await readTimelineEntries(things, approverId, [doc.timelineHeadId]).catch(() => []))[0]?.event.actorId : undefined);
	if (actorId && actorId !== approverId && actorId !== 'system') return person(actorId);
	if (saved?.via === 'action' || saved?.via === 'chat') return { by: saved.via };
	if (saved?.via === 'credential') return saved.appId ? app(saved.appId) : saved.tokenId ? connection(approverId, saved.tokenId) : { by: 'connection' };
	return { by: saved?.via === 'session' ? 'you' : 'unknown' };
};
const saidBy = ({ by, name }: SavedLast): string =>
	by === 'you' ? 'You saved last, after another change.' :
	by === 'person' ? `${name ? `@${name}` : 'Another person'} saved last.` :
	by === 'connection' ? `${name ? `Your connection “${name}”` : 'An app or token'} saved last.` :
	by === 'action' ? 'An Action saved last.' : by === 'chat' ? 'Lopu saved last, in a chat.' : 'An app or token saved last.';

/** The documents of these that this person may approve: their own, and what they may
 * read of the parts that a page or an Action of theirs can use. */
const readable = async (viewer: Person, ids: readonly string[]): Promise<Read[]> => {
	const things = await getThingsCollection(), found = new Map<string, ThingDoc>();
	for await (const doc of things.find({ shareId: { $in: [...new Set(ids)] } } as any)) found.set((doc as any).shareId, doc as any);
	const read = await Promise.all([...new Set(ids)].map(async (id): Promise<Read | null> => {
		const doc = found.get(id), kind = doc && approvalKind(doc), own = doc?.ownerId === viewer.id;
		if (!doc || !kind || isBuiltIn(doc) || (!own && !['component', 'schema', 'action'].includes(kind))) return null;
		const answer = await getThing(viewer, id);
		return isFail(answer) || answer.thing.id !== id ? null : { thing: answer.thing, doc, own };
	}));
	return read.filter((entry): entry is Read => !!entry);
};

/** A new document that a person makes from another one waits while that one waits
 * for them: making it is not looking at it. `forkOf` counts for their own source.
 * `madeFrom` is for the request only. It counts whoever owns the source, and a
 * source that this person cannot read waits. */
export const newDocumentWaits = async (viewer: Viewer, body: { thingtime?: unknown; crystal?: any; madeFrom?: unknown }): Promise<{ restored?: 'copy' }> => {
	if (!viewer || !Array.isArray(body.thingtime) || !approvalKind({ thingtime: body.thingtime, crystal: body.crystal })) return {};
	const things = await getThingsCollection(), waits = { restored: 'copy' } as const;
	const find = (id: string, owner = {}) => things.findOne({ shareId: id, ...owner } as any) as unknown as Promise<ThingDoc | null>;
	const { madeFrom } = body, forkOf = body.crystal?.forkOf;
	if (madeFrom !== undefined) {
		const doc = typeof madeFrom === 'string' && madeFrom ? await find(madeFrom) : null, read = doc && await getThing(viewer, doc.shareId);
		if (!doc || !read || isFail(read) || await copyWaits(things, doc, viewer.id)) return waits;
	}
	const own = typeof forkOf === 'string' ? await find(forkOf.trim(), { ownerId: viewer.id }) : null;
	return own && await copyWaits(things, own, viewer.id) ? waits : {};
};

export type ReviewedDocument = { id: string; kind: string; name: string; own: boolean; approved: boolean; hash: string; content: unknown; savedBy: SavedLast };
/** What the review screen shows. The hash is the one of exactly this content. */
export const reviewDocuments = async (viewer: Person, ids: readonly string[]): Promise<ReviewedDocument[]> => {
	const read = await readable(viewer, ids), docs = read.map(({ doc }) => doc), approvals = await readApprovals(await getThingsCollection(), docs, viewer.id);
	return Promise.all(read.map(async ({ doc, own }, index) => ({
		id: doc.shareId, kind: approvalKind(doc)!, name: typeof doc.crystal?.name === 'string' ? doc.crystal.name : '', own,
		approved: approvals[index].approved, hash: approvalHash(doc), content: approvalContent(doc), savedBy: await savedLast(doc, viewer.id)
	})));
};

/** Approves all of these or none. Each hash is the one that the screen showed. */
export const approveShown = async (viewer: Person, shown: readonly { id: string; hash: string }[]): Promise<{ ok: true; approved: string[] } | (Fail & { changed: string[] })> => {
	const read = new Map((await readable(viewer, shown.map(({ id }) => id))).map((entry) => [entry.doc.shareId, entry.doc]));
	const things = await getThingsCollection(), changed = new Set(shown.filter(({ id, hash }) => !read.has(id) || approvalHash(read.get(id)!) !== hash).map(({ id }) => id));
	if (!changed.size) {
		// The history decides about each own document first.
		await readApprovals(things, [...read.values()], viewer.id);
		const undo = new Error('A document changed');
		await withMongoTransaction(async (session) => {
			changed.clear();
			for (const { id, hash } of shown) if (!(await approveContent(things, read.get(id)!, hash, viewer.id, session))) changed.add(id);
			if (changed.size) throw undo;
		}).catch((error) => { if (error !== undo) throw error; });
	}
	return changed.size ? { ...fail(409, 'Something changed after you opened this review. Nothing was approved. Look at it again.'), changed: [...changed] } : { ok: true, approved: shown.map(({ id }) => id) };
};

/** A run was refused because documents wait for this person. They get one saved
 * notification for each change, at the first run that needed it. The answer names
 * who saved last, unless an access token or another person started the run. */
export const askForReview = async (viewer: Person, waits: ReviewNeeded, tell = !viewer.pat): Promise<ReviewNeeded> => {
	try {
		const things = await getThingsCollection(), approver = { id: viewer.id, username: viewer.username } as Person;
		// A token asks about the person's own documents only.
		const read = (await readable(approver, waits.review.documents.slice(0, REVIEW_BATCH))).filter(({ doc }) => !viewer.pat || doc.ownerId === viewer.id);
		const approvals = await readApprovals(things, read.map(({ doc }) => doc), viewer.id);
		// The request may name documents that do not wait, or not any more.
		const pending = read.filter((_entry, index) => !approvals[index].approved);
		if (!pending.length) return waits;
		const savedBy = await Promise.all(pending.map(async ({ doc }) => ({ id: doc.shareId, ...(await savedLast(doc, viewer.id)) })));
		const asked = await Promise.all(pending.map(({ doc }) => firstQuestion(things, doc.shareId, viewer.id))), first = asked.indexOf(true);
		const said = [...new Set(savedBy.map(saidBy))].join(' ');
		if (first >= 0) {
			const names = pending.filter((_entry, index) => asked[index]).map(({ doc }) => `“${typeof doc.crystal?.name === 'string' && doc.crystal.name ? doc.crystal.name : 'Untitled'}”`);
			await emitSystemNotification({
				recipientId: viewer.id, type: 'action-run', outcome: 'error', title: 'A change waits for your approval', href: waits.review.path, targetId: pending[first].doc.shareId,
				preview: `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} changed, so an Action did not run. ${said}`
			});
		}
		return tell ? { ...waits, error: `${waits.error} ${said}`, review: { ...waits.review, savedBy } } : waits;
	} catch (error: any) {
		// The refusal stands without it.
		console.error('[review] could not ask for a review:', error?.message || error);
		return waits;
	}
};
