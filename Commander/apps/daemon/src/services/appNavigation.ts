import type { SearchItem } from '@commander/protocol';

/** A place inside an app that Commander found by itself and can take the user to. */
export type NavigationTarget =
  { type: 'url'; url: string } | { type: 'menu'; pid: number; bundlePath: string; menuPath: string[] };

interface NavigationEntry {
  item: SearchItem;
  target: NavigationTarget;
  title: string;
  words: string;
  compact: string;
}

export interface ApplicationMenus {
  pid: number;
  name: string;
  bundlePath: string;
  /** Each menu item as its titles from the menu bar down, such as ["File", "Export…"]. */
  menus: string[][];
}

// Every running app has "Settings…" and "Close", so without a cap one common
// word would push apps and files out of the 30 results.
const NAVIGATION_RESULT_LIMIT = 8;
// Recent searches and learned choices keep item IDs up to this length.
const MAX_ITEM_ID_LENGTH = 512;
const MENU_ITEM_PREFIX = 'menu:';

const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Menu titles can name open documents and people, so they stay out of files such as the search cache. */
export const isMenuItem = (item: Pick<SearchItem, 'id'>) => item.id.startsWith(MENU_ITEM_PREFIX);

/**
 * In-app destinations, kept apart from the main catalog: there are thousands,
 * and the main catalog is sent to the search core on every keystroke.
 */
export class AppNavigationCatalog {
  #settings: NavigationEntry[] = [];
  #menus = new Map<number, NavigationEntry[]>();

  setSystemSettings(destinations: Array<{ item: SearchItem; url: string }>): void {
    this.#settings = destinations.map(({ item, url }) => entry(item, { type: 'url', url }));
  }

  setApplicationMenus({ pid, name, bundlePath, menus }: ApplicationMenus): void {
    const entries = new Map<string, NavigationEntry>();
    for (const menuPath of menus) {
      const title = menuPath.at(-1);
      const id = `${MENU_ITEM_PREFIX}${bundlePath}:${JSON.stringify(menuPath)}`;
      if (!title || id.length > MAX_ITEM_ID_LENGTH || entries.has(id)) continue;
      entries.set(
        id,
        entry(
          {
            id,
            title,
            subtitle: [name, ...menuPath.slice(0, -1)].join(' › '),
            kind: 'command',
            keywords: [`${name} ${title}`, 'menu'],
            path: bundlePath,
            favourite: false,
            actions: [{ id: 'run', title: 'Choose Menu Item', shortcut: '↵' }],
          },
          { type: 'menu', pid, bundlePath, menuPath },
        ),
      );
    }
    if (entries.size) this.#menus.set(pid, [...entries.values()]);
    else this.#menus.delete(pid);
  }

  clearApplicationMenus(): void {
    this.#menus.clear();
  }

  search(query: string, preferenceScores: Readonly<Record<string, number>> = {}): SearchItem[] {
    const needle = fold(query);
    if (needle.length < 2) return [];
    const words = needle.split(' ');
    const compact = words.join('');
    const found: Array<{ item: SearchItem; rank: number }> = [];
    const consider = (candidate: NavigationEntry) => {
      const { item, title } = candidate;
      if (
        !words.every((word) => candidate.words.includes(` ${word}`)) &&
        !candidate.compact.startsWith(compact)
      )
        return;
      const rank =
        title === needle
          ? 4
          : title.startsWith(needle)
            ? 3
            : words.every((word) => ` ${title}`.includes(` ${word}`))
              ? 2
              : 1;
      found.push({ item, rank: rank + (preferenceScores[item.id] ?? 0) });
    };
    this.#settings.forEach(consider);
    for (const entries of this.#menus.values()) entries.forEach(consider);
    return found
      .sort((left, right) => right.rank - left.rank || left.item.title.length - right.item.title.length)
      .slice(0, NAVIGATION_RESULT_LIMIT)
      .map(({ item }) => item);
  }

  find(id: string): { item: SearchItem; target: NavigationTarget } | undefined {
    if (!isMenuItem({ id })) return this.#settings.find((candidate) => candidate.item.id === id);
    for (const entries of this.#menus.values()) {
      const match = entries.find((candidate) => candidate.item.id === id);
      if (match) return match;
    }
    return undefined;
  }
}

function entry(item: SearchItem, target: NavigationTarget): NavigationEntry {
  const title = fold(item.title);
  return {
    item,
    target,
    title,
    words: ` ${title} ${fold(item.subtitle ?? '')} ${fold(item.keywords.join(' '))}`,
    compact: title.replaceAll(' ', ''),
  };
}
