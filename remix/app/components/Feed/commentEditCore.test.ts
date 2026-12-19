import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canEditCommentBody, saveCommentBody, patchCommentBodyTree, type CommentEditSubject } from './commentEditCore';
import { mergeReactionOverlay, noteLocalCommentBody } from './reactionOverlay';
import type { PostComment } from './feedTypes';

const plain = { id: 'existing', author: { id: 'owner' }, thingtime: ['comment'], text: 'Before #old', tags: ['old', 'explicit'], richText: null } as CommentEditSubject;
const accepted = (text: string, richText: unknown = null) => ({ ok: true, post: null, thing: { id: plain.id, crystal: { text, richText }, tags: ['explicit', 'new'] } });

test('existing plain comment edits the same Thing without requiring a post projection or changing its audience', async () => {
  let payload: unknown;
  const body = await saveCommentBody(plain, 'owner', ' After #new ', async request => { payload = request; return accepted('After #new'); });
  assert.deepEqual(payload, { id: plain.id, crystal: { text: 'After #new' }, tags: ['explicit', 'new'] });
  assert.deepEqual(body, { text: 'After #new', richText: null, tags: ['explicit', 'new'] });
});

test('rich comment preserves native formatting and never submits attachment or audience changes', async () => {
  const doc = { kind: 'rich-text', blocks: [{ type: 'paragraph', data: { text: '<b>After</b> #new' } }] };
  let payload: unknown;
  const body = await saveCommentBody({ ...plain, thingtime: ['post', 'comment'] }, 'owner', doc, async request => {
    payload = request; return accepted('After #new', doc);
  });
  assert.deepEqual(payload, { id: plain.id, crystal: { text: 'After #new', richText: doc }, tags: ['explicit', 'new'] });
  assert.deepEqual(body.richText, doc);
});

test('guest, non-owner, pending row and empty plain body cannot write', async () => {
  let writes = 0;
  const update = async () => { writes++; return accepted('Changed'); };
  for (const actor of [undefined, 'other']) {
    assert.equal(canEditCommentBody(plain, actor), false);
    await assert.rejects(saveCommentBody(plain, actor, 'Changed', update));
  }
  await assert.rejects(saveCommentBody({ ...plain, id: 'pending-123' }, 'owner', 'Changed', update));
  await assert.rejects(saveCommentBody(plain, 'owner', '  ', update));
  assert.equal(writes, 0);
});

test('a rejected or unconfirmed write cannot report a successful edit', async () => {
  await assert.rejects(saveCommentBody(plain, 'owner', 'Changed', async () => { throw new Error('offline'); }), /offline/);
  await assert.rejects(saveCommentBody(plain, 'owner', 'Changed', async () => ({ ok: false, error: 'denied' })), /denied/);
  await assert.rejects(saveCommentBody(plain, 'owner', 'Changed', async () => ({ ok: true, post: null })), /confirm/);
});

test('nested cached body changes preserve reactions, attachments, target and untouched siblings', () => {
  const reply = { ...plain, targetId: 'parent', attachments: [{ id: 'file' }], reactionCounts: { '❤️': 2 } } as unknown as PostComment;
  const parent = { ...plain, id: 'parent', comments: [reply] } as PostComment;
  const sibling = { ...plain, id: 'sibling' } as PostComment;
  const rows = [parent, sibling];
  const body = { text: 'Changed', richText: null, tags: [] };
  const next = patchCommentBodyTree(rows, plain.id, body);
  assert.deepEqual(next[0].comments?.[0], { ...reply, ...body });
  assert.equal(next[1], sibling);
  assert.equal(patchCommentBodyTree(rows, 'absent', body), rows);
});

test('a pre-save background response cannot resurrect an older comment body', () => {
  const row = { ...plain, id: 'overlay-comment', reactionCounts: { '❤️': 2 } };
  noteLocalCommentBody(row.id, { text: 'Changed', richText: null, tags: [] }, 20);
  assert.equal(mergeReactionOverlay(10, row).text, 'Changed');
  assert.deepEqual(mergeReactionOverlay(10, row).reactionCounts, row.reactionCounts);
  const fresh = { ...row, text: 'Server newer', tags: [] };
  assert.equal(mergeReactionOverlay(30, fresh).text, 'Server newer');
  assert.equal(mergeReactionOverlay(15, row).text, 'Server newer');
});

test('inline and permalink comment edits use the same editor and the shared menu is wired', () => {
  const card = readFileSync(new URL('./PostCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /capabilities=\{\{ edit: canEditComment && !editingComment \}\}/);
  assert.match(card, /action.command === 'edit' && canEditComment/);
  assert.equal([...card.matchAll(/<CommentBodyEditor\b/g)].length, 2);
  assert.match(card, /editing && post.thingtime.includes\('comment'\)/);
  const editor = readFileSync(new URL('./CommentBodyEditor.tsx', import.meta.url), 'utf8');
  assert.match(editor, /await editorRef.current\?\.save\(\)/);
  assert.match(editor, /if \(!allowed \|\| inFlight.current\) return/);
  assert.match(editor, /onSaved\(body\)/);
});
