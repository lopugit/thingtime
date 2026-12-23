// import chakra button type
import type { ButtonProps } from '@chakra-ui/react';

import { QUIET_FOCUS_SX } from './quiet';

// The quiet button weights (docs/design/QUIET_SURFACES.md, rule 5) as Chakra
// variants, so every <Button> in the app follows them without a local style:
//   solid   -> primary  (ink fill; `colorScheme="red"` is the danger fill)
//   outline -> quiet    (wash, no border)
//   ghost   -> plain    (text only; `colorScheme="red"` is plain danger)
// Chakra merges these over its own variants, so other colour schemes keep
// their fills and only lose the outline.
const INK = 'var(--tt-ink, #16161a)';
const CARD = 'var(--tt-card, #ffffff)';
const WASH = 'var(--tt-surface-alt, #f5f5f7)';
const WASH_HOVER = 'var(--tt-surface-hover, #ececee)';
const DANGER = 'var(--tt-danger, #d6455a)';

type VariantProps = { colorScheme?: string };

const isNeutral = (scheme?: string) => !scheme || scheme === 'ttInk' || scheme === 'gray';
const isDanger = (scheme?: string) => scheme === 'red';
const labelColor = (scheme?: string) => (isNeutral(scheme) ? INK : isDanger(scheme) ? DANGER : `${scheme}.600`);

export const ChakraButton = {
  defaultProps: {
    // Solid ink buttons per the v1 product-UI mockup; resolves through the
    // runtime theme (--tt-ink / --tt-text) via colors.tsx ttInk tokens.
    colorScheme: 'ttInk',
    size: 'sm',
    variant: 'solid'
  } as ButtonProps,
  baseStyle: {
    borderRadius: 'var(--tt-radius-sm, 8px)',
    fontWeight: 600,
    _focusVisible: QUIET_FOCUS_SX
  },
  // One button size: `xs` is the same 32px button as `sm`, so a row never mixes button heights.
  sizes: { xs: { h: 8, minW: 8, fontSize: 'sm', px: 3 } },
  variants: {
    // Chakra's solid variant hardcodes white text; in dark themes --tt-ink is
    // near-white, so pair the ink background with the card color instead.
    solid: ({ colorScheme }: VariantProps) => {
      if (isNeutral(colorScheme)) {
        // Hover and pressed dim the fill instead of swapping it, so a caller's own bg (accent buttons) keeps its text contrast in dark themes.
        return { bg: INK, color: CARD, _hover: { opacity: 0.85, _disabled: { opacity: 0.4 } }, _active: { opacity: 0.75 } };
      }
      if (isDanger(colorScheme)) {
        return { bg: DANGER, color: '#ffffff', _hover: { bg: DANGER, opacity: 0.9, _disabled: { bg: DANGER } }, _active: { bg: DANGER } };
      }
      return { color: CARD };
    },
    outline: ({ colorScheme }: VariantProps) => ({
      border: '0px solid',
      bg: WASH,
      color: labelColor(colorScheme),
      _hover: { bg: WASH_HOVER, _disabled: { bg: WASH } },
      _active: { bg: WASH_HOVER }
    }),
    ghost: ({ colorScheme }: VariantProps) => ({
      ...(isDanger(colorScheme) ? { color: DANGER } : {}),
      _hover: { bg: WASH },
      _active: { bg: WASH_HOVER }
    })
  }
};
