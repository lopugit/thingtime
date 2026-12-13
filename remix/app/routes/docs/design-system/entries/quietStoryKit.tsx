import React from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';
import { ChevronRight } from 'lucide-react';

import { QUIET, QUIET_BUDGET, quietStyle, quietSx } from '~/theme/quiet';
import type { QuietPart } from '~/theme/quiet';

// Shared kit for the quiet-surfaces stories: a phone-width frame that MEASURES
// whatever is rendered inside it, the "before" style constants copied from the
// block files the screenshots came from, and thin React wrappers over the
// QUIET recipes. Nothing here restyles a recipe: the "after" examples are the
// recipes, so a change in ~/theme/quiet repaints every story.

export const MONO = 'var(--tt-font-mono, ui-monospace, Menlo, monospace)';

// --- measuring -------------------------------------------------------------

export type SurfaceAudit = {
	/** Elements drawn with a border on all four sides (cards, outlined buttons, ringed chips). */
	borderedBoxes: number;
	/** How many framed containers sit between the screen edge and the most nested content. */
	frameDepth: number;
	/** Furthest any text starts from the screen's left edge, in px. */
	textInset: number;
	/** Disclosure triangles drawn by the browser. */
	nativeMarkers: number;
};

const CONTROL_SELECTOR = 'button, input, select, textarea, a, summary, [data-quiet-chip]';

const visible = (color: string) => Boolean(color) && color !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(color);

const isBorderedBox = (style: CSSStyleDeclaration) =>
	(['Top', 'Right', 'Bottom', 'Left'] as const).every(
		(side) =>
			parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none' && visible(style[`border${side}Color`])
	);

/** Count the chrome a rendered surface actually draws. Reads layout, changes nothing. */
export const auditSurface = (screen: HTMLElement): SurfaceAudit => {
	const screenBox = screen.getBoundingClientRect();
	// measure from inside the screen's own bezel
	const screenLeft = screenBox.left + screen.clientLeft;
	const screenFill = getComputedStyle(screen).backgroundColor;
	const frames = new Set<Element>();
	let borderedBoxes = 0;
	let textInset = 0;
	let nativeMarkers = 0;
	const leaves: Array<{ element: HTMLElement; box: DOMRect }> = [];

	for (const element of Array.from(screen.querySelectorAll<HTMLElement>('*'))) {
		if (element.closest('[data-quiet-audit-skip]')) continue;
		const style = getComputedStyle(element);
		if (style.display === 'none' || style.visibility === 'hidden') continue;
		const box = element.getBoundingClientRect();
		if (!box.width || !box.height) continue;
		const bordered = isBorderedBox(style);
		if (bordered) borderedBoxes += 1;
		if (element.tagName === 'SUMMARY' && style.display === 'list-item' && style.listStyleType !== 'none') nativeMarkers += 1;

		const control = element.closest(CONTROL_SELECTOR);
		// a frame is a wide container the eye reads as a box: a full border, or a
		// fill that differs from the screen behind it. Controls and narrow tiles
		// (icons, chips) are not containers.
		const filled = visible(style.backgroundColor) && style.backgroundColor !== screenFill;
		if (!control && element.childElementCount > 0 && box.width >= screenBox.width * 0.5 && (bordered || filled)) frames.add(element);

		const ownText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
		// text in a full-width control (a row, a summary) starts a line; a label
		// centred in a button or chip does not
		const rowControl = control && !/^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName) && control.getBoundingClientRect().width >= screenBox.width * 0.5;
		if (ownText && (!control || rowControl)) leaves.push({ element, box });
	}

	// the inset that matters is where a LINE starts: text in a column that has
	// another column to its left (an icon, its own label) is not indented, it
	// is just second. Walk up to the screen looking for such a sibling.
	const besideSomething = (leaf: HTMLElement) => {
		for (let node: HTMLElement | null = leaf; node && node !== screen; node = node.parentElement) {
			const box = node.getBoundingClientRect();
			for (let before = node.previousElementSibling; before; before = before.previousElementSibling) {
				const other = before.getBoundingClientRect();
				if (other.width && other.right <= box.left + 1 && Math.min(other.bottom, box.bottom) - Math.max(other.top, box.top) > 2) return true;
			}
		}
		return false;
	};
	for (const leaf of leaves) {
		const inset = leaf.box.left - screenLeft;
		// right-aligned text (a trailing chip, a value) is not an indent either
		if (inset < screenBox.width / 2 && !besideSomething(leaf.element)) textInset = Math.max(textInset, Math.round(inset));
	}

	let frameDepth = 0;
	for (const frame of frames) {
		let depth = 1;
		for (let parent = frame.parentElement; parent && parent !== screen; parent = parent.parentElement) {
			if (frames.has(parent)) depth += 1;
		}
		frameDepth = Math.max(frameDepth, depth);
	}

	return { borderedBoxes, frameDepth, textInset, nativeMarkers };
};

