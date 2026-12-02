import React from 'react';
import { useRouteLoaderData } from 'react-router';
import { Box, Button, Flex, IconButton, Spinner, Text } from '@chakra-ui/react';
import { ChevronDown, ChevronRight, Copy, WrapText } from 'lucide-react';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { rootIdentity } from '~/utils/rootIdentity';
import { useCharacterScope } from '../Characters/CharacterScope';
import { useSharedMediaUrl } from '../Sharing/SharedMedia';
import { attachmentContentUrl, attachmentTypeLabel, formatAttachmentBytes } from './attachmentUiCore';
import { AttachmentBytesChanged, openPinnedAttachmentBytes } from './attachmentByteReader.client';
import { decodeEncodedBytes, hexDump, nodeSummary, sniffLabel, type DataNode, type DecodedFile, type TextEncodingName } from './encodedFileCore';
import { analyzeSource, decodeWholeAnalysis, memorySource, prefixCachedSource, type ByteSource, type FileAnalysis } from './encodedFileSources';
import { useFilePreviewPreferences, writeFilePreviewPreferences } from './filePreviewPreferences';
import type { PublicAttachment } from './attachmentTypes';

const MUTED = 'var(--tt-muted, #9a9aa6)';
const BORDER = '1px solid var(--tt-border, #ececef)';
const MONO = 'var(--chakra-fonts-mono, ui-monospace, SFMono-Regular, Menlo, monospace)';
// Presentation batches: how much each "Show more" reveals, never a cap.
const TEXT_PAGE_BYTES = 64 * 1024;
const HEX_PAGE_BYTES = 4 * 1024;
const TREE_BATCH = 200;

// Surfaces that exist to show one file (the Things quick look, a Thing page,
// a media page) open file previews; feeds and chats keep compact rows.
export const FilePreviewModeContext = React.createContext<'auto' | 'open'>('auto');
export const OpenFilePreviews = ({ children }: { children: React.ReactNode }) => (
	<FilePreviewModeContext.Provider value="open">{children}</FilePreviewModeContext.Provider>
);

/** Text-only preview for stored files the server keeps opaque: plain text in
 * any common encoding, Apple property lists and keyed archives (such as the
 * rich-text "Document" files iOS shares), JSON, RTF, Base64 and gzip/zlib
 * wrappers, with a hex view for everything else. Bytes come from exact-version
 * range reads; nothing decoded is ever rendered as markup. */
export function EncodedFilePreview({ attachment, version, maxHeight = '480px' }: { attachment: PublicAttachment; version?: string; maxHeight?: string }) {
	const mediaUrl = useSharedMediaUrl(),
		actor = useCurrentUser(),
		character = useCharacterScope(),
		plane = useDataPlane();
	const root = useRouteLoaderData('root') as { user?: { id?: string } } | undefined;
	const generation = React.useSyncExternalStore(rootIdentity.subscribe, () => rootIdentity.read().generation, () => 0);
	const host = React.useRef<HTMLDivElement>(null);
	const [visible, setVisible] = React.useState(false);
	React.useEffect(() => {
		if (visible || !host.current) return;
		if (!globalThis.IntersectionObserver) {
			setVisible(true);
			return;
		}
		const observer = new IntersectionObserver((entries) => {
			if (entries.some((entry) => entry.isIntersecting)) {
				setVisible(true);
				observer.disconnect();
			}
		}, { rootMargin: '400px' });
		observer.observe(host.current);
		return () => observer.disconnect();
	}, [visible]);
	const url = attachment.url ? '' : mediaUrl(attachmentContentUrl(attachment.id));
	const identity = JSON.stringify([globalThis.location?.origin, root?.user?.id, actor?.id, character?.id, plane, generation, url, version, attachment.size]);
	if (!url) return null;
	return (
		<Box ref={host} minW={0} width="100%" data-encoded-file-preview={attachment.id}>
			{visible ? (
				<EncodedFileSession key={identity} attachment={attachment} url={url} actorId={actor?.id} characterId={character?.id} plane={plane} expectedVersion={version} maxHeight={maxHeight} />
			) : (
				<Box minH="96px" />
			)}
		</Box>
	);
}

type View = 'readable' | 'structure' | 'source' | 'hex';
const VIEW_LABEL: Record<View, string> = { readable: 'Readable', structure: 'Structure', source: 'Source', hex: 'Hex' };

