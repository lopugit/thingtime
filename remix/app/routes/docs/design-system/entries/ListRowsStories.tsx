import React from 'react';
import { Box } from '@chakra-ui/react';
import { Check, ChevronDown } from 'lucide-react';

import { rangeSelectionInput, reducePageSelection } from '~/components/Actions/localUiAction';
import type { PageSelection } from '~/components/Actions/localUiAction';
import { quietStyle } from '~/theme/quiet';
import type { QuietCss } from '~/theme/quiet';
import type { DesignSystemStory } from '../ThingContextMenuStories';
import {
	BEFORE,
	Compare,
	IconTile,
	PhoneFrame,
	QButton,
	QChevron,
	QChip,
	QCopy,
	QRegion,
	QRow,
	QRowAction,
	QSection,
	RecipeTable
} from './quietStoryKit';

// Live stories for the List rows entry: the passwords list as cards and as
// rows, the row's anatomy, and chips without rings.

const POSITIVE_CHIP: QuietCss = { background: 'var(--tt-positive-soft, rgba(88, 202, 112, 0.14))', color: 'var(--tt-ink, #16161a)' };

const ITEMS: Array<{ glyph: string; title: string; account: string; chip?: { label: string; css?: QuietCss } }> = [
	{ glyph: '📶', title: 'Home Wi-Fi', account: 'homewifi@example.invalid', chip: { label: 'Family', css: POSITIVE_CHIP } },
	{ glyph: '🖨️', title: 'Office printer', account: 'printer-admin', chip: { label: 'Shared' } },
	{ glyph: '📈', title: 'Analytics', account: 'analytics@example.invalid' }
];

const PasswordListBefore = () => (
	<div style={{ display: 'grid', gap: '16px', padding: '16px' }}>
		<div style={{ ...BEFORE.surface, display: 'grid', gap: '10px', padding: '16px' }}>
			<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
				<IconTile glyph="🔑" size={36} />
				<h2 style={{ margin: 0, fontSize: '20px', fontWeight: 650 }}>Passkeys</h2>
			</div>
			<p style={{ margin: 0 }}>Create and save passkeys with Thingtime when a website or app asks you to register one.</p>
			<div>
				<button type="button" style={BEFORE.control}>
					Set up passkeys
				</button>
			</div>
		</div>
		<div style={{ display: 'grid', gap: '6px' }}>
			<span style={{ fontSize: '13px', fontWeight: 600 }}>Vault</span>
			<div style={{ display: 'flex', gap: '8px' }}>
				<select aria-label="Vault" style={{ ...BEFORE.control, flex: 1 }}>
					<option>🗂️ All items</option>
				</select>
				<button type="button" style={BEFORE.control}>
					New vault
				</button>
			</div>
		</div>
		<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
			<IconTile glyph="🗂️" size={44} />
			<div style={{ display: 'grid', gap: '2px' }}>
				<h2 style={{ margin: 0, fontSize: '20px', fontWeight: 650, lineHeight: 1.25 }}>All items</h2>
				<p style={{ margin: 0, fontSize: '13px' }}>Everything you can open, in every vault.</p>
			</div>
		</div>
		<label style={{ display: 'grid', gap: '6px' }}>
			<span>Search passwords</span>
			<input placeholder="Search all password titles" style={{ ...BEFORE.control, width: '100%' }} />
		</label>
		<label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
			<span>Sort passwords</span>
			<select style={BEFORE.control}>
				<option>Title</option>
			</select>
		</label>
		{ITEMS.map((item) => (
			<div key={item.title} style={{ ...BEFORE.surface, display: 'grid', gap: '8px', padding: '16px' }}>
				<div style={{ display: 'flex', gap: '12px' }}>
					<IconTile glyph={item.glyph} size={36} />
					<div style={{ display: 'grid', gap: '2px', minWidth: 0 }}>
						<strong>{item.title}</strong>
						<span style={{ fontSize: '14px', overflowWrap: 'anywhere' }}>{item.account}</span>
						<span style={{ fontSize: '12px' }}>login</span>
					</div>
				</div>
				{item.chip && (
					<div style={{ justifySelf: 'end' }}>
						<span style={BEFORE.badge}>{item.chip.label}</span>
					</div>
				)}
			</div>
		))}
	</div>
);

