import React from 'react';
import { Box, Checkbox, Flex, Input } from '@chakra-ui/react';

import { useApi } from '~/hooks/useApi';
import { useLopu } from '~/components/Lopu/useLopu';
import { QuietButton, QuietDisclosure, QuietRow } from '~/components/Quiet';
import { quietStyle } from '~/theme/quiet';
import type { FeedFilter, FeedFilterField } from '~/api/utils/algorithms/feedFilter';
import { POST_TYPE_META } from './feedTypes';
import { filterFieldEntries, filterFieldSummary, toggleFilterEntry } from './algorithmFilterCore';

// Which posts an algorithm draws from: four folded lists of tick boxes. Every
// row has Show and Hide; they cannot both hold, so ticking one unticks the
// other. The parent owns the draft and saves it.

const FIELDS: Array<{ field: FeedFilterField; title: string; placeholder?: string }> = [
  { field: 'tags', title: 'Tags', placeholder: 'Tag, e.g. garden' },
  { field: 'authors', title: 'People', placeholder: 'Username' },
  { field: 'types', title: 'Post types' },
  { field: 'subspaces', title: 'Subspaces', placeholder: 'Subspace address, e.g. garden' }
];

export const AlgorithmFilterFields = (props: {
  value: FeedFilter;
  onChange: (next: FeedFilter) => void;
  // '@username' per author id already in the saved filter
  authorNames?: Record<string, string>;
}) => {
  const { value, onChange, authorNames } = props;
  const api = useApi();
  const apiRef = React.useRef(api);
  apiRef.current = api;
  const lopu = useLopu();

  // Rows stay listed after both boxes are unticked, so a tick can be undone.
  const [listed, setListed] = React.useState<Record<FeedFilterField, string[]>>(() => ({
    tags: filterFieldEntries(value, 'tags'),
    authors: filterFieldEntries(value, 'authors'),
    types: Object.keys(POST_TYPE_META),
    subspaces: filterFieldEntries(value, 'subspaces')
  }));
  const [text, setText] = React.useState<Partial<Record<FeedFilterField, string>>>({});
  const [subspaceNames, setSubspaceNames] = React.useState<Record<string, string>>({});

  const list = (field: FeedFilterField, entries: string[]) =>
    setListed((prev) => ({ ...prev, [field]: [...new Set([...prev[field], ...entries])] }));

  // the viewer's own subspaces are ready to tick; any other saved one is named
  // through the viewer-checked read, so a lost membership never shows a name
  const savedSubspaces = React.useRef(listed.subspaces);
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const names: Record<string, string> = {};
        let cursor: string | undefined;
        do {
          const resp: any = await apiRef.current.v1.subspaces.list({ mine: true, cursor });
          for (const subspace of resp?.subspaces || []) names[subspace.id] = `s/${subspace.slug}`;
          cursor = resp?.nextCursor || undefined;
        } while (cursor && !cancelled);
        if (cancelled) return;
        setSubspaceNames((prev) => ({ ...prev, ...names }));
        list('subspaces', Object.keys(names));
        for (const id of savedSubspaces.current.filter((entry) => !names[entry])) {
          const resp: any = await apiRef.current.v1.subspaces.get({ id }).catch(() => null);
          if (cancelled) return;
          if (resp?.subspace) setSubspaceNames((prev) => ({ ...prev, [id]: `s/${resp.subspace.slug}` }));
        }
      } catch {
        // a subspace can still be added by its address
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const labelOf = (field: FeedFilterField, entry: string): string => {
    if (field === 'tags') return `#${entry}`;
    if (field === 'types') return POST_TYPE_META[entry as keyof typeof POST_TYPE_META]?.label || entry;
    if (field === 'authors') return entry.startsWith('@') ? entry : authorNames?.[entry] || 'An account that is gone';
    return subspaceNames[entry] || 'A subspace you cannot open';
  };

  const add = async (field: FeedFilterField) => {
    const typed = (text[field] || '').trim().replace(field === 'tags' ? /^#/ : field === 'authors' ? /^@/ : /^s\//, '').trim();
    if (!typed) return;
    let entry = field === 'authors' ? `@${typed.toLowerCase()}` : typed.toLowerCase();
    if (field === 'authors') entry = Object.keys(authorNames || {}).find((id) => authorNames?.[id].toLowerCase() === entry) || entry;
    if (field === 'subspaces') {
      try {
        const resp: any = await apiRef.current.v1.subspaces.get({ slug: typed.toLowerCase() });
        entry = resp.subspace.id;
        setSubspaceNames((prev) => ({ ...prev, [entry]: `s/${resp.subspace.slug}` }));
      } catch (err: any) {
        lopu({ title: err?.error || 'Could not find that subspace', status: 'error' });
        return;
      }
    }
    setText((prev) => ({ ...prev, [field]: '' }));
    list(field, [entry]);
    if (!filterFieldEntries(value, field).includes(entry)) onChange(toggleFilterEntry(value, field, 'include', entry, true));
  };

  return (
    <Box>
      <p style={quietStyle('rowHint')}>
        Show keeps only the posts you tick. Hide always removes. With nothing ticked, the feed draws from every post you can see.
      </p>
      {FIELDS.map(({ field, title, placeholder }, index) => (
        <QuietDisclosure key={field} first={index === 0} title={title} hint={filterFieldSummary(value, field, (entry) => labelOf(field, entry))}>
          {placeholder && (
            <Flex columnGap={2}>
              <Input
                flex="1"
                minWidth={0}
                aria-label={`Add to ${title.toLowerCase()}`}
                autoCapitalize="none"
                autoCorrect="off"
                placeholder={placeholder}
                value={text[field] || ''}
                onChange={(event) => setText((prev) => ({ ...prev, [field]: event.target.value }))}
                // typed but not added is still meant: Save right after typing keeps it
                onBlur={field === 'subspaces' ? undefined : () => void add(field)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  void add(field);
                }}
              />
              <QuietButton weight="buttonQuiet" onClick={() => void add(field)}>
                Add
              </QuietButton>
            </Flex>
          )}
          {listed[field].length > 0 && (
            <div>
              {listed[field].map((entry, row) => (
                <QuietRow key={entry} first={row === 0}>
                  <span style={quietStyle('rowTitle', { flex: '1 1 0', 'min-width': '0' })}>{labelOf(field, entry)}</span>
                  {(['include', 'exclude'] as const).map((side) => (
                    <Checkbox
                      key={side}
                      size="sm"
                      minHeight="32px"
                      flexShrink={0}
                      isChecked={!!value[field]?.[side]?.includes(entry)}
                      aria-label={`${side === 'include' ? 'Show' : 'Hide'} ${labelOf(field, entry)}`}
                      onChange={(event) => onChange(toggleFilterEntry(value, field, side, entry, event.target.checked))}
                    >
                      {side === 'include' ? 'Show' : 'Hide'}
                    </Checkbox>
                  ))}
                </QuietRow>
              ))}
            </div>
          )}
        </QuietDisclosure>
      ))}
      <p style={quietStyle('rowHint')}>Only you can see these choices. Copies that other people make of a shared algorithm leave them out.</p>
    </Box>
  );
};
