import type { PostComment } from './feedTypes';

type CommentEditSubject = Pick<PostComment, 'id' | 'author' | 'thingtime'>;

export const canEditCommentBody = (comment: CommentEditSubject, actorId?: string) =>
  !!actorId && comment.author?.id === actorId && !comment.id.startsWith('pending-') && comment.thingtime.includes('comment');

// What saving an edit can change. Reactions, votes, counts, replies and the
// target stay out: a saved edit must never roll those back on screen.
const BODY_FIELDS = [
  'thingtime', 'type', 'text', 'richText', 'images', 'attachments', 'attachmentsTruncated',
  'mediaLayout', 'listing', 'thing', 'linkedThings', 'tags'
] as const;

export type CommentBody = Partial<Pick<PostComment, (typeof BODY_FIELDS)[number]>>;

export const commentBodyOf = (comment: CommentBody): CommentBody =>
  Object.fromEntries(BODY_FIELDS.map((field) => [field, comment[field]]));

// Patch an already-loaded tree without changing other fields or array identity
// when the target is absent. No new entries are created in a cache.
export function patchCommentBodyTree(rows: PostComment[], id: string, body: CommentBody): PostComment[] {
  let changed = false;
  const next = rows.map(row => {
    const children = row.comments?.length ? patchCommentBodyTree(row.comments, id, body) : row.comments;
    if (row.id !== id && children === row.comments) return row;
    changed = true;
    return { ...row, ...(row.id === id ? body : {}), ...(children !== row.comments ? { comments: children } : {}) };
  });
  return changed ? next : rows;
}
