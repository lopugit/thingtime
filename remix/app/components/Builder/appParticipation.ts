import { renderComponentDeclaration } from '../Thingtime/renderComponentDeclaration';

export function embeddedApp(thing: { thingtime?: readonly string[]; folderId?: unknown; crystal?: Record<string, any> }) {
  if (!thing.thingtime?.includes('folder') || thing.folderId != null || thing.crystal?.builderApp !== true ||
      thing.crystal.metadata?.interactive !== true || thing.crystal.metadata?.entryPointThingId || thing.crystal.metadata?.entryPageId) return null;
  const declaration = renderComponentDeclaration(thing.crystal);
  return declaration?.kind === 'embedded' ? declaration.component : null;
}

export type DailyMetric = { value: string; completed: string; max: number; timeZone: string };
export function dailyMetric(input: any): DailyMetric | null {
  if (!input || ![input.value, input.completed].every(key => typeof key === 'string' && /^[a-zA-Z_]\w{0,39}$/.test(key)) ||
      !Number.isSafeInteger(input.max) || input.max < 0 || typeof input.timeZone !== 'string') return null;
  try { new Intl.DateTimeFormat('en', { timeZone: input.timeZone }); } catch { return null; }
  return input;
}

export const validResult = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;

export const calendarDay = (zone: string) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'
});

export type Standing = { id: string; name: string; value: number; at: number };
export function standings(rows: any[], app: string, metric: DailyMetric, viewer: string | undefined, now: number) {
  const format = calendarDay(metric.timeZone);
  const today = format.format(now);
  const leaders = new Map<string, Standing>();
  let best = 0;
  for (const row of rows) {
    const { crystal, author } = row;
    if (!author?.id || !row.thingtime?.includes('data') || crystal?.metricApp !== app ||
        !validResult(crystal.value, metric.max)) continue;
    const value = crystal.value;
    if (author.id === viewer && crystal.recordType === 'personal') best = Math.max(best, value);
    if (crystal.recordType !== 'entry' || !row.acl?.includes('tt:all')) continue;
    const at = Date.parse(row.createdAt);
    if (!Number.isFinite(at) || format.format(at) !== today) continue;
    const previous = leaders.get(author.id);
    if (!previous || previous.value < value || (previous.value === value && previous.at > at))
      leaders.set(author.id, { id: author.id, name: '@' + author.username, value, at });
  }
  return { best, today, rows: [...leaders.values()].sort((a,b) => b.value - a.value || a.at - b.at || a.id.localeCompare(b.id)) };
}
