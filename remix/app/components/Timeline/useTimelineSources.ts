import React from 'react';
import type { HistoryCard } from '../../timeline/browserModel';
import { mergeHistoryCards, timelineSourceCard, type TimelineSource } from '../../timeline/sources';

// Processing page size only: Load older reads further back.
const PAGE = 50;
type Loaded = { cards: HistoryCard[]; next: number | null };

/** Reads each read-only source newest first and merges them into one list of
 * History cards. Nothing is stored; turning the sources off drops the cards. */
export function useTimelineSources(sources: readonly TimelineSource[], enabled: boolean) {
	const [loaded, setLoaded] = React.useState<Record<string, Loaded>>({});
	const current = React.useRef(loaded);
	current.current = loaded;
	const generation = React.useRef(0);
	const busy = React.useRef(false);

	const read = React.useCallback(
		async (older: boolean) => {
			if (older && busy.current) return;
			const run = older ? generation.current : ++generation.current;
			busy.current = true;
			try {
				await Promise.all(
					sources.map(async (source) => {
						const before = older ? current.current[source.id]?.next ?? null : null;
						if (older && before === null) return;
						try {
							const page = await source.read(before, PAGE);
							if (run !== generation.current) return;
							const cards = 'unavailable' in page ? [] : page.entries.map((entry) => timelineSourceCard(source, entry));
							setLoaded((shown) => ({
								...shown,
								[source.id]: {
									cards: older ? [...(shown[source.id]?.cards ?? []), ...cards] : cards,
									next: 'unavailable' in page ? null : page.next
								}
							}));
						} catch {
							// Keep what is shown; the source's own section reports the error.
						}
					})
				);
			} finally {
				if (run === generation.current) busy.current = false;
			}
		},
		[sources]
	);

	React.useEffect(() => {
		if (enabled && sources.length) void read(false);
		else {
			generation.current += 1;
			busy.current = false;
			setLoaded({});
		}
	}, [enabled, sources, read]);

	const cards = React.useMemo(() => Object.values(loaded).reduce<HistoryCard[]>((all, source) => mergeHistoryCards(all, source.cards), []), [loaded]);
	return {
		cards,
		hasOlder: Object.values(loaded).some((source) => source.next !== null),
		older: () => read(true),
		refresh: () => (enabled && sources.length ? read(false) : Promise.resolve())
	};
}
