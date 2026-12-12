import { COMPONENT_BLOCK_PROPS } from '../schemas/registry';
import { MAX_BATCH_STEPS } from '../components/Actions/localUiEffects';
import { LIST_WINDOW_KEYS } from '../components/ComponentsLibrary/listWindow';

// The Component render template language and the $ui local operations as JSON
// Schema (draft 2020-12), served at /docs/template-schema.json. It is
// documentation for people and agents: the server's render gate and the
// resolver (componentTemplate.ts) remain the authority. Every property name,
// type, default and example an author needs is here, so nobody has to read a
// minified bundle to find them.

export const TEMPLATE_SCHEMA_VERSION = '1.1.0';
export const TEMPLATE_SCHEMA_PATH = '/docs/template-schema.json';

const scopePath = { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z0-9_-]+)*$', description: 'A dotted scope path: an argument (pageSize), page state (query.limit), a source result (result.items), a row value (item.price) or a $ui value.' };
const node = { $ref: '#/$defs/node' };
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
		'crystal.render of a Component Thing (and the props of editable Webpage element blocks). A node is text, a number, an element { tag, props, children } or one wrapper object (ttArg, ttIf, ttEach, ttRepeat, ttMap, ttFormat, ttMerge, ttCount). Strings interpolate {scope.path} tokens. ' +
		`Guide: ${origin}/docs/builder (Markdown ${origin}/docs/builder.md); fast lists ${origin}/docs/builder/fast-lists.md; scrolling ${origin}/docs/builder/scrolling.md; state ${origin}/docs/builder/state-and-transitions.md. Runtime versions: api.webpages-resolve 1.22.0 adds keyed/windowed ttEach, before/after, virtualize, itemState, $ui scroll/focus/batch and query merge.`,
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
				{ $ref: '#/$defs/ttMap' }, { $ref: '#/$defs/ttFormat' }, { $ref: '#/$defs/ttMerge' }, { $ref: '#/$defs/ttCount' }
			]
		},
		element: {
			type: 'object',
			required: ['tag'],
			properties: {
				tag: { type: 'string', description: 'An allowlisted HTML/SVG tag or a tt-* control (tt-carousel, tt-collection, tt-style, tt-form, tt-select, tt-change, tt-dialog, tt-menu, tt-upload, tt-mapbox, …).' },
				props: {
					type: 'object',
					description: 'Allowlisted attributes (style as an object, className, href, src, id, aria-*, data-user-*, …). Event handlers and script URLs are stripped.',
					properties: {
						id: { type: 'string', description: 'Target for <a href="#id"> links, $ui scroll/focus and /p/<page>#id.' },
						href: { type: 'string', description: '"#id" scrolls to that element on this page without navigating ("#" or "#top": page top); "?x=1" and "/path" navigate inside Thingtime.' },
						'data-tt-reveal': { description: 'When this value changes to a selected value (non-empty text other than "false", any number, or true) the element scrolls into the nearest visible area. Not rendered as an attribute.', examples: [{ ttIf: { arg: 'item.id', op: 'eq', valueArg: 'query.selected', then: true, else: false } }] },
						'data-tt-reveal-block': { enum: ['start', 'center', 'end', 'nearest'], default: 'nearest' },
						'data-tt-reveal-behavior': { enum: ['smooth', 'auto'], description: 'Default: instant (auto). Reduced-motion visitors always get auto.' }
					}
				},
				children: node,
				ttAction: { type: 'string', description: 'An Action key or id to run as the viewer, or "$ui" for a local operation (see $defs/uiOperation).' },
				ttActionInputs: { description: 'Inputs for ttAction; for "$ui" one uiOperation.', anyOf: [{ $ref: '#/$defs/uiOperation' }, { type: 'object' }] }
			}
		},
		ttArg: { type: 'object', required: ['ttArg'], properties: { ttArg: scopePath, fallback: { ...scopePath, description: 'Read when ttArg is undefined.' } } },
		ttIf: {
			type: 'object', required: ['ttIf'],
			properties: { ttIf: { type: 'object', required: ['arg'], properties: { arg: scopePath, op: condition.properties.op, value: {}, valueArg: scopePath, equals: { description: 'Legacy string equality.' }, then: node, else: node } } }
		},
		ttMap: { type: 'object', required: ['ttMap'], properties: { ttMap: { type: 'object', required: ['arg'], properties: { arg: scopePath, values: { type: 'object', additionalProperties: node }, default: node } } } },
		ttFormat: {
			type: 'object', required: ['ttFormat'],
			properties: { ttFormat: { type: 'object', required: ['arg'], properties: { arg: scopePath, kind: { enum: ['text', 'number', 'fixed', 'percent', 'ordinal', 'bytes', 'upper', 'lower', 'capitalize', 'date', 'time', 'datetime', 'weekday', 'json', 'elapsed'], default: 'text' }, digits: { type: 'integer', minimum: 0, maximum: 6 }, timeZone: { type: 'string' }, endArg: scopePath } } }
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
			description: '`$ui` local operations: presentation only, no Action and no data access. scope "page" writes page state every Component reads as {query.<key>}; page-state changes run as React transitions. item "{itemKey}" scopes an operation to one keyed row (read as {itemState.<key>}).',
			properties: {
				op: { enum: ['set', 'toggle', 'increment', 'cycle', 'patch', 'reset', 'query', 'back', 'slide', 'copy', 'search', 'toggle-member', 'clear-selection', 'scroll', 'scrollTo', 'focus', 'batch', 'toast', 'native'] },
				scope: { const: 'page' },
				key: { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_]{0,39}$' },
				value: { description: 'set: the new scalar value.' },
				values: { description: 'patch: { key: scalar }; cycle: the values to cycle through.' },
				keys: { type: 'array', items: { type: 'string' }, description: 'reset (scope page): only these keys.' },
				item: { type: ['string', 'number'], description: 'Scope set/toggle/increment/cycle/patch/reset to one keyed row: "{itemKey}". Component instance state, never page state.' },
				params: { type: 'object', description: 'query: the query values.' },
				merge: { type: 'boolean', default: false, description: 'query: keep every other key and change only params.' },
				replace: { type: 'boolean', default: false, description: 'query without scope (navigation): replace the history entry instead of adding one.' },
				title: { type: 'string', maxLength: 120, description: 'toast: the message title (shown through the Lopu notification).' },
				description: { type: 'string', maxLength: 400, description: 'toast: optional detail.' },
				status: { enum: ['info', 'success', 'error'], default: 'info', description: 'toast' },
				target: { type: 'string', description: 'scroll/focus: an element id ("results" or "#results"); scroll also "top" or "bottom".' },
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
				{ op: 'batch', steps: [{ op: 'patch', scope: 'page', values: { limit: 'all', page: '' } }, { op: 'scroll', target: 'results' }] }
			]
		},
		componentBlockProps: {
			type: 'object', description: 'props on a Webpage block of type "component" (api.things 1.73.0 / api.things-update 1.33.0). Other keys are ignored.',
			properties: Object.fromEntries(COMPONENT_BLOCK_PROPS.map((name) => [name, name === 'id' ? { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_:.-]{0,127}$' } : name === 'data-tt-reveal' ? { type: ['string', 'number', 'boolean'], maxLength: 512 } : name === 'data-tt-reveal-block' ? { enum: ['start', 'center', 'end', 'nearest'] } : { enum: ['smooth', 'auto'] }])),
			additionalProperties: true
		}
	}
});