const PasswordListAfter = () => (
	<QRegion css={{ gap: '12px', 'padding-block': '8px 16px' }}>
		<div style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '48px' }}>
			<QButton
				weight="buttonPlain"
				aria-haspopup="menu"
				aria-label="Vault: All items"
				css={{ gap: '6px', 'margin-inline-start': '-8px', 'font-size': '20px', 'font-weight': '650', 'line-height': '28px' }}
			>
				All items
				<ChevronDown aria-hidden="true" size={18} color="var(--tt-text, #5a5a66)" />
			</QButton>
			<span style={{ flex: 1 }} />
			<QButton weight="buttonPlain" css={{ 'margin-inline-end': '-8px' }}>
				New vault
			</QButton>
		</div>
		<div style={{ display: 'flex', gap: '8px' }}>
			<input type="search" aria-label="Search passwords" placeholder="Search" style={quietStyle('field', { flex: '1 1 0' })} />
			<select aria-label="Sort passwords" style={quietStyle('field', { width: 'auto', flex: '0 0 auto' })}>
				<option>Title</option>
				<option>Recently used</option>
			</select>
		</div>
		<QSection>
			{ITEMS.map((item, index) => (
				<QRowAction key={item.title} first={index === 0}>
					<IconTile glyph={item.glyph} size={36} />
					<QCopy title={item.title} hint={item.account} />
					{item.chip && <QChip css={item.chip.css}>{item.chip.label}</QChip>}
				</QRowAction>
			))}
			<QRow>
				<IconTile glyph="🔑" size={36} />
				<QCopy title="Passkeys" hint="Save a passkey when a site asks for one." />
				<QButton weight="buttonQuiet">Set up</QButton>
			</QRow>
		</QSection>
	</QRegion>
);

const PasswordListStory = () => (
	<Compare>
		<PhoneFrame label="Before · as shipped">
			<PasswordListBefore />
		</PhoneFrame>
		<PhoneFrame label="After · quiet recipes">
			<PasswordListAfter />
		</PhoneFrame>
	</Compare>
);

// --- row anatomy ------------------------------------------------------------

const AnatomyStory = () => (
	<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 300px), 1fr))" gap={6} alignItems="start" color="var(--tt-ink, #16161a)">
		<Box maxWidth="360px">
			<QSection label="Trailing slot: one of these">
				<QRowAction first>
					<IconTile glyph="🖨️" size={36} />
					<QCopy title="Office printer" hint="A chip, when the row has a status" />
					<QChip>Shared</QChip>
				</QRowAction>
				<QRowAction>
					<IconTile glyph="👥" size={36} />
					<QCopy title="People & groups" hint="A chevron, when the row opens something" />
					<QChevron />
				</QRowAction>
				<QRow>
					<IconTile glyph="🔑" size={36} />
					<QCopy title="Passkeys" hint="A quiet button, when the row has one action" />
					<QButton weight="buttonQuiet">Set up</QButton>
				</QRow>
				<QRow>
					<span style={quietStyle('rowHint', { flex: '0 0 96px' })}>Owner</span>
					<span style={quietStyle('rowTitle')}>Alice</span>
				</QRow>
			</QSection>
		</Box>
		<Box minWidth={0}>
			<RecipeTable recipe="rowAction" />
		</Box>
	</Box>
);

// --- selecting rows ---------------------------------------------------------

const VISITS = ['Harbour Road 12', 'Mill Lane 4', 'Station Street 31', 'Orchard Close 7', 'Bridge Row 2', 'Garden Walk 19'];
const visitInput = (value: string) => ({ op: 'toggle-member' as const, scope: 'page' as const, key: 'visits', value });
const VISIT_ROWS = VISITS.map((value) => JSON.stringify({ ...visitInput(value), range: true }));

