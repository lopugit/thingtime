import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { NativeControlsEnabled } from '../Builder/NativeComponentControls';
import { WebpageRuntimeProvider, useWebpageRuntime } from '../Builder/webpageRuntime';
import { ALLOWED_PROPS, HtmlThingRenderer, HtmlBlockElement, InteractiveWorkspace } from './HtmlThingRenderer.tsx';
import { ChakraThingRenderer } from './ChakraThingRenderer';

test('transient submit markers survive rendering without admitting native form destinations', () => {
  assert.ok(ALLOWED_PROPS.has('data-tt-submit'));
  assert.ok(ALLOWED_PROPS.has('data-tt-credential-form'));
  assert.ok(ALLOWED_PROPS.has('data-tt-private-control'));
  assert.ok(ALLOWED_PROPS.has('referrerPolicy'), 'authored account avatars retain their no-referrer policy');
  for (const prop of ['action', 'formAction', 'formaction', 'method']) assert.equal(ALLOWED_PROPS.has(prop), false);
});

// The prop allowlist IS the trust boundary for component things: a component
// crystal is untrusted data, and every name in this set is something its
// author gets to hand the browser. These tests pin the decisions that are
// easy to undo by habit.

test('the form-field props the ttAction click wrapper needs are allowed', () => {
	// Named fields inside a component root become run inputs
	// (webpageRuntime.gatherFormFields), so the markup that produces them has
	// to render.
	for (const prop of ['name', 'type', 'value', 'checked', 'placeholder', 'min', 'max', 'step', 'maxLength', 'required', 'readOnly', 'htmlFor', 'selected', 'inputMode']) {
		assert.ok(ALLOWED_PROPS.has(prop), `${prop} must render for component forms to work`);
	}
});

test('authored multiple select preserves string array defaults and rejects non-string entries', () => {
 const options = ['html', 'css', 'javascript'].map((value) => ({ tag: 'option', props: { value }, children: value }));
 const select = (value: unknown) => renderToStaticMarkup(React.createElement(HtmlThingRenderer, {
  node: { tag: 'select', props: { value, multiple: 'true' }, children: options }
 }));
 const markup = select(['html', 'css']);
 assert.match(markup, /<select multiple=""/);
 assert.match(markup, /<option value="html" selected="">/);
 assert.match(markup, /<option value="css" selected="">/);
 assert.doesNotMatch(markup, /<option value="javascript" selected="">/);
 assert.doesNotMatch(select([{ content: 'html' }]), /selected=/);
});

test('no author-supplied regex reaches the browser through `pattern`', () => {
	// Constraint validation compiles and runs `pattern` on the main thread,
	// with no timeout, as soon as the field has a value — and a template can
	// ship the value too (fieldProps turns `value` into `defaultValue`). A
	// catastrophic pattern would then wedge the tab of anyone who merely
	// renders that component thing. Run inputs are validated server-side by
	// the action's input descriptors, so nothing here needs it.
	assert.equal(ALLOWED_PROPS.has('pattern'), false);
});

test('event handlers and script sinks stay out of the allowlist', () => {
	for (const prop of ['onClick', 'onclick', 'onError', 'dangerouslySetInnerHTML', 'srcDoc', 'srcdoc', 'formAction', 'xlinkHref']) {
		assert.equal(ALLOWED_PROPS.has(prop), false, `${prop} must never render from untrusted markup`);
	}
});

test('multiple selects render named fields and individually editable option labels', () => {
	const markup = renderToStaticMarkup(React.createElement(HtmlBlockElement, {
		tag: 'select', attributes: { name: 'levels', multiple: true, value: ['top-level', 'subtasks'], 'aria-label': 'Task level' },
		editorProps: { 'data-block-id': 'filter', onClick: () => {} },
		children: React.createElement(HtmlBlockElement, {
			tag: 'option', attributes: { value: 'top-level', onClick: 'unsafe()' }, editorProps: { 'data-block-id': 'choice' }, children: 'Top level'
		})
	}));
	assert.match(markup, /data-block-id="filter"/);
	assert.match(markup, /<div data-block-id="choice"/);
	assert.match(markup, /<select name="levels" multiple=""/);
	assert.match(markup, /value="top-level" selected=""/);
	assert.match(markup, /value="subtasks" selected=""/);
	assert.doesNotMatch(markup, /unsafe|popover=/);
});

