// One reference for /docs/builder, docs search, and Lopu's authoring prompt.
export const builderSaveExample = {
	name: 'Save address',
	actionKey: 'save-address',
	inputs: [
		{ name: 'address', type: 'string', required: true },
		{ name: 'notes', type: 'text' },
		{ name: 'photo', type: 'string' },
		{ name: 'photoAttachmentId', type: 'string' }
	],
	capabilities: [{ capability: 'things.create', schemas: ['Address'] }],
	steps: [
		{
			op: 'things.create',
			schema: 'Address',
			values: { address: '$input.address', notes: '$input.notes', photo: '$input.photo', photoAttachmentId: '$input.photoAttachmentId' }
		},
		{ op: 'return', value: { id: '$step.1.id', message: 'Address saved' } }
	]
};
export const builderFormExample = {
	name: 'Address form',
	componentKey: 'address-form',
	render: {
		tag: 'fieldset',
		children: [
			{ tag: 'label', children: ['Street address', { tag: 'input', props: { name: 'address', required: true, maxLength: 500 } }] },
			{ tag: 'label', children: ['Notes', { tag: 'textarea', props: { name: 'notes' } }] },
			{ tag: 'tt-upload', props: { name: 'photo', imageOnly: true, title: 'Property photo' } },
			{ tag: 'button', props: { type: 'button' }, ttAction: 'save-address', children: ['Save address'] }
		]
	}
};
export const builderLookupExample = {
	name: 'Look up address',
	actionKey: 'lookup-address',
	inputs: [{ name: 'address', type: 'string', required: true, maxLength: 500 }],
	capabilities: [{ capability: 'lookup', providers: ['google-geocoding'] }],
	steps: [
		{ op: 'lookup', provider: 'google-geocoding', credentialId: 'YOUR_VAULT_ENTRY_ID', query: '$input.address' },
		{ op: 'return', value: '$step.1' }
	]
};
// ── Common pitfalls & best practices for agents (/docs/builder/pitfalls) ────
// Each example below is drawn and exercised by scripts/builder-pitfalls.browser.tsx
// (npm run test:builder-pitfalls:browser), so the documented markup is the tested markup.
const pitfallOption = (value: string, label: string) => ({ tag: 'option', props: { value }, children: [label] });

/** Pitfall 1: filter selects that show a readable default when their key is missing or "". */
export const pitfallFilterSelectsExample = {
	tag: 'section',
	props: { className: 'van-filters' },
	children: [
		{
			tag: 'select',
			props: { 'aria-label': 'Drive', value: '{query.drive}' },
			ttAction: '$ui',
			ttActionInputs: { op: 'set', scope: 'page', key: 'drive', persist: 'local' },
			children: [pitfallOption('', 'Any drive'), pitfallOption('awd', 'AWD'), pitfallOption('fwd', 'FWD')]
		},
		{
			tag: 'select',
			props: { 'aria-label': 'Sort', value: '{query.sort}', defaultValue: 'best' },
			ttAction: '$ui',
			ttActionInputs: { op: 'set', scope: 'page', key: 'sort', persist: 'local' },
			children: [pitfallOption('best', 'Best match'), pitfallOption('cheap', 'Cheapest')]
		},
		{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'reset', scope: 'page', keys: ['drive', 'sort', 'pg', 'lim'] }, children: ['Reset'] }
	]
};

/** Pitfalls 2–4: a preset manager. The Save form and every row are separate fieldsets,
 * the Apply pills live beside the Save/Delete controls that change them, and Apply
 * writes every filter key (an older preset's missing key becomes "") without remembering pg. */
export const pitfallPresetManagerExample = {
	tag: 'section',
	props: { className: 'van-presets' },
	children: [
		{
			tag: 'fieldset',
			children: [
				{ tag: 'legend', children: ['Save these filters'] },
				{ tag: 'input', props: { name: 'pname', 'aria-label': 'Preset name', required: true } },
				{ tag: 'button', props: { type: 'button' }, ttAction: 'save-preset', ttActionInputs: { drive: '{query.drive}', sort: '{query.sort}' }, children: ['Save'] }
			]
		},
		{
			ttEach: {
				arg: 'result.items',
				keyField: 'id',
				node: {
					tag: 'fieldset',
					props: { className: 'preset' },
					children: [
						{ tag: 'legend', children: ['{item.name}'] },
						{
							tag: 'button',
							props: { type: 'button' },
							ttAction: '$ui',
							ttActionInputs: { op: 'batch', steps: [{ op: 'patch', scope: 'page', values: { drive: '{item.drive}', sort: '{item.sort}' }, persist: 'local' }, { op: 'reset', scope: 'page', keys: ['pg'] }] },
							children: ['Apply']
						},
						{ tag: 'button', props: { type: 'button' }, ttAction: 'save-preset', ttActionInputs: { id: '{item.id}', pname: '{item.name}', drive: '{query.drive}', sort: '{query.sort}' }, children: ['Overwrite'] },
						{ tag: 'button', props: { type: 'button' }, ttAction: 'delete-preset', ttActionInputs: { id: '{item.id}' }, children: ['Delete'] }
					]
				},
				empty: { tag: 'p', children: ['No saved presets yet'] }
			}
		},
		{ tag: 'p', props: { role: 'status' }, children: ['{last.result.message}{last.error}'] }
	]
};

/** Pitfall 2: a destructive Action that refuses a missing identifier instead of succeeding. */
export const pitfallDeleteActionExample = {
	name: 'Delete filter preset',
	actionKey: 'delete-preset',
	inputs: [{ name: 'id', type: 'string', required: true }],
	capabilities: [{ capability: 'things.delete', schemas: ['FilterPreset'] }],
	steps: [
		{ op: 'fail', when: { ttExpr: ['isEmpty', '$input.id'] }, message: 'Choose a preset to delete' },
		{ op: 'things.delete', id: '$input.id' },
		{ op: 'return', value: { message: 'Preset deleted' } }
	]
};

const pagerButton = (label: string, enabled: string, page: string, scroll: boolean) => ({
	tag: 'button',
	props: { type: 'button', disabled: { ttIf: { arg: enabled, then: false, else: true } } },
	ttAction: '$ui',
	ttActionInputs: scroll
		? { op: 'batch', steps: [{ op: 'query', scope: 'page', merge: true, params: { pg: page } }, { op: 'scroll', target: 'van-list' }] }
		: { op: 'query', scope: 'page', merge: true, params: { pg: page } },
	children: [label]
});

/** Pitfall 5: the fast-list recipe. One keyed ttEach paged by pg/lim; the top pager changes
 * only pg/lim, the bottom pager also scrolls back to the list heading. */
export const fastListRecipeExample = {
	tag: 'section',
	props: { className: 'van-list' },
	children: [
		{ tag: 'h2', props: { id: 'van-list' }, children: ['Vans'] },
		{
			ttEach: {
				arg: 'result.items',
				keyField: 'id',
				max: 24,
				maxArg: 'query.lim',
				pageArg: 'query.pg',
				where: [{ path: 'drive', valueArg: 'query.drive' }],
				sort: { valueArg: 'query.sort', options: { cheap: { path: 'price' } }, default: { path: 'score', dir: 'desc' } },
				before: {
					tag: 'nav',
					props: { 'aria-label': 'Pages', className: 'pager-top' },
					children: [
						{ tag: 'p', props: { role: 'status' }, children: ['Showing {list.from}–{list.to} of {list.total} (', { ttCount: { arg: 'result.items' } }, ' in all)'] },
						pagerButton('Previous', 'list.hasPrevious', '{list.previousPage}', false),
						pagerButton('Next', 'list.hasMore', '{list.nextPage}', false),
						{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'query', scope: 'page', merge: true, params: { lim: 'all', pg: '' } }, children: ['Show all'] }
					]
				},
				node: { tag: 'article', props: { className: 'card' }, children: [{ tag: 'h3', children: ['{item.title}'] }, { tag: 'p', children: ['{item.price}'] }] },
				after: {
					tag: 'nav',
					props: { 'aria-label': 'More pages', className: 'pager-bottom' },
					children: [pagerButton('Previous', 'list.hasPrevious', '{list.previousPage}', true), 'Page {list.page} of {list.totalPages}', pagerButton('Next', 'list.hasMore', '{list.nextPage}', true)]
				},
				empty: { tag: 'p', children: ['No vans match these filters.'] }
			}
		}
	]
};

