import React from 'react';
import { Button, Flex, FormControl, FormLabel, Select, SimpleGrid } from '@chakra-ui/react';
import { ATTACHMENT_PRESENTATION_OPTIONS, type AttachmentPresentation, type GalleryPresentation } from '~/schemas/attachmentPresentation';

export const AttachmentPresentationContext = React.createContext<GalleryPresentation & {
	onStyle?: (id: string, style: AttachmentPresentation | undefined) => void;
}>({});

const fields = {
	fit: ['Fit', ['Cover (crop)', 'Contain', 'Fill (stretch)', 'Original size', 'Scale down']],
	horizontal: ['Horizontal position', ['Left', 'Centre', 'Right']],
	vertical: ['Vertical position', ['Top', 'Centre', 'Bottom']],
	width: ['Width', ATTACHMENT_PRESENTATION_OPTIONS.width],
	height: ['Height', ['Auto', '100%', '75%', '50%', '25%']],
	frame: ['Aspect ratio', ['Follow layout', 'Original ratio', 'Square', '4:3', '16:9', '3:4', '9:16']]
} satisfies Record<keyof AttachmentPresentation, [string, readonly string[]]>;

export function AttachmentPresentationControls({ value, onChange, inherited }: {
	value: AttachmentPresentation;
	onChange: (value: AttachmentPresentation) => void;
	inherited?: boolean;
}) {
	return <SimpleGrid columns={2} spacing={2}>
		{(Object.keys(fields) as (keyof AttachmentPresentation)[]).map((key) => {
			const [label, names] = fields[key];
			return <FormControl key={key} minWidth={0}>
				<FormLabel fontSize="xs" marginBottom={1}>{label}</FormLabel>
				<Select size="sm" value={value[key] ?? ''} onChange={(event) => {
					const next = { ...value };
					const choice = event.target.value;
					if (choice) Object.assign(next, { [key]: choice });
					else delete next[key];
					onChange(next);
				}}>
					<option value="">{inherited ? 'Use gallery' : 'Default'}</option>
					{ATTACHMENT_PRESENTATION_OPTIONS[key].map((choice, i) => <option key={choice} value={choice}>{names[i]}</option>)}
				</Select>
			</FormControl>;
		})}
	</SimpleGrid>;
}

export function GalleryPresentationControls({ value, onApply, disabled }: {
	value?: AttachmentPresentation;
	onApply: (style: AttachmentPresentation) => void;
	disabled?: boolean;
}) {
	const [draft, setDraft] = React.useState(value ?? {});
	React.useEffect(() => setDraft(value ?? {}), [value]);
	return <Flex as="details" direction="column" gap={2}>
		<summary>Gallery styling</summary>
		<fieldset disabled={disabled}>
			<AttachmentPresentationControls value={draft} onChange={setDraft} />
			<Flex gap={2} wrap="wrap" marginTop={2}>
				<Button type="button" size="sm" onClick={() => onApply(draft)}>Apply to all</Button>
				<Button type="button" size="sm" variant="outline" onClick={() => onApply({ fit: 'contain', frame: 'natural' })}>Contain all</Button>
				<Button type="button" size="sm" variant="ghost" onClick={() => onApply({})}>Reset all</Button>
			</Flex>
		</fieldset>
	</Flex>;
}