test('authored menu triggers stay inert in previews and sanitize custom content', () => {
	const markup = renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: {
		tag: 'tt-menu', props: { name: 'Record options', triggerContent: { tag: 'svg', props: { onClick: 'unsafe()', viewBox: '0 0 24 24' }, children: [{ tag: 'script', children: ['unsafe()'] }, { tag: 'path', props: { d: 'M0 0L24 24' } }] } },
		children: [{ tag: 'button', props: { type: 'button', onClick: 'unsafe()' }, children: ['Choose'] }]
	} }));
	assert.match(markup, /disabled="" aria-label="Record options" aria-haspopup="menu" aria-expanded="false"/);
	assert.match(markup, /popover="auto" role="menu"/);
	assert.match(markup, /d="M0 0L24 24"/);
	assert.doesNotMatch(markup, /onclick|<script/i);
});

test('Chakra menu and dialog content use their bounded renderer', () => {
	const menu = renderToStaticMarkup(React.createElement(ChakraThingRenderer, { node: { chakra: 'Menu', props: { name: 'Options', triggerContent: { chakra: 'Text', props: { onClick: 'unsafe()' }, children: ['Custom trigger'] } }, children: ['Menu content'] } }));
	assert.match(menu, /aria-label="Options"/);
	assert.match(menu, /Custom trigger/);
	assert.doesNotMatch(menu, /onclick/i);
	const dialog = renderToStaticMarkup(React.createElement(ChakraThingRenderer, { node: { chakra: 'Dialog', props: { role: 'alertdialog', triggerContent: { chakra: 'Text', props: { onClick: 'unsafe()' }, children: ['Confirm trigger'] }, closeDisabled: true, closeContent: { chakra: 'Text', children: ['Custom close'] } }, children: ['Dialog content'] } }));
	assert.match(dialog, /aria-label="Close dialog" disabled=""/);
	assert.match(dialog, /Custom close/);
	assert.match(dialog, /role="alertdialog"/);
	assert.match(dialog, /Confirm trigger/);
	assert.doesNotMatch(dialog, /onclick/i);
});


test('inert HTML previews do not mount service workspace data or controls', () => {
  const markup = renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: { tag: 'tt-service-workspace', props: { rootId: 'private-workspace', name: 'Jim’s Mowing HQ' } } }));
  assert.match(markup, /runs on the live page/);
  assert.match(markup, /Jim’s Mowing HQ/, 'the placeholder names the workspace instead of a generic component');
  assert.doesNotMatch(markup, /Opening workspace|Create workspace|private-workspace/);
  let mounts = 0;
  const WorkspaceProbe = () => { mounts++; return React.createElement('button', null, 'Save workspace'); };
  renderToStaticMarkup(React.createElement(NativeControlsEnabled.Provider, { value: false }, React.createElement(InteractiveWorkspace, null, React.createElement(WorkspaceProbe))));
  assert.equal(mounts, 0, 'an inert surface never reaches the workspace component or its loaders');
});

test('interactive shared pages still mount workspace controls for enrolled nonowner staff', () => {
  let viewer: string | null = null;
  let shared = false;
  const StaffWorkspace = () => {
    const runtime = useWebpageRuntime();
    viewer = runtime.viewer.id;
    shared = !!runtime.sharedRun;
    return React.createElement('button', null, 'Save authorized workspace');
  };
  const element = React.createElement(WebpageRuntimeProvider, { pageId: 'owners-page', pageKey: null, suiteKey: null, source: 'system', shared: true, children:
    React.createElement(NativeControlsEnabled.Provider, { value: true }, React.createElement(InteractiveWorkspace, null, React.createElement(StaffWorkspace))) });
  const router = createMemoryRouter([{ id: 'root', path: '/', element }], { hydrationData: { loaderData: { root: { user: { id: 'staff-member' } } } } });
  try {
    const markup = renderToStaticMarkup(React.createElement(RouterProvider, { router }));
    assert.match(markup, /Save authorized workspace/);
    assert.equal(viewer, 'staff-member');
    assert.equal(shared, true, 'shared runtime is not mistaken for an inert preview');
  } finally { router.dispose(); }
});