type SessionState =
	| { status: 'loading' }
	| { status: 'error'; changed: boolean }
	| { status: 'ready'; analysis: FileAnalysis; original: ByteSource };

type Presentation = {
	label: string;
	views: View[];
	readableText?: string;
	// Paged readable text, when the decoded text is not already in memory.
	readablePaged?: { encoding: TextEncodingName; bom: number };
	proportional: boolean;
	root?: DataNode;
	sourceMode?: { mode: 'text'; encoding: TextEncodingName; bom: number } | { mode: 'hex' };
};

const present = (analysis: FileAnalysis, attachment: PublicAttachment, empty: boolean, derived: boolean): Presentation => {
	const { decoded, sniff, layers } = analysis;
	const allLayers = decoded && decoded.layers.length >= layers.length ? decoded.layers : layers;
	const format =
		decoded?.kind === 'text' || decoded?.kind === 'structured'
			? decoded.format
			: decoded?.kind === 'empty'
			? 'Empty file'
			: sniff.kind === 'binary' || decoded?.kind === 'binary'
			? attachment.detectedContentType
				? attachmentTypeLabel(attachment)
				: 'Binary data'
			: sniffLabel(sniff);
	const label = [...allLayers, format].join(' › ');
	const textual = sniff.kind === 'text' || sniff.kind === 'base64';
	const encoding: TextEncodingName = sniff.kind === 'text' ? sniff.encoding : 'utf-8';
	const bom = sniff.kind === 'text' ? sniff.bom : 0;
	const readableText = decoded?.kind === 'structured' ? decoded.readable : decoded?.kind === 'text' ? decoded.readable ?? decoded.text : undefined;
	const readablePaged = readableText === undefined && sniff.kind === 'text' && !decoded ? { encoding, bom } : undefined;
	const root = decoded?.kind === 'structured' || decoded?.kind === 'text' ? decoded.root : undefined;
	const differsFromSource = readableText !== undefined && !(decoded?.kind === 'text' && decoded.readable === undefined);
	const sourceMode: Presentation['sourceMode'] =
		textual && (differsFromSource || root || decoded?.kind === 'structured')
			? { mode: 'text', encoding, bom }
			: !textual && derived && (decoded?.kind === 'binary' || (!decoded && sniff.kind === 'binary'))
			? { mode: 'hex' }
			: undefined;
	const views: View[] = [];
	if (readableText !== undefined || readablePaged) views.push('readable');
	if (root) views.push('structure');
	if (sourceMode) views.push('source');
	if (!empty) views.push('hex');
	const proportional = decoded?.kind === 'structured' ? decoded.readable !== undefined : decoded?.kind === 'text' && /Rich Text|Rich text/.test(decoded.format);
	return { label, views, readableText, readablePaged, proportional: !!proportional, root, sourceMode };
};