const snapRun = (key: string, value: string) => ({ op: 'set', scope: 'page', key, value });
/** ttSnap: a bottom sheet with three sizes. Its button works without the drag. */
export const snapSheetExample = {
	tag: 'div',
	props: { style: { position: 'relative', height: '100dvh', overflow: 'hidden' } },
	children: [{
		tag: 'section',
		props: { 'aria-label': 'Places', style: { position: 'absolute', left: 0, right: 0, bottom: 0, height: { ttMap: { arg: 'query.sheet', values: { peek: '56px', full: '90%' }, default: '45%' } }, display: 'flex', flexDirection: 'column', background: 'var(--tt-card)', borderRadius: '16px 16px 0 0' } },
		ttSnap: {
			edge: 'bottom', at: { ttExpr: ['coalesce', '{query.sheet}', 'half'] }, handle: '.sheet-grab',
			stops: [{ name: 'peek', size: '56px', run: snapRun('sheet', 'peek') }, { name: 'half', size: '45%', run: snapRun('sheet', 'half') }, { name: 'full', size: '90%', run: snapRun('sheet', 'full') }]
		},
		children: [
			{ tag: 'div', props: { className: 'sheet-grab', style: { flex: 'none', height: 56, display: 'flex', alignItems: 'center', padding: '0 16px' } }, children: [
				{ tag: 'button', props: { type: 'button', 'aria-label': 'Places: change size' }, ttAction: '$ui', ttActionInputs: { op: 'cycle', scope: 'page', key: 'sheet', values: ['full', 'peek', 'half'] }, children: ['Places'] }
			] },
			{ tag: 'ul', props: { style: { flex: '1 1 0', minHeight: 0, overflow: 'auto', margin: 0, padding: '0 16px', listStyle: 'none' } }, children: [{ ttEach: { arg: 'result.items', keyField: 'id', node: { tag: 'li', props: { style: { padding: '12px 0' } }, children: ['{item.title}'] } } }] }
		]
	}]
};
/** ttSnap: a side drawer with two sizes. The page turns the drag off with query.wide. */
export const snapDrawerExample = {
	tag: 'div',
	props: { style: { position: 'relative', height: '100dvh', overflow: 'hidden' } },
	children: [{
		tag: 'aside',
		props: { 'aria-label': 'Folders', style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: { ttMap: { arg: 'query.drawer', values: { open: '280px' }, default: '64px' } }, display: 'flex', background: 'var(--tt-card)' } },
		ttSnap: {
			edge: 'left', at: { ttExpr: ['coalesce', '{query.drawer}', 'narrow'] }, handle: '.drawer-grab', disabled: '{query.wide}',
			stops: [{ name: 'narrow', size: '64px', run: snapRun('drawer', 'narrow') }, { name: 'open', size: '280px', run: snapRun('drawer', 'open') }]
		},
		children: [
			{ tag: 'ul', props: { style: { flex: '1 1 0', minWidth: 0, overflow: 'auto', margin: 0, padding: 0, listStyle: 'none' } }, children: [{ ttEach: { arg: 'result.items', keyField: 'id', node: { tag: 'li', props: { style: { padding: '12px 16px', whiteSpace: 'nowrap' } }, children: ['{item.title}'] } } }] },
			{ tag: 'div', props: { className: 'drawer-grab', style: { flex: 'none', width: 64, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, children: [
				{ tag: 'button', props: { type: 'button', 'aria-label': 'Folders: change size' }, ttAction: '$ui', ttActionInputs: { op: 'cycle', scope: 'page', key: 'drawer', values: ['open', 'narrow'] }, children: ['Size'] }
			] }
		]
	}]
};

/** The page: filters, presets and the list are separate Components, so typing a preset
 * name or changing a filter never redraws more than it must. */
export const fastPageBlocksExample = [
	{ id: 'filters', type: 'component', component: 'van-filters' },
	{ id: 'presets', type: 'component', component: 'van-presets', source: { action: 'list-presets' } },
	{ id: 'list', type: 'component', component: 'van-list', source: { action: 'list-vans' } }
];

/** A complete post design, written with ordinary elements (/docs/builder/post-designs). */
export const postDesignExample = {
	name: 'Poster post',
	category: 'post',
	args: [
		{ name: 'accent', type: 'color', label: 'Accent colour', default: '#0f766e' },
		{ name: 'showTime', type: 'boolean', label: 'Show the time', default: true }
	],
	render: {
		tag: 'article',
		props: { style: { display: 'grid', gap: '16px', padding: '24px', borderTop: '6px solid {accent}' } },
		children: [
			{
				tag: 'header',
				props: { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
				children: [
					{ ttIf: { arg: 'post.title', then: { tag: 'h2', props: { style: { flex: '1', minWidth: '0', margin: '0', fontSize: '32px' } }, children: ['{post.title}'] } } },
					{ ttIf: { arg: 'showTime', then: { tag: 'small', children: ['{post.time}'] } } }
				]
			},
			{ tag: 'div', props: { 'data-user-post-part': 'text' }, children: ['{post.text}'] },
			{ ttIf: { arg: 'post.hasMedia', then: { tag: 'div', props: { 'data-user-post-part': 'media' } } } },
			{ ttIf: { arg: 'post.hasThings', then: { tag: 'div', props: { 'data-user-post-part': 'things' } } } },
			{ tag: 'footer', props: { 'data-user-post-part': 'actions' } }
		]
	}
};

export const builderGuideSections = [
	{
		id: 'authored-rich-text-and-context-menus',
		title: 'Compose rich-text forms and contextual menus',
		paragraphs: [
			'tt-rich-text is an editable saved intrinsic and safe read renderer. Bind value to an Editor.js document ({kind:"rich-text",blocks:[...]}) or a legacy plain string. name contributes a typed JSON Action input; optional plainTextName contributes canonical plain text from the same awaited editor snapshot. Declare the schema field and Action input as json. readOnly:true displays the value; presentation:"inline" inherits surrounding typography while explicit authored formatting remains. label, placeholder, disabled, required, blockTypes, minHeight and resetKey customize the reusable field. Bind resetKey to the edited record ID when selection changes (not updatedAt); generated tt-form identities already remount descendants after matching create success and preserve uncertain retries. Empty native documents remain empty; legacy angle-bracket strings remain literal text.',
			'Editable rich fields reserve a control but defer their editor engine until first visible intersection or direct focus/pointer interaction. Closed details keep their SDK deferred. An untouched hidden field submits its latest default and matching plain text without starting an engine; required validation still applies. Once opened, its engine and dirty draft survive collapse until record/reset identity changes.',
			'Named Action submission captures ordinary inputs immediately, then awaits each registered editor save before confirmation/execution. Both rich and plain outputs come from one snapshot. Identity changes, unmounted controls and editor failures refuse the submission and retain the draft. Typed Action inputs have no fixed field-count ceiling; names, types, serialized input budgets and execution permissions remain validated.',
			'tt-menu retains its ordinary name/triggerContent button behavior. For an editable context target, set contextMenu:true and author ordinary child containers marked data-tt-menu-slot="target" and data-tt-menu-slot="content", plus a sibling button marked data-tt-menu-trigger=true for touch access. Keep the original primary target button inside the target slot. Pointer contextmenu, ContextMenu and Shift+F10 open the same native top-layer popup without running the primary action. Every menu action remains an ordinary authorized ttAction; fields retain typing and menu hiding does not unmount a submitting form.',
			'These controls require api.things1.50.0, api.things-update1.19.0, api.webpages-resolve1.12.0 and api.actions-run1.41.0 when using more than sixteen input descriptors. Negotiate compatible selected-origin contracts before saving or running. No private application templates, menu commands or credentials are bundled.'
		]
	},
	{
		id: 'map-marker-scale-and-association',
		title: 'Scale and associate authored map markers',
		paragraphs: [
			'With api.maps1.2.0, tt-mapbox accepts markerScale (base multiplier, default1), markerScaleWithZoom (defaultfalse) and markerScaleReferenceZoom (default12). Actual SDK zoom changes adapt the visual multiplier through one animation-frame update without refetching sources or recreating the map/markers. The SDK owns the outer positioning transform; an inner visual wrapper owns scale. Authored scope exposes map.zoom, map.markerScale and map.markerBaseScale. Apply --tt-map-marker-min-target to actual marker buttons to retain screen-sized touch targets while reducing visuals. Native top-layer menus/dialogs keep their own viewport placement.',
			'Optional markerGroupPath reads an explicit key from the existing {point,item} scope. Equal nonempty string or finite-number keys share a visual anchor; colocated unrelated points stay independent. Existing point/item represent the first member; markerGroup exposes key, count, selected and members:[{point,item}] with every original authorized ID/role/data row. Keyed singletons already use the stable group identity, so progressive member arrivals preserve anchors. Original route geometry and camera-fit points remain unchanged. Route labels derive from the complete rank-sorted source items before invalid coordinates are omitted; explicit source markerLabel values remain authoritative.',
			'Optional markerOrderPath names a number in the same {point,item} scope as markerGroupPath; a higher number draws on top. Numeric strings count, true counts as 1, and a shared marker uses the highest order among its members. Any finite number works, including negative and fractional ones. A marker without an order counts as 0, equal orders keep their usual stacking, and ordered markers stay below the map controls. It applies to composed markers and default pins. Example, selected marker on top: { tag: "tt-mapbox", props: { points: { ttArg: "result.items" }, markerOrderPath: "item.zIndex" } } with zIndex on each point, or markerOrderPath: "point.selected".'
		]
	},
	{
		id: 'map-marker-overlap',
		title: 'Keep map markers from covering each other',
		paragraphs: [
			'Set markerOverlap: "group" on tt-mapbox and no marker covers another at any zoom. Markers that would cover each other become one fixed marker with their number, tied to a floating grid of the markers themselves: 2 by 2 for four, 3 by 2 for six, 3 by 3 for nine. The grid goes to the right, else to the left, above or below, where it covers no other marker, grid or map control and lies inside the map, or inside overlayPadding, else fitPadding, when the page sets it. Without such a place only the fixed marker shows, so a crowded map shows numbers first and grids as the visitor zooms in or presses a fixed marker to zoom to its markers. When zooming cannot part them, as with several markers at one address, the press opens their grid over the map, and it scrolls when it is larger than the map. Escape, a press outside, a second press or a map move closes it. The grid of the selected point gets its place first, then the smaller ones. Without markerOverlap, or with "allow", markers draw as before. It needs api.webpages-resolve 1.39.0.',
			'The markers in the grid are the same elements as on the map: their controls, drafts, focus and media stay when they move in and out. They keep the order of the points. A marker that overlaps nothing stays as it is. Sizes are measured as drawn, with markerScale and markerScaleWithZoom, and markerGroupPath joins points first.',
			'To choose what the fixed marker shows, add a direct child of the map with part: "overlap" (a child block with that part on a page, a child node with it inside a Component; saving it needs api.things 1.88.0 and api.things-update 1.47.0). It is drawn once per grid with markerGroup: count, selected, members (each with the point, item and markerGroup its own marker gets, in grid order), first, last, and rows, which lists the { point, item } of every member and also of points that markerGroupPath joined. point and item are those of the first member. Without that child it shows the count. The fixed marker is already a button, read out as its content and then "4 markers here", so put text, icons and images in it rather than more buttons. It grows with its content, and the layout uses its measured size.',
			'A numbered map can show which numbers a grid holds: ranges(list, lambda) writes whole numbers in order with runs joined, so 11, 12, 13 and 14 give "11-14", and 8, 11 and 12 give "8, 11-12". A run that starts below zero is written with "to", as in "-3 to -1". Members without a number are left out. When none has one the text is empty and coalesce falls back to the count, as in the example. Text such as "11" counts as a number. For a number in your own data, read $item.item.position instead of $item.point.markerLabel. For a map without numbers, leave the child out, or use { value: "{markerGroup.count}" }.',
			'Grids follow the order of the points. To choose another order, set markerOverlapOrderPath to a path in the same {point,item} scope as markerOrderPath, such as "item.position". Two numbers compare by value. Anything else compares as text, with the whole numbers in it compared by value, so "Stop 9" comes before "Stop 10". Markers without a value come last, in the order of the points. markerGroup.members, rows, first and last follow the same order. A point that markerGroupPath joined stands where the first of its members would. It needs api.webpages-resolve 1.41.0. "point.position" follows the stops of the route in the order shown, including a suggested order that is not saved: each stop in routeResult carries its place, counted over the whole route and not from 1 again each day, and other markers have none. It needs api.webpages-resolve 1.42.0.',
			'Names that always show under the markers can cover other markers. Mark the name inside the marker with "data-tt-map-overlap-label": "true" in its props, give it position: absolute so that it adds nothing to the size of the marker, and set markerOverlapLabels: "hide" on the map. The map then hides a name where it would cover a marker, a fixed marker, a grid or another name, and in a grid. Of two names that meet, the one that comes first in the grid order stays. Pointing at the marker, focusing it or selecting it (selected on the point) shows its name above everything, and other names give way to a selected one. Names never change which markers share a grid. A hidden name can not be pressed, so put no control in it; it still names its marker for a screen reader. Use one name element in each marker. Without the option, or with "show", names draw as before.',
			'To keep every name on the map instead, set markerOverlapLabels: "place". No name is hidden. A name that would cover a marker, a fixed marker, a grid, a map control or a name placed before it moves to a free place around its own marker: where you drew it, then below, right, left and above the marker, then the four corners, then the same eight places further out, a step at a time. It stays inside the map, or inside overlayPadding, else fitPadding, when the page sets it. A name moves at most a quarter of the shorter side of that area, or as far as the first eight places need, so its line stays short. A thin line, .tt-map-overlap-label-tie, ties a moved name to its marker. The name of the selected marker chooses first, then the grid order decides. Where no place is free the name still shows, where it covers least, so names can lie on each other when there are more of them than room. It covers a marker only when every one of those places would, and it leaves the area before it does. It is never moved out of the map itself. Its marker then has data-label="crowded" in place of "placed", so that a page can style it, for example fainter. Do not change the size of the name under that state: the map would measure it again, and the name could switch between the two states without end. Pointing at the marker, focusing it or selecting it brings its name above everything. Names get their places when a move or a zoom of the map ends and when a size changes. After a pan a name stays where it is while that place is free, and after a zoom every name starts again from where you drew it. A marker outside that area keeps its name where you drew it; the other names keep clear of it where it reaches into the area. The map moves a name with the CSS translate property, added to the translate of your own rules, so never set translate in the inline style of the name; a class or a tt-style rule is fine. A name in a grid shows on demand, as with "hide". It needs api.webpages-resolve 1.50.0.',
			'The fixed marker can have a name as well, such as a list of what it stands for: mark an element inside the part: "overlap" child with "data-tt-map-overlap-label": "true" and give it position: absolute, so that it adds nothing to the size of the fixed marker. "hide" hides it by the same rule as the other names and "place" places it like them; in the order it stands where the first of its markers would (api.webpages-resolve 1.50.0; before that it always drew). It is part of the fixed marker\'s button: a press on it does nothing, so put no control in it. A name that scrolls, with overflow: auto on it or on something inside it, scrolls by wheel and by touch while the map stays still, in a marker and in a fixed marker.',
			'With "place" a name can have a second, smaller form for where the full one finds no free place. The map tries the full form first, then the compact form in the same places, and only then lets the name lie where the compact form covers least. While a name is drawn in its compact form, data-label-form="compact" is set next to data-label: on the marker\'s own element ([data-tt-map-point]), and for the name of a fixed marker on its root, .tt-map-overlap. Write the compact look as tt-style rules under that attribute, for example { selector: \'[data-label-form="compact"] .stop-name\', declarations: { width: "96px", height: "24px" } }, and a rule that hides every line but the first. Without such rules a name has one form and nothing changes. A name that you drew partly outside the map, while its marker is in the area, is moved in as little as that takes, with or without a free place, so the edge of the map never cuts a name whose marker shows (before 1.51.0 such a name stayed where you drew it). The map measures both forms itself before the frame is drawn, and the switch between them starts no new measuring. A name keeps its form while it keeps its place, so panning never switches it. The forms are chosen again after a zoom, when the map changes size, when markers come or go, and when what the name says changes. A screen reader must still get the full text: hide the other lines from the eye only, with height: "1px", margin: "-1px 0 0", overflow: "hidden" and "clip-path": "inset(50%)", not with display: "none" or visibility: "hidden"; or give the marker\'s button the full text as its aria-label. A page may draw a compact name in full again while the pointer is over its marker, while it has the focus or while it is selected, for example with :not(:hover):not(:focus-visible) on the marker in the selector of the compact rules: a name that grows or shrinks that way is not measured and nothing is placed again. While the map measures the two forms it has data-tt-map-measuring on its own element, so add a second selector that starts with [data-tt-map-measuring] and leaves :hover and :focus-visible out; the compact size is then right even when the pointer rests on a name. A name that is always full when selected has one form while selected and is placed first, in full. A tt-style rule can not set position: absolute and can not use the ~ combinator, so write + or :not(:first-child). A name is placed by the sizes its forms end with, so keep a transition between them short. The size of a name must depend on this attribute only, never on data-label. It needs api.webpages-resolve 1.51.0; an older runtime never sets the attribute and draws the full form.',
			'Style it with tt-style around the map: .tt-map-overlap-face (the visible pill), .tt-map-overlap-marker (its button, at least 44 pixels), .tt-map-overlap-grid, .tt-map-overlap-tie and .tt-map-overlap (all three, with data-side="right", "left", "above", "below", "none" or "open"), and .tt-map-overlap-label-tie (the line to a moved name). Any rule wins over the default look. A rule such as .tt-map-overlap-grid .my-pin changes a marker only while it is in a grid. Example: { selector: ".tt-map-overlap-face", declarations: { background: "#2f6f5e" } }.'
		],
		example: {
			name: 'Numbered map', version: 1,
			blocks: [{
				id: 'map', type: 'element', tag: 'tt-mapbox',
				props: { vaultId: 'YOUR_VAULT_ENTRY_ID', height: 480, markerOverlap: 'group', markerOverlapLabels: 'place', points: [
					{ id: 'a', label: 'Bakery', markerLabel: '11', coordinates: [144.96, -37.81] },
					{ id: 'b', label: 'Library', markerLabel: '12', coordinates: [144.9601, -37.8101] }
				] },
				children: [
					{ id: 'pin', type: 'element', tag: 'strong', props: { style: { position: 'relative', display: 'block' } }, children: [
						{ id: 'number', type: 'element', tag: 'span', text: '{point.markerLabel}' },
						{ id: 'name', type: 'element', tag: 'span', text: '{point.label}', props: { 'data-tt-map-overlap-label': 'true', style: { position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap' } } }
					] },
					{ id: 'together', type: 'element', tag: 'span', part: 'overlap', value: { ttExpr: ['coalesce', { ttExpr: ['ranges', '{markerGroup.rows}', '$item.point.markerLabel'] }, '{markerGroup.count}'] } }
				]
			}]
		}
	},
	{
		id: 'map-route-lines',
		title: 'Colour a map route or draw several lines',
		paragraphs: [
			'routeColor on tt-mapbox colours the route line. It takes hex, rgb(), hsl() or var(--name); a variable is read from the map element each time the line is drawn and must hold one of those plain colours. Anything else, including a colour name, keeps the default colour. Example: { tag: "tt-mapbox", props: { route: { ttArg: "result.geometry" }, routeColor: "#167d8d" } }.',
			'routeSegments draws several lines in list order, later ones on top: a list of { id, geometry or points, color, width, opacity, dashed }. geometry is a GeoJSON LineString (or a Feature holding one); points is a list of [longitude, latitude] pairs or records with coordinates, and needs at least two valid ones. color falls back to routeColor, then the default; width is in pixels (default 5, held between 0.5 and 64), opacity is held between 0 and 1 and dashed is true or false. When at least one segment can be drawn, segments replace the single line, and fitBounds includes them. All segments share one map layer, so long lists stay fast; id is an optional label. Example: routeSegments: [{ id: "mon", points: [[144.96, -37.81], [144.99, -37.83]], color: "#c4513c" }, { id: "tue", geometry: { ttArg: "result.tuesday" }, color: "#167d8d", width: 4, dashed: true }].'
		]
	},
	{
		id: 'framework-capabilities',
		title: 'Discover the current Thingtime framework',
		paragraphs: [
			'This is the canonical Builder guide, shared by /docs/builder, documentation search and Lopu’s authoring prompt. Check it before declaring a request unsupported. The library is broader than HTML tags: saved Components wrap registered native adapters, browser Actions and server Actions. A limit of one runtime or tool is not a platform-wide limit.',
			'With tools available, use browse_components to find reusable controls, list_demos to discover installable suites, get_demo with the returned slug to inspect a suite, and get_thing with /render or /steps plus pagination to read a saved definition. Use list_actions and inspect_action for Action inputs, permissions and runtime. Do not invent a tool or operation. Tool availability, selected-origin capability contracts, sign-in/permissions and device/browser support are separate checks.',
			'Web standards (/p/web-standards) exposes the versioned inventory and explicit interactive/inspection/context coverage. tt-web-platform accepts a version: 1 program with JSON document, styles, parameters, declarative steps and registered DOM bindings. Its opaque sandbox and terminable workers keep authored programs outside account authority. It does not accept raw JavaScript strings, arbitrary imports or network destinations. Inspect the exact current example before composing a new program; a standards entry does not imply a fully ported API.',
			'When a building block is missing, identify the exact absent adapter or unavailable browser codec and explain what is needed. Say what was checked and what remains unverified. Never infer that Thingtime cannot perform long-running local work merely because server Actions have short budgets. Keep application layout and settings in editable Component/Page data and reuse registered native functionality.'
		]
	},
	{
		id: 'pitfalls',
		title: 'Common pitfalls & best practices for agents',
		paragraphs: [
			'Read this before authoring or editing a Webpage, Component or Action. Every item came from a real bug on a production interactive page. Each example below is valid against /docs/template-schema.json and is drawn and clicked by the Builder pitfalls browser test, so the markup shown is the markup that works.',
			'1. Selects whose page-state key is missing or "". A select bound with value "{query.key}" shows the option whose value matches. On a first visit, after Reset, or when an older saved preset has no value for a key, the bound value is "". Make the All/Any option the first option and give it value "": missing, "" and Reset then all mean "no filter", where and search skip the condition, and the select always shows its label (Any, All). When a filter must use a non-empty sentinel such as "All" or "0", list it in the condition’s any: { path: "drive", valueArg: "query.drive", any: ["All"] }. When the default is a real choice such as sort "best", add defaultValue beside value: { tag: "select", props: { value: "{query.sort}", defaultValue: "best" } }, and give the ttEach sort the same default. defaultValue works as it does in React (api.webpages-resolve 1.26.0): on an input, select or textarea with no value it is the starting value. On a single select that also has a value it names the option shown whenever no option matches that value (a missing key, "" with no "" option, or a value an older preset saved), while an option that matches the value always wins, so an Any option with value "" stays choosable. On text inputs and textareas an empty value is text the visitor cleared, so there defaultValue only stands in for a missing value. The same default can also be written in value as { ttExpr: ["coalesce", "{query.sort}", "best"] } (coalesce treats missing and "" alike). Without a defaultValue, a single select whose value matches no option shows its first enabled option instead of a blank (since 1.25.0), as browsers do on first draw; older runtimes drew it blank after Reset or a preset load. Checkboxes work the same way: one bound with checked: "{query.awd}" starts unticked while the key is missing; for a ticked default add defaultChecked: true (since 1.27.0; older runtimes drew an unset binding ticked).',
			'2. Row buttons beside a field with the same name (critical). When a ttAction control is clicked, Thingtime sends its ttActionInputs plus every named input, select and textarea in its form group: the nearest fieldset around the control, else the whole Component. A named field wins over a ttActionInputs key with the same name. The failure: a Component has a "Save as" <input name="pname"> and a ttEach of rows in plain divs whose Delete passes ttActionInputs { pname: "{item.n}" }. Clicking Delete on row B sent whatever was typed in the Save box instead of B’s name; the run reported Action ran ✓ and deleted the wrong item, or nothing. Since api.webpages-resolve 1.25.0 a keyed ttEach row is its own form scope inside the group (in Chakra-style templates too since 1.26.0): the row’s own fields beat the control’s ttActionInputs, which beat same-named fields elsewhere in the group, and fields outside the row only fill keys the button leaves unset (a shared "Move to" select still works). The row is the element the ttEach node draws, such as a div, li, tr, fieldset, Box or Card. Still put every independent action group in its own fieldset: the Save input with its button, and each ttEach row node. That works on every runtime, keeps other rows’ fields and unrelated inputs out of the Action (Actions refuse inputs they do not declare), and makes Enter submit the right button. Identify rows by their Thing id ({item.id}), not a display name.',
			'Guard destructive Actions. Declare the identifier as a required input and start with { op: "fail", when: { ttExpr: ["isEmpty", "$input.id"] }, message } so an empty or missing id fails visibly instead of succeeding. When rows are entries in one Thing’s list, fail when no entry matches rather than writing the list back unchanged or appending an empty or phantom entry. Show {last.result.message} and {last.error} next to the controls, and never treat a click as proof: wait for the run status and read back.',
			'3. What refreshes after an Action. Every ttAction run on a live page, whether it succeeds or fails, refreshes every block whose source refreshes automatically (refresh "load", the default, or "interval") in every Component on the page, not only the one clicked; blocks with the same source action and inputs share one request. What does not refresh: sources with refresh "manual" or "live" (a $refresh control refetches every source on the page, including manual and live ones), values copied into page state, $ui component state or remembered state (they are not source data), $ui steps (they never reach the server), and other pages or tabs. Best practice: keep the controls that change a Thing and the list, pills or badges that show it in one Component with one source, so one request feeds both, they redraw together, and {last} reports the result beside the controls. When they must be separate Components, give both the same source binding and the default refresh.',
			'4. Remembered filters (persist: "local") and presets. A key is remembered as soon as any step with persist changes it, and from then on every change keeps the stored copy in step. So put persist only on filter steps, never on the pager: a remembered pg or lim reopens the list on a later page or in Show all mode after a reload or a filter change. Apply a preset with a batch that patches every filter key with persist and resets pg without it. Bind each key from the preset ({item.drive}); a preset saved before a key existed resolves it to "", which falls back to the default (rule 1) instead of filtering out every row. Add each new filter key to the Apply patch and to Reset when you add the filter. The address wins key by key: a key in the URL replaces the remembered value, and remembered keys the URL does not mention still apply, so a shared link can look filtered. Show what is applied, for example "Showing {list.from}–{list.to} of {list.total} (…in all)" with a ttCount of the unfiltered result, and offer a one-click Reset with { op: "reset", scope: "page", keys: [every filter key, "pg", "lim"] }; a key reset to "" is also forgotten from storage.',
			'5. Fast lists and pagination. Use one keyed ttEach with keyField, max, maxArg "query.lim" and pageArg "query.pg" instead of copying the card into ttMap branches per page. Put a pager in before that changes only pg or lim with { op: "query", scope: "page", merge: true, params: { pg: "{list.nextPage}" } } and does not scroll, and a pager in after that runs a $ui batch of the same query merge and { op: "scroll", target: "<list heading id>" }, so paging from the bottom lands at the top of the list. Keep text inputs such as a preset or profile name in their own Component (or a fieldset outside the list Component): a plain named input changes nothing until its button runs, and a list Component that reads only exact {query.key} paths is not redrawn while someone types.',
			'6. Props that are off while you edit. In the Builder canvas, autoFocus, autoPlay, disabled, inert and draggable stay saved and appear in block settings with an "Off while you edit here" note, but are not applied, so a field cannot take focus from the settings panel, media cannot start playing, and a disabled, inert or draggable block can still be selected, moved and text-edited. They apply in View and on the live page; autoFocus and autoPlay never act in previews, cards or display-only embeds. To check one, switch to View. (api.webpages-resolve 1.28.0.)',
			'7. Default words. In { ttArg: "item.title", fallback: "item.address" } fallback is a second path to read when the first is missing, never text to show: fallback: "Map point" draws nothing. For default words use { ttExpr: ["coalesce", "{item.title}", "Map point"] }, which also replaces an empty value.',
			'8. Which Action a control runs. Choose the Action of a control from fixed keys, never from the page address or from rows that other people can write. Write the key in ttAction, or choose between keys that the template holds, for example with ttIf.',
			'9. A list inside a draggable sheet. Without a handle, ttSnap starts a drag from anywhere in the element, so a finger that wants to scroll the list moves the sheet instead. When anything inside the element scrolls, give ttSnap a handle such as ".sheet-grab" that does not contain the list.',
			'Checklist before saving: every select has a readable default for "" and missing (an All/Any option with value "", or defaultValue); every independent form and every ttEach row with controls is its own fieldset; destructive Actions refuse a missing id; the controls and the display of the same Thing share a Component or a source; persist sits only on filter steps; one keyed ttEach pages with maxArg/pageArg; and the page passes a 360px check with a 4–6× CPU slowdown (see Keep pages fast).'
		],
		example: fastListRecipeExample,
		examples: [
			{ title: 'Filter selects with readable defaults (pitfall 1)', value: pitfallFilterSelectsExample },
			{ title: 'Preset manager: fieldsets per form and per row, Apply without remembering pg (pitfalls 2–4)', value: pitfallPresetManagerExample },
			{ title: 'Delete Action that refuses a missing id (pitfall 2)', value: pitfallDeleteActionExample },
			{ title: 'Page blocks: filters, presets and the list as separate Components (pitfall 5)', value: fastPageBlocksExample }
		]
	},
	{
		id: 'fast-pages',
		title: 'Keep pages fast: inputs, lists, filters and sorting',
		paragraphs: [
			'Every page should feel instant: a typed character, a select and a filter change paint on the next frame, even with hundreds of cards and thousands of photos on a phone. Follow the same practices as React and Vue apps. Measurements and runtime details: https://github.com/lopugit/thingtime/blob/main/docs/builder-performance.md.',
			'Read exact page-state keys: {query.maxPrice}, valueArg "query.sort", arg "query.state". A live component redraws only when a key it reads changes. Reading query whole ({query}, arg "query"), a computed key such as query.{item.key}, or the word query anywhere else in the template makes it redraw on every page-state change. The op: "query" of a $ui step does not count. A component holding tt-change or tt-mapbox still redraws on every page-state change, so keep those out of the component that draws a long list.',
			'Keep controls and long lists in separate components. Filters, search boxes and name fields go in one component and write page state with $ui { op: "set", scope: "page", key }; the list goes in another and reads {query.key}. Typing in a field the list does not read then leaves the list alone. Keep one long list per component.',
			'Filter, search, sort and count in the template with where, search and sort on ttEach, tt-collection and ttCount over the loaded result: no request, no Apply button, nothing thrown away. Bind a source input to page state only when the server must do the work (another page, a server search, another record), and list every view-only input such as sort or filters in the source retainOnInputChange so the previous result stays on screen while the next loads. This works on a block or Component source and on the source prop of a tt-collection; an input that is not listed, an ID input or a change of account still clears the old rows. Send typed input to a source through tt-change with debounceMs or queryKey. A ttArg fallback, in a source input or a template, is another path and never literal text; for default words in a template use ttExpr coalesce.',
			'A private page whose activationAction runs when it opens reads a source twice only when it has to. A source that names a queryResult key in its inputs ({query.selectedId}, also through a block argument) waits for the first run and then reads with the key; its last content stays on screen meanwhile. The wait ends when the run succeeds, fails or times out, and a key in the link or chosen by the person never waits. Every other source reads at once. It is read again after the run only when the Action may have written: any step other than compute, fail, return, things.get, things.search and, in a browser Action, an http.request for GET /api/v1/things or GET /api/v1/things/search, or a run of 60 steps or more. A things.ensure step, single or a batch, counts as reading when each of its Things was there at least a minute before: its trace entry then says reads: true (api.actions-run 1.56.0). Later runs (a new day, Retry, a tab opened in the background) read every source again. When the Action writes, list the Actions of the sources that show what it wrote in activationAction.readAfter, for example readAfter: ["list-today"]: those wait too, and the rest are not read twice. Leave readAfter out if you are not sure; a source you forget to list shows the data from before the run until the next refresh. Write each Action as the source writes it. Saving it needs api.things 1.86.0. Details: https://github.com/lopugit/thingtime/blob/main/docs/builder-browser-actions.md.',
			'$ui text inputs, textareas, selects, checkboxes and radios show the change at once. Every page-state change (a field, a profile or pager button, Clear, tt-change queryKey) is applied as a React transition, so the tap or key paints on the next frame and the list redraw behind it never blocks. Clear, saved values and navigation still write the field. Bind a field value to its own key.',
			'ttEach rows are keyed by item (keyField, default id) and memoised: when a filter, sort or unrelated page-state key changes, an unchanged card is neither resolved nor rendered again and React moves its DOM instead of rewriting it. A row is drawn again only when its item changes or a value it reads from outside the row changes, so keep rows reading only what they show (avoid {index} or {n} in a card unless it is displayed). Page with maxArg/offsetArg/pageArg instead of duplicating the card per page (see Fast lists). Show one photo per card with tt-carousel rather than every photo inline, use thumbnail-sized files for thumbnails, never set loading "eager" on repeated images, give images a fixed size or aspect-ratio, and return only the fields the page draws.',
			'Before saving, test at 360px with a 4–6× CPU slowdown in browser developer tools: type into each field, open and change each select and scroll to the bottom. Each interaction should paint within about 100ms.',
			'To prove which Components redraw when one key changes, developers can run npm --prefix remix run check:builder-rerenders -- --page <Builder export>.json --key <key> --allow <Components that read it> in the Thingtime repository. It fails when any other Component renders again; --lint-only only flags templates that read query whole. How to read the output: https://github.com/lopugit/thingtime/blob/main/docs/builder-performance.md.'
		]
	},
	{
		id: 'fast-lists',
		title: 'Fast lists: keyed rows, pages and virtualized windows',
		paragraphs: [
			'Keyed rows. ttEach gives every row its item’s identity, like a React key: keyField (or key) names a field of the item, as a path such as "vin" or "meta.slug"; the default is id, then an object entry’s key, then a plain string or number item itself. key: false switches keying off. A repeated identity gets a ~1, ~2 suffix so keys stay unique. Rows bind itemKey.',
			'Memoised rows. On a live page an unchanged keyed row is neither resolved nor rendered again when a filter, a sort or an unrelated page-state key changes: React moves its DOM instead of rewriting it, so photos do not reload and scrolled carousels keep their place. A row is drawn again only when its item object changes (a new source result) or a value it reads from outside the row changes: {query.currency}, a component argument, its itemState. A tick written as a ttIf with op: "includes" over page.selection.<key>.items and valueArg: "item.id" counts as that row’s own yes or no, so ticking one row draws one row. Reading {index}, {n}, {first} or {last} in a card ties it to its position, so it redraws when it moves.',
			'Pages without duplicated cards. max (a number) or maxArg (a scope path: page state such as query.limit, a component argument, or a $ui value) sets how many rows show. offset (a number), offsetArg (a scope path) or pageArg (a 1-based page number path) sets where the window starts; offsetArg wins over pageArg, which wins over offset. "all", 0 or false in maxArg shows every item; an empty or missing value falls back to max, like an empty filter. where, search and sort apply first, and an offset past the end shows the last page, so narrowing a filter never strands the viewer on an empty page.',
			'Derived values. With any window key (offset, offsetArg, maxArg, pageArg, before or after), each row and the before/after nodes read list: total, count, offset, pageSize, limited, page, totalPages, startIndex and endIndex (0-based, end exclusive), from and to (1-based, inclusive), hasMore, hasPrevious, nextOffset, previousOffset, nextPage, previousPage and showingAll. Rows also get total, remaining (items after this page) and position (1-based place in the whole filtered list). before and after render once around the rows, for example a pager, and are left out when the filtered list is empty (empty shows instead).',
			'Virtualized windows. virtualize: true, or { estimate: rowHeightPx, overscan: px } (defaults 320 and 1200), mounts only the rows near the screen. Every other row is one empty element of its last measured height in the same grid, list or table, so layout and the scrollbar stay put. It is opt-in because find-in-page, #id links and screen-reader browsing cannot reach rows that are not mounted; printing mounts them all. Prefer a page window for browsing; use virtualize for one very long continuous list. It applies to HTML component templates; Chakra templates and expanded Builder collections keep progressive drawing.',
			'Expanded Builder collections (individually editable blocks) keep keyField, maxItems, maxArg, offset, offsetArg and pageArg and bind the same list values. before, after and an element empty become their own blocks (marked before, after or empty) drawn around a window with items, with {list.*} in scope.',
			'Expand into editable blocks was retired on 18 December 2026: every element of a Component is selected and edited in place (see Editing a Component in place). Pages expanded before then keep their blocks, which still draw what the Component drew.',
			'Requires the Builder runtime in api.webpages-resolve 1.22.0 or newer on the selected origin; older runtimes ignore the new keys and draw every item.'
		],
		example: {
			ttEach: {
				arg: 'result.items', keyField: 'id', max: 12, maxArg: 'query.limit', pageArg: 'query.page',
				where: [{ path: 'body', valueArg: 'query.body' }], sort: { valueArg: 'query.sort', options: { cheap: { path: 'price' } } },
				before: { tag: 'p', props: { role: 'status' }, children: ['Showing {list.from}–{list.to} of {list.total}'] },
				node: { tag: 'article', props: { className: 'card' }, children: [{ tag: 'h2', children: ['{item.title}'] }] },
				after: {
					tag: 'nav', props: { className: 'pager' }, children: [
						{ tag: 'button', props: { type: 'button', disabled: { ttIf: { arg: 'list.hasPrevious', then: false, else: true } } }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'page', value: '{list.previousPage}' }, children: ['Previous'] },
						'Page {list.page} of {list.totalPages}',
						{ tag: 'button', props: { type: 'button', disabled: { ttIf: { arg: 'list.hasMore', then: false, else: true } } }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'page', value: '{list.nextPage}' }, children: ['Next'] },
						{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'batch', steps: [{ op: 'patch', scope: 'page', values: { limit: 'all', page: '' } }, { op: 'scroll', target: 'results' }] }, children: ['Show all {list.total}'] }
					]
				},
				empty: { tag: 'p', children: ['No matches'] }
			}
		},
		examples: [
			{ title: 'Virtualized long list', value: { ttEach: { arg: 'result.items', virtualize: { estimate: 560, overscan: 1200 }, node: { tag: 'article', children: ['{item.title}'] } } } },
			{ title: 'Offset from a component argument', value: { ttEach: { arg: 'result.items', maxArg: 'pageSize', offsetArg: 'query.offset', node: { tag: 'li', children: ['{position}. {item.title}'] } } } }
		]
	},
	{
		id: 'scrolling',
		title: 'Scroll to elements: #id links, $ui scroll and data-tt-reveal',
		paragraphs: [
			'In-page links. An a with href "#results" scrolls smoothly to the element with id results on the same page and records #results in the address, without a router navigation, remount or refetch. href "#" or "#top" scrolls to the top. Ctrl/⌘/Shift/Alt-clicks keep the browser’s behaviour, and an id that is not on the page leaves the click alone. Opening /p/<page>#results scrolls there once that element draws, waiting a few seconds for progressive rows. Visitors who ask the system for reduced motion get an instant jump.',
			'$ui scroll (also scrollTo): { op: "scroll", target: "results" | "#results" | "top" | "bottom", behavior: "smooth" (default) | "auto", block: "start" (default) | "center" | "end" | "nearest", offset: pixels to stop above the element, e.g. a sticky header }. top and bottom scroll the scrolling panel around the control, or else the page. A target that the change before it is still drawing is waited for over a few frames. $ui focus: { op: "focus", target: "search-box", select: true, preventScroll: true } moves keyboard focus.',
			'$ui batch runs up to 32 $ui steps from one control in order, for example widen the window and then scroll: { op: "batch", steps: [{ op: "patch", scope: "page", values: { limit: "all" } }, { op: "scroll", target: "results" }] }. Steps cannot nest another batch.',
			'data-tt-reveal works on any template node in a Component, on element blocks and on component blocks. When its bound value changes to a selected value (non-empty text other than "false", any number, or true) the element scrolls into the nearest visible area. data-tt-reveal-block (start | center | end | nearest, default nearest) and data-tt-reveal-behavior (smooth | auto) adjust it. An unchanged value never scrolls, so background refreshes leave the page alone, and editors and previews never scroll. Bind it to a selection, e.g. { ttIf: { arg: "item.id", op: "eq", valueArg: "query.selected", then: true, else: false } }.',
			'A list keeps its place (schema 1.25.0). Put "data-tt-keep-scroll": "<name>" on the element that scrolls, on a template node or an element block. While the element is drawn, the page remembers its scroll position under that name. When an element with the same name is drawn again on the same page, for example after a detail view or a form closes, it goes back to that position at once, without animation, also for visitors who ask for reduced motion. Rows that arrive later are waited for: the list goes as far as its rows allow, and further as more arrive, for at most 3 seconds. It stops the moment the person scrolls, touches or presses in the list or presses a key, and when a $ui scroll step or a data-tt-reveal scrolls in the list. It never moves a list that the person has begun to scroll.',
			'What to know about data-tt-keep-scroll. 1: the memory is one position for each viewer, page and name. It lasts until the tab is reloaded or closed, it is not saved anywhere, and it is no page state, so it redraws nothing. A page may use any number of names. 2: the name may hold template values. To start at the top after a filter change, put the filter value in the name: "addresses-{query.groupId}". Each value then has its own position, and a list that takes a new name while it stays drawn goes to the top, or to where that name was. There is no step to forget a position. 3: it acts when the element is drawn again, as when a ttIf or ttMap shows its view again. An element that you only hide with CSS is not drawn again. 4: it does nothing in Builder Edit, in previews and in display-only places. 5: it may share its element with ttReorder, ttSnap or data-tt-reveal. When the list is drawn again, its remembered position wins over a data-tt-reveal in it; a reveal that changes after that wins. 6: with virtualize the position in pixels comes back. The same row is there when the rows are as tall as estimate; rows of other heights are measured again as they draw. 7: a component block does not take it in props. Put it on the element that scrolls.',
			'A component block takes props { id, data-tt-reveal, data-tt-reveal-block, data-tt-reveal-behavior }: id makes the whole block an #id link target, and data-tt-reveal (a value or a {path} binding against the page scope) scrolls it into view. Other component-block props are ignored. Saving them requires api.things 1.73.0 or api.things-update 1.33.0, and rendering them api.webpages-resolve 1.22.0.'
		],
		example: { tag: 'a', props: { href: '#results' }, children: ['Jump to results'] },
		examples: [
			{ title: 'Back to top', value: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'scroll', target: 'top' }, children: ['Back to top'] } },
			{ title: 'Reveal the selected card', value: { tag: 'article', props: { 'data-tt-reveal': { ttIf: { arg: 'item.id', op: 'eq', valueArg: 'query.selected', then: true, else: false } }, 'data-tt-reveal-block': 'center' }, children: ['{item.title}'] } },
			{ title: 'Component block anchor', value: { id: 'van-cards', type: 'component', component: 'van-cards', props: { id: 'results', 'data-tt-reveal': '{query.focus}' } } },
			{ title: 'A list that keeps its place, one position for each group', value: { tag: 'ul', props: { 'data-tt-keep-scroll': 'addresses-{query.groupId}', style: { overflowY: 'auto', maxHeight: '60vh' } }, children: [{ ttEach: { arg: 'result.items', node: { tag: 'li', children: ['{item.title}'] } } }] } }
		]
	},
	{
		id: 'state-and-transitions',
		title: 'Per-item state, partial query updates and transitions',
		paragraphs: [
			'Per-item state (useState for each card). Add item: "{itemKey}" to any $ui operation inside a keyed ttEach row; it changes only that row’s state, which the row reads as {itemState.<key>}: { op: "toggle", key: "open", item: "{itemKey}" } with { ttIf: { arg: "itemState.open", then: details } }. It lives in this component instance (not page state), survives filters, sorting and paging, and only the changed row redraws. Keys follow the $ui key rules; __proto__, constructor and prototype are refused as item ids.',
			'Selecting rows. A tick button runs $ui { op: "toggle-member", scope: "page", key: "picked", value: "{item.id}" }; every Component reads page.selection.picked.items and .count, and a row shows its tick with { ttIf: { arg: "page.selection.picked.items", op: "includes", valueArg: "item.id", then, else } }, also for aria-pressed. Put the same object with range: true in data-tt-modifier-action-inputs on a row’s button type="button": Control or Command click ticks the row without running its own action, and a Shift click, or Shift with Space on the focused row, adds every row from the one ticked last to this one, in the order on screen. It is one page-state change. With nothing ticked yet, or when a filter or a virtualized window means that either end or a row between is not drawn, it ticks this row only. Give touch users an ordinary tick button too.',
			'Select all is { op: "set-members", scope: "page", key: "picked", values: { ttExpr: ["map", "{result.items}", "$item.id"] } }. mode is replace (default), add or remove. Optional context, the same on every step, separates uses of one key: writing in another context starts a fresh list. set-members and range need api.webpages-resolve 1.38.0; older runtimes ignore them.',
			'Partial query updates. { op: "set" | "patch" | "toggle" | "reset", scope: "page" } already change only the named page-state keys. { op: "query", scope: "page", merge: true, params: { sort: "price" } } now merges too, instead of replacing every other key; without scope, op "query" with merge: true navigates and keeps the other URL parameters, and replace: true replaces the history entry instead of adding one.',
			'$ui toast shows the page’s own short message through Thingtime’s notification: { op: "toast", title: "Saved" (up to 120 characters), description (up to 400), status: "info" | "success" | "error" }. Combine it with other steps in a batch.',
			'One broken block never blanks the page: a block that fails to draw shows one inline “could not be shown” message with Try again, and every other block keeps working. Saving a new version of the block retries it.',
			'Transitions. Every page-state change, whether from a typed field, a select, a checkbox, a radio, a profile or pager button, Clear, or a tt-change queryKey, runs as a React transition. The control shows its new value at once and the lists that read the key redraw behind it in small, interruptible steps, so a tap never waits for a long task on a phone. Component-local state without scope stays immediate.'
		],
		example: { tag: 'article', children: [{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'toggle', key: 'open', item: '{itemKey}' }, children: ['Details'] }, { ttIf: { arg: 'itemState.open', then: { tag: 'p', children: ['{item.notes}'] } } }] },
		examples: [{ title: 'Tick a row, a range or all of them', value: { tag: 'section', children: [
			{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'set-members', scope: 'page', key: 'picked', values: { ttExpr: ['map', '{result.items}', '$item.id'] } }, children: ['Select all'] },
			{ ttEach: { arg: 'result.items', node: { tag: 'button', props: { type: 'button', 'aria-pressed': { ttIf: { arg: 'page.selection.picked.items', op: 'includes', valueArg: 'item.id', then: 'true', else: 'false' } }, 'data-tt-modifier-action-inputs': { op: 'toggle-member', scope: 'page', key: 'picked', value: '{item.id}', range: true } }, ttAction: '$ui', ttActionInputs: { op: 'toggle-member', scope: 'page', key: 'picked', value: '{item.id}' }, children: ['{item.title}'] } } }
		] } }, { title: 'Change one query key', value: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'query', scope: 'page', merge: true, params: { sort: 'price' } }, children: ['Cheapest first'] } }]
	},
	{
		id: 'editing-components',
		title: 'Editing a Component in place',
		paragraphs: [
			'Edit shows the live page with its data: the matching branch of each condition, every row of a list, hidden blocks hidden. Sources, effects and the page’s activation Action run as they do in View. A click selects a block instead of using it, and in a list it selects the one block that draws every row. Layout and Builder show the parts of the page instead: every branch, one row for each list, and hidden blocks.',
			'To use the page while editing, for example to open another view, hold Alt (Option) while you click or choose Interact in the toolbar. Page state then changes in memory only, and no Action runs; run Actions in View. To reach a block that the page does not show now, choose it under Blocks: it is drawn until you clear the selection or choose Back to live, and that is never saved.',
			'Every element inside a Component is its own Builder element. In Edit, nothing needs expanding: the Components | Elements switch in the toolbar sets what a click picks. With Components, the first click selects the whole component; a click inside the selected component then picks the element under the pointer. With Elements, the first click picks the element straight away. Esc steps out: element, then the element around it, then the component.',
			'The inspector shows the selected element’s path, its tag, text, class, attributes and CSS, with Select parent, Move up, Move down, Duplicate, Delete and Add inside (text, box, image, button, link). Click selected literal text on the canvas to type over it. Text with {placeholders} shows data and is changed in the inspector; on a page block outside a Component, click it once selected to type over the text with its {placeholders}.',
			'Parts that draw no box of their own (tt-style, tt-effect and other built-in controls, and wrappers such as Shown if, Each item, Repeat, Values and Use) cannot be clicked. They show in the path above the selected element and in its Inside list; select one there and edit its Settings as data. A wrapper keeps its content when its settings change.',
			'An element drawn once per list item is one element: an edit changes every copy, and the canvas outlines them all. Changes show at once everywhere the Component is used on the page and save to the Component Thing with Save. Only the Component’s owner can change it; someone else’s Component stays read-only until you make your own copy.'
		]
	},
	{
		id: 'arguments',
		title: 'Component arguments: values each use of a Component sets',
		paragraphs: [
			'An argument is a named value a Component reads and each page block sets for itself, the way a React component reads props. The Component lists its arguments in crystal.args: [{ name, label?, description?, default? }]. Each Component block on a page sets its own values in args: { name: value } and may read a value from data with argBindings: { name: "path" }. A block value wins over the Component’s saved value (crystal.savedArgs), which wins over the argument’s default.',
			'A value is any Thing value: text, a number, yes/no, a Thing (an object with its own named values, each again any value) or a list of values. There is no fixed list of argument types. Inside the Component, read a value as {name}, a property of a Thing value as {person.name}, and loop over a list value with ttEach arg: "person.langs". ttArg, ttIf, ttCount and ttExpr read arguments by the same names. A Thing value is data only: template operators in it do nothing, and a value shaped like an element is drawn without its Action, reorder or source. Write every control in the Component itself.',
			'type on an argument is an optional input hint (string, text, number, boolean, enum with options, color) that picks a simpler input in the Builder. It does not limit the value. argBindings stay a text, number or yes/no path.',
			'In the Builder, select a Component block: Arguments lists every argument with an input for this block’s value. Use the Text / Number / Yes/no / Thing / List switch to change what kind of value it holds; a Thing shows its named values with Add property, a list shows its items with Add item. "Use parent data" binds the value to a path, and "Use component’s value" clears the block’s own value. The Component’s owner can add and remove arguments there too; the new argument is saved to the Component with Save.',
			'Element blocks take arguments too. Select any element block (text, heading, button, box…) and add an argument under Arguments; its value is in scope for that block and everything inside it, so a heading with the text "Hello {who}" draws the value of who.',
			'Arguments replace child templates. To turn a part of an existing Component that uses ttTemplates into its own Component, select an element inside that part in the Builder and choose Make its own Component. Each props.x the part read becomes an argument x; the new Component is created private to you, and every use of the part in the parent is replaced with ordinary elements that draw the same output, saved with Save. Parts that use other parts, take computed props or whose slot content reads props are refused with a message saying what to change first.',
			'Saving a Component or page whose arguments have no type, have a Thing or list default, or whose block args hold a Thing or list needs api.things 1.81.0 and api.things-update 1.41.0; older servers refuse them.'
		],
		example: { name: 'Profile card', args: [{ name: 'person', label: 'Person', default: { name: 'Ada', langs: ['en', 'fr'] } }, { name: 'accent', type: 'color', default: '#3b82f6' }], render: { tag: 'article', children: [{ tag: 'h3', children: ['{person.name}'] }, { tag: 'ul', children: [{ ttEach: { arg: 'person.langs', node: { tag: 'li', children: ['{item}'] } } }] }] } },
		examples: [
			{ title: 'Component block setting a Thing value', value: { id: 'grace', type: 'component', component: 'profile-card', args: { person: { name: 'Grace', langs: ['en'] } } } },
			{ title: 'Element block with an argument', value: { id: 'greeting', type: 'text', style: 'heading', text: 'Hello {who}', args: { who: 'world' } } }
		]
	},
	{
		id: 'composition',
		title: 'Child templates: props, slots and children inside a Component',
		paragraphs: [
			'Deprecated (18 December 2026): existing pages keep working, but do not author new ttTemplates, ttUse or ttSlot. Hidden named parts cannot be selected or edited as blocks. Write each part as ordinary elements in the Component (every element is selected and edited in place in the Builder) and pass values in through Component arguments (see Component arguments), or place another saved Component as its own block. In the Builder, Make its own Component turns a template part into a saved Component with arguments.',
			'Name parts of a Component’s template with ttTemplates and draw them with ttUse, the way a React component draws child components. ttTemplates: { name: node } sits on an element, usually the root (a saved render’s root must be an element): { tag: "section", ttTemplates: { card: … }, children: [ … ] }. It can also wrap a node: { ttTemplates: { … }, node: … }. The names reach that element, everything inside it and the templates themselves, so a template can use its siblings and itself (a tree, up to 32 levels deep). An inner ttTemplates adds names and can shadow an outer one. Names are literal: a letter or _ followed by up to 63 letters, digits, _ or -.',
			'{ ttUse: "card", props: { title: "{item.name}", price: { ttArg: "item.price" } } } draws card. props is worked out in the caller’s scope (tokens, ttArg and ttExpr all work) and read inside the template as {props.title}. A template sees only props and the page’s own context (query, page, viewer, last, clock, itemStates), never the caller’s other names such as item or a component argument, so it draws the same wherever it is used. An unknown name draws fallback, or nothing.',
			'Slots are React children. children: [ … ] (the default slot) and named slots: { actions: [ … ] } draw where the template puts { ttSlot: "default" } or { ttSlot: "actions", fallback: … }. Slot content is worked out in the caller’s scope, so a card used in a ttEach row can carry that row’s own buttons. A missing slot draws its fallback.',
			'Render slots (render props): { ttSlot: "row", bind: { item: { ttArg: "item" }, n: "{n}" } } gives the slot content values from the template, read by the caller as {slot.item.name} and {slot.n} alongside its own names. Use it for a reusable list or table layout whose row markup each use chooses.',
			'In lists. A keyed ttEach row that uses a template is memoised on everything the row and every template it can draw read, so a template reading {query.currency} redraws its row when that key changes and at no other time. Every use draws from the one definition; nothing is copied per row, and each part stays individually editable in the template.',
			'Sharing and copies. Action references inside a template body must be literal (ttAction: "save-van"), because props are run-time values; a control the caller chooses belongs in a slot, where it is checked in the caller’s scope. Sharing checks, page copies and media copying go through template bodies, slots and fallbacks, and a media address passed as a prop is copied like one written in a src. A saved Component from another Thing is still placed with a component block (or as a tt-mapbox child); naming one inside a template is planned (docs/builder-react-parity.md).',
			'Drawing them requires api.webpages-resolve 1.23.0 on the selected origin; saving requires api.things 1.74.0 or api.things-update 1.34.0.'
		],
		example: {
			tag: 'section',
			props: { className: 'vans' },
			ttTemplates: {
				card: {
					tag: 'article', props: { className: 'card' }, children: [
						{ tag: 'h3', children: ['{props.title}'] },
						{ tag: 'p', children: ['{props.price}k'] },
						{ tag: 'footer', children: [{ ttSlot: 'actions', fallback: { tag: 'span', children: ['Sold'] } }] },
						{ ttSlot: 'default' }
					]
				}
			},
			children: [{
				ttEach: {
					arg: 'result.items', keyField: 'id',
					node: {
						ttUse: 'card',
						props: { title: '{item.make} {item.model}', price: { ttExpr: ['round', { ttExpr: ['div', '{item.price}', 1000] }] } },
						slots: { actions: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'selected', value: '{item.id}' }, children: ['View'] } },
						children: [{ tag: 'p', children: ['{item.notes}'] }]
					}
				}
			}]
		},
		examples: [
			{ title: 'Recursive tree', value: { tag: 'ul', ttTemplates: { branch: { tag: 'li', children: ['{props.node.name}', { ttIf: { arg: 'props.node.children', op: 'exists', then: { tag: 'ul', children: [{ ttEach: { arg: 'props.node.children', node: { ttUse: 'branch', props: { node: { ttArg: 'item' } } } } }] } } }] } }, children: [{ ttEach: { arg: 'result.folders', node: { ttUse: 'branch', props: { node: { ttArg: 'item' } } } } }] } },
			{ title: 'Render slot', value: { tag: 'div', ttTemplates: { table: { tag: 'table', children: [{ tag: 'tbody', children: [{ ttEach: { arg: 'props.rows', node: { tag: 'tr', children: [{ ttSlot: 'row', bind: { row: { ttArg: 'item' } } }] } } }] }] } }, children: [{ ttUse: 'table', props: { rows: { ttArg: 'result.items' } }, slots: { row: [{ tag: 'td', children: ['{slot.row.name}'] }, { tag: 'td', children: ['{slot.row.price}'] }] } }] } }
		]
	},
	{
		id: 'expressions',
		title: 'Derived values: ttExpr, ttLet and ttIf.expr',
		paragraphs: [
			'{ ttExpr: [fn, ...args] } works out a value with the same closed function catalogue Actions use: no eval, no network, no access to object internals. Math: add sub mul div mod pow min max abs floor ceil round clamp sqrt seededInt hash. Logic: eq ne lt lte gt gte and or not if coalesce isEmpty typeof. Text: concat upper lower trim capitalize slice length len join split includes startsWith endsWith replace encodeURIComponent padStart toNumber toString. Lists: get first last filter map find findIndex some every sum avg count sortBy reverse range ranges uniq indexOf pluck flatten append indexBy groupBy. Objects: merge set pick omit keys values entries has. Dates: dateParts dateAdd dateDiff dayOfYear isoDate civilDateRange formatDate. Random: random randomInt chance randomPick, for dice, shuffles, surprise picks and games; seededInt gives the same number for the same seed. Server-only function packs are refused.',
			'Arguments: "{path}" is the raw value at path (a list stays a list); "Text {path}" is text with tokens filled in; { ttArg: "path" } is the raw value; a nested { ttExpr: [...] } is another call; "$item", "$item.price" and "$index" are the element inside a list function’s lambda (filter, map, sortBy, sum, count, find…); "$$text" is the literal text "$text"; anything else is itself.',
			'A result is memoised per template node on the values it reads, like useMemo: grouping five hundred vans by make runs again only when that list changes, not when someone types in an unrelated field. Random calls are the exception, like Math.random() in a React render: an expression that calls random, randomInt, chance or randomPick is worked out afresh each time its node is drawn, so every list row gets its own value and a redraw rolls again. A keyed row keeps its roll until that row redraws; to roll on demand, have the Component or row read a value a button changes (for example a $ui increment of rolls shown as "Roll {rolls}"), and bind the roll with ttLet when several places must show the same one. onError draws when the call fails or is refused (a wrong number of arguments, an unknown or refused function); without onError the node draws nothing.',
			'{ ttLet: { bind: { cheap: { ttExpr: [...] }, heading: "{props.title}" }, node: …, onError? } } names values for node. Binds run in order, so a later one can read an earlier one. Names are a letter or _ and up to 39 letters, digits or _; query, page, viewer, itemStates and object-model names are refused. ttIf takes expr in place of arg and op: { ttIf: { expr: ["gte", "{item.year}", 2020], then: …, else: … } }.',
			'Filter lists with where, search and sort on ttEach (they keep rows memoised and the URL in charge); use ttExpr for totals, groupings, formatted text and conditions they cannot express. Drawing requires api.webpages-resolve 1.23.0 (1.24.0 for the random functions); saving requires api.things 1.74.0 or api.things-update 1.34.0.'
		],
		example: {
			ttLet: {
				bind: {
					shown: { ttExpr: ['filter', '{result.items}', { ttExpr: ['lte', '$item.price', { ttExpr: ['toNumber', '{query.maxPrice}'] }] }] },
					total: { ttExpr: ['sum', '{shown}', '$item.price'] }
				},
				node: { tag: 'p', props: { role: 'status' }, children: [{ ttExpr: ['count', '{shown}'] }, ' vans, $', { ttExpr: ['round', '{total}'] }, ' in total'] },
				onError: { tag: 'p', children: ['Totals unavailable'] }
			}
		},
		examples: [
			{ title: 'Condition from an expression', value: { ttIf: { expr: ['and', { ttExpr: ['gte', '{item.year}', 2020] }, { ttExpr: ['lt', '{item.km}', 100000] }], then: { tag: 'span', props: { className: 'badge' }, children: ['Low km'] } } } },
			{ title: 'Roll a die and pick a surprise van', value: { tag: 'div', children: [
				{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'increment', key: 'rolls' }, children: ['Roll again'] },
				{ ttLet: { bind: { roll: { ttExpr: ['randomInt', 1, 6] }, pick: { ttExpr: ['randomPick', '{result.items}'] } }, node: { tag: 'p', children: ['Roll {rolls}: you rolled {roll}. Try the ', { ttArg: 'pick.title' }, '!'] } } }
			] } }
		]
	},
	{
		id: 'effects',
		title: 'Effects, timers, visibility and keyboard shortcuts: tt-effect',
		paragraphs: [
			'tt-effect runs $ui steps when something happens, the way useEffect, timers, an IntersectionObserver, focus, blur, scroll or a keyboard listener do in React: { tag: "tt-effect", props: { on, run, … }, children? }. run is one $ui step or a list of steps run in order. on is "mount" (once, when it first draws), "change" (when deps changes), "interval" (every intervalMs), "visible" or "hidden" (when its children scroll into or out of view), "focus" or "blur" (when focus enters or leaves its children), "scroll" (when the window, or an element inside it with target "self", scrolls) or "key" (a keyboard shortcut). It draws its children unchanged; visible, hidden, focus, blur, scroll and key with target "self" wrap them in one block, or a 1px marker when there are none, to watch.',
			'change: deps is any value or binding, such as "{query.sort}" or ["{query.make}", "{query.year}"]. The steps run when it changes after the first draw (immediate: true also runs them on the first draw), and debounceMs waits for typing to settle. interval: intervalMs (default 1000, shortest one frame) and times (stop after that many runs); it pauses while the window is hidden and stops when its node leaves the page. visible and hidden: rootMargin ("400px" or "0px 0px 200px") and threshold (0–1) tune when it fires, and once: true stops after the first run, for example to show the next page before the visitor reaches the end.',
			'key: keys is a list of shortcuts such as "Escape", "/", "mod+k" (⌘ on Apple devices, Ctrl elsewhere), "shift+?" or "ctrl+alt+ArrowUp"; esc, space, up, down, left, right, return, del and plus are accepted names. A modifier that is not named must not be held; Shift is ignored for punctuation unless named. Shortcuts do not fire while someone types in a field (Escape still does) unless inFields: true. preventDefault: true stops the browser’s own handling, and target: "self" listens only while focus is inside the effect’s children. focus and blur use the same wrapper: moving focus between its children counts as neither. scroll with threshold above 0 runs when the scroll position crosses that fraction of the range (0 runs as it scrolls, at most once a frame); target "self" watches the scrolling elements inside the effect, and the default watches the window. once: true stops focus, blur and scroll after the first run. debounceMs waits for a burst of scrolls to settle.',
			'Effects run $ui steps only, never an Action, so nothing runs as the visitor without their own gesture. Automatic triggers (mount, change, interval, visible, hidden, focus, blur, scroll) skip gesture-only steps: copy, download, toast, search, back and a query navigation. A key press is the visitor’s gesture, so a key effect may run every $ui step. Effects never run in the Builder’s Layout and Builder modes or a display-only preview; in Edit they run, and a key effect only while you use the page with Interact. A change effect that keeps changing its own deps, or a focus, blur or scroll effect whose own steps keep firing it, is stopped after 50 runs in a second (3 seconds for scroll), with a console warning. The visitor’s own scrolling never counts towards that.',
			'Prefer behaviour on the control itself; page-state reads already redraw what depends on them. Requires api.webpages-resolve 1.23.0. Focus, blur and scroll triggers require 1.32.0. tt-effect works in Component templates and as a Builder element block (saved and drawn the same as a template; api.things 1.76.0 / api.things-update 1.36.0 / api.webpages-resolve 1.29.0).'
		],
		example: { tag: 'tt-effect', props: { on: 'key', keys: ['mod+k', '/'], preventDefault: true, run: { op: 'focus', target: 'search', select: true } } },
		examples: [
			{ title: 'Show more before the end', value: { tag: 'tt-effect', props: { on: 'visible', rootMargin: '600px', run: { op: 'set', scope: 'page', key: 'limit', value: 'all' } } } },
			{ title: 'Scroll to results when the sort changes', value: { tag: 'tt-effect', props: { on: 'change', deps: '{query.sort}', debounceMs: 150, run: { op: 'scroll', target: 'results' } } } },
			{ title: 'Autoplay a carousel', value: { tag: 'tt-effect', props: { on: 'interval', intervalMs: 6000, run: { op: 'slide', carousel: 'hero', by: 1 } } } },
			{ title: 'Remember that a field was used', value: { tag: 'tt-effect', props: { on: 'focus', once: true, run: { op: 'set', scope: 'page', key: 'used', value: true } }, children: [{ tag: 'input', props: { id: 'note' } }] } }
		]
	},
	{
		id: 'element-controls',
		title: 'Control page elements: focus, blur, media, dialogs and downloads',
		paragraphs: [
			'Like a React ref, a $ui step reaches an element of the page by its id. focus { target, select?, preventScroll? } and scroll (see Scroll to elements) move focus and the view. blur { target? } drops keyboard focus from that element, or from whatever has it. media { target, action: "play" | "pause" | "toggle" | "restart" | "seek" | "mute" | "unmute" | "toggleMute", time } drives an audio or video element with that id; a browser may refuse unmuted playback without a gesture, quietly. dialog { target, action: "open" | "close" | "toggle" } opens or closes a native dialog element or a tt-dialog given an id; close sends the cancel event first, so a dialog that blocks dismissal while it saves stays open. A target that the step before it is still drawing is waited for over a few frames.',
			'tt-dialog accepts id (no spaces), so a menu item, a shortcut or an effect can open it, and trigger: false to leave out its own open button.',
			'download { filename, text, type } saves text the page already has as a file on the visitor’s device. type is text/plain (default), text/csv, text/tab-separated-values, text/markdown, text/calendar or application/json; the file name loses folders and reserved characters and gains the extension of its type. Build the text with ttExpr in ttActionInputs. Nothing is fetched or uploaded. copy { value, toast? } puts text on the clipboard.',
			'Each of these runs from a visitor’s click, tap or key; from an automatic effect only focus, blur, scroll, media and dialog run. Requires api.webpages-resolve 1.23.0.',
			'A $ui step on a link (an a element with an href) runs on a plain click or Enter and does not navigate; a Cmd, Ctrl, Shift or Alt click, a middle click or Open in new tab follows the href instead (schema 1.11.0). A saved Action on a link runs on every click.'
		],
		example: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'dialog', target: 'filters', action: 'open' }, children: ['Filters'] },
		examples: [
			{ title: 'Download the shown list as CSV', value: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'download', filename: 'vans', type: 'text/csv', text: { ttExpr: ['join', { ttExpr: ['map', '{result.items}', { ttExpr: ['concat', '$item.make', ',', '$item.model', ',', '$item.price'] }] }, '\n'] } }, children: ['Download CSV'] } },
			{ title: 'Play a clip', value: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'media', target: 'walkaround', action: 'toggle' }, children: ['Play / pause'] } }
		]
	},
	{
		id: 'post-designs',
		title: 'Post designs: choose how a post is drawn',
		paragraphs: [
			'A post design is a saved Component that draws a post in place of the standard card on every timeline. The author chooses it under Appearance while making or editing a post, or later with Appearance… in the post’s menu. Any saved Component can be used. Those with category "post", a post part or a {post.…} binding are listed first, under Post designs.',
			'The template reads the post as post, text values only: post.id, post.href, post.type, post.title, post.text, post.createdAt (ISO date), post.time (short label such as 5m), post.tags (a list), post.isShare, post.isComment, post.hasMedia, post.hasThings, post.author.name, post.author.username, post.author.handle, post.author.href, post.author.avatar, post.author.initial, post.counts.reactions, post.counts.comments, post.counts.shares and post.counts.views.',
			'Post parts put the real, working pieces of the post inside your layout. Give an ordinary element the prop data-user-post-part with one name: title, text (text and rich text), media (photos, gallery and files), things (attached Things), tags, body (text, media, Things, listing and tags together) or actions (reactions, comment, share, save and views). The element keeps its own tag, class and style. Its children are the fallback shown where there is no real part, such as the Builder canvas and previews.',
			'The author row (avatar, names, time and audience) and the post’s ⋯ menu are always the standard ones, drawn above the design and outside it, so every post names its real author and can be reported. A design cannot place or hide them: an element with one of the older part names header, avatar or menu is emptied and hidden. The actions are always drawn too. When a design has no actions part, or has it inside an element that is or may be hidden (display: none, hidden, zero opacity or size, a closed dialog, a tt-style rule that hides something), the actions appear below the design.',
			'A design stays inside its own box. Position fixed, sticky and absolute are dropped, and anything that reaches past the box is clipped.',
			'Give the Component args to let the author adjust it for each post: each argument is a field under Appearance. The values are stored on the post as renderArgs { name: value }, and a value equal to its default is not stored. The template reads the argument defaults, then the Component’s savedArgs, then the post’s renderArgs. As in any Component that draws a Thing, the post’s own stored fields are bindings too, such as {title} and {text}; an argument with the same name wins.',
			'Keep a copy in this post (on by default) stores renderComponent { name, args, render } in the post, so everyone who can see the post sees the design, and later edits to the Component do not change it. With it off the post stores renderComponent { id }: viewers need access to that Component, and later edits to it change the post.',
			'Two options work with or without a design. width: "full" spans the page’s content area, and thingFrame: "bare" draws attached Things with no frame, padding or title row. A designed or full-width post is never larger than the window (100vw wide, 100dvh high); taller content scrolls inside it.',
			'Designs are display-only. The Component’s source and Actions never run for a viewer; interaction comes from the post parts and from links. Write the design as ordinary elements so each one stays selectable in the Builder.',
			'Saving renderArgs or thingFrame needs api.things 1.82.0 to create and api.things-update 1.42.0 to edit.'
		],
		examples: [{ title: 'A complete post design with two arguments', value: postDesignExample }]
	},
	{
		id: 'app-shell',
		title: 'App shell: navbars, the drawer, app commands and the shell scope',
		paragraphs: [
			'The Thingtime navbar is a Builder page. Builder Thingtime with the Halo navbar is the default; Settings, Appearance, Navigation style, or the Navigation list in the logo’s page menu, picks Halo, Command or Orbit. The older Classic bar and native Thingtime are no longer offered, and an account that was on native gets Halo, and a chosen Command or Orbit is kept. Customise in Builder installs the Thingtime app where it is missing and opens your own copy of that navbar’s page (pageKey thingtime-nav-<style>). Saving it changes the navbar at once; without a saved copy the built-in Component draws. The Mac desktop app keeps the classic navbar, which sits inside its window titlebar.',
			'Components and element blocks read the app around the page as {shell.*}: path, section, place, title, mobile, electron, drawer.open, drawer.direction, lopu.open, lopu.available, lopu.busy, notifications.unread, notifications.hasUnread, notifications.badge, notifications.label, pageMenu.open, account.signedIn, account.name, account.initial, account.href, edit.toggleable, edit.active, edit.editorAvailable, edit.editorActive, preferences.navVariant, preferences.interfaceMode, preferences.themePreset and preferences.drawerDirection. preferences.navVariant is the chosen navbar style (halo, command or orbit) and preferences.interfaceMode is always builder; in the desktop app, which draws its own titlebar navbar, check shell.electron instead. notifications.badge and notifications.label are the classic bell’s badge text ("9+" past nine, "" at 0) and spoken label; lopu.busy is true while one of Lopu’s turns is running; pageMenu.open is true while the page menu is open, for the menu button’s aria-expanded. Outside the app each has a safe default (signed out, nothing open, halo, builder). ttUse templates see shell too.',
			'$ui op "command" runs one app command by name: drawer.toggle, history.back, history.forward, page.reload, search.open, lopu.toggle, home.open, edit.toggle, editor.toggle, notifications.toggle, page-menu.toggle and preference.set. notifications.toggle and page-menu.toggle open next to the control that sent them. In the navbar, ArrowDown on a page-menu.toggle control with aria-haspopup="menu" opens the page menu, as on the classic logo. Commands run only from a click, tap or key, never from an automatic effect. An unknown name shows one notice and does nothing.',
			'preference.set { key, value } changes the viewer’s own display preference: nav.variant (halo, command, orbit), theme.preset (a built-in theme) or drawer.direction (left, right). The older values are still accepted, so saved pages keep working, but neither brings native Thingtime back: nav.variant classic changes nothing, and interface.mode (native or builder) keeps Builder Thingtime with the current style. It runs only on the viewer’s own page, a Thingtime app page or the built-in navbar; anywhere else it shows one notice and changes nothing.',
			'A navbar fills a fixed layer the size of the window that lets clicks through. Make the root a tt-style with container: true, and inside it one div whose className starts with "ttn-" and has height: 100%. Give each bar pointer-events: auto. Mark the regions page content must stay clear of with data-user-shell-inset="top" or "bottom", on the wrapper that touches the window edge: the app measures from that edge (safe area included), counts a region off the edge as its own height and a hidden one as nothing, and keeps page content and the Lopu launcher clear. A visible control that runs drawer.toggle replaces the floating drawer button, and on a desktop hovering it previews the closed drawer the same way.',
			'Put data-user-shell-slot="logo" on an element to draw the viewer’s saved navigation logo (Settings, Appearance, Navigation logo) inside it. The element keeps its own tag, class, styles and other attributes; its children are the fallback, shown outside the app, for an unknown slot name and while you edit it in the Builder, so they stay selectable. Your page cannot read the logo: it is not in any scope and its fields never become Action inputs.',
			'Drawer. In Builder Thingtime the drawer body is a Builder page too (schema 1.11.0): the shell keeps the panel (position, width, resizing, scrim) and the desktop hover preview, and draws the built-in drawer Component inside, or your own copy (pageKey thingtime-drawer) once Settings, Appearance, Customise drawer in Builder has made one. The desktop app keeps the native drawer. Inside it, shell.drawer adds variant (panel or popup), top (the sections your drawer settings show, each with id, label, icon, href, selected, hasBadge, badge and busy), more (available, expanded, label "More (3)" or "Less"), level (visible, id, nested, backId and crumbs with id, label, current and separator), sections (key, label, grouped, expanded and items with id, label, icon, href and active), builder (available, active) and account (label and href of the footer link); outside the drawer they are empty. The drawer commands drawer.open-item { id }, drawer.select { id }, drawer.group.toggle { key }, drawer.more.toggle, drawer.reorder { list, group?, ids }, settings.open, account.open and page-builder.toggle run only there and act like the native drawer: opening a row closes the drawer by its close-after-click setting, drawer.select never closes, and a reorder that is not exactly a new order of that list changes nothing. Inside the drawer search.open and home.open also follow the drawer’s rules. The slots drawer-status, drawer-custom-top, drawer-custom-level, drawer-editor and account-avatar draw the native pieces and show their children wherever the native drawer would draw nothing. Anywhere in the app shell, an element with data-user-shell-slot="icon" draws the app’s icon named by its data-user-icon (a name such as gear, or an emoji) at data-user-icon-size pixels in your icon style, emoji or Lucide; an unknown or missing name shows its children. Make the root one element whose className starts with "ttd-" and has height: 100%, a header, a scroll area with flex: 1 and min-height: 0, and a footer; the shell sets --tt-drawer-head-inset when its drawer button covers the header’s left corner. Mark the selected row with aria-current or a class: an attribute outside the allowlist (data-selected, say) is dropped when the page renders, so a rule or a drag handle that matches on it never applies. In the Builder the lists are empty, because shell.drawer is filled only inside the live drawer: edit the row inside each List template, save, then open the drawer to see it with your menu. Delete your copy to go back to the built-in drawer (an archived copy stays in use).',
			'Field rows (schema 1.16.0). The rows that show and edit a password entry (pageKey thingtime-fields) and any Thing’s data (pageKey thingtime-nested) are Builder pages too. Settings, Appearance, Customise password entries in Builder or Customise Thing data in Builder makes your copy; without one the built-in rows draw. Your copy is one keyed ttEach over shell.fields.sections and their rows, or over shell.nested.rows. One ttIf on item.type, on shell.fields.schema or shell.nested.schema, or on item.path draws a type, a schema or a single field its own way. Your template reads names, types and which controls apply; it never receives a saved value. Put values and inputs where you want them with the slots fields-value, fields-label, fields-input, nested-value, nested-name and nested-type, each with data-user-shell-key="{item.id}". Buttons send the fields.* and nested.* commands, so copying, revealing, validation and saving stay the app’s own. Keep keyField "id" on every row list. The Mac desktop app and the Builder’s own editors keep the built-in rows, and a copy that cannot be drawn falls back to them. Delete your copy to go back.'
		],
		example: { tag: 'button', props: { type: 'button', 'aria-label': 'Open menu' }, ttAction: '$ui', ttActionInputs: { op: 'command', name: 'drawer.toggle' }, children: ['Menu'] },
		examples: [
			{ title: 'Account link', value: { tag: 'a', props: { href: '{shell.account.href}' }, children: ['{shell.account.initial}'] } },
			{ title: 'Unread badge', value: { ttIf: { arg: 'shell.notifications.hasUnread', then: { tag: 'span', props: { className: 'badge' }, children: ['{shell.notifications.badge}'] } } } },
			{ title: 'Switch navbar style', value: { tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'command', name: 'preference.set', key: 'nav.variant', value: 'orbit' }, children: ['Use Orbit'] } }
		]
	},
	{
		id: 'app-pages',
		title: 'App pages: fill the screen',
		paragraphs: [
			'A map, board, chat or inbox usually wants the whole screen. Tick “Fill the screen (app page)” in the page’s Builder settings, or save the Webpage with viewport: "app" (api.things 1.83.0, api.things-update 1.43.0). The live page then gets exactly the area under the top bar: the footer is hidden and the document does not scroll. Leave viewport out for an ordinary scrolling page; that is the default. Builder’s Edit and View modes show the result; Layout and Builder keep the scrolling canvas.',
			'Give the root block (or the one Component block) height: 100% and make it a flex column. Give the part that should scroll flex: 1, min-height: 0 and overflow: auto. When one block is a saved Component, its own root element also needs height: 100%. On an ordinary page, a Component block that is one part of a fixed-height column also needs display: flex beside its flex: 1 and min-height: 0, so its root has a height to fill. Content taller than the page that no block scrolls still scrolls inside the page area, so nothing is out of reach.',
			'You do not need to measure the top bar. If you position something against the window, --tt-nav-clearance is the bar’s height, --thingtime-safe-area-top and --thingtime-safe-area-bottom are the device’s safe areas, and --tt-shell-inset-bottom is a navbar’s bottom dock. The page reaches the bottom edge of the screen, so pad bottom controls with var(--thingtime-safe-area-bottom, 0px).',
			'On tt-mapbox, fitPadding keeps fitted points clear of what covers the map: one value for every side, or { top, right, bottom, left }. A number is pixels. With api.webpages-resolve 1.43.0 a side also takes a percentage, such as { bottom: "46%" } under a sheet that covers 46% of the map: top and bottom are of the height of the map, left and right of its width. focusPoint then goes to the middle of the part that stays clear. A missing side is 42 pixels, and a page-state value such as "{query.sheetHeight}" fits again when it changes. With markerOverlap: "group", overlayPadding takes the same forms and keeps only the marker grids clear, in place of fitPadding. Changing it never moves the map, so a sheet that is dragged over a map of one size keeps one fitPadding and changes overlayPadding: { top: 0, right: 0, bottom: "{query.sheetCover}", left: 0 }, where the value is pixels such as 64 or a percentage such as "50%". Write 0 for an open side, because a missing one is 42 pixels. It needs api.webpages-resolve 1.48.0. onMapClick runs $ui steps when the visitor taps the map itself rather than a marker, for example to close a sheet. It never runs an Action. Offer a button for the same change, because the map background cannot be pressed from the keyboard.'
		],
		example: {
			name: 'Map and list', viewport: 'app', version: 1,
			blocks: [{ id: 'app', type: 'element', tag: 'section', css: { height: '100%', display: 'flex', 'flex-direction': 'column' }, children: [
				{ id: 'map', type: 'element', tag: 'tt-mapbox', props: { vaultId: 'YOUR_VAULT_ENTRY_ID', height: '45dvh', fitPadding: { bottom: '{query.sheetHeight}' }, onMapClick: { op: 'set', scope: 'page', key: 'selected', value: '' } } },
				{ id: 'list', type: 'element', tag: 'div', css: { flex: '1', 'min-height': '0', overflow: 'auto' }, children: [{ id: 'first', type: 'element', tag: 'p', text: 'First stop' }] }
			] }]
		}
	},
	{
		id: 'persisted-state',
		title: 'Remember page and card state across visits, and share it across a suite',
		paragraphs: [
			'Add persist: "local" (kept across visits) or "session" (until the tab closes) to a page-state $ui step (set, patch, toggle, increment, cycle or reset with scope: "page", or query with scope: "page") and the keys it changes are remembered for this page, for signed-out visitors too: a sort select with ttActionInputs { op: "set", scope: "page", key: "sort", persist: "local" }. persistScope: "suite" shares them with every page of the same app suite, like a React context at app level; the default is this page only.',
			'Once a key is remembered, every later change to it (a Clear button, a pager, a control without persist) keeps the stored copy in step, and a value cleared to empty is forgotten; persist: false on a change forgets the key. With the page open in several tabs, each tab stores only what it changed, and a tab shows another tab’s change after a reload or its next visit to the page. So put persist on filter steps only, never on a pager’s pg or lim: a remembered page number reopens the list on a later page. The address wins key by key: a value in the URL is never replaced by a stored one, and remembered keys the URL does not mention still apply, so a shared link can still look filtered; show what is applied and offer a Reset (see Common pitfalls).',
			'Stored values are the same short page-state strings the address carries, never Action results, credentials or private records. Keys include the viewer (anon when signed out), so one account never reads another’s values, and signing out removes the signed-in copies. When a browser blocks storage, page state simply stays in memory.',
			'Cards remember their own state in the same way. Put persist (and persistScope) on a step that has item: { op: "toggle", key: "folded", item: "{itemKey}", persist: "local" } keeps that card folded after a reload, in its first draw. The state belongs to the viewer, the page and the block that holds the list, so two blocks with the same items stay apart; persistScope: "suite" shares it between the pages of a suite that use the same Component. Give rows a lasting key (keyField, default id): an unkeyed row has no state, and a key that changes on a reload finds none. Component blocks inside map markers remember nothing.',
			'A card that is filtered out, on another page or missing from a failed, cached or partial load keeps its state. When items are deleted for good, let the source Action return listComplete: true beside its rows, but only when it returned every item there is: no filter, no search and no limit reached. A later fresh load that says so, from a source without filled-in inputs, forgets the items that left the list; the item key must be a value in the result, such as its id. Without listComplete nothing is dropped: one small entry stays for each card a person changed, until its values are cleared, persist: false forgets them or the viewer signs out. The same holds for lists expanded into Builder blocks.',
			'Requires api.webpages-resolve 1.23.0 to apply (1.36.0 for a step with item) and api.things 1.74.0 or api.things-update 1.34.0 to save. Older runtimes still change the state but remember nothing.'
		],
		example: { tag: 'select', props: { name: 'sort', value: '{query.sort}' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'sort', persist: 'local', persistScope: 'suite' }, children: [{ tag: 'option', props: { value: '' }, children: ['Newest'] }, { tag: 'option', props: { value: 'cheap' }, children: ['Cheapest'] }] }
	},
	{
		id: 'react-equivalents',
		title: 'React equivalents: which Builder feature to use',
		paragraphs: [
			'Components and props: saved Component Things placed as component blocks with args and argBindings; an argument value can be any Thing value, including objects and lists (Component arguments). Element blocks take args too. Child templates (ttTemplates, ttUse, ttSlot) are deprecated; Make its own Component converts one into a Component with arguments.',
			'useState: $ui set, toggle, increment, cycle, patch and reset without scope (this component). Per-item state: item: "{itemKey}" read as {itemState.key}, remembered with persist. Shared state and context: scope: "page" read as {query.key}. App-level context: persistScope: "suite". localStorage and sessionStorage: persist.',
			'useMemo: ttExpr and ttLet. memo and key: keyed ttEach rows (keyField). useTransition: automatic for every page-state change. Virtual lists: virtualize. useEffect, setInterval, IntersectionObserver and key listeners: tt-effect. useRef: $ui focus, blur, scroll, media, dialog and download by element id, and data-tt-reveal.',
			'Data fetching: a Component source { action, inputs, refresh, intervalMs } with retainOnInputChange keeps the previous result on screen while the next loads (stale-while-revalidate); tt-collection cursor sources page through large sets. Mutations: ttAction with saved Actions and their confirmation. Forms: tt-form (identity, revision, completion) with the browser’s required and length checks. Error boundaries: each block fails alone with Try again. Suspense: one inline loading indicator per source. Overlays and portals: tt-dialog and tt-menu.',
			'Routing: /p/<page> with page state in the query, relative ?view= links, $ui query with merge and replace, back, and #id in-page links. Styles: tt-style scoped rules with breakpoints, container queries, colour scheme, reduced motion and keyframes, plus inherited CSS custom properties from the theme.',
			'Not yet: naming a saved Component from another Thing inside a template (use a component block), optimistic updates for Action results, field-level validation rules beyond the browser’s checks, things a signed-out visitor can write, and nested layout routes. The phased plan is in https://github.com/lopugit/thingtime/blob/main/docs/builder-react-parity.md.'
		]
	},
	{
		id: 'local-media',
		title: 'Local image and video compression',
		paragraphs: [
			'Install the media-tools suite (discover its exact slug with list_demos) for an image and video compressor whose file selector is visible on load. The new Page uses individually editable intrinsic controls inside tt-media-pipeline; save layout/defaults through normal Builder controls. Existing Web Platform media Components also mount on load and keep their Save edited component Action. The tt-web-platform program.media adapter performs actual local decoding, resizing, encoding and container writing in a trusted secure-context worker behind a run-scoped selected-file bridge. The editable document remains in its opaque sandbox, and the worker denies network access. MP4/MOV/WebM/MKV inputs and MP4 H.264/AAC or WebM VP9/Opus outputs depend on the browser’s WebCodecs support. Unsupported source/output codecs fail explicitly; audio is never silently removed.',
			'program.media binds distinct IDs in program.document: file (single input type=file), start/cancel (buttons), status (output), progress (progress), optional preview (video) and imagePreview (img), plus an optional download (a) for intrinsic controls. output contains format (mp4/webm), maxWidth/maxHeight, videoBitrate, frameRate, audio (keep/remove) and audioBitrate, with optional imageFormat (auto/webp/jpeg/png/avif/gif), imageQuality (integer 1–100), and imageBackground (none or a six-digit hex color). Each accepts a scalar or {op: "input", name: "parameterName"}. Parameter descriptors define editable controls and saved defaults. Dimensions preserve aspect ratio without upscaling; bitrate is a codec target, not a promised final file size.',
			'The file picker grants access only to the selected local file. No upload, remote input URL, account data or custom JavaScript is involved. Image compression loads the public bundled WASM engines from the same origin, then processes selected bytes inside the network-disabled worker. Start begins processing, Cancel terminates it, and the host offers Download output only after an actual Blob is returned. Before/after sizes and codec failures are reported. File changes, Stop, rerun, navigation and account changes clear output handles and terminate active processing. Large jobs depend on available device/browser memory; cancel remains available.',
			'Only primary video and audio tracks are retained. Additional tracks, subtitles and metadata are omitted. Save edited component stores the complete document/styles/media descriptor and current defaults through the existing Thing API; selected files and output bytes are never persisted. tt-upload is the separate account-upload adapter, and tt-media/video handles playback. Do not promise uploading, saving bytes, background continuation after navigation, or universal codec support from this local pipeline.'
		],
		example: { media: {file: '#file', start: '#start', cancel: '#cancel', status: '#status', progress: '#progress', preview: '#preview', output: {format: 'webm', maxWidth: 1280, maxHeight: 720, videoBitrate: 1500000, frameRate: 30, audio: 'keep', audioBitrate: 96000}} }
	},
	{
		id: 'video-compressor-use-case',
		title: 'Use case: a reusable image and video compressor',
		paragraphs: [
			'A local video compressor demonstrates how Builder combines editable application data with registered browser capabilities. Author image and video controls directly as saved Thingtime blocks using tt-media-pipeline, select a file, then Start. The legacy media-tools suite remains unchanged. Preview the completed video and choose Download output. No server processing service, upload or FFmpeg installation is required.',
			'Saved Pages can expose individual Builder blocks inside the generic tt-media-pipeline adapter. No compressor Page or Component is installed by this framework change. Legacy Components use tt-web-platform and retain their save Action. Inside tt-web-platform, program.document describes the file input, buttons, progress, status and video preview; program.styles describes the layout. program.parameters supplies editable defaults for format, dimensions, frame rate, video bitrate and audio. program.media connects those controls by selector and binds output settings with {op: "input", name: "maxWidth"}, for example. These definitions can be edited, saved and reused on another Builder page.',
			'Optional output.maxOutputSize and output.maxOutputUnit bind named fields (for example maxOutputSize and maxOutputUnit). Blank size means no target; KB is 1,000 bytes and MB is 1,000,000 bytes. Positive quantities must resolve to whole safe integer bytes. Negotiate api.things 1.80.0, api.things-update 1.40.0 and api.webpages-resolve 1.31.0 before saving or resolving these fields. Images retry quality then dimensions; lossless output reduces dimensions. Video budgets full duration, audio and mux overhead, then retries actual encoded size. Duration, animation frames and timing remain intact, and audio is retained unless explicitly removed. An impossible target fails without publishing a preview or download. The original stays unchanged.',
			'The reusable media adapter is the processing bridge. It validates the selected Blob and settings, then starts a fixed worker on the secure host. Mediabunny reads the media container and writes the output container; browser WebCodecs decodes and re-encodes the primary tracks, with resizing and the requested bitrate/frame-rate targets. The editable document keeps its opaque sandbox because WebCodecs is unavailable inside that context. The worker cannot fetch remote files or run user-supplied source. Progress and completion return to the bound controls, Cancel terminates the job, and the host exposes the completed Blob for download.',
			'The existing Save edited component Action stores the full program and the current parameter defaults through the normal Thing API. It saves reusable configuration, never the selected video or encoded bytes. A smaller-video preset, a muted-export preset or a different layout is therefore another editable Component using the same adapter. Reopen the saved Component, reload it, and run it with another selected file to verify that the saved definition is reusable.',
			'Acceptance on 18 October 2026 used a four-second synthetic source of 3,910,557 bytes. The saved production Component produced a 198,455-byte MP4 at 640 × 360 with H.264 video and AAC audio; playback, download and saved-default reload were verified, and an independent media probe confirmed the file. Isolated browser checks also covered WebM VP9/Opus, explicit audio removal, cancellation and desktop/mobile layouts. These are example results, not a promised compression ratio.',
			'Images use bundled ImageMagick/resvg WASM with WebP, JPEG, PNG, AVIF or GIF output. Automatic uses WebP. Supported GIF/WebP animations retain frames, timing and loops; unsupported APNG, multi-page/layered inputs and incompatible output choices fail explicitly. Transparent JPEG needs an explicit background; transparent GIF output is refused in favor of WebP. Static SVG paths are rasterized; SVG text, embedded/external images, scripts and animation are unsupported. This local workflow does not implement every image format, WebCodecs or media API member. Codec availability and memory depend on the device/browser; output can be larger than the source. Only primary video/audio tracks are kept; subtitles, extra tracks and metadata are omitted. Unsupported encoding fails explicitly. The remaining standards work stays paused until requested. See Local video compression and encoding for the reusable adapter contract.'
		]
	},
	{
		id: 'start',
		title: 'Build a working component',
		paragraphs: [
			'A page arranges blocks. A component describes the interface as JSON. A schema defines saved data, and an action reads or writes that data through the Thingtime API. Component arguments configure the interface; typing into an input does not save a Thing.',
			'Create the Address schema first, then the save action, then the component, then a webpage component block. Keep each accumulating address as its own Data Thing. Use a stable record id for edits; never replace the whole address book with one growing array.',
			'The + palette adds plain HTML elements as well as rich text and data blocks: Div, Column, Row, Grid, Section, Header, Nav, Footer, Heading, Paragraph, Span, Link, List, Image, Button, Input and Label. Each one is an ordinary element block. Column, Row and Grid are divs whose CSS sets a flex or grid layout, and wrapping a block or inserting beside it creates the same kind of div. A preset is only a starting point: change the tag, attributes such as href, target or aria-label, and the CSS in the inspector. Older saved container blocks keep working. A Web Platform program inside a component is edited from the inspector’s Reusable program field; the component itself keeps only its parameters and Run controls.',
			'Use View mode on an owned /p/:id page to run controls. Edit/layout mode and decorative previews are inert. Page settings has URL name: /p/<username>/<name> then opens the page beside its id, and can move to a rebuilt page. Shared pages permit only authorized read-only actions; fork a shared app to get your own writable actions. Uploads require sign-in and upload approval.'
		],
		example: {
			name: 'Address',
			fields: [
				{ name: 'address', type: 'string', required: true },
				{ name: 'notes', type: 'string' },
				{ name: 'photo', type: 'string' },
				{ name: 'photoAttachmentId', type: 'string' }
			]
		}
	},
	{
		id: 'forms',
		title: 'Form inputs and saving',
		paragraphs: [
			'Use HTML input, select and textarea nodes with a name matching an action input descriptor. Put each independent form or editable row in a fieldset; its button collects only that group. Without a fieldset, the whole component is the group, and a button inside a keyed ttEach row treats that row as its own form: row fields beat the button’s ttActionInputs, which beat same-named fields elsewhere (api.webpages-resolve 1.25.0, Chakra-style rows since 1.26.0; see Common pitfalls). Use one name per field, except radio groups. A field’s value is its starting value; defaultValue is accepted too, as in React: it starts a field that has no value, and on a select it names the option shown when no option matches the value (see Common pitfalls). Checkbox and radio inputs accept defaultChecked the same way (api.webpages-resolve 1.27.0): it ticks the input when there is no checked. A binding such as checked: "{query.awd}" to a missing key (first visit, after Reset) leaves checked out, so defaultChecked applies and, without one, the box starts unticked; a real false or true wins, and an unticked $ui checkbox stores false, so it stays unticked. The same goes for disabled, hidden and other on/off attributes: an unset binding leaves them off. Props use React’s names and meanings (className, htmlFor, readOnly, maxLength, autoComplete, autoCorrect, …). pattern, srcSet, form and list are refused. autoFocus (any focusable element) and autoPlay (video, audio) work as in React on a live page; while you edit in the Builder they, disabled, inert and draggable stay saved but are not applied (see Common pitfalls).',
			'An HTML select with multiple: true displays its editable option children as a checkbox dropdown. An option with value "" clears all choices. The named field submits an array of strings to an Action with a JSON input descriptor. A $ui query form encodes selections as a JSON array string and uses [] to clear them.',
			'ttAction names an action you own. ttActionInputs supplies static values such as the record id; current named fields in the button’s group win, except fields outside the button’s own keyed list row. Text remains text, including phone numbers with leading zeros. Checkboxes send booleans, radios send the checked option. Declare number inputs as number in the action for server conversion.',
			'Explicit empty text clears a saved value instead of restoring a default. Missing inputs may use descriptor defaults. Disabled, password and raw file inputs are excluded. Required/min/max/maxLength constraints run before submission; server validation remains authoritative. Oversized input fails visibly rather than silently truncating.',
			'For workspace tabs, filters and search that must stay on the page, use $ui {op: "query", scope: "page", params: {view: "places"}}. It replaces the in-memory query object used by {query.*} bindings without changing the URL, navigation history or current drafts. Omit scope for intentional URL navigation. Real navigation and account, Character or data-plane changes clear local selection; obsolete async results cannot restore it.',
			'For a local draft, bind value to { ttArg: "draftName", fallback: "result.record.name" }. The fallback is another safe scope path used only when the draft is undefined; empty text, false, zero and null stay deliberate values. A $ui set binding updates the draft. Its optional clear list empties related draft fields, such as a place ID when the address is typed. A $ui patch with values updates several scalar fields atomically. Both obey the same 32-key instance limit and cannot replace viewer, result or other runtime authority. Source refreshes retain drafts; explicit URL-query navigation starts a new instance.',
			'Pending uploads block saving until Use file finishes. Repeated clicks while a run is pending are ignored. Drafts stay in place on success or failure. Every Action run refreshes each automatically refreshing source on the page, in every Component (manual and live sources need $refresh). A network failure may have completed a write: read back before retrying a create, and inspect the action run history.',
			'For edits declare an id input, pass ttActionInputs: { id: "{item.id}" }, and use { op: "things.update", id: "$input.id", values: { notes: "$input.notes" } } with things.update capability. Updates merge supplied fields; omit fields you are not editing.'
		],
		example: builderFormExample
	},
	{
		id: 'actions',
		title: 'Save and read Data Things',
		paragraphs: [
			'Create the schema before the action. The step schema is the exact schema name or id. Every field in values must match that schema. Actions create private Data Things and apply normal permissions, quotas and validation.',
			'Declare every collected field in inputs, including both photo and photoAttachmentId for an upload named photo. Unknown inputs are refused. Never claim success from a button click: wait for the run status to be ok and use the returned id to verify readback.',
			'A source binding loads data into result. For an address list, use a things.search action over Address and return { items: "$step.1" }; render ttEach with arg: "result.items". Component source is inherited by page blocks; an explicit block source overrides it. Refresh modes are load, manual, and bounded interval.',
			'Actions run from saved content that its owner approved. Your own saves count as approved until another person, a connected app, an Action or a chat changes the page, a Component in it or the Action. Then the next control or source that runs an Action starts nothing, and a notice on the page offers a review with Approve. A page that runs nothing never asks. When you build for somebody through a connection, tell them to open the page and approve it once.',
			'Runtime last contains action, ok, result and error. Use {last.result.message} for confirmation and {last.error} for failures. Keep form controls outside conditional branches that disappear during source refresh so drafts stay mounted.'
		],
		example: builderSaveExample
	},
	{
		id: 'uploads',
		title: 'Real file uploads',
		paragraphs: [
			'Use { tag: "tt-upload", props: { name: "photo", imageOnly: true, title: "Property photo" } }, or Chakra Upload. An input type=file or styled dropzone alone does not upload anything. The shared native uploader supports selection, preview, progress, replacement, removal and retry; Use URL instead is optional.',
			'After upload processing finishes, choose Use file. This commits a private attachment-backed file to your account. The form receives photo (content URL) and photoAttachmentId (attachment id). Persist both through your action. The file stays private; storing its URL does not grant another viewer access.',
			'For editing an existing file field, pass value and attachmentId props from the saved record. These initialize the control; key repeated rows by stable record id. Upload names use a letter followed by letters, digits or underscores, up to 28 characters, leaving room for AttachmentId.',
			'Use file retries retain the same upload identity. A selected replacement blocks submission until committed. Clear field removes the form value but retains the saved private file in your account. Disabled controls do not submit a value. Storage limits, moderation, approval and account ownership still apply.',
			'If an upload is unavailable, check View mode, sign-in, ownership/shared mode, and upload approval. Do not bump a component version to fix runtime wiring. Test both its dedicated component page and the embedded /p/:id page.'
		]
	},
	{
		id: 'lookups',
		title: 'Address and external lookups',
		paragraphs: [
			'A lookup action sends entered text to a registered external provider. Google Maps geocoding is the first adapter. Put the address input and a Look up button with ttAction: "lookup-address" in their own fieldset; show last.result.items and last.result.attribution after the response. The button initiates the request; typing alone makes no requests.',
			'Create a secret in your Vault containing your Google Maps Geocoding API key. Replace YOUR_VAULT_ENTRY_ID below with that entry id, never the key. Enable the Geocoding API and billing in your Google Cloud project, and restrict the key appropriately for server requests. Only an action you own can use your Vault credential. Shared runs cannot make lookups.',
			'The provider registry fixes the HTTPS destination, accepted query and public result shape. Actions cannot choose arbitrary URLs, headers, redirects or raw secrets. Queries cap at 500 characters, responses at 128 KiB and five results, and requests at eight seconds within the action deadline. No automatic retry or per-keystroke billing. Missing setup, quota failures and timeouts produce an error; no matches produce an empty items array.',
			'Google Maps results include address, placeId, latitude and longitude. Display Google Maps attribution. Follow provider display and storage rules before saving provider-derived data; prefer saving the user-entered address and place id. Built-in run history and source caches omit lookup results. Further providers need a registered adapter, capability coverage, bounded output, credential handling and tests.',
			'Lopu chat tools fetch_url/http_request and the JavaScript lopu client are separate interfaces. Ordinary component markup cannot execute raw JavaScript, fetch, onChange or arbitrary event handlers. Use registered declarative Actions and tt-web-platform programs for supported behavior; consult the framework-capabilities and local-media sections.'
		],
		example: builderLookupExample
	},
	{
		id: 'change-and-drag',
		title: 'Field changes and moving items',
		paragraphs: [
			'Wrap an input, select or textarea in tt-change (Chakra Change). Its ttAction uses the same permission and confirmation path as a button. inputPath identifies the field to replace in ttActionInputs, for example params.date. Checkbox changes supply a boolean, number fields supply a number, and other fields supply text. allowEmpty: false skips cleared values. Optional stateKey keeps a local draft and debounceMs delays dispatch by at most 2000ms; changing the Action binding or disabling the view cancels a pending change.',
			'For autocomplete, use tt-change queryKey with an automatic source bound to query.<key>. Typing immediately clears that page-local key to retire stale suggestions, then commits the latest value after debounceMs. This presentation-only path does not submit or retry Actions. Keep the input draft separate with stateKey. The source owns cancellation and rejects older responses; page-local controls remain usable while an Action is busy.',
			'Wrap a movable item in tt-drag (Chakra Drag), with a group and scalar inputs. A tt-drop (Chakra Drop) in the same page and group combines its own ttActionInputs with the explicitly named sourceInputs, then runs its saved ttAction. Inputs remain inside the app; external drags cannot provide record data. Account and page changes clear the drag. Supply buttons or date fields for keyboard and touch access to the same Action.',
			'Collection rows expose collection.previous, collection.next and collection.afterNext from the source list, including adjacent pages. Use these references for ordering controls and pass the displayed record revision to the Action so concurrent edits are refused.',
			'Reordering a list (schema 1.11.0). Put ttReorder: { action, inputs?, handle? } on the element that holds a keyed ttEach, one element per row. On a live page a visitor holds a row for a moment (or presses its handle, a CSS selector inside the row), drags it and lets go; the list’s action then runs once, like a ttAction click, with inputs plus ids (the row keys in the new order), id (the moved row), from and to. Nothing runs when the order did not change, and the click that ends a drag never reaches the row. Save the new order in the Action (or a $ui command) and draw the list sorted by it. The held row has data-tt-reorder-dragging="true" for styling. A drag in a list inside a row moves the inner row unless the inner list’s handle excludes the press. Previews and the Builder canvas do not drag; expanding the Component into blocks keeps ttReorder.',
			'Dragging a sheet or drawer between sizes (schema 1.22.0). Put ttSnap: { edge, at, handle?, disabled?, stops } on the element that moves. edge (bottom, top, left or right) is the side it is fixed to, stops lists two or more { name, size, run } from the smallest to the largest, and at names the stop it has now. size is any CSS length as the element would use it: px, a percentage of the parent, var() or calc(). On a live page a drag follows the pointer; past the first and last stop it follows a third of the way. A quick flick goes one stop further, a slow release goes to the nearest, and the element can be caught while it settles. A flick counts from where the element is when you let go, so a long drag that ends in a flick can pass two stops. When the stop changed, its run happens once, at rest.',
			'run holds $ui steps only: one step, a list or a batch, usually { op: "set", scope: "page", key } with persist when the page should remember the size. Actions, command and native are refused. Your own styles hold the size at rest, so set the height or width from the same key and use the same sizes as in stops. Always let at name a stop: for a first visit, write { ttExpr: ["coalesce", "{query.sheet}", "half"] }. When at names no stop, a drag still works, but the first change from outside does not slide. When at changes for another reason, such as a button or a tab, the element slides to that stop.',
			'handle is a CSS selector inside the element. A drag starts only there and only after 8 px, so a button in the handle still gets its tap, and ttSnap sets touch-action on the handle for you. Position the element absolutely: it has its largest size while it moves, with a transform hiding the rest, and data-tt-snap-moving is on it for styling. disabled turns the drag and the slide off, for example on a wide screen. With reduced motion it jumps. Previews and the Builder canvas do not drag; the setting stays on the element, and expanding the Component into blocks keeps it.',
			'What to know about ttSnap, 1: the far end. While it moves, the element has its largest size. Something pinned to its far end, such as a footer in a bottom sheet, leaves the screen during a drag from a smaller stop and returns at rest.',
			'What to know about ttSnap, 2: the gap. Pulled past the largest stop, the element leaves a gap at its fixed edge, at most a third of the extra distance. Cover it with a shadow or a pseudo-element in the same colour.',
			'What to know about ttSnap, 3: the size at rest. Set it on the element itself, from the same page-state key as at. A variable that another Component sets can arrive a moment later and show the old size.',
			'What to know about ttSnap, 4: !important. A height or width rule marked !important in the page stylesheet is overridden while the element moves, and it can make the stops measure wrong. Do not use one on the ttSnap element.',
			'What to know about ttSnap, 5: the keyboard. The drag has no keyboard control and no accessible name, by design. Always keep a button that changes the same key.',
			'What to know about ttSnap, 6: one job for each element. Put ttReorder and data-tt-reveal on a child, not on the ttSnap element. With ttReorder on the same element only the reorder works, and in a Component data-tt-reveal does nothing beside ttSnap.'
		],
		examples: [
			{ title: 'A bottom sheet with three sizes', value: snapSheetExample },
			{ title: 'A side drawer with two sizes', value: snapDrawerExample }
		],
		example: { tag: 'ul', ttReorder: { action: 'reorder-tasks', inputs: { project: '{query.project}' } }, children: [{ ttEach: { arg: 'result.items', keyField: 'id', node: { tag: 'li', children: ['{item.title}'] } } }] }
	},
	{
		id: 'style-cascade',
		title: 'Inherited themes and scoped styles',
		paragraphs: [
			'Put shared theme values in CSS custom properties on a page container, such as --app-ink, --app-green and --app-line. Descendant Components inherit these values. Use var(--app-ink, #18392d) in saved rules to provide a fallback while keeping each page or nested container free to override its theme.',
			'Wrap reusable markup in tt-style (Chakra Style) with rules: [{ selector, declarations, maxWidth?, minWidth?, containerMinWidth?, containerMaxWidth?, colorScheme?, reducedMotion? }], optional keyframes and container. Every selector receives an instance namespace through :where([data-tt-style]), which adds no specificity. Ordinary CSS specificity and source order still apply. Rules can style descendants inside that instance, including nested controls, without selecting siblings or the surrounding app. Inherited properties such as colour and font flow down; layout properties such as padding need their own rules.',
			'Rules can also carry minWidth (a mobile-first breakpoint, 200–4000px), containerMinWidth and containerMaxWidth (a container query against the nearest tt-style with container: true, whose wrapper becomes an inline-size container), colorScheme: "dark" | "light" (the device setting) and reducedMotion: true | false. Conditions combine; a rule with an invalid condition is dropped rather than applied everywhere. keyframes: { fadeIn: { from: { opacity: 0 }, to: { opacity: 1 } } } on the tt-style defines animations for this instance (offsets from, to or N%); an animation or animation-name declaration that names one is rewritten to the instance’s own name, and other names pass through. Thingtime themes set --tt-* tokens, so prefer var(--tt-…) for colours and keep colorScheme for device-specific touches. These need api.webpages-resolve 1.23.0.',
			'A maxWidth rule provides a viewport breakpoint from 200 to 4000px. Prefer scoped rules and inherited tokens over inline styles when a parent theme should remain editable. The renderer accepts up to 220 rules with 40 declarations each and refuses resource-loading CSS, declaration injection, viewport positioning and z-index overrides. Use the dialog primitive for browser-managed overlays.'
		],
		example: {
			tag: 'tt-style',
			props: {
				rules: [
					{ selector: '.card', declarations: { color: 'var(--app-ink, #18392d)', padding: '16px' } },
					{ selector: '.card', declarations: { padding: '8px' }, maxWidth: 650 }
				]
			},
			children: [{ tag: 'section', props: { className: 'card' }, children: ['A reusable themed card'] }]
		}
	},
	{
		id: 'app-data-folder',
		title: 'Keep each person’s data in their own folder',
		paragraphs: [
			'An app can keep the data of every person who uses it in a private folder of that person’s own. Set appData: true on a server Action, then use only return, compute, fail, things.get, things.search (own), things.create and things.update. Things it creates go in the folder, a search looks only there, and a get or update of anything else fails. Thingtime finds the folder from the page that is open and the account that is signed in; a page cannot choose it.',
			'$app.dataFolderId in the steps of any Action you own is the id of your folder for the open app, in server and browser Actions. Use it as the folderId of a things.ensure or things.search step so that one page works for everyone who has a copy: a copied app is a new app with a new empty folder. It works only when the Action runs from the app’s page: from a control or source there, or when the page’s own activationAction runs it. An Action with appData: true cannot be an activationAction.',
			'folderId on a things.search step returns only the Things directly in that folder, not those in folders inside it. It is one more condition: the search still reads only what its scope, schema and filters allow. Leave it out, or let it be empty, to search as usual. To need a folder, add { op: "fail", when: { ttExpr: ["not", "$input.folder"] }, message: "Choose a folder" } before the search. Saving one needs api.things 1.85.0 and running it needs api.actions-run 1.52.0.',
			'When somebody else opens your page, a press on an appData Action asks them once, by name of the app, and says that you made it and that what they enter is shown by your app and could be sent to you. After that it saves in their folder and uses their storage. You cannot read it. The page is told nothing about the outcome, not even whether it worked, so do not wait for a result, a message or a refresh; Thingtime tells the person itself and links to the folder. What it saves must be plain data: a Thing with its own renderComponent or render, or of a schema that has a template, is refused, for you too, and Thingtime’s own views show Things in the folder as plain values. Rows of such Things that a source or Action returns carry appData: true and appWritten: { rootId }; leave rows of another app out of image, style and link addresses. A Thing that an appData Action wrote stays plain after the person moves or copies it, until they say that they trust it, and Thingtime never reads it as a setting or a membership. It cannot be a folder. It also stops writing while the person shares the folder or that Thing. Showing that data inside another person’s app is not available yet. An appData Action used as a page or collection source loads on your own page only.'
		],
		code: {
			name: 'Save a place',
			actionKey: 'save-place',
			appData: true,
			inputs: [{ name: 'title', type: 'string', required: true }],
			steps: [{ op: 'things.create', schema: '<schema-id>', values: { title: '$input.title' } }],
			capabilities: [{ capability: 'things.create', schemas: ['<schema-id>'] }]
		}
	},
	{
		id: 'browser-flows',
		title: 'Compose browser requests',
		paragraphs: [
			'An Action with runtime: browser uses http.request steps with a literal same-origin /api/v1 path, method, feature, minimumVersion, and query/body expressions. Declare each method/path in the http.request capability endpoints allowlist. Credentials stay outside the program; each request checks the current account and the endpoint permissions.',
			'GET requests may declare pagination: { cursorParam, cursorPath, itemsPath, itemKey?, maxPages, maxItems }. Every page spends the same time, operation and result budgets. Repeated cursors and incomplete or oversized lists fail visibly. Pagination and expanded timeout/result limits require execution protocol 1.8 or newer.',
			'Use actions.invoke for one child, or each: { action, list, inputs, max } to call an allowlisted browser Action once per item. Child inputs may read $item and $index. Browser each requires protocol 1.9 and refuses a list larger than max before making requests; use slice to author an explicit batch. Every child is prepared as the current account, and parent budgets include all children.',
			'To carry on after one failure in a batch, put onError: "continue" on the http.request, actions.invoke or each step. A refused request, or a child that fails, becomes the result of that step: { failed: true, status, error, reason? }. status is the HTTP status of the refusal, or null when there was no answer or the failure was not a request. In each, the failed item holds that value and the other items still run, so { ttExpr: ["filter", "$step.1", { ttExpr: ["eq", "$item.failed", true] }] } lists the failures. Read it in a later step, for example when: "$step.2.failed", and save what happened. Nothing is sent again and a 401 or 403 is still a refusal. The run still ends when it is out of time or budget, when the account changed, or when the step’s own values are wrong. Without the field the run ends at the failure. Server Actions take the same field on actions.invoke and each. Saving it needs api.things 1.94.0 and running it needs api.actions-run 1.57.0.',
			'expressionLimits (nodes, listItems) are optional and only hold an Action back; without them the account’s plan applies, and every plan is unlimited. The inspector shows effective limits. Children cannot raise a parent limit. Compute and return use the shared expression grammar without eval or raw JavaScript.',
			'Use indexBy(list, keyLambda) for a lookup and groupBy(list, keyLambda) for related lists. Keys must be non-empty strings or finite numbers; prototype keys are refused. indexBy keeps the last duplicate; groupBy preserves row order. Both spend the shared expression budget, and browser programs using them negotiate protocol 1.11. Index authorized source records once, then get the related row instead of rescanning every record for every card.',
			'Use encodeURIComponent(value) to safely place text in a URL query value or path segment. Null and undefined become empty text; other types and malformed UTF-16 are refused. Standard URI-component encoding preserves the punctuation !, apostrophe, (, ), and *. Browser programs using it require api.actions-run 1.40; the same operator validates and evaluates on both client and server.',
			'Browser execution returns a local result and trace. It does not create a server action-run record. HTTP and lookup source results are not persisted to the source cache. Shared read-only Action execution cannot run browser programs.'
		]
	},
	{
		id: 'record-controls',
		title: 'Reusable record controls',
		paragraphs: [
			'A Component can save its own source: { action, inputs?, refresh?, intervalMs? }; a page block can override it. Source bindings use the same validation on create and update. Lists, forms, navigation and planner layouts remain ordinary editable templates; domain requests belong in Actions.',
			'Source inputs accept scalar values, string tokens and scalar path bindings. For example, { ttArg: "query.selection", fallback: "defaultSelection" } reads a page query value and uses a saved argument only when that value is missing. An explicit empty value clears the selection. The Action and its access checks remain those of the saved source binding.',
			'Lists have no item limit. ttEach and ttRepeat draw every item unless you set a window (max, maxArg, offsetArg or pageArg; see Fast lists); a long list draws its first rows at once and the rest in short idle steps, and every row stays on the page unless the list sets virtualize. Keep one list in one component and each row light (see Keep pages fast). Repeated images load lazily unless you set loading.',
			'Live filters need no Apply button and no request. Give a field ttAction "$ui" with ttActionInputs { op: "set", scope: "page", key: "maxPrice" } and value "{query.maxPrice}". Page state is shared, so a filters component can drive a separate list component, and a component redraws only when a key it reads changes (see Keep pages fast). toggle, cycle, increment, patch and reset (with keys) also accept scope: "page". Without scope the value stays in its own component, as before.',
			'ttEach, tt-collection and ttCount read it with where: [{ path, op?, value | valueArg, any? }] (all must hold; an empty valueArg, or one listed in any, does not filter; ops as ttIf, default eq), search: { valueArg, paths } and sort: { path, dir? } or { valueArg, options: { name: { path, dir? } }, default? }.',
			'tt-carousel (Chakra Carousel) shows one child at a time: { tag: "tt-carousel", props: { name: "photos-{item.id}", label, preload: 1, loop, arrows, counter, className }, children: [{ ttEach: { arg: "item.photos", node: { tag: "img", props: { src: "{item.url}", alt: "" } } } }] }. Only the slide on show is mounted; once it is on screen, preload slides each side load too (default 1, 0 = off). A named carousel keeps its place, and a thumbnail moves it with ttAction "$ui" and { op: "slide", carousel: "photos-…", to: "{index}" } or by: 1. Inside a nested list item is the photo, so carry the card id in the photo data.',
			'A plain img accepts preload: a number loads that many neighbouring images in the same list once this one is on screen; one address or a list of addresses loads exactly those.',
			'Use tt-collection (Chakra Collection) with itemsPath, label, empty, className and itemTemplate: { ttTemplate: rowMarkup }. The wrapper defers row bindings until the collection supplies item and index. Search, Show and paging operate on the authorized source array; filters use {path,label,options?}. hideSearch and hideSize hide those controls. Sources over 10,000 rows fail visibly. Nested collections share a 1,000-row rendering allowance across visible branches and allow up to 32 levels; choose smaller pages for larger nested layouts. Literal stored row Actions and media copy with the Component; runtime row values never grant access.',
			'For incremental records, give the collection source: { action, inputs?, itemsPath?, cursorPath?, cursorInput?, itemKey?, totalPath?, offsetInput?, limitInput?, retainOnInputChange? }. The Action is a literal saved reference and returns { items, nextCursor } by default. Each row needs a stable id; custom paths can select nested fields. Next, search and infinite scrolling fetch more pages, including empty intermediate pages, and deduplicate row keys. Requests run as the viewer or through the existing read-only shared boundary. The Action retains endpoint permissions and domain logic. Copies/export include this Action. Refresh keeps visible rows until its replacement arrives, and so does a change of only the inputs named in retainOnInputChange (a name that ends in id is ignored there); other target changes and an account change isolate prior results. Failures preserve rows and offer retry, while denied access clears them. Repeated or malformed cursors stop visibly. An optional totalPath (default total) supplies an exact count for the same authorized query; Collection total or totalPath can bind a separate authorized count. For direct numbered-page jumps, configure both offsetInput and limitInput on an Action that accepts those inputs and returns the corresponding authorized slice and confirms the requested offset in its result. Search and selection use the cursor path. selectedKey and itemKey (default id) locate a row; revealSelected scrolls it into view. Ordinary array collections still use itemsPath without source. filterPath/filterValue constrain displayed rows without discarding the cursor; countStateKey exposes the exact total when available, otherwise the loaded source count through bounded local UI state for editable summaries and empty hints.',
			'tt-menu renders editable links, Action buttons and tt-dialog triggers in a native top-layer popup. name supplies the accessible trigger label; triggerContent uses the same sanitized HTML/SVG renderer; className styles the trigger and contentClassName styles the popup. disabled prevents opening. Outer tt-style rules continue to apply. The primitive positions the popup within the viewport and supplies keyboard navigation, typeahead, light dismissal and focus return. Dialogs launched inside a menu render beside its hidden popup, keeping the surrounding Component style, Action and form scope.',
			'tt-select uses a compact native picker for up to 160 choices, with searchable pages for larger arrays. Optional filterPath/filterValue restrict choices, clear resets related draft keys, and fills entries {key,path,current?,whenEmpty?} copy scalar fields from the selected authorized row into local drafts. Use whenEmpty to preserve a title someone has already typed.',
			'tt-dialog (Chakra Dialog) can autoOpen on a route, return through closeQuery on Escape or Close, and close after a successful closeOnAction. Copying rewrites that Action reference along with the executable form. Failed saves keep the dialog open. className lets an enclosing style namespace supply the dialog appearance. closeDisabled blocks manual dismissal while saving; a successful closeOnAction still closes the open dialog. Optional triggerContent and closeContent supply sanitized HTML/SVG markup for the trigger and close button; role: alertdialog identifies a confirmation; closeLabel supplies its accessible name.',
			'Live Component templates expose page.id for the current live or Builder page (null outside a page), so a reusable control does not hard-code its containing page. The API still authorizes every requested page operation. They also expose read-only pending and pendingAction while a saved Action is awaiting confirmation or running. Bind labels and disabled states to them; tt-form accepts disabled to pause its fields without resetting its identity, revision or draft. These values belong to the current Component instance and cannot be overwritten by $ui.',
			'Use tt-form (Chakra Form) as a fieldset with identityName, identity, revisionName, revision and resetKey. New forms generate one UUID; existing forms use identity. The revision is captured when the form opens. Refetches and failures preserve both, so retrying an ambiguous create can use the same id and a stale edit cannot silently adopt a newer revision. By default, only an explicit resetKey change or a different identity starts another draft. The Action and API must enforce idempotency and concurrency.',
			'To reset a new tt-form after an accepted save, bind completion to last and return the form identity in result under identityName (for example result.shareId). Only ok: true with that exact generated identity clears the fields and starts a new operation; stale, failed, sibling and saved-record receipts preserve the draft. Optional completionState applies a bounded local scalar patch through the same rules as $ui, for example to advance a selected stage after saving. Omit completion to keep manual reset behavior. A form containing tt-attachments must also bind committedTargetId and committedIds from that same receipt: the reset discards the composer, and any uploaded attachment the receipt did not mark committed is deleted from storage even though the saved record already references it.',
			"For large reference lists use tt-select (Chakra SelectRecords) with name, optionsPath, valuePath, labelPath, value, title and required. optionsPath names an array in the component scope, for example result.customers; valuePath and labelPath default to id/title. Search and twenty-choice pages avoid truncating to the template repetition limit. Selection stays stable while the source refreshes. Optional stateKey connects the selected value to that component's local $ui state; bind value with a draft fallback for filters or dependent controls. Sources over 10,000 choices must be filtered or paged.",
			'tt-map (Chakra Map) draws supplied points [{lat,lng,title,href?}] with a browser apiKey, optional latitude/longitude/zoom/height/mapId/fitBounds, and a title. It has no record or lookup API logic. Saved Actions supply coordinates; same-origin marker links navigate on a click, including query-only and fragment links that remain on a copied page. It displays up to 1,000 points and refuses larger input. Keys need Google Maps JavaScript API billing and website restrictions; keep server-only provider credentials in Vault.',
			'tt-attachments (Chakra Attachments) selects account-owned drafts using name, purpose (comment or post), targetId, maxFiles, imageOnly and title. It submits comma-separated IDs through the named hidden field. A saved Action commits those IDs through the appropriate API and returns them; bind committedTargetId and committedIds to that exact result so successful files are retained. Failed saves preserve drafts. Start another entry by resetting the surrounding tt-form; every reset path, including an automatic completion reset, requires those committed bindings or the saved files are removed with the discarded draft. tt-media (Chakra Media) displays the authorized attachment metadata and postId returned by a source Action.',
			'tt-attachments accepts helperText and allowLinkedUrls (true by default). Its optional readyStateKey writes a local boolean: true only when at least one attachment is ready, uploads are not blocking and the selection has not been committed. Bind a saved submit button’s disabled state to that value; the Action must still validate the submitted IDs.',
			'tt-discussion displays the standard Thingtime discussion for thingId, including rich comments, replies, reactions and media. Set description to introduce the discussion and collectionControls to false to hide search and page-size controls (shown by default). Place it inside your own Component layout and scoped styles. Inert previews never load it. All reads and writes use the current viewer and the target Thing’s live permissions; displaying a discussion does not grant access. Successful comments refresh source-bound blocks on the page.',
			'For copyable apps, use relative query links (such as ?view=detail&id={item.id}) instead of embedding the original page path. Return a stable operation tag from saved Actions when a Component needs to recognize its save result; compare last.result.operation rather than an Action key that changes during copying. A copy also points the ids in your Action steps, request paths, queries, bodies and argument defaults at the copied Things. Write each id whole, never joined from parts. A Thing that only a request names is not copied and its id stays as written: list a schema in the schemas of a things.read capability to copy it as well. An exported app that is imported follows the same rule, and its folder comes with it. Keep last.ok checks and use silent: true when a Component provides its own receipt.',
			'Relative query links retain the current page and view mode inside Builder. A $ui control with op: back and fallback params returns through the previous same-page Component link, including nested records and reloads. Direct entry, missing history or another page uses the declared query params instead. Back never uses an unrelated browser-history entry.',
			'Bind a button to $install and show it when installAvailable is true. On an ordinary shared page this opens the platform copy dialog, creates private editable copies of its referenced Things, and opens the new page. Saved browser Actions then run as the viewer; connected records retain their existing permissions. A revoked team membership therefore blocks the copied app from reading or changing those records. Seeded app suites keep their existing install behavior.',
			'Add a regular button with type=button, Action key $ui and Action inputs { op: "native", capability: "lidar.scan" } to open the LiDAR scanner. The viewer activates it directly in View mode. Thingtime for iOS checks LiDAR support and the current Home account before it opens the scanner. Start in the scanner to grant camera access and capture. On an iPhone or iPad browser, the button opens Thingtime for the same origin. The app shows its current account before capture. Find the saved scan or retry a pending save in Things.',
			'For local page navigation bind $ui with { op: query, params: { view: customers, q: searchText } }. Query values are encoded and the destination stays on the current Builder page; reserved identity/editor keys are refused. Ordinary internal template links use client navigation, and a dialog closes when one of its links is followed.'
		]
	},
	{
		id: 'troubleshooting',
		title: 'Test and troubleshoot',
		paragraphs: [
			'For a fully editable map marker, place ordinary child blocks under a saved tt-mapbox element, or write children on a tt-mapbox node inside a Component (elements only there; no saved Component inside another). A map without children shows default pins. As a page block, a child may reference a saved Component by its literal component ID; the normal resolver and sharing checks apply. The template repeats for each point with point (id, coordinates, label, markerLabel, group, selected, color, appearance) and item (the authorized source record), also markerGroup and map; inside a marker these names always mean its own point. A marker is its own form, with or without a fieldset: its button and Enter use its own fields and never those of another marker. Bind Component arguments to point fields or use that scope in nested editable blocks. The saved template owns native buttons, labels, images, styles and Actions; the SDK only positions its stable host. Use a normal local $ui page query Action on the authored button. No private app content belongs in framework source. Requires api.things 1.48.0, api.things-update 1.17.0 and api.webpages-resolve 1.10.0.',
			'An editable element with data-tt-reveal bound to a selection ID scrolls itself into the nearest visible area when that value changes. Bind it to the detail section, not to the map SDK. It does not navigate, poll or steal focus; an unchanged selection preserves scrolling during background refresh.',
			'Upload placeholder: open View mode on an owned page. Sign-in message: log into the account owning the action. No action you own matches: create or fork the action into that account and check its exact actionKey.',
			'Unknown input: match every field name to an action descriptor, and group independent buttons in separate fieldsets. Required input: fill it or make the descriptor optional. A cleared field reappears: ensure the action writes the explicit empty value instead of using an expression that substitutes a default.',
			'Saved data missing: inspect the run, read the returned Thing id, check the schema name and private ownership, then reload. A list must have a source action; a static placeholder is not data binding. Test a failed save, a fast double click and an account switch while a request is pending.',
			'tt-upload is also an individually editable Webpage element (create api.things 1.47.0; update api.things-update 1.16.0). Bind name, imageOnly, value and attachmentId; persist both the URL field and the paired <name>AttachmentId. The normal Use file commit remains required before saving.',
			'tt-mapbox supports onSelectState and onRouteSelectState scalar keys for selection without navigation; when both are configured a selection clears the other. queryScope: "page" makes the existing onSelectQuery/onRouteSelectQuery use in-memory query state. onSelectQueryParams and onRouteSelectQueryParams merge scalar query values with the selected ID in the same navigation, such as a target view. Bind selectedFavouriteId and selectedRoutePointId to the corresponding local fields. Favourite source crystal fields markerIcon, markerLabelMode (title/custom/both/none), markerLabel, markerIcons (an array or comma/newline-separated text), and markerAvatarAttachmentId customize markers. Stops inherit their favourite appearance and can override it; an explicit empty avatar ID removes the inherited image. Labels and icons are inert text. Photos use the canonical authorized attachment content endpoint; a referenced ID never grants access.',
			'Verify upload → Use file → form save → readback → reload. Test create and edit, blank optional text, false checkboxes, leading-zero text and two independent fieldsets. Check desktop/mobile, opened upload options, scrolling and long labels.'
		]
	}
];
export type BuilderGuideSection = {
	id: string;
	title: string;
	paragraphs: string[];
	example?: unknown;
	examples?: { title: string; value: unknown }[];
};

