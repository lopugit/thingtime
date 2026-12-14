import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = require(process.env.TT_PLAYWRIGHT_MODULE || 'playwright');
// Run against a local dev stack with a disposable database: each pass registers
// a throwaway user through the real API. Covers the composer's trash → "Discard
// draft" confirm in touch WebKit (iPhone), mouse WebKit (Safari) and Chromium.
// WebKit does not focus a pressed button, so a confirm that cancels on blur
// never receives its click there; this smoke caught that.
const origin = process.env.TT_DISCARD_ORIGIN || 'http://127.0.0.1:9999';
const parsedOrigin = new URL(origin);
assert.ok(['localhost', '127.0.0.1'].includes(parsedOrigin.hostname) && parsedOrigin.protocol === 'http:');

const passes = [
	{ name: 'webkit touch', browser: 'webkit', context: pw.devices['iPhone 13'], touch: true },
	{ name: 'webkit mouse', browser: 'webkit', context: { viewport: { width: 1200, height: 900 } } },
	{ name: 'chromium mouse', browser: 'chromium', context: { viewport: { width: 1200, height: 900 } } }
];

for (const pass of passes) {
	const browser = await pw[pass.browser].launch();
	try {
		const page = await (await browser.newContext(pass.context)).newPage();
		page.setDefaultTimeout(15000);
		const press = (locator) => (pass.touch ? locator.tap() : locator.click());
		await page.goto(origin + '/feed');
		const status = await page.evaluate(async () => {
			const username = 'discard' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
			const body = { username, email: username + '@example.test', password: crypto.randomUUID() + 'Aa1!' };
			return (await fetch('/api/v1/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status;
		});
		assert.equal(status, 200, `${pass.name}: register`);
		await page.goto(origin + '/feed');
		const drafts = () => page.evaluate(async () => ((await (await fetch('/api/v1/drafts?surface=post')).json()).drafts || []).length);
		const trash = page.getByRole('button', { name: 'Discard draft', exact: true });
		const confirm = page.locator('button', { hasText: 'Discard draft' });

		await press(page.getByRole('button', { name: "What's on your mind? ✨" }));
		assert.equal(await trash.count(), 0, `${pass.name}: a blank composer has no trash`);
		const editor = page.locator('[contenteditable="true"]').first();
		await press(editor);
		await page.keyboard.type('Draft to discard');
		await page.getByText('Saved to your drafts').waitFor();
		assert.equal(await drafts(), 1, `${pass.name}: draft saved`);

		// Pressing elsewhere cancels the confirm and keeps the draft.
		await press(trash);
		await confirm.waitFor();
		await press(page.getByRole('button', { name: 'Close composer' }));
		await confirm.waitFor({ state: 'detached' });
		assert.equal(await drafts(), 1, `${pass.name}: cancel keeps the draft`);

		await press(page.getByRole('button', { name: "What's on your mind? ✨" }).or(editor).first());
		await press(trash);
		await confirm.waitFor();
		await press(confirm);
		await page.getByText('Draft discarded').waitFor();
		assert.equal(await drafts(), 0, `${pass.name}: draft deleted`);
		assert.doesNotMatch(await editor.innerText(), /Draft to discard/, `${pass.name}: composer is blank`);
		console.log(`ok ${pass.name}`);
	} finally {
		await browser.close();
	}
}