function EncodedFileSession({ attachment, url, actorId, characterId, plane, expectedVersion, maxHeight }: {
	attachment: PublicAttachment;
	url: string;
	actorId?: string;
	characterId?: string;
	plane: string | null;
	expectedVersion?: string;
	maxHeight: string;
}) {
	const preferences = useFilePreviewPreferences();
	const [retry, setRetry] = React.useState(0);
	const [state, setState] = React.useState<SessionState>({ status: 'loading' });
	const [view, setView] = React.useState<View | null>(null);
	const [visited, setVisited] = React.useState<ReadonlySet<View>>(new Set());
	const [decodingWhole, setDecodingWhole] = React.useState<'idle' | 'busy' | 'failed'>('idle');
	const [copied, setCopied] = React.useState(false);
	const contentRef = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		const controller = new AbortController();
		let disposed = false,
			analysis: FileAnalysis | null = null;
		setState({ status: 'loading' });
		setDecodingWhole('idle');
		void (async () => {
			const pinned = await openPinnedAttachmentBytes({ url, expectedSize: attachment.size, expectedVersion, actorId, characterId, plane, signal: controller.signal });
			const original = prefixCachedSource({ size: () => pinned.size, read: pinned.read });
			analysis = await analyzeSource(original);
			if (disposed) analysis.dispose();
			else setState({ status: 'ready', analysis, original });
		})().catch((error) => {
			if (!disposed) setState({ status: 'error', changed: error instanceof AttachmentBytesChanged });
		});
		return () => {
			disposed = true;
			controller.abort();
			analysis?.dispose();
		};
	}, [url, attachment.size, actorId, characterId, plane, expectedVersion, retry]);

	const ready = state.status === 'ready' ? state : null;
	const empty = attachment.size === 0 || ready?.analysis.decoded?.kind === 'empty';
	const presentation = ready ? present(ready.analysis, attachment, empty, ready.analysis.inner !== ready.original) : null;
	const views = presentation?.views ?? [];
	const preferred: View | undefined = preferences.startView === 'hex' && views.includes('hex') ? 'hex' : views[0];
	const active = view && views.includes(view) ? view : preferred;
	React.useEffect(() => {
		if (active && !visited.has(active)) setVisited((current) => new Set(current).add(active));
	}, [active, visited]);

	const decodeWhole = async () => {
		if (!ready) return;
		setDecodingWhole('busy');
		try {
			const analysis = await decodeWholeAnalysis(ready.analysis);
			setState((current) => (current === ready ? { ...ready, analysis } : current));
			setDecodingWhole('idle');
		} catch {
			setDecodingWhole('failed');
		}
	};

	const copy = async () => {
		const text = active === 'readable' && presentation?.readableText !== undefined ? presentation.readableText : contentRef.current?.querySelector('[data-file-preview-active] pre')?.textContent;
		if (!text) return;
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2000);
		} catch {
			setCopied(false);
		}
	};

	const name = attachment.title || attachment.filenamePreview || attachment.name;
	const wrap = preferences.wrap;
	// Hex dumps keep their columns; wrapping only applies to text views.
	const textView = !empty && (active === 'readable' || (active === 'source' && presentation?.sourceMode?.mode === 'text'));
	return (
		<Box
			role="region"
			aria-label={`Preview of ${name}`}
			aria-busy={state.status === 'loading' || decodingWhole === 'busy'}
			border={BORDER}
			borderRadius="var(--tt-radius-md, 12px)"
			background="var(--tt-card, #ffffff)"
			minW={0}
			overflow="hidden"
		>
			<Flex align="center" gap={2} px={3} py={1.5} borderBottom={state.status === 'ready' ? BORDER : undefined} wrap="wrap" minH="40px">
				<Text flex="1 1 160px" minW={0} fontSize="xs" color={MUTED} noOfLines={2} title={presentation?.label} data-file-preview-format>
					{presentation?.label || attachmentTypeLabel(attachment)}
				</Text>
				{state.status === 'loading' ? <Spinner size="xs" label="Opening file preview" color={MUTED} /> : null}
				{state.status === 'ready' ? (
					// Views and tools wrap together on narrow screens.
					<Flex gap={1} wrap="wrap" align="center" marginLeft="auto">
						{views.length > 1 ? (
							<Flex role="group" aria-label="Preview view" gap={1} wrap="wrap">
								{views.map((option) => (
									<Button
										key={option}
										size="xs"
										minH="28px"
										variant={option === active ? 'solid' : 'ghost'}
										aria-pressed={option === active}
										onClick={() => setView(option)}
									>
										{option === 'source' && presentation?.sourceMode?.mode === 'hex' ? 'Decoded bytes' : VIEW_LABEL[option]}
									</Button>
								))}
							</Flex>
						) : null}
						{textView ? (
							<IconButton
								size="xs"
								variant={wrap ? 'solid' : 'ghost'}
								aria-label="Wrap long lines"
								aria-pressed={wrap}
								title="Wrap long lines"
								icon={<WrapText size={14} />}
								onClick={() => writeFilePreviewPreferences({ wrap: !wrap })}
							/>
						) : null}
						{active !== 'structure' && !empty ? (
							<IconButton size="xs" variant="ghost" aria-label={copied ? 'Copied' : 'Copy shown text'} title={copied ? 'Copied' : 'Copy shown text'} icon={<Copy size={14} />} onClick={() => void copy()} />
						) : null}
					</Flex>
				) : null}
			</Flex>
			{state.status === 'error' ? (
				<Text role="alert" fontSize="sm" px={3} py={3}>
					{state.changed ? 'This file changed while it was opening.' : 'This file could not be previewed.'}{' '}
					<Button size="sm" variant="link" onClick={() => setRetry((count) => count + 1)}>
						Retry preview
					</Button>
				</Text>
			) : state.status === 'loading' ? (
				<Box minH="72px" />
			) : empty ? (
				<Text fontSize="sm" color={MUTED} px={3} py={3}>
					This file is empty.
				</Text>
			) : (
				<Box ref={contentRef}>
					{ready && ready.analysis.wholePending ? (
						<Flex align="center" gap={2} px={3} py={2} borderBottom={BORDER} wrap="wrap" fontSize="xs" color={MUTED}>
							<Text flex="1 1 200px">Decoding reads every byte of this file{ready.original.size() !== null ? ` (${formatAttachmentBytes(ready.original.size() as number)})` : ''}.</Text>
							<Button size="xs" variant="outline" isLoading={decodingWhole === 'busy'} loadingText="Decoding" onClick={() => void decodeWhole()}>
								Decode whole file
							</Button>
							{decodingWhole === 'failed' ? <Text role="alert">Decoding failed. Try again.</Text> : null}
						</Flex>
					) : null}
					{presentation && ready
						? (['readable', 'structure', 'source', 'hex'] as View[]).map((option) =>
								views.includes(option) && (visited.has(option) || option === active) ? (
									<Box key={option} hidden={option !== active} data-file-preview-active={option === active ? '' : undefined}>
										<ViewBody view={option} presentation={presentation} ready={ready} wrap={wrap} maxHeight={maxHeight} name={name} />
									</Box>
								) : null
						  )
						: null}
				</Box>
			)}
		</Box>
	);
}

