# Shared pages whose data needs the viewer's own access (2026-12-18)

Status: open question for the owner. Nothing here is built yet.

## What happened

The Agent overview board is a saved Builder page shared with the owner's
agent Characters. A member who opens it sees no rows and no message. The
member can read the same tasks through the Thingtime MCP.

The board reads its rows with a browser-runtime Action (`http.request GET
/api/v1/agent-overview`). The server prepares a browser Action only for its
owner, in their own first-party session (`remix/app/api/utils/actions/execute.ts`,
"Browser flows require your own Action and a first-party session"). For a
viewer who is not the owner, `sourceFailure` reports the source as
`not-installed`, and the board template has no branch for that state, so it
draws nothing.

Giving members access to the Action would not change this. The refusal does
not depend on the Action's audience.

## How shared Actions work today

- A shared page's server Actions run with no account authority:
  `executeProgram` replaces the viewer with an anonymous one (`if (shared)
  viewer = { id: '' }`).
- They may only `return`, `compute`, `fail`, `things.get`, `things.search`,
  `actions.invoke` and `each` (`sharedOperationAllowed`).
- Their reads see only the Things stored in the shared composition
  (`budget.shared.data`), never the visitor's private data or the author's
  unrelated private data.
- They write no owner run records (`shared-run-…` ids, no timeline entry).

This is a confused-deputy guard. The page author wrote the program, so the
program must not act with the visitor's authority, and the visitor must not
borrow the author's.

## Why "run it as the viewer if it only reads" is not safe by itself

The PM's suggested direction was to let a read-only browser Action on a page
shared with the viewer run under the viewer's own authority. That is
reasonable as a goal, but three gaps stop it from being a small change:

1. **The method does not prove a read.** Browser Actions may declare any
   first-party `/api/v1/...` path, and nothing in the API registry marks a
   `GET` route as free of effects. At least one is not: `GET /api/v1/get`
   creates, updates and deletes Things when called with a personal access
   token minted with `allowGet`. "Only GET" is therefore not a safe test. A safe test needs a list of
   endpoints marked as pure reads, kept in the API docs registry next to each
   route.
2. **Results can leave through the page.** A program the author wrote would
   read the visitor's private data with the visitor's session. The page the
   author also wrote could then pass that result into another control's
   inputs, into a link or an image address, or into a later Action. Any of
   those can carry the visitor's data back to the author. A safe version needs
   a data-flow fence: results read with the visitor's authority may be drawn
   for that visitor, but never become Action inputs, URLs or saved values.
3. **It reverses a documented rule.** Shared runtimes "never delegate the
   author's or visitor's account authority" (`liveComponent.tsx`). Changing
   that affects every shared page and suite, not only the board.

## Options

| Option | What a member sees | Security change | Size |
| --- | --- | --- | --- |
| A. Make your own copy (existing install path) | A message on the page: "Make your own copy to load this board". Their copy runs as them and shows only what they can read. | None | Small: a template branch on `state === 'not-installed'`, optionally a shared framework message for every page |
| B. Viewer-authority reads on shared pages | The shared page itself loads, showing only what the member can read | Yes: needs the read-only endpoint list and the data-flow fence above, plus tests that a mutating Action and a leaking binding are refused | Large: framework change across Actions, templates and the API docs registry |
| C. Owner-stored data in the composition | Rows the owner chose to publish into the page | None beyond what the owner already shares | Medium: the board would read a stored snapshot instead of the live overview |

Recommendation: A now, because it needs no security change. Decide B
separately, because it changes what every shared page may do with a
visitor's session.

## Tests any change needs

- A member opens the shared board and sees only rows they can already read
  through MCP.
- A non-member is refused.
- A mutating Action is still refused for the member.
- For B only: a page that tries to pass a viewer-authority result into another
  Action's inputs, a link or an image address is refused.