test('populated textarea templates never receive competing children and defaultValue',()=>{
 for(const children of [[],['legacy text'],undefined]) {
  const markup=renderToStaticMarkup(React.createElement(HtmlThingRenderer,{node:{tag:'textarea',props:{name:'notes',value:'Saved notes'},children}}));
  assert.match(markup,/>Saved notes<\/textarea>/);
 }
 const legacy=renderToStaticMarkup(React.createElement(HtmlThingRenderer,{node:{tag:'textarea',children:['Legacy notes']}}));
 assert.match(legacy,/>Legacy notes<\/textarea>/);
});

test('authored form identity and revision fields render once inside an inert boundary',()=>{
 const markup=renderToStaticMarkup(React.createElement(HtmlThingRenderer,{node:{tag:'tt-form',props:{identityName:'id',identity:'record-1',revisionName:'expectedUpdatedAt',revision:'original-stamp'},children:[{tag:'input',props:{name:'title',value:'Existing record'}}]}}));
 assert.match(markup,/<fieldset disabled=""/);
 assert.match(markup,/name="id" value="record-1"/);
 assert.match(markup,/name="expectedUpdatedAt" value="original-stamp"/);
});

test('authored discussions remain inert and ignore forged post projections in previews', () => {
 const markup = renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: {
  tag: 'tt-discussion', props: { thingId: 'private-target', initialPost: { text: 'forged content' }, description: 'private description' },
  children: [{ tag: 'button', children: ['Forged action'] }]
 } }));
 assert.match(markup, /Discussion is available on the interactive page/);
 assert.doesNotMatch(markup, /private-target|private description|forged content|Forged action|data-tt-discussion/);
});

test('interactive discussions reject malformed or unbounded targets before mounting a loader', () => {
 for (const thingId of [undefined, {}, '', '/api/private', 'https://other.example/thing', 'a'.repeat(161)]) {
  const markup = renderToStaticMarkup(React.createElement(NativeControlsEnabled.Provider, { value: true },
   React.createElement(HtmlThingRenderer, { node: { tag: 'tt-discussion', props: { thingId } } })));
  assert.match(markup, /Choose a Thing to display its discussion/);
  assert.doesNotMatch(markup, /data-tt-discussion|Refresh comments/);
 }
});


test('pending authored forms disable fields without changing saved identity or revision', () => {
 for (const disabled of [false, true]) {
  const markup = renderToStaticMarkup(React.createElement(NativeControlsEnabled.Provider, { value: true },
   React.createElement(HtmlThingRenderer, { node: { tag: 'tt-form', props: { disabled, identityName: 'id', identity: 'record-1', revisionName: 'revision', revision: 'stamp-1' }, children: [{ tag: 'input', props: { name: 'title', value: 'Draft' } }] } })));
  assert.equal(markup.includes('<fieldset disabled=""'), disabled);
  assert.match(markup, /name="id" value="record-1"/);
  assert.match(markup, /name="revision" value="stamp-1"/);
  assert.match(markup, /value="Draft"/);
 }
});

test('custom dialog close content uses the same sanitizing renderer', () => {
 const markup = renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: {
  tag: 'tt-dialog', props: { title: 'Custom dialog', triggerContent: { tag: 'span', props: { onClick: 'unsafe()' }, children: ['Open confirmation'] }, closeLabel: 'Dismiss', closeContent: { tag: 'svg', props: { viewBox: '0 0 24 24', onLoad: 'alert(1)' }, children: [{ tag: 'path', props: { d: 'M1 1L23 23' } }] } }
 } }));
 assert.match(markup, /aria-label="Dismiss"/);
 assert.match(markup, /Open confirmation/);
 assert.doesNotMatch(markup, /onclick/i);
 assert.match(markup, /<svg viewBox="0 0 24 24"><path d="M1 1L23 23"><\/path><\/svg>/);
 assert.doesNotMatch(markup, /onLoad|onload|alert\(1\)/);
});

