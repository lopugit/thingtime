// Personal-access-token scope catalog — a PURE module (no Mongo/server
// imports) so both the server enforcement path (auth/patTokens.ts) and the
// Settings token-minter permissions selector import the same source of truth.
// Path semantics mirror apps/scopes.ts: a scope is a dot path and an ancestor
// covers every descendant ('things' covers 'things.create').

export type PatScopeDescriptor = {
  id: string; // dot path, e.g. 'things.create' — ancestors cover descendants
  title: string;
  description: string;
  emoji: string;
  // Feature capability shared 1:1 with the "Login with Thingtime" app catalog
  // under the SAME id (apps/scopes.ts derives its entry from this one). Like
  // the app catalog's exact leaves, a capability is never covered by an
  // ancestor: only the literal grant admits it. Routes enforce it through
  // auth/scopedUser.ts getScopedActor, which accepts sessions, app tokens and
  // PATs covering the scope. Non-capability scopes are the account surface
  // apps receive as `account.<id>`.
  capability?: true;
};

// The catalog — ordered as every token-creation screen lists them: Settings →
// Token minter, the agent-request approval popup, the MCP connection page and
// (for capabilities) the app consent screen. Extending the surface = adding an
// entry here plus a gate in the route that serves it (resolveThingsActor for
// the Things family, getScopedActor for capabilities). Every screen picks the
// new entry up from this catalog; keep them mirrored (AI_ALL.md, "Mirror
// permission changes into every token-creation screen").
export const PAT_SCOPE_CATALOG: PatScopeDescriptor[] = [
  {
    id: 'agents.report',
    title: 'Private agent reporting',
    description: 'Create a task Character, share selected private workspace items with it, and save task reports and coordination posts. General account and Things access stays separate.',
    emoji: '📋'
  },
  {
    id: 'things',
    title: 'Full things access',
    description: 'Everything below — read, create, update, delete, comment, react, save, share.',
    emoji: '🗝️'
  },
  {
    id: 'things.read',
    title: 'Read & scan',
    description: 'List, get, search and browse your things, feed, and recent reactions.',
    emoji: '🔍'
  },
  {
    id: 'things.create',
    title: 'Create',
    description: 'Push new things — posts, data things, anything with a crystal.',
    emoji: '✨'
  },
  {
    id: 'things.update',
    title: 'Update',
    description: 'Edit existing things (PATCH). Upserts (PUT) also need Create.',
    emoji: '✏️'
  },
  {
    id: 'things.delete',
    title: 'Delete',
    description: 'Delete owned things.',
    emoji: '🗑️'
  },
  {
    id: 'things.comment',
    title: 'Comment',
    description: 'Comment on visible things.',
    emoji: '💬'
  },
  {
    id: 'things.react',
    title: 'React',
    description: 'Add and remove reactions.',
    emoji: '❤️'
  },
  {
    id: 'things.save',
    title: 'Save',
    description: 'Toggle library saves on visible things.',
    emoji: '🔖'
  },
  {
    id: 'things.vote',
    title: 'Vote',
    description: 'Cast, move, or remove poll votes on visible polls.',
    emoji: '🗳️'
  },
  {
    id: 'things.updown',
    title: 'Upvote / downvote',
    description: 'Upvote, downvote, or clear your vote on visible posts and comments.',
    emoji: '🔼'
  },
  {
    id: 'things.share',
    title: 'Share',
    description: 'Repost visible things as shares.',
    emoji: '📣'
  },
  {
    id: 'actions.run',
    title: 'Run actions',
    description: 'Run actions as you, including their declared writes, external calls, and usage costs.',
    emoji: '⚡',
    capability: true
  },
  {
    id: 'lopu.chat',
    title: 'Chat with Lopu',
    description: 'Read, create, edit, and delete Lopu conversations and send messages using your account’s AI allowance. Includes the Lopu HTTP client (/api/v1/lopu/network).',
    emoji: '💬',
    capability: true
  },
  {
    id: 'lopu.voice',
    title: 'Lopu voice and transcription',
    description: 'Start voice sessions and send speech for transcription or replies using your AI allowance.',
    emoji: '🎙️',
    capability: true
  },
  {
    id: 'lopu.recordings',
    title: 'Save and process recordings',
    description: 'Read recordings, manage recording automation and todos, and request processing. Uploading audio also requires Create Things.',
    emoji: '📼',
    capability: true
  }
];

