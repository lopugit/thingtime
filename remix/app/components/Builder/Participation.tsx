import React from 'react';
import { Box, Button, Checkbox, Flex, Spinner, Text } from '@chakra-ui/react';
import { activityInterval, clearActivityInterval } from '~/activity/activityManager';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { calendarDay, standings, validResult, type DailyMetric, type Standing } from './appParticipation';

type Submission = { id: string; value: number; publish: boolean; day: string };
type Props = {
  app: string; metric: DailyMetric; value: unknown; finished: boolean;
  gesture: React.MutableRefObject<boolean>;
  display: (rows: Standing[]) => void;
};

// These controls are outside authored markup. An effect cannot grant permission,
// pick a destination, supply an author, or make a public entry.
export function Participation({ app, metric, value, finished, gesture, display }: Props) {
  const api = useApi();
  const things = React.useRef(api.v1.things);
  things.current = api.v1.things;
  const actor = useCurrentUser()?.id;
  const plane = useDataPlane();
  const [best, setBest] = React.useState<number>();
  const [automatic, setAutomatic] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [pending, setPending] = React.useState<Submission>();
  const [saving, setSaving] = React.useState(false);
  const [saved, setSaved] = React.useState<Submission>();
  const [published, setPublished] = React.useState(false);
  const [revision, refresh] = React.useReducer(n => n + 1, 0);
  const [day, setDay] = React.useState(() => calendarDay(metric.timeZone).format(Date.now()));
  const busy = React.useRef(false);
  const round = React.useRef(0);
  const completedDay = React.useRef(day);
  const handled = React.useRef(false);
  React.useEffect(() => {
    const clock = calendarDay(metric.timeZone);
    const check = () => {
      const next = clock.format(Date.now());
      if (next !== day) { display([]); setDay(next); }
    };
    const timer = activityInterval('timer:components/Builder/Participation', 'Calendar day', check, 15000, { local: true });
    window.addEventListener('focus', check);
    return () => { clearActivityInterval(timer); window.removeEventListener('focus', check); };
  }, [metric.timeZone, display, day]);

  React.useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const options = { expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: window.location.origin, signal };
    async function load() {
      setLoading(true);
      setFailed(false);
      const records = [];
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        const response = await things.current.search({
          thingtime: 'data', conditions: [{ field: 'metricApp', op: 'eq', value: app }],
          sort: 'newest', limit: 100, cursor
        }, options);
        if (signal.aborted) return;
        if (!response?.ok || !Array.isArray(response.things)) throw Error();
        records.push(...response.things);
        cursor = response.nextCursor;
        if (cursor && seen.has(cursor)) throw Error();
        if (cursor) seen.add(cursor);
      } while (cursor);
      const result = standings(records, app, metric, actor, Date.now());
      setBest(result.best);
      display(result.rows);
    }
    load().catch(() => { if (!signal.aborted) setFailed(true); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [actor, app, plane, metric, revision, day, display]);

  const save = React.useCallback(async (request: Submission) => {
    if (busy.current || !actor) return;
    const { id, value, publish } = request;
    if (publish && request.day !== calendarDay(metric.timeZone).format(Date.now())) {
      setDay(calendarDay(metric.timeZone).format(Date.now()));
      setPending(undefined);
      return;
    }
    const options = { expectedActor: actor, expectedDataPlane: plane, expectedApiOrigin: window.location.origin };
    busy.current = true;
    const current = round.current;
    setSaving(true);
    setPending(request);
    try {
      const crystal = { name: publish ? 'Daily entry' : 'Personal result', metricApp: app, value,
        recordType: publish ? 'entry' : 'personal',
        renderComponent: { render: { tag: 'div', children: ['{name} · {value}'] } } };
      const matches = (row: any) => row?.id === id && row.author?.id === actor && row.crystal?.metricApp === app &&
        row.crystal.value === value && row.crystal.recordType === crystal.recordType && row.acl?.includes(publish ? 'tt:all' : 'tt:user');
      try {
        const result = await things.current.create({ shareId: id, thingtime: ['data'], crystal, acl: [publish ? 'tt:all' : 'tt:user'] }, options);
        if (!matches(result?.thing)) throw Error();
      } catch {
        // The original write may already have committed. A retry retains its ID.
        if (!matches((await things.current.get({ id }, options))?.thing)) throw Error();
      }
      setPending(undefined);
      if (round.current === current) {
        if (publish) setPublished(true);
        else setSaved(request);
      }
      refresh();
    } catch { setAutomatic(false); }
    finally { busy.current = false; setSaving(false); }
  }, [actor, app, plane, metric.timeZone]);

  React.useEffect(() => {
    if (!finished) {
      if (handled.current) { round.current++; setSaved(undefined); setPublished(false); }
      handled.current = false;
      return;
    }
    if (handled.current || !validResult(value, metric.max)) return;
    handled.current = true;
    completedDay.current = calendarDay(metric.timeZone).format(Date.now());
    const eligible = gesture.current;
    gesture.current = false;
    if (automatic && eligible && !pending) void save({ id: crypto.randomUUID(), value, publish: false, day: completedDay.current });
  }, [finished, value, metric.max, metric.timeZone, gesture, automatic, pending, save]);
  const canSave = finished && validResult(value, metric.max) && saved === undefined;
  return <Box maxW="460px" mx="auto" py={2} fontSize="sm">
    <Flex align="center" gap={2} wrap="wrap">
      {actor && <Text fontWeight="bold">Personal best {best ?? '…'}</Text>}
      <Button size="xs" onClick={refresh} isDisabled={loading}>{failed ? 'Retry standings' : 'Refresh standings'}</Button>
      {(loading || saving) && <Spinner size="xs" role="status" aria-label={saving ? 'Saving result' : 'Updating standings'} />}
    </Flex>
    {failed && <Text role="alert">Could not refresh results.</Text>}
    {!actor ? <Text>Sign in to save results and compete.</Text> : <>
      <Checkbox isChecked={automatic} onChange={event => setAutomatic(event.target.checked)}>Auto-save future results privately this session</Checkbox>
      <Flex align="center" wrap="wrap" gap={2}>
        {pending && !saving && <><Text role="alert">Save unconfirmed</Text><Button size="sm" onClick={() => save(pending)}>Retry {pending.publish ? 'public entry' : 'private save'} · {pending.value}</Button></>}
        {!pending && canSave && <Button size="sm" onClick={() => save({ id: crypto.randomUUID(), value, publish: false, day: completedDay.current })}>Save {value} privately</Button>}
        {saved !== undefined && <Text role="status">Saved privately · {saved.value}</Text>}
        {published ? <Text>Entered</Text> : saved && saved.day === day && !pending &&
          <Button size="sm" onClick={() => save({ id: crypto.randomUUID(), value: saved.value, publish: true, day })}>Publish score and username</Button>}
      </Flex>
    </>}
  </Box>;
}
