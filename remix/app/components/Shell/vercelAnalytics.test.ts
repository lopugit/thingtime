import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Vercel serves /_vercel/insights/script.js only to its own deployments. The
// desktop app's local server answers it with the HTML shell, and the browser
// throws "Unexpected token '<'" on every full page load. The analytics region
// must skip the script in the desktop app.
const host = readFileSync(new URL('./AppLayoutHost.tsx', import.meta.url), 'utf8');

test('the analytics region draws the desktop-aware wrapper, not the Vercel script directly', () => {
	assert.match(host, /analytics: region\('analytics', \(app\) => app\.mounted, \(\) => <VercelAnalytics \/>\)/);
	assert.equal(host.match(/<Analytics \/>/g)?.length, 1, 'only the wrapper draws <Analytics />');
});

test('the wrapper draws nothing in the desktop app', () => {
	assert.match(host, /const VercelAnalytics = \(\) => \(useElectronDesktop\(\) \? null : <Analytics \/>\);/);
});
