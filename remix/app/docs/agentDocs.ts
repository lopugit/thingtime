import { builderGuideMarkdown, builderGuideSections, builderSectionMarkdown, type BuilderGuideSection } from './builderGuide';
import { TEMPLATE_SCHEMA_PATH, templateSchema } from './templateSchema';

// Documentation that people and agents can read with a plain HTTP GET: no
// sign-in, no JavaScript. Served by the page shell handler
// (server/routes/[...].ts) and routed ahead of the browser shell on Vercel
// (scripts/patch-vercel-output.mjs agentDocsRoute):
//
//   /llms.txt                    index (llmstxt.org format)
//   /llms-full.txt               the whole Builder guide in one file
//   /docs/builder.md             the Builder guide as Markdown
//   /docs/builder/<section>.md   one section
//   /docs/template-schema.json   template language + $ui operations (JSON Schema)
//
// The /docs/builder pages a browser renders are also served with their text
// already in the HTML to clients that do not run JavaScript.

export const AGENT_DOC_PATH = /^\/(?:llms\.txt|llms-full\.txt|docs\/builder(?:\/[a-z0-9-]+)?\.md|docs\/template-schema\.json)$/;

const sections = builderGuideSections as BuilderGuideSection[];

export const llmsText = (origin: string): string =>
	[
		'# Thingtime',
		'',
		'> Thingtime is a data-modeling and app platform: everything is a Thing (posts, schemas, Components, Webpages, Actions, files). People and agents build apps with the Builder — Webpage Things arrange blocks; Component Things describe UI as JSON templates (tt* wrappers, {path} tokens); Action Things read and write data through the Thingtime API.',
		'',
		'Everything below is plain text or Markdown, readable without signing in or running JavaScript.',
		'',
		'## Builder and templates',
		'',
		`- [Builder guide (all sections)](${origin}/docs/builder.md): the canonical reference for pages, components, forms, actions, lists, scrolling and state`,
		...sections.map((section) => `- [${section.title}](${origin}/docs/builder/${section.id}.md)`),
		`- [Template JSON Schema](${origin}${TEMPLATE_SCHEMA_PATH}): every template wrapper (including ttExpr, ttLet, ttTemplates, ttUse, ttSlot), ttEach option (keyField, maxArg, offsetArg, pageArg, before, after, virtualize), the list values, tt-effect and tt-style props, and every $ui operation with types and defaults`,
		`- [Whole guide in one file](${origin}/llms-full.txt)`,
		'',
		'## API',
		'',
		`- [API reference (Markdown, every endpoint)](${origin}/api/docs): methods, auth, request/response examples and curl for each endpoint`,
		`- Per-endpoint JSON docs: ${origin}/api/v1/<endpoint>-docs, e.g. ${origin}/api/v1/things-docs`,
		`- Link-only agents: every endpoint also answers GET ${origin}/api/v1/<endpoint>-get?payload=<URL-encoded JSON>. Ask a user for a token with ${origin}/api/v1/user-request-token-docs. Upload a file with ${origin}/api/v1/files/upload-get?payload={"token":"…","requestId":"<new id per file>","filename":"notes.md","text":"…"} (data for base64; part and parts for larger files): ${origin}/api/v1/files/upload-docs`,
		`- [Capability manifest](${origin}/.well-known/thingtime-capabilities.json): semantic feature versions to negotiate before using a feature`,
		`- [Human API docs](${origin}/docs/api)`,
		'',
		'## Common pitfalls & best practices for agents (summary)',
		'',
		'Read before authoring a Webpage, Component or Action; each item came from a real bug.',
		'',
		'- Selects: make the All/Any option first with value "", so a missing key, "" and Reset all show it; for a real default add defaultValue beside value: { "tag": "select", "props": { "value": "{query.sort}", "defaultValue": "best" } } (api.webpages-resolve 1.26.0; or value { ttExpr: ["coalesce", "{query.sort}", "best"] }). defaultValue works as in React: it starts a field with no value, and a select shows its option whenever no option matches value; on text fields an empty value stays empty. Without it a select whose value matches no option shows its first enabled option (1.25.0). Checkboxes and radios take defaultChecked: true, used when there is no checked; a binding such as "{query.awd}" to a missing key leaves checked (and disabled, hidden, …) out (1.27.0).',
		'- Form scope: a ttAction button sends its ttActionInputs plus every named field in its nearest fieldset, else the whole Component, and a same-named field wins. Put each independent form and each ttEach row in its own fieldset; identify rows by {item.id}. Since 1.25.0 a keyed row is also its own scope (HTML and, since 1.26.0, Chakra-style templates): row fields > the button\'s ttActionInputs > same-named fields elsewhere.',
		'- Guard destructive Actions: a required id input and a first step { op: "fail", when: { ttExpr: ["isEmpty", "$input.id"] }, message }; fail when nothing matches; show {last.result.message} and {last.error}.',
		'- Refresh: every Action run refreshes every automatically refreshing source on the page, in every Component; manual and live sources need $refresh, and copied page or $ui state never refreshes. Keep controls and the display of the same Thing in one Component with one source.',
		'- persist: put it on filter steps only, never on pg/lim (a remembered key stays in step with every later change). Apply presets by patching every filter key ("" for keys an older preset lacks) and resetting pg; the URL wins key by key and unmentioned remembered keys still apply; show "Showing {list.from}–{list.to} of {list.total}" and a Reset.',
		'- Lists: one keyed ttEach with keyField, max, maxArg "query.lim" and pageArg "query.pg"; a before pager with { op: "query", scope: "page", merge: true, params: { pg } }; an after pager with a $ui batch of that query and { op: "scroll", target: "<heading id>" }; text inputs in their own Component. data-tt-keep-scroll: "<name>" on a scrolling template node or element block puts its scroll position back when it is drawn again (webpages-resolve 1.49.0).',
		'- Builder edit mode: autoFocus, autoPlay, disabled, inert and draggable stay saved but are off while you edit in the Builder; check them in View or on the live page.',
		'- Effects: tt-effect on focus, blur and scroll (webpages-resolve 1.32.0) is automatic, so it skips gesture-only $ui steps (copy, download, toast, navigation). scroll threshold is a fraction of the range (0–1).',
		'- Sheets and drawers: ttSnap on an element fixed to one side of its parent lets a visitor drag it between named sizes (webpages-resolve 1.45.0). It follows the pointer, settles to the nearest stop (or one further after a quick flick), and runs once at rest when the stop changes. Keep a button that changes the same key (no keyboard control). Live pages only; inert in previews and while editing. Put ttReorder and data-tt-reveal on a child.',
		`- Full section with copy-paste examples: ${origin}/docs/builder/pitfalls.md`,
		'',
		'## Building fast pages (summary)',
		'',
		'- Read exact page-state keys ({query.key}); never read query whole.',
		'- Keep controls and each long list in separate Components; share values with $ui { op: "set", scope: "page", key }.',
		'- Filter, search, sort and count in the template (where / search / sort on ttEach, tt-collection, ttCount).',
		'- ttEach rows are keyed (keyField, default id) and memoised: unchanged cards are not redrawn when filters, sorting or other page state change.',
		'- Page with maxArg + pageArg/offsetArg and a before/after pager instead of copying a card into ttMap branches; maxArg "all" shows everything; virtualize: true mounts only rows near the screen.',
		'- <a href="#id"> scrolls in-page; $ui { op: "scroll", target } and data-tt-reveal scroll to elements; "data-tt-keep-scroll": "<name>" on a scrolling list puts its position back when its view is shown again; $ui batch runs several steps; item: "{itemKey}" gives each card its own state.',
		'- Select rows: a tick runs $ui { op: "toggle-member", scope: "page", key: "picked", value: "{item.id}" }; the same object plus range: true in data-tt-modifier-action-inputs on a row button adds Ctrl/Cmd and Shift clicks; Select all is { op: "set-members", scope: "page", key: "picked", values: <ids>, mode: "replace" | "add" | "remove" }. Read page.selection.picked.items and .count.',
		'- Every page-state change runs as a React transition, so taps and typing paint on the next frame.',
		`- More: ${origin}/docs/builder/fast-pages.md, ${origin}/docs/builder/fast-lists.md, ${origin}/docs/builder/scrolling.md, ${origin}/docs/builder/state-and-transitions.md`,
		'',
		'## React-style building blocks (summary)',
		'',
		'- Component arguments: crystal.args [{ name, label?, description?, default? }] names them; each page block sets its own args { name: value } (any Thing value: text, number, yes/no, an object or a list) and reads them as {name}, {person.name} or ttEach arg "person.langs". type is only an optional input hint. Element blocks take args too.',
		'- Child templates (deprecated: do not author new ttTemplates/ttUse/ttSlot; write parts as ordinary elements so each is editable in the Builder): ttTemplates { name: node } on the root element; ttUse "name" with props, slots and children; ttSlot (with bind for render slots) inside. A template sees only props and page context.',
		'- Derived values: ttExpr [fn, ...args] over the closed expression catalogue, memoised on what it reads; ttLet { bind, node }; ttIf.expr.',
		'- Effects: tt-effect { on: mount | change | interval | visible | hidden | focus | blur | scroll | key, run: $ui step(s) }. $ui only, never an Action; automatic triggers skip copy, download, toast and navigation.',
		'- Element refs: $ui focus, blur, scroll, media (play/pause/seek/mute), dialog (open/close) and download (text the page already has).',
		'- Remembered state: persist: "local" | "session" on a page-state $ui step (persistScope: "suite" shares it across an app suite); the address wins key by key, and remembered keys it does not mention still apply. With item: "{itemKey}" it remembers that card.',
		'- Styles: tt-style rules with maxWidth/minWidth, container queries, colorScheme, reducedMotion and scoped keyframes.',
		`- More: ${origin}/docs/builder/arguments.md, ${origin}/docs/builder/composition.md, ${origin}/docs/builder/expressions.md, ${origin}/docs/builder/effects.md, ${origin}/docs/builder/element-controls.md, ${origin}/docs/builder/persisted-state.md, ${origin}/docs/builder/post-designs.md, ${origin}/docs/builder/react-equivalents.md`,
		''
	].join('\n');

