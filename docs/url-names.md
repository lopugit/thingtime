# URL names

A Thing can have a name in its address. `/p/ada/route-planner` opens the same
page as `/p/<id>`, and stays the same when the page is built again as a new
Thing: the owner points the name at the new one.

**URL name** is on the menu of every Thing you own, and in the Builder's page
settings. Through the API it is `/api/v1/things/url-names`
(`api.thing-url-names` **1.0.0**).

## Addresses

| Address | Opens |
| --- | --- |
| `/p/<id>`, `/thing/<id>` | The Thing, as before. An id always keeps working. |
| `/p/<username>/<name>` | The Thing that this person gave the name. Use it in links. |
| `/p/<name>` | Your own Thing with this name. If you have none: a page with this page key, then a Thing you can already see whose name nobody else you can see uses. |

`/p` and `/t` open pages. `/thing` opens any Thing. In the owner's browser the
address changes from the id to `/p/<name>`. **Copy link** and share links use the
full form, and so do the canonical address and link previews of a public page.

An app that acts for you reads Things by id only.

## Names

- Lowercase letters, digits and single dashes, such as `route-planner`. A name
  cannot look like an id. Its only length limit is what one part of a URL can
  carry (`MAX_URL_PART_CHARS`).
- Names belong to an account. Two people can both use `route-planner`.
- A Thing can have several names. All of them open it, and links use the one that
  was set last.
- A name opens one of your Things at a time. Saving one that is in use says where
  it is and offers **Move it here**.
- **Release** frees the name and changes nothing else. A name goes with its Thing
  when that Thing is deleted.

## A name shares nothing

A name leads to an id, and then the usual check decides who may open the Thing.
Unknown and not allowed get the same answer. A Thing that is shared by its exact
link opens for other people by that link only: its name works for you, and its
share link keeps the id.

## Tokens

A token with `things.update` can manage names. A limited token must be allowed to
change the Thing, and to move a name it must also be allowed to change the Thing
that has it now.

## How it is stored

Each name is a protected `url-name` Thing with the owner, the target in
`targetId` and the root key `urlName:<ownerId>:<name>`. The target itself does
not change, so tools that compare a page before they save it are not affected.
Generic writes refuse the kind. Code:

- rules shared with the browser: `remix/app/api/utils/things/urlNameRules.ts`
- rows and keys: `urlNameRows.ts`; writes and lookups: `urlNames.ts`
- the control: `remix/app/components/Sharing/UrlNameControl.tsx`

An id of your own, or of Thingtime, comes before a name. A name of your own comes
before another person's Thing with that id, because ids can be chosen: otherwise a
stranger could take over your short address.
