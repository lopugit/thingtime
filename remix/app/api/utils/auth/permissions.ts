// The permissions table — the ONE place a grantable permission is defined.
//
// Each row is one permission, database style: a unique key, its wording, and
// one column per screen that can grant it. Nothing else keeps a list:
//
//   token column → personal access tokens: Settings → Token minter, the
//                  agent-request approval popup, the MCP connection page and
//                  token request validation (auth/patScopes.ts derives
//                  PAT_SCOPE_CATALOG from it).
//   app column   → "Login with Thingtime" app consent and /api/v1/oauth/scopes
//                  (apps/scopes.ts derives APP_SCOPE_CATALOG from it).
//   share column → sharing one Thing: the audience picker (CustomAudienceModal),
//                  "Who can run this" (Actions/RunAccess.tsx) and "Choose
//                  what is included" (Sharing/ShareItems.tsx).
//
// Route guards only accept ids from this table (TokenPermissionId,
// CapabilityPermissionId), so a route cannot check a permission nobody can
// grant, and permissions.test.ts fails when a capability row gates nothing or
// a screen does not offer a row. To add a permission: add a row here and the
// guard in the route that serves it. Every screen picks it up.
//
// Pure module: no server imports, so the web screens bundle it too. It is
// code, not runtime-editable data, on purpose: a row only means something
// when a deployed guard enforces it, and editing permissions at runtime must
// never widen what an existing grant reaches.

export type PermissionAppKind = 'namespace' | 'field' | 'capability' | 'picker';

export type PermissionRow = {
  readonly key: string;
  readonly emoji?: string;
  readonly title: string;
  readonly description: string;
  /** Offered on token screens. Dot path; a parent covers its descendants unless capability. */
  readonly token?: {
    readonly id: string;
    /** Exact feature capability: only the literal grant admits it, never a parent or a broad grant. */
    readonly capability?: true;
  };
  /** Offered on "Login with Thingtime" app consent, under its own id. */
  readonly app?: {
    readonly id: string;
    readonly kind: PermissionAppKind;
    readonly title?: string;
    readonly description?: string;
    /** Cannot be withheld on the consent screen (the login identity). */
    readonly baseline?: true;
    /** Privacy-expanding leaf: an ancestor grant never covers it. */
    readonly exact?: true;
  };
  /** Offered when sharing one Thing with people or groups. Never a token or app grant. */
  readonly share?: {
    readonly id: 'read' | 'comment' | 'write' | 'run';
    readonly emoji: string;
    readonly label: string;
  };
};

