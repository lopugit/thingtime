import assert from 'node:assert/strict';
import test from 'node:test';

import { usesAppDataFolder } from '~/schemas/browserActions';
import { parseActionRef, sanitizeActionCrystal } from '~/schemas/registry';
import { appDataLine } from '~/components/Actions/actionInspect';
import { appDataAuthorNotice, appDataToast } from '~/components/Builder/pageAppData';
import { isAppDataFolder } from '~/components/Things/thingsCore';
import { linkHolderCanSee } from '../moderation/moderatorVisibility';
import { runScopeRefusal } from './runScope';

const saved = (extra: any) => sanitizeActionCrystal({ name: 'A', actionKey: 'a', inputs: [], capabilities: [], steps: [{ op: 'return', value: 1 }], ...extra }) as any;
const crystalOf = (result: any) => result.crystal ?? result;
const refused = (extra: any) => { const result = saved(extra); assert.equal(result.ok, false, JSON.stringify(extra)); };

test('appData is saved only on a server Action that stays in the folder', () => {
	const own = saved({ appData: true });
	assert.notEqual(own.ok, false, JSON.stringify(own));
	assert.equal(crystalOf(own).appData, true);
	assert.equal('appData' in crystalOf(saved({})), false, 'other Actions are stored as before');
	refused({ appData: 'yes' });
	refused({ appData: true, runtime: 'browser' });
	refused({ appData: true, steps: [{ op: 'things.delete', id: 'x' }], capabilities: [{ capability: 'things.delete', schemas: ['s'] }] });
	refused({ appData: true, steps: [{ op: 'actions.invoke', action: 'b', inputs: {} }], capabilities: [{ capability: 'actions.invoke', actions: ['b'] }] });
	refused({ appData: true, steps: [{ op: 'things.search', schema: 's', scope: 'all' }], capabilities: [{ capability: 'things.read', schemas: ['s'] }] });
	assert.match(runScopeRefusal(crystalOf(own))!, /never runs as you/, 'it can never be given a run grant');
});

test('only the exact reference names the folder', () => {
	assert.equal((parseActionRef('$app.dataFolderId') as any).kind, 'app');
	for (const ref of ['$app', '$app.other', '$app.dataFolderId.x', '$input.app']) assert.notEqual((parseActionRef(ref) as any)?.kind, 'app', ref);
	assert.equal(usesAppDataFolder([{ op: 'things.search', folderId: '$app.dataFolderId' }]), true);
	assert.equal(usesAppDataFolder([{ op: 'return', value: 'about $app.dataFolderId' }]), false);
});

test('the Action page and the library say so', () => {
	assert.match(appDataLine({ appData: true })!, /only in the private data folder/);
	assert.match(appDataLine({ steps: [{ op: 'return', value: '$app.dataFolderId' }] })!, /private data folder/);
	assert.equal(appDataLine({ steps: [{ op: 'return', value: 1 }] }), null);
	assert.equal(isAppDataFolder({ thingtime: ['folder'], crystal: { metadata: { appData: true } } } as any), true);
	assert.equal(isAppDataFolder({ thingtime: ['folder'], crystal: { name: 'Mine' } } as any), false);
});

test('Thingtime’s own message says how the run ended', () => {
	assert.equal(appDataToast('Save', 'Places', { status: 'ok' }).status, 'success');
	assert.deepEqual(appDataToast('Save', 'Places', { status: 'error', error: 'No title' }), { title: '“Save” did not finish', description: 'No title', status: 'error' });
	assert.equal(appDataToast('Save', 'Places', null).status, 'info');
	assert.equal(appDataAuthorNotice('sam'), 'This app is made by @sam. What you enter in it is shown by their app and could be sent to them.');
});

test('a moderator cannot see the folder or what is in it', async () => {
	for (const thingtime of [['folder'], ['data']]) assert.equal(await linkHolderCanSee({ shareId: 'x', ownerId: 'visitor', thingtime, acl: ['tt:user'], crystal: {} } as any, async () => null), false);
});
