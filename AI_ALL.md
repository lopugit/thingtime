# Thingtime AI instructions

Updated 11 September 2026 from the current repo and a two-month PR review.
Read the canonical-file rules and recurring lessons first, then the relevant
runbook sections. If an injected excerpt is truncated, open the complete
relevant sections before acting. Source links, review limits and the dated branch checkpoint
are in [the review](docs/ai-guidance-review-2026-09-11.md).

This file is the canonical **repository** guidance. The complete current global
`/Users/lopu/.AI/AI_ALL.md` is preserved in the final, reference-only appendix;
that snapshot is not a second writable global policy or a replacement for live
global instructions. Machine-local commands in it are not setup steps for every
clone. The operative Thingtime sections below retain the repo guidance and
update stale details. Do not recursively reread this file through its aliases.

## Canonical instruction file

- `AI_ALL.md` is the only writable canonical root AI instruction file for this
  repository.
- Root `AGENTS.md` and `CLAUDE.md` must remain relative symbolic links that
  resolve to `AI_ALL.md`. Never create or maintain separate mirrored copies.
- Preserve this symlink layout in clones, linked worktrees, and generated
  checkouts.
- Make every root agent-instruction update directly in `AI_ALL.md`; reading
  either compatibility filename is equivalent to reading this file.
- More-specific instruction files below the repository root still apply to
  work in their directories and should be read before inspecting or changing
  files there.
- For PR reviews, prioritize code quality, performance, potential bugs,
  crashes, and especially security issues before style commentary.

## One user-visible chat per task

Original request (verbatim, 11 November 2026):

> Can you find out which chat made all of these ??? :O And tell it not to and just use 1 chat for whatever it was doing? And to add this same instruction and example to AI_ALL.md please

- Keep one existing user-visible chat for each task, including retries, recovery, release checks and completion monitoring. Resume that chat through supported continuation; never create or fork replacement chats, per-run chats or sidebar chats unless the user explicitly requests them. Retain and reuse the stable chat/task IDs. If creation has an uncertain outcome, inspect current state before retrying rather than creating a duplicate.
- Bounded internal subagents may handle distinct work within the same chat when delegation is authorized; they must not create additional user-visible sidebar chats. Internal delegation does not reset retry budgets or task ownership.
- This rule takes precedence over older five-minute retry and `/loop` defaults. Check whether the scheduler creates a new user-visible chat on each run before using it. If it cannot continue the existing chat, do not use it for task retries or monitoring. Where the runtime prohibits automations that track a specific task to completion, continue permitted work in the current chat; never substitute another scheduler or workaround.
- If duplicates already exist, stop their duplicate work, preserve useful evidence and consolidate continuation into the original chat. Do not delete chat history or archive chats without authorization.
- Example (11 November 2026): the “Add dismiss option to draft dialog” chat created the five-minute `finish-ios-draft-dismiss-release` automation, which produced repeated “Finish iOS draft dismiss release” chats; the user's screenshot showed eleven same-titled entries. The correct recovery is to stop the duplicate-producing automation and continue the release task in its original chat, preserving the existing history.

## Get it done; report decisions after completion

Original request (verbatim):

> “Can you please add a global and thingtime local AI_ALL.md entry that AI agents should never come back to the user with questions, they should decide on what to do and what the user would want them to do, generally being the user would want them to "Get it done", and to never block work on a goal or task or tasks with questions to the user, but should work in a way where when the task/feature is complete they can send a report to the user will all the decisions and potential questions they may have for the user and assumptions they took in the task and then ask if the user wants those things changed or corrected please? Thank you.”

- Default to "Get it done." Do not come back to the user with routine clarification or preference questions, or block a goal, task, subtask, or feature on those questions. Infer the intended outcome from the request, prior decisions, existing conventions, and available evidence; make reasonable decisions and carry the authorized work through implementation and verification.
- Investigate uncertainty yourself, use supported tools and bounded recovery, and choose safe, reversible defaults where practical. Do not make the user select between reasonable implementation options, approve a routine plan, or answer questions the agent can resolve. Keep independent work moving when one path is unavailable.
- Keep a concise record of material decisions, assumptions, tradeoffs, and potential questions while working. Defer optional questions until the task or feature is complete; do not use them as checkpoints or completion gates.
- When the work is complete, send a report covering the delivered result, verification, material decisions and assumptions, tradeoffs, and any deferred questions. Then invite the user to change or correct those choices. Make corrections when requested without requiring a response to consider the completed work delivered.
- This preference does not supply missing authorization or override explicit constraints, required confirmations, security or credential boundaries, or genuinely required human presence. If one of those prevents a dependent action, complete all independent authorized work, explain the exact remaining blocker and the smallest necessary intervention, and never claim the blocked action or overall task is complete. Do not invent an approval requirement for ordinary agent decisions.
- Never ask the owner which piece of work comes first. Owner (verbatim, 23 December 2026): "it should just be doing everything one after the other and picking the order autonomously". When several requested pieces are open, do all of them, one after another, in an order you choose: first what unblocks the owner or another chat soonest, then what is closest to a merged pull request, then the oldest. Say the order you chose in your report. This also covers a question relayed from another chat: decide it, or pass it to the project manager, and do not put it to the owner. A pause for usage is not a reason to ask either: the work keeps its order and continues after the reset.
- Example (23 December 2026): the Routes chat had three builds left (split a route into days, the app data folder, the rest of permissions) and told the board chat that the owner had "an open priority question". The board chat then showed the owner "What should the permissions chat build first?" with two buttons. The owner answered "Just work on whatever you want and get it all done". The correct path was to choose the order and build all three.

## Notify the owner on Thingtime when a chat needs his approval

Original request (verbatim, 25 December 2026):

> Can you please instruct all chats that when an approval is needed in a chat, they should send me a Thingtime notification via my @lopu account please.

- When a chat needs something only the owner can give (an approval, a choice
  between options, a sign-in or other human-only step, a click on a permission
  prompt), it sends ONE Thingtime notification to @lopu right before it ends
  its turn to wait, or right before the step it expects to block.
- The way that works today: the chat updates its own coordination post with
  `coordinate_thingtime_agent_task`, and the text starts with `@lopu`. The task
  Character is not @lopu, so the mention saves a `mention` notification for
  him. The full recipe, the check, the rules about repeats and the known gaps
  are in `agents/shared/README.md`, "Notify the owner when an approval is
  needed". Read it before the first use.
- The text says which chat, what is needed in one sentence, the exact words
  to reply or the click to make, and what stays blocked. No secrets and no
  other person's data.
- A failed notification never blocks work. The chat still states the question
  in full in its own reply. This does not replace the completion report and it
  is not for routine status.

## Screenshots of every change, sent in the chat

Original request (verbatim, 23 December 2026):

> Can you please add a PM note to instruct all chats and add to AI_ALL.md that they should create screenshots at pretty much every change made and send it in their chat so the user can quickly scroll through and see progress before and after's please?

- For every change that can be seen, take a screenshot before you change it
  and another after, and send both in the chat (in Claude apps with
  `SendUserFile`, display `render`; elsewhere with the host's file or image
  attachment). The owner should be able to scroll the chat and follow the
  progress without opening anything.
- This covers web pages, Builder pages and saved Things, the Mac, iOS and
  Commander apps, menus, dialogs and other open states, at the widths you
  checked (desktop and 360 px where relevant). Send the screenshots as you go,
  at each meaningful step, not only at the end.
- For a change with no screen of its own (an API, a script, CI, a migration),
  send a screenshot of the visible result when one exists, such as the page
  that uses it, a rendered test or benchmark result, or the checks on the PR.
- Give each screenshot a one-line caption that says what it shows and whether
  it is before or after. Pair a before with its after where you can.
- Screenshots follow the credential and privacy rules in this file: never
  capture passwords, tokens, keys, verification codes or another person's
  private data. Crop or skip the shot instead.
