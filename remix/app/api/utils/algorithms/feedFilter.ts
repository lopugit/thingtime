import { POST_TYPES } from '~/schemas/registry';
import { canonicalTag } from '../things/canonicalTag';

// Which posts a feed algorithm draws from. Ranking weights only order posts;
// this owner-written filter decides which ones are candidates at all. Within
// one field `include` means "any of these", every field must match, and
// `exclude` always removes. No filter (null) draws from every visible post.
// The clauses only ever narrow a query that already carries the viewer's own
// visibility fences, so a filter can never reveal a post.
export const FEED_FILTER_FIELDS = ['tags', 'authors', 'types', 'subspaces'] as const;
export type FeedFilterField = (typeof FEED_FILTER_FIELDS)[number];
export type FeedFilterRule = { include?: string[]; exclude?: string[] };
export type FeedFilter = Partial<Record<FeedFilterField, FeedFilterRule>>;

type Fail = { ok: false; status: number; error: string };
const fail = (error: string): Fail => ({ ok: false, status: 400, error });

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

// Refuse instead of dropping: a rule that silently vanished would widen the feed.
export const parseFeedFilter = (value: unknown): Fail | { ok: true; filter: FeedFilter | null } => {
  if (value === undefined || value === null) return { ok: true, filter: null };
  if (!isRecord(value)) return fail('filter must be an object, or null to clear it');
  const filter: FeedFilter = {};
  for (const [key, rawRule] of Object.entries(value)) {
    const field = FEED_FILTER_FIELDS.find((name) => name === key);
    if (!field) return fail(`filter accepts only ${FEED_FILTER_FIELDS.join(', ')}`);
    if (rawRule === undefined || rawRule === null) continue;
    if (!isRecord(rawRule)) return fail(`filter.${field} must be an object with include and/or exclude`);
    const rule: FeedFilterRule = {};
    for (const [side, rawList] of Object.entries(rawRule)) {
      if (side !== 'include' && side !== 'exclude') return fail(`filter.${field} accepts only include and exclude`);
      if (rawList === undefined || rawList === null) continue;
      if (!Array.isArray(rawList)) return fail(`filter.${field}.${side} must be a list`);
      const entries = new Set<string>();
      for (const raw of rawList) {
        const entry = typeof raw !== 'string' ? '' : field === 'tags' ? canonicalTag(raw) : raw.trim();
        if (!entry) return fail(`filter.${field}.${side} must contain only non-empty text`);
        if (field === 'types' && !(POST_TYPES as readonly string[]).includes(entry)) {
          return fail(`filter.types accepts only ${POST_TYPES.join(', ')}`);
        }
        entries.add(entry);
      }
      if (entries.size) rule[side] = [...entries];
    }
    const excluded = new Set(rule.exclude);
    if (rule.include?.some((entry) => excluded.has(entry))) return fail(`filter.${field} cannot both include and exclude the same value`);
    if (rule.include || rule.exclude) filter[field] = rule;
  }
  return { ok: true, filter: Object.keys(filter).length ? filter : null };
};

export const feedFilterClauses = (filter: FeedFilter | null | undefined): Record<string, any>[] => {
  const clauses: Record<string, any>[] = [];
  const { tags, authors, types, subspaces } = filter || {};
  for (const [path, rule] of [['tags', tags], ['ownerId', authors], ['crystal.subspaceId', subspaces]] as const) {
    if (rule?.include?.length) clauses.push({ [path]: { $in: rule.include } });
    if (rule?.exclude?.length) clauses.push({ [path]: { $nin: rule.exclude } });
  }
  // v2 posts keep their type in crystal, v1 posts at the root
  if (types?.include?.length) clauses.push({ $or: [{ 'crystal.type': { $in: types.include } }, { type: { $in: types.include } }] });
  if (types?.exclude?.length) clauses.push({ 'crystal.type': { $nin: types.exclude }, type: { $nin: types.exclude } });
  return clauses;
};
