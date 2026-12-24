import { LopuMessageQueue } from './LopuMessageQueue';
import { composerDraftReducer, EMPTY_COMPOSER_DRAFT, type ComposerTranscript } from './composerDictation';
import { LopuPageAttachments } from './LopuPageAttachments';
import { useLopuCurrentPage } from './useLopuPages';
import { useLopuContextProvider } from './useLopuChat';
import { lopuPageReferences, type LopuPageReference } from '~/utils/lopuPageContext';
import { useLopuVisualViewport } from './useLopuVisualViewport';
import { canContinueLopuReply } from './lopuRecovery';
import React from 'react';
import { Button, Box, Flex, Menu, MenuButton, MenuDivider, MenuItem, MenuList, Text } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router';
import { ChevronDown, Maximize2 } from 'lucide-react';

import type { ChatMessage } from '~/components/Messenger/messengerTypes';
import { useIsMobileViewport } from '../Nav/Drawer/useDrawer';
import type { ComponentsByRef } from '../Builder/WebpageBlocksRenderer';
import { LOPU_CREDITS_SETTINGS_PATH, LopuBalanceChip } from './LopuBalanceChip';
import { LopuComposer } from './LopuComposer';
import { LopuAttachments, EMPTY_LOPU_ATTACHMENTS, type LopuSelectedThing } from './LopuAttachments';
import { PostAttachments } from '~/components/Attachments/PostAttachments';
import type { AttachmentComposerHandle } from '~/components/Attachments/AttachmentComposer';
import { LopuLivePreview } from './LopuLivePreview';
import { LOPU_ADMIN_ACCOUNTS_PATH, LopuActionLink, LopuLockedState } from './LopuLockedState';
import { LopuMarkdown, StreamingCaret } from './LopuMarkdown';
import { LopuToolCallRow, LopuToolCard } from './LopuToolCard';
import { LopuNetworkInspectorButton } from './LopuNetworkInspector';
import { LOPU_UI, lopuChipSx, lopuEyebrowSx, lopuFocusRingSx, lopuRainbowRing, lopuReducedMotionSx } from './lopuTheme';
import {
	LIVE_PREVIEW_TOOLS,
	decorateLopuTimeline,
	describeLopuStatusLine,
	describeLopuTurnMeta,
	formatLopuElapsed,
	isLopuTurnAccepted,
	lopuMessageMeta,
	lopuThinkingPreview,
	type LopuTimelineRow,
	type LopuTurnGate,
	type LopuTurnState
} from './lopuTurnCore';
import type { LopuAccount } from './useLopuAccount';
import { useLopuChat, type LopuContextProvider } from './useLopuChat';
import type { LopuTurnAccepted, SendLopuResult } from './lopuChatStore';
import { ComposerDraftAdmission, sharedMessageRequestId, type ComposerInitialDraft } from '~/components/Messenger/composerInitialDraft';
import type { MessageSubmission } from '~/components/Messenger/Composer';
import { useCurrentUser } from '~/hooks/useCurrentUser';

// The Lopu chat surface (design note §3.2, restyled per the design brief)
// shared by the /lopu page, the floating window (compact) and the Messenger
// pane (no header): a centred 760px conversation column — viewer bubbles
// right on ink, Lopu bubbles left with the 🦄 on its rainbow ring, grouped
// by author, time separators, the streaming caret on the rainbow, tool
// activity as compact rows, live previews in a clipped frame — the empty
// state with four suggestion chips, and the composer pinned below. All
// state lives in the shared store (useLopuChat) so every surface shows the
// same conversation.

export const LOPU_SUGGESTIONS = ['Build me a landing page hero', 'Make a pricing table component', 'Create an action that saves a note', 'What can you do?'];

const AVATAR = 28;
const AVATAR_COMPACT = 24;

// The unicorn on a rainbow ring — Lopu's avatar (a card disc inside a 2px ring).
export const LopuAvatar = ({ size = AVATAR, ring = 2 }: { size?: number; ring?: number }) => (
	<Box className="lopuAvatar" sx={{ ...lopuRainbowRing(size, ring), backgroundSize: 'calc(100px + 200%)', animation: LOPU_UI.rainbowAnim, ...lopuReducedMotionSx }} aria-hidden="true">
		<Flex align="center" justify="center" width="100%" height="100%" borderRadius="999px" bg={LOPU_UI.card} fontSize={`${Math.round(size * 0.5)}px`} lineHeight={1}>
			🦄
		</Flex>
	</Box>
);

// ——— header ————————————————————————————————————————————————————————————————

export const LopuChatHeader = ({ status, after, compact = false }: { status: string; after?: React.ReactNode; compact?: boolean }) => (
	<Flex className="lopuChatHeader" align="center" gap={3} px={compact ? 3 : 0} py={compact ? 2 : 3} flexShrink={0} minW={0}>
		<LopuAvatar size={compact ? 32 : 40} />
		<Box minW={0} flex={1}>
			<Text as="span" display="block" sx={lopuEyebrowSx}>
				Thingtime · your AI
			</Text>
			<Text as="h1" fontSize={compact ? '16px' : '20px'} fontWeight={700} letterSpacing="-0.01em" lineHeight="1.2" color={LOPU_UI.ink} m={0}>
				Lopu
			</Text>
			<Text fontSize={LOPU_UI.fontSmall} color={LOPU_UI.muted} isTruncated aria-live="polite">
				{status}
			</Text>
		</Box>
		{after}
	</Flex>
);

// ——— rows ——————————————————————————————————————————————————————————————————

const Separator = ({ label, compact }: { label: string; compact: boolean }) => (
	<Flex className="lopuSeparator" role="separator" aria-label={label} justify="center" pt={compact ? 2 : 3} pb={compact ? 1 : 1.5}>
		<Text as="span" fontSize="11px" fontWeight={500} color={LOPU_UI.faint} letterSpacing="0.02em">
			{label}
		</Text>
	</Flex>
);