function ViewBody({ view, presentation, ready, wrap, maxHeight, name }: {
	view: View;
	presentation: Presentation;
	ready: Extract<SessionState, { status: 'ready' }>;
	wrap: boolean;
	maxHeight: string;
	name: string;
}) {
	if (view === 'readable') {
		if (presentation.readableText !== undefined)
			return (
				<ScrollBox maxHeight={maxHeight} label={`${name} readable text`}>
					<TextBlock text={presentation.readableText} wrap={wrap} proportional={presentation.proportional} />
				</ScrollBox>
			);
		if (presentation.readablePaged) return <PagedBytes source={ready.analysis.inner} mode="text" encoding={presentation.readablePaged.encoding} bom={presentation.readablePaged.bom} wrap={wrap} maxHeight={maxHeight} label={`${name} text`} />;
		return null;
	}
	if (view === 'structure' && presentation.root)
		return (
			<ScrollBox maxHeight={maxHeight} label={`${name} structure`}>
				<DataTree root={presentation.root} />
			</ScrollBox>
		);
	if (view === 'source' && presentation.sourceMode)
		return presentation.sourceMode.mode === 'text' ? (
			<PagedBytes source={ready.analysis.inner} mode="text" encoding={presentation.sourceMode.encoding} bom={presentation.sourceMode.bom} wrap={wrap} maxHeight={maxHeight} label={`${name} source`} />
		) : (
			<PagedBytes source={ready.analysis.inner} mode="hex" wrap={false} maxHeight={maxHeight} label={`${name} decoded bytes`} />
		);
	if (view === 'hex') return <PagedBytes source={ready.original} mode="hex" wrap={false} maxHeight={maxHeight} label={`${name} bytes`} />;
	return null;
}

const ScrollBox = ({ children, maxHeight, label }: { children: React.ReactNode; maxHeight: string; label: string }) => (
	<Box role="group" maxH={maxHeight} overflow="auto" px={3} py={2.5} tabIndex={0} aria-label={label} sx={{ overscrollBehavior: 'contain' }}>
		{children}
	</Box>
);

const TextBlock = ({ text, wrap, proportional }: { text: string; wrap: boolean; proportional?: boolean }) => (
	<Box
		as="pre"
		m={0}
		fontFamily={proportional ? 'inherit' : MONO}
		fontSize={proportional ? '15px' : '12.5px'}
		lineHeight={proportional ? 1.6 : 1.55}
		color="var(--tt-ink, #16161a)"
		whiteSpace={wrap ? 'pre-wrap' : 'pre'}
		overflowWrap={wrap ? 'anywhere' : 'normal'}
	>
		{text}
	</Box>
);

type PagerState = { pages: string[]; next: number; done: boolean; loading: boolean; error: boolean };

/** Reads a byte layer forward in presentation batches and renders it as text
 * (streaming decode, so a character split across batches stays whole) or as a
 * hex dump. */
