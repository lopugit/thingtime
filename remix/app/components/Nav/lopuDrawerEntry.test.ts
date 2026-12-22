import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SETTINGS_PAGE_ITEMS } from '../Settings/settingsPageItems';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

import { DRAWER_KEEP_OPEN_DEFAULT_IDS, drawerMenuItems, filterDrawerItemsByAuth } from './Drawer/drawerMenu';
import { resolveSettingsTab } from '~/components/Settings/settingsTabs';
import { BUILT_IN_APP_LAYOUT, appLayoutRegions } from '../../schemas/thingtimeApp/appLayout';

// 🦄 Lopu's chrome wiring: the drawer entry, the z rungs the floating host
// layers on, the root mount, and the tab-local open state. Source-level
// checks (the same style as thingtimeSyncChannel.test.ts) so the contract
// holds without rendering the app shell in node.

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (relative: string) => readFileSync(path.join(appDir, relative), 'utf8');

test('the drawer lists Lopu right after Messages with chat, conversations and settings underneath', () => {
	const ids = drawerMenuItems.map((item) => item.id);
	assert.equal(ids[ids.indexOf('messages') + 1], 'lopu');

	const lopu = drawerMenuItems.find((item) => item.id === 'lopu');
	assert.ok(lopu, 'expected a lopu top-level entry');
	assert.equal(lopu.label, 'Lopu');
	assert.equal(lopu.icon, '🦄');
	assert.equal(lopu.to, '/lopu');
	assert.deepEqual(
		lopu.children.map((child) => [child.id, child.to]),
		[
			['lopu-chat', '/lopu'],
			['lopu-voice', '/lopu/voice'],
			['lopu-tasks', '/lopu/tasks'],
			['lopu-agent-browsers', '/agent-browsers'],
			['lopu-conversations', '/messages'],
			['lopu-vault', '/settings#secure-vault'],
			['lopu-settings', '/settings#lopu']
		]
	);
	// the settings deep links land on real anchors. Both settings surfaces now
	// render the shared SettingsContent, which draws each section from the
	// shared item table (native and Builder alike), so the anchors live there —
	// and because only the selected tab's panel mounts, each fragment must also
	// resolve to the tab that owns it or the link lands on nothing.
	assert.match(read('components/Settings/SettingsContent.tsx'), /id=\{item\.anchor\}/);
	assert.ok(SETTINGS_PAGE_ITEMS.security.some((item) => 'anchor' in item && item.anchor === 'secure-vault'));
	assert.ok(SETTINGS_PAGE_ITEMS.lopu.some((item) => 'anchor' in item && item.anchor === 'lopu'));
	assert.equal(resolveSettingsTab(null, '#secure-vault'), 'security');
	assert.equal(resolveSettingsTab(null, '#lopu'), 'lopu');

	// the chat page has a signed-out state; voice (microphone + vault providers),
	// the Messenger-backed conversation list and the Secure Vault are gated behind login
	assert.deepEqual(
		filterDrawerItemsByAuth(lopu.children, false).map((child) => child.id),
		['lopu-chat', 'lopu-settings']
	);
	assert.deepEqual(
		filterDrawerItemsByAuth(lopu.children, true).map((child) => child.id),
		['lopu-chat', 'lopu-voice', 'lopu-tasks', 'lopu-agent-browsers', 'lopu-conversations', 'lopu-vault', 'lopu-settings']
	);

	// a navigating hub: clicking it closes the drawer like Feed/Messages do
	assert.ok(!DRAWER_KEEP_OPEN_DEFAULT_IDS.includes('lopu'));
});

test('every drawer id stays unique across top-level items and children', () => {
	const ids = drawerMenuItems.flatMap((item) => [item.id, ...item.children.map((child) => child.id)]);
	assert.equal(new Set(ids).size, ids.length, `duplicate drawer ids: ${ids.filter((id, index) => ids.indexOf(id) !== index).join(', ')}`);
});

