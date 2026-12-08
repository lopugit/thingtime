import { decodeTransferArchive, type TransferBundle } from './archive';
import { parseTransfer, TransferFormatError } from './format';

/** Detect ZIP by its bytes, not a user-controlled MIME type or extension. A ZIP
 * is streamed from the file, so its size is never limited by the tab's memory. */
export const readTransferFile = async (file: Blob, signal?: AbortSignal): Promise<TransferBundle> => {
  signal?.throwIfAborted();
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  signal?.throwIfAborted();
  if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 3 && header[3] === 4) return decodeTransferArchive(file, signal);
  const text = await file.text();
  signal?.throwIfAborted();
  const manifest = parseTransfer(text);
  if (manifest.files.length) throw new TransferFormatError('This manifest needs its files. Choose the complete Thingtime ZIP instead.');
  return { manifest, files: new Map() };
};

/** Keep archives independent: identical portable IDs in different files must
 * never join unrelated conversations, folders, or attachment references. How
 * much one import may carry is the account's tier setting, checked when it is
 * imported. */
export const readTransferFiles = async (files: readonly File[], signal?: AbortSignal): Promise<TransferBundle[]> => {
  if (!files.length) throw new TransferFormatError('Choose a transfer file to import');
  const bundles: TransferBundle[] = [];
  for (const file of files) bundles.push(await readTransferFile(file, signal));
  return bundles;
};