test('editable images reuse bounded PNG thumbnails while arbitrary blob/data URLs remain inert',()=>{
 const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEM8AAAAASUVORK5CYII=';
 const image=(src:string)=>renderToStaticMarkup(React.createElement(HtmlBlockElement,{tag:'img',attributes:{src}}));
 assert.match(image(png),/src="data:image\/png;base64,/);
 for(const src of ['blob:https://thingtime.example/arbitrary','data:text/html;base64,PHNjcmlwdD4=',png.replace('image/png','image/svg+xml'),'data:image/png;base64,AQID'])assert.doesNotMatch(image(src),/ src=/);
 assert.doesNotMatch(renderToStaticMarkup(React.createElement(HtmlBlockElement,{tag:'a',attributes:{href:png},children:'Link'})),/ href=/);
 const bytes=Buffer.from(png.slice(22),'base64');bytes.writeUInt32BE(65,16);assert.doesNotMatch(image('data:image/png;base64,'+bytes.toString('base64')),/ src=/);
});

test('private hydration markers are inert names and cannot introduce an image source', () => {
  for (const prop of ['data-tt-private-control', 'data-tt-private-text']) assert.ok(ALLOWED_PROPS.has(prop));
  assert.equal(ALLOWED_PROPS.has('data-tt-private-image'), false);
  const markup = renderToStaticMarkup(React.createElement(HtmlBlockElement, { tag: 'input', attributes: { name: 'private-field', 'data-tt-private-control': '' }, editorProps: {}, children: null }));
  assert.match(markup, /data-tt-private-control=""/);
  assert.doesNotMatch(markup, /value=/);
});

test('defaultValue is a proxy for value on template fields', () => {
	const draw = (node: unknown) => renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: node as never }));
	// No value: defaultValue is the starting value, as in React.
	assert.match(draw({ tag: 'input', props: { name: 'pname', defaultValue: 'My preset' } }), /<input name="pname" value="My preset"\/>/);
	assert.match(draw({ tag: 'textarea', props: { name: 'notes', defaultValue: 'Hello' } }), /<textarea name="notes">Hello<\/textarea>/);
	const options = ['best', 'cheap'].map((value) => ({ tag: 'option', props: { value }, children: [value] }));
	assert.match(draw({ tag: 'select', props: { name: 'sort', defaultValue: 'cheap' }, children: options }), /<option value="cheap" selected="">/);
	// A value wins; text fields keep an empty value; the select fallback never reaches the DOM.
	assert.match(draw({ tag: 'input', props: { name: 'q', value: '', defaultValue: 'vans' } }), /<input name="q" value=""\/>/);
	assert.match(draw({ tag: 'input', props: { name: 'q', value: 'utes', defaultValue: 'vans' } }), /value="utes"/);
	const bound = draw({ tag: 'select', props: { value: '', defaultValue: 'cheap' }, ttAction: '$ui', ttActionInputs: { op: 'set', key: 'sort' }, children: options });
	assert.doesNotMatch(bound, /fallback/i);
	assert.doesNotMatch(draw({ tag: 'select', props: { name: 'sort', value: 'best', defaultValue: 'cheap' }, children: options }), /fallback|defaultvalue/i);
	// A multiple select takes an array; other tags never get the prop.
	const topics = ['html', 'css'].map((value) => ({ tag: 'option', props: { value }, children: [value] }));
	assert.match(draw({ tag: 'select', props: { name: 'topics', multiple: true, defaultValue: ['css'] }, children: topics }), /<option value="css" selected="">/);
	assert.doesNotMatch(draw({ tag: 'div', props: { defaultValue: 'x' } }), /x|defaultvalue/i);
});