function PagedBytes({ source, mode, encoding = 'utf-8', bom = 0, wrap, maxHeight, label }: {
	source: ByteSource;
	mode: 'text' | 'hex';
	encoding?: TextEncodingName;
	bom?: number;
	wrap: boolean;
	maxHeight: string;
	label: string;
}) {
	const [state, setState] = React.useState<PagerState>({ pages: [], next: mode === 'text' ? bom : 0, done: false, loading: false, error: false });
	const decoder = React.useRef<TextDecoder | null>(null);
	const mounted = React.useRef(true);
	const busy = React.useRef(false);
	const stateRef = React.useRef(state);
	stateRef.current = state;
	React.useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const load = React.useCallback(async () => {
		if (busy.current) return;
		busy.current = true;
		setState((current) => ({ ...current, loading: true, error: false }));
		try {
			const start = stateRef.current.next;
			const step = mode === 'text' ? TEXT_PAGE_BYTES : HEX_PAGE_BYTES;
			const bytes = await source.read(start, start + step);
			const size = source.size();
			const done = bytes.length < step || (size !== null && start + bytes.length >= size);
			let page: string;
			if (mode === 'text') {
				decoder.current ??= new TextDecoder(encoding);
				page = decoder.current.decode(bytes, { stream: !done });
			} else page = hexDump(bytes, start);
			if (mounted.current) setState((current) => ({ pages: [...current.pages, mode === 'hex' && current.pages.length ? `\n${page}` : page], next: start + bytes.length, done, loading: false, error: false }));
		} catch {
			if (mounted.current) setState((current) => ({ ...current, loading: false, error: true }));
		} finally {
			busy.current = false;
		}
	}, [source, mode, encoding]);
	React.useEffect(() => {
		void load();
	}, [load]);
	const size = source.size();
	return (
		<Box>
			<ScrollBox maxHeight={maxHeight} label={label}>
				{state.pages.length ? (
					<Box
						as="pre"
						m={0}
						fontFamily={MONO}
						fontSize="12.5px"
						lineHeight={1.55}
						color="var(--tt-ink, #16161a)"
						whiteSpace={wrap ? 'pre-wrap' : 'pre'}
						overflowWrap={wrap ? 'anywhere' : 'normal'}
					>
						{state.pages.map((page, index) => (
							<React.Fragment key={index}>{page}</React.Fragment>
						))}
					</Box>
				) : (
					<Flex minH="48px" align="center">
						{state.loading ? <Spinner size="xs" label="Reading file contents" color={MUTED} /> : null}
					</Flex>
				)}
			</ScrollBox>
			{state.error || (state.pages.length && (!state.done || state.loading)) ? (
				<Flex align="center" gap={2} px={3} py={1.5} borderTop={BORDER} fontSize="xs" color={MUTED} wrap="wrap">
					<Text flex="1 1 160px">
						{state.error
							? 'This part of the file could not be read.'
							: `Showing ${formatAttachmentBytes(state.next)}${size !== null ? ` of ${formatAttachmentBytes(size)}` : ''}`}
					</Text>
					{state.loading ? <Spinner size="xs" label="Reading more of the file" /> : null}
					{!state.loading && (state.error || !state.done) ? (
						<Button size="xs" variant="outline" onClick={() => void load()}>
							{state.error ? 'Retry' : 'Show more'}
						</Button>
					) : null}
				</Flex>
			) : null}
		</Box>
	);
}

// ------------------------------------------------------------------ tree

function DataTree({ root }: { root: DataNode }) {
	return (
		<Box role="tree" aria-label="Decoded structure" fontFamily={MONO} fontSize="12.5px" lineHeight={1.5} minW={0}>
			<TreeRow name="root" node={root} depth={0} initiallyOpen />
		</Box>
	);
}

const childrenOf = (node: DataNode): Array<[string, DataNode]> =>
	node.kind === 'list' ? node.items.map((item, index) => [String(index), item]) : node.kind === 'map' ? node.entries : [];

