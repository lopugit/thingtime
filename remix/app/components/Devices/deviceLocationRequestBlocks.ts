import type { WebpageBlock } from '../Builder/webpageBlocks';
import { QUIET } from '~/theme/quiet';

/** The "ask the phone for its location" row above a phone's location history. */
export const deviceLocationRequestBlocks: WebpageBlock[] = [
	{
		id: 'device-location-request-row',
		type: 'element',
		tag: 'div',
		css: { ...QUIET.row, 'justify-content': 'space-between', 'flex-wrap': 'wrap', gap: '8px' },
		children: [
			{
				id: 'device-location-request-status',
				type: 'element',
				tag: 'span',
				text: '{request.status}',
				props: { role: 'status' },
				css: { ...QUIET.rowHint, flex: '1 1 200px' }
			},
			{
				id: 'device-location-request-button',
				type: 'element',
				tag: 'button',
				text: 'Request location now',
				props: {
					type: 'button',
					disabled: '{request.disabled}',
					'data-tt-action': '$transient',
					'data-tt-action-inputs': { operation: 'request-location' }
				},
				css: QUIET.buttonQuiet
			}
		]
	}
];