const CATALOG_BY_ID = new Map(PAT_SCOPE_CATALOG.map((scope) => [scope.id, scope]));

export const PAT_SCOPE_IDS = PAT_SCOPE_CATALOG.map((scope) => scope.id);

/** Account-surface scopes apps receive as `account.<id>` (everything but capabilities). */
export const PAT_ACCOUNT_SCOPE_CATALOG = PAT_SCOPE_CATALOG.filter((scope) => !scope.capability);
/** Feature capabilities shared under the same id with the app consent catalog. */
export const PAT_CAPABILITY_SCOPE_CATALOG = PAT_SCOPE_CATALOG.filter((scope) => scope.capability);
const CAPABILITY_SCOPE_IDS = new Set(PAT_CAPABILITY_SCOPE_CATALOG.map((scope) => scope.id));

// Visibility restriction — WHICH audience of things the token may see and
// touch, orthogonal to the verb scopes above and to the onlyCreatedThings
// sandbox. 'public' fences the token to things whose (inherit-resolved) acl
// is world-visible (tt:all); 'private' fences it to everything that is NOT
// public (owner-only, circles, specific grants — hidden included); 'hidden'
// fences it to ONLY hidden link-key things (acl tt:hidden — its creates
// default to hidden and mint their secret link); 'all' (the default, and
// what legacy tokens without the field mean) is unrestricted.
export type PatVisibilityMode = 'all' | 'public' | 'private' | 'hidden';

export type PatVisibilityDescriptor = {
  id: PatVisibilityMode;
  title: string;
  description: string;
  emoji: string;
};

// Ordered as the settings visibility selector lists them.
export const PAT_VISIBILITY_CATALOG: PatVisibilityDescriptor[] = [
  {
    id: 'all',
    title: 'Public & private',
    description: 'No audience fence — the token reaches everything its permissions allow.',
    emoji: '🌗'
  },
  {
    id: 'public',
    title: 'Public only',
    description: 'Only world-visible things — your private things stay invisible and untouchable to this token.',
    emoji: '🌐'
  },
  {
    id: 'private',
    title: 'Private only',
    description: 'Only non-public things — the token cannot see, create, or engage with anything public.',
    emoji: '🔒'
  },
  {
    id: 'hidden',
    title: 'Hidden only',
    description: 'Only hidden link-key things — everything it creates is born hidden with a secret link, and nothing else exists to it.',
    emoji: '🕵️'
  }
];

export const isKnownPatVisibility = (value: unknown): value is PatVisibilityMode =>
  value === 'all' || value === 'public' || value === 'private' || value === 'hidden';

export const isKnownPatScope = (value: unknown): value is string =>
  typeof value === 'string' && CATALOG_BY_ID.has(value);

// One scope covering one path: exact match or ancestor ('things' covers
// 'things.create').
const coversPath = (scope: string, path: string): boolean =>
  scope === path || path.startsWith(`${scope}.`);

// Capabilities are exact: only the literal grant covers them.
export const patScopeCovers = (granted: string[], path: string): boolean =>
  CAPABILITY_SCOPE_IDS.has(path) ? granted.includes(path) : granted.some((scope) => coversPath(scope, path));

// ── Selection helpers shared by every token-creation screen ────────────────
// Every screen offers the whole catalog as independent tick boxes. A parent
// ('things') ticks all of its descendants; unticking one descendant while the
// parent is granted expands the parent into its remaining leaves. Scopes in
// other families are never touched by a toggle elsewhere in the tree.

const catalogDescendants = (id: string): string[] =>
  CAPABILITY_SCOPE_IDS.has(id) ? [] : PAT_SCOPE_IDS.filter((other) => other !== id && other.startsWith(`${id}.`));