const AUDIT_ROWS: Array<{ key: keyof SurfaceAudit; label: string; unit?: string; budget: number }> = [
	{ key: 'borderedBoxes', label: 'Bordered boxes', budget: QUIET_BUDGET.framesPerRegion },
	{ key: 'frameDepth', label: 'Frame depth', budget: QUIET_BUDGET.framesPerRegion },
	{ key: 'textInset', label: 'Deepest text inset', unit: 'px', budget: QUIET_BUDGET.textInsetPx },
	{ key: 'nativeMarkers', label: 'Native carets', budget: QUIET_BUDGET.outlinedControls }
];

const AuditReadout = ({ audit }: { audit: SurfaceAudit | null }) => (
	<Box data-quiet-audit-skip maxWidth="360px" width="100%">
		{AUDIT_ROWS.map((row, index) => {
			const value = audit ? audit[row.key] : null;
			const over = value !== null && value > row.budget;
			return (
				<Flex
					key={row.key}
					alignItems="baseline"
					justifyContent="space-between"
					columnGap={3}
					paddingY="6px"
					borderTop={index === 0 ? 'none' : '1px solid'}
					borderColor="var(--tt-border-light, #f0f0f2)"
				>
					<Text fontSize="13px" color="var(--tt-text, #5a5a66)">
						{row.label}
					</Text>
					<Text
						fontFamily={MONO}
						fontSize="12px"
						fontWeight={600}
						color={over ? 'var(--tt-danger, #d6455a)' : 'var(--tt-ink, #16161a)'}
						data-quiet-audit={row.key}
						data-quiet-audit-value={value ?? ''}
					>
						{value === null ? '…' : `${value}${row.unit || ''}`}
						<Text as="span" fontWeight={400} color="var(--tt-muted, #9a9aa6)">
							{` · budget ${row.budget}${row.unit || ''}${value === null ? '' : over ? ' · over' : ' · within'}`}
						</Text>
					</Text>
				</Flex>
			);
		})}
	</Box>
);

/**
 * A 360px screen with a live audit under it. `scrim` paints the dimmed page a
 * sheet floats over. The numbers are measured from the rendered children on
 * every change, never typed in.
 */
