import assert from 'node:assert/strict';
import test from 'node:test';
import { selectComponent } from './componentResolutionCore';

const author = { shareId: 'author-card', ownerId: 'author', crystal: { componentKey: 'card', version: 1 } };
const visitor = { shareId: 'visitor-card', ownerId: 'visitor', crystal: { componentKey: 'card', version: 99 } };

test('shared component keys stay bound to the composition author, not its visitor', () => {
	assert.equal(selectComponent('card', [visitor, author], 'author'), author);
	assert.equal(selectComponent('card', [author], 'author'), author);
});

test('missing author bindings never resolve a stranger component', () => {
	assert.equal(selectComponent('card', [visitor], 'author'), null);
	assert.equal(selectComponent('card', [author], null), null);
});

test('explicit ids and platform bindings retain their precedence', () => {
	const seeded = { ...author, shareId: 'component-card', ownerId: 'system' };
	assert.equal(selectComponent('author-card', [seeded, author], 'author'), author);
	assert.equal(selectComponent('card', [author, seeded], 'author'), seeded);
});

test('selects the highest author version, independently of query ordering', () => {
	const newer = { ...author, shareId: 'author-card-2', crystal: { ...author.crystal, version: 2 } };
	assert.equal(selectComponent('card', [author, newer, visitor], 'author'), newer);
});

test('a name comes before the id of another person’s Component', () => {
	const other = { shareId: 'card', ownerId: 'visitor', crystal: { componentKey: 'other', version: 9 } };
	const seeded = { shareId: 'component-card', ownerId: 'system', crystal: { componentKey: 'card' } };
	assert.equal(selectComponent('card', [other, author], 'author'), author);
	assert.equal(selectComponent('card', [other, author, seeded], 'author'), seeded);
	assert.equal(selectComponent('card', [other], 'author'), other);
	assert.equal(selectComponent('card', [author, other], 'visitor'), other);
	assert.equal(selectComponent('card', [other], 'author', [other, author]), null);
	assert.equal(selectComponent('card', [other], 'author', [other, seeded]), null);
	assert.equal(selectComponent('card', [other], null, [other, author]), other);
});

test('a Component that gives way answers by its id after the name', () => {
	const own = { shareId: 'c1', ownerId: 'author', crystal: { componentKey: 'card', version: 1 } };
	const limited = { shareId: 'card', ownerId: 'author', limitedCreator: 'a-token', crystal: { componentKey: 'other', version: 9 } };
	assert.equal(selectComponent('card', [limited, own], 'author'), own);
	assert.equal(selectComponent('card', [limited], 'author'), limited);
	assert.equal(selectComponent('card', [limited], 'author', [limited, own]), null);
	assert.equal(selectComponent('c1', [limited, own], 'author'), own);
	// Its key is the name too, and this reader may not use the owner's own.
	const both = { ...limited, crystal: { componentKey: 'card', version: 9 } };
	assert.equal(selectComponent('card', [both], 'author', [both, own]), null);
	assert.equal(selectComponent('card', [both], 'author'), both);
	// A newer version that this reader may not use does not take the older one away.
	assert.equal(selectComponent('card', [own], 'author', [own, { ...own, shareId: 'c2', crystal: { componentKey: 'card', version: 2 } }]), own);
});
