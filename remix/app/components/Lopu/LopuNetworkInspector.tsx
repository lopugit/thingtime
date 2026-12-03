import React from 'react';
import { Box, Flex, Popover, PopoverBody, PopoverContent, PopoverTrigger, Portal, Text } from '@chakra-ui/react';
import { Check, Copy, Info } from 'lucide-react';

import { DRAWER_POPUP_Z, useIsMobileViewport } from '../Nav/Drawer/useDrawer';
import { writeClipboard } from './LopuMarkdown';
import {
	describeLopuExchangeRequest,
	describeLopuExchangeResult,
	describeLopuExchangeStatus,
	formatLopuExchangeText,
	formatLopuTraceText,
	type LopuHttpExchange,
	type LopuStreamLine,
	type LopuStreamSummaryRow
} from './lopuHttpTraceCore';
import { getLopuHttpTrace, getLopuHttpTraceVersion, hasLopuHttpTrace, subscribeLopuHttpTrace } from './lopuHttpTrace';
import { LOPU_UI, lopuEyebrowSx, lopuFocusRingSx, lopuPopoverSx, lopuReducedMotionSx } from './lopuTheme';
import { useLopuSettings, type LopuNetworkInspectorView } from './useLopuSettings';

// 🔎 The network inspector: a tiny ⓘ beside "Thinking…" (and under a reply
// once it is talking) that opens what this reply actually sent and received
// in this tab. Short: one row per HTTP exchange (method, path, status code,
// timing, what the response said) and the streamed events folded into
// readable rows. Full: every request and response as raw HTTP — headers and
// bodies — then every NDJSON line. Credentials are masked at capture
// (lopuHttpTraceCore). The icon only exists while the chat store still holds
// the reply's trace, and Settings → Lopu can hide it.

// Rows are drawn in batches from the newest end; this is a drawing batch,
// never a cap — "Show earlier" reaches every captured exchange and line.
const BATCH = 40;
const COPIED_FOR_MS = 1600;

const useTraceExists = (requestId: string | null | undefined) =>
	React.useSyncExternalStore(
		subscribeLopuHttpTrace,
		() => hasLopuHttpTrace(requestId),
		() => false
	);

const useTraceVersion = (requestId: string) =>
	React.useSyncExternalStore(
		subscribeLopuHttpTrace,
		() => getLopuHttpTraceVersion(requestId),
		() => 0
	);

const statusTone = (exchange: LopuHttpExchange): string => {
	if (exchange.status >= 400 || (!exchange.status && exchange.error && exchange.error !== 'Stopped')) return LOPU_UI.danger;
	if (exchange.status >= 200 && exchange.status < 300) return LOPU_UI.positive;
	return LOPU_UI.muted;
};

const monoSx = { fontFamily: LOPU_UI.fontMono, fontSize: '11px', lineHeight: 1.45 } as const;

const ShowEarlier = ({ hidden, onShow }: { hidden: number; onShow: () => void }) =>
	hidden > 0 ? (
		<Box
			as="button"
			type="button"
			onClick={onShow}
			alignSelf="flex-start"
			fontSize={LOPU_UI.fontTiny}
			fontWeight={600}
			color={LOPU_UI.muted}
			px={2}
			py={1}
			borderRadius={LOPU_UI.radiusXs}
			_hover={{ background: LOPU_UI.surfaceHover, color: LOPU_UI.ink }}
			sx={lopuFocusRingSx}
		>
			Show {Math.min(hidden, BATCH).toLocaleString('en-US')} earlier · {hidden.toLocaleString('en-US')} hidden
		</Box>
	) : null;

// the newest `shown` items, with a control that reveals older ones in batches
const useNewest = <T,>(items: readonly T[]) => {
	const [shown, setShown] = React.useState(BATCH);
	const start = Math.max(0, items.length - shown);
	return { visible: items.slice(start), hidden: start, showEarlier: () => setShown((value) => value + BATCH) };
};

const SectionHeading = ({ label, count }: { label: string; count: number }) => (
	<Flex align="baseline" gap={2} pt={1}>
		<Text as="h3" sx={lopuEyebrowSx} m={0}>
			{label}
		</Text>
		<Text as="span" fontSize={LOPU_UI.fontTiny} color={LOPU_UI.faint}>
			{count.toLocaleString('en-US')}
		</Text>
	</Flex>
);

// ——— short view ————————————————————————————————————————————————————————————

