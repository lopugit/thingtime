import type { AlgorithmWeights } from '../things/feedRanking';
import { parseFeedFilter, type FeedFilter } from './feedFilter';
import { PublicError } from '../errors/safeError';

export type AlgorithmTransferContent = {
  name: string;
  emoji: string;
  weights: AlgorithmWeights;
  filter?: FeedFilter;
  eventCount: number;
  lastTrainedAt: string | null;
};

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' &&
  !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** A portable interest profile is validated data, never training events to run.
 * Reject instead of truncating, so a successful import preserves every weight. */
export const parseAlgorithmTransfer = (value: unknown): AlgorithmTransferContent => {
  if (!record(value) || Object.keys(value).some(key => !['name', 'emoji', 'weights', 'filter', 'eventCount', 'lastTrainedAt'].includes(key))) {
    throw new PublicError('An algorithm transfer contains only name, emoji, weights, an optional filter and training statistics');
  }
  const { name, emoji, weights, eventCount, lastTrainedAt } = value;
  const filter = parseFeedFilter(value.filter);
  if (filter.ok === false) throw new PublicError(filter.error);
  if (typeof name !== 'string' || !name.trim() || name !== name.trim() ||
    typeof emoji !== 'string' || !emoji.trim() || emoji !== emoji.trim() || [...emoji].length > 3) {
    throw new PublicError('Invalid algorithm name or emoji');
  }
  if (!Number.isSafeInteger(eventCount) || (eventCount as number) < 0 ||
    (lastTrainedAt !== null && (typeof lastTrainedAt !== 'string' || !Number.isFinite(Date.parse(lastTrainedAt)) || new Date(lastTrainedAt).toISOString() !== lastTrainedAt))) {
    throw new PublicError('Invalid algorithm training statistics');
  }
  if (!record(weights) || Object.keys(weights).length !== 3) throw new PublicError('Invalid algorithm weights');
  const result: AlgorithmWeights = { types: {}, tags: {}, authors: {} };
  for (const bucket of ['types', 'tags', 'authors'] as const) {
    const values = weights[bucket];
    if (!record(values)) throw new PublicError('An algorithm weight bucket must be an object');
    for (const [key, weight] of Object.entries(values)) {
      if (!key || key.length > 512 || ['__proto__', 'prototype', 'constructor'].includes(key) || [...key].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
        typeof weight !== 'number' || !Number.isFinite(weight) || Math.abs(weight) > 50) {
        throw new PublicError('Invalid algorithm weight');
      }
      result[bucket][key] = weight;
    }
  }
  return { name, emoji, weights: result, ...(filter.filter ? { filter: filter.filter } : {}), eventCount: eventCount as number, lastTrainedAt: lastTrainedAt as string | null };
};
