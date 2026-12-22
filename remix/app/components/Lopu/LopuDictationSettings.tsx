import React from 'react';
import { Flex, Input, Switch, Text } from '@chakra-ui/react';
import type { SettingRowModel } from '~/components/Settings/settingsRows';
import { normalizeDictationSilenceSeconds } from './dictationSilence';
import { useLopuSettings } from './useLopuSettings';

/** Dictation's rows: Settings → Lopu draws them as rows; the voice controls through `LopuDictationSettings`. */
export const useLopuDictationRows = (): SettingRowModel[] => {
	const { settings, setDictationSilenceSeconds, setHearMeOut } = useLopuSettings();
	const [delay, setDelay] = React.useState(String(settings.dictationSilenceSeconds));
	React.useEffect(() => setDelay(String(settings.dictationSilenceSeconds)), [settings.dictationSilenceSeconds]);
	const commit = () => {
		const value = delay.trim() ? Number(delay) : settings.dictationSilenceSeconds;
		const seconds = normalizeDictationSilenceSeconds(value);
		setDelay(String(seconds));
		setDictationSilenceSeconds(seconds);
	};
	return [
		{
			id: 'silence',
			label: 'Silence before sending',
			hint: 'Mac and browser dictation sends the message and stops listening after this pause. Default 5 seconds; choose 1–120.',
			control: <Flex gap={2} align="center">
				<Input type="number" inputMode="decimal" size="sm" width="80px" min={1} max={120} step={0.1}
					aria-label="Silence before sending in seconds" value={delay}
					onChange={event => setDelay(event.target.value)} onBlur={commit}
					onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />
				<Text fontSize="sm">seconds</Text>
			</Flex>
		},
		{
			id: 'hearMeOut',
			label: 'Hear me out',
			hint: 'Keep dictating until you choose Send. Every 10 seconds of silence, ask “Send now?” instead. Applies across chats and uses device dictation.',
			switch: { checked: settings.hearMeOut, onChange: setHearMeOut }
		}
	];
};

export const LopuDictationSettings = ({ renderRow }: {
	renderRow: (label: string, control: React.ReactNode, hint?: string) => React.ReactNode;
}) => <>
	{useLopuDictationRows().map((row) => <React.Fragment key={row.id}>
		{renderRow(row.label || '', row.switch
			? <Switch isChecked={row.switch.checked} onChange={event => row.switch?.onChange(event.target.checked)} aria-label={row.label} />
			: row.control, row.hint)}
	</React.Fragment>)}
</>;