/** Canonical order, no duplicates, no unknown ids, no leaf already covered by a granted parent. */
export const normalizePatScopes = (scopes: readonly unknown[]): string[] => {
  const known = new Set(scopes.filter(isKnownPatScope));
  return PAT_SCOPE_IDS.filter((id) => known.has(id) && !PAT_SCOPE_IDS.some((other) => other !== id && known.has(other) && !CAPABILITY_SCOPE_IDS.has(id) && id.startsWith(`${other}.`)));
};

/** Is this catalog entry granted (directly or through a parent)? */
export const patScopeSelected = (scopes: readonly string[], id: string): boolean => patScopeCovers([...scopes], id);

/** Tick or untick one catalog entry. */
export const togglePatScope = (scopes: readonly string[], id: string, selected = !patScopeSelected(scopes, id)): string[] => {
  if (!isKnownPatScope(id)) return normalizePatScopes(scopes);
  const descendants = catalogDescendants(id);
  if (selected) return normalizePatScopes([...scopes.filter((scope) => !descendants.includes(scope)), id]);
  // Expand any granted parent into its leaves first, then drop the entry and its subtree.
  const expanded = scopes.flatMap((scope) => (scope !== id && !CAPABILITY_SCOPE_IDS.has(id) && id.startsWith(`${scope}.`) ? [scope, ...catalogDescendants(scope)] : [scope]));
  const parents = new Set(PAT_SCOPE_IDS.filter((other) => other !== id && !CAPABILITY_SCOPE_IDS.has(id) && id.startsWith(`${other}.`)));
  return normalizePatScopes(expanded.filter((scope) => scope !== id && !descendants.includes(scope) && !parents.has(scope)));
};

/** "Select all" — every top-level catalog entry (a parent stands for its subtree). */
export const ALL_PAT_SCOPES: readonly string[] = normalizePatScopes(PAT_SCOPE_IDS);

/** True when the selection grants an exact capability (Lopu, Actions) — those act as the
 * account and are not narrowed by the Things fences or the audience fence. */
export const patScopesIncludeCapability = (scopes: readonly string[]): boolean => scopes.some((scope) => CAPABILITY_SCOPE_IDS.has(scope));

// ── Audience as tick boxes ──────────────────────────────────────────────────
// The stored fence stays one PatVisibilityMode; screens offer it as boxes:
// Public + Private = 'all', Public = 'public', Private = 'private', and
// "Hidden link things only" = 'hidden' (which excludes the other two, because
// private already includes hidden things).
export type PatAudience = 'public' | 'private' | 'hidden';
export type PatAudienceDescriptor = { id: PatAudience; title: string; description: string; emoji: string };
export const PAT_AUDIENCE_CATALOG: PatAudienceDescriptor[] = [
  { id: 'public', title: 'Public things', description: 'World-visible things.', emoji: '🌐' },
  { id: 'private', title: 'Private things', description: 'Everything that is not public — owner-only, circles, specific grants and hidden link things.', emoji: '🔒' },
  { id: 'hidden', title: 'Hidden link things only', description: 'Only hidden link-key things. Everything it creates is born hidden with a secret link.', emoji: '🕵️' }
];

export const patAudiencesOfVisibility = (visibility: unknown): PatAudience[] =>
  visibility === 'public' ? ['public'] : visibility === 'private' ? ['private'] : visibility === 'hidden' ? ['hidden'] : ['public', 'private'];

/** Toggle one audience box. Returns null when the change would leave no audience at all. */
export const togglePatAudience = (visibility: unknown, audience: PatAudience): PatVisibilityMode | null => {
  const current = new Set(patAudiencesOfVisibility(visibility));
  if (audience === 'hidden') return current.has('hidden') ? 'all' : 'hidden';
  current.delete('hidden');
  if (current.has(audience)) current.delete(audience); else current.add(audience);
  if (current.has('public') && current.has('private')) return 'all';
  if (current.has('public')) return 'public';
  if (current.has('private')) return 'private';
  return null;
};