const ExchangeRow = React.memo(function ExchangeRow({ exchange }: { exchange: LopuHttpExchange }) {
	const request = describeLopuExchangeRequest(exchange);
	const timing = exchange.durationMs !== null ? ` · ${exchange.durationMs.toLocaleString('en-US')} ms` : '';
	return (
		<Box className="lopuNetworkExchange" data-status={exchange.status || 'none'} py={1.5} borderTop={LOPU_UI.border} minW={0}>
			<Flex align="baseline" gap={2} minW={0}>
				<Text as="span" sx={monoSx} fontWeight={700} color={LOPU_UI.ink} flexShrink={0}>
					{exchange.method}
				</Text>
				<Text as="span" sx={monoSx} color={LOPU_UI.text} isTruncated minW={0} flex={1} title={request}>
					{request.slice(exchange.method.length + 1)}
				</Text>
				<Text as="span" sx={monoSx} fontWeight={700} color={statusTone(exchange)} flexShrink={0} whiteSpace="nowrap">
					{describeLopuExchangeStatus(exchange)}
					<Text as="span" fontWeight={400} color={LOPU_UI.faint}>
						{timing}
					</Text>
				</Text>
			</Flex>
			<Text fontSize={LOPU_UI.fontTiny} color={LOPU_UI.muted} isTruncated mt="1px">
				{describeLopuExchangeResult(exchange)}
			</Text>
		</Box>
	);
});

const StreamRow = ({ row }: { row: LopuStreamSummaryRow }) => (
	<Flex className="lopuNetworkStreamRow" align="flex-start" gap={2} py={1} borderTop={LOPU_UI.border} minW={0}>
		<Text as="span" sx={monoSx} fontSize="10px" fontWeight={700} color={LOPU_UI.ink} bg={LOPU_UI.surfaceAlt} borderRadius={LOPU_UI.radiusXs} px={1.5} flexShrink={0} whiteSpace="nowrap">
			{row.type}
			{row.count > 1 ? <Text as="span" fontWeight={400} color={LOPU_UI.muted}>{` ×${row.count.toLocaleString('en-US')}`}</Text> : null}
		</Text>
		<Text fontSize={LOPU_UI.fontSmall} color={LOPU_UI.text} noOfLines={2} overflowWrap="anywhere" minW={0} flex={1}>
			{row.text || '—'}
		</Text>
	</Flex>
);

const ShortView = ({ exchanges, stream }: { exchanges: readonly LopuHttpExchange[]; stream: readonly LopuStreamSummaryRow[] }) => {
	const http = useNewest(exchanges);
	const events = useNewest(stream);
	return (
		<Flex direction="column" gap={1} minW={0}>
			<SectionHeading label="HTTP" count={exchanges.length} />
			<ShowEarlier hidden={http.hidden} onShow={http.showEarlier} />
			{http.visible.map((exchange) => (
				<ExchangeRow key={exchange.id} exchange={exchange} />
			))}
			{!exchanges.length ? (
				<Text fontSize={LOPU_UI.fontSmall} color={LOPU_UI.muted}>
					Sending…
				</Text>
			) : null}
			<Box h={2} />
			<SectionHeading label="Streamed back" count={stream.reduce((total, row) => total + row.count, 0)} />
			<ShowEarlier hidden={events.hidden} onShow={events.showEarlier} />
			{events.visible.map((row, index) => (
				<StreamRow key={`${row.at}-${events.hidden + index}`} row={row} />
			))}
			{!stream.length ? (
				<Text fontSize={LOPU_UI.fontSmall} color={LOPU_UI.muted}>
					Nothing yet
				</Text>
			) : null}
		</Flex>
	);
};

// ——— full view —————————————————————————————————————————————————————————————

const rawBlockSx = {
	...monoSx,
	margin: 0,
	whiteSpace: 'pre-wrap',
	overflowWrap: 'anywhere',
	wordBreak: 'break-word',
	background: LOPU_UI.surfaceAlt,
	border: LOPU_UI.border,
	borderRadius: LOPU_UI.radiusSm,
	padding: '8px 10px',
	color: LOPU_UI.ink
} as const;

const ExchangeBlock = React.memo(function ExchangeBlock({ exchange }: { exchange: LopuHttpExchange }) {
	return (
		<Box as="pre" className="lopuNetworkRaw" data-status={exchange.status || 'none'} sx={rawBlockSx}>
			{formatLopuExchangeText(exchange)}
		</Box>
	);
});

