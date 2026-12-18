import React from 'react';
import { Box, Flex, Text, Textarea } from '@chakra-ui/react';

import { programEditorsSnapshot, subscribeProgramEditors, type ProgramEditor } from '~/webPlatform/programEditors';

// Builder chrome for Web Platform programs inside the selected block. The
// component keeps its parameters and Run/Stop buttons; editing the program
// itself happens here, like a Figma property panel.

const ProgramEditorField = ({ editor }: { editor: ProgramEditor }) => {
	// Local text keeps the caret steady; the surface receives every edit at once.
	const [text, setText] = React.useState(editor.definition);
	return (
		<Flex flexDirection="column" rowGap={1}>
			<Text color="var(--tt-text, #5a5a66)" fontSize="xs" fontWeight={600}>
				{editor.title}
			</Text>
			<Text color="var(--tt-muted, #9a9aa6)" fontSize="xs" lineHeight="1.5">
				Change the document, CSS rules, parameters and Action steps. Apply uses this draft. Settings take effect on the next Start.
				{editor.saves
					? ' Save edited component keeps the complete program and your current inputs as defaults.'
					: ' Save the definition on your Component Thing to keep it.'}
			</Text>
			<Textarea
				aria-label="Web Platform program"
				data-testid="builder-web-platform-program"
				size="sm"
				border={0}
				borderRadius="var(--tt-radius-sm, 8px)"
				background="var(--tt-surface-alt, #f5f5f7)"
				fontFamily="var(--tt-font-mono, ui-monospace, monospace)"
				fontSize="12px"
				minHeight="260px"
				spellCheck={false}
				value={text}
				onChange={(event) => {
					setText(event.target.value);
					editor.edit(event.target.value);
				}}
			/>
		</Flex>
	);
};

export const ReusableProgramEditors = ({ blockIds }: { blockIds: ReadonlySet<string> }) => {
	const editors = React.useSyncExternalStore(subscribeProgramEditors, programEditorsSnapshot, programEditorsSnapshot);
	const mine = editors.filter((editor) => editor.blockId !== null && blockIds.has(editor.blockId));
	if (!mine.length) return null;
	return (
		<Box borderTop="1px solid" borderColor="var(--tt-border-light, #f0f0f2)" paddingTop={3}>
			<Text color="var(--tt-muted, #9a9aa6)" fontFamily="var(--tt-font-mono, ui-monospace, monospace)" fontSize="10px" fontWeight={700}
				letterSpacing="0.1em" textTransform="uppercase" marginBottom={2}>
				Reusable program
			</Text>
			<Flex flexDirection="column" rowGap={3}>
				{mine.map((editor) => <ProgramEditorField key={editor.id} editor={editor} />)}
			</Flex>
		</Box>
	);
};
