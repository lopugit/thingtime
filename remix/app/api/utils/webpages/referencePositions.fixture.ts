// Every position a control, a source or a file can be written in, as test
// tables. The walker tests and the real API test read the same tables, and the
// walker test draws each one, so a row here is a position the renderer uses.

type Json = Record<string, any>;
const button = (extra: Json): Json => ({ tag: 'button', ...extra, children: ['Go'] });
const written = (ref: unknown): Json => button({ props: { 'data-tt-action': ref } });
const never = (value: unknown): Json => ({ ttIf: { arg: 'query.never', then: '', else: value } });
const template = (body: unknown, use: Json): Json => ({ ttTemplates: { part: body }, node: { ttUse: 'part', ...use } });

/** Controls in a render tree. `args` are the Component's saved arguments. */
export const controlForms = (ref: string): Record<string, { node: Json; args?: Json }> => {
	const control = button({ ttAction: ref });
	return {
		'written attribute': { node: written(ref) },
		'written attribute, saved argument': { node: written('{chosen}'), args: { chosen: ref } },
		'written attribute, saved argument wrapper': { node: written({ ttArg: 'chosen' }), args: { chosen: ref } },
		'written attribute, condition': { node: written(never(ref)) },
		'written reorder attribute': { node: { tag: 'ul', props: { 'data-tt-reorder': ref }, children: [] } },
		'Chakra attribute': { node: { chakra: 'Button', props: { 'data-tt-action': ref }, children: ['Go'] } },
		'Chakra attribute, mixed case': { node: { chakra: 'Button', props: { 'Data-TT-Action': ref }, children: ['Go'] } },
		'merged node': { node: { ttMerge: [{ tag: 'button' }, { props: { 'data-tt-action': ref } }] } },
		'merged props': { node: button({ props: { ttMerge: [{ title: 'Go' }, { 'data-tt-action': ref }] } }) },
		'conditional props': { node: button({ props: never({ 'data-tt-action': ref }) }) },
		'mapped props': { node: button({ props: { ttMap: { arg: 'query.never', values: {}, default: { 'data-tt-action': ref } } } }) },
		'derived props': { node: button({ props: { ttLet: { bind: { one: 1 }, node: { 'data-tt-action': ref } } } }) },
		'deferred props': { node: button({ props: { ttTemplate: { 'data-tt-action': ref } } }) },
		'deferred node': { node: { ttTemplate: written(ref) } },
		'dialog trigger': { node: { tag: 'tt-dialog', props: { triggerContent: control }, children: ['Text'] } },
		'dialog close': { node: { tag: 'tt-dialog', props: { closeContent: [control] }, children: ['Text'] } },
		'dialog trigger, condition': { node: { tag: 'tt-dialog', props: { triggerContent: never(control) }, children: ['Text'] } },
		'menu trigger': { node: { tag: 'tt-menu', props: { triggerContent: control }, children: ['Text'] } },
		'Chakra menu trigger': { node: { chakra: 'Menu', props: { triggerContent: control }, children: ['Text'] } },
		'template prop': { node: template({ tag: 'div', children: [{ ttArg: 'props.icon' }] }, { props: { icon: control } }) },
		'template prop, nested': { node: template({ tag: 'div', children: [{ ttArg: 'props.parts.icon' }] }, { props: { parts: { icon: [control] } } }) },
		'template prop, attributes': { node: template({ tag: 'button', props: { ttArg: 'props.attributes' }, children: ['Go'] }, { props: { attributes: { 'data-tt-action': ref } } }) },
		'slot binding': { node: template({ ttSlot: 'default', bind: { icon: control } }, { children: [{ ttArg: 'slot.icon' }] }) },
		'template used as attributes': { node: { ttTemplates: { part: { 'data-tt-action': ref } }, node: button({ props: { ttUse: 'part' } }) } },
		'slot used as attributes': { node: template(button({ props: { ttSlot: 'default' } }), { children: { 'data-tt-action': ref } }) },
		'format beside a computed value': { node: { ttFormat: {}, ttExpr: ['unknown'], onError: control } },
		'count beside a derived value': { node: { ttCount: {}, ttLet: { bind: { one: 1 }, node: control } } }
	};
};

