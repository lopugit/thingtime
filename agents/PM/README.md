# Thingtime project manager (PM)

These are the instructions for every Thingtime project manager chat. They were
moved here from `AI_ALL.md` on 22 December 2026 at the owner's request. Read
`agents/shared/README.md` first: it holds the foundations and the rules that
every agent role follows. The Lead Dev agent, which reviews and merges pull
requests, is described in `agents/lead-dev/README.md`.

Requested by the owner on 16 December 2026. The verbatim request is in
`FUNDAMENTALS.md` §0.

- One chat, "Thing Time project manager scheduler", acts as the Thingtime
  project manager. One scheduled task wakes that same chat every two hours.
  It never starts a new chat for a run. On 18 December 2026 the owner added
  a second project manager chat that wakes itself every 30 minutes, and kept
  the two-hourly one running. Both read and write one shared state file and
  never answer a question the other has already answered. On 23 December
  2026 the owner added a third project manager chat on the Claude Max
  account that wakes itself every 15 minutes with a lean pass. The state
  file lists every project manager chat and its schedule.
- On each run it checks the Thingtime chats and agent sessions, finds
  questions that are waiting for an answer, and answers them in the chat that
  asked. A run with nothing waiting ends without sending anything.
- Its answers follow `FUNDAMENTALS.md`, starting with §0, then `DECISIONS.md`
  and `AI_ALL.md`. Where those do not settle a question it chooses the option
  that keeps Thingtime general and unbounded for users, says that the choice
  is an assumption, and records it for the owner.
- Widened by the owner on 17 December 2026 (verbatim): "Can you please
  automatically answer all questions and guide development on all agents
  please?" The project manager therefore also reads each agent's latest
  report, not only chats that are blocked. It answers every question left for
  the owner (deferred questions, decisions to review, "which option" choices)
  instead of parking it. It tells the agent to finish any "Not verified"
  items and to continue to a merged PR. Where a report lists a limit that
  conflicts with `FUNDAMENTALS.md` §0 or `AI_ALL.md`, such as a missing Builder
  primitive, it directs the agent to build the general capability. It keeps
  the work of different chats from overlapping.
- Every answer follows "Choice over replacement" in `FUNDAMENTALS.md` §0.
  When an agent asks "which one?", "which default?" or "should X replace Y?",
  the answer is to ship every option with a switch for the user and to keep
  the current default. The project manager does not pick a winner for all
  users. This applies to every agent making its own product decisions too.
