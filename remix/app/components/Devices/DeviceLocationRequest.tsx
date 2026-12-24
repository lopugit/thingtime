import React from 'react';

import { useAutomationSwitch } from '~/automation/useAutomationSwitches';
import { TransientBlockHost } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { SettingsDocumentHost } from '../Settings/SettingsDocumentHost';
import { requestDeviceLocation, type DeviceLocationObservation, type DeviceLocationPage, type DeviceLocationScope } from './deviceLocation.client';
import { supportsDeviceLocationNative } from './deviceLocationNative.client';
import { deviceLocationRequestBlocks } from './deviceLocationRequestBlocks';

const OLD = 10 * 60_000;
/** Seconds after the request at which the page reads the history again. */
const FOLLOW_UP = [8, 25];
const ANSWERS = {
	sent: 'Asked the phone. Its location shows here in a few seconds.',
	unreachable: 'This phone cannot be reached yet. Open Thingtime on it once and allow notifications.',
	refused: 'Apple did not take the request. Try again in a minute.'
};

const wait = (ms: number, signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		const timer = setTimeout(resolve, ms);
		signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
	});

/** Asks a phone for its location: once when the page opens on an old fix, and on request. */
export function DeviceLocationRequest({
	scope,
	latest,
	reload
}: {
	scope: DeviceLocationScope;
	latest: DeviceLocationObservation | null;
	reload: () => Promise<DeviceLocationPage>;
}) {
	const historyOn = useAutomationSwitch('iphone.location');
	const [status, setStatus] = React.useState('');
	const [busy, setBusy] = React.useState(false);
	const lifetime = React.useRef<AbortController | null>(null);
	const running = React.useRef(false);
	const ask = async () => {
		const signal = lifetime.current?.signal;
		if (running.current || !signal) return;
		running.current = true;
		setBusy(true);
		setStatus('Asking the phone…');
		try {
			const answer = await requestDeviceLocation(scope, signal);
			if (signal.aborted) return;
			setStatus(ANSWERS[answer]);
			if (answer !== 'sent') return;
			const before = latest?.id;
			let waited = 0;
			for (const seconds of FOLLOW_UP) {
				await wait((seconds - waited) * 1000, signal);
				waited = seconds;
				if (signal.aborted) return;
				if ((await reload()).latest?.id !== before) return setStatus('Updated just now.');
			}
			setStatus('No answer yet. The phone may be offline. It uploads by itself when it can.');
		} catch (cause) {
			if (!signal.aborted) setStatus(cause instanceof Error ? cause.message : 'Could not ask the phone. Try again.');
		} finally {
			running.current = false;
			if (!signal.aborted) setBusy(false);
		}
	};
	const askOnOpen = React.useRef(ask);
	askOnOpen.current = ask;
	const observedAt = React.useRef(latest?.observedAt);
	React.useEffect(() => {
		const controller = new AbortController();
		lifetime.current = controller;
		return () => {
			controller.abort();
			running.current = false;
		};
	}, []);
	React.useEffect(() => {
		// The phone's own app takes a fix when it opens, so it does not ask itself.
		if (!historyOn || supportsDeviceLocationNative()) return;
		if (!observedAt.current || Date.now() - Date.parse(observedAt.current) > OLD) void askOnOpen.current();
	}, [historyOn]);

	const request = {
		status: historyOn ? status || 'The phone uploads by itself in the background.' : 'Location history is off in Admin → Automation.',
		disabled: busy || !historyOn
	};
	const scopeKey = JSON.stringify([scope, 'request']);
	return (
		<SettingsDocumentHost documentKey="device-location-request" defaultDocument={deviceLocationRequestBlocks} scopeKey={scopeKey} title="Location request">
			{({ blocks, chrome, editing }) => (
				<TransientBlockHost scopeKey={scopeKey} scope={{ request }} enabled={!editing} actions={{ 'request-location': ask }}>
					<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
				</TransientBlockHost>
			)}
		</SettingsDocumentHost>
	);
}
