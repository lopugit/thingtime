import { IncompatibleThingtimeCapabilityError } from '~/api/utils/capabilities/requireCapability.client';
import { requireOAuthSharingCapabilities } from '~/utils/relationalCollectionsCapabilities';
import { ssoReturnUrl } from '../Account/ssoNavigation';
import React from 'react';
import { rootIdentity } from '~/utils/rootIdentity';
import { Box, Button, Flex, Spinner } from '@chakra-ui/react';

import { Login } from '~/components/Login/Login';
import { Register } from '~/components/Login/Register';
import {
  appendDesktopAuthorizationResult,
  normalizeDesktopRedirectUri,
  normalizeDesktopState,
  normalizePkceChallenge
} from '~/api/utils/apps/desktopOAuthRedirect';

// The "Login with Thingtime" popup (route /authorize, opened by the embed SDK
// from a third-party site). Flow: validate clientId + origin against
// /api/v1/apps/public (the app must exist; the origin just has to be a valid
// web origin — origins are default-open so preview deploys work, see
// api/utils/apps/apps.ts) → log in (or register) if needed → consent, where the
// permissions selector shows the platform's REQUIRED scopes (locked), its
// OPTIONAL scopes (toggles), and — unless the platform opted out — a "share
// more" section where the user can volunteer extra profile fields and
// hand-pick specific things to share → POST /api/v1/oauth/authorize → hand
// the app-scoped token to the opener via postMessage (targetOrigin = the
// validated origin, never '*') → close. Installed apps use the same consent
// screen with redirect_uri + S256 PKCE: approval yields a one-time code at the
// loopback callback and the native host exchanges it for an app token.
//
// SANDBOX MODE (?sandbox=1, used by /sdk/demo.html): the full consent UI runs
// against a pretend app — no server validation, no real token, nothing
// shared. Logged-out visitors get a mock "@you" identity so the permissions
// UX is explorable without an account.

type EmbedApp = { clientId: string; name: string };
type EmbedUser = {
  id: string;
  username: string;
  displayName?: string | null;
  temporary?: boolean;
  avatarUrl?: string | null;
};
type ScopeDescriptor = {
  id: string;
  title: string;
  description: string;
  kind: 'namespace' | 'field' | 'capability' | 'picker';
  baseline?: boolean;
  // privacy-expanding leaves an ancestor grant never covers (server rule) —
  // e.g. 'app-data' does not imply 'app-data.shared'
  exact?: boolean;
};
type PickerThing = { id: string; label: string; detail: string };

const MAX_STATE_CHARS = 512;
// One page of choices; the selection has no product count ceiling.
const PICKER_PAGE_SIZE = 50;

const SCOPE_EMOJI: Record<string, string> = {
  profile: '🪪',
  'profile.username': '👤',
  'profile.displayName': '✨',
  'profile.avatar': '🖼️',
  'profile.bio': '📝',
  'profile.banner': '🎨',
  'profile.birthday': '🎂',
  email: '💌',
  'app-data': '📦',
  'app-data.shared': '🤝',
  things: '🗂️'
};

const SANDBOX_USER: EmbedUser = { id: 'sandbox', username: 'you', displayName: 'You', avatarUrl: null };

const SANDBOX_THINGS: PickerThing[] = [
  { id: 'sandbox-thing-1', label: 'Sunset over the bay 🌅', detail: 'post' },
  { id: 'sandbox-thing-2', label: 'Reading list', detail: 'post' },
  { id: 'sandbox-thing-3', label: 'Garden watering notes 🌱', detail: 'post' }
];

// Never rejects: transport failures resolve to { ok:false, network:true } so
// every consumer can show a real error + retry instead of stranding the popup
// on a spinner (the SDK's promise would otherwise hang to its 10-min timeout).
const fetchJson = async (url: string, init: RequestInit = {}) => {
  try {
    const response = await fetch(url, {
      credentials: 'include',
      ...init,
      headers: { Accept: 'application/json', ...(init.headers || {}) }
    });
    return await response.json().catch(() => ({ ok: false, error: 'Unexpected response' }));
  } catch {
    return { ok: false, network: true, error: 'Could not reach Thingtime — check your connection and try again.' };
  }
};

// Client-side mirror of the server's ancestor-covers rule. Exact scopes
// (catalog exact: true) are only covered by their literal path — pass the
// catalog's exact-id set wherever the distinction matters.
const coversPath = (scope: string, path: string, exactIds?: Set<string>) =>
  exactIds?.has(path) ? scope === path : scope === path || path.startsWith(`${scope}.`);
const anyCovers = (scopes: string[], path: string, exactIds?: Set<string>) =>
  scopes.some((s) => coversPath(s, path, exactIds));

const parseScopeList = (raw: string, catalog: ScopeDescriptor[]): string[] => {
  const known = new Set(catalog.map((s) => s.id));
  return raw
    .split(/[\s,+]+/)
    .filter(Boolean)
    .filter((id) => known.has(id))
    .filter((id, index, list) => list.indexOf(id) === index);
};

