import React from 'react';
import { Box, Button, Flex, Modal, ModalBody, ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalOverlay, Text } from '@chakra-ui/react';
import { useApi } from '~/hooks/useApi';
import { useAttachmentUploads } from '~/components/Attachments/useAttachmentUploads';
import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { EXPECTED_ACTOR_HEADER } from '~/api/utils/auth/expectedActor';
import { EXPECTED_DATA_PLANE_HEADER } from '~/utils/dataPlane';
import type { CloudFileCommit } from '~/fileSync/cloudFile';
import { TRANSFER_DIALOG_Z } from './transferLayers';
import { makeShareSavePlan, shareParentId, type ShareSavePlan } from './shareSavePlan';
import { pastedContentFromClipboardItems, type PastedContent } from './thingAddContent';

/** Hidden pickers. Without `accept`, iOS offers Photo Library, Take Photo and
 * Choose Files; desktop browsers open the file picker. */
export const ThingFilePickers = ({ filesRef, folderRef, onFiles }: {
  filesRef: React.RefObject<HTMLInputElement>; folderRef: React.RefObject<HTMLInputElement>; onFiles: (files: File[]) => void;
}) => {
  const take = (event: React.ChangeEvent<HTMLInputElement>) => { const files = Array.from(event.target.files || []); event.target.value = ''; if (files.length) onFiles(files); };
  return <>
    <input ref={filesRef} type="file" multiple hidden aria-label="Choose photos, media or files" onChange={take} />
    <input ref={folderRef} type="file" multiple hidden aria-label="Choose a folder" onChange={take} {...{ webkitdirectory: '', directory: '' }} />
  </>;
};

/** Paste target: the system Paste callout (tap and hold), ⌘V / Ctrl+V,
 * clipboard reading, or the pickers. Content goes to the caller to classify. */
export const ThingPasteDialog = ({ destination, onClose, onContent, onPickFiles, onPickFolder }: {
  destination: string; onClose: () => void; onContent: (content: PastedContent) => void; onPickFiles: () => void; onPickFolder: () => void;
}) => {
  const [error, setError] = React.useState('');
  const [reading, setReading] = React.useState(false);
  const readClipboard = async () => {
    setError(''); setReading(true);
    try {
      const content = navigator.clipboard?.read ? await pastedContentFromClipboardItems(await navigator.clipboard.read()) : { files: [], text: await navigator.clipboard.readText() };
      if (!content.files.length && !content.text) throw new Error('The clipboard is empty.');
      onContent(content);
    } catch (cause) {
      setError(cause instanceof Error && cause.message === 'The clipboard is empty.' ? cause.message : 'Clipboard access was not allowed. Tap and hold the box above, then choose Paste.');
    } finally { setReading(false); }
  };
  return <Modal isOpen onClose={onClose} size="lg" isCentered>
    <ModalOverlay zIndex={TRANSFER_DIALOG_Z} />
    <ModalContent containerProps={{ zIndex: TRANSFER_DIALOG_Z }}>
      <ModalHeader>Paste into {destination}</ModalHeader>
      <ModalCloseButton />
      <ModalBody>
        <Flex direction="column" gap={3}>
          {/* An always-empty editable target: it offers the system Paste callout on a
              long press and receives ⌘V, without a keyboard (inputMode none). */}
          <Box
            aria-label="Paste here"
            aria-describedby="thing-paste-hint"
            role="textbox"
            contentEditable
            inputMode="none"
            tabIndex={0}
            data-placeholder="Tap and hold here, then choose Paste"
            borderWidth="2px"
            borderStyle="dashed"
            borderColor="var(--tt-accent, hotpink)"
            borderRadius="var(--tt-radius-sm, 8px)"
            minHeight="96px"
            padding={6}
            textAlign="center"
            fontSize="sm"
            sx={{ caretColor: 'transparent', '&:empty::before': { content: 'attr(data-placeholder)', color: 'var(--tt-text, inherit)' } }}
            onKeyDown={(event: React.KeyboardEvent) => { if (!(event.metaKey || event.ctrlKey)) event.preventDefault(); }}
            onInput={(event: React.FormEvent<HTMLDivElement>) => { event.currentTarget.textContent = ''; }}
            onDrop={(event: React.DragEvent) => event.preventDefault()}
            onPaste={(event: React.ClipboardEvent) => {
              event.preventDefault();
              const files = Array.from(event.clipboardData.files);
              const text = event.clipboardData.getData('text/plain');
              if (files.length || text) onContent({ files, text }); else setError('Nothing to paste.');
            }}
          />
          <Text id="thing-paste-hint" fontSize="sm">Or press ⌘V / Ctrl+V. Thingtime transfers (JSON or ZIP) import as Things; photos, files and folders upload; other text saves as a text Thing.</Text>
          <Flex gap={2} wrap="wrap">
            <Button onClick={() => void readClipboard()} isLoading={reading} colorScheme="pink">Paste from clipboard</Button>
            <Button variant="outline" onClick={onPickFiles}>Photos, media &amp; files…</Button>
            <Button variant="outline" onClick={onPickFolder}>Folder…</Button>
          </Flex>
          {error && <Text role="alert" color="red.500" fontSize="sm">{error}</Text>}
        </Flex>
      </ModalBody>
      <ModalFooter><Button variant="ghost" onClick={onClose}>Close</Button></ModalFooter>
    </ModalContent>
  </Modal>;
};

