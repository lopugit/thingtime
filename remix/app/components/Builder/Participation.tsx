import React from 'react';
import { Box, Button, Checkbox, Input, Flex, Spinner, Text } from '@chakra-ui/react';
import { activityInterval, clearActivityInterval } from '~/activity/activityManager';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { calendarDay, standings, validResult, type DailyMetric, publicBoard } from './appParticipation';

type Submission = { id: string; value: number; publish: boolean; location?: string; day: string };
type Props = {
  app: string; metric: DailyMetric; value: unknown; finished: boolean;
  open: boolean; light: boolean; close: () => void;
  gesture: React.MutableRefObject<boolean>;
  createdAt?: string; requested?: unknown;
  display: (board: Partial<ReturnType<typeof publicBoard>>) => void;
};

// These controls are outside authored markup. An effect cannot grant permission,
// pick a destination, supply an author, or make a public entry.
export function Participation({ app, metric, value, finished, gesture, display, createdAt, requested, open, light, close }: Props) {
  const api = useApi();
  const things = React.useRef(api.v1.things);
  things.current = api.v1.things;
  const actor = useCurrentUser()?.id;
  const plane = useDataPlane();
  const [results, setResults] = React.useState<ReturnType<typeof standings>>();
  const [page, setPage] = React.useState(0);
  const back = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (open && metric.panelKey) back.current?.focus({ preventScroll: true });
  }, [open, metric.panelKey]);
  const [location, setLocation] = React.useState('');
  const [automatic, setAutomatic] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [pending, setPending] = React.useState<Submission>();
  const [saving, setSaving] = React.useState(false);
  const [saved, setSaved] = React.useState<Submission>();
  const [published, setPublished] = React.useState<Submission>();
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
      if (next !== day) { setDay(next); }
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
      setResults(result);

    }
    load().catch(() => { if (!signal.aborted) setFailed(true); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [actor, app, plane, metric, revision, day, display]);

  React.useEffect(() => {
    if (!results || results.today !== day) {
      display({});
      return;
    }
    const start = Date.parse(createdAt ?? '');
    const first = Number.isFinite(start) ? calendarDay(metric.timeZone).format(start) : [...results.boards.keys(), day].sort()[0];
    display(metric.dayKey ? publicBoard(results, requested, first) : { publicResults: results.rows });
  }, [results, day, createdAt, requested, metric.dayKey, metric.timeZone, display]);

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
        ...(publish && request.location ? { publicLocation: request.location } : {}),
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
        if (publish) { setPublished(request); setLocation(''); }
        else { setSaved(request); setPage(0); }
      }
      refresh();
    } catch { setAutomatic(false); }
    finally { busy.current = false; setSaving(false); }
  }, [actor, app, plane, metric.timeZone]);

  React.useEffect(() => {
    if (!finished) {
      if (handled.current) { setLocation(''); round.current++; setSaved(undefined); setPublished(undefined); }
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
  if (!open) return null;
  const panel = !!metric.panelKey;
  const accent = light ? '#007861' : '#56ffcf';
  const surface = light ? '#e4e7fa' : '#242541';
  const ink = light ? '#18173e' : '#f4f5ff';
  const history = results?.history ?? [];
  const currentPage = Math.min(page, Math.max(0, Math.ceil(history.length / 6) - 1));
  const todayBest = results?.today === day ? results.rows.find(row => row.id === actor)?.value : undefined;
  const publishedValue = published?.day === day ? published.value : undefined;
  const entered = Math.max(todayBest ?? -1, publishedValue ?? -1);
  const time = new Intl.DateTimeFormat('en-AU', { timeZone: metric.timeZone, day: 'numeric', month: 'short', year: 'numeric', hour12: false, hour: '2-digit', minute: '2-digit' });
  const action = { size: 'sm', bg: surface, color: ink, _hover: { opacity: 0.85 }, _active: { opacity: 0.7 } };
  const publish = (score: number) => <Button {...action} isDisabled={!!pending}
    onClick={() => save({ id: crypto.randomUUID(), value: score, publish: true, location: location.trim(), day })}>Publish {score} publicly</Button>;
  return <Box maxW="460px" mx="auto" p={panel ? 4 : 2} fontSize="sm" borderRadius="23px"
    bg={panel ? light ? '#f0f3ff' : '#111229' : undefined} color={panel ? ink : undefined}
    onKeyDown={event => { if (panel && event.key === 'Escape') { event.stopPropagation(); close(); } }}>
    {panel && <>
      <Box h="3px" mb={4} borderRadius="full" bg="linear-gradient(90deg,#55ffd1,#49caff,#ac71ff,#ff4caa,#ffbc42,#97ff56)" />
      <Flex align="center" justify="space-between" mb={3}>
        <Text as="h2" fontSize="xl" fontWeight="900">My scores</Text>
        <Button ref={back} {...action} onClick={close}>Back to game</Button>
      </Flex>
    </>}
    <Flex align="center" gap={2} wrap="wrap" justify="space-between" mb={2}>
      {actor && <Text fontWeight="bold">Personal best <strong style={{color: panel ? accent : undefined}}>{results?.best ?? '…'}</strong></Text>}
      <Button {...action} onClick={refresh} isDisabled={loading}>{failed ? 'Retry standings' : 'Refresh standings'}</Button>
      {(loading || saving) && <Spinner size="xs" role="status" aria-label={saving ? 'Saving result' : 'Updating standings'} />}
    </Flex>
    {failed && <Text role="alert">Could not refresh results.</Text>}
    {!actor ? <Text>Sign in to save results and compete.</Text> : <>
      <Checkbox colorScheme="teal" isChecked={automatic} onChange={event => setAutomatic(event.target.checked)}>Auto-save future results privately this session</Checkbox>
      {metric.dayKey && saved && saved.day === day && entered < saved.value && <Box as="label" display="block" mt={3}>
        Public location (optional)
        <Input size="sm" mt={1} maxLength={40} placeholder="Unknown" value={location}
          isDisabled={!!pending} onChange={event => setLocation(event.target.value)} />
      </Box>}
      <Flex gap={2} wrap="wrap" align="center" my={3}>
        {pending && !saving && <><Text role="alert">Save unconfirmed</Text><Button {...action} onClick={() => save(pending)}>Retry {pending.publish ? 'public entry' : 'private save'} · {pending.value}</Button></>}
        {!pending && canSave && <Button {...action} bg="#56ffcf" color="#081827" onClick={() => save({ id: crypto.randomUUID(), value, publish: false, day: completedDay.current })}>Save {value} privately</Button>}
        {saved && <Text role="status">Saved privately · {saved.value}</Text>}
        {entered >= 0 && <Text>Today’s entry · {entered}</Text>}
        {saved && saved.day === day && entered < saved.value && publish(saved.value)}
      </Flex>
      <Text fontSize="xs">Publishing shares your username, score{metric.dayKey ? ' and any location you enter' : ''} publicly. Your history stays private.</Text>
      {panel && <Box mt={4}>
        <Text as="h3" fontSize="md" fontWeight="bold" mb={2}>Score history</Text>
        {!failed && !loading && results && !history.length && <Text>No saved results yet.</Text>}
        {history.slice(currentPage * 6, currentPage * 6 + 6).map(row =>
          <Flex key={row.id} gap={2} align="center" wrap="wrap" bg={surface} borderRadius="12px" mb={2} p={3}>
            <Text fontWeight="900" fontSize="lg" color={accent}>{row.value}</Text>
            <Text flex="1" minW="110px" fontSize="xs">{time.format(row.at)}</Text>
            {row.day === day && entered < row.value && saved?.value !== row.value && publish(row.value)}
          </Flex>)}
        {history.length > 6 && <Flex justify="space-between" gap={2}>
          <Button {...action} isDisabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Newer</Button>
          <Button {...action} isDisabled={(currentPage + 1) * 6 >= history.length} onClick={() => setPage(currentPage + 1)}>Older</Button>
        </Flex>}
      </Box>}
    </>}
  </Box>;
}