test('useDrawer exports the Lopu z rungs and documents them in the ladder', () => {
	const source = read('components/Nav/Drawer/useDrawer.tsx');
	assert.match(source, /export const LOPU_WINDOW_Z = DRAWER_Z \+ 60;/);
	assert.match(source, /export const LOPU_LAUNCHER_Z = DRAWER_Z \+ 200;/);
	// the ladder comment names the concrete rungs so the next reader can place
	// new chrome relative to them
	assert.match(source, /\/\/\s+10060\s+Lopu/);
	assert.match(source, /\/\/\s+10200\s+Lopu launcher/);
	// the window rides with the editor windows: above the panel, below the hovered drawer
	const drawerZ = Number(source.match(/export const DRAWER_Z = (\d+);/)?.[1]);
	const hoverZ = Number(source.match(/export const DRAWER_HOVER_Z = (\d+);/)?.[1]);
	const popupZ = Number(source.match(/export const DRAWER_POPUP_Z = (\d+);/)?.[1]);
	assert.ok(drawerZ + 60 > drawerZ && drawerZ + 60 < hoverZ, 'LOPU_WINDOW_Z must sit between the drawer panel and the hovered drawer');
	assert.ok(drawerZ + 200 > hoverZ && drawerZ + 200 < popupZ, 'LOPU_LAUNCHER_Z must sit above the hovered drawer and below popups');
});

test('the app layout mounts the floating host after the drawer, client-only and outside popup/password surfaces', () => {
	// The root draws the app layout (schemas/thingtimeApp/appLayout.ts); each
	// region's gate lives in the registry (components/Shell/AppLayoutHost.tsx).
	const regions = appLayoutRegions(BUILT_IN_APP_LAYOUT.blocks);
	assert.ok(regions.indexOf('lopu') > regions.indexOf('drawer'), 'LopuHost must mount after DrawerSystem');
	const host = read('components/Shell/AppLayoutHost.tsx');
	assert.match(host, /import \{ LopuHost \} from '\.\.\/Lopu\/LopuHost';/);
	assert.match(host, /const live: Gate = \(app\) => app\.mounted && !app\.popup;/);
	assert.match(host, /lopu: region\('lopu', \(app\) => live\(app\) && !app\.passwordSurface, \(\) => <LopuHost \/>\)/);
	const root = read('root.tsx');
	assert.match(root, /const isPasswordSurface = pathname === '\/passwords' \|\| pathname === '\/settings\/passwords';/);
	assert.match(root, /const isAuthorizePopup = .*pathname === '\/passwords\/provider'/);
	assert.match(root, /popup: isAuthorizePopup,\n\s*passwordSurface: isPasswordSurface,/);
});

test('the drawer row and the floating host show the shared streaming badge', () => {
	const drawerContent = read('components/Nav/Drawer/DrawerContent.tsx');
	assert.match(drawerContent, /import \{ LopuActivityBadge \} from '\.\.\/\.\.\/Lopu\/LopuActivityBadge';/);
	assert.match(drawerContent, /\{item\.id === 'lopu' \? <LopuActivityBadge \/> : null\}/);

	const badge = read('components/Lopu/LopuActivityBadge.tsx');
	// reads the module store the /lopu page and the window share
	assert.match(badge, /subscribeLopuStore/);
	assert.match(badge, /selectLopuStreaming/);
	assert.match(badge, /useSyncExternalStore/);
});

