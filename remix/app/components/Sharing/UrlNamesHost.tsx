import React from 'react';
import { Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay } from '@chakra-ui/react';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { TRANSFER_DIALOG_Z } from '../Things/transferLayers';
import { UrlNameControl } from './UrlNameControl';
import { OPEN_URL_NAMES, type UrlNamesTarget } from './urlNames.client';

/** The one "URL name" dialog. Every menu opens it with openUrlNames. It stays
 * open while the address behind it changes to the new name. */
export function UrlNamesHost() {
	const user = useCurrentUser();
	const plane = useDataPlane();
	const input = React.useRef<HTMLInputElement>(null);
	const identity = `${user?.id || ''}:${plane || ''}`;
	const [open, setOpen] = React.useState<{ identity: string; thing: UrlNamesTarget } | null>(null);
	React.useEffect(() => {
		const listen = (event: Event) => {
			const thing = (event as CustomEvent<UrlNamesTarget>).detail;
			if (typeof thing?.id === 'string' && Array.isArray(thing.thingtime)) setOpen({ identity, thing });
		};
		window.addEventListener(OPEN_URL_NAMES, listen);
		return () => window.removeEventListener(OPEN_URL_NAMES, listen);
	}, [identity]);
	if (!user?.id || open?.identity !== identity) return null;
	return (
		<Modal isOpen onClose={() => setOpen(null)} size="md" initialFocusRef={input} scrollBehavior="inside">
			<ModalOverlay zIndex={TRANSFER_DIALOG_Z - 1} />
			<ModalContent
				data-testid="url-names-dialog"
				containerProps={{ zIndex: TRANSFER_DIALOG_Z }}
				width="calc(100% - 32px)"
				marginX={0}
				maxHeight="calc(100dvh - 48px)"
				background="var(--tt-card, #ffffff)"
				color="var(--tt-ink, #16161a)"
				borderRadius="var(--tt-radius-lg, 16px)"
			>
				<ModalHeader fontSize="16px" paddingInline="16px" paddingInlineEnd="48px">Address</ModalHeader>
				<ModalCloseButton />
				<ModalBody paddingInline="16px" paddingTop="4px" paddingBottom="16px">
					<UrlNameControl key={`${identity}:${open.thing.id}`} thing={open.thing} username={user.username} inputRef={input} primary />
				</ModalBody>
			</ModalContent>
		</Modal>
	);
}
