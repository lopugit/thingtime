import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canEditCommentBody, commentBodyOf, patchCommentBodyTree } from './commentEditCore';
import { mergeReactionOverlay, noteLocalCommentBody } from './reactionOverlay';
import type { PostComment } from './feedTypes';

const plain = {
  id: 'existing', author: { id: 'owner' }, thingtime: ['comment'], type: 'text', text: 'Before #old', richText: null,
  images: [], attachments: [], mediaLayout: null, listing: null, thing: null, tags: ['old']
} as unknown as PostComment;
const richText = { kind: 'rich-text', blocks: [{ type: 'paragraph', data: { text: '<b>After</b>' } }] };
const saved = { ...plain, thingtime: ['post', 'comment'], text: 'After', richText, attachments: [{ id: 'file' }], tags: [], reactionCounts: {}, commentCount: 0, comments: [] } as unknown as PostComment;

test('only the signed-in author of a stored comment can edit it', () => {
  assert.equal(canEditCommentBody(plain, 'owner'), true);
  assert.equal(canEditCommentBody({ ...plain, thingtime: ['post', 'comment'] }, 'owner'), true);
  for (const actor of [undefined, 'other']) assert.equal(canEditCommentBody(plain, actor), false);
  assert.equal(canEditCommentBody({ ...plain, id: 'pending-123' }, 'owner'), false);
  assert.equal(canEditCommentBody({ ...plain, thingtime: ['post'] }, 'owner'), false);
});

test('a saved edit replaces the body and nothing else', () => {
  const body = commentBodyOf(saved);
  assert.deepEqual(body.thingtime, ['post', 'comment']);
  assert.deepEqual(body.attachments, [{ id: 'file' }]);
  for (const field of ['reactionCounts', 'commentCount', 'comments', 'targetId', 'id']) assert.equal(field in body, false, field);
});

test('nested cached body changes preserve reactions, target and untouched siblings', () => {
  const reply = { ...plain, targetId: 'parent', reactionCounts: { '❤️': 2 } } as PostComment;
  const parent = { ...plain, id: 'parent', comments: [reply] } as PostComment;
  const sibling = { ...plain, id: 'sibling' } as PostComment;
  const rows = [parent, sibling];
  const body = commentBodyOf(saved);
  const next = patchCommentBodyTree(rows, plain.id, body);
  assert.deepEqual(next[0].comments?.[0], { ...reply, ...body });
  assert.equal(next[1], sibling);
  assert.equal(patchCommentBodyTree(rows, 'absent', body), rows);
});

test('a pre-save background response cannot resurrect an older comment body', () => {
  const row = { ...plain, id: 'overlay-comment', reactionCounts: { '❤️': 2 } };
  noteLocalCommentBody(row.id, commentBodyOf(saved), 20);
  const merged = mergeReactionOverlay(10, row);
  assert.equal(merged.text, 'After');
  assert.deepEqual(merged.attachments, [{ id: 'file' }]);
  assert.deepEqual(merged.reactionCounts, row.reactionCounts);
  const fresh = { ...row, text: 'Server newer', tags: [] };
  assert.equal(mergeReactionOverlay(30, fresh).text, 'Server newer');
  assert.equal(mergeReactionOverlay(15, row).text, 'Server newer');
});

test('comment edits never send an audience, title, subspace or flair, which the server refuses on attached Things', () => {
  const composer = readFileSync(new URL('./PostComposer.tsx', import.meta.url), 'utf8');
  assert.match(composer, /const inThread = isComment \|\| editsComment;/);
  assert.match(composer, /\.\.\.\(inThread \? \{\} : \{ visibility,/);
  assert.match(composer, /\.\.\.\(inThread \? \{\} : \{\s+title: postTitle\.trim\(\),/);
});
