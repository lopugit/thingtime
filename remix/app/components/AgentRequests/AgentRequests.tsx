import React from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useDataPlane } from '~/hooks/useDataPlane';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useLopu } from '~/components/Lopu/useLopu';
import { rememberAuthReturnTo } from '~/utils/authReturn';
import { SettingsDocumentHost } from '~/components/Settings/SettingsDocumentHost';
import { TransientBlockHost, type TransientBlockActions } from '~/components/Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '~/components/Builder/WebpageBlocksRenderer';
import { commanderSearchResults } from '~/components/Search/commanderSearch';
import type { SearchResponse } from '~/components/Search/searchTypes';
import type { PublicAgentRequest } from '~/api/utils/agents/tokenRequestCore';
import { ALL_PAT_SCOPES } from '~/api/utils/auth/patScopes';
import { agentRequestBlocks, migrateAgentRequestBlocks } from './agentRequestBlocks';
import {
  AGENT_EXPIRY_OPTIONS,
  agentRequestExampleUrl,
  agentRequestRow,
  agentRequestTitle,
  approvalPayload,
  draftAudienceRows,
  draftCapabilityNote,
  draftPicksThings,
  draftPresetRows,
  draftScopeRows,
  draftScopeSummary,
  draftShowsThings,
  draftThingsHeading,
  initialApprovalDraft,
  relativeTime,
  setDraftFence,
  toggleDraftAudience,
  toggleDraftScope,
  togglePreset,
  type AgentApprovalDraft
} from './agentRequestView';

type TokenOption = { id: string; name: string; status: string; scopes: string[]; expiresAt: string | null };
type ThingLabel = { id: string; title: string; icon: string };

const errorText = (failure: unknown, fallback: string) =>
  (failure && typeof failure === 'object' && typeof (failure as { error?: unknown }).error === 'string' ? (failure as { error: string }).error : '') ||
  (failure instanceof Error ? failure.message : '') || fallback;

/** /agent-requests — every open and recent agent ask, plus the approval popup
 * opened by ?request=<id> (the notification's link). Keyed by account, origin
 * and data plane so one identity's requests never paint for another. */
export function AgentRequests() {
  const user = useCurrentUser();
  const dataPlane = useDataPlane();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const signedIn = !!user?.id && !user.temporary;
  const scopeKey = `${origin}:${signedIn ? user?.id : 'anonymous'}:${dataPlane || 'unavailable'}`;
  return <AgentRequestsScope key={scopeKey} scopeKey={scopeKey} origin={origin} signedIn={signedIn} userId={signedIn ? user?.id ?? null : null} username={signedIn ? user?.username ?? null : null} />;
}

