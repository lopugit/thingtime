import type { PostComment } from './feedTypes';
import { blocksToText, getEditorJsDoc, isEditorJsDoc, type EditorJsDoc } from '../Editor/editorJsValue';
import { canonicalPostTags } from '../Attachments/attachmentUiCore';
import { extractInlineHashtags } from './hashtags';

export type CommentBody = Pick<PostComment, 'text' | 'richText' | 'tags'>;
export type CommentEditSubject = Pick<PostComment, 'id' | 'author' | 'thingtime' | 'text' | 'richText' | 'tags'>;

export const canEditCommentBody = (comment: CommentEditSubject, actorId?: string) =>
  !!actorId && comment.author?.id === actorId && !comment.id.startsWith('pending-') && comment.thingtime.includes('comment');

type CommentEditRequest = { id: string; crystal: { text: string; richText?: EditorJsDoc | null }; tags: string[] };

// Only the body and its inline tags change. In particular, inherited audiences,
// attachments, target ids, and the existing schema must never be re-submitted.
export async function saveCommentBody(
  comment: CommentEditSubject,
  actorId: string | undefined,
  value: string | EditorJsDoc,
  update: (request: CommentEditRequest) => Promise<unknown>
): Promise<CommentBody> {
  if (!canEditCommentBody(comment, actorId)) throw new Error('You cannot edit this comment.');
  const rich = comment.thingtime.includes('post');
  if (rich ? !isEditorJsDoc(value) : typeof value !== 'string') throw new Error('Comment editor is not ready.');
  const doc = typeof value === 'string' ? null : { ...value, kind: 'rich-text' };
  const text = typeof value === 'string' ? value.trim() : blocksToText(value.blocks).trim();
  if (!rich && !text) throw new Error('Comment text is required.');
  const inline = extractInlineHashtags(text);
  const removed = new Set(extractInlineHashtags(comment.text).filter(tag => !inline.includes(tag)));
  const tags = canonicalPostTags([...comment.tags.filter(tag => !removed.has(tag)), ...inline]);
  const response = await update({
    id: comment.id,
    crystal: { text, ...(rich ? { richText: text ? doc : null } : {}) },
    tags
  }) as { ok?: boolean; error?: string; thing?: { id?: string; crystal?: Record<string, unknown>; tags?: string[] } } | null;
  // Plain comments have no post projection; the canonical Thing is returned for both schemas.
  if (response?.ok === false) throw new Error(response.error || 'Could not save comment.');
  const saved = response?.thing;
  if (saved?.id !== comment.id || typeof saved.crystal?.text !== 'string' || !Array.isArray(saved.tags))
    throw new Error('Could not confirm the saved comment. Refresh before retrying.');
  return { text: saved.crystal.text, richText: getEditorJsDoc(saved.crystal.richText), tags: saved.tags };
}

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
