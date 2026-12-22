import { PublicError } from '../errors/safeError';
import { recordErrorLog } from '../errors/errorLogs';
import { StorageMutationError } from '../storage/storageCore';
import { TransferFormatError } from '../../../utils/thingTransfer/format';
import { WorkGuardError } from '../../../utils/workGuard';
import { fail, isFail, type Fail } from './things';

type TransferFail = Fail & { code?: string; retryable?: boolean };

/** What the client learns when an import or export stops. Authored refusals keep
 * their text. Anything else (database, storage, a bug) goes to the error log
 * and the client gets the fallback. */
export const transferFailure = (error: unknown, status: number, fallback: string, signal?: AbortSignal): TransferFail => {
  if (isFail(error)) {
    // Rebuilt field by field so a caught object is never serialized whole.
    const { code, retryable } = error as TransferFail;
    return { ...fail(error.status, error.error), ...(code === undefined ? {} : { code }), ...(retryable === undefined ? {} : { retryable }) };
  }
  if (error instanceof PublicError || error instanceof TransferFormatError || error instanceof StorageMutationError || error instanceof WorkGuardError) {
    return fail(status, error.message);
  }
  if (!signal?.aborted) void recordErrorLog(error, { source: 'thing-transfer', status });
  return fail(status, fallback);
};
