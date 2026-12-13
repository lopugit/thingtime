import assert from 'node:assert/strict';
import test from 'node:test';
import { AGENT_DOC_PATH, agentDoc, injectReadableDocs, llmsText, readableDocsHtml } from './agentDocs';
import { builderGuideSections, type BuilderGuideSection } from './builderGuide';
import { TEMPLATE_SCHEMA_PATH } from './templateSchema';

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
