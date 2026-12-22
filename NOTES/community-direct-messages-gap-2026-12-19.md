# Community direct messages never appear in a community

Last grounded: 2026-12-19, code as of PR #1710's branch (stacked on #1709).
Found while checking the Builder Spaces rows (#1706); left as it is there.

## What happens

In Messages → Spaces, each community's sidebar has a **Direct messages**
section (`Messenger/SlackSidebar.tsx`, and the Builder Spaces rows in
`Messenger/spaceRowFields.ts`). It lists
`spaceDirectMessages(chats, communityId)`
(`Messenger/conversationVisibility.ts`): the chats that are not channels and
whose `communityId` is that community's.

With real data, that list is always empty:

- `createChat` (`api/utils/messenger/messenger.ts`) sets `communityId` only
  for `chatType: 'channel'`. A DM is created with `communityId: null`, and so
  is a group chat.
- Messages' **New message** (`startDm` in `Messenger/MessengerPage.tsx`)
  calls `createChat({ chatType: 'dm', memberIds })` with no community, and
  there is no New message entry inside a community.

So the section only shows chats seeded with a `communityId` by hand. The
empty section renders as before; nothing in the nav work changed it.

## What would close it

Two changes, both messenger product work rather than navigation:

1. **Accept `communityId` on DM and group create.** Validate it as the
   channel path does (the community exists, the viewer is a member, and it is
   not a subspace space), then store it on the chat.
   - DMs are de-duplicated per pair by `dmKey` (`dmKeyOf(viewerId, otherId)`),
     so one pair has one DM today. Decide first whether a community DM is the
     same chat as the pair's global DM (and only tagged with the community),
     or a separate chat. A separate chat needs the community in its key.
   - Recheck membership on read: someone who leaves the community should not
     keep seeing its DMs under it.
2. **Add a New message entry inside a community.** It would sit in the
   Direct messages section header, as Add channel does for channels, and send
   the community's id with the create.

## Open questions

- Should a community DM also show in the account's main Chats list, or only
  inside the community?
- What happens to a community DM when the community is deleted: does it
  become an ordinary DM, or is it archived?
