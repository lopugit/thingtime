import type { DesktopFileHistoryEntry, DesktopFileHistoryPage } from '~/utils/electronBridge';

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

/** Display text for one history row: what happened to which file, where it lives and when Commander saw it. */
export function macFileHistoryRow(entry: DesktopFileHistoryEntry, locale?: string) {
	const slash = entry.path.lastIndexOf('/');
	const name = entry.path.slice(slash + 1) || entry.path;
	const folder = slash > 0 ? entry.path.slice(0, slash) : '/';
	const details = [folder];
	if (entry.kind === 'file' && entry.size !== null && entry.event !== 'removed') details.push(sizeLabel(entry.size));
	details.push(new Date(entry.indexedAtMs).toLocaleString(locale));
	return { title: `${EVENT_LABELS[entry.event]} · ${name}`, hint: details.join(' · ') };
}