const cardSx = {
  flexDirection: 'column' as const,
  gap: 4,
  width: '420px',
  maxWidth: '100%',
  background: 'var(--tt-card, #ffffff)',
  border: '1px solid var(--tt-border, #ececef)',
  borderRadius: 'var(--tt-radius-xl, 20px)',
  boxShadow: 'var(--tt-shadow-panel, 0 24px 60px -28px rgba(20, 20, 40, 0.28))',
  padding: 8
};

const Kicker = ({ children }: { children: React.ReactNode }) => (
  <Box
    fontFamily="mono"
    fontSize="11px"
    fontWeight="600"
    letterSpacing="0.14em"
    textTransform="uppercase"
    color="var(--tt-muted, #9a9aa6)"
  >
    {children}
  </Box>
);

const SandboxChip = () => (
  <Box
    alignSelf="flex-start"
    fontFamily="mono"
    fontSize="10px"
    fontWeight="700"
    letterSpacing="0.12em"
    padding="2px 8px"
    borderRadius="full"
    background="var(--tt-surface-alt, #f5f5f7)"
    border="1px dashed var(--tt-border, #d8d8de)"
    color="var(--tt-muted, #9a9aa6)"
  >
    SANDBOX · NOTHING IS REALLY SHARED
  </Box>
);

type ScopeRowProps = {
  scope: ScopeDescriptor;
  checked: boolean;
  locked: boolean;
  onChange: (checked: boolean) => void;
};

const ScopeRow = ({ scope, checked, locked, onChange }: ScopeRowProps) => (
  <Flex
    as="label"
    gap={3}
    alignItems="flex-start"
    padding={2}
    borderRadius="var(--tt-radius-sm, 9px)"
    cursor={locked ? 'default' : 'pointer'}
    _hover={locked ? undefined : { background: 'var(--tt-surface-alt, #f5f5f7)' }}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={locked}
      onChange={(event) => onChange(event.target.checked)}
      style={{ marginTop: '3px', accentColor: 'var(--tt-text, #1c1c22)' }}
    />
    <Box fontSize="14px">
      <Box as="span" fontWeight="600">
        {SCOPE_EMOJI[scope.id] || '🔐'} {scope.title}
      </Box>
      {locked ? (
        <Box as="span" fontSize="12px" color="var(--tt-muted, #9a9aa6)">
          {' '}
          · {scope.baseline ? 'always shared' : 'required by this app'}
        </Box>
      ) : null}
      <Box fontSize="13px" color="var(--tt-muted, #9a9aa6)">
        {scope.description}
      </Box>
    </Box>
  </Flex>
);