/** Saved reads: the source of a map or a collection. */
export const sourceForms = (ref: string): Record<string, { node: Json; args?: Json }> => ({
	'map points, upper-case tag': { node: { tag: 'TT-MAPBOX', props: { pointsSource: { action: ref } } } },
	'map route, upper-case tag': { node: { tag: 'TT-MAPBOX', props: { routeSource: { action: ref } } } },
	'map favourites, condition': { node: { tag: 'tt-mapbox', props: { favouritesSource: never({ action: ref }) } } },
	'map route, saved argument': { node: { tag: 'tt-mapbox', props: { routeSource: { action: '{chosen}' } } }, args: { chosen: ref } },
	'map props, merged': { node: { tag: 'tt-mapbox', props: { ttMerge: [{}, { routeSource: { action: ref } }] } } },
	'collection, upper-case tag': { node: { tag: 'TT-COLLECTION', props: { source: { action: ref }, itemTemplate: { tag: 'p', children: ['{item.id}'] } } } },
	'collection source, merged tag': { node: { ttMerge: [{ tag: 'tt-collection' }, { props: { source: { action: ref }, itemTemplate: { tag: 'p', children: ['{item.id}'] } } }] } },
	'collection row, upper-case tag': { node: { tag: 'TT-COLLECTION', props: { itemTemplate: button({ ttAction: ref }) } } },
	'collection source, condition': { node: { tag: 'tt-collection', props: { source: never({ action: ref }), itemTemplate: { tag: 'p', children: ['{item.id}'] } } } }
});

/** The same positions on the element blocks of a page. */
export const blockForms = (ref: string): Record<string, Json[]> => {
	const element = (id: string, extra: Json): Json => ({ id, type: 'element', tag: 'button', text: 'Go', ...extra });
	const used = (id: string, wrap: Json, children: Json[]): Json => ({ id, type: 'element', tag: 'div', wrap, children });
	const control = button({ ttAction: ref });
	return {
		'block attribute, condition': [element('condition', { props: { 'data-tt-action': never(ref) } })],
		'block props, conditional': [element('conditional', { props: never({ 'data-tt-action': ref }) })],
		'block template prop': [used('use', { ttUse: 'part', props: { icon: control } }, [element('drawn', { tag: 'span', text: undefined, value: { ttArg: 'props.icon' } })])],
		'block slot binding': [used('outer', { ttUse: 'part' }, [used('slot', { ttSlot: 'default', bind: { icon: control } }, [element('drawn-slot', { tag: 'span', text: undefined, value: { ttArg: 'slot.icon' } })])])],
		'block value': [element('value', { tag: 'span', text: undefined, value: { ttExpr: ['unknown'], onError: control } })]
	};
};

/** A file drawn at the same positions. */
export const fileForms = (url: string): Record<string, { node: Json; args?: Json }> => {
	const image = { tag: 'img', props: { src: url, alt: 'File' } };
	return {
		'dialog trigger': { node: { tag: 'tt-dialog', props: { triggerContent: image }, children: ['Text'] } },
		'dialog close, saved argument': { node: { tag: 'tt-dialog', props: { closeContent: { tag: 'img', props: { src: '{chosen}' } } }, children: ['Text'] }, args: { chosen: url } },
		'menu trigger': { node: { tag: 'tt-menu', props: { triggerContent: [image] }, children: ['Text'] } },
		'slot binding': { node: template({ ttSlot: 'default', bind: { icon: image } }, { children: [{ ttArg: 'slot.icon' }] }) },
		'slot binding, address': { node: template({ ttSlot: 'default', bind: { address: url } }, { children: [{ tag: 'img', props: { src: '{slot.address}' } }] }) },
		'deferred node': { node: { ttTemplate: image } },
		'deferred node, inactive branch': { node: { ttIf: { arg: 'query.shown', then: { ttTemplate: image } } }, args: {} },
		'deferred props': { node: { tag: 'img', props: { ttTemplate: { src: url } } } },
		'derived address': { node: { ttLet: { bind: { address: url }, node: { tag: 'img', props: { src: '{address}' } } } } },
		'collection row, upper-case tag': { node: { tag: 'TT-COLLECTION', props: { itemTemplate: image } } }
	};
};