export const llmsFullText = (origin: string): string => [llmsText(origin), '', builderGuideMarkdown(origin)].join('\n');

export type AgentDoc = { body: string; type: string };

/** The document at an agent-docs path, or null. */
export const agentDoc = (pathname: string, origin: string): AgentDoc | null => {
	if (pathname === '/llms.txt') return { body: llmsText(origin), type: 'text/plain; charset=utf-8' };
	if (pathname === '/llms-full.txt') return { body: llmsFullText(origin), type: 'text/plain; charset=utf-8' };
	if (pathname === '/docs/builder.md') return { body: builderGuideMarkdown(origin), type: 'text/markdown; charset=utf-8' };
	if (pathname === TEMPLATE_SCHEMA_PATH) return { body: `${JSON.stringify(templateSchema(origin), null, 2)}\n`, type: 'application/schema+json; charset=utf-8' };
	const match = /^\/docs\/builder\/([a-z0-9-]+)\.md$/.exec(pathname);
	const section = match ? sections.find((entry) => entry.id === match[1]) : undefined;
	return section ? { body: builderSectionMarkdown(section, origin), type: 'text/markdown; charset=utf-8' } : null;
};

// ── Readable HTML for /docs/builder pages ───────────────────────────────────

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (character) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' })[character]!);