// Order is display order on every screen (each screen keeps the rows it offers).
export const PERMISSIONS = [
  { key: 'agents.report',
    emoji: '📋',
    title: 'Private agent reporting',
    description: 'Create a task Character, share selected private workspace items with it, and save task reports and coordination posts. General account and Things access stays separate.',
    token: { id: 'agents.report' },
    app: { id: 'account.agents.report', kind: 'capability', title: 'Private agent reporting Things', description: 'Create a task Character, share selected private workspace items with it, and save task reports and coordination posts. General account and Things access stays separate. Applies to your account, beyond individually selected Things.' } },
  { key: 'agents.publish',
    emoji: '📎',
    title: 'Publish agent posts and files',
    description: 'Add posts with files as the task’s Character in the private subspace bound to that task. Also needs Private agent reporting. Files are stored under the Character’s own storage account, which has your account’s full allowance, so this can add to the storage you pay for. Uploads also need your account’s upload approval.',
    token: { id: 'agents.publish', capability: true },
    app: { id: 'agents.publish', kind: 'capability', exact: true } },
  { key: 'things',
    emoji: '🗝️',
    title: 'Full things access',
    description: 'Everything below — read, create, update, delete, comment, react, save, share.',
    token: { id: 'things' },
    app: { id: 'account.things', kind: 'capability', title: 'All Things — full access', description: 'Read, create, update, delete, comment, react, save, vote, and share Things in your account, including private Things.' } },
  { key: 'things.read',
    emoji: '🔍',
    title: 'Read & scan',
    description: 'List, get, search and browse your things, feed, and recent reactions.',
    token: { id: 'things.read' },
    app: { id: 'account.things.read', kind: 'capability', title: 'Read & scan Things', description: 'List, get, search and browse your things, feed, and recent reactions. Applies to your account, beyond individually selected Things.' },
    share: { id: 'read', emoji: '👁️', label: 'Read' } },
  { key: 'things.create',
    emoji: '✨',
    title: 'Create',
    description: 'Push new things — posts, data things, private file uploads, anything with a crystal.',
    token: { id: 'things.create' },
    app: { id: 'account.things.create', kind: 'capability', title: 'Create Things', description: 'Push new things — posts, data things, anything with a crystal. Applies to your account, beyond individually selected Things.' } },
  { key: 'things.update',
    emoji: '✏️',
    title: 'Update',
    description: 'Edit existing things (PATCH). Upserts (PUT) also need Create.',
    token: { id: 'things.update' },
    app: { id: 'account.things.update', kind: 'capability', title: 'Update Things', description: 'Edit existing things (PATCH). Upserts (PUT) also need Create. Applies to your account, beyond individually selected Things.' },
    share: { id: 'write', emoji: '✏️', label: 'Edit' } },
  { key: 'things.delete',
    emoji: '🗑️',
    title: 'Delete',
    description: 'Delete owned things.',
    token: { id: 'things.delete' },
    app: { id: 'account.things.delete', kind: 'capability', title: 'Delete Things', description: 'Delete owned things. Applies to your account, beyond individually selected Things.' } },
  { key: 'things.comment',
    emoji: '💬',
    title: 'Comment',
    description: 'Comment on visible things.',
    token: { id: 'things.comment' },
    app: { id: 'account.things.comment', kind: 'capability', title: 'Comment Things', description: 'Comment on visible things. Applies to your account, beyond individually selected Things.' },
    share: { id: 'comment', emoji: '💬', label: 'Comment' } },
  { key: 'things.react',
    emoji: '❤️',
    title: 'React',
    description: 'Add and remove reactions.',
    token: { id: 'things.react' },
    app: { id: 'account.things.react', kind: 'capability', title: 'React Things', description: 'Add and remove reactions. Applies to your account, beyond individually selected Things.' } },
  { key: 'things.save',
    emoji: '🔖',
    title: 'Save',
    description: 'Toggle library saves on visible things.',
    token: { id: 'things.save' },
    app: { id: 'account.things.save', kind: 'capability', title: 'Save Things', description: 'Toggle library saves on visible things. Applies to your account, beyond individually selected Things.' } },
  { key: 'things.vote',
    emoji: '🗳️',
    title: 'Vote',
    description: 'Cast, move, or remove poll votes on visible polls.',
    token: { id: 'things.vote' },
    app: { id: 'account.things.vote', kind: 'capability', title: 'Vote Things', description: 'Cast, move, or remove poll votes on visible polls. Applies to your account, beyond individually selected Things.' } },
  { key: 'things.updown',
    emoji: '🔼',
    title: 'Upvote / downvote',
    description: 'Upvote, downvote, or clear your vote on visible posts and comments.',
    token: { id: 'things.updown' },
    app: { id: 'account.things.updown', kind: 'capability', title: 'Upvote / downvote Things', description: 'Upvote, downvote, or clear your vote on visible posts and comments. Applies to your account, beyond individually selected Things.' } },
  { key: 'things.share',
    emoji: '📣',
    title: 'Share',
    description: 'Repost visible things as shares.',
    token: { id: 'things.share' },
    app: { id: 'account.things.share', kind: 'capability', title: 'Share Things', description: 'Repost visible things as shares. Applies to your account, beyond individually selected Things.' } },
  { key: 'actions.run',
    emoji: '⚡',
    title: 'Run actions',
    description: 'Run your actions as you, including their declared writes, external calls, and usage costs. An action that someone else made also needs the permissions it declares.',
    token: { id: 'actions.run', capability: true },
    app: { id: 'actions.run', kind: 'capability', exact: true },
    share: { id: 'run', emoji: '⚡', label: 'Run' } },
  { key: 'lopu.chat',
    emoji: '💬',
    title: 'Chat with Lopu',
    description: 'Read, create, edit, and delete every Lopu chat of your account, also when Lopu’s answer quotes a private Thing, and send messages using your account’s AI allowance. The limits of the token or app apply to chats too. Includes the Lopu HTTP client (/api/v1/lopu/network). Things need their own permissions: Lopu reads and changes only what this credential may.',
    token: { id: 'lopu.chat', capability: true },
    app: { id: 'lopu.chat', kind: 'capability', exact: true } },
  { key: 'lopu.voice',
    emoji: '🎙️',
    title: 'Lopu voice and transcription',
    description: 'Start voice sessions and send speech for transcription or replies using your AI allowance.',
    token: { id: 'lopu.voice', capability: true },
    app: { id: 'lopu.voice', kind: 'capability', exact: true } },
  { key: 'lopu.recordings',
    emoji: '📼',
    title: 'Save and process recordings',
    description: 'Read recordings, manage recording automation and todos, and request processing. Uploading audio also requires Create Things.',
    token: { id: 'lopu.recordings', capability: true },
    app: { id: 'lopu.recordings', kind: 'capability', exact: true } },
  // Token screens only: an app token has no name that its user chose, so its messages could not say who sent them.
  { key: 'notifications.send',
    emoji: '🔔',
    title: 'Send notifications to your own account',
    description: 'Save a notification for you and send it to your devices. It names this connection as the sender and never reaches another person. Your notification settings apply.',
    token: { id: 'notifications.send', capability: true } },
  { key: 'profile',
    title: 'Full public profile',
    description: 'Everything public on your profile — username, display name, avatar, bio, banner.',
    app: { id: 'profile', kind: 'namespace' } },
  { key: 'profile.username',
    title: 'Username',
    description: 'Your @username — the login identity itself.',
    app: { id: 'profile.username', kind: 'field', baseline: true } },
  { key: 'profile.displayName',
    title: 'Display name',
    description: 'The name shown on your profile.',
    app: { id: 'profile.displayName', kind: 'field' } },
  { key: 'profile.avatar',
    title: 'Avatar',
    description: 'Your profile picture.',
    app: { id: 'profile.avatar', kind: 'field' } },
  { key: 'profile.bio',
    title: 'Bio',
    description: 'The short bio on your profile.',
    app: { id: 'profile.bio', kind: 'field' } },
  { key: 'profile.banner',
    title: 'Banner',
    description: 'Your profile banner image.',
    app: { id: 'profile.banner', kind: 'field' } },
  { key: 'profile.birthday',
    title: 'Birthday',
    description: 'Your date of birth — private on Thingtime, shared only if you approve it here.',
    app: { id: 'profile.birthday', kind: 'field', exact: true } },
  { key: 'email',
    title: 'Email address',
    description: 'The email address on your Thingtime account.',
    app: { id: 'email', kind: 'field' } },
  { key: 'app-data',
    title: 'App storage',
    description: 'Store its own data for you in your Thingtime account — only its own, nothing else.',
    app: { id: 'app-data', kind: 'capability' } },
  { key: 'app-data.shared',
    title: 'Shared app storage',
    description: 'Other people using this app can see entries the app marks as shared — you opt in per entry; never other apps, never the public web.',
    app: { id: 'app-data.shared', kind: 'capability', exact: true } },
  { key: 'app.things-picker',
    title: 'Things you choose',
    description: 'Read-only access to specific things you hand-pick from your Thingtime — just those, nothing else.',
    app: { id: 'things', kind: 'picker' } }

] as const satisfies readonly PermissionRow[];

type Row = (typeof PERMISSIONS)[number];
/** Any id a personal access token can hold. */
export type TokenPermissionId = Extract<Row, { token: object }>['token']['id'];
/** Exact feature capabilities (Lopu, Actions): checked by auth/scopedUser.ts getScopedActor. */
export type CapabilityPermissionId = Extract<Row, { token: { capability: true } }>['token']['id'];
/** Any id an app grant can hold. */
export type AppPermissionId = Extract<Row, { app: object }>['app']['id'];

export const PERMISSION_ROWS: readonly PermissionRow[] = PERMISSIONS;

const shareWording = (id: NonNullable<PermissionRow['share']>['id']) => {
  const share = PERMISSION_ROWS.find((row) => row.share?.id === id)!.share!;
  return { label: `${share.emoji} ${share.label}` };
};
/** What an audience entry on any Thing can grant, weakest first. */
export const AUDIENCE_SHARE_OPTIONS = (['read', 'comment', 'write'] as const).map((id) => ({ id, ...shareWording(id) }));
/** Running an Action with its owner's authority: its own grant, implied by nothing above. */
export const RUN_SHARE_OPTION = { id: 'run' as const, ...shareWording('run') };