test('defaultChecked is a proxy for checked; unset boolean bindings are left out', async () => {
	const { resolveTemplate } = await import('../ComponentsLibrary/componentTemplate');
	const draw = (node: unknown, query?: Record<string, unknown>) =>
		renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: (query ? resolveTemplate(node, { query }) : node) as never }));
	const box = (props: Record<string, unknown>, query?: Record<string, unknown>, ui = false) =>
		draw({ tag: 'input', props: { type: 'checkbox', name: 'awd', ...props }, ...(ui ? { ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'awd' } } : {}) }, query);
	// No checked: defaultChecked ticks it, as in React.
	assert.match(box({ defaultChecked: true }), /checked=""/);
	assert.match(draw({ tag: 'input', props: { type: 'radio', name: 'size', value: 'm', defaultChecked: 'true' } }), /checked=""/);
	assert.doesNotMatch(box({ defaultChecked: false }), /checked/);
	// A binding to an unset page-state key leaves checked out, so the default applies.
	for (const ui of [false, true]) {
		assert.match(box({ checked: '{query.awd}', defaultChecked: true }, {}, ui), /checked=""/);
		assert.doesNotMatch(box({ checked: '{query.awd}' }, {}, ui), /checked/, 'an unset binding no longer reads as a present checked attribute');
		assert.doesNotMatch(box({ checked: '{query.awd}', defaultChecked: true }, { awd: false }, ui), /checked/, 'an unticked $ui checkbox stores false, which wins');
		assert.match(box({ checked: '{query.awd}', defaultChecked: false }, { awd: true }, ui), /checked=""/);
	}
	// Literal markup keeps HTML meaning: <input checked> imports as checked: "".
	assert.match(box({ checked: '' }), /checked=""/);
	// The same for other boolean attributes.
	assert.doesNotMatch(draw({ tag: 'button', props: { disabled: '{query.busy}' }, children: ['Go'] }, {}), /disabled/);
	assert.match(draw({ tag: 'button', props: { disabled: '{query.busy}' }, children: ['Go'] }, { busy: true }), /disabled=""/);
	// Only inputs take defaultChecked.
	assert.doesNotMatch(draw({ tag: 'select', props: { name: 's', defaultChecked: true } }), /checked/i);
});

test('React DOM prop names map 1:1; props that reach outside the template stay out', () => {
	const draw = (node: unknown) => renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: node as never }));
	const markup = draw({ tag: 'div', children: [
		{ tag: 'label', props: { htmlFor: 'q', className: 'field' }, children: ['Search'] },
		{ tag: 'input', props: { id: 'q', name: 'q', autoCorrect: 'off', autoComplete: 'off', spellCheck: false, inputMode: 'search', maxLength: 40, readOnly: true } },
		{ tag: 'input', props: { name: 'photo', type: 'file', accept: 'image/*', capture: 'environment' } },
		{ tag: 'textarea', props: { name: 'notes', autoCorrect: 'on', rows: 3 } },
		{ tag: 'select', props: { name: 's' }, children: [{ tag: 'option', props: { value: 'a', label: 'Alpha' } }] }
	] });
	for (const attribute of ['for="q"', 'class="field"', 'autoCorrect="off"', 'autoComplete="off"', 'spellCheck="false"', 'inputMode="search"', 'maxLength="40"', 'readOnly=""', 'capture="environment"', 'autoCorrect="on"', 'label="Alpha"'])
		assert.ok(markup.includes(attribute), `${attribute} renders`);
	// Refused on purpose: an author regex can wedge the tab (pattern); srcSet
	// skips media URL checks; form/list/popoverTarget reach outside the template.
	const refused = draw({ tag: 'div', children: [
		{ tag: 'input', props: { name: 'x', pattern: '(a+)+$', form: 'other', list: 'ids' } },
		{ tag: 'img', props: { src: 'https://example.com/a.png', srcSet: 'javascript:alert(1) 1x', alt: '' } },
		{ tag: 'button', props: { popoverTarget: 'menu' }, children: ['Open'] }
	] });
	assert.doesNotMatch(refused, /pattern=|form="other"|list="ids"|srcset|popovertarget/i);
});