const StreamLineRow = React.memo(function StreamLineRow({ line }: { line: LopuStreamLine }) {
	return (
		<Box as="li" display="flex" gap={2} minW={0}>
			<Box as="span" color={LOPU_UI.faint} flexShrink={0} userSelect="none">
				{line.index + 1}
			</Box>
			<Box as="span" minW={0}>
				{line.line}
			</Box>
		</Box>
	);
});

const FullView = ({ exchanges, lines }: { exchanges: readonly LopuHttpExchange[]; lines: readonly LopuStreamLine[] }) => {
	const http = useNewest(exchanges);
	const raw = useNewest(lines);
	return (
		<Flex direction="column" gap={2} minW={0}>
			<SectionHeading label="HTTP requests and responses" count={exchanges.length} />
			<ShowEarlier hidden={http.hidden} onShow={http.showEarlier} />
			{http.visible.map((exchange) => (
				<ExchangeBlock key={exchange.id} exchange={exchange} />
			))}
			<SectionHeading label="NDJSON stream" count={lines.length} />
			<ShowEarlier hidden={raw.hidden} onShow={raw.showEarlier} />
			{raw.visible.length ? (
				<Box as="ol" listStyleType="none" sx={{ ...rawBlockSx, display: 'flex', flexDirection: 'column', gap: '2px' }}>
					{raw.visible.map((line) => (
						<StreamLineRow key={line.index} line={line} />
					))}
				</Box>
			) : (
				<Text fontSize={LOPU_UI.fontSmall} color={LOPU_UI.muted}>
					Nothing yet
				</Text>
			)}
		</Flex>
	);
};

// ——— panel —————————————————————————————————————————————————————————————————

const ViewToggle = ({ view, onView }: { view: LopuNetworkInspectorView; onView: (view: LopuNetworkInspectorView) => void }) => (
	<Flex role="group" aria-label="Inspector detail" bg={LOPU_UI.surfaceAlt} border={LOPU_UI.border} borderRadius={LOPU_UI.pill} p="2px" flexShrink={0}>
		{(['short', 'full'] as const).map((option) => (
			<Box
				key={option}
				as="button"
				type="button"
				aria-pressed={view === option}
				onClick={() => onView(option)}
				fontSize={LOPU_UI.fontTiny}
				fontWeight={600}
				px={2.5}
				height="22px"
				borderRadius={LOPU_UI.pill}
				color={view === option ? LOPU_UI.ink : LOPU_UI.muted}
				bg={view === option ? LOPU_UI.card : 'transparent'}
				boxShadow={view === option ? '0 1px 2px rgba(24, 24, 27, 0.08)' : 'none'}
				transition={`background ${LOPU_UI.transitionFast}`}
				sx={lopuFocusRingSx}
			>
				{option === 'short' ? 'Short' : 'Full'}
			</Box>
		))}
	</Flex>
);

const CopyTrace = ({ requestId }: { requestId: string }) => {
	const [copied, setCopied] = React.useState(false);
	const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
		},
		[]
	);
	const onCopy = async () => {
		const trace = getLopuHttpTrace(requestId);
		if (!trace || !(await writeClipboard(formatLopuTraceText(trace)))) return;
		setCopied(true);
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(false), COPIED_FOR_MS);
	};
	return (
		<Box
			as="button"
			type="button"
			onClick={onCopy}
			aria-label={copied ? 'Copied the full trace' : 'Copy the full trace'}
			title="Copy every request, response and streamed line"
			display="inline-flex"
			alignItems="center"
			justifyContent="center"
			width="26px"
			height="26px"
			borderRadius={LOPU_UI.pill}
			color={copied ? LOPU_UI.positive : LOPU_UI.muted}
			flexShrink={0}
			_hover={{ background: LOPU_UI.surfaceHover, color: copied ? LOPU_UI.positive : LOPU_UI.ink }}
			sx={lopuFocusRingSx}
		>
			{copied ? <Check size={14} strokeWidth={2.2} aria-hidden /> : <Copy size={14} strokeWidth={2} aria-hidden />}
		</Box>
	);
};

