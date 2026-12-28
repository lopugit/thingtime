import { COMPONENT_BLOCK_PROPS } from '../schemas/registry';
import { MAX_BATCH_STEPS } from '../components/Actions/localUiEffects';
import { LIST_WINDOW_KEYS } from '../components/ComponentsLibrary/listWindow';
import { MAX_TEMPLATE_DEPTH } from '../components/ComponentsLibrary/componentTemplate';
import { EXPRESSION_CATALOGUE } from '../schemas/actionExpressions';
import { EFFECT_TRIGGERS } from '../components/Actions/effectTriggers';
import { MEDIA_ACTIONS, DOWNLOAD_TYPES } from '../components/Kinds/domEffects';
import { SHELL_COMMANDS, SHELL_PREFERENCES } from '../components/Shell/shellCommands';

// The Component render template language and the $ui local operations as JSON
// Schema (draft 2020-12), served at /docs/template-schema.json. It is
// documentation for people and agents: the server's render gate and the
// resolver (componentTemplate.ts) remain the authority. Every property name,
// type, default and example an author needs is here, so nobody has to read a
// minified bundle to find them.

export const TEMPLATE_SCHEMA_VERSION = '1.27.0';
export const TEMPLATE_SCHEMA_PATH = '/docs/template-schema.json';

const scopePath = { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z0-9_-]+)*$', description: 'A dotted scope path: an argument (pageSize), page state (query.limit), a source result (result.items), a row value (item.price) or a $ui value.' };
const node = { $ref: '#/$defs/node' };
const templateName = { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_-]{0,63}$' };
/** Catalogue functions a template may call: everything except the server-only packs. */
const templateFunctions = () => Object.entries(EXPRESSION_CATALOGUE).filter(([name, signature]) => !(signature as { pack?: string }).pack).map(([name]) => name);
const condition = {
	type: 'object',
	properties: {
		path: { type: 'string', description: 'Item-relative path compared (where only).' },
		op: { enum: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'includes', 'empty', 'notEmpty'], default: 'eq' },
		value: { description: 'A literal to compare with.' },
		valueArg: { ...scopePath, description: 'Scope path of the value to compare with. Empty, or listed in any, means the condition does not filter (where).' },
		any: { description: 'Values of valueArg that mean "no filter" (e.g. "all", "0").' }
	}
};

