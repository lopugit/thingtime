import React from 'react';
import { Button, Flex, Heading, Modal, ModalBody, ModalCloseButton, ModalContent, ModalHeader, ModalOverlay } from '@chakra-ui/react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { DRAWER_MODAL_Z, useDrawer } from './useDrawer';
import { CurrentPageBuilderToggle } from '../../Builder/CurrentPageBuilder';
import { SettingsContent } from '~/components/Settings/SettingsContent';
import { resolveSettingsTab, settingsTabHref, type SettingsTab } from '~/components/Settings/settingsTabs';

// Presentation only: all settings and tab definitions live in SettingsContent.
export const UserSettingsModal = () => {
	const { accountModalOpen, setAccountModalOpen } = useDrawer();
	const location = useLocation();
	const navigate = useNavigate();
	const [params, setParams] = useSearchParams();
	const requested = params.get('settings');
	const previous = React.useRef(requested);
	const tab = resolveSettingsTab(requested);
	const bodyRef = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		if (bodyRef.current) bodyRef.current.scrollTop = 0;
	}, [tab]);
	React.useEffect(() => {
		if (requested !== null) setAccountModalOpen(true);
		else if (previous.current !== null) setAccountModalOpen(false);
		previous.current = requested;
	}, [requested, setAccountModalOpen]);
	const close = () => {
		setAccountModalOpen(false);
		if (requested !== null) {
			const next = new URLSearchParams(params);
			next.delete('settings');
			setParams(next, { replace: true, preventScrollReset: true });
		}
	};
	const selectTab = (next: SettingsTab) => {
		// Admin is the platform account's settings, a page of its own.
		if (next === 'admin') {
			close();
			navigate(settingsTabHref(next));
			return;
		}
		const query = new URLSearchParams(params);
		query.set('settings', next);
		setParams(query, { preventScrollReset: true });
	};
	// An older ?settings=admin link opens the platform account's settings page.
	React.useEffect(() => {
		if (requested !== null && tab === 'admin') navigate(settingsTabHref(tab), { replace: true });
	}, [requested, tab, navigate]);
	// Closing on a real page navigation also covers links rendered by child panels.
	const previousPath = React.useRef(location.pathname);
	React.useEffect(() => {
		if (previousPath.current !== location.pathname) setAccountModalOpen(false);
		previousPath.current = location.pathname;
	}, [location.pathname, setAccountModalOpen]);
	return (
		<Modal isOpen={accountModalOpen} onClose={close} size="4xl" scrollBehavior="inside" returnFocusOnClose>
			<ModalOverlay zIndex={DRAWER_MODAL_Z} />
			<ModalContent
				containerProps={{ zIndex: DRAWER_MODAL_Z + 1, alignItems: { base: 'flex-end', md: 'center' } }}
				mx={[0, 6]}
				my={[0, '5vh']}
				borderRadius={['16px 16px 0 0', '16px']}
				// The modal is a settings workspace, not a dialog: it keeps a fixed 90%
				// viewport height on every tab so switching tabs never resizes it. Above
				// mobile it is also 90% wide and centred; phones get a 90%-tall bottom
				// sheet. dvh (where supported) tracks the visible viewport, so the sheet
				// never sits under a mobile browser toolbar.
				w={{ md: '90vw' }}
				maxW={{ md: '90vw' }}
				h="90vh"
				maxH="90vh"
				sx={{ '@supports (height: 100dvh)': { height: '90dvh', maxHeight: '90dvh' } }}
				minH={0}
				minW={0}
				boxSizing="border-box"
				background="var(--tt-surface, #fafafb)"
			>
				<ModalHeader pr={12}>
					<Flex align="center" gap={3} wrap="wrap">
						<Heading size="md">Settings</Heading>
						<CurrentPageBuilderToggle />
						<Button
							size="xs"
							variant="link"
							onClick={() => {
								close();
								navigate(settingsTabHref(tab));
							}}
						>
							Open settings page
						</Button>
					</Flex>
				</ModalHeader>
				<ModalCloseButton aria-label="Close settings" />
				<ModalBody minH={0} overflowY="auto" boxSizing="border-box" ref={bodyRef} px={[3, 6]} pb={6} overflowX="hidden">
					<SettingsContent tab={tab} onTabChange={selectTab} onNavigate={close} />
				</ModalBody>
			</ModalContent>
		</Modal>
	);
};