export const LopuNetworkInspectorPanel = ({ requestId, view, onView }: { requestId: string; view: LopuNetworkInspectorView; onView: (view: LopuNetworkInspectorView) => void }) => {
	const version = useTraceVersion(requestId);
	const trace = getLopuHttpTrace(requestId);
	const scroller = React.useRef<HTMLDivElement | null>(null);
	// follow new rows while the reader sits at the bottom; never yank them back
	// down after they scroll up to read
	const pinned = React.useRef(true);
	React.useLayoutEffect(() => {
		const element = scroller.current;
		if (element && pinned.current) element.scrollTop = element.scrollHeight;
	}, [version, view]);
	if (!trace) {
		return (
			<Text px={3} py={3} fontSize={LOPU_UI.fontSmall} color={LOPU_UI.muted}>
				This reply’s network record is no longer in this tab.
			</Text>
		);
	}
	const live = trace.endedAt === null;
	const elapsed = ((trace.endedAt ?? Date.now()) - trace.startedAt) / 1000;
	return (
		<Flex className="lopuNetworkInspector" data-view={view} data-live={live ? 'true' : 'false'} direction="column" minW={0} minH={0} flex="1 1 auto">
			<Flex align="center" gap={2} px={3} pt={2.5} pb={2} borderBottom={LOPU_UI.border} minW={0} flexShrink={0}>
				<Box minW={0} flex={1}>
					<Flex align="center" gap={1.5}>
						<Text as="h2" sx={lopuEyebrowSx} m={0}>
							Network
						</Text>
						<Box
							as="span"
							width="6px"
							height="6px"
							borderRadius="999px"
							bg={live ? LOPU_UI.positive : LOPU_UI.faint}
							sx={live ? { animation: 'tt-blink 1.2s steps(1) infinite', ...lopuReducedMotionSx } : undefined}
							aria-hidden="true"
						/>
						<Text as="span" fontSize={LOPU_UI.fontTiny} color={LOPU_UI.muted}>
							{live ? 'live' : 'finished'}
						</Text>
					</Flex>
					<Text fontSize={LOPU_UI.fontTiny} color={LOPU_UI.faint} isTruncated title={trace.requestId}>
						{trace.exchanges.length.toLocaleString('en-US')} requests · {trace.lines.length.toLocaleString('en-US')} events · {elapsed.toFixed(1)} s · {trace.requestId}
					</Text>
				</Box>
				<ViewToggle view={view} onView={onView} />
				<CopyTrace requestId={requestId} />
			</Flex>
			<Box
				ref={scroller}
				onScroll={(event: React.UIEvent<HTMLDivElement>) => {
					const element = event.currentTarget;
					pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
				}}
				overflowY="auto"
				overscrollBehavior="contain"
				px={3}
				py={2}
				minH={0}
				flex={1}
			>
				{view === 'full' ? <FullView exchanges={trace.exchanges} lines={trace.lines} /> : <ShortView exchanges={trace.exchanges} stream={trace.stream} />}
			</Box>
		</Flex>
	);
};

// Closing a Chakra popover while its 150ms enter animation is still running
// leaves the content at opacity 0 but `visibility: visible` (framer-motion
// never applies the exit's hidden step), i.e. an invisible dialog over the
// chat that swallows taps and stays in the accessibility tree. A closed panel
// therefore ignores pointers at once and hides once its fade-out is done.
const closedPanelSx = {
	...lopuPopoverSx,
	'&[data-open="false"]': { pointerEvents: 'none', visibility: 'hidden !important', transition: 'visibility 0s linear 0.12s' }
} as const;

// Which reply's panel is open lives outside any one trigger: the ⓘ beside
// "Thinking…" unmounts when the first words arrive and its twin under the
// bubble mounts, and an open panel must survive that hand-over instead of
// vanishing mid-read. A panel whose reply leaves the screen entirely closes.
let openRequestId: string | null = null;
const openListeners = new Set<() => void>();
const mountedTriggers = new Map<string, number>();
const setOpenRequestId = (next: string | null) => {
	if (openRequestId === next) return;
	openRequestId = next;
	openListeners.forEach((listener) => listener());
};
const subscribeOpen = (listener: () => void) => {
	openListeners.add(listener);
	return () => {
		openListeners.delete(listener);
	};
};
const useInspectorOpen = (requestId: string) => {
	React.useEffect(() => {
		mountedTriggers.set(requestId, (mountedTriggers.get(requestId) ?? 0) + 1);
		return () => {
			mountedTriggers.set(requestId, (mountedTriggers.get(requestId) ?? 1) - 1);
			setTimeout(() => {
				if (!mountedTriggers.get(requestId)) {
					mountedTriggers.delete(requestId);
					if (openRequestId === requestId) setOpenRequestId(null);
				}
			}, 0);
		};
	}, [requestId]);
	return React.useSyncExternalStore(
		subscribeOpen,
		() => openRequestId === requestId,
		() => false
	);
};

