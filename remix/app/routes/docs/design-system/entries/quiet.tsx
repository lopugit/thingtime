import type { DesignSystemEntry } from '../entries';
import { buttonWeightsStories } from './ButtonWeightsStories';
import { disclosureRowsStories } from './DisclosureRowsStories';
import { fieldRowsStories } from './FieldRowsStories';
import { fieldsAndDropdownsStories } from './FieldsAndDropdownsStories';
import { listRowsStories } from './ListRowsStories';
import { quietSurfacesStories } from './QuietSurfacesStories';

// Quiet group: the simplification pass over sheets, settings and lists. One
// rule set (Quiet surfaces) and the three patterns that carry it: disclosure
// rows instead of native carets, button weights instead of outlines, and list
// rows instead of a card per item. All four read their styles from
// ~/theme/quiet. The Chakra theme variants, ~/components/Quiet and the block
// files all take their look from those recipes.

const QUIET_SOURCE = 'remix/app/theme/quiet.ts';

export const quietEntries: DesignSystemEntry[] = [
	{
		slug: 'quiet-surfaces',
		title: 'Quiet surfaces',
		status: 'Adopted',
		summary:
			'The rule set for sheets, settings and lists: content sits on its region, not in a box inside it. One frame at most between the screen and any content, one 16px inset applied once, one hairline between rows, one chevron for disclosure, and no outlined controls. The recipes live in ~/theme/quiet as plain CSS declarations, so a Builder block file and a React component spread the same object.',
		notes:
			'Why this exists: before 13 December 2026 each feature’s block file (components/Passwords/*Blocks.ts and its siblings) defined its own `surface` (a bordered card) and `control` (a bordered button or field) and folded sections in a native <details>. Composed, a sheet became a bordered card holding bordered cards holding bordered buttons, and every layer adds padding, so a section title on a 360px screen starts 58px in. The vault settings story measures exactly that: 7 bordered boxes, 2 frames deep, 3 native carets, against 0, 1 and 0 for the same content on the recipes. The recipes replaced those locals across the web app on 13 December 2026: the Chakra theme variants, ~/components/Quiet and the block files now read them. The Before stories keep the old look only as a comparison.',
		anatomy: [
			'Region (QUIET.region): the body of a screen, sheet or panel. It applies the 16px horizontal inset. Nothing inside a region adds horizontal padding of its own.',
			'Section (QUIET.section + QUIET.sectionLabel): a labelled run of rows. No border, no fill, no padding. The label and the hairlines do the grouping.',
			'Row (QUIET.row, QUIET.rowAction): 48px minimum, text on the region’s left edge. A pressable row bleeds its hover wash 8px past the text instead of pushing the text in.',
			'Hairline (QUIET.rowDivider): 1px of --tt-border-light on every row but the first. It is the only line inside a region.',
			'Frame: the single boundary a surface is allowed. A sheet, popover or modal is its own frame (fill plus shadow, no border) because it floats over something. A page has none, and there is deliberately no container recipe to add one.',
			'Controls: QUIET.button* for the three weights, QUIET.field for inputs and selects, QUIET.chip for statuses. All borderless. Buttons are 32px tall with 12px horizontal padding, fields are 36px, both on the 8px control radius (--tt-radius-sm); the row hover wash uses 6px (--tt-radius-xs).',
			'Segmented switch (QUIET.segmented, QUIET.segment, QUIET.segmentOn): a wash track for a one-of-many choice such as sort or filter. The chosen option is a card-colour fill in ink; the others are text colour at weight 500.'
		],
		stories: quietSurfacesStories,
		propTables: [
			{
				title: 'QUIET recipes',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'region', type: 'QuietCss', description: 'Grid, 24px gap, padding-inline 16px. The only horizontal padding on a surface.' },
					{ name: 'section · sectionLabel', type: 'QuietCss', description: 'A run of rows and its 13px/600 label in --tt-text. No box.' },
					{ name: 'row · rowAction', type: 'QuietCss', description: 'Static row, and the whole-row button variant with the 8px hover bleed and the 6px wash radius (--tt-radius-xs).' },
					{ name: 'rowDivider', type: 'QuietCss', description: 'border-top 1px --tt-border-light. On a static row directly; on the wrapper of a pressable row.' },
					{ name: 'rowCopy · rowTitle · rowHint', type: 'QuietCss', description: 'Title over hint: 15px/500 --tt-ink over 13px --tt-text. The hint is --tt-text, not --tt-muted, so it passes AA on a card.' },
					{ name: 'disclosure · chevron · chevronOpen · disclosureBody', type: 'QuietCss', description: 'See Disclosure rows.' },
					{ name: 'buttonPrimary · buttonQuiet · buttonPlain · buttonPlainDanger · buttonAside · buttonDanger', type: 'QuietCss', description: 'See Button weights.' },
					{ name: 'field', type: 'QuietCss', description: 'Input, search and select: --tt-surface-alt wash, no border, 36px tall, 8px radius (--tt-radius-sm).' },
					{ name: 'segmented · segment · segmentOn', type: 'QuietCss', description: 'One-of-many switch: wash track, text-colour options at weight 500, and the chosen option as a card-colour fill in ink at 600.' },
					{ name: 'chip', type: 'QuietCss', description: 'Status label: wash, no border, 12px/600, pill radius. See List rows.' },
					{ name: 'fieldGroup', type: 'QuietCss', description: 'A field with its label, value and actions. No boundary at rest; a thin accent glow when hovered, focused or selected (data-tt-selected="true"). Bleeds 8px like rowAction.' }
				]
			},
			{
				title: 'Helpers',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'quietStyle(...parts)', type: '(recipe name | QuietCss | falsy)[] → style object', description: 'Merges recipes and overrides into a camelCased React style object. Later arguments win.' },
					{ name: 'quietSx(recipe, ...overrides)', type: '→ Chakra sx object', description: 'A recipe plus its hover, focus-visible, focus-within, selected and disabled states.' },
					{ name: 'quietStateRules(recipe, selector)', type: '→ { selector, declarations }[]', description: 'The same states as tt-style rules for a Builder Component, scoped to the selector you give the element.' },
					{ name: "quietStatusText('--tt-warning')", type: '→ CSS colour', description: 'Status text or icon: half the status colour (--tt-positive, --tt-warning, --tt-danger, --tt-link), half ink. 4.5:1 or better on a card and on its tint in every built-in theme. Chakra Alert and the device status pills use it.' },
					{ name: "quietStatusTint('--tt-warning')", type: '→ CSS colour', description: 'Callout fill: 14% of the status colour over the card, with ink text. The Chakra Alert subtle variant uses it, so a warning is not a pale sheet with light text in a dark theme.' },
					{ name: 'QUIET_MARKER_RULE', type: '{ selector, declarations }', description: 'summary::-webkit-details-marker { display: none } for a native <details> that has to stay.' },
					{ name: 'QUIET_BUDGET', type: 'const', description: 'framesPerRegion 1 · textInsetPx 16 · primaryButtonsPerRegion 1 · outlinedControls 0. The stories measure against it and quiet.test.ts asserts the recipes against it.' }
				]
			}
		],
		guidelines: {
			intro:
				'Before adding a border, a fill or padding, ask what it separates. A row is already separated from its neighbour by a hairline and from the page by the region inset. A second boundary tells the reader nothing new and moves the text further from the edge.',
			dos: [
				'Put rows directly on the region. Group them with a section label and hairlines.',
				'Apply horizontal padding once, on the region. Let everything inside start on that edge.',
				'Let a sheet be the frame: card fill, top radius, panel shadow, flush to the screen edges on mobile.',
				'Write an empty state or a prompt as words and one button on the region.',
				'Spread the recipes: `css: QUIET.rowAction` in a block file, `quietStyle(…)` or `quietSx(…)` in React.',
				'Text on a wash is ink or text colour, never muted; a placeholder uses the text colour at regular weight; in a segmented switch the chosen option is a card-colour fill in ink, the others are text colour at weight 500.',
				'Keep one control size: buttons 32px tall with 12px horizontal padding, fields 36px, both with the 8px control radius.',
				'Check a new surface in a PhoneFrame story. If a number is over budget, remove the layer that caused it.'
			],
			donts: [
				'Don’t put a bordered card inside a bordered sheet, or a card around each row.',
				'Don’t give a nested section its own padding. Indentation is not hierarchy; the label is.',
				'Don’t outline buttons, inputs, selects or chips. A wash or plain text carries the same meaning with no line.',
				'Don’t redefine `surface`, `control` or `badge` in a block file. Import the recipe so one change reaches every screen.',
				'Don’t add a wash or a card to make a block “feel like a section”. A label does that with no box.',
				'Don’t separate rows with --tt-border. That token is for the one frame; rows use --tt-border-light.'
			]
		},
		accessibility: [
			'Removing borders does not remove targets: buttons are 32px tall and fields 36px, above the 24px WCAG 2.2 target size, and rowAction is 48px.',
			'Focus is a 2px --tt-accent outline with a 2px offset on every recipe, so it stays visible where there is no border to thicken.',
			'Hints use --tt-text rather than --tt-muted. On the default card that is 6.8:1; --tt-muted is 4.9:1 and --tt-faint 4:1 there, for counts, timestamps and small section labels. Text and placeholders on a wash (--tt-surface-alt, --tt-surface-hover) are --tt-ink or --tt-text, never --tt-muted or --tt-faint.',
			'Status colours are never text on their own: the raw warning yellow is 1.7:1 on white. Use quietStatusText for status text and icons and quietStatusTint behind a callout; quiet.test.ts checks both in every built-in theme.',
			'A visible label that only repeats its control (“Search passwords” above a search field) becomes an aria-label. The accessible name does not change.',
			'Hairlines and washes are decoration. Grouping is carried by real headings (QUIET.sectionLabel on an h3) and list semantics, so it survives high-contrast modes that drop backgrounds.'
		],
		keyboard: [
			{ keys: 'Tab / Shift+Tab', action: 'Moves between pressable rows, buttons and fields in visual order.' },
			{ keys: 'Enter / Space', action: 'Activates a pressable row or button.' }
		],
		tokens: [
			{ token: '--tt-border-light', usedFor: 'The hairline between rows', preview: 'color' },
			{ token: '--tt-surface-alt', usedFor: 'Quiet buttons, fields, neutral chips, row hover', preview: 'color' },
			{ token: '--tt-surface-hover', usedFor: 'Hover step for quiet buttons and fields', preview: 'color' },
			{ token: '--tt-card', usedFor: 'Sheet fill and the label on a primary button', preview: 'color' },
			{ token: '--tt-ink', usedFor: 'Row titles and the primary button fill', preview: 'color' },
			{ token: '--tt-text', usedFor: 'Hints, section labels and the disclosure chevron', preview: 'color' },
			{ token: '--tt-accent', usedFor: 'Focus outline', preview: 'color' },
			{ token: '--tt-danger', usedFor: 'Destructive text and the confirming fill', preview: 'color' },
			{ token: '--tt-radius-xs', usedFor: 'Row hover wash (6px)', preview: 'radius' },
			{ token: '--tt-radius-sm', usedFor: 'Buttons and fields (8px)', preview: 'radius' },
			{ token: '--tt-radius-xl', usedFor: 'The sheet’s top corners', preview: 'radius' },
			{ token: '--tt-shadow-panel', usedFor: 'The sheet’s own frame', preview: 'shadow' }
		],
		adoption: [
			'Done: ~/theme/quiet.ts holds the recipes, state rules and budget; quiet.test.ts (in test:theme) fails if a recipe gains a border, leaves the 32px control height (36px for fields) or indents.',
			'Done: these stories measure real DOM, and test:quiet-surfaces:browser asserts every “after” screen is inside the budget at desktop, mobile and in the Midnight theme.',
			'Reference: docs/design/QUIET_SURFACES.md is the same rule set as a page for authors, with the old-local to recipe map.',
			'Next: components/Passwords/passwordVaultBlocks.ts (vault rail, vault settings, leave and share sections). Replace `surface`, `control`, `badge` and `section` with QUIET.region, row, disclosure, button* and chip.',
			'Next: components/Passwords/passwordPanelBlocks.ts, passwordPasskeyBlocks.ts and the other *Blocks.ts files that carry a local `control`. Same swap; the list becomes rows.',
			'Next: Settings/SettingsSection. It already has a chevron; drop the per-section border and stack sections as rows on one region.',
			'Later: fold QUIET.button* into the Chakra Button theme as variants, so `<Button variant="quiet">` and a block’s css stay one definition.'
		]
	},
	{
		slug: 'disclosure-rows',
		title: 'Disclosure rows',
		status: 'Adopted',
		summary:
			'How a section opens and closes: a whole-row button with aria-expanded, title and hint on the left, and one 16px line chevron in the hint colour on the right that turns a quarter when open. It replaces the browser’s filled triangle and the bordered card around each section. The body starts on the title’s left edge, so opening a row never indents.',
		notes:
			'The heavy carets in the vault settings sheet are the browser’s default <summary> marker: a filled triangle at text size, to the left of a bold title, inside a bordered box. Three stacked reads as three warnings. Settings/SettingsSection already swaps the marker for a chevron in React; this entry makes that the rule everywhere and gives block files the same recipe. Prefer a button with aria-expanded and a conditionally rendered body. Keep a native <details> only when its behaviour is the point.',
		anatomy: [
			'Trigger: a <button type="button"> with aria-expanded and aria-controls, styled with QUIET.disclosure. The whole row is the target.',
			'Copy: title (QUIET.rowTitle) over an optional hint (QUIET.rowHint). The hint says what is inside (“1 person or group”), so many rows never need opening.',
			'Chevron: one chevron-right at 16px in --tt-text, trailing. A thin line, not a filled shape. QUIET.chevronOpen rotates it 90° over 120ms.',
			'Body: a sibling of the trigger, hidden when closed, styled with QUIET.disclosureBody: 4px above, 16px below, zero horizontal padding.',
			'Divider: QUIET.rowDivider on the wrapper around trigger and body, on every disclosure but the first.'
		],
		stories: disclosureRowsStories,
		propTables: [
			{
				title: 'Disclosure recipes',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'disclosure', type: 'QuietCss', description: 'rowAction plus list-style: none. Display is flex, so a <summary> styled with it draws no marker in Chromium and Firefox.' },
					{ name: 'chevron', type: 'QuietCss', defaultValue: '16px · --tt-text', description: 'flex-shrink 0, 120ms transform transition.' },
					{ name: 'chevronOpen', type: 'QuietCss', defaultValue: 'rotate(90deg)', description: 'Added when the row is open.' },
					{ name: 'disclosureBody', type: 'QuietCss', defaultValue: 'padding 4px 0 16px', description: 'Grid with a 12px gap. No horizontal padding.' },
					{ name: 'QUIET_MARKER_RULE', type: '{ selector, declarations }', description: 'For a native <details>: hides the WebKit marker pseudo-element, which inline css cannot reach.' }
				]
			}
		],
		guidelines: {
			intro:
				'A disclosure is a trade: it shortens the screen and hides the answer behind a tap. Make the trade only when the body is long or rarely needed, and when you do, make the affordance as light as the decision.',
			dos: [
				'Use a real button with aria-expanded and render the body conditionally.',
				'Write a hint that summarises the body, so the row is useful closed.',
				'Start the body on the title’s left edge.',
				'Show three lines or fewer as static rows instead of folding them.',
				'Keep a native <details> when mounted form state or find-in-page matters, and style its summary with QUIET.disclosure plus QUIET_MARKER_RULE.'
			],
			donts: [
				'Don’t leave the browser’s triangle on a <summary>.',
				'Don’t put the chevron on the left, or use a filled caret. One trailing chevron is the whole vocabulary.',
				'Don’t wrap each disclosure in a border or a fill.',
				'Don’t fold a destructive action. Give it its own plain-danger row and confirm on press.',
				'Don’t nest disclosures. A second level is a new screen or sheet.'
			]
		},
		accessibility: [
			'aria-expanded on the trigger announces open and closed; aria-controls points at the body’s id.',
			'The chevron is aria-hidden: the state is in the attribute, not the icon. It still uses --tt-text (6.8:1 on the default card) because sighted readers rely on it; --tt-faint is 2:1 and too light for an affordance.',
			'A closed body uses the hidden attribute, so it is out of the tab order and the accessibility tree.',
			'The rotation is 120ms and purely decorative. Themes with motion off can drop the transition without losing meaning.',
			'A native <details> keeps its built-in semantics; the recipe only changes how the summary looks.'
		],
		keyboard: [
			{ keys: 'Tab', action: 'Moves to the next disclosure row; an open body’s controls follow their row.' },
			{ keys: 'Enter / Space', action: 'Opens or closes the focused row.' }
		],
		tokens: [
			{ token: '--tt-ink', usedFor: 'Row title', preview: 'color' },
			{ token: '--tt-text', usedFor: 'Row hint and chevron', preview: 'color' },
			{ token: '--tt-surface-alt', usedFor: 'Hover wash on the row', preview: 'color' },
			{ token: '--tt-border-light', usedFor: 'Hairline between disclosures', preview: 'color' },
			{ token: '--tt-radius-xs', usedFor: 'Hover wash radius', preview: 'radius' }
		],
		adoption: [
			'Done: Settings/SettingsSection hides the native marker and uses a chevron (React only).',
			'Next: the `section()` helper in components/Passwords/passwordVaultBlocks.ts. It is already state-driven (`section.toggle`), so the <details>/<summary> pair becomes a button with aria-expanded and a `when` body with no behaviour change.',
			'Next: passwordPanelBlocks.ts “Password history” and “Original item data”. These hold form fields, so they stay <details> and take QUIET.disclosure plus the marker rule in the Component’s tt-style.',
			'Next: move SettingsSection’s chevron to the trailing 16px QUIET.chevron so React and block surfaces match.'
		]
	},
	{
		slug: 'button-weights',
		title: 'Button weights',
		status: 'Adopted',
		summary:
			'Three weights and no outline tier. Primary is filled ink and appears once per region. Quiet is a wash for every other action that should look pressable. Plain is text only, for cancel, dismiss, navigation and a destructive action at rest. A destructive action becomes a filled danger button only on its confirming press.',
		notes:
			'The Buttons entry documents the themed Chakra Button and its outline and ghost tiers. Block-authored surfaces do not use it: they give every button the same bordered `control`, which is why “Leave vault”, “Keep my access”, “Set up passkeys” and “New vault” all look the same. This entry is the weight vocabulary for those surfaces, expressed as css recipes. Chakra’s solid ink default already matches Primary and ghost matches Plain; Quiet replaces outline.',
		anatomy: [
			'Shared chassis: inline-flex, 32px minimum height, 12px horizontal padding, 8px radius (--tt-radius-sm), 14px/600 label, no border.',
			'Primary (QUIET.buttonPrimary): --tt-ink fill with a --tt-card label, the same pairing as the Chakra default, so it re-themes in dark themes.',
			'Quiet (QUIET.buttonQuiet): --tt-surface-alt fill with an --tt-ink label. Hover steps to --tt-surface-hover.',
			'Plain (QUIET.buttonPlain): no fill, --tt-ink label, 8px horizontal padding so the label can align with text beside it. Hover shows the wash.',
			'Plain danger (QUIET.buttonPlainDanger): Plain with a --tt-danger label. The resting state of anything destructive.',
			'Aside (QUIET.buttonAside): 12px/400 --tt-muted text, still 32px tall, underlined on hover and focus. An option below everything else, such as “Don’t show again”. On a wash, colour it --tt-text.',
			'Danger (QUIET.buttonDanger): --tt-danger fill, white label. Only on the confirmation step, paired with a Plain way out.'
		],
		stories: buttonWeightsStories,
		propTables: [
			{
				title: 'Button recipes',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'buttonPrimary', type: 'QuietCss', description: 'Filled ink. At most one per region (QUIET_BUDGET.primaryButtonsPerRegion).' },
					{ name: 'buttonQuiet', type: 'QuietCss', description: 'Washed. Replaces the outlined secondary button.' },
					{ name: 'buttonPlain', type: 'QuietCss', description: 'Text only. Cancel, dismiss, navigate.' },
					{ name: 'buttonPlainDanger', type: 'QuietCss', description: 'Text only in the danger colour. Opens a confirmation, never acts on its own.' },
					{ name: 'buttonAside', type: 'QuietCss', description: 'Small grey text for an option below everything else in its region, on a card.' },
					{ name: 'buttonDanger', type: 'QuietCss', description: 'Filled danger. The confirming press.' },
					{ name: 'QUIET_STATES[recipe]', type: '{ hover, focus-visible, focus-within, selected, disabled }', description: 'State declarations. quietSx() applies them in React; quietStateRules() returns them as tt-style rules.' }
				]
			}
		],
		guidelines: {
			intro:
				'Give each button the weight of its consequence, and let position do the rest. When two buttons look the same, the reader has to read both labels to choose; when one is filled and one is plain, the choice is made before reading.',
			dos: [
				'Use one Primary per region, for the action the region exists for. Many regions need none.',
				'Use Quiet for optional and secondary actions, and for the single action in a row’s trailing slot.',
				'Use Plain for the way out of a confirmation, and place it after the confirming button.',
				'Confirm destructive actions in place: the plain-danger row is replaced by a sentence, a Danger button and a Plain button.',
				'Name the action in the label (“Leave vault”, “Keep my access”) rather than “OK” and “Cancel”.'
			],
			donts: [
				'Don’t outline a button. Two outlined buttons side by side are indistinguishable, and an outlined button beside a field reads as a second field.',
				'Don’t fill a destructive button at rest. A red block that is always visible trains people to ignore it.',
				'Don’t show two Primary buttons in one region. If both feel primary, the region is doing two jobs.',
				'Don’t shrink the target to make a button feel lighter. Weight is fill, not size.',
				'Don’t colour a Plain button with the accent unless it navigates like a link.'
			]
		},
		accessibility: [
			'Every weight is 32px tall, above the 24px WCAG 2.2 target size. Plain keeps the same height with 8px padding.',
			'Primary is --tt-card on --tt-ink and Quiet is --tt-ink on --tt-surface-alt; both exceed 7:1 in the default theme.',
			'Danger text on a card and white on the danger fill are 4.3:1 in the default theme. That clears the 3:1 bar for a control boundary but is under 4.5:1 for body text, so the label is always 14px/600 and never the only signal: the sentence above the button says what will happen.',
			'Focus is the same 2px accent outline on every weight.',
			'Disabled is half opacity with the default cursor. A disabled button still needs a visible reason nearby.'
		],
		keyboard: [
			{ keys: 'Enter / Space', action: 'Activates the focused button.' },
			{ keys: 'Tab', action: 'In a confirmation, reaches the confirming button first, then the way out.' }
		],
		tokens: [
			{ token: '--tt-ink', usedFor: 'Primary fill; Quiet and Plain label', preview: 'color' },
			{ token: '--tt-card', usedFor: 'Primary label', preview: 'color' },
			{ token: '--tt-text', usedFor: 'Primary hover fill', preview: 'color' },
			{ token: '--tt-surface-alt', usedFor: 'Quiet fill; Plain hover', preview: 'color' },
			{ token: '--tt-surface-hover', usedFor: 'Quiet hover', preview: 'color' },
			{ token: '--tt-danger', usedFor: 'Plain danger label; Danger fill', preview: 'color' },
			{ token: '--tt-accent', usedFor: 'Focus outline', preview: 'color' },
			{ token: '--tt-radius-sm', usedFor: 'Button radius', preview: 'radius' }
		],
		adoption: [
			'Done: recipes and states in ~/theme/quiet.ts, with a test that no button recipe carries a border.',
			'Next: replace the shared `button()` helper’s `control` css in the Passwords block files with a weight argument defaulting to buttonQuiet.',
			'Next: vault leave and remove-access confirmations use buttonDanger with a buttonPlain way out.',
			'Later: add `quiet` to the Chakra Button theme and retire `outline` in product chrome, so both authoring paths share the weights.'
		]
	},
	{
		slug: 'list-rows',
		title: 'List rows',
		status: 'Adopted',
		summary:
			'A list is rows on the region, not a card per item. Each row is a leading tile, a title over one hint line, and a single trailing slot that holds a chip, a chevron, a quiet button or a value. The controls above the list collapse to a heading that is also the switcher and one line of search and sort. Status chips are tints with no ring.',
		notes:
			'The passwords screen stacks a bordered card for the passkeys prompt, a labelled select, a second heading, a labelled search, a labelled sort and then a bordered card per item, each with 16px of padding. On a phone that is one and a half items per screen. As rows, the same content fits in under half the height, and the measured bordered-box count goes from 11 to 0.',
		anatomy: [
			'Heading as switcher: the current vault name as a Plain button at heading size with a small chevron. It replaces a “Vault” label, a select and a repeated heading.',
			'Tools line: a search field (QUIET.field, flex 1) and a sort select (QUIET.field, auto width) on one line. Their names move to aria-label.',
			'Row (QUIET.rowAction): 36px tile, title, one hint line, trailing slot. The whole row opens the item.',
			'Trailing slot: exactly one of chip, chevron, quiet button or value.',
			'Chip (QUIET.chip): 12px/600 on a wash, pill radius, no border. Neutral by default; a meaning tint is passed as an override.',
			'Prompt row: an optional setup prompt is the last row with a quiet button, not a card above the list.'
		],
		stories: listRowsStories,
		propTables: [
			{
				title: 'Row and chip recipes',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'rowAction', type: 'QuietCss', defaultValue: 'min-height 48px', description: 'Whole-row button. Hover wash bleeds 8px so text stays on the region edge.' },
					{ name: 'row', type: 'QuietCss', description: 'Static row for label and value pairs, and for a row whose only control is its trailing button.' },
					{ name: 'rowCopy · rowTitle · rowHint', type: 'QuietCss', description: 'Title over one hint line. Long values wrap (overflow-wrap: anywhere).' },
					{ name: 'chip', type: 'QuietCss', description: 'Borderless status label. Override background and color for a meaning tint.' },
					{ name: 'field', type: 'QuietCss', description: 'Search and sort. Width 100% by default; pass width: auto for the sort select.' }
				]
			}
		],
		guidelines: {
			intro:
				'A list is for scanning. Everything that is the same on every row is noise, and everything that frames a row separately slows the scan. Keep what differs, align it, and let the hairline do the separating.',
			dos: [
				'Make the whole row the target and open the item on press.',
				'Keep one hint line. Pick the field that tells items apart (the account), not the one they share (the type).',
				'Put search and sort on one line and name them with aria-label.',
				'Use the current view’s name as the heading and make it the switcher.',
				'Use a neutral chip for facts and a tint only when the colour carries meaning.',
				'Put a setup prompt at the end of the list as a row.'
			],
			donts: [
				'Don’t wrap each item in a bordered or filled card.',
				'Don’t put two things in the trailing slot. A chip and a chevron together means the row is doing two jobs.',
				'Don’t repeat a value on every row (“login”). Show it only where it differs.',
				'Don’t give a status chip a border. A ring looks pressable.',
				'Don’t stack a visible label above a control whose placeholder says the same thing.',
				'Don’t put a promotional card above the list. It pushes the content the screen is for below the fold.'
			]
		},
		accessibility: [
			'Rows are buttons (or links when they navigate), so each is one tab stop with the title and hint as its name.',
			'Use a list (ul/li or role="list") around the rows so screen readers announce the count.',
			'Chips are text, not colour alone: the label carries the meaning and the tint only supports it.',
			'aria-label on the search field and sort select replaces the visible labels one for one.',
			'Row height is 48px with a 36px tile, so the target is taller than the content and never depends on a card’s padding.'
		],
		keyboard: [
			{ keys: 'Tab', action: 'Heading switcher, New vault, search, sort, then each row in order.' },
			{ keys: 'Enter / Space', action: 'Opens the focused row.' }
		],
		tokens: [
			{ token: '--tt-border-light', usedFor: 'Hairline between rows', preview: 'color' },
			{ token: '--tt-surface-alt', usedFor: 'Tile, field and neutral chip wash; row hover', preview: 'color' },
			{ token: '--tt-positive-soft', usedFor: 'Positive chip tint', preview: 'color' },
			{ token: '--tt-accent-tint', usedFor: 'Accent chip tint', preview: 'color' },
			{ token: '--tt-ink', usedFor: 'Title and chip text on a tint', preview: 'color' },
			{ token: '--tt-text', usedFor: 'Hint and neutral chip text', preview: 'color' },
			{ token: '--tt-radius-pill', usedFor: 'Chip radius', preview: 'radius' },
			{ token: '--tt-radius-sm', usedFor: 'Field radius', preview: 'radius' }
		],
		adoption: [
			'Done: recipes in ~/theme/quiet.ts and the measured before and after on this page.',
			'Next: the passwords list (PasswordPreviewList and passwordPanelBlocks.ts). Item cards become rowAction rows; the passkeys card becomes the last row.',
			'Next: the vault rail in passwordVaultBlocks.ts. “Vaults” heading, select and “New vault” become the heading switcher.',
			'Next: other card-per-item lists, as they are touched.'
		]
	},
	{
		slug: 'field-rows',
		title: 'Field rows',
		status: 'Adopted',
		summary:
			'How a Thing’s fields are read and edited: one compact row per field, a small tinted label over the value. Reading rows copy on press and reveal secrets with an eye. Editing rows sit on one wash with a drag handle, plain inputs for label and value, a remove button, and an “add another field” row that offers the field types the schema allows. The Thingtime fields layout draws all of it from a Thing and its schema.',
		notes:
			'The password entry editor was a form: a bordered select and input per field, Up, Down and Remove buttons on every row, and a separate “Field type” select plus “Add field” button. One entry filled three phone screens. The fields layout (components/Thingtime/ThingFields.tsx, reached with <Thingtime mods={{ layout: "fields" }} schema thing />) replaces it and is not specific to passwords: any schema with an ordered list of { label, type, value } entries gets the same rows. Opened items start in reading mode; Edit switches the same rows to edit mode and Cancel restores the saved copy.',
		anatomy: [
			'Heading: the schema’s required title at 20px/700. Choices, switches and tags from the schema are chips under it while reading and one “details” group while editing.',
			'Reading row (QUIET.rowAction): QUIET.fieldLabel over QUIET.fieldValue, 48px tall. Pressing it copies the value and shows a “Copied” chip.',
			'Trailing controls: an eye for a secret, an open-link button for a web address. 32px wide, 44px tall, no fill.',
			'Hairline (QUIET.rowDivider) between rows; a named section gets a small caps label above its rows.',
			'Editing group (QUIET.fieldRows): one wash behind a run of rows. It marks what is editable, the way QUIET.field does for one input.',
			'Editing row: handle, label input, value input, optional eye, remove. The handle drags to reorder and opens a menu with Move up, Move down and the field type.',
			'Add row: “add another field” with a chevron, the last row of each group. It opens the type list; choosing one adds the row and focuses its label.'
		],
		stories: fieldRowsStories,
		propTables: [
			{
				title: 'Field recipes',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'fieldLabel', type: 'QuietCss', defaultValue: '12px / 500', description: 'The name of a field. Link colour mixed towards the ink, so it keeps 4.5:1 on a card and on a wash.' },
					{ name: 'fieldValue', type: 'QuietCss', defaultValue: '15px / 400', description: 'The value. Long values wrap (overflow-wrap: anywhere).' },
					{ name: 'fieldRows', type: 'QuietCss', description: 'One wash behind a set of editable rows. Edit mode only; never around reading rows.' }
				]
			},
			{
				title: 'Thingtime fields layout',
				source: 'remix/app/components/Thingtime/ThingFields.tsx',
				rows: [
					{ name: 'thing · schema', type: 'object · ThingtimeSchema', description: 'The data and the registered schema that describes it. The layout reads the heading, the field list and its allowed types, and the detail rows from the schema.' },
					{ name: 'edit', type: 'boolean', defaultValue: 'false', description: 'Reading rows when false, editing rows when true. The host owns Save and Cancel.' },
					{ name: 'copyable', type: 'boolean', defaultValue: 'true', description: 'False when values must not leave the page, for example passkey signing material.' },
					{ name: 'locked · options · labels', type: 'records by field name', description: 'Per-field limits the schema cannot express: a control that is shown but fixed, a narrower list of choices, and display names.' },
					{ name: 'onChange', type: '(thing) => void', description: 'The next whole Thing. Values stay in the host’s React state.' }
				]
			}
		],
		guidelines: {
			intro:
				'A field is a name and a value. Everything else on the row is there only while it is needed: the eye on a secret, the handle and the minus while editing.',
			dos: [
				'Feed the Thing and its schema to the Thingtime fields layout instead of writing a form by hand.',
				'Open an item in reading mode and make editing a deliberate step.',
				'Let the whole reading row copy its value.',
				'Keep a secret out of the page until it is revealed, and mask it again when the window loses focus.',
				'Offer new fields from one “add another field” row, with the type chosen first.'
			],
			donts: [
				'Don’t put a border around each field or around the group.',
				'Don’t give every row its own Up, Down and Remove buttons. The handle and the minus carry those.',
				'Don’t show empty fields while reading.',
				'Don’t put the wash group behind reading rows; it means “editable”.',
				'Don’t add a second primary button inside the rows. Save belongs to the host region.'
			]
		},
		accessibility: [
			'A reading row is a button named “Copy <label>”; a polite status region announces “Copied” or “Could not copy”.',
			'The eye is a toggle button with aria-pressed, named “Show <label>” or “Hide <label>”.',
			'Each editing input has its own name: “Label for <label>” and the label itself for the value.',
			'Reordering never needs a drag: the handle is a menu button with Move up and Move down.',
			'The editing row shows a 2px focus outline whenever a control inside it has focus.',
			'The label and value inputs share one 48px row; clicking anywhere on the row focuses the value. Buttons on the row are 44px tall.'
		],
		keyboard: [
			{ keys: 'Tab', action: 'Reading: each row, then its eye or link. Editing: handle, label, value, eye, remove, row by row.' },
			{ keys: 'Enter / Space', action: 'Copies a reading row, toggles the eye, opens the handle or “add another field” menu.' },
			{ keys: 'Arrow keys', action: 'Move through an open menu; Escape closes it and returns focus to its button.' }
		],
		tokens: [
			{ token: '--tt-link', usedFor: 'Field label tint and web address values', preview: 'color' },
			{ token: '--tt-ink', usedFor: 'Field values and the heading', preview: 'color' },
			{ token: '--tt-surface-alt', usedFor: 'Editing group wash and row hover', preview: 'color' },
			{ token: '--tt-card', usedFor: 'The focused editing row', preview: 'color' },
			{ token: '--tt-border-light', usedFor: 'Hairline between rows', preview: 'color' },
			{ token: '--tt-danger', usedFor: 'The remove button', preview: 'color' },
			{ token: '--tt-radius-sm', usedFor: 'Editing group and focused row', preview: 'radius' }
		],
		adoption: [
			'Done: the password manager entry view and editor (components/Passwords/PasswordEntryEditor.tsx) feed the entry and the password-manager-entry schema to the fields layout.',
			'Done: thingMods.test.ts (in test:passwords) reads the layout’s shape from the registered schema; test:passwords:editor-ui exercises view, edit, cancel, add field and reorder at desktop and phone widths.',
			'Next: other Things whose schema has an ordered { label, type, value } list.',
			'Later: nested objects and open records, which still use the JSON tree.'
		]
	},
	{
		slug: 'fields-and-dropdowns',
		title: 'Fields and dropdowns',
		status: 'Adopted',
		summary:
			'One control of each kind: one dropdown, one text field, one search field, one tick box, one switch and one button size. Use the plain control and pass no size, variant or background. The theme gives the Chakra and the raw HTML versions the same look.',
		notes:
			'Dropdowns stay native <select> elements, so keyboard, touch, forms and assistive technology work as the browser intends. Where the browser supports customisable selects, the theme also draws the open list. Safari and Firefox show the system list.',
		anatomy: [
			'Field and dropdown: --tt-surface-alt wash, no border, 36px tall, 14px text, 12px inset, 8px radius (--tt-radius-sm).',
			'Open list: a --tt-card card with the popover shadow, 36px rows (44px on touch) and a trailing check on the chosen option.',
			'Search field: the text field with a 16px search icon in an InputLeftElement.',
			'Tick box and radio: 16px, 14px label. Switch: one size.',
			'Button: 32px tall. size="xs" is an alias of size="sm".'
		],
		stories: fieldsAndDropdownsStories,
		propTables: [
			{
				title: 'Shared rules',
				source: QUIET_SOURCE,
				rows: [
					{ name: 'QUIET_SELECT_RULES', type: 'QuietStyleRule[]', description: 'The closed dropdown, for every single-choice <select> in the document.' },
					{ name: 'QUIET_SELECT_PICKER_RULES', type: 'QuietStyleRule[]', description: 'The open list, applied inside QUIET_SELECT_PICKER_SUPPORTS.' },
					{ name: 'QUIET_TICK_RULES', type: 'QuietStyleRule[]', description: 'Every raw tick box and radio.' }
				]
			}
		],
		guidelines: {
			intro: 'A form should look like one form. Take the control as it comes and spend the effort on the label.',
			dos: [
				'Use a Chakra Select or a plain <select> for a single choice.',
				'Set width, flex and margin on a field; leave its height, text size, fill and radius to the theme.',
				'Give every control a label or an aria-label.'
			],
			donts: [
				'Don’t build a styled dropdown by hand from a button and a menu.',
				'Don’t pass a size, variant, background or radius to a field.',
				'Don’t give one page’s search field its own look.'
			]
		},
		accessibility: [
			'Every control is native, so its role, state and value are announced without extra ARIA.',
			'Focus is the same 2px accent outline on fields, dropdowns and buttons.',
			'The chosen option has a check and a heavier weight, so colour is not the only signal.'
		],
		keyboard: [
			{ keys: 'Space', action: 'Opens a focused dropdown; toggles a tick box or switch.' },
			{ keys: 'Arrow keys', action: 'Move through the open list.' },
			{ keys: 'Escape', action: 'Closes the open list without changing the choice.' }
		],
		tokens: [
			{ token: '--tt-surface-alt', usedFor: 'Field and dropdown fill', preview: 'color' },
			{ token: '--tt-surface-hover', usedFor: 'Field hover and the highlighted option', preview: 'color' },
			{ token: '--tt-card', usedFor: 'Open list', preview: 'color' },
			{ token: '--tt-ink', usedFor: 'Values and the ticked box', preview: 'color' },
			{ token: '--tt-accent', usedFor: 'Focus outline', preview: 'color' },
			{ token: '--tt-radius-sm', usedFor: 'Field radius', preview: 'radius' }
		],
		adoption: [
			'Done: the Chakra theme and the document rules cover Chakra and raw controls.',
			'Done: page search fields use the plain field.',
			'Later: marketing pages keep their own trend themes.'
		]
	}
];