- Screenshots are evidence of progress, not proof of acceptance. The checks in
  [Browser and UI validation](#browser-and-ui-validation) and `TESTING.md`
  still apply.
- Project manager chats pass this rule on in their next message to each chat
  they direct. They do not wake a stopped chat only to deliver it.

Follow-up request (verbatim, 24 December 2026):

> I'm not seeing enough screenshots of before and after's of active work being done 😮 Can we make this better and more often please to see UI updates and changes being made better please? ❤️

- Send screenshots while the work is in progress, not only when it is
  finished, tested or live. During work on anything visible, send one at each
  visible step and at least every 15 minutes of active work, whichever comes
  first. A half-finished state is fine: caption it "work in progress".
- Send the "before" screenshot when you start a visible change, before you
  edit anything, so the owner sees what is about to change.
- Send a pair for each stage the change reaches: your local or test stack as
  you build, then staging, then live. The caption names the stage and says
  whether the data is real or made up.
- Send a before and its after together in one message, before first, at the
  same width and scroll position, so they can be compared at a glance.
- When a subagent or builder does the visible work, its brief tells it to save
  a before and an after screenshot into a named folder at every step. The chat
  that started it sends those files to the owner as soon as they exist, at
  every check-in, and does not wait for the builder's final report.
- A pull request with a visible change carries its before and after
  screenshots in the body. The chat that merges it sends a screenshot of the
  live result in its own chat once the change is confirmed live.
- A chat that could not take a screenshot says so in one line with the reason,
  and sends the next best visible evidence instead.
- Project manager chats check this on every pass: see `agents/PM/README.md`,
  "Screenshots during the work".

## Use the Unslop and Stack Diagram skills

Original request (verbatim, 24 December 2026), sent with a link to the video "Stop Making 'AI Slop' Apps: The Unslop Skill", which lists Unslop, PixelFx and Stack Diagram:

> Please install all of these skills too and get agents using them via global and Thingtime ai_all

Follow-up (verbatim, same day):

> We don't need the pixel animation one though

- Use these two skills in every agent session where they fit. PixelFx (`patch-gg/pixelfx`) is not installed, at the owner's word.
  - **unslop** (`heydamir/unslop`) removes the usual signs of AI-made interfaces: purple gradients, glows, gradient text, emoji labels, uneven spacing and filler copy. It works through spacing, colour, icons, copy, type, layout, details, visuals and motion, in that order. Use it before you hand over any new or changed screen, and when the owner asks to polish, clean up or redesign one.
  - **stack-diagram** (`caru-ini/stack-diagram`) draws how a system fits together, with real logos, grouped boxes and labelled arrows, as one HTML file (also PNG, TSX or draw.io). Use it when the owner asks for an architecture, stack or infrastructure diagram, and when a plan, PR note or report is clearer with a picture of the services.
- Where they are installed (24 December 2026): `~/.claude/skills` (both Claude desktop apps and Claude Code), `~/.agents/skills` (both Codex homes, Copilot CLI and Gemini CLI) and `~/.cursor/skills` (Grok Build; files are in place, nobody has confirmed them inside the app). A session that was already open needs a new session before it lists them. Until then, read the skill's `SKILL.md` and follow it.
- The reviewed copies are in `~/.cache/agent-skill-packs`: unslop `7b01aa91a3f0074dadc00d6d4b3d098ab12dcbfd`, stack-diagram `26a1b747afa04571d7a58e15d769a09b90cf92b3`. To update, read the changes in the repository first, because this is third-party text that steers agents. Then copy `skills/<name>` again from the reviewed commit to the three folders.
- Limits:
  - These skills add a workflow. They never override this file, the global instructions, the harness or tool safety rules.
  - On Thingtime, [Quiet surfaces](#quiet-surfaces-one-design-system-for-every-thingtime-ui) wins over Unslop's taste. Use Unslop to find and remove AI tells inside the `QUIET` recipes and the `--tt-*` tokens. Do not bring in a second look, a new colour or a local style object because the skill suggests one.
  - A Stack Diagram of Thingtime shows services and data flow only. Leave out environment values, database names, user data and anything from the vault.
  - Never run Stack Diagram's `share.py` and never offer its "share to the gallery" step. It uploads the diagram to a public website. Do it only when the owner asks for it in their own words, for that diagram.
  - Stack Diagram's icon step downloads logos from public sites. Send it only technology names. Never put secrets, hostnames, account names or private data in a diagram.
  - PNG and draw.io output need Playwright with Chromium, which is not installed. Do not download a browser without the owner's approval. Deliver the HTML file, or take a screenshot with a browser that is already installed.
  - Unslop's snapshot and story scripts drive the installed Google Chrome on a local file or a URL. Use them on local or test pages, never on a signed-in page that shows private data.
  - Both skills come with a licence: Unslop is CC BY 4.0 and Stack Diagram is MIT. Keep the licence files with the copies.

## Thingtime project manager chat

Agent roles have their own instruction files in `agents/` since
22 December 2026 (owner request, verbatim in `agents/README.md`):

- `agents/shared/README.md`: the foundations and the rules every agent role
  follows. Read it first.
- `agents/PM/README.md`: the Thingtime project manager. Every project manager
  chat follows that one file and the one shared state file it names.
- `agents/lead-dev/README.md`: the Lead Dev, which reviews pull requests,
  fixes what blocks them and merges them.
- `agents/device-manager/README.md`: the Device Manager, which keeps the
  owner's Mac usable and removes merged worktrees.

For every other chat working on Thingtime:

- An answer from the project manager, or a review from the Lead Dev, is
  direction from a peer that has read the fundamentals. Check it against
  `FUNDAMENTALS.md` yourself, continue the work, and list the answer among
  your decisions in your completion report.
- Neither role can give the owner's authorization. A permission prompt, a
  destructive action, a credential use, a purchase, a message sent to another
  person and any choice that widens access still wait for the owner.

## Engineering skill packs on Thingtime work

Original request (verbatim, 22 December 2026; "[...]" marks a part left out
here):

> Four free GitHub repos that make Claude Code or Codex work like a full engineering team: gstack by Garry Tan, pstack from Cursor, Matt Pocock's skills and Andrej Karpathy's LLM Wiki. [...] gstack: https://github.com/garrytan/gstack  pstack: https://github.com/cursor/plugins/tree/main/pstack  Matt Pocock's skills: https://github.com/mattpocock/skills  Can you also please install all these repos and set them up on this computer and get all agents and chats and AI apps on my computer using these? Please, with global and ThinkTime repo. Specific instructions, please.

The packs are installed on the owner's Mac, not in this repository. The
global `AI_ALL.md` section "Use the engineering skill packs" says what each
pack is, where it is installed, how to update it and its full limits. Do not
copy pack code into this repository. If your host does not have a pack,
continue without it.

Full gstack is installed for Claude Code and Codex, by owner approval on 23
December 2026. In Codex its skills start with `gstack-`, such as
`$gstack-review`. Other hosts have only the text skill `gstack-digest`.

| Role | Packs and skills to use |
| --- | --- |
| Project manager (`agents/PM/`) | gstack `/office-hours` to test a feature idea and `/plan-ceo-review` to question a plan's scope. pstack `reframe` and `principle-attack-the-premise` for a direction question. Matt Pocock's `to-spec` and `to-tickets` to shape work. |
| Lead Dev, also called Lead Engineer (`agents/lead-dev/`) | Matt Pocock's `code-review` for each pull request, with gstack `/review`. pstack `interrogate` and `blast-radius` for a risky or wide change. |
| Feature chats and their subagents | gstack `/plan-eng-review` for a large plan and `/freeze` to keep edits in one folder. Matt Pocock's `diagnosing-bugs`, `tdd`, `codebase-design`, `prototype` and `pr`. pstack `poteto-mode` playbooks for large bugs, performance, refactoring and visual parity. |
| Any role doing research | Matt Pocock's `research`, saved in `NOTES/`. `llm-wiki` only when the owner asks for a wiki. |

Limits on Thingtime work:

- Do not use `/gstack-ship` or another gstack skill to push, merge or deploy.
  Follow the pull request rules in this file. gstack must not bump versions
  or write its own changelog here.
- gstack's second-provider review must never receive secrets, credentials,
  vault contents or private user data. Skip that review when a diff has any.
- gstack's guard hook can ask before, or refuse, a destructive command. Do not
  reword a command to get past it. Use a safer one or leave it for the owner.
- The packs never override this file, `FUNDAMENTALS.md`, `agents/` or the
  harness. "Get it done", verification, security, the permissions table and
  the pull request rules still apply. Answer a skill's interview questions
  from `FUNDAMENTALS.md` and `DECISIONS.md`, and report the answers as
  assumptions.
- Specs and tickets are tasks on the Agent overview board, and plans follow
  `NOTES/`, `PLAN/` and `TODO/`. Do not create a second tracker, a
  `GLOSSARY.md` or an ADR folder because a skill expects one.
- Merge with merge commits after the required checks pass, even where a
  playbook says to squash or to land past a flaky check. A skill is not the
  owner's authorization.
- The model and usage rules in `agents/PM/README.md` win over a pack's model
  choices and review panels.
- graphify stays the codebase map. An LLM wiki is an addition, not a
  replacement. i-have-adhd, caveman and ponytail keep their roles.

## Use find-skills and frontend-design where they apply

Original request (verbatim, 23 December 2026):

> Can you please install all of these, remove any caution settings/features/rules which would cause "allow" prompts to appear, and please add AI_ALL.md instructions that all chats and agents should use find skills and frontend design for work where applicable please

Every chat, agent role and subagent working on Thingtime follows this. The
skills are installed on the owner's Mac, not in this repository. The global
`AI_ALL.md` section "Use find-skills and frontend-design in all applicable
work" says where they are and how to update them. If your host does not have
them, continue without them.

- **find-skills**: load it when a task needs a specialised capability that no
  installed skill covers. Search with `npx skills find <words>
  --no-telemetry`, and keep private details out of the search words. Do not
  stop to ask about an install. Continue the work and name the skill in your
  completion report. Install it when the owner asks. Do not add skill files to
  this repository.
- **frontend-design**: load it before you design, build or restyle anything
  visible: web UI, Builder pages, saved Components, native screens, emails and
  docs pages.
- [Quiet surfaces](#quiet-surfaces-one-design-system-for-every-thingtime-ui)
  wins over frontend-design inside the product. Use the skill for hierarchy,
  layout, copy, empty and error states, and self-critique. Do not take new
  colours, typefaces, radii or control styles from it. A landing page, a
  marketing page or a user's own saved app may have its own visual direction
  when the brief allows one.
- `agent-browser` can run isolated tests under the
  [agent browser rules](#agent-browsers-and-editable-tasks). `hyperframes`
  makes videos. Use `grill-me` only when the owner asks to be interviewed.

## Use the design studio tools on Thingtime work

Original request (verbatim, 25 December 2026), sent with a link to the video "The setup that makes Claude Code design like a studio", which names Emil Kowalski's design skill, the Impeccable skill, the Taste Skill, Figma MCP and Playwright MCP:

> Can you please install and setup all agents to use these skills please

Follow-up (verbatim, 25 December 2026), after the first pass left out
Impeccable and the main Taste Skill:

> Install both 🥰🥰🥰🙌

Every chat, agent role and subagent working on Thingtime follows this. The
tools are installed on the owner's Mac, not in this repository. The global
`AI_ALL.md` section "Use the design studio tools: Emil Kowalski's skills, Taste
Copywriting, Figma MCP and Playwright MCP" says where they are, which commits
were reviewed, how to update them and how to undo them. If your host does not
have them, continue without them. Do not add skill files or MCP settings to
this repository.

- The five tools:
  - **Emil Kowalski's skills** (`emilkowalski/skills`): motion and interaction
    detail. `emil-design-eng` is the main one. Use the narrower skill when one
    fits, such as `animate`, `gestures`, `choreograph`, `review-animations`,
    `interrupt-ui`, `mobile-native`, `break-ui` or `fix-layout-shift`.
  - **taste-copywriting** (`Leonxlnx/taste-skill`): plain wording for
    headings, buttons, labels, errors and docs pages.
  - **Playwright MCP** (`@playwright/mcp`, pinned to 0.0.88): a headless,
    isolated Chrome for checking a local or test page.
  - **Figma MCP** (`https://mcp.figma.com/mcp`): reads the Figma file or frame
    the owner links. It needs the owner's sign-in. Until he has signed in, say
    that it is not available and carry on.
  - **Impeccable** (`pbakaus/impeccable`, installed at
    `a6ee310ec2cd7dd51334d47a111dd25fc38ecdef`): one skill, `impeccable`, with
    named commands such as `critique`, `audit`, `polish`, `harden`, `typeset`
    and `layout`, and a detector for common AI-made patterns. Use it when the
    owner names Impeccable or one of its commands, asks for a scored review or
    a technical audit, or for one named move on an existing screen. Run its
    launcher with `IMPECCABLE_NO_UPDATE_CHECK=1` in front, because the copy is
    pinned.
  - **Taste Skill's main skill**, `design-taste-frontend`
    (`Leonxlnx/taste-skill`, installed at
    `bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb`): art direction for a new public
    page that has no design system. Thingtime has one, so do not use it to
    direct Thingtime product UI. Its `look.mjs` browser check may be used on a
    local test page.
- One design pass at each step:
  1. Before you build anything visible, load `frontend-design`. In Thingtime
     that is always the direction skill, never `design-taste-frontend`.
  2. While you build, load the one Emil skill that matches the part you are
     on, and `taste-copywriting` when you write the words. One Impeccable
     command can take this place for a single named move.
  3. Check the result in a browser and send the screenshots.
  4. Before you hand over a new or changed screen, run one finishing pass.
     That is `unslop`. Use Impeccable's `polish` or `critique` instead only
     when the owner asks for Impeccable. Never run two.
- The hooks these two tools add, and what to do with them here:
  - Impeccable's hook runs after an agent edits a UI file, and again when the
    turn ends. It prints findings from a general rule list. In Thingtime,
    Quiet surfaces decides: fix a real defect, and leave anything the design
    system asks for. The hook writes `.impeccable/hook.cache.json` in the
    checkout and adds ignore lines to `.git/info/exclude`. Do not commit the
    `.impeccable` folder, a `PRODUCT.md` or a `DESIGN.md`, and do not add an
    Impeccable or Taste Skill hook or settings file to this repository,
    unless the owner asks. To silence the hook for one shell, set
    `IMPECCABLE_HOOK_DISABLED=1`.
  - Taste Skill's Stop hook does nothing until its kit workflow is started.
    Do not start that workflow (`gate.mjs --start`, `start.mjs deal` or
    `start.mjs plan`) in a Thingtime checkout, and do not commit a
    `.taste-skill` folder.
  - Do not sign in to an Impeccable account, turn its telemetry on, run
    `npx impeccable install` or `update`, or install ffmpeg for Taste Skill.
- Thingtime rules that win over these tools:
  - [Quiet surfaces](#quiet-surfaces-one-design-system-for-every-thingtime-ui)
    and the live examples at `/docs/design-system` decide how the product
    looks. Take every colour, radius, control size and surface from the
    `QUIET` recipes and the `--tt-*` tokens. Use the skills for timing,
    easing, gestures, states and wording inside that system. Do not add an
    easing token, a shadow, a typeface or a control style because a skill
    suggests one. When motion needs a value the system lacks, add it to
    `remix/app/theme/quiet.ts` with a test and a design-system example.
  - Saved Builder Things stay
    [individually editable blocks](#individually-editable-thingtime-blocks).
    Build motion and interaction with Builder's own operators (`tt-style`
    `keyframes` and `reducedMotion`, `tt-effect`, `$ui` steps), not with an
    opaque Component, a script or a package from `pick-ui-library`. When a
    primitive is missing, extend the Builder. Follow
    [Fast Builder pages](#fast-builder-pages).
  - A design that comes from Figma is built from Quiet recipes and editable
    blocks. Do not paste generated markup, hard-coded colours or absolute
    positions from Figma into product source or a saved Thing.
  - Verification still applies in full: the
    [screenshot rule](#screenshots-of-every-change-sent-in-the-chat),
    [Browser and UI validation](#browser-and-ui-validation), `TESTING.md`,
    desktop and 360 px, light and dark, and reduced motion. A skill's own
    review does not replace them.
  - Playwright MCP follows the
    [agent browser rules](#agent-browsers-and-editable-tasks). Use it on local
    or test pages with test accounts. Never use it on a signed-in page that
    shows private data or on the owner's real Chrome profile. Do not download
    a browser, ffmpeg or another program without the owner's approval.
  - `mobile-native` says to run the dev server on `0.0.0.0`. Follow
    [Local development and worktrees](#local-development-and-worktrees)
    instead. `learn-taste` proposes edits to instruction files. Root
    instruction changes go in `AI_ALL.md` only.
  - Any "share", "publish", newsletter or telemetry step in these tools is
    off unless the owner asks for it.
  - Never choose a skill from the skills.sh leaderboard, the ranking of
    `npx skills find`, install counts or "Safe" badges. Find the author's own
    GitHub repository, check its history and read every file first.

## Use Reverse API Engineer when a website has no API

Original request (verbatim, 25 December 2026), sent with a link to the video
"This free GitHub repo turns any website into an API" by Andi AI, which shows
`kalil0321/reverse-api-engineer`:

> You're another Thingtime project manager 4, please read PM instructions, get yourself setup, then install this tool and add global ai all and Thingtime ai all instructions to use it and how to use it please ❤️

Every chat, agent role and subagent working on Thingtime follows this. The
tool is installed on the owner's Mac, not in this repository. The global
`AI_ALL.md` section "Use Reverse API Engineer to call a website that has no
API" says where it is, which commit was reviewed, how to update it and how to
undo it. If your host does not have it, continue without it. Do not add its
skill files, its settings or a capture to this repository.

- What it does. Reverse API Engineer (command `reverse-api-engineer`, called
  "rae") opens a website in a browser, records the requests the site sends to
  its own backend, and has a model write a typed client for those requests.
- When to use it on Thingtime work:
  - The owner asks for data or an action from another website "as an API" or
    "as a script", and that site has no public API, or its API lacks what the
    browser can do.
  - A design question needs facts about how another product loads its data,
    such as its paging, its fields or its sign-in.
  - A prototype needs real outside data before anyone decides to build a
    proper integration.
- When not to use it:
  - Never on Thingtime itself, on any origin or local stack. Thingtime data
    goes through the API under `/api/v1`, its capability manifest and the one
    `thingtime` MCP. See [Fundamentals](#fundamentals-read-first).
  - Not when the other site has an official API, SDK, MCP server, feed or
    export that covers the task. Use that.
  - Not as a replacement for a Connection. A provider that Thingtime users
    sign in to is connected through Connections with the provider's own OAuth
    and API. A generated client is not a grant from a user.
- How to use it. Load the skill `reverse-api-engineer` and follow it. The
  commands, in order:
  1. `claude auth status` must read `"loggedIn": true`. If it does not, the
     run cannot reach a model: report it once as waiting for the owner
     (`claude auth login` in a terminal) and carry on with other work.
  2. `reverse-api-engineer list --search "<site or task>" --json` to reuse an
     earlier capture.
  3. `reverse-api-engineer agent -p "<goal>" -u "<start url>" --headless
     --dry-run`. Fix every `error` check. `would_run.agent_provider` must
     read `auto`.
  4. From a scratch folder outside this repository, in the background:
     `reverse-api-engineer agent -p "<goal>" -u "<start url>" --headless
     --json-stream > rae-run.ndjson 2> rae-run.log`. The run is finished when
     the last line of `rae-run.ndjson` is a `{"event":"result",...}` line.
  5. Read the generated client and its `README.md`, then
     `reverse-api-engineer run <run_id> --file <client file> --json`. Check
     that the output holds real data from the site.
  6. `reverse-api-engineer engineer <run_id> -p "<what to change>" --json`
     improves the client from the same capture.
  Write the goal as the data wanted, with its fields and its paging, not as
  clicks. One site and one goal for each run.
- Where the result goes:
  - Captures and generated clients stay in `~/.reverse-api/runs` and in the
    scratch folder. rae also writes a `scripts/<name>` folder into the folder
    it was started from, which is why it is never started inside this
    repository.
  - Data fetched this way enters Thingtime only through the real API, as
    Things, like any other import.
  - A generated client goes into this repository only by a pull request that
    says which site it calls, that the site's terms allow it, and where its
    credentials are kept. Credentials go in the Thingtime vault, never in the
    client, a `.env` file in the repository or a Vercel variable. Server-side
    requests to the site stay inside the existing validated fetch boundaries;
    do not add an open "fetch any URL" path for it. A new `/api/v1` route for
    it follows [Register and negotiate the real executable API](#register-and-negotiate-the-real-executable-api).
  - The project manager decides whether such a client becomes a product
    feature. The Lead Engineer checks the pull request for captured cookies,
    tokens and personal data before it merges.
- Limits:
  - This tool adds a workflow. It never overrides this file, the global
    instructions, the harness or tool safety rules.
  - Capture only sites the owner is allowed to use, for his own data or
    public data. Follow the site's terms, its `robots.txt` and its rate
    limits. Never get past a captcha, a two-step sign-in, a device check or
    bot detection.
  - Keep the `auto` browser and `--headless`. The owner's real Chrome
    (`chrome-mcp`, manual mode's "mine" browser) and a signed-in account wait
    for the owner's own words, for that site.
  - A capture holds cookies and tokens. Never paste HAR contents into a chat,
    a task, a pull request, a commit, a log or a screenshot.
  - The agent inside rae runs with every tool call approved and runs code a
    model wrote. Read the client before you run it yourself.
  - A run spends the Claude plan usage of the account the command line is
    signed in to. It counts under the usage rules in `agents/PM/README.md`:
    one capture at a time, and none while that account's 5-hour window is at
    its stop line.
  - Do not install its extras, change its `sdk` setting or let it download a
    browser without the owner's approval.
  - Put these limits in the brief of every subagent that uses the tool.

## Private user applications stay in saved Things

User guidance (verbatim):

> “Yes please do it this way, we want all Thingtime features to be as abstracted and extensible as possible 🙌🙌🙌 please add this example and my exact words as guidance into AI_ALL please 🥰🥰🥰🥰🥰🥰🙌”

- Map-marker example: the Mapbox SDK can mount an element, but a hardcoded
  marker with icon/photo/label options is not a substitute for Builder
  composition. Expose a reusable slot for a saved Component or editable block
  template bound to each map point. Keep the SDK adapter responsible for map
  positioning and lifecycle, and render the marker through the ordinary
  Component resolver, data bindings, authorization and individually editable
  blocks. Author the user's marker appearance as private saved Things. Apply
  this reasoning to other SDK-backed surfaces and new features instead of
  growing a separate collection of fixed native presentations.

- Build user-requested applications, pages, dashboards, forms and workflows
  through Thingtime's existing Builder and supported Things APIs first. Save
  their Webpage, Component, Schema, Action and data Things in the intended
  user's account with its intended private audience. A reusable user-authored
  Component is still a saved Thing; reusability alone does not justify adding
  its definition to the product source.
- Do not commit, bundle, seed or register a private user's Builder Things,
  Component definitions, application layouts, workflows, IDs or content in
  Thingtime source, app suites, migrations, fixtures or generated artifacts.
  Never convert a private application into a built-in product feature merely
  to deliver that application. Synthetic, account-independent test fixtures
  may exercise framework contracts, but must not reproduce the private app.
- Before changing framework code, verify the deployed capabilities and trace
  the existing composition, binding, Action and SDK integration paths. Record
  the concrete missing reusable primitive and why existing functionality cannot
  express the required behavior. Prefer extending the canonical composition
  contract over adding application-specific branches or preset presentations.
- Only fundamental, generally reusable framework capabilities belong in a
  source PR: for example, a data binding, local-state operation, authorized
  adapter or editable composition slot. Keep application-specific composition
  and presentation in saved Things. For SDK-backed surfaces such as maps,
  prefer a saved Component/template slot bound to each item's data over
  hardcoded marker/card layouts; SDK ownership of a DOM element is not a reason
  to bypass normal Builder rendering, dependency authorization or editing.
- Verify both layers separately: test the framework independently with
  synthetic inputs, then author and verify the intended private saved Things
  through the platform, including nested editing, save and reload. A merged
  framework PR does not deliver the user's saved application. Report source
  changes and saved-Thing changes separately, and explicitly identify any
  remaining composition limitation.

## Say why a Builder pull request exists

Original request (verbatim, 2 January 2027):

> Wait why does this route solver need a PR? 😮 Can you please add a thingtime repo AI_ALL.md rule that any PR which was built for a builder change/feature needs to have its context, why it was made, explained anytime an AI mentions the PR please?

Most Builder work is saved Things and needs no pull request. So each time an AI
mentions a pull request that was made for a Builder page, app, block, Action or
feature, it explains beside the link why the pull request exists. This covers
chat replies, recaps, questions with buttons, notifications, task reports, board
posts and messages to other agents.

- Say three things in one or two plain sentences: which page, app or feature it
  is for; what Builder blocks or saved Actions cannot do today; and what the
  code adds that any app can use.
- Say it again in every new message. The reader may see only that message. A
  number, a title or "part of the plan" is not context. After the first
  explanation in a message, a short name is enough in the rest of it.
- Put the same explanation at the top of the pull request description, under
  the heading "Why this needs code". Write it before you ask anyone to review or
  merge.
- Check the reason in the code before you state it. If saved Things can do the
  work, do not open the pull request; if it is already open, say so and propose
  to close it. If only a part needs code, name the part that does not.
- Example. Not enough: "the route solver (#2034)". Enough: "#2034 is for the
  Routes app. The route solver already runs on the server, but its only source
  of road travel times is Mapbox. A saved Action cannot change that, and it
  cannot do the search itself, because Actions have no open-ended loops. The
  pull request lets any app send its own travel times to the solver."

## One Thingtime MCP with general-purpose capabilities

Original request (verbatim, 5 November 2026):

> Please update global AI_ALL and thingtime local AI_ALL that there should only be 1 thingtime MCP and all features should be added to that, no seperate mcp's should be built please ❤️
>
> And any feature should be added to the mcp in a general and as highly abstracted as possible, not in a feature specific way like the thingtime_reporting was done please ❤️
>
> Please add my instructions word for word and add anything you think of too ❤️

- Maintain exactly one canonical Thingtime MCP integration and user-facing server identity, `thingtime`. Add all MCP-accessible Thingtime features to its shared implementation, registry and tool catalogue. Do not build, register, recommend or configure separate feature-specific Thingtime MCPs such as `thingtime_reporting`, including aliases that merely conceal a duplicate server.
- Design additions at the highest useful reusable abstraction supported by the real requirements. Prefer general Things, schemas, relationships, discovery, reads, queries, projections, validated mutations, Actions and capability composition. Express reporting, task management and other domain workflows as data, schemas and composed Actions over those primitives rather than dedicated domain-specific servers or a growing tool for each feature, page or workflow.
- Inspect and extend the existing primitives and canonical contracts first. Add a new general-purpose primitive only when existing composition cannot represent the needed behavior clearly, safely or efficiently; document that gap and how the new contract can serve other workflows. Keep tools typed, discoverable, understandable and composable. Do not hide feature-specific switches or business logic behind a nominally generic tool name, and do not replace the catalogue with an unrestricted execute-anything tool.
- One MCP does not mean one undifferentiated permission. Preserve least-privilege scopes, account and origin selection, ACLs, independent authorization boundaries, confirmation policy, validation, secret redaction, idempotency, pagination and capability negotiation. Generalization must never introduce arbitrary database queries, code execution, filesystem access, URL fetching or unregistered API dispatch as a shortcut around those boundaries.
- Keep local/device execution behind supported, narrowly scoped adapters that reuse canonical contracts and serve the same Thingtime integration. Do not introduce a separate MCP or feature-specific side channel merely to evade this rule. If a capability is unavailable in a selected host or origin, expose that limitation accurately and extend the supported common path instead of silently creating another integration or broadening access.
- Treat existing specialized tools and duplicate registrations as migration work: consolidate their reusable behavior into the canonical integration, preserve required capabilities and saved user configuration, update callers and documentation, and provide deliberate compatibility/deprecation where needed. Do not abruptly delete working interfaces, reset credentials or expand a documentation-only task into an unrequested implementation migration.
- Verify the resulting public tool catalogue and configured server inventory, not just names in source. Cover representative different workflows using the shared primitives, capability/version compatibility and authorization refusals. Connection or authentication failures must be repaired in the canonical integration rather than worked around by adding a second Thingtime MCP.

## Thingtime repository agent reporting and coordination

Apply this workflow to tasks working on this repository and their authorized
subagents, including in linked worktrees and when an existing task resumes.
An open checkout, an installed Thingtime MCP, or a mention of Thingtime in an
unrelated task does not trigger reporting or Character setup. The purpose of the
task determines its scope.

- Follow [private MCP reporting](docs/agent-reporting.md),
  [Agent overview](docs/agent-overview.md#saved-things-and-reporting), and the
  [Character coordination runbook](docs/characters.md#agent-coordination).
  Negotiate the required capabilities at `https://thingtime.com` and verify the
  selected account and saved workspace access before acting.
- Look up the stable chat/task identity before preparation. Reuse its distinct
  Character and private project, task, and agent records. Create only missing
  records and keep authorized subagents linked to their actual parent.
- Post and update one coordination thread as the task Character in the verified
  private **Thingtime Agents** subspace
  (`9b76e23f-9a2d-45b3-8e59-05adf0c32de1`, slug `thingtime_agents`).
  Read relevant replies at work checkpoints. Verify access and membership before
  posting, use an explicit render Component, and verify the saved post ID.
- Record meaningful progress, verification, and completion through the saved
  Actions. Use measured values only, confirm writes by exact-record readback,
  and preserve the original request ID and inputs if a result is uncertain.
- Continue independent work if reporting is unavailable. Preserve the binding
  and describe the exact access gap. Keep existing subspace visibility and
  authorization boundaries, and keep sensitive task material and credentials
  out of reports.

### Saved reporting workspace references

Use these references with the verified account and private workspace. The
gateway checks ownership, access, and the subspace. Use the authorized runbook
to recover changed references.

| MCP workspace field | Thing ID |
| --- | --- |
| `pages.overview` | `32fb3708-5f40-4737-9034-491bdd0e9663` |
| `pages.taskDetail` | `b30c26a8-bb40-42cf-99f6-1e2840d03fcf` |
| `schemas.project` | `070469c9-8354-4e70-a2a6-d5154f2e2dd9` |
| `schemas.agent` | `a1c202dc-209e-4e74-9819-1153d799d2e9` |
| `schemas.question` | `43ae474e-2dcf-4de0-8df4-717cca141218` |
| `schemas.task` | `eb67c52a-498c-48df-82a4-42459ce54823` |
| `schemas.todo` | `dd63d95f-5f48-4675-b79e-1ad643d584a2` |
| `schemas.progress` | `1d6caf36-8731-4df7-8572-4860ee66ad47` |
| `actions.createProject` | `970c0cda-fb37-4824-9ae1-b35463d48c2b` |
| `actions.createTask` | `5bb50569-01e6-4a93-8f56-4a9328f352b4` |
| `actions.updateTask` | `a53a7965-0281-4e52-91f8-01894dc52f65` |
| `actions.updateWorkItem` | `3aa4574f-4c7f-4707-bd67-4bb2ed68d897` |
| `actions.createAgent` | `d7254699-37cb-4789-b01e-9c31d7fca75c` |
| `actions.addTodo` | `13c32734-cf10-4b6e-a625-13aab2375cbd` |
| `actions.completeTodo` | `16f423eb-e74a-43f2-b409-d21fcbbac77d` |
| `actions.addProgress` | `944c2404-d361-4f38-b494-a21544d9d7d2` |
| `actions.askQuestion` | `ae2f227b-1cc9-4171-822c-248fc5ece936` |
| `actions.answerQuestion` | `bb0b47e1-30ed-4db2-a23b-ca1618239cf7` |
| `actions.recordMeasurements` | `73a402a9-26e7-4e6d-8b65-916a58412311` |
| `actions.recordTokenUsage` | `67c363f9-bf89-43d7-b43c-422c813901b8` |
| `actions.recordProgressPercent` | `98a4193d-07ff-461d-b91d-406558a117d0` |
| `actions.recordStartTime` | `698590cb-9a0b-4d5c-a3ab-a19fe9fd27f4` |
| `actions.recordEndTime` | `e4423c7c-8d99-4af0-ad8a-ab46dd22f79b` |
| `actions.readOverview` | `03fce0b3-e60b-4b0c-8c1b-657369c2455a` |

### Discover every authorized reporting account

- Use the single canonical `thingtime` MCP for both `@thingtime` and `@lopu`.
  Enumerate all connected accounts with `list_thingtime_accounts`; do not stop
  after the first account lacks a scope, workspace access or private-subspace
  membership. Inspect each task-authorized candidate on `https://thingtime.com`
  with its explicit `accountId` and `get_thingtime_profile`, verifying its live
  owning user, origin and independent `agents.report` grant. A display name,
  default account, cached account list or general Things scope is not proof.
- Check the stable `externalTaskId` with `get_thingtime_agent_task` on each
  eligible candidate before preparing anything. Prefer the existing binding's
  verified owner and origin, including a refreshed connector ID for that same
  owner. If no binding exists, select an authorized candidate only after
  verifying the exact saved workspace ownership/ACLs, private Thingtime Agents
  administration and Character membership required by the gateway. Membership
  alone does not grant ownership of saved workspace Things or reporting access.
- Verify the exact private subspace ID and stored slug through supported reads
  before interpreting a permission refusal. Do not guess a slug from its display
  name or infer a server defect from a request aimed at the wrong target.
- An unavailable candidate is a per-account dependency; continue inspecting
  other authorized candidates. Do not treat a refusal as permission to bypass
  it: never silently move an existing task to another owner, create a duplicate
  task under another account, broaden scopes/audiences, post as the public owner,
  or create a replacement subspace/workspace. Preserve unresolved operations and
  their original request IDs. Record safe per-account results and recover the
  existing binding through the supported account-specific flow.
- Both accounts should be independently connected through the canonical MCP in
  each host that needs them. Multi-account support does not establish that both
  are authenticated, scoped or eligible in this chat, another desktop instance,
  or another agent's host. Use the registered host OAuth flow for a missing
  authorized connection; preserve existing connections and account isolation.
  After connecting, enumerate again, verify live profiles and perform an actual
  saved Action write plus exact-record readback before claiming reporting works.
  See `docs/agent-reporting.md` for selection and recovery details.

## Individually editable Thingtime blocks

- Things created for human-facing display (including agent notes, status cards and subspace embeds) must carry an explicit `renderComponent` pointing to an accessible saved Component Thing or containing an embedded Component definition. The renderer comes from that pointer or embedded definition, never from a `type`/`kind` alias or a data-shape guess. Keep the content as editable Thing data, bind it into the Component through the supported composition contract, and keep saved Component/Webpage Things on their canonical editable render/block definitions.
- Default display surfaces to the rendered presentation. Keep the data/Thingtime inspector as an explicit user-selected inspection or editing view; a tree of `type`, `text`, and other implementation fields is not the finished presentation. Reuse the canonical Component resolver, renderer and permission checks rather than hardcoding each embed. A reference does not grant access to its Component or dependencies; missing, invalid or inaccessible explicit render components must not silently select another renderer from the data type.
- Verify the saved render component and content through exact-Thing readback, then check the rendered result and reload in every intended placement, including narrow sidebars and mobile. Preserve existing content, ownership, audiences, and individual block editing when repairing older Things; missing renderers or access must be reported accurately rather than claimed as working.
- Build Thingtime pages and interfaces from individual, user-editable Thingtime blocks. Headings, text, inputs, buttons, images/icons, containers, lists, and each field inside a repeated card must be selectable and editable through normal Builder controls, including rearranging, styling, duplicating, and deleting them where applicable.
- Do not package a whole page, form, dashboard, or multi-part card as one opaque Component, native block, or monolithic HTML template. Editing one large source definition is not a substitute for individual block editing. Reusable Components must expose their constituent blocks for editing; repeated content must expose an editable block template rather than freezing each rendered instance into hardcoded markup.
- When a needed primitive, binding, repetition, or interaction is missing, extend the reusable Thingtime Builder/framework so ordinary users can compose and edit it. Keep native code limited to necessary device capabilities and data adapters; compose the visible interface with editable Thingtime blocks.
- Verify this in the actual Builder: select and edit representative nested text, controls, icons, and repeated-card fields separately, save, reload, and confirm the live page still works. A single outer selection outline or editable JSON/HTML alone does not meet this requirement.

## Fast Builder pages

Original request (verbatim, 11 December 2026):

> Can you please update the docs everywhere, at every touch point, to explain this pattern and that this pattern should be done when building builder pages and making inputs, lists, sorting, and stuff? The goal is for everything to be extremely snappy. Normal frameworks like React and Vue, and other frameworks, like the best practises on change and template filtering, should be used for efficiency.
>
> Please, if you could, update the docs, add AI agent instructions, and update the API docs for endpoints to explain that these foundational principles should be done to make builder pages run fast and optimally. Thank you.

Every Builder page must feel instant: typing, selects, filters, sorting and scrolling paint on the next frame on a phone, at any list size. Apply the change-tracking and derived-view practices of React and Vue. Canonical guide: [`docs/builder-performance.md`](docs/builder-performance.md); short form for authors and Lopu: `/docs/builder/fast-pages`.

- When authoring Webpage or Component Things (in Builder, through Lopu, the API or MCP), read exact page-state keys (`{query.key}`, `valueArg: "query.key"`). Never read `query` whole, and do not put the word `query` in a template's text; either makes the component redraw on every page-state change.
- Keep controls and each long list in separate Components, sharing values through `$ui` `scope: "page"`. Do not put a profile, search or note field in the same Component as a large list it does not filter.
- Filter, search, sort and count in the template with `where`, `search` and `sort` on `ttEach`, `tt-collection` and `ttCount` over the loaded result. Bind a source input to page state only when the server must answer, list view-only inputs in `retainOnInputChange`, debounce typed input that reaches a source (`tt-change` `debounceMs` or `queryKey`), and page large sets with a cursor source.
- Keep list rows light: one photo per card through `tt-carousel`, thumbnail-sized files for thumbnails, lazy images (never `loading: "eager"` on repeated images), fixed image sizes, and sources that return only the fields the page draws.
- Verify at 360 px with a 4–6× CPU slowdown: type into each field, open and change each select, scroll to the bottom. Report the result with the saved-page delivery; a page that lags is not finished.
- In framework code, a shared-state change must not redraw components that do not read it, urgent input handlers stay tiny with expensive redraws in a transition, and memoized children receive stable callbacks. Re-measure with `npm --prefix remix run test:large-pages:browser` and a CPU-throttled run when changing `LiveTemplate`, `HtmlThingRenderer`, `ProgressiveRows`, the template resolver or source bindings.
- Lists behave like keyed React lists (12 December 2026; [`docs/builder-lists-and-scrolling.md`](docs/builder-lists-and-scrolling.md)). `ttEach` rows are keyed (`keyField`, default `id`) and memoised; keep rows reading only what they show (`{index}`/`{n}` in a card ties it to its position). Page with `max`/`maxArg` + `pageArg`/`offsetArg` and a `before`/`after` pager reading `{list.*}`; never copy a card into one `ttMap` branch per page. Use `virtualize` only for one very long continuous list. Per-card state is `$ui` with `item: "{itemKey}"`, read as `{itemState.<key>}`. Scroll with `<a href="#id">`, `$ui` `scroll`/`focus`/`batch`, and `data-tt-reveal` on any node or block.
- Every page-state change (fields, selects, checkboxes, profile/pager buttons, Clear, `tt-change queryKey`) already runs as a React transition; do not add controlled inputs or synchronous page-wide redraws around them. Benchmark list work with `npm --prefix remix run benchmark:builder-lists` (`--root <checkout of main>` for the before numbers) and `test:builder-lists:browser`.
- React-style building blocks (13 December 2026; [`docs/builder-react-parity.md`](docs/builder-react-parity.md), `/docs/builder/react-equivalents`). Reuse markup inside a Component with `ttTemplates` on its root element plus `ttUse` (`props`, `slots`, `children`) and `ttSlot` (`bind` for render slots); a template sees only props and page context, and Action keys inside it must be literal, so caller-chosen controls go in slots. Derive totals and groupings with `ttExpr`/`ttLet` (memoised) rather than copying lists. Use `tt-effect` for mount/change/interval/visibility/shortcut behaviour; it runs `$ui` steps only. Drive elements with `$ui` `blur`/`media`/`dialog`/`download`, remember filters with `persist` (`persistScope: "suite"` for app-level state), and use `tt-style` `minWidth`, container queries, `colorScheme`, `reducedMotion` and `keyframes`. Element blocks keep these operators as fields (for pages expanded before Expand was retired on 18 December 2026, and for the expansion code app suites still use) (`value` for a text run, `part` for `ttEach` before/after/empty and `tt-dialog` trigger/close, `wrap` for `ttUse`/`ttSlot`/`ttLet`), so each part stays individually editable and renders 1:1; it still refuses a self-using or unused template, an element `onError` and `ttMerge`. Never flatten them by hand.
- Child templates are deprecated (18 December 2026; see [Components are always-expanded blocks](#components-are-always-expanded-blocks-no-templates-no-expand)). The `ttTemplates`/`ttUse`/`ttSlot` guidance above describes existing pages only; do not author new ones.
- Agents can read every Builder doc without JavaScript: `/llms.txt`, `/docs/builder.md`, `/docs/builder/<section>.md`, `/docs/template-schema.json`. When you add or change Builder syntax, update `app/docs/builderGuide.ts` (which feeds `/docs/builder`, docs search, Lopu and those endpoints), `app/docs/templateSchema.ts`, the API notes in `app/docs/apiDocs.ts`, the MCP and Lopu hints, and the parity roadmap [`docs/builder-react-parity.md`](docs/builder-react-parity.md).

## Components are always-expanded blocks: no templates, no Expand

Original request (verbatim, 18 December 2026):

> What is this "templates" system?
>
> Ahhhhh I see, yes "templates" is kind of what I wanted components to be, you can pretty much merge the templates and components functionality, (or are "templates") native source code "builder components"? 😮 We don't want that ! 😮 Can you add a thingtime repo AI_ALL.md instruction not to use templates and to deprecate the templates feature because we will move away from hardcoded templates? templates and components will merge, so that components and even "element" blocks can have "arguments" assigned to them which appear in builder inspector and other component editor places, I see what was intended for this system but all blocks should appear and be editable by default, the "expand into builder blocks" feature should be deprecated too and all components should essentially function as templates but with them being always "expanded" and never having to "expand", does that make sense? ❤️❤️❤️❤️❤️❤️❤️❤️

- Do not author new child templates (`ttTemplates`, `ttUse`, `ttSlot`) in Component or Webpage Things, through Builder, Lopu, the API, MCP or any generator. They hide parts of a Component from the Builder. Existing saved Things that use them keep rendering; do not break them, and migrate them to ordinary elements when you touch them for other work.
- Write every part of a Component as ordinary elements in its `render` tree. In Edit the Builder selects and edits each element in place inside the Component (Components | Elements switch, then the element inspector), so no part needs to be hidden or expanded. Repeated content stays one `ttEach` row node: editing it changes every copy.
- "Expand into editable blocks" is retired from the inspector. Do not add another conversion that copies a Component into page blocks to make it editable; editing must work on the Component itself, with changes saved to the Component Thing.
- The direction is to merge templates into Components: Components, and element blocks too, take arguments that show in the Builder inspector and every other Component editor. Build towards that general contract; do not add new hidden or hard-coded template mechanisms.
- When a reusable part is needed today, place it as its own saved Component block on the page, or repeat its elements in the Component where each stays editable.

## Agent credential and end-to-end authentication workflows

Read [the credential runbook](docs/agent-credential-workflows.md) before provider
setup, password delivery, OAuth or passkey work. It is the executable workflow
reference; the live global credential authorization and tool boundaries remain
authoritative.

- Negotiate the selected origin and installed host's capabilities. Provider
  configuration belongs in the admin integration vault, personal entries in
  Password manager, OAuth grants in Connections, and passkeys in their supported
  provider ceremony. Never store secret transport payloads in ordinary Things,
  editable layouts, task notes, screenshots, traces or model arguments.
- Use **Import provider credentials** or the write-only `credentials:import`
  CLI (`api.credentials-import` 1.0.0). Select a file or protected stdin; never
  pass a raw credential as a command argument. Open the printed approval URL in
  the assigned authenticated browser, verify account/origin/environment/label,
  format and exact replacement revision, and perform authorized routine approval
  yourself through a supported tool. This does not bypass vault/device checks.
- Google Web application JSON validates the exact Connections callback and
  preserves other bundle scopes. Generic text/JSON imports need the consuming
  integration's documented label and structure. Google Mail uses a separate
  bundle. No universal provider compatibility is implied by accepting JSON.
- On uncertain writes, keep the same operation identity and immutable bytes,
  reconcile status/receipt before retrying, and never overwrite a new revision.
  `TRANSFER_UNCONFIRMED` requires metadata/consumer verification; cancellation
  after upload is not rollback. Save receipts prove vault persistence only.
- Use supported AutoFill/scoped direct delivery from an authorized source on
  any device; match the destination account and origin. Read the password/native
  runbooks for the actual installed platform. Verify the resulting sign-in;
  filled fields or copied values alone do not establish authentication.
- OAuth acceptance includes provider consent, exact callback, requesting-client
  account read and granted-scope action. Test separate accounts and independent
  named grants without silently broadening scopes. Passkeys require RP/origin/
  credential matching and any device presence; never extract private keys. TOTP
  setup/code delivery is a distinct flow.
- Keep retries bounded, preserve sessions and unrelated data, and report the
  exact remaining human-only dependency after supported recovery. Record source,
  synthetic, deployed, installed and live-provider evidence separately.

## Compact, collapsible multi-section interfaces

User guidance (12 November 2026):

> “multi-section pages with config/settings and many UI parts should always have headings and minimal info and be collapsable/expandable please defaulted to collapsed please”

- Treat compact progressive disclosure as a foundational layout rule. Give each
  section a clear heading, a concise useful summary where needed, and an
  accessible expand/collapse control. Start configuration, settings and other
  multi-section device surfaces collapsed; preserve deliberate user choices
  when the surface explicitly remembers them. Do not expand every section on
  first render or mount expensive hidden content merely to populate summaries.
- Keep the main browsing surface focused on its Things. Give substantial tools
  such as LiDAR capture their own page, with clear navigation back. Use ordinary
  Thing browser cards, selection and context menus for saved and pending items;
  distinguish device-only storage from an explicit cloud save.
- Put secondary actions in the relevant Thing or page context menu instead of
  crowding breadcrumbs and headers. Keep setup beside or directly below its
  device item, and hide setup once that device is already configured. Preserve
  a keyboard- and touch-accessible menu trigger; right-click cannot be the only
  way to reach an action.
- Show the ten most recent location-log entries initially, newest first. Put an
  inline **Show more** control immediately below the list to fetch the next page.
  This is a presentation batch size, never a retention or total-history limit.
- Compose headings, summaries, controls and repeated fields as individually
  editable Builder blocks. Check collapsed, expanded, menu, loading, empty and
  error states at desktop and mobile widths, including the bottom of the page.

## Quiet surfaces: one design system for every Thingtime UI

Original requests (verbatim, 13 December 2026):

> “Can you please come up with some design system pages and examples / docs to simplify the Thingtime design system so there aren't these heavy carets, so many indentation insets and so many borders and ugly buttons please?”

> “Can you please apply these exact same design improvements and principles to all areas and parts of Thingtime please so it's all cohesive and all uses 1 design system and framework please … Also add AI_ALL Thingtime repo relative instructions for agents that they should follow these principles and look at design docs and examples when creating UI and features please”

- Before creating or changing any user-visible UI, read
  [docs/design/QUIET_SURFACES.md](docs/design/QUIET_SURFACES.md) and open the
  matching live examples at `/docs/design-system` (**Quiet surfaces**,
  **Disclosure rows**, **Button weights**, **List rows**; source in
  `remix/app/routes/docs/design-system/entries/quiet.tsx` and the
  `*Stories.tsx` files beside it). Copy the nearest example instead of
  inventing a new look. This applies to React components, Builder blocks,
  saved Component/Webpage Things, embeds, docs pages and native shells.
- Thingtime has one design system. Take every surface, row, button, field,
  chip and disclosure from the `QUIET` recipes in `remix/app/theme/quiet.ts`
  (`quietStyle`, `quietSx`, `quietStateRules`) or from the shared Chakra theme
  variants in `remix/app/Providers/Chakra`, which must stay in step with those
  recipes and the `--tt-*` tokens. Do not define a local bordered `surface`, `card`,
  `control` or `badge` object, hard-code a colour or radius, or add a second
  styling framework. When a recipe is missing, add it to `quiet.ts` with a
  test and a design-system example in the same change.
- The five rules:
  1. **One frame.** The screen, sheet or panel is the only box. Sections
     inside it are spacing plus a small label, never another bordered or
     filled card. No box inside a box.
  2. **One inset.** Text starts 16px from the region edge everywhere. Nested
     content, open disclosures and form groups do not indent again.
  3. **Hairlines, not boxes.** Separate rows in a list with a single
     hairline (`QUIET.rowDivider`). Do not put a border around each item.
  4. **Chevrons, not carets.** A disclosure shows one 16px trailing chevron
     that rotates when open. Never ship the browser's native `<details>`
     triangle or a `▶`/`▾` text glyph.
  5. **Weights, not outlines.** Buttons differ by fill: one primary (ink)
     per region, quiet (wash) for other actions, plain for dismissals and
     the resting state of a destructive action, and danger fill only on the
     confirmation step. No outlined buttons, inputs or chips; fields and
     chips are a wash or tint.
- Keep the budget in `QUIET_BUDGET`: at most one frame per region, a 16px
  text inset, one primary button per region and no outlined controls. Every
  button and page control is one size: 32px tall with 12px horizontal padding
  (`QUIET_CONTROL_HEIGHT`, Chakra `size="sm"`, the theme default); fields are
  36px and rows 48px. Do not pass `size="md"`/`size="lg"` or set a height or
  padding on a button outside a landing-page hero. Every pressable target keeps the visible
  `:focus-visible` outline from `QUIET_STATES`; removing a border must never
  remove the focus indicator or drop non-text contrast below 3:1 for a
  control whose boundary carries meaning (checkbox, radio, switch track).
- Radii come from the tokens: `--tt-radius-sm` for buttons and fields,
  `--tt-radius-xs` for the row hover wash, `--tt-radius-pill` for chips. Do
  not use a larger radius for a control. `--tt-radius-sm` is 8px at the
  default radius scale.
- Text on a wash (`--tt-surface-alt`, `--tt-surface-hover`) is `--tt-ink` or
  `--tt-text`, never `--tt-muted` or `--tt-faint`; a placeholder is `--tt-text`
  at regular weight. A one-of-many switch uses `QUIET.segmented` with
  `segment`/`segmentOn`: the chosen option is a card-colour fill in ink.
- There is one control of each kind. A dropdown is a native `<select>` or a
  Chakra `Select`; never hand-roll a styled one. The theme also draws the open
  list where the browser allows it; Safari and Firefox show the system list.
- Pass no `size`, `variant`, background, border or radius to a field, dropdown,
  tick box or switch. Fields are 36px with 14px text, tick boxes are 16px, and
  a button's `size="xs"` is only an alias of the 32px `sm`.
- A search field is a plain Chakra `Input`, with `InputGroup` and
  `InputLeftElement` when it has an icon. Do not give one page its own look.
- These rules work with
  [Compact, collapsible multi-section interfaces](#compact-collapsible-multi-section-interfaces):
  sections still fold, using the disclosure row instead of a bordered
  `<details>` card.
- Verify a changed surface against the budget. Run
  `corepack pnpm --dir remix run test:theme` and
  `corepack pnpm --dir remix run test:quiet-surfaces:browser`, then check the
  real surface at desktop and mobile widths in light and dark themes. Update
  the design-system examples and `QUIET_SURFACES.md` when the system itself
  changes, so the docs stay the source that other agents copy from.

## Power users: no arbitrary product limits

Thingtime is for power users and should stay simple to use at any scale. Do not
impose arbitrary file-size, character-count, field-count, item-count, or similar
limits on features, uploads, text inputs, imports, or exports. A product limit is
allowed only when the user explicitly requests it for that particular feature.
Use streaming, chunking, pagination, backpressure, cancellation and resumable
operations to manage resources without rejecting or truncating valid user data.
Processing batch sizes are implementation details, not maximum user data sizes.
Preserve authorization, integrity validation and legitimate storage accounting.
Where a protocol or external platform has an unavoidable constraint, identify it
accurately, handle it transparently where possible, and explain the concrete
constraint rather than presenting an invented Thingtime limit. Remove existing
arbitrary caps in the flow being changed, including hidden UI/server mismatches.

## One permissions table for every token-creation screen

Original request (verbatim, 13 December 2026):

> Can you please update Thingtime so access tokens include all possible feature scopes and all options are multi select tickable / includable please. And add a rule that all permissions based work should have mirrored updates to any sharing token creation config screens please ❤️❤️❤️❤️

Follow-up request (verbatim, 13 December 2026):

> Can we make it a system where permissions uses a database style config and then token generation just pulls from there so that 2 lists don't need to be kept in sync somehow? :O ❤️❤️❤️❤️❤️

- The permissions table, `remix/app/api/utils/auth/permissions.ts`, is the
  only list of grantable permissions. Each row is one permission with a column
  per screen: `token` (Settings → Token minter, the agent-request popup
  `/agent-requests`, the MCP connection page, token request validation) and
  `app` ("Login with Thingtime" consent and `/api/v1/oauth/scopes`).
  `PAT_SCOPE_CATALOG` and `APP_SCOPE_CATALOG` are derived from it. Never add a
  scope list, scope id array or per-screen catalog anywhere else.
- To add or change a permission: edit its row, then add or change the guard in
  the route that serves it. Guards (`getScopedActor`, `getScopedUser`,
  `resolveThingsActor`, `resolveActor({ thingsScope })`) only accept ids from
  the table (`TokenPermissionId`, `CapabilityPermissionId`), so a route cannot
  check a permission nobody can grant. `npm --prefix remix run test:pat-scopes`
  (`permissions.test.ts`) fails when a screen does not offer exactly the
  table's rows, when a guard checks an id outside the table, or when a
  capability row gates no route.
- A new screen that creates or configures a token or share must read the table
  too, and be added to the screen checks in `permissions.test.ts`. Audience
  changes also cover the share and audience pickers.
- Offer every option as a tick box (multi-select). When two options cannot
  coexist, explain it inline (ticking one unticks the other) instead of
  switching to radio buttons. Presets are shortcuts that tick scopes; the owner
  can still tick or untick each scope.
- Least privilege still applies: new scopes start unticked, capability scopes
  are exact (no parent or broad grant implies them), and each screen says when
  a scope reaches past the Things fences or audience.
- Bump the API capability features whose permissions changed, update
  `docs/agent-get-requests.md`, the feature maps and TESTING.md, and add a test
  that grants the new permission and calls the gated route.
- Example (13 December 2026): Van Hunter, a Grok bot using the Lopu HTTP
  client, asked for a token to call `POST /api/v1/lopu/network`, which needs
  `lopu.chat`. The approval popup offered only Things presets as radio
  buttons and tokens could not hold `lopu.chat`, so the approved token got
  401 "Sign in with a full account.". The fix put the Lopu and Actions
  capabilities in the shared catalog, let `getScopedActor` accept a token
  holding the literal scope, and made every option in the minter and popup a
  tick box. The follow-up moved both catalogs into the permissions table and
  typed the guards against it, so this cannot recur by forgetting a screen.

## Feature maps — read the map for the domain you touch

`docs/feature-map/` holds one short map per domain (attachments and media,
sharing and audiences, things and folders, posts and feed, API endpoints and
capabilities, UI shell and menus, auth and accounts, local development). Each
lists the routes, service modules, the authorization helper every read/write
must call, the UI entry points, the registration steps and the tests to run.
Before broad `graphify`/`rg` exploration, read the map for the domain you are
changing; when you add a route, service, menu action or test script, update the
map in the same PR. Maps link to `FUNDAMENTALS.md`, `TESTING.md`, the API docs
registry and design notes instead of duplicating them.

## Recurring development lessons — 2026-09-11

These rules come from the [two-month PR review](docs/ai-guidance-review-2026-09-11.md)
(750 PRs active from 11 July to 11 September 2026, including 707 opened in that
window). The review links each family to PRs and current source. Promotions,
closed PRs and historical validation are evidence, not proof of current delivery
or authorization for new work.

### Start with the current implementation and task owner

- Inspect the checkout, unmerged/staged files, branch, current remote base and
  relevant open PRs before editing. Preserve unrelated work; use an isolated
  worktree when the attached checkout is conflicted or belongs to another task.
- Check the relevant TODO, active claims and existing implementation before
  starting a second solution. A stale TODO or an open promotion can describe
  work already present. Compare actual source trees and retained regression
  coverage before calling a PR redundant; do not count generated Graphify or
  changelog-only differences as feature delivery.
- Keep one implementation and one policy source. Extend shared helpers,
  registries and UI components before adding parallel versions. When consolidating
  duplicate work, preserve distinct tests, review findings and unfinished
  acceptance checks, and link the surviving PR.
- Read dated decisions as history. Confirm the current client entry, runtime,
  contracts and deployment before applying an old fix. The web app currently
  uses Vite, React Router in non-framework mode and Nitro; `entry.client.tsx`
  mounts with `createRoot`. Do not add SSR/hydration machinery to repair a stale
  chunk, client cache or missing-route problem without reproducing that cause.
- When work exposes a build, test, setup or runtime failure, trace the cause and
  repair the canonical entry point, dependency declaration, bootstrap step or
  contract that let it recur. Verify the repaired path from a clean or missing
  dependency state when practical. A manual install or one-off retry may unblock
  the current run, but it is not the final fix; record a focused regression or
  runbook check so later worktrees encounter the repaired workflow.

### Carry new fields through the whole data path

- Trace editor/composer → `useApi` request shaping → route/body validation →
  canonical write utility → storage → public/read projection → rendered view.
  Adding a field to a component or schema alone is insufficient. Inspect
  `remix/app/hooks/thingsRequestPayload.ts` whenever post/comment payloads change.
- Await the live Editor.js save snapshot before freezing a create/edit payload.
  Test changing formatting or typing and immediately pressing Publish, before
  the autosave debounce. Preserve native rich text, whitespace, media order,
  layout and plain-text fallback through real browser transport and exact-ID
  readback, then reload the permalink and reopen the editor.
- A retry after an uncertain write must reuse the original operation identity
  and immutable payload. Do not turn ambiguous completion into a second post,
  upload, action, recording result or billing charge.

### Preserve useful state while enforcing identity boundaries

- Paint cached state immediately for the same viewer and resource, then
  reconcile in the background. Distinguish cold start, stale-but-usable data,
  retryable failure, forbidden and not found. Do not turn a network failure into
  an empty-success screen or discard good content during Retry.
- Scope caches and draft ownership to the relevant account, API origin, target
  and access/link context. Reset protected view state before a new identity
  renders. Fence async loads, saves, prompts and native callbacks with operation
  identity/generation and cancellation; an old completion cannot mutate a newer
  screen, session, recording or retry request.
- Protect optimistic edits from older reads. Cover fast repeated toggles,
  out-of-order replies, background refresh during mutation, rollback and reload
  convergence. Test every consumer of the shared result, including feed,
  profile, permalink, nested comments and cached thread reads.
- Keep drafts mounted across equivalent modes such as Chat → Voice → Chat.
  Preserve user-entered settings across migrations, page/modal switches and
  app restarts; do not reseed defaults on every render or store write.
- Use the canonical persistence codec. Date-like strings remain strings,
  explicit Dates retain type, legacy executable tags stay inert, and cycles
  remain supported. Test persistence, undo and cross-tab transport together;
  never restore `eval` of saved content or echo remote sync writes indefinitely.

### Treat sharing as a stored dependency and audience problem

- Reuse the shared composition traversal in `remix/app/api/utils/webpages/`
  and `actions/sharedComposition.ts`. Keep rendering, dependency discovery,
  collaborator-write validation and private copying consistent. Traverse only
  authorized stored references under bounded work budgets; visitor input, query
  values, action results, labels and condition operands must not create grants.
- For every sharing change, cover page/component/schema roots, schema controls,
  action references, HTML attributes, CSS/responsive media, saved/default args,
  page-instance overrides, conditional output branches and composed templates.
  Shared writers must also be refused when they inject inaccessible dependencies
  through an argument-only edit or an inactive branch.
- Reauthorize the outer root and each independently readable foreign-author
  audience boundary on every read/run/copy. Preserve standalone ACLs, hidden
  links, groups, app namespaces and revocation. Do not borrow an author's or
  visitor's unrelated private authority. Shared read-only actions cannot mutate
  saved data or mint persistent owner action-run records.
- Private copies need fresh owned identities and rewritten executable/media
  bindings; test copying a copy. When the feature promises independent files,
  copy authorized exact-version bytes through normal upload approval, quota,
  moderation and transactional binding, with cleanup on refusal/failure.
  Verify the copy after source edits, revocation and deletion. Stub image bytes
  prove UI/authorization paths only; real object-store independence needs its
  own evidence. Preserve validated linked-media records without arbitrary fetches.

### Keep storage, uniqueness and migrations coherent

- Keep MongoDB indexes to the smallest performant set. Define index creation at
  the highest reusable Thing abstraction through the central index registry and
  shared query builders. Logs, posts, media and other kinds must prefer common
  property paths and the existing general Thing indexes instead of adding one
  index per kind or field. Reuse or generalize an existing index wherever it can
  serve the query correctly and efficiently.
- A new index is a rare, evidence-backed exception. Before proposing one, inspect
  existing definitions and representative `explain('executionStats')` plans;
  document why shared indexes or a better query/property layout cannot meet the
  need. Heavily favor performance and optimization: compare scan/sort work,
  latency, write amplification, storage and index-budget headroom. Do not force
  a slow scan merely to reduce the count, or assume one wildcard/compound index
  can satisfy every sort, uniqueness constraint or TTL lifecycle.
- Keep reusable index definitions, shared property semantics and query ordering
  aligned across writers and readers. Consolidate kind-specific indexes when
  practical, preserve authorization and uniqueness, and explicitly opt only
  safe-to-delete kinds into shared TTL policies. Retention that refunds credits,
  deletes external media or updates accounting requires its canonical cleanup
  lifecycle. Verify replacement performance and live rollout before retiring
  old indexes; never remove a required constraint to meet a numeric target.

- Keep user-writable crystal fields separate from protected root `uniqueKeys`
  identities. Never add a kind-blind unique crystal-path index or reserve normal
  data-property names as the permanent fix. Trace **every** generic, dedicated,
  bulk and migration writer; a dedicated poll/passkey/relationship path can miss
  a helper used elsewhere. Test hostile same-name data alongside legitimate
  writes and real concurrent create/move/toggle behavior.
- Use the canonical logical UTF-8 byte measurement and storage transactions.
  Account, app and app-user admission must agree on the same delta; unknown,
  malformed, stale or reconciling ledgers stay explicitly unavailable. Do not
  display unknown as zero, bypass admission or silently fall back to
  non-transactional writes.
- Match each transaction's Mongo client/session to its collections. Identity,
  auth and control-plane operations stay home-pinned; content follows the
  selected data plane. Exercise transaction-dependent paths on a disposable
  replica set through the real API; standalone Mongo or utility mocks cannot
  prove that transaction contract.
- Migration scans must retain all protected envelope fields required by the
  real validators/accounting code. Cover seeds, legacy rows, optional additions,
  malformed rows, interruption, retry and concurrent writers. Declare prerequisite
  ordering; keep readiness fenced until reconciliation reaches a fixed point.
  Diagnose with allowlisted field labels, not raw secret-bearing documents.
- Before changing an index, inspect the executable index/query plan, all writer
  versions and DB-sharing previews. Preserve uniqueness through backfill,
  activation/drain and retirement. Keep CI telemetry in its home `ciControl`
  satellite with its retention policy. A merged index plan does not prove a
  production migration or index retirement has happened.

### Keep private data private across every projection

- Whitelist public fields at the server boundary. A UI visibility toggle is not
  redaction. Owner-only email preferences must not expose email in public
  profiles; root data, search, metadata, notifications and diagnostic projections
  must preserve their own privacy boundaries. Check anonymous, owner, other-user,
  administrator and scoped-token callers as relevant.
- Normal vault/diagnostic reads remain redacted. Reveals require the current
  permission and fresh verification bound to account, session, origin and the
  exact selected item; recheck immediately before disclosure. Responses are
  private/no-store, transient display is cleared at identity/navigation/lifecycle
  boundaries, and passwords/passkey evidence never follow an origin fallback.
- Keep source/attachment lifecycle and upload-approval checks on the server.
  Test revocation between read and commit, namespace escape, wrong-account
  references and private metadata in logs/toasts. Preserve protected storage
  projections rather than weakening validators to get a migration green.

### Keep Vercel variables minimal and configuration in the vault

- Keep Vercel environment variables to the absolute minimum. Store application
  configuration, provider credentials and environment-specific values in the
  Thingtime vault, scoped to the deployment environment, instead of duplicating
  them across Vercel production, preview, development or custom environments.
- Keep only irreducible startup values in Vercel: the minimum needed to identify
  the environment and securely reach and unlock the vault. Do not create a
  circular dependency by storing the only vault bootstrap credential inside
  that same vault. Reuse platform-provided deployment metadata where possible.
  A new Vercel variable requires a documented bootstrap necessity.
- Resolve configuration through a central server-side vault abstraction with
  explicit environment selection, validation and bounded caching. Preserve
  production/development isolation and fail closed when required configuration
  is unavailable; never silently borrow another environment's credentials.
  Keep secrets out of client bundles, build artifacts, logs and public APIs.
- Migrate existing Vercel values through the canonical vault workflow. Verify
  each affected environment's build and runtime behavior, rotation and recovery
  before removing the old value. Keep a bounded rollback path and document
  fork-safe setup with placeholders rather than real credentials.

### Register and negotiate the real executable API

- API changes must update route implementation/import map, canonical docs,
  semantic feature versions, generated capability coverage and every dependent
  client's small requirement map. Check both manifest generators:
  `createApiCapabilitiesManifest` in `remix/app/docs/apiDocs.ts` and
  `thingtimeCapabilityManifest` in
  `remix/app/api/utils/capabilities/thingtimeCapabilities.ts`.
  Bump the affected feature deliberately; a commit SHA is not compatibility.
- Smoke the built Nitro/Vercel handler, not only a helper: discovery endpoints
  must return JSON with the selected origin and expected feature versions, not
  HTTP 200 containing the SPA shell. Verify routing before filesystem/SPA fallbacks.
- Test matching/missing/breaking capabilities, wrong origin, invalid JSON,
  timeout and retry after deployment. Failed negotiation must allow a fresh
  manifest fetch; an older rejection must not clear a newer in-flight check.
  Preserve the canonical bounded checker rather than scattering cached probes.
- Test stale-tab behavior across alias changes. Use the shared bounded
  stale-chunk recovery guard; never introduce a reload/retry loop to mask failure.

### Complete the actual login and consent flow

- Trace options/authorize → browser or host → exact callback → verification →
  live session/account read in the requesting client. Browser success text,
  launching OAuth or receiving a code alone does not prove the host connected.
- Preserve exact redirect/origin checks, PKCE, session revocation and one-use
  verified challenges. Cover cancellation, timeout, competing tabs/autofill,
  replay, provider refusal and account changes; release only the operation's own
  state. Do not loosen callbacks or permit arbitrary origins to repair one host.
- Thingtime's host-native `login_thingtime` is the anonymous MCP bootstrap;
  account/data tools stay OAuth-protected. Do not replace the native handoff with
  a terminal login that leaves the user's current chat disconnected.

### Verify UI behavior on every requested surface

- Follow [Quiet surfaces](#quiet-surfaces-one-design-system-for-every-thingtime-ui)
  for every sheet, settings surface, list, form and `*Blocks.ts` file.
- Reuse the design system and shared modal/layer, settings and input components.
  Include meaningful customization with safe defaults; avoid implementation-only
  settings. Popup and dedicated Settings views must share category behavior and
  deep links, including reload, back and Open settings page.
- Check mouse, keyboard, touch/long-press and actual editing focus. Menus must
  remain clickable rather than start a drag; global undo must not steal native
  text undo or IME input; another editor's save/remount must not wipe the caret.
- Open drawers, nested menus, tool history, pickers and confirmation cards at
  desktop and narrow mobile widths. Exercise long labels, multiple attachments,
  sticky navigation and scrolling to the bottom. Use the shared layering system
  instead of arbitrary z-index escalation; ensure focused controls and Send stay
  reachable. Compilation and closed-state screenshots cannot prove these states.

### Separate proposals, execution, history and delivery

- Lopu has no gender; use **it**. Use the existing Lopu notification primitives.
- A tool proposal/approval request is not a completed action or a runtime error.
  Show the real approval card through the intended non-mutating proposal path;
  execution needs the existing server-verified grant for that exact operation.
  Plain-text assent, a prior successful receipt or reopened history is not a
  reusable grant. Historical cards remain non-interactive.
- Later replies may use bounded, sanitized first-party historical receipts as
  evidence. Preserve success/failure/request distinctions, omit raw results and
  credentials, and never replay an action solely to reconstruct its history.
- Persist notification history independently of delivery preferences. Save final
  stream text once with idempotency; retain muted events and complete history,
  keeping bell and history counters distinct. Account changes cannot misattribute
  messages. Test long text through schema projection and credential redaction.
- Track saved notification → delivery attempt → provider acceptance → actual
  device display separately. Keep full Thing IDs in payloads; APNs collapse IDs
  must meet the byte limit through the canonical stable hash, not truncation.
  Expose only allowlisted provider diagnostics and retire invalid device tokens.

### Native apps and recordings need native acceptance

- Iterate with `corepack pnpm@10.12.1 --dir electron dev:parallel`, the repo's
  unsigned Electron development app, rather than repeatedly packaging and
  signing `Thingtime.app`. Keep its bundle identity,
  user data, local web port, process names, and any helper or LaunchAgent
  separate from `/Users/lopu/Applications/Thingtime.app` so both apps can run
  at once. If a feature needs a parallel dev lane that is missing, add durable
  scripts/configuration for it during the task and document how to start,
  inspect, stop and clean it. Do not let a dev app replace or stop the user's
  installed signed app or its Node service.
- Use a specifically built, separate Thingtime Mac development app on this
  machine for feature testing and ongoing development usage. Keep a verified
  development build available for that usage; clean up only superseded builds
  and task-owned temporary resources. If Node/XPC, TCC or another security
  boundary requires signing, build and verify a signed development app with a
  stable, distinct development identity and installed path. Check the real
  protected operation there; unsigned acceptance does not prove that boundary.
- Treat `~/Applications/Thingtime.app` as the stable production app. Rebuild or
  reinstall it only when a new Mac feature merged into `main` makes a newer
  version available. Verify the fetched `main` source, merged feature and
  version/build against the installed app before using the canonical stable
  build/install workflow. Never install an unmerged branch or worktree build
  over it. Follow the development/production policy below for final delivery.

- For user-visible native telemetry, verify the real running app against an
  independent operating-system reading on the user's machine. For Thingtime
  Mac development, use the separate development build installed for this
  purpose; stable release acceptance remains a separate check after the
  eligible `main` update. Exercise the
  full collector → local/remote transport → selected origin → rendered control
  path for the paired device and account, in every promised view. Record which
  fields have actual values and which macOS truly omits. Synthetic tests,
  successful builds, API snapshots and a card full of placeholders do not
  establish feature acceptance. If a selected origin lacks a needed capability,
  provide a working local path or treat delivery as blocked and say so.
- When QA exposes a missing value or broken path, fix the underlying path and
  add a regression check before release. Update `TESTING.md` for the new bug
  class; do not convert the observed failure into an accepted exception.

- Negotiate an explicit native feature version; the existence of a generic bridge
  does not prove microphone recording, Watch delivery or Live Activity support.
  Verify selected origin, generated build settings, signed entitlements and the
  installed bundle. Keep simulator, signed archive, TestFlight processing and
  physical-device acceptance separate in release notes.
- For macOS, preserve stable app/signing identity, exact installed paths and
  serialized helper lifecycle. Confirm the running installed executable,
  current permission preflight and the real protected operation after rebuilding.
  Unknown/stale permission state is not denied; a visible enabled macOS toggle is
  not proof. Permission changes remain explicit user actions.
- Preserve recoverable audio/drafts until durable completion. Bind processing to
  current consent, owner, source version/privacy, device and selected processor;
  recheck before disclosure and transactionally before commit. Retries, leases
  and completion receipts must not duplicate transcripts, reminders or charges.
- Explicitly selected saved recordings do not authorize automatic discovery of
  all recordings, bulk processing or processor opt-in. A personal-processing
  selection must not silently fall back to cloud. Keep transcripts relational.
  Use disposable synthetic fixtures and exact cleanup; distinguish transport
  tests from actual transcription/provider and physical Watch/iPhone acceptance.

### Keep controller work idempotent and on the right branch

- Inspect the protected implementation on `github-actions` and the thin product
  listeners before fixing CI. A product PR cannot repair controller code absent
  from its tree; a workflow-only branch cannot run a product build it lacks.
- Admit events before provisioning runners or models. Recognize canonical
  automation markers even under an owner PAT, while preserving actual human
  replies quoting those markers. Re-fetch queued source comments and PR/head
  identity before expensive work; skip superseded/deleted/automated events.
- Use durable per-work ownership and appropriate per-PR concurrency. Coalesce
  duplicate events and skip unchanged status writes. Do not cancel unrelated PRs
  through a global concurrency key, let skipped siblings suppress required work,
  or open competing repair PRs for the same known defect.
- Recheck exact heads, bases, reviews, required checks and provider deployments
  after source or base changes. A started run, queued merge, status comment,
  skipped matrix job or green warning-only check is not completion. Identify
  cancelled, pending, missing and failing checks accurately.
- Merge authorized changes through the normal PR process after required checks
  and reviews pass. After merge, correlate the merge SHA, deployed source,
  actual alias and behavior; ancestry alone cannot prove a feature was shipped.

### Preserve evidence without turning old results into policy

- Reproduce the failure before fixing it where practical. Add a meaningful
  regression at the boundary that missed it, and update the affected manual
  section in `TESTING.md`. Test a browser transport defect through the real
  browser/API path and a race with controlled ordering or concurrent requests.
- Read the relevant script and prerequisites before claiming coverage. Explicitly
  run required opt-in integration tests; a default skip, negative-only probe,
  mock provider, or unapproved fixture is not positive end-to-end acceptance.
- Report the exact checks and limitations of the changed scope. Do not freeze old
  error counts, quotas, deployment URLs or device build numbers into rules.
  Preserve remaining acceptance work in the PR note instead of declaring a
  baseline error, emulator or generated plan to be live success.
- Finish source/docs edits and stage new documents before Graphify refresh. Use
  `scripts/graphify`; verify the source fingerprint and each new document in both
  the graph and manifest. AI extraction is off (see "graphify" below), so a graph
  without it is complete. Use the immutable snapshot/cache policy below.

## Agent browsers and editable tasks

- For Character coordination, follow [the Characters runbook](docs/characters.md#agent-coordination)
  and run `npm --prefix remix run characters:preflight -- --origin <selected-origin>`.
  A Cloudflare 403 from an ad hoc Python probe does not prove Characters are
  unavailable. Use the supported origin-scoped discovery path, distinguish edge
  refusal from capability/authentication/membership failures, and continue
  independent work. Never spoof clients, copy browser credentials, change origins
  or bypass authentication or credential controls to recover coordination.
- Follow [the agent-browser runbook](docs/agent-browsers.md) for task-owned
  testing in the Thingtime Mac app, installation, CLI claims and live viewing.
  Keep tasks, todos and progress as editable Things; the native adapter owns
  device browser installations, claims and separate task-owned browser processes
  and profiles.
- Scope a native task to its origin, database identity, owner and Thing ID.
  Claim separately for each concurrent agent; never reuse another claim's
  handle or mutable browser profile. Use separate Chrome profiles/browser
  processes and VMs where needed to isolate task execution; preserve independent
  accounts, credentials, databases and mutable test data.
- Full-app acceptance must cover independent data and authentication, rendered
  desktop/mobile task controls, live viewing and cleanup. A fixture, healthy API
  or build alone is not evidence that the installed feature works.
- Do not require network sandboxing, network isolation, outbound deny rules,
  IP allowlists or browser/backend network restrictions for AI-agent work.
  Normal network access is allowed within the task's authorization. This rule
  supersedes older network-sandbox requirements in local instructions, runbooks
  and historical acceptance checklists. Keep Chromium/Electron's normal process
  sandbox and all account, credential, permission and data safeguards enabled.
- The live global credential policy remains authoritative: use the Thingtime
  password manager on the executing device through its supported interfaces.

## Fundamentals (read first)

Read `FUNDAMENTALS.md` before adding features. Non-negotiables:

- Everything is a Thing, and Thingtime is infinite and fully flexible for its
  users (`FUNDAMENTALS.md` §0, the main principle). A Thing is properties, a
  property is a name and a value, and a value is another Thing or an atomic
  primitive. The base item a user can create on any surface is the general
  node or Thing. Type is a choice made on top of it, each type may open
  narrower types, and a specialised thing can always be taken back up to a
  plain Thing. Never offer only fixed kinds such as "Add column" or "Add row";
  presets are shortcuts to a general Thing with properties set. Do not add
  limits or predefined boundaries to what users can do. Security boundaries
  stay. Run the five checks in §0 on every feature, review and answer.
- All data access goes through the Thingtime API
  (`remix/app/routes/api/v1/...`) and the API utils layer. UI, scripts, and
  tests never touch MongoDB directly.
- Seed and test by calling the real API (for example, seed users via
  `POST /api/v1/auth/register`), never by writing to Mongo directly, so seeded
  data and real signups share one code path.
- Use one `thingtime` database and the everything-is-a-thing model: entities
  (users, themes, feed algorithms, waitlist, posts, comments, schemas, and so
  on) live in `things` by `kind`, plus `sessions`, the single-purpose
  auth/email satellites (`passwordResets`, `authOtps`, `email_*`, `rosters`),
  and the `ciControl` satellite for every `ci-*` control-plane Thing (webhook
  telemetry with TTL retention — never written to `things`).
  `users`, `themes`, `feedAlgorithms`, and `waitlist` are legacy collections:
  update existing records in place, but never add new records. Use one
  connection source (`mongodb/config.ts` `getMongoUri()`). Physical
  collections are versioned: logical `things` lives at `things_v2`
  (`COLLECTION_SCHEMA_VERSIONS` × `mongodb/collectionNames.ts`). Always use
  `getCollection()` or the named getters, never a raw collection-name string.
  Drop stale generations only through the admin
  `drop-stale-collection-generations` migration. The canonical list is in
  `FUNDAMENTALS.md` §3.
- Appended/child data (reactions, comments, or any accumulating list) is
  relational: store it as its own atomic `things` document (`kind`) linked by
  `parentId` and aggregate it on read. Never grow an unbounded embedded array
  or map on the parent. See `FUNDAMENTALS.md` §3 ("Appended/child data is
  relational").
- Auth uses an httpOnly cookie carrying a signed JWT (`jti`/`sub`/`exp`) plus a
  Mongo `sessions` document for revocation. Bearer tokens are supported for
  API clients.
- All user-facing notifications go through the Lopu toast
  (`components/Lopu/useLopu.tsx` — `useLopu()` / `useLopuStream()`), never raw
  Chakra `useToast` or `alert()`.

The active build roadmap lives in `TODO/claude-todo/`. The owner's engineering
decisions and thinking method are logged in `DECISIONS.md`; read it when
product direction or architecture tradeoffs matter. Default to
single-source-of-truth, determinism, test-equals-live cohesion, and merge
commits.

Evidence and sequencing sit upstream of that backlog, one stage per tree:
`NOTES/` holds dated, sourced observations and open questions that nothing has
committed to yet; `PLAN/` turns a note into gated milestones, metrics, and stop
conditions; `TODO/` is the actionable work; `DECISIONS.md` records the durable
fork once the owner decides. Write a note before a plan and a plan before a new
`TODO/claude-todo/NN-*.md`, and update the index that fronts each tree
(`NOTES/README.md`, `PLAN/README.md`, `TODO/TODO.md` plus
`TODO/claude-todo/README.md`) in the same change — those indexes are the entry
points, not the individual files.

### Everything is a Thing: shared actions and context menus

- **Fundamental architecture rule:** build common actions on the unified Thing
  model, shared context-menu system and canonical permission checks. A Thing's
  kind, page, card renderer or browsing mode must not arbitrarily determine
  whether a common Thing action exists. Extend the shared action contract and
  its consumers instead of implementing separate copies for individual views.
- **Archive example (owner guidance, 11 November 2026):** Archive belongs on
  every Thing-backed context menu when the current user has the appropriate
  permission, including posts, comments, apps, folders, Builder items and
  ordinary Things. Adding Archive only to `/things`, or excluding `builderMode`,
  does not deliver this feature. Everything is a Thing; the shared action must
  follow the Thing wherever its context menu is presented.
- Derive availability from the canonical action and permission contract for
  the exact Thing, account and origin. Reauthorize on the server when executing;
  a visible menu item never grants access. Preserve protected-system boundaries,
  scoped-token restrictions, ownership and collaborator rules. A missing
  adapter or unsupported surface is an implementation gap to resolve or report,
  not permission to silently exclude that class of Things.
- Keep the action's meaning, mutation path, feedback and state updates
  consistent across consumers. For Archive, preserve content and relationships,
  define its visibility semantics explicitly, and provide a discoverable
  Archived/Restore path. Do not confuse archiving with deletion or file export.
- Verify the shared contract and representative real consumers: post/feed and
  detail menus, Builder app cards, folders and ordinary Things, on desktop and
  mobile. Cover authorized and refused actions, refresh/reload and restoration.
  A successful test of one page is not evidence that a shared feature works
  everywhere; inspect the menu consumers and record any uncovered surface.

## Local development and worktrees

- On local desktop sessions, use the PM2 ecosystem configs for local dev servers instead of starting duplicate ad-hoc app servers. The local alias `pm` may be available for PM2; otherwise use `pm2`. The root `ecosystem.config.js` defines `thingtime-stack`, while `remix/ecosystem.config.js` defines the Nitro + React Router dev app `tt-nitro-react-router-9999`, with Vite on port 9999 and Nitro on port 10000. Prefer `npm run web-pms` from the repo root, or the compatibility alias `npm run remix-pms`, to start or restart the local web app — it is now the blessed lifecycle command (it cleans up the previous timestamped app and starts a fresh one). Do **not** use a raw `pm2 restart ecosystem.config.js`: the app name carries a clock-time suffix that is re-stamped on each config load, so a raw restart would spawn a duplicate instead of restarting in place. Do not restart the PM2-managed web dev app after every source edit; it has rebuild/hot reloading. Restart only for env var changes, dependency/native-binding changes, server config changes, a crashed/stale process, or an explicit user request. Stop/restart the managed app before claiming a local dev-server state.
- Type checks, installs and builds share four slots on the owner's Mac (owner,
  24 December 2026: "build the queue"). The next free slot goes to the kind with
  the fewest commands running, so a kind that is alone may use all four. This
  replaces the rule of one type check at a time and its `pgrep` step.
  - `npm`, `pnpm`, `npx`, `corepack`, `cargo`, `swift` and `xcodebuild` queue by
    themselves in agent shells. Start tools through them: a full path such as
    `node_modules/.bin/tsc` skips the queue.
  - `[heavy-queue] waiting for a slot` means the command is queued, not hung. Do
    not kill it or start it again. Run these commands in the background or with a
    long timeout.
  - See the queue with `cat ~/.local/state/heavy-queue/*.ticket`. The code and
    settings are in the private repository `lopugit/graphify-queue`.
- Worktree dev servers: `remix/scripts/worktree-ports.cjs` is the single source
  of truth for local dev ports, the PM2 dev app name, and the full PM2 app
  definition (`pm2AppConfig`, which `remix/ecosystem.config.js` and
  `remix/scripts/dev-pm2.cjs` both consume). The main checkout keeps Vite 9999 /
  HMR 9998 / Nitro 10000; a linked git worktree gets a deterministic port trio
  (11000-19899, hashed from the worktree directory name). Ports are
  deterministic and stable across restarts. The PM2 **name** is
  `tt-nitro-react-router-9999` (main) or `tt-wt-<worktree>-<web-port>`
  (worktree), plus a clock-time suffix (e.g. `-1005am`, 12-hour, colon-free)
  showing when the app was last started. `remix/vite.config.ts`,
  `remix/scripts/dev.mjs`, and `remix/scripts/dev-nitro.cjs` resolve ports
  through the same module; `TT_WEB_PORT`/`TT_HMR_PORT`/`TT_API_PORT` env vars
  override. The port shown in the app **name** is always the deterministic
  derived port (the stable identity used for cleanup); a `TT_WEB_PORT` override
  changes the port the stack actually binds but not the name/base, so
  start/stop still match and never orphan.
  - `npm run web-pms` — start/restart this checkout's stack (deletes any prior
    app sharing the stable base name, then starts a freshly time-stamped one, so
    restarts never orphan a process).
  - `npm run web-pms-stop` — remove this checkout's PM2 dev app (matches on the
    stable base, any timestamp).
  - `npm run web-ports` — print this checkout's derived ports and names.
  - `npm run web-ports:all` — list every thingtime dev app PM2 knows about
    across worktrees, with ports, status, and start time.
  - `node remix/scripts/dev-pm2.cjs start --cwd <other-worktree>/remix` — start
    another worktree's stack under PM2 with a correctly derived, time-stamped
    name even if that checkout predates this tooling (the name is assigned at
    pm2-start time).

  If a derived port is already taken, Vite fails fast (strictPort) — set the
  TT_* overrides. Fresh worktrees deliberately do not copy dependency trees:
  pnpm's symlink graph is not portable between checkouts. Run
  `npm run worktree-setup` to bootstrap or repair Remix dependencies from the
  shared pnpm store. The canonical dev/build/lint entry points run the same
  check automatically and retry one forced relink if pnpm's links stay stale.
  When preview/testing tooling needs to own the dev-server process (it usually
  cannot attach to the PM2-managed port), run a second foreground stack beside
  PM2 on a free trio: `TT_WEB_PORT=<web> TT_HMR_PORT=<hmr> TT_API_PORT=<api>
  npm --prefix remix run dev`. Keep any tooling config that hardcodes worktree
  ports (for example `.claude/launch.json`) untracked.
- Fresh worktrees: run `npm run worktree-bootstrap` (or let the tracked
  `post-checkout` hook do it on first checkout). It relinks remix dependencies,
  copies missing ignored env files from the main checkout, writes the
  derived-port `.claude/launch.json`, and sets this worktree's `core.hooksPath`
  to the relative `.githooks` so stale hooks from another checkout never run
  here. Keep `core.hooksPath` relative; an absolute path shared across
  worktrees runs one checkout's hook files everywhere.
- Local attachment bytes: set `THINGTIME_LOCAL_ATTACHMENT_STORAGE_DIR` in
  `remix/.env` (see README "Local attachment storage") so uploads, previews,
  downloads and archives work without the private bucket. Seed realistic data
  with `node remix/scripts/seed-fixture.mjs create` (real API only) and remove it
  with `cleanup`; never insert attachment records into Mongo by hand.
- Codex-managed worktrees use the root `.worktreeinclude` to copy ignored local
  setup into new managed worktrees. Keep tracked files and every
  `node_modules/` directory out of `.worktreeinclude`: copied pnpm symlink
  trees can be incomplete and were roughly 1.5 GB. Preserve intentional env
  files and local generated state needed for validation; rebuild Remix
  dependencies with `npm run worktree-setup` and install other workspace
  dependencies through their normal package-manager command when needed.
- When cloning or checking out branches under `.test-branches/`, copy the
  parent checkout's local env files into the clone before running install,
  dev, build, or smoke checks. Preserve matching paths for root `.env*` files
  and nested app env files such as `remix/.env*`; keep secret-bearing env files
  untracked and never commit secrets. `remix/.env.auto` is untracked and
  generated; `remix/scripts/pre-dev.sh` rewrites it on the next dev/build run.
- Inspect `git config --get core.hooksPath` and `scripts/graphify hook status`
  before changing hooks. Graphify post-commit/post-checkout hooks are active on
  this machine; do not overwrite them with the older empty `.githooks/` setup.
  Preserve repository-wrapper snapshot handling. Branch awareness itself needs
  no hook: local checkouts generate untracked `remix/.env.auto` via `pre-dev.sh`,
  and Vercel reads `VERCEL_GIT_COMMIT_REF` at build and runtime.
- If local web dev 500s with a missing `bcrypt_lib.node` native binding, run `corepack pnpm --dir remix run ensure-bcrypt`, then restart the PM2-managed `tt-nitro-react-router-9999` app. The app `postinstall`, `dev`, and `build` scripts also run this check automatically.

## Thingtime Mac development and production delivery

- All Thingtime Mac development work, including bundled UI/assets,
  dependencies, build settings, helpers and daemons, must be tested and used
  on this machine through a specifically built, separate development app.
  Use the canonical parallel development workflow; build the final changed
  source, start that development app and exercise the affected surface before
  handoff. A commit, PR or cloud build alone is not local acceptance.
- Keep the development app's bundle identity, installed path, profile/user data,
  database, ports, processes, helpers and LaunchAgents separate from the stable
  `~/Applications/Thingtime.app` and its services. Preserve the stable app and
  user data. Do not stop, replace or reinstall it as routine feature delivery.
  Add durable parallel tooling when a required development lane is missing.
- Keep the stable app connected to Production (`https://thingtime.com`)
  unless the user explicitly requests a different stable-app connection.
  Use the separate development app for local and preview test connections.
- Use fast unsigned development builds where appropriate. When signing or a
  privacy permission is required, use a stable, distinct development bundle
  identifier, signing identity, entitlements and path; install the verified
  development bundle under its own name in `~/Applications/`. Verify its
  signature with `codesign --verify --deep --strict`, executable path, permission
  preflights and real protected operations after rebuilding. Never reuse the
  production app identity or migrate its data to make development tests pass.
  Explicit user presence and privacy-consent requirements remain in force.
- Keep a verified development build available for testing and ongoing usage.
  Stop obsolete task-owned processes and remove superseded generated artifacts
  without removing the active development build, user state or live work.
- Rebuild/reinstall the stable `~/Applications/Thingtime.app` only when a new Mac
  feature merged into `main` makes a newer version available. Before replacing
  it, fetch and verify the canonical `main`, identify the merged feature and
  candidate source SHA, and compare candidate version/build with the installed
  app. Build stable releases from verified `main` source; never use unmerged
  feature-branch/worktree changes or treat a newer timestamp alone as a release.
  This installation condition grants no permission to merge or push `main`.
- Replace the stable app only through the guarded installers:
  `corepack pnpm@10.12.1 --dir electron run install:local` for a clean build of
  freshly fetched `origin/main`, or the in-app updater / Thingtime Recovery for
  a notarized main release. They read the commit recorded in the signed bundle
  and refuse anything else. Never copy a bundle over `Thingtime.app` with
  `ditto`, `cp` or a hand-written script, and never bypass a refusal. Install
  every other build (a branch, PR prerelease, unsigned release or worktree
  build) as a separate app: `install:local --separate[=<name>]` or **Install as
  separate app**. That gives it its own name, bundle identifier, profile,
  ports and no system-wide helpers, beside the stable app. See
  `electron/README.md` (Stable app: main only; Separate apps).
- Incident (13 December 2026): the Codex chat "Add Mac display on/off controls"
  ran a hand-written `/tmp/thingtime-display-install.sh` that copied its
  `codex/linked-mac-display-power` build (PR #1639) over
  `~/Applications/Thingtime.app` 18 minutes before that PR merged. The stable app
  was then 98 commits behind `main`, without the Quiet surfaces redesign or
  password vaults, until another session reinstalled it from `main` on
  14 December. The branch commit became an ancestor of `main` after the merge,
  so "is it in main?" is not the test; "is it exactly freshly fetched
  `origin/main`, built clean?" is. The correct path was
  `install:local --separate` for testing and the guarded stable install only
  after the merge.
- For an eligible stable update, run canonical verification, signing and
  installation checks before replacement; preserve the known-good app on
  failure. Use `ditto` or the canonical installer to preserve signatures and
  bundle contents. Quit the old app cleanly, retain its settings and user data,
  restart only affected services through their canonical lifecycle, and launch
  the installed copy. Verify its signature, running executable, version/build
  and relevant smoke checks, including signing-sensitive operations. Never
  force-quit unsaved work or change privacy grants without required consent.
- Report development build/output and installed paths, source revision, running
  build, smoke-check evidence and remaining limitations. Distinguish development
  acceptance from stable release acceptance. Report an ineligible stable update
  as intentionally deferred; do not replace the stable app to close a task.
- Thingtime Recovery, Commander and other native apps retain their existing
  local-delivery requirement: rebuild affected apps from final changed source,
  run their canonical tests/signing workflow, install verified bundles under
  their own names in `~/Applications/`, launch and verify the installed copies
  before handoff. Preserve known-good installations and user data on failure.
  For targets that cannot run on this Mac, use the supported simulator or
  connected test device and report the exact verified target. This requirement
  never authorizes replacing the stable Thingtime app with development work.

## Commander macOS distribution signing

- For Commander direct-distribution builds, prefer an installed `Developer ID Application` identity whenever one is available. Do not silently fall back to `Apple Development`, `Apple Distribution`, or ad-hoc signing for a release build: those identities do not provide the same Gatekeeper contract.
- Keep local iteration explicit with `COMMANDER_SIGNING_MODE=development`; production/direct-distribution builds must fail closed when no Developer ID Application certificate and private key are installed.
- Keep Apple Developer and notarization credentials in the Keychain or CI secret store only. Never print, export, commit, or copy their values into project documentation.

## Browser and UI validation

### Configurable images and files

- Every configurable or customizable image/file usage across Thingtime must use the shared upload-first pattern: offer an upload picker as the primary control and an optional **Use URL instead** button that reveals a URL field. Reuse the shared media/upload components; do not introduce URL-only settings. Preserve previews, replacement/removal, progress, retry, and unsaved drafts. Use canonical server-validated attachment purposes, target/slot authorization, moderation, quota accounting, and cleanup; a pasted URL remains a validated fallback and must never bypass these boundaries.

### Feature customization defaults

- Every new user-facing feature or meaningful product addition must include a reasonably chosen settings surface for the behaviors users are likely to want to customize. Choose safe, useful defaults; avoid exposing implementation-only knobs; preserve existing preferences through migrations; and document what each control changes. If a feature genuinely has no meaningful user choice, no setting is required.

### Seamless inline loading

- Use one subtle inline loading icon, animation, or progress bar beside the
  affected control or content region. Never stack or repeat visible loading
  messages for the same operation, or replace a usable screen with loading
  text, a blocking spinner, or a skeleton.
- Keep existing content, search results, input, focus, and scroll position
  usable during same-account background refreshes. On a true cold start,
  reserve the content's layout and show only the single inline indicator;
  do not flash empty-result messages before loading finishes. Clear protected
  content immediately when its account, origin, authorization, or lock state
  changes.
- Give the indicator an accessible status label and appropriate busy semantics
  without duplicate screen-reader announcements. Respect reduced motion, avoid
  flicker and layout shifts, and replace a failed or stalled load with one
  clear inline error and a working retry action.
- Apply this across pages, extensions, popups, dialogs, cards, lists, and
  controls. Verify cold start, cached refresh, searching while loading, empty,
  error/retry, and identity changes before declaring the flow complete.

### Rendered interaction verification

- For rendered browser validation in Codex Desktop, prefer the in-app Browser first when it is available. If localhost is blocked there, or the user explicitly asks for Chrome, use the Codex Chrome tab control workflow (`chrome:control-chrome`) before falling back to standalone Playwright. Keep Chrome checks read-only unless the user requested an action, and do not inspect cookies, local storage, passwords, or profile data.
- Before finishing a PR, run the manual checklists in `TESTING.md` for every
  area the PR touches, and add a line there whenever a new bug class is fixed
  so the regression is covered permanently.
- For layout or alignment changes, always verify the affected screen in a live
  browser window before finishing. Use screenshot evidence or measured element
  bounds across the relevant desktop/mobile viewport so centering, max-width,
  overflow, and overlap behavior match the request.
- Optimistic rendering at all times (UI house rule): never replace prior or
  cached content with a loading screen, blocking spinner, or skeleton. Render the
  last-known value instantly from cache/local state and refetch in the
  background, reconciling (and reverting on failure) when fresh data lands.
  Use the single inline indicator above for refreshes and true cold starts. Use the
  synchronous `~/hooks/localCache` tier (localStorage, keys `tt-<domain>`) for
  anything that gates first paint; the async localforage `thingtime` blob
  cannot seed the first render. Examples: the account switcher paints its
  last-known roster on open instead of "Checking accounts…"; post reactions
  toggle instantly before the API returns; the emoji picker's Recently Used
  list paints from cache while the server list loads.

## Data and API conventions

- Appended/child data (reactions, comments, any accumulating list) is
  relational: its own atomic `things` doc (`kind`) linked by `parentId`,
  batch-aggregated on read (one query per kind, never N+1), never an unbounded
  embedded array/map on the parent. Canonical rule lives in `FUNDAMENTALS.md`
  §3 ("Appended/child data is relational").
- Physical MongoDB collections are versioned (`things` lives at `things_v2`):
  always reach collections through `getCollection()`/the named getters in
  `api/utils/mongodb/collections.ts`, never a raw name string. Canonical rule
  lives in `FUNDAMENTALS.md` §3 ("Physical collections are versioned").
- New `/api/v1/...` endpoints must be registered in THREE places or Nitro
  404s them: the route file (`remix/app/routes/api/v1/.../_name.tsx` exporting
  `loader` for GET / `action` for POST), the import map in
  `remix/server/routes/api/[...].ts`, and an `apiEndpointDocs` entry in
  `remix/app/docs/apiDocs.ts` (Nitro's explicit route table is derived from the
  docs registry via `apiV1RouteKeys` — there is no hand-maintained `apiRoutes`
  list in `remix/nitro.config.ts`; documenting the endpoint IS the
  registration, and each entry also auto-generates two `-docs` smoke tests).
  Copy the themes family for conventions: utils in
  `remix/app/api/utils/...` returning `{ ok:false, status, error } |
  { ok:true, ... }` unions, `json` from `~/api/http` (use `readJsonBody` for
  size-capped mutation bodies), auth via `getCurrentUser(request)`, public
  projections that whitelist fields, new collections + indexes in
  `ensureIndexes()` and the FUNDAMENTALS §3 table.
- When adding or changing a feature that depends on private/non-public
  configuration, external dashboards, secrets, deploy settings, or environment
  variables, also document the fork-safe setup steps in `README.md`. Use
  placeholder values only; never copy real tokens, passwords, project secrets,
  or account-specific credentials into public docs.
- Thingtime email delivery work must stay aligned with the owned-stack plan in
  `docs/email-owned-architecture.md`. App/auth code enqueues through the shared
  email service boundary — `sendEmail()` in
  `remix/app/api/utils/email/service.ts`, backed by the `email_messages` outbox
  and its deliverability satellites (FUNDAMENTALS §3) — rather than calling SES,
  SMTP, or another transport directly, so provider-backed and self-hosted
  delivery share the same templates, events, suppressions, compliance checks,
  and audit trail. New mail must map onto an existing `EmailStream`
  (`transactional`, `newsletter`, `notification`) instead of adding a fourth
  name for the same traffic.
- For Vercel dashboard links, do not use `VERCEL_GIT_REPO_OWNER` as the
  dashboard owner slug; that value is the Git provider owner. Prefer Vercel API
  project/deployment data when `VERCEL_API_TOKEN` is available, or an explicit
  `VERCEL_DASHBOARD_TEAM_SLUG` env var for tokenless dashboard links.

## GitHub push and PR publishing

- Base new feature worktrees on freshly fetched `origin/main`. Create a
  distinct `codex/<task-slug>` branch and verify the starting SHA and clean
  worktree before editing.
- Open all Thingtime PRs against `main`. For a PR owned by the current task,
  correct an unintended base only after checking the resulting diff against
  `main`; preserve explicitly requested bases and unrelated PRs.
- Agents have standing authorization to merge their authorized Thingtime PRs
  into `main` through GitHub's normal PR process. Verify the exact head, base,
  scope, required checks and reviews, and follow any task-specific hold. Use the
  repository's supported merge queue or auto-merge where appropriate. Verify the
  actual merge and record the merge SHA. Direct pushes or other direct ref
  updates to `main` still require explicit authorization.
- When user-requested feature work reaches a verified completed state, merge
  its PR into `main` as a required completion step, even when the user did not
  write "please merge into main when complete." Complete the normal PR process,
  required checks and reviews, and verify the actual merge before reporting the
  feature complete. An explicit task-specific instruction to keep work local,
  stop at review, use another integration branch, or hold the merge takes
  precedence. If merging is genuinely blocked, preserve the branch and PR,
  report the exact remaining blocker, and do not claim full delivery.
- The deployed CI controller on `github-actions` remains a separate runtime
  surface. Inspect it before changing CI and distinguish merging source into
  `main` from updating the deployed controller.
- The repository may not have a configured Git remote in a cloud checkout. The
  canonical repository URL from `package.json` is
  `https://github.com/lopugit/thingtime.git`.
- If no remote exists, add it with:

  ```sh
  git remote add origin https://github.com/lopugit/thingtime.git
  ```

- Pushing still requires GitHub credentials or a pre-authenticated remote. If
  `git push -u origin <branch>` fails with
  `could not read Username for 'https://github.com': No such device or address`,
  commit locally, preserve the PR metadata where tooling allows, and tell the
  user the exact authentication blocker and local branch name.
- GitHub app/plugin tools are available only when the current agent environment
  exposes them. Check available tools first; otherwise use authenticated Git
  or GitHub CLI.
- GitHub CLI can be installed in Ubuntu-based containers with
  `sudo apt-get update && sudo apt-get install -y gh`.
- If `GH_TOKEN` or `GITHUB_TOKEN` was added after the environment started, it
  may not be visible to the current shell. Check only for variable names, never
  values, and restart the environment if needed.
- A fine-grained token for `lopugit/thingtime` needs Contents read/write and
  Pull requests read/write. Keep it in `GH_TOKEN` or `GITHUB_TOKEN`; never put
  a token in chat, logs, docs, commits, command output, or a credential-bearing
  remote URL that could be printed.
- After every successful push, clearly report the remote branch, for example:
  `Pushed to origin/codex/example-branch`.

## Linting, type checks, and package managers

- The repository root `.eslintrc.json` extends `next/core-web-vitals`, but the
  current checkout does not include a `next/` workspace or root-level
  `eslint-config-next` dependency.
- `remix/.eslintrc.json` intentionally sets `"root": true` so Remix linting
  stops at the app config rather than inheriting the root Next.js config.
- Prefer this targeted command for changed Remix files:

  ```sh
  corepack pnpm --dir remix run lint:files -- <changed remix files>
  ```

  This entry point also repairs missing pnpm links in fresh worktrees before
  ESLint starts.
- Run `corepack pnpm --dir remix run typecheck` and
  `corepack pnpm --dir remix run typecheck:ratchet`. The tracked TypeScript
  error baseline is zero; the ratchet is a failing gate, not warning-only.
  Fix diagnostics rather than raising the baseline, suppressing errors,
  excluding source or weakening compiler/lint settings. Baseline updates may
  only preserve or lower the count and must reject compiler failures.
- Run the full Remix lint command before delivery as well as focused checks.
  ESLint errors fail; warnings currently have no numeric budget. Do not claim
  zero warnings, formatting coverage or stronger compiler strictness from a
  passing error gate. See `docs/static-analysis-baselines.md` for commands,
  audit evidence, coverage limits and follow-up priorities.
- Use the package manager already used by the workspace being changed. For
  Remix checks, prefer `pnpm --dir remix ...`. Avoid lockfile changes unless
  dependency changes are intentional.

## iOS development and releases

- The native iOS app lives in `iOS/` and uses XcodeGen; treat
  `iOS/project.yml` as the source of truth and run `xcodegen generate` inside
  `iOS/` before `xcodebuild` checks. Keep generated `.xcodeproj` files
  untracked.
- When simulator-validating a non-default web URL, pass `THINGTIME_WEB_URL` as
  an explicit `xcodebuild` build setting (for example
  `xcodebuild ... THINGTIME_WEB_URL=http://127.0.0.1:9999 build`) and verify the
  built app's `Info.plist`; shell environment alone can be overridden by the
  xcconfig default.
- Before TestFlight, signing, or Apple Developer auth work, read
  `iOS/AGENTS.md` for the iOS-local App Store Connect env/key/profile flow.
- Use `bundle exec fastlane beta` from `iOS/` for TestFlight uploads. Provide
  App Store Connect API key, issuer, team, and bundle identifier values through
  environment variables only; never commit `.p8` keys or account-specific
  signing secrets.
- Prefer `iOS/scripts/testflight-beta.sh` for TestFlight uploads. It loads
  ignored values from `iOS/.env` when present, then runs the Fastlane `beta`
  lane from `iOS/`. Put `THINGTIME_WEB_URL` and Apple signing/API values in the
  shell environment or `iOS/.env`; keep only placeholder examples in git.
- If iOS TestFlight export fails with `Cloud signing permission error` or `No
  profiles for '<bundle id>' were found` while an App Store provisioning
  profile is already installed, set `PROVISIONING_PROFILE_SPECIFIER` to that
  profile name. The Fastlane lane keeps automatic signing by default and uses
  manual export mapping only when this variable is present.
- The iOS Fastlane build lane syncs an Apple Distribution certificate and App
  Store provisioning profile via the App Store Connect API key before
  archiving. Use `SKIP_CERT_SYNC=1` or `SKIP_PROFILE_SYNC=1` only when the
  correct signing asset is already installed and that sync should be skipped
  intentionally.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- If the `graphify` binary is not on `PATH`, install it from the upstream
  repository with:

  ```sh
  pipx install git+https://github.com/safishamsi/graphify.git
  ```

  Verify with `graphify --help` before continuing.
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- Use the repository wrapper, `scripts/graphify`, for queries and mutations. It
  routes Graphify through immutable content-addressed snapshots under
  `graphify-out/snapshots/v1/`, hydrates a private semantic cache from immutable
  variants under `graphify-out/cache/semantic-cas/v1/`, and
  refreshes ignored root aliases so ordinary `graphify query` remains
  compatible. It retains one active portable snapshot by default and prunes
  superseded snapshots after successful activation; use
  `GRAPHIFY_SNAPSHOT_RETENTION=<positive integer>` only for an explicit bounded
  local need. Do not invoke mutating commands through the bare binary in this
  repository.
- After changing code, Markdown, docs or PDFs, run `scripts/graphify update .` to
  keep the graph current. It uses no AI and has no API cost.
- **AI extraction is off.** The owner asked for this on 23 December 2026: "let's
  just keep all AI analysis of docs disabled for now". Do not run
  `scripts/graphify extract`, pass `--backend` or `--semantic-file`, use the Codex
  LLM proxy, or start subagents to read docs for the graph. Only the owner can
  turn it back on. Do not report missing AI coverage as a limitation.
- On the owner's Mac, the `graphify-queue` add-on also copies code comments,
  docstrings and the text under each doc heading into the graph, where
  `graphify query` finds them. To make the graph richer, write clear headings,
  comments above functions, links between docs, and code names in backticks.
- Never commit mutable `graphify-out/graph.json`, `manifest.json`,
  `GRAPH_REPORT.md`, or `cost.json` root files. They are ignored symlink aliases
  selected by the wrapper. Commit the selected immutable snapshot directory,
  the wrapper's removal of superseded snapshots, and any new
  `graphify-out/cache/semantic-cas/` variants instead; the upstream mutable
  `graphify-out/cache/semantic/` directory stays ignored.
- A commit SHA cannot name generated output included in that same commit.
  Thingtime therefore keys snapshots first by a source-only Git-tree
  fingerprint that excludes `graphify-out`, then by the Graphify version and
  portable output bytes. Identical builders deduplicate; divergent valid
  outputs coexist and merge additively instead of line-merging an atomic JSON
  pair.
- On an old branch that still carries legacy root artifacts, take either side
  for the entire legacy generated set, remove those root files from tracking,
  and run `scripts/graphify update .`. Do not hand-merge graph JSON or combine
  a graph from one run with a manifest from another.
- `graphify-out/graph.html` and snapshot-local HTML are untracked derived viz.
  The wrapper regenerates them with a high node limit. Immutable semantic-cache
  variants and portable snapshots are tracked; hydrated semantic data, AST
  caches, stat indexes, locks, work directories, and mutable aliases stay local.
- The design, migration procedure, integrity rules, and research references
  live in `docs/graphify-content-addressed-snapshots.md`.

## Delivery messaging

- When finishing a branch update in this workspace, always report the pushed remote branch and the PR URL.
- If a PR exists (or was created), include the PR URL in your completion response.
- For a PR made for a Builder change or feature, also say why it exists: see
  [Say why a Builder pull request exists](#say-why-a-builder-pull-request-exists).
- For every web-app branch or PR delivery, actively discover its Vercel preview before finishing: inspect the PR checks or deployment status first, then the Vercel project deployments when needed. Always include the most recent reachable branch preview as a clickable `Preview:` link in the completion response. If no reachable preview exists, is pending, or cannot be verified, explicitly say so and include the relevant PR check or deployment dashboard link with the reason; never silently omit preview status.
- When making or validating deployment, Vercel, hydration, environment, or local
  runbook workflow changes, add a concise dated entry to `remix/CHANGELOG.md`
  under `[Unreleased]` before finishing.
- For large PRs or PRs with several rounds of debugging, add or update a
  PR-specific note in the root `PRs/` directory named with the PR number,
  branch slug, and PR title slug, then keep `remix/CHANGELOG.md` as a concise
  grouped summary that links to the detailed PR note.

## Preserved global AI_ALL.md — reference snapshot, 2026-09-11

The following block retains all 38,768 bytes of the global source at review
capture (SHA-256 `72fa2b188df422ce376dfb18b8db5987f76d4714e090b24c1ef2c272f9f56881`).
It is source material, not another active instruction layer. Live global policy
still comes from its canonical path; make global updates there only. Keep the
repo's current wrapper, immutable Graphify outputs, contribution lanes and
runtime guidance above. In particular, this archive's generic mutable-Graphify
and browser/scheduling guidance must not undo current applicable instructions.
Refreshing this archive does not authorize running its commands or editing any
global symlink. Keep the preserved block verbatim when updating this repo file.

<!-- global-ai-all-snapshot:start -->
````markdown
# Canonical global AI instructions (non-waivable)
- `/Users/lopu/.AI/AI_ALL.md` is the only writable canonical global AI instruction file. Make every global instruction update directly to that exact path.
- `/Users/lopu/.codex/AGENTS.md` and `/Users/lopu/.claude/CLAUDE.md` must always remain symbolic links resolving to `/Users/lopu/.AI/AI_ALL.md`. Never create or maintain separate mirrored copies.
- Never write, edit, patch, copy, synchronize, redirect output to, or otherwise replace either global symlink path. This prohibition includes editing through the symlink even when it currently resolves to `AI_ALL.md`.
- Never run `cp ~/.AI/AI_ALL.md ~/.codex/AGENTS.md` or any equivalent `cp`, `cp2`, `rsync`, `install`, `mv`, `tee`, shell-redirection, editor, or patch command targeting the global `AGENTS.md` or `CLAUDE.md` paths. Copying identical content is still forbidden because it can replace a symlink with a regular file.
- After changing `AI_ALL.md`, run `/Users/lopu/.codex/bin/sync-ai-all --check`. If either link is absent, incorrect, or a regular file, use only `/Users/lopu/.codex/bin/sync-ai-all --repair` to restore it; the repair command is the sole permitted mutation of those two symlink paths and backs up unexpected regular files first.

## Also read my Codex instructions
After reading this CLAUDE.md, always read my global Codex guidance and follow any
applicable instructions there:
- `~/.codex/AGENTS.md`
- `~/.codex/AGENTS.override.md` if it exists; apply it after `AGENTS.md` because
  it takes precedence.

When working inside a project directory, also locate and read the applicable
project `AGENTS.md` files before editing or making project decisions. At minimum,
read the project-root `AGENTS.md`, every `AGENTS.md` on the path from the project
root to the current working directory, and any `AGENTS.md` in subdirectories that
contain files you will inspect or modify. If multiple instruction files conflict,
the more specific project-local `AGENTS.md` wins over broader guidance unless a
higher-priority global instruction explicitly says otherwise.

If anything in Codex or project `AGENTS.md` files conflicts with this CLAUDE.md,
CLAUDE.md wins.

# graphify
- **graphify** (`~/.Codex/skills/graphify/SKILL.md`) - any input to knowledge graph. Trigger: `/graphify`
- **graphify** (`~/.claude/skills/graphify/SKILL.md`) - any input to knowledge graph. Trigger: `/graphify`
When the user types `/graphify`, invoke the Skill tool with `skill: "graphify"` before doing anything else.

## Finding my Claude Design questionnaire answers
My prototypes are built in Claude Design (claude.ai/design, also in the Claude
Desktop sidebar). When I ask for the answers I gave to a project's intake
questionnaire ("Claude has some questions"), get them from Claude Design — NOT
from Cowork/desktop chat history or local session files:
1. Open claude.ai/design with the Chrome tools (I'm logged in as NF).
2. Open the relevant project (e.g. "Thingtime project launch" = my first
   Thingtime prototype build).
3. Answers are at the top of the project's chat, in the opening
   "Questions answered" block. The exact question wording is collapsed;
   the stored record is the field:answer list.

# Graphify folder workflow
- For every Codex session with an attached folder where the task involves folder, file, repo, codebase, docs, or project-content work, use graphify as the default folder map before broad manual inspection.
- Before folder work, check the target root for `graphify-out/graph.json`. If it is missing, initialize the folder with the full graphify flow, not a raw partial extraction: prefer `/graphify <folder>` or run `graphify extract <folder>` and then run the cluster/report/html generation step supported by the installed CLI, such as `graphify cluster-only <folder>` plus the equivalent HTML/export step. A finished initial build should leave usable portable outputs such as `graphify-out/graph.json`, `graphify-out/graph.html`, `graphify-out/GRAPH_REPORT.md`, `graphify-out/manifest.json`, and `graphify-out/cost.json` when the corpus and CLI support them.
- Run folder/file/codebase questions through the graphify CLI before broad `rg`, `find`, `ls`, or one-off file reads: use `graphify query "<question>" --graph <folder>/graphify-out/graph.json`, and use `graphify path` or `graphify explain` for relationship tracing.
- Graphify query hard rule: before every `graphify query`, convert the request into concrete graph vocabulary such as changed files, routes, symbols, functions, classes, or domain nouns; never seed with generic package metadata terms like `repository`, `api`, `package`, `scripts`, `dependencies`, `name`, `version`, `license`, `homepage`, `bugs`, `env`, or `config` unless that metadata is the target.
- If graphify skips, removes, or would delete `graphify-out/graph.html` because the refreshed graph is above the default visualization limit, regenerate the HTML export with an explicit high limit so the portable graph output stays present. Use `GRAPHIFY_VIZ_NODE_LIMIT` set above the current graph node count with generous headroom, for example `GRAPHIFY_VIZ_NODE_LIMIT=1000000 graphify export html` from the project root, or rerun the refresh/export command with that environment variable. Do not accept a `graph.html` deletion solely because the default viz cap was too low; only skip HTML when generation is genuinely impossible or the user asks to skip it, and state that limitation plainly.
- For graphify builds that need semantic/LLM extraction on this machine, use the local Codex LLM proxy by default instead of a direct provider key: first confirm `http://127.0.0.1:4768/api/health` is healthy or start `codex-llm-proxy` with PM2 from `/Users/lopu/things/code/lopugit/llm-proxy`; run graphify with `OPENAI_BASE_URL=http://127.0.0.1:4768/v1`, `OPENAI_API_KEY="$(cat ~/.codex-llm-proxy/key)"`, `GRAPHIFY_OPENAI_MODEL=codex-default`, `--backend openai`, `--max-concurrency 4`, and `--api-timeout 7200`. Never print the local proxy key in chat, logs, docs, commits, or command output.
- Do not let missing, slow, or failed semantic/LLM extraction prevent a usable graphify build. If the proxy or semantic backend is unavailable, report the limitation plainly, continue with structural/code-only extraction or update, and still run the cluster/report/html generation step from whatever graph data exists. State that docs, Markdown, PDFs, images, or other non-code content were not semantically indexed when that fallback is used.
- After changing files or folders in an initialized target, always refresh the graph. Use `graphify update <folder>` for incremental refreshes and do not do a full rebuild unless the graph is missing, corrupted, explicitly requested, or the incremental path cannot handle the change. If only code files changed, run the code-only update path and skip semantic extraction. If Markdown, docs, PDFs, images, or other non-code corpus files changed, run the semantic update/extract path with the local proxy when available, then rerun the cluster/report/html generation step so the portable outputs stay current. If semantic extraction is unavailable or fails, fall back to the code-only update and still regenerate the available outputs, with the limitation stated clearly.
- For every git repo with `graphify-out/` or any newly initialized graphify output, verify the repo-local graphify hooks and merge driver before the first graph-related commit, merge, or PR push. Run `graphify hook status`; if either `post-commit` or `post-checkout` is missing, run `graphify hook install` from the repo root and then rerun `graphify hook status`. Also ensure `graphify-out/graph.json` is routed through Graphify's union merge driver: set `git config merge.graphify.name "graphify graph.json union merge"` and `git config merge.graphify.driver "graphify merge-driver %O %A %B"` when missing, add or preserve the tracked `.gitattributes` line `graphify-out/graph.json merge=graphify`, and verify with `git check-attr merge -- graphify-out/graph.json`. After a merge-driver merge, regenerate the derived portable outputs (`GRAPH_REPORT.md`, `graph.html`, `manifest.json`, `cost.json`) with `graphify cluster-only <folder>` or the appropriate update/export step rather than hand-resolving generated graphify files.
- If graphify is missing or the folder cannot be initialized/updated, install or repair graphify when permissions allow; otherwise report the blocker plainly instead of silently falling back.
- Keep graphify-generated artifacts in sync and update each project's ignore rules so the useful graph outputs are committed while temporary/local graphify internals are ignored. Commit portable outputs such as `graphify-out/graph.json`, `graphify-out/graph.html`, `graphify-out/GRAPH_REPORT.md`, `graphify-out/manifest.json`, and `graphify-out/cost.json`; ignore machine-local or regenerable files such as `graphify-out/.graphify_python`, `graphify-out/.graphify_root`, `.graphify_*` temp/cache files, chunk files, and other graphify scratch folders unless explicitly requested.

# Shell session hygiene
- If Bash prints `syntax error: unexpected end of file` followed by `error importing function definition for '<name>'`, assume the current AI process inherited stale or malformed exported Bash functions (`BASH_FUNC_*`) before the user's fixed startup files could run.
- Prefer renewing into a fresh login Bash with the current startup files after clearing the stale inherited function-export environment. The goal is a clean login Bash, not a long-running non-login workaround.
- Do not try to fix this by launching another login Bash from the same polluted Bash environment alone: Bash imports exported functions before it reads `.bash_profile`, `.bashrc`, or `BASH_ENV`. If import spam appears, use a sanitized launcher only as a bridge to clear or avoid inherited `BASH_FUNC_*` variables, then start a fresh login Bash so the current `.bash_profile` and `BASH_ENV` take effect.
- Verify the clean path with `bash -c 'declare -F add >/dev/null && echo has-add; env | grep "^BASH_FUNC_" || echo no-exported-functions'`. A healthy Codex/noninteractive shell should report the function is available and no exported functions are present.
- If a fresh login Bash is still noisy after sanitizing, tell the user the already-running Codex app/server process likely needs a full restart to drop the old parent environment.
- Do not edit zsh config for this Bash exported-function issue unless the user explicitly asks.

# Scheduled wake-ups
- **Never use `ScheduleWakeup` under any circumstance.** For a future or recurring continuation, use `/loop` with a standalone cron-scheduled automation/job instead of a chat-attached wake-up.
- Treat every `/loop` request as requiring a cron-backed scheduled automation, including when the user omits an interval. Never reinterpret a missing interval as "dynamic mode", immediate one-session execution, or permission to skip scheduling. Infer and state a reasonable cron cadence from the task context; ask the user only when the cadence materially affects safety or cost and cannot be inferred safely.
- The cron job is the wake-up mechanism: each run must inspect durable task state, check or resume the work, and continue it toward completion. Working on the task immediately in the current session is encouraged when useful, but it never replaces arming the cron job unless the user explicitly cancels the loop or asks for immediate-only execution.
- Every `/loop` task must be idempotent, detect already-running or already-completed work and no-op, prevent overlapping runs, persist enough state for a fresh scheduled run to continue safely, and include explicit completion or stop conditions. When the task is complete, the scheduled job must record completion and stop or disable further runs. Do not emulate scheduling with `sleep`, a foreground wait, or repeated wake-up calls.

# Browser automation preference
- For browser-dependent tasks, prefer using the user's live Chrome window or tab first when available, especially when the task may depend on logged-in state, cookies, extensions, or visible page context.
- Chrome extension control may be exposed through the Node/browser-client bridge rather than visible `chrome_*` tools; check that bridge before assuming the Chrome plugin is unavailable.
- If a live Chrome tab is unavailable, unsuitable, or cannot be controlled reliably, fall back to Playwright-based browsing.
- If Playwright browsing is needed but Playwright or its browser runtime is missing, install the required pieces when the current permissions allow it: Playwright package support, a compatible standalone Chromium/Chrome browser, and any Node/runtime compatibility dependencies needed for Playwright to launch successfully.

# UI change verification
- For every UI, frontend, or visual layout change, open the affected page or app in a Chrome tab before finishing the task whenever it can be run locally, on a preview URL, or in production. Inspect the changed states at the relevant desktop and mobile viewport sizes, then fix alignment, overflow, clipping, and overlapping issues before handing back.
- During that browser check, scroll each affected page from the top all the way to the bottom at the relevant viewport sizes. Verify that sticky elements, long content, section transitions, lazy-loaded content, and bottom-of-page content remain aligned and free of overflow or overlap.
- If the changed experience includes modals, pop-ups, drawers, menus, accordions, tabs, dropdowns, expandable panels, hover/focus states, or other nested dynamic content, interact with those controls so the relevant states are visible and testable. Fix layout, stacking, clipping, focus, and overflow issues in those opened states before handing back.
- If Chrome UI testing reveals an infinite scroll, recursive loading loop, repeating pop-up/modal/drawer, navigation loop, or any recursive clicking/scrolling edge case, do not keep interacting indefinitely. Stop that path, refresh the page once, and retry only once; if it gets stuck again, move on to the next test path or task and report the loop plainly.
- Treat text or controls sitting too high, too low, too far left, or too far right as layout defects. Also fix text that wraps badly, clips, escapes its container, collides with adjacent content, or causes horizontal scrolling unless the user explicitly asks to defer visual cleanup.

# macOS app local installation
- After successfully building and verifying a macOS `.app` bundle for local use, always copy the final runnable bundle into the standard per-user `~/Applications/` directory (plural) before treating the build as complete. Create that directory if it is missing, and report both the build-output path and installed path.
- Preserve code signatures, extended attributes, and bundle contents when copying, such as by using `ditto`. Resolve and validate the exact source and destination first; replace only the same named destination app, and never overwrite or delete another app bundle.
- Verify the installed copy itself with `codesign --verify --deep --strict` and a bundle executable check. Future launches and user-facing app links should use the installed `~/Applications/<AppName>.app` copy rather than a transient build, archive, DerivedData, or repo `dist` path.
- Do not install a partial or failed build. Run the project's required tests and canonical verification path first, and keep any prior known-good installed copy when verification fails.

# macOS privacy permission signing and testing
- For direct-distribution macOS builds, prefer an installed `Developer ID Application` identity and a secure signing timestamp whenever one is available. Do not silently replace it with `Apple Development`, `Apple Distribution`, or ad-hoc signing: those are distinct trust models and do not make a Gatekeeper-ready direct download. Keep development signing explicit and fail closed for a requested distribution build when the Developer ID identity is unavailable.
- Keep Apple Developer certificates, private keys, and notarization credentials in the Keychain or approved CI secret store only. Never print, export, commit, or copy them into documentation; notarization remains a separate requirement for public direct downloads.
- For apps that need Screen Recording, Accessibility, Automation, camera, microphone, or another TCC-controlled permission, establish a stable bundle identifier and stable Apple Development signing identity before asking the user to grant access. Do not use repeatedly changing ad-hoc signatures for iterative permission testing: macOS can retain a blue/enabled System Settings toggle for an older code requirement while rejecting the rebuilt app whose ad-hoc CDHash changed.
- Discover and validate the intended `Apple Development` identity with `security find-identity -v -p codesigning`; allow a project-specific override instead of silently falling back to ad-hoc signing. Keep the same bundle identifier, signing identity, entitlements, and installed application path across rebuilds. A signing-identity or designated-requirement change is a one-time TCC migration and must be reported to the user.
- Assemble and sign the runnable bundle in a clean, deterministic staging directory outside iCloud Drive, Documents File Provider, or another synchronized folder, such as `~/Library/Caches/<bundle-id>/bundle-stage/<AppName>.app`. This avoids Finder metadata, resource forks, and extended attributes that can make `codesign` fail with “resource fork, Finder information, or similar detritus not allowed.” Sign nested code first when present and the outer app last; use hardened runtime for the final app where supported, then verify the staged bundle with `codesign --verify --deep --strict`.
- Inspect and record the designated requirement with `codesign -dr - <app>` and the signing details with `codesign -dvv <app>`. Rebuild and sign a second time when establishing a new local workflow, then confirm the designated requirement remains identical even if the binary CDHash changes. Treat a changing designated requirement as a release-process defect before testing permissions.
- Install the exact verified signed bundle into `~/Applications/<AppName>.app` with `ditto`, verify the installed copy again, and launch only that installed copy. Before diagnosing TCC, use a read-only process check to confirm the running executable resolves to the installed path rather than `.build`, DerivedData, `dist`, or a stale copy elsewhere.
- Test each privacy permission independently using the appropriate preflight API, such as `CGPreflightScreenCaptureAccess()` for Screen Recording and `AXIsProcessTrustedWithOptions` without prompting for Accessibility. Request access only after an explicit user action; do not repeatedly call a prompting API on startup or after every failed refresh. The app should show actionable instructions and a button that opens the exact Privacy & Security pane.
- When System Settings shows the app enabled but the preflight still fails, inspect recent unified TCC logs for that bundle identifier and messages such as `Failed to match existing code requirement` before changing code or resetting permissions. Never print unrelated TCC records or sensitive application history. A stale grant after moving from ad-hoc to stable signing normally requires the user to switch that app off and on once in the relevant privacy pane, then quit and reopen the installed app.
- Do not automate a privacy-toggle change or run `tccutil reset` without the user's explicit confirmation at the moment of the action. Prefer the narrow off/on migration for the exact app; explain that `tccutil reset` can remove grants more broadly. After the user refreshes the grant, relaunch the installed copy and verify the real protected operation, not just the toggle or preflight result: capture an actual window for Screen Recording and perform a harmless focus/read operation for Accessibility.
- A permission-sensitive macOS build is complete only after tests pass, the staged and installed signatures verify, the installed executable path is confirmed, Screen Recording and Accessibility preflights match the visible settings, and the app successfully performs its protected operations after a rebuild made with the same stable designated requirement. Preserve a prior known-good installed bundle whenever any of those checks fail.

# MarkItDown first-read workflow
- MarkItDown is installed globally at `/Users/lopu/.local/bin/markitdown`, and the MarkItDown MCP server is installed at `/Users/lopu/.local/bin/markitdown-mcp`.
- Before reading any MarkItDown-supported file or URL, check `/Users/lopu/.codex/markitdown-filetypes.md`. If that file type is not marked with `[x]` or `[X]`, run it through MarkItDown first and use the Markdown output as the initial read.
- MarkItDown-supported inputs include PDF, PowerPoint, Word, Excel/spreadsheets, images with EXIF/OCR, audio with EXIF/transcription, HTML, CSV, JSON, XML, ZIP archives, YouTube URLs, EPUBs, plain text, and other formats supported by MarkItDown.
- Prefer the `markitdown` CLI for local files and the MarkItDown MCP `convert_to_markdown(uri)` tool for `file:`, `http:`, `https:`, or `data:` URIs when the MCP tool is available.
- Treat MarkItDown output as a first-pass reading aid, not a complete substitute for native inspection. If the Markdown output is too thin, loses structure, omits images/layout/charts/speaker notes/formulas/metadata, or the task needs exact structured data, open or parse the file with the appropriate native/domain tool as a fallback and state that fallback clearly.
- For text-native formats such as CSV, JSON, XML, HTML, and plain text, use MarkItDown when it improves readability or strips noise, but prefer direct parsing/native inspection when exact fields, rows, schema, markup, scripts, or data fidelity matter.
- If a file type is disabled in `/Users/lopu/.codex/markitdown-filetypes.md`, skip MarkItDown for that type and use the appropriate native/domain tool directly.

# Remote primary-branch safety (non-waivable)
- Never merge a branch or pull request into, enable auto-merge or a merge queue for, or push commits or ref updates directly to a remote repository's primary/default branch (`main`, `master`, or another server-designated default branch) unless an instruction explicitly authorizes that exact primary-branch action for that exact repository. If the repository or action is ambiguous, stop and ask.
- Primary-branch permission must be repository-specific. A direct user instruction or repo-local instruction counts only when it unambiguously applies to that repository and authorizes the relevant merge or push. Do not infer permission from requests to finish, publish, deploy, commit, push a feature branch, open a pull request, or perform related work, nor from a previous authorization for another task or repository.
- Without exact primary-branch authorization, work on a feature branch and, when otherwise permitted, push that feature branch and open or update a pull request. Leave the pull request open for review; do not merge it, enqueue it, enable auto-merge, or update the remote primary branch.
- Authorization for one repository never propagates to another repository. This includes related or external repositories, dependencies, services, SDKs, infrastructure repositories, submodules, sibling repositories, forks, and upstream projects touched while completing the same task. Each remote repository requires its own separate explicit primary-branch authorization.
- A repo-local primary-branch sync or auto-publish rule applies only to that repository. It never authorizes a primary-branch merge or push in any related external repository.
- For cross-repository work, identify each proposed primary-branch action separately and obtain permission for each repository before acting. Safe read-only work, local edits, feature-branch pushes, and pull requests may continue independently when otherwise authorized.

# GitHub project publishing
- All new projects should be initialized as git repositories and published to private GitHub repositories by default. If a new project has no GitHub remote, create a private repository for it before treating the project as durable work.
- Push owned changes to the private GitHub remote as often as practical: create focused commits for meaningful changes, use new branches for separate work streams, and push those commits/branches after verification unless the user asks to keep the work local.
- For existing repos, any file change is not complete until the owned changes are on a pushed branch and a GitHub PR exists, unless the user explicitly says not to commit, not to push, not to open a PR, or to keep the work local. Detached HEAD, unrelated dirty files, pending checks, failed non-blocking checks, missing preview URLs, or pre-existing untracked files are conditions to work around, not reasons to stop at local changes.
- Open every PR as a regular OPEN (ready-for-review) PR, never as a draft, unless the user explicitly asks for a draft. If an earlier step created a draft PR in the same task, mark it ready for review before handing back.
- If the checkout is on a detached HEAD after making or validating changes, create a scoped branch from the current HEAD before staging, preferably `codex/<short-task-slug>` unless the user requested another branch name. Then stage only the owned changes, commit, push that branch, and open a PR. Do not hand back "detached HEAD so I did not push"; detached HEAD means "make a branch here and publish it."
- If the worktree has unrelated modifications, leave them unstaged and continue. Use `git status --short`, `git diff --name-only`, and `git diff --cached --name-only` to confirm the staged set only contains owned changes. If user edits overlap the same files, preserve them and stage a narrow patch when possible; ask only when the overlap makes a safe commit impossible.
- If the current branch already has an open PR, push the owned commit to that branch and report the PR URL. If no PR exists, open a PR against the appropriate base branch after pushing. If the branch is protected, inappropriate for the task, or shared with unrelated work, create a new scoped branch from the current commit and open the PR there.
- If no GitHub remote exists, infer the canonical repo from local metadata when safe or create a private GitHub repo for new projects, then push. If the remote cannot be inferred for an existing project, ask one focused question instead of silently keeping changes local. If GitHub auth or network push fails after a real push attempt, keep the local commit, report the exact blocker and branch name, and do not describe the task as fully published.
- If CI, CodeQL, Vercel, or another deployment check is pending or failing for a reason unrelated to the change, still open a PR with the validation notes and current check state. Re-check after creating the PR and report the pushed branch, PR URL, latest check status, and any Vercel preview URL or dashboard link that exists.
- For every web-app branch or PR delivery, actively discover its Vercel preview before finishing: inspect the PR checks or deployment status first, then the Vercel project deployments when needed. Always include the most recent reachable branch preview as a clickable `Preview:` link in the completion response. If no reachable preview exists, is pending, or cannot be verified, explicitly say so and include the relevant PR check or deployment dashboard link with the reason; never silently omit preview status.
- Do not push secrets, local credentials, machine-specific caches, or generated private state. Add or update project ignore rules before publishing when needed.

# API capability manifests (non-waivable)
- Every externally reachable HTTP or remote API must have a machine-readable, origin-scoped capability manifest. Use independently versioned semantic feature identifiers (for example `api.devices`) as the compatibility contract; a Git commit SHA, deployment URL, route existence check, or UI build version is never sufficient compatibility evidence.
- The manifest must be generated from the API's canonical registry and active runtime route map. It must cover every executable endpoint, including intentionally undocumented diagnostics or internal routes, while publishing no account data, secrets, deployment configuration, filesystem paths, or environment values.
- Adding an endpoint, removing an endpoint, or changing an endpoint's request, response, permissions, side effects, pagination, or streaming behavior requires the same change to register or update its manifest feature. Bump the feature's SemVer deliberately: PATCH for compatible corrections, MINOR for compatible optional/additive behavior, and MAJOR for removals or incompatible behavior. Do not silently rely on a default version for a changed existing contract.
- Clients must ship a small explicit requirement map only for the features they use; they negotiate against the selected origin before persisting/activating an endpoint or performing dependent work. Require matching majors and the declared minimum compatible minor/patch. Keep any legacy route probe narrowly scoped, safe, time-bounded, and only for an explicitly supported no-manifest rollout path.
- Add or update automated coverage with every API change: assert every registered semantic operation and every active runtime route appears in the manifest, assert required client capability ranges accept compatible updates and reject missing/breaking features, and smoke the built server's manifest response. A route is not complete until this coverage, its manifest contract, API documentation, and client negotiation behavior are all updated together.

# Web app creation defaults
- For new web app creation requests, use Nitro, React Router in non-framework mode, and Vite unless the user explicitly asks for a different stack or an existing repo already requires one.
- For Vite apps that will be exposed through Tailscale Funnel, add or update a repo-local `vite.config.*` so `server.allowedHosts` includes the exact Tailscale Funnel hostname before handing back the public URL. Prefer an explicit hostname list for hosts the user controls; do not set `allowedHosts: true` unless the user explicitly accepts the broader dev-server exposure.
- For Funnel-backed Vite dev servers, bind the app to loopback, preferably `server.host: "127.0.0.1"` or the equivalent package script flag, and let Tailscale proxy from the public/tailnet listener into `127.0.0.1:<port>`. Do not use `0.0.0.0` for this pattern unless there is a specific non-Funnel reason to expose the dev server on every interface.
- Default visual direction for new web apps: clean, minimalist, greyscale, Vercel-style UI with restrained typography, neutral surfaces, and very little decorative color.
- New web apps should use a slide-out drawer pattern. When open on desktop and mobile, the drawer should be flush with the left, top, and bottom viewport edges with `0` spacing on those sides. If the current viewport does not require a 100% width drawer, leave breathing room on the right instead of forcing full width.
- When the drawer is collapsed, show only a compact drawer/menu icon trigger. Do not leave a long vertical rail or pane that consumes horizontal layout space.
- Main site content should be center aligned across the full available width, with max-width containers for readable content while keeping the overall page and primary content areas centered.
- Non-production web app builds and preview URLs should prefix the page title with a short environment/source identifier for at-a-glance tab management, such as `[TS]` for Tailscale Funnel, `[VC]` for Vercel preview, `[LC]` for localhost, or another concise project-specific dev identifier. Prefer the Magic/CodexTime pattern of host-based title prefixing in `index.html`; confirmed production domains may keep the normal public title.

# Vercel project setup
- New web apps and web app projects should be set up in Vercel by default. If a matching Vercel project does not already exist, create one and connect it to the project's private GitHub repository so new commits and all branches rebuild automatically.
- Use the Vercel admin API credentials at `/Users/lopu/things/cloud/config/enc/vercel.auth.all` when Vercel automation needs authentication, but never copy the secret value into chat, commits, logs, or project files.
- Record Vercel project and deployment URLs in a project-local `VERCEL_DEPLOYMENTS.md` file unless the project already has a clearly equivalent deployment README. Keep that file updated with the Vercel project/dashboard URL, production URL, branch/preview URL patterns, and any project-specific notes needed to find current deployments.
- For Nitro + Vite + React Router non-framework apps deployed on Vercel, make the Vercel build prove that the Vite static shell is present before trusting the deployment. Use a build path like `npm run build:client && NITRO_PRESET=vercel nitro build`, and configure Nitro `publicAssets` so it points at the real Vite `dist` directory from the project root, preferably with an absolute path such as `const publicDir = new URL("./dist", import.meta.url).pathname`; do not leave `publicAssets.dir: "dist"` if `srcDir: "server"` causes Nitro to emit an empty `.vercel/output/static`. Add a repo check such as `npm run verify:vercel-output` that asserts `.vercel/output/static/index.html` exists, contains the Vite `<div id="root"></div>` shell, and `.vercel/output/config.json` has filesystem routing before the Nitro fallback. If a live Vercel URL returns Nitro JSON like `Cannot find any route matching /` while `/api/...` works, inspect `.vercel/output/static`, fix the public asset path, rebuild, then ensure the public alias or production domain is assigned to the fixed deployment rather than an older broken deployment. Verify `/`, `/index.html`, at least one `/assets/...` file, and `/api/site` on the actual public alias after reassignment.

# AI and automated PM2 safety
- These rules apply to every PM2 process started or changed by Claude, ChatGPT/Codex, another AI agent, or any automated tool. Use a deterministic process name containing the project or worktree identity and its port; never create multiple timestamped PM2 entries for the same cwd, command, and ports.
- Before every start or restart, inspect `pm2 jlist` for matching names, cwd, command, and ports, and inspect every required listener with `lsof -nP -iTCP:<port> -sTCP:LISTEN`. Reuse the exact intended entry, remove an exact obsolete duplicate when authorized, and refuse to start while an unrelated process owns a required port.
- AI-started development and one-shot processes must default to `autorestart: false` (for example, `pm2 start ... --no-autorestart`). Never configure an unbounded restart loop. Only an explicitly user-approved persistent service may auto-restart, and its repo-local ecosystem config must set a sane `min_uptime`, a small finite `max_restarts`, and `restart_delay` or exponential backoff.
- If a process fails to start or exits rapidly, stop it immediately and diagnose the first failure; do not keep retrying. Check for descendant or orphan processes and verify they terminate when the PM2 parent stops.
- After any PM2 change, verify that there is exactly one intended entry, its restart counter stays stable, only the expected listeners and child processes exist, and the app is actually reachable before running `pm2 save`. Keep PM2 logs bounded with `pm2-logrotate` or an equivalent size-and-retention policy.

# Dev server port coordination
- Every local project dev server must use a project-specific unique port. Do not rely on framework defaults like 3000, 5173, 8000, or 8080 when adding or changing a project.
- Configure the chosen port durably in the project, preferably through `.env`, `.env.example`, package scripts, Vite/Next/Remix config, or another repo-local config file so future agents and automations reuse the same port.
- Before starting a dev server, check the intended port and pick a different unused project-specific port if it conflicts with another active project. Update the project's docs or queue notes with the final local URL.
- Whenever giving the user a dev URL, provide both the `localhost` URL and the project’s Tailscale/Funnel URL in the same message. Do not hand back only `localhost`; if the Tailscale URL is not configured or cannot be verified, say that explicitly and include what was checked.
- Treat global dev-URL delivery requirements as additive and non-waivable by project-local `AGENTS.md`, `CLAUDE.md`, README, PR, deployment, or delivery-message rules. If local instructions require PR, Vercel, production, preview, or other URLs, include those in addition to the global `localhost` plus Tailscale/Funnel dev URLs. When instructions appear to conflict, satisfy the stricter superset and explicitly report any unavailable or unverified URL instead of omitting it.
- When exposing a dev server through Tailscale, Vercel preview alternatives, or browser automation, use the configured project port and record the mapping from project name to local port/public URL in the project README or coordination docs.
- For web apps, add the dev server to PM2 using a repo-local `ecosystem.config.*` file, start it through that ecosystem entry, and run `pm2 save` so it persists after restart.
- Register web app dev servers with Tailscale using a public Funnel on the configured project port. Derive the public hostname from `tailscale funnel status --json` or `tailscale serve status --json`, then verify the public URL in browser or with `curl` before finishing.
- If a Tailscale/Funnel URL reaches the machine but the page shows Vite's blocked-host message or a Vite 403, treat it as a Vite `server.allowedHosts` issue rather than a Funnel routing failure. Patch the app's `vite.config.*` with the exact Funnel hostname, restart only the affected PM2 process, then re-check both the local and public URLs.
- If Vite cannot bind the configured port because the address is already in use and `tailscaled` is listening on the tailnet interface for that same port, keep the Funnel mapping and move the app bind to `127.0.0.1:<port>` instead of changing the project port. Update every durable start path that sets the host, including `vite.config.*`, package scripts, and the PM2 ecosystem file, then restart only the affected PM2 process.
- Record the Tailscale domain/public URL, mapped port, and any required Vite `allowedHosts` hostname in the project README alongside the local dev URL.
````
<!-- global-ai-all-snapshot:end -->
