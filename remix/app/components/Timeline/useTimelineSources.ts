import React from 'react';
import type { HistoryCard } from '../../timeline/browserModel';
import type { TimelineEvent } from '../../timeline/contract';
import { deviceEventCard, mergeHistoryCards, type DeviceNote, type DeviceThing, type DeviceThingStorage, type TimelineSource } from '../../timeline/sources';

// Processing page size only: Load older reads further back.
const PAGE = 50;
type Loaded = { events: TimelineEvent[]; things: Record<string, DeviceThing>; notes: Record<string, DeviceNote[]>; names: Record<string, string>; saved: Record<string, DeviceThingStorage>; next: number | null };
const EMPTY: Loaded = { events: [], things: {}, notes: {}, names: {}, saved: {}, next: null };

/** Reads each Timeline source newest first and merges them into one list of
 * History cards. `thingId` narrows every source to that device Thing. Nothing
 * is copied to the account; turning the sources off drops the cards. */
export function useTimelineSources(sources: readonly TimelineSource[], enabled: boolean, thingId: string | null = null) {
	const [loaded, setLoaded] = React.useState<Record<string, Loaded>>({});
	const current = React.useRef(loaded);
	current.current = loaded;
	const generation = React.useRef(0);
	const busy = React.useRef(false);
	// A Thing lives in one store, so only that store's source can read it.
	const reading = React.useMemo(() => (thingId ? sources.filter((source) => thingId.startsWith(`${source.store}:`)) : sources), [sources, thingId]);

	const read = React.useCallback(
		async (older: boolean) => {
			if (older && busy.current) return;
			const run = older ? generation.current : ++generation.current;
			busy.current = true;
			try {
				await Promise.all(
					reading.map(async (source) => {
						const before = older ? current.current[source.id]?.next ?? null : null;
						if (older && before === null) return;
						try {
							const page = await source.read(before, PAGE, thingId);
							if (run !== generation.current) return;
							if ('unavailable' in page) return setLoaded((shown) => ({ ...shown, [source.id]: EMPTY }));
							setLoaded((shown) => {
								const kept = older ? shown[source.id] ?? EMPTY : EMPTY;
								return {
									...shown,
									[source.id]: {
										events: [...kept.events, ...page.events],
										things: { ...kept.things, ...Object.fromEntries(page.things.map((thing) => [thing.id, thing])) },
										notes: { ...kept.notes, ...page.notes },
										names: { ...kept.names, ...page.names },
										saved: { ...kept.saved, ...page.saved },
										next: page.next
									}
								};
							});
						} catch {
							// Keep what is shown; the source's own section reports the error.
						}
					})
				);
			} finally {
				if (run === generation.current) busy.current = false;
			}
		},
		[reading, thingId]
	);

	React.useEffect(() => {
		if (enabled && reading.length) void read(false);
		else {
			generation.current += 1;
			busy.current = false;
			setLoaded({});
		}
	}, [enabled, reading, read]);

	/** Re-reads one Thing's notes, names and storage after they change. */
	const reloadThing = React.useCallback(async (source: TimelineSource, id: string) => {
		const page = await source.read(null, PAGE, id);
		if ('unavailable' in page) return;
		const ids = new Set(page.events.map((event) => event.id));
		const without = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([key]) => !ids.has(key)));
		setLoaded((shown) => {
			const kept = shown[source.id];
			if (!kept) return shown;
			const saved = { ...kept.saved };
			delete saved[id];
			return { ...shown, [source.id]: { ...kept, notes: { ...without(kept.notes), ...page.notes }, names: { ...without(kept.names), ...page.names }, saved: { ...saved, ...page.saved } } };
		});
	}, []);

	const cards = React.useMemo(
		() =>
			reading.reduce<HistoryCard[]>((all, source) => {
				const shown = loaded[source.id];
				if (!shown) return all;
				return mergeHistoryCards(all, shown.events.map((event) => deviceEventCard(source, event, shown.things[event.thingId], shown.notes[event.id], shown.names[event.id])));
			}, []),
		[loaded, reading]
	);
	return {
		cards,
		hasOlder: Object.values(loaded).some((source) => source.next !== null),
		older: () => read(true),
		refresh: () => (enabled && reading.length ? read(false) : Promise.resolve()),
		sourceOf: (event: Pick<TimelineEvent, 'store'>) => sources.find((source) => source.store === event.store),
		thing: (id: string) => Object.values(loaded).find((source) => source.things[id])?.things[id],
		storage: (id: string) => Object.values(loaded).find((source) => source.saved[id])?.saved[id],
		reloadThing
	};
}
