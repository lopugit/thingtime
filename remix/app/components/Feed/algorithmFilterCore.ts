import type { FeedFilter, FeedFilterField, FeedFilterRule } from '~/api/utils/algorithms/feedFilter';

// Pure edits behind AlgorithmFilterFields.

export const filterFieldEntries = (filter: FeedFilter, field: FeedFilterField): string[] => [
  ...(filter[field]?.include || []),
  ...(filter[field]?.exclude || [])
];

export const hasFilterRules = (filter: FeedFilter): boolean =>
  (Object.keys(filter) as FeedFilterField[]).some((field) => filterFieldEntries(filter, field).length > 0);

// Show and Hide of one value cannot both hold: ticking one unticks the other.
export const toggleFilterEntry = (
  filter: FeedFilter,
  field: FeedFilterField,
  side: keyof FeedFilterRule,
  entry: string,
  on: boolean
): FeedFilter => {
  const without = (list: string[] = []) => list.filter((value) => value !== entry);
  const rule = { include: without(filter[field]?.include), exclude: without(filter[field]?.exclude) };
  if (on) rule[side].push(entry);
  return { ...filter, [field]: rule };
};

export const filterFieldSummary = (filter: FeedFilter, field: FeedFilterField, label: (entry: string) => string): string => {
  const { include = [], exclude = [] } = filter[field] || {};
  return (
    [include.length ? `Show ${include.map(label).join(', ')}` : '', exclude.length ? `Hide ${exclude.map(label).join(', ')}` : '']
      .filter(Boolean)
      .join(' · ') || 'Any'
  );
};
