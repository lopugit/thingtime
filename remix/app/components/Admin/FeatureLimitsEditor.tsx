import React from 'react';
import { Box, Flex, Input, Select, Text } from '@chakra-ui/react';

import {
  FEATURE_LIMIT_FIELDS,
  FEATURE_LIMIT_GROUPS,
  FEATURE_LIMIT_META,
  featureLimitLabel,
  type FeatureLimitField,
  type FeatureLimits
} from '~/api/utils/subscriptions/featureLimits';

// Builder, page, Action and API limits for one tier revision or one account.
// A field that is absent keeps the value underneath it (`inherited`), null is
// Unlimited, and a number is enforced. Sections start collapsed.
export type FeatureLimitDraft = Partial<Record<FeatureLimitField, string | null>>;

export const featureLimitDraft = (saved: Partial<Record<string, unknown>> | null | undefined): FeatureLimitDraft =>
  Object.fromEntries(
    FEATURE_LIMIT_FIELDS.flatMap((field) => {
      const value = saved?.[field];
      return value === undefined ? [] : [[field, value === null ? null : String(value)]];
    })
  );

export const readFeatureLimitDraft = (draft: FeatureLimitDraft): { values: Partial<FeatureLimits>; invalid: FeatureLimitField | null } => {
  const values: Partial<FeatureLimits> = {};
  for (const field of FEATURE_LIMIT_FIELDS) {
    const value = draft[field];
    if (value === undefined) continue;
    const amount = value === null ? null : Number(value);
    if (amount !== null && (!String(value).trim() || !Number.isSafeInteger(amount) || amount < 0)) return { values, invalid: field };
    values[field] = amount;
  }
  return { values, invalid: null };
};

export const FeatureLimitsEditor = ({
  value,
  inherited,
  inheritLabel,
  onChange
}: {
  value: FeatureLimitDraft;
  inherited: FeatureLimits;
  inheritLabel: string;
  onChange: (next: FeatureLimitDraft) => void;
}) => {
  const set = (field: FeatureLimitField, next: string | null | undefined) => {
    const draft = { ...value };
    if (next === undefined) delete draft[field];
    else draft[field] = next;
    onChange(draft);
  };
  return (
    <Box>
      <Text fontSize="sm" fontWeight={600}>
        Builder and API limits
      </Text>
      {FEATURE_LIMIT_GROUPS.map((group) => {
        const fields = FEATURE_LIMIT_FIELDS.filter((field) => FEATURE_LIMIT_META[field].group === group);
        const limited = fields.filter((field) => (value[field] === undefined ? inherited[field] : value[field]) !== null).length;
        return (
          <Box as="details" key={group} borderTopWidth="1px" borderColor="var(--tt-border-light, #f0f0f2)" py={2}>
            <Flex as="summary" justify="space-between" gap={3} cursor="pointer" fontSize="sm">
              <span>{group}</span>
              <Text as="span" color="var(--tt-muted, #9a9aa6)" fontSize="xs">
                {limited ? `${limited} limited` : 'All unlimited'}
              </Text>
            </Flex>
            <Flex direction="column" gap={2} pt={2}>
              {fields.map((field) => {
                const { label, unit } = FEATURE_LIMIT_META[field];
                const current = value[field];
                const mode = current === undefined ? 'inherit' : current === null ? 'unlimited' : 'custom';
                return (
                  <Flex key={field} align="center" gap={2} wrap="wrap">
                    <Text flex="1 1 180px" fontSize="xs" minW={0}>
                      {label}
                    </Text>
                    <Select
                      aria-label={`${label} limit mode`}
                      size="sm"
                      width="auto"
                      maxW="100%"
                      value={mode}
                      onChange={(event) => set(field, event.target.value === 'inherit' ? undefined : event.target.value === 'unlimited' ? null : '')}
                    >
                      <option value="inherit">
                        {inheritLabel} ({featureLimitLabel(field, inherited[field])})
                      </option>
                      <option value="unlimited">Unlimited</option>
                      <option value="custom">Limited</option>
                    </Select>
                    {mode === 'custom' ? (
                      <Flex align="center" gap={2}>
                        <Input
                          aria-label={`${label} in ${unit}`}
                          size="sm"
                          type="number"
                          min={0}
                          width="130px"
                          value={current ?? ''}
                          onChange={(event) => set(field, event.target.value)}
                        />
                        <Text color="var(--tt-muted, #9a9aa6)" fontSize="xs">
                          {unit}
                        </Text>
                      </Flex>
                    ) : null}
                  </Flex>
                );
              })}
            </Flex>
          </Box>
        );
      })}
    </Box>
  );
};