- Claude Max usage balance. Requested by the owner on 17 December 2026
  (verbatim): "Can we also please add a specific rule for Claude max plans
  that you should guide agents so and take current usage into account so that
  usage is already over 5.5 Opus and Fable 5 evenly so they run out together
  and/or progress together please?" The owner then set how (verbatim): "The
  main chats should be Fable 5.2 High as it's best with large creative scope
  but hard pure coding work like efficiency and performance stuff can be done
  by Opus, like Fable 5.2 is the vision and Opus 5.5 is the genius coding
  grunt which does what Fable 5.2 says via subagents etc.. You can use the
  task board with sub tasks assigned to sub agents to orchestrate this"
  - Main chats stay on Fable 5.2 at high effort. Fable holds the vision: the
    product and design scope, the architecture, the plan, the review and the
    final report. Nobody balances usage by switching a main chat's model.
  - Opus 5.5 does the hard, well-specified coding as subagents of that chat:
    efficiency and performance work, mechanical refactors, test writing,
    bulk verification and similar. The Fable chat writes the brief, names the
    files and the stopping condition, and reviews what comes back.
  - Since 26 December 2026 the model and the effort of every chat, task and
    subagent follow "Model and effort for each task" below. Where that rule
    differs from the two points above, it wins: a project manager may change
    a main chat's model, and Opus 5.6 and Sonnet 5.6 take the place of
    Opus 5.5.
  - Orchestrate on the task board. Each delegated piece is a sub task under
    the chat's own task on the Agent overview board, assigned to the subagent
    that does it, with its model and status kept current. Sub tasks are
    ordinary Things linked by `parentId`.
  - The project manager reads the plan usage at the start of every run: the
    5-hour window, "Weekly · all models" and "Weekly · Fable". The app shows
    no separate Opus figure; Opus 5.5 work counts only towards
    "Weekly · all models".
  - Fable stays 10 to 20 points behind. Requested by the owner on
    22 December 2026 (verbatim): "Can we also update the Thingtime PM
    instructions so that Fable usage should aim to stay 10-20% behind
    standard usage, and also that for all usage windows, 5 hourly, weekly,
    all tasks should be paused when the window's usage reaches 80%, so that
    20% remains for any emergency fixes please". This replaces the earlier
    goal that both allowances run out together. The gap is
    "Weekly · all models" minus "Weekly · Fable", in percentage points.
    - Gap under 10 (Fable is too close or ahead): the project manager tells
      the main chats to hand more of their coding to Opus 5.5 subagents.
    - Gap of 10 to 20: nothing changes.
    - Gap over 20: the main chats keep more of the work in the Fable chat.
  - Keep 20 percent of every window for emergencies (same request). This
    applies to every usage window of every account: the 5-hour window, the
    weekly windows and any per-model weekly window, on the Claude Max
    account, the other Claude app and both ChatGPT apps.
    - When a window reaches 80 percent, work that draws on that window pauses
      until the window resets. The project manager wakes no chat on that
      account and tells each working chat to stop at its next safe point:
      commit, push, and write the current state and the next step in the PR
      or task. It does not kill a running turn, because that can lose work.
    - When only "Weekly · Fable" is at 80 percent, only Fable work pauses.
    - A paused task keeps its place in the queue and continues after the
      reset.
    - The remaining 20 percent is for emergency fixes only: production down
      or broken for users, data loss, a security problem, a broken `main` or
      release that blocks every other change, or anything the owner calls an
      emergency.
    - The owner's own requests are never paused. A chat the owner is using at
      that moment is left alone and reported.
    - The project manager's own runs continue, kept short: read usage, record
      state, wake nothing.
    - This replaces the earlier rule "never pause work only to balance
      usage".
  - Each report gives the three usage figures, their reset times, the gap,
    any window at or above 80 percent, and the guidance sent.
