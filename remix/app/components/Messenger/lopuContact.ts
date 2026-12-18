// Lopu, the Thingtime assistant, offered in Messenger's people search so it
// can be messaged like a person. It is never a user Thing and never comes from
// /api/v1/users/search: picking it opens the viewer's fixed 1:1 Lopu chat
// (useMessengerApi().openLopuChat → POST /api/v1/lopu/chats { direct: true }).
export const LOPU_CONTACT = Object.freeze({ name: 'Lopu', detail: 'Thingtime assistant' });

const LOPU_SEARCH_TERMS = ['lopu', 'assistant', 'thingtime assistant', 'ai assistant'];

/** Same two-character threshold as the people search; a typed query matches
 * when it starts one of Lopu's names ("lo", "Lopu", "@lopu", "assist…"). A
 * longer handle such as "lopu2" is someone else and does not match. */
export const matchesLopuContact = (query: string): boolean => {
  const q = query.trim().toLowerCase().replace(/^@/, '').replace(/\s+/g, ' ');
  if (q.length < 2) return false;
  return LOPU_SEARCH_TERMS.some((term) => term.startsWith(q));
};