export const PhoneFrame = (props: { label: string; scrim?: boolean; minHeight?: string; children: React.ReactNode }) => {
	const screenRef = React.useRef<HTMLDivElement>(null);
	const [audit, setAudit] = React.useState<SurfaceAudit | null>(null);

	React.useEffect(() => {
		const screen = screenRef.current;
		if (!screen) return undefined;
		let frame = 0;
		const measure = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => setAudit(auditSurface(screen)));
		};
		measure();
		const mutations = new MutationObserver(measure);
		mutations.observe(screen, { attributes: true, childList: true, subtree: true });
		const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
		resize?.observe(screen);
		// theme switches rewrite the --tt-* vars on <html>
		const theme = new MutationObserver(measure);
		theme.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
		return () => {
			cancelAnimationFrame(frame);
			mutations.disconnect();
			resize?.disconnect();
			theme.disconnect();
		};
	}, []);

	return (
		<Flex flexDirection="column" rowGap={3} minWidth={0} alignItems="flex-start">
			<Text
				fontFamily={MONO}
				fontSize="10px"
				fontWeight={600}
				letterSpacing="0.08em"
				textTransform="uppercase"
				color="var(--tt-muted, #9a9aa6)"
			>
				{props.label}
			</Text>
			<Box
				ref={screenRef}
				data-quiet-screen
				position="relative"
				display="flex"
				flexDirection="column"
				justifyContent={props.scrim ? 'flex-end' : 'flex-start'}
				width="100%"
				maxWidth="360px"
				minHeight={props.minHeight || '0'}
				overflow="hidden"
				background={props.scrim ? 'rgba(22, 22, 26, 0.4)' : 'var(--tt-page-bg, #ffffff)'}
				border="1px solid var(--tt-border, #ececef)"
				borderRadius="20px"
				color="var(--tt-ink, #16161a)"
				fontSize="15px"
				lineHeight="22px"
				whiteSpace="normal"
			>
				{props.children}
			</Box>
			<AuditReadout audit={audit} />
		</Flex>
	);
};

// --- "before": the locals every block file used to redefine -----------------
// Copied from components/Passwords/*Blocks.ts (`surface`, `control`, `badge`,
// `section`). Kept here only so the stories can show what the recipes replace.

export const BEFORE = {
	surface: {
		border: '1px solid var(--tt-border, #ddd)',
		borderRadius: '12px',
		background: 'var(--tt-card, white)',
		minWidth: 0
	},
	control: {
		padding: '8px 12px',
		border: '1px solid var(--tt-border, #ddd)',
		borderRadius: '8px',
		background: 'var(--tt-surface, white)',
		color: 'inherit',
		font: 'inherit',
		minWidth: 0,
		maxWidth: '100%',
		minHeight: '44px',
		boxSizing: 'border-box'
	},
	badge: {
		padding: '2px 8px',
		border: '1px solid var(--tt-border, #ddd)',
		borderRadius: '999px',
		fontSize: '12px',
		fontWeight: 600,
		lineHeight: '18px',
		whiteSpace: 'nowrap'
	},
	summary: { minHeight: '44px', padding: '10px 12px', cursor: 'pointer', boxSizing: 'border-box', lineHeight: '24px' },
	sectionBody: { display: 'grid', gap: '12px', padding: '4px 12px 14px' }
} as const satisfies Record<string, React.CSSProperties>;

// --- "after": thin wrappers over the recipes -------------------------------

type Overrides = QuietPart;

export const QRegion = (props: { css?: Overrides; children: React.ReactNode }) => (
	<div style={quietStyle('region', props.css)}>{props.children}</div>
);

export const QSection = (props: { label?: string; children: React.ReactNode }) => (
	<section style={quietStyle('section')}>
		{props.label && <h3 style={quietStyle('sectionLabel')}>{props.label}</h3>}
		{props.children}
	</section>
);

export const QCopy = (props: { title: React.ReactNode; hint?: React.ReactNode }) => (
	<span style={quietStyle('rowCopy')}>
		<span style={quietStyle('rowTitle')}>{props.title}</span>
		{props.hint && <span style={quietStyle('rowHint')}>{props.hint}</span>}
	</span>
);

/** A static row: the hairline goes on every row but the first. */
export const QRow = (props: { first?: boolean; css?: Overrides; children: React.ReactNode }) => (
	<div style={quietStyle('row', !props.first && 'rowDivider', props.css)}>{props.children}</div>
);

