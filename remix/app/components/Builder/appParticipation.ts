import { renderComponentDeclaration } from '../Thingtime/renderComponentDeclaration';

export function embeddedApp(thing: { thingtime?: readonly string[]; folderId?: unknown; crystal?: Record<string, any> }) {
  if (!thing.thingtime?.includes('folder') || thing.folderId != null || thing.crystal?.builderApp !== true ||
      thing.crystal.metadata?.interactive !== true || thing.crystal.metadata?.entryPointThingId || thing.crystal.metadata?.entryPageId) return null;
  const declaration = renderComponentDeclaration(thing.crystal);
  return declaration?.kind === 'embedded' ? declaration.component : null;
}

export type DailyMetric = { value: string; completed: string; dayKey?: string; panelKey?: string; lightKey?: string; max: number; timeZone: string };
export function dailyMetric(input: any): DailyMetric | null {
  if (!input || ![input.value, input.completed].every(key => typeof key === 'string' && /^[a-zA-Z_]\w{0,39}$/.test(key)) ||
      !Number.isSafeInteger(input.max) || input.max < 0 || typeof input.timeZone !== 'string') return null;
  try { new Intl.DateTimeFormat('en', { timeZone: input.timeZone }); } catch { return null; }
  for (const key of [input.dayKey, input.panelKey, input.lightKey]) {
    if (key !== undefined && (typeof key !== 'string' || !/^[a-zA-Z_]\w{0,39}$/.test(key))) return null;
  }
  return input;
}

export const validResult = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;

export const calendarDay = (zone: string) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'
});

export type Standing = { id: string; name: string; location: string; value: number; at: number };
export function standings(rows: any[], app: string, metric: DailyMetric, viewer: string | undefined, now: number) {
  const format = calendarDay(metric.timeZone);
  const today = format.format(now);
  const days = new Map<string, Map<string, Standing>>();
  const history: { id: string; value: number; at: number; day: string }[] = [];
  let best = 0;
  for (const row of rows) {
    const { crystal, author } = row;
    if (!author?.id || !row.thingtime?.includes('data') || crystal?.metricApp !== app ||
        !validResult(crystal.value, metric.max)) continue;
    const value = crystal.value;
    if (author.id === viewer && crystal.recordType === 'personal') {
      best = Math.max(best, value);
      const at = Date.parse(row.createdAt);
      if (Number.isFinite(at)) history.push({ id: row.id, value, at, day: format.format(at) });
    }
    if (crystal.recordType !== 'entry' || !row.acl?.includes('tt:all')) continue;
    const at = Date.parse(row.createdAt);
    if (!Number.isFinite(at)) continue;
    const date = format.format(at);
    if (date > today) continue;
    const leaders = days.get(date) ?? new Map<string, Standing>();
    days.set(date, leaders);
    const location = typeof crystal.publicLocation === 'string' && crystal.publicLocation.length <= 40
      ? crystal.publicLocation.trim() : '';
    const previous = leaders.get(author.id);
    if (!previous || previous.value < value || (previous.value === value && previous.at > at))
      leaders.set(author.id, { id: author.id, name: '@' + author.username, location: location || 'Unknown', value, at });
  }
  const boards = new Map<string, Standing[]>();
  for (const [date, leaders] of days) {
    boards.set(date, [...leaders.values()].sort((a,b) => b.value - a.value || a.at - b.at || a.id.localeCompare(b.id)));
  }
  return { best, today, history: history.sort((a, b) => b.at - a.at), rows: boards.get(today) ?? [], boards };
}

// Step between calendar labels in UTC so local 23/25-hour days remain consecutive.
export function publicBoard(results: ReturnType<typeof standings>, requested: unknown, first: string) {
  const { today, boards } = results;
  const current = typeof requested === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(requested) &&
    requested >= first && requested <= today && Number.isFinite(Date.parse(requested)) ? requested : today;
  const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
  const label = current === today ? 'Today' : current === shift(today, -1) ? 'Yesterday' : '';
  const date = new Date(current).toLocaleDateString('en-AU', {
    timeZone: 'UTC', day: 'numeric', month: 'short', year: label ? undefined : 'numeric'
  });
  return {
    publicResults: (boards.get(current) ?? []).slice(0, 10),
    boardDate: label ? label + ' · ' + date : date,
    previousDay: current > first ? shift(current, -1) : '',
    nextDay: current < today ? shift(current, 1) : ''
  };
}
