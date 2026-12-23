import { ACL_ENTRY_KIND } from './relationalAcl';

const BATCH = 1000;

/** Every person's run records and request receipts for one Action. Their number
 * grows with the people who run it, so they must not count against the delete
 * cascade's walk. They are control rows: nothing hangs off them, they are in no
 * storage ledger and they hold no media, so batches delete them directly. The
 * caller has already checked that the Action may be deleted. */
export const deleteRunRows = async (things: any, actionId: string): Promise<void> => {
	const rows = { targetId: actionId, thingtime: { $in: ['action-run', ACL_ENTRY_KIND] }, $or: [{ thingtime: 'action-run' }, { 'crystal.family': 'receipt' }] };
	for (let found = BATCH; found === BATCH;) {
		const batch = await things.find(rows, { projection: { _id: 1 } }).limit(BATCH).toArray();
		found = batch.length;
		if (found) await things.deleteMany({ ...rows, _id: { $in: batch.map((row: any) => row._id) } });
	}
};
