import React from 'react';

import ShellPageHost from '../Shell/ShellPageHost';
import { FIELDS_PAGE_KEY, NESTED_PAGE_KEY, fieldsDocumentCacheKey, nestedDocumentCacheKey, type ShellNavDocument } from '../Shell/shellNavDocument';
import { useShellDocument } from '../Shell/useShellDocument';
import type { OwnRows, OwnRowsPage } from './OwnRows';

const NONE: ShellNavDocument = { pageId: null, blocks: [], componentsByRef: {} };

/** Draws nothing: reports the viewer's saved rows, with the host that draws them. Loaded lazily by OwnRows.tsx. */
export default function OwnRowsProbe({ page, onChange }: { page: OwnRowsPage; onChange: (own: OwnRows | null) => void }) {
	const fields = page === 'fields';
	const document = useShellDocument(fields ? FIELDS_PAGE_KEY : NESTED_PAGE_KEY, fields ? fieldsDocumentCacheKey : nestedDocumentCacheKey, NONE);
	React.useLayoutEffect(() => onChange(document.pageId ? { document, Host: ShellPageHost } : null), [document, onChange]);
	return null;
}
