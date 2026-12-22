import { QUIET_SELECT_PICKER_SUPPORTS } from '~/theme/quiet';
import { QUIET_FIELD_SIZES, QUIET_FIELD_SX } from './quiet';

// The size table owns the select's radius, so the field look is applied without one.
const { borderRadius: _fieldRadius, ...FIELD } = QUIET_FIELD_SX;

// All Chakra Select consumers share the runtime Thingtime design tokens.
// Keep the native select for keyboard, touch and assistive-technology behavior.
export const ChakraSelect = {
  defaultProps: {
    variant: 'outline'
  },
  baseStyle: {
    field: {
      minWidth: 0,
      _disabled: { opacity: 0.4, cursor: 'not-allowed' }
    },
    icon: { width: '14px', color: 'tt.text' }
  },
  // The same single field size as Input, whichever size a caller names: every
  // dropdown is 36px tall, so `xs` is only an alias.
  sizes: { xs: QUIET_FIELD_SIZES.md, ...QUIET_FIELD_SIZES },
  variants: {
    // Named "outline" because that is Chakra's default variant; it renders the
    // quiet field (a wash, no border) like Input and Textarea.
    outline: {
      field: {
        ...FIELD,
        // Chakra resets `appearance`, which would opt this select out of the shared open list
        // (QUIET_SELECT_PICKER_RULES). Opt back in; Chakra draws the chevron, so the generated one is hidden.
        [QUIET_SELECT_PICKER_SUPPORTS]: { appearance: 'base-select', alignItems: 'center', '&::picker-icon': { display: 'none' } },
        // The system list takes the option colours from here.
        '@supports not (appearance: base-select)': { '> option, > optgroup': { bg: 'tt.card', color: 'tt.ink' } },
        paddingInlineStart: '12px',
        paddingInlineEnd: '32px'
      }
    }
  }
};