/** Plain text that is not a Thingtime transfer: confirm, then save as a data Thing. */
export const ThingPastedTextDialog = ({ text, reason, onClose, onSave }: { text: string; reason: string; onClose: () => void; onSave: () => Promise<void> }) => {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} size="lg" isCentered>
    <ModalOverlay zIndex={TRANSFER_DIALOG_Z} />
    <ModalContent containerProps={{ zIndex: TRANSFER_DIALOG_Z }}>
      <ModalHeader>Save pasted text</ModalHeader>
      {!busy && <ModalCloseButton />}
      <ModalBody>
        <Text fontSize="sm" mb={2}>This is not a Thingtime transfer ({reason}). Save it as a private text Thing here?</Text>
        <Box as="pre" maxHeight="200px" overflow="auto" whiteSpace="pre-wrap" overflowWrap="anywhere" fontSize="sm" padding={3} borderRadius="8px" background="blackAlpha.50">{text}</Box>
        {error && <Text role="alert" color="red.500" fontSize="sm" mt={2}>{error}</Text>}
      </ModalBody>
      <ModalFooter gap={2}>
        <Button variant="ghost" onClick={onClose} isDisabled={busy}>Cancel</Button>
        <Button colorScheme="pink" isLoading={busy} onClick={() => { setBusy(true); setError(''); void onSave().then(onClose, (cause) => { setError(cause instanceof Error ? cause.message : 'Could not save the text.'); setBusy(false); }); }}>Save text Thing</Button>
      </ModalFooter>
    </ModalContent>
  </Modal>;
};

/** Uploads files (folder pickers keep their relative paths) into a folder:
 * sub-folders become folder Things, each file a stored file. Mount keyed by
 * account; unmount cancels and cleans up uncommitted uploads. */
