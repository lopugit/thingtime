import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_DOC_PATH, agentDoc, injectReadableDocs, llmsText, readableDocsHtml } from './agentDocs';
import { builderGuideSections, pitfallDeleteActionExample, postDesignExample, type BuilderGuideSection } from './builderGuide';
import { TEMPLATE_SCHEMA_PATH, TEMPLATE_SCHEMA_VERSION } from './templateSchema';
import { sanitizeActionCrystal, validateThingtimeCrystal } from '../schemas/registry';
import { EXAMPLE_POST_DESIGN_SCOPE, POST_PART_NAMES } from '../components/Feed/postDesign';
import { isPostDesign } from '../components/Feed/postDesignChoices';

const origin = 'https://thingtime.example';
const sections = builderGuideSections as BuilderGuideSection[];

test('the agent-docs path pattern accepts only the published documents', () => {
	for (const path of ['/llms.txt', '/llms-full.txt', '/docs/builder.md', '/docs/builder/fast-lists.md', TEMPLATE_SCHEMA_PATH]) {
		assert.ok(AGENT_DOC_PATH.test(path), path);
	}
	for (const path of ['/llms.txt/x', '/docs/builder/../secret.md', '/docs/builder/Fast-Lists.md', '/docs/builder/a/b.md', '/docs/builder', '/llms.md']) {
		assert.ok(!AGENT_DOC_PATH.test(path), path);
	}
});

test('every section linked from /llms.txt resolves to its Markdown', () => {
	const index = llmsText(origin);
	for (const section of sections) {
		const path = `/docs/builder/${section.id}.md`;
		assert.ok(index.includes(`${origin}${path}`), `llms.txt links ${path}`);
		const doc = agentDoc(path, origin);
		assert.ok(doc, path);
		assert.equal(doc.type, 'text/markdown; charset=utf-8');
		assert.ok(doc.body.includes(section.title), `${path} carries its title`);
	}
	assert.equal(agentDoc('/docs/builder/no-such-section.md', origin), null);
	assert.equal(agentDoc('/llms.txt', origin)?.type, 'text/plain; charset=utf-8');
});

test('the template schema is valid JSON', () => {
	const doc = agentDoc(TEMPLATE_SCHEMA_PATH, origin);
	assert.ok(doc);
	assert.equal(doc.type, 'application/schema+json; charset=utf-8');
	assert.doesNotThrow(() => JSON.parse(doc.body));
	const schema = JSON.parse(doc.body);
	for (const name of ['ttExpr', 'ttLet', 'ttTemplates', 'ttUse', 'ttSlot', 'ttEffectProps', 'ttStyleProps']) assert.ok(schema.$defs[name], `$defs.${name}`);
	const functions: string[] = schema.$defs.ttExpr.properties.ttExpr.prefixItems[0].enum;
	assert.ok(functions.includes('sum') && functions.includes('groupBy'));
	for (const random of ['random', 'randomInt', 'chance', 'randomPick']) assert.ok(functions.includes(random), `${random} is welcome in templates`);
	assert.ok(!functions.includes('thingmon.stats'), 'server-only packs stay out of templates');
	for (const op of ['blur', 'media', 'dialog', 'download']) assert.ok(schema.$defs.uiOperation.properties.op.enum.includes(op), op);
	assert.ok(llmsText(origin).includes(`${origin}/docs/builder/react-equivalents.md`));
});

test('readable docs HTML is escaped and limited to Builder docs pages', () => {
	assert.equal(readableDocsHtml('/docs/api', origin), null);
	assert.equal(readableDocsHtml('/docs/builder/no-such-section', origin), null);
	for (const path of ['/docs/builder', ...sections.map((section) => `/docs/builder/${section.id}`)]) {
		const html = readableDocsHtml(path, origin);
		assert.ok(html, path);
		assert.ok(!/<script|<style|<iframe|\son\w+=/i.test(html), `${path} has no executable markup`);
	}
});

test('injecting readable docs keeps replacement patterns literal', () => {
	const shell = '<body><div id="root"></div><script src="/app.js"></script></body>';
	const readable = '<p>cost $&amp; $&#39;s $1 $$ $` $<name></p>';
	assert.equal(injectReadableDocs(shell, readable), `<body><div id="root">${readable}</div><script src="/app.js"></script></body>`);
	assert.equal(injectReadableDocs('<body><div id="app"></div></body>', readable), '<body><div id="app"></div></body>');
});

