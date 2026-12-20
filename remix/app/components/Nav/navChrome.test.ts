import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('browser navigation shares the drawer trigger control grid and keeps Commander search available', async () => {
	const source = await readFile(new URL('./Nav.tsx', import.meta.url), 'utf8');

	assert.match(source, /className="thingtimeTopNavInner"/u);
	assert.match(source, /height="52px"/u);
	assert.match(source, /className="nav-left-section"[\s\S]*?height="36px"/u);
	assert.match(source, /className="nav-home-link"[\s\S]*?width="36px"/u);
	for (const label of ['Back', 'Forward', 'Refresh', 'Open Commander search']) {
		assert.equal(source.split(`<NavNavigationButton label="${label}"`).length - 1, 1);
	}
	assert.doesNotMatch(source, /thingtime-electron-desktop/u);
});

test('phones show one brand mark: the right section has no home link beside the navigation logo', async () => {
	const source = await readFile(new URL('./Nav.tsx', import.meta.url), 'utf8');
	const right = source.slice(source.indexOf('className="nav-right-section"'), source.indexOf('<NavLogoMenu />'));

	assert.ok(right.length > 0);
	assert.doesNotMatch(right, /name="🦄"|<Link to="\/">/u);
	// the desktop home link and its gallop easter egg stay in the left section
	assert.match(source, /className="nav-home-link"[\s\S]*?display=\{\{ base: 'none', md: 'flex' \}\}[\s\S]*?onClick=\{onLogoClick\}/u);
});

test('footer links the exact deployment branch and full commit SHA', async () => {
	const source = await readFile(new URL('./Footer.tsx', import.meta.url), 'utf8');

	assert.match(source, /THINGTIME_BRANCH_NAME/u);
	assert.match(source, /THINGTIME_VERCEL_GIT_COMMIT_SHA/u);
	assert.match(source, /thingtime\/tree\/\$\{branchName\}/u);
	assert.match(source, /thingtime\/commit\/\$\{commitSha\}/u);
	assert.match(source, /Exact git commit \$\{commitSha\}/u);
	assert.match(source, /🔖 \{commitSha\}/u);
});