test("the floating window's open state is tab-local while Lopu preferences still sync", () => {
	const source = read('components/Lopu/useLopuSettings.ts');
	// `open` describes this viewport: a peer tab must not pop Lopu open
	const openWrite = source.slice(source.indexOf("'settings.lopu.open'")).match(/^[^;]*;/);
	assert.ok(openWrite, 'expected useLopuSettings to write settings.lopu.open through setThingtime');
	assert.match(openWrite[0], /tabLocal: true/, 'settings.lopu.open must not actuate another tab');
	assert.match(openWrite[0], /ignoreUndoRedo: true/, 'chrome state stays out of the undo timeline');

	// launcher/dock/applyPatches/… are preferences — the generic setter must
	// keep broadcasting them
	const preferenceWrite = source.match(/setThingtime\?\.\(`\$\{LOPU_SETTINGS_PATH\}\.\$\{key\}`[^;]*;/);
	assert.ok(preferenceWrite, 'expected the generic preference setter');
	assert.doesNotMatch(preferenceWrite[0], /tabLocal/, 'Lopu preferences should keep syncing across tabs');
	assert.match(preferenceWrite[0], /ignoreUndoRedo: true/);
});

test('the floating host is non-modal chrome that hides on /lopu and honours the launcher setting', () => {
	const source = read('components/Lopu/LopuHost.tsx');
	// nothing floats on the page that IS the chat
	assert.match(source, /const hiddenOnPath = isLopuHostHiddenOnPath\(pathname\);/);
	assert.match(source, /if \(hiddenOnPath\) \{\s*return null;/);
	// the launcher setting hides the bubble only — the window still follows
	// `open`, so the navbar 🦄 can open it with the bubble turned off
	assert.match(source, /const showLauncher = !hiddenOnPath && settings\.launcher;/);
	assert.match(source, /const showWindow = !hiddenOnPath && open && !minimised;/);
	assert.match(source, /\{launcherVisible && \(/);
	assert.doesNotMatch(source, /role="dialog"/, 'the window must not claim to be a dialog while non-modal');
	assert.match(source, /role="complementary"/);
	assert.match(source, /zIndex=\{LOPU_WINDOW_Z\}/);
	assert.match(source, /zIndex=\{LOPU_LAUNCHER_Z\}/);
	// drags ride the app's pointer-gesture helper (pointer-id filtered, blur teardown)
	assert.match(source, /import \{ startPointerGesture \} from '\.\.\/Thingtime\/EditorSplit';/);
	// Escape closes, but a caret in a page input keeps its keystroke
	assert.match(source, /shouldIgnoreGlobalKeydown\(event\)/);
	// the window never focuses itself — no programmatic focus() calls
	assert.doesNotMatch(source, /\.focus\(\)/);
	// Mobile sheets follow the visual viewport, retaining an SSR fallback.
	assert.match(source, /useLopuVisualViewport/);
	assert.match(source, /bottom=\{visualViewport\?\.bottom \?\? 0\}/);
	assert.match(source, /visualViewport\.height \* \(visualViewport\.keyboardOpen \? 1 : 0\.88\)/);
	assert.match(source, /88dvh/);
	// the shared chat view, compact, without the conversation column
	assert.match(source, /<LopuChatView compact showConversations=\{false\} onOpenFull=\{openFull\} \/>/);
});

test('floating launcher visibility preserves settings, minimisation, mobile sheets and docked frames', () => {
	const source = ts.createSourceFile('LopuHost.tsx', read('components/Lopu/LopuHost.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
	const names = ['showLauncher', 'showWindow', 'showSheet', 'showFrame', 'docked', 'launcherVisible'];
	const initializers = new Map<string, string>();
	const visit = (node: ts.Node) => {
		if (ts.isVariableDeclaration(node) && names.includes(node.name.getText(source)) && node.initializer) {
			initializers.set(node.name.getText(source), node.initializer.getText(source));
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	for (const name of names) assert.ok(initializers.has(name), `Missing ${name} visibility binding`);
	const code = names.map(name => `const ${name} = ${initializers.get(name)};`).join('\n') + '\n({ showWindow, launcherVisible });';
	for (const hiddenOnPath of [false, true]) for (const launcher of [false, true]) for (const minimised of [false, true]) {
		for (const open of [false, true]) for (const isMobile of [false, true]) for (const dock of ['free', 'top', 'right', 'bottom', 'left']) {
			const context = { hiddenOnPath, settings: { launcher, dock }, minimised, open, isMobile };
			const actual = runInNewContext(code, context);
			const windowOpen = !hiddenOnPath && open && !minimised;
			// Minimise does not override the user's explicit launcher opt-in setting.
			const expectedLauncher = !hiddenOnPath && launcher && !(windowOpen && (isMobile || dock !== 'free'));
			assert.equal(actual.showWindow, windowOpen, JSON.stringify(context));
			assert.equal(actual.launcherVisible, expectedLauncher, JSON.stringify(context));
		}
	}
});

test('logging out sweeps every tt-lopu-* cache line', () => {
	const source = read('hooks/useApi.tsx');
	const logoutAt = source.indexOf('logout: useCallback(');
	const sweepAt = source.indexOf("clearLocalCachePrefix('tt-lopu-');");
	const submitAt = source.indexOf("{ action: '/api/v1/auth/logout' }");
	assert.ok(logoutAt !== -1 && sweepAt !== -1 && submitAt !== -1);
	assert.ok(sweepAt > logoutAt && sweepAt < submitAt, 'the sweep must run inside logout before the request is submitted');
});

test('both settings surfaces and the admin panel mount the Lopu sections', () => {
	// One shared body, so the modal and the page cannot drift apart: assert the
	// Lopu sections once where they live, and that both surfaces mount it.
	const settingsContent = read('components/Settings/SettingsContent.tsx');
	assert.ok(SETTINGS_PAGE_ITEMS.lopu.some((item) => item.id === 'lopu' && 'eyebrow' in item && item.eyebrow === 'Lopu 🦄'));
	assert.match(settingsContent, /useLopuSettingRows\(\)/);
	assert.match(read('components/Nav/Drawer/UserSettingsModal.tsx'), /<SettingsContent\s/);
	assert.match(read('components/Settings/SettingsPage.tsx'), /<SettingsContent\s/);
	assert.match(read('components/Admin/AdminPanel.tsx'), /<LopuModelsEditor \/>/);
});