export const ThingUploadDialog = ({ ownerId, folderId, destination, files, onClose, onSaved, onAddFiles, onAddFolder }: {
  ownerId: string; folderId: string | null; destination: string; files: File[]; onClose: () => void; onSaved: () => void; onAddFiles: () => void; onAddFolder: () => void;
}) => {
  const api = useApi(); const apiRef = React.useRef(api); apiRef.current = api;
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [saved, setSaved] = React.useState(0);
  const [done, setDone] = React.useState(false);
  const uploads = useAttachmentUploads(ownerId, setError, setError, false, undefined, { purpose: 'file', selectionScope: 'transfer' });
  const uploadsRef = React.useRef(uploads); uploadsRef.current = uploads;
  const admitted = React.useRef(new Set<File>());
  // Plan ids are created once per file, so Retry reuses the same folder and file operations.
  const plan = React.useRef<ShareSavePlan | null>(null);
  const committed = React.useRef(new Set<string>());
  const lifetime = React.useRef(new AbortController());
  React.useEffect(() => () => lifetime.current.abort(), []);
  React.useEffect(() => {
    const next = files.filter(file => !admitted.current.has(file));
    next.forEach(file => admitted.current.add(file));
    if (next.length) { setDone(false); uploadsRef.current.addFiles(next); }
  }, [files]);
  const ready = uploads.uploads.length === files.length && uploads.uploads.every(upload => upload.status === 'ready' && upload.attachment);
  const save = React.useCallback(async () => {
    if (busy) return;
    setBusy(true); setError('');
    const signal = lifetime.current.signal, origin = window.location.origin;
    const scope = { ownerId, apiOrigin: origin, dataPlane: 'home' };
    const options = { expectedActor: ownerId, expectedApiOrigin: origin, expectedDataPlane: 'home' as const, signal };
    try {
      const previous = plan.current;
      const current = makeShareSavePlan('upload', folderId, '', files);
      if (previous) {
        // Keep ids for files already planned; new files and folders get fresh ones.
        current.files = current.files.map((entry, index) => previous.files[index] && previous.files[index].path === entry.path ? previous.files[index] : entry);
        current.folders = current.folders.map(entry => previous.folders.find(folder => folder.path === entry.path) || entry);
      }
      plan.current = current;
      for (const folder of current.folders) {
        if (committed.current.has(folder.id)) continue;
        signal.throwIfAborted();
        await apiRef.current.v1.things.create({ shareId: folder.id, thingtime: ['folder'], crystal: { name: folder.path.split('/').at(-1) }, folderId: shareParentId(current, folder.path), visibility: 'private' }, options);
        committed.current.add(folder.id);
      }
      await requireThingtimeCapability('api.attachment-content', '1.13.0', origin);
      for (const [index, item] of current.files.entries()) {
        if (committed.current.has(item.id)) continue;
        signal.throwIfAborted();
        const upload = uploadsRef.current.uploads.find(entry => entry.sourceFile === files[index] || entry.file === files[index]);
        if (!upload?.attachment || upload.status !== 'ready') throw new Error('Wait for every upload to finish.');
        const response = await fetch(new URL('/api/v1/attachments/content?' + new URLSearchParams({ id: upload.attachment.id, fingerprint: '1' }), origin), { credentials: 'same-origin', cache: 'no-store', signal, headers: { [EXPECTED_ACTOR_HEADER]: ownerId, [EXPECTED_DATA_PLANE_HEADER]: 'home' } });
        const proof = await response.json();
        if (!response.ok || typeof proof.version !== 'string') throw new Error(`Could not verify ${upload.file.name}.`);
        const command: CloudFileCommit = { id: item.id, operationId: item.operationId, expectedRevision: null, name: item.path.split('/').at(-1)!, folderId: shareParentId(current, item.path), attachmentId: upload.attachment.id, contentVersion: proof.version, trashed: false };
        // An uncertain commit must keep its uploaded bytes until reconciled.
        uploadsRef.current.markCommitted([command.attachmentId]);
        await apiRef.current.v1.files.commit(scope, command, { signal });
        committed.current.add(item.id); setSaved(value => value + 1);
      }
      setDone(true); onSaved();
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not save. Retry keeps the same items.');
    } finally { if (!signal.aborted) setBusy(false); }
  }, [busy, files, folderId, onSaved, ownerId]);
  // Save as soon as every upload is ready; Retry re-runs a failed save.
  const autoSaved = React.useRef(0);
  React.useEffect(() => {
    if (ready && !done && !busy && !error && autoSaved.current !== files.length) { autoSaved.current = files.length; void save(); }
  }, [ready, done, busy, error, files.length, save]);
  const pending = uploads.uploads.filter(upload => upload.status !== 'ready').length;
  const failed = uploads.uploads.some(upload => upload.status === 'error');
  const status = done ? `Saved ${files.length} ${files.length === 1 ? 'file' : 'files'} in ${destination}.` : busy ? `Saving… ${saved} of ${files.length}` : pending ? `Uploading… ${uploads.uploads.length - pending} of ${files.length} ready` : '';
  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} size="lg" isCentered scrollBehavior="inside">
    <ModalOverlay zIndex={TRANSFER_DIALOG_Z} />
    <ModalContent containerProps={{ zIndex: TRANSFER_DIALOG_Z }}>
      <ModalHeader>Add to {destination}</ModalHeader>
      {!busy && <ModalCloseButton />}
      <ModalBody>
        <Flex direction="column" gap={3}>
          {status && <Text role="status" aria-live="polite" fontSize="sm">{status}</Text>}
          <Box maxHeight="240px" overflowY="auto" aria-label="Uploads">
            {uploads.uploads.map(upload => <Flex key={upload.localId} align="center" gap={2} py={1}>
              <Text flex={1} minWidth={0} overflowWrap="anywhere" fontSize="sm">{upload.file.webkitRelativePath || upload.file.name}</Text>
              <Text fontSize="xs" color={upload.status === 'error' ? 'red.500' : 'var(--tt-muted, #9a9aa6)'}>{upload.error || (upload.status === 'ready' ? 'Ready' : `${Math.round(upload.progress)}%`)}</Text>
              {upload.status === 'error' && <Button size="xs" onClick={() => { setError(''); uploads.retry(upload.localId); }}>Retry</Button>}
            </Flex>)}
          </Box>
          {error && <Text role="alert" color="red.500" fontSize="sm" overflowWrap="anywhere">{error}</Text>}
        </Flex>
      </ModalBody>
      <ModalFooter gap={2} flexWrap="wrap">
        <Button variant="outline" size="sm" onClick={onAddFiles} isDisabled={busy}>Add files…</Button>
        <Button variant="outline" size="sm" onClick={onAddFolder} isDisabled={busy}>Add folder…</Button>
        <Box flex={1} />
        {failed && <Button size="sm" onClick={() => { setError(''); uploads.retryAll(); }}>Retry uploads</Button>}
        {error && ready && <Button size="sm" colorScheme="pink" onClick={() => void save()}>Retry save</Button>}
        <Button variant={done ? 'solid' : 'ghost'} colorScheme={done ? 'pink' : undefined} onClick={onClose} isDisabled={busy}>{done ? 'Done' : 'Close'}</Button>
      </ModalFooter>
    </ModalContent>
  </Modal>;
};
