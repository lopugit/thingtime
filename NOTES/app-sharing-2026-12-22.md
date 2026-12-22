# Sharing a Builder app with per-viewer data (2026-12-22)

Status: open question for the owner. Nothing here is built yet. Line numbers
were read from the `route-planner-redesign-optimize-ea9993` worktree on
22 December 2026; check them again before building.

## The request

Share a Builder app so another person can run it without being able to change
it. What they save goes to one "user data" folder of their own inside the app.
Things get Linux-style read, write and execute permissions, and Actions carry
execute.

A second use case arrived the same day, from the Agent overview task board:
share the board so people can read it, and control through roles who may
create a task and what each person may change on it. The owner's words:
"select what actual data and things you want to share when you're sharing a
parent thing" and "control via roles whether someone can make a new task and
what they can do on it now, on a granular level."

The two use cases need two run directions, and one general feature must cover
both:

- **Viewer data run** (Route Planner): the app is read-only and the visitor's
  writes go to a private folder of their own.
- **Delegated run** (task board): the owner grants execute on one exact Action
  over Things the owner selected. The server runs it with the owner's data
  authority limited to that selection and attributes the run to the visitor.
  It never reads the visitor's private data.

Requirements that follow from the board:

- Execute is granted per Action, so "may create a task" and "may change
  priority" are separate ticks. The server checks every run; hiding a button
  is not a permission.
- Sharing a parent includes nothing silently. The owner ticks which children,
  data and Actions are included and at what level. A folder's audience still
  does not leak into its contents unless the owner ticks an item.
- Roles are named sets of grants that the owner defines and gives to people or
  groups. Look at password vault sharing
  (`api/utils/passwords/vaults.ts`) and subspace roles (`subspaceCore.ts`,
  `ROLE_RANK`) before adding another role model.
- Existing Things keep their current access after the change.
- The board loads its rows through a browser Action, which runs only for its
  owner in a first-party session (`api/utils/actions/execute.ts:1048`), so a
  read grant alone does not show the board to other people.

## What exists today

Paths are under `remix/app/`.

**Audience levels**

- A Thing's `acl` gives a viewer `none`, `read`, `comment` or `write`, each
  including the one before (`schemas/registry.ts:337`, `:420`). There is no
  execute level.
- `/comment` and `/write` are suffixes on one person or group
  (`schemas/registry.ts:349`).
- Another person's edit needs `write` (`api/utils/things/things.ts:5937`).
  They cannot change audience, folder or token grants (`:5941`).
- The permissions table has `actions.run`
  (`api/utils/auth/permissions.ts:124`). It limits what a token or connected
  app may do. It is not a permission on a Thing.

**Shared Action runs**

- A visitor's run sends the page as `sharedRoot`. The server checks that the
  visitor can view it, then collects its stored references
  (`api/utils/actions/sharedComposition.ts:84`, `:97`).
- The run then drops the visitor's identity: `viewer = { id: '' }`
  (`api/utils/actions/execute.ts:1012`).
- It may only return, compute, fail, get, search, invoke and loop
  (`api/utils/actions/sharedCompositionCore.ts:55`). It cannot save.
- It uses the page owner's plan limits (`execute.ts:1038`) and writes no run
  record (`:1111`).
- So viewing a shared app already allows running its read-only Actions. Read
  and execute are not separate.

**Where app data lives**

- An Action's own-data search uses the runner's account (`execute.ts:758`),
  and created Things are private to that account by default (`:659`).
- A visitor can copy the app (`api/utils/actions/forkComposition.ts:32`). The
  copy runs as them but is separate from the original.
- Built-in suites install one private app folder per viewer, found by
  `suiteKey` (`api/utils/webpages/suites.ts:77`, `:92`). This covers only
  suites defined in code.
- Connected apps have storage per user and app, marked by a server-set `appId`
  (`api/utils/apps/namespace.ts:132`). Builder pages do not use it.
- Remembered page state is kept per viewer in the browser
  (`components/Builder/persistedPageState.ts:45`).

## The smallest missing primitives

1. **A per-viewer app data folder.** The server finds or creates one private
   folder from the signed-in viewer and the app root. The page never supplies
   the folder id. `ensureOwnedDataThing` (`things.ts:1925`) shows a repeatable
   server-side identity for Data Things; folders need their own version. The
   app root needs a definition, because `sharedRoot` is a page today, not the
   app folder.
2. **Execute, separate from read.** Extend the grammar in
   `schemas/registry.ts:261`, `:349` and `:420`. Check it where the run
   resolves its program (`execute.ts:203`) and where shared references are
   collected (`sharedComposition.ts:97`). It cannot simply be a new rank,
   because write need not imply execute. Keep `actions.run` as the token
   limit; both checks must pass.
3. **A consented run mode.** Add a third mode beside "own" and "shared" at
   `execute.ts:1012`. It keeps the viewer's identity but confines every read
   and write to their folder. `ActionOperationPolicy` (`execute.ts:101`) is
   the natural hook, with these gaps:
   - its search hook receives only schema and scope (`:698`), so it cannot
     narrow a search to a folder;
   - its create result has no folder field (`:101`);
   - `things.ensure` is refused under any policy (`:575`);
   - delete is checked as an update (`:825`).

## Security questions to settle first

- **Leaks through the page.** The author wrote both the program and the page.
  Results read as the viewer could leave through Action inputs, links or image
  addresses. See [the 18 December note](shared-page-viewer-reads-2026-12-18.md),
  which asks for a data-flow fence first.
- **Who can read the folder.** Proposed default: only the viewer. The app
  owner gets no access, and `tt:inherit` from the app must not apply.
- **Quota.** Storage is charged to the Thing's owner (`things.ts:5929`), so
  viewer data would use the viewer's quota. Do not add a per-app cap unless
  the owner asks for one; account storage accounting already applies.
- **Plan limits.** Decide whose limits and run history apply to the new mode.
- **Revocation.** Removing access should stop runs at once. The viewer must
  still be able to open, export and delete their folder.
- **Changed programs.** Decide whether consent covers later edits by the
  author, or one reviewed version of each Action.
- **Token scopes.** Decide whether `actions.run` alone may use this mode, or
  whether a token also needs Things create and update
  (`permissions.ts:76`, `:124`).

## Open questions

- Is the folder shown inside the shared app, in the viewer's library, or both?
  A folder pointer may only name a folder of the same owner, so "inside the
  app" would be a view, not real placement.
- Do existing shared apps keep running for people who can only read them?
- Does execute apply only to Actions, or also to pages and Components?
- What happens to viewer data when the app is deleted or copied?
- May viewers ever share their data back to the app owner?
- Do signed-out visitors stay read-only?

Refresh this note when shared runs, the audience grammar or app storage change.
