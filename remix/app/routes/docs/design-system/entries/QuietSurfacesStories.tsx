import React from 'react';
import { Box, Text } from '@chakra-ui/react';
import { X } from 'lucide-react';

import { QUIET, quietStyle, quietSx } from '~/theme/quiet';
import type { QuietRecipe } from '~/theme/quiet';
import type { DesignSystemStory } from '../ThingContextMenuStories';
import {
	BEFORE,
	Compare,
	IconTile,
	MONO,
	PhoneFrame,
	QButton,
	QChip,
	QCopy,
	QDisclosure,
	QRegion,
	QRow,
	QRowAction,
	QSection,
	RecipeTable
} from './quietStoryKit';

// Live stories for the Quiet surfaces entry. The "before" sheet is the vault
// settings sheet as its block file styles it (bordered sheet, a bordered
// <details> per section, bordered buttons and badge). The "after" sheet holds
// the same information and the same actions using only ~/theme/quiet recipes.
// Both sit in a PhoneFrame that counts the chrome they draw.

const VAULT_TINT = 'rgba(128, 90, 213, 0.16)';

const VaultSettingsBefore = () => (
	<div style={{ ...BEFORE.surface, display: 'grid', gap: '12px', margin: '12px', padding: '16px' }}>
		<div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
			<h2 style={{ flex: 1, margin: 0, fontSize: '22px', fontWeight: 650, lineHeight: 1.25 }}>Vault settings</h2>
			<button type="button" aria-label="Close" style={{ minWidth: '44px', minHeight: '44px', border: 0, background: 'transparent', font: 'inherit', fontSize: '20px' }}>
				×
			</button>
		</div>
		<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
			<IconTile glyph="💼" size={44} tint={VAULT_TINT} />
			<div style={{ display: 'grid', gap: '2px', flex: '1 1 140px', minWidth: 0 }}>
				<h3 style={{ margin: 0, fontSize: '18px', fontWeight: 650, lineHeight: 1.25 }}>Alice’s team</h3>
				<p style={{ margin: 0, fontSize: '13px' }}>3 items · Shared · Can view</p>
			</div>
			<span style={BEFORE.badge}>Can view</span>
		</div>
		<details data-native-disclosure style={BEFORE.surface}>
			<summary style={BEFORE.summary}>
				<strong>Details</strong> <span style={{ fontSize: '13px' }}>Work tools</span>
			</summary>
			<div style={BEFORE.sectionBody}>
				<p style={{ margin: 0 }}>Work tools</p>
				<p style={{ margin: 0, fontSize: '14px' }}>Owned by Alice</p>
				<p style={{ margin: 0, fontSize: '13px' }}>Only the owner and managers can change the name, icon and colour.</p>
			</div>
		</details>
		<details data-native-disclosure style={BEFORE.surface}>
			<summary style={BEFORE.summary}>
				<strong>People &amp; groups</strong> <span style={{ fontSize: '13px' }}>1 person or group</span>
			</summary>
			<div style={BEFORE.sectionBody}>
				<p style={{ margin: 0 }}>Alice · Owner</p>
			</div>
		</details>
		<details data-native-disclosure open style={BEFORE.surface}>
			<summary style={BEFORE.summary}>
				<strong>Leave vault</strong> <span style={{ fontSize: '13px' }}>Remove your own access</span>
			</summary>
			<div style={BEFORE.sectionBody}>
				<p style={{ margin: 0 }}>You stop seeing this vault and its items. Someone who manages it can add you again.</p>
				<p style={{ margin: 0 }}>Leave “Alice’s team”? You lose access to every item in it straight away.</p>
				<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
					<button type="button" style={{ ...BEFORE.control, color: 'var(--tt-danger, #b42318)' }}>
						Leave vault
					</button>
					<button type="button" style={BEFORE.control}>
						Keep my access
					</button>
				</div>
			</div>
		</details>
	</div>
);

const SHEET: React.CSSProperties = {
	display: 'grid',
	gap: '8px',
	padding: '8px 0 20px',
	background: 'var(--tt-card, #ffffff)',
	borderRadius: 'var(--tt-radius-xl, 20px) var(--tt-radius-xl, 20px) 0 0',
	boxShadow: 'var(--tt-shadow-panel, 0 -8px 32px rgba(0, 0, 0, 0.12))'
};