// Lopu's bubble row (exported so voice mode's local rows are the same bubbles)
export const LopuAssistantRow = ({
	children,
	first,
	last,
	meta,
	compact,
	live,
	busy,
	accessory,
	note
}: {
	children: React.ReactNode;
	first: boolean;
	last: boolean;
	meta?: string | null;
	compact: boolean;
	live?: boolean;
	busy?: boolean;
	// drawn on the meta line (the network inspector's ⓘ); may render nothing
	accessory?: React.ReactNode;
	// a line of its own below the meta line
	note?: React.ReactNode;
}) => {
	const avatar = compact ? AVATAR_COMPACT : AVATAR;
	return (
		<Flex className="lopuRow" data-role="assistant" data-first={first ? 'true' : 'false'} align="flex-start" gap={compact ? 2 : 2.5} maxW="100%" minW={0}>
			<Box width={`${avatar}px`} flexShrink={0} pt="4px">
				{first ? <LopuAvatar size={avatar} /> : null}
			</Box>
			<Box minW={0} flex={1} maxW="min(100%, 640px)">
				<Box
					className="lopuBubble"
					bg={LOPU_UI.lopuBubble.background}
					borderRadius={LOPU_UI.lopuBubble.borderRadius}
					borderTopLeftRadius={first ? '4px' : '18px'}
					px={compact ? 3 : 3.5}
					py={compact ? 2 : 2.5}
					minW={0}
					overflow="hidden"
					aria-live={live ? 'polite' : undefined}
					aria-atomic={live ? false : undefined}
					aria-busy={busy || undefined}
				>
					<Box display="flex" flexDirection="column" rowGap={compact ? 1.5 : 2} minW={0}>
						{children}
					</Box>
				</Box>
				{last && meta ? (
					<Flex align="center" gap={1.5} mt={1} pl={1} minW={0}>
						<Text fontSize="11px" color={LOPU_UI.faint} isTruncated minW={0}>
							{meta}
						</Text>
						{accessory}
					</Flex>
				) : accessory ? (
					// collapses when the accessory renders nothing
					<Flex align="center" mt={1} pl={1} minW={0} sx={{ '&:empty': { display: 'none' } }}>
						{accessory}
					</Flex>
				) : null}
				{note}
			</Box>
		</Flex>
	);
};

// The viewer's bubble row (exported for the same reason)
export const LopuUserRow = ({ text, compact }: { text: string; compact: boolean }) => (
	<Flex className="lopuRow" data-role="user" justify="flex-end" maxW="100%" minW={0}>
		<Box
			className="lopuBubble"
			bg={LOPU_UI.userBubble.background}
			color={LOPU_UI.userBubble.color}
			borderRadius={LOPU_UI.userBubble.borderRadius}
			px={compact ? 3 : 3.5}
			py={compact ? 2 : 2.5}
			maxW="min(85%, 560px)"
			minW={0}
			fontSize={compact ? LOPU_UI.fontCompact : LOPU_UI.fontBody}
			lineHeight="1.5"
			whiteSpace="pre-wrap"
			overflowWrap="anywhere"
		>
			{text}
		</Box>
	</Flex>
);

// Ticks once a second while mounted, so a long think shows it is alive.
const useLopuElapsed = (startedAt: number): number => {
	const [now, setNow] = React.useState(() => Date.now());
	React.useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return now - startedAt;
};

// "Thinking…" before Lopu has written anything: how long it has been working,
// the reply's ⓘ (what has been sent and what has come back so far) and the
// newest tail of its streamed reasoning, so a long think never looks frozen.
// Until the server has saved the message (reply 1.27.0 `accepted`) it reads
// "Sending…": a slow admission is not the model thinking.
const Thinking = ({ compact, requestId, thinking, startedAt, accepted }: { compact: boolean; requestId: string; thinking: string; startedAt: number; accepted: boolean }) => {
	const elapsed = formatLopuElapsed(useLopuElapsed(startedAt));
	const preview = lopuThinkingPreview(thinking);
	return (
		<Box className="lopuThinking" minW={0}>
			<Flex align="center" gap={1.5} minW={0}>
				<Text fontSize={compact ? LOPU_UI.fontCompact : LOPU_UI.fontBody} color={LOPU_UI.muted}>
					{accepted ? 'Thinking' : 'Sending'}
					<Box as="span" sx={{ animation: 'tt-blink 1s steps(1) infinite', ...lopuReducedMotionSx }} aria-hidden="true">
						…
					</Box>
					{elapsed ? (
						<Box as="span" ml={2} fontSize={LOPU_UI.fontSmall} color={LOPU_UI.faint} sx={{ fontVariantNumeric: 'tabular-nums' }} aria-hidden="true">
							{elapsed}
						</Box>
					) : null}
				</Text>
				<LopuNetworkInspectorButton requestId={requestId} compact={compact} />
			</Flex>
			{preview ? (
				// Bottom-anchored window: the newest words stay visible and older
				// ones scroll out of the top (a line clamp would hide the newest).
				<Box
					className="lopuThinkingPreview"
					mt={1}
					maxH={`calc(${compact ? 2 : 3} * 1.45em)`}
					overflow="hidden"
					display="flex"
					flexDirection="column"
					justifyContent="flex-end"
					fontSize={LOPU_UI.fontSmall}
					lineHeight="1.45"
				>
					<Text as="span" display="block" color={LOPU_UI.faint} fontStyle="italic" overflowWrap="anywhere">
						{preview}
					</Text>
				</Box>
			) : null}
		</Box>
	);
};

const ErrorLine = ({ message }: { message: string }) => (
	<Text role="alert" fontSize={LOPU_UI.fontSmall} color={LOPU_UI.danger} lineHeight="1.5" overflowWrap="anywhere">
		{message}
	</Text>
);

// The access gate answered instead of Lopu (403 unverified / 402 no
// credits — verified-credits design note §4): the friendly copy in Lopu's
// own bubble plus the action that fixes it — request / buy credits and try
// the same message again, or (for an admin) the accounts panel.
const GateBubble = ({
	gate,
	account,
	admin,
	compact,
	onRetry
}: {
	gate: LopuTurnGate;
	account: LopuAccount | null;
	admin: boolean;
	compact: boolean;
	onRetry?: () => void;
}) => {
	const noCredits = gate.code === 'LOPU_NO_CREDITS';
	const unverified = gate.code === 'LOPU_UNVERIFIED';
	const guest = gate.code === 'LOPU_GUEST';
	return (
		<Box className="lopuGateBubble" data-gate={gate.code} role="status" minW={0}>
			<Text fontSize={compact ? LOPU_UI.fontCompact : LOPU_UI.fontBody} lineHeight="1.5" color={LOPU_UI.ink} overflowWrap="anywhere">
				{gate.message}
			</Text>
			<Flex gap={2} wrap="wrap" mt={2}>
				{noCredits ? (
					<>
						<LopuActionLink to={LOPU_CREDITS_SETTINGS_PATH} primary={!account?.topupUrl} compact={compact}>
							{account?.pendingRequest ? 'Credits & usage' : 'Request credits'}
						</LopuActionLink>
						{account?.topupUrl ? (
							<LopuActionLink to={account.topupUrl} external primary compact={compact}>
								Buy credits ↗
							</LopuActionLink>
						) : null}
						{onRetry ? (
							<LopuActionLink onClick={onRetry} compact={compact}>
								Try again
							</LopuActionLink>
						) : null}
					</>
				) : null}
				{guest ? (
					<>
						<LopuActionLink to="/register" primary compact={compact}>
							Create an account
						</LopuActionLink>
						<LopuActionLink to="/login" compact={compact}>
							Sign in
						</LopuActionLink>
					</>
				) : null}
				{unverified ? (
					<>
						{admin ? (
							<LopuActionLink to={LOPU_ADMIN_ACCOUNTS_PATH} primary compact={compact}>
								Admin → Lopu accounts
							</LopuActionLink>
						) : null}
						<LopuActionLink to={LOPU_CREDITS_SETTINGS_PATH} compact={compact}>
							Credits &amp; usage
						</LopuActionLink>
					</>
				) : null}
			</Flex>
		</Box>
	);
};