const InspectorPopover = ({ requestId, compact }: { requestId: string; compact: boolean }) => {
	const { settings, setNetworkInspectorView } = useLopuSettings();
	const mobile = useIsMobileViewport();
	const wanted = useInspectorOpen(requestId);
	// A Chakra popover whose content mounts already open never finishes hiding
	// when it later closes (the motion section skips the exit's visibility
	// step and leaves an invisible layer over the chat that swallows taps).
	// The content arrives a commit late through the Portal, so a trigger that
	// takes over an open panel stays closed until its content has mounted.
	const [contentMounted, setContentMounted] = React.useState(false);
	const onContentRef = React.useCallback((element: HTMLElement | null) => {
		if (element) setContentMounted(true);
	}, []);
	const open = contentMounted && wanted;
	if (!settings.networkInspector) return null;
	return (
		<Popover
			isOpen={open}
			onOpen={() => setOpenRequestId(requestId)}
			onClose={() => {
				if (openRequestId === requestId) setOpenRequestId(null);
			}}
			placement="bottom-start"
			isLazy
			strategy="fixed"
			gutter={6}
			// on a short or narrow screen neither side of a mid-chat ⓘ may hold
			// the panel: slide it along the vertical axis to stay fully on screen
			modifiers={[{ name: 'preventOverflow', options: { padding: 12, altAxis: true, tether: false } }, { name: 'flip', options: { padding: 12 } }]}
		>
			<PopoverTrigger>
				<Box
					as="button"
					type="button"
					className="lopuNetworkInspectorTrigger"
					data-lopu-control
					aria-haspopup="dialog"
					aria-label="Show this reply’s network activity"
					title="Network activity"
					display="inline-flex"
					alignItems="center"
					justifyContent="center"
					flexShrink={0}
					width={compact ? '18px' : '20px'}
					height={compact ? '18px' : '20px'}
					borderRadius={LOPU_UI.pill}
					color={LOPU_UI.faint}
					position="relative"
					verticalAlign="middle"
					transition={`color ${LOPU_UI.transitionFast}, background ${LOPU_UI.transitionFast}`}
					_hover={{ color: LOPU_UI.ink, background: LOPU_UI.surfaceHover }}
					_expanded={{ color: LOPU_UI.ink, background: LOPU_UI.surfaceHover }}
					sx={{
						...lopuFocusRingSx,
						// a finger-sized target on touch without a bigger glyph
						...(mobile ? { _before: { content: '""', position: 'absolute', inset: '-10px' } } : {})
					}}
				>
					<Info size={compact ? 12 : 13} strokeWidth={2} aria-hidden />
				</Box>
			</PopoverTrigger>
			{/* Chakra positions a wrapper; raising only the content leaves it beneath Lopu. */}
			<Portal appendToParentPortal={false}>
				<PopoverContent
					ref={onContentRef}
					rootProps={{ zIndex: DRAWER_POPUP_Z }}
					zIndex={DRAWER_POPUP_Z}
					width="560px"
					maxW="calc(100vw - 24px)"
					data-open={open ? 'true' : 'false'}
					sx={closedPanelSx}
					_focus={{ outline: 'none', boxShadow: LOPU_UI.shadowPopover }}
					_focusVisible={{ outline: 'none', boxShadow: LOPU_UI.shadowPopover }}
					aria-label="Network activity for this reply"
				>
					<PopoverBody p={0} maxH="min(70dvh, 620px)" display="flex" flexDirection="column" minH={0}>
						<LopuNetworkInspectorPanel requestId={requestId} view={settings.networkInspectorView} onView={setNetworkInspectorView} />
					</PopoverBody>
				</PopoverContent>
			</Portal>
		</Popover>
	);
};

/**
 * The ⓘ for one reply. Renders nothing unless this tab captured that reply's
 * traffic (and the viewer has not turned the inspector off).
 */
export const LopuNetworkInspectorButton = ({ requestId, compact = false }: { requestId: string | null | undefined; compact?: boolean }) => {
	const exists = useTraceExists(requestId);
	if (!requestId || !exists) return null;
	return <InspectorPopover requestId={requestId} compact={compact} />;
};
