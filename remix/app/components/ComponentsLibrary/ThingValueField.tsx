import { Box, Flex, Input, Switch, Text } from '@chakra-ui/react';
import React from 'react';

import { argValueKind, asArgKind, type ArgValueKind } from './componentArguments';
import { quietSx } from '../../theme/quiet';

// Edits one argument value as a general Thing value: text, a number, yes/no,
// a Thing (named properties, each a value) or a list. A nested value is drawn
// as its own rows labelled with its path (person.name), with no extra inset.

const KINDS: { kind: ArgValueKind; label: string }[] = [
	{ kind: 'text', label: 'Text' },
	{ kind: 'number', label: 'Number' },
	{ kind: 'yesno', label: 'Yes/no' },
	{ kind: 'thing', label: 'Thing' },
	{ kind: 'list', label: 'List' }
];

const field = {
	size: 'sm' as const,
	border: 0,
	borderRadius: 'var(--tt-radius-sm, 8px)',
	background: 'var(--tt-surface-alt, #f5f5f7)',
	_placeholder: { color: 'var(--tt-text, #5a5a66)' }
};

const PROPERTY_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

// Numbers keep the typed draft until it reads as a number. Focus selects the
// value, so typing into a new argument replaces its 0 instead of reading "042".
const NumberInput = ({ value, onChange, label }: { value: number; onChange: (next: number) => void; label: string }) => {
	const [draft, setDraft] = React.useState<string | null>(null);
	return (
		<Input {...field} type="number" aria-label={label} value={draft ?? String(value)}
			onChange={(event) => {
				setDraft(event.target.value);
				const next = Number(event.target.value);
				if (event.target.value.trim() && Number.isFinite(next)) onChange(next);
			}}
			onFocus={(event) => event.target.select()}
			onBlur={() => setDraft(null)} />
	);
};

const AddProperty = ({ taken, onAdd, label }: { taken: string[]; onAdd: (name: string) => void; label: string }) => {
	const [name, setName] = React.useState('');
	const problem = !name ? '' : !PROPERTY_NAME.test(name) ? 'Letters, digits, _ and -' : taken.includes(name) ? 'Already there' : '';
	const add = () => {
		if (!name || problem) return;
		onAdd(name);
		setName('');
	};
	return (
		<Flex gap={2} alignItems="center">
			<Input {...field} placeholder="Property name" aria-label={`New property of ${label}`} value={name}
				onChange={(event) => setName(event.target.value.trim())}
				onKeyDown={(event) => event.key === 'Enter' && (event.preventDefault(), add())} />
			<Box as="button" type="button" sx={quietSx('buttonQuiet')} flexShrink={0} onClick={add} aria-disabled={!name || !!problem}>
				Add property
			</Box>
			{problem ? <Text fontSize="xs" color="var(--tt-text, #5a5a66)" flexShrink={0}>{problem}</Text> : null}
		</Flex>
	);
};

export const ThingValueField = ({
	label,
	value,
	onChange,
	onRemove,
	testId,
	shown,
	path
}: {
	label: string;
	/** What the row shows; label stays the full path for screen readers. */
	shown?: string;
	/** The value's path (person), which nested rows extend: person.name. */
	path?: string;
	value: unknown;
	onChange: (next: unknown) => void;
	onRemove?: () => void;
	testId?: string;
}) => {
	const kind = argValueKind(value);
	return (
		<Flex direction="column" gap={2} data-testid={testId}>
			<Flex alignItems="center" gap={2}>
				<Text fontSize="xs" fontWeight={600} color="var(--tt-ink, #16161a)" minWidth={0} flex="1 1 auto" wordBreak="break-word">{shown ?? label}</Text>
				{onRemove ? (
					<Box as="button" type="button" sx={quietSx('buttonPlain', { 'min-height': '24px', padding: '0 6px' })} flexShrink={0} aria-label={`Remove ${label}`} onClick={onRemove}>
						Remove
					</Box>
				) : null}
			</Flex>
			<Flex role="radiogroup" aria-label={`${label} holds`} sx={quietSx('segmented')} alignSelf="flex-start" maxWidth="100%" overflowX="auto">
				{KINDS.map((option) => (
					<Box key={option.kind} as="button" type="button" role="radio" aria-checked={kind === option.kind}
						sx={quietSx(kind === option.kind ? 'segmentOn' : 'segment', { 'min-height': '24px', padding: '0 6px', 'font-size': '11px' })}
						onClick={() => kind !== option.kind && onChange(asArgKind(value, option.kind))}>
						{option.label}
					</Box>
				))}
			</Flex>
			{kind === 'text' ? (
				<Input {...field} aria-label={label} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />
			) : kind === 'number' ? (
				<NumberInput label={label} value={value as number} onChange={onChange} />
			) : kind === 'yesno' ? (
				<Flex alignItems="center" gap={2}>
					<Switch size="sm" aria-label={label} isChecked={value === true} onChange={(event) => onChange(event.target.checked)} />
					<Text fontSize="xs" color="var(--tt-text, #5a5a66)">{value === true ? 'Yes' : 'No'}</Text>
				</Flex>
			) : kind === 'thing' ? (
				<>
					{Object.entries(value as Record<string, unknown>).map(([key, entry]) => (
						<ThingValueField key={key} label={`${label}.${key}`} shown={`${path ?? label}.${key}`} path={`${path ?? label}.${key}`} value={entry}
							onChange={(next) => onChange({ ...(value as Record<string, unknown>), [key]: next })}
							onRemove={() => {
								const { [key]: _gone, ...rest } = value as Record<string, unknown>;
								onChange(rest);
							}} />
					))}
					<AddProperty label={label} taken={Object.keys(value as Record<string, unknown>)} onAdd={(name) => onChange({ ...(value as Record<string, unknown>), [name]: '' })} />
				</>
			) : (
				<>
					{(value as unknown[]).map((entry, index) => (
						<ThingValueField key={index} label={`${label}.${index}`} shown={`${path ?? label} item ${index + 1}`} path={`${path ?? label}.${index}`} value={entry}
							onChange={(next) => onChange((value as unknown[]).map((item, at) => (at === index ? next : item)))}
							onRemove={() => onChange((value as unknown[]).filter((_item, at) => at !== index))} />
					))}
					<Box as="button" type="button" sx={quietSx('buttonQuiet')} alignSelf="flex-start" onClick={() => onChange([...(value as unknown[]), ''])}>
						Add item
					</Box>
				</>
			)}
		</Flex>
	);
};
