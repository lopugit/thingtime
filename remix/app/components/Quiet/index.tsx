import React from 'react';
import { Box } from '@chakra-ui/react';
import { ChevronRight } from 'lucide-react';

import { quietStyle, quietSx } from '~/theme/quiet';
import type { QuietPart } from '~/theme/quiet';

// The React face of the quiet-surface recipes (~/theme/quiet). Product code
// and the design-system stories render these same components, so a screen
// built from them stays inside the budget documented at /docs/design-system.
// They add no styling of their own: every declaration comes from QUIET.

type Overrides = QuietPart;

/** A screen, sheet or panel body: the one place horizontal padding is applied. */
export const QuietRegion = (props: { css?: Overrides; children: React.ReactNode }) => (
	<div style={quietStyle('region', props.css)}>{props.children}</div>
);

/** A labelled run of rows. Spacing and a label, never another box. */
export const QuietSection = (props: { label?: React.ReactNode; css?: Overrides; children: React.ReactNode }) => (
	<section style={quietStyle('section', props.css)}>
		{props.label && <h3 style={quietStyle('sectionLabel')}>{props.label}</h3>}
		{props.children}
	</section>
);

export const QuietCopy = (props: { title: React.ReactNode; hint?: React.ReactNode }) => (
	<span style={quietStyle('rowCopy')}>
		<span style={quietStyle('rowTitle')}>{props.title}</span>
		{props.hint && <span style={quietStyle('rowHint')}>{props.hint}</span>}
	</span>
);

/** A static row: the hairline goes on every row but the first. */
export const QuietRow = (props: { first?: boolean; css?: Overrides; children: React.ReactNode }) => (
	<div style={quietStyle('row', !props.first && 'rowDivider', props.css)}>{props.children}</div>
);

/** A pressable row. The hairline sits on the wrapper so the hover wash keeps its radius. */
export const QuietRowAction = (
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

export const QuietChevron = (props: { open?: boolean }) => (
	<ChevronRight aria-hidden="true" style={quietStyle('chevron', props.open && 'chevronOpen')} />
);

/**
 * The disclosure row: a real button with aria-expanded, a trailing chevron,
 * and a body with no extra inset. Uncontrolled by default; pass `open` and
 * `onToggle` to control it. The body stays mounted while closed so form state
 * survives, as a native <details> would keep it.
 */
export const QuietDisclosure = (props: {
	first?: boolean;
	title: React.ReactNode;
	hint?: React.ReactNode;
	defaultOpen?: boolean;
	open?: boolean;
	onToggle?: (open: boolean) => void;
	children: React.ReactNode;
}) => {
	const [inner, setInner] = React.useState(Boolean(props.defaultOpen));
	const open = props.open ?? inner;
	const bodyId = React.useId();
	return (
		<div style={props.first ? undefined : quietStyle('rowDivider')}>
			<Box
				as="button"
				type="button"
				aria-expanded={open}
				aria-controls={bodyId}
				onClick={() => {
					setInner(!open);
					props.onToggle?.(!open);
				}}
				sx={quietSx('disclosure')}
			>
				<QuietCopy title={props.title} hint={props.hint} />
				<QuietChevron open={open} />
			</Box>
			<div id={bodyId} hidden={!open} style={open ? quietStyle('disclosureBody') : undefined}>
				{props.children}
			</div>
		</div>
	);
};

export type QuietButtonWeight = 'buttonPrimary' | 'buttonQuiet' | 'buttonPlain' | 'buttonPlainDanger' | 'buttonAside' | 'buttonDanger';

export const QuietButton = (
	props: { weight: QuietButtonWeight; css?: Overrides; children: React.ReactNode } & Omit<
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

export const QuietChip = (props: { css?: Overrides; children: React.ReactNode }) => (
	<span data-quiet-chip style={quietStyle('chip', props.css)}>
		{props.children}
	</span>
);