test('the common-pitfalls section reaches every agent doc with working examples', () => {
	const index = sections.findIndex((section) => section.id === 'pitfalls');
	assert.ok(index >= 0 && index < sections.findIndex((section) => section.id === 'fast-pages'), 'pitfalls comes before the performance sections');
	const section = sections[index];
	for (const item of ['1. Selects', '2. Row buttons', '3. What refreshes', '4. Remembered filters', '5. Fast lists']) {
		assert.ok(section.paragraphs.some((paragraph) => paragraph.startsWith(item)), item);
	}
	const llms = llmsText(origin);
	assert.ok(llms.includes('## Common pitfalls & best practices for agents (summary)'));
	assert.ok(llms.indexOf('Common pitfalls') < llms.indexOf('## Building fast pages'), 'the summary sits above the fast-pages summary');
	assert.ok(llms.includes(`${origin}/docs/builder/pitfalls.md`));
	const markdown = agentDoc('/docs/builder/pitfalls.md', origin)?.body ?? '';
	const full = agentDoc('/llms-full.txt', origin)?.body ?? '';
	const guide = agentDoc('/docs/builder.md', origin)?.body ?? '';
	for (const doc of [markdown, full, guide]) {
		assert.ok(doc.includes('Common pitfalls & best practices for agents'));
		for (const example of section.examples ?? []) assert.ok(doc.includes(JSON.stringify(example.value, null, 2).split('\n')[1].trim()), example.title);
	}
	// The destructive Action example is a valid Action that refuses a missing id first.
	const sanitized = sanitizeActionCrystal(pitfallDeleteActionExample as unknown as Record<string, unknown>);
	assert.ok(sanitized.ok, JSON.stringify(sanitized));
	assert.deepEqual(pitfallDeleteActionExample.steps[0], { op: 'fail', when: { ttExpr: ['isEmpty', '$input.id'] }, message: 'Choose a preset to delete' });
	// The schema states the exact precedence and default rules.
	const schema = JSON.parse(agentDoc(TEMPLATE_SCHEMA_PATH, origin)?.body ?? '{}');
	assert.equal(schema.version, TEMPLATE_SCHEMA_VERSION);
	const element = schema.$defs.element.properties;
	assert.match(element.ttActionInputs.description, /keyed ttEach row the row is its own form/);
	assert.match(element.ttAction.description, /nearest fieldset/);
	assert.match(element.props.properties.value.description, /coalesce/);
	assert.match(element.props.properties.defaultValue.description, /as in React/);
	assert.match(element.props.properties.defaultValue.description, /"defaultValue": "best"/);
	assert.match(element.props.properties.defaultChecked.description, /leaves checked out/);
	assert.match(element.ttActionInputs.description, /Chakra-style rows/);
	assert.ok(llms.includes('"defaultValue": "best"'), 'the llms.txt summary shows the defaultValue example');
	for (const doc of [llms, markdown, full, guide]) assert.ok(doc.includes('defaultChecked'), 'the docs mention defaultChecked');
	assert.match(element.props.properties.autoFocus.description, /not while editing in the Builder/);
	assert.match(element.props.description, /not applied while editing in the Builder/);
	for (const doc of [llms, markdown, full, guide]) assert.ok(/autoFocus, autoPlay, disabled, inert and draggable stay saved/.test(doc), 'the docs say which props are off while editing');
	for (const doc of [markdown, full, guide]) assert.ok(doc.includes('"defaultValue": "best"'), 'the select example uses defaultValue');
	assert.match(schema.$defs.uiOperation.properties.persist.description, /never on pg\/lim/);
	assert.ok(schema.description.includes(`${origin}/docs/builder/pitfalls.md`));
});

test('the post-designs section documents every part and scope field with a valid example', () => {
	const markdown = agentDoc('/docs/builder/post-designs.md', origin)?.body ?? '';
	const parts = markdown.split('\n').find((line) => line.startsWith('Post parts')) ?? '';
	for (const part of POST_PART_NAMES) assert.match(parts, new RegExp(`\\b${part}\\b`), part);
	const paths = (value: object, prefix: string): string[] =>
		Object.entries(value).flatMap(([key, entry]) => (entry && typeof entry === 'object' && !Array.isArray(entry) ? paths(entry, `${prefix}.${key}`) : [`${prefix}.${key}`]));
	for (const path of paths(EXAMPLE_POST_DESIGN_SCOPE, 'post')) assert.ok(markdown.includes(path), path);
	const sanitized = validateThingtimeCrystal(['component'], postDesignExample);
	assert.ok(sanitized.ok, JSON.stringify(sanitized));
	assert.ok(isPostDesign({ render: postDesignExample.render }));
	assert.doesNotMatch(JSON.stringify(postDesignExample), /ttTemplates|ttUse|ttSlot/);
	assert.ok(llmsText(origin).includes(`${origin}/docs/builder/post-designs.md`));
});
