import React from 'react';
import { Checkbox, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, Text } from '@chakra-ui/react';

import { useLopu } from '~/components/Lopu/useLopu';
import { DRAWER_MODAL_OVERLAY_Z, DRAWER_MODAL_Z } from '~/components/Nav/Drawer/useDrawer';
import { QuietButton, QuietCopy } from '~/components/Quiet';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { TURNED_OFF_NOTICE_TYPE, type NotificationMuteInput } from '~/schemas/notificationMutes';
import { muteChoices, muteChoicesNote, mutesToSave, type MuteChoiceId } from './noticeMuteCopy';
import { DONT_SHOW_AGAIN, adoptStoredMutes, refreshNotificationMutes, turnOffNotices, turnOnNotices, useNotificationMutes, type DontShowAgainRequest } from './notificationMutes.client';

const REFRESH_AFTER_MS = 60_000;

/**
 * "Don't show again" for the whole app. It keeps the account's list fresh and
 * answers every press: a message from the app turns off at once, and one from a
 * person asks what to turn off. Mounted once, in the app shell.
 */
export function NoticeMuteHost() {
	const user = useCurrentUser();
	const userId = user?.id;
	const lopu = useLopu();
	useNotificationMutes(userId);
	const [asking, setAsking] = React.useState<{ userId: string; request: DontShowAgainRequest } | null>(null);

	React.useEffect(() => {
		if (!userId) return;
		let readAt = 0;
		const refresh = () => {
			if (Date.now() - readAt < REFRESH_AFTER_MS) return;
			readAt = Date.now();
			// The stored copy stays in use; the next focus tries again.
			refreshNotificationMutes(userId).catch(() => (readAt = 0));
		};
		const stored = (event: StorageEvent) => adoptStoredMutes(userId, event.key);
		refresh();
		window.addEventListener('focus', refresh);
		window.addEventListener('storage', stored);
		return () => {
			window.removeEventListener('focus', refresh);
			window.removeEventListener('storage', stored);
		};
	}, [userId]);

	const turnOff = React.useCallback(
		async (input: NotificationMuteInput[], about: string, actorName?: string | null) => {
			if (!userId) return;
			const failed = (title: string, error: unknown) =>
				lopu({ type: TURNED_OFF_NOTICE_TYPE, title, description: error instanceof Error ? error.message : undefined, status: 'error', duration: 6000 });
			try {
				const saved = await turnOffNotices(userId, input, actorName);
				lopu({
					type: TURNED_OFF_NOTICE_TYPE,
					title: 'Turned off',
					description: about,
					action: {
						label: 'Undo',
						onPress: () => void turnOnNotices(userId, saved.map((mute) => mute.id)).catch((error) => failed('Could not turn it back on', error))
					}
				});
			} catch (error) {
				failed('Could not turn it off', error);
			}
		},
		[lopu, userId]
	);

	React.useEffect(() => {
		if (!userId) return;
		const press = (event: Event) => {
			const request = (event as CustomEvent<DontShowAgainRequest>).detail;
			if (request.confirm || muteChoices(request.key, request.label, request.actorName).length) setAsking({ userId, request });
			else void turnOff([{ type: request.key.type, subType: request.key.subType, label: request.label }], request.label);
		};
		window.addEventListener(DONT_SHOW_AGAIN, press);
		return () => window.removeEventListener(DONT_SHOW_AGAIN, press);
	}, [turnOff, userId]);

	if (!asking || asking.userId !== userId) return null;
	return <ChoiceDialog request={asking.request} onClose={() => setAsking(null)} onTurnOff={turnOff} />;
}

const ChoiceDialog = (props: { request: DontShowAgainRequest; onClose: () => void; onTurnOff: (input: NotificationMuteInput[], about: string, actorName?: string | null) => void }) => {
	const { request, onClose } = props;
	const choices = muteChoices(request.key, request.label, request.actorName);
	const [ticked, setTicked] = React.useState<ReadonlySet<MuteChoiceId>>(new Set());
	const first = React.useRef<HTMLInputElement>(null);
	const note = muteChoicesNote(choices, ticked);
	const toggle = (id: MuteChoiceId) =>
		setTicked((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	// A message from the app has nothing to choose: the dialog only asks.
	const simple = !choices.length;
	const confirm = () => {
		const input = simple ? [{ type: request.key.type, subType: request.key.subType, label: request.label }] : mutesToSave(choices, ticked);
		const about = simple ? [request.label] : choices.filter((choice) => input.includes(choice.mute)).map((choice) => choice.label);
		onClose();
		props.onTurnOff(input, about.join(', '), request.actorName);
	};
	return (
		<Modal isOpen onClose={onClose} size="md" initialFocusRef={first} scrollBehavior="inside" isCentered>
			<ModalOverlay zIndex={DRAWER_MODAL_OVERLAY_Z} />
			<ModalContent data-testid="notice-mute-dialog" containerProps={{ zIndex: DRAWER_MODAL_Z }} background="var(--tt-card, #fff)" color="var(--tt-ink, #101012)" borderRadius="var(--tt-radius-md, 12px)" marginX={3}>
				<ModalHeader paddingX={4} paddingBottom={1} paddingRight={12} fontSize="md">
					{simple ? 'Stop showing this?' : 'What should stop showing?'}
				</ModalHeader>
				<ModalCloseButton />
				<ModalBody paddingX={4} paddingY={0}>
					<Text fontSize="sm" color="var(--tt-text, #5a5a66)" overflowWrap="anywhere">
						{request.label}
					</Text>
					<fieldset hidden={simple} style={{ border: 0, margin: '8px 0 0', padding: 0, minWidth: 0 }}>
						<legend style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
							Choose what to turn off
						</legend>
						{choices.map((choice, index) => (
							<Checkbox
								key={choice.id}
								ref={index === 0 ? first : undefined}
								isChecked={ticked.has(choice.id)}
								onChange={() => toggle(choice.id)}
								display="flex"
								alignItems="flex-start"
								minHeight="48px"
								paddingY={2.5}
								borderTop={index ? '1px solid var(--tt-border-light, #f0f0f2)' : undefined}
								sx={{ '& > .chakra-checkbox__control': { marginTop: '3px' } }}
							>
								<QuietCopy title={choice.label} hint={choice.hint} />
							</Checkbox>
						))}
					</fieldset>
					<Text aria-live="polite" hidden={simple} fontSize="xs" color="var(--tt-text, #5a5a66)" minHeight="18px" marginTop={1}>
						{note}
					</Text>
					<Text fontSize="xs" color="var(--tt-text, #5a5a66)" marginTop={2}>
						Everything stays in your notification history. Emails do not change.
					</Text>
				</ModalBody>
				<ModalFooter paddingX={4} paddingY={4} columnGap={2}>
					<QuietButton weight="buttonPlain" onClick={onClose}>
						Cancel
					</QuietButton>
					<QuietButton weight="buttonPrimary" disabled={!simple && !ticked.size} onClick={confirm}>
						Turn off
					</QuietButton>
				</ModalFooter>
			</ModalContent>
		</Modal>
	);
};
