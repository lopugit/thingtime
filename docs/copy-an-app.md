# Copy a whole app

**Copy this app** makes a private app for you out of an app you can read. The
copy has every page, Component, Action and schema of the app and none of its
saved data.

It is on the menu of every page and every app folder: Things, a Thing's own
page, the Builder's page settings and the navigation logo's page menu on an open
page. All of them open one dialog. Through the API it is
`POST /api/v1/things/fork` with `scope: "app"` (`api.things-fork` **1.10.0**).

## What is copied

An app is a top-level Builder app folder. A page outside any app folder is an
app of its own.

**A definition is copied.** A definition is a page, Component, Action or schema
that is in the app's folder at any depth, or that one of those uses. It comes
along also when nothing uses it, except when it is archived.

**A row is not copied.** A data Thing is a row when any of these is true:

- it is in an app data folder, which holds what the app saves for one person;
- an app wrote it;
- its schema belongs to the app;
- the person who copies cannot read its schema.

A row stays behind also when an Action names it by id, such as a settings row.
The id stays as written in the copy and gives no access. The dialog says how
many there are, so you know to choose your own.

A data Thing that a page uses and that is none of these, such as a saved picture
list, is part of the app and is copied. A folder is copied when it holds a
definition or when an Action saves into it. It arrives without rows.

`appDataMembership` and `appWritten` decide the first two rules, and
`selectAppProgram` in `app/api/utils/actions/forkAppCore.ts` the others.

## What the copy is

- A new folder at the top level of your Things, with a new id for every part,
  you as the owner and only you as the audience.
- Every id, page address and folder in the pages, Components, Actions and
  schemas points at the copy. Links to other places are not changed.
- Your app data folder is made when your copy first saves something, so the copy
  starts empty. You can copy the copy.
- Files that a page shows are copied too, and count towards your storage.

## Automatic runs

A page can run an Action by itself when it opens, for example once a day. That
run is off in the copy unless you tick **Keep its automatic runs on**
(`activation: true`), because it runs as you. A start time that the original
reads from a saved settings row is not copied.

## When it is refused

You must be able to read every definition. If you cannot, nothing is copied, and
the answer is a list such as "2 Actions in this app are not shared with you."
Private parts are counted and never named. When the app's folder itself is
private, the list only says that some parts are private. The author can share
the missing parts: the share dialog of the folder has **Choose what is
included**.

Sharing is checked before the copy starts, again before the first part is saved
and once more after the last one. If the author stops sharing in between, the
parts that were already saved are removed.

## Limits

There is no fixed limit on the number of parts. An administrator can set one per
account tier (`copiedThings`, unlimited by default). One copy may take three
minutes, because the host ends a longer request; a copy that needs more is
stopped and removed. On a development machine 309 parts took 17 seconds. Copies
share the rate limit of 12 per minute with page installs.