test('autoFocus and autoPlay apply on a live page; the Builder keeps them, disabled, inert and draggable saved but off while editing', async () => {
	const { BuilderEditing } = await import('../Builder/NativeComponentControls');
	const node = { tag: 'div', children: [
		{ tag: 'input', props: { name: 'q', autoFocus: true } },
		{ tag: 'video', props: { src: '/demo.mp4', autoPlay: 'true', muted: true } },
		{ tag: 'div', props: { inert: true, draggable: true }, children: ['Box'] },
		{ tag: 'button', props: { type: 'button', disabled: true }, children: ['Off'] }
	] };
	const draw = (live: boolean, editing: boolean) => renderToStaticMarkup(React.createElement(BuilderEditing.Provider, { value: editing },
		React.createElement(NativeControlsEnabled.Provider, { value: live }, React.createElement(HtmlThingRenderer, { node: node as never }))));
	const has = (markup: string) => ['autofocus=""', 'autoPlay=""', 'inert=""', 'draggable="true"', 'disabled=""'].filter((attribute) => markup.includes(attribute));
	assert.deepEqual(has(draw(true, false)), ['autofocus=""', 'autoPlay=""', 'inert=""', 'draggable="true"', 'disabled=""'], 'live page: all apply');
	// Previews, cards and display-only embeds: no focus theft or playback.
	assert.deepEqual(has(draw(false, false)), ['inert=""', 'draggable="true"', 'disabled=""'], 'static render');
	assert.deepEqual(has(draw(true, true)), [], 'Builder edit mode');
	// Webpage blocks: the caller says whether the page is live.
	const block = (mode: 'live' | 'edit' | 'static' | undefined, editing = false) => renderToStaticMarkup(React.createElement(BuilderEditing.Provider, { value: editing },
		React.createElement(HtmlBlockElement, { tag: 'video', attributes: { src: '/demo.mp4', autoPlay: true, inert: true }, mode })));
	assert.deepEqual(has(block('live')), ['autoPlay=""', 'inert=""']);
	assert.deepEqual(has(block(undefined)), ['inert=""'], 'unknown surface: static');
	assert.deepEqual(has(block('edit')), []);
	assert.deepEqual(has(block('live', true)), [], 'inside the Builder canvas');
	// HTML import names map to the React props.
	const { authoredHtmlPropName, authoredHtmlPropValue } = await import('./htmlRenderPolicy');
	assert.deepEqual([authoredHtmlPropName('autofocus'), authoredHtmlPropName('autoplay'), authoredHtmlPropValue('autoFocus', '')], ['autoFocus', 'autoPlay', true]);
});

test('keyed ttEach rows are their own form scope in Chakra-style templates too', async () => {
	const { resolveTemplate } = await import('../ComponentsLibrary/componentTemplate');
	const { TEMPLATE_ROW_ATTRIBUTE } = await import('../Builder/componentFormFields');
	const items = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }];
	const template = (keyField: string | false) => ({
		chakra: 'Box',
		children: [{ ttEach: { arg: 'items', ...(keyField === false ? { key: false } : { keyField }), node: { chakra: 'Card', props: { 'data-tt-row': 'forged' }, children: [{ chakra: 'Button', ttAction: 'delete-preset', ttActionInputs: { pname: '{item.name}' }, children: ['Delete'] }] } } }]
	});
	const draw = (keyField: string | false) => renderToStaticMarkup(React.createElement(ChakraThingRenderer, { node: resolveTemplate(template(keyField), { items }) as never }));
	const keyed = draw('id');
	assert.equal(keyed.split(`${TEMPLATE_ROW_ATTRIBUTE}=""`).length - 1, 2, 'each keyed row element carries the row marker');
	assert.doesNotMatch(keyed, /forged/, 'a template can never set the marker itself');
	assert.match(keyed, /data-tt-action-inputs="\{&quot;pname&quot;:&quot;Beta&quot;\}"/);
	assert.doesNotMatch(draw(false), new RegExp(TEMPLATE_ROW_ATTRIBUTE), 'unkeyed rows are not form scopes');
	// The same marker on HTML rows, for parity.
	const html = renderToStaticMarkup(React.createElement(HtmlThingRenderer, { node: resolveTemplate({ tag: 'ul', children: [{ ttEach: { arg: 'items', node: { tag: 'li', props: { 'data-tt-row': 'forged' }, children: ['{item.name}'] } } }] }, { items }) as never }));
	assert.equal(html.split(`${TEMPLATE_ROW_ATTRIBUTE}=""`).length - 1, 2);
	assert.doesNotMatch(html, /forged/);
});
