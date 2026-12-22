import assert from 'node:assert/strict';
import test from 'node:test';

import { ALL_SUITES } from './appSuites/index';
import { materializeSuite } from './behaviourSuites';
import { suitePageComponentKeys, suitePageRevision } from './suitePageRevision';

const thingtime = () => materializeSuite(ALL_SUITES.find((suite) => suite.key === 'thingtime')!, 'own');

test('a page revision covers the page and only the Components it references', () => {
	const bundle = thingtime();
	assert.deepEqual(suitePageComponentKeys(bundle, 'profile'), ['profile-status', 'profile-header', 'profile-activity', 'profile-composer', 'profile-posts']);
	assert.deepEqual(suitePageComponentKeys(bundle, 'nav-orbit'), ['nav-orbit']);
	assert.equal(suitePageRevision(bundle, 'nope'), null);

	const profile = suitePageRevision(bundle, 'profile');
	assert.match(profile!, /^[0-9a-z]+-[0-9a-f]{8}$/);
	// The same code gives the same revision, on the server and in the browser.
	assert.equal(suitePageRevision(thingtime(), 'profile'), profile);
	assert.notEqual(suitePageRevision(bundle, 'thing'), profile);

	// A change to the referenced Component changes the revision; one to another Component does not.
	const changed = (key: string) => ({ ...bundle, components: bundle.components.map((component) => (component.key === key ? { ...component, crystal: { ...component.crystal, description: 'changed' } } : component)) });
	assert.notEqual(suitePageRevision(changed('profile-header'), 'profile'), profile);
	assert.equal(suitePageRevision(changed('thing'), 'profile'), profile);
});