const GrabHandle = () => (
	<span
		aria-hidden="true"
		style={{ justifySelf: 'center', width: '36px', height: '4px', borderRadius: '999px', background: 'var(--tt-border, #ececef)' }}
	/>
);

const VaultSettingsAfter = () => {
	const [confirming, setConfirming] = React.useState(false);
	return (
		<div style={SHEET}>
			<GrabHandle />
			<QRegion css={{ gap: '12px' }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '48px' }}>
					<IconTile glyph="💼" size={40} tint={VAULT_TINT} />
					<QCopy
						title={<span style={{ fontSize: '17px', fontWeight: 650 }}>Alice’s team</span>}
						hint="3 items · Shared"
					/>
					<QChip>Can view</QChip>
					<QButton weight="buttonPlain" aria-label="Close vault settings" css={{ width: '32px', padding: '0' }}>
						<X aria-hidden="true" size={18} />
					</QButton>
				</div>
				<QSection>
					<QRow first>
						<span style={quietStyle('rowHint', { flex: '0 0 96px' })}>About</span>
						<span style={quietStyle('rowTitle')}>Work tools</span>
					</QRow>
					<QDisclosure title="People & groups" hint="1 person or group">
						<QRow first css={{ 'min-height': '0', padding: '0' }}>
							<QCopy title="Alice" hint="Owns this vault" />
						</QRow>
					</QDisclosure>
					{confirming ? (
						<div style={quietStyle('rowDivider', { display: 'grid', gap: '12px', padding: '14px 0 0' })}>
							<QCopy
								title="Leave “Alice’s team”?"
								hint="You lose access to its 3 items straight away. Someone who manages it can add you again."
							/>
							<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
								<QButton weight="buttonDanger" onClick={() => setConfirming(false)}>
									Leave vault
								</QButton>
								<QButton weight="buttonPlain" onClick={() => setConfirming(false)}>
									Keep my access
								</QButton>
							</div>
						</div>
					) : (
						<QRowAction onClick={() => setConfirming(true)}>
							<span style={quietStyle('rowTitle', { color: 'var(--tt-danger, #d6455a)' })}>Leave vault</span>
						</QRowAction>
					)}
				</QSection>
			</QRegion>
		</div>
	);
};

const VaultSettingsStory = () => (
	<Compare>
		<PhoneFrame label="Before · as shipped" scrim minHeight="560px">
			<VaultSettingsBefore />
		</PhoneFrame>
		<PhoneFrame label="After · quiet recipes" scrim minHeight="560px">
			<VaultSettingsAfter />
		</PhoneFrame>
	</Compare>
);

// --- an empty state needs no box --------------------------------------------

const EmptyStateStory = () => (
	<Compare>
		<PhoneFrame label="Do · words and one button on the region">
			<QRegion css={{ gap: '16px', 'padding-block': '24px' }}>
				<QCopy title="No passwords in this vault yet" hint="Add one here, or move an item in from another vault." />
				<div>
					<QButton weight="buttonPrimary">Add a password</QButton>
				</div>
			</QRegion>
		</PhoneFrame>
		<PhoneFrame label="Don’t · a box in a box in a box">
			<div style={{ ...BEFORE.surface, margin: '16px', padding: '16px' }}>
				<div style={{ ...BEFORE.surface, display: 'grid', gap: '12px', padding: '16px' }}>
					<div style={{ display: 'grid', gap: '2px' }}>
						<strong>No passwords in this vault yet</strong>
						<span style={{ fontSize: '13px' }}>Add one here, or move an item in from another vault.</span>
					</div>
					<div>
						<button type="button" style={BEFORE.control}>
							Add a password
						</button>
					</div>
				</div>
			</div>
		</PhoneFrame>
	</Compare>
);

// --- the recipe sheet -------------------------------------------------------

const Specimen = ({ recipe }: { recipe: QuietRecipe }) => {
	if (recipe.startsWith('button')) {
		return (
			<QButton weight={recipe as 'buttonPrimary'}>{recipe === 'buttonDanger' || recipe === 'buttonPlainDanger' ? 'Leave vault' : 'Add a password'}</QButton>
		);
	}
	if (recipe === 'chip') return <QChip>Can view</QChip>;
	if (recipe === 'field') return <input aria-label="Specimen field" placeholder="Search passwords" style={quietStyle('field')} />;
	return null;
};

