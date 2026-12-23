import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';

/** Disposable replica + real route handlers. Three registered fixture accounts:
 * the vault owner, a collaborator and an outsider. No production data or keys. */
export async function runPasswordVaultsIntegration({ load, origin, ownerId, cookie }: any) {
  const passwords = await load('routes/api/v1/passwords/_passwords.tsx');
  const register = await load('routes/api/v1/auth/register/_register.tsx');
  const groups = await load('api/utils/groups/groups.ts');
  const db = await load('api/utils/mongodb/collections.ts');
  const things = await db.getHomeThingsCollection();
  const signup = async (prefix: string) => {
    const name = `${prefix}_${randomUUID().slice(0, 8)}`;
    const response = await register.action({ request: new Request(origin + '/api/v1/auth/register', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: name, email: name + '@example.invalid', password: randomBytes(24).toString('hex') }) }) });
    const body = await response.json(); assert.equal(body.ok, true, body.error);
    return { id: body.user.id as string, cookie: response.headers.getSetCookie().map((value: string) => value.split(';')[0]).join('; ') };
  };
  const owner = { id: ownerId, cookie }, alice = await signup('alice'), bob = await signup('bob');
  const post = async (who: { id: string; cookie: string }, body: any) => {
    const response = await passwords.action({ request: new Request(origin + '/api/v1/passwords', { method: 'POST', headers: { Cookie: who.cookie, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, expectedOwnerId: who.id }) }) });
    return { status: response.status, body: await response.json() };
  };
  const list = async (who: { id: string; cookie: string }, scope?: string) => {
    const response = await passwords.loader({ request: new Request(origin + '/api/v1/passwords?previews=1' + (scope ? '&scope=' + scope : ''), { headers: { Cookie: who.cookie } }) });
    return { status: response.status, body: await response.json() };
  };
  const ids = (result: any) => new Set((result.body.entries || []).map((entry: any) => entry.id));
  const login = (title: string, secret: string) => ({ title, passwordType: 'login', fields: [
    { id: 'username', label: 'Username', type: 'text', value: `${title.toLowerCase().replace(/\W+/g, '')}@example.invalid` },
    { id: 'password', label: 'Password', type: 'password', value: secret },
    { id: 'website', label: 'Website', type: 'url', value: 'https://streaming.example' },
    { id: 'otp', label: 'One-time password', type: 'totp', value: 'otpauth://totp/Fixture?secret=JBSWY3DPEHPK3PXP' }
  ] });
  const save = (who: any, id: string, revision: number, entry: any, extra: any = {}) => post(who, { operation: 'save', id, writeId: randomUUID(), revision, entry, ...extra });

  // Personal item and a new vault with one item.
  const personalId = randomUUID(), personalSecret = 'personal-' + randomBytes(8).toString('hex');
  assert.equal((await save(owner, personalId, 0, login('Personal bank', personalSecret))).status, 200);
  const vaultId = randomUUID();
  const vaultWrite = { operation: 'vault-save', id: vaultId, revision: 0, writeId: randomUUID(), vault: { name: 'Family', description: 'Shared at home', icon: '🏡', color: 'green' } };
  const created = await post(owner, vaultWrite);
  assert.equal(created.status, 200, created.body.error); assert.equal(created.body.vault.role, 'owner'); assert.equal(created.body.vault.itemCount, 0);
  const replayed = await post(owner, vaultWrite);
  assert.equal(replayed.status, 200, 'Replaying the same vault save is idempotent'); assert.equal(replayed.body.vault.revision, created.body.vault.revision);
  assert.equal((await post(owner, { ...vaultWrite, vault: { ...vaultWrite.vault, name: 'Other' } })).status, 409, 'A save id cannot be reused for different details');
  const vaultItem = randomUUID(), vaultSecret = 'vault-' + randomBytes(8).toString('hex');
  const savedVaultItem = await save(owner, vaultItem, 0, login('Streaming', vaultSecret), { vaultId });
  assert.equal(savedVaultItem.status, 200, savedVaultItem.body.error); assert.equal(savedVaultItem.body.record.vaultId, vaultId);
  assert.deepEqual(ids(await list(owner)), new Set([personalId]), 'Default scope stays personal for older clients');
  assert.deepEqual(ids(await list(owner, vaultId)), new Set([vaultItem]));
  assert.deepEqual(ids(await list(owner, 'all')), new Set([personalId, vaultItem]));
  const raw = await things.findOne({ shareId: vaultItem });
  assert.equal(JSON.stringify(raw).includes(vaultSecret), false, 'Vault item fields are encrypted at rest');
  assert.ok((await things.findOne({ shareId: vaultId })).passwordVaultKey?.keyId, 'Vault has its own key');

  // Outsiders see nothing and cannot probe.
  assert.equal((await post(bob, { operation: 'read', id: vaultItem })).status, 404);
  assert.equal((await post(bob, { operation: 'read', id: personalId })).status, 404);
  assert.equal((await post(bob, { operation: 'grant-list', subject: { type: 'vault', id: vaultId } })).status, 404);
  assert.equal((await list(bob, vaultId)).status, 404);
  assert.deepEqual((await post(bob, { operation: 'vault-list' })).body.vaults, []);

  // Viewer grant: read, copy-level access and autofill catalog, but no writes.
  const viewer = await post(owner, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'user', id: alice.id }, role: 'viewer' });
  assert.equal(viewer.status, 200, viewer.body.error);
  // api.passwords 1.12: sharing with a person is an invitation that opens nothing until accepted.
  assert.equal(viewer.body.grant.pending, true);
  const invited = (await post(alice, { operation: 'vault-list' })).body;
  assert.deepEqual(invited.vaults, [], 'A pending invite lists no vault');
  assert.equal(invited.invites.length, 1); assert.equal(invited.invites[0].id, viewer.body.grant.id);
  assert.equal(invited.invites[0].subject.id, vaultId); assert.equal(invited.invites[0].role, 'viewer'); assert.equal(invited.invites[0].from.id, owner.id);
  assert.equal((await post(alice, { operation: 'read', id: vaultItem })).status, 404, 'Pending invites open nothing');
  assert.equal((await list(alice, vaultId)).status, 404);
  assert.equal((await post(bob, { operation: 'invite-accept', grantId: viewer.body.grant.id })).status, 404, 'Only the invitee can accept');
  let notice: any = null;
  for (let attempt = 0; attempt < 50 && !notice; attempt++) {
    notice = await things.findOne({ thingtime: 'notification', ownerId: alice.id, 'crystal.href': '/passwords#invites' });
    if (!notice) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(notice, 'The invitee is notified'); assert.match(notice.crystal.title, /invited you/);
  assert.equal((await post(alice, { operation: 'invite-accept', grantId: viewer.body.grant.id })).body.accepted, true);
  assert.equal((await post(alice, { operation: 'invite-accept', grantId: viewer.body.grant.id })).body.accepted, true, 'Accepting twice is harmless');
  assert.equal((await post(alice, { operation: 'vault-list' })).body.invites.length, 0);
  assert.equal((await post(owner, { operation: 'grant-list', subject: { type: 'vault', id: vaultId } })).body.grants[0].pending, undefined);
  const aliceVaults = (await post(alice, { operation: 'vault-list' })).body.vaults;
  assert.equal(aliceVaults.length, 1); assert.equal(aliceVaults[0].role, 'viewer'); assert.equal(aliceVaults[0].itemCount, 1); assert.equal(aliceVaults[0].grantCount, 1);
  const aliceRead = await post(alice, { operation: 'read', id: vaultItem });
  assert.equal(aliceRead.status, 200); assert.equal(aliceRead.body.role, 'viewer');
  assert.equal(aliceRead.body.ownerId, alice.id, 'Responses name the caller (the client checks it), not the item owner');
  assert.equal(aliceRead.body.entry.fields.find((field: any) => field.id === 'password').value, vaultSecret);
  const aliceCatalog = await post(alice, { operation: 'catalog' });
  const catalogItem = aliceCatalog.body.catalog.find((item: any) => item.id === vaultItem);
  assert.ok(catalogItem?.hasTotp && catalogItem.vaultId === vaultId, 'Shared OTP logins reach autofill');
  assert.equal(JSON.stringify(aliceCatalog.body).includes(vaultSecret), false);
  assert.equal((await save(alice, vaultItem, aliceRead.body.revision, login('Streaming', 'changed'))).status, 403);
  assert.equal((await post(alice, { operation: 'delete', id: vaultItem, revision: aliceRead.body.revision })).status, 403);
  assert.equal((await post(alice, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'user', id: bob.id }, role: 'viewer' })).status, 403);
  assert.equal((await save(alice, randomUUID(), 0, login('Sneaky', 'x'), { vaultId })).status, 403);

  // Editor: changes are visible to the owner; idempotent role change.
  assert.equal((await post(owner, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'user', id: alice.id }, role: 'editor' })).body.grant.role, 'editor');
  const edited = await save(alice, vaultItem, aliceRead.body.revision, login('Streaming', vaultSecret + '-rotated'));
  assert.equal(edited.status, 200, edited.body.error);
  assert.equal((await post(owner, { operation: 'read', id: vaultItem })).body.entry.fields.find((field: any) => field.id === 'password').value, vaultSecret + '-rotated');
  const aliceNew = randomUUID();
  assert.equal((await save(alice, aliceNew, 0, login('Groceries', 'g'), { vaultId })).status, 200);
  assert.equal((await post(alice, { operation: 'move', id: vaultItem, revision: edited.body.record.revision, vaultId: null })).status, 403, 'Only the creator can take an item into Personal');

  // Group grant through a home-plane audience group; removal revokes access.
  const group = await groups.createGroup(owner.id, { name: 'Household', memberIds: [bob.id] });
  assert.equal(group.ok, true);
  assert.equal((await post(owner, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'group', id: group.group.id }, role: 'viewer' })).status, 200);
  assert.equal((await post(bob, { operation: 'read', id: vaultItem })).status, 200, 'Group member can read');
  assert.equal((await post(bob, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'group', id: group.group.id }, role: 'manager' })).status, 403);
  const grantList = await post(bob, { operation: 'grant-list', subject: { type: 'vault', id: vaultId } });
  assert.equal(grantList.status, 200); assert.equal(grantList.body.canManage, false); assert.equal(grantList.body.grants.length, 2);
  assert.equal(grantList.body.grants.find((grant: any) => grant.principal.type === 'group').principal.memberCount, 2);
  assert.equal((await groups.updateGroup(owner.id, group.group.id, { removeMemberIds: [bob.id] })).ok, true);
  assert.equal((await post(bob, { operation: 'read', id: vaultItem })).status, 404, 'Leaving the group revokes access');

  // Vault access counts direct members only: a group inside the group opens nothing.
  const inner = await groups.createGroup(owner.id, { name: 'Inside the household', memberIds: [bob.id] });
  assert.equal((await groups.updateGroup(owner.id, group.group.id, { addMemberGroupIds: [inner.group.id] })).membership.memberGroupCount, 1);
  assert.ok((await groups.groupIdsOf(bob.id)).has(group.group.id), 'Ordinary audiences do follow the nested group');
  assert.equal((await post(bob, { operation: 'read', id: vaultItem })).status, 404, 'Nesting does not open a vault');
  assert.deepEqual((await post(bob, { operation: 'vault-list' })).body.vaults, []);
  assert.equal((await post(owner, { operation: 'grant-list', subject: { type: 'vault', id: vaultId } })).body.grants.find((grant: any) => grant.principal.type === 'group').principal.memberCount, 1, 'The nested row is not counted as a person');
  assert.equal((await groups.deleteGroup(owner.id, inner.group.id)).ok, true);

  // Individually shared personal item: re-keyed, readable by the recipient only while shared.
  assert.equal((await things.findOne({ shareId: personalId })).passwordItemKey, undefined, 'Unshared personal items stay on the owner key');
  const itemGrant = await post(owner, { operation: 'grant-save', subject: { type: 'entry', id: personalId }, principal: { type: 'user', id: bob.id }, role: 'viewer' });
  assert.equal(itemGrant.status, 200, itemGrant.body.error);
  assert.equal((await post(bob, { operation: 'read', id: personalId })).status, 404, 'Item invites open nothing until accepted');
  assert.equal((await post(bob, { operation: 'vault-list' })).body.invites[0].name, 'Personal bank');
  assert.equal((await post(bob, { operation: 'invite-accept', grantId: itemGrant.body.grant.id })).status, 200);
  assert.ok((await things.findOne({ shareId: personalId })).passwordItemKey?.keyId, 'First share moves the item to its own key');
  assert.equal((await post(owner, { operation: 'read', id: personalId })).body.entry.fields.find((field: any) => field.id === 'password').value, personalSecret);
  assert.deepEqual(ids(await list(bob, 'shared')), new Set([personalId]));
  assert.equal((await post(bob, { operation: 'vault-list' })).body.sharedCount, 1);
  const bobRead = await post(bob, { operation: 'read', id: personalId });
  assert.equal(bobRead.body.entry.fields.find((field: any) => field.id === 'password').value, personalSecret);
  assert.equal((await save(bob, personalId, bobRead.body.revision, login('Personal bank', 'x'))).status, 403);
  assert.equal((await post(alice, { operation: 'read', id: personalId })).status, 404);
  assert.equal((await post(bob, { operation: 'move', id: personalId, revision: bobRead.body.revision, vaultId })).status, 403);
  assert.equal((await post(bob, { operation: 'grant-revoke', grantId: itemGrant.body.grant.id })).body.revoked, true, 'Recipients can remove themselves');
  assert.equal((await post(bob, { operation: 'read', id: personalId })).status, 404);

  // Moves re-encrypt both ways and keep files/history identity.
  const ownerPersonal = await post(owner, { operation: 'read', id: personalId });
  const moved = await post(owner, { operation: 'move', id: personalId, revision: ownerPersonal.body.revision, vaultId });
  assert.equal(moved.status, 200, moved.body.error); assert.equal(moved.body.record.vaultId, vaultId);
  assert.equal((await post(alice, { operation: 'read', id: personalId })).body.entry.fields.find((field: any) => field.id === 'password').value, personalSecret);
  const back = await post(owner, { operation: 'move', id: personalId, revision: moved.body.record.revision, vaultId: null });
  assert.equal(back.status, 200, back.body.error); assert.equal(back.body.record.vaultId, null);
  assert.equal((await post(alice, { operation: 'read', id: personalId })).status, 404);
  assert.equal((await post(owner, { operation: 'read', id: personalId })).body.entry.fields.find((field: any) => field.id === 'password').value, personalSecret);

  // Managers manage people but never the owner or the vault's existence.
  const aliceGrant = (await post(owner, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'user', id: alice.id }, role: 'manager' })).body.grant;
  const bobInvite = await post(alice, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'user', id: bob.id }, role: 'viewer' });
  assert.equal(bobInvite.status, 200);
  // Declining is grant-revoke by the invitee; nothing was ever opened.
  assert.equal((await post(bob, { operation: 'grant-revoke', grantId: bobInvite.body.grant.id })).body.revoked, true);
  assert.equal((await post(bob, { operation: 'vault-list' })).body.invites.length, 0);
  assert.equal((await post(bob, { operation: 'invite-accept', grantId: bobInvite.body.grant.id })).status, 404, 'A declined invite cannot be accepted');
  assert.equal((await post(alice, { operation: 'grant-save', subject: { type: 'vault', id: vaultId }, principal: { type: 'user', id: owner.id }, role: 'viewer' })).status, 400);
  const vaultNow = (await post(alice, { operation: 'vault-list' })).body.vaults[0];
  assert.equal((await post(alice, { operation: 'vault-delete', id: vaultId, revision: vaultNow.revision })).status, 403);
  const renamed = await post(alice, { operation: 'vault-save', id: vaultId, revision: vaultNow.revision, writeId: randomUUID(), vault: { name: 'Family & friends', icon: '🏡', color: 'teal' } });
  assert.equal(renamed.status, 200, renamed.body.error); assert.equal(renamed.body.vault.name, 'Family & friends');

  // Leaving, then owner deletion discards the key and removes items and grants.
  assert.equal((await post(alice, { operation: 'grant-revoke', grantId: aliceGrant.id })).body.revoked, true);
  assert.equal((await post(alice, { operation: 'read', id: vaultItem })).status, 404);
  const deleted = await post(owner, { operation: 'vault-delete', id: vaultId, revision: renamed.body.vault.revision });
  assert.equal(deleted.status, 200, deleted.body.error); assert.equal(deleted.body.deleted, 2);
  assert.equal((await post(owner, { operation: 'read', id: vaultItem })).status, 404);
  assert.equal((await post(bob, { operation: 'read', id: vaultItem })).status, 404);
  assert.deepEqual((await post(owner, { operation: 'vault-list' })).body.vaults, []);
  const tomb = await things.findOne({ shareId: vaultId });
  assert.equal(tomb.passwordDeleted, true); assert.equal(tomb.passwordVaultKey, undefined, 'Vault key discarded');
  assert.equal(await things.countDocuments({ thingtime: 'password-grant', 'crystal.subjectId': { $in: [vaultId, vaultItem, aliceNew] } }), 0);
  assert.equal((await post(owner, { operation: 'vault-delete', id: vaultId, revision: 0 })).status, 200, 'Repeating delete resumes cleanup');
  assert.equal((await post(owner, { operation: 'read', id: personalId })).status, 200, 'Personal items are untouched');
  console.log('PASS: password vaults and sharing — owner/viewer/editor/manager roles, home-plane group grants and revocation, item sharing with re-keying, moves, leave, owner-only delete with key discard, outsider 404s.');
}
