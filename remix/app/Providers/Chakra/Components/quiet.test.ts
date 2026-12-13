import assert from 'node:assert/strict';
import test from 'node:test';

import { QUIET, QUIET_DETAILS_RULES, QUIET_STATES, quietDetailsCss } from '../../../theme/quiet';
import { ChakraButton } from './Button';
import { ChakraBadge, ChakraInput, ChakraTextarea, QUIET_FIELD_SX, QUIET_FOCUS_SX } from './quiet';
import { ChakraSelect } from './Select';

// The Chakra variants are the app-wide face of the QUIET recipes. These tests
// keep the two from drifting: same tokens, no borders, same focus indicator.

test('the Chakra focus indicator is the recipe focus outline', () => {
  const focus = QUIET_STATES.buttonQuiet?.['focus-visible'];
  assert.equal(QUIET_FOCUS_SX.outline, focus?.outline);
  assert.equal(QUIET_FOCUS_SX.outlineOffset, focus?.['outline-offset']);
  assert.deepEqual(ChakraButton.baseStyle._focusVisible, QUIET_FOCUS_SX);
});

test('button variants are the quiet weights, with no border', () => {
  const { solid, outline, ghost } = ChakraButton.variants;
  assert.equal(ChakraButton.baseStyle.borderRadius, QUIET.buttonQuiet['border-radius']);
  assert.equal(solid({ colorScheme: 'ttInk' }).bg, QUIET.buttonPrimary.background);
  assert.equal(solid({ colorScheme: 'ttInk' }).color, QUIET.buttonPrimary.color);
  assert.equal(solid({ colorScheme: 'red' }).bg, QUIET.buttonDanger.background);
  for (const scheme of ['ttInk', 'gray', 'red', 'purple']) {
    const quiet = outline({ colorScheme: scheme });
    assert.equal(quiet.border, '0px solid');
    assert.equal(quiet.bg, QUIET.buttonQuiet.background);
  }
  assert.equal(outline({ colorScheme: 'ttInk' }).color, QUIET.buttonQuiet.color);
  assert.equal(outline({ colorScheme: 'red' }).color, QUIET.buttonPlainDanger.color);
  assert.equal(ghost({ colorScheme: 'red' }).color, QUIET.buttonPlainDanger.color);
  assert.equal(ghost({ colorScheme: 'ttInk' })._hover.bg, QUIET_STATES.buttonPlain?.hover?.background);
});

test('input, textarea and select share the quiet field', () => {
  assert.equal(QUIET_FIELD_SX.bg, QUIET.field.background);
  assert.equal(QUIET_FIELD_SX.borderRadius, QUIET.field['border-radius']);
  assert.equal(QUIET_FIELD_SX.border, '0px solid');
  assert.equal(ChakraInput.variants.outline.field, QUIET_FIELD_SX);
  assert.equal(ChakraTextarea.variants.outline, QUIET_FIELD_SX);
  assert.equal(ChakraSelect.variants.outline.field.bg, QUIET.field.background);
  assert.equal(ChakraSelect.variants.outline.field.border, '0px solid');
});

test('badges are tinted pills without a ring', () => {
  assert.equal(ChakraBadge.baseStyle.borderRadius, QUIET.chip['border-radius']);
  assert.equal(ChakraBadge.variants.outline.boxShadow, 'none');
});

test('the document rules remove the native marker and draw one chevron', () => {
  const css = quietDetailsCss();
  assert.match(css, /list-style: none/);
  assert.match(css, /::-webkit-details-marker \{ display: none; \}/);
  assert.match(css, /summary:not\(:has\(svg\)\)::before/);
  assert.match(css, /\[open\] > summary:not\(:has\(svg\)\)::before \{ transform: rotate\(90deg\); \}/);
  assert.ok(QUIET_DETAILS_RULES.every((rule) => rule.selector.startsWith('details:not([data-native-disclosure])')));
});
