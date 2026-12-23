import React from 'react';
import { Box, Flex, Heading, Text } from '@chakra-ui/react';

import { Thingtime } from '~/components/Thingtime/Thingtime';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { quietStyle, quietSx } from '~/theme/quiet';

// The Thing data section of a /thing page: the saved data as nested fields or as
// source JSON, and for its owner an inline editor. Builder Components, Actions
// and every other generically writable Thing are edited here.

type View = 'fields' | 'source';
const VIEW_CACHE = 'tt-thing-data-view';
// The editor carries the schema registry, drafts and Timeline: it loads when editing starts.
const ThingDefinitionEditor = React.lazy(() => import('~/components/Builder/DefinitionEditor/ThingDefinitionEditor').then(module => ({ default: module.ThingDefinitionEditor })));

const sourceSx = {
	margin: 0, padding: { base: '12px', md: '16px' }, borderRadius: 'var(--tt-radius-sm, 8px)', background: 'var(--tt-surface-alt, #f5f5f7)', color: 'var(--tt-ink, #16161a)',
	fontFamily: 'mono', fontSize: { base: '11px', md: '12px' }, lineHeight: '1.65', overflowX: 'auto', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap'
} as const;

export function ThingDataPanel({ thing, detail, heading = 'Thing data', canEdit, editing, onEditing, onSaved }: {
	/** The saved Thing, or null for a protected report that only has `detail`. */
	thing: { id: string; crystal?: unknown } | null;
	/** The full saved record as JSON text. */
	detail: string;
	/** The section heading, or null where the host draws its own. */
	heading?: string | null;
	canEdit: boolean;
	editing: boolean;
	onEditing: (editing: boolean) => void;
	onSaved: () => void;
}) {
	const [view, setView] = React.useState<View>(() => readLocalCache<View>(VIEW_CACHE) === 'source' ? 'source' : 'fields');
	const choose = (next: View) => { writeLocalCache(VIEW_CACHE, next); setView(next); };
	const segment = (value: View, label: string) => <Box as="button" type="button" sx={quietSx(view === value ? 'segmentOn' : 'segment')} aria-pressed={view === value} onClick={() => choose(value)}>{label}</Box>;
	const source = <Box as="pre" sx={sourceSx} data-thing-data-source>{detail}</Box>;
	return (
		// A host that slots this into a preformatted block must not pass its text rules on.
		<Box minW={0} whiteSpace="normal" fontFamily="body" fontSize="sm" lineHeight="base" data-thing-data-panel={editing ? 'edit' : view}>
			{thing ? (
				<Flex align="center" justify="space-between" gap="8px" wrap="wrap" mb="12px">
					{heading ? <Heading as="h2" fontSize="md">{heading}</Heading> : <span />}
					{editing ? null : (
						<Flex align="center" gap="8px" wrap="wrap">
							<Flex sx={quietStyle('segmented')} role="group" aria-label="Show Thing data as">{segment('fields', 'Fields')}{segment('source', 'Source')}</Flex>
							{canEdit ? <Box as="button" type="button" sx={quietSx('buttonQuiet')} data-testid="thing-data-edit" onClick={() => onEditing(true)}>Edit</Box> : null}
						</Flex>
					)}
				</Flex>
			) : heading ? <Heading as="h2" fontSize="md" mb="12px">{heading}</Heading> : null}
			{!thing ? source : editing ? (
				<React.Suspense fallback={<Text sx={quietStyle('rowHint')} role="status">Opening…</Text>}>
					<ThingDefinitionEditor id={thing.id} initialMode={view} onClose={() => onEditing(false)} onSaved={onSaved} />
				</React.Suspense>
			) : view === 'fields' ? <Thingtime mods={{ layout: 'nested' }} thing={thing.crystal ?? {}} label="Thing data" /> : source}
		</Box>
	);
}
