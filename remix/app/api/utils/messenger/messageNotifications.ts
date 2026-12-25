import { waitUntil } from '@vercel/functions';
import { withGatewayWork } from '../deployment/environmentGateway';
import { getThingsCollection } from '../mongodb/collections';
import { isCustomMongoEndpointActive } from '../mongodb/endpoint';
import { findUsersByIds, findUsersByUsernames } from '../auth/users';
import { characterAccountLive } from '../auth/characterSession';
import { emitNotificationOnce, type EmitNotificationInput } from '../notifications/notifications';
import { canonicalMentionUsername, extractMentionUsernames } from '~/utils/mentions';
import { chatPath } from '~/utils/notificationDestination';

type Access = (userId: string, chatId: string) => Promise<any>;
const RECIPIENT_BATCH_SIZE = 32;
const DELIVERY_CONCURRENCY = 4;

// @mentions in chat messages. The shared grammar (~/utils/mentions — the same
// one the composer suggests with and every renderer links with) decides who is
// mentioned. A mentioned ACTIVE member gets a `mention` notification INSTEAD
// of the ordinary chat-message one (exactly one notification per person per
// event, the most specific), and it rings even in a muted chat — the reason
// to mention someone. Mentions never widen the audience: only current chat
// members are ever notified, pending requests keep their request
// notification, and the copy stays actor-only (no message preview leaves the
// membership-gated chat).
const mentionedNames = new WeakMap<object, Set<string>>();
const mentionsOf = (message: any): Set<string> => {
  if (!message || typeof message !== 'object') return new Set();
  let names = mentionedNames.get(message);
  if (!names) {
    names = new Set(typeof message.crystal?.text === 'string' ? extractMentionUsernames(message.crystal.text) : []);
    mentionedNames.set(message, names);
  }
  return names;
};
const mentionsUser = (message: any, user: any): boolean =>
  typeof user?.username === 'string' && !!user.username && mentionsOf(message).has(canonicalMentionUsername(user.username));
const actorOf = (senderId: string, actor: any) => ({
  id: senderId,
  username: 'username' in actor && typeof actor.username === 'string' ? actor.username : null,
  displayName: 'displayName' in actor && typeof actor.displayName === 'string' ? actor.displayName : null
});
const unavailable = (message: any) => !message || message.crystal?.deletedAt || message.crystal?.systemType || message.crystal?.externalSource;

// Content stays in the membership-gated chat. The request lifetime owns this
// bounded, cursor-paged fanout; a slow delivery never delays the send response.
export const notifyChatMessage = (senderId: string, messageId: string, access: Access): Promise<void> => {
  // A selected database is the caller's own: its members must not ring home accounts.
  if (isCustomMongoEndpointActive()) return Promise.resolve();
  const task = withGatewayWork(async () => {
    try {
      const things = await getThingsCollection();
      const initial = await things.findOne({ thingtime: 'chat-message', shareId: messageId, ownerId: senderId } as any);
      if (unavailable(initial)) return;
      const chatId = String(initial.targetId);
      let cursor: string | null = null;
      for (;;) {
        const members: any[] = await things.find({ thingtime: 'chat-member', targetId: chatId, ownerId: { $ne: senderId },
          'crystal.state': { $in: ['active', 'pending'] }, ...(cursor ? { shareId: { $gt: cursor } } : {}) } as any)
          .sort({ shareId: 1 }).limit(RECIPIENT_BATCH_SIZE).toArray();
        if (!members.length) break;
        const ids = [senderId, ...members.map(member => String(member.ownerId))];
        // Batch stable source/user reads for each small delivery wave. Re-read
        // before delivery; every recipient still checks its own live ACL.
        const source = () => Promise.all([
          things.findOne({ thingtime: 'chat-message', shareId: messageId, targetId: chatId, ownerId: senderId } as any),
          access(senderId, chatId), findUsersByIds(ids)
        ]);
        for (let start = 0; start < members.length; start += DELIVERY_CONCURRENCY) {
          const initialSource = await source();
          let deliverySource: ReturnType<typeof source> | null = null;
          await Promise.all(members.slice(start, start + DELIVERY_CONCURRENCY).map(async member => {
            const recipientId = String(member.ownerId);
            let resolved = false;
            let requestMembershipId: string | null = null;
            await emitNotificationOnce(JSON.stringify(['chat-message', messageId, recipientId]), async (): Promise<EmitNotificationInput | null> => {
              const currentSource = resolved ? (deliverySource ||= source()) : initialSource;
              resolved = true;
              const [[message, sender, users], recipient] = await Promise.all([currentSource, access(recipientId, chatId)]);
              if (!message || message.crystal?.deletedAt || message.crystal?.systemType || message.crystal?.externalSource ||
                  !sender.chat || !recipient.chat || sender.member?.crystal?.state !== 'active') return null;
              const actor = users.find((user: any) => String(user._id) === senderId);
              const target = users.find((user: any) => String(user._id) === recipientId);
              if (!actor || !target || !(await characterAccountLive(actor)) || !(await characterAccountLive(target))) return null;
              const state = recipient.member?.crystal?.state;
              if (state !== 'active' && state !== 'pending') return null;
              requestMembershipId = String(recipient.member.shareId);
              // mentioned as sent AND still mentioned now (an edit can take it back)
              const mentioned = state === 'active' && mentionsUser(initial, target) && mentionsUser(message, target);
              return { recipientId, type: state === 'pending' ? 'chat-request' : mentioned ? 'mention' : 'chat-message',
                actor: actorOf(senderId, actor),
                targetId: chatId, href: state === 'pending' ? '/messages?view=requests' : chatPath(chatId, message.crystal?.threadRootId),
                historyOnly: !mentioned && recipient.member.crystal?.muted === true };
            }, input => input.type === 'chat-request' ? JSON.stringify(['chat-request', chatId, recipientId, requestMembershipId]) : undefined);
          }));
        }
        cursor = String(members[members.length - 1].shareId);
        if (members.length < RECIPIENT_BATCH_SIZE) break;
      }
    } catch {
      console.error('[messenger] notification unavailable');
    }
  });
  waitUntil(task);
  return task;
};

