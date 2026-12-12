import type { DeploymentDataEnvironment } from '~/api/utils/deployment/dataEnvironment';
import { CHATGPT_AUTHORIZE_PATH, CHATGPT_DYNAMIC_CLIENT_REGISTRATION_PATH, CHATGPT_MCP_PATH, CHATGPT_OAUTH_RELAY_PATH, CHATGPT_TOKEN_PATH } from '../api/utils/chatgpt/pluginCore';
import { USER_STORAGE_ACCOUNTING_VERSION } from '../schemas/registry';
import { GET_LAYER_FEATURE, GET_LAYER_SUFFIX, GET_LAYER_VERSION } from '../api/utils/http/getLayerContract';
import { CREDENTIAL_IMPORT_API_PATH, CREDENTIAL_IMPORT_FEATURE, CREDENTIAL_IMPORT_OPERATIONS, CREDENTIAL_IMPORT_VERSION } from '../credentials/importContract';

/** Shared guidance on every endpoint that builds or runs Builder pages. */
export const BUILDER_FAST_PAGES_NOTE =
  'Fast Builder pages (docs/builder-performance.md, /docs/builder/fast-pages): Webpage and Component Things should keep typing, selects, filters and sorting instant on a phone. ' +
  'Read exact page-state keys ({query.key}, valueArg "query.key"; never query whole), keep controls and each long list in separate Components, ' +
  'filter, search, sort and count with where/search/sort on ttEach, tt-collection and ttCount over the loaded result, ' +
  'bind a source input to page state only when the server must answer and list view-only inputs in retainOnInputChange, ' +
  'debounce typed input that reaches a source, and keep list rows and source results light (one photo per card, lazy thumbnail-sized images, only the fields the page draws). ' +
  'ttEach rows are keyed (keyField, default id) and memoised, so unchanged cards are not redrawn; page with maxArg + pageArg/offsetArg and a before/after pager instead of copying cards into ttMap branches, ' +
  'and every page-state change (fields, selects, profile and pager buttons) runs as a React transition. Syntax: /docs/builder/fast-lists, /docs/builder/scrolling, /docs/template-schema.json; agent index /llms.txt.';

/** Builder list, scrolling and state additions (webpages-resolve 1.22.0,
 * things 1.73.0, things-update 1.33.0). */
export const BUILDER_LISTS_NOTE =
  'Builder lists, scrolling and state (docs/builder-lists-and-scrolling.md, /docs/builder/fast-lists, /docs/builder/scrolling, /docs/builder/state-and-transitions, JSON Schema /docs/template-schema.json): ' +
  'ttEach keyField/key (default id; false disables) keys and memoises rows; max/maxArg with offset/offsetArg/pageArg draw one page and bind list { total, count, offset, pageSize, page, totalPages, startIndex, endIndex, from, to, hasMore, hasPrevious, nextOffset, previousOffset, nextPage, previousPage, showingAll } plus total, remaining and position; ' +
  'before/after render once around the rows; virtualize: true | { estimate, overscan } mounts only rows near the screen; rows bind itemKey and itemState. ' +
  '$ui adds scroll/scrollTo { target: id | "top" | "bottom", behavior, block, offset }, focus { target }, batch { steps } (up to 32), item: "{itemKey}" per-row state and query merge: true. ' +
  '<a href="#id"> scrolls in-page without navigating; data-tt-reveal works on template nodes, element blocks and component blocks; component blocks keep props { id, data-tt-reveal, data-tt-reveal-block, data-tt-reveal-behavior }. ' +
  'Composition discovery, copying and media rewriting traverse before/after and every row a window can show.';

/** Builder React-parity additions (webpages-resolve 1.23.0, things 1.74.0,
 * things-update 1.34.0). */
export const BUILDER_PARITY_NOTE =
  'Builder composition, effects and state (docs/builder-react-parity.md, /docs/builder/composition, /docs/builder/expressions, /docs/builder/effects, /docs/builder/element-controls, /docs/builder/persisted-state, /docs/builder/style-cascade, /docs/builder/react-equivalents, JSON Schema /docs/template-schema.json): ' +
  'ttTemplates { name: node } with node, and ttUse "name" with props, slots and children, draw named child templates that see only props and page context (query, page, viewer, last, clock, itemStates); ttSlot "name" draws caller content in the caller scope, bind adds slot values (render slots); recursion stops at 32 levels. ' +
  'ttExpr [fn, ...args] computes a value from the closed expression catalogue (math, text, dates, lists with $item lambdas, conditionals) with onError; ttLet { bind, node } names derived values; ttIf.expr tests one. Results are memoised on the values they read; random and server-pack functions are refused. ' +
  'tt-effect { on: mount | change | interval | visible | hidden | key, run: $ui step(s), deps, debounceMs, intervalMs, times, once, rootMargin, threshold, keys ["Escape","mod+k"], target: page | self, preventDefault, inFields } runs $ui steps only, never an Action; automatic triggers skip copy, download, toast and navigation; a change effect that loops stops after 50 runs a second. ' +
  '$ui adds blur { target? }, media { target, action: play | pause | toggle | restart | seek | mute | unmute | toggleMute, time }, dialog { target, action: open | close | toggle } (tt-dialog takes id and trigger: false) and download { filename, text, type: text/plain | text/csv | text/tab-separated-values | text/markdown | text/calendar | application/json }. ' +
  'Page-state changes take persist: "local" | "session" (persistScope: "suite" shares across an app suite; persist: false forgets) and survive reloads for signed-out visitors; the address always wins and sign-out clears signed-in copies. ' +
  'tt-style rules take minWidth, containerMinWidth/containerMaxWidth (with container: true on the tt-style), colorScheme dark | light and reducedMotion; keyframes { name: { from|to|N%: declarations } } are scoped to the instance and animation names are rewritten. ' +
  'Discovery, copying and media rewriting traverse template definitions, slots and fallbacks; Action references inside a child template must be literal (a caller-chosen control belongs in a slot).';

export type ApiHttpMethod = 'GET' | 'HEAD' | 'OPTIONS' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ApiAuthMode = 'none' | 'optional' | 'session' | 'bearer' | 'session-or-bearer';

export type ApiRequestExample = {
  name: string;
  description: string;
  method: ApiHttpMethod;
  query?: Record<string, string | number | boolean | null>;
  body?: unknown;
};

export type ApiResponseExample = {
  status: number;
  description: string;
  body?: unknown;
  headers?: Record<string, string>;
};

export type ApiEndpointDoc = {
  id: string;
  group: string;
  title: string;
  endpoint: string;
  docsEndpoint: string;
  summary: string;
  detail: string;
  auth: {
    mode: ApiAuthMode;
    description: string;
  };
  methods: ApiHttpMethod[];
  steps: string[];
  requestExamples: ApiRequestExample[];
  responseExamples: ApiResponseExample[];
  notes?: string[];
};

export type ApiPlatformExamples = {
  curl: string;
  wget: string;
  node: string;
  python: string;
  ruby: string;
};

export type SerializedApiEndpointDoc = ApiEndpointDoc & {
  platformExamples: ApiPlatformExamples;
};

const endpoint = (doc: Omit<ApiEndpointDoc, 'docsEndpoint'>): ApiEndpointDoc => ({
  ...doc,
  docsEndpoint: `${doc.endpoint}-docs`
});

export const apiEndpointDocs: ApiEndpointDoc[] = [
  endpoint({
    id: 'social-card', contractVersion: '1.0.1', featureVersion: '1.0.1', group: 'root',
    title: 'Public social card', endpoint: '/social-card', summary: 'Renders an anonymous public social preview PNG.',
    detail: 'GET accepts a normalized local path query; the controller resolves only public home-plane metadata. It ignores custom database selection and falls back to a safe generic card. HEAD returns image headers without resolving data. No arbitrary remote image URL is accepted.',
    auth: { mode: 'none', description: 'Anonymous public projection only.' }, methods: ['GET'],
    steps: ['GET /social-card?path=/p/<public-id>.'], requestExamples: [{ name: 'Public preview', description: 'Render a public page preview.', method: 'GET', query: { path: '/' } }],
    responseExamples: [{ status: 200, description: 'PNG image.', headers: { 'Content-Type': 'image/png' } }]
  }),
  endpoint({
    id: 'environment-gateway', contractVersion: '1.4.0', featureVersion: '1.4.0', group: 'deployment',
    title: 'Environment API gateway', endpoint: '/.well-known/thingtime-capabilities.json',
    summary: 'Publishes the explicitly configured environment gateway and this deployment identity.',
    detail: 'Version 1.2.3 drains admitted database work, including shared initialization after its HTTP waiter cancels, and fences expired request scopes. Version 1.2 supports GET/HEAD conditional ETags and OPTIONS for If-None-Match, with exact-origin cached-body validation. Browser capability reads cache successful results for 60 seconds; gateway ownership revalidates every five seconds and never serves stale authority. Server relays may use the platform automation secret only at the configured verified gateway origin. The origin-scoped manifest includes gateway: null for standalone or explicitly dedicated builds, or environment, origin and deploymentId metadata. The stable configured alias selects its current deployment owner. Vercel deployments default to proxying documented semantic operations only after compatible feature negotiation. An explicit deployment-only THINGTIME_MONGODB_CONNECTION_MODE=dedicated executes its own handlers and uses its configured MongoDB connection after validating the environment gateway; it never accepts gateway relays or advertises gateway ownership. A dedicated build cannot serve the canonical gateway alias. Signed one-hop relays preserve the original URL and authentication context; neither metadata nor relay signatures grant user access. Discovery failures and environment/version mismatches fail closed without a MongoDB connection. A server-only Vercel protection credential is sent only to the validated gateway origin; it is removed from relayed requests and responses and never appears in the manifest. Version 1.4 adds explicitly enrolled parallel frontend lanes. Production workload identities can relay to the production authority only with its independent enrollment. Development and PR lanes use preview workload identities at the preview authority. The original preview-only pilot remains compatible. No secrets or database configuration are published.',
    auth: { mode: 'none', description: 'Public compatibility metadata only.' }, methods: ['GET', 'HEAD', 'OPTIONS'],

    steps: ['Configure one stable alias and separate relay secret for each intended environment.', 'Negotiate api.environment-gateway 1.0.0 and the semantic operation being forwarded.', 'Compare the alias deploymentId with the local deployment identity before database access.'],
    requestExamples: [{ name: 'Discover gateway', description: 'Credential-free origin-scoped discovery.', method: 'GET' }],
    responseExamples: [{ status: 200, description: 'Origin manifest with optional gateway metadata.', body: { schemaVersion: 1, origin: 'https://example.test', gateway: null } }]
  }),
  endpoint({
    id: 'agent-overview', contractVersion: '2.0.0', featureVersion: '2.0.0', group: 'things',
    title: 'Agent project overview', endpoint: '/api/v1/agent-overview',
    summary: 'Reads authorized project, task and agent Things as a live Builder data source.',
    detail: 'GET accepts caller-selected schema names or IDs, view, projectId, taskId, status, q and cursor. Optional comma-separated activeStatuses, blockedStatuses and completeStatuses customize status classification; classifications are included in the cursor context. Depth is numeric and column status is raw data; labels and layout belong to saved Things. Normal responses contain hierarchy rows, kanban columns, reports, questions and measured usage. stream=1 returns server-sent snapshot events, heartbeat events and explicit access errors; reconnect to reconcile changes and deletions. Every read preserves the current session, Character, personal-token restrictions, app namespace and selected data plane. Unknown measurements remain null. Writes use the ordinary Things and saved Action APIs.',
    auth: { mode: 'session-or-bearer', description: 'Authenticated viewer with things.read; private/no-store.' },
    methods: ['GET'], steps: ['Negotiate api.agent-overview 2.0.0.', 'Read the selected schema-scoped work graph or connect its live stream.'],
    requestExamples: [{ name: 'Overview', description: 'Read the installed task schema.', method: 'GET', query: { taskSchema: 'agent-tasks-task', view: 'hierarchy' } }],
    responseExamples: [{ status: 200, description: 'Authorized overview snapshot or text/event-stream.' }, { status: 401, description: 'Authentication required.' }]
  }),
  endpoint({
    id: 'mail-google-callback', contractVersion: '1.0.0', featureVersion: '1.0.0', group: 'auth', title: 'Google mail consent callback', endpoint: '/api/v1/mail/google/callback',
    summary: 'Receive a one-use Google consent result for a pending Gmail connection.',
    detail: 'Opaque random state, S256 PKCE, fixed registered redirect origin, ten-minute expiry and originating live session bind this callback. The external browser receives only a static completion page. Linking requires confirmation of the verified address from the originating authenticated Thingtime session. No account is linked by this callback alone. No tokens, code or state are echoed.',
    auth: { mode: 'none', description: 'Single-use OAuth state, live originating session and PKCE; this is not a general anonymous mail API.' }, methods: ['GET'],
    steps: ['Start google-begin through the authenticated mail endpoint.', 'Google redirects here after consent.', 'Return to Email settings to confirm the selected Gmail address.'],
    requestExamples: [{ name: 'Consent return', description: 'Google supplies a one-use authorization code and state.', method: 'GET', query: { code: '<authorization-code>', state: '<one-use-state>' } }],
    responseExamples: [{ status: 200, description: 'Static HTML directing the user back to Thingtime.', body: 'Google authorization received. Return to Thingtime.' }]
  }),
  endpoint({
    id: 'mail-sync', contractVersion: '1.0.0', featureVersion: '1.0.0', group: 'auth', title: 'Incoming mail API relay', endpoint: '/api/v1/mail/sync',
    summary: 'Read IMAP or POP3 into a device cache without installing a connector or saving cloud mail.',
    detail: 'POST operation relay, account (including transient app password, sync.local true and sync.transport relay), protocol, optional path, cursor and discover. expectedOwnerId is required in query and body. Credentials and bounded mail pass through this server in memory; neither is saved by this endpoint. Uses the same pinned public DNS, mail-only ports, verified TLS, read-only commands, 45-second deadline and ten-message pages as cloud sync. Never forwards to another Thingtime origin. Does not require cloud vault encryption configuration. The device must opt in; direct device sync never falls back here.',
    auth: { mode: 'session-or-bearer', description: 'Full current account session; temporary, service and scoped-token accounts refused.' }, methods: ['POST'],
    steps: ['Choose Thingtime API relay in Email device sync settings.', 'Send one bounded sync request; retain the returned version 1 batch in your encrypted device cache.'],
    requestExamples: [{ name: 'Relay folders', description: 'Account settings include the app password only for this request.', method: 'POST', query: { expectedOwnerId: '<account-id>' }, body: { operation: 'relay', expectedOwnerId: '<account-id>', account: '<configured account>', protocol: 'imap', discover: true } }],
    responseExamples: [{ status: 200, description: 'Transient mail batch, no cloud record written.', body: { ok: true, ownerId: '<account-id>', version: 1, folders: [], messages: [], nextCursor: null } }]
  }),
  endpoint({
    id: 'mail', contractVersion: '1.2.0', featureVersion: '1.2.0', group: 'auth', title: 'Private incoming mail', endpoint: '/api/v1/mail',
    summary: 'Connect Gmail with Google, or IMAP and POP3 accounts and combine folders in virtual inboxes.',
    detail: 'GET pages 50 encrypted owner records by kind and cursor. All requests require expectedOwnerId in the query; POST also requires it in the body. save-account and save-inbox use an id, writeId and revision. sync discovers IMAP folders or reads ten messages with a continuation cursor; POP3 is read-only and never deletes server mail. Cloud-off password accounts cannot sync here. Gmail provider accounts use Google authorization: google-begin returns a one-use consent URL and flowId; google-status returns the verified address; google-finish requires that address and the originating live browser session; google-cancel drops pending authorization. Flows expire after ten minutes. google-relay reads Gmail into a device cache without persisting messages; sync stores messages only when cloud is enabled. Gmail uses gmail.modify consent and twenty-message pages. google-drafts reads a draft by draftId or pages metadata with cursor. google-action takes id, revision, writeId and mutation: read/unread/archive/trash/untrash with remoteId; label-add/label-remove with remoteId and custom labelId; label-create/label-rename with name and optional labelId; draft-save/send with compose {to,cc,bcc,subject,text}, draftId and current messageId for existing drafts. Send requires a saved draft and explicit UI confirmation. Protected encrypted mail-operation receipts admit each immutable action once; completed retries return the result, uncertain outcomes never replay, and pre-dispatch failures return actionOutcome not-applied. Drafts with rich formatting or attachments must be edited in Gmail. No permanent message deletion. Stored account grants are never accepted from clients. Google refresh tokens stay encrypted in the existing account vault even with cloud message storage off, and never appear in account responses. Account passwords are write-only; this storage endpoint never accepts device-only passwords. sync.transport optionally selects connector, native or relay for device sync; omitted means the legacy connector. delete leaves tombstones and removes cached account contents without modifying provider mail. Both runtimes share mail record version 1.',
    auth: { mode: 'session-or-bearer', description: 'Full current account session; temporary, service and scoped-token accounts refused.' }, methods: ['GET', 'POST'],
    steps: ['Sign in and configure an account in Settings → Email.', 'Sync a folder, or create a proxy inbox with owned folder ids.'],
    requestExamples: [{ name: 'Email accounts', description: 'List owned email accounts.', method: 'GET', query: { kind: 'mail-account', expectedOwnerId: '<account-id>' } }],
    responseExamples: [{ status: 200, description: 'Private account settings without passwords.', body: { ok: true, records: [], nextCursor: null, configured: true } }]
  }),
  endpoint({
    id: 'integration-ios-release', group: 'integrations', title: 'Deliver iOS release credentials',
    endpoint: '/api/v1/integrations/ios-release', featureVersion: '1.0.0',
    summary: 'Purpose-scoped TestFlight credential delivery using a short-lived GitHub identity.',
    detail: 'Production only. Verifies GitHub OIDC signature, audience, immutable repository and owner IDs, main ref, exact TestFlight workflow, source SHA, allowed event and single-use token. A vault policy enables delivery; explicit migration imports an absent Apple bundle without overwriting it. No browser session or general CI credential grants access.',
    auth: { mode: 'bearer', description: 'GitHub Actions OIDC token with audience thingtime:ios-testflight; not a Thingtime session token.' },
    methods: ['POST'], steps: ['Configure the iOS release policy in Admin System Secure Vault.', 'Negotiate api.integration-ios-release 1.0.0.', 'Request a fresh GitHub OIDC token and submit fetch or an explicitly enabled migration.', 'Mask returned credentials and retain them only for this job.'],
    requestExamples: [{ name: 'Release job', description: 'One request per short-lived identity.', method: 'POST', body: { operation: 'fetch' } }],
    responseExamples: [{ status: 403, description: 'Wrong identity.', body: { ok: false, error: 'This workflow is not authorized for iOS releases.' } }]
  }),
  endpoint({
    id: 'auth-characters', contractVersion: '1.0.0', featureVersion: '1.0.0', group: 'auth', title: 'Characters', endpoint: '/api/v1/auth/characters',
    summary: 'Create private proxy identities and select a session Character.',
    detail: 'GET pages owner-only Characters with cursor; direct Character sessions see only their own principal. GET inspect=<characterId> discloses the owner only to administrators. POST create requires a stable UUID requestId, displayName and loginMode (switch, inherit, password). POST select sets the session default; characterId:null restores the authenticated principal. Rename and disable/enable require the owner. X-Thingtime-Character selects an owned identity per request for full sessions only. Character logins cannot become their owner. Public profiles never include ownership. Tier entitlements follow the owner; content and storage usage remain individually accounted. Subspace membership is independent.',
    methods: ['GET', 'POST'], auth: { mode: 'session-or-bearer', description: 'Full account session; scoped credentials cannot manage Characters.' },
    steps: ['Open Settings → Characters and choose a display name and login method.', 'Create with a stable requestId, then select a session identity or use Post as.', 'Owners manage their roster; administrators can inspect a Character ID.'],
    requestExamples: [{ name: 'Session identity', description: 'Select an owned Character.', method: 'POST', body: { operation: 'select', characterId: '<character-id>' } }],
    responseExamples: [{ status: 401, description: 'Authentication required.', body: { ok: false, error: 'Sign in to use Characters' } }]
  }),
  endpoint({
    id: 'passwords', contractVersion: '1.3.0', featureVersion: '1.3.0', group: 'auth', title: 'Private password manager', endpoint: '/api/v1/passwords',
    summary: 'Manage encrypted credentials using the current full account session.',
    detail: 'Version 1.3 adds optional entry.icon ({kind:url,url:HTTPS} or {kind:attachment,fileId}) to save/read/export and paged list metadata. Icons require explicit user choice; no automatic URL discovery or server-side fetching occurs. URL credentials and other protocols are refused. Icon presentation is separately account-vault encrypted, so listing never unlocks field values; malformed old icon envelopes use a generic fallback. Attachments must be ready, owned password-purpose files bound to the same entry. GET pages metadata with an opaque cursor. Optional q performs a case-insensitive literal substring search of all owned titles before pagination; trim surrounding whitespace, keep q on every page, and reset the cursor when q changes. Search never decrypts field values. POST export returns up to 50 decrypted entries per page for an explicit backup. POST catalog pages native AutoFill names, exact HTTPS domains and public passkey identifiers without secret values. POST read unlocks one owned entry through the live session; save uses a stable id, writeId and revision; delete leaves a value-free tombstone. All POST requests require expectedOwnerId. Values never enter generic Thing APIs or history. Server-assisted recovery preserves entries after password reset. Version 1.1 removes arbitrary editor/import size and count caps and preserves extended 1PUX data. Full-session file-start, file-parts, file-complete, file-list, file-download, file-delete and file-abort manage encrypted attachment Things by entryId. Metadata and file keys are account-vault encrypted; object storage receives authenticated ciphertext frames. Generic attachment routes refuse password-purpose objects. Private upload permission and storage accounting still apply.',
    auth: { mode: 'session-or-bearer', description: 'Full user session only; scoped credentials and service accounts are refused.' }, methods: ['GET', 'POST'],
    steps: ['Sign in to a full Thingtime account.', 'GET metadata, then POST read, save or delete with expectedOwnerId.'],
    requestExamples: [{ name: 'Passwords', description: 'List owned entry metadata.', method: 'GET' }],
    responseExamples: [{ status: 200, description: 'Private metadata.', body: { ok: true, entries: [], nextCursor: null, configured: true } }]
  }),
  endpoint({
    id: 'drafts', contractVersion: '1.1.0', featureVersion: '1.1.0', group: 'things', title: 'Private drafts and templates', endpoint: '/api/v1/drafts',
    summary: 'Autosave unfinished Things and posts to the current account; reuse post templates.',
    detail: 'Owner-only, quota-accounted snapshots. Writes use an expected actor, revision and stable write id. Files stay private and durable until the draft is discarded or published. Templates are copied into fresh working drafts and never consumed. Generic Thing CRUD cannot access this protected kind.',
    auth: { mode: 'session-or-bearer', description: 'Full account session; app tokens and personal access tokens are refused.' },
    methods: ['GET', 'POST'], steps: ['GET to page through your drafts or read an exact id.', 'POST save, delete, from-post, instantiate or recover with expectedActor.'],
    requestExamples: [{ name: 'Drafts', description: 'List private post drafts and templates.', method: 'GET', query: { surface: 'post' } }],
    responseExamples: [{ status: 200, description: 'Private drafts.', body: { ok: true, drafts: [], nextCursor: null } }]
  }),

  endpoint({
    id: 'builder-workspaces', contractVersion: '1.0.1', featureVersion: '1.0.1', group: 'builder',
    title: 'Service workspaces', endpoint: '/api/v1/builder/workspaces',
    summary: 'Folder-backed service management for builder apps, with live role and customer-scoped access.',
    detail: 'GET reads a 250-record cursor page from one workspace (maximum 5,000 records). POST accepts initialize, save, archive, move, bindPage, configureMaps, searchAddresses and place. Initialization creates the owner Admin membership; it cannot be removed or demoted. Archive is reversible and preserves related history. Records are ordinary quota-accounted data Things, organized in native folders. Admins manage members; Employees and Lopu users manage operations; Customer and B2B members see only their linked customer, properties, jobs and visits. Every linked reference must belong to the same workspace. Updates require expectedUpdatedAt. Comments and media use the existing Thing comment/upload APIs and recheck the live workspace membership on every read. No caller-selected owner, query, route, code or credentials are accepted.',
    auth: { mode: 'session-or-bearer', description: 'A full first-party Thingtime user session or user JWT. Scoped PAT/app credentials and custom data endpoints are not supported.' },
    methods: ['GET', 'POST'],
    steps: ['Negotiate api.builder-workspaces >= 1.0.1 against this origin. Google Places configuration failures return 409 with safe setup guidance; quota returns 429 and temporary provider failures return 502.', 'Initialize with a stable rootId, name and IANA timeZone; retrying resumes folder creation.', 'Save typed records with stable ids and expectedUpdatedAt on edits. Follow nextCursor until null.', 'Archive memberships to revoke access immediately, including inherited comments and media.'],
    requestExamples: [{ name: 'Read workspace', description: 'Read records visible to the current role.', method: 'GET', query: { rootId: 'my-service-workspace' } }, { name: 'Create workspace', description: 'Create an owned folder structure.', method: 'POST', body: { operation: 'initialize', rootId: 'my-service-workspace', name: 'My service business', timeZone: 'Australia/Melbourne' } }],
    responseExamples: [{ status: 200, description: 'Authorized workspace records.', body: { ok: true, role: 'Admin', records: [], nextCursor: null } }, { status: 409, description: 'Stale edit; reload before retrying.', body: { ok: false, error: 'This record changed. Refresh before saving your edits.' } }],
    notes: ['tt:service-workspace is a dynamic custom audience, valid only for an owner-matched workspace record or its bound builder page. It grants read/comment, never generic shared write. Memberships are owner-private.', 'Google Maps requires a separately configured, HTTP-referrer-restricted GOOGLE_MAPS_JAVASCRIPT_API_KEY in the owner Secure Vault; this key is intentionally browser-visible to authorized workspace readers. GOOGLE_PLACES_API_KEY stays server-only and enables fixed Google Places autocomplete/detail calls. configureMaps selects an owned Vault environment, null for Ungrouped, or __auto__ for unique matching entries. Ambiguous key matches fail closed. Responses expose only the intentionally browser-visible JavaScript key; they never expose the server Places key. Place IDs are retained; Google coordinates are fetched for the map without a persistent coordinate cache.']
  }),
	endpoint({
		id: 'things-actions', contractVersion: '1.0.0', featureVersion: '1.0.0', group: 'things', title: 'Thing actions',
		endpoint: '/api/v1/things/actions', methods: ['POST'],
		summary: 'Dispatch an explicit semantic action against a Thing by ID, irrespective of its presentation.',
		detail: 'Accepts only id and action=send-to-lopu. This first action supports owned private ready Watch recording posts and standalone audio Things. The protected recording writer re-resolves source ownership, privacy, binding, ready state and enabled processing consent. Stable jobs deduplicate requests; transcription precedes a private Lopu conversation with normal billing and sensitive-tool confirmation. This is not arbitrary crystal mutation or permission inheritance. Existing /api/v1/things CRUD remains canonical; the recordings send-to-lopu operation is a compatibility adapter to this same dispatcher. No owner, endpoint, credentials or transcript may be supplied. The response includes ownerId and the action result, not recording settings. Ambiguous failures must be reconciled in recording activity, not blindly retried.',
		auth: { mode: 'session-or-bearer', description: 'Full first-party user session only. Temporary, service, app, device and PAT actors are rejected. Same-origin application/json, 2 KiB maximum body. Uses the shared subscription-aware lopu.recordings account rate bucket; unlimited tiers still obey all security and provider limits. Private no-store responses.' },
		steps: ['Negotiate api.things-actions >=1.0.0 with matching major on the selected origin.', 'Select the home data source; custom data sources return 409 to prevent cross-database ID collisions.', 'Read current recording consent and explicitly confirm sending this Thing to Lopu.', 'POST the exact Thing ID and action; inspect recording activity for progress.'],
		requestExamples: [{ name: 'Send recording Thing', description: 'Explicitly act on this recording.', method: 'POST', body: { id: 'watch-upload-your-id', action: 'send-to-lopu' } }],
		responseExamples: [{ status: 200, description: 'Handoff queued or already requested.', body: { ok: true, ownerId: 'your-user-id', message: 'Recording queued for Lopu.' } }, { status: 403, description: 'Processor not enabled or source not eligible.', body: { ok: false, error: 'Enable recording processing first.' } }]
	}),
	endpoint({
        id: 'lopu-background-tasks', contractVersion: '1.3.2', featureVersion: '1.3.2', group: 'lopu', title: 'Background AI tasks',
        endpoint: '/api/v1/lopu/tasks', methods: ['GET', 'POST'],
        summary: 'Observe and stop account-owned background AI requests without replaying them.',
        detail: 'Version 1.3.2 fences deployment-pinned callbacks after gateway promotion and reconciles expired old-deployment roots on an authenticated tasks read without replaying uncertain work. Claimed executors retain their reservation until acknowledgment. Version 1.3.1 keeps explicit or saved personal-plan connections out of Vercel Workflow; their ordinary background transport still uses the canonical authenticated reply handler. Version 1.3 adds explicit management: server on chat requests. It starts a durable Workflow that checkpoints and resumes saved safe errors without a browser. Tasks expose management, rootTaskId and workflowStatus; GET also returns an opaque contextKey for origin/data-source fencing. Stop cancels the entire workflow, including scheduling gaps. A root reservation fences child admission against finalization; the conversation stays locked until each claimed executor saves its final output and acknowledges completion. Expired heartbeats alone never unlock uncertain work. An unacknowledged worker appears as needs-attention with stage Waiting for worker to stop; it cannot be bypassed by a fresh send, and a late completion finishes Stop automatically. Each step revalidates the original live session, chat membership, provider permissions and billing. Five successive recoverable failures use exponential backoff then require review; uncertain in-flight actions and confirmations are never replayed. Server management currently requires the home account database; custom database sessions must choose client management. Version 1.2 adds POST { action: "note", id, noteId, text } (up to 8000 characters, noteId 1–36 letters/digits/hyphens). It persists an idempotent membership-gated user message and returns messages plus active. It never cancels or restarts the task. Chat providers consume notes after a response/tool batch; notes arriving after the last boundary remain in history for the next reply. Negotiate this feature before opting into X-Thingtime-Background-Id on chat replies, voice replies, musings or AI completions. The header is an immutable operation ID: identical retries return the existing task with HTTP 202; different payloads return 409. X-Thingtime-Task-Owner fences account changes. Canonical handlers retain their authentication, provider, permission, quota and billing checks. A SharedWorker observes jobs while origin tabs remain; Nitro and Vercel waitUntil drain the canonical handler even after every tab closes. Version 1.1 removes the total execution deadline: a renewable worker lease detects a lost worker without stopping a healthy task. Each saved transport window retains up to 2 MiB of private output; chat checkpoints rotate windows without capping total work. GET lists up to 100 recent tasks without output; GET ?id=...&offset=0 returns a bounded 65536-character output slice, next offset and total length. The task contains responseStatus and contentType for reconstructing its response. Polling never re-executes an action. A persisted safe error may resume automatically; missing receipts or uncertain tool effects require review. POST {id,action:"stop"} requests cancellation. Alternatively requestId stops an operation before admission using an immutable cancellation marker. Task output is protected binary operational state; no provider credentials or request headers are stored. Tasks are fenced to account, browser-facing origin and selected data source. Output access expires after seven days (410); expired bytes are lazily cleared on the next task read, while the small immutable operation marker remains to prevent replay. Chat transcript access is rechecked before returning its task output.',
        auth: { mode: 'session-or-bearer', description: 'Full first-party account only; same-origin, private no-store. Every read and cancellation rechecks identity and task scope.' },
        steps: ['Negotiate api.lopu-background-tasks >=1.0.0 on this origin.', 'Start a supported AI request with a fresh operation ID and expected owner header.', 'Retain the accepted task ID; observe its output without resubmitting.', 'Review partial output before explicitly continuing interrupted work.'],
        requestExamples: [{ name: 'Stop task', description: 'Stop only this owned execution.', method: 'POST', body: { id: 'lopu-background-example', action: 'stop' } }],
        responseExamples: [{ status: 200, description: 'Owned task overview.', body: { ok: true, ownerId: 'your-user-id', tasks: [] } }, { status: 404, description: 'No task in this account and origin.', body: { ok: false, error: 'Task not found.' } }]
    }),
	endpoint({
		id: 'ai-complete', contractVersion: '1.2.0', featureVersion: '1.2.0', group: 'lopu', title: 'AI connection waterfall',
		endpoint: '/api/v1/ai/complete', methods: ['POST'],
		summary: 'Complete text through an explicit ordered waterfall of your own Secure Vault endpoint connections.',
		detail: 'Optional background transport: negotiate api.lopu-background-tasks 1.0.0 and send X-Thingtime-Background-Id plus X-Thingtime-Task-Owner; HTTP 202 returns an idempotent task for polling its original response. Accepts connectionIds (one to four unique owned vault IDs), prompt (1–40000 characters), and optional system (up to 8000 characters). No inline credentials, URLs, tools, owner IDs, model overrides or audio. Connections retain their own endpoint, token and model. Supports the existing Anthropic Messages, Gemini generateContent and OpenAI-compatible adapters. Validates the entire selection before external delivery, then re-resolves each owned connection immediately before use. Tries each connection once with a 20-second transport deadline and 80-second waterfall budget. Only network/timeout and HTTP 401/403/408/429/500/502/503/504/529 permit fallback; invalid configuration, malformed output, other HTTP failures and caller cancellation stop. HTTPS/host allowlisting, public DNS checks, refusal of redirects and response-size limits apply. Claude session tokens are not endpoint credentials and are rejected. This route does not implement a personal Claude Code runtime or transcription. Text goes to the selected endpoints and is not persisted by this route. All inference is billed to the selected connection owner; platform and CI credentials are never selected implicitly.',
		auth: { mode: 'session-or-bearer', description: 'Live full first-party user account only; temporary/service accounts and scoped app/PAT/device tokens are rejected. Same-origin JSON. Protected subscription tier controls the account rate: Free/custom tiers use the configured ai.complete rule (default 20 per ten minutes), Plus 5x, Pro/PAYG unlimited. Stable account buckets survive session/IP/tier changes. Subscription or limiter outages fail closed with 503; finite quota exhaustion returns 429 with Retry-After. Provider quotas, body limits and security checks still apply.' },
		steps: ['Create endpoint connections in Settings → Secure Vault.', 'Negotiate api.ai-complete >=1.1.0 with matching major on this origin.', 'Send their IDs in your desired fallback order with the text.', 'Inspect the chosen connectionId and redacted attempts; a configured connection is not proof of quota availability.'],
		requestExamples: [{ name: 'Text completion', description: 'Try a second owned connection only if the first is unavailable.', method: 'POST', body: { connectionIds: ['your-primary-id', 'your-fallback-id'], prompt: 'Summarize this transcript.', system: 'Return concise notes.' } }],
		responseExamples: [{ status: 200, description: 'Completion and safe routing trace.', body: { ok: true, text: 'Notes', connectionId: 'your-fallback-id', attempts: [{ connectionId: 'your-primary-id', outcome: 'unavailable', status: 429 }, { connectionId: 'your-fallback-id', outcome: 'succeeded' }] } }, { status: 503, description: 'All selected connections unavailable.', body: { ok: false, error: 'The selected AI connections are unavailable. Check their status and allowance.', attempts: [] } }]
	}),
	endpoint({
		// 1.7.1 resolves inherited child ACLs only through their verified private parent.
		id: 'lopu-recordings', contractVersion: '1.7.1', featureVersion: '1.7.1', group: 'lopu', title: 'Watch recording automation',
		endpoint: '/api/v1/lopu/recordings', methods: ['GET', 'POST'],
		summary: 'Opt in to private Watch audio transcription, generated notes/todos and daily reminders; choose a paired personal device or API providers. OAuth callers must explicitly approve the corresponding Lopu chat, voice, or recording permission.',
		detail: 'Version 1.7.1 also resolves inherited attachment/comment privacy through the exact still-private owned parent, rejecting mixed ACLs and rebound children. Version 1.7 adds optional GET query transcriptAttachmentIds (1–20 comma-separated attachment IDs, deduplicated). This bounded read returns only {ok, ownerId, transcripts:[{attachmentId,text}]} and does not call providers or return settings. Sources must still be owned, private, ready and correctly bound; committed relational transcript comments must retain their owner, target and private ACL. Missing, foreign, shared, deleted and untranscribed recordings are omitted without revealing their existence. Text is assembled in checkpoint order with generated headers removed, maximum 60000 characters per file. No scratch transcripts or credentials are returned; responses are private/no-store. Normal GET/POST jobs also include attachmentId. Version 1.5 also accepts an owned private ready standalone recording Thing ID in the existing postId field for explicit queue and send-to-lopu operations. Automatic discovery remains Watch-only; standalone recording libraries are never scanned implicitly. Source attachment identity, ownership, purpose, ready state, privacy and binding are rechecked before disclosure and transactionally fenced before writes. Transcript comments target that recording Thing without changing its crystal or binding. Version 1.4 adds runtimeDeviceId (null or an owned eligible paired device), provider.mode/device/devices metadata and per-job runtimeDeviceId. Personal mode downloads audio to that device for local transcription and sends only text to its native Claude Code session; offline jobs wait without provider fallback. Explicit retry uses the current processor while preserving checkpoints. Version 1.3 adds op=send-to-lopu with postId, and handoffStatus/handoffChatId on jobs. Explicit handoff lets Lopu act on the transcript in a private conversation with normal billing and tool confirmation rules; automatic notes/todos alone still cannot execute arbitrary tools. Home-origin account feature. GET returns ownerId, settings, provider configuration availability, redacted provider choices, the newest 50 processing jobs and newest 100 recording todos. POST accepts op=settings with a partial settings object (enabled, createTodos, createNotes, dailyReminders booleans; IANA timeZone; reminderHour 0–23; transcriptionProviders and analysisProviders ordered lists of 1–4 unique connection ids), op=queue with an owned private Watch post or standalone recording Thing ID in postId, op=retry with a failed/retry/paused job id, or op=todo with an owned generated todo id and completed/reminders booleans. Connection ids must be owned Secure Vault API connections or configured/configured-anthropic platform connections, and support their stage. Defaults remain configured for both stages. OpenAI connections support transcription and analysis; Anthropic API keys support analysis only, not audio or Claude Code setup tokens. Availability/authentication/quota failures fall through the selected list once per connection, with consent checked before each attempt; malformed requests and security failures stop. GET provider choices expose id, name, provider, transcription/analysis compatibility and configured status, never tokens or endpoints. Configured is not a live quota check. Opt-in defaults off; new uploads are discovered after first setup. Queued jobs and scheduled reminders are durable and idempotent. In provider mode audio/transcript go only to selected providers; audio is limited to 24 MiB. Full transcripts become private relational comments, and generated notes/todos are quota-billed private data Things. Model output cannot invoke tools, buy anything or contact users. Completion, deletion and pausing stop reminders; local calendar dates deduplicate them across DST. Existing recordings require an explicit queue request. Retries resume saved checkpoints.',
		auth: { mode: 'session-or-bearer', description: 'Full, live first-party account session only; app, Watch and personal scoped tokens are not account sessions. Mutation requires a non-temporary user account and same-origin JSON. Protected subscription tier controls the account mutation rate: Free/custom tiers use the configured things.write rule, Plus 5x, Pro/PAYG unlimited. The existing recordings account bucket survives tier/session/IP changes. Subscription or limiter outages fail closed with 503; finite exhaustion returns 429 with Retry-After. Provider quotas, attachment limits, privacy checks and bounded job processing remain unchanged.' },
		steps: ['Sign in on the same domain as your Watch.', 'Version 1.4 adds nullable settings.runtimeDeviceId (default null: existing API waterfall). Select only an owned live paired session advertising recordings.personal.v1. GET provider adds mode, device and devices with id/name/online/lastSeenAt; configured means paired, not proven runtime or provider health. No credentials are returned.', 'New jobs snapshot the selected processor; changing settings pauses mismatched in-flight work. An explicit retry reassigns a paused/failed/retry job to the current processor while preserving saved transcript/content checkpoints. GET jobs include runtimeDeviceId or null.', 'Open /lopu/recordings, review the selected processor disclosure and enable automation. Personal jobs download to that device, transcribe locally, and send only text to native Claude Code. They never silently fall back to cloud credentials.', 'Upload a recording and inspect its private comments, generated Things and reminder todos. Personal workers can discover only their own account uploads even when the origin has no cron.', 'On retry, job.error identifies failures using fixed safe text; raw provider errors and signed URLs are never returned.'],
		requestExamples: [{ name: 'Enable recordings', description: 'Opt in and select the reminder time zone.', method: 'POST', body: { op: 'settings', settings: { enabled: true, timeZone: 'Australia/Melbourne', reminderHour: 9 } } }, { name: 'Complete a todo', description: 'Stop daily reminders for this task.', method: 'POST', body: { op: 'todo', id: 'your-todo-id', completed: true } }],
		responseExamples: [{ status: 200, description: 'Private account-scoped automation state.', body: { ok: true, ownerId: 'your-user-id', settings: { enabled: true, timeZone: 'Australia/Melbourne', reminderHour: 9 }, jobs: [], todos: [], provider: { configured: true, name: 'Configured AI provider', maxAudioBytes: 25165824 } } }, { status: 401, description: 'A full signed-in account is required.', body: { ok: false, error: 'Sign in to manage your recordings.' } }]
	}),
	endpoint({
		id: 'lopu-recordings-personal', contractVersion: '1.1.0', featureVersion: '1.1.0', group: 'lopu', title: 'Personal recording worker',
		endpoint: '/api/v1/lopu/recordings/personal', methods: ['GET', 'POST'],
		summary: 'Outbound paired-device broker for private local transcription and native AI text processing.',
		detail: 'Version 1.1 adds explicitly queued private standalone recording sources without changing the bounded claim/audio/result shapes. The source remains the recording Thing itself; private comments are relational children. Home-origin device API. POST JSON up to 512 KiB accepts op=claim, heartbeat with jobId/leaseId, complete with jobId/leaseId/transcript/analysis, or failed with jobId/leaseId and stage transcription|analysis|runtime. Claim returns ok and job:null when idle, or job with jobId, leaseId, audio type/bytes, optional saved transcript and organize flag. Jobs contain no owner IDs, object URLs, commands or credentials. GET with jobId/leaseId returns the authorized audio bytes, not a redirect. Audio <=24 MiB, transcript <=60000 characters, analysis <=64 Ki characters with at most 20 grounded note/todo items. Leases heartbeat every 30 seconds, expire after 90 seconds idle, and cannot exceed ten minutes. Current selected device, live paired session, consent and source privacy are checked before disclosure and transactionally fenced before content writes. Completed receipts bind exact owner/device/session/lease/result; retrying identical results does not repeat content or inference. One job per selected device; failed jobs retain that processor and never enter cloud fallback. Existing private-Thing/comment/quota rules apply. Local runtime tools are disabled: automatic organization creates private content, not arbitrary actions.',
		auth: { mode: 'session-or-bearer', description: 'Only a live ttnode_ paired device credential advertising recordings.personal.v1, explicitly selected by its owner for recordings. Browser cookies, app tokens, CI credentials and Claude setup tokens are not accepted. Same-origin requests or originless native requests only. Account subscription rate applies: Free/custom configured things.write allowance, Plus 5x, Pro/PAYG no product request-rate cap; bounded bodies/jobs/leases still apply. Responses are private/no-store.' },
		steps: ['Negotiate api.lopu-recordings-personal >=1.0.1 with matching major at the exact origin before sending a credential.', 'Pair the outbound worker and select it in /lopu/recordings.', 'Claim, download/transcribe locally, heartbeat, submit grounded text results, and retry only identical completion payloads after an uncertain response.', 'An identical completion still being saved returns private HTTP 503 with Retry-After: 1; retry the same payload without repeating inference. A conflicting result, revoked authority or invalid lease remains HTTP 409.'],
		requestExamples: [{ name: 'Claim your next recording', description: 'Uses only the credential owner and selected device.', method: 'POST', body: { op: 'claim' } }],
		responseExamples: [{ status: 200, description: 'No queued job for this device.', body: { ok: true, job: null } }, { status: 401, description: 'Pair a device first.', body: { ok: false, error: 'Pair a personal Thingtime device first.' } }]
	}),
	endpoint({
		id: 'lopu-recordings-run', contractVersion: '1.5.0', featureVersion: '1.5.0', group: 'lopu', title: 'Run recording automation',
		endpoint: '/api/v1/lopu/recordings/run', methods: ['GET', 'POST'],
		summary: 'Protected scheduler/admin entry point for durable Watch recording jobs and due daily reminders.',
		detail: 'Version 1.5 processes explicitly queued standalone recording Things through the same owner-selected processor, privacy fences and relational output writer. Automatic discovery remains limited to Watch posts. Version 1.4 excludes every device-assigned personal job from the hosted provider worker, including offline and expired leases. Version 1.3 adds scheduled chat messages and read-only AI updates, with separate run Things and ambiguous-run stop protection. It also runs leased one-time/repeating Lopu reminders and at-most-once recording handoffs through normal Lopu chat. Response adds scheduledReminders and handoffs counts. GET requires the exact CRON_SECRET bearer credential; POST requires a current administrator and same-origin request. Home data plane only. Bounded discovery, leased processing, private comment/Thing creation and once-per-local-day reminder delivery. Each job uses only its owner’s selected credential waterfalls, with at most four 20-second attempts per stage. The run request accepts no provider hosts, credentials, owner ids, prompts or execution commands. Retries resume checkpoints instead of duplicating content. Response contains counts and status labels only, never recordings, transcripts, credentials or account ids. providerConfigured describes the claimed job’s selected connection configuration, or the default audio connection if no job is claimed; it does not prove provider health or quota.',
		auth: { mode: 'session-or-bearer', description: 'GET: scheduler secret only. POST: current administrator only.' },
		steps: ['Configure CRON_SECRET and platform API keys or owner-selected Secure Vault API connections.', 'Version 1.4 excludes personally assigned recording jobs from cloud processing, including expired/offline devices. Paired personal workers process those jobs separately.', 'Vercel invokes the registered cron automatically; an administrator can POST for a bounded manual run.'],
		requestExamples: [{ name: 'Run scheduler', description: 'Administrator-only manual run.', method: 'POST', body: {} }],
		responseExamples: [{ status: 200, description: 'Bounded processing counts.', body: { ok: true, reminders: { sent: 0 }, recordings: { queued: 1, processed: 1, outcomes: ['done'], providerConfigured: true } } }]
	}),
	endpoint({
		id: 'lopu-reminders', contractVersion: '1.1.0', featureVersion: '1.1.0', group: 'lopu', title: 'Lopu scheduled tasks',
		endpoint: '/api/v1/lopu/reminders', methods: ['GET', 'POST'],
		summary: 'Create, list, pause and resume your own durable one-time or repeating notifications.',
		detail: 'GET returns ownerId and up to 100 reminders; optional thingId returns that owned scheduled-task Thing’s control receipt, up to 30 recent runs, and readable relatedThings. POST op=create accepts title (140), description (2000), at (ISO with UTC offset, now to one year), timeZone (IANA), optional everyMinutes (integer 5–525600), or five-field cron instead of at/everyMinutes. mode notification preserves the old behavior; message posts saved text; assistant produces a fresh read-only AI update using normal provider/account billing. Optional chatId selects an owned Lopu conversation; newChatEachRun starts a separate chat each occurrence; otherwise a stable destination is reused. relatedThingIds holds up to ten readable references, checked again at execution. Creates a quota-billed private data Thing and linked protected schedule transactionally; run history is separate quota-billed scheduled-task-run Things linked through targetId. POST op=set-enabled accepts id and enabled. Completed one-time schedules cannot resume. Pausing/deleting/completing stops future starts, not a run already started. The home scheduler checks every five minutes and skips missed backlogs. Ambiguous interrupted AI runs stop for owner attention rather than replay. New chat messages persist independently of notification preferences, with best-effort lopu-message alerts. Protected control state is canonical; editing the displayed Thing does not reprogram its schedule. No arbitrary executable payload is accepted.',
		auth: { mode: 'session-or-bearer', description: 'Full live first-party user session; same-origin JSON mutations. Subscription-tier account limits; Pro/PAYG unlimited, service/security limits remain.' },
		steps: ['Negotiate api.lopu-reminders 1.1.0 on this origin.', 'Ask Lopu to create a reminder or POST a schedule.', 'Use the returned ID and nextRunAt receipt; manage it in Settings → Notifications.'],
		requestExamples: [{ name: 'Pause', description: 'Pause your own reminder.', method: 'POST', body: { op: 'set-enabled', id: 'your-reminder-id', enabled: false } }],
		responseExamples: [{ status: 200, description: 'Your schedules.', body: { ok: true, ownerId: 'user-id', reminders: [] } }]
	}),
	endpoint({
		id: 'notifications-test', contractVersion: '1.2.0', featureVersion: '1.2.0', group: 'notifications', title: 'Send a test notification',
		endpoint: '/api/v1/notifications/test', methods: ['POST'],
		summary: 'Send a fixed notification example to the signed-in account only.',
		detail: 'POST preset quiet, normal, urgent, rich or image, with optional registered notification type (default lopu-reminder). Fixed safe title/body/rich text/image; no caller-provided content, recipient or external URL. Quiet maps to passive without sound; normal to active; urgent to time-sensitive, not Critical. Rich text and a local illustration render in Thingtime; native banners use plain text. Notification preferences are honoured. saved means durable history insertion, not proof a physical device displayed it. Response includes id or null and a status message. No email is sent.',
		auth: { mode: 'session-or-bearer', description: 'Full live first-party user only, same-origin JSON, subscription-tier mutation limit. Scoped app/Watch credentials cannot send tests.' },
		steps: ['Negotiate api.notifications-test 1.2.0.', 'Select a test in Settings → Notifications.', 'Inspect the optional push report (status, attempted, accepted, rejected, platform counts and sanitized reasons), then check your physical device. Apple acceptance does not prove a displayed banner.'],
		requestExamples: [{ name: 'Urgent test', description: 'Time-sensitive sample to yourself.', method: 'POST', body: { preset: 'urgent' } }],
		responseExamples: [{ status: 200, description: 'Muted by user settings.', body: { ok: true, saved: false, id: null, message: 'This notification is muted by your notification preferences.' } }]
	}),
	endpoint({
		id: 'watch-recordings', contractVersion: '1.0.0', featureVersion: '1.0.0', group: 'devices', title: 'Send a Watch recording to Lopu',
		endpoint: '/api/v1/watch/recordings', methods: ['POST'],
		summary: 'Explicitly queue an owned private recording transcript for Lopu to act on.',
		detail: 'POST op=send-to-lopu and postId after an explicit user confirmation. Requires enabled recording AI settings and ready owned private audio. Stable jobs deduplicate repeated requests. After transcription, the scheduler dispatches once into a private Lopu conversation through normal account billing, tool permissions and destructive-action confirmation checks. Ambiguous interruptions are not automatically repeated. Follow handoffStatus and handoffChatId in the recordings page. Audio is never sent to a text-only model. Does not approve sensitive actions on the user’s behalf.',
		auth: { mode: 'session-or-bearer', description: 'Paired Watch ttnode_ credential with watch.things.create; current owner and private source checks. Subscription-tier account limit.' },
		steps: ['Negotiate api.watch-recordings 1.0.0.', 'Long-press a saved recording and choose Send to Lopu.', 'Read the resulting conversation for receipts or confirmation requests.'],
		requestExamples: [{ name: 'Send recording', description: 'Queue an explicit handoff.', method: 'POST', body: { op: 'send-to-lopu', postId: 'watch-upload-your-id' } }],
		responseExamples: [{ status: 202, description: 'Accepted; processing is asynchronous.', body: { ok: true, message: 'Queued for Lopu.' } }]
	}),
	endpoint({
		id: 'capabilities',
		contractVersion: '1.2.0', featureVersion: '1.2.0',
		group: 'platform',
		title: 'API capabilities',
		endpoint: '/api/v1/capabilities',
		summary: 'Returns the origin-scoped compatibility manifest for every documented and executable Thingtime API operation.',
		detail:
			'Version 1.2.0 permits an explicit custom data authority on HTTP loopback for an Electron-managed local backend; production and development authorities still require HTTPS. Clients use this public manifest to negotiate supported API contracts before enabling optional features. Semantic api.* features are independently versioned; route.* features enumerate every active API route, including intentionally undocumented diagnostics. The manifest also declares the non-secret data/authentication environment and federation group for this origin, so aliases and previews can select the correct first-party authority without inferring it from a deployment URL. Additions are minor or patch changes and breaking changes receive a new major version.',
		auth: { mode: 'none', description: 'Public deployment metadata only: never an account, connection string, credential, or other database secret.' },
		methods: ['GET'],
		steps: ['Fetch once per origin and honour the short cache window.', 'Compare only the feature contracts a client requires.'],
		requestExamples: [{ name: 'Discover capabilities', description: 'Read the active API contract manifest.', method: 'GET' }],
		responseExamples: [
			{
				status: 200,
				description: 'Versioned capability manifest plus non-secret data authority.',
				body: {
					ok: true,
					schemaVersion: 1,
					features: { 'api.capabilities': '1.2.0', 'api.devices': '1.0.0' },
					dataEnvironment: {
						schemaVersion: 1,
						id: 'development',
						kind: 'development',
						federationId: 'development',
						authorityOrigin: 'https://dev.thingtime.com'
					}
				}
			}
		]
	}),
	endpoint({
		id: 'peers',
		contractVersion: '1.1.0',
		group: 'platform',
		title: 'Deployment peer discovery',
		endpoint: '/api/v1/peers',
		summary: 'Streams bounded, authenticated same-data-environment peer leases and accepts signed deployment announcements.',
		detail:
			'First-party deployments authenticate with a short-lived HMAC envelope plus an Ed25519 deployment signature. The signed envelope binds the stable public federationId, so production, development, and custom database authorities never gossip into each other. The receiver pins each public key to its canonical origin; every NDJSON event is independently signed. GET returns a capped NDJSON page rather than an all-peers array; POST announces one peer or starts a bounded bootstrap-plus-gossip sync. Peer records are relational, TTL-reaped control-plane rows and contain only public deployment origins, signing public keys, safe data-environment ids, and observed lease times.',
		auth: { mode: 'bearer', description: 'Deployment-to-deployment HMAC headers using THINGTIME_PEER_DISCOVERY_SECRET plus an Ed25519 signature from THINGTIME_PEER_SIGNING_PRIVATE_KEY; browser and user tokens are not accepted.' },
		methods: ['GET', 'POST'],
		steps: ['Sign the exact method, path, timestamp and raw request body.', 'GET pages NDJSON peer events with a maximum of 50 rows.', 'POST { op: "announce", origin } or a self-signed { op: "sync" }.'],
		requestExamples: [
			{ name: 'Stream one page', description: 'A trusted deployment reads a bounded peer page.', method: 'GET', query: { limit: 25 } },
			{ name: 'Announce this deployment', description: 'A trusted peer renews only its own lease.', method: 'POST', body: { op: 'announce', origin: 'https://pr-68.previews.dev.thingtime.com' } }
		],
		responseExamples: [{ status: 200, description: 'NDJSON peer events followed by a page-complete cursor.', headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } }],
		notes: ['Peer discovery is unavailable unless both private deployment credentials are configured. It never exposes users, data-plane endpoints, private keys, tokens, paths, or an unbounded peer list.']
	}),
	endpoint({
		id: 'peers-sync',
		group: 'platform',
		title: 'Advance deployment peer discovery',
		endpoint: '/api/v1/peers/sync',
		summary: 'Trusted scheduler-only, bounded peer gossip pass.',
		detail:
			'Vercel Cron invokes this production bootstrap route every five minutes with CRON_SECRET. It emits the same independently Ed25519-signed NDJSON progress records as a self-signed peer sync, advances at most one cursor page for each bounded probe set, and never returns an all-peers array. Other deployments can schedule the same route with their own CRON_SECRET.',
		auth: { mode: 'bearer', description: 'Exact CRON_SECRET bearer only; it is a deployment scheduler endpoint, not a browser or user API.' },
		methods: ['GET'],
		steps: [
			'Configure CRON_SECRET, THINGTIME_PEER_DISCOVERY_SECRET, THINGTIME_PEER_SIGNING_PRIVATE_KEY, THINGTIME_PUBLIC_ORIGIN, and THINGTIME_DATA_ENV in the deployment environment.',
			'Let the scheduler invoke the route; do not expose its credentials to clients.'
		],
		requestExamples: [{ name: 'Scheduled sync', description: 'Vercel supplies the private bearer header.', method: 'GET' }],
		responseExamples: [{ status: 200, description: 'A bounded signed NDJSON sync progression.', headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } }],
		notes: ['Vercel cron runs the production bootstrap. Preview and non-Vercel deployments need an equivalent trusted deploy hook or scheduler to join and keep renewing their lease.']
	}),
	endpoint({
		id: 'ai-waterfalls',
		group: 'ai',
		title: 'Saved AI waterfalls',
		featureVersion: '1.0.0',
		endpoint: '/api/v1/ai/waterfalls',
		methods: ['GET', 'POST'],
		summary: 'List, create and update private named AI model/endpoint configurations.',
		detail:
			'Requires a non-temporary authenticated account and x-thingtime-expected-user matching its ID (409 on account change). GET returns up to 200 owned waterfalls ordered by updatedAt descending. POST accepts {name,config,id?,updatedAt?}; id plus the last returned updatedAt updates an owned record with compare-and-set (409 on stale edits), otherwise creates a copy. Config is version 1 with up to 256 distinct endpointId/modelId/effort/speed entries. Endpoint credentials are never accepted or returned. Personal endpoint references must belong to the caller. Library edits do not change already-applied feature snapshots. The legacy default entry is allowed in the library, but each consuming feature validates compatibility before applying. Data uses separate owner-private data Things with crystal.systemType ai-waterfall-v1, normal storage accounting and existing indexes. Maximum 160 KiB request body. No new secrets or migration required.',
		auth: { mode: 'session', description: 'Signed-in account; library is owner-only.' },
		steps: [
			'Negotiate api.ai-waterfalls 1.0.0.',
			'Send the current user ID in x-thingtime-expected-user.',
			'GET the library; POST a named config to save or update it.'
		],
		requestExamples: [],
		responseExamples: [
			{ status: 200, description: 'Owned library.', body: { ok: true, waterfalls: [] } },
			{ status: 409, description: 'Account changed or edit is stale.', body: { ok: false, error: 'Reload before saving.' } }
		]
	}),
	endpoint({
		id: 'admin-peers',
		group: 'admin',
		title: 'Deployment peer explorer',
		endpoint: '/api/v1/admin/peers',
		summary: 'Returns an administrator-only, cursor-paged diagnostic projection of locally known deployment leases.',
		detail:
			'Used by Developer → Deployment peers. It reuses the signed mesh cursor bounds while returning JSON only to an authenticated administrator. It never exposes HMAC material, private keys, request signatures, or a peer traversal cursor; each row contains only origin, pinned public key, lease timestamps, and a derived active or expired status.',
		auth: { mode: 'session-or-bearer', description: 'Thingtime administrator session or bearer token.' },
		methods: ['GET'],
		steps: ['GET one bounded page (default 25, maximum 50).', 'Follow nextCursor deliberately when more diagnostic rows are needed.', 'Use the Developer → Deployment peers page for all-field filtering and grid, card, or list presentation.'],
		requestExamples: [{ name: 'Read one peer page', description: 'Administrators only.', method: 'GET', query: { limit: 25 } }],
		responseExamples: [
			{
				status: 200,
				description: 'Private diagnostic peer page.',
				body: {
					ok: true,
					peers: [
						{
							origin: 'https://thingtime.com',
							signingPublicKey: 'base64url-spki',
							firstSeenAt: '2026-08-24T00:00:00.000Z',
							lastSeenAt: '2026-08-24T00:05:00.000Z',
							expiresAt: '2026-08-24T00:15:00.000Z',
							status: 'active'
						}
					],
					nextCursor: null
				}
			}
		],
		notes: ['The browser route is intentionally separate from /api/v1/peers. It cannot participate in gossip or access a deployment signing identity.']
	}),
	...deviceEndpointDocs,
  endpoint({
    id: 'docs',
    group: 'docs',
    title: 'All API docs as Markdown',
    endpoint: '/api/docs',
    summary: 'Every Thingtime API endpoint documented in one Markdown file — made for AIs and humans alike.',
    detail:
      'GET returns text/markdown covering every endpoint in this catalog: methods, auth, summary, detail, ' +
      'steps, request/response examples, and a curl call each. If you are an AI (or a person) discovering ' +
      'the API by scanning /api* routes, fetch this once and you have the whole reference. Per-endpoint ' +
      'JSON versions also exist at <endpoint>-docs (e.g. /api/v1/things-docs), and the human-readable ' +
      'browser docs live at /docs/api. Anonymous, no auth.',
    auth: { mode: 'none', description: 'Public — documentation data.' },
    methods: ['GET'],
    steps: ['GET /api/docs and read the Markdown.'],
    requestExamples: [{ name: 'Fetch the reference', description: 'The whole API as one Markdown document.', method: 'GET' }],
    responseExamples: [{ status: 200, description: 'Markdown document.', headers: { 'Content-Type': 'text/markdown; charset=utf-8' } }]
  }),
  endpoint({
    id: 'admin-ci-control',
    group: 'admin',
    title: 'CI control dashboard snapshot',
    endpoint: '/api/v1/admin/ci',
    summary: 'Read the protected GitHub/Vercel CI entity graph and immutable status history.',
    detail:
      'Returns repositories, features, branches, pull requests, workflow runs, deployments, previews, audited dispatches, and relational ci-event history stored as protected Things. The response also reports integration readiness and freshness without exposing credentials.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET'],
    steps: ['GET with an admin session.', 'Render cached entities immediately, then reconcile in the background when freshness is stale.'],
    requestExamples: [{ name: 'Load CI control', description: 'Load up to 100 current entities per kind.', method: 'GET', query: { limit: 100 } }],
    responseExamples: [
      {
        status: 200,
        description: 'CI control snapshot.',
        body: {
          ok: true,
          dashboard: {
            pullRequests: [{ kind: 'ci-pull-request', number: 190, status: 'conflicting' }],
            workflowRuns: [{ kind: 'ci-workflow-run', runId: 31303934385, status: 'in_progress' }],
            events: [{ kind: 'ci-event', eventType: 'workflow_run', statusTo: 'in_progress' }]
          },
          integration: {
            repository: 'lopugit/thingtime',
            controlPlaneRef: 'github-actions',
            githubAppConfigured: true,
            providerRouterConfigured: true,
            vercelRunnerConfigured: true,
            vercelRunnerReady: true,
            vercelRunnerMissing: []
          }
        }
      },
      { status: 403, description: 'Not an admin.', body: { ok: false, error: 'Admins only' } }
    ]
  }),
  endpoint({
    id: 'admin-ci-dispatch',
    group: 'admin',
    title: 'Dispatch a CI control-plane workflow',
    endpoint: '/api/v1/admin/ci/dispatch',
    summary: 'Dispatch one allowlisted GitHub Actions workflow and write an immutable audit event.',
    detail:
      'Admins can request the resolver, stack rebaser, promoters, sync, Web CI, or Electron release. Workflow names and inputs are server-allowlisted; arbitrary workflow paths and secret-bearing inputs are rejected. GitHub App installation credentials remain server-only.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
		steps: [
			'Choose an allowlisted workflow and target ref.',
			'POST optional allowlisted inputs.',
			'Follow the returned dispatch id in /api/v1/admin/ci.'
		],
    requestExamples: [
      {
        name: 'Retry conflict resolution',
        description: 'Ask the develop listener to resolve one exact PR using the github-actions control plane.',
        method: 'POST',
        body: { workflow: 'resolve-conflicts', ref: 'develop', inputs: { pr_number: '190' } }
      }
    ],
    responseExamples: [
      {
        status: 202,
        description: 'GitHub accepted the dispatch.',
        body: { ok: true, dispatchId: 'ci-example', workflowFile: 'resolve-pr-conflicts.yml', ref: 'develop', controlPlaneRef: 'github-actions' }
      },
			{
				status: 502,
				description: 'GitHub could not accept the request.',
				body: { ok: false, error: 'The workflow could not be dispatched. Check the GitHub App integration and try again.' }
			}
    ]
  }),
  endpoint({
    id: 'ci-stack-completion', group: 'integrations', title: 'Complete one stack AI attempt',
    endpoint: '/api/v1/integrations/ci/stack-completion', featureVersion: '1.0.0',
    summary: 'Run one immutable stack endpoint/model attempt without releasing its credential.',
    detail: 'Requires HMAC SHA-256 over canonical JSON in x-thingtime-ci-signature, a fresh nonce, trusted workflow identity, and an active GitHub run whose title binds the durable featureStackRunId. The latest saved stack must still permit execution. Endpoint/model configuration and owner are loaded only from the immutable dispatch. Rechecks connection ownership and HTTPS allowlists, refuses redirects, and returns unavailable=true only for eligible provider availability failures. Request fields: repository, workflowRef, runId, runAttempt, nonce, requestedAt, featureStackRunId, index, prompt (120000 characters maximum). Never accepts endpoints or keys from the runner. Each request invokes one position; the trusted runner advances on unavailable=true only.',
    auth: { mode: 'none', description: 'Protected CI HMAC, replay claim and live run authorization.' }, methods: ['POST'],
    steps: ['Negotiate api.ci-stack-completion 1.0.0 on the selected Thingtime origin.', 'Sign canonical JSON and POST one attempt from an active immutable stack run.'],
    requestExamples: [], responseExamples: [{ status: 503, description: 'Selected provider is unavailable; caller may advance.', body: { ok: false, unavailable: true } }]
  }),
  endpoint({
    id: 'admin-ci-stack-chat', group: 'admin', title: 'Ask Lopu about a Feature Stack run',
    endpoint: '/api/v1/admin/ci/stacks/chat', featureVersion: '1.0.0', methods: ['GET', 'POST'],
    summary: 'Read the latest 50 run questions/replies or enqueue a status question for its live GitHub Actions responder.',
    detail: 'Admin-only, private/no-store. GET requires runId and returns supported, online, active, lastSeenAt, workflowRunId and messages in chronological order. POST requires runId, requestId (UUID) and question (1–2000 characters); retries reuse the same UUID and exact text. The server binds to the stored current stack dispatch, requires a fresh responder check-in, rate-limits questions, redacts credential-like text and stores bounded relational ci-stack-chat-message records for 90 days. All CI admins can see the conversation. Questions are status-only: they do not grant permission to change code, run commands, merge or restart. Old controllers cannot receive chat.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    steps: ['Negotiate api.admin-ci-stack-chat >= 1.0.0 on the selected origin.', 'Read the exact saved run ID and responder status.', 'Submit once; retry uncertain delivery with the same message ID.', 'Refresh replies; distinguish queued, answering, answered and failed.'],
    requestExamples: [{ name: 'Ask about a run', description: 'Ask the live status responder.', method: 'POST', body: { runId: 'feature-stack-run-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', question: 'What is blocking the main target?' } }],
    responseExamples: [{ status: 202, description: 'Question stored or idempotently replayed.', body: { ok: true, message: { id: 'ci-stack-chat-example', status: 'queued' } } }]
  }),
  endpoint({
    id: 'integrations-ci-chat', group: 'admin', title: 'Poll the Feature Stack run chat mailbox',
    endpoint: '/api/v1/integrations/ci/chat', featureVersion: '1.0.0', methods: ['POST'],
    summary: 'The trusted run responder advertises availability, leases one question and returns its answer.',
    detail: 'Requires HMAC of the exact JSON with THINGTIME_CI_ROUTER_SECRET. Body includes repository, runId, workflowRunId, runAttempt, at (within 60 seconds), available and optional reply {id, lease, status: answered|failed, answer}. Maximum body 32 KiB, answer 8000 characters. Exact stored dispatch/run identity and monotonic attempts are enforced; four-minute leases prevent duplicate answers, expired claims retry at most twice. available=false marks the responder offline and claims no work. Response returns message:null or one leased question with up to four previous answered exchanges. Private/no-store. The worker must negotiate this feature before sending requests.',
    auth: { mode: 'none', description: 'Server-to-server HMAC via X-Thingtime-CI-Signature.' },
    steps: ['Negotiate api.integrations-ci-chat >= 1.0.0.', 'Sign the exact bounded body and check the current run mailbox.', 'Generate an answer with no tools using only sanitized job and PR facts.', 'Return the same lease and reply on retries.'],
    requestExamples: [], responseExamples: [{ status: 200, description: 'No pending question.', body: { ok: true, message: null } }]
  }),
  endpoint({
    id: 'admin-ci-feature-stacks',
    group: 'admin',
    title: 'Manage saved Feature Stacks',
    endpoint: '/api/v1/admin/ci/stacks',
    featureVersion: '1.4.0',
    summary: 'Save, edit, list, run, pause, stop, restart, and archive reusable multi-target Feature Stacks.',
    detail:
      'Saved stacks are protected system Things. Optional modelWaterfall is a version-1 AI endpoint/model configuration with ordered entries (endpointId, modelId, effort, speed); null inherits shared routing, omission preserves the saved choice. Custom endpoint references must belong to the saving/running admin. Each run freezes its selection. Their ordered source pull requests and target branches are relational ci-feature-stack-entry Things, while each bounded run-history row is a relational ci-dispatch linked to the exact GitHub workflow run. GET includes a bounded stack-specific event stream so progress heartbeats remain visible even when unrelated repository activity exceeds the general dashboard event window. POST run reloads live PR metadata, safely omits sources that have already closed, merged, or become drafts, preserves the order of every remaining live source, and creates the immutable target-aware controller plan and durable run identity at execution time. Pause and stop cancel only the exact active linked workflow while preserving the saved definition and history; restart cancels active compute before dispatching a fresh immutable run.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: ['GET all saved stacks.', 'POST save to create or edit a stack.', 'POST run or restart to dispatch a current live plan.', 'POST pause or stop to cancel exact active compute while preserving history, or delete to archive it.'],
    requestExamples: [
      { name: 'Save a stack', description: 'Sources and targets have no product-imposed count cap.', method: 'POST', body: { action: 'save', name: 'Search + Actions', sourcePrNumbers: [427, 486], targets: ['main', 'github-actions'], autoDecideBranches: true } },
      { name: 'Run a stack', description: 'Run the latest saved revision.', method: 'POST', body: { action: 'run', id: 'ci-feature-stack-example' } },
      { name: 'Pause a stack', description: 'Cancel active compute and preserve the saved definition for restart.', method: 'POST', body: { action: 'pause', id: 'ci-feature-stack-example' } },
      { name: 'Restart a stack', description: 'Cancel an active run if necessary and dispatch a fresh immutable plan.', method: 'POST', body: { action: 'restart', id: 'ci-feature-stack-example' } }
    ],
    responseExamples: [{ status: 200, description: 'Redacted saved stack configuration with bounded workflow and progress-event history.', body: { ok: true, stacks: [{ id: 'ci-feature-stack-example', name: 'Search + Actions', sourcePrNumbers: [427, 486], targets: ['main', 'github-actions'], autoDecideBranches: true, status: 'saved', runs: [{ id: 'ci-dispatch-example', runId: 'feature-stack-run-example', status: 'success', workflowRunId: 123, url: 'https://github.com/lopugit/thingtime/actions/runs/123' }] }], events: [{ id: 'ci-event-example', parentId: 'ci-dispatch-example', eventType: 'feature_stack_progress', statusTo: 'in_progress', occurredAt: '2026-09-01T00:10:00.000Z', data: { message: 'Lopu progress: 1 active, 0 queued, 0/1 finished.', progressPercent: 45 } }] } }]
  }),
  endpoint({
    id: 'admin-ci-deployment-profiles', group: 'admin', featureVersion: '1.1.0', contractVersion: '1.1.0',
    title: 'Manage deployment profiles', endpoint: '/api/v1/admin/ci/deployment-profiles', methods: ['GET', 'POST'],
    summary: 'List, add and edit Vercel publication targets in the home database.',
    detail: 'GET returns profiles with individual revisions. POST saves one non-secret profile with an expectedRevision (null creates, stale writes return 409). Profile IDs and immutable team/project IDs are unique. Only the legacy profile controls the established production publisher. Parallel profiles require an exact HTTPS vercel.app base alias. Optional pilotLanes enrolls production, development and preview separately on this authority; absence retains legacy preview-only behavior. Production enrollment grants a project access to production data only when independently saved on the production authority. Disabling stops future publication. No domains or credentials are moved by this endpoint.',
    auth: { mode: 'session', description: 'Requires an administrator. POST also requires JSON and X-Thingtime-Expected-Actor.' },
    steps: ['Negotiate the capability at the selected origin.', 'Read profiles, then submit one profile and its expected revision.'],
    requestExamples: [{ name: 'Read profiles', description: 'Read current destinations.', method: 'GET' }],
    responseExamples: [{ status: 200, description: 'Fresh installation with no saved overrides.', body: { ok: true, profiles: [] } }]
  }),
  endpoint({
    id: 'integration-ci-deployment-profiles', group: 'integrations', featureVersion: '1.1.0', contractVersion: '1.1.0',
    title: 'Read publication targets for the protected deployment controller', endpoint: '/api/v1/integrations/ci/deployment-profiles', methods: ['POST'],
    summary: 'Return fresh deployment profiles using a signed controller read.',
    detail: 'Sign raw JSON with the CI router HMAC. The purpose must be deployment-profiles, ref github-actions, repository the configured repository, and requestedAt within ten minutes. Returns metadata only. Consumers must preserve all deployments when policy is unavailable.',
    auth: { mode: 'none', description: 'Requires a valid X-Thingtime-CI-Signature.' },
    steps: ['Negotiate this feature at the trusted controller origin.', 'Sign and POST the fresh request.'],
    requestExamples: [{ name: 'Read deployment profiles', description: 'Sign this body with a current timestamp.', method: 'POST', body: { purpose: 'deployment-profiles', ref: 'github-actions', repository: 'lopugit/thingtime', requestedAt: '2026-11-21T00:00:00Z' } }],
    responseExamples: [{ status: 200, description: 'No publisher overrides configured.', body: { ok: true, repository: 'lopugit/thingtime', profiles: [] } }]
  }),
  endpoint({
    id: 'admin-ci-preview-retention', contractVersion: '1.0.1', featureVersion: '1.0.1', group: 'admin',
    title: 'Configure Vercel preview retention and PR liveliness', endpoint: '/api/v1/admin/ci/preview-retention', methods: ['GET', 'POST'],
    summary: 'Read or revision-guardedly save the home-plane preview cleanup policy.',
    detail: 'Admin-only, private/no-store. GET returns policy and revision. POST takes policy and expectedRevision (null for first save); stale saves return 409. Version 1 policy includes enabled, noOpenPrGraceHours, pruneSupersededOpenPr, supersededGraceHours and inactivePullRequestDays (null disables inactivity). Whole nonnegative hours and positive whole days are required. Defaults enable orphan cleanup with zero grace, retain active-PR snapshots, and disable inactivity expiry. Inactivity uses GitHub PR updated_at and expires all its previews without closing the PR. Production, stable/gateway deployments, protected aliases and unrelated resources remain protected. Missing/invalid stored policy returns 503 unavailable (not a caller form error); invalid submitted policy returns 400. Storage fails closed and never serves cached cleanup authority.',
    auth: { mode: 'session', description: 'Requires a current admin session.' },
    steps: ['Negotiate api.admin-ci-preview-retention 1.0.0.', 'Read current revision.', 'Save the complete policy with expectedRevision.'],
    requestExamples: [{ name: 'Pause cleanup', description: 'Retain the other rules while disabling deletion.', method: 'POST', body: { expectedRevision: null, policy: { version: 1, enabled: false, noOpenPrGraceHours: 0, pruneSupersededOpenPr: false, supersededGraceHours: 24, inactivePullRequestDays: null } } }],
    responseExamples: [{ status: 200, description: 'Saved policy and revision.', body: { ok: true, policy: { version: 1, enabled: false, noOpenPrGraceHours: 0, pruneSupersededOpenPr: false, supersededGraceHours: 24, inactivePullRequestDays: null }, revision: 'saved-revision' } }]
  }),
  endpoint({
    id: 'integration-ci-preview-retention', contractVersion: '1.0.0', featureVersion: '1.0.0', group: 'integrations',
    title: 'Read the protected preview controller policy', endpoint: '/api/v1/integrations/ci/preview-retention', methods: ['POST'],
    summary: 'Read the fresh non-secret policy using the protected CI router HMAC.',
    detail: 'Private/no-store read only. Sign the raw JSON with THINGTIME_CI_ROUTER_SECRET using x-thingtime-ci-signature: sha256=<HMAC-SHA256>. Body repository must equal the configured repository, ref must be github-actions, requestedAt must be within ten minutes. Returns ok, repository and policy only. No secrets or audit metadata. Policy errors return 503 and callers must preserve all deployments. Consumers negotiate the exact selected origin and api.integration-ci-preview-retention 1.0.0 before this read.',
    auth: { mode: 'none', description: 'Requires x-thingtime-ci-signature HMAC authentication with the protected CI router secret.' },
    steps: ['Negotiate api.integration-ci-preview-retention 1.0.0.', 'Sign and POST a fresh repository/ref request.', 'Validate the full policy; preserve deployments on any refusal or invalid result.'],
    requestExamples: [{ name: 'Read policy', description: 'Sign this exact JSON with a current timestamp.', method: 'POST', body: { repository: 'lopugit/thingtime', ref: 'github-actions', requestedAt: '2026-10-30T00:00:00.000Z' } }],
    responseExamples: [{ status: 200, description: 'Fresh shared policy.', body: { ok: true, repository: 'lopugit/thingtime', policy: { version: 1, enabled: true, noOpenPrGraceHours: 0, pruneSupersededOpenPr: false, supersededGraceHours: 24, inactivePullRequestDays: null } } }]
  }),
  endpoint({
    id: 'admin-ci-previews',
    contractVersion: '2.0.0',
    group: 'admin',
    title: 'Manage opt-in PR preview environments',
    endpoint: '/api/v1/admin/ci/previews',
    featureVersion: '2.0.0',
    summary: 'Store exact-SHA Develop and Production/Main preview choices and dispatch the protected github-actions publisher.',
    detail:
      'This admin-only endpoint validates a live, open, non-draft pull request from the configured repository, stores independent Develop and Production/Main switches, then sends the full selected set through the installed GitHub App to the protected github-actions branch. The product server never receives or uses a Vercel deployment credential. Protected controller code authenticates the App sender, revalidates the exact live ref and SHA, immediately writes one GitHub Actions-owned marker comment with every expected persistent URL and estimated ready time, and builds each selected environment on GitHub without environment secrets. Only validated prebuilt output reaches the credentialed publisher. The same comment receives each immutable snapshot URL and terminal status; READY receipts move only that environment\'s PR-scoped alias. Production enabling requires an explicit acknowledgement, automatic domain assignment stays disabled, primary domains never move, and disable/close cleanup is limited to controller-marked resources.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
    steps: [
      'Select a same-repository open pull request.',
      'Enable develop, production, or both; acknowledge production-environment access when enabling production.',
      'Follow the immediate estimate and then each URL pair in the single updated PR comment and the signed webhook status in CI Control.'
    ],
    requestExamples: [
      {
        name: 'Enable a develop preview',
        description: 'Build the exact current PR head with the develop Custom Environment.',
        method: 'POST',
        body: { prNumber: 496, environment: 'develop', enabled: true }
      },
      {
        name: 'Enable a production-environment preview',
        description: 'Explicitly allow this trusted PR to run with production environment values without assigning production domains.',
        method: 'POST',
        body: { prNumber: 496, environment: 'production', enabled: true, acknowledgeProductionData: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Policy stored and its complete environment set dispatched to the protected github-actions controller.',
        body: { ok: true, policy: { prNumber: 496, develop: true, production: true }, controller: { status: 'dispatched', controllerRef: 'github-actions', environments: ['develop', 'production'] }, expectedEnvironments: ['develop', 'production'] }
      },
      { status: 409, description: 'The PR is not a trusted live source, acknowledgement is absent, or the GitHub App could not dispatch the protected controller.', body: { ok: false, error: 'Preview policy could not be updated' } }
    ]
  }),
  endpoint({
    id: 'admin-ci-credentials',
    group: 'admin',
    title: 'Manage the ordered Lopu credential waterfall',
    endpoint: '/api/v1/admin/ci/credentials',
    featureVersion: '3.1.0',
    summary: 'Store, rotate, enable, delete, and reorder named AI-platform credentials without exposing their values.',
    detail:
      'Credential values are AES-256-GCM encrypted with THINGTIME_ADMIN_VAULT_KEY and are write-only from the browser. Each entry has a built-in or custom AI platform label; GET and every mutation response contain redacted metadata only. Lopu requests the ordered compatible platform subset from the vault at run time, so GitHub needs one stable router secret instead of one repository secret per account. At most 128 entries are stored. Anthropic and Claude entries accept only Claude Code OAuth tokens; API keys are rejected. Claude and CI share this store. The same-origin admin import-configured-openai action copies only this deployment’s OPENAI_API_KEY into an enabled OpenAI entry named OPENAI_THINGTIME_API_KEY. It is create-only, retries preserve existing entries, and no secret is returned.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: [
      'GET the redacted ordered list.',
      'POST create, rotate, set-enabled, reorder, or delete.',
      'Use Admin System Secure Vault to manage the order without copying values back into the browser.'
    ],
    requestExamples: [
      { name: 'Import the server OpenAI key', description: 'Requires same-origin POST. Never returns the environment value or overwrites an existing entry.', method: 'POST', body: { action: 'import-configured-openai' } },
      { name: 'Add a named AI account', description: 'The platform may be built-in or custom; the value is accepted once and never returned.', method: 'POST', body: { action: 'create', name: 'Thingtime Claude', platform: 'Anthropic', value: '<oauth-token>', enabled: true } },
      { name: 'Reorder the waterfall', description: 'Every stored id must appear exactly once.', method: 'POST', body: { action: 'reorder', order: ['lopu_credential_first', 'lopu_credential_second'] } }
    ],
    responseExamples: [
      { status: 200, description: 'Redacted metadata.', body: { ok: true, vaultConfigured: true, credentials: [{ id: 'lopu_credential_first', name: 'Thingtime Claude', platform: 'Anthropic', credentialType: 'claude-code-oauth-token', priority: 0, enabled: true }] } },
      { status: 403, description: 'Not an admin.', body: { ok: false, error: 'Admins only' } }
    ]
  }),
  endpoint({
    id: 'admin-ci-automations',
    group: 'admin',
    title: 'Set a CI automation execution provider',
    endpoint: '/api/v1/admin/ci/automations',
    summary: 'Enable or disable one allowlisted automation and choose GitHub-hosted Actions or Vercel Sandbox compute.',
    detail:
      'Stores one protected ci-automation Thing per allowlisted workflow. Vercel execution keeps the reviewed workflow definition on the protected github-actions branch and runs its Linux jobs on a short-lived Vercel Sandbox registered as a uniquely labelled GitHub self-hosted runner. Unsupported workloads remain locked to GitHub.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
    steps: ['Choose an allowlisted workflow.', 'Choose github-actions or vercel-sandbox.', 'POST the policy and inspect the resulting audit event in CI Control.'],
    requestExamples: [
      {
        name: 'Run the conflict resolver on Vercel',
        description: 'Future automatic and manual resolver runs route through Vercel Workflow and Sandbox.',
        method: 'POST',
        body: { workflow: 'resolve-conflicts', executionProvider: 'vercel-sandbox', enabled: true }
      }
    ],
    responseExamples: [
      { status: 200, description: 'Policy updated.', body: { ok: true, policy: { key: 'resolve-conflicts', executionProvider: 'vercel-sandbox', enabled: true } } },
      { status: 409, description: 'Provider unsupported for this workflow.', body: { ok: false, error: 'This automation requires a GitHub-hosted runner' } },
      {
        status: 409,
        description: 'Vercel provider setup is incomplete.',
        body: {
          ok: false,
          error: 'Vercel Sandbox is not ready. Complete the GitHub App, provider router, and Vercel runtime setup first.',
          missing: ['THINGTIME_GITHUB_APP_PRIVATE_KEY']
        }
      }
    ]
  }),
  endpoint({
    id: 'chatgpt-mcp', contractVersion: '2.2.1', featureVersion: '2.2.1',
    group: 'integrations',
    title: 'ChatGPT MCP gateway',
    endpoint: CHATGPT_MCP_PATH,
    summary: 'A streamable HTTP Model Context Protocol gateway for ChatGPT and Codex.',
    detail:
      'Implements MCP tools plus prompts, account-scoped resources, and a sandboxed review UI for connected Thingtime accounts. Version 2 adds account-scoped confirmation preferences and removes the connector mutation byte/count/depth admission caps. Large plans may be uploaded as immutable text fragments, then reviewed in pages; compact signed receipts reference encrypted server-side previews and are single-use. Per-request hosting constraints and the underlying Things write contract still apply. `login_thingtime` is an anonymous bootstrap that maps @Thingtime login to a successful MCP tool response carrying `mcp/www_authenticate`; the invoking ChatGPT or Codex host then owns the OAuth browser, PKCE exchange, registered callback, and credentials for subsequent requests in the same task. Reporting tools advertise `agents.report`; an explicit same-origin account lacking it, or `login_thingtime` with `accountId` and `requiredScopes`, returns `mcp/www_authenticate` with `insufficient_scope`. Verify the owner and origin before retrying with the new account ID. `list_thingtime_accounts` maps @Thingtime list accounts to safe multi-account metadata. The read surface includes exact single/batch IDs, target-specific comments, browse/search, schema discovery and validation, relationship/thread traversal, ACL-aware change polling, history, and workflows. Composed writes must produce a signed before/after preview first; apply rechecks token scopes and optimistic updatedAt preconditions, stops after the first failed operation, and persists an honest encrypted receipt and separate undo plan. Thingtime Capability data Things compile only the registered create/update/delete grammar with explicit input placeholders — no arbitrary URLs, API paths, database queries, or code. tools/list, prompts/list, resources/list, static UI/contract resources, and the login bootstrap are public metadata/control surfaces and never return account data. Every account/data tool and account-scoped resource requires a revocable MCP-only bridge token; underlying scoped PATs stay AES-256-GCM encrypted in one origin-bound connection record. Discovery begins at /.well-known/oauth-protected-resource and the semantic capability manifest lives at /.well-known/thingtime-chatgpt-capabilities.json.',
    auth: { mode: 'bearer', description: 'OAuth 2.1 ChatGPT bridge Bearer token for account/data tools. tools/list and login_thingtime are public; unauthenticated login returns a tool-level MCP OAuth challenge without failing the HTTP transport.' },
    methods: ['POST'],
    steps: [
      'Discover protected-resource metadata and complete the authorization-code flow with S256 PKCE.',
      'POST JSON-RPC initialize, tools/list, prompts/list, resources/list, resources/read, and tools/call requests to this endpoint.',
      'Review cards use the versioned UI resource and the MCP Apps ui/initialize handshake before ui/notifications/initialized and host tools/call; the old resource URI remains readable for historical callers.',
      'Use get_thingtime_thing or get_thingtime_things for known IDs and list_thingtime_comments for a known target; reserve list/search for discovery.',
      'Read the selected account confirmation preferences. For composed writes, preview the complete plan, review its diff, obtain confirmation when the effective policy requires it, then apply the exact signed receipt. Host approval requirements remain independent.'
    ],
    requestExamples: [
      {
        name: 'List tools',
        description: 'MCP JSON-RPC discovery after initialize.',
        method: 'POST',
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Public tool metadata, including each tool’s OAuth requirement and precise action annotations.',
        body: { jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'login_thingtime', securitySchemes: [{ type: 'noauth' }, { type: 'oauth2', scopes: ['thingtime'] }], annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } }, { name: 'get_thingtime_thing', securitySchemes: [{ type: 'oauth2', scopes: ['thingtime'] }], annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }] } }
      },
      {
        status: 200,
        description: 'Tool-level OAuth challenge returned by login_thingtime so the invoking host can authenticate without a transport error.',
        body: { jsonrpc: '2.0', id: 1, result: { isError: true, _meta: { 'mcp/www_authenticate': ['Bearer resource_metadata="https://thingtime.com/.well-known/oauth-protected-resource", error="invalid_token", error_description="A Thingtime connection is required"'] } } }
      }
    ],
    notes: [
      'This route does not proxy arbitrary URLs or generic Thingtime API paths. Endpoint origins and operations are explicitly allowlisted.',
      'The capability manifest independently versions MCP, OAuth, connections, read/write Things, schemas, relationships, previews, resources, history, workflows, UI, changes, and Capability Things. It maps every executable tool and MCP method to its owning feature.',
      'resources/subscribe is deliberately advertised as false: list_thingtime_changes is the compatible bounded polling contract, and MCP mutation deletions remain visible through encrypted history receipts.'
    ]
  }),
  endpoint({
    id: 'chatgpt-oauth-authorize', contractVersion: '1.5.0', featureVersion: '1.5.0',
    group: 'integrations',
    title: 'ChatGPT OAuth authorization',
    endpoint: CHATGPT_AUTHORIZE_PATH,
    summary: 'First-party SSO connection page for one or more scoped Thingtime accounts.',
    detail:
      'GET is the OAuth 2.1 authorization endpoint. It requires response_type=code, a configured ChatGPT client ID, or a bounded Codex CIMD/DCR client ID, its matching registered callback, resource equal to this origin’s MCP endpoint, state, and an S256 PKCE challenge. The issuer-bound Codex client `https://chatgpt.com/oauth/codex/client.json` and Claude Code client `https://claude.ai/oauth/claude-code-client-metadata` use `http://127.0.0.1:<port>/callback` or `http://localhost:<port>/callback`, the callbacks their pinned Client ID Metadata Documents publish. A dynamically registered client may also return to an exact registered ChatGPT connector or Claude callback. The callback includes the exact discovery issuer. The `thingtime` scope is mandatory; clients may additionally request `offline_access` for rotating refresh credentials and an advertised independent permission such as `agents.report`. For an independent permission, the consent page shows the requested access and exact signed-in account, with its access rules open and Full things access ticked so the replacement connection keeps Things access unless the person unticks it. A new connection grants only the displayed permissions and the ticked access rules. `intent=prepare` checks the owner without minting a credential; the explicit approval is bound to that live browser session and one authorization request. Cancel returns OAuth `access_denied`. An accepted request returns a code, and only the verified token exchange mints the scoped credential. The ordinary first-party page first uses the existing Thingtime SSO handoff: a signed-in account receives a generated, revocable, non-expiring personal access token with the `things` (read/write all) and independent `agents.report` (private agent reporting) scopes and unrestricted visibility. The token is named `Thingtime MCP · <app> · @<username>`, where the app is identified from a pinned client ID or an exact callback only that app receives (Claude Code, Claude desktop, Claude, Codex or ChatGPT); other clients use their registered `client_name` as an unverified label, or `MCP app`. The page names the connecting app only when it is verified this way. The generated token is returned only to the same-origin page, then encrypted before the connection bundle is persisted; it never enters ChatGPT, Codex, a redirect, OAuth code, or a chat transcript. Advanced settings are open by default and show both default scopes ticked, with the capabilities full access already includes ticked and locked. They can narrow scopes, remove agents.report, regenerate the generated token (Connect regenerates it automatically when the ticked rules changed) (revoking the prior generated token), edit the primary token, or add a manually supplied scoped token for another approved endpoint. POST `intent=prepare` is the same-origin SSO preparation request; ordinary POST submits the encrypted account bundle and redirects only a five-minute single-use authorization code to the approved callback.',
    auth: { mode: 'none', description: 'OAuth public-client request. The first-party page authenticates the account with Thingtime SSO and generates the default scoped credential server-side.' },
    methods: ['GET', 'POST'],
    steps: [
      'Let ChatGPT, Codex or Claude open this endpoint with its OAuth parameters and sign in with the existing Thingtime SSO page when prompted.',
      'Review the default read/write-all connection with private agent reporting in the open Advanced settings, untick any access rule to narrow it, or add another approved account.',
      'The page sends an explicit completion request, reports any server-side error in place, then deliberately navigates to the registered callback with a short-lived code and original state.'
    ],
    requestExamples: [
      {
        name: 'Open the OAuth connection page',
        description: 'ChatGPT uses a random state and S256 PKCE challenge.',
        method: 'GET',
        query: {
          response_type: 'code',
          client_id: 'https://chatgpt.com',
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          resource: 'https://thingtime.com/api/v1/integrations/chatgpt/mcp',
          code_challenge: '<S256-challenge>',
          code_challenge_method: 'S256',
          state: '<random-state-at-least-16-characters>',
          scope: 'thingtime offline_access'
        }
      }
    ],
    responseExamples: [
      { status: 200, description: 'First-party SSO connection page. It prepares the default encrypted read/write-all account without exposing a token in the client host or chat.', headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      { status: 200, description: 'The explicit completion request returns the exact registered callback URL only after validating and encrypting the selected account; the page then navigates there with code, state, and issuer.' },
      { status: 302, description: 'Legacy form submission redirects to the ChatGPT callback with code, state, and issuer.' },
      { status: 400, description: 'Invalid OAuth request or account form.', body: 'An HTML error page with no credentials echoed.' }
    ]
  }),
  endpoint({
    id: 'chatgpt-oauth-register', contractVersion: '1.3.0', featureVersion: '1.3.0',
    group: 'integrations',
    title: 'ChatGPT OAuth dynamic client registration',
    endpoint: CHATGPT_DYNAMIC_CLIENT_REGISTRATION_PATH,
    summary: 'Register a bounded public client for an exact loopback, ChatGPT, Claude, or first-party relay callback.',
    detail:
      'OAuth Dynamic Client Registration is a compatibility path for Codex clients that do not yet support ChatGPT Client ID Metadata Documents, ChatGPT developer apps, and Claude clients whose callback is not in a pinned CIMD. The endpoint accepts one to eight redirect URIs, each an exact http://127.0.0.1:<port>/callback loopback, one of ChatGPT’s exact connector callbacks, one of Claude’s exact callbacks (`claude://claude.ai/mcp-auth-callback/sdk` for the Claude desktop app, `https://claude.ai/api/mcp/auth_callback` or `https://claude.com/api/mcp/auth_callback` for Claude’s hosted connectors), or a first-party short-lived relay callback. It returns a signed opaque public client ID and never accepts any other custom scheme, localhost alias, web URL, query, fragment, or credentialed redirect. The resulting client remains bound to those same registered redirect URIs during authorization-code exchange. Optional scope metadata is validated and defaults to `thingtime offline_access`. An optional `client_name` is cleaned of control and format characters, bounded to 48 characters, signed into the client ID and echoed back; it only labels the connection for clients Thingtime cannot identify from a pinned client ID or exact callback, and is never presented as a verified app.',
    auth: { mode: 'none', description: 'Public-client registration is safe because every accepted callback is an exact local loopback URL or a fixed first-party ChatGPT, Claude, or Thingtime callback, and PKCE S256 binds every code to the client that started the flow.' },
    methods: ['POST'],
    steps: ['Register exact loopback callbacks before authorization.', 'Use the returned opaque client_id for the matching authorization-code flow.', 'Discard the client ID when the local client no longer needs the connection.'],
    requestExamples: [
      {
        name: 'Register a Codex loopback client',
        description: 'The client supplies its exact ephemeral local callback before authorization.',
        method: 'POST',
        body: { redirect_uris: ['http://127.0.0.1:49152/callback/thingtime_mcp_AbC123'], token_endpoint_auth_method: 'none' }
      }
    ],
    responseExamples: [
      { status: 201, description: 'A signed public client ID bound to the supplied loopback callback.', body: { client_id: '<signed-opaque-client-id>', redirect_uris: ['http://127.0.0.1:49152/callback/thingtime_mcp_AbC123'], token_endpoint_auth_method: 'none' } },
      { status: 400, description: 'The client attempted an unsupported redirect URI.' }
    ]
  }),
  endpoint({
    id: 'chatgpt-oauth-relay',
    group: 'integrations',
    title: 'ChatGPT OAuth mobile relay',
    endpoint: CHATGPT_OAUTH_RELAY_PATH,
    summary: 'One-time first-party relay for completing a Codex OAuth login from another device.',
    detail:
      'POST creates a five-minute handoff with an opaque callback URL and a separate polling secret. After the user completes the Thingtime connection page on mobile, GET records the PKCE-bound authorization response without exposing it in the success page. Only the helper holding the polling secret can retrieve that response and forward it to Codex’s OAuth listener.',
    auth: { mode: 'none', description: 'The handoff identifier is random and the polling response additionally requires a separate 256-bit secret.' },
    methods: ['GET', 'POST'],
    steps: ['Create a one-time relay from the remote Codex helper.', 'Open the returned authorization URL on mobile or scan its QR code.', 'The helper polls with its private secret and forwards the response to Codex for the normal PKCE exchange.'],
    requestExamples: [],
    responseExamples: [
      { status: 201, description: 'A short-lived handoff for the local helper.', body: { handoffId: '<opaque-id>', pollToken: '<private-helper-secret>', callbackUrl: 'https://thingtime.com/api/v1/integrations/chatgpt/oauth/relay?handoff=<opaque-id>' } },
      { status: 200, description: 'A pending or completed relay response.', body: { status: 'pending' } },
      { status: 401, description: 'Polling secret is missing or invalid.', body: { error: 'unauthorized' } }
    ]
  }),
  endpoint({
    id: 'chatgpt-oauth-token', contractVersion: '1.1.0', featureVersion: '1.1.0',
    group: 'integrations',
    title: 'ChatGPT OAuth token exchange',
    endpoint: CHATGPT_TOKEN_PATH,
    summary: 'Exchange an OAuth code or rotate a refresh credential for an MCP-only bridge credential.',
    detail:
      'For `grant_type=authorization_code`, POST code, client_id, redirect_uri, resource, and code_verifier. The code is one-use and bound atomically to the exact client, callback, resource, and S256 verifier. A `thingtime offline_access` authorization also returns a single-use rotating refresh token. For `grant_type=refresh_token`, POST refresh_token and client_id, plus the same resource when supplied; the token is consumed atomically and replaced. A supplied refresh scope must match the original scope set. Independent consented permissions are returned in `scope` on code exchange and refresh; a revoked underlying permission is not renewed. Success returns a non-expiring, server-revocable bridge access token that only works at the ChatGPT MCP gateway; it cannot authenticate any other Thingtime API route and contains no underlying personal access token. Since it does not expire, `expires_in` is omitted.',
    auth: { mode: 'none', description: 'The one-time code, exact binding, and PKCE verifier are the public-client proof.' },
    methods: ['POST'],
    steps: ['Verify state and issuer at the callback.', 'Exchange with the original S256 verifier.', 'Store only the returned bridge credential and, when issued, replace the previous refresh credential atomically.'],
    requestExamples: [
      {
        name: 'Exchange authorization code',
        description: 'Standard OAuth form-encoded public client request.',
        method: 'POST',
        body: { grant_type: 'authorization_code', code: '<one-time-code>', client_id: 'https://chatgpt.com/oauth/client.json', redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect', resource: 'https://thingtime.com/api/v1/integrations/chatgpt/mcp', code_verifier: '<43-to-128-character-pkce-verifier>' }
      },
      {
        name: 'Rotate an offline-access credential',
        description: 'The former refresh token becomes invalid as this request succeeds.',
        method: 'POST',
        body: { grant_type: 'refresh_token', refresh_token: '<single-use-refresh-jwt>', client_id: 'https://chatgpt.com/oauth/client.json', resource: 'https://thingtime.com/api/v1/integrations/chatgpt/mcp' }
      }
    ],
    responseExamples: [
      { status: 200, description: 'Non-expiring but server-revocable MCP-only bridge access token, plus a replacement refresh credential when offline access was granted.', body: { access_token: '<bridge-jwt>', token_type: 'Bearer', refresh_token: '<rotating-refresh-jwt>', scope: 'thingtime offline_access' } },
      { status: 400, description: 'Invalid, expired, used, or mismatched authorization or refresh grant.', body: { error: 'invalid_grant' } }
    ]
  }),
  endpoint({
    id: 'integration-ci-provider-route',
    group: 'integrations',
    title: 'Route trusted CI work to its selected compute provider',
    endpoint: '/api/v1/integrations/ci/route',
    summary: 'Accept a short-lived HMAC-signed request from the protected control plane and route or continue the workflow.',
    detail:
      'This internal endpoint never accepts arbitrary workflow paths or runners. It validates the signed raw body, freshness window, repository configuration, workflow allowlist, and stored automation policy. Vercel failures fall back to the already-waiting GitHub run and are recorded in ci-event history.',
    auth: { mode: 'none', description: 'Server-to-server HMAC authentication via X-Thingtime-CI-Signature.' },
    methods: ['POST'],
    steps: ['Sign the exact JSON body with THINGTIME_CI_ROUTER_SECRET using HMAC-SHA256.', 'POST within ten minutes of requestedAt.', 'Honor execute and executionProvider in the response.'],
    requestExamples: [
      {
        name: 'Route an automatic resolver trigger',
        description: 'The protected router job asks Thingtime whether this run should continue on GitHub or move to Vercel.',
        method: 'POST',
        headers: { 'X-Thingtime-CI-Signature': 'sha256=<hmac>' },
        body: { workflow: 'resolve-conflicts', deliveryKey: '123:1:push', actorId: 'github-actions[bot]', requestedAt: '2026-08-10T01:00:00.000Z', inputs: { branch: 'develop' } }
      }
    ],
    responseExamples: [
      { status: 202, description: 'Routing decision accepted.', body: { ok: true, execute: false, executionProvider: 'vercel-sandbox', dispatchId: 'ci-example' } },
      { status: 403, description: 'Invalid signature.', body: { ok: false, error: 'Invalid route signature' } }
    ]
  }),
  endpoint({
    id: 'admin-ci-reconcile',
    group: 'admin',
    title: 'Reconcile CI state from GitHub',
    endpoint: '/api/v1/admin/ci/reconcile',
    summary: 'Refresh branches, open PRs, Actions runs, and deployments without discarding webhook history.',
    detail:
      'Uses the least-privileged Thingtime GitHub App installation token to reconcile current GitHub state. Existing ci-event history is append-only; reconciliation corrects current projections and writes its own audit event.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
    steps: ['POST with an admin session.', 'Reload /api/v1/admin/ci after completion.'],
    requestExamples: [{ name: 'Reconcile', description: 'Refresh current GitHub state.', method: 'POST', body: {} }],
    responseExamples: [
      { status: 200, description: 'Reconciliation completed.', body: { ok: true, repository: 'lopugit/thingtime', touched: 72 } },
			{
				status: 502,
				description: 'GitHub could not be queried.',
				body: { ok: false, error: 'GitHub reconciliation failed. Existing dashboard history was preserved.' }
			}
    ]
  }),
  endpoint({
    id: 'github-ci-webhook',
    group: 'integrations',
    title: 'GitHub CI webhook',
    endpoint: '/api/v1/integrations/github/webhook',
    summary: 'Receive signed GitHub App events for the CI control plane.',
    detail:
      'Validates X-Hub-Signature-256 against the raw body with a constant-time HMAC-SHA256 comparison, rejects oversized payloads, allowlists the configured repository, and projects only bounded operational fields into protected Things.',
    auth: { mode: 'none', description: 'Public transport endpoint; every request requires a valid GitHub webhook signature.' },
    methods: ['POST'],
		steps: [
			'Configure the GitHub App webhook secret.',
			'Subscribe only to the required repository, PR, workflow, check, deployment, push, create, and delete events.',
			'POSTs are idempotent by X-GitHub-Delivery.'
		],
		requestExamples: [
			{
				name: 'Signed GitHub delivery',
				description: 'Sent by GitHub App webhooks with signature and delivery headers.',
				method: 'POST',
				body: { action: 'synchronize', repository: { full_name: 'lopugit/thingtime' } }
			}
		],
    responseExamples: [
      { status: 202, description: 'Verified event accepted.', body: { ok: true, accepted: true, touched: ['ci-example'] } },
      { status: 403, description: 'Signature mismatch.', body: { ok: false, error: 'Invalid webhook signature' } }
    ]
  }),
  endpoint({
    id: 'vercel-ci-webhook',
    group: 'integrations',
    title: 'Vercel deployment webhook',
    endpoint: '/api/v1/integrations/vercel/webhook',
    summary: 'Receive signed Vercel deployment and preview status events.',
    detail:
      'Validates x-vercel-signature with a constant-time HMAC-SHA1 comparison over the raw body, then stores deployment and preview projections plus relational history Things. The webhook secret is never returned by any API.',
    auth: { mode: 'none', description: 'Public transport endpoint; every request requires a valid Vercel signature.' },
    methods: ['POST'],
		steps: [
			'Create a project-scoped Vercel webhook.',
			'Subscribe to deployment.created, deployment.ready, deployment.error, deployment.canceled, and deployment.deleted.',
			'Store the one-time webhook secret in THINGTIME_VERCEL_WEBHOOK_SECRET.'
		],
		requestExamples: [
			{
				name: 'Signed Vercel delivery',
				description: 'Sent by Vercel with x-vercel-signature.',
				method: 'POST',
				body: { type: 'deployment.ready', payload: { deployment: { id: 'dpl_example', url: 'preview.example.app' } } }
			}
		],
    responseExamples: [
			{
				status: 202,
				description: 'Verified deployment event accepted.',
				body: { ok: true, accepted: true, touched: ['ci-deployment', 'ci-preview'] }
			},
      { status: 403, description: 'Signature mismatch.', body: { ok: false, error: 'Invalid webhook signature' } }
    ]
  }),
  endpoint({
    id: 'admin-rate-limits',
    group: 'admin',
    title: 'Rate-limit config',
    endpoint: '/api/v1/admin/rate-limits',
    summary: 'Read or update the global per-endpoint rate limits (admin only).',
    detail:
      'Admins configure how often each throttled endpoint (e.g. things.react, things.comment) can be called per user. GET returns the current merged config plus the endpoint list + defaults; POST { endpoints: { <name>: { limit, windowMs, enabled } } } updates it. Unknown endpoints are ignored and values clamped server-side.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: [
      'GET to load the current config, endpoint names, and defaults.',
      'POST endpoints with limit (per window), windowMs, and enabled to change a limit.',
      'Non-admins receive 403; anonymous callers 401.',
      'Changes take effect within seconds (the limiter caches config briefly).'
    ],
    requestExamples: [
      { name: 'Read config', description: 'Load the current rate limits.', method: 'GET' },
      {
        name: 'Update react limit',
        description: 'Allow 30 reactions per minute.',
        method: 'POST',
        body: { endpoints: { 'things.react': { limit: 30, windowMs: 60000, enabled: true } } }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Current config.',
        body: {
          ok: true,
          config: { 'things.react': { limit: 60, windowMs: 60000, enabled: true } },
          endpoints: ['things.react', 'things.comment'],
          defaults: { 'things.react': { limit: 60, windowMs: 60000, enabled: true } }
        }
      },
      { status: 403, description: 'Not an admin.', body: { ok: false, error: 'Admins only' } }
    ]
  }),
  endpoint({
    id: 'admin-users',
    group: 'admin',
    title: 'Admin user lookup',
    endpoint: '/api/v1/admin/users',
    summary: 'List current admins and search users to promote/demote (admin only).',
    detail:
      'Returns a newest-first bounded snapshot of current DB-flagged admins; limit and totalCapped describe that snapshot. With ?q=<query> it also returns matching users (by username/email) so an admin can promote or demote them. Env-allowlist admins are marked envAdmin and cannot be demoted from the UI.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET'],
    steps: [
      'GET with credentials to list current admins.',
      'Add ?q=<username or email> to search users to manage.',
      'Use POST /api/v1/admin/set-admin with a returned user id to change their admin flag.',
      'Non-admins receive 403; anonymous callers 401.'
    ],
    requestExamples: [
      { name: 'List admins', description: 'Current admins only.', method: 'GET' },
      { name: 'Search users', description: 'Find users to promote.', method: 'GET', query: { q: 'lopu' } }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Admins + search results.',
        body: {
          ok: true,
          admins: [{ id: '64f000000000000000000001', username: 'lopu', isAdmin: true, envAdmin: true }],
          limit: 200,
          totalCapped: false,
          results: [{ id: '64f000000000000000000002', username: 'nik', isAdmin: false, envAdmin: false }]
        }
      }
    ]
  }),
  endpoint({
    id: 'admin-users-overview',
    group: 'admin',
    title: 'Admin users overview',
    endpoint: '/api/v1/admin/users/overview',
    summary: 'The /admin Users tab: users with subscription tier, quotas, storage usage, and app/token counts (admin only).',
    detail:
      'Enriches the admin user search with everything the management dashboard shows per user: subscription ' +
			'(tier, admin overrides, effective quotas, metered flag), canonical account storage (allowance, exact ' +
			'logical bytes used, remaining/overage, accounting status/version/reconciliation time), and the exact ' +
			'app-namespace subset of that same total, plus counts (registered apps, co-managed apps, owned accounts, PATs, ' +
      'connected apps with a live grant). ?q= searches by username/email; limit selects a bounded 1–200 row ' +
      'keyset page (default 20). When nextCursor is non-null, pass it back unchanged with the same q to continue. ' +
			'totalCapped remains an alias for whether another page exists. Flat used-byte aliases and appNamespaceBytes ' +
			'are null until the canonical account ledger is ready; storage.status is the authoritative readiness signal.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET'],
    steps: [
      'GET with credentials (optionally ?q=<username or email>&limit=<1-200>&cursor=<nextCursor>).',
      'Each row carries subscription.effective — the quotas actually enforced for that user.',
      'Change a tier or overrides via POST /api/v1/admin/subscriptions.',
      'Non-admins receive 403; anonymous callers 401.'
    ],
    requestExamples: [
      { name: 'Admin snapshot', description: 'Up to 200 newest overview rows.', method: 'GET', query: { limit: 200 } },
      { name: 'Search', description: 'Overview rows matching a query.', method: 'GET', query: { q: 'nik' } },
      { name: 'Continue', description: 'Continue the same stable keyset scan.', method: 'GET', query: { limit: 200, cursor: '<nextCursor>' } }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Overview rows.',
        body: {
          ok: true,
          users: [
            {
              id: '64f000000000000000000002',
              username: 'nik',
              createdAt: '2026-08-05T00:00:00.000Z',
              isAdmin: false,
              accountKind: 'user',
							storage: {
								usedBytes: 1048576,
								allowanceBytes: 524288000,
								remainingBytes: 523239424,
								overageBytes: 0,
								status: 'ready',
								accountingVersion: 1,
								reconciledAt: '2026-08-05T00:00:00.000Z'
							},
							storageAllowanceBytes: 524288000,
							storageUsedBytes: 1048576,
              appNamespaceBytes: 1048576,
              subscription: {
                tier: 'free',
                isDefault: true,
                overrides: null,
                effective: { appStorageBytes: 52428800, maxApps: 20, maxPats: 200, userStorageBytes: 524288000 }
              },
              counts: { apps: 2, linkedApps: 1, ownedAccounts: 0, pats: 3, connectedApps: 4 }
            }
          ],
          limit: 200,
          totalCapped: false,
          nextCursor: null
        }
      }
    ]
  }),
  endpoint({
    id: 'admin-apps',
    group: 'admin',
    title: 'Admin apps overview',
    endpoint: '/api/v1/admin/apps',
    summary: 'Every registered app with owner, managers, user count, storage usage, tier, and suspension state (admin only).',
    detail:
      'The /admin Apps tab: all apps across all users (newest first, ?q= filters by name/clientId). Each row ' +
      'carries the registering owner, any co-managers assigned via account-links, the count of distinct users ' +
      'holding a live grant, the summed (user, app) namespace storage, the app-level subscription (isDefault ' +
      "true = budgets fall through to each end user's tier), and revokedAt when suspended. limit selects a " +
      'bounded 1–200 row keyset page (default 100). Pass a non-null nextCursor back unchanged with the same q; ' +
      'totalCapped remains an alias for whether another page exists.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET'],
    steps: [
      'GET with credentials (optionally ?q=<name or clientId>&limit=<1-200>&cursor=<nextCursor>).',
      'Suspend or restore an app via POST /api/v1/admin/apps/revoke.',
      'Assign co-managers via POST /api/v1/admin/links with linkKind "app".',
      'Non-admins receive 403; anonymous callers 401.'
    ],
    requestExamples: [
      { name: 'Admin snapshot', description: 'Up to 200 newest apps.', method: 'GET', query: { limit: 200 } },
      { name: 'Search', description: 'Filter by name or clientId.', method: 'GET', query: { q: 'rainbow' } },
      { name: 'Continue', description: 'Continue the same stable keyset scan.', method: 'GET', query: { limit: 200, cursor: '<nextCursor>' } }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'App rows.',
        body: {
          ok: true,
          apps: [
            {
              clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
              name: 'Rainbow Notes',
              origins: ['https://rainbownotes.example'],
              createdAt: '2026-08-05T00:00:00.000Z',
              revokedAt: null,
              owner: { id: '64f000000000000000000002', username: 'nik' },
              managers: [{ id: '64f000000000000000000003', username: 'lopu' }],
              userCount: 12,
              usedBytes: 3145728,
              subscription: { tier: 'free', isDefault: true }
            }
          ],
          limit: 200,
          totalCapped: false,
          nextCursor: null
        }
      }
    ]
  }),
  endpoint({
    id: 'admin-apps-revoke',
    group: 'admin',
    title: 'Suspend / restore an app',
    endpoint: '/api/v1/admin/apps/revoke',
    summary: "Revoke an app's access platform-wide, or restore it (admin only).",
    detail:
      'POST { clientId, revoked: true } stamps crystal.revokedAt on the app, sweeps every live app session, ' +
      'and the token choke point (resolveAppToken) refuses anything the sweep missed — the consent screen and ' +
      '/oauth/authorize also refuse while suspended. { revoked: false } lifts the suspension; swept sessions ' +
      'are NOT resurrected (users simply re-authorize). This is the platform-level kill switch; end users ' +
      'revoke their own grants via /api/v1/oauth/grants/revoke.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
    steps: [
      'POST { clientId, revoked: true } to suspend (tokens die immediately).',
      'POST { clientId, revoked: false } to restore.',
      'Non-admins receive 403; anonymous callers 401.'
    ],
    requestExamples: [
      {
        name: 'Suspend',
        description: 'Kill every token the app holds.',
        method: 'POST',
        body: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f', revoked: true }
      },
      {
        name: 'Restore',
        description: 'Lift the suspension.',
        method: 'POST',
        body: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f', revoked: false }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Updated app.',
        body: {
          ok: true,
          app: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f', name: 'Rainbow Notes', revokedAt: '2026-08-02T00:00:00.000Z' }
        }
      },
      { status: 404, description: 'Unknown clientId.', body: { ok: false, error: 'App not found' } }
    ]
  }),
  endpoint({
    id: 'admin-subscriptions',
    group: 'admin',
    title: 'Subscription tiers & quota overrides',
    endpoint: '/api/v1/admin/subscriptions',
    summary: 'Assign an exact live tier revision or custom quota overrides to a user or app (admin only).',
    detail:
      'Every assignment stores the stable tier id, immutable versionId/version, name, metering flag, and quota ' +
      'snapshot. Publishing a replacement can therefore archive the old revision without changing existing ' +
      'users or apps. Per-field admin overrides win over the snapshot (explicit null = unlimited). GET without ' +
      "params returns live revisions; with ?subjectType=user|app&subjectId= it also returns that subject's " +
      'assignment and its archived current revision when needed. POST { subjectType, subjectId, tier, ' +
      'tierVersionId, overrides?, note? } assigns; clear pins the current default revision.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: [
      "GET to load the tier catalog (and one subject's assignment with ?subjectType&subjectId).",
      'POST { subjectType, subjectId, tier, tierVersionId } to assign an exact live revision.',
      'Use userStorageBytes/maxApps/maxPats overrides for users or appStorageBytes for apps; null means unlimited.',
      'POST { subjectType, subjectId, clear: true } to pin the current live default revision.',
      'Non-admins receive 403; anonymous callers 401.'
    ],
    requestExamples: [
      { name: 'Catalog', description: 'All tiers with their default quotas.', method: 'GET' },
      {
        name: 'Look up a user',
        description: "One subject's assignment.",
        method: 'GET',
        query: { subjectType: 'user', subjectId: '64f000000000000000000002' }
      },
      {
        name: 'Assign pro + override',
        description: 'Pro tier v1 with a custom 2 GiB user-storage override.',
        method: 'POST',
        body: {
          subjectType: 'user',
          subjectId: '64f000000000000000000002',
          tier: 'pro',
          tierVersionId: 'subscription-tier-pro-v1',
          overrides: { userStorageBytes: 2147483648 },
          note: 'Beta partner'
        }
      },
      {
        name: 'Reset',
        description: 'Back to implicit free.',
        method: 'POST',
        body: { subjectType: 'user', subjectId: '64f000000000000000000002', clear: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Assignment + catalog.',
        body: {
          ok: true,
          subscription: {
            subjectType: 'user',
            subjectId: '64f000000000000000000002',
            tier: 'pro',
            tierVersionId: 'subscription-tier-pro-v1',
            tierVersion: 1,
            tierName: 'Pro',
            metered: false,
            overrides: { userStorageBytes: 2147483648 },
            effective: { appStorageBytes: 107374182400, userStorageBytes: 2147483648, maxApps: 100, maxPats: 1000 },
            isDefault: false
          }
        }
      },
      {
        status: 400,
        description: 'Unknown or non-live revision.',
        body: { ok: false, error: 'Unknown or non-live tier revision: gold — refresh the catalog at /api/v1/tiers' }
      }
    ]
  }),
  endpoint({
    id: 'admin-tiers',
    group: 'admin',
    title: 'Manage subscription tiers',
    endpoint: '/api/v1/admin/tiers',
    summary: 'Create, edit, publish, and archive versioned subscription-tier revisions (admin only).',
    detail:
      'GET returns every protected subscription-tier Thing grouped into live, drafts, and archived. New tiers ' +
      'start as draft v1. Only drafts can be edited; create-version clones a live or archived revision into the ' +
      'next draft. Publish uses a per-tier lease and durable recovery journal to archive the previous live ' +
      'revision and promote the draft; readers keep the prior revision available during that cross-document ' +
      'handoff. Prices are integer ' +
      'minor units for daily/weekly/monthly/yearly renewal options. The six percentage-saved comparisons are ' +
      'saved from the annualized formula unless a custom override is supplied. Inclusions are bounded Editor.js ' +
      'blocks rendered on the customer card. Archiving never deletes history, and the live default tier can only ' +
      'be replaced by publishing a new revision.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: [
      'GET to load the Live, Draft / not live, and Archived sections.',
      'POST action create with tier content to create a new stable tier id and draft v1.',
      'POST action update-draft with versionId and tier content to edit a draft.',
      'POST action create-version with versionId to clone the next draft revision.',
      'POST action publish or archive with versionId to change catalog visibility without deleting history.'
    ],
    requestExamples: [
      { name: 'Catalog history', description: 'All tier revisions grouped by lifecycle status.', method: 'GET' },
      {
        name: 'Create a draft',
        description: 'Create an editable tier with pricing, discount rules, Editor.js inclusions, and quota defaults.',
        method: 'POST',
        body: {
          action: 'create',
          tier: {
            title: 'Studio',
            tagline: 'For growing creative teams.',
            emoji: '🎨',
            bannerImageUrl: 'https://images.example/studio.jpg',
            sortOrder: 40,
            metered: false,
            currency: 'USD',
            prices: { daily: 300, weekly: 1800, monthly: 5900, yearly: 59000 },
            discountOverrides: { yearlyFromMonthly: 20 },
            inclusions: { kind: 'rich-text', blocks: [{ type: 'paragraph', data: { text: 'Priority support' } }] },
            quotas: { appStorageBytes: 107374182400, userStorageBytes: 21474836480, maxApps: 100, maxPats: 1000 }
          }
        }
      },
      {
        name: 'Publish a draft',
        description: 'Make one immutable revision available to new assignments.',
        method: 'POST',
        body: { action: 'publish', versionId: 'subscription-tier-studio-a1b2c3d4-v1' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Grouped catalog and the changed tier.',
        body: {
          ok: true,
          tier: { id: 'studio-a1b2c3d4', versionId: 'subscription-tier-studio-a1b2c3d4-v1', version: 1, status: 'draft', title: 'Studio' },
          tiers: [
            { id: 'free', versionId: 'subscription-tier-free-v1', version: 1, status: 'live', title: 'Free' },
            { id: 'plus', versionId: 'subscription-tier-plus-v1', version: 1, status: 'live', title: 'Plus' },
            { id: 'pro', versionId: 'subscription-tier-pro-v1', version: 1, status: 'live', title: 'Pro' },
            { id: 'payg', versionId: 'subscription-tier-payg-v1', version: 1, status: 'live', title: 'Pay as you go' },
            { id: 'studio-a1b2c3d4', versionId: 'subscription-tier-studio-a1b2c3d4-v1', version: 1, status: 'draft', title: 'Studio' }
          ],
          live: [
            { id: 'free', versionId: 'subscription-tier-free-v1', version: 1, status: 'live', title: 'Free' },
            { id: 'plus', versionId: 'subscription-tier-plus-v1', version: 1, status: 'live', title: 'Plus' },
            { id: 'pro', versionId: 'subscription-tier-pro-v1', version: 1, status: 'live', title: 'Pro' },
            { id: 'payg', versionId: 'subscription-tier-payg-v1', version: 1, status: 'live', title: 'Pay as you go' }
          ],
					drafts: [{ id: 'studio-a1b2c3d4', versionId: 'subscription-tier-studio-a1b2c3d4-v1', version: 1, status: 'draft', title: 'Studio' }],
          archived: []
        }
      },
      { status: 409, description: 'Lifecycle conflict.', body: { ok: false, error: 'Only draft tier versions can be edited' } }
    ]
  }),
  endpoint({
    id: 'tiers',
    group: 'subscriptions',
    title: 'Live subscription tiers',
    endpoint: '/api/v1/tiers',
    summary: 'List the live, selectable tier-card revisions with pricing and inclusions.',
    detail:
      'Public read-only catalog. Each item includes a stable id, immutable versionId/version, name, tagline, ' +
      'optional banner image, daily/weekly/monthly/yearly minor-unit prices, six computed-or-custom discounts, ' +
      'Editor.js inclusions, and quota defaults. Draft and archived revisions are excluded.',
    auth: { mode: 'none', description: 'Public catalog; no credentials required.' },
    methods: ['GET'],
    steps: ['GET and render each returned live revision as a tier option.'],
    requestExamples: [{ name: 'Live catalog', description: 'All tiers selectable by a new customer.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'Live tier revisions.',
        body: {
          ok: true,
          tiers: [
            {
              id: 'pro',
              versionId: 'subscription-tier-pro-v2',
              version: 2,
              status: 'live',
              title: 'Pro',
              prices: { daily: 300, weekly: 1800, monthly: 5900, yearly: 59000 },
              discounts: { yearlyFromDaily: 46.12, yearlyFromWeekly: 36.97, yearlyFromMonthly: 16.67 }
            }
          ]
        }
      }
    ]
  }),
  endpoint({
    id: 'admin-links',
    group: 'admin',
    title: 'Account & app ownership links',
    endpoint: '/api/v1/admin/links',
    summary: 'Assign accounts and apps to owner accounts, many-to-many (admin only).',
    detail:
      'Ownership links let one login manage many identities: linkKind "account" gives a user owner access to ' +
      'another (usually service) account — it appears under "Owned accounts" in their switcher and can be ' +
      'assumed without credentials; linkKind "app" makes them a co-manager of a registered app (it appears in ' +
      'their /apps and update/delete accept them). Both directions are many-to-many: any number of owners per ' +
      'target, any number of targets per owner. GET lists by ?userId= or ?targetId= (+optional &linkKind=); ' +
      'POST { action: "add"|"remove", linkKind, userId, targetId } assigns or unassigns.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: [
      "GET ?userId=<id> for the links a user holds, or ?targetId=<id|clientId> for a target's owners.",
      'POST { action: "add", linkKind: "account", userId, targetId } to hand a user an account.',
      'POST { action: "add", linkKind: "app", userId, targetId: "<clientId>" } to add an app co-manager.',
      'POST { action: "remove", ... } to unassign.',
      'Non-admins receive 403; anonymous callers 401.'
    ],
    requestExamples: [
      { name: 'Links a user holds', description: 'Everything assigned to one user.', method: 'GET', query: { userId: '64f000000000000000000002' } },
      {
        name: 'Assign a service account',
        description: 'nik can now sign into the bot account.',
        method: 'POST',
        body: { action: 'add', linkKind: 'account', userId: '64f000000000000000000002', targetId: '64f000000000000000000009' }
      },
      {
        name: 'Unassign an app',
        description: 'Remove a co-manager.',
        method: 'POST',
        body: { action: 'remove', linkKind: 'app', userId: '64f000000000000000000002', targetId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Decorated links.',
        body: {
          ok: true,
          links: [
            {
              linkKind: 'account',
              userId: '64f000000000000000000002',
              targetId: '64f000000000000000000009',
              role: 'owner',
              username: 'nik',
              targetUsername: 'nik-bot'
            }
          ]
        }
      },
      { status: 404, description: 'Unknown target.', body: { ok: false, error: 'Target account not found' } }
    ]
  }),
  endpoint({
    id: 'auth-accounts-owned',
    group: 'auth',
    title: 'Owned accounts',
    endpoint: '/api/v1/auth/accounts/owned',
    summary: 'The accounts you own via admin-assigned links — each can be signed into without credentials.',
    detail:
      'Lists the accounts (usually service accounts) an admin has assigned to you with an "account" ownership ' +
      'link. The account switcher shows these under "Owned accounts"; POST /api/v1/auth/accounts/assume signs ' +
      "into one. Unlike /api/v1/auth/accounts (this browser's roster), this list follows your links — it is " +
      'the same on every device.',
    auth: { mode: 'session', description: 'Requires a signed-in session.' },
    methods: ['GET'],
    steps: [
      'GET with credentials.',
      'Render the returned accounts in the switcher\'s "Owned accounts" section.',
      'POST /api/v1/auth/accounts/assume { accountId } to sign into one.'
    ],
    requestExamples: [{ name: 'List owned accounts', description: 'Accounts assigned to you.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'Owned accounts.',
        body: { ok: true, accounts: [{ id: '64f000000000000000000009', username: 'nik-bot', displayName: 'Nik Bot', accountKind: 'service' }] }
      },
      { status: 401, description: 'Not signed in.', body: { ok: false, error: 'Unauthorized' } }
    ]
  }),
  endpoint({
    id: 'auth-accounts-assume',
    group: 'auth',
    title: 'Assume an owned account',
    endpoint: '/api/v1/auth/accounts/assume',
    summary: 'Sign into an account you own (via an admin-assigned link) without its credentials.',
    detail:
      'POST { accountId } — if you hold an "account" ownership link to it, a fresh browser session is minted ' +
      "for the target, folded into this browser's roster (the switcher lists it immediately), and made the " +
      "active account. The authorization is the server-side link, never the roster cookie, so the roster's " +
      'anti-fixation ownership gate stays intact. Each browser gets its own session — assuming the same ' +
      'account elsewhere never signs this one out.',
    auth: { mode: 'session', description: 'Requires a signed-in session holding the ownership link.' },
    methods: ['POST'],
    steps: [
      'GET /api/v1/auth/accounts/owned to find assumable accounts.',
      'POST { accountId } — the response sets tt_auth + tt_accounts cookies.',
      'The assumed account is now active; switch back via /api/v1/auth/accounts/switch.'
    ],
    requestExamples: [
      { name: 'Assume', description: 'Sign into an owned service account.', method: 'POST', body: { accountId: '64f000000000000000000009' } }
    ],
    responseExamples: [
      { status: 200, description: 'Now active.', body: { ok: true, user: { id: '64f000000000000000000009', username: 'nik-bot' } } },
      { status: 403, description: 'No ownership link.', body: { ok: false, error: 'You are not an owner of that account' } }
    ]
  }),
  endpoint({
    id: 'admin-set-admin',
    group: 'admin',
    title: 'Promote / demote admin',
    endpoint: '/api/v1/admin/set-admin',
    summary: 'Set a user’s stored admin flag (admin only).',
    detail:
      'POST { userId, admin } to grant or revoke the meta.admin flag. Env-allowlist admins keep access regardless (the returned isAdmin may stay true after a demote).',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
    steps: [
      'POST userId + admin:true to promote, admin:false to demote.',
      'Read the returned user row (id, username, isAdmin, envAdmin) to update the UI.',
      'Demoting an env-allowlist admin only clears the DB flag; they stay admin via env.',
      'Non-admins receive 403; missing userId 400; unknown user 404.'
    ],
    requestExamples: [
      {
        name: 'Promote user',
        description: 'Grant admin.',
        method: 'POST',
        body: { userId: '64f000000000000000000002', admin: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Updated user row.',
        body: { ok: true, user: { id: '64f000000000000000000002', username: 'nik', isAdmin: true, envAdmin: false } }
      },
      { status: 400, description: 'Missing userId.', body: { ok: false, error: 'userId is required' } }
    ]
  }),
  endpoint({
    id: 'admin-users-public-uploads',
    group: 'admin',
    title: 'Approve uploads (public / private / all)',
    endpoint: '/api/v1/admin/users/public-uploads',
    summary: 'Grant or withhold a user’s file and media upload permissions, per scope or all at once (admin only).',
    detail:
      'POST { userId, enabled, scope } to set meta.publicUploads and/or meta.privateUploads. scope is ' +
      "'public' (post/comment/custom-emoji attachments — the default when omitted), 'private' (message attachments + " +
      "the user's own profile avatar/banner), or 'all' (both flags in one write). Accounts created after the " +
      'signup-permissions hotfix start with BOTH scopes withheld — verifying their email address does NOT grant ' +
      'uploads — so this endpoint is the manual approval step an admin performs after the “new user” notification ' +
      'email. While a scope is withheld, POST /api/v1/attachments/uploads returns 403 public_uploads_not_approved or ' +
      'private_uploads_not_approved for purposes in that scope and no upload can start. Accounts that predate the ' +
      'flags have no meta keys and remain enabled; admins are always allowed regardless of the flags.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['POST'],
    steps: [
      "POST userId + enabled:true + scope ('public' | 'private' | 'all') to approve that variation; enabled:false withholds it again.",
      'Read the returned user row (publicUploadsEnabled, privateUploadsEnabled, publicUploadsPending, privateUploadsPending) to update the UI.',
      'The /admin Users tab lists pending accounts — a *Pending flag is true while that scope’s approval is outstanding.',
      "Non-admins receive 403; missing userId, a non-boolean enabled, or an unknown scope 400; unknown user 404."
    ],
    requestExamples: [
      {
        name: 'Approve all uploads',
        description: 'Enable public AND private file and media uploads for a vetted new user.',
        method: 'POST',
        body: { userId: '64f000000000000000000002', enabled: true, scope: 'all' }
      },
      {
        name: 'Approve private only',
        description: 'Let the user set profile media and attach in DMs while public uploads stay withheld.',
        method: 'POST',
        body: { userId: '64f000000000000000000002', enabled: true, scope: 'private' }
      },
      {
        name: 'Withhold public uploads',
        description: 'Revoke the public variation again (scope defaults to public when omitted).',
        method: 'POST',
        body: { userId: '64f000000000000000000002', enabled: false }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Updated user row.',
        body: {
          ok: true,
          user: {
            id: '64f000000000000000000002',
            username: 'nik',
            emailVerified: true,
            publicUploadsEnabled: true,
            privateUploadsEnabled: true,
            publicUploadsPending: false,
            privateUploadsPending: false
          }
        }
      },
      { status: 400, description: 'Missing userId.', body: { ok: false, error: 'userId is required' } },
      { status: 404, description: 'Unknown user.', body: { ok: false, error: 'User not found' } }
    ]
  }),
  endpoint({
    id: 'admin-moderation',
    contractVersion: '1.1.0',
    featureVersion: '1.1.0',
    group: 'admin',
    title: 'Moderation review queue',
    endpoint: '/api/v1/admin/moderation',
    summary: 'Review NSFW/TOS moderation flags, open one flagged Thing with where it is used and its related Things, override verdicts, and sweep unanalyzed media (admin only).',
    detail:
      'GET returns the moderationFlag review queue (newest unreviewed first; media AND post/comment-text flags, text rows carry a bounded excerpt), counts of flags and ready attachments still awaiting analysis, plus the Admin AI-moderation settings ({ settings, effective }). GET ?subject=<thingId> (1.1.0) returns { subject: { flag, thing, usedIn, usedInComplete, related } } for ONE flagged Thing: the Thing (kinds, label, owner id and username, coarse audience — attached media and comments carry tt:inherit, so audience is resolved through the Thing they are attached to and audienceInherited is true (audience null when that Thing is gone) — moderation status, full post/comment text or attachment metadata; null when deleted after flagging), usedIn — the Things it is used in, walked breadth-first through its bound target, folder and parent references (relation target | folder | parent with depth) plus file Things in the owner library that wrap an attachment (relation file) — and related — attachment, comment and share children of the Thing and, for media, of the post it is bound to, each group with its total and the first 20 summaries. Every summary says whether that Thing is flagged too. Only Things with a moderationFlag row are readable (404 otherwise); summaries never include ACL entries, link keys or storage fields, and the generic Thing pages keep their normal access rules. POST with { action: "review", attachmentId, verdict: "clear" | "nsfw" | "block", targetKind?: "attachment" | "text" } overrides the protected moderation stamp — blocked media/text stops being served immediately (admins can still open media for evidence), cleared content serves again. POST with { action: "sweep" } analyzes a bounded batch of ready attachments the async pipeline missed; run repeatedly to drain. POST with { action: "settings", settings: { mediaProvider, textProvider } } saves the per-surface AI provider choices (mediaProvider: default | openai+claude | openai | claude | off; textProvider: default | openai | off) — an admin choice overrides the THINGTIME_MODERATION_PROVIDER env default.',
    auth: { mode: 'session', description: 'Requires an admin session (isAdmin).' },
    methods: ['GET', 'POST'],
    steps: [
      'GET to load flags + counts for the /admin Moderation tab.',
      'Negotiate api.admin-moderation >= 1.1.0, then GET ?subject=<thingId> to open one flagged Thing with where it is used and its related Things (/admin/moderation/<thingId>).',
      'POST { action: "review", attachmentId, verdict } to override a verdict; the flag records reviewedBy/reviewedAt.',
      'POST { action: "sweep" } after deploys or provider outages to analyze pending/unstamped ready attachments.',
      'POST { action: "settings", settings } to pick which AI runs media and text moderation; GET echoes the saved choices plus what each surface effectively runs.',
      'Non-admins receive 403; unknown attachmentId or an unflagged subject 404; invalid verdict/action/settings/subject 400.'
    ],
    requestExamples: [
      {
        name: 'Load the review queue',
        description: 'Flags plus analysis backlog counts.',
        method: 'GET'
      },
      {
        name: 'Open one flagged Thing',
        description: 'The Thing, where it is used and its related Things.',
        method: 'GET',
        query: { subject: '64f000000000000000000031' }
      },
      {
        name: 'Uphold a block',
        description: 'Confirm a TOS verdict after reviewing the media.',
        method: 'POST',
        body: { action: 'review', attachmentId: '64f000000000000000000031', verdict: 'block' }
      },
      {
        name: 'Run an analysis sweep',
        description: 'Analyze a bounded batch of unanalyzed ready attachments.',
        method: 'POST',
        body: { action: 'sweep' }
      },
      {
        name: 'Use free omni moderation everywhere',
        description: 'Point both surfaces at OpenAI omni-moderation.',
        method: 'POST',
        body: { action: 'settings', settings: { mediaProvider: 'openai', textProvider: 'openai' } }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Review queue.',
        body: {
          ok: true,
          flags: [
            {
              id: 'modflag-64f000000000000000000031',
              attachmentId: '64f000000000000000000031',
              status: 'nsfw',
              categories: ['explicit-nudity'],
              reason: 'Detected explicit nudity.',
              provider: 'claude',
              model: 'claude-opus-5',
              attachmentOwnerId: '64f000000000000000000002',
              attachmentName: 'photo.png',
              attachmentPurpose: 'post',
              reviewedBy: null,
              reviewedAt: null,
              createdAt: '2026-08-18T00:00:00.000Z',
              updatedAt: '2026-08-18T00:00:00.000Z'
            }
          ],
          counts: { flags: 1, unanalyzedReady: 0 }
        }
      },
      {
        status: 200,
        description: 'One flagged attachment, the post it is used in and the other media on that post.',
        body: {
          ok: true,
          subject: {
            flag: { id: 'modflag-64f000000000000000000031', attachmentId: '64f000000000000000000031', targetKind: 'attachment', status: 'nsfw', categories: ['violence'], reason: 'Detected violence.' },
            thing: {
              id: '64f000000000000000000031',
              kinds: ['attachment'],
              label: 'photo.png',
              ownerId: '64f000000000000000000002',
              ownerUsername: 'alex',
              audience: 'public',
              audienceInherited: true,
              moderationStatus: 'nsfw',
              flagged: true,
              createdAt: '2026-08-18T00:00:00.000Z',
              updatedAt: '2026-08-18T00:00:00.000Z',
              text: null,
              attachment: { name: 'photo.png', title: null, description: null, contentType: 'image/png', mediaKind: 'image', size: 48213, purpose: 'post', profileSlot: null, linked: false }
            },
            usedIn: [
              { id: '64f000000000000000000040', kinds: ['post'], label: 'Look at this', ownerId: '64f000000000000000000002', ownerUsername: 'alex', audience: 'public', audienceInherited: false, moderationStatus: 'clear', flagged: false, createdAt: '2026-08-18T00:00:00.000Z', relation: 'target', depth: 1 }
            ],
            usedInComplete: true,
            related: [
              {
                kind: 'attachment',
                contextId: '64f000000000000000000040',
                total: 1,
                items: [{ id: '64f000000000000000000032', kinds: ['attachment'], label: 'second.png', ownerId: '64f000000000000000000002', ownerUsername: 'alex', audience: 'public', audienceInherited: true, moderationStatus: 'clear', flagged: false, createdAt: '2026-08-18T00:00:00.000Z' }]
              }
            ]
          }
        }
      },
      { status: 404, description: 'The Thing has no moderation flag.', body: { ok: false, error: 'No moderation flag for this Thing' } },
      { status: 400, description: 'Bad action.', body: { ok: false, error: 'action must be review or sweep' } }
    ]
  }),
  endpoint({
    id: 'settings-pr-conflict-auto-resolver-model-waterfall',
    group: 'settings',
    title: 'AI workflow model waterfall',
    endpoint: '/api/v1/settings/pr-conflict-auto-resolver-model-waterfall',
    summary: 'Read or administratively reorder the model chain used by conflict, rebase, and semantic-refresh AI workflows.',
    detail:
      'GET publicly returns the ordered, non-secret model ids plus the closed model catalog. POST replaces the order for administrators only. The first entry is the preferred model for merge-conflict resolution, stacked-PR rebases, and their semantic Graphify refreshes; conflict-editing calls may use later entries for eligible availability failures. The list must contain 1 to 3 unique known model ids and include default as the hard fallback. Missing or corrupt stored settings resolve safely to ["default"].',
    auth: {
      mode: 'optional',
      description: 'GET is public. POST requires an authenticated administrator session.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET to read the current waterfall and closed model catalog.',
      'Administrators POST { waterfall: [modelId, ...] } to replace the priority order.',
      'Use only default, claude-fable-5, and claude-opus-5; ids must be unique.',
      'Always include default so the resolver has a final provider-selected fallback.'
    ],
    requestExamples: [
      {
        name: 'Read the AI workflow waterfall',
        description: 'Load the public model preference chain.',
        method: 'GET'
      },
      {
        name: 'Prefer Opus, then Fable, then default',
        description: 'Replace the waterfall as an administrator.',
        method: 'POST',
        body: { waterfall: ['claude-opus-5', 'claude-fable-5', 'default'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Current public AI workflow settings.',
        body: {
          ok: true,
          key: 'Thingtime.PRConflictAutoResolverModelWaterfall',
          waterfall: ['default'],
          models: [
            { id: 'default', label: 'Default model', effort: 'max' },
            { id: 'claude-fable-5', label: 'Claude Fable 5', effort: 'max' },
            { id: 'claude-opus-5', label: 'Claude Opus 5', effort: 'max' }
          ]
        }
      },
      { status: 400, description: 'Invalid waterfall.', body: { ok: false, error: 'waterfall must include default as a hard fallback' } },
      { status: 403, description: 'POST caller is not an admin.', body: { ok: false, error: 'Admins only' } }
    ],
    notes: ['Responses set Cache-Control: no-store. Storage audit fields are never exposed by this endpoint.']
  }),
  endpoint({
    id: 'root-data',
    group: 'root',
    title: 'Root data',
    endpoint: '/api/root-data',
    summary: 'Returns the app shell configuration used by the React Router root loader.',
    detail:
      'Use this endpoint when a client needs the public Thingtime runtime flags, title prefix, deployment labels, and current user shape in one request.',
    auth: {
      mode: 'optional',
      description: 'Reads the httpOnly auth cookie or Bearer token when present; anonymous callers receive user: null.'
    },
    methods: ['GET'],
    steps: [
      'Send a GET request with credentials included when calling from a browser.',
      'Read envFromCookie for public THINGTIME_* values and devKitEnv for request query overrides.',
      'Use user to decide whether to render anonymous, login, or profile flows.',
      'Preserve Set-Cookie when proxying because the route increments the root session ping counter.'
    ],
    requestExamples: [
      {
        name: 'Load app shell data',
        description: 'Fetch root data for the current browser session.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Root configuration and current user state.',
        body: {
          envFromCookie: { THINGTIME_BRANCH_NAME: 'main' },
          devKitEnv: { NODE_ENV: 'development' },
          titlePrefix: '[LC]',
          user: null
        }
      }
    ]
  }),
  endpoint({
    id: 'auth-accounts',
    group: 'auth',
    title: 'Account switcher roster',
    endpoint: '/api/v1/auth/accounts',
    summary: 'Lists every account signed in to this browser, marking the active one.',
    detail:
      'The account switcher roster is a Mongo document (rosters collection) referenced by an opaque id in the httpOnly tt_accounts cookie; its entries reference sessions by id, so there is no account limit and raw JWTs are never stored or returned. This route resolves each entry to its public user, prunes dead entries (expired, revoked, deleted), and updates the roster + cookie when anything changed.',
    auth: {
      mode: 'optional',
      description:
        'Reads the tt_accounts roster-id and tt_auth cookies. Works without an active session so a signed-out browser can still offer "continue as" for roster accounts.'
    },
    methods: ['GET'],
    steps: [
      'Send a GET request with credentials included so the httpOnly cookies travel.',
      'Read accounts[] for each signed-in public user; active: true marks the tt_auth account.',
      'Preserve Set-Cookie on the response — pruning rewrites the roster-id cookie.',
      'Call /api/v1/auth/accounts/switch with a listed user id to change the active account.'
    ],
    requestExamples: [
      {
        name: 'List signed-in accounts',
        description: 'Read the switcher roster for this browser.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Two accounts signed in; the first is active.',
        body: {
          ok: true,
          accounts: [
            { user: { id: '64f000000000000000000001', username: 'lopu' }, active: true },
            { user: { id: '64f000000000000000000002', username: 'nik' }, active: false }
          ]
        }
      },
      {
        status: 200,
        description: 'No accounts signed in.',
        body: { ok: true, accounts: [] }
      }
    ]
  }),
  endpoint({
    id: 'auth-accounts-remove',
    group: 'auth',
    title: 'Remove account from switcher',
    endpoint: '/api/v1/auth/accounts/remove',
    summary: 'Signs one roster account out: revokes its session and drops it from the switcher.',
    detail:
      'Use this to remove a single account from the browser without touching the others. Removing the active account promotes the next roster account to active; removing the last account clears both auth cookies, signing the browser out entirely.',
    auth: {
      mode: 'optional',
      description: 'Operates on the browser roster named by the httpOnly tt_accounts cookie; possession of that roster id is the authorization.'
    },
    methods: ['POST'],
    steps: [
      'POST the user id of the roster account to remove.',
      'The account session jti is revoked in MongoDB — the removed token is dead everywhere, not just in this browser.',
      'Read user for the account that is active after the removal (null when none remain).',
      'Store the returned Set-Cookie headers so tt_auth and tt_accounts stay in sync.'
    ],
    requestExamples: [
      {
        name: 'Remove one account',
        description: 'Sign the account out of this browser and revoke its session.',
        method: 'POST',
        body: { userId: '64f000000000000000000002' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Account removed; another account remains active.',
        body: {
          ok: true,
          user: { id: '64f000000000000000000001', username: 'lopu' },
          accounts: [{ user: { id: '64f000000000000000000001', username: 'lopu' }, active: true }]
        }
      },
      {
        status: 400,
        description: 'Missing userId.',
        body: { ok: false, error: 'userId is required' }
      }
    ]
  }),
  endpoint({
    id: 'auth-accounts-switch',
    group: 'auth',
    title: 'Switch active account',
    endpoint: '/api/v1/auth/accounts/switch',
    summary: 'Makes a signed-in roster account the active one without re-entering a password.',
    detail:
      'Mints a fresh JWT for the chosen roster account live session into tt_auth. Authorization is possession of the httpOnly roster-id cookie, so switching never needs credentials.',
    auth: {
      mode: 'optional',
      description: 'Operates on the browser roster named by the httpOnly tt_accounts cookie; the target entry must still resolve to a live session.'
    },
    methods: ['POST'],
    steps: [
      'POST the user id of a roster account (from /api/v1/auth/accounts).',
      'Store the returned Set-Cookie headers — tt_auth now carries the chosen account token.',
      'Refresh user-scoped state client-side; the active user changed for every subsequent request.',
      'A 404 means that account is no longer signed in here (session expired or revoked) — refresh the roster and log in again.'
    ],
    requestExamples: [
      {
        name: 'Switch account',
        description: 'Activate another signed-in account.',
        method: 'POST',
        body: { userId: '64f000000000000000000002' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Active account switched.',
        body: {
          ok: true,
          user: { id: '64f000000000000000000002', username: 'nik' },
          accounts: [
            { user: { id: '64f000000000000000000001', username: 'lopu' }, active: false },
            { user: { id: '64f000000000000000000002', username: 'nik' }, active: true }
          ]
        }
      },
      {
        status: 404,
        description: 'The account is not signed in to this browser (or its session died).',
        body: { ok: false, error: 'That account is no longer signed in here', accounts: [] }
      }
    ]
  }),
  endpoint({
    id: 'auth-jwks',
    group: 'auth',
    title: 'JWKS discovery',
    endpoint: '/api/v1/auth/jwks',
    summary: 'Returns public ES256 JWT verification keys for external token verifiers.',
    detail: 'Services can call this route to discover public keys for validating Thingtime bearer tokens without sharing private signing material.',
    auth: {
      mode: 'none',
      description: 'Public discovery endpoint. No cookie or bearer token is required.'
    },
    methods: ['GET'],
    steps: [
      'Fetch the JWKS URL before validating a Thingtime JWT.',
      'If the route returns 503 with an empty keys array, asymmetric signing keys are not configured in this runtime.',
      'Cache successful keys for the Cache-Control lifetime, then refresh before accepting new tokens.',
      'Match the token header kid to a key entry before verifying the signature.'
    ],
    requestExamples: [
      {
        name: 'Discover signing keys',
        description: 'Read the public key set.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Public key set is configured.',
        body: { keys: [{ kty: 'EC', crv: 'P-256', kid: 'thingtime-key-id', use: 'sig', alg: 'ES256' }] }
      },
      {
        status: 503,
        description: 'No asymmetric public key is configured in this environment.',
        body: { keys: [] }
      }
    ]
  }),
  endpoint({
    id: 'auth-logout',
    group: 'auth',
    title: 'Logout',
    endpoint: '/api/v1/auth/logout',
    summary: 'Signs the active account out; other switcher accounts stay signed in unless all: true.',
    detail:
      'Use this endpoint to end browser sessions or revoke a bearer token session server-side. The active account session is revoked and removed from the switcher roster; the next roster account becomes active and is returned as user. Pass all: true to revoke every roster session and clear both cookies. The route is idempotent and returns ok even without a token.',
    auth: {
      mode: 'optional',
      description: 'Uses the auth cookie or Authorization: Bearer token when one exists.'
    },
    methods: ['POST'],
    steps: [
      'POST an empty JSON object, or { "all": true } to sign out every switcher account.',
      'If a token is present, Thingtime verifies it and revokes the session jti in MongoDB.',
      'Read user for the account active after logout — null means the browser is fully signed out.',
      'Store the returned Set-Cookie headers so tt_auth and the tt_accounts roster stay in sync.',
      'Treat repeated logout calls as success.'
    ],
    requestExamples: [
      {
        name: 'Logout current session',
        description: 'Sign out the active account; remaining switcher accounts stay signed in.',
        method: 'POST',
        body: {}
      },
      {
        name: 'Logout everywhere',
        description: 'Revoke every switcher account session in this browser.',
        method: 'POST',
        body: { all: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Active account signed out; another switcher account took over.',
        body: {
          ok: true,
          user: { id: '64f000000000000000000001', username: 'lopu' },
          accounts: [{ user: { id: '64f000000000000000000001', username: 'lopu' }, active: true }]
        }
      },
      {
        status: 200,
        description: 'Fully signed out.',
        body: { ok: true, user: null, accounts: [] }
      }
    ]
  }),
  endpoint({
    id: 'auth-me',
    group: 'auth',
    title: 'Current user',
    endpoint: '/api/v1/auth/me',
    summary: 'Returns the authenticated public user or null.',
    detail: 'Use this route for lightweight auth checks. It supports the same httpOnly cookie and bearer token model as the rest of the API.',
    auth: {
      mode: 'optional',
      description: 'Cookie or Authorization: Bearer token optional. Anonymous callers receive user: null.'
    },
    methods: ['GET'],
    steps: [
      'Send a GET request with credentials or an Authorization bearer token.',
			'Read user.storage for the canonical exact account-byte usage, allowance, remaining/overage, and reconciliation status.',
			'Treat the legacy flat used/remaining aliases as nullable compatibility fields; they are populated only when user.storage.status is ready.',
      'If user is null, prompt for login or continue in anonymous mode.',
      'Do not expect password hashes, raw session documents, or JWTs in this response.'
    ],
    requestExamples: [
      {
        name: 'Read current user',
        description: 'Resolve the current account from cookie or bearer token.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Anonymous request.',
        body: { user: null }
      },
      {
        status: 200,
        description: 'Authenticated request.',
        body: {
          user: {
            id: '64f000000000000000000001',
            username: 'service-sync',
            email: 'service@example.com',
            emailVerified: true,
            accountKind: 'service',
						storageAllowanceBytes: 5368709120,
						storageUsedBytes: 2941120,
						storageRemainingBytes: 5365768000,
						storageAccountingReady: true,
						storage: {
							usedBytes: 2941120,
							allowanceBytes: 5368709120,
							remainingBytes: 5365768000,
							overageBytes: 0,
							status: 'ready',
							accountingVersion: 1,
							reconciledAt: '2026-08-07T00:00:00.000Z'
						}
          }
        }
      }
    ]
  }),
  endpoint({
    id: 'auth-temporary',
    group: 'auth',
    title: 'Temporary browser user',
    endpoint: '/api/v1/auth/temporary',
    summary: 'Creates or reuses a recoverable temporary browser session user.',
    detail:
      'This is the first-session bootstrap used by /things. A genuinely anonymous browser receives a normal, private user Thing, bounded storage subscription, browser session, and account-switcher roster entry. Repeating the request with that live session is idempotent and returns the same user; the endpoint never bypasses ordinary Thing ownership or ACL checks.',
    auth: {
      mode: 'optional',
      description: 'A live cookie session is reused. Without one, the same-origin POST may create a rate-limited temporary account.'
    },
    methods: ['POST'],
    steps: [
      'POST once from a same-origin first-page loader; no body is required.',
      'Keep the returned httpOnly auth and account-roster cookies so the temporary space survives reloads and later account additions.',
      'Treat user.temporary as the signal that this is a browser-scoped temporary identity.',
      'All Thing reads and writes continue through the ordinary authenticated API paths.'
    ],
    requestExamples: [
      {
        name: 'Start or recover a temporary space',
        description: 'Idempotently resolve the browser session used by /things.',
        method: 'POST'
      }
    ],
    responseExamples: [
      {
        status: 201,
        description: 'A temporary account and browser session were created.',
        body: {
          ok: true,
          user: {
            id: '64f000000000000000000003',
            username: 'guest-a1b2c3d4e5f6',
            displayName: 'Anonymous',
            temporary: true
          },
          reused: false
        }
      },
      {
        status: 200,
        description: 'The browser already had a live user session.',
        body: { ok: true, user: { id: '64f000000000000000000003', temporary: true }, reused: true }
      },
      {
        status: 429,
        description: 'The per-IP temporary-account creation budget was exhausted.',
        body: { ok: false, error: 'Could not start another temporary space yet — please try again later' }
      }
    ]
  }),
  endpoint({
    id: 'auth-password-reset',
    group: 'auth',
    title: 'Password reset request',
    endpoint: '/api/v1/auth/password-reset',
    summary: 'Emails a single-use password reset link to a registered address.',
    detail:
      'Use this to start a password reset. The route always returns ok so account existence cannot be probed; when the email matches an account, a one-hour single-use reset link is delivered through the Thingtime email service. Requests are rate-limited per IP — the neutral response would otherwise hide a mail bomb.',
    auth: {
      mode: 'none',
      description: 'Public request endpoint — identity is proven later by the emailed token.'
    },
    methods: ['POST'],
    steps: [
      'POST the account email address.',
      'Treat the ok response as neutral — it does not confirm the account exists.',
      'The user opens the emailed link (/reset-password?token=…), which carries a single-use token valid for one hour.',
      'Finish with /api/v1/auth/password-reset/confirm using that token and the new password.',
      'Handle 429 when the per-IP request window is exhausted.'
    ],
    requestExamples: [
      {
        name: 'Request a reset link',
        description: 'Ask for a password reset email.',
        method: 'POST',
        body: { email: 'ada@example.com' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Request accepted (whether or not the account exists). Local/preview runs also return resetLink.',
        body: { ok: true }
      }
    ]
  }),
  endpoint({
    id: 'auth-password-reset-confirm',
    group: 'auth',
    title: 'Password reset confirm',
    endpoint: '/api/v1/auth/password-reset/confirm',
    summary: 'Burns a reset token, sets the new password, and revokes all sessions.',
    detail:
      'Use this with the token from the reset email. On success the password is replaced and every live session for the account is revoked, so stolen cookies or bearer tokens stop working immediately.',
    auth: {
      mode: 'none',
      description: 'The single-use emailed token is the credential.'
    },
    methods: ['POST'],
    steps: [
      'POST the reset token together with the new password (minimum 6 characters).',
      'Tokens are single-use and expire after one hour — expired/used tokens return 400.',
      'All existing sessions are revoked on success; the user logs in again with the new password.'
    ],
    requestExamples: [
      {
        name: 'Set a new password',
        description: 'Consume a reset token and rotate the password.',
        method: 'POST',
        body: { token: 'reset-token-from-the-email', password: 'a-new-password' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Password rotated and sessions revoked.',
        body: { ok: true }
      },
      {
        status: 400,
        description: 'Missing/expired/used token or invalid password.',
        body: { ok: false, error: 'This reset link has expired — request a new one' }
      }
    ]
  }),
  endpoint({
    id: 'auth-register',
    group: 'auth',
    title: 'Register user',
    endpoint: '/api/v1/auth/register',
    summary: 'Creates a user account, starts email verification, logs the browser in, and sets the auth cookie.',
    detail: 'This is the live user signup path. Tests and seed flows should call this endpoint instead of writing directly to MongoDB.',
    auth: {
      mode: 'none',
      description: 'Public signup endpoint.'
    },
    methods: ['POST'],
    steps: [
      'POST username, password, and email. displayName and meta are optional.',
      'Store the returned Set-Cookie header for browser clients.',
      'If verificationLink is present, it is a local/preview helper only; production sends email instead.',
      'Expect emailVerified to start false until the verification link is consumed.'
    ],
    requestExamples: [
      {
        name: 'Create user account',
        description: 'Register a standard browser/user account.',
        method: 'POST',
        body: {
          username: 'ada-lovelace',
          password: 'replace-with-a-long-password',
          email: 'ada@example.com',
          displayName: 'Ada Lovelace',
          meta: { source: 'external-app' }
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'User created and auth cookie set.',
        body: {
          ok: true,
          user: {
            id: '64f000000000000000000002',
            username: 'ada-lovelace',
            email: 'ada@example.com',
            emailVerified: false
          }
        }
      },
      {
        status: 400,
        description: 'Validation failed.',
        body: { ok: false, error: 'A valid email is required' }
      }
    ]
  }),
  endpoint({
    id: 'auth-resend-verification',
    group: 'auth',
    title: 'Resend verification',
    endpoint: '/api/v1/auth/resend-verification',
    summary: 'Requests another verification email without revealing whether an account exists.',
    detail:
      'This route intentionally returns ok for empty, unknown, already verified, and valid unverified emails so callers cannot enumerate accounts.',
    auth: {
      mode: 'none',
      description: 'Public anti-enumeration endpoint.'
    },
    methods: ['POST'],
    steps: [
      'POST an email address when the user asks for a new verification email.',
      'The route creates and sends a token only if the email belongs to an existing unverified account.',
      'Always treat { ok: true } as a neutral accepted response, not proof that an account exists.',
      'In local/preview, verificationLink may be returned for development testing.'
    ],
    requestExamples: [
      {
        name: 'Resend verification email',
        description: 'Request a new verification email.',
        method: 'POST',
        body: { email: 'ada@example.com' }
      },
      {
        name: 'Empty anti-enumeration request',
        description: 'Empty requests also return ok and do not reveal account state.',
        method: 'POST',
        body: {}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Accepted without revealing account state.',
        body: { ok: true }
      }
    ]
  }),
  endpoint({
    id: 'auth-service-account',
    group: 'auth',
    title: 'Service account provisioning',
    endpoint: '/api/v1/auth/service-account',
    summary: 'Creates a service-owned account with a non-expiring bearer token and 5 GiB storage allowance.',
    detail:
      'Use this endpoint to connect other apps to Thingtime backend data. The account is public self-service but must verify its email within seven days. Provisioning is rate limited per IP (each call mints a permanent token) and the request body is capped at 16 KiB.',
    auth: {
      mode: 'none',
      description: 'Public endpoint, rate limited per IP. Email verification is required after creation.'
    },
    methods: ['POST'],
    steps: [
      'POST a serviceName and valid email. username, displayName, and meta are optional.',
      'Store accessToken securely server-side; it has no exp claim and should be treated like an API key.',
      'Send Authorization: Bearer <accessToken> to authenticated Thingtime API routes.',
      'Complete email verification before verificationRequiredBy to keep the integration trustworthy.'
    ],
    requestExamples: [
      {
        name: 'Create service account',
        description: 'Provision an integration account for a backend service.',
        method: 'POST',
        body: {
          serviceName: 'My Sync Worker',
          username: 'my-sync-worker',
          email: 'sync@example.com',
          displayName: 'My Sync Worker',
          meta: { app: 'calendar-sync', environment: 'production' }
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Service account created.',
        body: {
          ok: true,
          accessToken: 'eyJhbGciOiJFUzI1NiIsImtpZCI6InRoaW5ndGltZSJ9...',
          tokenType: 'Bearer',
          expiresAt: null,
          verificationRequiredBy: '2026-07-15T00:00:00.000Z',
          storageAllowanceBytes: 5368709120,
          user: {
            accountKind: 'service',
						emailVerified: false,
						storageAllowanceBytes: 5368709120,
						storageUsedBytes: 0,
						storageAccountingReady: true,
						storage: {
							usedBytes: 0,
							allowanceBytes: 5368709120,
							remainingBytes: 5368709120,
							overageBytes: 0,
							status: 'ready',
							accountingVersion: 1,
							reconciledAt: '2026-07-15T00:00:00.000Z'
						}
          }
        }
      },
      {
        status: 400,
        description: 'A valid email is required.',
        body: { ok: false, error: 'A valid email is required' }
      },
      {
        status: 429,
        description: 'Too many provisioning requests from this IP inside the window.',
        body: { ok: false, error: 'Too many service accounts from this address — please wait before provisioning more 🌸' }
      }
    ],
    notes: [
      'The bearer token is intentionally non-expiring; rotate it by creating a replacement service account when needed.',
      'Provisioning is rate limited per IP and fail-closed: if the limiter store is unreachable the route returns 503 rather than minting unmetered tokens.'
    ]
  }),
  endpoint({
    id: 'auth-two-factor',
    group: 'auth',
    title: 'Email 2FA settings',
    endpoint: '/api/v1/auth/two-factor',
    summary: 'Reads or toggles opt-in email 2FA for the current account.',
    detail:
      'When enabled, POST /api/v1/login stops minting sessions from a password alone: it returns { requiresOtp, challenge } and emails a security code that completes the login. Enabling requires a verified email address.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires the httpOnly session cookie or an Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET returns the current enabled state for the session user.',
      'POST { enabled: true } turns email 2FA on (requires a verified email).',
      'POST { enabled: false } turns it off.',
      'Subsequent logins follow the two-step challenge flow documented on /api/v1/login.'
    ],
    requestExamples: [
      {
        name: 'Enable email 2FA',
        description: 'Require an emailed security code on every login.',
        method: 'POST',
        body: { enabled: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Setting applied.',
        body: { ok: true, enabled: true }
      },
      {
        status: 400,
        description: 'Email not verified yet.',
        body: { ok: false, error: 'Verify your email before enabling email 2FA' }
      },
      {
        status: 401,
        description: 'No session or bearer token.',
        body: { ok: false, error: 'Unauthorized' }
      }
    ]
  }),
  endpoint({
    id: 'auth-verify-email',
    group: 'auth',
    title: 'Verify email',
    endpoint: '/api/v1/auth/verify-email',
    summary: 'Consumes an email verification token and redirects to login with a status.',
    detail: 'This endpoint is designed for email links. API clients usually follow redirects or inspect the Location header.',
    auth: {
      mode: 'none',
      description: 'Public token consumption endpoint.'
    },
    methods: ['GET'],
    steps: [
      'Open the verification URL with token as a query parameter.',
      'Thingtime burns the token so it cannot be reused.',
      'Successful tokens mark the user emailVerified and redirect to /login?verify=success.',
      'Missing, expired, or invalid tokens redirect to /login with a reason in the verify query parameter.'
    ],
    requestExamples: [
      {
        name: 'Verify token',
        description: 'Consume an email verification token.',
        method: 'GET',
        query: { token: 'verification-token-from-email' }
      }
    ],
    responseExamples: [
      {
        status: 302,
        description: 'Token accepted.',
        headers: { Location: '/login?verify=success' }
      },
      {
        status: 302,
        description: 'Token missing.',
        headers: { Location: '/login?verify=missing' }
      }
    ]
  }),
  endpoint({
    id: 'crypto',
    group: 'crypto',
    title: 'Crypto tools',
    endpoint: '/api/v1/crypto',
		summary: 'Lists crypto standards and runs key generation, JWT verification, signature verification, key matching, and password hashing helpers.',
    detail:
      'Use this route for Thingtime-compatible ES256 key workflows and diagnostics. POST bodies are intent-driven. intent: hash-password additionally turns a password into the exact bcrypt hash Thingtime stores (cost 10, the auth/passwords.ts settings) and returns a paste-ready mongosh snippet that writes it into a user — the manual recovery path for a database you own when the emailed reset flow is not an option. It is a PURE computation: no database is read or written, no account is looked up, and nothing about who exists is revealed. Because bcrypt is deliberately CPU-heavy, this intent is rate-limited per IP (crypto.hashPassword).',
    auth: {
      mode: 'none',
      description:
        'Public helper endpoint. Do not post private production secrets from untrusted clients. hash-password is deliberately anonymous (being locked out is the reason to use it) and never touches the database — writing the hash is a manual step you run against your own db.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET the route to list supported standards and Thingtime auth compatibility.',
      'POST intent: generate-key-pair to create an ES256 key pair for development or integration setup.',
      'POST intent: verify-jwt, verify-signature, or match-key-pair with the required material for diagnostics.',
      'POST intent: hash-password with { password } (or { generate: true, length }) plus an optional username to template the snippet; the response hash is re-verified against its own input before it is returned.',
      'Run the returned mongosh snippet against your database: things-era users keep passwordHash INSIDE the secure BinData blob, so it unpacks, edits, repacks and bumps secureVersion — a plain $set of passwordHash would write a field nothing reads.',
      'Handle 400 responses for unsupported intents or invalid crypto input, and 429 when the hashing budget is exhausted.'
    ],
    requestExamples: [
      {
        name: 'List standards',
        description: 'Read supported crypto standards.',
        method: 'GET'
      },
      {
        name: 'Generate ES256 key pair',
        description: 'Generate a development key pair.',
        method: 'POST',
        body: { intent: 'generate-key-pair', standard: 'ES256' }
      },
      {
        name: 'Hash a password',
        description: 'Hash a chosen password and template the rotate snippet for a user.',
        method: 'POST',
        body: { intent: 'hash-password', password: 'correct-horse-battery', username: 'ada-lovelace' }
      },
      {
        name: 'Generate + hash',
        description: 'Have a strong password generated, hashed, and echoed back once.',
        method: 'POST',
        body: { intent: 'hash-password', generate: true, length: 32, username: 'ada-lovelace' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Supported standards.',
        body: { ok: true, standards: [{ value: 'ES256', label: 'ECDSA P-256 + SHA-256', thingtimeAuthCompatible: true }] }
      },
      {
        status: 200,
        description: 'Hashed password. `password` is echoed ONLY when the endpoint generated it.',
        body: {
          ok: true,
          result: {
            algorithm: 'bcrypt',
            cost: 10,
            hash: '$2b$10$…',
            verified: true,
            password: null,
            generated: false,
            meetsRegisterPolicy: true,
            collections: { things: 'things_v2', users: 'users_v2' },
            mongosh: '// Thingtime — set a user’s password hash by hand …'
          }
        }
      },
      {
        status: 400,
        description: 'Unknown intent, or hash-password called with no password and generate unset.',
        body: { ok: false, error: 'Unknown crypto action.' }
      },
      {
        status: 429,
        description: 'Hashing budget exhausted (bcrypt is CPU-heavy).',
        body: { ok: false, error: 'Hashing is CPU-heavy — take a breather 🌸' }
      }
    ],
    notes: [
      'The hash is self-verified before return: a value that would not authenticate can never be handed out.',
      'A manual rotation does NOT revoke existing sessions — clear them separately if that matters.',
      'Passwords are never logged or persisted by this endpoint; a supplied password is not echoed back.'
    ]
  }),
  endpoint({
    id: 'email-config',
    group: 'email',
    title: 'Email delivery config',
    endpoint: '/api/v1/email/config',
    summary: 'Returns the sanitized email delivery configuration for diagnostics.',
    detail:
      'Use this to check which provider (console or SES), region, sender addresses, and sandbox settings the runtime resolved — no credentials are ever included.',
    auth: {
      mode: 'none',
      description: 'Public diagnostic endpoint returning non-secret configuration only.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET the endpoint (POST behaves identically).',
      'Read provider to confirm whether real SES delivery or console logging is active.',
      'Use sesSandbox and testRecipient to plan /tests email checks.'
    ],
    requestExamples: [
      {
        name: 'Read email config',
        description: 'Inspect the resolved delivery configuration.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Sanitized email configuration.',
        body: {
          ok: true,
          email: {
            provider: 'console',
            region: 'us-east-1',
            configurationSetName: null,
            transactionalFrom: 'Thingtime <no-reply@thingtime.com>',
            newsletterFrom: 'Thingtime Updates <updates@thingtime.com>',
            sesSandbox: false,
            sandboxSendDelayMs: 0,
            testRecipient: 'support@thingtime.com',
            testRecipientDomain: 'thingtime.com'
          }
        }
      }
    ]
  }),
  endpoint({
    id: 'email-test-otp',
    group: 'email',
    title: 'Email OTP test send',
    endpoint: '/api/v1/email/test-otp',
    summary: 'Sends a test security-code email to the configured test recipient.',
    detail:
      'Dev/preview-only helper for the /tests page: it exercises the OTP template and delivery service end to end. Production environments return 403, and recipients are restricted to the configured test address (or a plus alias of it).',
    auth: {
      mode: 'none',
      description: 'Gated by environment (local development and Vercel previews), not by session.'
    },
    methods: ['POST'],
    steps: [
      'POST an email matching the configured test recipient or one of its plus aliases.',
      'Optionally pass code and expiresMinutes; a random six-digit code is generated otherwise.',
      'Inspect the returned delivery result and the email_messages record it created.'
    ],
    requestExamples: [
      {
        name: 'Send a test OTP',
        description: 'Deliver a security-code email to the test recipient.',
        method: 'POST',
        body: { email: 'support+otp-test@thingtime.com' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Test email queued/sent.',
        body: { ok: true, result: { delivered: false, via: 'console', status: 'logged' } }
      },
      {
        status: 403,
        description: 'Not a dev/preview environment.',
        body: { ok: false, error: 'Email OTP test sends are available only in local development and Vercel previews.' }
      }
    ]
  }),
  endpoint({
    id: 'health-frontend',
    group: 'health',
    title: 'Frontend health',
    endpoint: '/api/v1/health/frontend',
    summary: 'Checks whether a Thingtime frontend shell is reachable.',
    detail: 'Used by environment status UI to verify local, preview, or remote frontend availability.',
    auth: {
      mode: 'none',
      description: 'Public health endpoint.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Call without query parameters to check the current origin.',
      'Pass target or origin query parameters when checking another Thingtime environment.',
      'Read ok, state, statusCode, responseMs, and shellDetected for diagnostics.',
      'Treat ok false as a health signal, not a transport failure.'
    ],
    requestExamples: [
      {
        name: 'Check current frontend',
        description: 'Verify the frontend shell on the current origin.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Frontend status shape.',
        body: { ok: true, service: 'frontend', state: 'ready', shellDetected: true, statusCode: 200 }
      }
    ]
  }),
  endpoint({
    id: 'health-mongodb',
    group: 'health',
    title: 'MongoDB health',
    endpoint: '/api/v1/health/mongodb',
    summary: 'Returns MongoDB connectivity for the current or target environment.',
    detail: 'This route wraps the MongoDB status helper and can proxy remote health checks through the environment status resolver.',
    auth: {
      mode: 'none',
      description: 'Public health endpoint. Secrets are sanitized from responses.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Call without query parameters for current runtime MongoDB health.',
      'Pass target or origin query parameters to compare another deployment when supported.',
      'Read connected, host, dbName, pingMs, checkedAt, and error.',
      'Do not expect raw credentials in host; connection strings are sanitized.'
    ],
    requestExamples: [
      {
        name: 'Check MongoDB',
        description: 'Check current MongoDB connection state.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'MongoDB health shape.',
        body: { connected: true, host: 'mongodb://localhost:27017/thingtime', dbName: 'thingtime', pingMs: 4 }
      }
    ]
  }),
  endpoint({
    id: 'health-nitro',
    group: 'health',
    title: 'Nitro health',
    endpoint: '/api/v1/health/nitro',
    summary: 'Reports Nitro API runtime readiness.',
    detail: 'Use this endpoint to confirm the API server is alive and to compare local versus remote runtime status.',
    auth: {
      mode: 'none',
      description: 'Public health endpoint.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Call without query parameters for current runtime status.',
      'Pass target or origin query parameters to check a remote Thingtime runtime when supported.',
      'Read service, state, runtime, nodeEnv, and responseMs.',
      'Use this before deeper API tests to separate server availability from endpoint behavior.'
    ],
    requestExamples: [
      {
        name: 'Check Nitro',
        description: 'Confirm the Nitro API is ready.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Nitro is ready.',
        body: { ok: true, service: 'nitro', state: 'ready', runtime: 'nitro' }
      }
    ]
  }),
  endpoint({
    id: 'health-vercel',
    group: 'health',
    title: 'Vercel health',
    endpoint: '/api/v1/health/vercel',
    summary: 'Returns Vercel deployment status or a safe unavailable shape.',
    detail: 'This endpoint powers environment status displays and avoids leaking dashboard credentials.',
    auth: {
      mode: 'none',
      description: 'Public health endpoint. It only returns status data exposed by server-side configuration.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Call without query parameters for current Vercel deployment status.',
      'Pass target or origin query parameters for remote environment checks when supported.',
      'Read configured, state, label, hasError, and error for UI diagnostics.',
      'Handle configured false as an expected state outside Vercel-enabled runtimes.'
    ],
    requestExamples: [
      {
        name: 'Check Vercel',
        description: 'Read deployment status for the current runtime.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Vercel status shape.',
        body: { configured: true, state: 'READY', label: 'Vercel: ready', hasError: false }
      }
    ]
  }),
  endpoint({
    id: 'login',
    group: 'auth',
    title: 'Login',
    endpoint: '/api/v1/login',
    summary: 'Validates username/password credentials and sets the auth cookie.',
    detail: 'Use this for browser login. API clients that need service integration should prefer the service-account endpoint and bearer token.',
    auth: {
      mode: 'none',
      description: 'Public credential exchange endpoint.'
    },
    methods: ['POST'],
    steps: [
      'POST username and password.',
      'If the account has email 2FA enabled, the response is { requiresOtp: true, challenge } and a code is emailed — POST { challenge, code } to this same endpoint to finish.',
      'Store the Set-Cookie response header for browser clients.',
      'Use /api/v1/auth/me after login to confirm the current user.',
      'Handle 401 for invalid credentials/codes, 429 for rate-limited attempts or exhausted OTP retries, and 500 for unavailable backing services.'
    ],
    requestExamples: [
      {
        name: 'Login user',
        description: 'Authenticate a username/password account.',
        method: 'POST',
        body: { username: 'ada-lovelace', password: 'replace-with-the-user-password' }
      },
      {
        name: 'Complete email 2FA login',
        description: 'Finish a login that returned requiresOtp using the emailed security code.',
        method: 'POST',
        body: { challenge: 'challenge-id-from-the-first-response', code: '123456' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Login succeeded and auth cookie was set.',
        body: { ok: true, user: { id: '64f000000000000000000002', username: 'ada-lovelace' } }
      },
      {
        status: 200,
        description: 'Email 2FA is enabled — a security code was emailed; no session yet.',
        body: { ok: true, requiresOtp: true, challenge: 'challenge-id', expiresAt: '2026-01-01T00:10:00.000Z' }
      },
      {
        status: 401,
        description: 'Invalid credentials.',
        body: { ok: false, error: 'Invalid username or password' }
      }
    ]
  }),
  endpoint({
    id: 'lopu-musing',
    group: 'lopu',
    title: 'Lopu musing stream',
    endpoint: '/api/v1/lopu/musing',
    summary: 'Streams a short Lopu musing as newline-delimited JSON.',
    detail:
      'The stream uses weather/time context from Vercel geo headers when present and falls back to a canned stream if no AI provider is configured or quota is exhausted.',
    auth: {
      mode: 'optional',
      description: 'Anonymous calls are allowed. Auth may affect rate-limit accounting when provider-backed output is enabled.'
    },
    methods: ['GET'],
    steps: [
      'Open a GET request with Accept: application/x-ndjson or Accept: */*.',
      'Read each newline as a JSON event.',
      'Append delta.text values until a done event arrives.',
      'Inspect X-Thingtime-Lopu-Rate-Limited to know whether the fallback path was used.'
    ],
    requestExamples: [
      {
        name: 'Stream musing',
        description: 'Read an NDJSON stream of Lopu events.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'NDJSON stream events.',
        body: [{ type: 'meta', source: 'fallback', mode: 'weather' }, { type: 'delta', text: 'Lopu is thinking...' }, { type: 'done' }]
      }
    ]
  }),
  endpoint({
    id: 'mongodb-endpoint',
    group: 'mongodb',
    title: 'MongoDB data endpoint',
    endpoint: '/api/v1/mongodb/endpoint',
    summary: 'Read or change the MongoDB endpoint the data plane uses for this browser session.',
    detail:
      'Thin-frontend mode: the session can point the open data plane (things, feed, search, comments, reactions, schemas, app-data) at any reachable MongoDB. Identity, auth and the protected system kinds always stay on the home Thingtime DB. The override is an httpOnly session cookie (tt_mongo) — or send an x-tt-mongo-url header per request from API clients. Activation probes the endpoint (connect + ping) before accepting it. Responses never include the URL itself, only the credentials-stripped host and db name.',
    auth: {
      mode: 'optional',
			description: 'Works logged out for { url } and { reset }. Selecting a saved endpoint ({ savedId }) requires a signed-in session.'
    },
    methods: ['GET', 'POST', 'DELETE'],
    steps: [
      'GET to read the active endpoint: { endpoint: { custom, host, dbName, savedId }, defaultHost }.',
      'POST { url } with a mongodb:// or mongodb+srv:// URL to activate it for this browser session.',
      'POST { savedId } (signed in) to activate one of your saved endpoints.',
      'POST { reset: true } or send DELETE to return to the Thingtime default.',
      'A failed probe returns 422 with a safe error — the previous endpoint stays active.'
    ],
    requestExamples: [
      {
        name: 'Read active endpoint',
        description: 'Which MongoDB the data plane currently uses.',
        method: 'GET'
      },
      {
        name: 'Activate a custom endpoint',
        description: 'Point the data plane at a custom MongoDB for this session.',
        method: 'POST',
        body: { url: 'mongodb://localhost:27017/mydb' }
      },
      {
        name: 'Back to default',
        description: 'Clear the override.',
        method: 'POST',
        body: { reset: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Custom endpoint active.',
        body: {
          ok: true,
          endpoint: { custom: true, host: 'localhost:27017', dbName: 'mydb', savedId: null },
          defaultHost: 'cluster0.mongodb.net'
        }
      },
      {
        status: 422,
        description: 'Endpoint unreachable — nothing changed.',
        body: { ok: false, error: 'MongoServerSelectionError (ECONNREFUSED)' }
      }
    ]
  }),
  endpoint({
    id: 'mongodb-endpoints',
    group: 'mongodb',
    title: 'Saved MongoDB endpoints',
    endpoint: '/api/v1/mongodb/endpoints',
    summary: 'Manage the signed-in user’s saved data-plane MongoDB endpoints.',
    detail:
      'Saved endpoints persist in the user’s private secure state on the home DB, with the Thingtime default always available. Saved URLs may embed credentials, so responses only ever return the sanitized host and db name. Activate a saved endpoint via POST /api/v1/mongodb/endpoint with { savedId }.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Session cookie or Bearer token. Endpoints belong to the signed-in account.'
    },
    methods: ['GET', 'POST', 'DELETE'],
    steps: [
      'GET to list saved endpoints; the one active for this session carries active: true.',
      'POST { name?, url } to save an endpoint (probed first; duplicates and >20 entries are rejected).',
      'DELETE { id } to remove one — if it is the session’s active endpoint the override is cleared too.',
      'Activate with POST /api/v1/mongodb/endpoint { savedId }.'
    ],
    requestExamples: [
      {
        name: 'List saved endpoints',
        description: 'All endpoints saved to this account.',
        method: 'GET'
      },
      {
        name: 'Save an endpoint',
        description: 'Persist a custom MongoDB endpoint.',
        method: 'POST',
        body: { name: 'Homelab', url: 'mongodb://user:pass@localhost:27017/mydb' }
      },
      {
        name: 'Remove an endpoint',
        description: 'Delete a saved endpoint by id.',
        method: 'DELETE',
        body: { id: '665f0c2ab1d2c300a1b2c3d4' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Saved endpoints.',
        body: {
          ok: true,
          endpoints: [
            {
              id: '665f0c2ab1d2c300a1b2c3d4',
              name: 'Homelab',
              host: 'localhost:27017',
              dbName: 'mydb',
              createdAt: '2026-07-19T00:00:00.000Z',
              active: true
            }
          ],
          activeSavedId: '665f0c2ab1d2c300a1b2c3d4'
        }
      }
    ]
  }),
  endpoint({
    id: 'mongodb-get-connection',
    group: 'mongodb',
    title: 'MongoDB connection config',
    endpoint: '/api/v1/mongodb/get-connection',
    summary: 'Returns sanitized MongoDB host information for diagnostics.',
    detail: 'Use this endpoint to check which MongoDB host the runtime is configured to use without exposing credentials.',
    auth: {
      mode: 'none',
      description: 'Development diagnostic endpoint. Returned host is sanitized.'
    },
    methods: ['POST'],
    steps: [
      'POST an empty JSON object.',
      'Read data.host to confirm the configured MongoDB target.',
      'Handle 500 if MONGODB_CONNECTION_STRING is missing or invalid.',
      'Never use this response as a credential source; passwords are stripped.'
    ],
    requestExamples: [
      {
        name: 'Read sanitized host',
        description: 'Check the configured MongoDB host.',
        method: 'POST',
        body: {}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Sanitized connection host.',
        body: {
          message: 'Early return triggered in API V1 MongoDB Get Connection action: successful',
          data: { host: 'mongodb://localhost:27017/thingtime' }
        }
      }
    ]
  }),
  endpoint({
    id: 'mongodb-populate',
    group: 'mongodb',
    title: 'MongoDB populate',
    endpoint: '/api/v1/mongodb/populate',
    summary: 'Runs the MongoDB setup/populate script.',
    detail: 'This is a mutating development utility. Use it carefully because it initializes or updates local Thingtime MongoDB state.',
    auth: {
      mode: 'none',
      description: 'Development utility endpoint. Restrict exposure by environment and network controls.'
    },
    methods: ['POST'],
    steps: [
      'POST an empty JSON object from a trusted development environment.',
      'The route runs the shared MongoDB setup script.',
      'Read data.ret for setup output.',
      'Avoid calling this from production automation unless explicitly intended.'
    ],
    requestExamples: [
      {
        name: 'Populate MongoDB',
        description: 'Run setup/populate for a development database.',
        method: 'POST',
        body: {}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Populate script completed.',
        body: { message: 'Early return triggered in Populate action: successful', data: { ret: true } }
      }
    ],
    notes: ['This route mutates database state. It is present for local/dev workflows and test harness coverage.']
  }),
  endpoint({
    id: 'mongodb-raw-results',
    group: 'mongodb',
    title: 'MongoDB query workbench',
    endpoint: '/api/v1/mongodb/raw-results',
    summary: 'Advertises and runs bounded, read-only MongoDB queries for the no-code admin workbench.',
    detail:
      'GET returns the server-owned capability catalogue. POST accepts a structured query built from filters, typed Extended JSON values, projection, sort, collation, index hints, or a read-only aggregation pipeline. Results are capped by document count, response bytes, and execution time. Mutations, change streams, operational/session inspection, server-side JavaScript, arbitrary databases, and unknown collections are rejected recursively.',
    auth: {
      mode: 'session-or-bearer',
      description:
        'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist). Every request is re-authorized and query execution is rate-limited.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET the endpoint as an admin to load the exact collections, operations, stages, blocked keys, and resource limits.',
      'Choose one allowlisted Thingtime collection and a read operation: find, findOne, exact/estimated count, distinct, aggregate, indexes, or collection stats.',
      'POST the structured request. Use canonical MongoDB Extended JSON wrappers such as $oid, $date, $numberLong, and $regularExpression for typed values.',
      'Read results, resultCount, durationMs, truncated, redactedFields, and explain from the response.',
      'Handle 400 for invalid/unsafe queries, 401/403 for non-admin callers, 413 for oversized bodies, 429 for rate limiting, and 503 when MongoDB is unavailable.'
    ],
    requestExamples: [
      {
        name: 'Find recent posts',
        description: 'Run a bounded, sorted query from the no-code builder.',
        method: 'POST',
        body: {
          collection: 'things',
          operation: 'find',
          filter: { thingtime: { $all: ['post'] } },
          projection: { shareId: 1, thingtime: 1, crystal: 1, createdAt: 1, _id: 0 },
          sort: { createdAt: -1 },
          limit: 25,
          skip: 0,
          maxTimeMS: 5000,
          explain: false
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'A successful bounded query.',
        body: {
          ok: true,
          operation: 'find',
          collection: 'things',
          results: [],
          resultCount: 0,
          durationMs: 4.2,
          truncated: false,
          redactedFields: 0,
          explain: false
        }
      }
    ],
    notes: [
      'This endpoint is an admin diagnostic surface, not an integration API. App data flows should use the higher-level Thingtime endpoints.',
      'Passwords, credentials, secrets, tokens, JWTs, session/roster identifiers, private keys, and credentialed MongoDB URLs are always redacted.',
      'Aggregation and computed projections are disabled for authentication/config collections so a user expression cannot rename a secret before redaction.',
      '$out, $merge, $where, $function, $accumulator, change streams, session inspection, and raw database commands are deliberately unavailable.'
    ]
  }),
  endpoint({
    id: 'mongodb-status',
    group: 'mongodb',
    title: 'MongoDB status',
    endpoint: '/api/v1/mongodb/status',
    summary: 'Returns MongoDB connection status for UI status checks and API tests.',
    detail: 'This route responds with HTTP 200 even when MongoDB is down; the body connected field carries the health state.',
    auth: {
      mode: 'none',
      description: 'Public health endpoint. Credentials are sanitized.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Send GET for normal status checks or POST for API tester parity.',
      'Read connected, host, dbName, pingMs, collections, checkedAt, and error.',
      'Treat connected false as a service-health result rather than a failed HTTP request.',
      'Use /api/v1/mongodb/status-data when you need a resource-only JSON endpoint.'
    ],
    requestExamples: [
      {
        name: 'Check MongoDB status',
        description: 'Read connection status.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Connection status.',
        body: { connected: true, host: 'mongodb://localhost:27017/thingtime', dbName: 'thingtime', pingMs: 4 }
      }
    ]
  }),
  endpoint({
    id: 'mongodb-status-data',
    group: 'mongodb',
    title: 'MongoDB status data',
    endpoint: '/api/v1/mongodb/status-data',
    summary: 'Resource-only JSON version of MongoDB status.',
    detail: 'Use this route for plain fetch calls that should never render the in-app API tester component.',
    auth: {
      mode: 'none',
      description: 'Public health endpoint. Credentials are sanitized.'
    },
    methods: ['GET'],
    steps: [
      'Send GET from dashboards, status widgets, or health checks.',
      'Read the same MongoDB connection shape returned by /api/v1/mongodb/status.',
      'Use connected false and error fields for diagnostics.',
      'Prefer this endpoint over /status when a JSON-only resource is required.'
    ],
    requestExamples: [
      {
        name: 'Read MongoDB JSON status',
        description: 'Fetch status data only.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Connection status.',
        body: { connected: false, host: null, dbName: null, pingMs: null, error: 'connect ECONNREFUSED' }
      }
    ]
  }),
  endpoint({
    id: 'template',
    group: 'template',
    title: 'Template action',
    endpoint: '/api/v1/template',
    summary: 'Legacy test/template API action.',
    detail: 'This route is retained as a simple API action harness and returns a predictable JSON message.',
    auth: {
      mode: 'none',
      description: 'Public development/test endpoint.'
    },
    methods: ['POST'],
    steps: [
      'POST any JSON object.',
      'Use the response to verify the catch-all route/action plumbing.',
      'Do not build production integrations on this placeholder route.',
      'Use specific API endpoints for real Thingtime operations.'
    ],
    requestExamples: [
      {
        name: 'Call template action',
        description: 'Exercise a simple POST action.',
        method: 'POST',
        body: {}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Template response.',
        body: { message: 'Early return triggered in login action: Template API' }
      }
    ]
  }),
	endpoint({
		id: 'attachment-uploads',
		group: 'attachments',
		title: 'Start attachment upload',
		endpoint: '/api/v1/attachments/uploads',
		summary: 'Reserves account storage and starts a private, checksummed S3 multipart upload.',
		detail:
			'Creates a billable pending attachment before S3 accepts any bytes, preventing concurrent uploads from oversubscribing the account storage tier. ' +
			'A client-generated requestId makes ambiguous starts idempotent for the same owner, exact metadata, and purpose. The server derives an owner-scoped opaque attachment id, so another account using the same requestId neither collides nor learns that it exists. The object key and multipart id remain private. Request presigned URLs in bounded batches from /uploads/parts.',
		auth: {
			mode: 'session-or-bearer',
			description:
				'Requires a full revocable user session (httpOnly cookie or its Bearer session JWT); PAT, app, and service-account tokens are rejected.'
		},
		methods: ['POST'],
		steps: [
			'POST a stable random requestId, filename, browser-reported contentType, exact sizeBytes, and the surface purpose: post, comment, message, profile-avatar, profile-banner, or custom-emoji.',
			'Split the file using partSizeBytes; the final part may be smaller.',
			'Compute base64 SHA-256 for each part and request its signed PUT URL.',
			'Abort unused uploads and honor deferred/retryAt while the conservative storage reservation settles.'
		],
		requestExamples: [
			{
				name: 'Reserve a video upload',
				description: 'The MIME value is advisory; final type comes from server-side magic-byte detection.',
				method: 'POST',
				body: {
					requestId: '3bda8208-625c-4f5d-941f-348020021848',
					filename: 'launch.mp4',
					contentType: 'video/mp4',
					sizeBytes: 18874368
				}
			},
			{
				name: 'Reserve a profile avatar',
				description: 'Profile media is limited to a supported raster image of at most 64 MiB.',
				method: 'POST',
				body: {
					requestId: '8de83d1a-898b-45ad-b9a2-caf2a99b27e3',
					filename: 'avatar.webp',
					contentType: 'image/webp',
					sizeBytes: 524288,
					purpose: 'profile-avatar'
				}
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Quota reserved and MPU created.',
				body: {
					ok: true,
					upload: {
						id: 'att_3f9a7d2c5b1e8046a39f12dc7b5e90186d437be2a059c8f1467e3b9d1c4a502e',
						partSizeBytes: 8388608,
						partCount: 3,
						expiresAt: '2026-08-10T00:00:00.000Z'
					}
				}
			},
			{ status: 507, description: 'Storage tier allowance exceeded.', body: { ok: false, error: 'This would exceed the account storage allowance' } }
		],
		notes: [
			'The bucket remains private. Browser uploads use short-lived presigned UploadPart URLs, not public object access.',
			'Post, comment, message, and custom-emoji attachments are unavailable while a custom MongoDB data endpoint is active. Profile media remains home-pinned identity data and may still use the private profile purposes.',
			'Custom emojis accept one GIF, PNG, JPEG, or WebP image up to 512 KiB. Profile media accepts one supported raster image up to 64 MiB.'
		]
	}),
	endpoint({
		id: 'attachment-upload-parts',
		group: 'attachments',
		title: 'Sign attachment parts',
		endpoint: '/api/v1/attachments/uploads/parts',
		summary: 'Issues checksum-locked presigned UploadPart URLs in bounded batches.',
		detail:
			'Each returned URL is short-lived and signs the exact server-derived Content-Length plus x-amz-checksum-sha256 header. The browser uploads the raw slice directly to S3, lets the browser set Content-Length, and must send the returned checksum header unchanged. The server never proxies large file bodies.',
		auth: {
			mode: 'session-or-bearer',
			description: 'Requires the owning full user session; PAT, app, and service-account tokens are rejected.'
		},
		methods: ['POST'],
		steps: [
			'Compute SHA-256 over each raw file slice and base64-encode the 32-byte digest.',
			'Request at most 20 unique part numbers per call.',
			'PUT each slice to its URL with only the returned checksum header; use a Blob with an empty MIME type.',
			'Retry a failed part by requesting a fresh URL before the upload expires.'
		],
		requestExamples: [
			{
				name: 'Sign two parts',
				description: 'Checksums are illustrative base64 SHA-256 values.',
				method: 'POST',
				body: {
					uploadId: '3bda8208-625c-4f5d-941f-348020021848',
					parts: [
						{ partNumber: 1, checksumSha256: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' },
						{ partNumber: 2, checksumSha256: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA=' }
					]
				}
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Signed part URLs.',
				body: {
					ok: true,
					parts: [
						{
							partNumber: 1,
							url: 'https://example-private-bucket.s3.ap-southeast-2.amazonaws.com/objects/example?...',
							expiresAt: '2026-08-09T00:10:00.000Z',
							headers: { 'x-amz-checksum-sha256': 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }
						}
					]
				}
			}
		]
	}),
	endpoint({
		id: 'attachment-upload-complete',
		group: 'attachments',
		title: 'Complete attachment upload',
		endpoint: '/api/v1/attachments/uploads/complete',
		summary: 'Verifies every S3 part and publishes canonical attachment metadata idempotently.',
		detail:
			'The server lists parts itself, requires consecutive numbers, exact expected sizes, ETags, and SHA-256 checksums, then completes and HEAD-verifies the object. ' +
			'It reads only a small prefix to detect an inline-safe raster/video type (AVIF/GIF/JPEG/PNG/WebP images; MP4, WebM, QuickTime, M4V, Ogg, 3GPP, 3GPP2, and Matroska video). ' +
			'Active and generic formats stay application/octet-stream downloads, with the sniffed container preserved as detectedContentType display metadata when one was recognized. Repeating a successful request is safe.',
		auth: {
			mode: 'session-or-bearer',
			description: 'Requires the owning full user session; PAT, app, and service-account tokens are rejected.'
		},
		methods: ['POST'],
		steps: [
			'Wait for every direct S3 PUT to succeed.',
			'POST the uploadId; do not send browser-trusted ETags or sizes.',
			'Store the returned canonical {id,name,size,contentType,mediaKind} metadata (plus detectedContentType when the object stays a generic download).',
			'Pass the attachment id in attachmentIds when creating its purpose-matched post, comment, message, or custom emoji; profile slots use their dedicated attachment-id fields. The attachmentIds order IS the display order, and PATCH /api/v1/things { id, attachmentIds } re-sorts a post’s bound set later.'
		],
		requestExamples: [
			{
				name: 'Finalize upload',
				description: 'The server derives the part manifest from S3.',
				method: 'POST',
				body: { uploadId: 'att_3f9a7d2c5b1e8046a39f12dc7b5e90186d437be2a059c8f1467e3b9d1c4a502e' }
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Ready attachment metadata.',
				body: {
					ok: true,
					attachment: {
						id: '3bda8208-625c-4f5d-941f-348020021848',
						name: 'launch.mp4',
						size: 18874368,
						contentType: 'video/mp4',
						mediaKind: 'video'
					}
				}
			},
			{
				status: 409,
				description: 'Parts are incomplete; the same MPU can be retried.',
				body: {
					ok: false,
					error: 'Upload parts are incomplete',
					code: 'upload_parts_retryable',
					retryable: true
				}
			}
		]
	}),
	endpoint({
		id: 'attachment-upload-abort',
		group: 'attachments',
		title: 'Cancel attachment upload',
		endpoint: '/api/v1/attachments/uploads/abort',
		summary: 'Cancels an unattached upload and safely schedules its reserved-storage refund.',
		detail:
			'Aborts any open MPU and deletes a completed draft object before removing the billable source record. Because a signed UploadPart may finish after Abort, an MPU that issued a part URL stays billed through a lifecycle-backed settlement window and two separated empty checks; deferred and retryAt report that honestly. An MPU that never issued a part URL can refund promptly after one empty Abort/ListParts/HEAD verification. Missing uploads are an idempotent success. Bound files must be removed through their owning post, comment, message, profile, or custom-emoji lifecycle.',
		auth: {
			mode: 'session-or-bearer',
			description: 'Requires the owning full user session; PAT, app, and service-account tokens are rejected.'
		},
		methods: ['POST'],
		steps: [
			'POST either the returned upload id or the original requestId when the user removes a draft file or abandons composition; lookup remains owner-scoped.',
			'Treat ok:true as idempotent.',
			'When deferred is true, quota remains reserved until the cleanup job passes retryAt and completes its separated verification.'
		],
		requestExamples: [
			{
				name: 'Cancel draft',
				description: 'Make object bytes inaccessible before refund.',
				method: 'POST',
				body: { uploadId: '3bda8208-625c-4f5d-941f-348020021848' }
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Cancellation recorded; quota remains reserved during safe MPU settlement.',
				body: { ok: true, deferred: true, retryAt: '2026-08-17T00:00:00.000Z' }
			},
			{ status: 200, description: 'Already absent or fully refunded.', body: { ok: true, deferred: false } }
		]
	}),
	endpoint({
		id: 'attachment-annotate',
		group: 'attachments',
		title: 'Annotate attachment',
		endpoint: '/api/v1/attachments/annotate',
		summary: 'Sets or clears an owned ready attachment’s title and description.',
		detail:
			'Every attachment is a Thing with its own /media/:id page, comments, and reactions. This owner route edits the presentation text that page (and the post lightbox) renders: title up to 200 single-line characters, description up to 2000 characters (newlines allowed). Blank or null clears a field; binding, audience, file bytes, and the parent post are untouched. Works on ready drafts before posting and on attachments already bound to a post, comment, or message. Crystal growth is charged to the owner’s storage quota exactly like any other Thing edit.',
		auth: {
			mode: 'session-or-bearer',
			description: 'Requires the owning full user session; PAT, app, and service-account tokens are rejected.'
		},
		methods: ['POST'],
		steps: [
			'POST the canonical attachment id with title and/or description.',
			'Omit a field to leave it unchanged; send null or an empty string to clear it.',
			'Store the returned attachment metadata (it includes the updated title/description).',
			'Retry a 409 after refreshing — the attachment changed or is still uploading.'
		],
		requestExamples: [
			{
				name: 'Title a photo',
				description: 'Set presentation text on an owned ready attachment.',
				method: 'POST',
				body: {
					id: '3bda8208-625c-4f5d-941f-348020021848',
					title: 'Sunset over the bay',
					description: 'Shot on the evening walk — the sky went full watermelon. 🍉'
				}
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Updated public metadata.',
				body: {
					ok: true,
					attachment: {
						id: '3bda8208-625c-4f5d-941f-348020021848',
						name: 'sunset.jpg',
						size: 482133,
						contentType: 'image/jpeg',
						mediaKind: 'image',
						title: 'Sunset over the bay',
						description: 'Shot on the evening walk — the sky went full watermelon. 🍉'
					}
				}
			}
		]
	}),
	endpoint({
		id: 'attachment-delete',
		group: 'attachments',
		title: 'Delete attachment',
		endpoint: '/api/v1/attachments/delete',
		summary: 'Deletes an owned attachment object before refunding its storage.',
		detail:
			'This explicit owner route is idempotent. Completed objects persist their opaque S3 VersionId, and deletion removes that exact version before refunding quota so bucket versioning cannot retain unmetered noncurrent bytes. Post/comment cascades, message deletion, profile replacement, and custom-emoji retirement use the same object-first rule.',
		auth: {
			mode: 'session-or-bearer',
			description: 'Requires the owning full user session; PAT, app, and service-account tokens are rejected.'
		},
		methods: ['POST'],
		steps: [
			'POST the canonical attachment id.',
			'On success, remove it from local draft state.',
			'Retry a temporary 503; the source row stays charged until S3 deletion succeeds.'
		],
		requestExamples: [
			{
				name: 'Delete file',
				description: 'Delete one owned attachment.',
				method: 'POST',
				body: { id: '3bda8208-625c-4f5d-941f-348020021848' }
			}
		],
		responseExamples: [{ status: 200, description: 'Attachment absent.', body: { ok: true } }]
	}),
	endpoint({
		id: 'attachment-content',
		group: 'attachments',
		title: 'Read attachment content',
		endpoint: '/api/v1/attachments/content',
		summary: 'Authorizes a stable same-origin attachment URL and redirects to short-lived private S3 content.',
		detail:
			'Owners may read live unattached drafts. Bound content is purpose-authorized against the exact target: post/comment ACL inheritance, active or pending chat membership, the current public profile slot, or the current personal/community emoji reference. The bucket never becomes public. ' +
			'Only magic-byte-verified inline-safe types may render inline: AVIF/GIF/JPEG/PNG/WebP images and MP4/WebM/QuickTime/M4V/Ogg/3GPP/3GPP2/Matroska video. Add download=1 to force attachment/octet-stream for every type.',
		auth: {
			mode: 'optional',
			description:
				'Anonymous access works only for a publicly viewable post/comment or public profile slot. Messages and custom emojis require an authenticated eligible viewer.'
		},
		methods: ['GET'],
		steps: [
			'GET with id; optionally add download=1.',
			'Follow the 302 to the short-lived private object URL.',
			'Use the same stable endpoint again after expiry; never persist the presigned target.',
			'Treat 404 uniformly for missing and unauthorized attachments.'
		],
		requestExamples: [
			{
				name: 'Inline-safe content',
				description: 'Render only if the server-vetted mediaKind is image/video.',
				method: 'GET',
				query: { id: '3bda8208-625c-4f5d-941f-348020021848' }
			},
			{
				name: 'Force download',
				description: 'Download any file as opaque bytes.',
				method: 'GET',
				query: { id: '3bda8208-625c-4f5d-941f-348020021848', download: 1 }
			}
		],
		responseExamples: [
			{
				status: 302,
				description: 'Authorized short-lived S3 redirect.',
				headers: {
					'Cache-Control': 'private, no-store, max-age=0',
					Location: 'https://example-private-bucket.s3.ap-southeast-2.amazonaws.com/objects/example?...'
				}
			},
			{ status: 404, description: 'Missing or unauthorized.', body: { ok: false, error: 'Attachment not found' } }
		]
	}),
	endpoint({
		id: 'attachment-cleanup',
		group: 'attachments',
		title: 'Reap expired attachment drafts',
		endpoint: '/api/v1/attachments/cleanup',
		summary: 'Internal hourly job that deletes expired private objects before refunding reserved storage.',
		detail:
			'Vercel Cron calls this bounded, idempotent GET at minute 17 each hour. It scans at most 1,000 cleanup intents in expiry order with five workers and a 25-second wall-clock budget. Pending multipart cancellations that issued a part URL stay billed through an eight-day lifecycle-backed settlement window, then require two empty Abort/ListParts checks at least one hour apart before HEAD verification, exact-version deletion, and refund. MPUs with no issued part URL can refund after one empty verification. Deleting tombstones remain sweepable even after a post cascade crash. ' +
			'There is no session, PAT, app-token, or service-account fallback.',
		auth: {
			mode: 'bearer',
			description: 'Requires the exact Vercel cron Authorization header derived from the private CRON_SECRET deployment variable.'
		},
		methods: ['GET'],
		steps: [
			'Configure CRON_SECRET only in the deployment environment.',
			'Let the hourly Vercel schedule invoke this endpoint; clients do not call it.',
			'Monitor failed; a later invocation safely retries rows that remain conservatively charged.'
		],
		requestExamples: [
			{
				name: 'Scheduled cleanup',
				description: 'Vercel supplies the private Authorization header automatically.',
				method: 'GET'
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'One bounded cleanup pass.',
				body: {
					ok: true,
					scanned: 12,
					deleted: 9,
					deferred: 1,
					skipped: 1,
					failed: 1,
					hasMore: false,
					stoppedForTimeBudget: false
				}
			},
			{ status: 401, description: 'Missing or inexact cron authorization.', body: { ok: false, error: 'Unauthorized' } }
		],
		notes: ['No response or log contains the cron secret. Mongo TTL deletion is intentionally disabled.']
	}),
	endpoint({
		id: 'attachment-detection-backfill',
		group: 'attachments',
		title: 'Backfill sniffed attachment types',
		endpoint: '/api/v1/attachments/backfill-detected-types',
		summary: 'Admin-only sweep that re-runs magic-byte detection for ready attachments finalized before detection existed.',
		detail:
			'Ready attachments completed before server-side magic-byte sniffing keep crystal contentType application/octet-stream with no detectedContentType, so browser-playable uploads still render as opaque file cards. Each pass scans those legacy rows in shareId order and publishes exactly what completion would have: browser-playable containers flip to their inline contentType and mediaKind, other canonical sniffed types gain detectedContentType display metadata, and undetectable bytes stay untouched so a later pass under a wider detector can still claim them. Names, byte sizes, object keys, and object versions never change. ' +
			'Every pass is bounded (at most 200 rows, five workers, a 25-second wall-clock budget) and idempotent — upgraded rows leave the candidate set, so repeated real passes converge. Follow nextCursor while hasMore is true to walk the full backlog; the cursor is required for dry runs, which write nothing and would otherwise rescan the same rows.',
		auth: {
			mode: 'session-or-bearer',
			description:
				'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist): anonymous callers get 401, signed-in non-admins 403. Same-origin JSON requests only.'
		},
		methods: ['POST'],
		steps: [
			'POST { dryRun: true } first to count what one pass would change without writing.',
			'POST {} (or { dryRun: false }) to apply one bounded pass for real.',
			'While hasMore is true, POST again with the returned nextCursor.',
			'Watch upgradedInline and labeledOpaque against undetected, missingObject, conflicts, and failed in each report.'
		],
		requestExamples: [
			{
				name: 'Dry-run one pass',
				description: 'Counts the legacy rows one pass would upgrade, writing nothing.',
				method: 'POST',
				body: { dryRun: true }
			},
			{
				name: 'Apply with a cursor',
				description: 'Continues the sweep after a previous pass reported hasMore.',
				method: 'POST',
				body: { cursor: 'att_2f6b0c1d', limit: 200 }
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'One bounded backfill pass.',
				body: {
					ok: true,
					dryRun: false,
					scanned: 42,
					upgradedInline: 17,
					labeledOpaque: 3,
					undetected: 21,
					missingObject: 0,
					conflicts: 1,
					failed: 0,
					hasMore: false,
					stoppedForTimeBudget: false
				}
			},
			{ status: 403, description: 'Signed-in non-admin.', body: { ok: false, error: 'Admins only' } }
		],
		notes: [
			'Detection reads only the first 8 KiB of each object from private S3; nothing is re-uploaded and object-byte storage accounting is unchanged.',
			'Unavailable while a custom MongoDB data endpoint is active — run it on the canonical deployment.'
		]
	}),
	endpoint({
		id: 'moderation-sweep',
		group: 'admin',
		title: 'Scheduled moderation sweep',
		endpoint: '/api/v1/moderation/sweep',
		summary: 'Internal hourly job that retries moderation the async kickoffs lost — unmoderated post/comment text and unanalyzed ready attachments.',
		detail:
			'Vercel Cron calls this bounded, idempotent GET at minute 29 each hour. The text pass analyzes a batch of post-family things that carry real text but no moderation stamp (the fire-and-forget kickoff died mid-flight, the provider was down, or the doc predates text moderation being enabled) — it no-ops when the text surface is off, because in off mode an absent stamp is deliberate. The attachment pass runs the same bounded sweep as the admin Moderation tab. Failures stay unstamped and retry on the next run. There is no session, PAT, app-token, or service-account fallback.',
		auth: {
			mode: 'bearer',
			description: 'Requires the exact Vercel cron Authorization header derived from the private CRON_SECRET deployment variable.'
		},
		methods: ['GET'],
		steps: [
			'Configure CRON_SECRET only in the deployment environment.',
			'Let the hourly Vercel schedule invoke this endpoint; clients do not call it.',
			'Monitor failed counts; later invocations safely retry anything still unstamped.'
		],
		requestExamples: [
			{
				name: 'Scheduled sweep',
				description: 'Vercel supplies the private Authorization header automatically.',
				method: 'GET'
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'One bounded sweep pass over both surfaces.',
				body: {
					ok: true,
					text: { scanned: 3, analyzed: 3, flagged: 1, failed: 0, skippedOff: false },
					attachments: { scanned: 2, analyzed: 1, flagged: 0, skipped: 1, failed: 0 }
				}
			},
			{ status: 401, description: 'Missing or inexact cron authorization.', body: { ok: false, error: 'Unauthorized' } }
		],
		notes: ['No response or log contains the cron secret. Free omni text screening makes draining the off-era backlog costless.']
	}),
  endpoint({
    id: 'themes',
    group: 'themes',
    title: 'Themes',
    endpoint: '/api/v1/themes',
    summary: 'Lists or saves themes for the authenticated user.',
    detail: 'Theme records let Thingtime users save and share visual configurations. Reads and writes require an authenticated user.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with credentials to list themes owned by the current user.',
      'POST name, theme, and optional visibility to create or update a theme.',
      'Include id in POST only when updating one of the caller-owned themes.',
      'Keep theme payloads below 64 KiB.'
    ],
    requestExamples: [
      {
        name: 'List themes',
        description: 'Read saved themes for the current account.',
        method: 'GET'
      },
      {
        name: 'Save private theme',
        description: 'Create a theme owned by the current account.',
        method: 'POST',
        body: {
          name: 'Launch dark',
          visibility: 'private',
          theme: { colors: { accent: '#008060', background: '#0f172a' } }
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Themes listed.',
        body: { ok: true, themes: [] }
      },
      {
        status: 401,
        description: 'No authenticated user.',
        body: { ok: false, error: 'Unauthorized' }
      }
    ]
  }),
  endpoint({
    id: 'themes-active',
    group: 'themes',
    title: 'Active theme',
    endpoint: '/api/v1/themes/active',
    summary: 'Sets or clears the current user active theme.',
    detail: 'Use this endpoint to make a saved or shared theme follow the user across browsers and devices.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST themeId as a string to set an active theme, or null to clear it.',
      'The theme must be owned by the user or publicly shared.',
      'Read activeThemeId from the response and update the local theme state.',
      'Handle 401 unauthenticated, 400 invalid themeId, and 404 missing theme.'
    ],
    requestExamples: [
      {
        name: 'Set active theme',
        description: 'Activate a saved or shared theme.',
        method: 'POST',
        body: { themeId: 'theme_123' }
      },
      {
        name: 'Clear active theme',
        description: 'Return the user to default theme resolution.',
        method: 'POST',
        body: { themeId: null }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Active theme updated.',
        body: { ok: true, activeThemeId: 'theme_123' }
      }
    ]
  }),
  endpoint({
    id: 'themes-delete',
    group: 'themes',
    title: 'Delete theme',
    endpoint: '/api/v1/themes/delete',
    summary: 'Deletes a theme owned by the current user.',
    detail: 'Use this route for explicit user deletion actions. It does not delete themes owned by other users.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the theme id to delete.',
      'The current user must own the theme.',
      'On success, remove the theme from local UI state.',
      'Handle 401 unauthenticated and 404 not found or not owned.'
    ],
    requestExamples: [
      {
        name: 'Delete theme',
        description: 'Delete a caller-owned theme.',
        method: 'POST',
        body: { id: 'theme_123' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Theme deleted.',
        body: { ok: true }
      },
      {
        status: 404,
        description: 'Theme not found for this user.',
        body: { ok: false, error: 'Theme not found' }
      }
    ]
  }),
  endpoint({
    id: 'themes-shared',
    group: 'themes',
    title: 'Shared theme',
    endpoint: '/api/v1/themes/shared',
    summary: 'Reads a shared theme by id/share id.',
    detail: 'Anonymous callers can read public shared themes. Authenticated owners can also read their own private themes by id.',
    auth: {
      mode: 'optional',
      description: 'Anonymous public reads are allowed; auth cookie or bearer token can reveal caller-owned private themes.'
    },
    methods: ['GET'],
    steps: [
      'Send id as a query parameter.',
      'Use the returned theme to preview or apply a shared visual configuration.',
      'Treat 404 as not found without assuming whether a private theme exists.',
      'Authenticate only when reading one of your own private themes by id.'
    ],
    requestExamples: [
      {
        name: 'Read shared theme',
        description: 'Fetch a public shared theme.',
        method: 'GET',
        query: { id: 'theme_123' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Theme found.',
        body: { ok: true, theme: { id: 'theme_123', name: 'Launch dark', visibility: 'public' } }
      },
      {
        status: 404,
        description: 'No public or caller-owned theme found.',
        body: { ok: false, error: 'Theme not found' }
      }
    ]
  }),
  endpoint({
    id: 'chats',
    group: 'messenger',
    title: 'Chats',
    endpoint: '/api/v1/chats',
    summary: 'Lists every conversation the caller is in, or creates a channel, group, or DM.',
    detail:
      'GET returns every conversation the caller belongs to — community channels, groups, and DMs — each with an ' +
      'unread count, a lastMessage preview, and the caller membership entry (role, nickname, state, muted, read ' +
      'receipt), plus totalUnread (muted chats excluded), requestsCount, and serverTime. POST creates a chat: ' +
      'channels live inside a community, groups are free-floating, and DMs take exactly one memberId and are ' +
      'deduped per pair, so re-opening an existing DM returns it with existing: true. A fresh DM — and every ' +
      'group invite — lands as a message request for the recipient unless they already follow the creator; ' +
      'pending requests are bucketed follower when the creator follows them and unknown otherwise. Channel ' +
      'invitees must already be community members.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with credentials to list chats, unread counts, and lastMessage previews.',
      'POST chatType channel, group, or dm, with name, topic, communityId, sectionId, channelVisibility, or memberIds as needed.',
      'For a DM send exactly one memberId and check existing: true before treating the chat as new.',
      'Use totalUnread and requestsCount from GET to drive badges without extra requests.',
      'Poll /api/v1/chats/updates for the same payload when watching for new messages.'
    ],
    requestExamples: [
      {
        name: 'List chats',
        description: 'Read every conversation for the current account.',
        method: 'GET'
      },
      {
        name: 'Create a group',
        description: 'Start a named group chat with two other members.',
        method: 'POST',
        body: {
          chatType: 'group',
          name: 'Weekend plans',
          memberIds: ['c0ffee12-cccc-4ccc-8ccc-000000000003', 'c0ffee12-cccc-4ccc-8ccc-000000000004']
        }
      },
      {
        name: 'Start a DM',
        description: 'Open (or reuse) the direct conversation with one user.',
        method: 'POST',
        body: { chatType: 'dm', memberIds: ['c0ffee12-cccc-4ccc-8ccc-000000000003'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Chats listed.',
        body: {
          ok: true,
          chats: [
            {
              id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
              chatType: 'group',
              name: 'Weekend plans',
              unreadCount: 2,
              lastMessage: {
                id: 'c0ffee12-bbbb-4bbb-8bbb-000000000002',
                text: 'See you there',
                senderId: 'c0ffee12-cccc-4ccc-8ccc-000000000003'
              },
              myMember: { role: 'member', nickname: null, state: 'active', muted: false }
            }
          ],
          totalUnread: 2,
          requestsCount: 1,
          serverTime: '2026-08-03T10:15:00.000Z'
        }
      },
      {
        status: 400,
        description: 'DM created without exactly one memberId.',
        body: { ok: false, error: 'A DM needs exactly one memberId' }
      }
    ],
    notes: ['Chat creation draws from the chats.write rate-limit bucket (60 requests per minute).']
  }),
  endpoint({
    id: 'chats-get',
    group: 'messenger',
    title: 'Chat detail',
    endpoint: '/api/v1/chats/get',
    summary: 'Reads one chat with its full member list.',
    detail:
      'Returns a single chat by id along with every member — profile, role, nickname, and per-member read ' +
      'receipt — plus communityName for channels. Read receipts follow the privacy parity rule: a member who ' +
      'turned receipts off neither shares a reading position nor sees the positions of others. Only members of ' +
      'the chat can read it; everyone else gets a 403.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET'],
    steps: [
      'Send the chat id as a query parameter.',
      'Render members with their roles, nicknames, and read receipts.',
      'Use communityName to label channels with their parent community.',
      'Handle 403 when the caller is not a member of the chat.'
    ],
    requestExamples: [
      {
        name: 'Read a chat',
        description: 'Fetch one chat and its member list.',
        method: 'GET',
        query: { id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Chat found.',
        body: {
          ok: true,
          chat: {
            id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
            chatType: 'channel',
            name: 'general',
            communityName: 'Thingtime HQ'
          },
          members: [
            {
              user: { id: 'c0ffee12-cccc-4ccc-8ccc-000000000003', username: 'ada-lovelace' },
              role: 'owner',
              nickname: null,
              lastReadMessageId: 'c0ffee12-bbbb-4bbb-8bbb-000000000002'
            }
          ]
        }
      },
      {
        status: 403,
        description: 'Caller is not a member of this chat.',
        body: { ok: false, error: 'Not a member of this chat' }
      }
    ]
  }),
  endpoint({
    id: 'chats-update',
    group: 'messenger',
    title: 'Update chat',
    endpoint: '/api/v1/chats/update',
    summary: 'Renames a chat or updates its topic, section, or channel visibility.',
    detail:
      'Groups follow the Messenger convention: any member may rename them. Channels are stricter — only chat or ' +
      'community admins may change them, and channel names are slugged to lowercase. DMs have nothing to rename ' +
      'and return 400. Renames and topic changes insert a system message into the chat so the history explains ' +
      'itself.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the chat id with any of name, topic, sectionId, or channelVisibility.',
      'Expect channel names to come back slugged to lowercase.',
      'Let the inserted system message tell the room what changed — no extra announcement needed.',
      'Handle 400 for DMs and 403 when a non-admin edits a channel.'
    ],
    requestExamples: [
      {
        name: 'Rename a group',
        description: 'Any member may rename a group chat.',
        method: 'POST',
        body: { id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001', name: 'Weekend plans v2' }
      },
      {
        name: 'Move a channel into a section',
        description: 'Admins file a channel under a community section.',
        method: 'POST',
        body: { id: 'c0ffee12-aaaa-4aaa-8aaa-000000000002', sectionId: 'c0ffee12-eeee-4eee-8eee-000000000005' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Chat updated.',
        body: { ok: true, chat: { id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001', name: 'Weekend plans v2' } }
      },
      {
        status: 400,
        description: 'DMs cannot be renamed.',
        body: { ok: false, error: 'DMs cannot be updated' }
      }
    ],
    notes: ['Shares the chats.write rate-limit bucket (60 requests per minute).']
  }),
  endpoint({
    id: 'chats-members',
    group: 'messenger',
    title: 'Chat members',
    endpoint: '/api/v1/chats/members',
    summary: 'Manages chat membership with one verb per call: join, add, remove, role, nickname, or mute.',
    detail:
      'POST the chatId plus exactly one verb. join: true joins a public channel of a community you belong to. ' +
      'add lists user ids to bring in (any member may add to a group; private channels need an admin, and everyone ' +
      'added to a channel must already be a community member — channel access never outruns the invite gate). ' +
      'remove takes one userId (admins only; the owner cannot be removed; DMs refuse remove and role outright). ' +
      'role promotes or demotes between admin and member (admins only). nickname sets a Messenger-style nickname ' +
      'for yourself or another member (any member; null clears it). mute toggles your own notifications for the ' +
      'chat. Rejoining after leaving always lands as a plain member. Every verb returns the refreshed member list.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST chatId plus exactly one verb — join, add, remove, role, nickname, or mute.',
      'Use join: true for public channels in communities you belong to.',
      'Use add for groups and private channels, respecting the admin rules.',
      'Read the returned members array as the new source of truth.',
      'Handle 403 when the verb needs a role the caller does not have.'
    ],
    requestExamples: [
      {
        name: 'Join a public channel',
        description: 'Join a public channel of a community you are in.',
        method: 'POST',
        body: { chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000002', join: true }
      },
      {
        name: 'Add members',
        description: 'Bring more users into a group.',
        method: 'POST',
        body: { chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001', add: ['c0ffee12-cccc-4ccc-8ccc-000000000004'] }
      },
      {
        name: 'Set a nickname',
        description: 'Give a member a Messenger-style nickname.',
        method: 'POST',
        body: {
          chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
          nickname: { userId: 'c0ffee12-cccc-4ccc-8ccc-000000000003', nickname: 'Captain' }
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Membership updated.',
        body: {
          ok: true,
          members: [
            {
              user: { id: 'c0ffee12-cccc-4ccc-8ccc-000000000003', username: 'ada-lovelace' },
              role: 'admin',
              nickname: 'Captain'
            }
          ]
        }
      },
      {
        status: 403,
        description: 'Verb requires a role the caller does not have.',
        body: { ok: false, error: 'Only admins can remove members' }
      }
    ],
    notes: ['Shares the chats.write rate-limit bucket (60 requests per minute).']
  }),
  endpoint({
    id: 'chats-leave',
    group: 'messenger',
    title: 'Leave chat',
    endpoint: '/api/v1/chats/leave',
    summary: 'Leaves a group or channel.',
    detail:
      'Removes the caller from a group or channel; DMs cannot be left. When the departing member is the owner, ' +
      'ownership auto-promotes the earliest admin, or the earliest remaining member when no admin exists, so a ' +
      'chat never ends up ownerless.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the chatId to leave.',
      'Expect ownership to pass automatically when the owner departs.',
      'Rejoin public channels at any time via /api/v1/chats/members with join: true.',
      'Handle 400 when trying to leave a DM.'
    ],
    requestExamples: [
      {
        name: 'Leave a chat',
        description: 'Depart a group or channel.',
        method: 'POST',
        body: { chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Left the chat.',
        body: { ok: true }
      },
      {
        status: 400,
        description: 'DMs cannot be left.',
        body: { ok: false, error: 'You cannot leave a DM' }
      }
    ]
  }),
  endpoint({
    id: 'chats-messages',
    group: 'messenger',
    title: 'Chat messages',
    endpoint: '/api/v1/chats/messages',
    summary: 'Reads a page of messages or sends a new one, including Slack-style thread replies.',
    detail:
      'GET pages a chat newest-first with cursor and limit (max 100, default 40); pass threadRootId to scope the ' +
      'page to one thread. The response bundles customEmojis (a map of id to name, image, and animated for any ' +
      'custom reaction tokens on the page), nextCursor, threadRoot, members, chat, and myMember so one request ' +
			'can paint a conversation. POST sends optional text up to 4000 characters plus as many as 25 purpose-matched private attachments, with optional threadRootId or replyToId. ' +
			'Attachment messages require a stable client requestId; message insertion, exact attachment binding, pending-request acceptance, preview, and read receipt commit in one home transaction. ' +
			'Replies and thread messages use the same contract. Every projected attachment contains stable metadata and a same-origin content path, never an S3 key or presigned URL.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with chatId, plus cursor and limit to page older messages newest-first.',
      'Pass threadRootId to read or post inside a single thread.',
			'POST chatId and optional text (4000 characters max), with replyToId for inline replies.',
			'For files, first finish purpose=message uploads, then POST their attachmentIds plus one stable requestId. An attachment-only message is valid.',
      'Resolve custom:<emojiId> reaction tokens through the returned customEmojis map.',
      'Follow nextCursor until it is null to reach the start of history.'
    ],
    requestExamples: [
      {
        name: 'Read messages',
        description: 'First page of a conversation, newest first.',
        method: 'GET',
        query: { chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001', limit: 40 }
      },
      {
        name: 'Send a message',
        description: 'Post a message to the chat.',
        method: 'POST',
				body: {
					chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
					text: 'Shipping the messenger docs today.',
					requestId: '9f59e32b-9509-43ef-9a0f-abde27b6d79c',
					attachmentIds: ['att_3f9a7d2c5b1e8046a39f12dc7b5e90186d437be2a059c8f1467e3b9d1c4a502e']
				}
      },
      {
        name: 'Reply in a thread',
        description: 'Post into a Slack-style thread under one root message.',
        method: 'POST',
        body: {
          chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
          text: 'Continuing this in the thread.',
          threadRootId: 'c0ffee12-bbbb-4bbb-8bbb-000000000002'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Messages listed.',
        body: {
          ok: true,
          messages: [
            {
              id: 'c0ffee12-bbbb-4bbb-8bbb-000000000002',
              senderId: 'c0ffee12-cccc-4ccc-8ccc-000000000003',
              text: 'See you there',
							attachments: [],
              createdAt: '2026-08-03T10:14:00.000Z'
            }
          ],
          customEmojis: {},
          nextCursor: null,
          threadRoot: null,
					members: [{ user: { id: 'c0ffee12-cccc-4ccc-8ccc-000000000003', username: 'ada-lovelace' }, role: 'member' }],
          chat: { id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001', chatType: 'group', name: 'Weekend plans' },
          myMember: { role: 'member', muted: false }
        }
      },
      {
        status: 403,
        description: 'Caller is not a member of this chat.',
        body: { ok: false, error: 'Not a member of this chat' }
      }
    ],
		notes: [
			'Sending draws from the chats.message rate-limit bucket (120 messages per minute).',
			'Message rows are server-managed conversation plumbing; uploaded object bytes are billed exactly once through their attachment Things and refunded only after exact-version S3 deletion.',
			'Browser attachment sends require same-origin JSON and a full user account. Text-only session/Bearer clients retain the existing contract.'
		]
  }),
  endpoint({
    id: 'chats-messages-edit',
    group: 'messenger',
    title: 'Edit message',
    endpoint: '/api/v1/chats/messages/edit',
    summary: 'Edits the text of a message the caller sent.',
    detail:
      'Only the author can edit a message. The new text replaces the old and the message is stamped with ' +
			'editedAt so clients can show an edited marker. The 4000-character limit applies just as it does on send. Text may be empty only while at least one existing attachment remains.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the message id and the replacement text.',
      'Only the author of the message may edit it.',
      'Show the editedAt stamp so readers know the message changed.',
      'Handle 403 when editing a message someone else sent.'
    ],
    requestExamples: [
      {
        name: 'Edit a message',
        description: 'Replace the text of an own message.',
        method: 'POST',
        body: { id: 'c0ffee12-bbbb-4bbb-8bbb-000000000002', text: 'See you there at 7pm' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Message edited.',
        body: {
          ok: true,
          message: {
            id: 'c0ffee12-bbbb-4bbb-8bbb-000000000002',
            text: 'See you there at 7pm',
            editedAt: '2026-08-03T10:20:00.000Z'
          }
        }
      },
      {
        status: 403,
        description: 'Only the author can edit a message.',
        body: { ok: false, error: 'Only the author can edit this message' }
      }
    ]
  }),
  endpoint({
    id: 'chats-messages-delete',
    group: 'messenger',
    title: 'Delete message',
    endpoint: '/api/v1/chats/messages/delete',
    summary: 'Soft-deletes a message, leaving a placeholder in the history.',
    detail:
      'The author or a chat admin can delete a message. Deletion is soft: the row stays as a placeholder, its ' +
			'text is cleared, and its reactions are removed, so conversation flow and reply anchors survive. Every bound object version is permanently deleted before its attachment row is removed and account quota is refunded.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the message id to delete.',
      'The author or a chat admin may delete; anyone else gets a 403.',
			'Wait for exact-version attachment cleanup and quota refund before the placeholder is committed.',
      'Render the surviving placeholder row as a deleted-message marker.',
      'Expect reactions on the message to be removed with it.'
    ],
    requestExamples: [
      {
        name: 'Delete a message',
        description: 'Soft-delete one message.',
        method: 'POST',
        body: { id: 'c0ffee12-bbbb-4bbb-8bbb-000000000002' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Message soft-deleted.',
        body: { ok: true }
      },
      {
        status: 403,
        description: 'Caller is neither the author nor a chat admin.',
        body: { ok: false, error: 'Not allowed to delete this message' }
      }
    ]
  }),
  endpoint({
    id: 'chats-react',
    group: 'messenger',
    title: 'React to message',
    endpoint: '/api/v1/chats/react',
    summary: 'Toggles an emoji reaction on a message.',
    detail:
      'POST a messageId and an emoji token to add the reaction, or again to remove it. The token is either a ' +
      'unicode emoji (the same grammar post reactions use) or custom:<emojiId> referencing an uploaded custom ' +
      'emoji from the community this chat belongs to or from your personal set. The response returns the ' +
      'refreshed reactionCounts, your own viewerReactions, and a customEmojis map for rendering custom tokens.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST messageId and an emoji token to toggle a reaction.',
      'Use a unicode emoji or custom:<emojiId> for uploaded custom emojis.',
      'Render counts from reactionCounts and highlight viewerReactions.',
      'Resolve custom tokens through the returned customEmojis map.'
    ],
    requestExamples: [
      {
        name: 'React with unicode',
        description: 'Toggle a plain emoji reaction.',
        method: 'POST',
        body: { messageId: 'c0ffee12-bbbb-4bbb-8bbb-000000000002', emoji: '🎉' }
      },
      {
        name: 'React with a custom emoji',
        description: 'Toggle an uploaded custom emoji by id.',
        method: 'POST',
        body: {
          messageId: 'c0ffee12-bbbb-4bbb-8bbb-000000000002',
          emoji: 'custom:c0ffee12-ffff-4fff-8fff-000000000006'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Reaction toggled.',
        body: {
          ok: true,
          reactionCounts: { '🎉': 3, 'custom:c0ffee12-ffff-4fff-8fff-000000000006': 1 },
          viewerReactions: ['🎉'],
          customEmojis: {
            'c0ffee12-ffff-4fff-8fff-000000000006': {
              name: 'party-blob',
              image: 'data:image/gif;base64,R0lGODlh...',
              animated: true
            }
          }
        }
      },
      {
        status: 404,
        description: 'Message not found or not visible to the caller.',
        body: { ok: false, error: 'Message not found' }
      }
    ],
    notes: ['Reactions draw from the chats.react rate-limit bucket (120 requests per minute).']
  }),
  endpoint({
    id: 'chats-read',
    group: 'messenger',
    title: 'Read receipt',
    endpoint: '/api/v1/chats/read',
    summary: 'Advances the current user read receipt in a chat.',
    detail:
      'POST chatId and the newest messageId you have displayed. The receipt is a forward-only high-water mark: ' +
      'attempts to move it backwards are ignored. It drives unread counts everywhere and the seen-by indicators ' +
      'other members see, subject to the read-receipt privacy setting.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST chatId and the id of the newest message on screen.',
      'Call as the user scrolls; the mark only ever moves forward.',
      'Expect unread counts in /api/v1/chats to drop accordingly.',
      'Handle 403 when the caller is not a member of the chat.'
    ],
    requestExamples: [
      {
        name: 'Mark read',
        description: 'Advance the read receipt in one chat.',
        method: 'POST',
        body: {
          chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
          messageId: 'c0ffee12-bbbb-4bbb-8bbb-000000000002'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Receipt advanced.',
        body: {
          ok: true,
          lastReadMessageId: 'c0ffee12-bbbb-4bbb-8bbb-000000000002',
          lastReadAt: '2026-08-03T10:21:00.000Z'
        }
      },
      {
        status: 403,
        description: 'Caller is not a member of this chat.',
        body: { ok: false, error: 'Not a member of this chat' }
      }
    ],
    notes: ['Read marks draw from the chats.read rate-limit bucket (240 requests per minute).']
  }),
  endpoint({
    id: 'chats-requests',
    group: 'messenger',
    title: 'Message requests',
    endpoint: '/api/v1/chats/requests',
    summary: 'Lists pending DM requests, or accepts and declines them.',
    detail:
      'GET returns pending DM requests in two buckets: follower for senders who follow you, and unknown for ' +
      'everyone else. POST chatId with accept: true opens the conversation and moves it into the normal inbox; ' +
      'accept: false declines and hides it, and the sender is not told either way. Replying to a pending request ' +
      'from /api/v1/chats/messages also accepts it.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET to list pending requests in the follower and unknown buckets.',
      'POST chatId and accept: true to open the conversation.',
      'POST accept: false to quietly decline; the sender is not notified.',
      'Use requestsCount from /api/v1/chats for the badge instead of polling this route.'
    ],
    requestExamples: [
      {
        name: 'List requests',
        description: 'Read pending DM requests by bucket.',
        method: 'GET'
      },
      {
        name: 'Accept a request',
        description: 'Open a pending DM.',
        method: 'POST',
        body: { chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000009', accept: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Requests listed.',
        body: {
          ok: true,
          requests: {
            follower: [
              {
                id: 'c0ffee12-aaaa-4aaa-8aaa-000000000009',
                chatType: 'dm',
                lastMessage: { text: 'Hey! Loved your post.' }
              }
            ],
            unknown: []
          }
        }
      },
      {
        status: 200,
        description: 'Request accepted.',
        body: { ok: true, state: 'active' }
      },
      {
        status: 404,
        description: 'No pending request for that chat.',
        body: { ok: false, error: 'Request not found' }
      }
    ]
  }),
  endpoint({
    id: 'chats-updates',
    group: 'messenger',
    title: 'Chat updates poll',
    endpoint: '/api/v1/chats/updates',
    summary: 'Polling endpoint behind the unread badge and new-message toasts.',
    detail:
      'Returns the same payload as GET /api/v1/chats — chats with lastMessage previews, unread counts, ' +
      'totalUnread, requestsCount, and serverTime. Clients poll it on an interval and diff lastMessage ids ' +
      'between polls to decide when to toast a new message. Keeping it identical to the list endpoint means one ' +
      'renderer handles both.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET'],
    steps: [
      'GET on a polling interval while the app is open.',
      'Diff lastMessage ids against the previous poll to detect new messages.',
      'Update the unread badge from totalUnread and requestsCount.',
      'Use serverTime as the clock reference instead of the local clock.'
    ],
    requestExamples: [
      {
        name: 'Poll for updates',
        description: 'Fetch the latest chat list snapshot.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Snapshot returned.',
        body: {
          ok: true,
          chats: [
            {
              id: 'c0ffee12-aaaa-4aaa-8aaa-000000000001',
              unreadCount: 1,
              lastMessage: { id: 'c0ffee12-bbbb-4bbb-8bbb-000000000012', text: 'New message' }
            }
          ],
          totalUnread: 1,
          requestsCount: 0,
          serverTime: '2026-08-03T10:22:00.000Z'
        }
      },
      {
        status: 401,
        description: 'No authenticated user.',
        body: { ok: false, error: 'Unauthorized' }
      }
    ]
  }),
  endpoint({
    id: 'chats-settings',
    group: 'messenger',
    title: 'Messenger settings',
    endpoint: '/api/v1/chats/settings',
    summary: 'Reads or updates the current user read-receipt setting.',
    detail:
      'GET returns the current readReceipts flag. POST readReceipts: false turns receipts off under the parity ' +
      'rule: you stop sharing your reading position and stop seeing the positions of others, in both directions ' +
      'at once. Unread counts are unaffected either way — they are private bookkeeping, not sharing.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET to read the current readReceipts flag.',
      'POST readReceipts: true or false to change it.',
      'Remember parity: turning receipts off also hides everyone else from you.',
      'Unread counts keep working regardless of this setting.'
    ],
    requestExamples: [
      {
        name: 'Read settings',
        description: 'Fetch the read-receipt flag.',
        method: 'GET'
      },
      {
        name: 'Turn receipts off',
        description: 'Stop sharing and seeing read receipts.',
        method: 'POST',
        body: { readReceipts: false }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Settings returned.',
        body: { ok: true, readReceipts: true }
      },
      {
        status: 400,
        description: 'readReceipts must be a boolean.',
        body: { ok: false, error: 'readReceipts must be a boolean' }
      }
    ]
  }),
  endpoint({
    id: 'communities',
    group: 'messenger',
    title: 'Communities',
    endpoint: '/api/v1/communities',
    summary: 'Lists the caller communities or creates a new one.',
    detail:
      'GET returns every community the caller belongs to, with the caller role, memberCount, and the ordered ' +
      'sections that file its channels. POST creates a community from a name and optional description, and the ' +
      'creator becomes its owner.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with credentials to list communities, roles, and sections.',
      'POST name and optional description to create a community.',
      'The creator is the owner; add admins via /api/v1/communities/members.',
      'Create channels inside the community via POST /api/v1/chats with chatType channel.'
    ],
    requestExamples: [
      {
        name: 'List communities',
        description: 'Read the communities for the current account.',
        method: 'GET'
      },
      {
        name: 'Create a community',
        description: 'Found a new community owned by the caller.',
        method: 'POST',
        body: { name: 'Thingtime HQ', description: 'Where Thingtime gets built.' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Communities listed.',
        body: {
          ok: true,
          communities: [
            {
              id: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
              name: 'Thingtime HQ',
              role: 'owner',
              memberCount: 12,
              sections: [{ id: 'c0ffee12-eeee-4eee-8eee-000000000005', name: 'Announcements' }]
            }
          ]
        }
      },
      {
        status: 400,
        description: 'Community name missing.',
        body: { ok: false, error: 'name is required' }
      }
    ]
  }),
  endpoint({
    id: 'communities-get',
    group: 'messenger',
    title: 'Community detail',
    endpoint: '/api/v1/communities/get',
    summary: 'Reads one community with members, sections, and its channel directory.',
    detail:
      'Returns the community (including its sections), the first 100 members with roles, the full memberCount, ' +
      'and the channel directory: every channel you have joined plus the joinable public ones, each with ' +
      'memberCount and a joined flag. It is the one call a community screen needs.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET'],
    steps: [
      'Send the community id as a query parameter.',
      'Render sections and file the returned channels under them.',
      'Offer join buttons on public channels where joined is false.',
      'Handle 403 when the caller is not a member of the community.'
    ],
    requestExamples: [
      {
        name: 'Read a community',
        description: 'Fetch one community with members and channels.',
        method: 'GET',
        query: { id: 'c0ffee12-dddd-4ddd-8ddd-000000000004' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Community found.',
        body: {
          ok: true,
          community: {
            id: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
            name: 'Thingtime HQ',
            sections: [{ id: 'c0ffee12-eeee-4eee-8eee-000000000005', name: 'Announcements' }]
          },
					members: [{ user: { id: 'c0ffee12-cccc-4ccc-8ccc-000000000003', username: 'ada-lovelace' }, role: 'owner' }],
          memberCount: 12,
					channels: [{ id: 'c0ffee12-aaaa-4aaa-8aaa-000000000002', name: 'general', memberCount: 12, joined: true }]
        }
      },
      {
        status: 403,
        description: 'Caller is not a member of this community.',
        body: { ok: false, error: 'Not a member of this community' }
      }
    ]
  }),
  endpoint({
    id: 'communities-update',
    group: 'messenger',
    title: 'Update community',
    endpoint: '/api/v1/communities/update',
    summary: 'Updates a community name or description.',
    detail:
      'Community admins can rename the community or rewrite its description. Sections and channels have their ' +
      'own routes; this one only touches the community record itself.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the community id with a new name, description, or both.',
      'Only community admins may update it.',
      'Leave a field out to keep its current value.',
      'Handle 403 for non-admin callers.'
    ],
    requestExamples: [
      {
        name: 'Update a community',
        description: 'Rename and re-describe a community.',
        method: 'POST',
        body: {
          id: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
          name: 'Thingtime HQ',
          description: 'Design, build, ship.'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Community updated.',
        body: {
          ok: true,
          community: {
            id: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
            name: 'Thingtime HQ',
            description: 'Design, build, ship.'
          }
        }
      },
      {
        status: 403,
        description: 'Only admins can update a community.',
        body: { ok: false, error: 'Only admins can update this community' }
      }
    ]
  }),
  endpoint({
    id: 'communities-members',
    group: 'messenger',
    title: 'Community members',
    endpoint: '/api/v1/communities/members',
    summary: 'Changes a community member role, removes a member, or leaves.',
    detail:
      'POST the communityId plus exactly one operation. userId with role promotes or demotes between admin and ' +
      'member (admins only). userId with remove: true removes a member (admins only; the owner is untouchable). ' +
      'leave: true removes the caller — anyone but the owner may leave, since a community must keep its owner.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST communityId plus exactly one of the role, remove, or leave operations.',
      'Use userId and role to promote or demote members (admins only).',
      'Use userId and remove: true to remove someone; the owner cannot be removed.',
      'Use leave: true to depart yourself; the owner cannot leave.'
    ],
    requestExamples: [
      {
        name: 'Promote to admin',
        description: 'Give a member the admin role.',
        method: 'POST',
        body: {
          communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
          userId: 'c0ffee12-cccc-4ccc-8ccc-000000000004',
          role: 'admin'
        }
      },
      {
        name: 'Leave a community',
        description: 'Depart a community you belong to.',
        method: 'POST',
        body: { communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004', leave: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Membership updated.',
        body: { ok: true }
      },
      {
        status: 403,
        description: 'Operation requires a role the caller does not have.',
        body: { ok: false, error: 'Only admins can change member roles' }
      }
    ]
  }),
  endpoint({
    id: 'communities-invites',
    group: 'messenger',
    title: 'Community invites',
    endpoint: '/api/v1/communities/invites',
    summary: 'Lists, mints, or revokes community invite codes.',
    detail:
      'GET with communityId lists the community invites (admins only). POST with communityId mints a new invite ' +
      '— optionally bounded by expiresInDays and maxUses — and returns its code; POST with communityId and ' +
      'revokeId revokes an existing invite. Codes are redeemed through /api/v1/communities/join.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with communityId to list invites (admins only).',
      'POST communityId with optional expiresInDays and maxUses to mint a code.',
      'POST communityId and revokeId to revoke an invite.',
      'Share the code out of band; redemption happens at /api/v1/communities/join.'
    ],
    requestExamples: [
      {
        name: 'List invites',
        description: 'Read the invites for a community.',
        method: 'GET',
        query: { communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004' }
      },
      {
        name: 'Mint an invite',
        description: 'Create a 7-day, 10-use invite code.',
        method: 'POST',
        body: { communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004', expiresInDays: 7, maxUses: 10 }
      },
      {
        name: 'Revoke an invite',
        description: 'Kill an existing invite code.',
        method: 'POST',
        body: {
          communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
          revokeId: 'c0ffee12-abab-4abc-8abc-000000000007'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Invite minted.',
        body: {
          ok: true,
          invite: {
            id: 'c0ffee12-abab-4abc-8abc-000000000007',
            code: 'TT-9f3kq2',
            expiresAt: '2026-08-10T10:00:00.000Z',
            maxUses: 10,
            uses: 0
          }
        }
      },
      {
        status: 403,
        description: 'Only admins can manage invites.',
        body: { ok: false, error: 'Only admins can manage invites' }
      }
    ]
  }),
  endpoint({
    id: 'communities-join',
    group: 'messenger',
    title: 'Join community',
    endpoint: '/api/v1/communities/join',
    summary: 'Joins a community by redeeming an invite code.',
    detail:
      'POST a code to join the community it belongs to. Redemption is atomic — expiry, revocation, and use caps ' +
      'are all checked inside the update filter, so an invite can never be over-redeemed in a race. Re-joining a ' +
      'community you are already in is a friendly no-op success.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the invite code exactly as it was shared.',
      'On success the caller becomes a member of the returned community.',
      'Re-joining an existing membership succeeds without side effects.',
      'Handle 404 for expired, revoked, exhausted, or unknown codes.'
    ],
    requestExamples: [
      {
        name: 'Redeem an invite',
        description: 'Join a community with a code.',
        method: 'POST',
        body: { code: 'TT-9f3kq2' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Joined the community.',
        body: { ok: true, community: { id: 'c0ffee12-dddd-4ddd-8ddd-000000000004', name: 'Thingtime HQ' } }
      },
      {
        status: 404,
        description: 'Code invalid, expired, revoked, or used up.',
        body: { ok: false, error: 'Invite not found' }
      }
    ]
  }),
  endpoint({
    id: 'communities-sections',
    group: 'messenger',
    title: 'Community sections',
    endpoint: '/api/v1/communities/sections',
    summary: 'Creates, renames, removes, or reorders community sections.',
    detail:
      'Sections are the folders channels are filed under. POST the communityId plus exactly one operation: ' +
      'create with a name, rename with an id and name, remove with an id, or reorder with the full ordered id ' +
      'list. All four are admin-only and return the refreshed sections. Removing a section un-files its channels ' +
      'rather than deleting them.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST communityId plus exactly one of create, rename, remove, or reorder.',
      'Send reorder as the complete ordered list of section ids.',
      'Removing a section leaves its channels intact but unfiled.',
      'Read the returned sections array as the new order.'
    ],
    requestExamples: [
      {
        name: 'Create a section',
        description: 'Add a section to file channels under.',
        method: 'POST',
        body: { communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004', create: { name: 'Announcements' } }
      },
      {
        name: 'Reorder sections',
        description: 'Set the full section order.',
        method: 'POST',
        body: {
          communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004',
          reorder: ['c0ffee12-eeee-4eee-8eee-000000000005', 'c0ffee12-eeee-4eee-8eee-000000000006']
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Sections updated.',
        body: {
          ok: true,
          sections: [
            { id: 'c0ffee12-eeee-4eee-8eee-000000000005', name: 'Announcements' },
            { id: 'c0ffee12-eeee-4eee-8eee-000000000006', name: 'Projects' }
          ]
        }
      },
      {
        status: 403,
        description: 'Only admins can manage sections.',
        body: { ok: false, error: 'Only admins can manage sections' }
      }
    ]
  }),
  endpoint({
    id: 'emojis',
    group: 'messenger',
    title: 'Custom emojis',
    endpoint: '/api/v1/emojis',
    summary: 'Lists or uploads custom emojis for a community or the personal set.',
    detail:
      'GET with chatId or communityId returns the emojis usable in that scope — the community set plus your ' +
      'personal set — and requires membership for community scopes. GET with ids (comma-separated emoji ids) ' +
			'resolves specific emoji metadata with a stable same-origin content URL: message payloads reference reacted emojis as ' +
			'{ name, animated } only, and clients fetch authorized images once by id and cache them. POST atomically binds one completed purpose=custom-emoji attachment to a name of ' +
			'2-32 characters matching [a-z0-9_-] and an optional communityId. Images are private, quota-accounted GIF, PNG, JPEG, or WebP files up to 512 KiB; S3 identifiers never enter the emoji crystal or response. ' +
			'Names are unique per scope, and messages react with the custom:<emoji id> token. Legacy inline data-URI rows remain read-compatible but cannot be created.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with chatId or communityId to list the emojis usable there.',
			'Complete one purpose=custom-emoji upload, then POST name, attachmentId, and optional communityId to bind it.',
      'Keep names 2-32 characters of lowercase letters, digits, underscores, and hyphens.',
			'Use one GIF, PNG, JPEG, or WebP image no larger than 512 KiB.',
      'React with custom:<emoji id> once the upload lands.'
    ],
    requestExamples: [
      {
        name: 'List emojis for a chat',
        description: 'Emojis usable in one chat scope.',
        method: 'GET',
        query: { chatId: 'c0ffee12-aaaa-4aaa-8aaa-000000000001' }
      },
      {
        name: 'Upload a community emoji',
        description: 'Add an animated emoji to a community set.',
        method: 'POST',
        body: {
          name: 'party-blob',
					attachmentId: 'att_8d9a7d2c5b1e8046a39f12dc7b5e90186d437be2a059c8f1467e3b9d1c4a502e',
          communityId: 'c0ffee12-dddd-4ddd-8ddd-000000000004'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Emoji uploaded.',
        body: {
          ok: true,
          emoji: { id: 'c0ffee12-ffff-4fff-8fff-000000000006', name: 'party-blob', animated: true }
        }
      },
      {
        status: 400,
        description: 'Name already used in this scope.',
        body: { ok: false, error: 'An emoji with that name already exists here' }
      }
    ],
		notes: [
			'Uploads draw from the emojis.write rate-limit bucket (30 uploads per hour).',
			'The attachment reservation uses the account storage tier and is refunded only after exact-version deletion.',
			'POST requires same-origin JSON and a full user account; custom Mongo data planes cannot bind home S3 objects.'
		]
  }),
  endpoint({
    id: 'emojis-delete',
    group: 'messenger',
    title: 'Delete custom emoji',
    endpoint: '/api/v1/emojis/delete',
    summary: 'Deletes a custom emoji.',
    detail:
      'The uploader can always delete their own emoji, and community admins can delete any emoji in their ' +
			'community set. The exact S3 object version is deleted before its quota reservation is refunded and the emoji row is retired. Existing custom:<emoji id> reaction tokens simply stop resolving once the emoji is gone.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the emoji id to delete.',
      'The uploader or a community admin may delete it.',
      'Expect old reactions using the token to stop resolving.',
      'Handle 403 when the caller is neither uploader nor admin.'
    ],
    requestExamples: [
      {
        name: 'Delete an emoji',
        description: 'Remove one custom emoji.',
        method: 'POST',
        body: { id: 'c0ffee12-ffff-4fff-8fff-000000000006' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Emoji deleted.',
        body: { ok: true }
      },
      {
        status: 403,
        description: 'Caller is neither the uploader nor a community admin.',
        body: { ok: false, error: 'Not allowed to delete this emoji' }
      }
    ]
  }),
  endpoint({
    id: 'algorithms',
    group: 'algorithms',
    title: 'Feed algorithms',
    endpoint: '/api/v1/algorithms',
    summary: 'Lists or creates the current user feed-ranking algorithms.',
    detail:
      'Feed algorithms store per-user ranking weights trained from dwell, expand, reaction, comment, and share events. Users can keep multiple named algorithms and switch the active one.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with credentials to list the caller algorithms and active id.',
      'POST a name, optional emoji, optional branchFrom id, and optional events to create an algorithm.',
      'Use branchFrom to copy an existing algorithm weight profile before further training.',
      'Handle 401 for anonymous callers and 400 for invalid creation payloads.'
    ],
    requestExamples: [
      {
        name: 'List algorithms',
        description: 'Read the caller feed algorithms.',
        method: 'GET'
      },
      {
        name: 'Create algorithm',
        description: 'Create a named algorithm for the caller.',
        method: 'POST',
        body: { name: 'Quiet marketplace', emoji: 'compass' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Algorithms listed.',
        body: { ok: true, algorithms: [], activeAlgorithmId: null }
      },
      {
        status: 401,
        description: 'No authenticated user.',
        body: { ok: false, error: 'Unauthorized' }
      }
    ]
  }),
  endpoint({
    id: 'algorithms-active',
    group: 'algorithms',
    title: 'Active feed algorithm',
    endpoint: '/api/v1/algorithms/active',
    summary: 'Sets or clears the current user active feed algorithm.',
    detail: 'Use this endpoint when the feed algorithm picker changes. A null algorithmId returns the feed to latest-first chronological ranking.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST algorithmId as a string to activate a saved algorithm, or null for Latest.',
      'The algorithm must belong to the current user.',
      'Persist activeAlgorithmId from the response in local UI state.',
      'Handle 401 unauthenticated and 404 for unknown or unowned algorithms.'
    ],
    requestExamples: [
      {
        name: 'Set active algorithm',
        description: 'Switch the caller feed to a saved algorithm.',
        method: 'POST',
        body: { algorithmId: 'algorithm_123' }
      },
      {
        name: 'Use latest feed',
        description: 'Clear the active algorithm.',
        method: 'POST',
        body: { algorithmId: null }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Active algorithm updated.',
        body: { ok: true, activeAlgorithmId: 'algorithm_123' }
      }
    ]
  }),
  endpoint({
    id: 'algorithms-delete',
    group: 'algorithms',
    title: 'Delete feed algorithm',
    endpoint: '/api/v1/algorithms/delete',
    summary: 'Deletes one of the current user feed algorithms.',
    detail: 'This route removes a user-owned algorithm and clears the active algorithm pointer when it pointed at the deleted algorithm.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the algorithm id to delete.',
      'The current user must own the algorithm.',
      'On success, remove it from the settings algorithm manager.',
      'Handle 401 unauthenticated and 404 for unknown or unowned algorithms.'
    ],
    requestExamples: [
      {
        name: 'Delete algorithm',
        description: 'Delete a caller-owned algorithm.',
        method: 'POST',
        body: { id: 'algorithm_123' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Algorithm deleted.',
        body: { ok: true }
      }
    ]
  }),
  endpoint({
    id: 'algorithms-track',
    group: 'algorithms',
    title: 'Track feed engagement',
    endpoint: '/api/v1/algorithms/track',
    summary: 'Trains the current or selected feed algorithm from engagement events.',
    detail:
      'The feed sends bounded batches of dwell, expand, reaction, comment, and share events so the active algorithm can update deterministic interest weights.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST events and optionally algorithmId.',
      'If algorithmId is omitted, the caller active feed algorithm is trained.',
      'Keep batches small; the route enforces a 128 KiB payload cap.',
      'Handle 400 for empty or malformed event batches.'
    ],
    requestExamples: [
      {
        name: 'Track engagement',
        description: 'Train from a small event batch.',
        method: 'POST',
        body: {
          algorithmId: 'algorithm_123',
          events: [{ type: 'dwell', postId: 'post_123', tags: ['tools'], value: 3 }]
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Events were applied.',
        body: { ok: true, trained: true, applied: 1 }
      },
      {
        status: 400,
        description: 'No valid events were provided.',
        body: { ok: false, error: 'events are required' }
      }
    ]
  }),
  endpoint({
    id: 'algorithms-update',
    group: 'algorithms',
    title: 'Update feed algorithm',
    endpoint: '/api/v1/algorithms/update',
    summary: 'Renames or restyles one of the current user feed algorithms.',
    detail: 'Use this endpoint from the settings algorithm manager to update algorithm display metadata without changing its learned weights.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST id plus name and/or emoji.',
      'The current user must own the algorithm.',
      'Use the returned algorithm to refresh local state.',
      'Handle 401 unauthenticated, 400 invalid input, and 404 missing algorithm.'
    ],
    requestExamples: [
      {
        name: 'Rename algorithm',
        description: 'Update display fields.',
        method: 'POST',
        body: { id: 'algorithm_123', name: 'Home projects', emoji: 'house' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Algorithm updated.',
        body: { ok: true, algorithm: { id: 'algorithm_123', name: 'Home projects' } }
      }
    ]
  }),
  endpoint({
    id: 'apps',
    group: 'embed',
    title: 'Embed apps',
    endpoint: '/api/v1/apps',
    summary: 'Register and list the apps that can embed "Login with Thingtime" on other websites.',
    detail:
      'An app is what an external website registers before it can show a "Login with Thingtime" button ' +
      '(via the embed SDK at /sdk/thingtime-login.js). POST { name, origins } registers one: the server ' +
      'mints the clientId (ttapp_<uuid>) and validates origins — bare https origins like ' +
      'https://example.com, with http allowed only for localhost dev. Only those exact origins can open ' +
      'the authorize popup and receive tokens. Each app starts on a 5 GiB aggregate free plan and a 50 MiB ' +
      'default cap for each app user; GET lists live usage, remaining aggregate bytes, and both allowances. ' +
      'Owners and linked co-managers change plans/defaults/user sub-tiers through /api/v1/apps/storage.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session (cookie or full-account Bearer). App-scoped tokens are rejected.' },
    methods: ['GET', 'POST'],
    steps: [
      'POST { name, origins } to register an app and receive its clientId.',
      'Drop the SDK + clientId into the external site (see /sdk/thingtime-login.js).',
      'GET to list your apps; update or delete them via /api/v1/apps/update and /api/v1/apps/delete.'
    ],
    requestExamples: [
      { name: 'List apps', description: 'Your registered apps.', method: 'GET' },
      {
        name: 'Register an app',
        description: 'Create an app locked to one origin.',
        method: 'POST',
        body: { name: 'Rainbow Notes', origins: ['https://rainbownotes.example'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'App registered.',
        body: {
          ok: true,
          app: {
            clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
            name: 'Rainbow Notes',
            origins: ['https://rainbownotes.example'],
            storageAllowanceBytes: 5368709120,
            storageUsedBytes: 0,
            storageRemainingBytes: 5368709120,
            userStorageAllowanceBytes: 52428800,
            storageAccountingReady: true,
            subscriptionTier: 'free',
            subscriptionMetered: false,
            subscriptionCustom: false
          }
        }
      },
      {
        status: 400,
        description: 'Bad origin.',
        body: { ok: false, error: 'Origins must be bare https origins like https://example.com (http is allowed for localhost only)' }
      }
    ],
    notes: ['Apps are things (thingtime ["app"]) owned by you; the clientId is public, but tokens only ever reach allowlisted origins.']
  }),
  endpoint({
    id: 'apps-storage',
    group: 'embed',
    title: 'Manage app storage',
    endpoint: '/api/v1/apps/storage',
    summary: 'Manage a registered app’s aggregate plan, default app-user cap, and individual/bulk user sub-tiers.',
    detail:
      'GET ?clientId= returns the app’s aggregate byte usage/allowance, exact pinned subscription revision, ' +
      'live rich tier cards (plus an archived current revision when needed), 50 MiB-by-default app-user ' +
      'policy, and up to 200 recent app users with effective usage/caps. POST set-tier requires the selected ' +
      'stable tier id and exact live tierVersionId; its quota snapshot changes the whole-app ceiling. ' +
      'set-default-user-cap changes the inherited cap; set-user-cap assigns or clears one relational override ' +
      'for up to 200 selected users. Every per-user value is bounded by the whole-app allowance, and the ' +
      'aggregate ledger still wins when the sum of user caps is larger than the plan.',
    auth: {
      mode: 'session-or-bearer',
      description: 'The registering owner or an app co-manager linked by an administrator. App-scoped tokens are rejected.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with clientId to render the app manager and user storage table.',
      'POST { clientId, action: "set-tier", tier, tierVersionId } to select an exact live aggregate plan revision.',
      'POST { clientId, action: "set-default-user-cap", allowanceBytes } to change the inherited user cap.',
      'POST { clientId, action: "set-user-cap", userIds, allowanceBytes } for individual/bulk sub-tiers; null clears to the default.'
    ],
    requestExamples: [
      {
        name: 'Upgrade the whole app',
        description: 'Move the app to the 25 GiB Plus aggregate tier.',
        method: 'POST',
        body: {
          clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
          action: 'set-tier',
          tier: 'plus',
          tierVersionId: 'subscription-tier-plus-v1'
        }
      },
      {
        name: 'Raise selected users',
        description: 'Give two app users a 200 MiB sub-tier.',
        method: 'POST',
        body: {
          clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
          action: 'set-user-cap',
          userIds: ['664f1c2a9d3e5b0012345678', '664f1c2a9d3e5b0087654321'],
          allowanceBytes: 209715200
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Updated plan and app-user policy.',
        body: {
          ok: true,
          storage: {
            clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
            storageAllowanceBytes: 26843545600,
            storageUsedBytes: 1048576,
						storageAccountingReady: true,
            defaultUserStorageAllowanceBytes: 52428800,
            subscription: {
              tier: 'plus',
              tierVersionId: 'subscription-tier-plus-v1',
              tierVersion: 1,
              tierName: 'Plus'
            },
            tiers: [
              {
                id: 'plus',
                versionId: 'subscription-tier-plus-v1',
                status: 'live',
                title: 'Plus',
                selectable: true
              }
            ],
						users: [
							{
								userId: '664f1c2a9d3e5b0012345678',
								usedBytes: 1024,
								storageAllowanceBytes: 209715200,
								storageAccountingStatus: 'ready',
								storageAccountingVersion: 1,
								storageReconciledAt: '2026-08-07T00:00:00.000Z'
							}
						]
          }
        }
      },
      { status: 404, description: 'Unknown or not managed by this account.', body: { ok: false, error: 'App not found' } }
    ]
  }),
  endpoint({
    id: 'apps-update',
    group: 'embed',
    title: 'Update an embed app',
    endpoint: '/api/v1/apps/update',
    summary: 'Rename one of your embed apps or change its origin allowlist.',
    detail:
      'POST { clientId, name?, origins? }. Origins are re-validated like registration. Removing an origin ' +
      'takes effect on the next request from any token bound to it — the app-token resolver re-checks the ' +
      'allowlist every time. Storage allowance and usage fields are server-owned and ignored here, so an ' +
      'app developer cannot raise either quota through this identity/origin route. Use /api/v1/apps/storage ' +
      'for authorized plan and app-user policy changes.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session (cookie or full-account Bearer); you can only update apps you own.' },
    methods: ['POST'],
    steps: ['POST the clientId plus the fields to change.', 'Tokens bound to removed origins stop working immediately.'],
    requestExamples: [
      {
        name: 'Change origins',
        description: 'Swap the allowlist to a new domain.',
        method: 'POST',
        body: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f', origins: ['https://new.example'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Updated; server-owned quota fields are returned unchanged.',
        body: {
          ok: true,
          app: {
            clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
            name: 'Rainbow Notes',
            origins: ['https://new.example'],
            storageAllowanceBytes: 5368709120,
            storageUsedBytes: 183204,
            storageRemainingBytes: 5368525916,
            userStorageAllowanceBytes: 52428800,
            storageAccountingReady: true
          }
        }
      },
      { status: 404, description: 'Not yours / unknown.', body: { ok: false, error: 'App not found' } }
    ]
  }),
  endpoint({
    id: 'apps-delete',
    group: 'embed',
    title: 'Delete an embed app',
    endpoint: '/api/v1/apps/delete',
    summary: 'Delete one of your embed apps and revoke every token it ever minted.',
    detail:
      'POST { clientId }. Every app-scoped session for the app is revoked, so tokens held by embedding ' +
      'sites die immediately. End users KEEP their app-data things — that data belongs to them, not the ' +
      'app developer.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session (cookie or full-account Bearer); you can only delete apps you own.' },
    methods: ['POST'],
    steps: ['POST the clientId.', 'All app tokens are revoked; user data stays with its users.'],
    requestExamples: [
      { name: 'Delete', description: 'Remove the app.', method: 'POST', body: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f' } }
    ],
    responseExamples: [
      { status: 200, description: 'Deleted.', body: { ok: true } },
      { status: 404, description: 'Not yours / unknown.', body: { ok: false, error: 'App not found' } }
    ]
  }),
  endpoint({
    id: 'apps-public',
    group: 'embed',
    title: 'Public app lookup',
    endpoint: '/api/v1/apps/public',
    summary: 'Anonymous lookup the authorize popup uses to validate a clientId + origin pair.',
    detail:
      "GET ?clientId=…&origin=…&scope=…&optional_scope=…. Returns the app's public face (clientId + " +
      'name) plus the REQUIRED (`scope`) and OPTIONAL (`optional_scope`) permission sets as descriptor ' +
      "entries ({ id, title, description, kind, baseline }) for the consent screen's permissions " +
      'selector — only when the app exists AND the origin is on its allowlist, so the popup can refuse ' +
      'unregistered embedders before any login UI renders. Scope paths are hierarchical dot paths from ' +
      '/api/v1/oauth/scopes (unknown names 400; empty scope → profile + app-data). 404 for unknown ' +
      'apps, 403 for origins not on the allowlist. EXCEPTION: add sandbox=1 and the lookup answers for ' +
      'ANY clientId with a mock app payload (flagged sandbox: true, no allowlist check) so integrators ' +
      'can build the consent flow before registering — pair with POST /api/v1/oauth/sandbox for a ' +
      'working pretend token.',
    auth: { mode: 'none', description: 'Anonymous — returns only the app name + scope descriptors.' },
    methods: ['GET'],
    steps: [
      'GET with clientId, the embedding page origin, and the requested scope set.',
      'Render the consent screen from the returned name + scope descriptors.'
    ],
    requestExamples: [
      {
        name: 'Lookup',
        description: 'Validate a clientId for an origin: require app-data, offer email + avatar.',
        method: 'GET',
        query: {
          clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
          origin: 'https://rainbownotes.example',
          scope: 'profile.username app-data',
          optional_scope: 'email profile.avatar'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Allowed.',
        body: {
          ok: true,
          app: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f', name: 'Rainbow Notes' },
          origin: 'https://rainbownotes.example',
          requiredScopes: [
            { id: 'profile.username', title: 'Username', description: 'Your @username — the login identity itself.', kind: 'field', baseline: true },
            {
              id: 'app-data',
              title: 'App storage',
              description: 'Store its own data for you in your Thingtime account — only its own, nothing else.',
              kind: 'capability'
            }
          ],
          optionalScopes: [
            { id: 'email', title: 'Email address', description: 'The email address on your Thingtime account.', kind: 'field' },
            { id: 'profile.avatar', title: 'Avatar', description: 'Your profile picture.', kind: 'field' }
          ]
        }
      },
      { status: 403, description: 'Origin not allowlisted.', body: { ok: false, error: 'This origin is not on the app’s allowlist' } }
    ]
  }),
  endpoint({
    id: 'oauth-authorize',
    group: 'embed',
    title: 'Authorize (mint app token)',
    endpoint: '/api/v1/oauth/authorize',
    summary: 'The consent step of the "Login with Thingtime" popup — mints an app-scoped Bearer token.',
    detail:
      'POST { clientId, origin, scope?, optionalScope?, extra?, scopes?, sharedThings? } with the ' +
      "user's real session cookie (the popup runs on the Thingtime origin). `scope` is the REQUIRED " +
      "floor the platform declared (the grant must cover all of it — the user's alternative is " +
      'Cancel); `optionalScope` its nice-to-haves; `scopes` the paths the user approved, which may — ' +
      'unless extra=\'0\' — include ANY known scope the user volunteered beyond the request ("auto" ' +
      'sharing). `sharedThings` carries the shareIds hand-picked for the things scope (each must be ' +
      'owned by the user, max 100). Mints a revocable app-scoped session (purpose "app", 30 days, ' +
      'meta { scopes, sharedThings }) and returns its Bearer token, the granted scopes, and a user ' +
      'object shaped by the grant (id + username always; displayName/avatarUrl only when granted). ' +
      'Blast radius of a leaked token: it reaches the embed surface (/api/v1/app-data*, ' +
      '/api/v1/oauth/userinfo, /api/v1/oauth/shared) and the full things API (/api/v1/things plus ' +
      'its search/update/delete/react/comment sub-routes) — but every things read and write is ' +
      "fenced to the app's own namespace (the server-stamped root appId), so it can never touch " +
      "the user's feed or social surfaces, their non-app things, or another app's data, and it " +
      'cannot mint further tokens. It stays origin-bound (browser calls must come from the granted ' +
      'origin) and revocable — the token dies instantly when the user disconnects the app.',
    auth: { mode: 'session', description: "The end user's Thingtime session cookie (popup is same-origin)." },
    methods: ['POST'],
    steps: [
      'The SDK opens /authorize?client_id=…&origin=…&state=…&scope=… in a popup.',
      'The popup validates via /api/v1/apps/public, has the user log in if needed, and shows the consent + permissions selector.',
      "On approve it POSTs here with the user's selection, then hands the token to the opener via postMessage (targetOrigin = the validated origin)."
    ],
    requestExamples: [
      {
        name: 'Authorize',
        description: 'Grant the required floor + email, declining the avatar the app offered.',
        method: 'POST',
        body: {
          clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
          origin: 'https://rainbownotes.example',
          scope: 'profile.username app-data',
          optionalScope: 'email profile.avatar',
          scopes: ['profile.username', 'app-data', 'email']
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Token minted (the grant covers the required floor; avatar declined).',
        body: {
          ok: true,
          token: '<app-scoped-jwt>',
          tokenType: 'Bearer',
          expiresAt: '2026-08-11T00:00:00.000Z',
          scopes: ['profile.username', 'app-data', 'email'],
          sharedThings: 0,
          user: { id: '664f1c2a9d3e5b0012345678', username: 'lopu' }
        }
      },
      {
        status: 400,
        description: 'Grant missed a required scope.',
        body: { ok: false, error: 'The app requires the app-data permission — cancel instead if you’d rather not share it' }
      },
      { status: 403, description: 'Origin not allowlisted.', body: { ok: false, error: 'This origin is not on the app’s allowlist' } }
    ],
    notes: [
      'Revocable from both sides: the developer deletes the app (/api/v1/apps/delete), or the user disconnects it (/api/v1/oauth/grants/revoke) — the token dies before its exp like every Thingtime JWT.'
    ]
  }),
  endpoint({
    id: 'oauth-desktop-authorize',
    group: 'embed',
    title: 'Desktop authorize (issue PKCE code)',
    endpoint: '/api/v1/oauth/desktop/authorize',
    summary: 'Turn installed-app consent into a short-lived one-time code for an exact loopback callback.',
    detail:
      'POST { clientId, redirectUri, codeChallenge, codeChallengeMethod: "S256", state, scope?, ' +
      'optionalScope?, extra?, scopes?, sharedThings? } from the first-party /authorize page with the ' +
      "user's real session. redirectUri must be plain HTTP on 127.0.0.1 or [::1], carry an explicit " +
      'unprivileged port, have no existing query/fragment/credentials, and its exact origin (including ' +
      'port) must be registered on the app. state is required (16-512 characters) and must be generated ' +
      'randomly by the client. The response contains redirectTo with a signed five-minute ' +
      'authorization code plus the echoed state. The code is backed by a purpose oauth-code session, ' +
      'cannot authenticate any normal Thingtime endpoint, and can be consumed exactly once at ' +
      '/api/v1/oauth/token with the original PKCE verifier.',
    auth: { mode: 'session', description: "The end user's Thingtime browser session after explicit consent." },
    methods: ['POST'],
    steps: [
      'Bind the loopback listener before opening the system browser.',
      'Open /authorize with client_id, redirect_uri, code_challenge, code_challenge_method=S256, state, and scopes.',
      'After consent, navigate to redirectTo and verify the required random callback state before exchanging its code.'
    ],
    requestExamples: [
      {
        name: 'Issue one-time code',
        description: 'Commander consent with private cloud settings storage.',
        method: 'POST',
        body: {
          clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
          redirectUri: 'http://127.0.0.1:45432/oauth/callback',
          codeChallenge: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          codeChallengeMethod: 'S256',
          state: 'opaque-request-state',
          scope: 'profile.username app-data',
          scopes: ['profile.username', 'app-data']
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Code issued; the consent page navigates to this local callback.',
        body: {
          ok: true,
          redirectTo:
            'http://127.0.0.1:45432/oauth/callback?code=%3Cone-time-signed-code%3E&state=opaque-request-state',
          expiresAt: '2026-08-12T01:05:00.000Z'
        }
      },
      {
        status: 403,
        description: 'The callback origin is not registered on the app.',
        body: { ok: false, error: 'This loopback origin is not on the app’s allowlist' }
      }
    ]
  }),
  endpoint({
    id: 'oauth-token',
    group: 'embed',
    title: 'Desktop token exchange',
    endpoint: '/api/v1/oauth/token',
    summary: 'Exchange a one-time desktop authorization code with its S256 verifier.',
    detail:
      'POST JSON { grantType: "authorization_code", clientId, redirectUri, code, codeVerifier }. Native ' +
      'apps are public clients and do not ship a client secret: security comes from the unguessable ' +
      'verifier, exact client + callback binding, five-minute code lifetime, and atomic one-time ' +
      'consumption. App existence, suspension state, callback allowlist, and user existence are checked ' +
      'again at exchange time. Success returns the same revocable, 30-day, origin-bound app Bearer token ' +
      'used by Login with Thingtime. Keep it in the native OS credential vault, never React storage, and ' +
      'call /api/v1/oauth/userinfo to resolve the account.',
    auth: { mode: 'none', description: 'The one-time code plus S256 verifier are the public client proof.' },
    methods: ['POST'],
    steps: [
      'Verify the state received by the loopback callback.',
      'POST the code with the original verifier, clientId, and same callback URI (normalized, then path/port-bound exactly).',
      'Store accessToken in Keychain, Windows Credential Manager, or Secret Service and call /oauth/userinfo.'
    ],
    requestExamples: [
      {
        name: 'Exchange',
        description: 'Consume the loopback code once.',
        method: 'POST',
        body: {
          grantType: 'authorization_code',
          clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
          redirectUri: 'http://127.0.0.1:45432/oauth/callback',
          code: '<one-time-signed-code>',
          codeVerifier: '<43-to-128-character-pkce-verifier>'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'App token minted.',
        body: {
          ok: true,
          accessToken: '<app-scoped-jwt>',
          tokenType: 'Bearer',
          expiresAt: '2026-09-11T01:00:00.000Z',
          expiresIn: 2592000,
          scopes: ['profile.username', 'app-data']
        }
      },
      {
        status: 400,
        description: 'Wrong verifier, mismatch, expiry, or replay (intentionally indistinguishable).',
        body: { ok: false, error: 'Authorization code is invalid, expired, already used, or does not match this request' }
      }
    ]
  }),
  endpoint({
    id: 'oauth-sandbox',
    group: 'embed',
    title: 'Sandbox token (build before registering)',
    endpoint: '/api/v1/oauth/sandbox',
    summary: 'Mint a real, working sandbox token for ANY clientId — no registration, no account, no browser.',
    detail:
      'POST { clientId?, origin?, scope?, scopes?, space?, username? } (all optional; anonymous, ' +
      'per-IP rate-limited). ' +
      'Returns the same handoff shape as /oauth/authorize plus sandbox: true — a signed Bearer token ' +
      'that WORKS for one hour against /api/v1/app-data (read/write/delete, including visibility ' +
      "'app'), /api/v1/app-data/shared, /api/v1/app-data/usage, /api/v1/oauth/userinfo, and the " +
      'full things API (/api/v1/things CRUD plus /things/search, /things/update, /things/delete, ' +
      '/things/react, /things/comment) — namespace-fenced exactly like a real app token, ' +
      'byte-budgeted at 5 MiB per sandbox namespace, and subject to an app-wide sandbox byte brake ' +
      '(default 512MB/hour across ALL sandboxes). It resolves to a synthetic ' +
      "pretend user (username 'sandbox-<name>', default sandbox-you), every byte written under it is " +
      'namespaced to that one token and TTL-reaped within the hour, and the token can never act as an ' +
      'account credential. By default two sandboxes are fully isolated; to rehearse the MULTI-USER ' +
      'shared feed, mint several tokens with the same `space` (an 8-64 char pool secret you choose — ' +
      "use a uuid) and distinct `username`s: same-space tokens see each other's visibility-'app' " +
      'entries via /app-data/shared, each entry authored by its own pretend user gated by that ' +
      "token's scopes — private entries stay per-token even inside a space. This is the headless " +
      "counterpart of the consent popup's ?sandbox=1 mode (which accepts sandbox_space / " +
      'sandbox_username URL params, or SDK options sandboxSpace / sandboxUsername): integration code ' +
      'written against it works unchanged when you register a real app and switch to ' +
      'Thingtime.login().',
    auth: { mode: 'none', description: 'Anonymous — the whole point is testing before you have anything.' },
    methods: ['POST'],
    steps: [
      'POST with the clientId + scopes you PLAN to use (e.g. scope: "profile.username app-data app-data.shared").',
      "Use the returned Bearer token against /app-data*, /oauth/userinfo, and the whole things API (/api/v1/things, /things/search, /things/update, /things/delete, /things/react, /things/comment) exactly like a real grant — every call fenced to the token's own namespace.",
      'Data and token evaporate within an hour — mint another whenever you need one.',
      'When ready: register the app (POST /api/v1/apps) and swap in Thingtime.login() — no other code changes.'
    ],
    requestExamples: [
      {
        name: 'Mint',
        description: 'A sandbox token for an app that does not exist yet.',
        method: 'POST',
        body: { clientId: 'macrobiotica-dev', origin: 'http://localhost:5599', scope: 'profile.username app-data app-data.shared' }
      },
      {
        name: 'Mint into a pool',
        description: 'Two mints with the same space = two pretend users sharing one feed.',
        method: 'POST',
        body: {
          clientId: 'macrobiotica-dev',
          scope: 'profile.username app-data app-data.shared',
          space: 'f6b2c1e8-demo-pool-2a1f0c9d8e7f',
          username: 'ada'
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'A working pretend session.',
        body: {
          ok: true,
          sandbox: true,
          token: 'eyJhbGciOi…',
          tokenType: 'Bearer',
          expiresAt: '2026-07-27T09:00:00.000Z',
          scopes: ['profile.username', 'app-data', 'app-data.shared'],
          sharedThings: 0,
          user: { id: 'sandbox', username: 'sandbox-you' }
        }
      }
    ]
  }),
  endpoint({
    id: 'oauth-scopes',
    group: 'embed',
    title: 'Scope catalog',
    endpoint: '/api/v1/oauth/scopes',
    summary: 'The public catalog of permission-scope paths platforms can request.',
    detail:
      'Anonymous. Scopes are hierarchical dot paths — granting an ancestor (profile) covers every ' +
      'descendant (profile.avatar); profile.username is the always-granted baseline identity. Each ' +
      'entry carries the consent-screen wording ({ id, title, description, kind, baseline }); kinds: ' +
      'namespace, field, capability, picker. The authorize popup renders its permissions selector and ' +
      '"share more" section from this catalog, so new scopes added here appear everywhere at once.',
    auth: { mode: 'none', description: 'Anonymous — documentation data.' },
    methods: ['GET'],
    steps: ['GET the catalog.', 'Request paths via the SDK scopes/optionalScopes options.'],
    requestExamples: [{ name: 'Catalog', description: 'Every scope path.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'The catalog (abridged).',
        body: {
          ok: true,
          scopes: [
            { id: 'profile.username', title: 'Username', description: 'Your @username — the login identity itself.', kind: 'field', baseline: true },
            { id: 'profile.avatar', title: 'Avatar', description: 'Your profile picture.', kind: 'field' },
            { id: 'things', title: 'Things you choose', description: 'Read-only access to specific things you hand-pick…', kind: 'picker' }
          ],
          defaults: ['profile', 'app-data']
        }
      }
    ]
  }),
  endpoint({
    id: 'oauth-shared',
    group: 'embed',
    title: 'Shared things (picker grant)',
    endpoint: '/api/v1/oauth/shared',
    summary: 'Read the things the user hand-picked to share with your app.',
    detail:
      'GET with the app-scoped Bearer token; requires the things scope. Returns exactly the set the ' +
      'user ticked on the consent screen — read-only, ownership re-checked at read time (things the ' +
      'user has since deleted drop out), projected to content fields only ({ shareId, thingtime, ' +
      'crystal, tags, createdAt, updatedAt }) — never acl/owner internals or the extended sidecar. ' +
      'Same CORS + origin binding as /api/v1/app-data.',
    auth: { mode: 'bearer', description: 'App-scoped Bearer token with the things scope.' },
    methods: ['GET'],
    steps: [
      'Request the things scope (SDK scopes/optionalScopes).',
      'The user picks items on the consent screen.',
      'GET here to read exactly those.'
    ],
    requestExamples: [{ name: 'Read', description: 'The shared set.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'The user shared one thing.',
        body: {
          ok: true,
          things: [
            {
              shareId: '4f6b2c1e-…',
              thingtime: ['post'],
              crystal: { type: 'text', text: 'Sunset over the bay 🌅' },
              tags: [],
              createdAt: '2026-07-10T00:00:00.000Z',
              updatedAt: '2026-07-10T00:00:00.000Z'
            }
          ]
        }
      },
      { status: 403, description: 'Token lacks the things scope.', body: { ok: false, error: 'This token was not granted the things scope' } }
    ]
  }),
  endpoint({
    id: 'oauth-grants',
    group: 'embed',
    title: 'Connected apps (grants)',
    endpoint: '/api/v1/oauth/grants',
    summary: 'List the apps connected to YOUR account via "Login with Thingtime".',
    detail:
      'GET with your own session. One entry per connected app, aggregated over your live app sessions: ' +
      'the app name (null if it was since deleted), the union of scopes you granted, how many live ' +
      'sessions it holds, first/last grant times, and the latest expiry. Disconnect one with ' +
      '/api/v1/oauth/grants/revoke.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session. App-scoped tokens are rejected.' },
    methods: ['GET'],
    steps: ['GET to see every app connected to your account.', 'POST the clientId to /api/v1/oauth/grants/revoke to disconnect one.'],
    requestExamples: [{ name: 'List', description: 'Apps connected to your account.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'Connected apps.',
        body: {
          ok: true,
          grants: [
            {
              clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
              appName: 'Rainbow Notes',
              scopes: ['profile', 'app-data'],
              sessions: 1,
              firstGrantedAt: '2026-07-12T00:00:00.000Z',
              lastGrantedAt: '2026-07-12T00:00:00.000Z',
              expiresAt: '2026-08-11T00:00:00.000Z'
            }
          ]
        }
      }
    ]
  }),
  endpoint({
    id: 'oauth-grants-revoke',
    group: 'embed',
    title: 'Disconnect an app',
    endpoint: '/api/v1/oauth/grants/revoke',
    summary: 'Revoke every app session YOU granted to one app — its tokens stop working immediately.',
    detail:
      'POST { clientId } with your own session. Revokes all of your live app-scoped sessions for that ' +
      'clientId (other users are unaffected); the app-token resolver checks session liveness on every ' +
      'request, so any token the app still holds for you dies instantly. This is the end-user ' +
      'counterpart to the developer-side /api/v1/apps/delete.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session. App-scoped tokens are rejected.' },
    methods: ['POST'],
    steps: ['Find the clientId via /api/v1/oauth/grants.', 'POST it here; revoked reports how many sessions died.'],
    requestExamples: [
      {
        name: 'Disconnect',
        description: 'Cut an app off from your account.',
        method: 'POST',
        body: { clientId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f' }
      }
    ],
    responseExamples: [{ status: 200, description: 'Revoked.', body: { ok: true, revoked: 1 } }]
  }),
  endpoint({
    id: 'apps-data-summary',
    group: 'embed',
    title: 'App storage summary (your data)',
    endpoint: '/api/v1/apps/data-summary',
    summary: 'What every app has stored in YOUR account — entry counts, bytes used, budgets.',
    detail:
      'GET with your own session. One row per app namespace holding data for you, enumerated from ' +
      'the things themselves — never from grants — so an app you disconnected (or one its developer ' +
      'deleted) still shows up and its data stays deletable: appId, appName (null when the app was ' +
      "deleted), entryCount, usedBytes, budgetBytes, lastUpdatedAt. Browse a namespace's entries via " +
      "GET /api/v1/things?appId=<clientId>, see the app's own view via /api/v1/apps/data/shared, and " +
      'wipe a namespace via POST /api/v1/apps/data/delete-all.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session. App-scoped tokens are rejected.' },
    methods: ['GET'],
    steps: [
      'GET to see every app namespace holding data for you, most recently active first.',
      'appName null means the app was deleted — the data is yours and remains browsable/deletable.',
      'Follow up with GET /api/v1/things?appId=<clientId> to read the entries, or POST /api/v1/apps/data/delete-all to remove them.'
    ],
    requestExamples: [{ name: 'Summarize', description: 'Every app namespace in your account.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'Two namespaces — one app since deleted.',
        body: {
          ok: true,
          apps: [
            {
              appId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f',
              appName: 'Rainbow Notes',
              entryCount: 42,
              usedBytes: 183204,
              budgetBytes: 52428800,
              lastUpdatedAt: '2026-07-28T00:00:00.000Z'
            },
            {
              appId: 'ttapp_9e5b2a1f-0c9d-8e7f-4f6b-2c1e8f2a4c3d',
              appName: null,
              entryCount: 3,
              usedBytes: 1024,
              budgetBytes: 52428800,
              lastUpdatedAt: '2026-06-01T00:00:00.000Z'
            }
          ]
        }
      }
    ]
  }),
  endpoint({
    id: 'apps-data-delete-all',
    group: 'embed',
    title: "Delete an app's data (all of it)",
    endpoint: '/api/v1/apps/data/delete-all',
    summary: 'Delete EVERYTHING one app stored for you — namespace docs, cascading children, ledger.',
    detail:
      "POST { appId } with your own session. Removes every thing in that app's namespace you own " +
      'plus the comments/reactions cascading under them, refunds every affected storage ledger, and ' +
      'zeroes yours. You own every namespace doc, so this needs no live grant — it works on orphaned ' +
      'data (disconnected or deleted apps) too. Returns deleted: the number of docs removed, ' +
      'cascades included.',
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session. App-scoped tokens are rejected.' },
    methods: ['POST'],
    steps: [
      'Find the appId via /api/v1/apps/data-summary.',
      'POST it here; deleted reports how many docs (entries + cascaded children) were removed.',
      'Handle 400 for a missing appId.'
    ],
    requestExamples: [
      {
        name: 'Wipe a namespace',
        description: 'Remove everything one app stored for you.',
        method: 'POST',
        body: { appId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f' }
      }
    ],
    responseExamples: [
      { status: 200, description: 'Namespace wiped.', body: { ok: true, deleted: 45 } },
      { status: 400, description: 'No appId.', body: { ok: false, error: 'appId is required' } }
    ]
  }),
  endpoint({
    id: 'apps-data-shared',
    group: 'embed',
    title: 'App shared slice (your lens)',
    endpoint: '/api/v1/apps/data/shared',
    summary: "See an app's data exactly as the app would show it to YOU — same read path, same fences.",
    detail:
      'GET ?appId=<clientId> (optional thingtime=, target=, cursor=, limit=) with your own session. ' +
      'Builds a lens from your OWN live grant for that app and runs it through the SAME read path ' +
      'app tokens use, so "what would I see in this app" can never drift from what the app sees: ' +
      "your entries, plus — when your grant covers app-data.shared — other users' app-audience " +
      'entries, author-liveness gated. 403 with a plain explanation when you hold no live grant ' +
      '(your own data stays browsable via /api/v1/things?appId= — ownership never expires). The ' +
      "response carries sharedRead and the grant's scopes so UIs can explain the quiet state.",
    auth: { mode: 'session-or-bearer', description: 'Your own Thingtime session. App-scoped tokens are rejected.' },
    methods: ['GET'],
    steps: [
      'Find the appId via /api/v1/apps/data-summary or /api/v1/oauth/grants.',
      'GET with appId; page with nextCursor like any things listing.',
      'sharedRead false means your grant does not cover app-data.shared — you see only your own entries, exactly as the app would show you.',
      'Handle 403 (no live grant) by pointing at /api/v1/things?appId= for the raw browse instead.'
    ],
    requestExamples: [
      {
        name: "The app's view",
        description: 'What this app would show you.',
        method: 'GET',
        query: { appId: 'ttapp_4f6b2c1e-8f2a-4c3d-9e5b-2a1f0c9d8e7f', limit: 20 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'The lens — your entries plus the shared slice your grant covers.',
        body: {
          ok: true,
          things: [
            {
              id: 'thing_123',
              thingtime: ['data'],
              crystal: { text: 'Miso soup 🍲' },
              visibility: 'app'
            }
          ],
          nextCursor: null,
          sharedRead: true,
          scopes: ['profile.username', 'app-data', 'app-data.shared']
        }
      },
      {
        status: 403,
        description: 'No live grant (revoked or expired).',
        body: { ok: false, error: 'No live grant for this app — sign in to it with Thingtime first (your data stays either way)', sharedRead: false }
      }
    ]
  }),
  endpoint({
    id: 'oauth-userinfo',
    group: 'embed',
    title: 'Userinfo (SSO identity)',
    endpoint: '/api/v1/oauth/userinfo',
    summary: 'Resolve the user an app-scoped token was granted for — the SSO identity endpoint.',
    detail:
      'GET with the app-scoped Bearer token. Returns the granted scopes plus a user object shaped ' +
      'field-by-field by the grant: id, username, and a profileUrl Thingtime link always ' +
      '(profile.username baseline); displayName, avatarUrl, bio, bannerUrl each under their ' +
      'profile.<field> path (a granted profile namespace covers them all); email under the email ' +
      'scope; sharedThings reports the picker count. Platforms call this to sync the account on ' +
      'their side and light up features for whatever the user shared. Same CORS + origin binding as ' +
      '/api/v1/app-data.',
    auth: { mode: 'bearer', description: 'App-scoped Bearer token only.' },
    methods: ['GET'],
    steps: ['GET with the token from Thingtime.login(…).', 'Read user + scopes; email appears only under the email scope.'],
    requestExamples: [{ name: 'Lookup', description: 'Who is this token?', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'Identity — avatar + email granted, bio/banner/displayName were not.',
        body: {
          ok: true,
          scopes: ['profile.username', 'app-data', 'profile.avatar', 'email'],
          sharedThings: 0,
          user: {
            id: '664f1c2a9d3e5b0012345678',
            username: 'lopu',
            profileUrl: 'https://thingtime.com/profile/lopu',
            avatarUrl: null,
            email: 'lopu@example.com'
          }
        }
      },
      { status: 401, description: 'Missing/expired/revoked token.', body: { ok: false, error: 'Unauthorized' } }
    ]
  }),
  endpoint({
    id: 'app-data',
    group: 'embed',
    title: 'App data (read/write)',
    endpoint: '/api/v1/app-data',
    summary: "Key/value storage an embedded app keeps in its user's Thingtime account.",
    detail:
      'Authenticated by an app-scoped Bearer token from /api/v1/oauth/authorize. GET ?key=… returns one ' +
      "entry ({ entry: null } when unset); GET without key lists this (user, app)'s entries — " +
      'key=post:* or prefix= filters by prefix, limit= (1-200, default 200) and cursor= page, and the ' +
      'listing returns nextCursor (the same grammar as /app-data/shared). ' +
      'POST { key, value, visibility?, acl? } inserts or updates one entry — keys are [A-Za-z0-9._:-] up to 128 chars ' +
      '(first char must be a letter or digit), values ' +
      'any JSON up to 32 KiB. There is NO key-count cap: registered-app storage is bounded by BOTH a ' +
      '50 MiB allowance per (user, app) and a 5 GiB aggregate allowance across every user of the app ' +
      '(sandbox namespaces get 5 MiB plus the separate global burn window) — every write charges its ' +
      'serialized size, updates charge only the delta, deletes refund, and an over-budget write ' +
      'fails with 507 (read GET /api/v1/app-data/usage to pace yourself). Entries are things owned by the END USER, ' +
      'and their audience IS the acl array: ["tt:user"] (private, the default) or ' +
      '["tt:user", "tt:app/<clientId>"] (readable by other users of this one app via /api/v1/app-data/shared). ' +
      "visibility: 'private' | 'app' is accepted sugar for those two acls and derived back on the wire; " +
      "marking an entry 'app' requires the app-data.shared scope, and a write that omits visibility/acl " +
      "never changes an existing entry's audience. Users can always see and delete what an app stored. " +
      'Every entry carries the namespace stamps (root appId + sizeBytes), so KV entries and things ' +
      'written through the app-token things routes are ONE namespace — the same entries appear via ' +
      'GET /api/v1/things?thingtime=app-data with this token. ' +
      'CORS: browser calls must ' +
      "come from the token's own bound origin. Requires the app-data scope — 403 when the user declined " +
      'it on the consent screen.',
    auth: { mode: 'bearer', description: 'App-scoped Bearer token with the app-data scope — cookies never authenticate this route.' },
    methods: ['GET', 'POST'],
    steps: [
      'Take the token from Thingtime.login(…) in the SDK.',
      'GET to read (with ?key for one entry), POST { key, value } to write.',
      'List with key=<prefix>* or prefix= and page with limit/cursor until nextCursor is null.',
      'Values round-trip as JSON; delete keys via /api/v1/app-data/delete. Watch the byte budget via /api/v1/app-data/usage — a 507 means the namespace is full (delete entries or store less).'
    ],
    requestExamples: [
      { name: 'Read one', description: 'One key.', method: 'GET', query: { key: 'preferences' } },
      { name: 'List all', description: 'Everything this app stored for this user (paged).', method: 'GET' },
      { name: 'List a prefix', description: 'Only post:* keys, 50 at a time.', method: 'GET', query: { key: 'post:*', limit: 50 } },
      { name: 'Write', description: 'Upsert a key.', method: 'POST', body: { key: 'preferences', value: { theme: 'rainbow' } } },
      {
        name: 'Write shared',
        description: 'Upsert a key other users of this app may read (needs the app-data.shared scope).',
        method: 'POST',
        body: { key: 'post:2026-07-27', value: { text: 'Miso soup 🍲' }, visibility: 'app' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Entry written.',
        body: {
          ok: true,
          entry: { key: 'preferences', value: { theme: 'rainbow' }, visibility: 'private', acl: ['tt:user'], updatedAt: '2026-07-12T00:00:00.000Z' }
        }
      },
      { status: 401, description: 'Missing/expired/revoked token.', body: { ok: false, error: 'Unauthorized' } },
      { status: 403, description: 'Browser origin ≠ token origin.', body: { ok: false, error: 'Origin does not match this token' } },
      {
        status: 507,
        description: "The write would exceed this app user's allowance.",
        body: {
          ok: false,
          error: "This would exceed the app's storage allowance for this user (52428712 of 52428800 bytes used — delete entries or store less)"
        }
      },
      {
        status: 507,
        description: 'The write would exceed the whole app allowance.',
        body: { ok: false, error: "This would exceed the app's aggregate storage allowance (5368709000 of 5368709120 bytes used across all users)" }
      }
    ]
  }),
  endpoint({
    id: 'app-data-delete',
    group: 'embed',
    title: 'App data (delete)',
    endpoint: '/api/v1/app-data/delete',
    summary: 'Delete one key/value entry the app stored for this user.',
    detail:
      'POST { key } with the app-scoped Bearer token. Returns deleted: false when the key was already ' +
      'absent. Same CORS + origin binding as /api/v1/app-data.',
    auth: { mode: 'bearer', description: 'App-scoped Bearer token only.' },
    methods: ['POST'],
    steps: ['POST the key to remove.'],
    requestExamples: [{ name: 'Delete', description: 'Remove a key.', method: 'POST', body: { key: 'preferences' } }],
    responseExamples: [{ status: 200, description: 'Removed (or already absent).', body: { ok: true, deleted: true } }]
  }),
  endpoint({
    id: 'app-data-shared',
    group: 'embed',
    title: 'App data (shared pool)',
    endpoint: '/api/v1/app-data/shared',
    summary: 'Read the entries every user of this app opted into sharing — the app-scoped social read.',
    detail:
      'GET ?key=&prefix=&limit=&cursor= returns entries from ALL users of the calling app whose acl carries ' +
      "tt:app/<clientId> (written via POST /api/v1/app-data with visibility 'app'), newest first with a " +
      'cursor — never entries from other apps, never private entries. key= matches exactly, key=post:* or ' +
      'prefix= matches a prefix; limit clamps to 1–50 (default 20). Requires the app-data.shared scope on ' +
      "the calling token, and each entry's author must still hold a live grant covering that scope — a user " +
      'who disconnects the app (or whose grant expires) drops out of this feed instantly while keeping ' +
      "their data. Each entry's author is shaped by that AUTHOR's own grant, exactly like /oauth/userinfo: " +
      'id + username always, displayName/avatarUrl only when that author granted profile.displayName / ' +
      'profile.avatar. Same CORS + origin binding as /api/v1/app-data. Note the scope is EXACT consent: ' +
      'granting app-data does NOT imply app-data.shared — apps must request it and users see its own line ' +
      'on the consent screen.',
    auth: { mode: 'bearer', description: 'App-scoped Bearer token with the app-data.shared scope.' },
    methods: ['GET'],
    steps: [
      'Request the app-data.shared scope in Thingtime.login({ scopes: [...] }).',
      "Write shared entries with POST /api/v1/app-data { key, value, visibility: 'app' }.",
      'GET this route (e.g. ?key=post:*) and page with nextCursor until it returns null.',
      "Render authors from each entry's author object — fields mirror what each author consented to."
    ],
    requestExamples: [{ name: 'App feed', description: 'Newest shared post entries.', method: 'GET', query: { key: 'post:*', limit: 20 } }],
    responseExamples: [
      {
        status: 200,
        description: 'One page, newest first.',
        body: {
          ok: true,
          entries: [
            {
              key: 'post:2026-07-27',
              value: { text: 'Miso soup 🍲' },
              visibility: 'app',
              updatedAt: '2026-07-27T00:00:00.000Z',
              createdAt: '2026-07-27T00:00:00.000Z',
              author: { id: '64f000000000000000000002', username: 'ada-lovelace', avatarUrl: null }
            }
          ],
          nextCursor: 'eyJ1IjoxNzAwMDAwMDAwMDAwLCJzIjoi…'
        }
      },
      { status: 403, description: 'Token lacks the scope.', body: { ok: false, error: 'This token was not granted the app-data.shared scope' } }
    ]
  }),
  endpoint({
    id: 'app-data-usage',
    group: 'embed',
    title: 'App data (storage usage)',
    endpoint: '/api/v1/app-data/usage',
    summary: 'Both storage ledgers: this app user and the whole registered app.',
    detail:
      'GET with the app-scoped Bearer token. Storage is byte-budgeted, never entry-counted: every ' +
      'write through this app — KV entries and generic things alike — charges its serialized size ' +
      '(the root sizeBytes stamp) against both the 50 MiB per-app-user allowance and the registered ' +
      "app's 5 GiB aggregate allowance. Updates charge only the delta and deletes refund, so both " +
      'ledgers track what is actually stored. Legacy usedBytes/budgetBytes remain aliases for the ' +
      'current user ledger; userStorage and appStorage add explicit used, allowance, and remaining ' +
			'bytes. accountStorage is the authoritative whole-Thingtime-account ledger; the same payload bytes ' +
			'also participate in the overlapping userStorage and appStorage sub-limits, but are never added twice ' +
			'to accountStorage. storageAccountingReady is true only when all applicable ledgers are exact and ready. ' +
			'Sandboxes return appStorage/accountStorage null because their aggregate protection is windowed. ' +
      'Over-allowance writes fail with 507; poll this to pace the app ' +
      'instead of discovering the ceiling. Same CORS + origin binding as /api/v1/app-data.',
    auth: { mode: 'bearer', description: 'App-scoped Bearer token with the app-data scope.' },
    methods: ['GET'],
    steps: [
      'GET with the token from Thingtime.login(…).',
      'Compare both userStorage.remainingBytes and appStorage.remainingBytes before large writes; a 507 identifies which allowance is spent.',
			'Use accountStorage.status and storageAccountingReady before presenting any value as exact.',
      'Deleting entries (or shrinking values) refunds bytes immediately.'
    ],
    requestExamples: [{ name: 'Read usage', description: 'Bytes used and the budget.', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'Both registered-app ledgers (with backward-compatible user aliases).',
        body: {
          ok: true,
          usedBytes: 183204,
          budgetBytes: 52428800,
          remainingBytes: 52245596,
          userStorage: { usedBytes: 183204, allowanceBytes: 52428800, remainingBytes: 52245596 },
          appStorage: { usedBytes: 12345678, allowanceBytes: 5368709120, remainingBytes: 5356363442 },
					accountStorage: {
						usedBytes: 2941120,
						allowanceBytes: 5368709120,
						remainingBytes: 5365768000,
						overageBytes: 0,
						status: 'ready',
						accountingVersion: 1,
						reconciledAt: '2026-08-07T00:00:00.000Z'
					},
          storageAccountingReady: true
        }
      },
      { status: 401, description: 'Missing/expired/revoked token.', body: { ok: false, error: 'Unauthorized' } }
    ]
  }),
  endpoint({
    id: 'things',
    // 1.50.0: preserve Data text without a product string-length ceiling.
    // 1.3.0 / contract 1.2.0: post + comment projections carry authorFlair —
    // the author's USER flair in the post's subspace (additive). The shared
    // post projection is versioned HERE and on things-comment / things-feed /
    // things-user; things-search / -trending / -rss / -saved ride the same
    // projection without a bump of their own (round-1 precedent for
    // title / subspace / votes — see PRs/subspaces-communities-and-updown-votes.md)
    // 1.4.0 / contract 1.3.0: subspaceMod.reportCount — open reports against a
    // subspace post, for that subspace's moderators only (S5, additive)
    // 1.5.0 / contract 1.4.0: GET ?id= takes commentSort=top|new|old — the
    // shipped comment page in Reddit's three orders (top = votes.score desc,
    // then older first) and the response echoes commentSort; an unknown value
    // is a 400. Only this read grew — the shared projection is unchanged, so
    // things-comment / -feed / -user stay put (S7, additive)
    // 1.6.2 / contract 1.5.2: GET ?id= with sharedRoot reads an included
    // dependency through the freshly authorized stored root (compatible
    // correction, promoted to main by #716)
    // 1.7.0 / contract 1.6.0: own-things lists include completed standalone
    // recording attachments — pending uploads and the other protected kinds
    // stay excluded (additive, on top of the sharedRoot correction)
    // Includes additive discussions and the 1.7.5 conditional-media write correction.
    // Builder SDK: action definitions accept registered provider lookup capabilities.
    // 1.24.0 adds authorized target-comment media; 1.25.0 adds standalone
    // owner-library files. The combined 1.27.0 contract adds shared
    // Thing discussions, linked references, display-metadata renames and
    // optional cursor-backed rich comment projections.
    // 1.52.1: private backup coordinator Things remain inaccessible through generic exact and inherited reads.
    // 1.53.0: optional v4 Photos automation policy on private File Sync configurations.
    // 1.54.0: protected derived metadata references reauthorize and measure their source on exact reads.
    // 1.59.0: explicit owner-library archive filtering and owner-only placement projection.
    // 1.70.0: private settings-config Things (named per-surface preferences, e.g. synced drawer layouts).
    // 1.71.0: optional post-scoped mediaDefaults and mediaStyles in mediaLayout.
    // 1.72.0: component, page, schema and Action sizes come from the owner's
    // subscription tier, unlimited on every tier (docs/tier-feature-limits.md).
    // 1.73.0: component blocks keep props { id, data-tt-reveal, data-tt-reveal-block,
    // data-tt-reveal-behavior }; ttEach before/after are discovered and copied.
    // 1.74.0: child templates (ttTemplates/ttUse/ttSlot), ttExpr/ttLet, tt-effect
    // and tt-style keyframes/conditions are discovered, copied and rewritten.
    featureVersion: '1.74.0',
    contractVersion: '1.74.0',


    group: 'things',
    title: 'Things (full CRUD)',
    endpoint: '/api/v1/things',
    summary: 'One endpoint for every thing: create, read, update/upsert, and delete posts, comments, reactions, and shares.',
    detail:
      'Everything is a thing: one root Thing schema per doc, sub-schemas applied via the thingtime array of schema ids (see /schemas), the payload under crystal, and the audience under acl — tt: grants plus "-"-prefixed exclusions where the most specific matching entry wins (["tt:all"] public, ["-tt:all","tt:userFriends","tt:user"] friends-only, ["tt:all","-tt:user/somebody"] public except one user; owners always see their own things). POST creates (unified shape or the legacy post body — same path), GET reads one thing / lists a target’s attached things / lists your own, PUT upserts by id (create-or-replace), PATCH merges a partial update, DELETE removes an owned thing and its attached comments/reactions. The legacy visibility names still work as input and are derived on the wire. Crystals are optionally schema-less: omit thingtime and it defaults to ["data"], the bounded free-form crystal. Beside the crystal, every thing also carries a schema-free extended property — any JSON up to 512KB, stored and returned exactly as given, never validated or interpreted, and not structured-searchable (/search field conditions can’t target it, though its string content is indexed by the wildcard text index). extended replaces as a whole value on write (deep-merging arbitrary JSON is ambiguous) and null clears it — the open sidecar external apps park their data in. Things also carry a tokenAcl grant list (tt:token/<token id> entries, see /api/v1/tokens-docs): sandboxed personal-access-tokens may only mutate things carrying their entry; creators are auto-granted, the list replaces whole via tokenAcl on POST/PUT/PATCH (null clears, max 32 entries), it never affects visibility, and it projects to the owner only.',
    auth: {
      mode: 'session-or-bearer',
      description:
        'Mutations require an auth cookie or Authorization: Bearer token — a full session or a scoped personal access token (see /api/v1/tokens; scopes gate each verb, e.g. things.create for POST, things.update for PATCH, both for PUT). GET works logged out for tt:all things; attached things inherit their target audience. ' +
        "App-scoped Bearer tokens (\"Login with Thingtime\", app-data scope) get every verb too, fenced to the app's own namespace: reads conjoin the server-stamped root appId (plus the audience acl, tt:inherit chain resolution, and author-liveness for cross-user docs — anything outside the namespace 404s), writes are stamped (root appId + sizeBytes), charged against both the whole-app and per-app-user allowances, and acl-clamped to tt:user (the default — app inserts are private, never the public default) or tt:app/<clientId> (needs the app-data.shared scope). save/share things and protected kinds are refused; app responses carry the generic thing projection (never the post aggregation) with visibility 'private' | 'app' | 'inherit' and the acl filtered to the app's own entries."
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    steps: [
      'POST { thingtime: ["post"], crystal: { type, text, images, listing, thing }, acl, tags } — or the legacy post body — to create. type is text, image, marketplace, or thingtime.',
      'Thingtime posts (type "thingtime") carry a free-form structured thing under crystal.thing — bounded like data crystals and searchable as crystal.thing.<field> on /search. They can also carry images and an optional marketplace listing (validated like a marketplace post’s when present).',
      'Omit thingtime entirely to create a schema-less thing: { crystal: { any: "shape" } } defaults to thingtime ["data"].',
      'Optionally add extended: any JSON up to 512KB, stored untouched and returned as-is — replace-on-write, null clears it. It is not structured-searchable (/search field conditions can’t target it), though its string content is indexed by the wildcard text index like any field.',
      'Attached kinds (comment, reaction) require targetId and carry acl ["tt:inherit"]; shares carry thingtime ["post","share"].',
      "GET ?id= reads one thing; GET ?target=&thingtime=comment lists a visible thing’s comments; GET ?thingtime=&cursor=&limit= lists your own things. Session callers may add appId=<clientId> to the own-things list to browse ONE app's namespace (see /api/v1/apps/data-summary).",
      'PUT { id, thingtime, crystal, acl? } creates the thing at that id (201) or replaces the owned thing’s crystal whole (200); PATCH { id, crystal?, extended?, acl?, tags? } merges crystal fields (extended still replaces whole).',
      'PATCH { id, attachmentIds } reorders a post’s (or rich comment’s) private attachments for display: the list must be a pure permutation of the ids already bound to that thing — additions/removals are rejected (409 when the bound set changed). Same-origin JSON from a full user session only, like attachment creation.',
      'DELETE ?id= (or body { id }) removes an owned thing; attached comments/reactions go with it, shares survive with an original-unavailable placeholder.',
      'Handle 401 unauthenticated, 400 invalid payload or acl, 404 missing target/thing, and 413 oversized payload.'
    ],
    requestExamples: [
      {
        name: 'Create public post',
        description: 'A public text post — acl ["tt:all"] is also the default when neither acl nor visibility is sent.',
        method: 'POST',
        body: {
          thingtime: ['post'],
          crystal: { type: 'text', text: 'Everything is a thing ✨' },
          acl: ['tt:all'],
          tags: ['thingtime']
        }
      },
      {
        name: 'Create friends-only post',
        description: 'Exclude the world, grant the friends circle and yourself.',
        method: 'POST',
        body: {
          thingtime: ['post'],
          crystal: { type: 'text', text: 'Bonfire at ours on Saturday 🔥' },
          acl: ['-tt:all', 'tt:userFriends', 'tt:user']
        }
      },
      {
        name: 'Create thingtime post',
        description: 'A post carrying any structured thing — searchable by its real datatypes on /search.',
        method: 'POST',
        body: {
          thingtime: ['post'],
          crystal: {
            type: 'thingtime',
            text: 'My new standing desk 🌀',
            thing: { name: 'Walnut standing desk', legs: 4, material: 'wood', height: 130, sitStand: true }
          },
          tags: ['furniture']
        }
      },
      {
        name: 'Create public-except-one post',
        description: 'Grants and exclusions combine; the most specific entry wins per viewer.',
        method: 'POST',
        body: {
          thingtime: ['post'],
          crystal: { type: 'text', text: 'Planning a surprise party 🎂🤫' },
          acl: ['tt:all', '-tt:user/birthday.person', 'tt:user']
        }
      },
      {
        name: 'Create marketplace post (legacy body)',
        description: 'The pre-unification body still works and maps onto the same path — visibility names become acls.',
        method: 'POST',
        body: {
          type: 'marketplace',
          text: 'Selling my hoverboard, barely used.',
          listing: { title: 'Hoverboard', price: 420, currency: 'AUD', category: 'other' },
          visibility: 'public'
        }
      },
      {
        name: 'Comment via the unified shape',
        description: 'Comments are things too — targetId points at the post, audience inherits.',
        method: 'POST',
        body: {
          thingtime: ['comment'],
          crystal: { text: 'So say we all 🚀' },
          targetId: 'post_123'
        }
      },
      {
        name: 'Create a schema-less thing',
        description: 'No thingtime needed — a bare crystal defaults to ["data"], and extended carries anything else as-is.',
        method: 'POST',
        body: {
          crystal: { name: 'Walnut standing desk', legs: 4, material: 'wood' },
          extended: { myApp: { mood: 'curious', readingList: ['FUNDAMENTALS.md', { title: 'Everything is a thing', progress: 0.42 }] } },
          acl: ['tt:user']
        }
      },
      {
        name: 'Read one thing',
        description:
          'Fetch a thing by id (posts AND comments include the full post projection; comments also return parent and root for thread navigation — the /post/:id permalink pages are backed by this).',
        method: 'GET',
        query: { id: 'post_123' }
      },
      {
        name: 'List comments of a post',
        description: 'Read the comment things attached to a visible thing.',
        method: 'GET',
        query: { target: 'post_123', thingtime: 'comment', limit: 20 }
      },
      {
        name: 'List your own things',
        description: 'Everything you own, newest first — filter with thingtime=post,comment.',
        method: 'GET',
        query: { thingtime: 'post', limit: 10 }
      },
      {
        name: 'Upsert by id',
        description: 'PUT creates the thing at your id or replaces the crystal whole — handy for idempotent sync clients.',
        method: 'PUT',
        body: {
          id: 'my-sync-doc-001',
          thingtime: ['post'],
          crystal: { type: 'text', text: 'Synced snapshot v2' },
          acl: ['tt:user']
        }
      },
      {
        name: 'Patch a thing',
        description: 'PATCH merges crystal fields and can retarget the audience.',
        method: 'PATCH',
        body: { id: 'post_123', crystal: { text: 'Edited ✏️' }, acl: ['-tt:all', 'tt:userFamily', 'tt:user'] }
      },
      {
        name: 'Delete a thing',
        description: 'Removes an owned thing; its comments and reactions go with it.',
        method: 'DELETE',
        query: { id: 'post_123' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Post thing created.',
        body: {
          ok: true,
          post: {
            id: 'post_123',
            thingtime: ['post'],
            type: 'text',
            text: 'Everything is a thing ✨',
            acl: ['tt:all'],
            visibility: 'public'
          }
        }
      },
      {
        status: 201,
        description: 'PUT created a new thing at the caller-chosen id.',
        body: {
          ok: true,
          created: true,
          thing: {
            id: 'my-sync-doc-001',
            thingtime: ['post'],
            crystal: { type: 'text', text: 'Synced snapshot v2' },
            acl: ['tt:user']
          },
          post: { id: 'my-sync-doc-001', visibility: 'private' }
        }
      },
      {
        status: 200,
        description: 'Attached things listed.',
        body: {
          ok: true,
          things: [
            {
              id: 'comment_123',
              thingtime: ['comment'],
              crystal: { text: 'So say we all 🚀' },
              targetId: 'post_123',
              acl: ['tt:inherit'],
              visibility: 'inherit'
            }
          ],
          nextCursor: null
        }
      },
      {
        status: 400,
        description: 'Malformed acl entry.',
        body: {
          ok: false,
          error: "acl entries look like tt:all, tt:user, tt:userFriends, or tt:user/<username>, optionally '-' prefixed (got tt bogus)"
        }
      }
    ],
    notes: [BUILDER_FAST_PAGES_NOTE, 'Version 1.74.0 stores and discovers Builder child templates (ttTemplates/ttUse/ttSlot), ttExpr/ttLet expressions, tt-effect and tt-style keyframes and conditions; composition copies rewrite Actions and media inside template definitions, slots and fallbacks, and media passed as child-template props is discovered.', BUILDER_PARITY_NOTE, 'Version 1.73.0 stores component-block props { id, data-tt-reveal, data-tt-reveal-block, data-tt-reveal-behavior } (other keys are ignored as before; a wrong type is refused naming props.<key> and the allowed values) and discovers, copies and rewrites media in ttEach before/after nodes and every row a list window can show.', BUILDER_LISTS_NOTE, 'Version 1.69.1 accepts empty or cleared text/HTML blocks and preserves complete text without truncation. Optional null values retain their existing empty/default semantics; access checks and render sanitization remain enforced.', 'Version 1.51.0 removes the application JSON body-size ceiling for authenticated Post and Data writes after authorization and rate admission.', "Version1.50 stores reusable tt-rich-text fields/read views, context-enabled tt-menu editable target/content/trigger slots, generic map marker scale/zoom/grouping presentation, and typed Action descriptors without a fixed input-count ceiling. Schema/ACL/JSON/resource-budget validation is unchanged.",

      'DELETE accepts private chat-archive roots only for a first-party user account on the same origin and the home data plane. Whole-archive attachment cleanup precedes accounted relational deletion. Individual historical rows remain protected. Optional expectedUpdatedAt is checked in the claiming transaction; a stale preview returns 409 before object cleanup. Incomplete cleanup returns a recoverable 503 without exposing storage details. PATs, app tokens and service accounts do not gain archive access.',
      'System kinds (user, theme, feed-algorithm, waitlist) are protected: this endpoint refuses to create, update, or delete them — they are managed exclusively by their dedicated endpoints (auth/register, users/profile, themes, algorithms, waitlist).',
      'acl entries: tt:all, tt:user (owner), tt:userFriends, tt:userFamily, tt:user/<username>, each optionally "-" prefixed; the most specific matching entry decides and owners always view. Circles resolve to the owner only until a relationship graph exists.',
      'Every doc stores the root schemaVersion it was written at; admins migrate older docs via /api/v1/admin/migrations.',
      'Browse every schema kind at /schemas or GET /api/v1/schemas.',
      'The comment/react/share/update/delete sub-routes remain as sugar over this endpoint.',
      "App-token behaviour in one line: same verbs, own namespace only — a thing without the app's root appId stamp 404s for reads, writes, and deletes alike. Apps read children (comments/reactions) relationally via GET ?target=… inside the namespace; child counts never mix in first-party or other-app children."
    ]
  }),
  endpoint({
    id: 'things-quota',
    group: 'things',
    title: 'Atomic service quota',
    endpoint: '/api/v1/things/quota',
    summary: 'Atomically reserve daily work and acquire rolling-window permits for a service account.',
    detail:
      'A server-to-server coordination primitive stored as one private, deterministic data Thing per service-account owner + key. ' +
      'GET ?key= returns bounded status. POST performs reserve, permit, release, or reset with one atomic Mongo findOneAndUpdate, ' +
      'so concurrent serverless invocations cannot oversubscribe a daily or rolling cap. The first reserve pins the policy. ' +
      'Every time decision uses Thingtime server time; request bodies cannot supply now. State and lookups are always scoped to the authenticated owner.',
    auth: {
      mode: 'session-or-bearer',
      description:
        'Requires a live service-purpose Thingtime credential, supplied as Authorization: Bearer or the tt_auth cookie. Ordinary browser sessions, user accounts, and app-scoped tokens are rejected.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'POST reserve with a globally unique reservationId, positive count, and policy. A replay with the same count is idempotent; a different count is 409.',
      'Before each expensive unit, POST permit with a permitId beginning with reservationId + ":". granted false is a normal 200 response; wait until retryAt before retrying.',
      'If a reserved unit became a cache hit before its permit, POST release with that same would-be child id as releaseId. Replays never decrement twice.',
      'GET status for daily and rolling remaining values. An authenticated service can POST reset for its own key; reset preserves in-flight identities and rolling permits.',
      'Treat 503 as fail-closed. No work should continue when quota state is unavailable.'
    ],
    requestExamples: [
      {
        name: 'Read status',
        description: 'Read this service account quota.',
        method: 'GET',
        query: { key: 'pokeworld:block-generation' }
      },
      {
        name: 'Reserve blocks',
        description: 'Reserve three daily generation slots.',
        method: 'POST',
        body: {
          key: 'pokeworld:block-generation',
          operation: 'reserve',
          reservationId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd',
          count: 3,
          policy: { dailyLimit: 500, rollingLimit: 9, rollingWindowMs: 5000 }
        }
      },
      {
        name: 'Acquire permit',
        description: 'Acquire one of nine rolling-window permits.',
        method: 'POST',
        body: {
          key: 'pokeworld:block-generation',
          operation: 'permit',
          reservationId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd',
          permitId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd:946647,488524'
        }
      },
      {
        name: 'Release cache hit',
        description: 'Return one reserved daily slot before it acquires a permit.',
        method: 'POST',
        body: {
          key: 'pokeworld:block-generation',
          operation: 'release',
          reservationId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd',
          releaseId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd:946647,488524'
        }
      },
      {
        name: 'Reset daily usage',
        description: 'Clear daily use without cancelling in-flight work.',
        method: 'POST',
        body: { key: 'pokeworld:block-generation', operation: 'reset' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Reservation accepted.',
        body: {
          ok: true,
          status: {
            key: 'pokeworld:block-generation',
            policy: { dailyLimit: 500, rollingLimit: 9, rollingWindowMs: 5000 },
            dayKey: '2026-07-19',
            dailyUsed: 3,
            dailyRemaining: 497,
            rollingUsed: 0,
            rollingRemaining: 9,
            rollingResetAt: null
          },
          reservation: {
            dayKey: '2026-07-19',
            reservationId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd'
          }
        }
      },
      {
        status: 200,
        description: 'Rolling cap reached; retry at the server epoch timestamp.',
        body: {
          ok: true,
          status: { rollingUsed: 9, rollingRemaining: 0 },
          permit: {
            permitId: '8b0c9547-3575-4a87-b6bb-e95c9d3fb4dd:946647,488524',
            granted: false,
            retryAt: 1784462405010
          }
        }
      },
      {
        status: 409,
        description: 'A caller tried to change a pinned policy.',
        body: {
          ok: false,
          error: 'Quota policy is already pinned to different limits',
          code: 'QUOTA_POLICY_CONFLICT'
        }
      },
      {
        status: 413,
        description: 'The JSON body exceeded the 16 KiB route cap.',
        body: { ok: false, error: 'Request body too large' }
      },
      {
        status: 503,
        description: 'Fail-closed storage error.',
        body: { ok: false, error: 'Quota store is unavailable', code: 'QUOTA_UNAVAILABLE' }
      }
    ],
    notes: [
      'Keys are 1-128 safe characters. Reservation, permit, and release ids are bounded; permitId/releaseId must begin with reservationId + ":".',
      'Policy bounds: dailyLimit 1-10000, rollingLimit 1-1000, rollingWindowMs 100-86400000.',
      'Errors include a stable code: INVALID_REQUEST, QUOTA_NOT_FOUND, QUOTA_POLICY_CONFLICT, QUOTA_RESERVATION_CONFLICT, QUOTA_DAILY_LIMIT, QUOTA_RESERVATION_EXPIRED, QUOTA_PERMIT_CONFLICT, QUOTA_RELEASE_CONFLICT, or QUOTA_UNAVAILABLE.',
      'The raw quota Thing is private (acl ["tt:user"]); responses expose only the bounded status and operation result.'
    ]
  }),
  endpoint({
    id: 'things-search',
    group: 'things',
    title: 'Search things',
    endpoint: '/api/v1/things/search',
    summary: 'Structured MongoDB-style search plus Google-like ranked text search over every thing you can see.',
    detail:
      'The search behind /search. Two modes that compose: q runs a ranked text search (weighted ' +
      'wildcard text index over every string field — relevance-sorted like a web search), and ' +
      'conditions runs a structured query built from a whitelisted operator grammar: eq, ne, gt, ' +
      'gte, lt, lte, between, in, nin, exists, type, contains, startsWith, endsWith. Fields address the ' +
      'crystal by path (bare names auto-prefix, so "legs" means crystal.legs) plus the root ' +
      'fields tags, thingtime, createdAt, updatedAt, shareId, and targetId. Conditions nest into ' +
      'all/any groups (depth ≤ 3, ≤ 32 conditions); values must be bounded primitives, and text ' +
      'operators escape to literal matching — raw regex and query operators from the client never ' +
      'reach the database. Results honour the same audience model as the feed: public things plus ' +
      'your own, with exact acl evaluation per doc; attached tt:inherit things (comments, ' +
      'reactions) only surface for their owner.',
    auth: {
      mode: 'optional',
      description:
        'Works logged out (tt:all things only, throttled per IP). Authenticated searches also see your own things. ' +
        "App-scoped Bearer tokens get the full grammar (conditions, sorts, cursors, engagement windows) with results fenced server-side to the app's own appId namespace — own entries, plus the app-audience slice when the token holds app-data.shared. appId and acl are never client-searchable fields; the namespace conjunction is injected server-side and inexpressible from the grammar."
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET ?q=<text>&thingtime=&tags=&sort=&cursor=&limit= for the simple shareable form.',
      'POST { q?, mode: "all"|"any", conditions: [{ field, op, value | values } | { mode, conditions: [...] }], thingtime?, tags?, from?, to?, sort?, cursor?, limit? } for structured searches.',
      'Range searches are one atomic between condition ({ field, op: "between", values: [low, high] }, either end open); enum picks are one in condition.',
      'sort defaults to relevance with q, newest otherwise (oldest also supported); ranked pages cursor by offset, chronological pages by the standard createdAt_shareId cursor.',
      'Shortcut filters (the feed/profile Advanced panel) compose with everything above: types (post types, csv), circles (audience circles, csv), author (one username — unknown usernames match nothing), minTextChars/maxTextChars (post text length), and minReactions/minComments.',
      'Engagement thresholds (minReactions/minComments) count child things at read time, so they search a bounded window of the newest (or best-matching) 400 candidates and page within it by offset — the same determinism trade-off as the ranked feed.',
      'The response carries things (generic projections), posts (full post projections keyed by thing id), nextCursor, and a capped approximate total (a visibility-superset count, only computed on the first page).',
      'Handle 400 invalid grammar and 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Ranked text search',
        description: 'Google-style: relevance-ranked matches across every string field of every visible thing.',
        method: 'GET',
        query: { q: 'standing desk walnut', limit: 20 }
      },
      {
        name: 'Structured property search',
        description: 'Real datatype conditions on crystal fields — a 60–130cm sit/stand table with wood or concrete top.',
        method: 'POST',
        body: {
          mode: 'all',
          conditions: [
            { field: 'legs', op: 'gte', value: 3 },
            { field: 'material', op: 'in', values: ['wood', 'concrete'] },
            { field: 'height', op: 'between', values: [60, 130] },
            { field: 'features', op: 'contains', value: 'sit/stand' }
          ]
        }
      },
      {
        name: 'Any-of groups + datatype checks',
        description: 'Nested all/any groups compose; type/exists conditions search by developer datatype.',
        method: 'POST',
        body: {
          mode: 'all',
          conditions: [
            { field: 'price', op: 'type', value: 'number' },
            {
              mode: 'any',
              conditions: [
                { field: 'condition', op: 'eq', value: 'new' },
                { field: 'price', op: 'lt', value: 100 }
              ]
            }
          ],
          thingtime: ['post'],
          sort: 'newest'
        }
      },
      {
        name: 'Text + structure together',
        description: 'Relevance-ranked text matching, narrowed by structured conditions.',
        method: 'POST',
        body: {
          q: 'table',
          conditions: [{ field: 'legs', op: 'gte', value: 4 }]
        }
      },
      {
        name: 'Advanced feed shortcuts',
        description: 'The feed/profile Advanced panel: popular long-form posts by one user, tagged desk.',
        method: 'POST',
        body: {
          thingtime: ['post'],
          author: 'rick.deckard',
          tags: 'desk',
          minReactions: 5,
          minComments: 2,
          minTextChars: 200
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Matches, newest or best first.',
        body: {
          ok: true,
          things: [
            {
              id: 'thing_123',
              thingtime: ['post'],
              crystal: { type: 'text', text: 'Standing desk, walnut top, 60–130cm' },
              tags: ['furniture'],
              acl: ['tt:all'],
              visibility: 'public'
            }
          ],
          posts: { thing_123: { id: 'thing_123', type: 'text', text: 'Standing desk, walnut top, 60–130cm' } },
          nextCursor: null,
          total: 1,
          totalCapped: false,
          ranked: true
        }
      },
      {
        status: 400,
        description: 'A condition failed the grammar.',
        body: {
          ok: false,
          error: 'Unknown search operator: where (use eq, ne, gt, gte, lt, lte, between, in, nin, exists, type, contains, startsWith, endsWith)'
        }
      }
    ],
    notes: [
      'Browse schemas to search by on /search — picking one prefills conditions from its field definitions (user-authored schema things use thingtime ["schema"]).',
      'contains/startsWith/endsWith match escaped literals case-insensitively; raw regex is deliberately not accepted.',
      'The text index weights crystal.name/crystal.text highest, then titles and tags, then everything else.'
    ]
  }),
  endpoint({
    id: 'things-comment',
    group: 'things',
    title: 'Comment on post',
    endpoint: '/api/v1/things/comment',
    summary: 'Adds a comment — comments share the post schema — to a thing visible to the current user.',
    detail:
			'Simple comments are standalone things (thingtime ["comment"]) pointing at their target via targetId and inheriting its visibility — this route is sugar over the unified thing path. Comments share the post schema: sending post fields (type, images, listing, thing, tags) creates a RICH comment, a full ["post","comment"] thing validated by the post crystal rules, so comments can carry linked photo URLs, marketplace listings, thingtime things, and private purpose=comment uploads. Attachment-only comments and replies are valid. Attachment comments require a stable client-generated shareId and bind every completed attachmentId atomically in the same home transaction as the comment. Comments are reactable and commentable like any post, and every comment has its own /post/:id permalink. The id may be a post or another comment (replies). Visibility is re-checked before writing, and attachment reads inherit the root post ACL through the complete reply chain, so private or circle-limited content stays private.',
    auth: {
      mode: 'session-or-bearer',
      description:
        "Requires an auth cookie or Authorization: Bearer token. App-scoped tokens comment only on things inside their own appId namespace (including other users' app-audience docs when the token holds app-data.shared); the comment is auto-stamped into the namespace, charged against the byte budget, and the returned commentCount is namespace-fenced."
    },
    methods: ['POST'],
    steps: [
      'POST id and text for a simple comment, or id plus post fields (type, images, listing, thing, tags) for a rich comment.',
			'For files, finish purpose=comment uploads and POST their attachmentIds with one stable shareId. The full-account browser mutation must be same-origin JSON.',
      'The target thing (post or comment) must be visible to the current user.',
			'The response comment carries the post vocabulary (reactionCounts, viewerReactions, commentCount, attachments) — use it and commentCount to update the card.',
      'Handle 401 unauthenticated, 404 not visible, and 400 invalid payload.'
    ],
    requestExamples: [
      {
        name: 'Add comment',
        description: 'Comment on a visible post.',
        method: 'POST',
        body: { id: 'post_123', text: 'I am interested.' }
      },
      {
        name: 'Add rich comment',
        description: 'Comment with photos, like a full post.',
        method: 'POST',
        body: { id: 'post_123', type: 'image', text: 'Here it is!', images: ['https://example.com/photo.jpg'] }
			},
			{
				name: 'Add attachment reply',
				description: 'Reply with a private uploaded image and no text.',
				method: 'POST',
				body: {
					id: 'comment_123',
					shareId: '6db9fbc7-90ec-47ac-878d-3ead5b0ce27d',
					type: 'text',
					text: '',
					attachmentIds: ['att_3f9a7d2c5b1e8046a39f12dc7b5e90186d437be2a059c8f1467e3b9d1c4a502e']
				}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Comment added (post-shaped: reactions, reply count, permalink id).',
        body: {
          ok: true,
          comment: {
            id: 'comment_123',
            thingtime: ['comment'],
            type: 'text',
            text: 'I am interested.',
            reactionCounts: {},
            viewerReactions: [],
            commentCount: 0,
						attachments: [],
            targetId: 'post_123'
          },
          commentCount: 1
        }
      }
		],
		notes: [
			'Uploaded bytes reserve the author account storage tier and remain private behind the stable authorized content route.',
			'Deleting a comment or any ancestor permanently deletes every descendant attachment S3 version before its quota is refunded.',
			'Custom Mongo data planes cannot bind or authorize home S3 comment attachments.'
    ]
  }),
  endpoint({
    id: 'things-delete',
    group: 'things',
    title: 'Delete feed post',
    endpoint: '/api/v1/things/delete',
    summary: 'Deletes one of the current user things (post, comment, reaction, or share).',
    detail:
      'Only the owning user may delete a thing. Deleting a thing also deletes the comment and reaction things attached to it; share things pointing at it survive and render an original-unavailable placeholder.',
    auth: {
      mode: 'session-or-bearer',
      description:
        'Requires an auth cookie or Authorization: Bearer token. App-scoped tokens delete only inside their own appId namespace — the namespace stamp rides the delete filter itself, so anything else 404s — and the freed bytes (cascaded children included) refund the storage ledger.'
    },
    methods: ['POST'],
    steps: [
      'POST the post id to delete.',
      'The current user must own the post.',
      'On success, remove the post from feed and profile lists.',
      'Handle 401 unauthenticated and 404 for missing or unowned posts.'
    ],
    requestExamples: [
      {
        name: 'Delete post',
        description: 'Delete a caller-owned post.',
        method: 'POST',
        body: { id: 'post_123' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Post deleted.',
        body: { ok: true }
      }
    ]
  }),
  endpoint({
    id: 'things-bulk',
    group: 'things',
    title: 'Bulk move / copy / delete / share',
    endpoint: '/api/v1/things/bulk',
    summary: 'Multi-select operations for /things: move, copy, delete, or share up to 100 owned things in one request.',
    detail:
      'Each id runs through the exact single-item path the dedicated endpoints use (updateThing, createThing, deleteThing), so every ownership, protected-kind, folder, and validation rule applies identically — bulk is a loop, never a second code path. move rewrites each thing’s folderId (folderId null or omitted = the /things root; the destination must be one of YOUR folder things). copy mints brand-new things through the real create path (fresh shareId, storage accounting, acl preserved) — comment/reaction/save/share things can’t be copied; copying a FOLDER copies its whole subtree (bounded at 500 things), skipping uncopyable kinds with per-item copied/skipped counts. delete cascades like the single delete (attached comments/reactions/saves go with each thing; deleting a folder re-parents its contents to the folder’s parent instead of deleting them). share applies an acl (or legacy visibility circle) to each thing; with recursive true, folders also apply it to everything inside (same 500-thing bound) — inherit-locked things are counted as skipped, never silently changed. Results are per-item: one bad id never fails the batch.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST op (move, copy, delete, or share), ids (1–100 shareIds you own), and folderId for move/copy destinations.',
      'share additionally takes acl (or legacy visibility) and optional recursive: true to flow a folder’s audience to everything inside.',
      'Read the per-item results list — each entry carries ok plus error (failures), newId (copies), and copied/applied/skipped counts for recursive folder ops.',
      'succeeded and failed counts summarise the batch.',
      'Handle 401 unauthenticated, 400 malformed batches, and 404 for an unknown destination folder.'
    ],
    requestExamples: [
      {
        name: 'Move things into a folder',
        description: 'File two things inside an owned folder thing.',
        method: 'POST',
        body: { op: 'move', ids: ['thing_1', 'thing_2'], folderId: 'folder_abc' }
      },
      {
        name: 'Copy a folder (recursive)',
        description: 'Duplicate a folder and everything inside it at the root.',
        method: 'POST',
        body: { op: 'copy', ids: ['folder_abc'] }
      },
      {
        name: 'Share a folder and its contents',
        description: 'Make a folder and everything inside it friends-visible.',
        method: 'POST',
        body: { op: 'share', ids: ['folder_abc'], acl: ['-tt:all', 'tt:userFriends', 'tt:user'], recursive: true }
      },
      {
        name: 'Bulk delete',
        description: 'Delete a selection of owned things.',
        method: 'POST',
        body: { op: 'delete', ids: ['thing_1', 'thing_2'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Batch processed (per-item results).',
        body: {
          ok: true,
          op: 'move',
          results: [
            { id: 'thing_1', ok: true },
            { id: 'thing_2', ok: false, error: 'Thing not found' }
          ],
          succeeded: 1,
          failed: 1
        }
      },
      {
        status: 200,
        description: 'Recursive folder copy (copied/skipped count the subtree).',
        body: {
          ok: true,
          op: 'copy',
          results: [{ id: 'folder_abc', ok: true, newId: 'thing_xyz', copied: 12, skipped: 1 }],
          succeeded: 1,
          failed: 0
        }
      }
    ],
    notes: [
      'Throttled on the things.write rate limit (things.write.service for service accounts) — one token per batch.',
      'Folders organise /things: create one via POST /api/v1/things with thingtime ["folder"] and crystal { name, icon?, description? }; move a single thing with PATCH /api/v1/things { id, folderId }.'
    ]
  }),
  endpoint({
    id: 'things-feed',
    group: 'things',
    title: 'Feed page',
    endpoint: '/api/v1/things/feed',
    summary: 'Returns public and viewer-visible feed posts with optional algorithm ranking.',
    detail:
      'The feed reads recent posts whose acl admits the viewer (tt:all for logged-out callers, plus your own things when authenticated — acl exclusions like -tt:user/<you> are honoured), applies filters, then optionally ranks them with the selected or active feed algorithm.',
    auth: {
      mode: 'optional',
      description: 'Anonymous callers see public posts; authenticated callers may also see their own visible circles.'
    },
    methods: ['GET'],
    steps: [
      'Send optional types, circles, from, to, algorithm, cursor, and limit query parameters.',
      'Use algorithm=latest to force chronological ordering.',
      'Use nextCursor for infinite scrolling.',
      'Read ranked to know whether algorithm scoring affected the page.'
    ],
    requestExamples: [
      {
        name: 'Read feed',
        description: 'Fetch a public feed page.',
        method: 'GET',
        query: { types: 'marketplace', circles: 'public', limit: 5 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Feed page returned.',
        body: { ok: true, posts: [], nextCursor: null, ranked: false }
      }
    ]
  }),
  endpoint({
    id: 'things-react',
    group: 'things',
    title: 'React to post',
    endpoint: '/api/v1/things/react',
    summary: 'Toggles one of the current user reactions on a visible post (multi-react).',
    detail:
      'emoji may be a single emoji or a multi-emoji group typed/pasted as one token (e.g. "🤣🤣🙌💀💦"). Toggling a token you already have removes it, a new one is added — you can hold several at once. Adding a token also records it in your recent reactions; posting null is a no-op. Reactions are standalone things (thingtime ["reaction"], crystal.emoji = the token) pointing at their target via targetId — this route is toggle sugar over the unified thing path. Reaction counts are returned for immediate card updates.',
    auth: {
      mode: 'session-or-bearer',
      description:
        "Requires an auth cookie or Authorization: Bearer token. App-scoped tokens react only to things inside their own appId namespace; counts come back namespace-fenced and the user's personal recent-reactions list is never touched."
    },
    methods: ['POST'],
    steps: [
      'POST id and emoji (a single emoji or a multi-emoji token), or emoji null for a no-op.',
      'The post must be visible to the current user.',
      'Use reactionCounts and viewerReactions to update UI state; recentReactions (present when a token was added) refreshes the picker.',
      'Handle 401 unauthenticated and 404 for missing or not-visible posts.'
    ],
    requestExamples: [
      {
        name: 'Toggle reaction',
        description: 'Add or remove one reaction token on a post.',
        method: 'POST',
        body: { id: 'post_123', emoji: '🤣🤣🙌💀💦' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Reaction toggled.',
        body: {
          ok: true,
          reactionCounts: { '👍': 3, '🤣🤣🙌💀💦': 1 },
          viewerReactions: ['👍', '🤣🤣🙌💀💦'],
          recentReactions: ['🤣🤣🙌💀💦', '👍']
        }
      }
    ]
  }),
  endpoint({
    id: 'things-save',
    group: 'things',
    title: 'Save to library',
    endpoint: '/api/v1/things/save',
    summary: 'Toggles a private library save of a visible thing ("add to my library").',
    detail:
      'Saves are relational child things (thingtime ["save"], targetId = the saved thing, acl ' +
      '["tt:user"]) — always private to the saver, never inheriting the target audience, so a ' +
      'library is personal by construction. Toggling an existing save removes it. List saved ' +
      'schemas via /api/v1/schemas/browse?library=1, or raw saves via GET /api/v1/things?thingtime=save.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the id of the thing to save (or unsave).',
      'The thing must be visible to the current user.',
      'Use the returned saved boolean to flip the UI state optimistically.',
      'Handle 401 unauthenticated and 404 for missing or not-visible things.'
    ],
    requestExamples: [
      {
        name: 'Toggle save',
        description: 'Add or remove a thing from the caller library.',
        method: 'POST',
        body: { id: 'schema_table_001' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Save toggled.',
        body: { ok: true, saved: true }
      }
    ]
  }),
  endpoint({
    id: 'things-reactions-recent',
    group: 'things',
    title: 'Recent reactions',
    endpoint: '/api/v1/things/reactions-recent',
    summary: 'Returns the caller recently-used emoji tokens (most-recent-first).',
    detail:
      'The custom-emoji picker loads this lazily when it opens and pages through it 20 at a time. Tokens are single emoji or multi-emoji groups. Anonymous callers get an empty list.',
    auth: {
      mode: 'optional',
      description: 'Reads the auth cookie or Bearer token when present; anonymous callers receive an empty list.'
    },
    methods: ['GET'],
    steps: [
      'Send a GET request with credentials or a bearer token.',
      'Render recentReactions in the picker, 20 at a time with a "show more" pager.',
      'Seed from a local snapshot first for an instant render, then reconcile with this response.'
    ],
    requestExamples: [
      {
        name: 'Load recent reactions',
        description: 'Fetch the caller recently-used emoji.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Recently-used tokens, newest first.',
        body: { ok: true, recentReactions: ['🤣🤣🙌💀💦', '👍', '🔥', '💀'] }
      }
    ]
  }),
  endpoint({
    id: 'things-share',
    group: 'things',
    title: 'Share post',
    endpoint: '/api/v1/things/share',
    summary: 'Creates a share post that points back to a visible root post.',
    detail: 'Shares copy the root post reference rather than chaining share-of-share references, so delete and count behavior stays deterministic.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST the post id plus optional text and visibility.',
      'The source post must be public or owned/visible to the current user.',
      'Use the returned share post to update feed state.',
      'Handle 401 unauthenticated and 404 for missing or not-visible posts.'
    ],
    requestExamples: [
      {
        name: 'Share post',
        description: 'Create a repost with optional commentary.',
        method: 'POST',
        body: { id: 'post_123', text: 'Worth saving', visibility: 'public' }
      },
      {
        name: 'Share to your friends only',
        description: 'Shares take acls too.',
        method: 'POST',
        body: { id: 'post_123', text: 'Keeping this in the circle', acl: ['-tt:all', 'tt:userFriends', 'tt:user'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Share created — a thing carrying both the post and share schemas.',
        body: { ok: true, post: { id: 'share_123', thingtime: ['post', 'share'], isShare: true } }
      }
    ]
  }),
  endpoint({
    id: 'things-update',
    // 1.19.0: preserve Data text without a product string-length ceiling.
    // Builder SDK: action updates accept scoped lookup steps and literal Vault entry ids.
    // Stored component and page-block arguments use the same media-addition guard as render edits.
    // 1.31.0: optional post-scoped mediaDefaults and mediaStyles in mediaLayout.
    // 1.33.0: component block props and ttEach before/after, as api.things 1.73.0.
    // 1.34.0: child templates, expressions, tt-effect and style additions, as api.things 1.74.0.
    featureVersion: '1.34.0',
    contractVersion: '1.34.0',

    group: 'things',
    title: 'Update thing',
    endpoint: '/api/v1/things/update',
    summary: 'Updates one of the current user things — crystal payload, acl audience, or tags. OAuth app tokens may use explicitly approved account Things permissions; legacy picker and app-storage grants retain their prior boundaries. Optional gallery and per-attachment styling is saved in mediaLayout.',
    notes: [BUILDER_FAST_PAGES_NOTE, 'Version 1.34.0 accepts the same child templates, expressions, tt-effect and tt-style additions as api.things 1.74.0.', BUILDER_PARITY_NOTE, 'Version 1.33.0 accepts the same component-block props and ttEach before/after nodes as api.things 1.73.0.', BUILDER_LISTS_NOTE, 'Version 1.30.1 accepts empty or cleared text/HTML blocks and preserves complete text without truncation. Optional null values retain their existing empty/default semantics; access checks and render sanitization remain enforced.', 'Version 1.30 accepts the same editable tt-pdf / tt-pdf-page element blocks under ordinary CAS, media dependency and ACL validation.', 'Version 1.29.0 validates and preserves saved Component/Webpage source retainOnInputChange for existing non-ID input names.', 'Version 1.28.0 validates and preserves v5 folder-backup uploadPolicy without implying CPU, scan or download support.', 'Version 1.21.0 validates and preserves optional v4 Photos upload pacing, hourly budget and notification cadence on private File Sync configurations.', 'Version 1.20.0 removes the application JSON body-size ceiling for authenticated shared-content writes after authorization and rate admission.', "Version1.19 accepts the same new authored intrinsic boundaries and expanded typed input descriptors through normal CAS/ACL validation. Rich-text latest-save capture and menu actions use existing authorized Action execution.", 'Saved tt-mapbox element children form an editable marker template, including ordinary saved Component references resolved through the canonical ACL-checked composition. Each marker receives point and item data scopes. data-tt-reveal on an authored element reveals its own container when the bound value changes.'],

    detail:
      'Sugar over PATCH /api/v1/things: crystal patches merge over the existing crystal and are re-validated against the thing schemas in its thingtime array; acl (or a legacy visibility name) retargets the audience. Updating a pre-unification post upgrades it to the v2 doc shape in place. Attached things (comments, reactions) keep their inherited audience.',
    auth: {
      mode: 'session-or-bearer',
      description:
        'Requires an auth cookie or Authorization: Bearer token. App-scoped tokens update only inside their own appId namespace: the acl clamp applies like every app write and size deltas are charged against the byte budget.'
    },
    methods: ['POST'],
    steps: [
      'POST the thing id plus any of crystal, extended, visibility, and tags.',
      'Crystal fields you omit keep their current values; included fields are validated by the thing schemas.',
      'extended replaces as a whole value when provided (null clears it) — it is never deep-merged.',
      'The current user must own the thing.',
      'Handle 401 unauthenticated, 404 missing or unowned things, and 400 invalid patches.'
    ],
    requestExamples: [
      {
        name: 'Edit post text',
        description: 'Patch the crystal text of an owned post.',
        method: 'POST',
        body: { id: 'post_123', crystal: { text: 'Today I learned (edited)...' } }
      },
      {
        name: 'Retarget the audience',
        description: 'Swap the acl to friends-only without touching the crystal.',
        method: 'POST',
        body: { id: 'post_123', acl: ['-tt:all', 'tt:userFriends', 'tt:user'] }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Thing updated.',
        body: {
          ok: true,
          thing: { id: 'post_123', thingtime: ['post'], crystal: { text: 'Today I learned (edited)...' } },
          post: { id: 'post_123', text: 'Today I learned (edited)...' }
        }
      }
    ]
  }),
  endpoint({
    id: 'things-user',
    group: 'things',
    title: 'User posts',
    endpoint: '/api/v1/things/user',
    summary: 'Returns posts for a public profile, filtered by viewer visibility.',
    detail: 'Profile pages use this route to page through a user posts. Owners can see their full circle set; other viewers only see public content.',
    auth: {
      mode: 'optional',
      description: 'Anonymous callers can read public posts; authenticated callers may see their own broader visibility.'
    },
    methods: ['GET'],
    steps: [
      'Send username, optional cursor, and optional limit query parameters.',
      'Use nextCursor to fetch more posts.',
      'Read postCount for profile summary display.',
      'Handle 400 missing username and 404 unknown user.'
    ],
    requestExamples: [
      {
        name: 'Read user posts',
        description: 'Fetch public posts for a profile.',
        method: 'GET',
        query: { username: 'rick.deckard', limit: 10 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'User posts returned.',
        body: { ok: true, posts: [], nextCursor: null, postCount: 0 }
      }
    ]
  }),
  endpoint({
    id: 'tokens',
    group: 'tokens',
    title: 'Personal access tokens',
    endpoint: '/api/v1/tokens',
    summary: 'Mint and list scoped API tokens — hand one to an AI or script so it can work your things.',
    detail:
      'Personal access tokens (minted in Settings → Token minter, or here) are scoped, revocable Bearer credentials for the things API — made to hand to an AI agent or script so it can push new things, update things, and scan your things without your password. GET lists your tokens plus the scope catalog; POST mints one: { name?, scopes: string[], expiresInMs?: number|null, maxUses?: number|null, onlyCreatedThings?: boolean }. Scopes are dot paths with ancestor coverage — "things" covers every "things.*" leaf (read, create, update, delete, comment, react, save, share); upserts (PUT /api/v1/things) need BOTH things.create and things.update. Lifetime is two independent dials: expiresInMs from 1 (one millisecond) to null (never expires), and maxUses from 1 to null (unlimited) — each successfully authenticated request consumes one use; a missing-scope 403 consumes nothing. onlyCreatedThings: true sandboxes the token to its granted things — every thing it creates carries its tt:token/<token id> entry in the thing’s tokenAcl grant list, and its updates, deletes, comments, reactions, saves and shares only work on things whose tokenAcl carries its entry (403 anywhere else; reads still follow things.read). Grants layer: put several tokens’ entries on one thing (tokenAcl on create, or replace it whole via PATCH/PUT /api/v1/things) and those sandboxed tokens overlap on it. The token string is returned ONCE and never shown again (only the revocable session record is kept). Tokens work ONLY on the things routes plus /api/v1/tokens/self — they cannot manage tokens, change auth settings, or reach any other surface.',
    auth: {
      mode: 'session',
      description: 'Full session (cookie or service-account Bearer) required — a personal access token can never mint or list tokens.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET to list your tokens (newest first) and the scope catalog for pickers.',
      'POST { name, scopes, expiresInMs, maxUses } to mint — omit/null expiresInMs for never, omit/null maxUses for unlimited.',
      'Copy the returned token immediately; it is shown exactly once.',
      'Send it as Authorization: Bearer <token> against the things routes.',
      'Revoke anytime via POST /api/v1/tokens/revoke.'
    ],
    requestExamples: [
      { name: 'List tokens', description: 'Your minted tokens + the scope catalog.', method: 'GET' },
      {
        name: 'Mint for an AI agent',
        description: 'Full things access, expires in 7 days.',
        method: 'POST',
        body: { name: 'Claude research agent', scopes: ['things'], expiresInMs: 604800000, maxUses: null }
      },
      {
        name: 'Mint a single-use pusher',
        description: 'Can create exactly one thing, never expires.',
        method: 'POST',
        body: { name: 'One-shot webhook', scopes: ['things.create'], expiresInMs: null, maxUses: 1 }
      },
      {
        name: 'Mint a sandboxed agent',
        description: 'Full verbs, but only over things this token itself creates.',
        method: 'POST',
        body: { name: 'Sandboxed agent', scopes: ['things'], expiresInMs: 604800000, onlyCreatedThings: true }
      }
    ],
    responseExamples: [
      {
        status: 201,
        description: 'Token minted — the token string appears only in this response.',
        body: {
          ok: true,
          token: 'eyJhbGciOi…',
          tokenType: 'Bearer',
          tokenInfo: {
            id: 'jti-uuid',
            name: 'Claude research agent',
            scopes: ['things'],
            expiresAt: '2026-08-05T00:00:00.000Z',
            maxUses: null,
            usesRemaining: null,
            status: 'active'
          },
          example: "curl -H 'Authorization: Bearer eyJhbGciOi…' 'https://thingtime.com/api/v1/things'",
          docs: 'https://thingtime.com/api/docs'
        }
      },
      { status: 400, description: 'Unknown scope.', body: { ok: false, error: 'Unknown scope: things.telepathy' } }
    ],
    notes: [
      'Scope catalog: things, things.read, things.create, things.update, things.delete, things.comment, things.react, things.save, things.share.',
      'Expiry is enforced at millisecond precision server-side; the sessions TTL index reaps expired tokens, so they eventually disappear from the list.',
      'onlyCreatedThings sandbox: scopes say WHAT verbs, tokenAcl grants say ON WHICH things. A sandboxed token needs its tt:token/<id> entry on the thing — its own creations carry it automatically, the owner (or any credential that can update the thing) layers more tokens on by editing tokenAcl, and removing an entry revokes that token’s reach immediately. Re-sharing a token-created share of a foreign post still blocks (shares attach to the root).',
      'tokenAcl entries for revoked or unknown tokens are inert (the credential can’t authenticate), so grant lists never need cleanup to stay safe.',
      'At most 200 tokens per user — revoke old ones to make room.'
    ]
  }),
  endpoint({
    id: 'tokens-revoke',
    group: 'tokens',
    title: 'Revoke a token',
    endpoint: '/api/v1/tokens/revoke',
    summary: 'Kill one of your personal access tokens immediately.',
    detail:
      'POST { id } (the id from the tokens list / mint response) revokes the token server-side — the very next request with it fails, whatever its expiry or remaining uses. Owner-bound and idempotent. Revoked never-expiring tokens are kept visible for ~30 days, then reaped.',
    auth: { mode: 'session', description: 'Full session required — a personal access token cannot revoke tokens.' },
    methods: ['POST'],
    steps: ['List your tokens to find the id.', 'POST { id } to revoke.', 'The token stops resolving immediately (its session record is revoked).'],
    requestExamples: [{ name: 'Revoke', description: 'Revoke one token by id.', method: 'POST', body: { id: 'jti-uuid' } }],
    responseExamples: [
      {
        status: 200,
        description: 'Revoked (idempotent).',
        body: { ok: true, token: { id: 'jti-uuid', name: 'Claude research agent', status: 'revoked' } }
      },
      { status: 404, description: 'Not yours / unknown.', body: { ok: false, error: 'Token not found' } }
    ]
  }),
  endpoint({
    id: 'tokens-self',
    group: 'tokens',
    title: 'Token introspection',
    endpoint: '/api/v1/tokens/self',
    summary: 'Ask a token who it is and what it can do — without spending a use.',
    detail:
      'GET with the personal access token as Authorization: Bearer <token> returns the token record (name, scopes, expiresAt, maxUses, usesRemaining, status) plus a minimal owner identity { id, username, displayName }. Deliberately free: introspection never consumes a use, so a 1-use token can check its powers before spending its only call. If you are an AI that has just been handed a token — call this first, then fetch /api/docs for the full API reference.',
    auth: { mode: 'bearer', description: 'Personal access token as a Bearer header — full sessions and app tokens are rejected here.' },
    methods: ['GET'],
    steps: [
      'Send the token as Authorization: Bearer <token>.',
      'Read scopes + usesRemaining to know what you can afford to do.',
      'Fetch /api/docs for the full endpoint reference.'
    ],
    requestExamples: [{ name: 'Introspect', description: 'Who am I and what can I do?', method: 'GET' }],
    responseExamples: [
      {
        status: 200,
        description: 'The token’s own record.',
        body: {
          ok: true,
          token: { id: 'jti-uuid', name: 'One-shot webhook', scopes: ['things.create'], maxUses: 1, usesRemaining: 1, status: 'active' },
          user: { id: '64f000000000000000000002', username: 'ada-lovelace', displayName: 'Ada' }
        }
      },
      { status: 401, description: 'Not a live PAT.', body: { ok: false, error: 'Token is invalid, expired, or revoked' } }
    ]
  }),
  endpoint({
    id: 'users-profile',
    group: 'profile',
    title: 'User profile',
    endpoint: '/api/v1/users/profile',
    summary: 'Reads public profiles or updates the current user profile fields.',
    detail:
			'GET returns a stripped public projection that never includes email or verification fields. POST updates the caller display name, bio, avatar, or banner. Avatar/banner may use either one external http(s) URL or a ready private attachment created for the exact profile slot; managed media remains in the private bucket and is served through a stable same-origin content route.',
    auth: {
      mode: 'optional',
      description: 'GET is public. POST requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with username to read a public profile and post count.',
			'POST displayName or bio independently of profile media.',
			'Use avatarAttachmentId or bannerAttachmentId to bind a ready owner-matched profile upload. Use avatarUrl or bannerUrl for the quota-saving external-link alternative; sending a URL clears that slot’s managed attachment.',
			'Never send a non-null attachment id with a URL. Send both fields as null to clear a slot, or send only attachmentId:null to remove managed media while preserving its stored external fallback.',
			'External writes accept structurally valid credential-free http(s) URLs; legacy data:image values remain read-compatible.',
      'Handle 400 missing username or invalid profile fields, 401 anonymous updates, and 404 unknown users.'
    ],
    requestExamples: [
      {
        name: 'Read public profile',
        description: 'Fetch a public profile.',
        method: 'GET',
        query: { username: 'rick.deckard' }
      },
      {
        name: 'Update profile',
        description: 'Update the caller profile fields.',
        method: 'POST',
        body: { bio: 'Working on Thingtime.', avatarUrl: 'https://example.com/avatar.png' }
			},
			{
				name: 'Use a private uploaded banner',
				description: 'Bind a completed profile-banner upload to the current user.',
				method: 'POST',
				body: { bannerAttachmentId: 'att_3f9a7d2c5b1e8046a39f12dc7b5e90186d437be2a059c8f1467e3b9d1c4a502e' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Public profile returned.',
        body: { ok: true, profile: { username: 'rick.deckard', displayName: 'Rick Deckard' }, postCount: 0 }
      },
      {
        status: 401,
        description: 'Anonymous caller attempted a profile update.',
        body: { ok: false, error: 'Unauthorized' }
      }
    ]
  }),
  endpoint({
    id: 'users-search',
    group: 'profile',
    title: 'Search people',
    endpoint: '/api/v1/users/search',
    summary: 'Public people search — matches usernames and display names for the /search People rail.',
    detail:
      'Escaped-literal, case-insensitive matching on username and displayName only (never email — an ' +
      'address can’t be reversed to an account). Returns public profile projections: username, ' +
      'displayName, bio, avatar/banner URLs, createdAt. Users live in the users collection, not ' +
      'things, so /api/v1/things/search never sees them — this endpoint is how the search page ' +
      'surfaces people alongside things.',
    auth: {
      mode: 'optional',
      description: 'Works logged out; anonymous callers are rate-limited per hashed IP.'
    },
    methods: ['GET'],
    steps: [
      'GET ?q=<text>&limit= — empty q returns an empty list.',
      'Render results as profile links (/profile/<username>).',
      'Handle 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Find people',
        description: 'Match usernames and display names.',
        method: 'GET',
        query: { q: 'lopu', limit: 8 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Matching public profiles.',
        body: {
          ok: true,
          users: [{ id: '664f…', username: 'lopu', displayName: 'Lopu', bio: 'Making Thingtime 🦄', avatarUrl: null }]
        }
      }
    ]
  }),
  endpoint({
    id: 'users-follow',
    group: 'social',
    title: 'Read or change a follow',
    endpoint: '/api/v1/users/follow',
    summary: 'Read, follow, or unfollow another user — one-way, no approval needed.',
    detail:
      'GET with username or userId returns the public user, both follow directions, and follower/following ' +
      'counts. POST writes one home-pinned thingtime ["follow"] edge per follower/followed pair, deduped by ' +
      'its crystal.followKey unique index. Omitting `follow` toggles; passing it explicitly is idempotent. ' +
      'A new follow emits a new-follower notification to the followed user (respecting their ' +
      'notification prefs). Follow state also routes Messenger DMs out of the message-requests pile. ' +
      'Friendships are a separate, approval-based system — see /api/v1/users/friend.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with userId or username to read the relationship, public user, and counts.',
      'POST { userId } or { username } to toggle that follow.',
      'Optionally pass follow: true|false for an idempotent set instead of a toggle.',
      'Read following, followsYou, followerCount, and followingCount back and reconcile the optimistic UI.',
      'Handle 400 self-follow, 401 unauthenticated, 404 unknown user, 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Read a relationship',
        description: 'Check both follow directions and counts for one user.',
        method: 'GET',
        query: { username: 'ada-lovelace' }
      },
      {
        name: 'Toggle follow',
        description: 'Follow (or unfollow, if already following) by user id.',
        method: 'POST',
        body: { userId: '664f1c2a9d3e5b0012345678' }
      },
      {
        name: 'Explicit follow',
        description: 'Idempotent follow by username.',
        method: 'POST',
        body: { username: 'lopu', follow: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Relationship returned after a read or mutation.',
        body: {
          ok: true,
          user: { id: 'c0ffee12-cccc-4ccc-8ccc-000000000003', username: 'ada-lovelace' },
          following: true,
          followsYou: false,
          followerCount: 42,
          followingCount: 17
        }
      },
      {
        status: 400,
        description: 'Self-follow.',
        body: { ok: false, error: 'You already have your own undivided attention 💅' }
      }
    ],
    notes: ['POST changes draw from the users.follow rate-limit bucket (30 requests per minute).']
  }),
  endpoint({
    id: 'users-friend',
    group: 'social',
    title: 'Friend request actions',
    endpoint: '/api/v1/users/friend',
    summary: 'Drive the friendship state machine: request, cancel, accept, decline, unfriend.',
    detail:
      'Friendships need approval (unlike follows): one thing per user pair (thingtime ["friend"], ' +
      'crystal.friendKey = sorted pair, unique index), status pending until the recipient accepts. ' +
      'Requesting someone who already requested you accepts instead of duplicating. Requests emit ' +
      'friend-request notifications; accepts emit friend-accepted. Accepted friendships power the ' +
      'tt:userFriends acl circle — friends-only posts become visible to real friends.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST { userId | username, intent } — intent: request | cancel | accept | decline | unfriend.',
      'request → pending-outgoing (or friends, if they had already asked you).',
      'accept/decline act on a pending-incoming request; cancel retracts your own.',
      'Read { friendState } back: none | pending-outgoing | pending-incoming | friends.',
      'Handle 400 bad intent/self, 401 unauthenticated, 404 unknown user or no pending request, 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Send request',
        description: 'Ask another user to be friends.',
        method: 'POST',
        body: { username: 'lopu', intent: 'request' }
      },
      {
        name: 'Accept request',
        description: 'Accept a pending incoming request.',
        method: 'POST',
        body: { userId: '664f1c2a9d3e5b0012345678', intent: 'accept' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Request sent.',
        body: { ok: true, friendState: 'pending-outgoing' }
      },
      {
        status: 404,
        description: 'Nothing to accept.',
        body: { ok: false, error: 'No pending friend request from that user' }
      }
    ]
  }),
  endpoint({
    id: 'users-relationships',
    group: 'social',
    title: 'Relationship summary',
    endpoint: '/api/v1/users/relationships',
    summary: 'Public follower/following/friend counts for a profile, plus the viewer’s relationship state.',
    detail:
      'Counts are public (they render on every profile). When authenticated, `viewer` reports your ' +
      'relationship to that user: following, followedBy, and friendState (none | pending-outgoing | ' +
      'pending-incoming | friends). Asking about yourself adds incomingRequests — the pending ' +
      'friend-request badge count. Logged out, `viewer` is null.',
    auth: {
      mode: 'optional',
      description: 'Works logged out (counts only); anonymous callers are rate-limited per hashed IP.'
    },
    methods: ['GET'],
    steps: [
      'GET ?username=<name> (or ?userId=).',
      'Render counts on the profile header; drive the Follow / Add friend buttons from `viewer`.',
      'Handle 404 unknown user and 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Profile summary',
        description: 'Counts + viewer state for a profile page.',
        method: 'GET',
        query: { username: 'lopu' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Counts and the viewer’s state.',
        body: {
          ok: true,
          userId: '664f…',
          counts: { followers: 12, following: 34, friends: 5 },
          viewer: { following: true, followedBy: false, friendState: 'friends' }
        }
      }
    ]
  }),
  endpoint({
    id: 'users-connections',
    group: 'social',
    title: 'Connection lists',
    endpoint: '/api/v1/users/connections',
    summary: 'Paged public lists of a user’s followers, following, or friends (and your own pending requests).',
    detail:
      'type=followers|following|friends return public profile projections for anyone (matching the ' +
      'public counts). type=requests lists the PENDING incoming friend requests — only for your own ' +
      'account (403 otherwise). Cursor pagination: pass back `nextBefore` as `before` until it is null.',
    auth: {
      mode: 'optional',
      description: 'Public lists work logged out; type=requests requires auth and your own userId/username.'
    },
    methods: ['GET'],
    steps: [
      'GET ?username=<name>&type=followers|following|friends&limit=&before=.',
      'Render as profile rows; page with before=<nextBefore>.',
      'type=requests (your own account) powers the accept/decline inbox.',
      'Handle 400 bad type, 403 requests-for-someone-else, 404 unknown user, 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Followers list',
        description: 'First page of a user’s followers.',
        method: 'GET',
        query: { username: 'lopu', type: 'followers', limit: 20 }
      },
      {
        name: 'Pending requests',
        description: 'Your own incoming friend requests.',
        method: 'GET',
        query: { username: 'me-myself', type: 'requests' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'One page of public profiles.',
        body: {
          ok: true,
          users: [{ id: '664f…', username: 'rick', displayName: 'Rick Deckard', avatarUrl: null }],
          nextBefore: null
        }
      }
    ]
  }),
  endpoint({
    id: 'notifications-list',
    group: 'notifications',
    title: 'List notifications',
    endpoint: '/api/v1/notifications',
    summary: 'Your notifications, newest first, filtered by your notification prefs — plus the unread count.',
    detail:
      'Notifications are server-minted things (new followers, friend requests/accepts, comments, ' +
      'replies, reactions, shares, and capped posts-from-followed/friends fan-out). The list is ' +
      'ALWAYS filtered by your current notification settings, so disabling a type hides even ' +
      'already-written notifications of that type. unreadCount backs the bell badge. Cursor ' +
      'pagination via before=<nextBefore>.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET'],
    steps: [
      'GET ?limit=&before= — newest first.',
      'Show unreadCount on the bell; refetch on window focus.',
      'Click-through: postId → /post/<id>, otherwise actor → /profile/<username>.',
      'Handle 401 unauthenticated and 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Bell dropdown',
        description: 'First page for the notifications popover.',
        method: 'GET',
        query: { limit: 20 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Notifications + unread count.',
        body: {
          ok: true,
          notifications: [
            {
              id: 'a1b2…',
              type: 'new-follower',
              actorId: '664f…',
              actorUsername: 'rick',
              actorName: 'Rick Deckard',
              actorAvatarUrl: null,
              targetId: '664f…',
              postId: null,
              preview: null,
              readAt: null,
              createdAt: '2026-08-01T12:00:00.000Z'
            }
          ],
          unreadCount: 1,
          nextBefore: null
        }
      }
    ]
  }),
  endpoint({
    id: 'notifications-read',
    group: 'notifications',
    title: 'Mark notifications read',
    endpoint: '/api/v1/notifications/read',
    summary: 'Mark some ({ ids }) or all ({ all: true }) of your notifications as read.',
    detail:
      'Flips root readAt on your unread notification things; the unread badge recomputes from it. ' +
      'Already-read ids are skipped (updated counts only fresh flips).',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['POST'],
    steps: [
      'POST { all: true } when opening the bell, or { ids: [...] } for targeted marks.',
      'Optimistically zero the badge; reconcile with the response.',
      'Handle 400 (neither ids nor all), 401 unauthenticated, 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Mark all read',
        description: 'Zero the bell badge.',
        method: 'POST',
        body: { all: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Marked.',
        body: { ok: true, updated: 3 }
      }
    ]
  }),
  endpoint({
    id: 'notifications-settings',
    group: 'notifications',
    title: 'Notification settings',
    endpoint: '/api/v1/notifications/settings',
    summary: 'Read or merge-patch your notification switches — per type, per channel (push + email), plus channel masters.',
    detail:
      'Two channels: push (the bell/in-app channel) and email (SES-backed notification emails), each ' +
      'with a master switch and per-type switches. Types: friend-request, friend-accepted, ' +
      'new-follower, post-from-followed, post-from-friend, comment, reply, reaction, share, groups ' +
      '(reserved), plus the email-only weekly-summary digest. Defaults ON, except email for the two ' +
      'high-volume post types (post-from-followed / post-from-friend), which are opt-in. GET always ' +
      'returns the full matrix. POST merges only the keys you send — the new channel shape ' +
      '{ prefs: { push?, email?, masters? } } or the original flat { prefs: { <type>: boolean } } ' +
      '(which patches the push channel); unknown keys 400. A disabled push type is hidden from your ' +
      'list and unread count immediately; a disabled email type stops future emails. Emails only go ' +
      'to verified addresses and are capped per recipient per hour; every one carries a manage link ' +
      'and a one-click unsubscribe link.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Requires an auth cookie or Authorization: Bearer token.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET returns { prefs: { push, email, masters } } with every switch as a boolean.',
      'POST { prefs: { email: { <type>: boolean } } } (or push / masters) merges just those switches.',
      'The flat legacy body { prefs: { <type>: boolean } } still works and patches push.',
      'Flip switches optimistically; revert on failure.',
      'Handle 400 unknown key / non-boolean, 401 unauthenticated, 429 rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Disable follower emails',
        description: 'Stop new-follower emails only — the bell keeps working.',
        method: 'POST',
        body: { prefs: { email: { 'new-follower': false } } }
      },
      {
        name: 'Mute all emails',
        description: 'Flip the email master off without touching per-type switches.',
        method: 'POST',
        body: { prefs: { masters: { email: false } } }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'The full merged switch matrix.',
        body: {
          ok: true,
          prefs: {
            push: {
              'friend-request': true,
              'friend-accepted': true,
              'new-follower': true,
              'post-from-followed': true,
              'post-from-friend': true,
              comment: true,
              reply: true,
              reaction: true,
              share: true,
              groups: true
            },
            email: {
              'friend-request': true,
              'friend-accepted': true,
              'new-follower': false,
              'post-from-followed': false,
              'post-from-friend': false,
              comment: true,
              reply: true,
              reaction: true,
              share: true,
              groups: true,
              'weekly-summary': true
            },
            masters: { push: true, email: true }
          }
        }
      }
    ]
  }),
  endpoint({
    id: 'notifications-email-unsubscribe',
    group: 'notifications',
    title: 'Email one-click unsubscribe',
    endpoint: '/api/v1/notifications/email/unsubscribe',
    summary: 'The one-click link in notification email footers — flips the email master switch off.',
    detail:
      'GET with ?uid=<userId>&token=<hmac> (both come pre-built in every notification email footer; ' +
      'the token is an HMAC over the user id, so a link can only ever mute its own recipient). No ' +
      'session needed — email clients don’t carry cookies. Responds with a small HTML confirmation ' +
      'page, is idempotent, and the switch can be flipped back on any time in Settings → ' +
      'Notifications. Invalid or missing tokens get a 400 page; requests are IP rate-limited.',
    auth: {
      mode: 'none',
      description: 'Authenticated by the HMAC token in the link, not by session.'
    },
    methods: ['GET'],
    steps: [
      'Click the “Unsubscribe from all” link in any notification email.',
      'The email master switch flips off; per-type switches are untouched.',
      'Re-enable any time from Settings → Notifications.'
    ],
    requestExamples: [
      {
        name: 'One-click unsubscribe',
        description: 'As clicked from an email footer.',
        method: 'GET',
        query: { uid: '664f…', token: '3f2a…' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'HTML confirmation page (text/html, not JSON).',
        body: { note: 'Returns an HTML page: “You’re unsubscribed 💌”.' }
      }
    ]
  }),
  endpoint({
    id: 'notifications-email-weekly-summary',
    group: 'notifications',
    title: 'Weekly summary digest run',
    endpoint: '/api/v1/notifications/email/weekly-summary',
    summary: 'Kick off the weekly email digest — cron (CRON_SECRET bearer) or admin only.',
    detail:
      'Sends every opted-in, email-verified user a recap of the last seven days around their things ' +
      '(new followers, friend requests, comments, replies, reactions, shares, post views, posts). ' +
      'Users with zero activity are skipped, and a six-day per-recipient lookback makes the run ' +
      'idempotent — a retried cron or a manual admin run never double-sends. The Vercel cron ' +
      '(remix/vercel.json) calls GET with Authorization: Bearer <CRON_SECRET>; signed-in admins can ' +
      'also run it, and POST { dryRun: true } (or GET ?dryRun=1) previews counts without sending.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Admin session, or the CRON_SECRET bearer token Vercel cron attaches.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Configure CRON_SECRET in Vercel so the scheduled cron authenticates.',
      'GET ?dryRun=1 as an admin to preview who would get a digest.',
      'POST {} (admin) to run manually; the lookback prevents double-sends.',
      'Handle 401 unauthenticated / 403 non-admin.'
    ],
    requestExamples: [
      {
        name: 'Dry run',
        description: 'Preview counts without sending anything.',
        method: 'POST',
        body: { dryRun: true }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Run summary.',
        body: {
          ok: true,
          considered: 42,
          eligible: 17,
          sent: 9,
          skipped: { alreadySent: 5, noActivity: 3, failed: 0 },
          truncated: false,
          dryRun: false
        }
      }
    ]
  }),
  endpoint({
    id: 'things-views',
    group: 'things',
    title: 'Record post views',
    endpoint: '/api/v1/things/views',
    summary: 'Batched post view/impression telemetry — unique-viewer deduped, anti-bot filtered, beacon-safe.',
    detail:
      'The client reports posts that were ≥50% visible for ≥1s: { events: [{ id, dwellMs, ratio, pos }] } ' +
      '(dwellMs = on-screen time, ratio = max visible fraction, pos = viewport position 0..1). One doc ' +
      'per (post, viewer identity) keeps the public viewCount = UNIQUE viewers — replay only bumps ' +
      'impressions, which the rate limit bounds. Anonymous viewers dedup on a salted hash of IP+UA ' +
      '(no raw IP stored); UA-less requests are dropped. Owner self-views never count. Views are only ' +
      'accepted for posts the caller could read. Stats surface publicly on every post payload as ' +
      'viewCount + viewStats { impressions, avgDwellMs }.',
    auth: {
      mode: 'optional',
      description: 'Works logged out (anonymous identities dedup per salted IP+UA hash).'
    },
    methods: ['POST'],
    steps: [
      'Batch events client-side (the app flushes every ~10s and on page hide via sendBeacon).',
      'POST { events: [{ id, dwellMs?, ratio?, pos? }] } — up to 50 per call.',
      'The response { counted } is informational; failures are safe to ignore.',
      'Handle 429 rate-limited by dropping the batch (never retry-loop telemetry).'
    ],
    requestExamples: [
      {
        name: 'Flush view batch',
        description: 'Two posts seen this scroll session.',
        method: 'POST',
        body: {
          events: [
            { id: 'a1b2c3…', dwellMs: 4200, ratio: 1, pos: 0.31 },
            { id: 'd4e5f6…', dwellMs: 900, ratio: 0.8, pos: 0.66 }
          ]
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Batch accepted (counted = events that passed validation).',
        body: { ok: true, counted: 2 }
      }
    ]
  }),
  endpoint({
    id: 'vercel-deployments',
    group: 'vercel',
    title: 'Vercel deployments',
    endpoint: '/api/v1/vercel/deployments',
    summary: 'Returns deployment overview data for environment pickers and dashboards.',
    detail: 'This route is visible only when deployment status is enabled. It normalizes branch and per-branch history limits, returns one latest deployment per branch for compatibility plus bounded deploymentGroups history, and hides itself with 404 otherwise.',
    auth: {
      mode: 'none',
      description: 'Public status endpoint when enabled by server-side deployment configuration.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Call with an optional limit, branchLimit, or branches query parameter.',
      'Set history, historyLimit, or deploymentsPerBranch to include up to 20 recent deployments in each deploymentGroups entry.',
      'Use deployments for a latest-per-branch selector or deploymentGroups for a nested branch and deployment-history selector.',
      'Handle 404 as intentionally hidden when deployment status is disabled.',
      'Avoid exposing Vercel API tokens; this route returns sanitized overview data only.'
    ],
    requestExamples: [
      {
        name: 'List deployments',
        description: 'Read up to five branch deployments.',
        method: 'GET',
        query: { history: 10, limit: 5 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Deployment overview.',
        body: { ok: true, project: 'thingtime', deployments: [] }
      },
      {
        status: 404,
        description: 'Status is hidden in this runtime.',
        body: 'Not found'
      }
    ]
  }),
  endpoint({
    id: 'vercel-status',
    group: 'vercel',
    title: 'Vercel status',
    endpoint: '/api/v1/vercel/status',
    summary: 'Returns status for the current Vercel deployment.',
    detail: 'Use this route for footer/status UI when the deployment status feature is enabled.',
    auth: {
      mode: 'none',
      description: 'Public status endpoint when enabled by server-side deployment configuration.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'Call GET for normal status checks or POST for API tester parity.',
      'Read configured, state, label, and error fields.',
      'Handle 404 as intentionally hidden when status is disabled.',
      'Use /api/v1/vercel/status-data when a resource-only GET endpoint is required.'
    ],
    requestExamples: [
      {
        name: 'Read Vercel status',
        description: 'Check deployment status.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Deployment status.',
        body: { configured: true, state: 'READY', label: 'Vercel: ready' }
      }
    ]
  }),
  endpoint({
    id: 'vercel-status-data',
    group: 'vercel',
    title: 'Vercel status data',
    endpoint: '/api/v1/vercel/status-data',
    summary: 'Resource-only GET version of Vercel deployment status.',
    detail: 'Use this endpoint when fetch callers need JSON and should not hit route components or tester parity actions.',
    auth: {
      mode: 'none',
      description: 'Public status endpoint when enabled by server-side deployment configuration.'
    },
    methods: ['GET'],
    steps: [
      'Call GET from status widgets or remote health checks.',
      'Read the same deployment status shape as /api/v1/vercel/status.',
      'Handle 404 as intentionally hidden when status is disabled.',
      'Do not expect dashboard secrets or raw Vercel API responses.'
    ],
    requestExamples: [
      {
        name: 'Read Vercel JSON status',
        description: 'Fetch deployment status data only.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Deployment status.',
        body: { configured: true, state: 'READY', label: 'Vercel: ready' }
      }
    ]
  }),
  endpoint({
    id: 'waitlist',
    group: 'waitlist',
    title: 'Waitlist',
    endpoint: '/api/v1/waitlist',
    summary: 'Adds an email address to the launch waitlist.',
    detail:
      'Use this endpoint from the landing page or external launch signup surfaces. The route validates email and is idempotent/rate-limit aware.',
    auth: {
      mode: 'none',
      description: 'Public signup endpoint.'
    },
    methods: ['POST'],
    steps: [
      'POST a valid email address.',
      'Show success when ok is true.',
      'Handle 400 for invalid email and 413 for bodies over 2 KiB.',
      'Handle 429 as a temporary rate-limit response.'
    ],
    requestExamples: [
      {
        name: 'Join waitlist',
        description: 'Add an email to the launch waitlist.',
        method: 'POST',
        body: { email: 'hello@example.com' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Email accepted.',
        body: { ok: true }
      },
      {
        status: 400,
        description: 'Email validation failed.',
        body: { ok: false, error: 'A valid email is required' }
      }
    ]
  }),
  endpoint({
    id: 'schemas',
    group: 'schemas',
    title: 'Thingtime Schemas',
    endpoint: '/api/v1/schemas',
    summary: 'Returns every Thingtime Schema — the root thing schema, crystal sub-schemas, and collection schemas.',
    detail:
      'The registry the API validates against, as data: field lists, versions, examples, and the schema version each collection currently writes. Browse the same registry visually at /docs/schemas; published community schemas live at /schemas.',
    auth: {
      mode: 'none',
      description: 'Public — schemas describe shapes, never data.'
    },
    methods: ['GET'],
    steps: [
      'GET with no parameters for every schema plus collectionVersions.',
      'GET ?id=post (or comment, reaction, share, thing, ...) for one schema.',
      'Crystal schemas are the ids a thing may carry in its thingtime array.',
      'Handle 404 for unknown schema ids.'
    ],
    requestExamples: [
      {
        name: 'List schemas',
        description: 'Read the full schema registry.',
        method: 'GET'
      },
      {
        name: 'Read one schema',
        description: 'Read the post crystal schema.',
        method: 'GET',
        query: { id: 'post' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Registry returned.',
        body: { ok: true, schemas: [{ id: 'thing', kind: 'root', version: 2 }], collectionVersions: { things: 2 } }
      }
    ]
  }),
  endpoint({
    id: 'schemas-browse',
    group: 'schemas',
    title: 'Browse published schemas',
    endpoint: '/api/v1/schemas/browse',
    summary: 'Paginated browsing of user-published schema things — newest, oldest, popular, or text-searched.',
    detail:
      'The UGC side of /schemas: schema things (thingtime ["schema"]) with cursor pagination. ' +
      'sort=popular ranks by reaction count over a bounded window; q rides the same hardened ' +
      'text search as /api/v1/things/search; library=1 returns only the caller saved schemas ' +
      '(save recency order); mine=1 returns only the caller own schemas. Every entry carries ' +
      'reactionCounts, viewerReactions, saved, and usageCount (public data things whose crystal ' +
      'schema field names it). Built-in registry schemas are not included — clients merge them ' +
      'from GET /api/v1/schemas.',
    auth: {
      mode: 'optional',
      description: 'Anonymous callers see public schemas; library=1 and mine=1 require auth.'
    },
    methods: ['GET'],
    steps: [
      'GET with sort=newest|oldest|popular, optional q, limit (max 50).',
      'Page with the returned nextCursor until it is null (cursors are opaque).',
      'Pass library=1 for the caller saved schemas, mine=1 for their own.',
      'Handle 401 for library/mine without auth and 429 when rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Popular schemas',
        description: 'First page of the most-reacted schemas.',
        method: 'GET',
        query: { sort: 'popular', limit: 20 }
      },
      {
        name: 'Search schemas',
        description: 'Relevance-ranked text search.',
        method: 'GET',
        query: { q: 'table', limit: 20 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Schema page returned.',
        body: {
          ok: true,
          schemas: [
            {
              id: 'schema_table_001',
              thingtime: ['schema'],
              crystal: { name: 'Table', description: 'Tables of all kinds.', fields: [{ name: 'legs', type: 'number', min: 0, max: 12 }] },
              reactionCounts: { '🔥': 3 },
              viewerReactions: [],
              saved: false,
              usageCount: 12
            }
          ],
          nextCursor: null,
          total: 1,
          totalCapped: false
        }
      }
    ]
  }),
  endpoint({
    id: 'things-export',
    // 1.16.1: private backup coordinator Things remain inaccessible through generic exact, inherited and export reads.
    featureVersion: '1.18.0',
    contractVersion: '1.18.0',
    // 1.12.0: include shared emoji content referenced by authorized live history.
    // Standalone emoji exports remain owner-only; stored bytes keep current gates.
    // 1.11.1: preserve the canonical ISO crystal edit/deletion timestamps.
    // 1.11.0: first-party members export ordinary live chats as private archives.
    // 1.10.0: owner folder traversal includes complete private archive roots.
    // 1.9.0: first-party owners re-export complete private archive histories;
    // optional traversal never strips participants/messages/reactions. Required
    // media and custom emojis remain owner-authorized and cannot be omitted.
    // 1.7.1: excluded file bytes do not require storage access; read gates remain.
    // 1.7.0: owned themes/algorithms retain included folder placement.
    // 1.6.1: durable recordings pass owner-only live attachment reads without draft expiry.
    // 1.6.0: recordings preserve folderId when their parent is included.
    group: 'things',
    title: 'Plan a portable Thing export',
    notes: [
      'External HTTPS participant avatars are downloaded only after live-chat membership and profile resolution. Downloads pin public DNS to the socket, omit credentials, refuse redirects, and enforce ten seconds, 2 MiB compressed and 4 million decoded pixels per image. PNG/JPEG/GIF/WebP bytes enter plan-only inlineBase64 entries bound to exactly one historical participant; clients checksum them into ZIP files and never retain the source URL. HTTP, redirected, unsafe, oversized or unreadable avatars fail the complete export. Imported copies use ordinary private uploads and never refetch the original URL.',
      'Exported live messages include contiguous zero-based position values so fresh imported IDs cannot reorder equal-timestamp segments. When any archive message supplies position, all messages must provide distinct values spanning zero through messageCount minus one. Older archives without positions retain timestamp ordering.',
      'AI chat archives preserve historical assistant avatarPreset (lopu/chatgpt/claude) and bounded inert toolHistory receipts (name, ok, summary only). No target IDs, approvals, billing or connector metadata is portable. Live-device sources require completely synchronized history; incomplete or ambiguous segmented messages fail explicitly. External HTTPS profile avatars use the bounded image snapshot path described above.',
      'Live ordinary chat IDs require first-party user scope and current active/pending membership. History is read in one home-database snapshot, including former participants and all threads, then converted to private archive rows. Import replaces self with the importer and never sends messages or restores live memberships. Preparation shares the export’s 285-second time guard. Managed avatars and message media use canonical attachment reads; inaccessible or incomplete media fails the entire export. External HTTPS avatars use the bounded image snapshot path; unsupported URL forms fail explicitly. Custom-emoji dependencies referenced by this authorized live history are resolved in one bounded batch, including other participants’ emoji. Hidden, foreign or incomplete definitions fail; stored bytes retain current attachment gates. Source account, community and folder fields are excluded.',
      'Private chat-archive roots can be re-exported only by their first-party user owner. Every participant, message, reply and reaction is included regardless of optional traversal flags; independent history-row roots are rejected. All archive media and required custom emoji definitions must remain readable and included, or the entire export fails. Re-import creates fresh private ownership; archived identities never become live accounts or memberships.',
      'Standalone custom emojis export only for their owner; authorized live-history dependencies use the separate content-only path. Each portable custom-emoji Thing contains name and emojiFileId, requires image bytes, and excludes source community scope. Legacy inline images use a bounded plan-only inlineBase64 file field (512 KiB image maximum); clients decode that into checksummed ZIP bytes and omit inlineBase64 from the manifest. Stored images use the normal content endpoint.'
    ],
    // 1.5.0: owned standalone recordings require stored bytes. Their portable
    // attachment Thing contains only recordingFileId; plan-only sourceId on the
    // file identifies the authorized download and never enters the archive.
    endpoint: '/api/v1/things/export',
    summary: 'Read authorized content, folder descendants, app dependencies and file/link descriptors, including bounded annotations. Owned/public themes use dedicated readers. Feed algorithms use owner-only home-plane reads, including legacy profiles: exports contain name, emoji, exact weights, eventCount and lastTrainedAt, never shared status, lineage or active selection. Algorithm files contain private interest weights; public preview links do not authorize full export.',
    detail: 'Version 1.18 takes its request size and its Things, file and byte counts from the subscription tier (unlimited on every tier); the portable archive has no size limit and writes ZIP64 when it passes 4 GB or 65,535 entries. See docs/tier-feature-limits.md. ' +
      'Version 1.15.1 accepts the passive builder-thing provenance marker alongside an otherwise supported standalone content root for shared dependency, media, action, copy and export traversal. The marker alone, unknown/control kinds, target-attached roots and inaccessible audiences remain refused. Standalone files export through the protected attachment adapter. Their portable crystal includes recordingFileId and optional filePurpose=file, preserving the original immutable purpose and bytes. ' +
      'Read-only POST. Owned standalone recordings use an attachment Thing with only crystal.recordingFileId and exactly one required stored byte entry. Its plan-only sourceId identifies the authenticated content download; sourceId never enters portable files. includeFiles=false fails for recordings. Reuses live Thing and composition audience checks, canonicalizes executable aliases, and drains folder pagination. File metadata uses the same live moderation, audience and object-state gates as downloads. No ownership, ACL, tokens, object keys or signed URLs are exported. Clients download stored files through the normal content endpoint and compute checksums. Optional links contain validated external URLs, mediaKind and owner annotations; attachmentOrder preserves mixed gallery order. Linked bytes are never fetched. Flagged linked media, inaccessible dependencies, unsupported managed records and bounds violations fail explicitly rather than truncating.',
    auth: { mode: 'optional', description: 'Session or anonymous public/keyed content access. Folder enumeration requires ownership. App tokens and PATs are not supported.' },
    methods: ['POST'],
    steps: ['POST JSON { ids, key?, includeChildren?, includeDependencies?, includeFiles?, includeLinks? }. All inclusion flags default to true. Links may be included in JSON independently of stored files.', 'No fixed count or size: Things, file/link entries and file bytes per export are the subscription-tier settings transferThings, transferFiles and transferFileBytes, unlimited on every tier (a finite value refuses with 413). Preparing the plan stops after 285 seconds, inside the host\'s 300-second request. Composition traversal uses the same tier settings.', 'Response plan contains roots, content-only things, files, optional links and attachmentOrder. Files carry id, targetId, name, mime, bytes and optional sharedRoot. Links carry id, targetId, plain http(s) url, mediaKind and optional title, description and filenamePreview. Keep the presented key only in memory for authorized downloads, never in the portable archive.'],
    requestExamples: [{ name: 'Export a folder', description: 'Include its complete contents.', method: 'POST', body: { ids: ['folder-id'] } }],
    responseExamples: [{ status: 200, description: 'Authorized content plan.', body: { ok: true, plan: { roots: ['note'], things: [{ id: 'note', thingtime: ['data'], crystal: { name: 'Note' } }], files: [] } } }]
  }),
  endpoint({
    id: 'things-import',
    // 1.13.0: preserve Data text without a product string-length ceiling.
    // 1.12.0: preserve long message text when restoring private chat archives.
    // 1.4.0: owner-only algorithm snapshots and private validated restoration.
    // 1.9.0: atomic private chat archives with importer identity substitution.
    // 1.9.1: accept canonical stored-upload custom emoji IDs in archives.
    // 1.15.0: Things, files and bytes per import are tier settings, unlimited on every tier.
    featureVersion: '1.15.0',
    contractVersion: '1.15.0',
    notes: [
      'Imported webpages preserve editable content and omit any optional automatic Action opt-in.',
      'Historical participants may carry avatarPreset lopu, chatgpt or claude instead of avatarFileId, never on self. Messages may carry toolHistory with at most 20 display-only {name, ok, summary} receipts (80/240 character limits). Extra fields and deleted-message receipts are rejected. These fields survive private storage and re-export; they never authorize tools or resolve live accounts.',
      'Chat archive records use only chat-archive, chat-archive-participant, chat-archive-message and chat-archive-reaction kinds. A root contains name, topic, chatType (dm/group/channel), createdAt and selfParticipantId. Participants target the root and contain username, displayName, nickname, joinedAt and optional avatarFileId. Messages target the root and contain participantId, text, createdAt, deleted and optional editedAt, replyToId, threadRootId and systemText. Reactions target a message and contain participantId, emoji and createdAt. Dates are canonical millisecond UTC ISO strings; all participant, reply and thread references must stay inside the same archive.',
      'The importer replaces the self participant. Other participants are archived snapshots, never live user accounts. Only roots can have folderId; archive records cannot carry extended fields, tags, roles, source user IDs or ACLs. File avatars require one fresh stored PNG/JPEG/GIF/WebP file; deleted message tombstones cannot carry text or media. Custom reaction tokens require an included custom-emoji definition. Each complete archive is inserted and file-bound atomically on the home plane after its folders and emoji dependencies. No memberships, messages to real recipients, invitations or notifications are created.',
      'A failed later import rolls back each previously created archive through its dedicated child-first attachment cleanup and accounted deletion. Incomplete cleanup returns the archive root in remainingIds and retains earlier dependencies. Private archive export, owner lifecycle controls and read-only historical rendering are supported.',
      'Custom emoji image files must be uploaded with purpose custom-emoji. Each emoji imports through the canonical writer into the personal library with a suffixed name and fresh server attempt identity. MIME/size, freshness and ownership are checked in the binding transaction; existing emojis and community membership are not restored or changed. New copies use the dedicated emoji cleanup path if a later import step fails.'
    ],
    // Dedicated themes/algorithms/emojis use remapped folders or the selected destination.
    group: 'things',
    title: 'Import portable Things',
    endpoint: '/api/v1/things/import',
    summary: 'Import private caller-owned content, preserving templated media and file/link annotations. Themes and feed algorithms use dedicated home-plane writers with fresh IDs and quota checks, without changing active selections. Themes accept name and token data. Algorithms accept name, emoji, weights, eventCount and canonical ISO lastTrainedAt or null; each weight bucket allows at most 10000 keys of at most 512 characters and finite weights from -50 to 50. Malformed data fails without truncation. Imported algorithms start unshared with no branch lineage and never execute training events. Both kinds retain folder placement but reject child Things, extended fields and gallery files. Other account/control kinds remain protected.',
    detail: 'Standalone file transfers require fresh file-import uploads; the manifest filePurpose=file must match the immutable upload purpose before any mutation. Commit uses the existing accounted attachment writer. ' +
      'Recording attachment Things contain only crystal.recordingFileId referencing one stored file targeted at that Thing, with optional folderId but without extra fields, children or links. Upload those bytes with purpose recording-import and private-upload approval. Import validates a fresh ready owner draft, commits annotations and durability atomically without changing purpose or moderation, returns the new recording ID, and remaps embedded recording URLs. Included recording folders are remapped after all parent folders exist; otherwise recordings use the selected import destination. Placement uses the dedicated transactional home-plane writer, without changing bytes or ACLs. Existing recordings cannot be reused. Later failures delete newly committed recordings through the attachment lifecycle; deferred cleanup appears in remainingIds. Other content allocates fresh IDs, remaps composition, folder, target and schema references, and uses normal schema validation, quota accounting and transactional attachment binding. Never restores ownership, ACL grants, link secrets, site routes or managed account records. Other stored files use normal post-purpose uploads. Optional links recreate private URL-backed gallery drafts without fetching external bytes. Repeated successful requests create separate copies; never automatically retry an uncertain mutation. Returns linksImported separately from filesImported.',
    auth: { mode: 'session', description: 'Requires a first-party user account. Cross-origin requests, app tokens, PATs and service accounts are not supported.' },
    methods: ['POST'],
    steps: ['POST JSON { manifest, files?, folderId? }. The manifest uses format thingtime.transfer, version 1, roots, things, files and optional links plus attachmentOrder. Links use the export descriptor shape; IDs must be unique across Things/files/links. When links exist, attachmentOrder must cover every file/link exactly once.', 'No fixed count or size: Things, file/link entries and file bytes per import are the subscription-tier settings transferThings, transferFiles and transferFileBytes, unlimited on every tier (a finite value refuses with 413 before any write). The request body follows the tier\'s requestBytes. Import stops after 285 seconds, inside the host\'s 300-second request.', 'Upload stored files normally and supply each new ready attachment ID. Never upload or fetch linked URLs: import recreates their records. Success returns roots, old-to-new Thing ids, imported, filesImported and linksImported.', 'If rollback fails or is deferred, stop deleting earlier dependencies and preserve remaining linked resources. Return 503 with remainingIds for the surviving copies and deliberately retained records. Do not automatically retry the original import mutation.'],
    requestExamples: [{ name: 'Import a note', description: 'Create a private independent note.', method: 'POST', body: { manifest: { format: 'thingtime.transfer', version: 1, roots: ['note'], things: [{ id: 'note', thingtime: ['data'], crystal: { name: 'Note' } }], files: [] } } }],
    responseExamples: [{ status: 200, description: 'Private content imported.', body: { ok: true, roots: ['new-note-id'], ids: { note: 'new-note-id' }, imported: 1, filesImported: 0 } }]
  }),
  endpoint({
    id: 'things-fork',
    // 1.4.0: root render media bindings preserve split-fragment template behavior.
    featureVersion: '1.9.0',
    contractVersion: '1.9.0',

    group: 'things',
    title: 'Copy a shared composition',
    endpoint: '/api/v1/things/fork',
    summary: 'Create an independent private copy of readable standalone content, including pages, components, actions, schema controls and data with extended content and bound post-purpose file galleries; independently readable foreign components include their authored same-author children. Bound files keep their copied home target and gallery order, even when also embedded elsewhere. Linked gallery entries become new private quota-accounted records with the same validated external URL and annotations; external bytes are never fetched, stored or redirected by the content endpoint. Flagged linked media cannot be re-minted as unflagged. Non-post purposes are excluded and unavailable or unsupported files fail the copy instead of silently dropping a gallery.',
    detail: 'Version 1.9 copies an app of any size: copiedThings and sharedDependencies are subscription-tier settings and every tier is unlimited. See docs/tier-feature-limits.md. ' +
      'Forked webpages omit the optional automatic Action opt-in. Version 1.8.1 accepts the passive builder-thing provenance marker alongside an otherwise supported standalone content root for shared dependency, media, action, copy and export traversal. The marker alone, unknown/control kinds, target-attached roots and inaccessible audiences remain refused. Unlisted targets and shared roots accept their canonical id without a secret key; existing identity, engagement, write, scope and moderation rules still apply. ' +
      'Revalidates the root audience and traverses stored component, action, schema and data references, including saved component arguments and every persisted page instance. Copies readable relational comments and nested replies in parent-first order (up to 512 Things, files and comments; larger copies fail without truncation), including comments on media and each nested gallery. Creates fresh caller-owned private Things through normal quota and schema gates. Rewrites executable references and capability scopes to copied ids; never edits the original or overwrites a prior fork. Templated controls retain their editable arguments and receive a bounded ttActionRefs array of [original resolved reference, copied id] pairs on the authored control node. The renderer applies the first matching pair once after ttAction interpolation, never to labels or inputs, and strips the marker from rendered output. Unused pairs are not access grants. Deferred tt-collection/Collection itemTemplate controls participate in stored dependency discovery and copying; row runtime values never grant authority. Version 1.8 also rewrites literal map source Actions to their copied IDs without changing map input data. Dialog closeOnAction references follow copied actions without independently granting access. Forks of forks rebind to their own actions. Missing dependencies fail before writes. Failed writes trigger best-effort cleanup of exact newly created ids; a cleanup failure is reported explicitly. Repeated successful calls create separate copies.',

    auth: { mode: 'session', description: 'Requires a signed-in user and read access to id, including its key or group membership when needed. File-bearing copies additionally require the recipient to be a user account with normal post-purpose upload approval; that permission is checked before reservation and throughout copying.' },
    methods: ['POST'],
    steps: ['POST { id, key? }. Supported roots are post, data, schema, component, webpage and action content; organizational folders, managed records and target-attached relationship rows retain their dedicated lifecycle.', 'Stored first-party media referenced by pages/components is copied to new caller-owned uploads through quota, exact-version authorization and normal moderation. HTML/CSS, saved URL arguments and exact attachment IDs in persisted argument values/defaults are retargeted, including nested lists and page-instance overrides. Matching ttMap keys and ttIf comparison values follow copied IDs so branch selection is preserved. URL template strings, argument labels and unrelated prose are preserved. External URLs are unchanged. Split-fragment file IDs retain their argument program and use root render ttMediaRefs pairs after interpolation. At most 512 valid first-match ID pairs map only first-party unkeyed media props and parsed CSS; the marker is stripped from output, generated text shares the render budget, and unused pairs never grant access. Re-forks compose targets onto their newly copied files.', 'Post and comment galleries preserve order, use their original attachment purpose, and supply inspected media to post validation. Copied comments inherit the new private parent; source community/flair placement is removed. Reactions and votes are not copied. Files bind transactionally to a copied Thing, with at most 25 files per target. The operation shares a 120-second copy deadline and revalidates the source composition before and after writes. Failure cleans only new Things/uploads; deferred cleanup remains billed and is reported. filesCopied counts newly owned attachments, separately from copied Things.', 'Open the returned id in Builder for a webpage or /thing/:id for other content.'],
    requestExamples: [{ name: 'Copy a shared page', description: 'Save an editable private copy.', method: 'POST', body: { id: 'page-id', key: 'owner-issued-link-key' } }],
    responseExamples: [{ status: 200, description: 'Independent private copy created.', body: { ok: true, id: 'new-page-id', copied: 3, ids: ['new-action-id', 'new-component-id', 'new-page-id'], filesCopied: 1 } }]
  }),
  endpoint({
    id: 'actions-run',
    // 1.34.0 adds owned XPath evaluator, compiled expression and result objects.
    // 1.34.1 retains trusted mutation provenance; 1.35.0 adds native traversal and reusable synchronous data callbacks.
    featureVersion: '1.47.0',
    contractVersion: '1.47.0',

    notes: [BUILDER_FAST_PAGES_NOTE, 'Version1.42 combines full shared-content Data values with the authored-descriptor contract introduced independently in1.41. Clients requiring complete shared values reject1.41-only origins.', "Version1.41 accepts typed Action descriptors above the former fixed count while retaining names, type validation, scoped capabilities and serialized input/execution budgets. Saved rich-text forms await their latest Editor.js snapshot before confirmation/dispatch."],
    group: 'actions',
    title: 'Run an action',
    endpoint: '/api/v1/actions/run',
    summary: 'Execute one action thing inside its declared capability + budget envelope. OAuth callers must explicitly approve actions.run, including declared action side effects and costs.',
    detail:
      'Version 1.47 makes every run limit (time, operations, depth, child runs, input, result, search, list and calculation sizes) a subscription-tier setting, and every tier is unlimited. limits saved on an Action still hold it back. An each step without max runs every item. The complete result is returned; run history keeps a shortened copy of a very large one. See docs/tier-feature-limits.md. ' +
      'Version 1.46 supports optional ownedFolderId on things.get, requiring the resolved Data Thing to be owned by the invoker and in that exact folder. A successful guarded read adds ownedFolderVerified:true. Shared-root execution refuses the predicate. ' +
      'Version 1.45 adds ordered things.ensure batches and civilDateRange. Owner activation permits batch keys only from its trusted civil-date range. An owner-private cutoff source requires its resolved activationScheduleRevision and is rechecked before writes. An outdated schedule is refused before execution with 409 and reason activation-schedule-changed. ' +
      'Version 1.44 adds saved private webpage activation: source=activation, exact action, activationPageId, activationPageRevision and activationOnceKey. The server requires the full owning account, expected actor and expected database, rechecks the current private page and exact private Action revision, derives all inputs from that binding, and permits only read or ensure steps. An ensure key must be literal or the bound civil-date input. No shared, temporary, Character or held execution. ' +
      'Version 1.44 adds server Action things.ensure {schema, key, values, folderId?}. Declare things.read and things.create for the schema. A non-empty text key binds one Data Thing per invoker, saved Action ID, and selected data plane. First creation validates the optional owned folder and uses owner-private ACL. Reuse returns the readable current Thing with the exact resolved schema and preserves its content, placement, and audience. Deleting the Thing frees its key. Shared read-only, restricted, and browser runtimes refuse this operation. ' +
      'Version 1.43 refuses direct, named, shared, delegated and child Action admission, including browser program preparation, while its server-stamped reviewed creation graph lacks the exact server completion receipt. Current ACL and first-party browser-session rules still apply. ' +
      'Version 1.40 adds the unary ttExpr:["encodeURIComponent",value] expression in ordinary saved Action and Component expressions. It accepts text and maps null/undefined to an empty string; other types and malformed UTF-16 surrogate text are refused without exposing the value. Standard JavaScript URI-component UTF-8 escaping applies, within the existing expression output budget. The operation performs no evaluation, HTTP request or other side effect. Browser programs containing it require execution protocol 1.40 and api.actions-run >=1.40.0 on the selected origin. ' +
      'Version 1.39 recognizes the literal saved source Actions of a map as stored shared composition dependencies, subject to the same audience and read-only Action checks. Runtime row values and source inputs grant no Action access. ' +
      'Version 1.40.1 accepts the passive builder-thing provenance marker alongside an otherwise supported standalone content root for shared dependency, media, action, copy and export traversal. The marker alone, unknown/control kinds, target-attached roots and inaccessible audiences remain refused. Version 1.38 preserves opaque pagination cursor query values up to the shared 16-KiB transport bound in local UI navigation. ' +

      'Version 1.37.1 fixes browser Action requests in the installed desktop shell: same-origin requests use the selected HTTPS account endpoint with actor and database preconditions preserved; incomplete web servers still fail closed. ' +
      'Version 1.37.0 adds history.recovery:{formatVersion:1,event,dataPlane,proof} when completion retries fail and configured signing keys can seal the exact immutable outcome. API clients should retain this bounded bundle and retry it through api.timeline 1.16.0; never rerun the Action to repair delivery. The first-party client durably queues the same event before reporting local retention, then synchronizes normally across reloads. A lost response or process death before sealing cannot supply a known outcome; incomplete without recovery remains explicit. ' +
      'Version 1.36.0 journals admitted ordinary server runs and outcomes in canonical Timeline, including read-only runs. A failed admission returns 507/503 before execution. Completed runs include history:{status:recorded|incomplete,startedEventId,outcomeEventId:string|null}; incomplete preserves the actual run result and warns that completion was not acknowledged after bounded receipt retries. Do not replay the Action to repair History. A process that stops after admission can leave only a started event. Outcomes omit runtime payloads, use the invoker account/data plane and survive Action deletion. Browser preparation and shared runs remain unrecorded. The bounded action-run records below remain a supplementary debug cache. ' +
      'Traversal programs expose native TreeWalker, NodeIterator and NodeFilter behavior on owned detached trees. Generic synchronous callback objects or functions execute bounded data definitions with explicit bindings through the existing DOM policy, preserving native callback identity, pointer/removal semantics, reentrancy and thrown data. Source evaluation and asynchronous callbacks are not used for synchronous filters. ' +
      'Server-executed Thing writes retain trusted Action provenance and share an operation id across nested steps. AI-initiated Actions retain AI provenance; preparing a browser program records no successful mutation. Client-supplied source/actor/operation fields cannot claim server provenance. ' +
      'XPath programs reuse owned detached documents, compiled expressions, native result types and Node or data-backed namespace resolvers. Synchronous work is bounded by expression and actual tree complexity; scalar queries cannot inspect the surrounding runtime. Native node identity, snapshot and iterator semantics are preserved. ' +
      'ARIA programs edit native nullable properties and owned element relationships, preserve frozen reference-list identity, and compare property assignment with content-attribute reflection. Browser support remains explicit; saved programs contain all inputs, relationships and projections. ' +
      'Layout programs read bounded Window metrics and owned Element, Range, CaretPosition and geometry receivers. Document hit tests exclude runtime nodes; scrollingElement is a metrics-only projection. Scrolling awaits native completion. Saved event bindings support media queries, VisualViewport handlers and exact callback removal. ' +
      'CSSOM programs edit native declarations, stylesheet rules and open shadow-root adopted stylesheets through owned bounded receivers. Asynchronous stylesheet replacement shares the run deadline and Stop fence; computed declarations retain native read-only errors. Examples and edited inputs remain ordinary Component program data. ' +
      'Live DOM programs may observe bounded native events and pass local element arguments. Explicit allowFormEvents enables validation/submit events in an opaque frame with form-action navigation denied. Prototype method dispatch resists named controls, and event receipts expose submitter and user-edited validity. ' +
      'SVG programs author namespace-aware bounded document trees and reuse native surface receivers for shape measurements, unit conversion, animated values, transforms and typed lists. Registered primitive IDL constants can be read without exposing constructors. Local references, SVG list sizes and viewport writes are validated; program data and edited inputs persist through the existing private Component save Action. ' +
      'Canvas programs use explicit surface receivers for native 2D drawing, typed settings, paths, gradients, patterns and pixels. The existing worker DOM bridge exposes bounded surface/construct operations; it refuses foreign nodes, unrelated surface mutations, unregistered contexts and excessive resource sizes. Saved Component programs retain all drawing operations and edited inputs. ' +
      'Web standards catalogue expressions return editable DOM receiver programs for detached document trees, including typed HTML form state, validation, text selection and live option/radio collections. Collection length writes enforce allocation limits before invoking native setters and detached collection mutations retain their owning tree budget. The dom expression requests document/get/set/call operations through a bounded isolated worker bridge; real native receivers remain local to the run and mutations are projected into the preview. Saved programs preserve the complete operation data. ' +
      'JSON Action inputs accept bounded JSON values; form controls decode their JSON text before transport. Literal strings are never reparsed by the API. JSON defaults preserve arrays, objects and null; input references remain inert data. Resolved defaults and nested calls obey the input byte budget. The Web standards workbench can save the edited program and current inputs as a private reusable Component through its authored browser Action. ' +
      'Reusable indexBy and groupBy expressions create bounded own-key lookups from lists using scalar lambda keys; invalid and prototype keys are refused. Browser programs using these expressions require executionVersion 1.11.0. ' +
      'Web standards adds the web-standards installable suite, pure webstandards.browse/component expressions and the reusable tt-web-platform declarative document/CSS/JavaScript runtime. Runtime execution is isolated from account data; inventory provenance and incomplete-demo coverage are explicit. ' +
      'Component source bindings use the same validation as page bindings and survive create/update. Browser Actions may declare expressionLimits {nodes,listItems} up to 1000000/10000 (defaults 20000/1000), with shared parent/child budgets and deadline checks inside evaluation. Browser each steps also require executionVersion 1.9.0. Each prepares every allowlisted child as the current viewer, shares all parent budgets, and rejects an oversized batch before its first request; authors explicitly slice batches when desired. Programs using expressionLimits require executionVersion 1.9.0. The Builder runtime includes stable-identity, revision-pinned tt-form controls and encoded local query navigation. ' +
      'GET http.request steps optionally declare pagination {cursorParam,cursorPath,itemsPath,itemKey?,maxPages?,maxItems?}. The client merges pages without truncation, spends the shared operation/time/result budgets on every page, and rejects repeated cursors or mismatched response fields. Browser-only limits may optionally reach timeoutMs 120000 and maxResultBytes 8388608; server limits and defaults are unchanged. Pagination or expanded browser limits require executionVersion: 1.8.0 or a compatible 1.x client; older clients receive 409 before execution. ' +
      'Browser programs (runtime: browser) require an owned Action, a first-party session and execution: browser. Preparation returns status: prepared, execution: browser, actionId, validated inputs, viewer id and the sanitized program. It performs no steps and writes no run record or completion notification. Old clients receive 409. Browser clients execute http.request, compute, actions.invoke, each, fail and return with the same expression grammar and shared budgets; requests are restricted to declared literal same-origin API method/path pairs, without custom credentials or redirects. Each request negotiates its feature/version and sends X-Thingtime-Expected-Actor; all executable API routes refuse a mismatched active account with 409 before side effects. Browser execution returns a local result and trace, not a persisted action-run. Browser programs cannot run in server chains or shared read-only compositions. ' +
      'Unlisted targets and shared roots accept their canonical id without a secret key; existing identity, engagement, write, scope and moderation rules still apply. ' +
      'An independently readable foreign component starts its own audience boundary for its authored same-author descendants. The outer root is still required, and revoking either audience removes shared access. Page-authored cross-author arguments may select only independently readable actions, never guessed private actions belonging to either author. Execution remains read-only and never uses an author identity. ' +
      'Shared controls can select actions through persisted component argument defaults, savedArgs and each page-block override. Discovery follows authored render branches and bounded stored repeats; runtime query/result/viewer input and arbitrary metadata grant no access. Copied ttActionRefs bindings resolve to the copied actions without changing input data. ' +
      'Lookup steps { op: lookup, provider: google-geocoding, credentialId: a literal Vault entry id, query: $input.address } require capability { capability: lookup, providers: [google-geocoding] }. The caller must own the executing action and Vault key. Fixed HTTPS provider, no redirects, 500-character query, 128KB response, five results and an eight-second maximum within the run deadline. Shared lookup runs are refused. Runs using lookups return cache: no-store; persisted run results are replaced by an omission notice. Optional text inputs preserve explicit empty strings for clearing saved fields. See /docs/builder/lookups. ' +
      'The Action Thing executor: action things (thingtime ["action"]) are small declarative programs over a ' +
      'closed operation vocabulary (things.create/get/search/update/delete, actions.invoke, lookup, compute, each, fail, return) with typed inputs, ' +
      'author-declared capabilities, and a limits envelope. Capabilities only NARROW — every operation delegates ' +
      'to the ordinary things API as the signed-in caller, so ACL, quotas and schema validation always apply and ' +
      'an action can never do something its invoker couldn’t do by hand. One budget (deadline, operation count, ' +
      'depth, child actions, result bytes) is shared across the whole invocation including child actions.invoke ' +
      'calls, so recursive chains terminate by construction. Every run lands a protected action-run thing ' +
      '(targetId = the action) with a per-step trace; the response carries the same runId, status, result, ' +
      'budget usage and trace. Shared mode accepts sharedRoot (a stored content Thing, including a webpage, component, action, data or schema id) and an optional key. Schema template controls participate in the same stored dependency graph. ' +
      'It rechecks the root audience on every call, resolves only stored reachable actions in their author namespace, and permits ' +
      'read-only execution without signing in. It never borrows the author or viewer private-account authority, never mutates saved data, ' +
      'and creates no persistent run record or notification; its shared-run id is ephemeral. Explicit stored same-author data dependencies ' +
      'inherit the root audience; dynamic ids retain ordinary anonymous read access. Search schema definitions resolve through the current action’s stored composition edge, while the search itself retains ordinary anonymous/public/system data boundaries. Every ordinary completed run also stores an action-run ' +
      'notification, including successful component runs (quiet delivery).',
    auth: {
      mode: 'optional',
      description: 'A session is required for ordinary runs. Shared read-only runs require access to sharedRoot, with its key or group membership when applicable. PATs and app tokens do not grant execution authority.'
    },
    methods: ['POST'],
    steps: [
      'POST { action: "<shareId or your actionKey>", inputs: { ... } }.',
      'Add source: "component" when the run is DELEGATED — fired by a control inside rendered component markup rather than chosen from the ' +
        'inspector. That narrows resolution to actions you own, so a template someone else authored cannot lend your authority to their ' +
        'program by naming its id. Omit it for a deliberate run, which may also resolve any action you can read.',
      'Inputs are validated against the action’s typed descriptors (400 on mismatch).',
      'The executor runs the steps inside the budget; refs like "$input.name" and "$step.1.id" substitute whole values.',
      'Read status ("ok" | "error"), result, trace, and budget usage from the response.',
      'Read durable activity via GET /api/v1/timeline using the discovered account/data-plane scope and thingId=<action id>. GET /api/v1/actions/runs?action=<id> supplies the supplementary recent debug cache.'
    ],
    requestExamples: [
      {
        name: 'Run create-customer',
        description: 'Execute an action by its key with typed inputs.',
        method: 'POST',
        body: { action: 'create-customer', inputs: { name: 'Ada Lovelace', email: 'ada@example.com' } }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Run completed (status may still be "error" if a step failed — the envelope is ok).',
        body: {
          ok: true,
          runId: 'action-run-4f6a…',
          status: 'ok',
          actionId: 'abc123',
          result: { id: 'thing456', schema: 'customer' },
          durationMs: 482,
          opsUsed: 2,
          depthUsed: 0,
          childActionsUsed: 0,
          trace: [{ step: '1', op: 'things.create', ms: 41, target: 'thing456' }]
        }
      }
    ]
  }),
  endpoint({
    id: 'actions-runs',
    group: 'actions',
    title: 'List action runs',
    endpoint: '/api/v1/actions/runs',
    summary: 'Your own recent Action execution details, newest first — a bounded debug cache.',
    detail:
      'action-run things are PROTECTED (executor-minted only, invisible to the generic thing reads), so run ' +
      'history has this dedicated read model: the signed-in caller’s own runs, optionally filtered to one action ' +
      'via action=<shareId>, newest first, limit ≤ 50. Each run carries status, startedAt, durationMs, budget ' +
      'usage, a size-capped echo of the inputs and result, and the per-step trace the /actions inspector renders. ' +
      'The trail is retained, not permanent: the executor keeps the newest 50 records per action per owner and ' +
      'prunes older ones after each run, and deleting the action deletes its run records with it — so treat run ' +
      'details as a rolling window rather than a permanent log. New server executions also journal redacted durable outcomes in canonical Timeline; those records survive deletion and are read through /api/v1/timeline.',
    auth: {
      mode: 'session',
      description: 'Session cookie required; you only ever see your own runs.'
    },
    methods: ['GET'],
    steps: [
      'GET with optional action=<shareId> and limit (max 50).',
      'Runs are newest-first; each entry links its actionId (targetId).',
      'Handle 401 when signed out and 429 when rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Latest runs of one action',
        description: 'The last 20 runs of a specific action.',
        method: 'GET',
        query: { action: 'abc123', limit: 20 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Run history returned.',
        body: {
          ok: true,
          runs: [
            {
              id: 'action-run-4f6a…',
              actionId: 'abc123',
              status: 'ok',
              startedAt: '2026-08-24T10:00:00.000Z',
              durationMs: 482,
              opsUsed: 2,
              error: null,
              trace: [{ step: '1', op: 'things.create', ms: 41, target: 'thing456' }],
              result: { id: 'thing456' },
              inputs: { name: 'Ada Lovelace' },
              createdAt: '2026-08-24T10:00:01.000Z'
            }
          ]
        }
      }
    ]
  }),
  endpoint({
    id: 'components-browse', featureVersion: '1.2.0', contractVersion: '1.2.0',
    group: 'components',
    title: 'Browse UI components',
    endpoint: '/api/v1/components/browse',
    notes: [BUILDER_FAST_PAGES_NOTE],
    summary: 'Paginated browsing of component things — the UI library behind /components.',
    detail:
      'Version 1.2 pages sort=popular without a 500-result ceiling. ' +
      'Version 1.1 preserves executionHeld in every component browse result, for inert restoring previews. ' +
      'The read model behind /components: component things (thingtime ["component"]) with cursor pagination. ' +
      'The platform library (1000+ system-seeded components styled after Ant Design, Bootstrap, MUI, shadcn/ui, ' +
      'Untitled UI, daisyUI, React Flow, and the Thingtime house style) and user-published components ride one ' +
      'query. sort=popular ranks by reaction count; q rides the same hardened text search ' +
      'as /api/v1/things/search; lib= and category= filter the catalog on no-q pages; library=1 returns only the ' +
      'caller’s saved components (save recency order); mine=1 returns only the caller’s own. Every entry carries ' +
      'reactionCounts, viewerReactions, saved, and usageCount (visible saved versions sharing its componentKey). ' +
      'Each crystal holds the arg descriptors and the render template the /components tester resolves live.',
    auth: {
      mode: 'optional',
      description: 'Anonymous callers see public components; library=1 and mine=1 require auth.'
    },
    methods: ['GET'],
    steps: [
      'GET with sort=newest|oldest|popular, optional q, limit (max 50).',
      'Filter the catalog with lib=antd|bootstrap|mui|shadcn|untitled|daisyui|reactflow|thingtime and/or category=.',
      'Page with the returned nextCursor until it is null (cursors are opaque).',
      'Pass library=1 for the caller’s saved components, mine=1 for their own.',
      'Handle 401 for library/mine without auth and 429 when rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Newest MUI components',
        description: 'First page of the Material-styled catalog.',
        method: 'GET',
        query: { lib: 'mui', limit: 20 }
      },
      {
        name: 'Search components',
        description: 'Relevance-ranked text search.',
        method: 'GET',
        query: { q: 'button', limit: 20 }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Component page returned.',
        body: {
          ok: true,
          components: [
            {
              id: 'component-mui-button-solid',
              thingtime: ['component'],
              crystal: {
                name: 'Solid Button',
                library: 'mui',
                category: 'buttons',
                componentKey: 'mui-button-solid',
                args: [{ name: 'label', type: 'string', default: 'Get started' }],
                render: { tag: 'button', props: {}, children: ['{label}'] }
              },
              reactionCounts: { '🔥': 3 },
              viewerReactions: [],
              saved: false,
              usageCount: 2
            }
          ],
          nextCursor: null,
          total: 1,
          totalCapped: false
        }
      }
    ]
  }),
  endpoint({
    id: 'webpages-resolve',
    // 1.22.0: keyed/memoised and windowed ttEach (keyField, maxArg, offsetArg,
    // pageArg, before/after, virtualize), itemState, $ui scroll/focus/batch,
    // query merge, in-page #id links and component-block data-tt-reveal.
    // 1.23.0: child templates, ttExpr/ttLet, tt-effect, $ui blur/media/dialog/
    // download, persisted page/suite state and tt-style conditions/keyframes.
    contractVersion: '1.23.0',
    featureVersion: '1.23.0',
    group: 'webpages',
    title: 'Resolve a webpage',
    endpoint: '/api/v1/webpages/resolve',
    summary: 'Resolve one block-based webpage plus every component thing its blocks reference — the read model behind /p/ pages, the builder, and site pages.',
    notes: [BUILDER_FAST_PAGES_NOTE, 'Version 1.23.0 is the Builder runtime for child templates (ttTemplates/ttUse/ttSlot), ttExpr/ttLet, tt-effect, $ui blur/media/dialog/download, persisted page and suite state, and tt-style breakpoints, container queries, colour scheme, reduced motion and keyframes. Clients that save templates using them should require it on the selected origin; older runtimes do not draw the new wrappers, ignore tt-effect and the new $ui operations, and keep page state in memory only.', BUILDER_PARITY_NOTE, 'Version 1.22.0 is the Builder runtime for keyed and windowed lists, itemState, $ui scroll/focus/batch, query merge, in-page #id links and component-block data-tt-reveal. Clients that save templates using them should require it on the selected origin; older runtimes ignore the new keys and draw every item.', BUILDER_LISTS_NOTE, 'Version 1.20.1 accepts empty or cleared text/HTML blocks and preserves complete text without truncation. Optional null values retain their existing empty/default semantics; access checks and render sanitization remain enforced.', 'Version 1.20 preserves saved source retainOnInputChange through authorized Webpage/Component resolution.', "Version1.12 resolves individually editable tt-rich-text and context-enabled tt-menu children through the canonical Component/dependency renderer. Inert previews never activate editors or Actions.", 'Saved tt-mapbox element children form an editable marker template, including ordinary saved Component references resolved through the canonical ACL-checked composition. Each marker receives point and item data scopes. data-tt-reveal on an authored element reveals its own container when the bound value changes.'],
    detail:
      'Version 1.21 returns featureLimits, the page owner’s drawing limits: the text "unlimited", or a record of numbers and nulls where null is unlimited. Page, component and draft-preview sizes and per-minute page loads are subscription-tier settings and every tier is unlimited, so the former 192-KiB request and 4-MiB response caps no longer apply. See docs/tier-feature-limits.md. ' +
      'Version 1.20 preserves source retainOnInputChange for explicitly listed non-ID filter inputs without changing source authority. ' +
      'Version 1.19 preserves explicit scalar argBindings on editable blocks. Bindings read the parent data scope, merge after literal args, and grant no dependency access. ' +
      'Version 1.18 accepts expanded Webpage CSS and HTML in authorized block draft preview requests within the existing preview transport budget. Access and runtime rendering boundaries remain. ' +
      'Version 1.17 resolves saved Component and Webpage source input references through the canonical composition. References bind scalar data and grant no additional access. ' +
      'Version 1.16 resolves named passive cursor-backed collections alongside authored selection and keyed repetition. ' +
      'Version 1.15 includes private activationSchedule { cutoffTime, revision } for the eligible owning account when the binding uses an exact private settings Thing. An unavailable source returns null and cannot activate. Passive webpage sources provide data scope and preserve descendant form controls. ' +
      'Version 1.14 resolves the optional saved activationAction descriptor for private standalone pages. Only the full owning account in live mode can activate it; editor, branch, shared, gallery and held surfaces remain inert. It also preserves independent map pointsSource bindings for their normal authorized Action path. ' +
      'Version 1.13 includes server-derived executionHeld on the page and resolved Components. A held page or Component renders as an inert preview until its exact creation operation completes. ' +
      'Version 1.11 resolves authored Collection source offsetInput, limitInput and totalPath mappings, explicit total bindings, selectedKey/itemKey/revealSelected presentation, and Map onSelectQueryParams/onRouteSelectQueryParams through the canonical editable composition renderer. Existing source negotiation, access and dependency checks remain. ' +
      'Version 1.9 resolves editable tt-upload controls alongside guarded map blocks. The page runtime supports opt-in local query state, marker selection, custom plain-text icons, title/custom labels, icon lists and authorized attachment avatars without page navigation. These presentation bindings grant no data or media access. ' +
      'Version 1.8.1 resolves saved Component dependencies nested in element, collection and condition blocks, including inactive condition branches, through the same visibility and shared-writer checks as top-level references. Version 1.8 resolves saved intrinsic media containers and ordinary editable child controls for browser-local image and video compression. ' +
      'Version 1.7 adds registered authenticated live SSE source bindings. Shared-root execution cannot borrow viewer stream authority. Version 1.6 adds individually editable element, collection and condition blocks, any-block Action sources, transparent option repetition and Show all pagination. Element props/text and child templates use the existing safe binding language. Authored trees no longer have product block-count/depth limits; transport and storage constraints still apply. ' +
      'In 1.5.0, authenticated POST with ownerId and dataPlane in the query and {blocks} in the body resolves current components for an unsaved or branch draft. It sanitizes block trees and uses a 192-KiB request cap and 4-MiB response cap. Returns {ok,components,refs}; it reads no live page, grants no inherited audience from caller-supplied blocks and writes nothing. Recheck the scope before adopting results. These are current component definitions, not a historical dependency checkout. All POST replies are private/no-store. ' +
      'Owner-created service workspaces add live membership-based read/comment access to enrolled records and the bound webpage; customer and B2B users are limited to their linked customer and properties. Inherited comments/media recheck membership on every request; app/PAT scopes, custom endpoints, explicit private ACL changes and moderation remain enforced. Webpage things (thingtime ["webpage"]) hold a bounded ordered block tree: component blocks reference ' +
      'component things by componentKey or shareId, container blocks lay children out, text blocks carry short ' +
      'copy, and native blocks mark where a built-in Thingtime screen sits on a site page. This endpoint resolves ' +
      'ONE page — by id (a standalone /p/ page), by path (the site page bound to an app route, where a ' +
      'viewer-owned personalised doc outranks the seeded system default), or global=1 (the site-global block ' +
      'doc) — together with every referenced component in one batched query. Component refs resolve exact ' +
      'shareIds first, then the seeded platform doc (component-<ref>), then the page author’s latest ' +
      'componentKey match; the refs map records each resolution. Author-owned embedded components inherit ' +
      'the resolved page audience for this response, including anonymous hidden-link readers and custom groups. ' +
      'Standalone component ACLs are not rewritten; foreign components still require their own read access. ' +
      'Pages are created and edited through the ' +
      'ordinary /api/v1/things write path (the webpage crystal sanitizer is the write gate) — this endpoint ' +
      'only reads. A standalone hidden page opens by its canonical id without a secret query parameter, matching the ' +
      'ordinary Things hidden-link contract; the bearer key is never returned to non-owners.',
    auth: {
      mode: 'optional',
      description: 'Anonymous callers resolve public pages, hidden standalone pages by their exact canonical id, and seeded site defaults; signed-in callers also get their own pages and personalised site docs.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'GET with exactly one of id=<shareId>, path=</route>, or global=1.',
      'Read page (null when no doc matches a path/global lookup) and source ("user" | "system").',
      'Render blocks by looking each component block’s ref up in the refs map, then in components[].',
      'Treat a null refs entry as an unresolvable component (render a placeholder).',
      'Handle 400 for a malformed query, 404 for an id that doesn’t resolve, and 429 when rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Resolve a standalone page',
        description: 'The read behind /p/<id>.',
        method: 'GET',
        query: { id: 'my-launch-page' }
      },
      {
        name: 'Resolve an unlisted page by secret link',
        description: 'The key is the bearer secret copied by the page owner.',
        method: 'GET',
        query: { id: 'my-unlisted-page', key: 'owner-issued-link-key' }
      },
      {
        name: 'Resolve a site page',
        description: 'The block doc bound to an app route (viewer-personalised when a fork exists).',
        method: 'GET',
        query: { path: '/status' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Page and referenced components returned.',
        body: {
          ok: true,
          page: {
            id: 'webpage-route-status',
            thingtime: ['webpage'],
            crystal: {
              name: 'Status',
              pageKey: 'route-status',
              siteRoute: '/status',
              blocks: [{ id: 'native-status', type: 'native', native: 'status' }]
            }
          },
          source: 'system',
          components: [],
          refs: {}
        }
      }
    ]
  }),
  endpoint({
    id: 'maps', contractVersion: '1.2.0', featureVersion: '1.2.0', group: 'maps',
    title: 'Mapbox maps and route optimization', endpoint: '/api/v1/maps',
    summary: 'Owner-scoped Mapbox address search, selected permanent geocoding, route optimization and public browser map configuration.',
    detail: 'Version 1.2 adds optional authored markerScale, actual-zoom scaling, explicit markerGroupPath visual grouping and original itinerary ordinals; these do not change provider requests or storage rules. Version 1.1 adds optional autocomplete:boolean on suggest (true by default, always false for permanent requests), optional allowlisted featureType/accuracy/matchCode metadata on suggestions, and alternative queries:[{id,query,expectedId?}] batch inputs in place of query. Batch replies return results:[{id,suggestions}] with the same cachePolicy; IDs remain in input order, duplicate addresses share provider work, and all inputs are validated before Vault access. Provider calls use processing chunks without a product item cap. Errors or cancellation return no partial batch. Permanent batches require each expectedId to match its fresh selected result. The same full-owner/Vault/origin boundaries and storage terms apply. POST operation suggest, optimize or browser-config with an owned Vault entry reference. Fixed Mapbox destinations only; no caller URLs, credentials or headers. Suggest returns transient address candidates; permanent:true requires expectedId from the selected candidate and a matching fresh permanent result. Account entitlement and Mapbox storage conditions still apply. Optimize accepts 2–12 stops (the Optimization v1 provider constraint), unique stop IDs and longitude/latitude pairs, driving, driving-traffic, walking or cycling, and roundtrip. A non-roundtrip keeps the first and last input stops fixed. Returns optimized stop IDs, GeoJSON, distance and duration for the current view only. Mapbox standard terms prohibit caching Navigation API results. browser-config returns only an owned public pk token for the Mapbox SDK, never a secret sk token. Responses are private/no-store; clients must not persist tokens or temporary provider results. Each operation is explicit and may incur provider usage charges. Negotiate api.maps 1.2.0 on the selected origin.',
    auth: { mode: 'session', description: 'Full signed-in owner account; Vault references grant no access to another owner.' },
    methods: ['POST'],
    steps: ['Save a Mapbox token in your private Vault.', 'Negotiate api.maps 1.2.0.', 'Call an explicit operation with that Vault entry ID.', 'Render temporary results without persistence.'],
    requestExamples: [{ name: 'Find addresses in one operation', description: 'Batch IDs correlate each result; exact-address queries may disable autocomplete.', method: 'POST', body: { operation: 'suggest', vaultId: '<owned-vault-entry-id>', autocomplete: false, queries: [{ id: 'one', query: 'Federation Square Melbourne' }, { id: 'two', query: 'Flinders Street Station Melbourne' }] } }, { name: 'Find an address', description: 'A Vault entry reference, not a token.', method: 'POST', body: { operation: 'suggest', vaultId: '<owned-vault-entry-id>', query: 'Federation Square Melbourne' } }],
    responseExamples: [{ status: 200, description: 'Transient address candidates', body: { ok: true, suggestions: [], cachePolicy: 'transient' } }, { status: 401, description: 'Sign in required', body: { ok: false, error: 'Sign in with a full account to use Maps.' } }, { status: 409, description: 'Selected address changed or provider unavailable', body: { ok: false, error: 'Map request could not be completed.' } }]
  }),
  endpoint({
    id: 'library-request', contractVersion: '1.2.0', featureVersion: '1.2.0', group: 'library',
    title: 'Run a credentialed library read', endpoint: '/api/v1/library/request',
    summary: 'Runs one curated, read-only third-party API example with a transient caller-supplied key.',
    detail: 'The catalogue selects the HTTPS origin, GET path or read-only Places POST search, fixed JSON body template, permitted inputs and authentication scheme. No arbitrary URLs, redirects, headers, mutation methods or stored secrets are accepted. Full accounts only; fail-closed 20/minute rate limit, 24 KB body, 16 KB inputs, 12 second upstream deadline and 256 KB response limit. Stripe accepts test-mode keys only. Responses are no-store; supplied keys are redacted from successful results and all errors are generic. Public keyless examples fetch directly in the browser. Version 1.2 adds Mapbox, Google Places (New), YouTube, Spotify, Microsoft Graph, GitLab, Cloudflare and Contentful examples. OAuth providers require a caller-supplied access token; no client secret or token exchange is accepted. Clients negotiate api.library-request >=1.2.0 on this origin. Browser SDK keys use a separate isolated browser path, never this endpoint.',
    auth: { mode: 'session-or-bearer', description: 'A full signed-in account is required; temporary accounts are rejected.' },
    methods: ['POST'],
    steps: ['Choose a credentialed example ID from the library.', 'POST exampleId, input and apiKey as JSON.', 'Read result; keys and results are not persisted.'],
    requestExamples: [{ name: 'List available models', description: 'Use your own key; placeholder only.', method: 'POST', body: { exampleId: 'openai-available-models', input: {}, apiKey: '<your-api-key>' } }],
    responseExamples: [{ status: 200, description: 'Bounded provider JSON', body: { ok: true, result: { data: [] } } }, { status: 400, description: 'Invalid input or provider failure', body: { ok: false, error: 'API request failed.' } }, { status: 401, description: 'Sign in required', body: { ok: false, error: 'Sign in with a full account to use an API key.' } }, { status: 429, description: 'Rate limited', body: { ok: false, error: 'Please wait before running another API example.' } }]
  }),
  endpoint({
    id: 'webpages-demos',
    contractVersion: '1.1.0',
    featureVersion: '1.1.0',
    group: 'webpages',
    title: 'Browse the builder demo library',
    endpoint: '/api/v1/webpages/demos',
    notes: [BUILDER_FAST_PAGES_NOTE],
    summary: 'Lists the deterministic catalog of builder demos (sections, full pages, component-block pages) and behaviour suites (schemas + components + actions + data + page), with a seeded flag per entry.',
    detail:
      'Version 1.1 includes native site forms, media controls, and private request Actions. Copying a demo with suiteKey requires installing that suite first. ' +
      'The demo library is code: schemas/webpageDemos generates a few hundred example webpages from family × ' +
      'layout × tone tables, each of which clears the webpage write gate unchanged. This endpoint lists that ' +
      'catalog — id (the seeded shareId webpage-demo-<slug>), slug, name, family, kind, tone, layout, tags, ' +
      'description, blockCount — plus families with counts and, per demo, whether its system doc is seeded on ' +
      'this deployment (then /p/<id> and /builder?page=<id> open it directly; the builder forks a viewer’s edits ' +
      'into their own twin). Pass slug=<slug> to also get that one demo’s full crystal (blocks included) — the ' +
      'payload a client posts to /api/v1/things to make its own copy, seeded or not. Every response also lists ' +
      'suites[] — the behaviour suites (schemas/behaviourSuites): bundles of schema things, ttAction-bound ' +
      'component things, action things (the closed-vocabulary programs), sample data things, and a page, each ' +
      'with counts, the system copy’s pageId/actionIds/schemaIds, and a seeded flag. Pass suite=<key> for ' +
      'suite.bundle — the OWN-mode materialisation (schemas referenced by name, child actions by actionKey) a ' +
      'client posts part by part to /api/v1/things (schemas, then components, actions, data stamped with the ' +
      'created schema ids, then the page) so the page’s controls run the caller’s own programs end to end. ' +
      'Every response also carries components[] + refs — the platform library component things the ' +
      'component-kind demos reference, resolved exactly as /api/v1/webpages/resolve resolves a page’s blocks, ' +
      'so a client can draw those demos without a second round trip; a null ref means that componentKey is not ' +
      'seeded here and the block draws nothing. Read-only and public; two bounded queries, no per-viewer state.',
    auth: {
      mode: 'optional',
      description: 'Anonymous callers see the same catalog and seeded flags — nothing here is per-viewer.'
    },
    methods: ['GET'],
    steps: [
      'GET with no query for the whole catalog, or family=<key> / kind=section|page|component to filter.',
      'Read families[] (key, title, emoji, kind, description, count), total, seededCount, and suites[].',
      'Draw kind=component demos by folding components[] + refs into a ref → component map (buildComponentsByRef).',
      'Pass slug=<slug> to receive demo.crystal — POST it to /api/v1/things with thingtime ["webpage"] to copy it.',
      'Pass suite=<key> to receive suite.bundle and install it: POST each schema, component, action, data (add schemaId), then the page.',
      'Treat seeded: true as “/p/<id> and the builder open this demo directly” (suites: /actions/<actionId> runs the seeded program).',
      'Handle 400 for an unknown family/kind/slug/suite shape, 404 for an unknown slug or suite, and 429 when rate-limited.'
    ],
    requestExamples: [
      {
        name: 'Browse one family',
        description: 'Every hero demo.',
        method: 'GET',
        query: { family: 'hero' }
      },
      {
        name: 'Fetch one demo with blocks',
        description: 'The crystal to clone.',
        method: 'GET',
        query: { slug: 'hero-centered-paper' }
      },
      {
        name: 'Fetch a behaviour suite bundle',
        description: 'Everything needed to install the guestbook suite into your own things.',
        method: 'GET',
        query: { suite: 'guestbook' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Catalog slice returned.',
        body: {
          ok: true,
          total: 322,
          seededCount: 322,
          families: [{ key: 'hero', title: 'Hero', emoji: '🌅', kind: 'section', description: 'Opening statements — centered, split, with stats, and minimal.', count: 24 }],
          demos: [
            {
              id: 'webpage-demo-hero-centered-paper',
              slug: 'hero-centered-paper',
              name: 'Hero · Centered · Paper',
              family: 'hero',
              kind: 'section',
              tone: 'paper',
              layout: 'centered',
              tags: ['webpage', 'demo', 'hero', 'section', 'paper', 'centered'],
              description: 'Opening statements — centered, split, with stats, and minimal. Centered layout in the paper tone, copy from Thingtime.',
              previewBg: '#fafafb',
              blockCount: 7,
              seeded: true
            }
          ],
          suites: [
            {
              key: 'guestbook',
              title: 'Guestbook',
              emoji: '📖',
              description: 'Sign a guestbook, then read the signatures back.',
              story: ['The simplest program: one schema, one create action, one search action.'],
              tone: 'paper',
              counts: { schemas: 1, components: 2, actions: 2, data: 3 },
              pageId: 'webpage-demo-suite-guestbook',
              actionIds: ['action-demo-guestbook-sign', 'action-demo-guestbook-recent'],
              schemaIds: ['schema-demo-guestbook-entry'],
              seeded: true
            }
          ],
          refs: { 'thingtime-button-solid': 'component-thingtime-button-solid', 'thingtime-card-basic': 'component-thingtime-card-basic' },
          components: [{ id: 'component-thingtime-button-solid', thingtime: ['component'], visibility: 'public', crystal: { name: 'Solid Button', componentKey: 'thingtime-button-solid', args: [], render: {} } }]
        }
      }
    ]
  }),
  endpoint({
    id: 'webpages-suites-install',
    contractVersion: '1.6.0',
    featureVersion: '1.6.0',
    group: 'webpages',
    title: 'Install a behaviour suite or app suite',
    endpoint: '/api/v1/webpages/suites/install',
    notes: [BUILDER_FAST_PAGES_NOTE],
    summary: 'Installs (or re-installs) one suite — schemas, components, actions, sample data, and every page — into the caller’s own things in one idempotent request.',
    detail:
      '1.5.0 adds the agent-tasks installable suite: private task, todo and progress Data Things, editable Components and Actions, and links to the desktop browser adapter. Browser claims and network enforcement remain device operations and require the desktop agent-browser capability. ' +
      '1.4.0 adds the media-tools suite: editable local WebCodecs conversion programs with selected-file input, resize, MP4/WebM encoding, progress/cancel, preview, host download and a saved-component Action. No video bytes are uploaded or persisted by conversion; device codec support is required. ' +
      'JSON Action inputs accept bounded JSON values; form controls decode their JSON text before transport. Literal strings are never reparsed by the API. JSON defaults preserve arrays, objects and null; input references remain inert data. Resolved defaults and nested calls obey the input byte budget. The Web standards workbench can save the edited program and current inputs as a private reusable Component through its authored browser Action. ' +
      'Web standards adds the web-standards installable suite, pure webstandards.browse/component expressions and the reusable tt-web-platform declarative document/CSS/JavaScript runtime. Runtime execution is isolated from account data; inventory provenance and incomplete-demo coverage are explicit. ' +
      'Version 1.1 adds site-forms and catalog-records suites, native form fields, and versioned interactive controls. ' +
      'Site forms and catalog records create private Things; external effects require a configured integration Action. ' +
      'Optional onlyMissing: true preserves all existing parts while installing absent dependencies. Installed page component references bind to the caller’s concrete component ids. ' +
      'A suite is an installable program bundle (schemas/behaviourSuites): schema things, ttAction-bound component ' +
      'things, action things, sample data things, and one or more builder pages. App suites (Pokeworld, StarsAlign) are ' +
      'multi-page suites whose pages link to each other by pageKey. This endpoint writes the OWN-mode bundle through the ' +
      'ordinary create/update utils as the caller — the same things the part-by-part client install creates — but ' +
      'IDEMPOTENTLY: each part has a stable key inside the caller’s things (schema name, componentKey, actionKey, ' +
      'pageKey, sample stamp), so a second call updates the existing copy in place instead of duplicating it, and sample ' +
      'data is seeded once and never clobbered. Pages keep their pageKey, which is what makes /p/<pageKey> resolve the ' +
      'caller’s copy ahead of the seeded one. Session-only, like actions.run: an install creates programs the caller ' +
      'will run as themselves; delegated controls on the installed pages resolve owner-only.',
    auth: {
      mode: 'session',
      description: 'A signed-in session. App tokens and personal access tokens are refused — installing programs is a first-party act.'
    },
    methods: ['POST'],
    steps: [
      'POST { key } where key is a suite key from GET /api/v1/webpages/demos (suites[].key).',
      'Read created / updated counts, the per-part id maps (schemaIds, componentIds, actionIds, pageIds, dataIds), and entryPageKey.',
      'Open /p/<entryPageKey> — the resolver now answers with the caller’s own copy; every control runs their own programs.',
      'Call again after the catalog changes to refresh the copy in place (data things are never touched).',
      'Handle 401 signed out, 404 for an unknown key, 422 when a part refuses to save (the message names the part), 429 when rate-limited (12/min).'
    ],
    requestExamples: [
      { name: 'Install Pokeworld', description: 'Every page, control, and program of the game into your things.', method: 'POST', body: { key: 'pokeworld' } },
      { name: 'Install missing site form dependencies', description: 'Preserves customized Actions and controls.', method: 'POST', body: { key: 'site-forms', onlyMissing: true } },
      { name: 'Install the guestbook demo suite', description: 'A single-page behaviour suite.', method: 'POST', body: { key: 'guestbook' } }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Installed (first call).',
        body: {
          ok: true,
          suite: 'pokeworld',
          title: 'Pokeworld',
          created: 31,
          updated: 0,
          schemaIds: { trainer: 'a1b2…' },
          componentIds: { map: 'c3d4…' },
          actionIds: { move: 'e5f6…' },
          pageIds: { play: 'g7h8…' },
          dataIds: [],
          entryPageId: 'g7h8…',
          entryPageKey: 'pokeworld'
        }
      },
      { status: 200, description: 'Re-installed after a catalog update — refreshed in place.', body: { ok: true, suite: 'pokeworld', title: 'Pokeworld', created: 0, updated: 4, schemaIds: {}, componentIds: {}, actionIds: {}, pageIds: {}, dataIds: [], entryPageId: 'g7h8…', entryPageKey: 'pokeworld' } },
      { status: 404, description: 'Unknown suite.', body: { ok: false, error: 'No suite matches "nope"' } }
    ]
  }),
  endpoint({
    id: 'admin-components-seed',
    group: 'admin',
    title: 'Seed component library',
    endpoint: '/api/v1/admin/components/seed',
    summary: 'Upserts a batch of components-db definitions as system-owned public component things.',
    detail:
      'The write path that mirrors the repo’s components-db folder database into things: each definition ' +
      'becomes (or refreshes) a system-owned public component thing with deterministic shareId component-<slug> ' +
      '(the prefix is reserved against squatters), storageClass "control", acl ["tt:all"], and a hashed ' +
      'component:<slug> uniqueKey. Crystals pass validateThingtimeCrystal(["component"]) — the exact write gate ' +
      'user components clear — so seeded and user-authored components share one grammar. Idempotent and ' +
      'self-healing: re-runs leave matching docs unchanged, refresh drifted crystals/tags in place, and skip ' +
      '(never touch) foreign docs squatting a destination id. GET returns the seed census without writing.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist): anonymous callers get 401, signed-in non-admins 403.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'POST { components: [definition, …] } with at most 100 definitions per call.',
      'Each definition needs slug, name, library, category, args, and a render template.',
      'Read created/refreshed/unchanged/skipped and notes for per-slug outcomes.',
      'GET the same path for { totalSeeded } to check progress without writing.',
      'Handle 401/403 for non-admins and 429 when the fail-closed rate limit trips.'
    ],
    requestExamples: [
      {
        name: 'Seed a batch',
        description: 'Upsert two library components.',
        method: 'POST',
        body: {
          components: [
            {
              slug: 'thingtime-button-solid',
              name: 'Solid Button',
              library: 'thingtime',
              category: 'buttons',
              description: 'Filled primary action button in the Thingtime house style.',
              args: [{ name: 'label', type: 'string', default: 'Get started' }],
              render: { tag: 'button', props: {}, children: ['{label}'] }
            }
          ]
        }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Seed report returned.',
        body: { ok: true, received: 1, created: 1, refreshed: 0, unchanged: 0, skipped: 0, notes: [], totalSeeded: 1 }
      }
    ]
  }),
  endpoint({
    id: 'admin-webpages-seed-demos',
    contractVersion: '1.2.0',
    featureVersion: '1.2.0',
    group: 'admin',
    title: 'Seed the builder demo library',
    endpoint: '/api/v1/admin/webpages/seed-demos',
    summary: 'Upserts every builder demo page and every behaviour-suite part (schemas, components, actions, data, pages) as system-owned public things.',
    detail:
      'Optional POST query catalog=integrations seeds only the integration library: one index, one page per provider, one page and component per example. It returns the ordinary seed report without suites; GET remains the general census: totalSeeded includes integration pages, while demosSeeded and suitesSeeded count only their respective catalogues. Unknown catalog values return 400. No keys or live output are stored. ' +
      'The write path for the builder demo library: the deterministic schemas/webpageDemos catalog seeds one ' +
      'system-owned webpage thing per demo (shareId webpage-demo-<slug>, reserved prefix, pageKey demo-<slug>, ' +
      'tags webpage/demo/<family>/<kind>), and the schemas/behaviourSuites catalog seeds every suite part — ' +
      'schema-demo-<suite>-<key>, component-demo-<suite>-<key> (ttAction-bound controls), ' +
      'action-demo-<suite>-<key> (programs whose schema refs are the seeded schema ids and whose child refs are ' +
      'the seeded action ids), data-demo-<suite>-<n> (stamped schema/schemaId like executor-minted things), and ' +
      'webpage-demo-suite-<suite>. All carry storageClass "control", acl ["tt:all"], and per-kind hashed ' +
      'uniqueKeys — the same envelope and reconciling upsert as the site-page seed. Every crystal passes its ' +
      'kind’s validateThingtimeCrystal gate, the exact gate user things clear. Idempotent and self-healing: ' +
      're-runs leave matching docs unchanged, refresh drifted crystals/tags in place, and skip (never touch) ' +
      'foreign docs squatting a destination id. Once seeded, every demo opens at /p/ and in the builder (edits ' +
      'fork), suite parts are browsable on /schemas, /components and /actions, and a signed-in viewer can run a ' +
      'seeded action from its /actions page (it mints THEIR data things). The report sums both passes and ' +
      'carries the suite pass as `suites`. GET returns the seed census (site + demo + suite counts) without writing.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist): anonymous callers get 401, signed-in non-admins 403.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'POST with an empty body — the demo catalog is server-side and deterministic.',
      'Use ?catalog=integrations to prepare the integration builder hierarchy independently; negotiate api.admin-webpages-seed-demos >=1.2.0 first.',
      'Read created/refreshed/unchanged/skipped and notes for per-slug outcomes.',
      'GET the same path for { totalSeeded, siteSeeded, demosSeeded, demosTotal, suitesSeeded, suitesTotal } to check the census without writing — the three seeded counts are disjoint, so a suite page counts once, under suitesSeeded.',
      'Re-run after the catalogs change — converges, never duplicates.',
      'Handle 401/403 for non-admins and 429 when the fail-closed rate limit trips.'
    ],
    requestExamples: [
      {
        name: 'Seed the demo library',
        description: 'Upsert every catalog demo.',
        method: 'POST',
        body: {}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Seed report returned.',
        body: {
          ok: true,
          received: 447,
          created: 447,
          refreshed: 0,
          unchanged: 0,
          skipped: 0,
          notes: [],
          totalSeeded: 364,
          suites: { ok: true, received: 125, created: 125, refreshed: 0, unchanged: 0, skipped: 0, notes: [], totalSeeded: 364 }
        }
      }
    ]
  }),
  endpoint({
    id: 'admin-webpages-seed',
    contractVersion: '1.1.0',
    group: 'admin',
    title: 'Seed site webpages',
    endpoint: '/api/v1/admin/webpages/seed',
    summary: 'Upserts the built-in site-page docs (one webpage thing per app route, native-block bodies) plus the site-global doc.',
    detail:
      'The write path that makes every built-in Thingtime route a block-based site: a deterministic server-side ' +
      'table seeds one system-owned webpage thing per app route (shareId webpage-route-<key>, the prefix is ' +
      'reserved against squatters) whose block list is the locked native block for that screen, plus the empty ' +
      'site-global doc (webpage-site-global). storageClass "control", acl ["tt:all"], hashed webpage:<slug> ' +
      'uniqueKeys. Crystals pass validateThingtimeCrystal(["webpage"]) — the exact write gate user pages clear. ' +
      'Idempotent and self-healing: re-runs leave matching docs unchanged, refresh drifted crystals/tags in ' +
      'place, and skip (never touch) foreign docs squatting a destination id. Viewers personalise site pages by ' +
      'saving their own webpage twin (same pageKey/siteRoute) through the builder — the seeds themselves never ' +
      'change per user. GET returns the seed census without writing.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist): anonymous callers get 401, signed-in non-admins 403.'
    },
    methods: ['GET', 'POST'],
    steps: [
      'POST with an empty body — the seed table is server-side and deterministic.',
      'Read created/refreshed/unchanged/skipped and notes for per-slug outcomes.',
      'GET the same path for { totalSeeded, siteSeeded, demosSeeded, demosTotal, suitesSeeded, suitesTotal } — totalSeeded counts every system webpage (site pages, the global doc, and demo-library pages), and the category counts cover site, demo and suite pages; totalSeeded also includes the separately seeded integration library.',
      'Re-run after adding routes to the seed table — converges, never duplicates.',
      'Handle 401/403 for non-admins and 429 when the fail-closed rate limit trips.'
    ],
    requestExamples: [
      {
        name: 'Seed the site pages',
        description: 'Upsert every built-in route doc + the global doc.',
        method: 'POST',
        body: {}
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Seed report returned.',
        body: { ok: true, received: 28, created: 28, refreshed: 0, unchanged: 0, skipped: 0, notes: [], totalSeeded: 28 }
      }
    ]
  }),
  endpoint({
    id: 'admin-migrations',
    group: 'admin',
    title: 'Migration status',
    endpoint: '/api/v1/admin/migrations',
    summary: 'Per-collection schema-version census, storage generations, and registered migrations with pending counts.',
    detail:
      'Every doc stores the root-level schemaVersion it was written at (docs without one count as version 1), and every ' +
      'collection lives in a versioned physical collection — logical `things` at version 2 is the physical collection ' +
      '`things_v2`. This endpoint reports how many docs sit at each version per collection, every physical collection ' +
      'generation on the server (current, stale, or ahead), any legacy collections adoption could not rename, and which ' +
      'registered migrations still have work to do.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist): anonymous callers get 401, signed-in non-admins 403.'
    },
    methods: ['GET'],
    steps: [
      'GET as an allowlisted admin.',
      'Read collections for the per-version doc census.',
      'Read generations for every physical collection and its stale/current status.',
      'Read migrations for pending counts per registered migration.',
      'Handle 401 for anonymous or non-admin callers.'
    ],
    requestExamples: [
      {
        name: 'Read migration status',
        description: 'Census of schema versions across collections.',
        method: 'GET'
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Status returned.',
        body: {
          ok: true,
          collections: [
            {
              collection: 'things',
              physical: 'things_v2',
              currentVersion: 2,
              total: 42,
              versions: { '1': 24, '2': 18 },
              pendingMigrations: ['things-v1-to-v2']
            }
          ],
          generations: [
            { collection: 'things', physical: 'things_v2', version: 2, docs: 42, current: true, stale: false },
            { collection: 'things', physical: 'things', version: null, docs: 42, current: false, stale: true }
          ],
          adoptionIssues: [],
          migrations: [{ id: 'things-v1-to-v2', collection: 'things', fromVersion: 1, toVersion: 2, destructive: false, pending: 24 }]
        }
      },
      {
        status: 401,
        description: 'Anonymous or non-admin caller.',
        body: { ok: false, error: 'Unauthorized' }
      }
    ]
  }),
	endpoint({
		id: 'admin-migrations-diagnostic',
		group: 'admin',
		title: 'Read migration diagnostic',
		endpoint: '/api/v1/admin/migrations/diagnostic',
		summary: 'Reads one short-lived, private error report created after a failed real migration run.',
		detail:
			'A failed real migration may create a protected, non-billable migration-diagnostic Thing after its lease is released. ' +
			'Pass its id to read a bounded snapshot of the error name, message, stack, standard codes, labels, and cause chain. Secret, ' +
			'credential, connection-string, and private-key patterns are irreversibly redacted. New v2 reports may also advertise value-free reveal descriptors for MongoDB ObjectIds supplied through an explicitly authored server-side error context; arbitrary error prose cannot grant reveal access. The raw values remain inside the protected envelope until the owning admin confirms their current password through /api/v1/things/reveal. Reads are pinned to Thingtime’s home database and require the same current ' +
			'admin account that ran the migration. Dry runs never create diagnostics; failed diagnostic persistence falls back to detail ' +
			'in the private migration response instead.',
		auth: {
			mode: 'session-or-bearer',
			description: 'Requires a current admin session and exact ownership of the diagnostic. Missing or inaccessible ids return 404.'
		},
		methods: ['GET'],
		steps: [
			'Copy diagnosticThingId from a failed real migration response.',
			'GET with id=<diagnosticThingId> as the same current admin.',
			'Render detail as plain text only; the server captures a closed field set and redacts sensitive text patterns.',
			'If revealables is non-empty, correlate its placeholders with detail and use the password-confirmed reveal endpoint one reference at a time.',
			'Treat 404 as expired, removed, or inaccessible without distinguishing those cases.'
		],
		requestExamples: [
			{
				name: 'Read error report',
				description: 'Open the durable report linked by the migration toast.',
				method: 'GET',
				query: { id: 'migration-diagnostic-89c5d4f2-b478-4aa1-b37d-755171dc3d90' }
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Private diagnostic returned.',
				body: {
					ok: true,
					diagnostic: {
						id: 'migration-diagnostic-89c5d4f2-b478-4aa1-b37d-755171dc3d90',
						migrationId: 'backfill-user-storage-accounting',
						status: 500,
						outcome: 'unknown',
						summary: 'Migration stopped before completion.',
						capturedAt: '2026-08-08T00:00:00.000Z',
						expiresAt: '2026-09-07T00:00:00.000Z',
						detail: '{\n  "name": "MongoServerError"\n}',
						redactions: 1,
						truncated: false,
						revealables: [
							{
								reference: 'mongodb-object-id-1',
								kind: 'mongodb-object-id',
								label: 'MongoDB ObjectId #1',
								placeholder: '[redacted MongoDB ObjectId #1]'
							}
						]
					}
				}
			},
			{ status: 404, description: 'Expired, missing, or inaccessible.', body: { ok: false, error: 'Diagnostic not found' } }
		]
	}),
	endpoint({
		id: 'things-sensitive-reveal',
		group: 'things',
		title: 'Reveal one protected Thing value',
		endpoint: '/api/v1/things/reveal',
		summary: 'Password-confirms the current user, then reveals one allowlisted value from a protected Thing.',
		detail:
			'This is a closed-codec reveal boundary, not a generic secure-field reader. The caller supplies only a Thing id, an opaque reference advertised by that Thing’s dedicated reader, and the current account password. ' +
			'Thingtime repeats live-session and password verification on every request, applies a non-configurable fail-closed attempt limit, and returns one value with private no-store headers. The first provider supports current-owner admin migration diagnostics and MongoDB ObjectIds only. ' +
			'Passwords, authorization values, tokens, credentials, connection strings, arbitrary secure Binary fields, and ambiguous 24-hex strings are never retained for reveal. The fixed five-request window counts every confirmation request, including successful reveals.',
		auth: {
			mode: 'session-or-bearer',
			description:
				'Requires a full live account session (app, sandbox, and PAT sessions do not resolve here), the current password, and provider-specific authorization. Migration diagnostics require the same owning admin.'
		},
		methods: ['POST'],
		steps: [
			'Read the protected Thing through its dedicated endpoint and choose one returned revealables reference.',
			'POST thingId, reference, and the current account password as same-origin application/json.',
			'Use the returned value transiently; do not persist it in browser storage or a URL.',
			'Repeat password confirmation for every later reveal.'
		],
		requestExamples: [
			{
				name: 'Reveal one migration ObjectId',
				description: 'Confirm the current password for this single lookup.',
				method: 'POST',
				body: {
					thingId: 'migration-diagnostic-89c5d4f2-b478-4aa1-b37d-755171dc3d90',
					reference: 'mongodb-object-id-1',
					password: '<current password>'
				}
			}
		],
		responseExamples: [
			{
				status: 200,
				description: 'Exactly one approved value returned.',
				body: {
					ok: true,
					reveal: { reference: 'mongodb-object-id-1', kind: 'mongodb-object-id', value: '507f1f77bcf86cd799439011' }
				}
			},
			{ status: 401, description: 'No full live account session.', body: { ok: false, error: 'Unauthorized' } },
			{ status: 401, description: 'Current-password confirmation failed.', body: { ok: false, error: 'Password confirmation failed' } },
			{ status: 404, description: 'Missing, expired, inaccessible, or unknown reference.', body: { ok: false, error: 'Sensitive value not found' } },
			{
				status: 429,
				description: 'The fixed confirmation-request ceiling was reached.',
				body: { ok: false, error: 'Too many reveal confirmation attempts' }
			},
			{
				status: 503,
				description: 'The rate limiter, password verifier, or protected reader is temporarily unavailable.',
				body: { ok: false, error: 'Sensitive reveal is temporarily unavailable' }
			}
		],
		notes: [
			'Content-Type must be application/json. Browser requests with a cross-origin Origin header are rejected.',
			'No confirmation cookie, token, or grace period is issued; each reveal request includes and verifies the password again.',
			'Every success and error response, including unsupported GET/HEAD and oversized-body errors, is private and no-store.'
		]
	}),
  endpoint({
    id: 'admin-migrations-run',
    group: 'admin',
    title: 'Run migration',
    endpoint: '/api/v1/admin/migrations/run',
    summary: 'Runs (or dry-runs) a registered schema-version migration.',
    detail:
      'Migrations are idempotent, so re-running after a partial failure only touches what is left. The things v1→v2 ' +
      'migration explodes embedded comments/reactions into standalone things, converts share posts to thingtime ' +
      '["post","share"], moves post payloads under crystal, and stamps schemaVersion; the other collections stamp the ' +
      'version they already conform to. merge-legacy-collections folds leftover unversioned collections into their ' +
      'versioned successors, and drop-stale-collection-generations removes superseded physical collections — that one ' +
			'is destructive and additionally requires confirm: true on the non-dry run. Failed real runs may return a private ' +
			'diagnosticThingId for the same admin to open at /thing/:id; failed dry runs never create diagnostics and instead return ' +
			'bounded redacted adminDetail inline.',
    auth: {
      mode: 'session-or-bearer',
      description: 'Admin-only (meta.admin flag or the ADMIN_USERNAMES env allowlist): anonymous callers get 401, signed-in non-admins 403.'
    },
    methods: ['POST'],
    steps: [
      'POST the migration id from /api/v1/admin/migrations.',
      'Pass dryRun: true first to see matched counts without writing.',
      'Pass confirm: true when running a destructive migration for real.',
      'Read the report for matched, migrated, created, skipped, and notes.',
			'On failure, open diagnosticThingId as the same admin, or render adminDetail when persistence was skipped or unavailable.',
      'Handle 401 non-admin callers and 404 unknown migration ids.'
    ],
    requestExamples: [
      {
        name: 'Dry-run the things migration',
        description: 'Count what the unified-thing migration would touch.',
        method: 'POST',
        body: { migration: 'things-v1-to-v2', dryRun: true }
      },
      {
        name: 'Run the things migration',
        description: 'Migrate v1 posts to unified v2 things.',
        method: 'POST',
        body: { migration: 'things-v1-to-v2' }
      }
    ],
    responseExamples: [
      {
        status: 200,
        description: 'Migration report returned.',
        body: {
          ok: true,
          migration: 'things-v1-to-v2',
          report: { dryRun: false, matched: 24, migrated: 24, created: 28, skipped: 0, notes: [] }
        }
      },
			{
				status: 500,
				description: 'Real run failed; a private diagnostic was saved after the migration lease was released.',
				body: {
					ok: false,
					error:
						'Migration backfill-user-storage-accounting stopped before completion: MongoServerError (224). Refresh migration status before retrying.',
					outcome: 'unknown',
					diagnosticThingId: 'migration-diagnostic-89c5d4f2-b478-4aa1-b37d-755171dc3d90'
				}
			},
      {
        status: 404,
        description: 'Unknown migration id.',
        body: { ok: false, error: 'Unknown migration' }
      }
    ]
  })
];

const normaliseApiPath = (input: string) => {
  const raw = String(input || '').trim();
  const pathname = raw.includes('://') ? new URL(raw).pathname : raw.split('?')[0].split('#')[0];
  let path = pathname.replace(/^\/+|\/+$/g, '');

  if (!path.startsWith('api/')) {
    path = `api/${path}`;
  }

  path = `/${path}`;

  if (path.endsWith('-docs')) {
    path = path.slice(0, -'-docs'.length);
  }

  return path;
};

const apiDocMap = new Map(apiEndpointDocs.map((doc) => [normaliseApiPath(doc.endpoint), doc]));

export const getApiDocByPath = (path: string) => apiDocMap.get(normaliseApiPath(path)) || null;

export const apiV1RouteKeys = apiEndpointDocs.filter((doc) => doc.endpoint.startsWith('/api/v1/')).map((doc) => doc.endpoint.replace(/^\/api\//, ''));

export const apiV1DocsRouteKeys = apiV1RouteKeys.map((route) => `${route}-docs`);

const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;

const compactJson = (value: unknown) => JSON.stringify(value);

const prettyJson = (value: unknown) => JSON.stringify(value, null, 2);

const makeUrl = (origin: string, endpointPath: string, query?: ApiRequestExample['query']) => {
  const url = new URL(endpointPath, origin || 'https://thingtime.com');

  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== null && value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  });

  return url.toString();
};

const shouldIncludeAuthHeader = (mode: ApiAuthMode) => mode === 'bearer' || mode === 'session-or-bearer' || mode === 'optional';

const buildHeaders = (doc: ApiEndpointDoc, hasBody: boolean) => {
  const headers: Record<string, string> = {
    Accept: 'application/json'
  };

  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  if (shouldIncludeAuthHeader(doc.auth.mode)) {
    headers.Authorization = 'Bearer YOUR_THINGTIME_TOKEN';
  }

  return headers;
};

const primaryRequestExample = (doc: ApiEndpointDoc): ApiRequestExample =>
  doc.requestExamples[0] || {
    name: doc.title,
    description: doc.summary,
    method: doc.methods[0]
  };

export const buildPlatformExamples = (doc: ApiEndpointDoc, origin = 'https://thingtime.com'): ApiPlatformExamples => {
  const example = primaryRequestExample(doc);
  const method = example.method || doc.methods[0];
  const hasBody = example.body !== undefined;
  const url = makeUrl(origin, doc.endpoint, example.query);
  const headers = buildHeaders(doc, hasBody);
  const jsonBody = hasBody ? compactJson(example.body) : '';
  const prettyBody = hasBody ? prettyJson(example.body) : '';
  const headerEntries = Object.entries(headers);

  const curlLines = [`curl -X ${method} ${shellQuote(url)}`];
  headerEntries.forEach(([key, value]) => curlLines.push(`  -H ${shellQuote(`${key}: ${value}`)}`));
  if (hasBody) curlLines.push(`  --data ${shellQuote(jsonBody)}`);

  const wgetLines = [`wget --method=${method}`];
  headerEntries.forEach(([key, value]) => wgetLines.push(`  --header=${shellQuote(`${key}: ${value}`)}`));
  if (hasBody) wgetLines.push(`  --body-data=${shellQuote(jsonBody)}`);
  wgetLines.push(`  -O - ${shellQuote(url)}`);

  const node = [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: ${JSON.stringify(method)},`,
    `  headers: ${prettyJson(headers).replace(/\n/g, '\n  ')}${hasBody ? ',' : ''}`,
    ...(hasBody ? [`  body: JSON.stringify(${prettyBody.replace(/\n/g, '\n  ')})`] : []),
    '});',
    '',
    'if (!response.ok) {',
    '  throw new Error("Thingtime API failed: " + response.status);',
    '}',
    '',
    'console.log(await response.json());'
  ].join('\n');

  const pythonHeaders = prettyJson(headers)
    .replace(/\btrue\b/g, 'True')
    .replace(/\bfalse\b/g, 'False')
    .replace(/\bnull\b/g, 'None');
  const python = [
    'import json',
    'from urllib import request',
    '',
    ...(hasBody ? [`payload = ${prettyBody}`, ''] : []),
    `req = request.Request(`,
    `    ${JSON.stringify(url)},`,
    ...(hasBody ? ['    data=json.dumps(payload).encode("utf-8"),'] : []),
    `    method=${JSON.stringify(method)},`,
    `    headers=${pythonHeaders.replace(/\n/g, '\n    ')}`,
    ')',
    '',
    'with request.urlopen(req) as response:',
    '    print(response.read().decode("utf-8"))'
  ].join('\n');

  const rubyHeaders = ['{', ...headerEntries.map(([key, value]) => `  ${JSON.stringify(key)} => ${JSON.stringify(value)}`), '}'].join('\n');
  const ruby = [
    "require 'json'",
    "require 'net/http'",
    "require 'uri'",
    '',
    ...(hasBody ? [`payload = JSON.parse(<<~JSON)`, prettyBody, 'JSON', ''] : []),
    `uri = URI(${JSON.stringify(url)})`,
    `request = Net::HTTP::${method.charAt(0) + method.slice(1).toLowerCase()}.new(uri)`,
    `${rubyHeaders}.each { |key, value| request[key] = value }`,
    ...(hasBody ? ['request.body = payload.to_json'] : []),
    '',
    'response = Net::HTTP.start(uri.hostname, uri.port, use_ssl: uri.scheme == "https") do |http|',
    '  http.request(request)',
    'end',
    '',
    'puts response.body'
  ].join('\n');

  return {
    curl: curlLines.join(' \\\n'),
    wget: wgetLines.join(' \\\n'),
    node,
    python,
    ruby
  };
};

export const serializeApiDoc = (doc: ApiEndpointDoc, origin = 'https://thingtime.com'): SerializedApiEndpointDoc => ({
  ...doc,
  platformExamples: buildPlatformExamples(doc, origin)
});

export const createApiDocPayload = (doc: ApiEndpointDoc, origin?: string) => ({
  ok: true,
  docs: serializeApiDoc(doc, origin)
});
