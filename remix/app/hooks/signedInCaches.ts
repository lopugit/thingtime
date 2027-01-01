import { clearCiDashboardCache } from '~/components/Admin/CIControl/ciDashboardCache';
import { forgetCachedThreads } from '~/components/Feed/threadCache';
import { clearSignedInPageState } from '~/components/Builder/persistedPageState';
import { clearLocalCachePrefix, clearRebuildableCaches } from './localCache';

/** What logout deletes from this browser: what the account could read must not
 * outlive the session on a shared computer. Viewer-neutral caches (theme vars,
 * emoji recents), view choices and drafts stay. */
export const clearSignedInCaches = (): void => {
  // every copy of API data: posts, threads, Things, schemas, saved, history
  clearRebuildableCaches();
  forgetCachedThreads();
  void clearCiDashboardCache();
  // owner-tier activity counts, names of private Things, private memories,
  // passkeys, extra sign-in names and DNS records
  for (const prefix of ['tt-activity-', 'tt-quickswitch-', 'tt-onthisday-', 'tt-passkeys', 'tt-sign-in-aliases', 'tt-domains']) clearLocalCachePrefix(prefix);
  // older /thing/:id copies; the two kept keys are view choices
  clearLocalCachePrefix('tt-thing-', ['tt-thing-data-view', 'tt-thing-nested-indent']);
  // conversations, messages, model catalog and window state of Lopu
  clearLocalCachePrefix('tt-lopu-');
  // Persisted Builder page/suite state (`persist: 'local'|'session'`) keyed to
  // a signed-in viewer. Signed-out visitor state (keyed `anon`) stays by design.
  clearSignedInPageState();
};
