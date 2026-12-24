import React from 'react';
import { Box, Button, Checkbox, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, Spinner } from '@chakra-ui/react';
import { useLocation, useNavigate } from 'react-router';

import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { quietStyle } from '~/theme/quiet';
import { useLopu } from '../Lopu/useLopu';
import { QuietCopy } from '../Quiet';
import { TRANSFER_DIALOG_Z } from '../Things/transferLayers';
import { CopyAppError, OPEN_COPY_APP, activationText, appPartsText, copyApp, parseCopyAppTarget, previewAppCopy, type AppPreview, type CopyAppTarget } from './copyApp';

/** The one "Copy this app" dialog. Every menu opens it with openCopyApp. */
export function CopyAppHost() {
	const user = useCurrentUser();
	const plane = useDataPlane();
	const { pathname } = useLocation();
	const navigate = useNavigate();
	const lopu = useLopu();
	// The dialog belongs to this account on this screen: it closes when either changes.
	const identity = `${user?.id || ''}:${plane || ''}:${pathname}`;
	const [open, setOpen] = React.useState<{ identity: string; target: CopyAppTarget } | null>(null);
	const latest = React.useRef({ identity, user, navigate, lopu });
	latest.current = { identity, user, navigate, lopu };
	React.useEffect(() => {
		const listen = (event: Event) => {
			const target = parseCopyAppTarget((event as CustomEvent).detail);
			if (!target) return;
			const now = latest.current;
			if (now.user?.id) return setOpen({ identity: now.identity, target });
			now.lopu({ title: 'Sign in to copy this app', description: 'Your copy is private and yours to change.', status: 'info' });
			now.navigate('/login');
		};
		window.addEventListener(OPEN_COPY_APP, listen);
		return () => window.removeEventListener(OPEN_COPY_APP, listen);
	}, []);
	if (!user?.id || open?.identity !== identity) return null;
	return <CopyAppDialog key={`${identity}:${open.target.id}`} target={open.target} actorId={user.id} onClose={() => setOpen(null)} />;
}

function CopyAppDialog({ target, actorId, onClose }: { target: CopyAppTarget; actorId: string; onClose: () => void }) {
	const navigate = useNavigate();
	const lopu = useLopu();
	const [preview, setPreview] = React.useState<AppPreview | null>(null);
	const [failure, setFailure] = React.useState<CopyAppError | null>(null);
	const [activation, setActivation] = React.useState(false);
	const [copying, setCopying] = React.useState(false);
	const [attempt, setAttempt] = React.useState(0);
	const abort = React.useRef<AbortController | null>(null);
	const boundary = (controller: AbortController) => ({ actorId, signal: controller.signal, current: () => abort.current === controller });
	const failed = (error: unknown) => setFailure(error instanceof CopyAppError ? error : new CopyAppError('This server cannot copy a whole app yet.'));

	React.useEffect(() => {
		const controller = (abort.current = new AbortController());
		setFailure(null);
		previewAppCopy(target, boundary(controller)).then((next) => next && setPreview(next), failed);
		return () => controller.abort();
		// eslint-disable-next-line react-hooks/exhaustive-deps -- the host remounts this dialog for another target or account
	}, [attempt]);

	React.useEffect(() => () => abort.current?.abort(), []);

	const copy = async () => {
		if (copying || !preview) return;
		const controller = (abort.current = new AbortController());
		setCopying(true);
		setFailure(null);
		try {
			const href = await copyApp(target, activation && preview.activations.length > 0, boundary(controller));
			if (!href) return;
			lopu({ title: 'App copied', description: 'This copy is private and yours to change.', status: 'success' });
			onClose();
			navigate(href);
		} catch (error) {
			failed(error);
			setCopying(false);
		}
	};

	const refused = failure?.refused || [];
	return (
		<Modal isOpen onClose={onClose} size="sm" closeOnEsc={!copying} closeOnOverlayClick={!copying} scrollBehavior="inside">
			<ModalOverlay zIndex={TRANSFER_DIALOG_Z - 1} />
			<ModalContent
				data-testid="copy-app-dialog"
				containerProps={{ zIndex: TRANSFER_DIALOG_Z }}
				width="calc(100% - 32px)"
				marginX={0}
				maxHeight="calc(100dvh - 48px)"
				background="var(--tt-card, #ffffff)"
				color="var(--tt-ink, #16161a)"
				borderRadius="var(--tt-radius-lg, 16px)"
			>
				<ModalHeader fontSize="16px" paddingInline="16px" paddingInlineEnd="48px">Copy this app</ModalHeader>
				<ModalCloseButton isDisabled={copying} />
				<ModalBody display="grid" gap="16px" alignContent="start" minHeight={preview || failure ? undefined : '152px'} paddingInline="16px" paddingBlock="4px" aria-busy={copying || (!preview && !failure)}>
					{!preview && !failure ? (
						<Box role="status" display="flex" alignItems="center" gap="12px">
							<Spinner size="sm" speed="0.8s" color="var(--tt-text, #5a5a66)" label="" />
							<span style={quietStyle('rowHint')}>Reading this app</span>
						</Box>
					) : null}
					{preview ? (
						<>
							<QuietCopy title={preview.name} hint={appPartsText(preview.parts)} />
							<p style={quietStyle('rowHint')}>
								The copy goes in a new private folder and starts empty. Saved data stays in the original.
								{preview.rowsLeft ? ` Its Actions name ${preview.rowsLeft === 1 ? '1 saved Thing that is' : `${preview.rowsLeft} saved Things that are`} not copied; choose your own in the copy.` : ''}
							</p>
							{preview.leftOut ? (
								<p style={quietStyle('rowHint')}>
									{preview.leftOut === 1 ? '1 part that is shared only by link is' : `${preview.leftOut} parts that are shared only by link are`} not included.
								</p>
							) : null}
							{preview.activations.length ? (
								<Checkbox alignItems="start" isChecked={activation} isDisabled={copying} onChange={(event) => setActivation(event.target.checked)} sx={{ '.chakra-checkbox__control': { marginTop: '3px' } }}>
									<QuietCopy title="Keep its automatic runs on" hint={`${preview.activations.map(activationText).join('. ')}.`} />
								</Checkbox>
							) : null}
							<p style={quietStyle('rowHint')}>Its Actions run as you, so copy only apps you trust.</p>
						</>
					) : null}
					{failure ? (
						<Box role="alert" display="grid" gap="8px" minWidth={0}>
							<p style={quietStyle('rowTitle')}>{failure.message}</p>
							{refused.length ? (
								<Box as="ul" margin={0} paddingInlineStart="18px" style={quietStyle('rowHint')}>
									{refused.map((line) => <li key={line}>{line}</li>)}
								</Box>
							) : null}
						</Box>
					) : null}
				</ModalBody>
				<ModalFooter gap="8px" paddingInline="16px">
					<Button variant="ghost" onClick={onClose} isDisabled={copying}>{refused.length ? 'Close' : 'Cancel'}</Button>
					{preview || !failure ? (
						<Button onClick={() => void copy()} isDisabled={!preview} isLoading={copying} loadingText="Copying">Copy app</Button>
					) : refused.length ? null : (
						<Button onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
					)}
				</ModalFooter>
			</ModalContent>
		</Modal>
	);
}
