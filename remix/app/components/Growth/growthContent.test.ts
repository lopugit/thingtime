import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { SUPPORT_INQUIRIES, supportMailto } from '../Support/supportContent.ts';
import {
	CONTRIBUTION_TERMS,
	emptyStarterRow,
	growthCopyHasInventedMoney,
	GROWTH_PATHS,
	readStarterDrafts,
	resumeStarterHref,
	sampleRows,
	sanitizeStarterRows,
	STARTER_FIELD_MAX,
	STARTER_ROW_MAX,
	STARTER_TEMPLATES,
	starterById,
	starterThingValue,
	TRACTION_PLACEHOLDERS,
	writeStarterDrafts
} from './growthContent.ts';

test('starter drafts keep only known fields and stay inside the browser-draft guard', () => {
	const notes = starterById('notes');
	assert.ok(notes);
	const long = 'n'.repeat(STARTER_FIELD_MAX + 50);
	const rows = sanitizeStarterRows(notes, [
		{ title: long, note: 'hi', extra: 'drop me' },
		{ title: 'second', note: 'ok' }
	]);
	assert.equal(rows[0].title.length, STARTER_FIELD_MAX);
	assert.deepEqual(Object.keys(rows[0]).sort(), ['note', 'title']);
	assert.equal('extra' in rows[0], false);

	const tooMany = sanitizeStarterRows(notes, Array.from({ length: STARTER_ROW_MAX + 5 }, (_, index) => ({ title: String(index), note: 'n' })));
	assert.equal(tooMany.length, STARTER_ROW_MAX);
	assert.deepEqual(Object.keys(emptyStarterRow(notes)).sort(), ['note', 'title']);
});

test('starter draft files round-trip and ignore hostile payloads', () => {
	const car = starterById('car-log');
	assert.ok(car);
	const raw = writeStarterDrafts({
		version: 1,
		lastId: 'car-log',
		drafts: { 'car-log': [{ date: 'today', service: 'Oil', odometer: '1', notes: 'ok', owner: 'nope' }] }
	});
	const file = readStarterDrafts(raw);
	assert.equal(file.lastId, 'car-log');
	assert.deepEqual(file.drafts['car-log']?.[0], { date: 'today', service: 'Oil', odometer: '1', notes: 'ok' });
	assert.equal(resumeStarterHref(raw), '/start?template=car-log');

	for (const junk of ['', 'nope', '[]', 'null', '{"drafts":[]}']) {
		assert.equal(readStarterDrafts(junk).lastId, null);
		assert.equal(resumeStarterHref(junk), null);
	}

	const thing = starterThingValue(car, sampleRows(car));
	assert.equal(thing.title, car.title);
	assert.equal(thing.entries.length, car.sample.length);
	assert.equal('owner' in thing.entries[0], false);
});

test('public growth copy does not invent money, totals or traction', () => {
	assert.equal(growthCopyHasInventedMoney(), false);
	assert.deepEqual(TRACTION_PLACEHOLDERS.map((item) => item.value), ['[fill in]', '[fill in]', '[fill in]', '[fill in]']);
	assert.match(CONTRIBUTION_TERMS, /do not purchase AI credits or paid services/u);
	assert.equal(new Set(STARTER_TEMPLATES.map((template) => template.id)).size, STARTER_TEMPLATES.length);
	for (const template of STARTER_TEMPLATES) {
		assert.equal(starterById(template.id)?.thingPath, template.thingPath);
		assert.ok(template.sample.length > 0);
	}
});

test('the partner enquiry fits the support form and the new pages are routed', async () => {
	const partner = SUPPORT_INQUIRIES.partner;
	assert.ok(partner.subject.length <= 100);
	assert.ok(partner.body.length <= 1200);
	assert.ok(supportMailto(partner.subject, partner.body).length < 2048);

	const routes = await readFile(new URL('../../routes.tsx', import.meta.url), 'utf8');
	const landing = await readFile(new URL('../Landing/landingSections.tsx', import.meta.url), 'utf8');
	const credit = await readFile(new URL('./PublicShareCredit.tsx', import.meta.url), 'utf8');
	const pricing = await readFile(new URL('./PricingPage.tsx', import.meta.url), 'utf8');
	const partners = await readFile(new URL('./PartnersPage.tsx', import.meta.url), 'utf8');

	for (const path of Object.values(GROWTH_PATHS)) {
		assert.match(routes, new RegExp(`path: '${path.slice(1)}'`));
	}
	assert.match(landing, /GROWTH_PATHS\.start/u);
	assert.match(credit, /data-testid="thingtime-credit"/u);
	assert.match(credit, /Create your own/u);
	assert.match(credit, /GROWTH_PATHS\.start/u);
	assert.match(pricing, /CONTRIBUTION_TERMS/u);
	assert.match(partners, /\[fill in\]/u);
	assert.doesNotMatch(pricing, /\$\d/u);
	assert.doesNotMatch(partners, /\$\d/u);
});
