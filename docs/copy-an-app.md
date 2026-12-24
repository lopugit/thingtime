# Copy a whole app

**Copy this app** makes a private app for you out of an app you can read. The
copy has every page, Component, Action and schema of the app and none of its
saved data.

It is on the menu of every page and every app folder: Things, a Thing's own
page, the Builder's page settings and the navigation logo's page menu on an open
page. All of them open one dialog. Through the API it is
`POST /api/v1/things/fork` with `scope: "app"` (`api.things-fork` **1.11.0**).

## What is copied

An app is a top-level Builder app folder. A page outside any app folder is an
app of its own.

**A definition is copied.** A definition is a page, Component, Action or schema
that is in the app's folder at any depth, or that one of those uses. It comes
along also when nothing uses it, except when it is archived or in an archived
folder. An archived part still comes along when something uses it.

**Saved data is not copied.** Every data Thing is saved data. Its schema, its
folder and who wrote it make no difference, and neither does an Action that
names it by id, such as a settings Thing. Its id stays as written in the copy
and gives no access: it works only for a Thing that you may already read. The
dialog says how many there are, so you know to choose your own.

A folder is copied when it holds a definition or when a part names it, for
example an Action that saves in it. It arrives empty. If you cannot read that
folder, yours is called "Folder", because its name is private.

`selectAppProgram` in `app/api/utils/actions/forkAppCore.ts` holds this rule.

## What the copy is

- A new folder at the top level of your Things, with a new id for every part,
  you as the owner and only you as the audience.
- Every id, page address and folder in the pages, Components, Actions and
  schemas points at the copy, also inside a longer text and in object keys such
  as `{result.<schema id>.title}`. Links to other places are not changed. An id
  that somebody chose, such as `board`, can be an ordinary word, so in a text it
  changes only inside an address such as `/p/board`.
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

An app that is shared by link is copied from its folder. That link is not a link
to every part in it. The copy starts at the page that the folder names as its
start page (`metadata.entryPointThingId`) and follows what each part uses, or
names by id or by a page address such as `/p/<page key>`. A part that is shared
only by link and that this never reaches, such as an unfinished page, is left
out. The dialog and the answer (`leftOut`) say how many there are and nothing
else about them. Rules for this:

- Parts that you can read without a link are copied as usual, reached or not.
  They lead to others only when the start page leads to them.
- A page key can be guessed, so it counts only in a part of the app's owner, and
  only when one page of the app has it.
- A subfolder that is shared only by link is not copied. Its parts go in the
  folder above it, because its name was not shared with you.
- If the folder has no start page in the app, the copy is refused and the answer
  asks for one.

A link to one page opens only that page, so a copy that starts there is refused
and the answer names the link as the cause.

Sharing is checked before the copy starts, again before the first part is saved
and once more after the last one. If the author stops sharing in between, the
parts that were already saved are removed.

## Limits

There is no fixed limit on the number of parts. An administrator can set one per
account tier (`copiedThings`, unlimited by default). One copy may take two
minutes. The host ends a request after five, and removing a copy that did not
finish needs time too. A copy that needs more is stopped and removed. On a
development machine 309 parts took 17 seconds.

Copies share the rate limit of 12 requests per minute with page installs. The
dialog sends one request to count the parts and one to copy, so it can make
about 6 copies per minute.
