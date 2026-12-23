import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { BUILTIN_THEMES } from '../../theme/tokens';
import { materializeSuite, suiteAppPageKey } from '../behaviourSuites';
// Read the suite through the registry: registering it is what gives its
// Components the `app-` slug the shell looks for.
import { APP_SUITE_LIST } from '../appSuites/index';
import { sanitizeWebpageBlocks } from '../registry';
import { THINGTIME_NAV_VARIANTS, thingtimeComponentKey } from './navComponents';
import { thingtimeSettingsComponent } from './settingsComponent';

const root = thingtimeSettingsComponent.render as Record<string, any>;
const thingtimeSuite = APP_SUITE_LIST.find((suite) => suite.key === 'thingtime')!;
const choices = (): Array<{ key: string; value: string; pressed: Record<string, any> }> => {
	const found: Array<{ key: string; value: string; pressed: Record<string, any> }> = [];
	const walk = (node: unknown): void => {
		if (Array.isArray(node)) return node.forEach(walk);
		if (!node || typeof node !== 'object') return;
		const record = node as Record<string, any>;
		if (record.ttAction === '$ui') found.push({ key: record.ttActionInputs.key, value: record.ttActionInputs.value, pressed: record.props['aria-pressed'].ttIf });
		Object.values(record).forEach(walk);
	};
	walk(root);
	return found;
};

test('the Settings Component offers every theme, Builder navigation style and drawer side as a preference, without Classic', () => {
	const byKey = (key: string) => choices().filter((choice) => choice.key === key).map((choice) => choice.value);
	assert.deepEqual(byKey('theme.preset'), BUILTIN_THEMES.map((theme) => theme.name));
	assert.deepEqual(byKey('nav.variant'), ['halo', 'command', 'orbit']);
	assert.deepEqual([...THINGTIME_NAV_VARIANTS], ['halo', 'command', 'orbit']);
	assert.deepEqual(byKey('drawer.direction'), ['left', 'right']);
	// Each choice reads its pressed state from the matching shell preference.
	const scope: Record<string, string> = { 'theme.preset': 'shell.preferences.themePreset', 'nav.variant': 'shell.preferences.navVariant', 'drawer.direction': 'shell.preferences.drawerDirection' };
	for (const choice of choices()) {
		assert.equal(choice.pressed.arg, scope[choice.key]);
		assert.equal(choice.pressed.equals, choice.value);
	}
});

test('the Settings Component styles compile in full and it expands into editable blocks', () => {
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope');
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		assert.equal(rest.slice(rest.indexOf('{') + 1, rest.indexOf('}')).split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}`);
	}
	let index = 0;
	const checked = sanitizeWebpageBlocks(templateToBlocks(root, (kind) => `${kind}-${++index}`));
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
});

test('the Thingtime app places each navigation on its own page, by the key the shell reads', () => {
	const own = materializeSuite(thingtimeSuite, 'own');
	const pages = new Map((own.pages || []).map((page: any) => [page.pageKey, page.crystal.blocks]));
	assert.ok(pages.has('thingtime'), 'the entry page is /p/thingtime');
	assert.ok(pages.has('thingtime-settings'));
	for (const variant of THINGTIME_NAV_VARIANTS) {
		assert.equal(suiteAppPageKey(thingtimeSuite, `nav-${variant}`), `thingtime-nav-${variant}`);
		const blocks = pages.get(`thingtime-nav-${variant}`) as Array<Record<string, unknown>>;
		assert.equal(blocks.length, 1, 'a navigation page holds the navigation and nothing else');
		assert.equal(blocks[0].type, 'component');
		assert.equal(blocks[0].component, thingtimeComponentKey(`nav-${variant}`));
	}
});
