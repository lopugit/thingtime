import assert from 'node:assert/strict';
import test from 'node:test';

import {
	DEFAULT_VIEW_REPORTING,
	VIEW_REPORTING_MODES,
	VIEW_REPORTING_OPTIONS,
	isViewReportingMode,
	normalizeViewReporting,
	viewReportingHidesIdentity,
	viewReportingOption
} from './viewReporting';

test('view reporting defaults to standard (private views off) and normalises unknown values', () => {
	assert.equal(DEFAULT_VIEW_REPORTING, 'standard');
	assert.equal(normalizeViewReporting(undefined), 'standard');
	assert.equal(normalizeViewReporting('ANONYMOUS'), 'standard');
	assert.equal(normalizeViewReporting(1), 'standard');
	for (const mode of VIEW_REPORTING_MODES) {
		assert.equal(isViewReportingMode(mode), true);
		assert.equal(normalizeViewReporting(mode), mode);
	}
	assert.equal(viewReportingHidesIdentity('standard'), false);
	assert.equal(viewReportingHidesIdentity('anonymous'), true);
	assert.equal(viewReportingHidesIdentity('none'), true);
});

test('every mode has exactly one dropdown option and the first one is the default', () => {
	assert.deepEqual(VIEW_REPORTING_OPTIONS.map((option) => option.value), [...VIEW_REPORTING_MODES]);
	assert.equal(VIEW_REPORTING_OPTIONS[0].value, DEFAULT_VIEW_REPORTING);
	assert.equal(viewReportingOption('none').value, 'none');
});