// An edit that ADDS a mention notifies just the newly mentioned active members
// (names already in `previousText` never re-ring — the same rule as post and
// comment edits). Bounded by the grammar's MENTION_CAP and keyed per
// (message, recipient), so repeated edits and retries never repeat a mention.
// Everything is re-read inside the once-only builder: the message must still
// exist and still mention the recipient, and both people must still be live
// active members of the chat.
export const notifyChatMessageMentionEdit = (senderId: string, messageId: string, previousText: unknown, access: Access): Promise<void> => {
  if (isCustomMongoEndpointActive()) return Promise.resolve();
  const task = withGatewayWork(async () => {
    try {
      const things = await getThingsCollection();
      const read = () => things.findOne({ thingtime: 'chat-message', shareId: messageId, ownerId: senderId } as any);
      const initial = await read();
      if (unavailable(initial)) return;
      const before = new Set(typeof previousText === 'string' ? extractMentionUsernames(previousText) : []);
      const added = [...mentionsOf(initial)].filter(name => !before.has(name));
      if (!added.length) return;
      const chatId = String(initial.targetId);
      const recipients = (await findUsersByUsernames(added)).filter((user: any) => user?._id && String(user._id) !== senderId);
      for (const user of recipients) {
        const recipientId = String(user._id);
        await emitNotificationOnce(JSON.stringify(['chat-mention', messageId, recipientId]), async (): Promise<EmitNotificationInput | null> => {
          const [message, sender, recipient, users] = await Promise.all([read(), access(senderId, chatId), access(recipientId, chatId), findUsersByIds([senderId, recipientId])]);
          if (unavailable(message) || String(message.targetId) !== chatId || !sender?.chat || !recipient?.chat) return null;
          if (sender.member?.crystal?.state !== 'active' || recipient.member?.crystal?.state !== 'active') return null;
          const actor = users.find((row: any) => String(row._id) === senderId);
          const target = users.find((row: any) => String(row._id) === recipientId);
          if (!actor || !target || !mentionsUser(message, target)) return null;
          if (!(await characterAccountLive(actor)) || !(await characterAccountLive(target))) return null;
          return { recipientId, type: 'mention', actor: actorOf(senderId, actor), targetId: chatId, href: chatPath(chatId, message.crystal?.threadRootId) };
        });
      }
    } catch {
      console.error('[messenger] mention notification unavailable');
    }
  });
  waitUntil(task);
  return task;
};