/** Controls whose Action key is only known when the page is drawn. */
export const computedForms = (ref: string): Record<string, Json> => {
	const parts = { ttExpr: ['concat', ref.slice(0, 3), ref.slice(3)] };
	const trigger = (control: Json): Json => ({ tag: 'tt-dialog', props: { triggerContent: control }, children: ['Text'] });
	return {
		'unset name beside text': button({ ttAction: `{unset}${ref}` }),
		'unset name beside text, dialog trigger': trigger(button({ ttAction: `{unset}${ref}` })),
		'unset name beside text, written attribute': written(`{unset}${ref}`),
		'derived name': { ttLet: { bind: { chosen: ref }, node: button({ ttAction: '{chosen}' }) } },
		'derived name, dialog trigger': trigger({ ttLet: { bind: { chosen: ref }, node: button({ ttAction: '{chosen}' }) } }),
		'derived name, wrapper': written({ ttLet: { bind: { chosen: ref }, node: { ttArg: 'chosen' } } }),
		'template prop': template(button({ ttAction: '{props.chosen}' }), { props: { chosen: ref } }),
		'template prop, dialog trigger': trigger(template(button({ ttAction: '{props.chosen}' }), { props: { chosen: ref } })),
		'expression': written(parts),
		'expression, dialog trigger': trigger(written(parts)),
		'list': written([ref]),
		'slot value': template(written({ ttSlot: 'default' }), { children: ref }),
		'template value': { ttTemplates: { part: ref }, node: written({ ttUse: 'part' }) },
		'reorder': { tag: 'ul', ttReorder: { action: `{unset}${ref}` }, children: [] }
	};
};

/** Saved reads whose Action key is only known when the page is drawn. */
export const computedSourceForms = (ref: string): Record<string, Json> => ({
	'map route': { tag: 'tt-mapbox', props: { routeSource: { action: `{unset}${ref}` } } },
	'map favourites, expression': { tag: 'tt-mapbox', props: { favouritesSource: { action: { ttExpr: ['concat', ref.slice(0, 3), ref.slice(3)] } } } },
	'collection': { tag: 'tt-collection', props: { source: { action: `{unset}${ref}` }, itemTemplate: { tag: 'p', children: ['{item.id}'] } } }
});

/** Stored controls that take their Action from a value: the same Component with
 * another value. */
export const valueForms = (value: string): Record<string, Json> => {
	const chosen = button({ ttAction: '{chosen}' });
	const crystal = (node: Json, extra: Json = {}): Json => ({ render: { tag: 'div', children: [node] }, args: [], savedArgs: {}, ...extra });
	return {
		'argument default': crystal(chosen, { args: [{ name: 'chosen', type: 'string', default: value }] }),
		'saved argument': crystal(chosen, { savedArgs: { chosen: value } }),
		'saved argument in an expression': crystal(written({ ttExpr: ['concat', { ttArg: 'chosen' }, ''] }), { savedArgs: { chosen: value } }),
		'derived name': crystal({ ttLet: { bind: { chosen: value }, node: chosen } }),
		'derived name, second step': crystal({ ttLet: { bind: { first: value, chosen: '{first}' }, node: chosen } }),
		'derived list': crystal({ ttLet: { bind: { rows: [{ chosen: value }] }, node: { ttEach: { arg: 'rows', node: button({ ttAction: '{item.chosen}' }) } } } }),
		'template prop': crystal(template(button({ ttAction: '{props.chosen}' }), { props: { chosen: value } })),
		'slot binding': crystal(template({ ttSlot: 'default', bind: { chosen: value } }, { children: [button({ ttAction: '{slot.chosen}' })] }))
	};
};

/** The same on a page: values its blocks hand on. `card` draws `{chosen}`. */
export const blockValueForms = (value: string, card: string): Record<string, Json[]> => {
	const control = { id: 'control', type: 'element', tag: 'button', text: 'Go', props: { 'data-tt-action': '{chosen}' } };
	return {
		'block arguments': [{ id: 'card', type: 'component', component: card, args: { chosen: value } }],
		'block argument binding': [{ id: 'card', type: 'component', component: card, args: { chosen: 'none' }, argBindings: { chosen: value } }],
		'arguments around a block': [{ id: 'around', type: 'element', tag: 'div', args: { chosen: value }, children: [control] }],
		'binding around a block': [{ id: 'around', type: 'element', tag: 'div', argBindings: { chosen: value }, children: [control] }],
		'derived block name': [{ id: 'around', type: 'element', tag: 'div', wrap: { ttLet: { bind: { chosen: value } } }, children: [control] }],
		'block template prop': [{ id: 'around', type: 'element', tag: 'div', wrap: { ttUse: 'part', props: { chosen: value } }, children: [{ ...control, props: { 'data-tt-action': '{props.chosen}' } }] }]
	};
};
