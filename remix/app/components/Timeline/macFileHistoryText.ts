import { sizeLabel } from '../../timeline/sources';
import type { DesktopFileHistoryEntry, DesktopFileHistoryPage } from '~/utils/electronBridge';

const EVENT_LABELS: Record<DesktopFileHistoryEntry['event'], string> = { added: 'Added', changed: 'Changed', removed: 'Removed' };

const UNAVAILABLE: Record<Extract<DesktopFileHistoryPage, { available: false }>['reason'], string> = {
	'commander-missing': 'Install Commander on this Mac to see when your files were added, changed or removed.',
	'not-indexed': 'Commander has not indexed this Mac yet. Open Commander and its first scan will start this history.',
	'commander-outdated': 'Update Commander to see file history here.'
};

export const macFileHistoryUnavailable = (reason: keyof typeof UNAVAILABLE) => UNAVAILABLE[reason];


const placeOf = (path: string) => {
	const slash = path.lastIndexOf('/');
	return { name: path.slice(slash + 1) || path, folder: slash > 0 ? path.slice(0, slash) : '/' };
};

/** Display text for one history row: what happened to which file, where it lives and when Commander saw it. */
export function macFileHistoryRow(entry: DesktopFileHistoryEntry, locale?: string) {
	const { name, folder } = placeOf(entry.path);
	const details = [folder];
	if (entry.kind === 'file' && entry.size !== null && entry.event !== 'removed') details.push(sizeLabel(entry.size));
	details.push(new Date(entry.indexedAtMs).toLocaleString(locale));
	return { title: `${EVENT_LABELS[entry.event]} · ${name}`, hint: details.join(' · ') };
}
