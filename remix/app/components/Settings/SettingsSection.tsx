import React from 'react';
import { Box, Button, type ButtonProps, Flex, Switch, Text } from '@chakra-ui/react';
import { useLocation } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { RAINBOW } from '~/theme/rainbow';
import { quietStyle, quietSx } from '~/theme/quiet';
import { SETTINGS_PAGE_ITEMS } from './settingsPageItems';
import type { SettingRowModel, SettingsRowsSection } from './settingsRows';

// Native disclosures keep form state mounted while collapsed and provide
// keyboard/screen-reader support without putting controls inside the trigger.
export const SettingsSection = (props: {
  eyebrow: string;
  description?: string;
  summary?: React.ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: React.ReactNode;
}) => {
  const ref = React.useRef<HTMLDetailsElement>(null);
  const { hash } = useLocation();
  const toggleRef = React.useRef(props.onToggle);
  toggleRef.current = props.onToggle;
  React.useEffect(() => {
    const section = ref.current;
    if (!section || !hash) return;
    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    const selector = `[id="${CSS.escape(id)}"]`;
    const target = section.querySelector<HTMLElement>(selector) || section.closest<HTMLElement>(selector);
    if (target) {
      section.open = true;
      toggleRef.current?.(true);
      target.scrollIntoView({ block: 'start' });
    }
  }, [hash]);
  return (
    <Box
      as="details"
      ref={ref}
      open={props.open}
      onToggle={(event) => {
        if (event.target === event.currentTarget) props.onToggle?.((event.currentTarget as HTMLDetailsElement).open);
      }}
      data-settings-section
      width="100%"
      minW={0}
      whiteSpace="normal"
      // Quiet surfaces: a section is a disclosure row, not a card. Sections
      // that follow one another are separated by a single hairline.
      sx={{
        '& > summary::-webkit-details-marker': { display: 'none' },
        '&[open] > summary .settings-chevron': { transform: 'rotate(90deg)' },
        '& + &': { borderTop: '1px solid var(--tt-border-light, #f0f0f2)' }
      }}
    >
      <Box as="summary" sx={quietSx('disclosure', { 'align-items': 'flex-start', padding: '12px 0', 'padding-inline': '8px' })}>
        <Box flex="1" minW={0}>
          <Text as="span" display="block" fontSize="sm" fontWeight={600} color="var(--tt-ink, #16161a)" overflowWrap="anywhere">
            {props.eyebrow}
          </Text>
          {props.description && (
            <Text as="span" display="block" fontSize="xs" color="var(--tt-text, #5a5a66)" mt={1} lineHeight="1.6" overflowWrap="anywhere">
              {props.description}
            </Text>
          )}
          {props.summary != null && (
            <Text as="span" display="block" fontSize="xs" fontWeight={500} color="var(--tt-muted, #777783)" mt={2} overflowWrap="anywhere">
              {props.summary}
            </Text>
          )}
        </Box>
        <ChevronRight className="settings-chevron" aria-hidden="true" style={quietStyle('chevron', { 'margin-top': '2px' })} />
      </Box>
      <Flex direction="column" gap={3} minW={0} pt={1} pb={4}>
        {props.children}
      </Flex>
    </Box>
  );
};

export const SettingRow = (props: { label: React.ReactNode; hint?: string; children: React.ReactNode }) => (
  <Flex alignItems="center" gap={3} flexWrap="wrap" paddingY={2} whiteSpace="normal" minW={0}>
    <Box minWidth={0} flex="1 1 220px" overflowWrap="anywhere">
      <Text fontSize="sm" color="var(--tt-ink, #16161a)">
        {props.label}
      </Text>
      {props.hint && (
        <Text fontSize="xs" color="var(--tt-muted, #9a9aa6)">
          {props.hint}
        </Text>
      )}
    </Box>
    <Box marginLeft="auto" minWidth={0} maxWidth="100%" flex="0 1 auto">
      {props.children}
    </Box>
  </Flex>
);

/** A section's rows (settingsRows.ts): each a SettingRow with its switch or control, or a native part. */
export const SettingRows = ({ rows }: { rows: readonly SettingRowModel[] }) => (
  <>
    {rows.map((row) =>
      row.label === undefined ? (
        <React.Fragment key={row.id}>{row.node}</React.Fragment>
      ) : (
        <SettingRow key={row.id} label={row.label} hint={row.hint}>
          {row.switch ? (
            <Switch
              aria-label={row.switch.label || row.label}
              isDisabled={row.switch.disabled}
              isChecked={row.switch.checked}
              onChange={(event) => row.switch?.onChange(event.target.checked)}
            />
          ) : (
            row.control
          )}
        </SettingRow>
      )
    )}
  </>
);

/** A rows section drawn whole, with its title and description from settingsPageItems.ts. */
export const SettingRowsSection = ({ id, section }: { id: string; section: SettingsRowsSection }) => {
  const item = Object.values(SETTINGS_PAGE_ITEMS)
    .flat()
    .find((entry) => entry.id === id);
  if (!item || !('eyebrow' in item)) return null;
  return (
    <SettingsSection eyebrow={item.eyebrow} description={item.description} summary={item.summary ? section.summary : undefined}>
      <SettingRows rows={section.rows} />
    </SettingsSection>
  );
};

export const RainbowButton = (props: ButtonProps) => (
  <Button
    color="white"
    fontFamily="heading"
    fontWeight="600"
    background={RAINBOW}
    backgroundSize="calc(100px + 200%)"
    sx={{ animation: 'var(--tt-rainbow-anim, moving-rainbow 5s linear infinite)' }}
    _hover={{ opacity: 0.9 }}
    borderRadius="var(--tt-radius-md, 12px)"
    {...props}
  />
);
