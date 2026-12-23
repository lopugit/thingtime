import { useEffect, useRef, useState } from 'react';

import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { LIVE_SWITCH } from '~/automation/automationSwitches';
import { useAutomationSwitch } from '~/automation/useAutomationSwitches';
import { openLiveLink, type LiveMessage, type LiveSocket, type LiveTicket } from './liveLink';

const requestTicket = async (): Promise<LiveTicket> => {
	await requireThingtimeCapability('api.live-ticket', '1.0.0');
	const response = await fetch('/api/v1/live/ticket', { method: 'POST', credentials: 'same-origin' });
	const body = await response.json();
	if (response.status === 401 || response.status === 403) return { enabled: false };
	if (!response.ok || body?.ok !== true) throw new Error('The live link is unavailable.');
	return body as LiveTicket;
};

/** Nudges for this account while the page is visible. Returns whether the link is up. */
export const useLiveLink = (ownerId: string | null, onMessage: (message: LiveMessage) => void): boolean => {
	const enabled = useAutomationSwitch(LIVE_SWITCH);
	const [connected, setConnected] = useState(false);
	const listener = useRef(onMessage);
	listener.current = onMessage;
	useEffect(() => {
		if (!enabled || !ownerId) return;
		return openLiveLink(
			{
				ticket: requestTicket,
				connect: (url, protocols) => new WebSocket(url, protocols) as unknown as LiveSocket,
				visible: () => document.visibilityState === 'visible',
				onVisibility: (run) => {
					document.addEventListener('visibilitychange', run);
					return () => document.removeEventListener('visibilitychange', run);
				},
				setTimer: (run, ms) => window.setTimeout(run, ms),
				clearTimer: (timer) => window.clearTimeout(timer)
			},
			{ message: (message) => listener.current(message), connected: setConnected }
		);
	}, [enabled, ownerId]);
	return connected;
};