const componentsFromTurn = (turn: LopuTurnState): ComponentsByRef => {
	const out: ComponentsByRef = {};
	for (const record of turn.things) {
		const thing = record.thing;
		const isComponent = record.kind === 'component' || (Array.isArray(thing.thingtime) && thing.thingtime.includes('component'));
		if (!isComponent || !thing.crystal) continue;
		const entry = { id: thing.id, crystal: thing.crystal };
		out[thing.id] = entry;
		const key = thing.crystal.componentKey;
		if (typeof key === 'string' && key) out[key] = entry;
	}
	return out;
};

// exported for the synthetic network-inspector browser check (scripts/lopu-network-inspector-browser.mjs)
export const TurnBubble = ({
	turn,
	first,
	last,
	compact,
	canUndo,
	onUndo,
	onConfirm,
	onDecline,
	confirmBusy,
	account,
	admin,
	onRetry,
 onContinue,
 showContinue
}: {
	turn: LopuTurnState;
	first: boolean;
	last: boolean;
	compact: boolean;
	canUndo: (toolId: string) => boolean;
	onUndo: (toolId: string) => void;
	onConfirm: (requestId: string, toolId: string) => void;
	onDecline: (requestId: string, toolId: string) => void;
	// another reply is in flight — a Confirm card waits its turn
	confirmBusy: boolean;
	// the viewer's account (a gate bubble offers its top-up action)
	account: LopuAccount | null;
	admin: boolean;
	onRetry: (text: string) => void;
 onContinue: () => void;
 showContinue: boolean;
}) => {
	const streaming = turn.status === 'streaming';
	const componentsByRef = React.useMemo(() => componentsFromTurn(turn), [turn]);
	const segments = turn.segments;
	const lastSegment = segments[segments.length - 1];
	const thinking = segments.length === 0 && streaming;
	const waitingAfterTool = streaming && !!lastSegment && lastSegment.kind === 'tool' && turn.tools.every((tool) => tool.status === 'ok' || tool.status === 'error' || tool.status === 'confirm');
	const inspector = <LopuNetworkInspectorButton requestId={turn.requestId} compact={compact} />;
	if (turn.gate) {
		return (
			<LopuAssistantRow first={first} last={last} compact={compact} accessory={inspector}>
				<GateBubble gate={turn.gate} account={account} admin={admin} compact={compact} onRetry={turn.gate.code === 'LOPU_NO_CREDITS' && !confirmBusy ? () => onRetry(turn.userText) : undefined} />
			</LopuAssistantRow>
		);
	}
	return (
		<LopuAssistantRow
			first={first}
			last={last}
			meta={describeLopuTurnMeta(turn.meta, { billing: turn.billing, costMicros: turn.costMicros })}
			compact={compact}
			live
			busy={streaming}
			accessory={thinking ? null : inspector}
		>
			{thinking ? <Thinking compact={compact} requestId={turn.requestId} thinking={turn.thinking} startedAt={turn.startedAt} accepted={isLopuTurnAccepted(turn)} /> : null}
			{segments.map((segment, index) => {
				if (segment.kind === 'text') {
					return <LopuMarkdown key={index} text={segment.text} caret={streaming && index === segments.length - 1} compact={compact} />;
				}
				const activity = turn.tools.find((tool) => tool.id === segment.id);
				if (!activity) return null;
				return (
					<Box key={activity.id} minW={0} display="flex" flexDirection="column" rowGap={2}>
						<LopuToolCard
							activity={activity}
							canUndo={activity.name === 'patch_page' && canUndo(activity.id)}
							onUndo={onUndo}
							compact={compact}
							onConfirm={() => onConfirm(turn.requestId, activity.id)}
							onDecline={() => onDecline(turn.requestId, activity.id)}
							confirmDisabled={confirmBusy}
						/>
						{LIVE_PREVIEW_TOOLS.has(activity.name) ? <LopuLivePreview activity={activity} componentsByRef={componentsByRef} compact={compact} /> : null}
					</Box>
				);
			})}
			{waitingAfterTool ? (
				<Text fontSize={compact ? LOPU_UI.fontCompact : LOPU_UI.fontBody} color={LOPU_UI.muted}>
					<StreamingCaret />
				</Text>
			) : null}
			{turn.status === 'aborted' ? (
				<Text fontSize="11px" color={LOPU_UI.faint}>
					Stopped
				</Text>
			) : null}
			{turn.error && !confirmBusy ? <ErrorLine message={turn.error.message} /> : null}
            {showContinue && canContinueLopuReply(turn.status, turn.stopReason) ? <Button size="sm" variant="outline" mt={3} isDisabled={confirmBusy} onClick={onContinue}>Retry / Continue</Button> : null}
		</LopuAssistantRow>
	);
};

// A message that an app or an access token wrote says so, once per run of
// bubbles: a turn of the owner does not read it.
const WrittenWith = ({ kind, align }: { kind: ChatMessage['writtenWith']; align?: 'right' }) =>
	kind ? (
		<Text fontSize="11px" color={LOPU_UI.faint} textAlign={align} mt={1} px={1}>
			Written by an {kind === 'app' ? 'app' : 'access token'} · Lopu ignores it when you chat
		</Text>
	) : null;