export const builderAuthoringGuide = () =>
	(builderGuideSections as BuilderGuideSection[])
		.map(
			(section) =>
				`### ${section.title} (/docs/builder/${section.id})\n${section.paragraphs.join('\n')}${
					section.example ? '\n' + JSON.stringify(section.example) : ''
				}${(section.examples || []).map((example) => `\n${example.title}: ${JSON.stringify(example.value)}`).join('')}`
		)
		.join('\n\n');

/** One Builder guide section as Markdown, for /docs/builder/<id>.md and llms-full.txt. */
export const builderSectionMarkdown = (section: BuilderGuideSection, origin = 'https://thingtime.com'): string =>
	[
		`## ${section.title}`,
		'',
		`Source: ${origin}/docs/builder/${section.id} · Markdown: ${origin}/docs/builder/${section.id}.md`,
		'',
		...section.paragraphs.flatMap((paragraph) => [paragraph, '']),
		...(section.example === undefined ? [] : ['Example:', '', '```json', JSON.stringify(section.example, null, 2), '```', '']),
		...(section.examples || []).flatMap((example) => [`${example.title}:`, '', '```json', JSON.stringify(example.value, null, 2), '```', ''])
	].join('\n');

/** The whole Builder guide as one Markdown document. */
export const builderGuideMarkdown = (origin = 'https://thingtime.com'): string =>
	[
		'# Thingtime Builder guide',
		'',
		`The canonical Builder and Components SDK reference, shared by ${origin}/docs/builder, documentation search and Lopu. Each section is also served alone at ${origin}/docs/builder/<id>.md. Template syntax as JSON Schema: ${origin}/docs/template-schema.json.`,
		'',
		'Sections:',
		'',
		...(builderGuideSections as BuilderGuideSection[]).map((section) => `- [${section.title}](${origin}/docs/builder/${section.id}.md)`),
		'',
		...(builderGuideSections as BuilderGuideSection[]).map((section) => builderSectionMarkdown(section, origin))
	].join('\n');
