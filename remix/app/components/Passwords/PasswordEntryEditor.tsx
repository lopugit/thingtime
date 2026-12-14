import React from 'react';
import { Box } from '@chakra-ui/react';
import { PASSWORD_ENTRY_KIND, PASSWORD_TYPES, type PasswordEntry } from '~/passwords/model';
import { getThingtimeSchema } from '~/schemas/registry';
import { quietStyle } from '~/theme/quiet';
import { Thingtime } from '../Thingtime/Thingtime';
import { PasswordEntryIcon } from './PasswordIcon';

/** The registered schema is the one description of a password entry: its heading,
 * its ordered typed fields and its detail rows. The Thingtime fields layout draws it. */
export const passwordEntrySchema = getThingtimeSchema(PASSWORD_ENTRY_KIND)!;
const FIELDS = { layout: 'fields' } as const;
const LABELS = { passwordType: 'Type', tags: 'Tags (one per line)', favorite: 'Favourite', archived: 'Archived' };
const hint = quietStyle('rowHint', { margin: '0 0 12px' });

/** An entry and its schema go to the Thingtime primitive; this adapter only adds
 * what the schema cannot say: a native passkey keeps its type and is never copied.
 * View-only access never passes `editing`, so nothing here can change the entry. */
export function PasswordEntryEditor({ ownerId, entryId, entry, editing, disabled, selectedFieldId = null, onChange }: {
  ownerId: string; entryId: string; entry: PasswordEntry; editing: boolean; disabled: boolean;
  /** The field just added (a scanned QR code): scrolled into view and shown selected. */
  selectedFieldId?: string | null; onChange: (entry: PasswordEntry) => void;
}) {
  const passkey = entry.passwordType === 'passkey';
  const options = React.useMemo(() => ({ passwordType: PASSWORD_TYPES.filter(type => type !== 'passkey' || passkey) }), [passkey]);
  const locked = React.useMemo(() => ({ passwordType: passkey }), [passkey]);
  return <Box data-password-entry={editing ? 'edit' : 'view'} minWidth={0}>
    {passkey && <Box as="p" sx={hint}>This passkey was created by the native Thingtime provider. Keep its signing fields intact to continue signing in.</Box>}
    {entry.passwordType === 'passkey-reference' && <Box as="p" sx={hint}>Record the site and where an existing passkey is stored. This reference does not contain a passkey. New passkeys use the native credential provider.</Box>}
    <Thingtime mods={FIELDS} schema={passwordEntrySchema} thing={entry} edit={editing} disabled={disabled} copyable={!passkey} locked={locked} options={options} labels={LABELS}
      selectedId={selectedFieldId}
      leading={entry.icon ? <PasswordEntryIcon ownerId={ownerId} entryId={entryId} icon={entry.icon} size={40} /> : undefined}
      onChange={(next: PasswordEntry) => { if (next.passwordType === entry.passwordType || (!passkey && next.passwordType !== 'passkey')) onChange(next); }} />
  </Box>;
}