export const AuthorizePage = () => {
  // A framed consent screen is always hostile: the SDK opens a POPUP (token
  // delivery needs window.opener), so the only reason this page sits in an
  // iframe is a UI-redress attempt. Production also frame-denies /authorize
  // via response headers (scripts/patch-vercel-output.mjs); this guard covers
  // dev servers and any host that loses that header config.
  const framed = typeof window !== 'undefined' && window.self !== window.top;

  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const clientId = (params.get('client_id') || params.get('clientId') || '').trim();
  const redirectUri = (params.get('redirect_uri') || '').trim();
  const codeChallenge = (params.get('code_challenge') || '').trim();
  const codeChallengeMethod = (params.get('code_challenge_method') || '').trim();
  const desktopFlow = !!(redirectUri || codeChallenge || codeChallengeMethod);
  const desktopRedirect = React.useMemo(() => normalizeDesktopRedirectUri(redirectUri), [redirectUri]);
  const desktopChallenge = React.useMemo(() => normalizePkceChallenge(codeChallenge, codeChallengeMethod), [codeChallenge, codeChallengeMethod]);
  const origin = desktopFlow ? desktopRedirect?.origin ?? '' : (params.get('origin') || '').trim();
  const state = (params.get('state') || '').slice(0, MAX_STATE_CHARS);
  const desktopState = desktopFlow ? normalizeDesktopState(state) : null;
  const scopeParam = (params.get('scope') || '').slice(0, 1024);
  const optionalScopeParam = (params.get('optional_scope') || '').slice(0, 1024);
  const extrasAllowed = params.get('extra') !== '0';
  const sandbox = params.get('sandbox') === '1';
  // Self mode (?self=1): the "app" is another Thingtime deployment (an
  // immutable *.vercel.app preview, a custom domain) asking for a FULL
  // session, not an app-scoped grant. No clientId, no scope consent — the
  // approve step mints an aud-bound single-use handoff code the opener
  // redeems at its own /api/v1/auth/sso-session. Origins stay default-open;
  // the per-code binding is the security.
  const selfMode = !sandbox && !desktopFlow && params.get('self') === '1';
  const selfRedirect = selfMode && params.get('redirect') === '1';
  // opt-in sandbox pooling (see /api/v1/oauth/sandbox): passed through to the
  // mint verbatim — the server validates
  const sandboxSpace = (params.get('sandbox_space') || '').slice(0, 64);
  const sandboxUsername = (params.get('sandbox_username') || '').slice(0, 32);

  const [catalog, setCatalog] = React.useState<ScopeDescriptor[]>([]);
  const [defaultScopes, setDefaultScopes] = React.useState<string[]>([]);
  const [app, setApp] = React.useState<EmbedApp | null>(null);
  const [verifiedOrigin, setVerifiedOrigin] = React.useState<string | null>(null);
  const [requiredScopes, setRequiredScopes] = React.useState<ScopeDescriptor[]>([]);
  const [optionalScopes, setOptionalScopes] = React.useState<ScopeDescriptor[]>([]);
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [showExtras, setShowExtras] = React.useState(false);
  const [invalidReason, setInvalidReason] = React.useState<string | null>(null);
  const [networkFailed, setNetworkFailed] = React.useState(false);
  const [user, setUser] = React.useState<EmbedUser | null>(null);
  const [checkedAuth, setCheckedAuth] = React.useState(false);
  const [mode, setMode] = React.useState<'login' | 'register'>('login');
  const [issuing, setIssuing] = React.useState(false);
  const [done, setDone] = React.useState<'approved' | 'cancelled' | null>(null);
  const [issueError, setIssueError] = React.useState<string | null>(null);
  const [pickerThings, setPickerThings] = React.useState<PickerThing[] | null>(null);
  const [pickerError, setPickerError] = React.useState<string | null>(null);
  const [pickerCursor, setPickerCursor] = React.useState<string | null>(null);
  const [pickerLoading, setPickerLoading] = React.useState(false);
  const [pickerRequest, setPickerRequest] = React.useState(0);
  const pickerCursorRef = React.useRef<string | null>(null);
  const [pickedThings, setPickedThings] = React.useState<Record<string, boolean>>({});
  const identity = React.useSyncExternalStore(rootIdentity.subscribe, rootIdentity.read, rootIdentity.read);
  const pickerIdentity = `${user?.id || (sandbox ? 'sandbox' : 'guest')}:${identity.generation}`;
  const [pickerOwner, setPickerOwner] = React.useState<string | null>(null);
  const pickerOwnerRef = React.useRef<string | null>(null);
  const visiblePickerThings = pickerOwner === pickerIdentity && !identity.pending ? pickerThings : null;

  // ---- boot: catalog (+ app validation in real mode, auth probe) -----------

  React.useEffect(() => {
    fetchJson('/api/v1/oauth/scopes').then((resp) => {
      if (resp?.ok && Array.isArray(resp.scopes)) {
        setCatalog(resp.scopes);
        setDefaultScopes(Array.isArray(resp.defaults) ? resp.defaults : []);
      } else {
        setNetworkFailed(!!resp?.network);
        setInvalidReason(resp?.error || 'Could not load the permission catalog.');
      }
    });

    if (sandbox) {
      // Sandbox NEVER resolves the real account. It runs entirely on the mock
      // SANDBOX_USER, so even though the origin here is unvalidated (it's a UI
      // demo, not a real grant), no real identity or data can ever be posted
      // to it. Calling /api/v1/auth/me here would leak the real logged-in
      // user's id + username to an arbitrary opener — the exact thing the
      // "nothing is really shared" promise forbids.
      setCheckedAuth(true);
      return;
    }

    if (selfMode) {
      // No app to validate — just a well-formed target origin. The auth probe
      // still runs so a signed-in visitor goes straight to the confirm card.
      try {
        const normalized = new URL(origin).origin;
        if (normalized !== origin || !/^https?:$/.test(new URL(origin).protocol) || (selfRedirect && !ssoReturnUrl(origin, state, { cancelled: true }))) throw new Error('origin must be a bare web origin');
        setVerifiedOrigin(normalized);
      } catch {
        setInvalidReason('This link is missing a valid target origin.');
        return;
      }
      fetchJson('/api/v1/auth/me').then((resp) => {
        if (resp?.user && !resp.user.temporary) setUser(resp.user);
        setCheckedAuth(true);
      });
      return;
    }

    if (desktopFlow && (!desktopRedirect || !desktopChallenge || !desktopState)) {
      setInvalidReason('This desktop login link is missing its registered callback, random state, or S256 PKCE challenge.');
      return;
    }

    if (!clientId || !origin) {
      setInvalidReason(
        desktopFlow
          ? 'This desktop login link is missing its app details (client_id and redirect_uri).'
          : 'This link is missing its app details (client_id and origin).'
      );
      return;
    }

    fetchJson(
      `/api/v1/apps/public?clientId=${encodeURIComponent(clientId)}` +
        (desktopFlow
          ? `&redirect_uri=${encodeURIComponent(desktopRedirect!.uri)}`
          : `&origin=${encodeURIComponent(origin)}`) +
        `&scope=${encodeURIComponent(scopeParam)}&optional_scope=${encodeURIComponent(optionalScopeParam)}`
    ).then((resp) => {
      if (resp?.ok && resp.app) {
        setApp(resp.app);
        setVerifiedOrigin(resp.origin);
        setRequiredScopes(Array.isArray(resp.requiredScopes) ? resp.requiredScopes : []);
        setOptionalScopes(Array.isArray(resp.optionalScopes) ? resp.optionalScopes : []);
      } else {
        setNetworkFailed(!!resp?.network);
        setInvalidReason(resp?.error || 'This app could not be verified.');
      }
    });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-verify the visible consent identity after cookie/account changes.
  // A prior account's choices cannot seed consent for a newly signed-in user.
  React.useEffect(() => {
    if (identity.pending) { setUser(null); setCheckedAuth(false); return; }
    let cancelled = false;
    const controller = new AbortController();
    const generation = identity.generation;
    fetchJson('/api/v1/auth/me', { signal: controller.signal }).then(resp => {
      if (cancelled || rootIdentity.read().generation !== generation || rootIdentity.read().pending) return;
      setUser(resp?.user && !resp.user.temporary ? resp.user : null);
      setCheckedAuth(true);
    });
    return () => { cancelled = true; controller.abort(); };
  }, [identity.generation, identity.pending]);

  // Sandbox mode builds its "app" + scope sets client-side from the catalog —
  // the pretend app is named after the demo's clientId text.
  React.useEffect(() => {
    if (!sandbox || !catalog.length) return;

    setApp({ clientId: clientId || 'sandbox', name: clientId && !clientId.startsWith('ttapp_') ? clientId : 'Your App' });
    try {
      setVerifiedOrigin(origin ? new URL(origin).origin : null);
    } catch {
      setVerifiedOrigin(null);
    }

    const exact = new Set(catalog.filter((s) => s.exact).map((s) => s.id));
    const baseline = catalog.filter((s) => s.baseline).map((s) => s.id);
    const requestedRequired = scopeParam ? parseScopeList(scopeParam, catalog) : [...defaultScopes];
    const requiredIds = [...baseline.filter((b) => !anyCovers(requestedRequired, b, exact)), ...requestedRequired];
    const optionalIds = parseScopeList(optionalScopeParam, catalog).filter((id) => !anyCovers(requiredIds, id, exact));

    const byId = new Map(catalog.map((s) => [s.id, s]));
    setRequiredScopes(requiredIds.map((id) => byId.get(id)).filter(Boolean) as ScopeDescriptor[]);
    setOptionalScopes(optionalIds.map((id) => byId.get(id)).filter(Boolean) as ScopeDescriptor[]);
  }, [sandbox, catalog, defaultScopes, clientId, origin, scopeParam, optionalScopeParam]);

  // Requested scopes start ticked (required ones are locked); extras start off.
  React.useEffect(() => {
    setSelected((prev) => {
      const next: Record<string, boolean> = { ...prev };
      for (const scope of requiredScopes) next[scope.id] = true;
      for (const scope of optionalScopes) if (next[scope.id] === undefined) next[scope.id] = true;
      return next;
    });
  }, [requiredScopes, optionalScopes]);

  const requiredIds = React.useMemo(() => requiredScopes.map((s) => s.id), [requiredScopes]);
  const optionalIds = React.useMemo(() => optionalScopes.map((s) => s.id), [optionalScopes]);
  const exactIds = React.useMemo(() => new Set(catalog.filter((s) => s.exact).map((s) => s.id)), [catalog]);

  // The grant the user is currently composing.
  const selection = React.useMemo(
    () => [
      ...requiredIds,
      ...Object.keys(selected).filter((id) => selected[id] && !requiredIds.includes(id))
    ],
    [requiredIds, selected]
  );

  // Show narrower alternatives when an optional parent permission is unticked.
  // A selected parent already includes its leaves; required parents remain locked.
  const extraScopes = React.useMemo(
    () =>
      catalog.filter(
        (scope) =>
          scope.kind !== 'namespace' &&
          !scope.baseline &&
          !anyCovers(requiredIds, scope.id, exactIds) &&
          !optionalIds.includes(scope.id) &&
          !anyCovers(selection.filter((id) => id !== scope.id), scope.id, exactIds)
      ),
    [catalog, requiredIds, optionalIds, exactIds, selection]
  );

  const thingsActive = React.useMemo(() => anyCovers(selection, 'things'), [selection]);
  const allThingsRead = anyCovers(selection, 'account.things.read', exactIds);
  const pickerActive = thingsActive && !allThingsRead;

  // ---- things picker -------------------------------------------------------

  React.useEffect(() => {
    if (!pickerActive || identity.pending) return;
    if (sandbox) { setPickerThings(SANDBOX_THINGS); setPickerOwner(pickerIdentity); return; }
    if (!user) return;
    let cancelled = false;
    const controller = new AbortController();
    const sameOwner = pickerOwnerRef.current === pickerIdentity;
    const cursor = sameOwner && pickerRequest ? pickerCursorRef.current : null;
    if (!sameOwner) { pickerCursorRef.current = null; setPickerCursor(null); setPickedThings({}); }
    pickerOwnerRef.current = pickerIdentity; setPickerOwner(pickerIdentity);
    setPickerLoading(true); setPickerError(null);
    if (!cursor) setPickerThings(previous => sameOwner ? previous : null);
    const url = `/api/v1/things/user?username=${encodeURIComponent(user.username)}&limit=${PICKER_PAGE_SIZE}` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
    requireOAuthSharingCapabilities(desktopFlow,controller.signal).then(() => fetchJson(url, { signal: controller.signal })).then(resp => {
      if (cancelled) return;
      if (!resp?.ok || !Array.isArray(resp.posts)) { setPickerError(resp?.error || 'Couldn’t load more choices.'); return; }
      const nextCursor = typeof resp.nextCursor === 'string' && resp.nextCursor ? resp.nextCursor : null;
      if (nextCursor && nextCursor === cursor) { setPickerError('The sharing choices did not advance. Retry this page.'); return; }
      const page: PickerThing[] = resp.posts.map((post: any) => ({
        id: String(post.id ?? post.shareId ?? ''),
        label: (typeof post.text === 'string' && post.text.trim().slice(0, 60)) ||
          (typeof post.crystal?.text === 'string' && post.crystal.text.trim().slice(0, 60)) ||
          (Array.isArray(post.tags) && post.tags.length ? `#${post.tags[0]}` : 'Untitled thing'),
        detail: Array.isArray(post.thingtime) ? post.thingtime.join(' + ') : post.type || 'thing'
      })).filter((thing: PickerThing) => thing.id);
      setPickerThings(previous => [...new Map([...(cursor ? previous || [] : []), ...page].map(thing => [thing.id, thing])).values()]);
      pickerCursorRef.current = nextCursor; setPickerCursor(nextCursor);
    }).catch(error => { if (!cancelled) setPickerError(error instanceof IncompatibleThingtimeCapabilityError ? 'This server needs an update before larger sharing selections can load.' : 'Could not verify this server’s sharing support. Check the connection and retry.'); }).finally(() => { if (!cancelled) setPickerLoading(false); });
    return () => { cancelled = true; controller.abort(); };
    // A request is an explicit next-page/retry action; it never loops through all data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickerActive, sandbox, user?.id, pickerRequest, pickerIdentity, identity.pending]);

  const pickedIds = React.useMemo(
    () => pickerOwner === pickerIdentity && !identity.pending ? Object.keys(pickedThings).filter((id) => pickedThings[id]) : [],
    [pickedThings, pickerOwner, pickerIdentity, identity.pending]
  );

  // ---- approve / cancel ----------------------------------------------------

  const postToOpener = (payload: Record<string, unknown>) => {
    // targetOrigin is the server-normalized origin — the token can only land
    // on the exact embedding page the flow started from, even if the opener
    // navigated elsewhere.
    if (typeof window !== 'undefined' && window.opener && verifiedOrigin) {
      window.opener.postMessage({ ...payload, state }, verifiedOrigin);
      return true;
    }
    return false;
  };

  const activeUser = user || (sandbox ? SANDBOX_USER : null);

  const approve = async () => {
    if (!app || issuing) return;
    setIssuing(true);
    setIssueError(null);

    if (sandbox) {
      // Mint a REAL sandbox token (POST /oauth/sandbox — anonymous, 1h,
      // synthetic user, TTL-reaped data) so the pretend session actually
      // works against /app-data* and /oauth/userinfo. If the mint fails the
      // demo still completes with the legacy inert token — the popup never
      // strands on a network hiccup. Either way the handoff mirrors the
      // server's scope gating: only fields the selection covers, never the
      // raw /auth/me object.
      const minted = await fetchJson('/api/v1/oauth/sandbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: app.clientId,
          origin: verifiedOrigin,
          scopes: selection,
          ...(sandboxSpace ? { space: sandboxSpace } : {}),
          ...(sandboxUsername ? { username: sandboxUsername } : {})
        })
      });
      const real = !!(minted?.ok && minted.token);
      postToOpener({
        type: 'thingtime:login',
        ok: true,
        sandbox: true,
        token: real ? minted.token : 'tt-sandbox-token',
        tokenType: 'Bearer',
        expiresAt: real ? minted.expiresAt : new Date(Date.now() + 1000 * 60 * 60).toISOString(),
        scopes: real && Array.isArray(minted.scopes) ? minted.scopes : selection,
        sharedThings: thingsActive ? pickedIds.length : 0,
        user: {
          id: real && minted.user?.id ? minted.user.id : activeUser.id,
          username: activeUser.username,
          ...(anyCovers(selection, 'profile.displayName') ? { displayName: activeUser.displayName ?? null } : {}),
          ...(anyCovers(selection, 'profile.avatar') ? { avatarUrl: activeUser.avatarUrl ?? null } : {})
        }
      });
      setDone('approved');
      setIssuing(false);
      setTimeout(() => window.close(), 700);
      return;
    }

    if (thingsActive) {
      try { await requireOAuthSharingCapabilities(desktopFlow); }
      catch (error) { setIssueError(error instanceof IncompatibleThingtimeCapabilityError ? 'This server needs an update before larger sharing selections can be approved.' : 'Could not verify this server’s sharing support. Check the connection and retry.'); setIssuing(false); return; }
    }

    if (desktopFlow) {
      if (!verifiedOrigin || !desktopRedirect || !desktopChallenge || !desktopState) {
        setIssueError('This window could not verify the app’s loopback callback. Close it and start the sign-in again.');
        setIssuing(false);
        return;
      }

      const resp = await fetchJson('/api/v1/oauth/desktop/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: app.clientId,
          redirectUri: desktopRedirect.uri,
          codeChallenge: desktopChallenge,
          codeChallengeMethod: 'S256',
          state: desktopState,
          scope: scopeParam,
          optionalScope: optionalScopeParam,
          extra: extrasAllowed ? '1' : '0',
          scopes: selection,
          sharedThings: thingsActive ? pickedIds : []
        })
      });

      if (resp?.ok && typeof resp.redirectTo === 'string') {
        window.location.assign(resp.redirectTo);
        return;
      }
      setIssueError(resp?.error || 'Could not authorize — please try again.');
      setIssuing(false);
      return;
    }

    // Don't mint a grant we can't deliver: if the opener is gone (popup opened
    // directly, or the embedding page closed), the token would be issued into
    // the void while the user sees a false "signed in".
    if (!verifiedOrigin || typeof window === 'undefined' || !window.opener) {
      setIssueError('This window lost its connection to the app that opened it. Close it and start the sign-in again from the app.');
      setIssuing(false);
      return;
    }

    const resp = await fetchJson('/api/v1/oauth/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: app.clientId,
        origin: verifiedOrigin,
        scope: scopeParam,
        optionalScope: optionalScopeParam,
        extra: extrasAllowed ? '1' : '0',
        scopes: selection,
        sharedThings: thingsActive ? pickedIds : []
      })
    });

    if (resp?.ok && resp.token) {
      const delivered = postToOpener({
        type: 'thingtime:login',
        ok: true,
        token: resp.token,
        tokenType: resp.tokenType,
        expiresAt: resp.expiresAt,
        scopes: resp.scopes,
        sharedThings: resp.sharedThings,
        user: resp.user
      });
      if (delivered) {
        setDone('approved');
        setTimeout(() => window.close(), 400);
      } else {
        // Opener vanished during the mint: the grant now exists (listed under
        // Connected apps) but the app never received it — say so instead of
        // showing a false "signed in".
        setIssueError(
          'The app window closed before the sign-in could be handed over. Close this window and start again from the app — no token was shared.'
        );
      }
    } else {
      setIssueError(resp?.error || 'Could not authorize — please try again.');
    }
    setIssuing(false);
  };

  // Self mode's approve: mint the handoff code and hand it to the opener —
  // the opener's own deployment turns it into a first-class session.
  const approveSelf = async () => {
    if (issuing) return;
    setIssuing(true);
    setIssueError(null);

    if (!verifiedOrigin || typeof window === 'undefined' || (!selfRedirect && !window.opener)) {
      setIssueError('This window lost its connection to the site that opened it. Close it and start the sign-in again.');
      setIssuing(false);
      return;
    }

    const resp = await fetchJson('/api/v1/auth/sso-handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: verifiedOrigin })
    });

    if (resp?.ok && resp.code) {
      if (selfRedirect) {
        const callback = ssoReturnUrl(verifiedOrigin, state, { code: resp.code });
        if (callback) { window.location.replace(callback); return; }
      }
      const delivered = postToOpener({ type: 'thingtime:sso', ok: true, code: resp.code });
      if (delivered) {
        setDone('approved');
        setTimeout(() => window.close(), 400);
      } else {
        setIssueError('The window that opened this sign-in closed before it could finish. Close this and try again.');
      }
    } else {
      setIssueError(resp?.error || 'Could not sign you in — please try again.');
    }
    setIssuing(false);
  };

  const cancel = () => {
    if (selfRedirect && verifiedOrigin) {
      const callback = ssoReturnUrl(verifiedOrigin, state, { cancelled: true });
      if (callback) { window.location.replace(callback); return; }
    }
    if (desktopFlow && desktopRedirect && desktopState) {
      window.location.assign(
        appendDesktopAuthorizationResult(desktopRedirect.uri, {
          error: 'access_denied',
          errorDescription: 'The user cancelled',
          state: desktopState
        })
      );
      return;
    }
    postToOpener(
      selfMode
        ? { type: 'thingtime:sso', ok: false, error: 'cancelled' }
        : { type: 'thingtime:login', ok: false, error: 'cancelled', ...(sandbox ? { sandbox: true } : {}) }
    );
    setDone('cancelled');
    setTimeout(() => window.close(), 400);
  };

  const originHost = React.useMemo(() => {
    try {
      return verifiedOrigin ? new URL(verifiedOrigin).host : null;
    } catch {
      return null;
    }
  }, [verifiedOrigin]);

  // ---- render ---------------------------------------------------------------

  let body: React.ReactNode;

  if (framed) {
    body = (
      <Flex sx={cardSx}>
        <Kicker>Thingtime · Login with Thingtime</Kicker>
        <Box as="h1" fontSize="20px" fontWeight="700">
          This page can’t be embedded
        </Box>
        <Box color="var(--tt-muted, #9a9aa6)" fontSize="14px">
          Login with Thingtime only runs in its own popup window. Head back to the app and start the
          sign-in again.
        </Box>
      </Flex>
    );
  } else if (invalidReason) {
    body = (
      <Flex sx={cardSx}>
        <Kicker>Thingtime · Login with Thingtime</Kicker>
        <Box as="h1" fontSize="20px" fontWeight="700">
          {networkFailed ? 'Connection hiccup' : 'This login link isn’t valid'}
        </Box>
        <Box color="var(--tt-muted, #9a9aa6)" fontSize="14px">
          {invalidReason}
        </Box>
        {networkFailed ? (
          <Button onClick={() => window.location.reload()} alignSelf="flex-start" size="sm">
            Try again
          </Button>
        ) : (
          <Box color="var(--tt-muted, #9a9aa6)" fontSize="13px">
            If you run this site, register an app under Thingtime apps and use its clientId — any origin
            (even a preview URL) can open the login from there. Or try the sandbox from /sdk/demo.html.
          </Box>
        )}
      </Flex>
    );
  } else if (done) {
    body = (
      <Flex sx={cardSx} alignItems="flex-start">
        <Kicker>Thingtime · Login with Thingtime</Kicker>
        {sandbox ? <SandboxChip /> : null}
        <Box as="h1" fontSize="20px" fontWeight="700">
          {done === 'approved' ? (sandbox ? 'Sandbox login complete 🧪' : 'You’re signed in ✨') : 'Cancelled'}
        </Box>
        <Box color="var(--tt-muted, #9a9aa6)" fontSize="14px">
          {done === 'approved'
            ? sandbox
              ? 'A pretend token was handed back — no data actually left your account. This window will close itself.'
              : `You can head back to ${app?.name || 'the site'} — this window will close itself.`
            : 'Nothing was shared. You can close this window.'}
        </Box>
      </Flex>
    );
  } else if ((!selfMode && !app) || (!sandbox && !checkedAuth)) {
    // True cold start (fresh popup): a minimal frame, no spinner flash.
    body = (
      <Flex sx={cardSx}>
        <Kicker>Thingtime · Login with Thingtime</Kicker>
        <Box color="var(--tt-muted, #9a9aa6)" fontSize="14px">
          {selfMode ? 'Checking your account…' : 'Checking this app…'}
        </Box>
      </Flex>
    );
  } else if (!activeUser) {
    body = (
      <Flex flexDirection="column" gap={3} width="420px" maxWidth="100%">
        <Flex sx={{ ...cardSx, width: '100%', padding: 5, gap: 1 }}>
          <Kicker>Login with Thingtime</Kicker>
          <Box fontSize="14px" color="var(--tt-muted, #9a9aa6)">
            <Box as="strong" color="var(--tt-text, #1c1c22)">
              {selfMode ? 'The Thingtime at' : app?.name}
            </Box>{' '}
            {selfMode ? `${originHost} wants to sign you in with your Thingtime account.` : `(${originHost}) wants to sign you in with your Thingtime account.`}
          </Box>
        </Flex>
        {mode === 'login' ? (
          <Login embedded onSuccess={(u: EmbedUser) => setUser(u)} onSwitchMode={() => setMode('register')} />
        ) : (
          <Register embedded onSuccess={(u: EmbedUser) => setUser(u)} onSwitchMode={() => setMode('login')} />
        )}
      </Flex>
    );
  } else if (selfMode) {
    // Another Thingtime deployment wants a FULL session — no scopes to pick,
    // just an explicit "continue as" confirmation.
    body = (
      <Flex sx={cardSx}>
        <Kicker>Thingtime · Sign in</Kicker>
        <Box as="h1" fontSize="20px" fontWeight="700" lineHeight="1.3">
          Continue to {originHost}?
        </Box>
        <Box fontSize="14px" color="var(--tt-muted, #9a9aa6)">
          This signs you into the Thingtime at{' '}
          <Box as="strong" color="var(--tt-text, #1c1c22)">
            {originHost}
          </Box>{' '}
          as{' '}
          <Box as="strong" color="var(--tt-text, #1c1c22)">
            @{activeUser.username}
          </Box>{' '}
          — your full account, same as signing in there directly. To use a different account, switch
          accounts on Thingtime first and start again.
        </Box>

        {issueError ? (
          <Box fontSize="13px" color="var(--tt-danger, #d3455b)">
            {issueError}
          </Box>
        ) : null}

        <Flex gap={2}>
          <Button
            onClick={approveSelf}
            isLoading={issuing}
            flex="1"
            background="var(--tt-text, #1c1c22)"
            color="var(--tt-card, #ffffff)"
            _hover={{ opacity: 0.9 }}
          >
            Continue as @{activeUser.username}
          </Button>
          <Button onClick={cancel} variant="ghost">
            Cancel
          </Button>
        </Flex>
      </Flex>
    );
  } else {
    body = (
      <Flex sx={cardSx}>
        <Kicker>Login with Thingtime</Kicker>
        {sandbox ? <SandboxChip /> : null}
        <Box as="h1" fontSize="20px" fontWeight="700" lineHeight="1.3">
          {app?.name}
        </Box>
        <Box fontSize="14px" color="var(--tt-muted, #9a9aa6)">
          {originHost || 'This site'} wants to sign you in as{' '}
          <Box as="strong" color="var(--tt-text, #1c1c22)">
            @{activeUser.username}
          </Box>
          .
        </Box>

        <Flex
          flexDirection="column"
          gap={1}
          paddingY={1}
          role="group"
          aria-labelledby="tt-authorize-scopes-label"
        >
          <Box
            id="tt-authorize-scopes-label"
            fontFamily="mono"
            fontSize="10px"
            fontWeight="600"
            letterSpacing="0.12em"
            textTransform="uppercase"
            color="var(--tt-muted, #9a9aa6)"
            paddingBottom={1}
          >
            It’s asking to
          </Box>
          {requiredScopes.map((scope) => (
            <ScopeRow key={scope.id} scope={scope} checked locked onChange={() => {}} />
          ))}
          {optionalScopes.map((scope) => (
            <ScopeRow
              key={scope.id}
              scope={scope}
              checked={!!selected[scope.id]}
              locked={false}
              onChange={(checked) => setSelected((prev) => ({ ...prev, [scope.id]: checked }))}
            />
          ))}
        </Flex>

        {extrasAllowed && extraScopes.length ? (
          <Flex flexDirection="column" gap={1}>
            <Button
              variant="ghost"
              size="sm"
              alignSelf="flex-start"
              paddingX={2}
              fontWeight="600"
              color="var(--tt-muted, #9a9aa6)"
              onClick={() => setShowExtras((open) => !open)}
              aria-expanded={showExtras}
            >
              {showExtras ? '▾' : '▸'} Share more from your Thingtime ✨
            </Button>
            {showExtras ? (
              <Flex flexDirection="column" gap={1} role="group" aria-label="Share more from your Thingtime">
                {extraScopes.map((scope) => (
                  <ScopeRow
                    key={scope.id}
                    scope={scope}
                    checked={!!selected[scope.id]}
                    locked={false}
                    onChange={(checked) => setSelected((prev) => ({ ...prev, [scope.id]: checked }))}
                  />
                ))}
              </Flex>
            ) : null}
          </Flex>
        ) : null}

        {allThingsRead ? (
          <Box padding={3} borderRadius="var(--tt-radius-md, 12px)" background="var(--tt-surface-alt, #f5f5f7)" fontSize="13px">
            All Things access includes your private Things, beyond the picker. Uncheck it and use “Share more” for individual permissions, or “Things you choose” for a limited selection.
          </Box>
        ) : null}
        {pickerActive ? (
          <Flex
            flexDirection="column"
            gap={1}
            padding={3}
            borderRadius="var(--tt-radius-md, 12px)"
            background="var(--tt-surface-alt, #f5f5f7)"
            role="group"
            aria-label="Pick things to share"
          >
            <Box fontSize="13px" fontWeight="600">
              🗂️ Pick the things to share ({pickedIds.length} selected)
            </Box>
            <Box fontSize="12px" color="var(--tt-muted, #9a9aa6)">
              Only the things you tick here are shared — read-only, just with this app.
            </Box>
            <Flex gap={2} alignItems="center" minHeight="24px" aria-busy={pickerLoading}>
              {pickerLoading ? <Spinner size="xs" label="Loading sharing choices" /> : null}
              {pickerError ? <><Box fontSize="12px" role="alert">{pickerError}</Box><Button size="xs" variant="ghost" onClick={() => setPickerRequest(value => value + 1)}>Retry</Button></> :
                pickerCursor && !pickerLoading ? <Button size="xs" variant="ghost" onClick={() => setPickerRequest(value => value + 1)}>Load more</Button> : null}
            </Flex>
            {visiblePickerThings?.length ? (
              <Flex flexDirection="column" maxHeight="160px" overflowY="auto">
                {visiblePickerThings.map((thing) => (
                  <Flex
                    key={thing.id}
                    as="label"
                    gap={2}
                    alignItems="center"
                    paddingY={1}
                    cursor="pointer"
                    fontSize="13px"
                  >
                    <input
                      type="checkbox"
                      checked={!!pickedThings[thing.id]}
                      onChange={(event) =>
                        setPickedThings((prev) => ({ ...prev, [thing.id]: event.target.checked }))
                      }
                      style={{ accentColor: 'var(--tt-text, #1c1c22)' }}
                    />
                    <Box as="span" noOfLines={1}>
                      {thing.label}
                    </Box>
                    <Box as="span" fontSize="11px" color="var(--tt-muted, #9a9aa6)" flexShrink={0}>
                      {thing.detail}
                    </Box>
                  </Flex>
                ))}
              </Flex>
            ) : !pickerLoading && !pickerError ? (
              <Box fontSize="13px" color="var(--tt-muted, #9a9aa6)" paddingY={1}>
                Nothing to share yet — your Thingtime is empty.
              </Box>
            ) : null}
          </Flex>
        ) : null}

        <Flex gap={2} alignItems="center" fontSize="13px" color="var(--tt-muted, #9a9aa6)">
          <Box>🔒</Box>
          <Box>Only the permissions approved above are granted. Your password and account security settings are never shared.</Box>
        </Flex>

        {issueError ? (
          <Box fontSize="13px" color="var(--tt-danger, #d3455b)">
            {issueError}
          </Box>
        ) : null}

        <Flex gap={2}>
          <Button
            onClick={approve}
            isLoading={issuing}
            flex="1"
            background="var(--tt-text, #1c1c22)"
            color="var(--tt-card, #ffffff)"
            _hover={{ opacity: 0.9 }}
          >
            Continue as @{activeUser.username}
          </Button>
          <Button onClick={cancel} variant="ghost">
            Cancel
          </Button>
        </Flex>
      </Flex>
    );
  }

  return (
    <Flex
      alignItems="center"
      justifyContent="center"
      width="100%"
      minHeight="100vh"
      sx={{
        '@supports (min-height: 100dvh)': {
          minHeight: '100dvh'
        }
      }}
      background="var(--tt-surface, #fafafb)"
      paddingX={4}
      paddingY={4}
    >
      {body}
    </Flex>
  );
};

export default AuthorizePage;
