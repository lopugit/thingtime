// Shared pieces of the quiet-surface look for the Chakra component themes.
// The values mirror QUIET.field / QUIET.chip / QUIET_STATES in ~/theme/quiet;
// `quietTheme.test.ts` asserts the two stay in step.

const INK = 'var(--tt-ink, #16161a)';
const MUTED = 'var(--tt-muted, #9a9aa6)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const DANGER = 'var(--tt-danger, #d6455a)';

/** The one focus indicator: a 2px accent outline, never a border or a glow. */
export const QUIET_FOCUS_SX = {
  outline: '2px solid var(--tt-accent, hotpink)',
  outlineOffset: '2px',
  boxShadow: 'none'
} as const;

/** Text input, textarea and select: a wash, not an outline. */
export const QUIET_FIELD_SX = {
  border: '0px solid',
  borderColor: 'transparent',
  borderRadius: 'var(--tt-radius-sm, 9px)',
  bg: WASH,
  color: INK,
  _placeholder: { color: MUTED },
  _hover: { bg: WASH_HOVER },
  _focus: { borderColor: 'transparent', boxShadow: 'none' },
  _focusVisible: { ...QUIET_FOCUS_SX, bg: WASH, borderColor: 'transparent' },
  _invalid: { boxShadow: 'none', outline: `2px solid ${DANGER}`, outlineOffset: '2px' },
  _disabled: { opacity: 0.5, cursor: 'not-allowed' },
  _readOnly: { boxShadow: 'none' }
} as const;

export const ChakraInput = {
  variants: {
    outline: {
      field: QUIET_FIELD_SX,
      addon: { border: '0px solid', borderColor: 'transparent', bg: WASH, color: INK }
    }
  }
};

export const ChakraTextarea = {
  variants: {
    outline: QUIET_FIELD_SX
  }
};

// Status and role labels: a tint, not a ring.
export const ChakraBadge = {
  baseStyle: {
    borderRadius: 'var(--tt-radius-pill, 999px)',
    px: 2
  },
  variants: {
    outline: { boxShadow: 'none', bg: WASH }
  }
};