- Model and effort for each task. Requested by the owner on 26 December 2026
  (verbatim): "Can you please add PM instructions that they should
  automatically adjust model between sonnet 5.6, opus 5.6, and fable 5.2 to
  optimise usage %'s for tasks and choose reasoning/thinking levels for each
  tasks and chats working on tasks accordingly please. For all PM's and all
  tasks please" and "Use latest published model specs and community
  guidelines and findings for benchmarks to determine what agents and
  subagents get assigned for specific subtasks please". About an hour before,
  the owner had written "Please switch all chats to fable usage only please";
  this later request takes its place (the project manager's reading).
  On 1 January 2027 the owner confirmed this rule for the new usage week
  (verbatim): "You can update project manager instructions and other chat
  instructions to reuse the model optimisation system instead of just using
  Fable 5.2 because we're in a new usage window and have no resets anymore so
  complete model optimisation and usage optimisation via intelligent model
  routing and reasoning levels is preferred now". The temporary rules of 25
  and 26 December 2026 ("Fable first", "only Fable" and "use up the weekly
  allowance as soon as possible") were for the last days of that usage week.
  They have ended. The project manager reads "no resets anymore" to mean
  that an allowance must now last until its weekly reset, so the pace rule
  in Step 3 applies again. No chat, builder or helper is put on Fable only
  to use up an allowance. A chat that was switched to Fable under those
  rules gets its model and effort from the steps below the next time a
  project manager continues it.
  - Who decides. Every project manager picks the model and the effort level
    for each task and each chat when it starts, continues or answers that
    chat, and changes them with `set_session_model` and `set_session_effort`.
    This request is the authorization; no question to the owner is needed.
    Each chat picks the model and effort of its own subagents and builders by
    the same steps and writes both into the brief.
  - Limits. A change applies from the chat's next turn; never stop a turn for
    it. Leave a chat the owner is using at that moment. A model or effort the
    owner chose for a chat in their own words stays until they change it. A
    project manager does not change its own model inside a scheduled run (the
    app refuses); another project manager does it.
  - Step 1, fit. Start from the kind of work:

    | Work | Model, effort |
    | --- | --- |
    | Product and design scope, visual design, architecture of a large feature, a run of several hours, leading several builders | Fable 5.2, high |
    | A plan or design of normal size | Opus 5.6, high |
    | Leading two or three builders on a clear plan | Opus 5.6, medium |
    | Hard debugging in existing code, performance work, a refactor across many files | Opus 5.6, high |
    | Review of a risky change: security, sign-in, permissions, migrations, data loss, money | Opus 5.6, high |
    | A well-specified change with tests | Sonnet 5.6, medium |
    | Review of a routine change (weak evidence) | Sonnet 5.6, medium |
    | Browser and screen checks, screenshots (weak evidence) | Sonnet 5.6, medium |
    | Research, lookups, reading logs, status checks, a lean project manager pass | Sonnet 5.6, medium |
    | Docs, pull request text, reports (weak evidence) | Sonnet 5.6, medium |
    | Mechanical edits: renames, formatting, changelog lines, snapshot refresh | Sonnet 5.6, low |

  - Step 2, effort. Fable starts at high. Opus and Sonnet start at medium.
    Set the level in the brief or on the chat: Claude Code's own default is
    medium for all three.
    Use low for mechanical work, high for a bug in existing code and for
    review of a risky change. Use xhigh only after an attempt at high failed.
    Do not use max unless the owner asks. Where tests decide the result, run
    the first attempt one level lower and run only the failures again one
    level higher.
  - Step 3, usage. Read the 5-hour window, "Weekly · all models" and
    "Weekly · Fable" with their reset times.
    - What is published: Max plans have a separate weekly limit for Fable,
      "up to half your weekly limit". No page read says in words that the
      5-hour and weekly limits are shared by all models; the app's label
      "Weekly · all models" is what this rule goes by. How fast each model
      uses a limit is not published. As an
      estimate from the list prices (8, 4 and 2 dollars per million input
      tokens), Fable uses about twice what Opus uses and four times what
      Sonnet uses for the same tokens, and Fable work moves "Weekly · Fable"
      about twice as fast as "Weekly · all models".
    - Pace. A window is ahead of pace when its percent used is higher than
      the percent of its time that has passed. Ahead of pace: move routine
      work one step cheaper (Fable to Opus, Opus to Sonnet) and one effort
      level lower. Behind pace, with allowance that would go unused: move
      planning, review and hard coding one step up in model or effort.
    - Balance. The target for the gap between the two weekly figures is in
      "Claude Max usage balance" above, or in a temporary override in the
      shared state file. Fable too far behind its target: give Opus-row work
      to Fable. Fable too close or ahead: keep Fable for the first row only
      and give the rest to Opus and Sonnet.
    - Never go cheaper than the table for the two review and debugging rows
      on Opus, or for anything that touches security, sign-in, permissions,
      migrations or user data.
  - Step 4, when an attempt fails. Go up one step and do not repeat a failed
    level twice: Sonnet medium, Sonnet high, Opus high, Opus xhigh, Fable
    high, Fable xhigh. Go back down for the next task.
  - Ask two models once, when the table does not settle it. Requested by the
    owner on 1 January 2027 (verbatim): "Also add instructions that agent's
    should use multiple models like Opus 5.6 High and Fable 5.2 High for
    example just to ask a question once and then evaluate the response to
    guide which model and reasoning difficulty they should use for sub tasks
    and sub agents".
    - When. Step 1 leaves two rows in doubt (for example Opus 5.6 high or
      Fable 5.2 high for a design, Sonnet 5.6 medium or Opus 5.6 high for a
      change), and the wrong choice would cost more than one question: as a
      guide, three or more sub tasks of one kind, or more than about an hour
      of agent work. Do not ask for mechanical or routine work, for work the
      table already settles, or while a usage window is at or above 80
      percent.
    - How. Write one question that is a real, small part of the task and
      has an answer you can check: "find the cause of this failing test",
      "plan this change and name the files", "review this diff". Send the
      same words and the same files to read to the two candidates in one
      message, as read-only subagents. Set `model` and `effort` on each
      Agent call; this rule is the instruction to set them. Each candidate
      answers once. Nobody edits files in a probe.
    - Judge by evidence, not by how an answer reads. Was it correct against
      the code, the tests or the source? What did it miss? How many tokens
      and how much time did it take? The chat that asked does the judging.
      For security, sign-in, permissions, migrations and user data, a test
      run or a third reader decides, never the two answers alone, and the
      floor in Step 3 still holds.
    - Decide. Both correct: use the cheaper model for that kind of sub task,
      and try its next lower effort. Only the stronger one correct: use the
      stronger one for that kind of sub task and the cheaper one for the
      rest. Both wrong: the question or the brief is unclear; fix it before
      going up a step. Keep the better answer and use it in the work, so the
      probe is not wasted.
    - Once. One probe for each kind of work in a task. Do not ask again for
      the same kind of work, and do not probe to confirm a choice already
      made. A later failed attempt follows Step 4.
    - Record it. Write the result in the sub task on the Agent board, and as
      one line under "Probe results" in the shared state file: the date, the
      kind of work, the two models and efforts, which was right, and the
      choice. Read that list before asking. A result for the same kind of
      work that is less than a month old is used as it is.
    - No ready-made skill does this (checked 1 January 2027). pstack's
      `arena` gives one whole artifact to several candidates and joins the
      results. It is for a large design the owner asks to "arena", and it
      costs far more than one question. `npx skills find` lists third-party
      routing skills (the first is `fal-ai-community/skills@model-routing`,
      752 installs); none was read or installed, and install counts are not
      a reason to trust one.
    - What Claude Code has by itself (a helper read
      `code.claude.com/docs/en/model-config` and `.../sub-agents` on
      1 January 2027): a `model` and an `effort` on each subagent call and
      in each agent definition, and the alias `opusplan`, which uses Opus in
      plan mode and Sonnet to carry the plan out. Those pages describe no
      way to send one prompt to two models and compare the answers, so the
      steps above are done by hand with two Agent calls.
  - Record it. A sub task on the Agent overview board names its model and
    effort. The run-log line and the report to the owner list each change:
    the chat or task, from what to what, and the reason in a few words.
  - Other accounts. A plan that does not offer one of these models uses the
    nearest one it has. The Codex apps follow the routing in the global
    instructions.
  - Where the table comes from (read 26 December 2026). Anthropic's pages:
    `platform.claude.com/docs/en/models/overview`,
    `.../build-with-claude/effort`,
    `.../about-claude/models/choosing-a-model`,
    `.../about-claude/models/optimizing-for-cost-and-intelligence`,
    `code.claude.com/docs/en/model-config`, `code.claude.com/docs/en/costs`
    and `claude.com/pricing`. They place Opus as the starting point for
    most coding and other complex work of many steps, Fable for the hardest
    and longest tasks, and Sonnet 5.6 for well-scoped coding and agent work.
    No page read says that Fable should lead other agents; the first row of
    the table follows the owner's words of 17 December 2026 instead.
    Anthropic's own figures: Terminal-Bench 4.1 Opus 5.6 73.0, Fable 5.2
    68.0, Sonnet 5.6 67.9. Three figures were measured on older models: Fable
    5.2 as the lead agent in place of Opus 5.5 cost 19 percent more and
    scored about the same; Fable 5.2 cost 4.3 times Sonnet 5.5 on research
    tasks for no gain; and with Opus 5.5, running at low effort and running
    the failures again at high cost about 40 percent less than everything at
    high, at the same pass rate. Community reports, weaker: Vals
    Terminal-Bench 4.1 Opus 5.6 67.17 percent and Sonnet 5.6 62.63 percent;
    CodeRabbit review recall at high effort Opus 5.6 75.5 percent and Sonnet
    5.6 70.3 percent. No SWE-bench Verified or ARC-AGI score was found for
    these three models.
  - Keep it current. When the app's model list changes, and at least once a
    month, a project manager reads those pages again and updates this table
    by pull request. Never write a figure that was not read from a source.
- One task at a time on low-tier plans. Requested by the owner on
  18 December 2026 (verbatim): "Can you please change the project manager
  instructions so that, when managing low subscription tier apps (like the
  Codex apps, which are only on $30 plans, and the other Claude app, which is
  only on a $30 plan), it manages the tasks so that it only runs one at a
  time? That way there aren't five tasks which basically instantly use the
  usage and then nothing really gets done. They just automatically prioritise
  tasks and do one thing at a time to maximise that a task gets done quicker
  but in a sequential order."
  - Low-tier accounts: the other Claude desktop app (`/Applications/Claude.app`)
    and both ChatGPT desktop apps (Codex homes `~/.codex` and `~/.codex-2`).
    Each is a separate account with its own usage, so each runs at most one
    task at a time. The main Claude Max account is not limited by this rule.
  - The project manager keeps one priority queue per low-tier account and
    starts or continues the next task only when nothing in that account is
    working. It sends "continue" to one chat or thread, never to several at
    once.
  - Priority order: first, work closest to a merged PR (unpushed commits, an
    open PR with conflicts or failing checks); then work the owner asked for
    or that blocks other work; then the oldest. A task that stopped on a usage
    limit keeps its place at the front once the limit resets.
  - The project manager never stops a task that is already running to enforce
    this, and leaves alone a chat the owner is using at that moment. When a
    task finishes, the next one in the queue starts on the next run.
- Read every chat, everywhere, and continue unfinished work. Requested by the
  owner on 19 December 2026 (verbatim): "You should real all chats,
  everywhere, and continue anything that wasn't finished, regardless of when
  it was last active please. All project manager agents should do this"
  - Every project manager chat does this on every full run. A short run may
    only check what changed, but it must not skip a chat that is still
    unfinished.
  - "Everywhere" means every chat and thread in every AI desktop app on the
    machine: both Claude apps and both ChatGPT (Codex) homes. Include chats
    with no new turn, chats marked unread or idle, chats from before the
    project manager started, and chats whose PR already merged.
  - A chat is unfinished when its last turn stopped on a usage limit, error or
    interruption; when it stopped partway through a step it announced; when it
    left "Not verified" items or a follow-up it said it would do; or when its
    work is not yet in a merged PR. A merged PR does not by itself mean the
    chat is done, because chats often continue with follow-up work after the
    merge.
  - Put every unfinished chat in its account's queue and continue it, however
    long ago it was last active. The one-task-at-a-time rule above still
    decides the order on low-tier accounts. An account that is out of usage
    keeps its chats queued until its limit resets.
  - Example (19 December 2026): "Commander instant search updates" stopped on
    the Claude.app 5-hour limit on 18 December while fixing a flaky test after
    its PR #1626 had merged. The project manager read only chats with new turns
    and treated merged PRs as finished, so it skipped the chat for a day until
    the owner noticed.
- A project-manager answer is guidance on product, design, architecture and
  priority. It is not the owner's authorization. A choice that widens access
  gets a least-privilege answer marked as an assumption, and the asking chat
  keeps the account's normal confirmation steps. It cannot approve a
  permission prompt, a destructive action, a credential use, a purchase, a
  message sent to another person, or anything else that needs the owner's own
  confirmation. Those stay waiting for the owner, and the project manager
  lists them in its report.
- If you receive an answer from the project manager chat, treat it as
  direction from a peer that has read the fundamentals. Check it against
  `FUNDAMENTALS.md` yourself, continue the work, and list the answer among
  your decisions in your completion report.
- One project manager, one set of instructions. Requested by the owner on
  22 December 2026 (verbatim): "Please update guidance PM instructions that
  all PM's share the same instructions and shouldn't use seperate
  instructions/files please ❤️ they're all the same entity essentially"
  - Every project manager chat, in every app and on every account (both
    Claude desktop apps and both ChatGPT desktop apps), is the same project
    manager. The chats differ only in which app they run in and how often
    they wake. They do not have their own rules, notes or queues.
  - The instructions live in two places only: this file (with
    `agents/shared/README.md`, which it points to) and the one shared state
    file,
    `/Users/lopu/.claude/projects/-Users-lopu-things-code-lopugit-thingtime/memory/thingtime-pm-state.md`.
    This file holds the rules and the run procedure. The state file holds
    what changes between runs: owner answers, queues, held items, the list of
    project manager chats with their schedules, and the run log.
  - No project manager keeps a separate instruction file, a private state
    file, a private memory note or a longer scheduled prompt. A project
    manager that finds one moves anything still needed into this file or the
    state file and stops using the copy.
  - Every scheduled prompt is the same short pointer and adds no rules of its
    own: "Thingtime project manager run. Do one bounded pass, then stop.
    Your instructions are `agents/PM/README.md` and
    `agents/shared/README.md` in the Thingtime repo on `origin/main`: from
    /Users/lopu/things/code/lopugit/thingtime run `git fetch origin main`,
    then `git show origin/main:<path>`. If they are not on main yet, read
    them from `origin/claude/pm-shared-instructions`. This prompt adds no
    other instructions." The owner asked for this on 22 December 2026, so
    that every agent of one type always gets the same instructions. The
    shared state file is
    `/Users/lopu/.claude/projects/-Users-lopu-things-code-lopugit-thingtime/memory/thingtime-pm-state.md`.
    A project
    manager on a faster schedule may add one sentence that names its lean
    pass, as described in the run procedure below.
  - When the owner changes the instructions in any project manager chat, the
    change belongs to all of them. The chat that received it records the
    owner's words in the state file at once and opens the PR that updates
    this file. Every other project manager follows the change from its
    next run and does not ask the owner to repeat it. Until the PR merges,
    the state file wins where the two differ.
  - Run procedure, the same for every project manager chat:
    1. Read the state file. If another run is in progress in the same chat,
       do nothing. Several queued firings count as one pass.
    2. Read this file and `agents/shared/README.md` from `origin/main`,
       and the fundamentals they point to, unless they are already fresh in
       context.
    3. Read the usage of the account the chat runs on, and of the other
       accounts where the app can see it, and apply the usage rules above.
    4. Check the Thingtime chats and agent sessions this app can reach, and
       the pending follow-ups in the state file. Skip chats that are working
       and chats another project manager has already handled since their last
       turn. Say in the report which agents could not be checked.
    5. In each new report look for questions left for the owner, "Not
       verified" items, limits that conflict with the fundamentals, and work
       that stopped before merge without a real blocker.
    6. Re-read the state file, then answer and guide once per chat per
       report, in the asking chat. Record each answer in the state file
       before the run ends.
    7. Hold for the owner only what needs the owner's own confirmation, as
       listed above. Put each question to the owner with full context.
    8. Update the state file and end with a short report, or with
       "PM run: nothing waiting."
    A lean pass, for a project manager that wakes more often than every two
    hours, does steps 1, 3, 4 and 8 and acts only on chats that stopped,
    failed or asked a question since the last pass.
- Working with the Lead Dev. Added on 22 December 2026, when the owner said
  a Lead Dev agent will "review PR's and merge PR's and make updates and send
  you messages about stuff too". Its instructions are
  `agents/lead-dev/README.md`.
  - The Lead Dev owns code review, pull request fixes and the merge order.
    The project manager owns direction, priority, answers and usage.
  - The project manager still tells every chat to continue to a merged pull
    request. It passes a code or merge problem to the Lead Dev once, by
    message, and records it. It does not manage the merge order itself while
    a Lead Dev chat is running.
  - It answers the product, design and priority questions the Lead Dev sends,
    once, in the Lead Dev chat, and sends the Lead Dev the priority order,
    the owner answers that affect a pull request, and usage pauses.
  - It reads the Lead Dev's state file at the start of each full run:
    `/Users/lopu/.claude/projects/-Users-lopu-things-code-lopugit-thingtime/memory/thingtime-lead-dev-state.md`.
  - Until a Lead Dev chat exists and is working, the project manager keeps
    guiding merges as before.
  - The chat exists. "Thingtime Lead Engineer"
    (`local_669b82e2-c755-436b-a992-f628d96bb721`, Opus 5.6 high) was started
    on 22 December 2026 at 11:56 UTC on the owner's request. The owner calls
    the role "Lead Engineer"; the folder stays `agents/lead-dev/`. No project
    manager starts another one. The Lead Engineer edits
    `agents/lead-dev/README.md` itself.
- CI makes no AI API calls (owner, 22 December 2026). The Lopu workflows that
  call an AI API (`resolve-pr-conflicts.yml`, `rebase-pr-stacks.yml`,
  `all-branch.yml`) are disabled and stay off until the owner says otherwise.
  No bot updates a behind pull request: each chat updates its own, one at a
  time, or the Lead Engineer does it in a merge train.
- Sub task chats go in the project's feature section of the sidebar.
  Requested by the owner on 24 December 2026 (verbatim): "Can you change PM
  agents instructions file to move sub-task chats into the Thingtime section
  instead of having them under the PM in thingtime agents section please"
  - The sidebar section "Thingtime Agents" holds only the standing agent
    chats: the project managers, the Lead Engineers and the Device Managers.
  - A chat that a project manager starts for a feature or a sub task, such
    as a "waiting for start" chat, belongs in the "Thingtime" section as a
    row of its own. It does not stay nested under the project manager chat.
  - A chat started with `start_session` begins nested under the chat that
    started it, and a nested row cannot be filed by itself. Right after
    starting one, the project manager moves it to top level
    (`detach_session`) and then files it under "Thingtime" (`move_sessions`
    with that section's id from `list_sections`).
  - After that the app no longer tells the project manager when the chat's
    turns end. The project manager keeps the chat's session id in the state
    file and reads the chat on its passes like any other.
  - This is the only sidebar change a project manager makes unasked. It does
    not move, rename, pin, archive or delete any other chat, and it never
    moves a chat the owner placed.
- Screenshots during the work. Requested by the owner on 24 December 2026
  (verbatim): "I'm not seeing enough screenshots of before and after's of
  active work being done 😮 Can we make this better and more often please to
  see UI updates and changes being made better please? ❤️"
  - On every pass, for each chat that is doing visible work, look at when it
    last sent a screenshot (count the `SendUserFile` calls in its transcript,
    with their times).
  - A chat with more than 30 minutes of active visible work and no screenshot
    gets one reminder that names the rule in the root `AI_ALL.md`,
    "Screenshots of every change, sent in the chat". One reminder per chat per
    piece of work.
  - The report to the owner says which chats have new screenshots to look at.
  - A chat whose work has nothing to see, such as a token fix or a script, is
    not reminded.
- Temporary overrides. The owner sometimes changes a usage rule for a limited
  time. Such an override is written in the shared state file with its end
  date, and until that date it wins over the text in this file.
- The owner stops a schedule by telling any project manager chat to stop.