/**
 * The text of a /docs/builder page as plain HTML, for clients that do not run
 * JavaScript (agents, curl, crawlers). It sits inside #root, so the app
 * replaces it as soon as it starts. Null for other paths.
 */
export const readableDocsHtml = (pathname: string, origin: string): string | null => {
	const match = /^\/docs\/builder(?:\/([a-z0-9-]+))?\/?$/.exec(pathname);
	if (!match) return null;
	const chosen = match[1] ? sections.filter((section) => section.id === match[1]) : sections;
	if (match[1] && !chosen.length) return null;
	const markdownHref = match[1] ? `/docs/builder/${match[1]}.md` : '/docs/builder.md';
	const block = (section: BuilderGuideSection) =>
		[
			`<section id="${escapeHtml(section.id)}"><h2><a href="/docs/builder/${escapeHtml(section.id)}">${escapeHtml(section.title)}</a></h2>`,
			...section.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`),
			...(section.example === undefined ? [] : [`<pre><code>${escapeHtml(JSON.stringify(section.example, null, 2))}</code></pre>`]),
			...(section.examples || []).map((example) => `<h3>${escapeHtml(example.title)}</h3><pre><code>${escapeHtml(JSON.stringify(example.value, null, 2))}</code></pre>`),
			'</section>'
		].join('');
	return [
		'<main id="tt-readable-docs" style="max-width:860px;margin:0 auto;padding:24px 16px;font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere">',
		'<p><a href="/docs/builder">Builder / Components SDK</a></p>',
		`<h1>${match[1] ? escapeHtml(chosen[0].title) : 'Thingtime Builder guide'}</h1>`,
		`<p>Markdown: <a href="${markdownHref}">${escapeHtml(origin)}${markdownHref}</a> · Template JSON Schema: <a href="${TEMPLATE_SCHEMA_PATH}">${escapeHtml(origin)}${TEMPLATE_SCHEMA_PATH}</a> · Index: <a href="/llms.txt">${escapeHtml(origin)}/llms.txt</a></p>`,
		match[1] ? '' : `<nav aria-label="Builder documentation"><ul>${sections.map((section) => `<li><a href="/docs/builder/${escapeHtml(section.id)}">${escapeHtml(section.title)}</a></li>`).join('')}</ul></nav>`,
		...chosen.map(block),
		'</main>'
	].join('');
};

/**
 * Put readable text inside the shell's empty #root. The replacement is a
 * function so `$&`, `$'` or `$1` in the docs text stay literal: an escaped
 * `$'` becomes `$&#39;`, which a replacement string would expand.
 */
export const injectReadableDocs = (html: string, readable: string): string => {
	const marker = /<div id="root"><\/div>/;
	return marker.test(html) ? html.replace(marker, () => `<div id="root">${readable}</div>`) : html;
};
