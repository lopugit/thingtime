import React from 'react';
import { getElectronBridge } from '~/utils/electronBridge';
import type { TimelineEvent } from '../../timeline/contract';
import type { DeviceThing, DeviceThingStorage, TimelineSource, TimelineSourceManifest, TimelineSourcePage } from '../../timeline/sources';
import { macFileHistoryUnavailable } from './macFileHistoryText';

const VERSION = '1.0.0' as const;
const NONE: readonly TimelineSource[] = [];
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const manifest = (value: unknown): value is TimelineSourceManifest =>
	object(value) &&
	typeof value.id === 'string' &&
	typeof value.label === 'string' &&
	typeof value.version === 'string' &&
	typeof value.store === 'string' &&
	value.store.startsWith('device:') &&
	Array.isArray(value.types);
const eventOf = (store: string) => (value: unknown): value is TimelineEvent => object(value) && value.store === store && typeof value.id === 'string' && typeof value.thingId === 'string';

/** The sources this device's app publishes, discovered once per mount. No
 * per-source code: History shows whatever the bridge lists. */
export function useDesktopTimelineSources(): readonly TimelineSource[] {
	const [sources, setSources] = React.useState<readonly TimelineSource[]>(NONE);
	React.useEffect(() => {
		const bridge = getElectronBridge();
		const request = bridge?.timelineSourcesVersion === VERSION ? bridge.timelineSourcesRequest : undefined;
		if (!request) return;
		let alive = true;
		void request({ version: VERSION, action: 'list' })
			.then((reply) => {
				if (!alive || !Array.isArray(reply.sources)) return;
				setSources(reply.sources.filter(manifest).map((found) => desktopSource(found, request)));
			})
			.catch(() => {});
		return () => {
			alive = false;
		};
	}, []);
	return sources;
}

function desktopSource(found: TimelineSourceManifest, request: NonNullable<ReturnType<typeof getElectronBridge>>['timelineSourcesRequest'] & {}): TimelineSource {
	const send = (action: string, fields: Record<string, unknown>) => request({ version: VERSION, action, source: found.id, ...fields });
	return {
		...found,
		read: async (before, limit, thingId = null): Promise<TimelineSourcePage> => {
			const reply = await send('read', { limit, ...(before ? { before } : {}), ...(thingId ? { thingId } : {}) });
			if (reply.available !== true) return { unavailable: (typeof reply.reason === 'string' && macFileHistoryUnavailable(reply.reason as never)) || 'This history is unavailable.' };
			return {
				events: Array.isArray(reply.events) ? reply.events.filter(eventOf(found.store)) : [],
				things: Array.isArray(reply.things) ? (reply.things as DeviceThing[]) : [],
				notes: object(reply.notes) ? (reply.notes as never) : {},
				names: object(reply.names) ? (reply.names as never) : {},
				saved: object(reply.saved) ? (reply.saved as Record<string, DeviceThingStorage>) : {},
				next: typeof reply.next === 'number' ? reply.next : null
			};
		},
		reveal: async (thingId) => void (await send('reveal', { thingId })),
		openInApp: async (thingId) => void (await send('open-commander', { thingId })),
		note: async (thingId, eventId, text) => void (await send('note', { thingId, eventId, text })),
		removeNote: async (thingId, eventId, noteId) => void (await send('remove-note', { thingId, eventId, noteId })),
		name: async (thingId, eventId, name) => void (await send('name', { thingId, eventId, name })),
		...(found.saves === true
			? {
					save: async (thingId: string, ownerId: string) => {
						const reply = await send('save', { thingId, ownerId });
						const saved = object(reply.saved) ? (reply.saved as DeviceThingStorage) : null;
						if (reply.ok !== true) throw new Error(saved?.error || 'Could not save to your account. Try again.');
						return saved;
					},
					keep: async (thingId: string) => void (await send('keep', { thingId }))
				}
			: {})
	};
}
