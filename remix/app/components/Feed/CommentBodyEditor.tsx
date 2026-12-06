import React from 'react';
import { Box, Button, Flex, Textarea } from '@chakra-ui/react';
import { LongTextEditor, textToBlocks, type LongTextEditorHandle } from '../Editor/LongTextEditor';
import { getEditorJsDoc, isEditorJsDoc, type EditorJsDoc } from '../Editor/editorJsValue';
import { useApi } from '~/hooks/useApi';
import { useCurrentUser } from '~/hooks/useCurrentUser';
import { useLopu } from '~/components/Lopu/useLopu';
import { canEditCommentBody, saveCommentBody, type CommentBody, type CommentEditSubject } from './commentEditCore';
import { noteLocalCommentBody } from './reactionOverlay';
import { patchCachedCommentBody } from './threadCache';

// The same editor serves inline comments, replies, and comment permalinks.
// A plain comment remains plain; a post-shaped comment retains its native blocks.
export function CommentBodyEditor({ comment, onSaved, onClose }: {
  comment: CommentEditSubject;
  onSaved: (body: CommentBody) => void;
  onClose: () => void;
}) {
  const api = useApi();
  const user = useCurrentUser();
  const lopu = useLopu();
  const rich = comment.thingtime.includes('post');
  const [text, setText] = React.useState(comment.text);
  const [doc, setDoc] = React.useState<EditorJsDoc>(() =>
    getEditorJsDoc(comment.richText) ?? { kind: 'rich-text', blocks: textToBlocks(comment.text) });
  const editorRef = React.useRef<LongTextEditorHandle | null>(null);
  const inFlight = React.useRef(false);
  const mounted = React.useRef(true);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const allowed = canEditCommentBody(comment, user?.id);
  const handleSave = async () => {
    if (!allowed || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      // Await the live editor, not the last debounced value. Never replace
      // formatting with a stale fallback if Editor.js has not initialized.
      const value = rich ? await editorRef.current?.save() : text;
      if (rich && !isEditorJsDoc(value)) throw new Error('Comment editor is still saving. Please try again.');
      if (value === undefined) throw new Error('Comment editor is not ready.');
      if (!mounted.current) return;
      const body = await saveCommentBody(comment, user?.id, value, request => api.v1.things.update(request));
      if (!mounted.current) return;
      noteLocalCommentBody(comment.id, body);
      patchCachedCommentBody(comment.id, body);
      onSaved(body);
      lopu({ title: 'Comment updated ✏️', status: 'success' });
    } catch (err: any) {
      if (mounted.current) lopu({ title: err?.error || err?.message || 'Could not save comment 😞', status: 'error' });
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  if (!allowed) return null;
  return <Flex flexDirection="column" gap={2} data-testid="comment-edit-editor" aria-busy={saving}>
    {rich ? <Box aria-label="Edit rich comment" pointerEvents={saving ? 'none' : undefined}>
      <LongTextEditor ref={editorRef} value={doc} onValueChange={next => { if (isEditorJsDoc(next)) setDoc(next); }} minHeight="72px" />
    </Box> : <Textarea aria-label="Edit comment" autoFocus size="sm" value={text} isDisabled={saving} onChange={event => setText(event.target.value)} />}
    <Flex gap={2}>
      <Button size="xs" data-testid="comment-edit-save" isLoading={saving} isDisabled={!rich && !text.trim()} onClick={handleSave}>Save ✨</Button>
      <Button size="xs" variant="ghost" isDisabled={saving} onClick={onClose}>Cancel</Button>
    </Flex>
  </Flex>;
}
