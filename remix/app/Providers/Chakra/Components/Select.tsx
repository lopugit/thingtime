import { QUIET_FIELD_SX } from './quiet';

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
  sizes: {
    xs: { field: { borderRadius: 'var(--tt-radius-xs, 6px)' } },
    sm: { field: { borderRadius: 'var(--tt-radius-sm, 8px)' } },
    md: { field: { borderRadius: 'var(--tt-radius-sm, 8px)' } },
    lg: { field: { borderRadius: 'var(--tt-radius-sm, 8px)' } }
  },
  variants: {
    // Named "outline" because that is Chakra's default variant; it renders the
    // quiet field (a wash, no border) like Input and Textarea.
    outline: {
      field: {
        ...FIELD,
        '> option, > optgroup': { bg: 'tt.card', color: 'tt.ink' },
        paddingInlineStart: '12px',
        paddingInlineEnd: '32px'
      }
    }
  }
};
