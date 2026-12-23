# Thingtime agent roles

Each standing agent role has one folder here with one instruction file.
Every chat that plays a role follows that role's file and the shared file,
and keeps no instructions of its own.

| Folder | Role | What it does |
| --- | --- | --- |
| [`shared/`](shared/README.md) | Every role | The Thingtime foundations and the rules all roles follow. Read it first. |
| [`PM/`](PM/README.md) | Project manager | Answers the questions of every chat, guides direction and priority, and manages usage. |
| [`lead-dev/`](lead-dev/README.md) | Lead Dev | Reviews pull requests, fixes what blocks them and gets them merged. |
| [`device-manager/`](device-manager/README.md) | Device Manager | Keeps the owner's Mac usable: free disk space, merged worktrees, caches and leftover processes. |

Requested by the owner on 22 December 2026 (verbatim):

> Can you please make a thingtime/agents folder with a agents/PM folder with these instructions please? And I'm going to setup a Lead Dev agent which will review PR's and merge PR's and make updates and send you messages about stuff too, as well as have it review PR's and get them merged by making a conglomerate branch with all ready PR's and merge them locally and then open a big PR for them ! ❤️❤️❤️❤️ if it's quicker like if there's 20 ready PR's 🥰
>
> Can you set up this agents instructions please, similar to your own instructions, but with its own agent direction, maybe make an agents/shared folder with the global Thingtime foundation fundamentals guidance's like the infinite extendable rules and that stuff 🥰❤️❤️❤️❤️❤️❤️

## Rules for this folder

- One role, one folder, one `README.md`. A chat's scheduled prompt is only a
  short pointer to its role file, the shared file and its role's state file.
- `AI_ALL.md` stays the repository's instruction file for all work. It points
  here for the roles and does not repeat them.
- `FUNDAMENTALS.md` stays the one source of the product foundations. The
  shared file summarises them and links to them. Where a summary and
  `FUNDAMENTALS.md` differ, `FUNDAMENTALS.md` wins and the summary is fixed.
- To add a role, add a folder with a `README.md`, add a row to the table
  above, and say in the new file how the role works with the others.
- When the owner changes a role's instructions in any chat, that chat records
  the owner's words in the role's state file at once and opens the PR that
  updates the role file. Every chat in that role follows the change from its
  next run without asking the owner again.