export const templateSchema = (origin = 'https://thingtime.com') => ({
	$schema: 'https://json-schema.org/draft/2020-12/schema',
	$id: `${origin}${TEMPLATE_SCHEMA_PATH}`,
	title: 'Thingtime Component render template',
	description:
		'crystal.render of a Component Thing (and the props of editable Webpage element blocks). A node is text, a number, an element { tag, props, children } or one wrapper object (ttArg, ttIf, ttEach, ttRepeat, ttMap, ttFormat, ttMerge, ttCount, ttExpr, ttLet, ttTemplates, ttUse, ttSlot). Strings interpolate {scope.path} tokens. Component arguments (crystal.args, set per page block in args, any Thing value) are in scope by name: {person.name}, ttEach arg "person.langs". ' +
		`Guide: ${origin}/docs/builder (Markdown ${origin}/docs/builder.md); fast lists ${origin}/docs/builder/fast-lists.md; scrolling ${origin}/docs/builder/scrolling.md; state ${origin}/docs/builder/state-and-transitions.md; component arguments ${origin}/docs/builder/arguments.md; child templates (deprecated) ${origin}/docs/builder/composition.md; expressions ${origin}/docs/builder/expressions.md; effects ${origin}/docs/builder/effects.md; element controls ${origin}/docs/builder/element-controls.md; persisted state ${origin}/docs/builder/persisted-state.md; React equivalents ${origin}/docs/builder/react-equivalents.md; common pitfalls & best practices for agents ${origin}/docs/builder/pitfalls.md (read first). Runtime versions: api.webpages-resolve 1.22.0 adds keyed/windowed ttEach, before/after, virtualize, itemState, $ui scroll/focus/batch and query merge; 1.23.0 adds ttExpr, ttLet, ttIf.expr, ttTemplates/ttUse/ttSlot, tt-effect, $ui blur/media/dialog/download, persist and tt-style minWidth/container/colorScheme/reducedMotion/keyframes (saving them needs api.things 1.74.0 / api.things-update 1.34.0). 1.25.0 shows a single select’s first enabled option when its bound value matches none, and makes a keyed ttEach row its own form scope for Action buttons inside it. 1.26.0 adds the defaultValue field prop and extends the row form scope to Chakra-style templates. 1.27.0 adds defaultChecked on checkbox and radio inputs, and an exact binding to a missing value leaves a boolean attribute (checked, disabled, hidden, …) out instead of reading as present. 1.28.0 adds autoFocus and autoPlay; while editing in the Builder, autoFocus, autoPlay, disabled, inert and draggable stay saved but are not applied. 1.32.0 adds tt-effect on focus, blur and scroll. 1.45.0 adds ttSnap for dragging a sheet or drawer between named sizes. 1.49.0 adds data-tt-keep-scroll so a list returns to its scroll position when its view is shown again. 1.50.0 adds markerOverlapLabels: "place" so map names always show and move clear of markers. 1.51.0 adds a compact form for a placed map name where the full form has no room.`,
	version: TEMPLATE_SCHEMA_VERSION,
	$ref: '#/$defs/node',
	$defs: {
		node: {
			description: 'Any template node.',
			anyOf: [
				{ type: 'string', description: 'Text. {path} tokens interpolate scalar scope values; objects never interpolate.' },
				{ type: 'number' },
				{ type: 'array', items: node },
				{ $ref: '#/$defs/element' },
				{ $ref: '#/$defs/ttArg' }, { $ref: '#/$defs/ttIf' }, { $ref: '#/$defs/ttEach' }, { $ref: '#/$defs/ttRepeat' },
				{ $ref: '#/$defs/ttMap' }, { $ref: '#/$defs/ttFormat' }, { $ref: '#/$defs/ttMerge' }, { $ref: '#/$defs/ttCount' },
				{ $ref: '#/$defs/ttExpr' }, { $ref: '#/$defs/ttLet' }, { $ref: '#/$defs/ttTemplates' }, { $ref: '#/$defs/ttUse' }, { $ref: '#/$defs/ttSlot' }
			]
		},
		element: {
			type: 'object',
			required: ['tag'],
			properties: {
				tag: { type: 'string', description: 'An allowlisted HTML/SVG tag or a tt-* control (tt-carousel, tt-collection, tt-style, tt-effect, tt-form, tt-select, tt-change, tt-dialog, tt-menu, tt-upload, tt-mapbox, …). tt-style props: $defs/ttStyleProps; tt-effect props: $defs/ttEffectProps; tt-mapbox camera, tap, line and marker-order props: $defs/ttMapboxProps.' },
				ttTemplates: { type: 'object', deprecated: true, propertyNames: templateName, additionalProperties: node, description: 'Deprecated: do not author new ones. Named child templates for this element and everything inside it (see $defs/ttTemplates). Put them on the root element of a saved Component.' },
				props: {
					type: 'object',
					description: 'Allowlisted attributes, by their React names (style as an object, className, htmlFor, href, src, id, aria-*, data-user-*, autoComplete, autoCorrect, …), with React semantics. Event handlers, script URLs, pattern, srcSet, form, list and popoverTarget are stripped. autoFocus, autoPlay, disabled, inert and draggable stay saved but are not applied while editing in the Builder; they apply in View and on the live page (api.webpages-resolve 1.28.0).',
					properties: {
						id: { type: 'string', description: 'Target for <a href="#id"> links, $ui scroll/focus and /p/<page>#id.' },
						value: {
							description: 'input/select/textarea: the starting value, usually a binding such as "{query.drive}". A missing key or "" reads as "": make the All/Any option first with value "", or give a real default with defaultValue (or { ttExpr: ["coalesce", "{query.sort}", "best"] }). A single select whose value matches no option shows its defaultValue option, else its first enabled option (api.webpages-resolve 1.25.0). Guide: /docs/builder/pitfalls.',
							examples: ['{query.drive}', { ttExpr: ['coalesce', '{query.sort}', 'best'] }]
						},
						defaultValue: {
							description: 'input/select/textarea (api.webpages-resolve 1.26.0), as in React: the starting value of a field with no value. On a single select that also has a value it is the option shown whenever no option matches the value (a missing key, "" with no "" option, an older preset\'s value); an option matching the value always wins. On text inputs and textareas an empty value is real (cleared) text, so defaultValue only stands in for a missing value. A multiple select takes an array of strings. Example: { "tag": "select", "props": { "value": "{query.sort}", "defaultValue": "best" } }.',
							anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'array', items: { type: 'string' } }],
							examples: ['best', ['awd', 'fwd']]
						},
						defaultChecked: {
							description: 'checkbox and radio inputs (api.webpages-resolve 1.27.0), as in React: ticks the input when there is no checked. A binding such as "{query.awd}" to a missing value (first visit, after Reset) leaves checked out, so defaultChecked applies; a real false or true wins, and an unticked $ui checkbox stores false, so it stays unticked. Example: { "tag": "input", "props": { "type": "checkbox", "checked": "{query.awd}", "defaultChecked": true } }.',
							anyOf: [{ type: 'boolean' }, { enum: ['true', 'false', 'checked'] }],
							examples: [true]
						},
						autoFocus: {
							description: 'Any focusable element (api.webpages-resolve 1.28.0), as in React: takes focus when it mounts. Only on a live page: not in previews, cards or display-only embeds, and not while editing in the Builder (it applies in View). For focus after mount or on a key, use tt-effect with a $ui focus step.',
							anyOf: [{ type: 'boolean' }, { enum: ['true', 'false', 'autofocus'] }],
							examples: [true]
						},
						autoPlay: {
							description: 'video and audio (api.webpages-resolve 1.28.0), as in React. Only on a live page, and not while editing in the Builder. Browsers start sound only after a visitor interacts, so add muted for a video that should play on arrival.',
							anyOf: [{ type: 'boolean' }, { enum: ['true', 'false', 'autoplay'] }],
							examples: [true]
						},
						href: { type: 'string', description: '"#id" scrolls to that element on this page without navigating ("#" or "#top": page top); "?x=1" and "/path" navigate inside Thingtime.' },
						'data-tt-reveal': { description: 'When this value changes to a selected value (non-empty text other than "false", any number, or true) the element scrolls into the nearest visible area. Not rendered as an attribute.', examples: [{ ttIf: { arg: 'item.id', op: 'eq', valueArg: 'query.selected', then: true, else: false } }] },
						'data-tt-reveal-block': { enum: ['start', 'center', 'end', 'nearest'], default: 'nearest' },
						'data-tt-reveal-behavior': { enum: ['smooth', 'auto'], description: 'Default: instant (auto). Reduced-motion visitors always get auto.' },
						'data-tt-keep-scroll': {
							type: 'string',
							description: 'Schema 1.25.0. A name of your own, on the element that scrolls. On a live page its scroll position is remembered under the name, for each viewer and page, until the tab is reloaded or closed. An element with the same name that is drawn again goes back there at once, without animation. It waits up to 3 seconds for rows that arrive later, and stops when the person scrolls, touches, presses or uses a key, or when a $ui scroll step or data-tt-reveal scrolls in it. Put a filter value in the name to give each filter its own position; a list that takes a new name starts at the top. It is no page state and is not stored. It does nothing while editing, in previews, or in the props of a component block.',
							examples: ['addresses', 'addresses-{query.groupId}']
						}
					}
				},
				children: node,
				ttAction: {
					type: 'string',
					description: 'An Action key or id to run as the viewer, or "$ui" for a local operation (see $defs/uiOperation). An Action run sends ttActionInputs plus every named input, select and textarea in the control\'s form group: the nearest fieldset around it, else the whole Component. Put each independent form and each ttEach row with controls in its own fieldset. Every Action run, ok or failed, refreshes each source with refresh "load" or "interval" in every Component on the page; "manual" and "live" sources refresh only on $refresh. On an a element with an href, "$ui" runs on a plain click or Enter and does not navigate, while a Cmd, Ctrl, Shift or Alt click, a middle click or "open in new tab" follows the href (schema 1.11.0); a saved Action on a link runs on every click. Choose the Action of a control from fixed keys, never from the page address or from rows that other people can write. Guide: /docs/builder/pitfalls.'
				},
				ttActionInputs: {
					description: 'Inputs for ttAction; for "$ui" one uiOperation. Precedence for Action runs: a named field in the group wins over a key here with the same name, except that inside a keyed ttEach row the row is its own form (api.webpages-resolve 1.25.0; Chakra-style rows 1.26.0): the row\'s fields > these inputs > same-named fields elsewhere in the group. Identify rows by "{item.id}".',
					anyOf: [{ $ref: '#/$defs/uiOperation' }, { type: 'object' }]
				},
				ttReorder: {
					type: 'object',
					required: ['action'],
					additionalProperties: false,
					description: 'Schema 1.11.0. On an element whose children include one keyed ttEach (keyField, default id; each row one element): a visitor holds a row for 280 ms, or presses its handle, then drags it. Dropping it in a new place runs action once, through the same path and trust rules as a ttAction click, with inputs plus ids (the row keys in the new order), id (the moved row\'s key), from and to (0-based). Nothing runs when the order is unchanged. The held row carries data-tt-reorder-dragging="true" (style it; there is a default lift) and the other rows move out of its way. A drag belongs to the innermost list whose row was held, unless that list\'s handle excludes the press. A press in a text field, a list still drawing more rows, or an unkeyed list does not drag. Live pages only: inert in previews and while editing in the Builder. Expanding the Component into blocks keeps it.',
					properties: {
						action: { type: 'string', description: 'An Action key or id, or "$ui" (inputs is then a uiOperation, usually { op: "command" }).' },
						inputs: { type: 'object', description: 'Fixed inputs ({arg} tokens resolve); ids, id, from and to are added at the drop and win over same-named keys here.' },
						handle: { type: 'string', description: 'A CSS selector inside a row. When set, a drag starts only from a matching element; a click without a hold still reaches the row\'s controls, and the click that ends a drag never activates the row.' }
					},
					examples: [{ action: '$ui', inputs: { op: 'command', name: 'drawer.reorder', list: 'sections' }, handle: '.ttd-group' }, { action: 'reorder-tasks', inputs: { project: '{query.project}' } }]
				},
				ttSnap: {
					type: 'object',
					required: ['edge', 'at', 'stops'],
					additionalProperties: false,
					description: 'Schema 1.22.0. On an element fixed to one side of its parent, such as a bottom sheet or a side drawer: a visitor drags it between named sizes. It follows the pointer (a third of the way past the end stops), can be caught while it settles, and on release goes to the nearest stop, or one stop further after a quick flick. When the stop changed, its run happens once, at rest. When at changes for another reason the element slides there. The page\'s own styles hold the size at rest. Position the element absolutely: while it moves it has its largest size and carries data-tt-snap-moving. Keep a button that changes the same key, because ttSnap has no keyboard control. Reduced motion jumps. Live pages only: inert in previews and while editing in the Builder. Expanding the Component into blocks keeps it. Put ttReorder and data-tt-reveal on a child, not on the ttSnap element: with ttReorder on the same element only the reorder works, and in a Component data-tt-reveal does nothing beside ttSnap.',
					properties: {
						edge: { enum: ['bottom', 'top', 'left', 'right'], description: 'The side the element is fixed to. bottom and top change its height, left and right its width.' },
						at: { description: 'The name of the stop it has now, from page state: "{query.sheet}", or { ttExpr: ["coalesce", "{query.sheet}", "half"] } for a first visit. When it names no stop, a drag still works, but the first change from outside does not slide.', anyOf: [{ type: 'string' }, { type: 'object' }] },
						handle: { type: 'string', description: 'A CSS selector inside the element. A drag starts only from a matching element, after 8 px, so its buttons keep their taps; touch-action is set for you. Without it a drag starts anywhere in the element, so set it whenever something inside scrolls.' },
						disabled: { description: 'An expression. True turns the drag and the slide off, for example on a wide screen.' },
						stops: {
							type: 'array', minItems: 2, description: 'From the smallest to the largest.',
							items: {
								type: 'object', required: ['name', 'size', 'run'], additionalProperties: false,
								properties: {
									name: { type: 'string', minLength: 1, description: 'Your own name for the stop, once in the list.' },
									size: { type: 'string', minLength: 1, description: 'Any CSS length as the element would use it: "56px", "45%", "calc(100% - var(--top))".' },
									run: { description: `$ui steps only: one step, a list, or a batch. Steps after the first ${MAX_BATCH_STEPS} do not run. An Action, command and native are refused.`, anyOf: [{ $ref: '#/$defs/uiOperation' }, { type: 'array', minItems: 1, maxItems: MAX_BATCH_STEPS, items: { $ref: '#/$defs/uiOperation' } }] }
								}
							}
						}
					},
					examples: [{ edge: 'bottom', at: '{query.sheet}', handle: '.sheet-grab', stops: [{ name: 'half', size: '45%', run: { op: 'set', scope: 'page', key: 'sheet', value: 'half' } }, { name: 'full', size: '90%', run: { op: 'set', scope: 'page', key: 'sheet', value: 'full' } }] }]
				}
			}
		},
		ttArg: { type: 'object', required: ['ttArg'], properties: { ttArg: scopePath, fallback: { ...scopePath, description: 'A second scope path, never text to show. Read only when the ttArg path is missing (undefined): null, empty text, 0 and false are kept as they are. For default words use ttExpr coalesce.' } } },
		ttIf: {
			type: 'object', required: ['ttIf'],
			properties: { ttIf: { type: 'object', anyOf: [{ required: ['arg'] }, { required: ['expr'] }], properties: { arg: scopePath, op: condition.properties.op, value: {}, valueArg: scopePath, equals: { description: 'Legacy string equality.' }, expr: { type: 'array', minItems: 1, description: 'In place of arg/op: a ttExpr call whose result decides (truthy → then).', examples: [['gte', '{item.year}', 2020]] }, then: node, else: node } } }
		},
		ttMap: { type: 'object', required: ['ttMap'], properties: { ttMap: { type: 'object', required: ['arg'], properties: { arg: scopePath, values: { type: 'object', additionalProperties: node }, default: node } } } },
		ttFormat: {
			type: 'object', required: ['ttFormat'],
			properties: { ttFormat: { type: 'object', required: ['arg'], properties: { arg: scopePath, kind: { enum: ['text', 'number', 'fixed', 'percent', 'ordinal', 'bytes', 'upper', 'lower', 'capitalize', 'date', 'time', 'datetime', 'weekday', 'json', 'elapsed'], default: 'text' }, digits: { type: 'integer', minimum: 0, maximum: 6 }, timeZone: { type: 'string' }, endArg: scopePath } } }
		},
		ttExpr: {
			type: 'object', required: ['ttExpr'],
			description: 'A value worked out from the closed expression catalogue, memoised on the scope values it reads. Arguments: "{path}" (raw value), "text {path}", { ttArg }, a nested { ttExpr }, "$item"/"$item.path"/"$index" inside a list function lambda, "$$text" for literal "$text", anything else literal.',
			properties: {
				ttExpr: { type: 'array', minItems: 1, prefixItems: [{ enum: templateFunctions() }], description: 'The function name, then its arguments. random, randomInt, chance and randomPick give a fresh value each time the node is drawn (each list row gets its own); server-only function packs are refused.' },
				onError: { ...node, description: 'Drawn when the call fails or is refused. Without it, nothing is drawn.' }
			},
			examples: [{ ttExpr: ['sum', '{result.items}', '$item.price'] }, { ttExpr: ['count', '{result.items}', { ttExpr: ['gt', '$item.price', 1000] }], onError: '—' }]
		},
		ttLet: {
			type: 'object', required: ['ttLet'],
			properties: {
				ttLet: {
					type: 'object', required: ['bind', 'node'],
					properties: {
						bind: { type: 'object', propertyNames: { pattern: '^[A-Za-z_][A-Za-z0-9_]{0,39}$', not: { enum: ['query', 'page', 'viewer', 'itemStates', '__proto__', 'constructor', 'prototype'] } }, additionalProperties: node, description: 'Names bound in order (a later bind can read an earlier one).' },
						node,
						onError: { ...node, description: 'Drawn when a bind fails or names a refused key.' }
					}
				}
			}
		},
		ttTemplates: {
			type: 'object', required: ['ttTemplates'],
			deprecated: true,
			description: `Deprecated (18 December 2026): existing pages keep working, but do not author new ttTemplates, ttUse or ttSlot. Hidden named parts cannot be selected or edited as blocks. Write each part as ordinary elements in the Component (every element is selected and edited in place in the Builder) or place another saved Component as its own block. Pass values in through Component arguments instead (any Thing value, set per page block); the Builder’s Make its own Component converts a template part into a Component with arguments. Named child templates for node (or, on an element, for that element). Templates may use each other and themselves up to ${MAX_TEMPLATE_DEPTH} levels.`,
			properties: { ttTemplates: { type: 'object', propertyNames: templateName, additionalProperties: node }, node }
		},
		ttUse: {
			type: 'object', required: ['ttUse'],
			deprecated: true,
			description: 'Deprecated with ttTemplates: do not author new uses. Draw a named template. It sees props and page context (query, page, viewer, last, clock, itemStates, shell) only. Action references inside a template must be literal; caller-chosen controls go in slots.',
			properties: {
				ttUse: templateName,
				props: { type: 'object', description: 'Worked out in the caller’s scope; read inside the template as {props.name}.' },
				children: { ...node, description: 'The default slot, drawn in the caller’s scope.' },
				slots: { type: 'object', propertyNames: templateName, additionalProperties: node, description: 'Named slot content, drawn in the caller’s scope.' },
				fallback: { ...node, description: 'Drawn when the name is unknown.' }
			}
		},
		ttSlot: {
			type: 'object', required: ['ttSlot'],
			description: 'Inside a template: where caller content goes.',
			properties: {
				ttSlot: { ...templateName, description: '"default" (children) or a slots key.' },
				bind: { type: 'object', additionalProperties: node, description: 'Render slot: values the caller reads as {slot.name}, worked out in the template’s scope.' },
				fallback: { ...node, description: 'Drawn when the caller gave no content.' }
			}
		},
		ttEffectProps: {
			type: 'object', required: ['run'],
			description: 'props of tt-effect. Runs $ui steps only, never an Action; automatic triggers skip copy, download, toast, search, back, command and query navigation.',
			properties: {
				on: { enum: [...EFFECT_TRIGGERS], default: 'mount' },
				run: { anyOf: [{ $ref: '#/$defs/uiOperation' }, { type: 'array', maxItems: MAX_BATCH_STEPS, items: { $ref: '#/$defs/uiOperation' } }] },
				deps: { description: 'change: any value or binding; the steps run when it changes.' },
				immediate: { type: 'boolean', default: false, description: 'change: also run on the first draw.' },
				debounceMs: { type: 'number', minimum: 0, default: 0 },
				intervalMs: { type: 'number', minimum: 16, default: 1000 },
				times: { type: 'integer', minimum: 1, description: 'interval: stop after this many runs.' },
				once: { type: 'boolean', default: false, description: 'visible, hidden, focus, blur or scroll: run only the first time.' },
				rootMargin: { type: 'string', examples: ['400px', '0px 0px 200px'] },
				threshold: { type: 'number', minimum: 0, maximum: 1, default: 0, description: 'visible/hidden: fraction of the box that must be in view. scroll: fraction of the scroll range; the steps run when the position crosses it. 0 runs as it scrolls, at most once a frame.' },
				keys: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'key: chords such as "Escape", "/", "mod+k" (⌘ on Apple, Ctrl elsewhere), "shift+?".' },
				target: { enum: ['page', 'self'], default: 'page', description: 'key: listen on the page, or only while focus is inside the children. scroll: "page" listens to the window, "self" to the scrolling elements inside the effect.' },
				preventDefault: { type: 'boolean', default: false },
				inFields: { type: 'boolean', default: false, description: 'key: also fire while typing in a field (Escape always does).' }
			},
			examples: [{ on: 'key', keys: ['mod+k'], preventDefault: true, run: { op: 'focus', target: 'search' } }, { on: 'visible', rootMargin: '600px', once: true, run: { op: 'set', scope: 'page', key: 'limit', value: 'all' } }]
		},
		ttMapboxProps: {
			type: 'object',
			description: 'Schema 1.15.0. Camera, tap, line and marker-order props of tt-mapbox; every value may be a binding. fitPadding and onMapClick need api.webpages-resolve 1.34.0. Schema 1.16.0: the children of a tt-mapbox node inside a Component are its marker, drawn once per point with point, item, markerGroup and map in scope; without children the map shows default pins. Schema 1.19.0: markerOverlap, and a child with part "overlap" that draws the marker standing for several. Schema 1.20.0: markerOverlapOrderPath and markerOverlapLabels. Schema 1.21.0: percentages in fitPadding. Schema 1.24.0: overlayPadding. Schema 1.26.0: markerOverlapLabels "place", and a label in the part "overlap" child. Other map props: /docs/builder.',
			properties: {
				fitBounds: { type: 'boolean', default: true, description: 'Move the camera to show every point and the route.' },
				fitPadding: {
					default: 42,
					description: 'Kept clear around the fitted points and around focusPoint, e.g. under a bottom sheet. One value for every side, or an object of sides; a missing or invalid side is 42. A number is pixels. A percentage such as "46%" (api.webpages-resolve 1.43.0) is of the height of the map for top and bottom and of its width for left and right. Values are clamped to 0–4096 pixels or 0–100% and shrunk when they would leave no map. A binding such as "{query.sheetHeight}" works, and a new value fits again.',
					anyOf: [{ type: ['number', 'string'] }, { type: 'object', properties: Object.fromEntries(['top', 'right', 'bottom', 'left'].map((side) => [side, { type: ['number', 'string'] }])) }],
					examples: [24, { top: 16, bottom: '{query.sheetHeight}' }, { bottom: '46%' }]
				},
				overlayPadding: {
					description: 'Kept clear by the marker grids of markerOverlap "group", in place of fitPadding, which then only decides the camera. The forms and limits of fitPadding: one value for every side or an object of sides, in pixels or percentages of the map, and a missing or invalid side is 42, so write 0 for an open side. A new value never moves the map; the grids are placed again. Unset: the grids stay inside fitPadding, or inside the map without it. Needs api.webpages-resolve 1.48.0.',
					anyOf: [{ type: ['number', 'string'] }, { type: 'object', properties: Object.fromEntries(['top', 'right', 'bottom', 'left'].map((side) => [side, { type: ['number', 'string'] }])) }],
					examples: [{ top: 0, right: 0, bottom: 64, left: 0 }, { top: 0, right: 0, bottom: '50%', left: 0 }, { top: 0, right: 0, bottom: '{query.sheetCover}', left: 0 }]
				},
				onMapClick: {
					description: '$ui steps run when the visitor taps the map itself, not a marker or a map control; never an Action. Also offer a button for the same change: the map background cannot be pressed from the keyboard.',
					anyOf: [{ $ref: '#/$defs/uiOperation' }, { type: 'array', maxItems: MAX_BATCH_STEPS, items: { $ref: '#/$defs/uiOperation' } }],
					examples: [{ op: 'set', scope: 'page', key: 'selected', value: '' }]
				},
				routeColor: { type: 'string', description: 'Route line colour: hex, rgb(), hsl() or var(--name) holding one of those. Anything else keeps the default colour.', examples: ['#167d8d', 'var(--route)'] },
				routeSegments: {
					type: 'array',
					description: 'Lines drawn in list order, later ones on top. When at least one can be drawn they replace the single route line.',
					items: {
						type: 'object', anyOf: [{ required: ['geometry'] }, { required: ['points'] }],
						properties: {
							id: { type: ['string', 'number'], description: 'Optional label for authors; it does not affect drawing.' },
							geometry: { type: 'object', description: 'A GeoJSON LineString, or a Feature holding one.' },
							points: { type: 'array', description: 'At least two [longitude, latitude] pairs or records with coordinates.' },
							color: { type: 'string', description: 'As routeColor; falls back to routeColor, then the default.' },
							width: { type: 'number', exclusiveMinimum: 0, default: 5, description: 'Pixels, held between 0.5 and 64.' },
							opacity: { type: 'number', minimum: 0, maximum: 1, default: 1 },
							dashed: { type: 'boolean', default: false }
						}
					},
					examples: [[{ id: 'mon', points: [[144.96, -37.81], [144.99, -37.83]], color: '#c4513c', dashed: true }]]
				},
				markerOrderPath: { type: 'string', pattern: '^(point|item)(\\.[A-Za-z0-9_-]+)+$', description: 'Path of a number in {point,item}; higher draws on top. Unset counts as 0, true as 1.', examples: ['item.zIndex', 'point.selected'] },
				markerOverlap: { enum: ['allow', 'group'], default: 'allow', description: 'group: markers that would cover each other become one marker with their number, tied to a grid of the markers themselves. A direct child of the map with part: "overlap" draws that marker, with markerGroup { count, selected, members, rows, first, last } in scope. Needs api.webpages-resolve 1.39.0. See /docs/builder/map-marker-overlap.' },
				markerOverlapOrderPath: { type: 'string', pattern: '^(point|item)(\\.[A-Za-z0-9_-]+)+$', description: 'With markerOverlap "group": path in {point,item} of the value that orders the markers in a grid, and markerGroup.members, rows, first and last. Two numbers compare by value, anything else as text with whole numbers in it compared by value; markers without a value come last. Unset: the order of the points. Needs api.webpages-resolve 1.41.0.', examples: ['item.position', 'point.markerLabel'] },
				markerOverlapLabels: { enum: ['show', 'hide', 'place'], default: 'show', description: 'With markerOverlap "group". hide: the element with data-tt-map-overlap-label in each marker, positioned absolutely, is hidden where it would cover a marker, a fixed marker, a grid or another label. Pointing at, focusing or selecting the marker (point.selected) shows it. Needs api.webpages-resolve 1.41.0. place (schema 1.26.0): every label shows. One that would cover a marker, a fixed marker, a grid, a map control or an earlier label moves to a free place around its marker, inside overlayPadding, else fitPadding, else the map, and a line (.tt-map-overlap-label-tie) ties it to the marker. It moves at most a quarter of the shorter side of that area, or as far as the eight places beside its marker need, and never out of the map. Without a free place it shows where it covers least, which can be on another label, and its marker has data-label="crowded" instead of "placed". A label can have a compact form (schema 1.27.0, api.webpages-resolve 1.51.0): where the full form finds no free place the map tries it, and while the label is drawn in it the marker, or the root of a fixed marker, has data-label-form="compact" beside data-label. The page rules under that attribute say what the form shows; without such rules there is one form. The map moves it with the CSS translate property, so set no translate in its inline style. With hide and place a label inside the part "overlap" child belongs to the fixed marker; put no control in it. Needs api.webpages-resolve 1.50.0. See /docs/builder/map-marker-overlap.' }
			}
		},
		ttStyleProps: {
			type: 'object',
			description: 'props of tt-style: rules scoped to this instance with :where([data-tt-style]).',
			properties: {
				rules: {
					type: 'array',
					items: {
						type: 'object', required: ['selector', 'declarations'],
						properties: {
							selector: { type: 'string' },
							declarations: { type: 'object', additionalProperties: { type: ['string', 'number'] } },
							maxWidth: { type: 'integer', minimum: 200, maximum: 4000 },
							minWidth: { type: 'integer', minimum: 200, maximum: 4000 },
							containerMinWidth: { type: 'integer', minimum: 200, maximum: 4000, description: 'Against the nearest tt-style with container: true.' },
							containerMaxWidth: { type: 'integer', minimum: 200, maximum: 4000 },
							colorScheme: { enum: ['dark', 'light'] },
							reducedMotion: { type: 'boolean' }
						}
					}
				},
				keyframes: { type: 'object', propertyNames: { pattern: '^[A-Za-z_][A-Za-z0-9_-]*$' }, additionalProperties: { type: 'object', propertyNames: { pattern: '^(from|to|\\d{1,3}(\\.\\d+)?%)$' }, additionalProperties: { type: 'object' } }, description: 'Animations for this instance; animation/animation-name declarations naming them are rewritten to the scoped name.' },
				container: { type: 'boolean', description: 'Make this instance an inline-size container for containerMinWidth/containerMaxWidth rules.' }
			}
		},
		ttMerge: { type: 'object', required: ['ttMerge'], properties: { ttMerge: { type: 'array', items: node, description: 'Resolved objects merged left to right (props).' } } },
		ttRepeat: { type: 'object', required: ['ttRepeat'], properties: { ttRepeat: { type: 'object', properties: { count: { type: 'integer', minimum: 0 }, arg: scopePath, max: { type: 'integer' }, node } } }, description: 'Binds index and n.' },
		ttCount: { type: 'object', required: ['ttCount'], properties: { ttCount: { type: 'object', required: ['arg'], properties: { arg: scopePath, keyArg: scopePath, where: { $ref: '#/$defs/where' }, search: { $ref: '#/$defs/search' } } } } },
		where: { description: 'All conditions must hold.', anyOf: [condition, { type: 'array', items: condition }] },
		search: { type: 'object', properties: { valueArg: scopePath, value: { type: 'string' }, paths: { type: 'array', items: { type: 'string' } } }, description: 'Every typed word must appear in one of the item paths.' },
		sort: {
			description: 'A fixed order, or one chosen by valueArg from options. Unknown values sort last; ties keep their order.',
			anyOf: [
				{ type: 'object', properties: { path: { type: 'string' }, dir: { enum: ['asc', 'desc'], default: 'asc' } } },
				{ type: 'object', properties: { valueArg: scopePath, options: { type: 'object', additionalProperties: {} }, default: {} } }
			]
		},
		ttEach: {
			type: 'object', required: ['ttEach'],
			description:
				'Repeat node for each item. Row scope: item, index (0-based within the drawn rows), n, count, first, last; keyed rows also itemKey and itemState; windowed lists also list, total, remaining and position (1-based in the whole filtered list). ' +
				`Window keys: ${LIST_WINDOW_KEYS.join(', ')}.`,
			properties: {
				ttEach: {
					type: 'object', required: ['arg', 'node'],
					properties: {
						arg: { ...scopePath, description: 'The list (or an object, iterated as { key, value } entries).' },
						keyArg: { ...scopePath, description: 'With an object at arg: the key to read (keyed lookup). Binds total and remaining.' },
						node,
						empty: { ...node, description: 'Drawn when nothing matches.' },
						where: { $ref: '#/$defs/where' },
						search: { $ref: '#/$defs/search' },
						sort: { $ref: '#/$defs/sort' },
						keyField: { anyOf: [{ type: 'string' }, { const: false }], description: 'Item-relative path of each row’s identity (React key). Default: id, then an object entry’s key, then a plain string/number item. false: keying off.', examples: ['id', 'vin', 'meta.slug'] },
						key: { anyOf: [{ type: 'string' }, { const: false }], description: 'Alias of keyField (keyField wins).' },
						max: { type: 'integer', minimum: 1, description: 'Rows per page / most rows drawn. Leave out to draw every item.' },
						maxArg: { ...scopePath, description: 'Scope path of the page size. "all", 0 or false: every item. Empty or missing: falls back to max.', examples: ['query.limit', 'pageSize'] },
						offset: { type: 'integer', minimum: 0, description: 'Fixed number of items to skip.' },
						offsetArg: { ...scopePath, description: 'Scope path of the items to skip (wins over pageArg and offset). Past the end shows the last page.', examples: ['query.offset'] },
						pageArg: { ...scopePath, description: 'Scope path of a 1-based page number (needs max or maxArg).', examples: ['query.page'] },
						before: { ...node, description: 'Drawn once before the rows with list and total in scope (windowed lists; not when the list is empty).' },
						after: { ...node, description: 'Drawn once after the rows with list and total in scope, e.g. a pager.' },
						virtualize: {
							anyOf: [{ const: true }, { type: 'object', properties: { estimate: { type: 'integer', minimum: 1, default: 320, description: 'Row height in px before measuring.' }, overscan: { type: 'integer', minimum: 0, default: 1200, description: 'Mount rows this many px beyond the screen.' } } }],
							description: 'Mount only rows near the screen (HTML component templates on live pages). Find-in-page and #id links cannot reach unmounted rows; printing mounts all.'
						}
					}
				}
			},
			examples: [{ ttEach: { arg: 'result.items', keyField: 'id', max: 12, maxArg: 'query.limit', pageArg: 'query.page', node: { tag: 'article', children: ['{position}. {item.title}'] }, after: { tag: 'nav', children: ['Page {list.page} of {list.totalPages}'] } } }]
		},
		listInfo: {
			type: 'object', description: 'The `list` value of a windowed ttEach.',
			properties: Object.fromEntries(
				[
					['total', 'items after where/search/sort'], ['count', 'rows drawn'], ['offset', 'items skipped'], ['pageSize', 'rows per page (total when unlimited)'], ['limited', 'a page size applies'],
					['page', '1-based page'], ['totalPages', 'pages (0 when empty)'], ['startIndex', '0-based first drawn item'], ['endIndex', '0-based, exclusive'], ['from', '1-based first drawn (0 when none)'],
					['to', '1-based last drawn'], ['hasMore', 'items after this page'], ['hasPrevious', 'items before this page'], ['nextOffset', 'offset of the next page'], ['previousOffset', 'offset of the previous page'],
					['nextPage', 'next page number (this page when none)'], ['previousPage', 'previous page number (1 at the start)'], ['showingAll', 'every matching item is drawn']
				].map(([name, description]) => [name, { description }])
			)
		},
		uiOperation: {
			type: 'object', required: ['op'],
			description: '`$ui` local operations: presentation only, no Action and no data access. scope "page" writes page state every Component reads as {query.<key>}; page-state changes run as React transitions. item "{itemKey}" scopes an operation to one keyed row (read as {itemState.<key>}). op "command" (schema 1.8.0) runs a named app-shell command from the closed list in `name` (open the drawer, go back, open search, Lopu, notifications or the page menu next to the control, and more); it runs only from a click or key, never from an automatic tt-effect. Unknown names show a notice and do nothing. preference.set changes the viewer\'s own display preference (`key`/`value` from the allowed lists) only on the viewer\'s own page, a Thingtime app page or the built-in navbar. Templates read the app shell as {shell.*}; see $defs.shellScope.',
			properties: {
				op: { enum: ['set', 'toggle', 'increment', 'cycle', 'patch', 'reset', 'query', 'back', 'slide', 'copy', 'search', 'toggle-member', 'set-members', 'clear-selection', 'scroll', 'scrollTo', 'focus', 'blur', 'media', 'dialog', 'download', 'batch', 'toast', 'native', 'command'] },
				name: { enum: [...SHELL_COMMANDS], description: 'command: the app-shell command. notifications.toggle and page-menu.toggle open next to the control that sent them. In an app-shell navbar, ArrowDown on a page-menu.toggle control with aria-haspopup="menu" opens the page menu, and hovering a drawer.toggle control on a desktop previews the closed drawer (schema 1.10.0). The drawer commands (schema 1.11.0) run only inside the app-shell drawer body and act on that surface (the panel or its hover preview), as the native drawer does: drawer.open-item { id } selects and opens a section or row and closes the drawer by the viewer\'s close-after-click setting; drawer.select { id } shows what is inside an item (crumbs, Back, "›") and never closes; drawer.group.toggle { key } folds a named group; drawer.more.toggle shows the sections More hides; drawer.reorder { list: "top", "sections" or "items", group?, ids } saves a new order and is ignored unless ids is exactly a new order of that list; settings.open, account.open and page-builder.toggle are the footer controls. Inside the drawer, search.open closes it by the viewer\'s Search closes drawer setting and home.open always closes it. The field-row commands (schema 1.16.0) run only inside the viewer\'s own password-entry page (thingtime-fields) and Thing data page (thingtime-nested), through the built-in handlers: fields.copy { id }, fields.reveal { id }, fields.menu { id }, fields.remove { id }, fields.json { id }, fields.add { section }, fields.add-section, fields.reorder { ids }, nested.toggle { id }, nested.menu { id }, nested.add { id }, nested.indent, nested.expand and nested.collapse. The two menus and the add menu open next to the control that sent them.' },
				scope: { const: 'page' },
				key: { type: 'string', anyOf: [{ pattern: '^[A-Za-z_][A-Za-z0-9_]{0,39}$' }, { enum: Object.keys(SHELL_PREFERENCES), description: 'command preference.set: the preference to change.' }] },
				value: { description: 'set: the new scalar value; copy: the text to copy; command preference.set: one of ' + Object.entries(SHELL_PREFERENCES).map(([key, values]) => `${key} (${values.join(', ')})`).join('; ') + '.' },
				values: { description: 'patch: { key: scalar }; cycle: the values to cycle through; set-members (schema 1.18.0): the list of members, such as { ttExpr: ["map", "{result.items}", "$item.id"] } for Select all.' },
				context: { type: ['string', 'number'], description: 'toggle-member, set-members, clear-selection: separates uses of one selection key. Writing in another context starts a fresh list.' },
				mode: { enum: ['replace', 'add', 'remove'], default: 'replace', description: 'set-members (schema 1.18.0): what to do with values. One page-state change, read as {page.selection.<key>.items} and .count.' },
				range: { const: true, description: 'Only in the toggle-member input of data-tt-modifier-action-inputs on a button (schema 1.18.0): a Shift click, or Shift with Space on the focused row, adds the rows from the one ticked last to this one, in the order on screen. When either end or a row between is not drawn, it ticks this row only.' },
				keys: { type: 'array', items: { type: 'string' }, description: 'reset (scope page): only these keys.' },
				item: { type: ['string', 'number'], description: 'Scope set/toggle/increment/cycle/patch/reset to one keyed row: "{itemKey}". Component instance state, never page state.' },
				params: { type: 'object', description: 'query: the query values.' },
				merge: { type: 'boolean', default: false, description: 'query: keep every other key and change only params.' },
				replace: { type: 'boolean', default: false, description: 'query without scope (navigation): replace the history entry instead of adding one.' },
				title: { type: 'string', maxLength: 120, description: 'toast: the message title (shown through the Lopu notification).' },
				description: { type: 'string', maxLength: 400, description: 'toast: optional detail.' },
				status: { enum: ['info', 'success', 'error'], default: 'info', description: 'toast' },
				target: { type: 'string', description: 'scroll/focus/blur/media/dialog: an element id ("results" or "#results"); scroll also "top" or "bottom".' },
				action: { description: 'media: one of ' + MEDIA_ACTIONS.join(', ') + '; dialog: open, close or toggle.', enum: [...new Set([...MEDIA_ACTIONS, 'open', 'close'])] },
				time: { type: 'number', minimum: 0, description: 'media seek: the position in seconds.' },
				filename: { type: 'string', description: 'download: the file name (folders and reserved characters are removed; the type’s extension is added).' },
				text: { type: 'string', description: 'download: the file’s text.' },
				type: { enum: [...DOWNLOAD_TYPES], default: 'text/plain', description: 'download' },
				persist: { anyOf: [{ enum: ['local', 'session'] }, { const: false }], description: 'Page-state ops: remember the changed keys in localStorage or sessionStorage (false forgets them). A remembered key stays in step with every later change, so use persist on filter steps only, never on pg/lim. The URL wins key by key; remembered keys it does not mention still apply. Schema 1.17.0 (api.webpages-resolve 1.36.0): on a step with item, that item\'s state is remembered for this viewer, page and list. A source result with listComplete: true, returned only when it has every item there is, lets a later fresh load forget the items that left the list.' },
				persistScope: { enum: ['page', 'suite'], default: 'page', description: 'persist: share across every page of the app suite.' },
				toast: { type: 'string', description: 'copy: the confirmation title.' },
				behavior: { enum: ['smooth', 'auto'], default: 'smooth', description: 'scroll: reduced-motion visitors always get auto.' },
				block: { enum: ['start', 'center', 'end', 'nearest'], default: 'start' },
				offset: { type: 'number', description: 'scroll to an id: stop this many px above it (sticky headers).' },
				select: { type: 'boolean', description: 'focus: also select the text.' },
				preventScroll: { type: 'boolean' },
				steps: { type: 'array', maxItems: MAX_BATCH_STEPS, items: { $ref: '#/$defs/uiOperation' }, description: `batch: up to ${MAX_BATCH_STEPS} steps run in order; a step cannot be another batch.` },
				clear: { type: 'array', items: { type: 'string' }, description: 'set: also empty these keys.' },
				step: { type: 'number' }, min: { type: 'number' }, max: { type: 'number' }
			},
			examples: [
				{ op: 'set', scope: 'page', key: 'sort' },
				{ op: 'toggle', key: 'open', item: '{itemKey}' },
				{ op: 'query', scope: 'page', merge: true, params: { sort: 'price' } },
				{ op: 'scroll', target: 'results', behavior: 'smooth' },
				{ op: 'batch', steps: [{ op: 'patch', scope: 'page', values: { limit: 'all', page: '' } }, { op: 'scroll', target: 'results' }] },
				{ op: 'set', scope: 'page', key: 'sort', persist: 'local', persistScope: 'suite' },
				{ op: 'toggle', key: 'folded', item: '{itemKey}', persist: 'local' },
				{ op: 'dialog', target: 'filters', action: 'open' },
				{ op: 'toggle-member', scope: 'page', key: 'picked', value: '{item.id}' },
				{ op: 'set-members', scope: 'page', key: 'picked', values: { ttExpr: ['map', '{result.items}', '$item.id'] } },
				{ op: 'media', target: 'clip', action: 'toggle' },
				{ op: 'download', filename: 'vans', type: 'text/csv', text: 'make,price' },
				{ op: 'command', name: 'drawer.toggle' },
				{ op: 'command', name: 'preference.set', key: 'nav.variant', value: 'orbit' }
			]
		},
		shellScope: {
			type: 'object',
			description: 'The `shell` template scope (schema 1.8.0): the app around the page, read as {shell.<path>} in Components and element blocks and passed to ttUse templates. Outside the app every field has the default shown. An app-shell navbar marks the regions page content must stay clear of with data-user-shell-inset="top" or "bottom". An element with data-user-shell-slot="logo" (schema 1.9.0) draws the viewer\'s saved navigation logo in place of its children; with no app shell, an unknown slot name or while editing in the Builder, its own children show instead. The element keeps its tag, class, styles and other attributes. Templates cannot read what the slot draws. Inside the app-shell drawer body (schema 1.11.0) the drawer slots draw the native pieces: drawer-status (publication status), drawer-custom-top and drawer-custom-level (the viewer\'s own drawer items at the top and at the level shown), drawer-editor (the Things editor section, with the Things menu) and account-avatar (the viewer\'s picture); each shows its children wherever the native drawer would draw nothing. In the app shell an element with data-user-shell-slot="icon" (schema 1.11.0) draws the app\'s icon named by its own data-user-icon (an icon name such as gear, or an emoji) at data-user-icon-size pixels, in the viewer\'s icon style (emoji or Lucide); an unknown or missing name shows its children. Inside the field-row pages (schema 1.16.0) the slots fields-leading, fields-title, fields-chips, fields-section { key: section id }, fields-value, fields-open, fields-label, fields-input { key: field id }, fields-detail { key: detail id }, nested-root-type, nested-name, nested-value and nested-type { key: row id } draw the saved values and their inputs; the key goes in data-user-shell-key. A saved value is never in {shell.*}.',
			properties: Object.fromEntries(
				[
					['path', 'the current path ("/")'], ['section', 'its first segment, "" at /'], ['place', 'short name of the place ("Thingtime")'], ['title', 'the page title ("")'],
					['mobile', 'phone-width viewport (false)'], ['electron', 'the desktop app (false)'], ['drawer.open', 'the drawer is open (false)'], ['drawer.direction', '"left" or "right" ("left")'],
					['lopu.open', 'the Lopu window is open (false)'], ['lopu.available', 'Lopu can open on this page (false)'], ['lopu.busy', 'one of Lopu\'s turns is still running, as the classic Lopu button\'s activity badge (false; schema 1.10.0)'],
					['notifications.unread', 'unread count (0)'], ['notifications.hasUnread', '(false)'], ['notifications.badge', 'the classic bell\'s badge text: the count, "9+" past nine ("" at 0; schema 1.10.0)'], ['notifications.label', 'the classic bell\'s spoken label, e.g. "Notifications — 3 unread" ("Notifications"; schema 1.10.0)'],
					['pageMenu.open', 'the page menu opened by page-menu.toggle is showing, for aria-expanded (false; schema 1.10.0)'],
					['account.signedIn', '(false)'], ['account.name', 'display name, or "Login"'], ['account.initial', 'its first letter, upper case ("L")'], ['account.href', '"/profile" or "/login"'],
					['edit.toggleable', 'a Thing page that can switch view/edit (false)'], ['edit.active', 'on an /edit page (false)'], ['edit.editorAvailable', 'the editor toggle applies (false)'], ['edit.editorActive', 'on an /editor page (false)'],
					['preferences.navVariant', 'halo, command or orbit: the chosen navbar style ("halo"); the desktop app draws its own titlebar navbar whatever this says'], ['preferences.interfaceMode', 'always builder: native is no longer drawn ("builder"; schema 1.10.0)'], ['preferences.themePreset', 'the built-in theme ("Thingtime")'], ['preferences.drawerDirection', '"left" or "right" ("left")'],
					['drawer.variant', 'inside the drawer body: "panel" or "popup" (the hover preview) ("panel"; schema 1.11.0)'],
					['drawer.top', 'inside the drawer body: the top-level sections, filtered, ordered and limited by the viewer\'s drawer settings, each { id, label, icon (emoji), href, selected, hasBadge, badge (Messages unread, "99+" past 99), busy (Lopu working) } ([]; schema 1.11.0)'],
					['drawer.more', 'inside the drawer body: { available, expanded, label ("More (3)" or "Less") } for the sections the limit hides (not available; schema 1.11.0)'],
					['drawer.level', 'inside the drawer body: the second level, { visible, id, nested, backId, crumbs: [{ id, label, current, separator ("" first, " / " after) }] } (not visible; schema 1.11.0)'],
					['drawer.sections', 'inside the drawer body: the shown item\'s rows by group, each { key, label, grouped, expanded, items: [{ id, label, icon, href, active }] } ([]; schema 1.11.0)'],
					['drawer.builder', 'inside the drawer body: { available, active } for the page-layout Builder toggle, available in the panel only (not available; schema 1.11.0)'],
					['drawer.account', 'inside the drawer body: the footer account link { label, href }: the viewer\'s name and /profile, "Login to claim" and /profile for a temporary viewer, "Log in" and /login for a visitor ({ label: "Log in", href: "/login" }; schema 1.11.0)'],
					['fields', 'inside the viewer\'s own password-entry page: { reading, editing, disabled, copyable, schema, empty, has: { heading, leading, title, chips, types, details }, sections: [{ id, title, name, titled, apart, filled, rows: [{ id, label, name, type, typeLabel, section, divided, selected, secret, revealed, revealLabel, link, copied, added, json }] }], details: [{ id, label, type }] }. Names and types only, never a value (empty; schema 1.16.0)'],
					['nested', 'inside the viewer\'s own Thing data page: { editing, disabled, indent, indentLabel, label, schema, closing, has: { toolbar, nested, rootType }, rows: [{ id, kind (field, add, none or trail), name, path, type, typeLabel, schemaType, required, description, mismatch, depth, editing, child, named, group, open, summary, toggleLabel, divided, after, guides, shades }] }: the open rows from top to bottom. Names and types only, never a value (empty; schema 1.16.0)']
				].map(([name, description]) => [name, { description }])
			)
		},
		componentBlockProps: {
			type: 'object', description: 'props on a Webpage block of type "component" (api.things 1.73.0 / api.things-update 1.33.0). Other keys are ignored.',
			properties: Object.fromEntries(COMPONENT_BLOCK_PROPS.map((name) => [name, name === 'id' ? { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_:.-]{0,127}$' } : name === 'data-tt-reveal' ? { type: ['string', 'number', 'boolean'], maxLength: 512 } : name === 'data-tt-reveal-block' ? { enum: ['start', 'center', 'end', 'nearest'] } : { enum: ['smooth', 'auto'] }])),
			additionalProperties: true
		}
	}
});
