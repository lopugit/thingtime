// Shared pieces of the quiet-surface look for the Chakra component themes.
// The values mirror QUIET.field / QUIET.chip / QUIET_STATES in ~/theme/quiet;
// `quiet.test.ts` asserts the two stay in step.

import { QUIET_FIELD_HEIGHT, quietStatusText, quietStatusTint } from '~/theme/quiet';

const INK = 'var(--tt-ink, #16161a)';
const TEXT = 'var(--tt-text, #5a5a66)';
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
  borderRadius: 'var(--tt-radius-sm, 8px)',
  bg: WASH,
  color: INK,
  // Text on a wash is never the muted grey: a placeholder uses the body text colour, at regular weight.
  _placeholder: { color: TEXT, opacity: 1, fontWeight: 400 },
  _hover: { bg: WASH_HOVER },
  _focus: { borderColor: 'transparent', boxShadow: 'none' },
  _focusVisible: { ...QUIET_FOCUS_SX, bg: WASH, borderColor: 'transparent' },
  _invalid: { boxShadow: 'none', outline: `2px solid ${DANGER}`, outlineOffset: '2px' },
  _disabled: { opacity: 0.5, cursor: 'not-allowed' },
  _readOnly: { boxShadow: 'none' }
} as const;

// One field size: `sm` and `md` are the same 36px field with 14px text (QUIET_FIELD_HEIGHT),
// so a form never mixes field heights. `xs` stays for dense inline rows; `lg` is unused.
const FIELD_SIZE = {
  '--input-height': QUIET_FIELD_HEIGHT,
  '--input-font-size': '14px',
  '--input-padding': '12px',
  '--input-border-radius': 'var(--tt-radius-sm, 8px)'
} as const;
export const QUIET_FIELD_SIZES = { sm: { field: FIELD_SIZE, group: FIELD_SIZE }, md: { field: FIELD_SIZE, group: FIELD_SIZE } } as const;

export const ChakraInput = {
  sizes: QUIET_FIELD_SIZES,
  variants: {
    outline: {
      field: QUIET_FIELD_SX,
      addon: { border: '0px solid', borderColor: 'transparent', bg: WASH, color: INK }
    }
  }
};

export const ChakraTextarea = {
  sizes: { sm: FIELD_SIZE, md: FIELD_SIZE },
  variants: {
    outline: QUIET_FIELD_SX
  }
};

// A tick box or radio has no fill until chosen, so its edge must be visible (3:1) on a card.
const CONTROL_EDGE = { control: { borderColor: TEXT } };
// One tick-box and radio size: 16px with a 14px label, whichever of `sm` or `md` a caller names.
const TICK_LABEL = { label: { fontSize: '14px' } };
export const ChakraCheckbox = {
  baseStyle: CONTROL_EDGE,
  sizes: { sm: { control: { '--checkbox-size': 'sizes.4' }, icon: { fontSize: '2xs' }, ...TICK_LABEL }, md: TICK_LABEL }
};
export const ChakraRadio = { baseStyle: CONTROL_EDGE, sizes: { sm: { control: { width: '4', height: '4' }, ...TICK_LABEL }, md: TICK_LABEL } };
// One switch size.
export const QUIET_SWITCH_SIZES = { sm: { container: { '--switch-track-width': '1.875rem', '--switch-track-height': 'sizes.4' } } } as const;

// Menus and popovers are frames: the popover shadow carries their edge, so no border.
// Theme tokens for fill and text, so a menu is not a white sheet with light text in a dark theme.
const POPOVER_FRAME = { border: '0', boxShadow: 'var(--tt-shadow-popover)', bg: 'var(--tt-card, #ffffff)', color: 'var(--tt-ink, #16161a)' };
const MENU_ITEM_WASH = { bg: 'var(--tt-surface-hover, #f5f5f7)' };
export const ChakraMenu = { baseStyle: { list: POPOVER_FRAME, item: { bg: 'transparent', color: 'inherit', _hover: MENU_ITEM_WASH, _focus: MENU_ITEM_WASH } } };
export const ChakraPopover = { baseStyle: { content: POPOVER_FRAME } };

// Callouts: a status tint over the card with ink text, so a warning is not a pale sheet with light text in a dark theme.
const ALERT_TOKEN = { orange: '--tt-warning', yellow: '--tt-warning', red: '--tt-danger', green: '--tt-positive' } as const;
export const ChakraAlert = {
  variants: {
    subtle: ({ colorScheme }: { colorScheme?: string }) => {
      const token = ALERT_TOKEN[colorScheme as keyof typeof ALERT_TOKEN] || '--tt-link';
      return {
        container: { bg: quietStatusTint(token), color: INK },
        icon: { color: quietStatusText(token) },
        spinner: { color: quietStatusText(token) }
      };
    }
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