/** A pressable row. The hairline sits on the wrapper so the hover wash keeps its radius. */
export const QRowAction = (
	props: { first?: boolean; children: React.ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'style'>
) => {
	const { first, children, ...button } = props;
	return (
		<div style={first ? undefined : quietStyle('rowDivider')}>
			<Box as="button" type="button" sx={quietSx('rowAction')} {...button}>
				{children}
			</Box>
		</div>
	);
};

export const QChevron = (props: { open?: boolean }) => (
	<ChevronRight aria-hidden="true" style={quietStyle('chevron', props.open && 'chevronOpen')} />
);

/** The disclosure row: a real button with aria-expanded, a trailing chevron, and a body with no extra inset. */
export const QDisclosure = (props: {
	first?: boolean;
	title: string;
	hint?: string;
	defaultOpen?: boolean;
	children: React.ReactNode;
}) => {
	const [open, setOpen] = React.useState(Boolean(props.defaultOpen));
	const bodyId = React.useId();
	return (
		<div style={props.first ? undefined : quietStyle('rowDivider')}>
			<Box
				as="button"
				type="button"
				aria-expanded={open}
				aria-controls={bodyId}
				onClick={() => setOpen((value) => !value)}
				sx={quietSx('disclosure')}
			>
				<QCopy title={props.title} hint={props.hint} />
				<QChevron open={open} />
			</Box>
			<div id={bodyId} hidden={!open} style={open ? quietStyle('disclosureBody') : undefined}>
				{props.children}
			</div>
		</div>
	);
};

type ButtonWeight = 'buttonPrimary' | 'buttonQuiet' | 'buttonPlain' | 'buttonPlainDanger' | 'buttonDanger';

export const QButton = (
	props: { weight: ButtonWeight; css?: Overrides; children: React.ReactNode } & Omit<
		React.ButtonHTMLAttributes<HTMLButtonElement>,
		'style'
	>
) => {
	const { weight, css, children, ...button } = props;
	return (
		<Box as="button" type="button" sx={quietSx(weight, css)} {...button}>
			{children}
		</Box>
	);
};

export const QChip = (props: { css?: Overrides; children: React.ReactNode }) => (
	<span data-quiet-chip style={quietStyle('chip', props.css)}>
		{props.children}
	</span>
);

/** The square icon tile both versions share, so the comparison is about chrome and not artwork. */
export const IconTile = (props: { glyph: string; size?: number; tint?: string }) => {
	const size = props.size || 40;
	return (
		<span
			aria-hidden="true"
			style={{
				display: 'grid',
				placeItems: 'center',
				flexShrink: 0,
				width: `${size}px`,
				height: `${size}px`,
				borderRadius: `${Math.round(size * 0.28)}px`,
				background: props.tint || 'var(--tt-surface-alt, #f5f5f7)',
				fontSize: `${Math.round(size * 0.5)}px`,
				lineHeight: 1
			}}
		>
			{props.glyph}
		</span>
	);
};

/** Before / after side by side, stacking below the two-phone width. */
export const Compare = (props: { children: React.ReactNode }) => (
	<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 300px), 1fr))" gap={6} alignItems="start">
		{props.children}
	</Box>
);

/** A recipe's declarations, read live from the const. */
export const RecipeTable = (props: { recipe: keyof typeof QUIET }) => (
	<Box>
		{Object.entries(QUIET[props.recipe]).map(([key, value], index) => (
			<Box
				key={key}
				display="grid"
				gridTemplateColumns="minmax(96px, 132px) 1fr"
				columnGap={3}
				paddingY="5px"
				borderTop={index === 0 ? 'none' : '1px solid'}
				borderColor="var(--tt-border-light, #f0f0f2)"
			>
				<Text fontFamily={MONO} fontSize="11px" fontWeight={600} color="var(--tt-ink, #16161a)">
					{key}
				</Text>
				<Text fontFamily={MONO} fontSize="11px" color="var(--tt-text, #5a5a66)" overflowWrap="anywhere">
					{value}
				</Text>
			</Box>
		))}
	</Box>
);
