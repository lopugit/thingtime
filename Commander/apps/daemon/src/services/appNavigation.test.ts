import { describe, expect, it } from 'vitest';
import { AppNavigationCatalog, isMenuItem } from './appNavigation.js';

const notes = {
  pid: 10,
  name: 'Notes',
  bundlePath: '/System/Applications/Notes.app',
  menus: [
    ['File', 'New Folder'],
    ['File', 'Export as', 'PDF…'],
  ],
};

describe('AppNavigationCatalog', () => {
  it('finds a menu item by its words, its app and its parent menu, and resolves it', () => {
    const catalog = new AppNavigationCatalog();
    catalog.setApplicationMenus(notes);
    for (const query of ['new folder', 'newfolder', 'notes fold', 'NEW FÖLDER'])
      expect(catalog.search(query)[0]?.title).toBe('New Folder');
    const [pdf] = catalog.search('export pdf');
    expect(pdf).toMatchObject({ title: 'PDF…', subtitle: 'Notes › File › Export as' });
    expect(isMenuItem(pdf!)).toBe(true);
    expect(catalog.find(pdf!.id)?.target).toEqual({
      type: 'menu',
      pid: 10,
      bundlePath: notes.bundlePath,
      menuPath: ['File', 'Export as', 'PDF…'],
    });
    expect(catalog.search('n')).toEqual([]);
    expect(catalog.search('spreadsheet')).toEqual([]);
  });

  it('forgets an app that quit and every app when the setting is turned off', () => {
    const catalog = new AppNavigationCatalog();
    catalog.setApplicationMenus(notes);
    const [item] = catalog.search('new folder');
    catalog.setApplicationMenus({ ...notes, menus: [] });
    expect(catalog.find(item!.id)).toBeUndefined();
    catalog.setApplicationMenus(notes);
    catalog.clearApplicationMenus();
    expect(catalog.search('new folder')).toEqual([]);
  });

  it('caps a word that every app has, and puts a learned choice first', () => {
    const catalog = new AppNavigationCatalog();
    for (let pid = 1; pid <= 20; pid += 1)
      catalog.setApplicationMenus({
        pid,
        name: `App ${pid}`,
        bundlePath: `/Applications/App ${pid}.app`,
        menus: [['App', 'Settings…']],
      });
    expect(catalog.search('settings')).toHaveLength(8);
    const learned = 'menu:/Applications/App 20.app:["App","Settings…"]';
    expect(catalog.search('settings', { [learned]: 500 })[0]?.id).toBe(learned);
  });
});
