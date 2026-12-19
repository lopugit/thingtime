/** Content added to a Things folder by paste, pickers or drop, before it is
 * classified as a Thingtime transfer, files to upload or plain text. */
export type PastedContent = { files: File[]; text: string };

const TRANSFER_FILE = /\.(json|zip)$/i;
const TRANSFER_TYPES = new Set(['application/json', 'application/zip', 'application/x-zip-compressed']);

/** Only JSON / ZIP files can be Thingtime transfers; anything else is a file to upload. */
export const mayBeTransferFile = (file: Pick<File, 'name' | 'type'>): boolean =>
  TRANSFER_FILE.test(file.name) || TRANSFER_TYPES.has(file.type);

/** A selection is offered as an import only when every file could be a transfer
 * and none came from a folder picker (folders upload as folders). */
export const shouldTryTransferImport = (files: ReadonlyArray<Pick<File, 'name' | 'type' | 'webkitRelativePath'>>): boolean =>
  files.length > 0 && files.every(file => !file.webkitRelativePath && mayBeTransferFile(file));

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/svg+xml': 'svg',
  'application/pdf': 'pdf', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'application/zip': 'zip', 'application/json': 'json'
};

/** Clipboard API items (navigator.clipboard.read): non-text types become files
 * named for the paste, `text/plain` becomes the text. */
export const pastedContentFromClipboardItems = async (items: ReadonlyArray<Pick<ClipboardItem, 'types' | 'getType'>>, now = new Date()): Promise<PastedContent> => {
  const files: File[] = [];
  let text = '';
  const stamp = now.toISOString().slice(0, 19).replace(/[T:]/g, '-');
  for (const item of items) {
    const binary = item.types.find(type => !type.startsWith('text/'));
    if (binary) {
      const blob = await item.getType(binary);
      files.push(new File([blob], `Pasted ${stamp}${files.length ? ` ${files.length + 1}` : ''}.${EXTENSIONS[binary] || binary.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin'}`, { type: binary }));
    } else if (item.types.includes('text/plain')) {
      text += (text ? '\n' : '') + await (await item.getType('text/plain')).text();
    }
  }
  return { files, text };
};

/** A text Thing for pasted plain text, rendered through an explicit component. */
export const pastedTextCrystal = (text: string) => {
  const firstLine = text.trim().split('\n')[0] || 'Pasted text';
  return {
    name: firstLine.length > 80 ? `${firstLine.slice(0, 79)}…` : firstLine,
    text,
    renderComponent: { name: 'Thing presentation', library: 'custom', category: 'general', render: { tag: 'article', props: { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, children: [
      { tag: 'h1', children: '{name}' }, { tag: 'p', children: '{text}' }
    ] } }
  };
};