// Persisted rows never change while a reply streams, so they are memoised:
// each network chunk re-renders the live turn bubble, not the whole history.
const MessageBubble = React.memo(function MessageBubble({
	message,
	role,
	first,
	last,
	compact,
	modelLabels,
    onContinue,
    busy,
 showContinue
}: {
	message: ChatMessage;
	role: 'user' | 'assistant';
	first: boolean;
	last: boolean;
	compact: boolean;
	// catalog id → label, so a persisted row reads "via GPT-5.6 Sol" like a live turn
	modelLabels: Record<string, string>;
    onContinue: () => void;
    busy: boolean;
 showContinue: boolean;
}) {
	const meta = React.useMemo(() => lopuMessageMeta(message), [message]);
	if (message.deleted) return null;
	if (role === 'user') return <Box minW={0}><LopuUserRow text={message.text} compact={compact} /><PostAttachments attachments={message.attachments} compact={compact} />{message.recording?.changed ? <Text fontSize="xs" mt={2} textAlign="right" color="var(--tt-text)">The transcript of this recording changed after it was sent. Lopu does not use the changed text here. <RouterLink to={`/thing/${encodeURIComponent(message.recording.thingId)}`} style={{ textDecoration: 'underline' }}>Open the recording</RouterLink> to check it.</Text> : null}{last ? <WrittenWith kind={message.writtenWith} align="right" /> : null}</Box>;
	const metaLine =
		meta?.deviceTranscript ? 'Unverified device transcript' : meta && meta.provider
			? describeLopuTurnMeta(
					{
						provider: meta.provider,
						label: meta.model ? (modelLabels[meta.model] ?? null) : null,
						model: meta.model,
						effort: meta.effort,
						speed: meta.speed,
						providerLabel: meta.providerLabel
					},
					// a persisted row remembers what it cost (turn meta billing/cost)
					{ billing: meta.billing, costMicros: meta.costMicros }
				)
			: null;
	return (
		<LopuAssistantRow first={first} last={last} meta={metaLine} compact={compact} note={last ? <WrittenWith kind={message.writtenWith} /> : null} accessory={meta?.requestId ? <LopuNetworkInspectorButton requestId={meta.requestId} compact={compact} /> : null}>
			{meta?.toolCalls.length ? (
				<Box display="flex" flexDirection="column" rowGap={1.5} minW={0}>
					{meta.toolCalls.map((call, index) => (
						<LopuToolCallRow key={`${call.name}-${index}`} call={call} compact={compact} />
					))}
				</Box>
			) : null}
			<LopuMarkdown text={message.text} compact={compact} />
            {showContinue && canContinueLopuReply(null, meta?.stopReason, message.writtenWith) ? <Button size="sm" variant="outline" mt={3} isDisabled={busy} onClick={onContinue}>Retry / Continue</Button> : null}
		</LopuAssistantRow>
	);
});

// ——— states ————————————————————————————————————————————————————————————————

const SuggestionChip = ({ label, onPick, mobile }: { label: string; onPick: () => void; mobile: boolean }) => (
	<Box as="button" type="button" onClick={onPick} sx={{ ...lopuChipSx, height: `${mobile ? 36 : LOPU_UI.control}px`, fontWeight: 500, paddingInline: '14px' }}>
		{label}
	</Box>
);

const EmptyState = ({ onPick, compact, mobile, sharing = false }: { onPick: (text: string) => void; compact: boolean; mobile: boolean; sharing?: boolean }) => (
	<Flex className="lopuEmpty" direction="column" align="center" justify="center" textAlign="center" flex={1} minH={compact ? '200px' : '320px'} px={4} py={6} gap={compact ? 3 : 4}>
		<LopuAvatar size={compact ? 48 : 56} ring={2} />
		<Text fontSize={compact ? LOPU_UI.fontCompact : LOPU_UI.fontBody} color={LOPU_UI.muted} maxW="360px" lineHeight="1.5">
			{sharing
				? 'Send what you shared to Lopu like a message — add a question or note, and Lopu replies right here.'
				: 'Ask me anything, or tell me what to build — pages, components and actions, made as you.'}
		</Text>
		{/* a suggestion chip would send the shared files under unrelated text */}
		{sharing ? null : (
			<Flex gap={2} wrap="wrap" justify="center" maxW="520px">
				{LOPU_SUGGESTIONS.map((suggestion) => (
					<SuggestionChip key={suggestion} label={suggestion} onPick={() => onPick(suggestion)} mobile={mobile} />
				))}
			</Flex>
		)}
	</Flex>
);

const SignedOutState = ({ compact }: { compact: boolean }) => (
	<Flex className="lopuSignedOut" direction="column" align="center" justify="center" textAlign="center" flex={1} minH={compact ? '200px' : '320px'} px={4} py={6} gap={4}>
		<LopuAvatar size={compact ? 48 : 56} />
		<Text fontSize={compact ? LOPU_UI.fontCompact : LOPU_UI.fontBody} color={LOPU_UI.muted} maxW="360px" lineHeight="1.5">
			Lopu builds pages, components and actions as you — sign in and it remembers every conversation.
		</Text>
		<Box
			as={RouterLink}
			to="/login"
			display="inline-flex"
			alignItems="center"
			height={`${LOPU_UI.control}px`}
			px={4}
			borderRadius={LOPU_UI.radiusSm}
			bg={LOPU_UI.ink}
			color={LOPU_UI.card}
			fontSize={LOPU_UI.fontSmall}
			fontWeight={600}
			_hover={{ opacity: 0.9 }}
			sx={lopuFocusRingSx}
		>
			Sign in to chat with Lopu
		</Box>
	</Flex>
);

const relativeTime = (iso: string | null | undefined): string => {
	const at = iso ? Date.parse(iso) : NaN;
	if (!Number.isFinite(at)) return '';
	const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
	if (seconds < 60) return 'just now';
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.round(hours / 24);
	if (days < 7) return `${days}d`;
	return new Date(at).toLocaleDateString();
};

// ——— the view —————————————————————————————————————————————————————————————

export type LopuChatViewVariant = 'page' | 'pane' | 'window';

// An incoming share sent to Lopu like a message to a person. Nothing is sent
// until the normal Send; the first send journals its deterministic operation
// (beforeSubmit) and reports the persisted user row (onSent). A recovered
// submission is resent exactly — same requestId, text and attachment ids — and
// completes without a resend once the persisted row is visible.
export type LopuShareDelivery = {
	draft: ComposerInitialDraft;
	active?: boolean;
	beforeSubmit?: (targetId: string, operationId: string, payload: Record<string, unknown>) => Promise<void>;
	initialSubmission?: MessageSubmission & { thingIds?: string[] };
	onSent?: (result: { messageId: string; chatId: string; requestId: string }) => void | Promise<void>;
};

type LopuShareSubmission = MessageSubmission & { thingIds?: string[] };

export type LopuChatViewProps = {
	share?: LopuShareDelivery;
	externalSendRef?: React.MutableRefObject<((text: string) => Promise<SendLopuResult | undefined>) | null>;
	externalSubmitDraftRef?: React.MutableRefObject<(() => void) | null>;
	externalDictationRef?: React.MutableRefObject<((transcript: ComposerTranscript) => void) | null>;
	// Freeze capture before editing or submitting so late speech cannot replace
	// an edit or refill a draft that has already been sent.
	onDraftInteraction?: () => void;
	// Voice mode may read the reply aloud, while externalSendRef still points
	// to the ordinary submission path (attachments, rejection recovery, etc.).
	onSendDraft?: (text: string) => Promise<void>;
	// a specific conversation (null = fresh); undefined follows the shared store
	chatId?: string | null;
	onChatChange?: (chatId: string | null) => void;
	// 'window' = the floating chat (denser paddings, 13px body); 'pane' = the
	// Messenger pane (no header); 'page' = /lopu
	variant?: LopuChatViewVariant;
	// legacy alias for variant 'window'
	compact?: boolean;
	context?: LopuContextProvider;
	// a slim conversation switcher above the list (the floating window)
	showConversations?: boolean;
	onOpenFull?: () => void;
	applyPatches?: boolean;
	autoFocus?: boolean;
	// draw the eyebrow / title / status header (the page)
	header?: boolean;
	headerAfter?: React.ReactNode;
	// voice mode (W2): the mic control for the composer, extra settings rows,
	// and the "Listening…" status
	composerLeading?: React.ReactNode;
	settingsContent?: React.ReactNode;
	listening?: boolean;
	// rows drawn after the timeline, inside the same scrolling list (voice
	// mode's local transcript: native turns, transcribe quotes, mic errors)
	trailing?: React.ReactNode;
};