function TreeRow({ name, node, depth, initiallyOpen = false }: { name: string; node: DataNode; depth: number; initiallyOpen?: boolean }) {
	const container = node.kind === 'list' || node.kind === 'map';
	const [open, setOpen] = React.useState(initiallyOpen);
	const [shown, setShown] = React.useState(TREE_BATCH);
	const [expanded, setExpanded] = React.useState(false);
	const children = React.useMemo(() => (open && container ? childrenOf(node) : []), [open, container, node]);
	const longText = node.kind === 'string' && (node.value.length > 160 || node.value.includes('\n'));
	const indent = `${Math.min(depth, 16) * 14}px`;
	return (
		<Box role="treeitem" aria-expanded={container ? open : undefined} aria-level={depth + 1} minW={0}>
			<Flex
				as={container ? 'button' : 'div'}
				{...(container ? { type: 'button', onClick: () => setOpen((value) => !value) } : {})}
				align="baseline"
				gap={1.5}
				width="100%"
				textAlign="left"
				pl={indent}
				py={0.5}
				borderRadius="6px"
				_hover={container ? { background: 'var(--tt-surface-alt, #f5f5f7)' } : undefined}
				minW={0}
			>
				<Box as="span" flexShrink={0} width="14px" color={MUTED} aria-hidden>
					{container ? open ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
				</Box>
				<Text as="span" color="var(--tt-link, #2f8fd6)" flexShrink={0} maxW="45%" noOfLines={1}>
					{name}
				</Text>
				<Text as="span" color={MUTED} flexShrink={0}>
					:
				</Text>
				<Text as="span" color="var(--tt-ink, #16161a)" minW={0} overflowWrap="anywhere">
					{nodeSummary(node)}
				</Text>
			</Flex>
			{longText && node.kind === 'string' ? (
				<Box pl={`calc(${indent} + 20px)`}>
					<Button size="xs" variant="link" onClick={() => setExpanded((value) => !value)}>
						{expanded ? 'Hide full text' : 'Show full text'}
					</Button>
					{expanded ? <TextBlock text={node.value} wrap /> : null}
				</Box>
			) : null}
			{node.kind === 'data' && node.bytes.length ? <DataBytes bytes={node.bytes} indent={indent} /> : null}
			{open && container ? (
				<Box role="group">
					{children.slice(0, shown).map(([key, child]) => (
						<TreeRow key={key} name={key} node={child} depth={depth + 1} />
					))}
					{children.length > shown ? (
						<Box pl={`calc(${indent} + 34px)`} py={1}>
							<Button size="xs" variant="outline" onClick={() => setShown((count) => count + TREE_BATCH)}>
								Show {Math.min(TREE_BATCH, children.length - shown).toLocaleString()} more of {(children.length - shown).toLocaleString()}
							</Button>
						</Box>
					) : null}
				</Box>
			) : null}
		</Box>
	);
}

// Embedded bytes often hold another archive (nested NSKeyedArchiver data);
// decode them in place on request.
function DataBytes({ bytes, indent }: { bytes: Uint8Array; indent: string }) {
	const [decoded, setDecoded] = React.useState<DecodedFile | 'busy' | 'failed' | null>(null);
	const source = React.useMemo(() => memorySource(bytes), [bytes]);
	return (
		<Box pl={`calc(${indent} + 20px)`} py={0.5} minW={0}>
			{decoded === null || decoded === 'failed' ? (
				<Button
					size="xs"
					variant="link"
					onClick={() => {
						setDecoded('busy');
						decodeEncodedBytes(bytes).then(setDecoded, () => setDecoded('failed'));
					}}
				>
					{decoded === 'failed' ? 'Decoding failed — retry' : 'Decode bytes'}
				</Button>
			) : decoded === 'busy' ? (
				<Spinner size="xs" label="Decoding embedded bytes" />
			) : (
				<Box border={BORDER} borderRadius="8px" my={1} minW={0} overflow="hidden">
					<Text fontSize="11px" color={MUTED} px={2} py={1} borderBottom={BORDER}>
						{decoded.kind === 'binary' ? [...decoded.layers, 'Binary data'].join(' › ') : decoded.kind === 'empty' ? 'Empty' : [...decoded.layers, decoded.format].join(' › ')}
					</Text>
					{decoded.kind === 'structured' || (decoded.kind === 'text' && decoded.root) ? (
						<Box px={2} py={1}>
							<DataTree root={(decoded as { root: DataNode }).root} />
						</Box>
					) : decoded.kind === 'text' ? (
						<Box px={2} py={1}>
							<TextBlock text={decoded.readable ?? decoded.text} wrap />
						</Box>
					) : decoded.kind === 'binary' ? (
						<PagedBytes source={source} mode="hex" wrap={false} maxHeight="240px" label="Embedded bytes" />
					) : null}
				</Box>
			)}
		</Box>
	);
}
