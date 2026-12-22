import {
  extendTheme,
  NumberDecrementStepper,
  NumberIncrementStepper,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  Switch
} from '@chakra-ui/react';

import { colors } from './colors';
import { space } from './space';
import { ChakraButton } from './Components/Button';
import { ChakraAlert, ChakraBadge, ChakraCheckbox, ChakraInput, ChakraMenu, ChakraPopover, ChakraRadio, ChakraTextarea, QUIET_SWITCH_SIZES } from './Components/quiet';
import { ChakraSelect } from './Components/Select';
import {
  QUIET_DETAILS_RULES,
  QUIET_SELECT_PICKER_RULES,
  QUIET_SELECT_PICKER_SUPPORTS,
  QUIET_SELECT_RULES,
  QUIET_SELECT_TOUCH_RULES,
  QUIET_TICK_RULES,
  type QuietStyleRule
} from '~/theme/quiet';
import { TRANSFER_MENU_Z } from '~/components/Things/transferLayers';

// Document-level quiet rules as a Chakra global-styles object.
const globalRules = (rules: QuietStyleRule[]) =>
  Object.fromEntries(
    rules.map((rule) => [
      rule.selector,
      Object.fromEntries(
        Object.entries(rule.declarations).map(([key, value]) => [key.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase()), value])
      )
    ])
  );

// Quiet surfaces, rule 4: no native disclosure triangle anywhere in the app.
const quietDetailsGlobal = globalRules(QUIET_DETAILS_RULES);

// One dropdown: every <select> gets the field look, and its open list where the browser can style it.
const quietSelectGlobal = {
  ...globalRules(QUIET_SELECT_RULES),
  [QUIET_SELECT_PICKER_SUPPORTS]: { ...globalRules(QUIET_SELECT_PICKER_RULES), '@media (pointer: coarse)': globalRules(QUIET_SELECT_TOUCH_RULES) }
};

export const theme = extendTheme({
  colors,
  semanticTokens: {
    colors: {
      // A border nobody coloured is a hairline in the runtime theme, not Chakra's fixed grey.
      'chakra-border-color': { _light: 'var(--tt-border-light, #f0f0f2)', _dark: 'var(--tt-border-light, #f0f0f2)' }
    }
  },
  // Design-language fonts resolve through the runtime theme CSS variables
  // (Space Grotesk / Hanken Grotesk / JetBrains Mono by default).
  fonts: {
    heading: "var(--tt-font-heading, 'Space Grotesk', system-ui, sans-serif)",
    body: "var(--tt-font-body, 'Hanken Grotesk', system-ui, sans-serif)",
    mono: "var(--tt-font-mono, 'JetBrains Mono', ui-monospace, Menlo, monospace)"
  },
  // edit Input defaultProps
  space,
  sizes: space,
  styles: {
    global: {
      ...quietDetailsGlobal,
      ...quietSelectGlobal,
      ...globalRules(QUIET_TICK_RULES),
      // make all elements padding and margin animate
      '*': {
        transition: 'padding 0.2s ease, margin 0.2s ease-out'
      },
      // make all elements have a transparent focus border
      'input:focus': {
        boxShadow: 'none !important',
        borderColor: 'transparent !important'
      },
      // make all elements have a transparent focus border
      'textarea:focus': {
        boxShadow: 'none !important',
        borderColor: 'transparent !important'
      },
      // make all elements have a transparent focus border
      'button:focus': {
        boxShadow: 'none !important',
        borderColor: 'transparent !important'
      },
      // make all elements have a transparent focus border
      'div:focus': {
        boxShadow: 'none !important',
        borderColor: 'transparent !important'
      },
      // make all elements have a transparent focus border
      'a:focus': {
        boxShadow: 'none !important',
        borderColor: 'transparent !important'
      },
      // make all elements have a transparent focus border
      'span:focus': {
        boxShadow: 'none !important',
        borderColor: 'transparent !important'
      }
    }
  },
  components: {
    Tooltip: {
      variants: {
        folderTree: { zIndex: TRANSFER_MENU_Z }
      }
    },
    Button: ChakraButton,
    Input: ChakraInput,
    Textarea: ChakraTextarea,
    Badge: ChakraBadge,
    Checkbox: ChakraCheckbox,
    Radio: ChakraRadio,
    Alert: ChakraAlert,
    Menu: ChakraMenu,
    Popover: ChakraPopover,
    Select: ChakraSelect,
    Switch: {
      sizes: QUIET_SWITCH_SIZES,
      baseStyle: {
        track: {
          background: 'grays.medium',
          _checked: {
            background: 'var(--tt-rainbow-3, #58ca70)'
          }
        }
      }
    },
    NumberInput: {
      baseStyle: {
        field: {
          width: 'auto'
          // border: "none",
        }
      }
    }
  }
});

Switch.defaultProps = {
  ...Switch.defaultProps,
  as: 'div'
};

NumberInput.defaultProps = {
  ...NumberInput.defaultProps,
  variant: 'unstyled'
};

NumberInputField.defaultProps = {
  ...NumberInputField.defaultProps,
  height: '100%',
  pr: 3,
  fontSize: 'inherit'
  // variant: "unstyled",
};

NumberInputStepper.defaultProps = {
  ...NumberInputStepper.defaultProps,
  border: 'none',
  color: 'grays.medium'
};

NumberIncrementStepper.defaultProps = {
  ...NumberIncrementStepper.defaultProps,
  border: 'none'
};
NumberDecrementStepper.defaultProps = {
  ...NumberDecrementStepper.defaultProps,
  border: 'none'
};