function AgentRequestsScope({ scopeKey, origin, signedIn, userId, username }: { scopeKey: string; origin: string; signedIn: boolean; userId: string | null; username: string | null }) {
  const api = useApi();
  const apiRef = React.useRef(api);
  apiRef.current = api;
  const lopu = useLopu();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const linkedId = params.get('request');
  const cacheKey = userId ? `tt-agent-requests:${origin}:${userId}` : '';

  // Optimistic first paint from the last-known list for this exact identity.
  const [requests, setRequests] = React.useState<PublicAgentRequest[] | null>(() => (cacheKey ? readLocalCache<PublicAgentRequest[]>(cacheKey) : null));
  const [loading, setLoading] = React.useState(signedIn);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [now, setNow] = React.useState(() => Date.now());
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [dialogId, setDialogId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<AgentApprovalDraft>(() => initialApprovalDraft(null));
  const [dialogError, setDialogError] = React.useState('');
  const [tokens, setTokens] = React.useState<TokenOption[] | null>(null);
  const [tokensLoading, setTokensLoading] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<ThingLabel[]>([]);
  const [searchMessage, setSearchMessage] = React.useState('');
  const [labels, setLabels] = React.useState<Record<string, ThingLabel>>({});
  const loadSeq = React.useRef(0);
  const searchSeq = React.useRef(0);
  const linkedHandled = React.useRef<string | null>(null);

  const save = React.useCallback((next: PublicAgentRequest[]) => {
    setRequests(next);
    if (cacheKey) writeLocalCache(cacheKey, next);
  }, [cacheKey]);

  const load = React.useCallback(async () => {
    if (!signedIn) return;
    const current = ++loadSeq.current;
    setLoading(true);
    setError('');
    try {
      const response = await apiRef.current.v1.tokens.requests.list();
      if (current !== loadSeq.current) return;
      if (!Array.isArray(response?.requests)) throw new Error('Agent requests could not be loaded.');
      save(response.requests);
    } catch (failure) {
      if (current === loadSeq.current) setError(errorText(failure, 'Agent requests could not be loaded.'));
    } finally {
      if (current === loadSeq.current) setLoading(false);
    }
  }, [signedIn, save]);

  React.useEffect(() => {
    const sequence = loadSeq;
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', refresh);
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    // Retire any in-flight load so it cannot paint into a newer identity.
    return () => { sequence.current++; document.removeEventListener('visibilitychange', refresh); window.clearInterval(tick); };
  }, [load]);

  const dialogRequest = React.useMemo(() => requests?.find(request => request.id === dialogId) ?? null, [requests, dialogId]);

  const openDialog = React.useCallback((request: PublicAgentRequest) => {
    setDraft(initialApprovalDraft(request));
    setDialogError('');
    setQuery('');
    setResults([]);
    setSearchMessage('');
    setDialogId(request.id);
  }, []);

  // The notification links to ?request=<id>: open that ask once it is known.
  React.useEffect(() => {
    if (!linkedId || !requests || linkedHandled.current === linkedId) return;
    const request = requests.find(entry => entry.id === linkedId);
    if (!request) {
      if (!loading) {
        linkedHandled.current = linkedId;
        setNotice('That request expired or was already removed. Agents can ask again.');
      }
      return;
    }
    linkedHandled.current = linkedId;
    if (request.status === 'pending') openDialog(request);
    else setNotice(`This request was already ${request.status === 'denied' ? 'denied' : 'approved'}.`);
  }, [linkedId, requests, loading, openDialog]);

  const closeDialog = React.useCallback(() => {
    if (busyRef.current) return;
    searchSeq.current++;
    setDialogId(null);
    setDialogError('');
    if (params.has('request')) {
      const next = new URLSearchParams(params);
      next.delete('request');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  // Existing tokens load lazily, only when the owner chooses that option.
  React.useEffect(() => {
    if (!dialogId || !draft.useExisting || tokens) return;
    let cancelled = false;
    setTokensLoading(true);
    apiRef.current.v1.tokens.list()
      .then((response: any) => { if (!cancelled) setTokens(Array.isArray(response?.tokens) ? response.tokens.filter((token: TokenOption) => token.status === 'active') : []); })
      .catch(() => { if (!cancelled) { setTokens([]); setDialogError('Your tokens could not be loaded. Pick a rule instead, or try again.'); } })
      .finally(() => { if (!cancelled) setTokensLoading(false); });
    return () => { cancelled = true; };
  }, [dialogId, draft.useExisting, tokens]);

  // Search only the owner's own things (others' things cannot be granted).
  React.useEffect(() => {
    const current = ++searchSeq.current;
    if (!dialogId || !query.trim()) { setResults([]); setSearchMessage(''); return; }
    setSearchMessage('Searching your things…');
    const timer = window.setTimeout(async () => {
      try {
        const response = await apiRef.current.v1.things.search({ q: query.trim(), limit: 12 }) as SearchResponse;
        if (current !== searchSeq.current) return;
        if (!response?.ok) throw new Error('search unavailable');
        const mine = (response.things || []).filter(thing => !thing.author || thing.author.username === username);
        const next = commanderSearchResults({ query, things: mine, posts: response.posts, thingLimit: mine.length })
          .filter(result => result.resultType === 'thing')
          .map(result => ({ id: result.id, title: result.title, icon: result.icon }));
        setResults(next);
        setSearchMessage(next.length ? 'Choose things to add.' : 'None of your things match. Try another search.');
      } catch {
        if (current === searchSeq.current) { setResults([]); setSearchMessage('Things could not be searched. Change the search to try again.'); }
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [dialogId, query, username]);

  const decide = async (body: Record<string, unknown>, signal: AbortSignal) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    setDialogError('');
    setError('');
    try {
      const response = await apiRef.current.v1.tokens.requests.decide(body);
      if (signal.aborted) return null;
      const decided = response?.request as PublicAgentRequest | undefined;
      if (decided?.id) save((requests || []).map(request => (request.id === decided.id ? decided : request)));
      return decided ?? null;
    } catch (failure) {
      const message = errorText(failure, 'Your decision could not be saved. Please try again.');
      if (dialogId) setDialogError(message); else setError(message);
      // A competing device may have answered: reconcile with the server.
      void load();
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const finishDialog = () => {
    busyRef.current = false;
    setDialogId(null);
    if (params.has('request')) {
      const next = new URLSearchParams(params);
      next.delete('request');
      setParams(next, { replace: true });
    }
  };

  const actions: TransientBlockActions = {
    'agent.sign-in': () => {
      rememberAuthReturnTo(`/agent-requests${linkedId ? `?request=${encodeURIComponent(linkedId)}` : ''}`);
      navigate('/login');
    },
    'agent.reload': () => { void load(); },
    'agent.open': ({ inputs }) => {
      const request = requests?.find(entry => entry.id === inputs.id);
      if (request && request.status === 'pending') openDialog(request);
    },
    'agent.close': closeDialog,
    'agent.deny': async ({ inputs, signal }) => {
      const id = String(inputs.id || dialogId || '');
      const request = requests?.find(entry => entry.id === id);
      if (!id || !request) return;
      const decided = await decide({ requestId: id, decision: 'deny' }, signal);
      if (!decided) return;
      if (dialogId) finishDialog();
      setNotice(`Denied ${agentRequestTitle(request)}.`);
      lopu({ title: 'Request denied 🙅', description: `${agentRequestTitle(request)} will not get a token.`, status: 'info', duration: 6000 });
    },
    'agent.preset': ({ inputs, value }) => {
      setDraft(previous => togglePreset(previous, inputs.id, typeof value === 'boolean' ? value : undefined));
      setDialogError('');
    },
    'agent.scope': ({ inputs, value }) => {
      setDraft(previous => toggleDraftScope(previous, inputs.id, typeof value === 'boolean' ? value : undefined));
      setDialogError('');
    },
    'agent.scopes-all': () => { setDraft(previous => ({ ...previous, scopes: [...ALL_PAT_SCOPES] })); setDialogError(''); },
    'agent.scopes-none': () => { setDraft(previous => ({ ...previous, scopes: [] })); setDialogError(''); },
    'agent.existing': ({ value }) => {
      setDraft(previous => ({ ...previous, useExisting: typeof value === 'boolean' ? value : !previous.useExisting }));
      setDialogError('');
    },
    'agent.token': ({ value }) => setDraft(previous => ({ ...previous, tokenId: typeof value === 'string' ? value : '' })),
    'agent.expiry': ({ value }) => setDraft(previous => ({ ...previous, expiry: typeof value === 'string' ? value : previous.expiry })),
    'agent.max-uses': ({ value }) => setDraft(previous => ({ ...previous, maxUses: typeof value === 'string' ? value : '' })),
    'agent.audience': ({ inputs }) => {
      const next = toggleDraftAudience(draft, inputs.id);
      if (next === draft) { setDialogError('Keep at least one audience ticked.'); return; }
      setDraft(next);
      setDialogError('');
    },
    'agent.only-created': ({ value }) => setDraft(previous => setDraftFence(previous, 'onlyCreatedThings', value === true)),
    'agent.sandbox-reads': ({ value }) => setDraft(previous => setDraftFence(previous, 'sandboxReads', value === true)),
    'agent.search': ({ value }) => setQuery(typeof value === 'string' ? value : ''),
    'agent.thing-add': ({ inputs }) => {
      const found = results.find(result => result.id === inputs.id);
      if (!found) return;
      setLabels(previous => ({ ...previous, [found.id]: found }));
      setDraft(previous => (previous.things.includes(found.id) ? previous : { ...previous, things: [...previous.things, found.id] }));
    },
    'agent.thing-remove': ({ inputs }) => setDraft(previous => ({ ...previous, things: previous.things.filter(id => id !== inputs.id) })),
    'agent.approve': async ({ signal }) => {
      if (!dialogRequest) return;
      const payload = approvalPayload(dialogRequest.id, draft);
      if (payload.ok === false) { setDialogError(payload.error); return; }
      const decided = await decide(payload.body, signal);
      if (!decided) return;
      finishDialog();
      const title = agentRequestTitle(dialogRequest);
      setNotice(`Approved ${title}. It receives its token the next time it checks.`);
      lopu({ title: 'Agent approved 🤖✨', description: `${title} receives its token the next time it checks. Revoke it any time in Settings → Token minter.`, status: 'success', duration: 8000 });
    }
  };

  const rows = (requests || []).map(request => agentRequestRow(request, now));
  const dialogMeta = dialogRequest
    ? [`Asked ${relativeTime(dialogRequest.createdAt, now)}`, `expires ${relativeTime(dialogRequest.expiresAt, now)}`, dialogRequest.agent?.userAgent].filter(Boolean).join(' · ')
    : '';
  const approveDisabled = busy || !dialogRequest || (draft.useExisting
    ? !draft.tokenId
    : !draft.scopes.length || (draftPicksThings(draft) && !draft.things.length));
  const scope = {
    agent: {
      busy,
      loading: loading && signedIn,
      signedOut: !signedIn,
      error,
      hasError: !!error,
      canRetry: !!error && signedIn && !loading,
      notice,
      hasNotice: !!notice && !error,
      empty: signedIn && !loading && !error && !!requests && requests.length === 0,
      rows,
      exampleUrl: agentRequestExampleUrl(origin, username),
      dialogOpen: !!dialogRequest,
      dialog: dialogRequest
        ? { id: dialogRequest.id, title: `${agentRequestTitle(dialogRequest)} wants an access token`, reason: dialogRequest.agent?.reason || '', meta: dialogMeta }
        : { id: '', title: '', reason: '', meta: '' },
      presets: draftPresetRows(draft).map(row => ({ ...row, locked: busy || row.locked })),
      isNew: !draft.useExisting,
      isExisting: draft.useExisting,
      scopes: draftScopeRows(draft),
      scopeSummary: draftScopeSummary(draft),
      capabilityNote: draftCapabilityNote(draft),
      tokensLoading,
      hasTokens: !!tokens && tokens.length > 0,
      noTokens: !!tokens && tokens.length === 0 && !tokensLoading,
      tokenId: draft.tokenId,
      tokens: (tokens || []).map(token => ({ id: token.id, label: `${token.name} · ${token.scopes.join(', ')}${token.expiresAt ? ` · expires ${relativeTime(token.expiresAt, now)}` : ' · never expires'}` })),
      showThings: draftShowsThings(draft),
      thingsHeading: draftThingsHeading(draft),
      selectedThings: draft.things.map(id => labels[id] ?? { id, title: id, icon: '📦' }),
      noSelectedThings: draft.things.length === 0,
      query,
      searchMessage,
      results: results.filter(result => !draft.things.includes(result.id)),
      expiry: draft.expiry,
      expiryOptions: AGENT_EXPIRY_OPTIONS,
      maxUses: draft.maxUses,
      audiences: draftAudienceRows(draft),
      onlyCreatedThings: draft.onlyCreatedThings,
      sandboxReads: draft.sandboxReads,
      dialogError,
      approveDisabled
    }
  };

  return <SettingsDocumentHost documentKey="agent-requests" title="Agent requests layout" editLayoutLabel="Edit agent requests layout"
    defaultDocument={agentRequestBlocks} migrateBlocks={migrateAgentRequestBlocks} scopeKey={scopeKey} layoutEditingDisabled={busy || !!dialogRequest}>
    {({ blocks, chrome, editing }) => <TransientBlockHost scopeKey={scopeKey} scope={scope} actions={actions} enabled={!editing}
      onError={() => setError('Restore the default layout if a control is unavailable.')}>
      <WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} bare />
    </TransientBlockHost>}
  </SettingsDocumentHost>;
}