const SPECIMEN_RECIPES: QuietRecipe[] = [
	'region',
	'row',
	'rowAction',
	'rowDivider',
	'disclosure',
	'chevron',
	'buttonPrimary',
	'buttonQuiet',
	'buttonPlain',
	'buttonPlainDanger',
	'buttonDanger',
	'field',
	'chip'
];

const RecipeSheetStory = () => (
	<Box maxWidth="560px" color="var(--tt-ink, #16161a)">
		<Text fontSize="13px" color="var(--tt-text, #5a5a66)" marginBottom={2}>
			{Object.keys(QUIET).length} recipes in <Text as="span" fontFamily={MONO}>~/theme/quiet</Text>. Open one to read its
			declarations straight from the const.
		</Text>
		<QSection>
			{SPECIMEN_RECIPES.map((recipe, index) => (
				<QDisclosure key={recipe} first={index === 0} title={`QUIET.${recipe}`}>
					<Specimen recipe={recipe} />
					<RecipeTable recipe={recipe} />
				</QDisclosure>
			))}
		</QSection>
	</Box>
);

// Two verification code fields, the second just added from a scanned QR code.
// Hover or tab into either one to see the hover and focus glow.
const FieldGroupStory = () => (
	<Box maxWidth="420px" color="var(--tt-ink, #16161a)" sx={{ '& [data-field-group]': quietSx('fieldGroup') }}>
		<Box style={quietStyle('region')}>
			{[
				{ added: 'Added 2 Dec 2026, 9:10 am', code: '094 287', selected: false },
				{ added: 'Added 14 Dec 2026, 3:16 pm', code: '709 864', selected: true }
			].map((field) => (
				<div key={field.added} data-field-group="" data-tt-selected={String(field.selected)} style={quietStyle('fieldGroup')}>
					<span style={quietStyle('rowTitle')}>Verification code</span>
					<strong style={{ fontSize: '13px' }}>{field.added}</strong>
					<input readOnly aria-label={`Current verification code, ${field.added}`} value={field.code} style={quietStyle('field')} />
					<button type="button" style={quietStyle('buttonQuiet')}>Copy verification code</button>
				</div>
			))}
		</Box>
	</Box>
);

export const quietSurfacesStories: DesignSystemStory[] = [
	{
		id: 'vault-settings',
		title: 'Vault settings: before and after',
		description:
			'The same sheet twice, with the same facts and the same three actions. On the left it is assembled the way the block file assembles it: a bordered sheet holding a bordered card per section, each folded behind a native triangle, with outlined buttons and an outlined badge. On the right it uses only the quiet recipes: rows on the sheet, one hairline between them, one chevron, no outlines. Tap “Leave vault” on the right to see the confirmation step.',
		render: VaultSettingsStory,
		note: 'The four numbers under each screen are counted from the rendered DOM on every change (auditSurface in quietStoryKit.tsx), against QUIET_BUDGET. Open a section or switch theme and they recount.'
	},
	{
		id: 'empty-state',
		title: 'An empty state needs no box',
		description:
			'There is no container recipe. A sheet, popover or modal is a frame because it floats; nothing on a page or inside a sheet needs one. An empty state is a sentence, a hint and the one primary button, sitting on the region like any other content. The right-hand screen is the same message with the habit of wrapping it twice.',
		render: EmptyStateStory
	},
	{
		id: 'recipe-sheet',
		title: 'Recipe sheet',
		description:
			'Every recipe with a live specimen and its declarations. The list itself is built from QUIET.section, QUIET.disclosure and QUIET.chevron, so it is also the reference rendering of a disclosure list.',
		render: RecipeSheetStory,
		note: 'Builder block files spread these objects into a block’s css field unchanged. React callers use quietStyle() for a style object and quietSx() when hover and focus states are needed.'
	},
	{
		id: 'field-groups',
		title: 'Field groups: glow, not a box',
		description:
			'A field with its label, value and actions is a field group (QUIET.fieldGroup). At rest it has no boundary. Hovered it shows a thin accent glow, focused a stronger one, and the selected group (data-tt-selected="true", here the code just added from a QR code) keeps the full glow and a faint accent wash. The glow bleeds 8px past the text, so the text stays on the region edge.',
		render: FieldGroupStory,
		note: 'Use quietSx(\'fieldGroup\') in React or quietStateRules(\'fieldGroup\', selector) in a Builder Component. The password entry editor marks the field a scan just added as selected and scrolls it into view.'
	}
];
