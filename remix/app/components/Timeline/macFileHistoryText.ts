import type { DesktopFileHistoryEntry, DesktopFileHistoryPage } from '~/utils/electronBridge';
import type { TimelineSourceEntry } from '../../timeline/sources';

const EVENT_LABELS: Record<DesktopFileHistoryEntry['event'], string> = { added: 'Added', changed: 'Changed', removed: 'Removed' };

const UNAVAILABLE: Record<Extract<DesktopFileHistoryPage, { available: false }>['reason'], string> = {
	'commander-missing': 'Install Commander on this Mac to see when your files were added, changed or removed.',
	'not-indexed': 'Commander has not indexed this Mac yet. Open Commander and its first scan will start this history.',
	'commander-outdated': 'Update Commander to see file history here.'
};

export const macFileHistoryUnavailable = (reason: keyof typeof UNAVAILABLE) => UNAVAILABLE[reason];

const sizeLabel = (bytes: number) => {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit += 1;
	}
	return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
};

const OPERATIONS = { added: 'create', changed: 'update', removed: 'delete' } as const;

const placeOf = (path: string) => {
	const slash = path.lastIndexOf('/');
	return { name: path.slice(slash + 1) || path, folder: slash > 0 ? path.slice(0, slash) : '/' };
};

/** One Commander history row as a read-only Timeline source entry. */
export function macFileSourceEntry(entry: DesktopFileHistoryEntry): TimelineSourceEntry {
	const { name, folder } = placeOf(entry.path);
	const kind = entry.kind === 'directory' ? 'folder' : 'file';
	const fields = [{ name: 'Folder', value: folder }];
	if (entry.kind === 'file' && entry.size !== null && entry.event !== 'removed') fields.push({ name: 'Size', value: sizeLabel(entry.size) });
	return {
		id: String(entry.id),
		occurredAt: new Date(entry.indexedAtMs).toISOString(),
		operation: OPERATIONS[entry.event],
		label: `${EVENT_LABELS[entry.event]} on this Mac`,
		title: name,
		kind,
		fields
	};
}

/** Display text for one history row: what happened to which file, where it lives and when Commander saw it. */
export function macFileHistoryRow(entry: DesktopFileHistoryEntry, locale?: string) {
	const { name, folder } = placeOf(entry.path);
	const details = [folder];
	if (entry.kind === 'file' && entry.size !== null && entry.event !== 'removed') details.push(sizeLabel(entry.size));
	details.push(new Date(entry.indexedAtMs).toLocaleString(locale));
	return { title: `${EVENT_LABELS[entry.event]} · ${name}`, hint: details.join(' · ') };
}