export const LopuChatView = ({
	externalSendRef,
	externalDictationRef,
	externalSubmitDraftRef,
	onDraftInteraction,
	onSendDraft,
	chatId,
	onChatChange,
	variant,
	compact: compactProp,
	context,
	showConversations = false,
	onOpenFull,
	applyPatches,
	autoFocus,
	header = false,
	headerAfter,
	composerLeading,
	settingsContent,
	listening = false,
	trailing,
	share
}: LopuChatViewProps) => {
	const compact = compactProp ?? variant === 'window';
	const resolvedVariant: LopuChatViewVariant = variant ?? (compact ? 'window' : 'page');
	const isMobile = useIsMobileViewport();
	const visualViewport = useLopuVisualViewport();
	const currentPage = useLopuCurrentPage();
	const defaultContext = useLopuContextProvider();
	const [selectedPages, setSelectedPages] = React.useState<LopuPageReference[]>([]);
	const pageContext = React.useCallback(() => {
		const base = (context || defaultContext)();
		return { ...base, pages: lopuPageReferences([...(base.pages || []), ...selectedPages]) };
	}, [context, defaultContext, selectedPages]);
	const chat = useLopuChat({ chatId, context: pageContext, applyPatches });
	const [composerDraft, dispatchDraft] = React.useReducer(composerDraftReducer, share, (delivery?: LopuShareDelivery) =>
		delivery ? { ...EMPTY_COMPOSER_DRAFT, text: delivery.initialSubmission?.text ?? delivery.draft.text } : EMPTY_COMPOSER_DRAFT);
	const draft = composerDraft.text;
	const setDraft = React.useCallback((value: React.SetStateAction<string>) => dispatchDraft({ type: 'edit', value }), []);
	React.useLayoutEffect(() => {
		if (!externalDictationRef) return;
		const receive = (transcript: ComposerTranscript) => dispatchDraft({ type: 'dictate', transcript });
		externalDictationRef.current = receive;
		return () => { if (externalDictationRef.current === receive) externalDictationRef.current = null; };
	}, [externalDictationRef]);
	const [attachmentsExpanded, setAttachmentsExpanded] = React.useState(false);
	const [uploads, setUploads] = React.useState(EMPTY_LOPU_ATTACHMENTS);
	const [selectedThings, setSelectedThings] = React.useState<LopuSelectedThing[]>([]);
	const uploadsRef = React.useRef<AttachmentComposerHandle>(null);
	const [attachmentRevision, setAttachmentRevision] = React.useState(0);
	// Clear per-account composer state when the viewer changes. Mount starts
	// empty already, so skipping it keeps a seeded share draft and its uploader.
	const composerViewer = React.useRef(chat.viewer.id);
	React.useEffect(() => {
		if (composerViewer.current === chat.viewer.id) return;
		composerViewer.current = chat.viewer.id;
		setDraft(''); setSelectedPages([]); setAttachmentsExpanded(false); setSelectedThings([]); setUploads(EMPTY_LOPU_ATTACHMENTS); setAttachmentRevision(value => value + 1);
	}, [chat.viewer.id, setDraft]);
	// ——— incoming share delivery ———
	const currentUser = useCurrentUser();
	const shareRef = React.useRef(share);
	shareRef.current = share;
	const shareAdmission = React.useRef(new ComposerDraftAdmission(share?.draft));
	// The shared draft's first send (or its recovered submission) is pending
	// until Lopu persists it; later sends here are ordinary Lopu turns.
	const [sharePending, setSharePending] = React.useState(!!share);
	const pendingShare = React.useRef<LopuShareSubmission | null>(share?.initialSubmission ?? null);
	const [shareUncertain, setShareUncertain] = React.useState(!!share?.initialSubmission);
	const [shareFilesPending, setShareFilesPending] = React.useState(Boolean(share?.draft.files?.length) && !share?.initialSubmission);
	const shareDelivered = React.useRef(false);
	const deliverShare = React.useCallback((accepted: { chatId: string; requestId: string; messageId: string }) => {
		if (shareDelivered.current) return;
		shareDelivered.current = true;
		pendingShare.current = null;
		setSharePending(false);
		setShareUncertain(false);
		void shareRef.current?.onSent?.(accepted);
	}, []);
	const shareDraftId = share?.draft.id;
	const uploadsGranted = currentUser?.privateUploadsEnabled;
	React.useEffect(() => {
		const delivery = shareRef.current;
		if (!delivery?.draft.files?.length || pendingShare.current) return;
		let cancelled = false;
		// After commit, so the uploader's handle is attached (never during a
		// StrictMode probe that would consume the one-time file admission).
		queueMicrotask(() => {
			if (cancelled || pendingShare.current) return;
			const handle = uploadsRef.current;
			if (!handle) return;
			const accepted = shareAdmission.current.files(delivery.draft, files => handle.addFiles(files));
			setShareFilesPending(!accepted);
			if (accepted) setAttachmentsExpanded(true);
		});
		return () => { cancelled = true; };
	}, [shareDraftId, attachmentRevision, uploadsGranted]);
	// Recovery: a persisted row for the journaled operation completes the share
	// without sending it again.
	React.useEffect(() => {
		const pending = pendingShare.current;
		if (!pending || !shareUncertain || !chat.chatId) return;
		const persisted = chat.messages.find(message => !message.id.startsWith('pending-') && lopuMessageMeta(message)?.role === 'user' && lopuMessageMeta(message)?.requestId === pending.requestId);
		if (persisted) deliverShare({ messageId: persisted.id, chatId: chat.chatId, requestId: pending.requestId });
	}, [chat.messages, chat.chatId, shareUncertain, deliverShare]);

	const scrollRef = React.useRef<HTMLDivElement | null>(null);
	const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
	const stickRef = React.useRef(true);

	// report conversation changes (the page mirrors them into the URL)
	const reported = React.useRef(chat.chatId);
	React.useEffect(() => {
		if (reported.current === chat.chatId) return;
		reported.current = chat.chatId;
		onChatChange?.(chat.chatId);
	}, [chat.chatId, onChatChange]);

	// stick to the bottom while the viewer is already there; a scroll-up
	// pauses following until they come back down
	const onScroll = React.useCallback(() => {
		const element = scrollRef.current;
		if (!element) return;
		stickRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
	}, []);
	const streamingSequence = chat.streaming?.sequence ?? -1;
	React.useLayoutEffect(() => {
		const element = scrollRef.current;
		if (!element || !stickRef.current) return;
		element.scrollTop = element.scrollHeight;
	}, [chat.timeline, streamingSequence, chat.chatId]);

	const focusInput = React.useCallback(() => {
		// after a send the caret stays in the field (a chip pick lands it there)
		const element = inputRef.current;
		if (!element || isMobile) return;
		try {
			element.focus({ preventScroll: true });
		} catch {
			element.focus();
		}
	}, [isMobile]);

	const [submitting, setSubmitting] = React.useState(false);
 const submittingRef = React.useRef(false);
	const [composerError, setComposerError] = React.useState<string | null>(null);
 const [noteSending, setNoteSending] = React.useState(false);
 const noteRetry = React.useRef<{ text: string; id: string; chatId: string | null; owner: string | null } | null>(null);
	const ownerRef = React.useRef(chat.viewer.id);
	ownerRef.current = chat.viewer.id;
 const noteChatRef = React.useRef(chat.chatId); noteChatRef.current = chat.chatId;
 React.useEffect(() => { setComposerError(null); setNoteSending(false); noteRetry.current = null; submittingRef.current = false; setSubmitting(false); }, [chat.viewer.id, chat.chatId]);
	const submit = React.useCallback(
		async (text: string, mode: 'send' | 'queue' | 'server' | 'client' = 'send') => {
			const sharing = sharePending && !!shareRef.current;
			if (submittingRef.current || (!(sharing && pendingShare.current) && (uploads.blocking || (sharing && shareFilesPending)))) return;
			if (sharing && mode === 'queue') mode = 'send';
			onDraftInteraction?.();
   submittingRef.current = true; setSubmitting(true); setComposerError(null);
			const ownerId = chat.viewer.id;
   const targetChatId = chat.chatId;
			const uploadHandle = uploadsRef.current;
			// The shared draft goes out once, under its deterministic operation id,
			// after the host journals the exact immutable payload.
			let shareSubmission: LopuShareSubmission | null = null;
			if (sharing) {
				try {
					if (!targetChatId) throw new Error('Open your chat with Lopu before sending.');
					shareSubmission = pendingShare.current ?? {
						text: text.trim(),
						requestId: await sharedMessageRequestId(shareRef.current!.draft.id, targetChatId),
						attachmentIds: [...uploads.attachmentIds],
						attachments: [...uploads.attachments],
						...(selectedThings.length ? { thingIds: selectedThings.map(thing => thing.id) } : {})
					};
					pendingShare.current = shareSubmission;
					await shareRef.current!.beforeSubmit?.(targetChatId, shareSubmission.requestId, { ...shareSubmission });
				} catch (error) {
					if (!shareUncertain) pendingShare.current = null;
					submittingRef.current = false; setSubmitting(false);
					setComposerError(error instanceof Error ? error.message : 'Thingtime could not prepare that share. Your shared content is still here.');
					return { ok: false as const, error: 'share-not-started', text };
				}
				text = shareSubmission.text;
			}
			setDraft('');
			// Hide the submitted selection immediately, but keep its uploader mounted
			// until acceptance so rejected sends retain the original files for retry.
			setAttachmentsExpanded(false);
			setSelectedThings([]);
			stickRef.current = true;
			focusInput();
			let accepted = false;
			const onAccepted = (persisted?: LopuTurnAccepted) => {
				if (shareSubmission && persisted && persisted.requestId === shareSubmission.requestId) deliverShare({ messageId: persisted.userMessageId, chatId: persisted.chatId, requestId: persisted.requestId });
				if (accepted || ownerRef.current !== ownerId || noteChatRef.current !== targetChatId || uploadsRef.current?.markCommitted !== uploadHandle?.markCommitted) return;
				// markCommitted is stable for the uploader lifetime; addFiles (and the
				// containing handle) changes when sending disables file selection.
				accepted = true;
    submittingRef.current = false; setSubmitting(false);
				uploadHandle?.markCommitted(uploads.attachmentIds);
				setAttachmentsExpanded(false);
				setUploads(EMPTY_LOPU_ATTACHMENTS); setSelectedThings([]); setSelectedPages([]); setAttachmentRevision(value => value + 1);
			};
			let result: Awaited<ReturnType<typeof chat.send>>;
   try {
    const media = shareSubmission
     ? { attachmentIds: shareSubmission.attachmentIds, attachments: shareSubmission.attachments, thingIds: shareSubmission.thingIds ?? [], requestId: shareSubmission.requestId, onAccepted }
     : { attachmentIds: uploads.attachmentIds, attachments: uploads.attachments, thingIds: selectedThings.map(thing => thing.id), onAccepted };
    if (mode === 'queue') { chat.enqueue(text, media); onAccepted(); result = { ok: true, requestId: '', chatId: chat.chatId }; }
    else result = await chat.send(text, mode === 'server' || mode === 'client' ? { management: mode } : undefined, media);
   } catch (error) { result = { ok: false, error: error instanceof Error ? error.message : 'Could not queue the message', text }; setComposerError(result.error); }
			if (ownerRef.current !== ownerId || noteChatRef.current !== targetChatId) return result;
			// Before Lopu's meta frame the outcome is unknown (a lost connection may
			// follow a commit): keep the exact submission so Send retries it safely.
			// An access-gate refusal persisted nothing, so the draft may change.
			if (shareSubmission && !shareDelivered.current) {
				if (result.ok === false && result.gate) { pendingShare.current = null; setShareUncertain(false); }
				else setShareUncertain(true);
			}
   if (!accepted) { submittingRef.current = false; setSubmitting(false); }
			if (result.ok === true || (result.ok === false && result.chatIdKnown)) onAccepted();
			// A rejected turn restores its own selection without overwriting new text.
			if (result.ok === false && !accepted && !result.chatIdKnown && uploadsRef.current?.markCommitted === uploadHandle?.markCommitted) {
				setAttachmentsExpanded(attachmentsExpanded || uploads.hasSelection);
				setSelectedThings(selectedThings);
				if (result.text) setDraft((current) => current || result.text);
			}
			focusInput();
			return result;
		},
		[chat, focusInput, uploads, selectedThings, attachmentsExpanded, onDraftInteraction, setDraft, sharePending, shareFilesPending, shareUncertain, deliverShare]
	);
	const send = React.useCallback(async (text: string) => {
		if (onSendDraft) await onSendDraft(text);
		else await submit(text);
	}, [onSendDraft, submit]);
 const enqueue = React.useCallback(async (text: string) => { setComposerError(null); await submit(text, 'queue'); }, [submit]);
 const sendNow = React.useCallback(async (text: string) => {
  if (noteSending) return;
  onDraftInteraction?.();
  const owner = chat.viewer.id;
  const retry = noteRetry.current;
  const note = retry?.text === text && retry.chatId === chat.chatId && retry.owner === owner ? retry : { text, id: crypto.randomUUID(), chatId: chat.chatId, owner };
  noteRetry.current = note; setNoteSending(true); setComposerError(null);
  try {
   const result = await chat.sendNote(text, note.id);
   if (ownerRef.current !== owner || noteChatRef.current !== note.chatId) return;
   setDraft(current => current.trim() === text ? '' : current); noteRetry.current = null;
   if (!result.active) setComposerError('Note saved. Lopu will see it in the next reply.');
  } catch (error) { if (ownerRef.current === owner && noteChatRef.current === note.chatId) setComposerError(error instanceof Error ? error.message : 'Could not send the note.'); }
  finally { if (ownerRef.current === owner && noteChatRef.current === note.chatId) setNoteSending(false); }
 }, [chat, noteSending, onDraftInteraction, setDraft]);

	React.useLayoutEffect(() => {
		if (!externalSendRef) return;
		externalSendRef.current = submit;
		return () => { if (externalSendRef.current === submit) externalSendRef.current = null; };
	}, [externalSendRef, submit]);

	const stop = React.useCallback(() => {
		chat.abort();
		focusInput();
	}, [chat, focusInput]);

	const rows = React.useMemo(() => decorateLopuTimeline(chat.timeline), [chat.timeline]);
	const streamingHere = !!chat.streaming;
	const confirmBusy = chat.sending || streamingHere;
	const onConfirm = React.useCallback(
		(requestId: string, toolId: string) => {
			stickRef.current = true;
			void chat.confirmTool(requestId, toolId);
		},
		[chat]
	);
	const activeName = chat.chat?.name || (chat.chatId ? 'Conversation' : 'New chat');
	// the access gate (verified-credits design note §4): a locked account
	// sees LopuLockedState and a disabled composer; the balance chip sits by
	// the model chip for every signed-in viewer
	const access = chat.account.access;
	const locked = !!chat.viewer.id && access.locked;
	const lockReason = access.reason ?? 'unverified';
	const viewerIsAdmin = chat.viewer.admin;
	const planAvailable = chat.vaultProviders.some(provider => provider.available && provider.planChatEligible === true);
	const status = locked
		? lockReason === 'temporary'
			? 'Create an account to chat'
			: planAvailable ? 'Choose your ChatGPT plan to chat' : 'Invite-only — waiting for an admin to verify you'
		: describeLopuStatusLine({
				model: chat.settings.model,
				effort: chat.settings.effort,
				speed: chat.settings.speed,
				providerId: chat.settings.providerId,
				modelLabels: chat.modelLabels,
				providerNames: chat.providerNames,
				streaming: streamingHere,
				listening
			});
	// a locked account that may still chat on its own provider keeps the model
	// chip usable (only the field and Send are disabled) — picking a vault
	// provider makes the turn BYO and unlocks the composer
	const byoUnlock = locked && lockReason === 'unverified' && (access.byoOnly || planAvailable);
	const composerPlaceholder = locked
		? lockReason === 'temporary'
			? 'Create an account to chat with Lopu'
			: byoUnlock
				? planAvailable ? 'Choose your connected ChatGPT plan in the model picker to chat' : 'Lopu is invite-only for now — pick one of your own providers in the model chip to chat'
				: 'Lopu is invite-only for now — an admin needs to verify your account'
		: undefined;
	const accountChip = chat.viewer.signedIn && !locked ? <LopuBalanceChip account={chat.account.account} byo={chat.byo} compact={compact} mobile={isMobile} /> : null;

	const gutter = compact ? 3 : { base: 3, md: 6 };
	const columnMaxW = compact ? '100%' : LOPU_UI.conversationMaxWidth;

	const renderRow = (row: LopuTimelineRow, index: number) => {
		const spacing = index === 0 ? 0 : row.separator ? 0 : row.first ? (compact ? 3 : 4) : compact ? 0.5 : 1;
		const key = row.item.kind === 'turn' ? `turn:${row.item.turn.requestId}` : `msg:${row.item.message.id}`;
		return (
			<React.Fragment key={key}>
				{row.separator ? <Separator label={row.separator} compact={compact} /> : null}
				<Box mt={spacing} minW={0}>
					{row.item.kind === 'turn' ? (
						<TurnBubble
							turn={row.item.turn}
 showContinue={!chat.sending && index === rows.length - 1}
							first={row.first}
							last={row.last}
							compact={compact}
							canUndo={chat.canUndoPatch}
							onUndo={chat.undoPatch}
							onConfirm={onConfirm}
							onDecline={chat.declineTool}
							confirmBusy={confirmBusy}
							account={chat.account.account}
							admin={viewerIsAdmin}
							onRetry={(text) => send(text)}
 onContinue={() => { if (row.item.kind === 'turn') void chat.resume(row.item.turn.requestId); }}
						/>
					) : (
						<MessageBubble showContinue={!chat.sending && index === rows.length - 1} message={row.item.message} role={row.role} first={row.first} last={row.last} compact={compact} modelLabels={chat.modelLabels} busy={chat.sending} onContinue={() => { const requestId = row.item.kind === 'message' ? lopuMessageMeta(row.item.message)?.requestId : null; if (requestId) void chat.resume(requestId); }} />
					)}
				</Box>
			</React.Fragment>
		);
	};

	return (
		<Flex className="lopuChatView" data-compact={compact ? 'true' : 'false'} data-variant={resolvedVariant} direction="column" flex={1} height="100%" minH={0} minW={0} width="100%">
			{header ? (
				<Box px={gutter} flexShrink={0}>
					<Box maxW={columnMaxW} mx="auto" width="100%">
						<LopuChatHeader status={status} after={headerAfter} compact={compact} />
					</Box>
				</Box>
			) : null}

			{showConversations ? (
				<Flex align="center" gap={2} px={compact ? 2 : 0} py={1.5} borderBottom={LOPU_UI.border} flexShrink={0} minW={0}>
					<Menu isLazy>
						<MenuButton as={Box} data-lopu-control sx={{ ...lopuChipSx, height: '26px', maxWidth: 'calc(100% - 44px)', background: 'transparent', _hover: { background: LOPU_UI.surfaceHover } }} title="Switch conversation">
							<Flex as="span" align="center" gap={1.5} minW={0}>
								<Text as="span" isTruncated minW={0}>
									{activeName}
								</Text>
								<ChevronDown size={12} strokeWidth={2.2} aria-hidden style={{ flexShrink: 0, opacity: 0.7 }} />
							</Flex>
						</MenuButton>
						<MenuList fontSize={LOPU_UI.fontCompact} maxH="320px" overflowY="auto" zIndex={20} bg={LOPU_UI.card} border="none" borderRadius={LOPU_UI.radiusMd} boxShadow={LOPU_UI.shadowPopover} py={1}>
							<MenuItem onClick={() => chat.selectChat(null)} fontWeight={600} bg={LOPU_UI.card} _hover={{ bg: LOPU_UI.surfaceHover }} _focus={{ bg: LOPU_UI.surfaceHover }}>
								New chat
							</MenuItem>
							{chat.chats.length ? <MenuDivider borderColor={LOPU_UI.borderColor} /> : null}
							{chat.chats.slice(0, 12).map((entry) => (
								<MenuItem key={entry.id} onClick={() => chat.selectChat(entry.id)} fontWeight={entry.id === chat.chatId ? 700 : 400} bg={LOPU_UI.card} _hover={{ bg: LOPU_UI.surfaceHover }} _focus={{ bg: LOPU_UI.surfaceHover }}>
									<Text as="span" isTruncated maxW="240px">
										{entry.name || 'Lopu'}
									</Text>
									<Text as="span" fontSize="11px" color={LOPU_UI.faint} ml="auto" pl={3}>
										{relativeTime(entry.updatedAt)}
									</Text>
								</MenuItem>
							))}
						</MenuList>
					</Menu>
					<Box flex={1} />
					{onOpenFull ? (
						<Box
							as="button"
							type="button"
							data-lopu-control
							onClick={onOpenFull}
							title="Open the full Lopu page"
							aria-label="Open the full Lopu page"
							display="inline-flex"
							alignItems="center"
							justifyContent="center"
							width="28px"
							height="28px"
							borderRadius={LOPU_UI.radiusSm}
							color={LOPU_UI.muted}
							_hover={{ bg: LOPU_UI.surfaceHover, color: LOPU_UI.ink }}
							sx={lopuFocusRingSx}
						>
							<Maximize2 size={13} strokeWidth={2} aria-hidden />
						</Box>
					) : null}
				</Flex>
			) : null}

			<Box ref={scrollRef} onScroll={onScroll} role="log" aria-label="Conversation with Lopu" flex={1} minH={0} overflowY="auto" overflowX="hidden" px={gutter} py={compact ? 3 : 4} sx={{ WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
				<Flex direction="column" maxW={columnMaxW} mx="auto" width="100%" minH="100%" minW={0}>
					{!chat.viewer.id ? (
						<SignedOutState compact={compact} />
					) : locked && rows.length === 0 && !trailing ? (
						<LopuLockedState reason={lockReason} admin={viewerIsAdmin} byoAllowed={access.byoOnly} compact={compact} />
					) : rows.length === 0 && !trailing ? (
						<EmptyState onPick={send} compact={compact} mobile={isMobile} sharing={sharePending} />
					) : (
						<>
							{rows.map(renderRow)}
							{trailing}
							{locked ? (
								<Box mt={compact ? 3 : 4} borderTop={LOPU_UI.border}>
									<LopuLockedState reason={lockReason} admin={viewerIsAdmin} byoAllowed={access.byoOnly} compact />
								</Box>
							) : null}
						</>
					)}
				</Flex>
			</Box>

			<Box
				className="lopuComposerDock"
				flexShrink={0}
				px={gutter}
				pt={compact ? 1 : 2}
				pb={compact ? 2 : resolvedVariant === 'window' ? 3 : `calc(${isMobile ? '8px' : '12px'} + ${visualViewport?.keyboardOpen ? '0px' : LOPU_UI.safeAreaBottom})`}
			>
				<Box maxW={compact ? '100%' : LOPU_UI.composerMaxWidth} mx="auto" width="100%">
     <LopuMessageQueue items={chat.queue.items.filter(item => item.chatId === chat.chatId)} paused={chat.queue.paused} error={chat.queue.error} lockedIds={chat.queue.batch?.ids}/>
     {composerError ? <Text role="status" fontSize="sm" mb={2}>{composerError}</Text> : null}
     {sharePending && shareUncertain ? <Text role="status" fontSize="sm" mb={2} whiteSpace="normal" data-testid="lopu-share-uncertain">Lopu hasn’t confirmed this shared message yet. Send again to finish it safely — the same message is resent unchanged and is never duplicated.</Text> : null}
     {sharePending && !shareUncertain && shareFilesPending ? <Text role="status" fontSize="sm" mb={2} whiteSpace="normal">Shared files are retained. Allow uploads under Attachments to attach them before sending.</Text> : null}
					<LopuComposer
                        submitRef={externalSubmitDraftRef}
       onSendManaged={(text, management) => void submit(text, management)}
						attachments={<>{share ? null /* the share sheet itself is not useful (or private) page context */ : <LopuPageAttachments owner={chat.viewer.id} current={currentPage} selected={selectedPages} onChange={setSelectedPages} disabled={submitting} />}<LopuAttachments key={`${chat.viewer.id}:${attachmentRevision}`} expanded={attachmentsExpanded} onExpandedChange={setAttachmentsExpanded} uploadsRef={uploadsRef} onUploads={setUploads} selected={selectedThings} onSelect={setSelectedThings} disabled={submitting} /></>}
						onAttachFiles={files => { if (uploadsRef.current?.addFiles(files)) setAttachmentsExpanded(true); }}
						value={draft}
						onChange={value => { onDraftInteraction?.(); setDraft(value); }}
						onSend={send}
      onQueue={chat.chatId && !sharePending ? enqueue : undefined}
      queuePending={!chat.queue.paused && chat.queue.items.some(item => item.chatId === chat.chatId)}
      onSendNow={sendNow}
      noteDisabled={noteSending || uploads.hasSelection || selectedThings.length > 0 || sharePending}
						onStop={stop}
						streaming={streamingHere || chat.sending}
						disabled={!chat.viewer.id || (locked && !byoUnlock)}
						inputDisabled={locked}
						sendDisabled={submitting || (!shareUncertain && (uploads.blocking || (sharePending && shareFilesPending)))}
						placeholder={composerPlaceholder}
						enterSends={chat.preferences.enterSends}
						models={chat.models}
						vaultProviders={chat.vaultProviders}
						vault={chat.vault}
						settings={chat.settings}
						defaults={chat.defaults}
						onSettingsChange={chat.setSettings}
						contextLabel={chat.contextLabel}
						compact={compact}
						autoFocus={autoFocus && !locked}
						inputRef={inputRef}
						composerLeading={composerLeading}
						accountChip={accountChip}
						preferences={chat.preferences}
						onPreferencesChange={chat.setPreferences}
						settingsContent={settingsContent}
					/>
				</Box>
			</Box>
		</Flex>
	);
};