// The same reducer and range as a Builder list with range: true.
const SelectRowsStory = () => {
	const [selection, setSelection] = React.useState<PageSelection>({});
	const picked = selection.visits?.items ?? [];
	const change = (input: Record<string, unknown>) => setSelection((current) => reducePageSelection(current, { key: 'visits', ...input }));
	return (
		<PhoneFrame label="Tick, Shift click, Select all">
			<QRegion css={{ gap: '8px', 'padding-block': '8px 16px' }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '48px' }}>
					<span role="status" style={quietStyle('rowTitle', { flex: '1 1 0' })}>{picked.length ? `${picked.length} selected` : 'Visits'}</span>
					<QButton weight="buttonPlain" onClick={() => change({ op: 'set-members', values: picked.length ? [] : VISITS })}>{picked.length ? 'Clear' : 'Select all'}</QButton>
					{picked.length > 0 && <QButton weight="buttonPrimary" onClick={() => change({ op: 'clear-selection' })}>Done</QButton>}
				</div>
				<QSection>
					{VISITS.map((visit, index) => {
						const on = picked.includes(visit);
						return (
							<QRowAction key={visit} first={index === 0} aria-pressed={on} onMouseDown={(event) => event.shiftKey && event.preventDefault()} onClick={(event) => change(event.shiftKey ? rangeSelectionInput(visitInput(visit), VISIT_ROWS, selection) : visitInput(visit))}>
								<span aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: '16px', height: '16px', flexShrink: 0, borderRadius: 'var(--tt-radius-xs, 6px)', background: on ? 'var(--tt-ink, #16161a)' : 'transparent', boxShadow: on ? 'none' : 'inset 0 0 0 1.5px var(--tt-text, #5a5a66)' }}>
									{on && <Check size={12} strokeWidth={3} color="var(--tt-card, #ffffff)" />}
								</span>
								<QCopy title={visit} />
							</QRowAction>
						);
					})}
				</QSection>
			</QRegion>
		</PhoneFrame>
	);
};

// --- chips ------------------------------------------------------------------

const ChipsStory = () => (
	<Box display="grid" gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 240px), 1fr))" gap={6} color="var(--tt-ink, #16161a)">
		<Box display="grid" gap={3} alignContent="start">
			<span style={quietStyle('sectionLabel')}>Before · rings</span>
			<Box display="flex" flexWrap="wrap" gap="8px">
				<span style={BEFORE.badge}>Can view</span>
				<span style={BEFORE.badge}>Shared</span>
				<span style={BEFORE.badge}>Family</span>
			</Box>
		</Box>
		<Box display="grid" gap={3} alignContent="start">
			<span style={quietStyle('sectionLabel')}>After · tints</span>
			<Box display="flex" flexWrap="wrap" gap="8px">
				<QChip>Can view</QChip>
				<QChip>Shared</QChip>
				<QChip css={POSITIVE_CHIP}>Family</QChip>
				<QChip css={{ background: 'var(--tt-accent-tint, #fff5fa)', color: 'var(--tt-ink, #16161a)' }}>New</QChip>
			</Box>
		</Box>
	</Box>
);

export const listRowsStories: DesignSystemStory[] = [
	{
		id: 'password-list',
		title: 'Passwords: cards to rows',
		description:
			'The passwords screen with the same items, the same vault switcher, search, sort and passkeys prompt. Before, every item and the prompt is its own bordered card and each control has a label above it. After, the vault name is the heading, search and sort share a line, items are rows, and the passkeys prompt is the last row.',
		render: PasswordListStory,
		note: 'Each visible label that repeated its control became an aria-label, so the names a screen reader announces are unchanged. The item type line (“login”) is dropped because every row said the same thing; show a type only when it differs.'
	},
	{
		id: 'row-anatomy',
		title: 'Row anatomy',
		description:
			'A row is a 36px leading tile, a title over one hint line, and one trailing slot. The trailing slot holds a chip, a chevron, a quiet button or a value, never two of them. A label and value pair uses the same row with a fixed 96px label column.',
		render: AnatomyStory
	},
	{
		id: 'select-rows',
		title: 'Selecting rows',
		description:
			'A tick at the start of the row, and the count in the place of the heading. Click ticks one row; Shift click, or Shift with Space on the focused row, adds every row from the one ticked last. The actions for the ticked rows stay in the heading line, with one primary.',
		render: SelectRowsStory,
		note: 'In a Builder list, put range: true in data-tt-modifier-action-inputs on the row button and use $ui set-members for Select all. The tick is an ordinary button, so touch and keyboard users need no modifier.'
	},
	{
		id: 'chips',
		title: 'Chips: tint, not ring',
		description:
			'A ring makes a status look like a button. Chips carry a wash and no border; a neutral wash for facts (“Shared”, “Can view”) and a meaning tint only when the colour says something (“Family” vault, “New”).',
		render: ChipsStory
	}
];
