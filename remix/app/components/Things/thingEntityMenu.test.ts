import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildThingEntityMenu } from '../Thingtime/ContextMenu/thingEntityMenu';
import { buildThingsItemMenu } from './thingsMenuModel';
import { THING_ACTIONS, type ThingActionId } from '~/schemas/thingActions';
import { supportsThingActions } from '../Lopu/recordingsCapabilities';
import { thingtimeCapabilityManifest } from '~/api/utils/capabilities/thingtimeCapabilities';
import { clampMenuAxisShift } from '../Thingtime/ContextMenu/contextMenuGeometry';

test('menu geometry keeps tall menus and scrollbar edges reachable without offset drift', () => {
  assert.equal(clampMenuAxisShift(218, 264, 371), -119);
  assert.equal(clampMenuAxisShift(438, 480, 844), -82);
  assert.equal(clampMenuAxisShift(-40, 264, 390), 48);
  assert.equal(clampMenuAxisShift(20, 264, 390), 0);
  const shift = clampMenuAxisShift(438, 480, 844);
  assert.equal(clampMenuAxisShift((438 + shift) - shift, 480, 844), shift);
  assert.equal(clampMenuAxisShift(438, 136, 844), 0);
});

test('entity schemas inherit canonical verbs while extending their own sections', () => {
  const menu = buildThingEntityMenu({ open: true, inspect: true, history: true, 'pause-history': true, 'resume-history': true, 'copy-link': true, rename: true, edit: true, share: true, delete: true, 'send-to-lopu': true },
    [{ id: 'extension', actions: [{ id: 'flair', command: 'flair', label: 'Flair', icon: '🏷️' }] }]);
  const actions = menu.sections.flatMap(section => section.actions);
  for (const base of Object.values(THING_ACTIONS)) assert.deepEqual(actions.find(action => action.id === base.id), base);
  assert.equal(actions.at(-1)?.command, 'delete');
  assert.ok(actions.some(action => action.command === 'flair'));
  assert.deepEqual(buildThingEntityMenu({}).sections, []);
  // The pause/resume verbs sit immediately after History in the thing section; a menu offers at most one of them.
  const commands = menu.sections[0].actions.map(action => action.command);
  assert.deepEqual(commands.slice(commands.indexOf('history'), commands.indexOf('history') + 3), ['history', 'pause-history', 'resume-history']);
  for (const verb of ['pause-history', 'resume-history'] as const) {
    assert.deepEqual(THING_ACTIONS[verb].lucide, verb === 'pause-history' ? 'pause' : 'play');
    assert.ok(THING_ACTIONS[verb].label.includes('draft history'), 'the label says this pauses draft capture, not server revisions');
  }
  const paused = buildThingEntityMenu({ history: true, 'pause-history': false, 'resume-history': true }).sections.flatMap(section => section.actions).map(action => action.command);
  assert.deepEqual(paused, ['history', 'resume-history']);
});
test('pin verbs require an adapter for the current parent path and share the organise section', () => {
  const menu = buildThingEntityMenu({ pin: true, 'reorder-pins': { disabled: true } }, [
    { id: 'organise', label: 'Organise', actions: [{ id: 'move', command: 'move', label: 'Move', icon: '📁' }] }
  ]);
  assert.equal(menu.sections.filter(section => section.id === 'organise').length, 1);
  assert.deepEqual(menu.sections[0].actions.map(action => action.command), ['move', 'pin', 'reorder-pins']);
  assert.equal(menu.sections[0].actions[2].disabled, true);
  assert.deepEqual(buildThingEntityMenu({ unpin: true }).sections[0].actions, [THING_ACTIONS.unpin]);
  assert.deepEqual(buildThingEntityMenu({ open: true }).sections.flatMap(section => section.actions).map(action => action.command), ['open']);
});
test('Drive right-click and touch menus inherit the same model and retain bulk safety', () => {
  const thing: any = { id: 'watch-upload-test', thingtime: ['post'], author: { id: 'owner' }, acl: ['tt:user'], tags: ['apple-watch'] };
  const menu = buildThingsItemMenu({ thing, ownerId: 'owner', actCount: 1, clipboardCount: 0, dataPlane: 'drive-plane' });
  const actions = menu.sections.flatMap(section => section.actions);
  for (const action of actions) {
    const base = THING_ACTIONS[action.id as keyof typeof THING_ACTIONS];
    if (base) assert.equal(action.label, base.label);
  }
  assert.ok(actions.some(action => action.command === 'history'));
  assert.equal(actions.find(action => action.command === 'storage-placement')?.href,
    '/thing/watch-upload-test?dataPlane=drive-plane&from=things#thing-storage');
  const bulk = buildThingsItemMenu({ thing, ownerId: 'owner', actCount: 3, clipboardCount: 0 });
  const bulkCommands = bulk.sections.flatMap(section => section.actions).map(action => action.command);
  for (const command of ['send-to-lopu', 'history', 'storage-placement']) assert.ok(!bulkCommands.includes(command), command);
  const other = buildThingsItemMenu({ thing, ownerId: 'another-user', actCount: 1, clipboardCount: 0 });
  assert.ok(!other.sections.flatMap(section => section.actions).some(action => action.command === 'history'));
  // The per-Thing pause verbs are not offered from Drive, bulk or other users' menus in this slice.
  for (const model of [menu, bulk, other]) for (const command of ['pause-history', 'resume-history'])
    assert.ok(!model.sections.flatMap(section => section.actions).some(action => action.command === command), `${command} must not appear in Drive menus`);
  const views = readFileSync(new URL('./ThingsViews.tsx', import.meta.url), 'utf8');
  assert.match(views, /buildThingsItemMenu\(/); assert.doesNotMatch(views, /<MenuList/);
  for (const file of ['../Feed/PostCard.tsx', '../Lopu/RecordingAutomationPage.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /PostThingMenu|PersistedThingMenu/);
  }
});
test('Thing actions are origin-scoped and deliberately negotiated', () => {
  const origin = 'https://thingtime.test';
  const manifest = thingtimeCapabilityManifest(origin);
  assert.equal(supportsThingActions(manifest, origin), true);
  assert.equal(supportsThingActions(manifest, 'https://other.test'), false);
  for (const version of [undefined, '0.9.0', '2.0.0', '1.0.0-beta', '1.0.0', '1.0.1']) {
    assert.equal(supportsThingActions({ origin, features: { 'api.things-actions': { version } } }, origin), false);
  }
  for (const version of ['1.1.0', '1.1.1', '1.2.0'])
    assert.equal(supportsThingActions({ origin, features: { 'api.things-actions': { version } } }, origin), true);
});

test('archive menus offer portable copy/cut/download without live sharing or generic history edits', () => {
  const menu = buildThingsItemMenu({ thing: { id: 'archive', thingtime: ['chat-archive'], author: { id: 'owner' } } as any, ownerId: 'owner', actCount: 1, clipboardCount: 0 });
  const actions = menu.sections.flatMap(section => section.actions);
  const commands = actions.map(action => action.command);
  for (const command of ['copy', 'cut', 'download', 'move', 'delete']) assert.ok(commands.includes(command));
  for (const command of ['share', 'edit', 'duplicate', 'preview', 'inspect']) assert.ok(!commands.includes(command));
  assert.equal(actions.find(action => action.command === 'storage-placement')?.href,
    '/thing/archive?archive=true&from=things#thing-storage');
});

test('the managed Timeline folder offers opening and linking, not ordinary folder mutations', () => {
  const menu = buildThingsItemMenu({ thing: { id: 'timeline-folder-owner', thingtime: ['folder'], author: { id: 'owner' } } as any, ownerId: 'owner', actCount: 1, clipboardCount: 0 });
  assert.deepEqual(menu.sections.flatMap(section => section.actions).map(action => action.command), ['open', 'copy-link']);
});
