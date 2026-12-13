import { createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { origin, requireOperation } from './deployment-profiles.mjs';

export const paths = [
  '/api/v1/auth/invites/expire', '/api/v1/lopu/recordings/run',
  '/api/v1/attachments/cleanup', '/api/v1/moderation/sweep',
  '/api/v1/peers/sync', '/api/v1/notifications/email/weekly-summary',
  '/api/v1/ai/models/sync', '/api/v1/backups/run', '/api/v1/devices/observations/cleanup'
];
// Production's due-work engine runs these jobs itself (api.automation-due-work
// 1.1.0, kind scheduled-jobs) at their saved hour, through the scheduler alarm.
// recordings-run stays: its route runs a full due-work sweep, the backstop for
// a stopped scheduler.
export const dueWorkJobPaths = paths.filter((path) => path !== '/api/v1/lopu/recordings/run');
export const dueWorkFeature = 'api.automation-due-work';
export const schedulerHealthPath = '/__scheduler/health';

const readJson = async (fetcher, url) => {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
  if (!response.ok) { await response.body?.cancel(); return null; }
  return response.json();
};

/**
 * True only when production advertises due work 1.1.0 or later and the
 * scheduler Worker reports itself configured. Anything unexpected keeps the
 * dispatcher calling every path: the jobs share one day claim, so a call the
 * engine already ran answers 204 and runs nothing.
 */
export async function dueWorkRunsScheduledJobs({ fetcher = fetch } = {}) {
  try {
    const manifest = await readJson(fetcher, origin + '/.well-known/thingtime-capabilities.json');
    const version = /^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(manifest?.features?.[dueWorkFeature]?.version || '');
    if (manifest?.origin !== origin || !version || Number(version[1]) < 1) return false;
    const health = await readJson(fetcher, origin + schedulerHealthPath);
    return health?.ok === true && health?.configured === true;
  } catch {
    return false;
  }
}

export async function pathsToDispatch(options) {
  return (await dueWorkRunsScheduledJobs(options)) ? paths.filter((path) => !dueWorkJobPaths.includes(path)) : paths;
}

async function main() {
  await requireOperation('api.admin-job-schedules', '/api/v1/admin/job-schedules', 'GET');
  const secret = process.env.THINGTIME_CI_ROUTER_SECRET;
  if (!secret) throw new Error('Missing scheduler identity');
  const planned = await pathsToDispatch();
  if (planned.length < paths.length) console.log('Production due work runs the daily jobs; dispatching', planned.length, 'of', paths.length);
  for (const path of planned) {
    const timestamp = new Date().toISOString();
    const message = ['thingtime-scheduled-job-v1', 'GET', origin, path, timestamp].join('\n');
    try {
      const response = await fetch(origin + path, {
        redirect: 'error', signal: AbortSignal.timeout(300000),
        headers: {
          'x-thingtime-schedule-time': timestamp,
          'x-thingtime-ci-signature': 'sha256=' + createHmac('sha256', secret).update(message).digest('hex')
        }
      });
      // Avoid emitting private job results in public Actions logs.
      await response.body?.cancel();
      if (!response.ok) throw new Error('HTTP ' + response.status);
      console.log(path, response.status);
    } catch (error) {
      console.error(path, error.message);
      process.exitCode = 1;
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
